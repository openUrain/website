import {createServer} from 'node:https';
import {Readable} from 'node:stream';
import {timingSafeEqual} from 'node:crypto';
import {Agent,buildConnector} from 'undici';
import {createHandler} from '../account.mjs';
import {codeFlow} from '../oidc.mjs';
import {settingsGateway,Expired} from '../settings-gateway.mjs';
import {normalize} from '../picture.mjs';
import {accountIssuer,apexOrigin,privateOrigin,accountHeaders,boundedBody,
  inputLimit,isAccountPath,supportsRequest,responseFailure,cleanAccountQuery} from '../../../platform/apex/bridge.mjs';

export const gatewayOrigin='https://apex-settings.openurain.internal:19463';
export function privateIpv4(ip) {
  if(typeof ip!=='string'||!/^\d{1,3}(?:\.\d{1,3}){3}$/.test(ip))return false;
  const [a,b,...tail]=ip.split('.').map(Number);
  return [a,b,...tail].every(n=>n<256) && [a,b,...tail].join('.')===ip &&
    ((a===127&&b===0&&tail[0]===0&&tail[1]===1)||a===10||(a===172&&b>=16&&b<=31)||(a===192&&b===168));
}
export function fixedPrivateTransport({origin,address,port,tls}) {
  if(!privateIpv4(address)||!Number.isInteger(port)||port<1||port>65535||
    ![accountIssuer,apexOrigin,gatewayOrigin].includes(origin)||!tls.ca)throw Error('private transport not configured');
  const host=new URL(origin).hostname;
  // Transport addresses are fixed before startup; SNI, HTTP Host and issuer stay canonical.
  const connect=buildConnector({...tls,rejectUnauthorized:true,minVersion:'TLSv1.2',timeout:4000});
  const dispatcher=new Agent({maxRedirections:0,connect(options,callback){
    if(options.hostname!==host||options.protocol!=='https:')return callback(Error('unexpected identity destination'));
    connect({...options,hostname:address,host:address,servername:host,port},callback);
  }});
  return {
    async fetch(url,init){
      const uri=new URL(url);
      if(uri.origin!==origin||uri.username||uri.password||uri.hash||uri.search)throw Error('unexpected identity request');
      return fetch(uri,{...init,dispatcher,redirect:'error',credentials:'omit',cache:'no-store'});
    },close:()=>dispatcher.close(),
  };
}
export function productionHandler({store,clientId,secret,projectId,identityFetch,gatewayFetch,transportProof,issuer=accountIssuer,persistent=false}) {
  if(!/^\d{1,24}$/.test(clientId||'')||!/^\d{1,24}$/.test(projectId||'')||typeof secret!=='string'||
    secret.length<24||secret===transportProof)throw Error('invalid account client');
  const accounts=settingsGateway({origin:gatewayOrigin,internalFetch:gatewayFetch,transportProof,normalize,grants:store});
  const flow=codeFlow({clientId,secret,store,production:{projectId,identityFetch,admit:accounts.admit,issuer,persistent}});
  const inflight=new Map();
  async function refresh(session) {
    if(!persistent)return;
    const existing=inflight.get(session.id);
    if(existing)return existing;
    const job=(async()=>{
      const old=store.grant(session);
      if(!old.refreshToken || old.accessUntil>Date.now()/1000+30)return;
      try {
        const next=await flow.refresh(session.subject,old.refreshToken);
        // Commit only to a live session. The gateway still verifies each use.
        store.renew(session,old.refreshToken,next,false);
      } catch (err) {
        if(err.error==='invalid_grant'){store.forget(session);throw new Expired();}
        throw err;
      }
    })();
    inflight.set(session.id,job);
    try {await job;} finally {inflight.delete(session.id);}
  }
  const handle=createHandler({flow,store,accounts,refresh});
  return async request=>{
    try {return await handle(request);}
    catch(error){return responseFailure(error instanceof Expired?401:503);}
  };
}
export function privateIngress({handle,tls,pins,issuer=accountIssuer}) {
  if(![accountIssuer,apexOrigin].includes(issuer)||![1,2].includes(pins?.length)||!pins.every(x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x))||
    !tls.ca||!tls.key||!tls.cert)throw Error('ingress mTLS not configured');
  const fingerprints=pins.map(x=>Buffer.from(x,'hex'));
  const target=new URL(privateOrigin);
  const server=createServer({...tls,minVersion:'TLSv1.2',requestCert:true,rejectUnauthorized:true,maxHeaderSize:16384,
    requestTimeout:20000,headersTimeout:6000,keepAliveTimeout:3000},async(req,res)=>{
    const send=async result=>{
      if(res.destroyed)return;
      const headers=Object.fromEntries(result.headers);
      if(result.headers.has('set-cookie'))headers['set-cookie']=result.headers.getSetCookie();
      res.writeHead(result.status,headers);
      res.end(Buffer.from(await result.arrayBuffer()));
    };
    try {
      const fingerprint=(req.socket.getPeerCertificate().fingerprint256||'').replaceAll(':','');
      if(!req.socket.authorized||fingerprint.length!==64||
        !fingerprints.some(x=>timingSafeEqual(x,Buffer.from(fingerprint,'hex'))))return await send(responseFailure(403));
      if(![target.host,target.hostname].includes(req.headers.host)||!req.url?.startsWith('/')||req.url.startsWith('//')||
        req.url.includes('\\')||req.url.includes('#')||req.url.length>8319)return await send(responseFailure(400));
      const url=new URL(apexOrigin+req.url);
      if(url.pathname!==req.url.split('?')[0]||!isAccountPath(url.pathname))return await send(responseFailure(404));
      if(!supportsRequest(url.pathname,req.method))return await send(responseFailure(405));
      url.search=cleanAccountQuery(url,req.method,issuer);
      const headers=accountHeaders(new Headers(req.headers));
      let body;
      if(req.method==='POST'){
        const max=inputLimit(url.pathname);
        if(Number(req.headers['content-length'])>max)return await send(responseFailure(413));
        try {body=await boundedBody(Readable.toWeb(req),max);}
        catch {return await send(responseFailure(413));}
        if(!body.length)return await send(responseFailure(400));
        headers.set('content-length',String(body.length));
      }
      const result=await handle(new Request(url,{method:req.method,headers,body}));
      await send(result);
    } catch {
      if(!res.headersSent)await send(responseFailure(503));
      else res.destroy();
    }
  });
  server.maxConnections=128;
  return server;
}
