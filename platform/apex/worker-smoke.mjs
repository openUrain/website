// Optional local Workerd acceptance; requires Miniflare from a pinned isolated Wrangler install.
import {readFile} from 'node:fs/promises';
import assert from 'node:assert/strict';
import {apexOrigin,privateOrigin} from './bridge.mjs';
const modulePath=process.argv[2];
if(!modulePath?.startsWith('/'))throw new Error('pass the absolute path to pinned Miniflare');
const {Miniflare,convertV4MiniflareOptions}=await import(modulePath);
const bridge=await readFile(new URL('bridge.mjs',import.meta.url),'utf8');
const pages=await readFile(new URL('../../dist/_worker.js',import.meta.url),'utf8');
const edge=await readFile(new URL('worker.mjs',import.meta.url),'utf8');
const name='__Host-urain';
const sample='a'.repeat(64);
const headers=new Headers();headers.set('cookie',name+'='+sample+'; unrelated=not_forwarded');
const expiry='; Path=/; Secure; HttpOnly; SameSite=Lax; Max-Age=300';
const mf=new Miniflare(convertV4MiniflareOptions({
  workers:[
    {name:'website-pages',compatibilityDate:'2026-12-16',modules:[{type:'ESModule',path:'index.mjs',contents:pages}],
      serviceBindings:{ASSETS:'test-assets',APEX_ACCOUNT_BRIDGE:'test-bridge'}},
    {name:'test-bridge',compatibilityDate:'2026-12-16',modules:[
      {type:'ESModule',path:'worker.mjs',contents:edge},{type:'ESModule',path:'bridge.mjs',contents:bridge}],
      serviceBindings:{APEX_BFF_ORIGIN:'test-provider'}},
    {name:'test-assets',compatibilityDate:'2026-12-16',modules:true,script:`export default {fetch(){return new Response('static',{headers:{'cache-control':'public,max-age=120'}})}}`},
    {name:'test-provider',compatibilityDate:'2026-12-16',modules:true,script:`export default {async fetch(request){
      const url=new URL(request.url);
      if(url.origin!==${JSON.stringify(privateOrigin)} || url.search || request.headers.get('cookie')!==${JSON.stringify(name+'='+sample)} ||
         request.headers.has('referer') || request.headers.has('authorization'))return new Response('invalid',{status:403});
      if(url.pathname==='/account/logout'){
        if(request.method!=='POST'||(await request.text())!=='csrf=fixture')return new Response('invalid',{status:400});
        const headers=new Headers({location:'/account?message=logout'});
        headers.append('set-cookie',${JSON.stringify(name+'='+expiry)});
        headers.append('set-cookie',${JSON.stringify(name+'-tx='+expiry)});
        return new Response(null,{status:303,headers});
      }
      return Response.json({signedIn:true});
    }}`},
  ],
}));
try {
  const page=await mf.dispatchFetch(apexOrigin+'/products/zibblu',{headers});
  assert.equal(await page.text(),'static');
  assert.equal(page.headers.get('cache-control'),'public,max-age=120');
  const present=await mf.dispatchFetch(apexOrigin+'/account/presence?language=zh-CN',{headers});
  assert.deepEqual(await present.json(),{signedIn:true});
  assert.match(present.headers.get('cache-control'),/no-store/);
  const anon=await mf.dispatchFetch(apexOrigin+'/account/presence');
  assert.deepEqual(await anon.json(),{signedIn:false});
  const logout=await mf.dispatchFetch(apexOrigin+'/account/logout?utm_source=account-settings',{method:'POST',headers,body:'csrf=fixture',redirect:'manual'});
  assert.equal(logout.status,303);
  assert.equal(logout.headers.get('location'),'/account?message=logout');
  assert.equal(logout.headers.get('referrer-policy'),'no-referrer');
  assert.equal(logout.headers.getSetCookie().length,2);
  console.log('PASS real local Workerd Service Bindings: static/cache, boolean/no-store, form, redirect, two independent cookies');
} finally {await mf.dispose();}
