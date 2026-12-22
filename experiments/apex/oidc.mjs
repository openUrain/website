import * as oidc from 'openid-client';
import {createRemoteJWKSet, jwtVerify, customFetch} from 'jose';
const dns = /^https:\/\/(?:[a-z0-9-]+(?:\.[a-z0-9-]+)*\.invalid|localhost|127\.0\.0\.1)(?::\d+)?$/;
export function labOrigin(value) {
  if (typeof value !== 'string' || !dns.test(value) || new URL(value).origin !== value) throw Error('invalid lab origin');
  return value;
}

export const issuer = 'https://account.openurain.com';
export const apex = 'https://openurain.com';
export const callback = '/account/callback';
const scopes = 'openid profile email';

// Do not use forwarded hosts, browser-selected endpoints, reusable IdP cookies or a shared client.
export function codeFlow({clientId, secret, store, fixture, lab, production}) {
  if (!clientId || !secret || (fixture && !/^https:\/\/127\.0\.0\.1:\d+$/.test(fixture.origin))) throw Error('not configured');
  if(lab && (fixture || typeof lab.bind!=='function' || typeof lab.identityFetch!=='function' ||
    !/^[0-9]{1,24}$/.test(lab.projectId))) throw Error('invalid laboratory');
  if(production && (lab || fixture || typeof production.admit!=='function' ||
    typeof production.identityFetch!=='function' || !/^[0-9]{1,24}$/.test(production.projectId)))
    throw Error('invalid production binding');
  const privateAuthority=lab || production;
  const origin = lab?labOrigin(lab.origin):fixture ? fixture.origin : apex;
  const authority = lab?labOrigin(lab.issuer):fixture ? fixture.issuer : (production?.issuer ?? issuer);
  if(production && ![issuer,apex].includes(authority)) throw Error('invalid production issuer');
  if(origin===authority && !(production && authority===apex)) throw Error('invalid laboratory');
  const rolling=production?.persistent===true && authority===apex;
  const scope=privateAuthority?scopes+(rolling?' offline_access':'')+' urn:zitadel:iam:org:project:id:'+privateAuthority.projectId+':aud urn:zitadel:iam:org:project:id:zitadel:aud':scopes;
  if (fixture && !/^https:\/\/localhost:\d+$/.test(authority)) throw Error('invalid fixture');
  const metadata = {
    issuer: authority, authorization_endpoint: authority + '/oauth/v2/authorize',
    token_endpoint: authority + '/oauth/v2/token', jwks_uri: authority + '/oauth/v2/keys',
    userinfo_endpoint: authority + '/oidc/v1/userinfo',
  };
  const config = new oidc.Configuration(metadata, clientId, {
    id_token_signed_response_alg: 'RS256',
  }, oidc.ClientSecretBasic(secret));
  if(privateAuthority) {
    const allowed=new Set(['POST '+metadata.token_endpoint,'GET '+metadata.jwks_uri,'GET '+metadata.userinfo_endpoint]);
    config[oidc.customFetch]=(url,options)=>{
      if(!allowed.has((options.method||'GET').toUpperCase()+' '+String(url)))throw Error('non-allowlisted identity endpoint');
      return privateAuthority.identityFetch(url,{...options,credentials:'omit',redirect:'error',cache:'no-store'});
    };
  }
  const keys=privateAuthority?createRemoteJWKSet(new URL(metadata.jwks_uri),{
    [customFetch]:config[oidc.customFetch],timeoutDuration:4500,
  }):null;
  oidc.enableNonRepudiationChecks(config);
  config.timeout = 5;
  return {
    origin,authority,atomicRotation:Boolean(production),
    async refresh(subject,refreshToken) {
      if(!rolling)throw Error('refresh disabled');
      const grant=await oidc.refreshTokenGrant(config,refreshToken);
      const at=Math.floor(Date.now()/1000);
      if(!grant.access_token || grant.token_type?.toLowerCase()!=='bearer' ||
        !Number.isFinite(grant.expires_in) || grant.expires_in<=0)throw Error('invalid renewal');
      const {payload}=await jwtVerify(grant.access_token,keys,{
        issuer:authority,audience:production.projectId,algorithms:['RS256'],subject,
        requiredClaims:['jti','iat','exp','client_id'],
      });
      if(payload.client_id!==clientId || typeof payload.jti!=='string'|| !payload.jti ||
          !Number.isFinite(payload.iat)||payload.iat>at+30||payload.iat<at-330||
          ['nonce','at_hash','c_hash','azp','auth_time'].some(k=>k in payload))throw Error('invalid grant');
      return {accessToken:grant.access_token,refreshToken:grant.refresh_token||refreshToken,
        accessUntil:Math.floor(Math.min(payload.exp,at+grant.expires_in))};
    },
    async begin() {
      const state = oidc.randomState(), nonce = oidc.randomNonce();
      const verifier = oidc.randomPKCECodeVerifier();
      const url = oidc.buildAuthorizationUrl(config, {
        redirect_uri: origin + callback, response_type: 'code', scope, state, nonce,
        code_challenge: await oidc.calculatePKCECodeChallenge(verifier), code_challenge_method: 'S256',
      });
      return { url, cookie: await store.begin({state, nonce, verifier}) };
    },
    async finish(url, cookie, device, previousCookie) {
      const q = url.searchParams;
      if (url.origin !== origin || url.pathname !== callback ||
        ['code', 'state'].some(key => q.getAll(key).length !== 1 || !q.get(key)) ||
        q.has('error') || q.has('id_token') || q.has('access_token') ||
        (q.has('iss') && (q.getAll('iss').length !== 1 || q.get('iss') !== authority))) throw Error('invalid callback');
      const tx = await store.consume(cookie, q.get('state'));
      if (!tx) throw Error('expired or consumed');
      const grant = await oidc.authorizationCodeGrant(config, url, {
        expectedState: tx.state, expectedNonce: tx.nonce, pkceCodeVerifier: tx.verifier, idTokenExpected: true,
      });
      const claims = grant.claims();
      const now = Math.floor(Date.now()/1000);
      if (!claims || claims.iss !== authority || !claims.sub || claims.nonce !== tx.nonce ||
        (claims.azp && claims.azp !== clientId) ||
        !(claims.aud === clientId || (Array.isArray(claims.aud) && claims.aud.includes(clientId) && claims.azp === clientId)) ||
        claims.iat > now + 30 || claims.iat < now - 330 ||
        !grant.access_token || grant.token_type.toLowerCase() !== 'bearer' || Boolean(grant.refresh_token)!==rolling ||
        !Number.isFinite(grant.expires_in)) throw Error('invalid authorization');
      let tokenExpiry=now+grant.expires_in;
      if(privateAuthority) {
        const {payload}=await jwtVerify(grant.access_token,keys,{
          issuer:authority,audience:privateAuthority.projectId,algorithms:['RS256'],subject:claims.sub,
          requiredClaims:['jti','iat','exp','client_id'],
        });
        if(payload.client_id!==clientId || typeof payload.jti!=='string' || !payload.jti ||
           !Number.isFinite(payload.iat) || payload.iat>now+30 || payload.iat<now-330) throw Error('invalid access grant');
        tokenExpiry=Math.min(tokenExpiry,payload.exp);
      }
      const info = await oidc.fetchUserInfo(config, grant.access_token, claims.sub);
      if (info.sub !== claims.sub || info.email_verified !== true) throw Error('unverified');
      const ttl = Math.floor(Math.min(1800,Math.min(claims.exp,tokenExpiry) - Date.now()/1000));
      if (!(ttl > 0)) throw Error('stale identity');
      if(production) {
        await production.admit(claims.sub,grant.access_token);
        return store.rotate(previousCookie,claims.sub,{expires:now+ttl,device,accessToken:grant.access_token,refreshToken:grant.refresh_token});
      }
      const created=await store.create(claims.sub,ttl,device);
      if(lab) {
        try {await lab.bind(await store.session(created),grant.access_token);}
        catch {await store.logout(created); throw Error('settings unavailable');}
      }
      return {cookie:created,ttl};
    },
  };
}
