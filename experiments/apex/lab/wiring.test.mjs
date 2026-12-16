import {test} from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import {websiteStore,opaque} from '../store.mjs';
import {fakeIssuer, syntheticUser} from '../fixture/identity.mjs';
import {laboratoryHandler} from './handler.mjs';
const origin='https://site.invalid:19453',issuer='https://issuer.invalid:19473',gatewayOrigin='https://gateway.invalid:19463';
const cookie=(response,name)=>response.headers.getSetCookie().find(v=>v.startsWith(name+'=')).split(';')[0];
const csrf=html=>html.match(/name="csrf" value="([^"]+)"/)[1];
test('Three isolated authorities: real OIDC library, signature+expiry, gateway contract and same-session use',async()=>{
  const db=new DatabaseSync(':memory:');
  db.exec(readFileSync(new URL('../schema.sql',import.meta.url),'utf8'));
  const store=websiteStore({prepare:sql=>({bind:(...args)=>({
    first:()=>db.prepare(sql).get(...args),run:()=>db.prepare(sql).run(...args),all:()=>({results:db.prepare(sql).all(...args)})
  })})});
  const credentials={origin,issuer,gatewayOrigin,projectId:'701001',clientId:'801001',secret:opaque(),transportProof:opaque()};
  const idp=await fakeIssuer(origin,credentials);
  let displayName=syntheticUser.name,photo=false,alive=true;
  let calls=0;
  const handler=await laboratoryHandler({...credentials,store,
    identityFetch:async(url,o)=>{
      assert.equal(new URL(url).origin,issuer);
      return idp.handle(new Request(url,o));
    },
    gatewayFetch:async(url,o)=>{
      assert.ok(url.startsWith(gatewayOrigin+'/internal/apex-settings/v1/me'));
      assert.equal(o.headers.get('x-openurain-apex-transport'),credentials.transportProof);
      assert.ok(o.headers.get('authorization')?.startsWith('Bearer '));
      assert.equal(o.headers.get('cookie'),null);
      calls++;
      if(!alive) return new Response(null,{status:401});
      if(url.endsWith('/avatar')){
        if(o.method==='PUT'){photo=o.body;return new Response(null,{status:204});}
        return photo?new Response(photo,{headers:{'content-type':'image/png'}}):new Response(null,{status:404});
      }
      if(o.method==='PATCH') displayName=JSON.parse(o.body).displayName;
      return Response.json({displayName,sub:syntheticUser.sub,email:syntheticUser.email,emailVerified:true});
    },
  });
  const get=(url,cookie='')=>handler(new Request(new URL(url,origin),{headers:{cookie}}));
  const post=(path,cookie,body)=>{
    const data=new URLSearchParams(body).toString();
    return handler(new Request(origin+path,{method:'POST',body:data,headers:{origin,cookie,
      'content-type':'application/x-www-form-urlencoded','content-length':String(data.length)}}));
  };
  const entry=await get('/account');
  assert.equal(entry.headers.get('referrer-policy'),'no-referrer');
  assert.equal(entry.headers.get('content-security-policy').split('; ').at(-1),"form-action 'self' "+issuer);
  const jump=await post('/account/login',cookie(entry,'__Host-urain-entry'),{csrf:csrf(await entry.text())});
  const auth=await idp.handle(new Request(jump.headers.get('location')));
  const callback=await get(auth.headers.get('location'),cookie(jump,'__Host-urain-tx'));
  assert.equal(callback.headers.get('location'),'/account');
  assert.equal(callback.headers.get('referrer-policy'),'no-referrer');
  assert.match(callback.headers.get('content-security-policy'),/; form-action 'none'$/);
  const sid=cookie(callback,'__Host-urain');
  const current=await store.session(sid.split('=')[1]);
  assert.ok(current.expires-current.started<=600);
  const profileResponse=await get('/account',sid);
  assert.equal(profileResponse.headers.get('referrer-policy'),'no-referrer');
  assert.match(profileResponse.headers.get('content-security-policy'),/; form-action 'self'$/);
  const profile=await profileResponse.text();
  assert.ok(profile.includes(displayName) && !profile.includes(syntheticUser.sub) && !profile.includes(credentials.transportProof));
  const edit=await post('/account/profile',sid,{csrf:csrf(profile),name:'风起'});
  assert.equal(edit.status,303);
  assert.ok((await (await get('/account',sid)).text()).includes('风起'));
  const body=new FormData();
  body.set('csrf',csrf(profile));
  body.set('avatar',new File([Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=','base64')],'logo.png',{type:'image/png'}));
  const form=new Request(origin+'/account/avatar',{method:'POST',headers:{origin,cookie:sid},body});
  const bytes=await form.arrayBuffer();form.headers.set('content-length',String(bytes.byteLength));
  const result=await handler(new Request(form.url,{method:'POST',headers:form.headers,body:bytes}));
  assert.equal(result.status,303);
  assert.ok(photo && photo.byteLength<=131072);
  const image=await get('/account/avatar',sid);
  assert.equal(image.status,200);
  assert.match(image.headers.get('cache-control'),/no-store/);
  assert.deepEqual(new Uint8Array(await image.arrayBuffer()),new Uint8Array(photo));
  assert.ok(calls>=8);
  assert.equal(idp.count,1);
  alive=false;
  assert.deepEqual(await (await get('/account/presence',sid)).json(),{signedIn:false});
  db.close();
});
