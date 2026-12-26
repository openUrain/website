// Shared envelope for the dedicated Pages and private authority Worker only.
const purpose='openurain:apex-account-authority:ingress:v1';
const login='/ui/v2/login/';
const postPaths=new Set(['login','recovery','reset-password','security/change-password','security/revoke-sessions',
  'altcha/challenge','logout','register','verify-email','resend-verification','social/start'].map(part=>login+part));
const getPaths=new Set(['login','security','register','verify-email'].map(part=>login+part));
export function eligibleIngress(method,path){
  return method==='POST'&&postPaths.has(path)||method==='GET'&&getPaths.has(path);
}
const chars=/^[A-Za-z0-9_-]+$/;
const enc=new TextEncoder();
const utf8=new TextDecoder('utf-8',{fatal:true});
const b64=bytes=>btoa(String.fromCharCode(...bytes)).replaceAll('+','-').replaceAll('/','_').replace(/=+$/,'');
function from64(s){
  if(typeof s!=='string'||!chars.test(s))throw Error('malformed encoding');
  const bytes=Uint8Array.from(atob(s.replaceAll('-','+').replaceAll('_','/')),c=>c.charCodeAt(0));
  if(b64(bytes)!==s)throw Error('noncanonical encoding');
  return bytes;
}
export function canonicalIngressIp(value){
  if(typeof value!=='string'||value.length>45||!/^[0-9A-Fa-f:.]+$/.test(value))return null;
  if(value.includes(':')){
    try{
      const host=new URL('http://['+value+']/').hostname.slice(1,-1);
      const v4mapped=/^::ffff:([a-f0-9]{1,4}):([a-f0-9]{1,4})$/.exec(host);
      if(!v4mapped)return host;
      const high=parseInt(v4mapped[1],16),low=parseInt(v4mapped[2],16);
      return [high>>8,high&255,low>>8,low&255].join('.');
    }catch{return null;}
  }
  const octets=value.split('.');
  return octets.length===4 && octets.every(x=>/^(0|[1-9][0-9]{0,2})$/.test(x)&&+x<=255)?value:null;
}
const signedBytes=encoded=>enc.encode(purpose+'.'+encoded);
async function bodyDigest(body,method){
  if(!(body instanceof Uint8Array)||body.byteLength>16384||(method==='GET'?body.byteLength!==0:body.byteLength===0))throw Error('bounded body required');
  return b64(new Uint8Array(await crypto.subtle.digest('SHA-256',body)));
}
export async function authorityIngressContract(key,{now=()=>Math.floor(Date.now()/1000),host='openurain.com',lab=false}={}){
  if((!lab && host!=='openurain.com') ||
    (lab && !/^[a-z0-9-]+(?:\.[a-z0-9-]+)*\.invalid(?::[0-9]{2,5})?$/.test(host)) ||
    new URL('https://'+host).host!==host)throw Error('invalid ingress public host');
  if(!(key instanceof Uint8Array)||key.byteLength!==32)throw Error('dedicated ingress key required');
  const mac=await crypto.subtle.importKey('raw',key,{name:'HMAC',hash:'SHA-256'},false,['sign','verify']);
  return {
    async sign({trustedIp,method,path,body}){
      const ip=canonicalIngressIp(trustedIp),issued=now();
      if(!ip||!eligibleIngress(method,path)||!Number.isSafeInteger(issued))throw Error('unsupported ingress');
      const nonce=b64(crypto.getRandomValues(new Uint8Array(16)));
      const payload=b64(enc.encode(JSON.stringify([1,purpose,host,ip,method,path,issued,await bodyDigest(body,method),nonce])));
      const signature=b64(new Uint8Array(await crypto.subtle.sign('HMAC',mac,signedBytes(payload))));
      return payload+'.'+signature;
    },
    async verify(envelope,{method,path,body}){
      if(typeof envelope!=='string'||envelope.length>512||!eligibleIngress(method,path))return null;
      try{
        const parts=envelope.split('.');
        if(parts.length!==2||from64(parts[1]).byteLength!==32)return null;
        const [payload,tag]=parts;
        const bytes=from64(payload);
        if(!await crypto.subtle.verify('HMAC',mac,from64(tag),signedBytes(payload)))return null;
        const fields=JSON.parse(utf8.decode(bytes));
        if(!Array.isArray(fields)||fields.length!==9)return null;
        const [version,aud,publicHost,ip,m,p,issued,bodySha,nonce]=fields,clock=now();
        if(version!==1||aud!==purpose||publicHost!==host||m!==method||p!==path||!ip||canonicalIngressIp(ip)!==ip||
          !Number.isSafeInteger(issued)||!Number.isSafeInteger(clock)||issued>clock+3||clock-issued>30||
          from64(nonce).byteLength!==16||bodySha!==await bodyDigest(body,method))return null;
        return {ip,issued,nonce};
      }catch{return null;}
    }
  };
}

export function ingressKey(value){
  const bytes=from64(value);
  if(bytes.byteLength!==32)throw Error('dedicated ingress key required');
  return bytes;
}
