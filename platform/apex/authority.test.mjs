import assert from 'node:assert/strict';
import {test} from 'node:test';
import pages,{accountIssuer,apexOrigin,privateOrigin as settingsOrigin,paths as settingsPaths} from './bridge.mjs';
import worker from './worker.mjs';
import {authorityBinding,authorityOrigin,machineBinding,machineOrigin,forwardAuthority} from './authority.mjs';
import {authorityIngressContract,canonicalIngressIp} from './authority-ingress.mjs';
const req=(path,init)=>new Request(apexOrigin+path,init);
const csrfCookie='__Host-ou_csrf=synthetic; Path=/; HttpOnly; SameSite=Lax; Max-Age=7200; Secure';
const hostSession='__Host-ou_login_sid=session%3Atoken; Path=/; HttpOnly; SameSite=Lax; Max-Age=3600; Secure';
const h={'content-type':'text/html; charset=utf-8','content-security-policy':"default-src 'self'; form-action 'self'; frame-ancestors 'none'"};
const cfg=fetch=>({APEX_AUTHORITY_ENABLED:'1',[authorityBinding]:{fetch}});
test('authority is distinct, disabled by default and does not extend Pages routing',async()=>{
  assert.notEqual(authorityOrigin,settingsOrigin);
  assert.notEqual(machineOrigin,settingsOrigin);
  assert.notEqual(machineOrigin,authorityOrigin);
  const dead={fetch(){assert.fail('binding invoked before opt-in');}};
  assert.equal((await forwardAuthority(req('/ui/v2/login/login'),{[authorityBinding]:dead})).status,503);
  assert.equal((await forwardAuthority(req('/ui/v2/login/login'),{APEX_AUTHORITY_ENABLED:'1'})).status,503);
  const staticEnv={ASSETS:{fetch:r=>new Response('same static',{status:r.url.endsWith('/')?200:404})}};
  assert.equal((await pages.fetch(req('/ui/v2/login/login'),staticEnv)).status,404);
  assert.equal((await pages.fetch(req('/'),staticEnv)).status,200);
  assert.ok(settingsPaths.every(path=>path.startsWith('/account')&&!path.includes('*')));
});
test('ordinary Login V2 navigation uses only the fixed private authority and preserves required policy',async()=>{
  const env=cfg(async request=>{
    assert.equal(request.url,authorityOrigin+'/ui/v2/login/login?authRequest=fixture');
    assert.equal(request.headers.get('cookie'),'__Host-ou_csrf=synthetic; __Host-ou_login_sid=session%3Atoken');
    for(const key of ['authorization','referer','x-forwarded-host','x-forwarded-for','x-openurain-ops-token'])
      assert.equal(request.headers.has(key),false);
    assert.equal(request.redirect,'manual');
    const headers=new Headers(h);
    headers.append('set-cookie',csrfCookie);
    return new Response('<form></form>',{status:200,headers});
  });
  const r=await forwardAuthority(req('/ui/v2/login/login?authRequest=fixture&entry=navigation',{headers:{
    cookie:'__Host-ou_csrf=synthetic; __Host-urain=unrelated; __Host-ou_login_sid=session%3Atoken; ou_login_sid=legacy; marketing=unrelated',
    authorization:'not-forwarded',referer:'https://openurain.com/private','x-forwarded-host':'unrelated','x-forwarded-for':'unrelated',
    'x-openurain-ops-token':'unrelated',
  }}),env);
  assert.equal(r.status,200);
  assert.equal(r.headers.get('location'),null);
  assert.equal(r.headers.get('referrer-policy'),'no-referrer');
  assert.equal(r.headers.get('cache-control'),'private, no-store');
  assert.deepEqual(r.headers.getSetCookie(),[csrfCookie]);
  const form=new URLSearchParams({authRequest:'fixture',csrf:'synthetic',username:'lab@example.invalid',password:'fixture-only'});
  const ingress=await authorityIngressContract(crypto.getRandomValues(new Uint8Array(32)));
  const trustedIngress=await ingress.sign({trustedIp:'192.0.2.55',method:'POST',path:'/ui/v2/login/login',
    body:new TextEncoder().encode(form.toString())});
  const posted=await forwardAuthority(req('/ui/v2/login/login',{method:'POST',body:form,headers:{origin:apexOrigin,cookie:'__Host-ou_csrf=synthetic'}}),
    cfg(async request=>{
      assert.equal(request.url,authorityOrigin+'/ui/v2/login/login');
      assert.equal(request.headers.get('origin'),apexOrigin);
      assert.equal(request.headers.get('x-openurain-authority-ingress'),trustedIngress);
      assert.equal(await request.text(),form.toString());
      return new Response('<form action="/ui/v2/login/login"></form>',{headers:h});
    }),{trustedIngress,ingressVerifier:ingress});
  assert.equal(posted.status,200);
  assert.match(posted.headers.get('content-security-policy'),/frame-ancestors 'none'/);
});
test('unknown authority routes and methods, private APIs and mismatched form origin do not forward',async()=>{
  const env=cfg(()=>assert.fail('deny boundary forwarded request'));
  for(const path of ['/ui/v2/login/security','/ui/v2/login/unknown','/console','/assets/v1/avatar','/account','/oauth/v2/introspect','/internal/ops/revocation-status','/internal/apex-settings/v1/me','/oidc/v1/userinfo'])
    assert.equal((await forwardAuthority(req(path),env)).status,404);
  assert.equal((await forwardAuthority(req('/ui/v2/login/login',{method:'PATCH'}),env)).status,405);
  assert.equal((await forwardAuthority(req('/ui/v2/login/login',{method:'POST',headers:{origin:'https://other.invalid'},body:new URLSearchParams({csrf:'synthetic'})}),env)).status,403);
  assert.equal((await forwardAuthority(req('/ui/v2/login/login?authRequest=a&authRequest=b'),env)).status,400);
  const unverified=req('/ui/v2/login/login',{method:'POST',headers:{origin:apexOrigin,
    'cf-connecting-ip':'192.0.2.55','x-real-ip':'192.0.2.55','x-forwarded-for':'192.0.2.55',
    'x-openurain-authority-ingress':'inbound-proof.'.padEnd(60,'A')},body:new URLSearchParams({csrf:'synthetic'})});
  assert.equal((await forwardAuthority(unverified,env)).status,503);
});
test('unexpected responses fail closed without broad cookies, foreign redirects or HTML without frame policy',async()=>{
  for(const answer of [
    new Response(null,{status:302,headers:{location:'https://elsewhere.invalid/other'}}),
    new Response('hidden',{headers:{...h,'set-cookie':hostSession+'; Domain=openurain.com'}}),
    new Response('hidden',{headers:{'content-type':'text/html'}}),
  ]){
    const r=await forwardAuthority(req('/ui/v2/login/login'),cfg(()=>answer));
    assert.equal(r.status,503);assert.ok(!r.headers.has('location'));assert.ok(!r.headers.has('set-cookie'));
  }
});

