import {DatabaseSync} from 'node:sqlite';
import {createCipheriv,createDecipheriv,createHash,randomBytes} from 'node:crypto';
import {Expired,Unavailable} from '../settings-gateway.mjs';

// The server grant follows Account. A browser cookie has its own renewable
// lifetime; renewing it never extends an upstream grant or revives logout.
const browserAge=400*86400, grantLifetime=3650*86400;
const ttl=1800, txTtl=300;
const maxSession=8192,maxPerSubject=16,maxPending=2048, maxBytes=280*1024*1024;
const cookieFormat=/^[a-f0-9]{64}$/;
const identifier=/^[A-Za-z0-9_-]{1,128}$/;
const tokenFormat=/^[A-Za-z0-9._~-]{1,16384}$/;
const opaque=()=>randomBytes(32).toString('hex');
const hash=value=>createHash('sha256').update(value).digest('hex');
const digest=value=>cookieFormat.test(value||'')?hash(value):null;
const frames=(name,...values)=>Buffer.from(JSON.stringify(['openurain-apex',1,name,...values]));
const parseKeyring=config=>{
  const active=config?.active;
  const entries=Object.entries(config?.keys??{});
  if(!identifier.test(active||'') || entries.length<1 || entries.length>2)throw new Error('invalid account keyring');
  const keys=new Map(entries.map(([id,value])=>{
    if(!identifier.test(id)||typeof value!=='string'||!/^[A-Za-z0-9_-]{43}$/.test(value))throw new Error('invalid account keyring');
    const key=Buffer.from(value,'base64url');
    if(key.length!==32||key.toString('base64url')!==value)throw new Error('invalid account keyring');
    return [id,key];
  }));
  if(!keys.has(active))throw new Error('invalid account keyring');
  function seal(data,aad) {
    const iv=randomBytes(12);
    const cipher=createCipheriv('aes-256-gcm',keys.get(active),iv);
    cipher.setAAD(aad);
    const encrypted=Buffer.concat([cipher.update(data,'utf8'),cipher.final()]);
    return [active,Buffer.concat([iv,cipher.getAuthTag(),encrypted])];
  }
  function open(id,payload,aad) {
    try{
      const content=Buffer.from(payload);
      const cipher=createDecipheriv('aes-256-gcm',keys.get(id),content.subarray(0,12));
      cipher.setAAD(aad);
      cipher.setAuthTag(content.subarray(12,28));
      return Buffer.concat([cipher.update(content.subarray(28)),cipher.final()]).toString('utf8');
    } catch { throw new Unavailable(); }
  }
  return {seal,open};
};

