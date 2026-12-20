import {test} from 'node:test';
import assert from 'node:assert/strict';
import identity from './identity-route.mjs';
import {apexOrigin} from './bridge.mjs';
import {authorityOrigin} from './authority.mjs';

const id='10000000001',aud='10000000002',callback='https://console.openurain.com/auth/callback';
const scope='openid urn:zitadel:iam:org:project:id:'+aud+':aud';
const common={
  APEX_AUTHORITY_ENABLED:'1', APEX_AUTHORITY_WEB_CLIENT_ID:'10000000003',
  APEX_AUTHORITY_NATIVE_CLIENT_ID:'10000000004', APEX_AUTHORITY_ZIBBLU_DESKTOP_CLIENT_ID:'10000000005',
};
const enabled={...common,APEX_AUTHORITY_CONSOLE_CLIENT_ID:id,APEX_AUTHORITY_CONSOLE_AUDIENCE:aud};
const request=(change={})=>new Request(apexOrigin+'/oauth/v2/authorize?'+new URLSearchParams({
  client_id:id,redirect_uri:callback,scope,response_type:'code',code_challenge_method:'S256',
  code_challenge:'s'.repeat(43),state:'opaque',nonce:'browser',...change,
}));
const ticket=()=>new Request(apexOrigin+'/ui/v2/login/callback?ticket=short-lived-ticket');
const disabled=[common,{...enabled,APEX_AUTHORITY_CONSOLE_AUDIENCE:''},
  {...enabled,APEX_AUTHORITY_CONSOLE_CLIENT_ID:'wrong'},
  ...['APEX_AUTHORITY_NATIVE_CLIENT_ID','APEX_AUTHORITY_WEB_CLIENT_ID','APEX_AUTHORITY_ZIBBLU_DESKTOP_CLIENT_ID',
    'APEX_AUTHORITY_CONSOLE_AUDIENCE'].map(field=>({...enabled,[field]:id}))];

test('Console needs its own application, exact audience, HTTPS callback and S256',async()=>{
  let count=0;
  const binding={fetch(upstream){
    count++;
    assert.equal(upstream.url,request().url.replace(apexOrigin,authorityOrigin));
    assert.equal(upstream.headers.has('cookie'),false);
    assert.equal(upstream.headers.has('authorization'),false);
    return Response.redirect(apexOrigin+'/ui/v2/login/login?authRequest=synthetic');
  }};
  const check=(req,env=enabled)=>identity.fetch(req,{...env,APEX_AUTHORITY_ORIGIN:binding});
  for(const env of disabled)assert.equal((await check(request(),env)).status,400);
  for(const change of [
    {client_id:common.APEX_AUTHORITY_WEB_CLIENT_ID},{client_id:common.APEX_AUTHORITY_NATIVE_CLIENT_ID},
    {redirect_uri:apexOrigin+'/account/callback'},{redirect_uri:callback+'/'},{redirect_uri:callback+'?other=1'},
    {redirect_uri:'http://console.openurain.com/auth/callback'},{scope:'openid'},{scope:scope+' offline_access'},
    {scope:scope.replace(aud,id)},{response_type:'token'},{code_challenge_method:'plain'},
    {state:''},{nonce:''},{code_challenge:'short'},
  ])assert.equal((await check(request(change))).status,400);
  assert.equal((await check(new Request(request().url+'&client_id='+id))).status,400);
  assert.equal(count,0);
  const r=await check(request());
  assert.equal(r.status,302);
  assert.equal(r.headers.get('location'),'/ui/v2/login/login?authRequest=synthetic');
  assert.equal(count,1);
});
test('only a validated Account continuation can return the browser to Console',async()=>{
  const proof='?code=synthetic&state=opaque&iss='+encodeURIComponent(apexOrigin);
  const check=(location,env=enabled,req=ticket())=>identity.fetch(req,{...env,
    APEX_AUTHORITY_ORIGIN:{fetch:()=>new Response(null,{status:303,headers:{location}})}});
  for(const env of disabled)assert.equal((await check(callback+proof,env)).status,503);
  for(const location of [callback,callback+'?code=x',callback+'?state=y',callback+proof+'&state=duplicate',
    callback+proof.replace('openurain.com','example.invalid'),callback+'/'+proof,
    callback.replace('https:','http:')+proof,callback.replace('https:','')+proof,
    callback.replace('console.','other.')+proof])assert.equal((await check(location)).status,503);
  assert.equal((await check(callback+proof,enabled,request())).status,503);
  const r=await check(callback+proof+'&ignored=1');
  assert.equal(r.status,303);
  assert.equal(r.headers.get('location'),callback+proof);
  assert.equal(r.headers.get('referrer-policy'),'no-referrer');
  assert.match(r.headers.get('cache-control'),/no-store/);
});
test('Console is never a public native exchange or refresh client',async()=>{
  let calls=0;
  const env={...enabled,APEX_OIDC_MACHINE_ORIGIN:{fetch(){calls++;return new Response('');}}};
  for(const [path,data] of [['token',{grant_type:'authorization_code',code:'empty',
    redirect_uri:callback,code_verifier:'v'.repeat(43)}],['token',{grant_type:'refresh_token',refresh_token:'test'}],
    ['revoke',{token:'test',token_type_hint:'access_token'}]]){
    const r=await identity.fetch(new Request(apexOrigin+'/oauth/v2/'+path,{
      method:'POST',body:new URLSearchParams({...data,client_id:id})}),env);
    assert.equal(r.status,400);
  }
  assert.equal(calls,0);
});