test('ZITADEL protocol redirect bodies are discarded without relaxing rendered HTML or cookie scope',async()=>{
  const discovery='/.well-known/openid-configuration';
  const authorize='/oauth/v2/authorize?'+new URLSearchParams({client_id:'123',redirect_uri:apexOrigin+'/account/callback',
    response_type:'code',scope:'openid',state:'synthetic',nonce:'synthetic',code_challenge:'A'.repeat(43),code_challenge_method:'S256'});
  const vendor='__Host-zitadel.useragent='+('A'.repeat(187)+'=')+'; Path=/; Secure; HttpOnly; SameSite=None';
  const invalidCookie=value=>'__Host-zitadel.useragent='+value+'; Path=/; Secure; HttpOnly; SameSite=None';
  const valid='/ui/v2/login/login?authRequest=fixture';
  const reply=async(path,body,status,headers,cookies=[vendor])=>{
    const outbound=new Headers(headers);
    for(const cookie of cookies)outbound.append('set-cookie',cookie);
    return forwardAuthority(req(path,{headers:{cookie:vendor.split(';',1)[0]}}),{
      ...cfg(request=>{
        assert.equal(request.headers.get('cookie'),null);
        return new Response(body,{status,headers:outbound});
      }),APEX_AUTHORITY_WEB_CLIENT_ID:'123',APEX_AUTHORITY_NATIVE_CLIENT_ID:'456',
    });
  };
  const meta=await reply(discovery,'{"issuer":"https://openurain.com"}',200,{'content-type':'application/json'});
  assert.equal(meta.status,200);
  assert.equal(meta.headers.has('set-cookie'),false);
  const keys=await reply('/oauth/v2/keys','{"keys":[]}',200,{'content-type':'application/json'});
  assert.equal(keys.status,200);
  assert.deepEqual(keys.headers.getSetCookie(),[]);
  const redirect=await reply(authorize,'<a>unused vendor body</a>',302,{location:valid,'content-type':'text/html','retry-after':'30'});
  assert.equal(redirect.status,302);
  assert.equal(redirect.headers.get('location'),valid);
  assert.equal(redirect.headers.get('cache-control'),'private, no-store');
  assert.equal(redirect.headers.get('referrer-policy'),'no-referrer');
  assert.deepEqual(redirect.headers.getSetCookie(),[]);
  assert.equal(redirect.headers.get('content-type'),null);
  assert.equal(redirect.headers.get('retry-after'),null);
  assert.equal(await redirect.text(),'');
  for(const [route,status,headers,cookies] of [
    [authorize,302,{location:'https://other.invalid/ui/v2/login/login?authRequest=fixture'},[vendor]],
    [authorize,302,{location:'/ui/v2/login/login'},[vendor]],
    [authorize,302,{location:valid},[vendor,csrfCookie]],
    [discovery,200,{'content-type':'application/json'},[vendor,csrfCookie]],
    [discovery,200,{'content-type':'application/json'},[vendor,vendor]],
    ['/oauth/v2/keys',400,{'content-type':'application/json'},[vendor]],
    ['/ui/v2/login/login',200,h,[vendor]],
    ['/ui/v2/login/recovery',200,{'content-type':'text/html'},[]],
  ])assert.equal((await reply(route,'synthetic',status,headers,cookies)).status,503);
  for(const value of ['AA=A','AAA==','AAAA=','A===','', 'A'.repeat(264)]){
    assert.equal((await reply(authorize,'synthetic',302,{location:valid},[invalidCookie(value)])).status,503);
  }
  assert.equal((await reply('/ui/v2/login/login','synthetic',200,h,[
    '__Host-ou_csrf=AAA=; Path=/; HttpOnly; SameSite=Lax; Max-Age=7200; Secure',
  ])).status,503);
});

