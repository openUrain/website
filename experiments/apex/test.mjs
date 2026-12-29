import {test} from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import {websiteStore, opaque} from './store.mjs';
import {createHandler} from './account.mjs';
import {codeFlow, apex} from './oidc.mjs';
import {signedIn} from './web/views.mjs';
function setup() {
  let now=100;
  const db=new DatabaseSync(':memory:');
  db.exec(readFileSync(new URL('./schema.sql',import.meta.url),'utf8'));
  const store=websiteStore({prepare:sql=>({bind:(...args)=>({
    first:()=>db.prepare(sql).get(...args),run:()=>db.prepare(sql).run(...args),all:()=>({results:db.prepare(sql).all(...args)})
  })})},()=>now);
  const flow=codeFlow({store,clientId:'unit-test',secret:opaque()});
  return {store,flow,tick:seconds=>{now+=seconds;}};
}
test('Fixed issuer + exact callback, one transaction consumer and five-minute expiry',async()=>{
  const {flow,store,tick}=setup();
  const {cookie,url}=await flow.begin();
  const state=url.searchParams.get('state');
  assert.equal(url.origin,'https://account.openurain.com');
  assert.equal(url.searchParams.get('redirect_uri'),apex+'/account/callback');
  assert.equal(url.searchParams.get('code_challenge_method'),'S256');
  assert.equal(url.searchParams.get('scope'),'openid profile email');
  assert.ok(!await store.consume(cookie,'missing'));
  assert.equal((await Promise.all([store.consume(cookie,state),store.consume(cookie,state)])).filter(Boolean).length,1);
  const second=await flow.begin();
  tick(301);
  assert.ok(!await store.consume(second.cookie,second.url.searchParams.get('state')));
});
test('Second session only revoked for current subject; logout and expiry prevent reuse',async()=>{
  const {store,tick}=setup();
  const first=await store.create('s1',300,'phone');
  const next=await store.create('s1',300,'computer');
  const third=await store.create('s2',300,'phone');
  assert.notEqual(first,next);
  assert.notEqual((await store.session(first)).id,first);
  await store.revokeOthers(await store.session(next));
  assert.ok(!await store.session(first));
  assert.ok(await store.session(next));
  assert.ok(await store.session(third));
  await store.logout(next);
  assert.ok(!await store.session(next));
  tick(300);
  assert.ok(!await store.session(third));
});
test('Presence exposes only a boolean, identity checked online, nickname update is same-origin and CSRF bound',async()=>{
  const {flow,store}=setup();
  const cookie=await store.create('s1',300,'phone');
  const session=await store.session(cookie);
  let active=true, saved='';
  const handler=createHandler({flow,store,accounts:{active:()=>active,edit:(s,n)=>{assert.equal(s.subject,'s1');saved=n;}}});
  const headers={cookie:'__Host-urain='+cookie};
  const presence=()=>handler(new Request(apex+'/account/presence',{headers}));
  const response=await presence();
  assert.deepEqual(await response.json(),{signedIn:true});
  assert.match(response.headers.get('cache-control'),/no-store/);
  async function submit(origin,csrf){
    const body=new URLSearchParams({name:'晴天',csrf}).toString();
    return handler(new Request(apex+'/account/profile',{method:'POST',headers:{...headers,origin,'content-length':String(body.length),'content-type':'application/x-www-form-urlencoded'},body}));
  }
  assert.equal((await submit('https://sub.openurain.com',session.csrf)).status,403);
  assert.equal((await submit(apex,'')).status,403);
  assert.equal(saved,'');
  assert.equal((await submit(apex,session.csrf)).status,303);
  assert.equal(saved,'晴天');
  active=false;
  assert.deepEqual(await (await presence()).json(),{signedIn:false});
  assert.equal((await submit(apex,session.csrf)).status,403);
});
test('Profile forms only accept a single value for the signed-in website account',async()=>{
  const {flow,store}=setup();
  const cookie=await store.create('self',300,'desktop');
  const {csrf}=await store.session(cookie);
  const writes=[];
  const handler=createHandler({flow,store,accounts:{
    active:()=>true,
    edit:session=>writes.push(['name',session.subject]),
    upload:session=>{writes.push(['avatar',session.subject]);return true;},
  }});
  async function post(field,extra,origin=apex) {
    const photo=field==='avatar';
    const body=photo?new FormData():new URLSearchParams();
    body.append('csrf',csrf);
    body.append(field,photo?new File(['example'],'avatar.png',{type:'image/png'}):'云');
    if(extra)body.append(extra,'ignored');
    const form=new Request(apex+'/account/'+(photo?'avatar':'profile'),{
      method:'POST',headers:{origin,cookie:'__Host-urain='+cookie},body,
    });
    const bytes=await form.arrayBuffer();
    form.headers.set('content-length',String(bytes.byteLength));
    return handler(new Request(form.url,{method:'POST',headers:form.headers,body:bytes}));
  }
  for(const field of ['name','avatar']) {
    assert.equal((await post(field,null,'https://product.invalid')).status,403);
    for(const extra of ['sub','product',field])assert.equal((await post(field,extra)).status,400);
  }
  assert.deepEqual(writes,[]);
  for(const field of ['name','avatar'])assert.equal((await post(field)).status,303);
  assert.deepEqual(writes,[['name','self'],['avatar','self']]);
});
test('Unavailable profile actions and avatar removal are not advertised',()=>{
  const body=signedIn({path:'/account',session:{csrf:opaque()},profile:{name:'User',email:'u@example.test',verified:true}});
  assert.doesNotMatch(body,/更换头像|移除头像|编辑昵称/);
  assert.doesNotMatch(body,/type="password"/);
});

