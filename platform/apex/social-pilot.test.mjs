import {test} from 'node:test';
import assert from 'node:assert/strict';
import {socialPilot} from './social-pilot.mjs';
import current from './identity-route.mjs';

test('pilot isolates browser entry, provider returns and social tickets from ordinary logins',async()=>{
  const seen=[],ip='192.0.2.5',root='/ui/v2/login/',origin='https://openurain.com';
  const worker=socialPilot(current);
  const env={APEX_AUTHORITY_ENABLED:'1',APEX_SECURITY_UI_ENABLED:'1',APEX_SOCIAL_LOGIN_ENABLED:'1',
    APEX_SOCIAL_PILOT_IP:ip,APEX_AUTHORITY_INGRESS_KEY:Buffer.alloc(32,1).toString('base64url'),
    ACCOUNT_FORM_LIMIT:{limit:async()=>({success:true})},
    APEX_AUTHORITY_ORIGIN:{async fetch(r){
      seen.push([new URL(r.url).pathname,r.headers.get('x-openurain-social-pilot'),r.headers.has('x-openurain-authority-ingress'),await r.text()]);
      return new Response('ok');
    }}};
  async function visit(path,addr=ip,body) {
    const request=new Request(origin+path,{method:body?'POST':'GET',body,headers:{origin,
      'content-type':'application/x-www-form-urlencoded','cf-connecting-ip':addr,'x-openurain-social-pilot':'1'}});
    Object.defineProperty(request,'cf',{value:{colo:'FRA'}});
    return (await worker.fetch(request,env)).status;
  }
  const other='192.0.2.6',ticket=root+'callback?ticket=',random='a'.repeat(43);
  for (const path of ['/idps/callback?state=s&code=c',ticket+'social_'+random,root+'social/callback']) {
    assert.equal(await visit(path,other),404);
  }
  assert.equal(await visit(root+'social/start',other,'x=1'),404);
  assert.deepEqual(seen,[]);
  assert.equal(await visit(root+'security',other),200);
  assert.equal(await visit(root+'security'),200);
  assert.equal(await visit(root+'login?authRequest=fixture'),200);
  assert.equal(await visit(root+'social/start',ip,'x=1'),200);
  assert.equal(await visit('/idps/callback?state=s&code=c'),200);
  assert.equal(await visit(ticket+random),200);
  assert.equal(await visit(ticket+'social_'+random),200);
  assert.deepEqual(seen,[
    [root+'security',null,true,''],[root+'security','1',true,''],[root+'login','1',true,''],
    [root+'social/start','1',true,'x=1'],['/idps/callback','1',false,''],
    [root+'callback',null,false,''],[root+'callback','1',false,''],
  ]);
  env.APEX_SOCIAL_LOGIN_ENABLED='0';
  assert.equal(await visit('/idps/callback?state=s&code=c'),404);
});
