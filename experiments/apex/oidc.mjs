import * as oidc from 'openid-client';

export const issuer = 'https://account.openurain.com';
export const apex = 'https://openurain.com';
export const callback = '/account/callback';
const scopes = 'openid profile email';

// Do not use forwarded hosts, browser-selected endpoints, reusable IdP cookies or a shared client.
export function codeFlow({clientId, secret, store, fixture}) {
  if (!clientId || !secret || (fixture && !/^https:\/\/127\.0\.0\.1:\d+$/.test(fixture.origin))) throw Error('not configured');
  const origin = fixture ? fixture.origin : apex;
  const authority = fixture ? fixture.issuer : issuer;
  if (fixture && !/^https:\/\/localhost:\d+$/.test(authority)) throw Error('invalid fixture');
  const metadata = {
    issuer: authority, authorization_endpoint: authority + '/oauth/v2/authorize',
    token_endpoint: authority + '/oauth/v2/token', jwks_uri: authority + '/oauth/v2/keys',
    userinfo_endpoint: authority + '/oidc/v1/userinfo',
  };
  const config = new oidc.Configuration(metadata, clientId, {
    id_token_signed_response_alg: 'RS256',
  }, oidc.ClientSecretBasic(secret));
  oidc.enableNonRepudiationChecks(config);
  config.timeout = 5;
  return {
    origin,
    async begin() {
      const state = oidc.randomState(), nonce = oidc.randomNonce();
      const verifier = oidc.randomPKCECodeVerifier();
      const url = oidc.buildAuthorizationUrl(config, {
        redirect_uri: origin + callback, response_type: 'code', scope: scopes, state, nonce,
        code_challenge: await oidc.calculatePKCECodeChallenge(verifier), code_challenge_method: 'S256',
      });
      return { url, cookie: await store.begin({state, nonce, verifier}) };
    },
    async finish(url, cookie, device) {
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
        !grant.access_token || grant.token_type.toLowerCase() !== 'bearer' || grant.refresh_token ||
        !Number.isFinite(grant.expires_in)) throw Error('invalid authorization');
      const info = await oidc.fetchUserInfo(config, grant.access_token, claims.sub);
      if (info.sub !== claims.sub || info.email_verified !== true) throw Error('unverified');
      const ttl = Math.floor(Math.min(1800, claims.exp - now, grant.expires_in));
      if (!(ttl > 0)) throw Error('stale identity');
      return { cookie: await store.create(claims.sub, ttl, device), ttl };
    },
  };
}