// One local database/authority, not a replica or shared filesystem. WAL and BEGIN IMMEDIATE
// serialize capacity checks, grant rotation and revocations across workers on this OVH host.
export function productionStore(path,keyring,{now=()=>Math.floor(Date.now()/1000),limit=maxSession,pendingLimit=maxPending}={}) {
  if(typeof path!=='string'||!path.startsWith('/')||!Number.isInteger(limit)||limit<1||limit>maxSession||
    !Number.isInteger(pendingLimit)||pendingLimit<1||pendingLimit>maxPending)throw new Error('invalid session store');
  const crypto=parseKeyring(keyring);
  const db=new DatabaseSync(path);
  db.exec('PRAGMA busy_timeout=3500; PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL; PRAGMA secure_delete=ON; PRAGMA journal_size_limit=4194304;');
  db.exec('PRAGMA max_page_count='+Math.floor(maxBytes/db.prepare('PRAGMA page_size').get().page_size)+';');
  db.exec(`CREATE TABLE IF NOT EXISTS apex_tx_v1 (
    id TEXT PRIMARY KEY, state TEXT NOT NULL, expires INTEGER NOT NULL, key_id TEXT NOT NULL, sealed BLOB NOT NULL
  ) STRICT;
  CREATE INDEX IF NOT EXISTS apex_tx_expiry ON apex_tx_v1(expires);
  CREATE TABLE IF NOT EXISTS apex_session_v1 (
    id TEXT PRIMARY KEY, subject TEXT NOT NULL, csrf TEXT NOT NULL, started INTEGER NOT NULL, expires INTEGER NOT NULL,
    device TEXT NOT NULL, key_id TEXT NOT NULL, sealed BLOB NOT NULL
  ) STRICT;
  CREATE INDEX IF NOT EXISTS apex_session_expiry ON apex_session_v1(expires);
  CREATE INDEX IF NOT EXISTS apex_session_subject ON apex_session_v1(subject,expires);`);
  const atomic=fn=>{
    db.exec('BEGIN IMMEDIATE');
    try {const result=fn();db.exec('COMMIT');return result;}
    catch(error){db.exec('ROLLBACK');throw error;}
  };
  const run=(sql,...args)=>db.prepare(sql).run(...args);
  const get=(sql,...args)=>db.prepare(sql).get(...args);
  const pruneTx=at=>run('DELETE FROM apex_tx_v1 WHERE expires <= ?',at);
  const pruneSessions=at=>run('DELETE FROM apex_session_v1 WHERE expires <= ?',at);
  const check=()=>atomic(()=>{const at=now();pruneTx(at);pruneSessions(at);});
  const readSession=(id,at)=>get('SELECT id,subject,csrf,started,expires,device FROM apex_session_v1 WHERE id=? AND expires>?',id,at);
  return {
    begin({state,nonce,verifier}){
      if(![state,nonce,verifier].every(x=>typeof x==='string'&&/^[A-Za-z0-9_-]{32,128}$/.test(x)))throw new Unavailable();
      return atomic(()=>{
        const at=now(),expires=at+txTtl,cookie=opaque(),id=hash(cookie),stateDigest=hash(state);
        pruneTx(at);
        if(get('SELECT count(*) AS n FROM apex_tx_v1').n>=pendingLimit)throw new Unavailable();
        const [key,blob]=crypto.seal(JSON.stringify([nonce,verifier]),frames('login',id,stateDigest,expires));
        run('INSERT INTO apex_tx_v1 VALUES(?,?,?,?,?)',id,stateDigest,expires,key,blob);
        return cookie;
      });
    },
    consume(cookie,state){
      if(!digest(cookie)||typeof state!=='string'||!/^[A-Za-z0-9_-]{32,128}$/.test(state))return null;
      const id=digest(cookie),stateDigest=hash(state);
      // A single DELETE RETURNING both checks and burns the transaction in every process.
      const entry=get('DELETE FROM apex_tx_v1 WHERE id=? AND state=? AND expires>? RETURNING expires,key_id,sealed',id,stateDigest,now());
      if(!entry)return null;
      const [nonce,verifier]=JSON.parse(crypto.open(entry.key_id,entry.sealed,frames('login',id,stateDigest,entry.expires)));
      return {state,nonce,verifier};
    },
    rotate(previous,subject,{expires,device,accessToken,refreshToken}){
      if(typeof subject!=='string' || !identifier.test(subject)||typeof accessToken!=='string'||!tokenFormat.test(accessToken) ||
        typeof device!=='string'||device.length>100||!Number.isSafeInteger(expires))throw new Unavailable();
      return atomic(()=>{
        const started=now(),remaining=expires-started;
        if(remaining<1||remaining>ttl)throw new Unavailable();
        pruneSessions(started);
        const previousId=digest(previous);
        if(previousId)run('DELETE FROM apex_session_v1 WHERE id=?',previousId);
        if(get('SELECT count(*) AS n FROM apex_session_v1').n>=limit||
          get('SELECT count(*) AS n FROM apex_session_v1 WHERE subject=?',subject).n>=maxPerSubject)throw new Unavailable();
        const cookie=opaque(),id=hash(cookie);
        let payload=accessToken;
        if(refreshToken!==undefined){
          if(typeof refreshToken!=='string'||!tokenFormat.test(refreshToken))throw new Unavailable();
          payload=JSON.stringify({accessToken,refreshToken,accessUntil:expires});
          expires=started+grantLifetime;
        }
        const [key,blob]=crypto.seal(payload,frames('session',id,subject,expires));
        run('INSERT INTO apex_session_v1 VALUES(?,?,?,?,?,?,?,?)',id,subject,opaque(),started,expires,device,key,blob);
        return {cookie,ttl:Math.min(browserAge,expires-started)};
      });
    },
    session(cookie){const id=digest(cookie);return id?readSession(id,now()):null;},
    list(subject){
      return db.prepare('SELECT id,device,started FROM apex_session_v1 WHERE subject=? AND expires>? ORDER BY started DESC')
        .all(subject,now());
    },
    logout(cookie){const id=digest(cookie);if(id)run('DELETE FROM apex_session_v1 WHERE id=?',id);},
    revokeOthers(current){
      atomic(()=>{
        const session=readSession(current.id,now());
        if(!session||session.subject!==current.subject)throw new Expired();
        run('DELETE FROM apex_session_v1 WHERE subject=? AND id!=?',session.subject,session.id);
      });
    },
    grant(session){
      const entry=get('SELECT key_id,sealed,expires FROM apex_session_v1 WHERE id=? AND subject=? AND expires>?',
        session.id,session.subject,now());
      if(!entry)throw new Expired();
      const payload=crypto.open(entry.key_id,entry.sealed,frames('session',session.id,session.subject,entry.expires));
      return payload.startsWith('{')?JSON.parse(payload):{accessToken:payload};
    },
    get(session){return this.grant(session).accessToken;},
    renew(session,expected,next,extend){
      return atomic(()=>{
        const at=now(), row=readSession(session.id,at);
        if(!row || row.subject!==session.subject||row.started+grantLifetime<=at)throw new Expired();
        const stored=this.grant(session);
        if(!stored.refreshToken||stored.refreshToken!==expected)throw new Unavailable();
        if(next && (!tokenFormat.test(next.accessToken)||!tokenFormat.test(next.refreshToken)||
          !Number.isSafeInteger(next.accessUntil)||next.accessUntil<=at))throw new Unavailable();
        const expires=extend?row.started+grantLifetime:row.expires;
        if(next||expires!==row.expires){
          const [key,blob]=crypto.seal(JSON.stringify(next||stored),frames('session',row.id,row.subject,expires));
          run('UPDATE apex_session_v1 SET key_id=?,sealed=?,expires=? WHERE id=?',key,blob,expires,row.id);
        }
        session.expires=expires;
        return Math.min(browserAge,expires-at);
      });
    },
    forget(session){
      if(session?.id)run('DELETE FROM apex_session_v1 WHERE id=? AND subject=?',session.id,session.subject);
    },
    sweep:check,
    close(){db.close();},
  };
}