test('Device management has one entry inside account security and keeps its parent selected',()=>{
  const args={session:{csrf:'fixture'},sessions:[]};
  const security=signedIn({...args,path:'/account/security'});
  const devices=signedIn({...args,path:'/account/sessions'});
  assert.match(security,/<h1>账号安全<\/h1>/);
  assert.match(devices,/<h1>登录设备<\/h1>/);
  assert.equal(security.match(/href="\/account\/sessions"/g)?.length,1);
  for(const [html,current] of [[security,'page'],[devices,'location']]){
    const nav=html.match(/<nav[^>]*>(.*?)<\/nav>/s)[1];
    assert.doesNotMatch(nav,/登录设备|\/account\/sessions/);
    assert.equal(nav.match(/aria-current=/g)?.length,1);
    assert.ok(nav.includes(`aria-current="${current}" href="/account/security"`));
  }
});

test('website logout uses a same-origin challenge even after expiry and never depends on the issuer',async()=>{
  const {flow,store,tick}=setup();
  const token=await store.create('s1',300,'phone');
  const live=await store.session(token);
  const session='__Host-urain='+token;
  const handler=createHandler({flow,store,accounts:{active(){throw Error('offline');},profile(){throw Error('offline');}}});
  const request=(cookie,site='same-origin',body)=>handler(new Request(apex+'/account/logout',{
    method:body?'POST':'GET',body,headers:{cookie,origin:apex,'sec-fetch-site':site,...(body?{
      'content-type':'application/x-www-form-urlencoded','content-length':String(body.length)}:{})}}));
  for(const site of ['same-site','cross-site','none']){
    assert.equal((await request(session,site)).status,403);
    assert.equal((await request(session,site,'csrf='+live.csrf)).status,403);
  }
  const challenge=await request(session);
  assert.match(challenge.headers.get('cache-control'),/no-store/);
  assert.equal(challenge.headers.has('set-cookie'),false);
  assert.deepEqual(await challenge.json(),{csrf:live.csrf});
  assert.ok(await store.session(token));
  const fresh=opaque();
  assert.equal((await request(session+'; __Host-urain-entry='+fresh,'same-origin','csrf='+fresh)).status,403);
  tick(301);
  assert.equal((await request(session,'same-origin','csrf='+live.csrf)).status,403);
  const expired=await request(session);
  const {csrf}=await expired.json();
  assert.match(csrf,/^[a-f0-9]{64}$/);
  assert.notEqual(csrf,live.csrf);
  const entry=expired.headers.get('set-cookie').split(';')[0];
  assert.equal(entry,'__Host-urain-entry='+csrf);
  assert.equal((await request(session,'same-origin','csrf='+csrf)).status,403);
  assert.equal((await request(entry,'same-origin','csrf='+csrf+'&csrf='+csrf)).status,403);
  const res=await request(entry,'same-origin','csrf='+csrf);
  assert.equal(res.status,303);
  assert.equal(res.headers.get('location'),'/account?message=logout');
  assert.equal(res.headers.getSetCookie().filter(c=>c.endsWith('Max-Age=0')).length,3);
});

test('a missing login transaction prompts a new login without attempting token exchange',async()=>{
  const {flow,store}=setup();
  let invoked=false;
  const handler=createHandler({flow:{...flow,finish(){invoked=true;throw Error();}},store,accounts:{}});
  const response=await handler(new Request(apex+'/account/callback?code=fixture'));
  assert.equal(response.headers.get('location'),'/account?message=expired');
  assert.equal(invoked,false);
});
