import assert from 'node:assert/strict';
import {test} from 'node:test';
import {randomBytes} from 'node:crypto';
import {mkdtemp,readdir,readFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {Worker} from 'node:worker_threads';
import {productionStore} from './session-store.mjs';
const random=()=>randomBytes(32).toString('base64url');
const txn=()=>({state:random(),nonce:random(),verifier:random()});
async function workspace(t){
  const dir=await mkdtemp(join(tmpdir(),'apex-session-'));
  t.after(()=>rm(dir,{recursive:true,force:true}));
  return {dir,file:join(dir,'session.db')};
}
test('SQLite survives restart, rotates keys, cleans up and never persists raw bearer/state/cookie',async t=>{
  const {dir,file}=await workspace(t);
  const first=random(),second=random(), accessToken='synthetic.access.'+random(), secondToken='synthetic.next.'+random();
  let now=1000;
  const old={active:'v1',keys:{v1:first}}, both={active:'v2',keys:{v1:first,v2:second}};
  const oldStore=productionStore(file,old,{now:()=>now});
  const pending=txn();
  const txCookie=oldStore.begin(pending);
  const {cookie}=oldStore.rotate(null,'synthetic-1',{expires:now+600,device:'browser',accessToken});
  for(const name of await readdir(dir)){
    const bytes=await readFile(join(dir,name));
    for(const privateValue of [accessToken,pending.state,pending.nonce,pending.verifier,cookie,txCookie])
      assert.equal(bytes.includes(privateValue),false);
  }
  oldStore.close();
  const reopened=productionStore(file,both,{now:()=>now});
  assert.deepEqual(reopened.consume(txCookie,pending.state),pending);
  assert.equal(reopened.consume(txCookie,pending.state),null);
  assert.equal(reopened.get(reopened.session(cookie)),accessToken);
  const {cookie:replaced}=reopened.rotate(cookie,'synthetic-1',{expires:now+600,device:'browser',accessToken:secondToken});
  assert.equal(reopened.session(cookie),undefined);
  assert.equal(reopened.get(reopened.session(replaced)),secondToken);
  reopened.close();
  const next=productionStore(file,{active:'v2',keys:{v2:second}},{now:()=>now});
  assert.equal(next.get(next.session(replaced)),secondToken);
  now+=601; next.sweep();
  assert.deepEqual(next.list('synthetic-1'),[]);
  assert.equal(next.session(replaced),undefined);
  next.close();
});
test('Other DB connection notices local logout and revoke without resident bearer cache',async t=>{
  const {file}=await workspace(t);
  const keys={active:'current',keys:{current:random()}};
  const a=productionStore(file,keys,{limit:3,pendingLimit:1});
  const b=productionStore(file,keys,{limit:3,pendingLimit:1});
  t.after(()=>{a.close();b.close();});
  const tx=txn(), p=a.begin(tx);
  assert.throws(()=>b.begin(txn()),/unavailable/);
  assert.deepEqual(b.consume(p,tx.state),tx);
  const add=subject=>({expires:Math.floor(Date.now()/1000)+600,device:'browser',accessToken:'synthetic.'+subject});
  const {cookie:current}=a.rotate(null,'user1',add('user1'));
  const {cookie:older}=b.rotate(null,'user1',add('user1'));
  const {cookie:other}=a.rotate(null,'user2',add('user2'));
  const borrowed=b.session(older);
  assert.equal(b.get(borrowed),'synthetic.user1');
  assert.throws(()=>a.rotate(null,'user3',add('user3')),/unavailable/);
  a.revokeOthers(a.session(current));
  assert.throws(()=>b.get(borrowed),/session unavailable/);
  assert.ok(b.session(other));
  b.logout(current);
  assert.equal(a.session(current),undefined);
});
test('Independent threads competing for one pending login admit exactly one consumer',async t=>{
  const {file}=await workspace(t);
  const keys={active:'test',keys:{test:random()}};
  const a=productionStore(file,keys);
  const pending=txn(), cookie=a.begin(pending);
  const workerSource=`import {parentPort,workerData} from 'node:worker_threads';
    const {productionStore}=await import(workerData.module);
    const store=productionStore(workerData.file,workerData.keys);
    parentPort.postMessage('ready');
    parentPort.once('message',()=>{const value=store.consume(workerData.cookie,workerData.state);store.close();parentPort.postMessage(Boolean(value));});`;
  const workers=Array.from({length:2},()=>new Worker(new URL('data:text/javascript,'+encodeURIComponent(workerSource)),{
    workerData:{file,keys,cookie,state:pending.state,module:new URL('./session-store.mjs',import.meta.url).href},
  }));
  t.after(()=>Promise.all(workers.map(x=>x.terminate())));
  const message=worker=>new Promise((resolve,reject)=>{worker.once('message',resolve);worker.once('error',reject);});
  await Promise.all(workers.map(message));
  const received=workers.map(message);
  workers.forEach(x=>x.postMessage(1));
  assert.deepEqual((await Promise.all(received)).sort(),[false,true]);
  a.close();
});

test('refreshable sessions survive inactivity and multiple years, logout beats rotation',async t=>{
  const {file}=await workspace(t), day=86400;
  let now=100;
  const store=productionStore(file,{active:'test',keys:{test:random()}},{now:()=>now});
  t.after(()=>store.close());
  const token=random();
  const create=()=>store.rotate(null,'demo',{expires:now+300,device:'synthetic',accessToken:random(),refreshToken:token});
  const first=create(),inactive=create();
  assert.equal(first.ttl,400*day);
  for(const d of [31,366,670,1020]){
    now=100+d*day;
    const live=store.session(first.cookie);
    assert.equal(store.renew(live,token,null,true),400*day);
    if(d<400)assert.ok(store.session(inactive.cookie));
  }
  const next=create();
  const old=store.session(next.cookie);
  store.logout(next.cookie);
  assert.throws(()=>store.renew(old,token,null,true),/unavailable/);
  store.revokeOthers(store.session(first.cookie));
  assert.equal(store.session(inactive.cookie),undefined);
  now=100+3650*day;
  assert.equal(store.session(first.cookie),undefined);
});
