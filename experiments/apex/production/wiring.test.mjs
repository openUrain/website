import assert from 'node:assert/strict';
import {test} from 'node:test';
import {randomBytes,X509Certificate} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import {mkdtemp,readFile,rm} from 'node:fs/promises';
import {createServer,request as httpsRequest} from 'node:https';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import pages,{accountIssuer,apexOrigin,privateOrigin,paths} from '../../../platform/apex/bridge.mjs';
import worker from '../../../platform/apex/worker.mjs';
import {fixedPrivateTransport,privateIngress,productionHandler} from './runtime.mjs';
import {backchannelIssuer,privatePorts,settingsWiring} from './serve.mjs';
import {productionStore} from './session-store.mjs';
import {fakeIssuer,syntheticUser} from '../fixture/identity.mjs';

const random=()=>randomBytes(32).toString('base64url');
const readCookie=(response,name)=>response.headers.getSetCookie().find(value=>value.startsWith(name+'='))?.split(';')[0];
const formKey=body=>body.match(/name="csrf" value="([^"]+)"/)[1];
const makeRequest=(path,opts)=>new Request(apexOrigin+path,opts);
const start=server=>new Promise((resolve,reject)=>server.once('error',reject).listen(0,'127.0.0.1',()=>resolve(server.address().port)));
const stop=server=>new Promise(resolve=>{server.close(resolve);server.closeAllConnections();});
async function certs(t,authority=accountIssuer){
  const dir=await mkdtemp(join(tmpdir(),'apex-wiring-'));
  t.after(()=>rm(dir,{recursive:true,force:true}));
  const ssl=(...args)=>execFileSync('openssl',args,{cwd:dir,stdio:'ignore'});
  ssl('req','-x509','-newkey','rsa:2048','-nodes','-days','1','-subj','/CN=Apex Test CA','-keyout','ca.key','-out','ca.crt');
  for(const [filename,cn] of [['server','apex-bff.openurain.internal'],['idp',new URL(authority).hostname],['worker','Apex Fixture Worker']]){
    ssl('req','-newkey','rsa:2048','-nodes','-subj','/CN='+cn,'-keyout',filename+'.key','-out',filename+'.csr',
      ...(filename==='worker'?[]:['-addext','subjectAltName=DNS:'+cn]));
    ssl('x509','-req','-in',filename+'.csr','-CA','ca.crt','-CAkey','ca.key','-CAcreateserial','-days','1',
      '-copy_extensions','copy','-out',filename+'.crt');
  }
  const load=name=>readFile(join(dir,name));
  return {dir,ca:await load('ca.crt'), serverCert:await load('server.crt'),serverKey:await load('server.key'),
    idpCert:await load('idp.crt'),idpKey:await load('idp.key'),workerCert:await load('worker.crt'),workerKey:await load('worker.key')};
}
test('tracked serve pins mode, HTTPS Host/SNI and trust before any private backchannel request',async t=>{
  assert.equal(backchannelIssuer({}),accountIssuer);
  assert.equal(backchannelIssuer({APEX_ACCOUNT_ISSUER_MODE:'legacy',APEX_IDP_EXPECTED_ISSUER:accountIssuer}),accountIssuer);
  const apex={APEX_ACCOUNT_ISSUER_MODE:'apex',APEX_IDP_EXPECTED_ISSUER:apexOrigin};
  assert.equal(backchannelIssuer(apex),apexOrigin);
  for(const env of [
    {APEX_ACCOUNT_ISSUER_MODE:'apex'},
    {...apex,APEX_IDP_EXPECTED_ISSUER:accountIssuer},
    {APEX_IDP_EXPECTED_ISSUER:apexOrigin},
    {...apex,APEX_ACCOUNT_ISSUER_MODE:'unknown'},
  ]){
    let credentialReads=0;
    assert.throws(()=>settingsWiring({env,read(){credentialReads++;throw Error('unexpected read');}}),/issuer/);
    assert.equal(credentialReads,0);
  }
  const tls=await certs(t,apexOrigin);
  const exact=[];
  const server=createServer({key:tls.idpKey,cert:tls.idpCert},(req,res)=>{
    exact.push([req.socket.servername,req.headers.host,req.method,req.url]);
    res.writeHead(200,{'content-type':'application/json'}).end('{"keys":[]}');
  });
  await new Promise((resolve,reject)=>server.once('error',reject).listen(19473,'127.0.0.1',resolve));
  t.after(async()=>{ await stop(server); });
  const credentials={
    'idp-ca':tls.ca,'gateway-ca':tls.ca,'gateway-client-cert':tls.workerCert,'gateway-client-key':tls.workerKey,
    'bridge-client-ca':tls.ca,'bridge-server-key':tls.serverKey,'bridge-server-cert':tls.serverCert,
    'bridge-client-pins':new X509Certificate(tls.workerCert).fingerprint256.replaceAll(':','').toLowerCase(),
    'oidc-client-id':'800123','oidc-client-secret':random(),'oidc-project-id':'700123','gateway-transport':random(),
  };
  const wire=mode=>settingsWiring({env:{APEX_IDP_PRIVATE_IP:'127.0.0.1',APEX_GATEWAY_PRIVATE_IP:'127.0.0.1',...mode},
    read:name=>Buffer.from(credentials[name]),store:{}});
  const current=wire(apex);
  const legacy=wire({});
  t.after(()=>Promise.all([current.idp.close(),current.gateway.close(),legacy.idp.close(),legacy.gateway.close()]));
  const result=await current.idp.fetch(apexOrigin+'/oauth/v2/keys');
  assert.equal(result.status,200);
  assert.deepEqual(await result.json(),{keys:[]});
  await assert.rejects(current.idp.fetch(accountIssuer+'/oauth/v2/keys'),/unexpected identity request/);
  await assert.rejects(legacy.idp.fetch(accountIssuer+'/oauth/v2/keys'),error=>error.cause?.code==='ERR_TLS_CERT_ALTNAME_INVALID');
  assert.deepEqual(exact,[['openurain.com','openurain.com','GET','/oauth/v2/keys']]);
});

