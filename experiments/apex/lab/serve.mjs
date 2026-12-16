// One-shot, synthetic-only Docker rehearsal. The launcher must use an internal network, no
// published ports and a read-only per-process secret volume. This is NOT a Pages entrypoint.
import { readFileSync } from 'node:fs';
import { createServer } from 'node:https';
import { DatabaseSync } from 'node:sqlite';
import { Agent } from 'undici';
import { websiteStore } from '../store.mjs';
import { laboratoryHandler } from './handler.mjs';

const origin='https://openurain-apex.invalid:19453';
const issuer='https://acct-avatar.invalid:19473';
const gatewayOrigin='https://apex-gateway.invalid:19463';
const root='/run/apex-lab/';
if(process.env.APEX_LAB_INTERNAL!=='1' || process.env.NODE_EXTRA_CA_CERTS!==root+'idp-ca.pem' ||
   process.env.NODE_TLS_REJECT_UNAUTHORIZED==='0') throw Error('isolated fixture not configured');
const secretFile=name=>readFileSync(root+name);
const text=name=>secretFile(name).toString('utf8').trim();
const read=name=>readFileSync(new URL('../'+name,import.meta.url));
const db=new DatabaseSync(':memory:');
db.exec(read('schema.sql').toString());
const store=websiteStore({
  prepare(sql){
    const stmt=db.prepare(sql);
    return {bind:(...args)=>({
      first:()=>stmt.get(...args),run:()=>stmt.run(...args),all:()=>({results:stmt.all(...args)})
    })};
  }
});
const gatewayAgent=new Agent({connect:{ca:secretFile('gateway-ca.pem'),cert:secretFile('gateway-client.crt'),
  key:secretFile('gateway-client.key'),rejectUnauthorized:true,minVersion:'TLSv1.2'}});
const idpAgent=new Agent({connect:{ca:secretFile('idp-ca.pem'),rejectUnauthorized:true,minVersion:'TLSv1.2'}});
const fixed=(base,dispatcher)=>(url,init)=>{
  const uri=new URL(url);
  if(uri.origin!==base || uri.username || uri.password || uri.search || uri.hash) throw Error('unexpected destination');
  return fetch(uri,{...init,dispatcher,redirect:'error',credentials:'omit',cache:'no-store'});
};
const handle=await laboratoryHandler({
  origin,issuer,gatewayOrigin,store,clientId:text('client-id'),secret:text('client-secret'),
  projectId:text('project-id'),transportProof:text('transport-proof'),
  gatewayFetch:fixed(gatewayOrigin,gatewayAgent),identityFetch:fixed(issuer,idpAgent)
});
const ui=new Map([
  ['/account/ui.js',[read('web/ui.js'),'text/javascript; charset=utf-8']],
  ['/account/ui.css',[read('web/ui.css'),'text/css; charset=utf-8']],
  ['/account/coast.svg',[read('web/coast.svg'),'image/svg+xml']],
]);
// Public brand files can be mounted from the exact clean website tree; never proxy them.
for(const relative of ['brand/openurain-mark.webp','brand/openurain-wordmark.webp',
  'images/openurain-base.webp','images/openurain-cap.webp','images/ripple.webp']) {
  try {ui.set('/'+relative,[read('../../public/'+relative),'image/webp']);}
  catch(error) {if(error.code!=='ENOENT')throw error;}
}
const cap=2105344;
const server=createServer({key:secretFile('server.key'),cert:secretFile('server.crt'),minVersion:'TLSv1.2',
  requestTimeout:12000,headersTimeout:8000},async(req,res)=>{
  const fail=status=>{
    res.writeHead(status,{'cache-control':'private, no-store','referrer-policy':'no-referrer','content-security-policy':"default-src 'none'; form-action 'none'",'content-type':'text/plain; charset=utf-8'});
    res.end();
  };
  try {
    if(req.headers.host!==new URL(origin).host || !req.url.startsWith('/') || req.url.startsWith('//') ||
       req.url.includes('\\') || req.url.split('?')[0].includes('%') ||
       !['GET','POST'].includes(req.method)) return fail(400);
    const url=new URL(req.url,origin);
    if(url.origin!==origin || url.pathname!==req.url.split('?')[0])return fail(400);
    if(ui.has(url.pathname) && req.method==='GET'){
      const [bytes,type]=ui.get(url.pathname);
      res.writeHead(200,{'cache-control':'private, no-store','referrer-policy':'no-referrer','content-type':type,'x-content-type-options':'nosniff'});
      return res.end(bytes);
    }
    if(url.pathname!=='/account' && !url.pathname.startsWith('/account/'))return fail(404);
    if(req.headers['transfer-encoding'] || Number(req.headers['content-length'])>cap) return fail(413);
    const bytes=[];
    let length=0;
    for await(const chunk of req) {
      if((length+=chunk.length)>cap)return fail(413);
      bytes.push(chunk);
    }
    const headers=new Headers();
    for(const key of ['origin','sec-fetch-site','sec-fetch-mode','sec-fetch-dest','user-agent','cookie','content-type','content-length']){
      if(typeof req.headers[key]==='string')headers.set(key,req.headers[key]);
    }
    const result=await handle(new Request(url,{method:req.method,headers,body:length?Buffer.concat(bytes):undefined}));
    const responseHeaders=Object.fromEntries(result.headers);
    if(result.headers.has('set-cookie')) responseHeaders['set-cookie']=result.headers.getSetCookie();
    res.writeHead(result.status,responseHeaders);
    res.end(Buffer.from(await result.arrayBuffer()));
  } catch { if(!res.headersSent)fail(503);else res.destroy(); }
});
server.listen(19453,'0.0.0.0',()=>console.log('apex isolated ready'));
const stop=()=>{
  server.close();
  server.closeAllConnections();
  db.close();
  gatewayAgent.destroy();
  idpAgent.destroy();
};
setTimeout(stop,20*60*1000).unref();
process.once('SIGTERM',stop);
process.once('SIGINT',stop);
