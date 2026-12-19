import {test} from 'node:test';
import assert from 'node:assert/strict';
import pages,{originalVisitor} from './composition.mjs';
import authority from './authority-worker.mjs';
import identity from './identity-route.mjs';
import native from './machine-worker.mjs';
import {apexOrigin} from './bridge.mjs';
import {authorityOrigin,machineOrigin} from './authority.mjs';
import {authorityIngressContract,ingressKey} from './authority-ingress.mjs';
const key=Buffer.alloc(32,7).toString('base64url');
const env={APEX_AUTHORITY_ENABLED:'1',APEX_INGRESS_VERIFIED:'1',APEX_ACCOUNT_ISSUER_MODE:'apex',
  APEX_AUTHORITY_INGRESS_KEY:key,APEX_AUTHORITY_WEB_CLIENT_ID:'123',APEX_AUTHORITY_NATIVE_CLIENT_ID:'456'};
const make=(path,options={},cf={colo:'SIN'})=>Object.assign(new Request(apexOrigin+path,options),{cf});
const discovery='/.well-known/openid-configuration';
const login='/ui/v2/login/login';
const post=(path,headers)=>make(path,{method:'POST',body:new URLSearchParams({csrf:'synthetic'}),headers:{origin:apexOrigin,...headers}});
test('Pages composition is inert by default, static untouched, and refuses foreign-host authority',async()=>{
  const assets={fetch:r=>new Response(new URL(r.url).pathname,{headers:{'cache-control':'public,max-age=300'}})};
  const get=await pages.fetch(make('/products'),{...env,ASSETS:assets});
  assert.equal(await get.text(),'/products');
  assert.equal(get.headers.get('cache-control'),'public,max-age=300');
  assert.equal((await pages.fetch(make(discovery),{ASSETS:assets})).status,404);
  assert.equal((await pages.fetch(new Request('https://other.invalid'+discovery),env)).status,404);
  assert.equal((await pages.fetch(make(discovery),{...env,APEX_ACCOUNT_ISSUER_MODE:undefined})).status,503);
  assert.equal((await pages.fetch(make('/account/presence'),{ASSETS:assets})).status,200);
});
test('Pages accepts only canonical managed direct visitor evidence; never uses forwarding aliases',()=>{
  const req=headers=>make(login,{headers});
  assert.equal(originalVisitor(req({'cf-connecting-ip':'2001:0db8::1','x-forwarded-for':'192.0.2.9'})),'2001:db8::1');
  // A direct Worker request can also include Cloudflare's X-Real-IP alias.
  assert.equal(originalVisitor(req({'cf-connecting-ip':'192.0.2.9','x-real-ip':'192.0.2.9',
    'x-forwarded-for':'192.0.2.10','x-openurain-real-ip':'192.0.2.11'})),'192.0.2.9');
  assert.equal(originalVisitor(req({'cf-connecting-ip':'2001:db8::1','x-real-ip':'2001:0db8::1'})),'2001:db8::1');
  assert.equal(originalVisitor(req({'x-real-ip':'192.0.2.9'})),null);
  for(const headers of [
    {'x-forwarded-for':'192.0.2.9'}, {'cf-connecting-ip':'192.0.2.9, 192.0.2.10'},
    {'cf-connecting-ip':'2a06:98c0:3600:0:0:0:0:0103'}, {'cf-connecting-ip':'192.0.2.9','cf-worker':'zone.invalid'},
    {'cf-connecting-ip':'192.0.2.9','x-real-ip':'192.0.2.8'}, {'cf-connecting-ip':'192.0.2.9','cf-connecting-ipv6':'2001:db8::1'},
  ])assert.equal(originalVisitor(req(headers)),null);
  assert.equal(originalVisitor(make(login,{headers:{'cf-connecting-ip':'192.0.2.9'}},{colo:'SIN',worker:{upstream_zone:'example.invalid'}})),null);
  assert.equal(originalVisitor(new Request(apexOrigin+login,{headers:{'cf-connecting-ip':'192.0.2.9'}})),null);
});
test('Pages signs exact body, private authority verifies it, and machine is independently scoped',async()=>{
  const seen=[];
  const wire={...env,APEX_AUTHORITY_ORIGIN:{async fetch(request){
    const url=new URL(request.url);
    assert.equal(url.origin,authorityOrigin);
    seen.push(url.pathname);
    for(const h of ['cf-connecting-ip','x-forwarded-for','x-real-ip','cf-worker'])assert.equal(request.headers.has(h),false);
    if(url.pathname===login){
      const checker=await authorityIngressContract(ingressKey(key));
      const receipt=await checker.verify(request.headers.get('x-openurain-authority-ingress'),{
        method:request.method,path:url.pathname,body:new Uint8Array(await request.arrayBuffer()),
      });
      assert.equal(receipt?.ip,'192.0.2.9');
      return new Response('<form></form>',{headers:{'content-type':'text/html','content-security-policy':"frame-ancestors 'none'"}});
    }
    return Response.json({issuer:apexOrigin});
  }},APEX_OIDC_MACHINE_ORIGIN:{fetch(request){
    assert.equal(request.url,machineOrigin+'/oauth/v2/revoke');
    assert.equal(request.headers.has('cookie'),false);
    assert.equal(request.headers.has('x-openurain-authority-ingress'),false);
    seen.push('native revoke');
    return new Response('');
  }}};
  const options={...env,APEX_AUTHORITY_RELAY:{fetch:r=>authority.fetch(r,wire)},APEX_MACHINE_RELAY:{fetch:r=>native.fetch(r,wire)}};
  assert.equal((await pages.fetch(make(discovery),options)).status,200);
  assert.equal((await pages.fetch(post(login,{'cf-connecting-ip':'192.0.2.9','x-openurain-authority-ingress':'untrusted','x-forwarded-for':'192.0.2.10'}),options)).status,200);
  assert.equal((await pages.fetch(post(login,{}),options)).status,403);
  assert.equal((await pages.fetch(post(login,{'cf-connecting-ip':'192.0.2.9'}),{...options,APEX_INGRESS_VERIFIED:'0'})).status,503);
  assert.equal((await native.fetch(new Request(machineOrigin+login,{method:'POST'}),wire)).status,404);
  assert.equal((await authority.fetch(new Request(authorityOrigin+'/oauth/v2/revoke',{method:'POST'}),wire)).status,404);
  assert.equal((await authority.fetch(new Request(authorityOrigin+login,{method:'POST',headers:{origin:apexOrigin},
    body:new URLSearchParams({csrf:'synthetic'})}),wire)).status,503);
  const revoke={method:'POST',body:new URLSearchParams({client_id:'456',token:'synthetic',token_type_hint:'refresh_token'})};
  assert.equal((await pages.fetch(make('/oauth/v2/revoke',revoke),options)).status,200);
  assert.deepEqual(seen,[discovery,login,'native revoke']);
});
test('scoped security and enrollment use exact signed methods across Pages and private authority',async()=>{
  const paths='/ui/v2/login/';
  const opts={...env,APEX_SECURITY_UI_ENABLED:'1',APEX_ENROLLMENT_UI_ENABLED:'1'};
  const checker=await authorityIngressContract(ingressKey(key));
  const receipts=[];
  const wire={...opts,APEX_AUTHORITY_ORIGIN:{async fetch(request){
    const url=new URL(request.url);
    const part=url.pathname.slice(paths.length);
    const marker=request.headers.get('x-openurain-authority-ingress');
    const query=Object.fromEntries(url.searchParams);
    assert.equal(query.email,undefined);
    if(part==='security')assert.equal(marker,null);
    else if(part==='login'&&!marker)assert.equal(request.method,'GET');
    else {
      const body=new Uint8Array(await request.arrayBuffer());
      const verdict=await checker.verify(marker,{method:request.method,path:url.pathname,body});
      assert.equal(verdict?.ip,'192.0.2.9');
      assert.equal(request.method==='GET',body.length===0);
    }
    receipts.push([request.method,part,query,Boolean(marker)]);
    if(part==='logout'&&request.method==='POST')return new Response(null,{status:302,headers:{
      location:paths+'login?notice=logged_out&authRequest=untrusted',
      'set-cookie':'__Host-ou_login_sid=; Path=/; Secure; HttpOnly; SameSite=Lax; Max-Age=0',
    }});
    if(part==='verify-email'&&request.method==='POST')return new Response(null,{status:302,headers:{
      location:paths+'login?notice=verified&authRequest=fixture&email=remove',
    }});
    return new Response('<form></form>',{headers:{'content-type':'text/html','content-security-policy':"frame-ancestors 'none'"}});
  }}};
  const invoke=(part,init={},config=opts,cf={colo:'SIN'})=>pages.fetch(make(paths+part,init,cf),{
    ...config,ASSETS:{fetch:()=>new Response(null,{status:404})},APEX_AUTHORITY_RELAY:{fetch:r=>authority.fetch(r,{...wire,APEX_ENROLLMENT_UI_ENABLED:config.APEX_ENROLLMENT_UI_ENABLED})},
  });
  const ven={headers:{'cf-connecting-ip':'192.0.2.9','x-openurain-authority-ingress':'caller marker ignored'}};
  const submit=(via={})=>({method:'POST',headers:{...ven.headers,origin:apexOrigin,...via},body:new URLSearchParams({csrf:'fixture'})});
  assert.equal((await invoke('security',{},env)).status,404);
  assert.equal((await invoke('register',ven,env)).status,404);
  assert.equal((await invoke('login',{},opts,{})).status,200);
  assert.deepEqual(receipts.at(-1),['GET','login',{},false]);
  assert.equal((await invoke('register',{},opts,{})).status,403);
  assert.equal((await invoke('verify-email',ven,{...opts,APEX_INGRESS_VERIFIED:'0'})).status,503);
  assert.equal((await invoke('security?email=private',ven)).status,200);
  assert.deepEqual(receipts.at(-1),['GET','security',{},false]);
  for(const part of ['login','register','verify-email']){
    assert.equal((await invoke(part+'?authRequest=fixture&email=private',ven)).status,200);
    assert.deepEqual(receipts.at(-1),['GET',part,{authRequest:'fixture'},true]);
  }
  assert.equal((await invoke('security/change-password',ven)).status,405);
  assert.equal((await invoke('security/revoke-sessions',submit({origin:'https://other.invalid'}))).status,403);
  for(const part of ['security/change-password','security/revoke-sessions','register','resend-verification']){
    assert.equal((await invoke(part+'?email=discard',submit())).status,200);
    assert.deepEqual(receipts.at(-1),['POST',part,{},true]);
  }
  const verification=await invoke('verify-email',submit());
  assert.equal(verification.status,302);
  assert.equal(verification.headers.get('location'),paths+'login?notice=verified&authRequest=fixture');
  const logout=await invoke('logout',submit());
  assert.equal(logout.status,302);
  assert.equal(logout.headers.get('location'),paths+'login?notice=logged_out');
  assert.equal(logout.headers.getSetCookie().length,1);
  assert.match(logout.headers.getSetCookie()[0],/Max-Age=0/);
  for(const denied of ['register/','security/anything','account/avatar/callback','logout/callback']){
    assert.equal((await invoke(denied,ven)).status,404);
  }
  const marker=await checker.sign({method:'GET',path:paths+'register',trustedIp:'192.0.2.9',body:new Uint8Array()});
  assert.equal(await checker.verify(marker,{method:'GET',path:paths+'verify-email',body:new Uint8Array()}),null);
  assert.equal(await checker.verify(marker,{method:'POST',path:paths+'register',body:new Uint8Array([1])}),null);
  await assert.rejects(checker.sign({method:'GET',path:paths+'security/revoke-sessions',trustedIp:'192.0.2.9',body:new Uint8Array()}));
});