// Uses only fixed synthetic identities and public OAuth shapes; never connects to a real provider.
test('traced browser handoff and native grant/revoke use exact methods, paths and client binding',async()=>{
  const wc='123456789012345678',nc='123456789012345679';
  const webCallback=apexOrigin+'/account/callback',nativeCallback='http://127.0.0.1:18711/callback';
  let callback=webCallback;
  const calls=[];
  const traced=async request=>{
    const url=new URL(request.url);
    const machine=(url.pathname==='/oauth/v2/token'||url.pathname==='/oauth/v2/revoke');
    assert.equal(url.origin,machine?machineOrigin:authorityOrigin);
    calls.push([request.method,url.pathname]);
    if(url.pathname==='/oauth/v2/authorize'){
      const query=url.searchParams;
      assert.equal(query.get('redirect_uri'),callback);
      assert.equal(query.has('tracking'),false);
      assert.equal(request.headers.get('cookie'),null);
      return new Response(null,{status:302,headers:{location:apexOrigin+'/ui/v2/login/login?authRequest=fixture'}});
    }
    if(url.pathname==='/ui/v2/login/callback'){
      assert.equal(url.search,'?ticket=synthetic');
      assert.equal(request.headers.get('cookie'),'__Host-ou_login_sid=session%3Atoken');
      return new Response(null,{status:302,headers:{location:callback+'?code=fixture-code&state=fixture-state'}});
    }
    assert.ok(url.pathname==='/oauth/v2/token'||url.pathname==='/oauth/v2/revoke');
    assert.equal(request.headers.get('cookie'),null);
    assert.equal(request.headers.get('authorization'),null);
    return url.pathname==='/oauth/v2/token'?Response.json({token_type:'Bearer'}):new Response('',{status:200});
  };
  const env={...cfg(traced),[machineBinding]:{fetch:traced},APEX_AUTHORITY_WEB_CLIENT_ID:wc,APEX_AUTHORITY_NATIVE_CLIENT_ID:nc,APEX_AUTHORITY_ZIBBLU_DESKTOP_CLIENT_ID:undefined};
  const params=(id,redirect)=>new URLSearchParams({client_id:id,redirect_uri:redirect,response_type:'code',
    scope:'openid profile',state:'fixture-state',nonce:'fixture-nonce',code_challenge:'A'.repeat(43),code_challenge_method:'S256',tracking:'discard'});
  const zibClient='999',zibCallback='http://127.0.0.1:18712/callback';
  assert.equal((await forwardAuthority(req('/oauth/v2/authorize?'+params(zibClient,zibCallback)),env)).status,400);
  env.APEX_AUTHORITY_ZIBBLU_DESKTOP_CLIENT_ID=zibClient;
  const stratideWeb='https://stratide.openurain.com/callback';
  for(const [id,next] of [[wc,webCallback],[nc,nativeCallback],[nc,stratideWeb],[zibClient,zibCallback]]){
    callback=next;
    const initial=await forwardAuthority(req('/oauth/v2/authorize?'+params(id,next),{headers:{cookie:'__Host-ou_csrf=synthetic'}}),env);
    assert.equal(initial.status,302);
    assert.equal(initial.headers.get('location'),'/ui/v2/login/login?authRequest=fixture');
    const result=await forwardAuthority(req('/ui/v2/login/callback?ticket=synthetic&tracking=discard',{
      headers:{cookie:'__Host-ou_login_sid=session%3Atoken; __Host-urain=not-authority'}
    }),env);
    assert.equal(result.status,302);
    assert.equal(result.headers.get('location'),(id===wc?'/account/callback':next)+'?code=fixture-code&state=fixture-state');
  }
  const before=calls.length;
  assert.equal((await forwardAuthority(req('/oauth/v2/authorize?'+params(wc,nativeCallback)),env)).status,400);
  assert.equal((await forwardAuthority(req('/ui/v2/login/callback'),env)).status,400);
  const post=async(path,body)=>forwardAuthority(req(path,{method:'POST',body:new URLSearchParams(body),headers:{cookie:'__Host-ou_csrf=synthetic'}}),env);
  const grant=(client_id,redirect_uri)=>({client_id,grant_type:'authorization_code',code:'synthetic',redirect_uri,code_verifier:'A'.repeat(43)});
  for(const [id,uri] of [[zibClient,stratideWeb],[wc,stratideWeb],[nc,stratideWeb+'/'],
        [nc,stratideWeb+'?extra=1'],[nc,stratideWeb.replace('https:','http:')],
        [nc,stratideWeb.replace('.com/', '.com:443/')],[nc,stratideWeb.replace('.com/','.com.invalid/')]]){
    assert.equal((await forwardAuthority(req('/oauth/v2/authorize?'+params(id,uri)),env)).status,400);
    assert.equal((await post('/oauth/v2/token',grant(id,uri))).status,400);
  }
  assert.equal((await forwardAuthority(req('/oauth/v2/authorize?'+params(nc,stratideWeb)),
    {...env,APEX_AUTHORITY_CONSOLE_CLIENT_ID:nc})).status,503);
  assert.equal((await post('/oauth/v2/token',{client_id:wc,grant_type:'refresh_token',refresh_token:'synthetic'})).status,400);
  assert.equal((await forwardAuthority(req('/oauth/v2/authorize?'+params(zibClient,nativeCallback)),env)).status,400);
  assert.equal((await forwardAuthority(req('/oauth/v2/authorize?'+params(zibClient,zibCallback)),
    {...env,APEX_AUTHORITY_ZIBBLU_DESKTOP_CLIENT_ID:nc})).status,503);
  assert.equal((await post('/oauth/v2/token',{client_id:zibClient,grant_type:'authorization_code',code:'synthetic',redirect_uri:nativeCallback,code_verifier:'A'.repeat(43)})).status,400);
  assert.equal(calls.length,before);
  assert.equal((await post('/oauth/v2/token',{client_id:zibClient,grant_type:'authorization_code',code:'synthetic',redirect_uri:zibCallback,code_verifier:'A'.repeat(43)})).status,200);
  assert.equal((await post('/oauth/v2/token',{client_id:nc,grant_type:'authorization_code',code:'synthetic',redirect_uri:nativeCallback,code_verifier:'A'.repeat(43)})).status,200);
  assert.equal((await post('/oauth/v2/token',grant(nc,stratideWeb))).status,200);
  for(callback of [stratideWeb.replace('.com/', '.com:443/'),stratideWeb.replace('.com/', '.com/x/../')]){
    assert.equal((await forwardAuthority(req('/ui/v2/login/callback?ticket=synthetic',{
      headers:{cookie:'__Host-ou_login_sid=session%3Atoken'}
    }),env)).status,503);
  }
  assert.equal((await post('/oauth/v2/token',{client_id:nc,grant_type:'refresh_token',refresh_token:'synthetic'})).status,200);
  assert.equal((await post('/oauth/v2/revoke',{client_id:nc,token:'synthetic',token_type_hint:'refresh_token'})).status,200);
});

