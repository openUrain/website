// Included only in the distinct opt-in composition; default Pages/settings builds do not import this.
import {apexOrigin,boundedBody,responseFailure} from './bridge.mjs';
import {brokerCallback,socialStart,socialCallback,socialCookie,isSocialRoute,socialCookieValue,socialQuery,socialLocation} from './social-policy.mjs';
export const authorityOrigin='https://apex-authority.openurain.internal:19553';
export const authorityBinding='APEX_AUTHORITY_ORIGIN';
export const machineOrigin='https://apex-oidc.openurain.internal:19653';
export const machineBinding='APEX_OIDC_MACHINE_ORIGIN';
const LOGIN='/ui/v2/login';
const DISCOVERY='/.well-known/openid-configuration', JWKS='/oauth/v2/keys', AUTHORIZE='/oauth/v2/authorize';
const VENDOR_AGENT='__Host-zitadel.useragent';
const TOKEN='/oauth/v2/token', REVOKE='/oauth/v2/revoke';
const CONSOLE_CALLBACK='https://console.openurain.com/auth/callback';
const APEX_CALLBACK=apexOrigin+'/account/callback';
const NATIVE_CALLBACK='http://127.0.0.1:18711/callback';
const STRATIDE_WEB_CALLBACK='https://stratide.openurain.com/callback';
const ZIBBLU_DESKTOP_CALLBACK='http://127.0.0.1:18712/callback';
function nativeClients(env) {
  const clients=new Map();
  const pairs=[[env.APEX_AUTHORITY_NATIVE_CLIENT_ID,[NATIVE_CALLBACK,STRATIDE_WEB_CALLBACK]],
    [env.APEX_AUTHORITY_ZIBBLU_DESKTOP_CLIENT_ID,[ZIBBLU_DESKTOP_CALLBACK]]];
  for(const [id,callbacks] of pairs){
    if(id===undefined||id==='')continue;
    if(!/^[0-9]{1,24}$/.test(id)||id===env.APEX_AUTHORITY_WEB_CLIENT_ID||
       id===env.APEX_AUTHORITY_CONSOLE_CLIENT_ID||clients.has(id))
      throw Error('invalid native authority client configuration');
    clients.set(id,callbacks);
  }
  return clients;
}
const authorizing=new Set(['client_id','redirect_uri','response_type','scope','state','nonce','code_challenge','code_challenge_method','prompt']);
const cookiePaths=new Map([['__Host-ou_csrf','/'],['__Host-ou_login_sid','/']]);
const allowedOwnHeaders=['origin','sec-fetch-site','sec-fetch-mode','sec-fetch-dest','user-agent','content-type','accept'];
const allowedOut=['content-type','content-security-policy','x-frame-options','x-content-type-options','permissions-policy','x-robots-tag','retry-after','www-authenticate'];
const MAX_BODY=16*1024, MAX_QUERY=8192;
// The table is static; no environment-configured paths or request-controlled routing.
// Native, recovery, and continuation rows are deliberately added only with trace evidence.
const entries=new Map([
  [LOGIN+'/login',{GET:new Set(['authRequest','notice']),POST:new Set()}],
  [LOGIN+'/recovery',{GET:new Set(['authRequest']),POST:new Set()}],
  [LOGIN+'/reset-password',{GET:new Set(['authRequest']),POST:new Set()}],
  [LOGIN+'/callback',{GET:new Set(['ticket'])}],
  [socialStart,{POST:new Set()}],
  [socialCallback,{GET:new Set()}],
  [brokerCallback,{GET:new Set()}],
  [LOGIN+'/security',{GET:new Set()}],
  [LOGIN+'/security/change-password',{POST:new Set()}],
  [LOGIN+'/security/revoke-sessions',{POST:new Set()}],
  [LOGIN+'/logout',{GET:new Set(),POST:new Set()}],
  [LOGIN+'/register',{GET:new Set(['authRequest']),POST:new Set()}],
  [LOGIN+'/verify-email',{GET:new Set(['authRequest']),POST:new Set()}],
  [LOGIN+'/resend-verification',{POST:new Set()}],
  [LOGIN+'/altcha/challenge',{POST:new Set()}],
  ...['widget.css','widget.js','pbkdf2.js','zh-cn.js'].map(name=>[LOGIN+'/altcha/'+name,{GET:new Set()}]),
  [DISCOVERY,{GET:new Set()}],
  [JWKS,{GET:new Set()}],
  [AUTHORIZE,{GET:authorizing}],
  [TOKEN,{POST:new Set()}],
  [REVOKE,{POST:new Set()}],
]);
const navigation=new Map([
  [LOGIN+'/login',new Set(['authRequest','notice'])],
]);
const mailPaths=new Set(['/register','/resend-verification','/recovery'].map(x=>LOGIN+x));
const enrollmentPaths=new Set(['/register','/verify-email','/resend-verification'].map(x=>LOGIN+x));
const securityPaths=new Set(['/security','/security/change-password','/security/revoke-sessions','/logout'].map(x=>LOGIN+x));
export const isEnrollmentPath=path=>enrollmentPaths.has(path);
export function routeEnabled(path,env){
  return (!isSocialRoute(path)||env?.APEX_SOCIAL_LOGIN_ENABLED==='1')&&
    (!securityPaths.has(path)||env?.APEX_SECURITY_UI_ENABLED==='1')&&
    (!enrollmentPaths.has(path)||env?.APEX_ENROLLMENT_UI_ENABLED==='1');
}
const proofQuery=new Set(['code','state','iss']);
const isLogin=path=>path.startsWith(LOGIN+'/');
const isMachine=path=>path===TOKEN||path===REVOKE;
const loginNotices=new Set(['verified','password_reset','logged_out']);
const vendorAgentValue=/^(?:[A-Za-z0-9_-]{4}){0,64}(?:[A-Za-z0-9_-]{2}==|[A-Za-z0-9_-]{3}=)?$/;
const cookieValue=/^[A-Za-z0-9%._~:@+-]{0,4096}$/;
function filteredQuery(source,allow) {
  if(source.search.length>MAX_QUERY)throw Error('query length');
  const q=new URLSearchParams();
  for(const [key,value] of source.searchParams) {
    if(!allow.has(key)||(key==='notice'&&!loginNotices.has(value)))continue;
    if(q.has(key)||!value||value.length>4096||/[\r\n]/.test(value))throw Error('query value');
    q.append(key,value);
  }
  return q.toString();
}
function requestCookies(value,path,linking) {
  const kept=[];
  for(const piece of (value||'').split(';').map(x=>x.trim())){
    const i=piece.indexOf('=');
    const name=piece.slice(0,i), v=piece.slice(i+1);
    if(i>0 && name===socialCookie && (path===socialStart||path===socialCallback||linking)){
      if(!socialCookieValue(v))throw Error('invalid social cookie');
      keepCookie(piece,kept);
    }else if(i>0 && cookiePaths.has(name) && cookieValue.test(v))keepCookie(piece,kept);
  }
  return kept.join('; ');
}
function keepCookie(piece,target) {
  const name=piece.slice(0,piece.indexOf('='));
  if(target.some(x=>x.startsWith(name+'=')))throw Error('duplicate authority cookie');
  target.push(piece);
}
function validateCookie(value,route,linking) {
  const [pair,...attrs]=value.split(';').map(x=>x.trim());
  const pos=pair.indexOf('='), name=pair.slice(0,pos), transaction=name===socialCookie;
  const path=transaction&&(route===socialStart||route===socialCallback||linking)?'/':cookiePaths.get(name);
  if(pos<=0||!path||!cookieValue.test(pair.slice(pos+1)))throw Error('unknown authority cookie');
  const supplied=new Map();
  for(const attr of attrs){
    const i=attr.indexOf('='),key=(i<0?attr:attr.slice(0,i)).toLowerCase(),v=i<0?'':attr.slice(i+1);
    if(supplied.has(key))throw Error('duplicate cookie attribute');
    supplied.set(key,v);
  }
  if(supplied.size!==5 || supplied.get('path')!==path || supplied.get('secure')!=='' ||
     supplied.get('httponly')!=='' || supplied.get('samesite')?.toLowerCase()!=='lax' ||
     !/^[0-9]{1,4}$/.test(supplied.get('max-age')||'') || +supplied.get('max-age')>7200)throw Error('cookie boundary');
  if(transaction&&linking&&supplied.get('max-age')!=='0')throw Error('unexpected social cookie write');
  if(transaction&&!socialCookieValue(pair.slice(pos+1),supplied.get('max-age')))throw Error('social cookie boundary');
}
function matchAuthorize(clientId,callback,env) {
  const clients=nativeClients(env);
  return /^[0-9]{1,24}$/.test(clientId||'') &&
    ((clientId===env.APEX_AUTHORITY_WEB_CLIENT_ID && callback===APEX_CALLBACK) ||
     clients.get(clientId)?.includes(callback));
}
// Console is a confidential Web app. Its token exchange stays on the private network.
function consoleEnabled(env) {
  const client=env.APEX_AUTHORITY_CONSOLE_CLIENT_ID, audience=env.APEX_AUTHORITY_CONSOLE_AUDIENCE;
  const valid=id=>typeof id==='string' && /^[0-9]{10,24}$/.test(id);
  return valid(client) && valid(audience) &&
    ![audience,env.APEX_AUTHORITY_WEB_CLIENT_ID,env.APEX_AUTHORITY_NATIVE_CLIENT_ID,
      env.APEX_AUTHORITY_ZIBBLU_DESKTOP_CLIENT_ID].includes(client);
}
function verifiedAuthorize(q,env) {
  const p=new URLSearchParams(q);
  const client=p.get('client_id'), callback=p.get('redirect_uri');
  const audience='urn:zitadel:iam:org:project:id:'+env.APEX_AUTHORITY_CONSOLE_AUDIENCE+':aud';
  const bound=callback===CONSOLE_CALLBACK
    ? consoleEnabled(env) && client===env.APEX_AUTHORITY_CONSOLE_CLIENT_ID &&
      (p.get('scope')==='openid '+audience || (env.APEX_CONSOLE_PERSISTENT==='1' && p.get('scope')==='openid offline_access '+audience))
    : matchAuthorize(client,callback,env);
  return bound &&
    p.get('response_type')==='code' && p.get('code_challenge_method')==='S256' &&
    /^[A-Za-z0-9_-]{43}$/.test(p.get('code_challenge')||'') &&
    Boolean(p.get('scope')?.split(' ').includes('openid')) &&
    Boolean(p.get('state')) && Boolean(p.get('nonce')) &&
    (!p.has('prompt') || p.get('prompt')==='login');
}
function safeLocation(value,path,method,env) {
  if(!value || value.length>MAX_QUERY || /[\\\r\n]/.test(value) || value.startsWith('//'))throw Error('location format');
  const url=new URL(value,apexOrigin);
  if(url.username||url.password||url.hash)throw Error('location authority');
  if(isSocialRoute(path))return socialLocation(path,url,apexOrigin);
  const target=url.origin+url.pathname;
  // Do not normalize a different HTTPS authority, port or path into the registered redirect.
  const nativeTarget=[...nativeClients(env).values()].some(callbacks=>callbacks.includes(target)) &&
    (target!==STRATIDE_WEB_CALLBACK || (value.startsWith(STRATIDE_WEB_CALLBACK+'?')&&!value.includes('#')));
  const consoleTarget=target===CONSOLE_CALLBACK && value.startsWith(CONSOLE_CALLBACK+'?') && consoleEnabled(env);
  if(path===LOGIN+'/callback' && (consoleTarget||target===APEX_CALLBACK||nativeTarget)){
    url.search=filteredQuery(url,proofQuery);
    if(!url.searchParams.get('code')||!url.searchParams.get('state')||
       (url.searchParams.has('iss')&&url.searchParams.get('iss')!==apexOrigin))throw Error('callback proof');
    return target===APEX_CALLBACK?url.pathname+url.search:url.href;
  }
  if(url.origin!==apexOrigin)throw Error('location authority');
  if(path===LOGIN+'/login' && method==='POST' && url.pathname==='/account' && !url.search)return '/account';
  const keys=navigation.get(url.pathname);
  const notice=method==='POST'&&url.pathname===LOGIN+'/login'?({
    [LOGIN+'/reset-password']:'password_reset',
    [LOGIN+'/logout']:'logged_out',
    [LOGIN+'/verify-email']:'verified',
  })[path]:undefined;
  const noticeRedirect=notice!==undefined&&url.searchParams.get('notice')===notice;
  if(!keys || !(path===AUTHORIZE||noticeRedirect))throw Error('location authority');
  url.search=filteredQuery(url,notice==='logged_out'?new Set(['notice']):keys);
  if(path===AUTHORIZE&&!url.searchParams.has('authRequest'))throw Error('missing login continuation');
  return url.pathname+url.search;
}
function nativeBody(path,bytes,env) {
  try {
    const form=new URLSearchParams(new TextDecoder('utf-8',{fatal:true}).decode(bytes));
    const client=form.get('client_id');
    const callbacks=nativeClients(env).get(client);
    if(!callbacks)return false;
    const exact=names=>names.length===form.size&&names.every(k=>form.getAll(k).length===1&&
      Boolean(form.get(k))&&!/[\r\n\x00]/.test(form.get(k)));
    if(path===REVOKE)return exact(['client_id','token','token_type_hint'])&&
      ['access_token','refresh_token'].includes(form.get('token_type_hint'));
    if(form.get('grant_type')==='authorization_code')return exact(['client_id','grant_type','code','redirect_uri','code_verifier'])&&
      callbacks.includes(form.get('redirect_uri'))&&/^[A-Za-z0-9._~-]{43,128}$/.test(form.get('code_verifier'));
    if(form.get('grant_type')==='refresh_token')return exact(['client_id','grant_type','refresh_token']);
    return false;
  }catch{return false;}
}
function relay(response,path,method,env,linking) {
  const status=response.status;
  if(status===202){
    // Login V2 cannot yet confirm mail delivery. Preserve the cooldown and retry guidance.
    const type=response.headers.get('content-type')?.split(';')[0].trim().toLowerCase();
    if(method!=='POST'||!mailPaths.has(path)||!['text/html','application/json'].includes(type))throw Error('unexpected pending response');
  }else if(![200,302,303,400,401,403,404,405,413,415,429,502,503].includes(status))throw Error('unexpected status');
  const headers=new Headers({'cache-control':'private, no-store','referrer-policy':'no-referrer'});
  const redirect=status===302||status===303;
  if(redirect){
    headers.set('location',safeLocation(response.headers.get('location'),path,method,env));
    headers.set('x-content-type-options','nosniff');
  }else{
    if(response.headers.has('location'))throw Error('unexpected location');
    for(const key of allowedOut)if(response.headers.has(key))headers.set(key,response.headers.get(key));
    if(headers.get('content-type')?.trim().toLowerCase().startsWith('text/html') &&
      !/(?:^|;)[ \t]*frame-ancestors[ \t]+'none'(?:[ \t]*;|$)/i.test(headers.get('content-security-policy')||''))
      throw Error('authority HTML must deny framing');
  }
  if(response.headers.has('set-cookie')){
    const cookies=response.headers.getSetCookie?.()??response.headers.getAll?.('set-cookie');
    if(!cookies||cookies.length>3)throw Error('cookie list');
    let seenAgent=false;
    const seenCookies=new Set();
    for(const cookie of cookies){
      const pair=cookie.split(';',1)[0], pos=pair.indexOf('=');
      if(pos>0&&pair.slice(0,pos)===VENDOR_AGENT&&(((path===DISCOVERY||path===JWKS)&&status===200)||(path===AUTHORIZE&&redirect))){
        if(seenAgent||pos===pair.length-1||!vendorAgentValue.test(pair.slice(pos+1)))throw Error('invalid vendor cookie');
        seenAgent=true;
        continue; // Deliberately never store or forward this vendor cookie.
      }
      if(!isLogin(path))throw Error('unexpected protocol cookie');
      if((isSocialRoute(path)||linking)&&seenCookies.has(pair.slice(0,pos)))throw Error('duplicate social cookie');
      seenCookies.add(pair.slice(0,pos));
      validateCookie(cookie,path,linking);
      headers.append('set-cookie',cookie);
    }
  }
  if(redirect)void response.body?.cancel().catch(()=>{});
  return new Response(redirect?null:response.body,{status,headers});
}
// Only the managed opt-in Pages caller signs; a dedicated Worker verifies the marker
// and Account must enforce mTLS and consume the exact bound nonce. No direct callers.
export const authorityPaths=Object.freeze([...entries.keys()]);
export const isSignedAuthorityPath=path=>isLogin(path)&&Object.hasOwn(entries.get(path)??{},'POST');
export const isMachineAuthorityPath=isMachine;
export const isEnrollmentSignedGet=(path,method,env)=>method==='GET'&&env?.APEX_ENROLLMENT_UI_ENABLED==='1'&&
  [LOGIN+'/login',LOGIN+'/register',LOGIN+'/verify-email'].includes(path);
