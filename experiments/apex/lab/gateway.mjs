// Isolated, single-process proof. No production issuer, secret or workload identity is configured here.
const text = new TextEncoder();
const prefix = '/internal/apex-settings/v1/me';
const maxPng = 128 * 1024;
const dns = /^https:\/\/(?:[a-z0-9-]+(?:\.[a-z0-9-]+)*\.invalid|localhost|127\.0\.0\.1)(?::\d+)?$/;
export function labOrigin(value) {
  if (typeof value !== 'string' || !dns.test(value) || new URL(value).origin !== value) throw Error('invalid lab origin');
  return value;
}
export class Unavailable extends Error {
  constructor() { super('settings unavailable'); }
}
export class Expired extends Error {
  constructor() { super('session unavailable'); }
}
const png = data => data?.length >= 32 && data.length <= maxPng &&
  [137,80,78,71,13,10,26,10].every((byte,index)=>data[index]===byte);
async function bounded(response, limit) {
  if(Number(response.headers.get('content-length'))>limit || !response.body) throw new Unavailable();
  const reader=response.body.getReader();
  const bytes=new Uint8Array(limit);
  let length=0;
  try {
    while(true) {
      const {done,value}=await reader.read();
      if(done) return bytes.slice(0,length);
      if(length+value.length>limit) throw new Unavailable();
      bytes.set(value,length); length+=value.length;
    }
  } finally { await reader.cancel().catch(()=>{}); }
}
// Keep access tokens in a bounded, sealed, server-only vault. Restart invalidates every grant.
async function vault({now}) {
  const key=await crypto.subtle.generateKey({name:'AES-GCM',length:256},false,['encrypt','decrypt']);
  const entries=new Map();
  const prune = () => { for(const [k,v] of entries) if(v.expires<=now()) entries.delete(k); };
  const frame=(s,iv)=>({name:'AES-GCM',iv,additionalData:text.encode(JSON.stringify([s.id,s.subject,s.expires]))});
  return {
    async put(session,accessToken) {
      prune();
      if(!session?.id || !session.subject || session.expires<=now() || entries.size>=1024 || !accessToken ||
        accessToken.length>16384 || !/^[A-Za-z0-9._~-]+$/.test(accessToken)) throw new Unavailable();
      const iv=crypto.getRandomValues(new Uint8Array(12));
      const cipher=await crypto.subtle.encrypt(frame(session,iv),key,text.encode(accessToken));
      entries.set(session.id,{cipher,iv,expires:session.expires,subject:session.subject});
    },
    async get(session) {
      prune();
      const entry=entries.get(session.id);
      if(!entry || entry.subject!==session.subject || entry.expires!==session.expires) throw new Expired();
      return new TextDecoder().decode(await crypto.subtle.decrypt(frame(session,entry.iv),key,entry.cipher));
    },
    forget(s){if(s)entries.delete(s.id);},
    revokeOthers(s){for(const [id,e] of entries) if(e.subject===s.subject && id!==s.id) entries.delete(id);},
  };
}
export async function laboratoryGateway({
  origin,transportProof,internalFetch,normalize,now=()=>Math.floor(Date.now()/1000),
}) {
  labOrigin(origin);
  if(typeof internalFetch!=='function'||typeof normalize!=='function'||!/^[-_A-Za-z0-9]{43,128}$/.test(transportProof)) throw new Unavailable();
  const sealed=await vault({now});
  const request=async(session,method,photo=false,body)=>{
    const token=await sealed.get(session);
    const headers=new Headers({
      Authorization:'Bearer '+token,'X-OpenUrain-Apex-Transport':transportProof,
      Accept:photo?'image/png':'application/json'
    });
    if(body)headers.set('Content-Type',photo?'image/png':'application/json');
    const uri=origin+prefix+(photo?'/avatar':'');
    let response;
    try {
      response=await internalFetch(uri,{method,body,headers,redirect:'error',cache:'no-store',
        credentials:'omit',signal:AbortSignal.timeout(5000)});
    } catch {throw new Unavailable();}
    if(response.redirected || (response.url && response.url!==uri)) throw new Unavailable();
    if(response.status===401 || response.status===403) {
      sealed.forget(session);
      throw new Expired();
    }
    if(method==='GET' && photo && response.status===404) return null;
    if(method==='PUT' && photo && response.status===204) return true;
    if(response.status!==200 || method==='PUT') throw new Unavailable();
    const type=response.headers.get('content-type')?.split(';')[0];
    if(photo) {
      if(type!=='image/png') throw new Unavailable();
      const bytes=await bounded(response,maxPng);
      if(!png(bytes))throw new Unavailable();
      return bytes;
    }
    if(type!=='application/json')throw new Unavailable();
    const profile=JSON.parse(new TextDecoder().decode(await bounded(response,8192)));
    if(profile.sub!==session.subject || profile.emailVerified!==true || typeof profile.email!=='string' ||
       !profile.email || typeof profile.displayName!=='string') throw new Expired();
    return {sub:session.subject,name:profile.displayName,email:profile.email,verified:true,
      allowProfile:true,allowAvatar:true};
  };
  return {
    async bind(session,accessToken) {
      await sealed.put(session,accessToken);
      try {await request(session,'GET');}
      catch(err){sealed.forget(session);throw err;}
    },
    async active(session) {
      try {await request(session,'GET');return true;}
      catch(err) {if(err instanceof Expired){sealed.forget(session);return false;} throw err;}
    },
    async profile(session,includePhoto=true) {
      const data=await request(session,'GET');
      if(includePhoto)data.avatar=Boolean(await request(session,'GET',true));
      return data;
    },
    async edit(session,name) {
      const displayName=name.trim();
      if(!displayName || Array.from(displayName).length>80 || /\p{Cc}/u.test(displayName)) throw new Unavailable();
      const saved=await request(session,'PATCH',false,JSON.stringify({displayName}));
      if(saved.name!==displayName) throw new Unavailable();
    },
    photo:session=>request(session,'GET',true),
    async upload(session,file) {
      let bytes;
      try { bytes=await normalize(file); } catch {return false;}
      if(!png(bytes))return false;
      return request(session,'PUT',true,bytes);
    },
    forget:sealed.forget, revokeOthers:sealed.revokeOthers,
  };
}
