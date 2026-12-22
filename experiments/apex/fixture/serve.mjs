import { createServer } from 'node:https';
import { readFileSync, existsSync } from 'node:fs';
import { resolve, sep, extname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import sharp from 'sharp';
import identity from '../../../platform/apex/identity-route.mjs';
import { websiteResponse } from '../../../platform/apex/account-route.mjs';
import { createHandler } from '../account.mjs';
import { websiteStore, opaque } from '../store.mjs';
import { fakeIssuer, syntheticUser } from './identity.mjs';
import { codeFlow } from '../oidc.mjs';
const here = fileURLToPath(new URL('..',import.meta.url));
const dist = resolve(here,'../../dist');
const read = path => readFileSync(resolve(here,path));
const tls = {key:read(process.env.FIXTURE_KEY),cert:read(process.env.NODE_EXTRA_CA_CERTS)};
const db = new DatabaseSync(':memory:');
db.exec(read('schema.sql').toString());
const store = websiteStore({
  prepare(sql) {
    const statement=db.prepare(sql);
    return { bind(...args){
      return { first:()=>statement.get(...args),run:()=>statement.run(...args),all:()=>({results:statement.all(...args)}) };
    }};
  }
});
const fake = {...syntheticUser,allowProfile:true,allowAvatar:true,verified:true,avatar:false};
let picture;
const localAccounts = {
  active:session=>session.subject===fake.sub,
  profile:()=>fake, edit:(_session,name)=>{ fake.name=name; },
  photo:()=>picture,
  async upload(_session,file) {
    try {
      const image=sharp(new Uint8Array(await file.arrayBuffer()),{limitInputPixels:14000000});
      if(!['jpeg','png'].includes((await image.metadata()).format)) return false;
      picture=await image.rotate().resize(320,320).png().toBuffer();
      fake.avatar=true;
      return true;
    } catch {return false;}
  }
};
const answer = (body,status=200,type='text/plain')=>new Response(body,{status,headers:{'content-type':type,'cache-control':'no-store'}});
const types = {'.ico':'image/x-icon','.png':'image/png','.svg':'image/svg+xml','.webp':'image/webp','.css':'text/css','.js':'text/javascript','.woff2':'font/woff2','.html':'text/html; charset=utf-8'};
const asset=(file)=>answer(readFileSync(file),200,types[extname(file)]);
function publicFiles(path) {
  if(['/account/coast.svg','/account/ui.js','/account/ui.css'].includes(path)) return asset(resolve(here,'web',path.split('/').pop()));
  if(['/', '/products','/products/zibblu','/products/stratide'].includes(path)) {
    const html = readFileSync(resolve(dist,path==='/'?'index.html':path.slice(1)+'.html'),'utf8');
    return answer(html,200,types['.html']);
  }
  if(!/^\/(?:brand|images|_astro|fonts)\/[A-Za-z0-9._/-]+$|^\/favicon\.(?:png|ico)$/.test(path)) return answer('',404);
  const file = resolve(dist,'.'+path);
  return file.startsWith(dist+sep)&&existsSync(file)&&types[extname(file)]?asset(file):answer('',404);
}
async function listen(hostname,handle) {
  let origin;
  const server=createServer(tls,async(req,res)=>{
    try {
      if(req.headers.host!==new URL(origin).host || !req.url.startsWith('/') || req.url.startsWith('//')) {res.writeHead(400);return res.end();}
      const parts=[];let size=0;
      for await(const chunk of req){
        size+=chunk.length;if(size>2105344) {res.writeHead(413);return res.end();} parts.push(chunk);
      }
      const request = new Request(origin+req.url,{method:req.method,headers:req.headers,body:parts.length?Buffer.concat(parts):undefined});
      const result = await handle(request);
      const headers = Object.fromEntries(result.headers);
      if(result.headers.has('set-cookie')) headers['set-cookie']=result.headers.getSetCookie();
      // Local-only, release-excluded test instrumentation: assert browser-owned metadata
      // at the receiver, without recording cookie, OAuth, host, or referrer values.
      headers['x-preview-referrer-free']=req.headers.referer===undefined?'yes':'no';
      if(req.method==='POST') headers['x-preview-native-form']=(
        req.headers.origin==='null' && req.headers['sec-fetch-site']==='same-origin' &&
        req.headers['sec-fetch-mode']==='navigate' && req.headers['sec-fetch-dest']==='document'
      )?'yes':'no';
      res.writeHead(result.status,headers);
      res.end(Buffer.from(await result.arrayBuffer()));
    } catch(e) {
      console.warn('fixture failed:',e.name,e.code??'');
      res.writeHead(500);res.end();
    }
  });
  await new Promise((resolve,reject)=>server.on('error',reject).listen(0,'127.0.0.1',resolve));
  origin='https://'+hostname+':'+server.address().port;
  return {origin,server};
}
let provider,handle;
const idp=await listen('localhost',r=>provider.handle(r));
const site=await listen('127.0.0.1', async r=>{
  const path=new URL(r.url).pathname;
  if(path==='/login') {
    const response=await identity.fetch(new Request('https://openurain.com/login'),{APEX_AUTHORITY_ENABLED:'1'});
    // The fixture's synthetic issuer uses a separate loopback origin.
    const csp=response.headers.get('content-security-policy');
    response.headers.set('content-security-policy',csp.replace("form-action 'self'", "form-action 'self' "+idp.origin));
    return response;
  }
  if(path==='/account/callback') return websiteResponse(path,await handle(r));
  if(path==='/account'|| (path.startsWith('/account/')&&!['/account/coast.svg','/account/ui.css','/account/ui.js'].includes(path))) return handle(r);
  return publicFiles(path);
});
const binding={clientId:'loopbackpreview',secret:opaque()};
provider=await fakeIssuer(site.origin,binding);
const flow=codeFlow({...binding,store,fixture:{issuer:idp.origin,origin:site.origin}});
handle=createHandler({flow,store,accounts:localAccounts,preview:true});
console.log(site.origin);