export const isAuthoritySignedGet=(path,method,env)=>isEnrollmentSignedGet(path,method,env)||
  (method==='GET'&&env?.APEX_SOCIAL_LOGIN_ENABLED==='1'&&
    (path===LOGIN+'/login'||(path===LOGIN+'/security'&&env?.APEX_SECURITY_UI_ENABLED==='1')));
export async function forwardAuthority(request,env,{trustedIngress,ingressVerifier,signIngress}={}) {
  const url=new URL(request.url), route=entries.get(url.pathname);
  if(url.origin!==apexOrigin||url.username||url.password||url.hash||!route)return responseFailure(404);
  if(!routeEnabled(url.pathname,env))return responseFailure(404);
  if(!Object.hasOwn(route,request.method))return responseFailure(405);
  const machine=isMachine(url.pathname);
  const binding=env?.[machine?machineBinding:authorityBinding];
  if(env?.APEX_AUTHORITY_ENABLED!=='1'||!binding?.fetch)return responseFailure(503);
  let query,linking=false;
  try { query=isSocialRoute(url.pathname)?socialQuery(url.pathname,url):filteredQuery(url,route[request.method]); }
  catch { return responseFailure(400); }
  try { if(url.pathname===AUTHORIZE&&!verifiedAuthorize(query,env))return responseFailure(400); }
  catch { return responseFailure(503); }
  if(url.pathname===LOGIN+'/callback'&&!new URLSearchParams(query).has('ticket'))return responseFailure(400);
  const headers=new Headers();
  for(const key of allowedOwnHeaders)if(request.headers.has(key))headers.set(key,request.headers.get(key));
  async function attachIngress(proofBody){
    const facts={method:request.method,path:url.pathname,body:proofBody};
    let marker=trustedIngress;
    if(typeof signIngress==='function')marker=await signIngress(facts);
    else if(!await ingressVerifier?.verify(marker,facts))return false;
    if(typeof marker!=='string'||!/^[A-Za-z0-9_.-]{48,512}$/.test(marker))return false;
    headers.set('x-openurain-authority-ingress',marker);
    return true;
  }
  if(isAuthoritySignedGet(url.pathname,request.method,env)){
    // Account withholds enrollment CTAs and pilot social buttons without an attested visitor.
    // The enrollment pages themselves can never use the unsigned fallback.
    if(trustedIngress||signIngress||isEnrollmentPath(url.pathname)){
      try{if(!await attachIngress(new Uint8Array(0)))return responseFailure(503);}
      catch{return responseFailure(503);}
    }
  }
  let body;
  if(request.method==='POST'){
    const origin=headers.get('origin'),site=headers.get('sec-fetch-site');
    if(isLogin(url.pathname)&&!((origin===apexOrigin&&(site===null||site==='same-origin'))||
      (origin==='null'&&site==='same-origin'&&headers.get('sec-fetch-mode')==='navigate'&&
       headers.get('sec-fetch-dest')==='document')))return responseFailure(403);
    if(isLogin(url.pathname)){
      if(typeof signIngress!=='function'&&
        (typeof trustedIngress!=='string'||!/^[A-Za-z0-9_.-]{48,512}$/.test(trustedIngress)||
        typeof ingressVerifier?.verify!=='function'))return responseFailure(503);
    }
    const media=request.headers.get('content-type')?.split(';')[0];
    if(media!=='application/x-www-form-urlencoded')return responseFailure(415);
    if(Number(request.headers.get('content-length'))>MAX_BODY)return responseFailure(413);
    try {body=await boundedBody(request.body,MAX_BODY);} catch {return responseFailure(413);}
    if(!body.byteLength)return responseFailure(400);
    if(url.pathname===LOGIN+'/login'&&env.APEX_SOCIAL_LOGIN_ENABLED==='1'){
      const proofs=new URLSearchParams(new TextDecoder().decode(body)).getAll('social_proof');
      if(proofs.length>1||proofs.length===1&&!socialCookieValue(proofs[0]))return responseFailure(400);
      linking=proofs.length===1;
    }
    if(isLogin(url.pathname)){
      try {if(!await attachIngress(body))return responseFailure(503);}
      catch{return responseFailure(503);}
    }
    if(!isLogin(url.pathname)&&(origin!==null||site!==null||!nativeBody(url.pathname,body,env)))return responseFailure(400);
  }
  if(isLogin(url.pathname)){
    try {
      const cookies=requestCookies(request.headers.get('cookie'),url.pathname,linking);
      if(cookies)headers.set('cookie',cookies);
    }catch{return responseFailure(400);}
  }
  try {
    const target=new URL(machine?machineOrigin:authorityOrigin);
    target.pathname=url.pathname;target.search=query;
    return relay(await binding.fetch(new Request(target,{method:request.method,headers,body,
      redirect:'manual',signal:AbortSignal.timeout(15000)})),url.pathname,request.method,env,linking);
  } catch { return responseFailure(503); }
}
