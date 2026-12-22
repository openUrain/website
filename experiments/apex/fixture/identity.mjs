// Loopback automation only. No password, admin credential, external calls or real identity.
import { generateKeyPair, exportJWK, SignJWT } from 'jose';
import { calculatePKCECodeChallenge } from 'openid-client';
import { opaque } from '../store.mjs';

// ClientSecretBasic uses application/x-www-form-urlencoded before Base64.
const basic=parse=>{
  try {
    if(!parse?.startsWith('Basic '))return [];
    return atob(parse.slice(6)).split(':').map(part=>decodeURIComponent(part.replace(/\+/g,' ')));
  } catch {return [];}
};
const reply = (data, status = 200) => Response.json(data, {status, headers:{'cache-control':'no-store'}});
export const syntheticUser = { sub:'sample-01', name:'林澈', email:'lin@example.test', email_verified:true };
export async function fakeIssuer(origin, credentials) {
  const scope = 'openid profile email' + (credentials.persistent?' offline_access':'') + (credentials.projectId?
    ' urn:zitadel:iam:org:project:id:'+credentials.projectId+':aud urn:zitadel:iam:org:project:id:zitadel:aud':'');
  const {privateKey, publicKey} = await generateKeyPair('RS256');
  const key = {...await exportJWK(publicKey), alg:'RS256', kid:'test', use:'sig'};
  const codes = new Map(), tokens = new Map();
  let issued = 0;
  return {
    get count() { return issued; },
    async handle(request) {
      const url = new URL(request.url);
      const issuer = url.origin;
      const q = url.searchParams;
      if (url.pathname === '/oauth/v2/keys') return reply({keys:[key]});
      if (url.pathname === '/oauth/v2/authorize' && request.method === 'GET') {
        if(q.get('response_type') !== 'code' || q.get('client_id') !== credentials.clientId ||
          q.get('redirect_uri') !== origin+'/account/callback' || !q.get('state') || !q.get('nonce') ||
          q.get('scope') !== scope || q.get('code_challenge_method') !== 'S256' || !q.get('code_challenge')) return reply({},400);
        const code=opaque();
        codes.set(code, {nonce:q.get('nonce'), challenge:q.get('code_challenge'), issued:Date.now()});
        const target = new URL('/account/callback',origin);
        target.search = new URLSearchParams({code,state:q.get('state')});
        issued++;
        return new Response(null,{status:302,headers:{location:target.href,'cache-control':'no-store'}});
      }
      if(url.pathname === '/oauth/v2/token' && request.method === 'POST') {
        const body = await request.formData();
        const item = codes.get(body.get('code')); codes.delete(body.get('code'));
        const [id,secret,...bad]=basic(request.headers.get('authorization'));
        if(credentials.persistent && body.get('grant_type')==='refresh_token'){
          if(id!==credentials.clientId || secret!==credentials.secret || bad.length ||
             body.get('refresh_token')!==credentials.current)return reply({error:'invalid_grant'},400);
          credentials.current=opaque();
          const renewed=await new SignJWT({client_id:id}).setProtectedHeader({alg:'RS256',kid:'test',typ:'at+jwt'})
            .setIssuer(issuer).setAudience(credentials.projectId).setSubject(syntheticUser.sub)
            .setIssuedAt().setJti(opaque()).setExpirationTime('10m').sign(privateKey);
          return reply({access_token:renewed,refresh_token:credentials.current,token_type:'Bearer',expires_in:600,scope});
        }
        if(!item || Date.now()-item.issued>60000 || bad.length || id!==credentials.clientId || secret!==credentials.secret ||
          body.get('redirect_uri')!==origin+'/account/callback' ||
          body.get('grant_type')!=='authorization_code' ||
          await calculatePKCECodeChallenge(body.get('code_verifier')) !== item.challenge) return reply({error:'invalid_grant'},400);
        const access_token=credentials.projectId ? await new SignJWT({client_id:credentials.clientId})
          .setProtectedHeader({alg:'RS256',kid:'test',typ:'at+jwt'}).setIssuer(issuer)
          .setAudience([credentials.projectId,credentials.clientId]).setSubject(syntheticUser.sub)
          .setIssuedAt().setJti(opaque()).setExpirationTime('10m').sign(privateKey) : opaque();
        tokens.set(access_token,Date.now());
        const id_token=await new SignJWT({nonce:item.nonce}).setProtectedHeader({alg:'RS256',kid:'test'})
          .setIssuer(issuer).setAudience(credentials.clientId).setSubject(syntheticUser.sub).setIssuedAt().setExpirationTime('30m').sign(privateKey);
        if(credentials.persistent)credentials.current=opaque();
        return reply({access_token, refresh_token:credentials.current,id_token, token_type:'Bearer', expires_in:1800, scope});
      }
      if(url.pathname === '/oidc/v1/userinfo') {
        const token=request.headers.get('authorization')?.match(/^Bearer (.+)$/i)?.[1];
        const time=tokens.get(token);tokens.delete(token);
        if(time && Date.now()-time<60000) return reply(syntheticUser);
      }
      return reply({},404);
    }
  };
}
