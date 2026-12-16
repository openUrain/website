import {test} from 'node:test';
import assert from 'node:assert/strict';
import {laboratoryGateway, Expired, Unavailable, labOrigin} from './gateway.mjs';
import {normalize} from './normalize.mjs';
import {opaque} from '../store.mjs';
const host='https://gateway.invalid:19463';
const endpoint=host+'/internal/apex-settings/v1/me';
const session={id:opaque(),subject:'sample',expires:300};
const profile={sub:'sample',displayName:'示例',email:'lin@example.test',emailVerified:true};
function image() {
  return new File([Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=','base64')],'demo.png',{type:'image/png'});
}
async function fixture() {
  let now=100;
  const access=opaque(),proof=opaque(),events=[];
  let handler=()=>Response.json(profile);
  const gateway=await laboratoryGateway({origin:host,transportProof:proof,normalize,now:()=>now,
    internalFetch:async(url,o)=>{
      events.push(o.method+' '+url);
      assert.equal(o.redirect,'error');
      assert.equal(o.headers.get('authorization'),'Bearer '+access);
      assert.equal(o.headers.get('X-OpenUrain-Apex-Transport'),proof);
      assert.equal(o.headers.get('cookie'),null);
      return handler(url,o);
    }});
  return {gateway,events,swap:fn=>{handler=fn;},access,advance:()=>{now=301;}};
}
test('Lab origins exclude real and non-TLS sites',()=>{
  assert.throws(()=>labOrigin('https://openurain.com'));
  assert.throws(()=>labOrigin('http://gateway.invalid'));
  assert.equal(labOrigin(host),host);
});
test('Live presentation and self-only mutation maintain private identity boundary',async()=>{
  const {gateway,events,access,swap}=await fixture();
  await gateway.bind(session,access);
  assert.equal(await gateway.active(session),true);
  swap((url,o)=>{
    if(o.method==='PATCH'){
      assert.deepEqual(JSON.parse(o.body),{displayName:'海风'});
      return Response.json({...profile,displayName:'海风'});
    }
    if(url.endsWith('/avatar')) return new Response(null,{status:404});
    return Response.json(profile);
  });
  assert.equal((await gateway.profile(session)).avatar,false);
  await gateway.edit(session,'海风');
  assert.deepEqual(events,['GET '+endpoint,'GET '+endpoint,'GET '+endpoint,'GET '+endpoint+'/avatar','PATCH '+endpoint]);
});
test('Bounded PNG normalization and readback',async()=>{
  const {gateway,access,swap}=await fixture();
  await gateway.bind(session,access);
  let imageBytes;
  swap((url,o)=>{
    assert.equal(url,endpoint+'/avatar');
    if(o.method==='PUT'){
      assert.equal(o.headers.get('content-type'),'image/png');
      imageBytes=o.body;return new Response(null,{status:204});
    }
    return new Response(imageBytes,{headers:{'content-type':'image/png'}});
  });
  assert.ok(await gateway.upload(session,image()));
  assert.ok(imageBytes.length<=131072);
  assert.deepEqual(await gateway.photo(session),new Uint8Array(imageBytes));
});
test('Revocation and TTL prevent reuse; upstream outage is distinct from logout',async()=>{
  const {gateway,access,swap,advance}=await fixture();
  await gateway.bind(session,access);
  swap(()=>new Response(null,{status:503}));
  await assert.rejects(gateway.active(session),Unavailable);
  swap(()=>new Response(null,{status:401}));
  assert.equal(await gateway.active(session),false);
  swap(()=>Response.json(profile));
  assert.equal(await gateway.active(session),false);
  await gateway.bind(session,access);
  advance();
  await assert.rejects(gateway.photo(session),Expired);
});
test('Another subject cannot bind or recover an existing private grant',async()=>{
  const {gateway,access,swap}=await fixture();
  swap(()=>Response.json({...profile,sub:'other'}));
  await assert.rejects(gateway.bind(session,access),Expired);
  assert.equal(await gateway.active(session),false);
});
