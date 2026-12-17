import assert from 'node:assert/strict';
import {test} from 'node:test';
import {randomBytes} from 'node:crypto';
import route from './identity-route.mjs';
import account from './account-route.mjs';
import {apexOrigin, privateOrigin} from './bridge.mjs';
import {authorityIngressContract} from './authority-ingress.mjs';

const login='/ui/v2/login/';
const env={APEX_AUTHORITY_ENABLED:'1',APEX_SECURITY_UI_ENABLED:'1',APEX_ENROLLMENT_UI_ENABLED:'1',
  APEX_AUTHORITY_WEB_CLIENT_ID:'300',APEX_AUTHORITY_NATIVE_CLIENT_ID:'600'};
const req=(path,init={},cf={colo:'AMS'})=>Object.assign(new Request(apexOrigin+path,init),{cf});
test('only managed, signed credential requests reach the intended private listener',async()=>{
  const bytes=randomBytes(32);
  const marker=await authorityIngressContract(bytes);
  let calls=0,counts=0;
  const bindings={...env,APEX_AUTHORITY_INGRESS_KEY:bytes.toString('base64url'),
    ACCOUNT_FORM_LIMIT:{async limit({key}){assert.equal(key,'192.0.2.17');return {success:++counts===1};}},
    APEX_AUTHORITY_ORIGIN:{async fetch(r){
      calls++;
      const url=new URL(r.url);
      assert.equal(url.host,'apex-authority.openurain.internal:19553');
      for(const header of ['x-forwarded-for','cf-connecting-ip','x-real-ip','authorization'])assert.equal(r.headers.has(header),false);
      assert.equal(r.headers.get('cookie'),'__Host-ou_csrf=abcd');
      assert.equal((await marker.verify(r.headers.get('x-openurain-authority-ingress'),{
        method:r.method,path:url.pathname,body:new Uint8Array(await r.arrayBuffer())}))?.ip,'192.0.2.17');
      return new Response('ok');
    }}};
  const headers={origin:apexOrigin,'content-type':'application/x-www-form-urlencoded',
    'x-forwarded-for':'192.0.2.151',cookie:'__Host-ou_csrf=abcd; __Host-urain=hidden',
    'x-openurain-authority-ingress':'client-marker'};
  const post=(extras,cf)=>req(login+'login',{method:'POST',headers:{...headers,...extras},body:'csrf_token=abcd'},cf);
  const ip={'cf-connecting-ip':'192.0.2.17'};
  for(const blocked of [post({}),post(ip,{colo:'AMS',worker:{upstream_zone:'example.invalid'}}),
    post({...ip,'cf-worker':'example.invalid'}),post({...ip,'x-real-ip':'192.0.2.1'}),
    post({'cf-connecting-ip':'2a06:98c0:3600::103'})])assert.equal((await route.fetch(blocked,bindings)).status,403);
  assert.equal((await route.fetch(post(ip),bindings)).status,200);
  assert.equal((await route.fetch(req(login+'register',{headers:{...headers,...ip}}),bindings)).status,200);
  assert.equal((await route.fetch(post(ip),bindings)).status,429);
  assert.equal(calls,2);
  assert.equal(counts,2);
});
test('only the configured handoff is localized and no unbound credentials or administrative URLs are routed',async()=>{
  for(const p of ['/admin','/ui/v2/login/account','/internal/ops','/oauth/v2/introspect','/ui/v2/login/healthz']){
    assert.equal((await route.fetch(req(p),env)).status,404);
  }
  const u=new URL(apexOrigin+'/oauth/v2/authorize');
  u.search=new URLSearchParams({client_id:'300',redirect_uri:apexOrigin+'/account/callback',
    state:'d',nonce:'n',code_challenge:'a'.repeat(43),code_challenge_method:'S256',scope:'openid',response_type:'code'});
  for(const [location,expected] of [[apexOrigin+login+'login?authRequest=valid',302],
    ['https://account.openurain.com'+login+'login?authRequest=valid',503],
    ['https://other.invalid'+login+'login?authRequest=valid',503],['https://account.openurain.com'+login+'login?authRequest=abc&next=abc',503]]){
    const r=await route.fetch(new Request(u),{...env,APEX_AUTHORITY_ORIGIN:{fetch:()=>Response.redirect(location)}});
    assert.equal(r.status,expected);
    if(expected===302)assert.equal(r.headers.get('location'),login+'login?authRequest=valid');
  }
  const start=await route.fetch(req(login+'login'),env);
  assert.equal(start.headers.get('location'),'/account');
  assert.match(start.headers.get('cache-control'),/no-store/);
});
test('direct settings require the new issuer, never fall back to the old bridge',async()=>{
  let calls=0;
  const bindings={APEX_ACCOUNT_ROUTE_ENABLED:'1',APEX_BFF_ORIGIN:{async fetch(r){
    calls++;assert.equal(r.url,privateOrigin+'/account');return new Response('ok');
  }}};
  assert.equal((await account.fetch(req('/account'),bindings)).status,503);
  bindings.APEX_ACCOUNT_ISSUER_MODE='apex';
  assert.equal((await account.fetch(req('/account'),bindings)).status,200);
  bindings.APEX_ACCOUNT_BRIDGE=bindings.APEX_BFF_ORIGIN;
  assert.equal((await account.fetch(req('/account'),bindings)).status,503);
  assert.equal(calls,1);
});

test('profile logout clears device credentials only after the settings service validates CSRF',async()=>{
  const run=async ok=>{
    const env={APEX_ACCOUNT_ROUTE_ENABLED:'1',APEX_ACCOUNT_ISSUER_MODE:'apex',APEX_BFF_ORIGIN:{
      fetch:async()=>ok?new Response(null,{status:303,headers:{location:'/account?message=logout'}}):new Response(null,{status:403})
    }};
    return account.fetch(req('/account/logout',{method:'POST',body:'csrf=example'}),env);
  };
  const good=await run(true);
  assert.equal(good.status,303);
  for(const name of ['__Host-ou_login_sid','__Host-ou_csrf']){
    assert.ok(good.headers.getSetCookie().includes(name+'=; Path=/; Secure; HttpOnly; SameSite=Lax; Max-Age=0'));
  }
  const denied=await run(false);
  assert.equal(denied.status,403);
  assert.equal(denied.headers.has('set-cookie'),false);
});

test('standalone recovery and verification preserve only the two fixed entry notices',async()=>{
  for (const [query,expected] of [
    ['notice=verified','/account/?message=verified'],
    ['notice=password_reset','/account/?message=password_reset'],
    ['notice=unknown','/account'],
    ['notice=verified&notice=password_reset','/account'],
    ['notice=verified&next=https://example.invalid','/account'],
  ]){
    const response=await route.fetch(req(login+'login?'+query),env);
    assert.equal(response.status,303);
    assert.equal(response.headers.get('location'),expected);
    assert.match(response.headers.get('cache-control'),/no-store/);
  }
});
