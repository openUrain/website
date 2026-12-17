import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {runInNewContext} from 'node:vm';
import {setImmediate} from 'node:timers/promises';

test('returning to a website tab reflects login and logout without stale responses winning',async()=>{
  const document=new EventTarget(),window=new EventTarget(),link=Object.assign(new EventTarget(),{textContent:'Log in'});
  const menu=new EventTarget(),toggle=new EventTarget(),avatar=new EventTarget();
  toggle.setAttribute=()=>{};
  avatar.removeAttribute=()=>{};
  const nodes={'.nav-account':link,'.account-toggle':toggle,'img':avatar,'#account-actions':{},
    '.sign-out':new EventTarget(),'[role="alert"]':{}};
  menu.querySelector=selector=>nodes[selector];
  document.querySelector=selector=>selector==='.account-menu'?menu:null;
  document.visibilityState='visible';
  const replies=[];
  const fetch=(path,options)=>{
    assert.equal(path,'/account/presence');
    assert.equal(options.cache,'no-store');
    assert.equal(options.credentials,'same-origin');
    return new Promise(resolve=>replies.push(signedIn=>resolve(Response.json({signedIn}))));
  };
  const source=await readFile(new URL('../../experiments/apex/web/presence.js',import.meta.url),'utf8');
  runInNewContext(source,{document,fetch,addEventListener:window.addEventListener.bind(window)});
  const visit=state=>{
    document.visibilityState=state;
    document.dispatchEvent(new Event('visibilitychange'));
  };
  visit('hidden');
  assert.equal(replies.length,1);
  visit('visible');
  assert.equal(replies.length,2);
  replies[1](true);
  await setImmediate();
  assert.equal(link.hidden,true);
  assert.equal(toggle.hidden,false);
  assert.equal(avatar.src,'/account/avatar');
  replies[0](false);
  await setImmediate();
  assert.equal(link.hidden,true);
  assert.equal(toggle.hidden,false);
  assert.equal(avatar.src,'/account/avatar');
  visit('hidden');
  visit('visible');
  replies[2](false);
  await setImmediate();
  assert.equal(link.hidden,false);
  assert.equal(toggle.hidden,true);
});

test('avatar logout confirms the explicit result and retries without requesting profile HTML',async()=>{
  const document=new EventTarget(),menu=new EventTarget(),logout=new EventTarget();
  const toggle=Object.assign(new EventTarget(),{setAttribute(){}}),link=new EventTarget(),alert={};
  const nodes={'.nav-account':link,'.account-toggle':toggle,img:Object.assign(new EventTarget(),{removeAttribute(){}}),
    '#account-actions':{},'.sign-out':logout,'[role="alert"]':alert};
  menu.querySelector=selector=>nodes[selector];
  menu.contains=()=>false;
  document.querySelector=()=>menu;
  const visits=[],csrf='a'.repeat(64);
  let success=false;
  const fetch=async (path,options)=>{
    visits.push((options.method||'GET')+' '+path);
    if(path==='/account/presence')return Response.json({signedIn:!success});
    if(!options.method)return Response.json({csrf});
    if(options.body.get('csrf')!==csrf)throw Error();
    return {ok:true,redirected:true,url:'https://openurain.com/account/?message='+(success?'logout':'failed')};
  };
  const source=await readFile(new URL('../../experiments/apex/web/presence.js',import.meta.url),'utf8');
  runInNewContext(source,{document,fetch,URL,URLSearchParams,addEventListener(){}});
  await setImmediate();
  logout.dispatchEvent(new Event('click'));
  await setImmediate();
  assert.match(alert.textContent,/无法确认注销/);
  assert.equal(toggle.hidden,false);
  assert.equal(logout.disabled,false);
  success=true;
  logout.dispatchEvent(new Event('click'));
  await setImmediate();
  assert.equal(toggle.hidden,true);
  assert.equal(link.hidden,false);
  assert.equal(alert.textContent,'');
  assert.deepEqual(visits,['GET /account/presence','GET /account/logout','POST /account/logout',
    'GET /account/logout','POST /account/logout','GET /account/presence']);
});