test('Pages exact account routes keep marketing/CDN and unknown routes on preexisting static handler',async()=>{
  const cache='public,max-age=3600';
  const env={ASSETS:{fetch:async r=>new Response('static',{status:r.url.endsWith('/unregistered')?404:200,headers:{'cache-control':cache}})}};
  assert.equal(paths.length,11);
  assert.ok(paths.every(x=>x.startsWith('/account')&&!x.includes('*')));
  for(const path of ['/','/products/stratide','/products/zibblu','/account/ui.css','/account/unregistered']){
    const result=await pages.fetch(makeRequest(path),env);
    assert.equal(result.status,path.endsWith('/unregistered')?404:200);
    assert.equal(result.headers.get('cache-control'),cache);
  }
  assert.equal((await pages.fetch(makeRequest('/account'),env)).status,503);
  const anonymous=await pages.fetch(makeRequest('/account/presence?language=zh-CN'),env);
  assert.deepEqual(await anonymous.json(),{signedIn:false});
  assert.match(anonymous.headers.get('cache-control'),/no-store/);
});
test('Pages service fetch and one VPC target reach real private mTLS + canonical private TLS OIDC; durable restart and outage logout',async t=>{
  const tls=await certs(t);
  const clientId='800123',projectId='700123',secret='fixture-_'+random(),transportProof=random();
  const idp=await fakeIssuer(apexOrigin,{clientId,projectId,secret});
  let identityRequests=0;
  const idpServer=createServer({key:tls.idpKey,cert:tls.idpCert},async(req,res)=>{
    try {
      assert.equal(req.headers.host,'account.openurain.com');
      assert.equal(req.socket.servername,'account.openurain.com');
      assert.equal(req.headers.cookie,undefined);
      identityRequests++;
      const chunks=[];
      for await(const chunk of req)chunks.push(chunk);
      const request=new Request(accountIssuer+req.url,{method:req.method,headers:req.headers,body:chunks.length?Buffer.concat(chunks):undefined});
      const reply=await idp.handle(request);
      res.writeHead(reply.status,Object.fromEntries(reply.headers));
      res.end(Buffer.from(await reply.arrayBuffer()));
    } catch {res.writeHead(503);res.end();}
  });
  const idpPort=await start(idpServer);
  const idpTransport=fixedPrivateTransport({origin:accountIssuer,address:'127.0.0.1',port:idpPort,tls:{ca:tls.ca}});
  t.after(async()=>{await idpTransport.close();await stop(idpServer);});
  const file=join(tls.dir,'state.sqlite'),keys={active:'demo',keys:{demo:random()}};
  let store=productionStore(file,keys);
  let alive=true,name=syntheticUser.name;
  const gateway=async(url,opts)=>{
    assert.equal(url,'https://apex-settings.openurain.internal:19463/internal/apex-settings/v1/me'+(url.endsWith('/avatar')?'/avatar':''));
    assert.equal(opts.headers.get('x-openurain-apex-transport'),transportProof);
    assert.match(opts.headers.get('authorization'),/^Bearer ey/);
    if(!alive)return new Response(null,{status:503});
    if(url.endsWith('/avatar'))return new Response(null,{status:404});
    if(opts.method==='PATCH')name=JSON.parse(opts.body).displayName;
    return Response.json({sub:syntheticUser.sub,displayName:name,email:syntheticUser.email,emailVerified:true});
  };
  const create=()=>productionHandler({store,clientId,secret,projectId,transportProof,gatewayFetch:gateway,identityFetch:idpTransport.fetch});
  let handle=create();
  const ingress=privateIngress({handle:req=>handle(req),tls:{key:tls.serverKey,cert:tls.serverCert,ca:tls.ca},
    pins:[new X509Certificate(tls.workerCert).fingerprint256.replaceAll(':','').toLowerCase()]});
  const ingressPort=await start(ingress);
  t.after(async()=>{await stop(ingress);store.close();});
  const vpc={fetch:async(req)=>{
    const url=new URL(req.url);
    assert.equal(url.origin,privateOrigin);
    if(url.pathname==='/account/callback'){
      assert.deepEqual([...url.searchParams.keys()],['code','state','iss']);
      assert.equal(url.searchParams.get('iss'),accountIssuer);
    } else if(url.pathname==='/account' && url.search){
      assert.equal(url.search,'?message=saved');
    } else {
      assert.equal(url.search,'');
    }
    assert.equal(req.headers.get('referer'),null);
    assert.equal(req.headers.get('authorization'),null);
    assert.equal(req.headers.get('x-forwarded-host'),null);
    assert.ok(!(req.headers.get('cookie')||'').includes('analytics='));
    const body=req.body?Buffer.from(await req.arrayBuffer()):null;
    const headers=Object.fromEntries(req.headers);
    headers.host=url.host;
    if(body)headers['content-length']=String(body.length);
    return new Promise((resolve,reject)=>{
      const out=httpsRequest({hostname:'127.0.0.1',servername:url.hostname,port:ingressPort,method:req.method,
        path:url.pathname+url.search,headers,ca:tls.ca,cert:tls.workerCert,key:tls.workerKey,agent:false},incoming=>{
        const chunks=[];
        incoming.on('data',chunk=>chunks.push(chunk));
        incoming.on('end',()=>{
          const responseHeaders=new Headers();
          for(let i=0;i<incoming.rawHeaders.length;i+=2)responseHeaders.append(incoming.rawHeaders[i],incoming.rawHeaders[i+1]);
          resolve(new Response(Buffer.concat(chunks),{status:incoming.statusCode,headers:responseHeaders}));
        });
      });
      out.on('error',reject);out.end(body);
    });
  }};
  const edge={APEX_ACCOUNT_BRIDGE:{fetch:req=>worker.fetch(req,{APEX_BFF_ORIGIN:vpc})}};
  const get=(path,cookie)=>pages.fetch(makeRequest(path,{headers:{cookie:(cookie||'')+'; analytics=not_forwarded'}}),edge);
  const post=(path,cookie,data)=>pages.fetch(makeRequest(path,{method:'POST',body:new URLSearchParams(data),headers:{
    cookie,origin:'null','sec-fetch-site':'same-origin','sec-fetch-mode':'navigate','sec-fetch-dest':'document'
  }}),edge);
  const entry=await get('/account?utm_source=homepage');
  const login=await post('/account/login',readCookie(entry,'__Host-urain-entry'),{csrf:formKey(await entry.text())});
  assert.equal(login.status,303);
  const authorization=await idp.handle(new Request(login.headers.get('location')));
  const callback=new URL(authorization.headers.get('location'));
  callback.searchParams.set('iss',accountIssuer);
  callback.searchParams.set('session_state','fixture_ui_state');
  const completed=await get(callback.pathname+callback.search,readCookie(login,'__Host-urain-tx'));
  assert.equal(completed.headers.get('location'),'/account');
  assert.equal(completed.headers.get('referrer-policy'),'no-referrer');
  const cookie=readCookie(completed,'__Host-urain');
  const profile=await get('/account',cookie);
  assert.equal(profile.status,200);
  assert.match(profile.headers.get('cache-control'),/no-store/);
  const csrf=formKey(await profile.text());
  assert.equal((await post('/account/profile?utm_source=account_settings',cookie,{name:'晨雨',csrf})).status,303);
  assert.match(await (await get('/account?message=saved&utm_source=account_settings',cookie)).text(),/晨雨/);
  store.close(); store=productionStore(file,keys); handle=create();
  assert.deepEqual(await (await get('/account/presence?language=zh-CN',cookie)).json(),{signedIn:true});
  assert.equal((await get('/account/sessions',cookie)).status,200);
  assert.equal(idp.count,1);
  assert.ok(identityRequests>=3);
  alive=false;
  assert.equal((await get('/account',cookie)).status,503);
  const challenge=await pages.fetch(makeRequest('/account/logout',{headers:{cookie,'sec-fetch-site':'same-origin'}}),edge);
  assert.equal(challenge.status,200);
  assert.deepEqual(await challenge.json(),{csrf});
  assert.equal((await post('/account/logout',cookie,{csrf})).status,303);
  alive=true;
  assert.deepEqual(await (await get('/account/presence',cookie)).json(),{signedIn:false});
});

