import assert from 'node:assert/strict';
import {test} from 'node:test';
import {brokerCallback,socialStart,socialCallback,socialQuery,socialLocation,socialCookieValue} from './social-policy.mjs';
const apex='https://openurain.com', attempt='x'.repeat(43);
const at=(path,search)=>new URL(path+'?'+search,apex);
const provider=(url,scope)=>{const u=new URL(url);u.search=new URLSearchParams({client_id:'test-client',
  redirect_uri:apex+brokerCallback,response_type:'code',state:'test-intent',scope});return u;};

test('provider redirects are restricted to exact registrations, basic scopes and a separate callback',()=>{
  const github=provider('https://github.com/login/oauth/authorize','user:email');
  const google=provider('https://accounts.google.com/o/oauth2/v2/auth','openid profile email');
  assert.equal(socialLocation(socialStart,github,apex),github.href);
  assert.equal(socialLocation(socialStart,google,apex),google.href);
  for(const [key,value] of [['scope','openid profile email https://www.googleapis.com/auth/drive'],
    ['redirect_uri',apex+socialCallback],['access_type','offline'],['response_mode','form_post']]){
    const changed=new URL(google);changed.searchParams.set(key,value);
    assert.throws(()=>socialLocation(socialStart,changed,apex));
  }
  assert.throws(()=>socialLocation(brokerCallback,github,apex));
  assert.throws(()=>socialLocation(socialCallback,google,apex));
});

test('allowlist state, code and errors; do not relay unrelated provider data or target other URLs',()=>{
  assert.equal(socialQuery(brokerCallback,at(brokerCallback,'state=s&code=c&scope=email&prompt=none')),'state=s&code=c');
  assert.throws(()=>socialQuery(brokerCallback,at(brokerCallback,'state=s&code=c&state=b')));
  const success='attempt='+attempt+'&id=s&token=t';
  const failure='attempt='+attempt+'&id=s&failed=1&error=access_denied&error_description=';
  assert.equal(socialLocation(brokerCallback,at(socialCallback,success),apex),socialCallback+'?'+success);
  assert.equal(socialLocation(brokerCallback,at(socialCallback,failure),apex),socialCallback+'?'+failure);
  assert.throws(()=>socialLocation(brokerCallback,at('/account/callback',success),apex));
  assert.throws(()=>socialQuery(socialCallback,at(socialCallback,success+'&client_id=changed')));
  assert.equal(socialCookieValue(attempt,'300'),true);
  assert.equal(socialCookieValue('','0'),true);
  assert.equal(socialCookieValue(attempt,'900'),false);
});