test('social-only pilot signs existing login and enabled security GET across both edges and private authority',async()=>{
  const checker=await authorityIngressContract(ingressKey(key));
  const receipts=[];
  const upstream={async fetch(request){
    const path=new URL(request.url).pathname;
    const marker=request.headers.get('x-openurain-authority-ingress');
    const body=new Uint8Array(await request.arrayBuffer());
    const verdict=marker&&await checker.verify(marker,{method:request.method,path,body});
    if(marker)assert.equal(verdict?.ip,'192.0.2.9');
    receipts.push([path,Boolean(marker)]);
    return new Response('ok');
  }};
  const directOptions={...env,APEX_AUTHORITY_ORIGIN:{fetch:request=>authority.fetch(request,{
    ...env,APEX_SOCIAL_LOGIN_ENABLED:'1',APEX_SECURITY_UI_ENABLED:'1',APEX_AUTHORITY_ORIGIN:upstream,
  })},APEX_AUTHORITY_RELAY:{fetch:request=>authority.fetch(request,{
    ...env,APEX_SOCIAL_LOGIN_ENABLED:'1',APEX_SECURITY_UI_ENABLED:'1',APEX_AUTHORITY_ORIGIN:upstream,
  })},APEX_SOCIAL_LOGIN_ENABLED:'1',APEX_SECURITY_UI_ENABLED:'1'};
  const headers={'cf-connecting-ip':'192.0.2.9','x-openurain-authority-ingress':'untrusted'};
  for(const edge of [pages,identity]){
    assert.equal((await edge.fetch(make(login+'?authRequest=fixture',{headers}),directOptions)).status,200);
    assert.deepEqual(receipts.at(-1),[login,true]);
    assert.equal((await edge.fetch(make(login+'?authRequest=fixture',{headers},{}),directOptions)).status,200);
    assert.deepEqual(receipts.at(-1),[login,false]);
    assert.equal((await edge.fetch(make(login+'?authRequest=fixture',{headers}),{...directOptions,APEX_SOCIAL_LOGIN_ENABLED:'0'})).status,200);
    assert.deepEqual(receipts.at(-1),[login,false]);
    assert.equal((await edge.fetch(make('/ui/v2/login/register',{headers}),directOptions)).status,404);
    assert.equal((await edge.fetch(make('/ui/v2/login/security',{headers}),directOptions)).status,200);
    assert.deepEqual(receipts.at(-1),['/ui/v2/login/security',true]);
    assert.equal((await edge.fetch(make('/ui/v2/login/security',{headers},{}),directOptions)).status,200);
    assert.deepEqual(receipts.at(-1),['/ui/v2/login/security',false]);
    assert.equal((await edge.fetch(make('/ui/v2/login/security',{headers}),{...directOptions,APEX_SOCIAL_LOGIN_ENABLED:'0'})).status,200);
    assert.deepEqual(receipts.at(-1),['/ui/v2/login/security',false]);
    assert.equal((await edge.fetch(make('/ui/v2/login/security',{headers}),{...directOptions,APEX_SECURITY_UI_ENABLED:'0'})).status,404);
  }
  const before=receipts.length;
  const malformed='a'.repeat(66);
  assert.equal((await authority.fetch(new Request(authorityOrigin+login+'?authRequest=fixture',{
    headers:{'x-openurain-authority-ingress':malformed},
  }),{...env,APEX_SOCIAL_LOGIN_ENABLED:'1',APEX_AUTHORITY_ORIGIN:upstream})).status,503);
  assert.equal(receipts.length,before);
});
