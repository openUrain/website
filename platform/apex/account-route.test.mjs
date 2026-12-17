import {test} from 'node:test';
import assert from 'node:assert/strict';
import route from './account-route.mjs';
import {apexOrigin} from './bridge.mjs';

const request=(path,init)=>new Request(apexOrigin+path,init);
const enabled={APEX_ACCOUNT_ROUTE_ENABLED:'1'};
test('only exact Account handlers reach the bridge and public assets never see credentials',async()=>{
  const seen=[];
  const env={...enabled,APEX_ACCOUNT_BRIDGE:{fetch(req){
    seen.push([req.url,req.headers.get('cookie'),req.headers.get('cf-connecting-ip')]);
    return new Response('private');
  }},ASSETS:{fetch(req){
    seen.push([req.url,req.headers.get('cookie'),req.headers.get('authorization')]);
    return new Response('style');
  }}};
  for(const path of ['/','/accounting','/account%2Flogin','/account/unknown','/account//avatar','/oauth/v2/token']){
    assert.equal((await route.fetch(request(path),env)).status,404);
  }
  assert.equal((await route.fetch(new Request('https://example.org/account'),env)).status,404);
  assert.equal((await route.fetch(request('/account'),{})).status,503);
  assert.equal((await route.fetch(request('/account/ui.css',{method:'POST'}),env)).status,405);
  const headers={cookie:'unrelated=omit; __Host-urain='+'a'.repeat(64),authorization:'Bearer omit','cf-connecting-ip':'192.0.2.9'};
  assert.equal(await (await route.fetch(request('/account',{headers}),env)).text(),'private');
  assert.equal(await (await route.fetch(request('/account/ui.css?x=omit',{headers}),env)).text(),'style');
  assert.deepEqual(seen,[[apexOrigin+'/account','__Host-urain='+'a'.repeat(64),null],[apexOrigin+'/ui.css',null,null]]);
});
test('result notices stay in /account/* while callback parameters and individual cookies survive',async()=>{
  const cookies=['__Host-urain','__Host-urain-tx'].map(name=>name+'=; Path=/; Secure; HttpOnly; SameSite=Lax; Max-Age=0');
  const seen=[];
  const env={...enabled,APEX_ACCOUNT_BRIDGE:{async fetch(req){
    seen.push([req.method,req.url,await req.text()]);
    if(req.method==='GET')return new Response('result');
    const headers=new Headers({location:'/account?message=logout'});
    for(const cookie of cookies)headers.append('set-cookie',cookie);
    return new Response(null,{status:303,headers});
  }}};
  const res=await route.fetch(request('/account/logout',{method:'POST',body:'csrf=example'}),env);
  assert.equal(res.status,303);
  assert.equal(res.headers.get('location'),'/account/?message=logout');
  assert.deepEqual(res.headers.getSetCookie(),cookies);
  assert.match(res.headers.get('cache-control'),/no-store/);
  await route.fetch(request(res.headers.get('location')),env);
  const callback='/account/callback?code=fixture&state='+'a'.repeat(32);
  await route.fetch(request(callback+'&extra=omit'),env);
  assert.deepEqual(seen,[['POST',apexOrigin+'/account/logout','csrf=example'],
    ['GET',apexOrigin+'/account?message=logout',''],['GET',apexOrigin+callback,'']]);
});

test('only a successful website session callback returns home and preserves the cookies',async()=>{
  const issued='__Host-urain='+'a'.repeat(64)+'; Path=/; Secure; HttpOnly; SameSite=Lax; Max-Age=900';
  const clear='__Host-urain-tx=; Path=/; Secure; HttpOnly; SameSite=Lax; Max-Age=0';
  for(const [location,cookies,expected] of [
    ['/account',[clear,issued],'/'],
    ['/account',[clear],'/account'],
    ['/account?message=failed',[clear],'/account/?message=failed'],
  ]){
    const env={...enabled,APEX_ACCOUNT_BRIDGE:{fetch(){
      const headers=new Headers({location});
      for(const cookie of cookies)headers.append('set-cookie',cookie);
      return new Response(null,{status:303,headers});
    }}};
    const res=await route.fetch(request('/account/callback?code=fixture&state='+'a'.repeat(32)),env);
    assert.equal(res.headers.get('location'),expected);
    assert.deepEqual(res.headers.getSetCookie(),cookies);
    assert.match(res.headers.get('cache-control'),/no-store/);
  }
});