test('trusted ingress canonicalizes one literal and authenticates purpose, body, exact method/path and freshness',async()=>{
  assert.equal(canonicalIngressIp('192.0.2.55'),'192.0.2.55');
  assert.equal(canonicalIngressIp('2001:0DB8:0:0::0071'),'2001:db8::71');
  assert.equal(canonicalIngressIp('::ffff:192.0.2.55'),'192.0.2.55');
  for(const bad of ['192.0.2.55, 192.0.2.56',' 192.0.2.55','192.000.2.55','203.0.113.256','fe80::1%1','[2001:db8::1]','test.invalid'])
    assert.equal(canonicalIngressIp(bad),null);
  let time=1900000000,key=crypto.getRandomValues(new Uint8Array(32));
  const ingress=await authorityIngressContract(key,{now:()=>time});
  const untrusted=await authorityIngressContract(crypto.getRandomValues(new Uint8Array(32)),{now:()=>time});
  const body=new TextEncoder().encode('csrf=fixture&username=fixture');
  const facts={method:'POST',path:'/ui/v2/login/login',body};
  const marker=await ingress.sign({...facts,trustedIp:'2001:0DB8::71'});
  const proof=await ingress.verify(marker,facts);
  assert.equal(proof?.ip,'2001:db8::71');
  assert.equal(proof?.issued,time);
  assert.equal(await untrusted.verify(marker,facts),null);
  assert.equal(await ingress.verify(marker,{...facts,body:new TextEncoder().encode('csrf=other')}),null);
  assert.equal(await ingress.verify(marker,{...facts,path:'/ui/v2/login/register'}),null);
  assert.equal(await ingress.verify(marker,{...facts,method:'GET'}),null);
  assert.equal(await ingress.verify(marker+'.bad',facts),null);
  await assert.rejects(ingress.sign({...facts,path:'/oauth/v2/token',trustedIp:'192.0.2.1'}));
  await assert.rejects(ingress.sign({...facts,trustedIp:'192.0.2.1,192.0.2.2'}));
  const env=cfg(()=>assert.fail('unverified or altered envelope forwarded request'));
  const direct=req(facts.path,{method:'POST',headers:{origin:apexOrigin,'content-type':'application/x-www-form-urlencoded'},
    body:'csrf=other'});
  assert.equal((await forwardAuthority(direct,env,{trustedIngress:marker,ingressVerifier:ingress})).status,503);
  time+=31;
  assert.equal(await ingress.verify(marker,facts),null);
});

