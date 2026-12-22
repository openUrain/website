import {readFileSync,statSync} from 'node:fs';
import {join} from 'node:path';
import {accountIssuer,settingsIssuer} from '../../../platform/apex/bridge.mjs';
import {productionStore} from './session-store.mjs';
import {fixedPrivateTransport,gatewayOrigin,privateIngress,privateIpv4,productionHandler} from './runtime.mjs';

// Resolve a fixed authority before touching state, credentials or listeners.
export function backchannelIssuer(env) {
  const issuer=settingsIssuer(env.APEX_ACCOUNT_ISSUER_MODE);
  const expected=env.APEX_IDP_EXPECTED_ISSUER;
  if((expected!==undefined&&expected!==issuer)||(issuer!==accountIssuer&&expected!==issuer))
    throw Error('private identity issuer mismatch');
  return issuer;
}

// Keep the old session store and in-flight logins available during a cutover.
// Ports are fixed. A caller can neither choose a destination nor mix issuers.
export function privatePorts(env) {
  const issuer=backchannelIssuer(env);
  if (env.APEX_PARALLEL_ORIGIN===undefined) return {settings:19453,gateway:19463,identity:19473};
  if (env.APEX_PARALLEL_ORIGIN!=='1'||issuer!==settingsIssuer('apex'))
    throw Error('unexpected parallel identity issuer');
  return {settings:19753,gateway:19763,identity:19773};
}

export function settingsWiring({env,read,store}) {
  const issuer=backchannelIssuer(env);
  const ports=privatePorts(env);
  const text=name=>read(name).toString('utf8').trim();
  const idp=fixedPrivateTransport({origin:issuer,address:env.APEX_IDP_PRIVATE_IP,port:ports.identity,tls:{
    ca:read('idp-ca'),...(ports.identity===19773?{cert:read('gateway-client-cert'),key:read('gateway-client-key')}:{})
  }});
  const gateway=fixedPrivateTransport({origin:gatewayOrigin,address:env.APEX_GATEWAY_PRIVATE_IP,port:ports.gateway,tls:{
    ca:read('gateway-ca'),cert:read('gateway-client-cert'),key:read('gateway-client-key'),
  }});
  const handle=productionHandler({store,persistent:ports.identity===19773,identityFetch:idp.fetch,gatewayFetch:gateway.fetch,issuer,clientId:text('oidc-client-id'),
    secret:text('oidc-client-secret'),projectId:text('oidc-project-id'),transportProof:text('gateway-transport')});
  const server=privateIngress({handle,issuer,pins:text('bridge-client-pins').split(/\s+/),tls:{
    ca:read('bridge-client-ca'),key:read('bridge-server-key'),cert:read('bridge-server-cert'),
  }});
  return {idp,gateway,server};
}

async function start() {
  const env=process.env;
  if(env.APEX_ACCOUNT_ENABLE!=='1'||env.NODE_TLS_REJECT_UNAUTHORIZED==='0'||process.getuid?.()===0)
    throw Error('disabled');
  const ports=privatePorts(env);
  const state=env.STATE_DIRECTORY, credentials=env.CREDENTIALS_DIRECTORY;
  const bind=env.APEX_PRIVATE_BIND;
  if(!privateIpv4(bind)||!state?.startsWith('/')||!credentials?.startsWith('/')||
     !statSync(state).isDirectory()||statSync(state).uid!==process.getuid()||(statSync(state).mode&0o077)!==0)
    throw Error('isolated directories required');
  process.umask(0o077);
  const read=name=>readFileSync(join(credentials,name));
  const text=name=>read(name).toString('utf8').trim();
  const store=productionStore(join(state,'apex-session.sqlite'),JSON.parse(text('session-keys')));
  store.sweep();
  const {idp,gateway,server}=settingsWiring({env,read,store});
  const sweep=setInterval(()=>{try{store.sweep();}catch{console.error('apex session sweep unavailable');}},60000);
  sweep.unref();
  server.on('error',()=>{console.error('apex private listener unavailable');process.exit(1);});
  server.listen(ports.settings,bind,()=>console.log('apex private listener ready'));
  let closing=false;
  const stop=()=>{
    if(closing)return;
    closing=true;
    clearInterval(sweep);
    server.close(async()=>{
      await Promise.allSettled([idp.close(),gateway.close()]);
      store.close();
    });
    server.closeIdleConnections();
  };
  process.once('SIGTERM',stop);
  process.once('SIGINT',stop);
}
if(import.meta.main)start().catch(()=>{console.error('apex private service disabled or not configured');process.exit(1);});
