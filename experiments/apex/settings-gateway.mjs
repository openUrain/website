// Shared, fixed-route client for the private self-only settings gateway.
const prefix = '/internal/apex-settings/v1/me';
const maxPng = 128 * 1024;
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
export function settingsGateway({origin,transportProof,internalFetch,normalize,grants}) {
  if(new URL(origin).origin!==origin || typeof internalFetch!=='function' || typeof normalize!=='function' ||
     !/^[-_A-Za-z0-9]{43,128}$/.test(transportProof)) throw new Unavailable();
  const request=async(session,method,photo=false,body,bearer)=>{
    const token=bearer ?? await grants.get(session);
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
      if(session.id) await grants.forget(session);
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
    async admit(subject,token) {
      await request({subject},'GET',false,undefined,token);
    },
    async active(session) {
      try {await request(session,'GET');return true;}
      catch(err) {if(err instanceof Expired){await grants.forget(session);return false;} throw err;}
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
  };
}
