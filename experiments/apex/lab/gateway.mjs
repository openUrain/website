// Isolated, single-process proof. No production issuer, secret or workload identity is configured here.
const text = new TextEncoder();
import {labOrigin} from '../oidc.mjs';
export {labOrigin};
import {settingsGateway,Expired,Unavailable} from '../settings-gateway.mjs';
export {Expired,Unavailable};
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
  const sealed=await vault({now});
  const accounts=settingsGateway({origin,transportProof,internalFetch,normalize,grants:sealed});
  return {
    ...accounts,
    async bind(session,accessToken) {
      await sealed.put(session,accessToken);
      try {await accounts.admit(session.subject,accessToken);}
      catch(err){sealed.forget(session);throw err;}
    },
    forget:sealed.forget,revokeOthers:sealed.revokeOthers,
  };
}