test('both settings edge hops opt in explicitly and default to the old issuer',async()=>{
  let responseIssuer=accountIssuer, expectedIssuer=accountIssuer;
  const privateBff={fetch:async request=>{
    assert.equal(new URL(request.url).origin,settingsOrigin);
    const url=new URL(request.url);
    if(url.pathname==='/account/callback'){
      assert.equal(url.searchParams.get('iss'),expectedIssuer);
      return new Response(null,{status:303,headers:{location:'/account'}});
    }
    const authorize=new URL(responseIssuer+'/oauth/v2/authorize');
    authorize.searchParams.set('redirect_uri',apexOrigin+'/account/callback');
    return new Response(null,{status:303,headers:{location:authorize.href}});
  }};
  function edge(pagesMode,workerMode){
    return {APEX_ACCOUNT_ISSUER_MODE:pagesMode,
      APEX_ACCOUNT_BRIDGE:{fetch:r=>worker.fetch(r,{APEX_ACCOUNT_ISSUER_MODE:workerMode,APEX_BFF_ORIGIN:privateBff})}};
  }
  const login=req('/account/login',{method:'POST',body:new URLSearchParams({csrf:'fixture'})});
  const original=await pages.fetch(login.clone(),edge(undefined,undefined));
  assert.equal(original.status,303);
  assert.equal(new URL(original.headers.get('location')).origin,accountIssuer);
  responseIssuer=apexOrigin;
  for(const modes of [['apex',undefined],[undefined,'apex'],['other','apex']])
    assert.equal((await pages.fetch(login.clone(),edge(...modes))).status,503);
  const upgraded=await pages.fetch(login,edge('apex','apex'));
  assert.equal(upgraded.status,303);
  assert.equal(new URL(upgraded.headers.get('location')).origin,apexOrigin);
  expectedIssuer=apexOrigin;
  const params=new URLSearchParams({code:'synthetic',state:'A'.repeat(32),iss:apexOrigin});
  assert.equal((await pages.fetch(req('/account/callback?'+params),edge('apex','apex'))).status,303);
});
test('recovery is signed independently of login; invite signup and native fallback stay closed',async()=>{
  const ingress=await authorityIngressContract(crypto.getRandomValues(new Uint8Array(32)));
  const form=new URLSearchParams({csrf:'fixture',email:'fixture@example.invalid'});
  const body=new TextEncoder().encode(form.toString());
  const paths=['/ui/v2/login/recovery','/ui/v2/login/reset-password'];
  for(const path of paths){
    const marker=await ingress.sign({trustedIp:'2001:db8::1',method:'POST',path,body});
    const env=cfg(async request=>{
      assert.equal(request.url,authorityOrigin+path);
      assert.equal(request.headers.get('x-openurain-authority-ingress'),marker);
      assert.equal(await request.text(),form.toString());
      return path.endsWith('/reset-password')
        ?new Response(null,{status:302,headers:{location:'/ui/v2/login/login?notice=password_reset'}})
        :new Response('<form></form>',{headers:h});
    });
    const r=await forwardAuthority(req(path,{method:'POST',headers:{origin:apexOrigin},body:form}),
      env,{trustedIngress:marker,ingressVerifier:ingress});
    assert.equal(r.status,path.endsWith('/reset-password')?302:200);
  }
  const reject=cfg(()=>assert.fail('native machine request or registration reached credential service'));
  assert.equal((await forwardAuthority(req('/oauth/v2/token',{method:'POST',body:new URLSearchParams({grant_type:'refresh_token'})}),reject)).status,503);
  assert.equal((await forwardAuthority(req('/ui/v2/login/register'),reject)).status,404);
  await assert.rejects(ingress.sign({trustedIp:'192.0.2.55',method:'GET',path:'/ui/v2/login/register',body}));
});

