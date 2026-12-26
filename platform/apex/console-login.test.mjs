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

test('Console offline access requires the private rollout flag and exact audience', async()=>{
  const persistent=scope.replace('openid ', 'openid offline_access ');
  const env={...enabled,APEX_AUTHORITY_ORIGIN:{fetch:()=>Response.redirect(apexOrigin+'/ui/v2/login/login?authRequest=synthetic')}};
  assert.equal((await identity.fetch(request({scope:persistent}),env)).status,400);
  env.APEX_CONSOLE_PERSISTENT='1';
  assert.equal((await identity.fetch(request({scope:persistent}),env)).status,302);
  assert.equal((await identity.fetch(request({scope:persistent+' profile'}),env)).status,400);
  assert.equal((await identity.fetch(request({scope:persistent.replace(aud,id)}),env)).status,400);
});

test('direct /login uses website flow, reload continues only the current history entry',async()=>{
  const {runInNewContext}=await import('node:vm');
  const get=(path,options)=>identity.fetch(new Request(apexOrigin+path,options),enabled);
  assert.equal((await get('/login?next=x')).status,400);
  assert.equal((await get('/login',{method:'POST'})).status,405);
  const page=await get('/login');
  assert.equal(page.status,200);
  const html=await page.text();
  const [,nonce,script]=html.match(/<script nonce="([a-f0-9]+)">([\s\S]+?)<\/script>/);
  const csp=page.headers.get('content-security-policy');
  assert.ok(csp.includes("'nonce-"+nonce+"'") && csp.includes("form-action 'self'"));
  assert.match(html, /<form[^>]+method="post" action="\/account\/login"/);
  assert.doesNotMatch(html, /sessionStorage|继续登录/);
  for(const [ref,signedIn,token,destination] of [
    [null,true,null,'/'],[null,false,'a'.repeat(64),'POST'],[null,undefined,'a'.repeat(64),'POST'],
    ['tab_A',false,null,'/ui/v2/login/login?authRequest=tab_A'],
    ['tab_B',true,null,'/ui/v2/login/login?authRequest=tab_B'],
    ['https://example.invalid',false,'bad','/account'],[null,false,null,'/account'],
  ]){
    const actions=[],visits=[];
    const form={elements:{csrf:{value:''}},requestSubmit(){actions.push('POST')}};
    await runInNewContext(script,{history:{state:{loginRequest:ref}},location:{replace:path=>actions.push(path)},AbortSignal,
      document:{getElementById:()=>form},
      DOMParser:class {parseFromString(){return {querySelector:()=>token?{value:token}:null}}},
      fetch:async(path,options)=>{
        visits.push([path,options.credentials,options.redirect,options.cache]);
        if(path==='/account/presence'&&signedIn===undefined)throw Error('presence unavailable');
        return path==='/account/presence'?Response.json({signedIn}):new Response('fixture');
      }});
    assert.deepEqual(actions,[destination]);
    if(destination==='POST')assert.equal(form.elements.csrf.value,token);
    assert.deepEqual(visits, (destination.startsWith('/ui/')?[]:signedIn?['/account/presence']:['/account/presence','/account'])
      .map(path=>[path,'same-origin','error','no-store']));
  }
});

test('Windows clients retain their Gateway audience without sharing callbacks or Console exchange',async()=>{
  const market='urn:zitadel:iam:org:project:id:20000000001:aud';
  const gateway='urn:zitadel:iam:org:project:id:'+aud+':aud';
  const seen=[];
  const env={...enabled,APEX_CONSOLE_PERSISTENT:'1',APEX_AUTHORITY_ORIGIN:{fetch(upstream){
    const {searchParams:q}=new URL(upstream.url);
    seen.push([q.get('client_id'),q.get('redirect_uri'),q.get('scope')]);
    return Response.redirect(apexOrigin+'/ui/v2/login/login?authRequest=synthetic');
  }},APEX_OIDC_MACHINE_ORIGIN:{fetch(){
    return Response.json({token_type:'Bearer'});
  }}};
  const products=[
    [env.APEX_AUTHORITY_NATIVE_CLIENT_ID,'http://127.0.0.1:18711/callback','openid profile email offline_access '+market+' '+gateway],
    [env.APEX_AUTHORITY_ZIBBLU_DESKTOP_CLIENT_ID,'http://127.0.0.1:18712/callback','openid email offline_access '+gateway],
  ];
  for(const [client_id,redirect_uri,scope] of products){
    const start=change=>identity.fetch(request({client_id,redirect_uri,scope,...change}),env);
    assert.equal((await start()).status,302);
    assert.equal((await start({redirect_uri:callback})).status,400);
    assert.equal((await start({client_id:id})).status,400);
    assert.equal((await start({redirect_uri:products.find(row=>row[0]!==client_id)[1]})).status,400);
    const token=body=>identity.fetch(new Request(apexOrigin+'/oauth/v2/token',{
      method:'POST',body:new URLSearchParams({client_id,...body})}),env);
    assert.equal((await token({grant_type:'refresh_token',refresh_token:'synthetic'})).status,200);
    assert.equal((await token({grant_type:'refresh_token',client_id:id,refresh_token:'synthetic'})).status,400);
  }
  assert.deepEqual(seen,products);
});