// This test bypasses the unchanged Pages bridge on purpose: no new public routes.
for (const persistent of [false,true]) test('private Web flow, persistent='+persistent,async t=>{
  const tls=await certs(t,apexOrigin);
  const clientId='800124',projectId='700124',secret='fixture-_'+random(),transportProof=random();
  const idp=await fakeIssuer(apexOrigin,{clientId,projectId,secret,persistent});
  const calls=[];
  const server=createServer({key:tls.idpKey,cert:tls.idpCert},async(req,res)=>{
    try {
      assert.equal(req.headers.host,'openurain.com');
      assert.equal(req.socket.servername,'openurain.com');
      assert.equal(req.headers.cookie,undefined);
      const method=req.method,path=req.url;
      assert.ok(['POST /oauth/v2/token','GET /oauth/v2/keys','GET /oidc/v1/userinfo'].includes(method+' '+path));
      calls.push(method+' '+path);
      const chunks=[]; for await(const chunk of req)chunks.push(chunk);
      const reply=await idp.handle(new Request(apexOrigin+path,{method,headers:req.headers,body:chunks.length?Buffer.concat(chunks):undefined}));
      res.writeHead(reply.status,Object.fromEntries(reply.headers));
      res.end(Buffer.from(await reply.arrayBuffer()));
    } catch {res.writeHead(503);res.end();}
  });
  const port=await start(server), transport=fixedPrivateTransport({origin:apexOrigin,address:'127.0.0.1',port,tls:{ca:tls.ca}});
  const store=productionStore(join(tls.dir,'apex.sqlite'),{active:'demo',keys:{demo:random()}});
  t.after(async()=>{await transport.close();await stop(server);store.close();});
  const deps={store,clientId,secret,projectId,transportProof,identityFetch:transport.fetch,gatewayFetch:async(uri,options)=>{
    assert.equal(uri,'https://apex-settings.openurain.internal:19463/internal/apex-settings/v1/me');
    assert.match(options.headers.get('authorization'),/^Bearer ey/);
    return Response.json({sub:syntheticUser.sub,displayName:syntheticUser.name,email:syntheticUser.email,emailVerified:true});
  }};
  assert.throws(()=>productionHandler({...deps,issuer:'https://unrelated.invalid'}),/invalid production issuer/);
  const startLogin=async handler=>{
    const entry=await handler(makeRequest('/account'));
    const body=new URLSearchParams({csrf:formKey(await entry.text())}).toString();
    return handler(makeRequest('/account/login',{method:'POST',body,headers:{cookie:readCookie(entry,'__Host-urain-entry'),origin:apexOrigin,
      'content-type':'application/x-www-form-urlencoded','content-length':String(Buffer.byteLength(body))}}));
  };
  const old=await startLogin(productionHandler(deps));
  assert.equal(new URL(old.headers.get('location')).origin,accountIssuer);
  const handler=productionHandler({...deps,issuer:apexOrigin,persistent}), login=await startLogin(handler);
  const authorize=new URL(login.headers.get('location'));
  assert.equal(authorize.origin,apexOrigin);
  assert.equal(authorize.pathname,'/oauth/v2/authorize');
  assert.equal(authorize.searchParams.get('redirect_uri'),apexOrigin+'/account/callback');
  assert.equal(authorize.searchParams.get('code_challenge_method'),'S256');
  const idpReply=await idp.handle(new Request(authorize));
  const callback=new URL(idpReply.headers.get('location'));
  callback.searchParams.set('iss',apexOrigin);
  const completed=await handler(new Request(callback,{headers:{cookie:readCookie(login,'__Host-urain-tx')}}));
  assert.equal(completed.headers.get('location'),'/account');
  assert.equal(completed.headers.get('referrer-policy'),'no-referrer');
  const session=readCookie(completed,'__Host-urain');
  assert.ok(session);
  if(persistent){
    assert.match(completed.headers.getSetCookie().join(' '),/Max-Age=34560000/);
    const stored=store.session(session.split('=')[1]),grant=store.grant(stored);
    store.renew(stored,grant.refreshToken,{...grant,accessUntil:Math.floor(Date.now()/1000)+10},false);
    const results=await Promise.all([1,2].map(()=>handler(makeRequest('/account/presence',{headers:{cookie:session}}))));
    for(const r of results){
      assert.equal((await r.json()).signedIn,true);
      assert.match(r.headers.get('set-cookie'),/Max-Age=34560000/);
    }
    assert.equal(calls.filter(x=>x==='POST /oauth/v2/token').length,2);
    assert.notEqual(store.grant(stored).refreshToken,grant.refreshToken);
  }
  assert.equal((await handler(makeRequest('/account/security',{headers:{cookie:session}}))).status,200);
  for(const expected of ['POST /oauth/v2/token','GET /oauth/v2/keys','GET /oidc/v1/userinfo'])assert.ok(calls.includes(expected));
  const staticRoutes={ASSETS:{fetch:async () => new Response('static',{status:404})}};
  for(const path of ['/oauth/v2/authorize','/oauth/v2/token','/ui/v2/login','/.well-known/openid-configuration'])
    assert.equal((await pages.fetch(makeRequest(path),staticRoutes)).status,404);
});

test('isolated cutover listener cannot serve the previous issuer',()=>{
  assert.deepEqual(privatePorts({}),{settings:19453,gateway:19463,identity:19473});
  assert.throws(()=>privatePorts({APEX_PARALLEL_ORIGIN:'1'}),/issuer/);
  const cfg={APEX_ACCOUNT_ISSUER_MODE:'apex',APEX_IDP_EXPECTED_ISSUER:apexOrigin};
  assert.throws(()=>privatePorts({...cfg,APEX_PARALLEL_ORIGIN:'true'}),/issuer/);
  assert.deepEqual(privatePorts({...cfg,APEX_PARALLEL_ORIGIN:'1'}),{settings:19753,gateway:19763,identity:19773});
});
