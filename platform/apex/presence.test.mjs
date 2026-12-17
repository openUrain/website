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