test('social step-up receipt stays inside the signed start and broker-return login handlers',async()=>{
  const start='/ui/v2/login/social/start';
  const settle='/ui/v2/login/social/callback';
  const broker='/idps/callback';
  const tx='x'.repeat(43), receipt='__Host-ou_social_tx='+tx;
  const states=[];
  const env={...cfg(async req=>{
    states.push([new URL(req.url).pathname,req.headers.get('cookie')]);
    return new Response(null,{status:200});
  }),APEX_SOCIAL_LOGIN_ENABLED:'1'};
  const c=await authorityIngressContract(crypto.getRandomValues(new Uint8Array(32)));
  const signIngress=facts=>c.sign({...facts,trustedIp:'192.0.2.41'});
  const auth=await forwardAuthority(req(start,{method:'POST',headers:{origin:apexOrigin,'content-type':'application/x-www-form-urlencoded',
    cookie:'__Host-ou_csrf=fixture; '+receipt+'; marketing=ignored'},body:'csrf_token=fixture&social_totp=000000'}),env,{signIngress});
  const callback=await forwardAuthority(req(settle+'?attempt='+tx+'&id=fixture&token=broker',{headers:{cookie:receipt}}),env);
  const brokerCallback=await forwardAuthority(req(broker+'?state=fixture&code=fixture',{headers:{cookie:receipt}}),env);
  const passwordPage=await forwardAuthority(req('/ui/v2/login/login?authRequest=fixture',{headers:{cookie:receipt}}),env);
  assert.deepEqual([auth.status,callback.status,brokerCallback.status,passwordPage.status],[200,200,200,200]);
  const login='/ui/v2/login/login';
  const post=form=>forwardAuthority(req(login,{method:'POST',headers:{origin:apexOrigin,
    'content-type':'application/x-www-form-urlencoded',cookie:receipt},body:'csrf_token=fixture'+form}),env,{signIngress});
  assert.equal((await post('')).status,200);
  assert.equal((await post('&social_proof='+tx)).status,200);
  assert.equal((await post('&social_proof='+tx+'&social_proof='+tx)).status,400);
  assert.deepEqual(states,[[start,'__Host-ou_csrf=fixture; '+receipt],[settle,receipt],[broker,null],
    [login,null],[login,null],[login,receipt]]);
  assert.equal((await forwardAuthority(req(start,{method:'POST',headers:{origin:apexOrigin,
    'content-type':'application/x-www-form-urlencoded',cookie:receipt+'; '+receipt},body:'csrf_token=fixture&social_totp=000000'}),env,{signIngress})).status,400);
});
