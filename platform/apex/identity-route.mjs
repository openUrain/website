import {apexOrigin,boundedBody,responseFailure} from './bridge.mjs';
import {authorityPaths,forwardAuthority,isSignedAuthorityPath,isAuthoritySignedGet,isEnrollmentPath,routeEnabled} from './authority.mjs';
import {authorityIngressContract,ingressKey} from './authority-ingress.mjs';
import {originalVisitor} from './composition.mjs';

const login='/ui/v2/login';
const pageRedirect=path=>new Response(null,{status:303,headers:{
  location:path,'cache-control':'private, no-store','referrer-policy':'no-referrer',
  'content-security-policy':"default-src 'none'; frame-ancestors 'none'",'x-content-type-options':'nosniff',
}});

// ZITADEL also describes private UserInfo, introspection and other grants.
// Never direct public clients to send credentials to a Pages fallback.
const publicEndpoints={
  issuer:'',authorization_endpoint:'/oauth/v2/authorize',token_endpoint:'/oauth/v2/token',
  revocation_endpoint:'/oauth/v2/revoke',jwks_uri:'/oauth/v2/keys',
};
const publicMethods={
  response_types_supported:['code'],response_modes_supported:['query'],
  grant_types_supported:['authorization_code','refresh_token'],
  token_endpoint_auth_methods_supported:['none'],revocation_endpoint_auth_methods_supported:['none'],
  code_challenge_methods_supported:['S256'],subject_types_supported:['public'],
  id_token_signing_alg_values_supported:['RS256'],
};
async function publicDiscovery(response){
  if(response.status!==200)return response;
  try {
    if(!/^application\/json(?:;|$)/i.test(response.headers.get('content-type')||''))throw Error('metadata type');
    const bytes=await boundedBody(response.body,64*1024);
    const upstream=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes));
    const result={request_parameter_supported:false,request_uri_parameter_supported:false};
    for(const [key,path] of Object.entries(publicEndpoints)){
      if(upstream[key]!==apexOrigin+path)throw Error('metadata origin');
      result[key]=upstream[key];
    }
    for(const [key,allowed] of Object.entries(publicMethods)){
      if(!Array.isArray(upstream[key])||!allowed.every(value=>upstream[key].includes(value)))throw Error('metadata methods');
      result[key]=allowed;
    }
    for(const key of ['scopes_supported','claims_supported','ui_locales_supported']){
      if(Array.isArray(upstream[key]))result[key]=upstream[key];
    }
    return Response.json(result,{headers:response.headers});
  }catch{return responseFailure(503);}
}

// The account entry still owns the CSRF-protected POST. An existing login
// document keeps its continuation in the current tab's history entry only.
const entry = `<!doctype html><html lang="zh-CN"><meta charset="utf-8">
<title>登录 — openUrain Account</title>
<meta name="viewport" content="width=device-width,initial-scale=1">
<noscript><a href="/account">登录 openUrain</a></noscript>
<form id="start-login" method="post" action="/account/login" hidden><input type="hidden" name="csrf"></form>
<script>
(async () => {
  const ref=history.state?.loginRequest;
  if (typeof ref==='string' && /^[A-Za-z0-9_-]{1,256}$/.test(ref)) {
    location.replace('/ui/v2/login/login?authRequest='+encodeURIComponent(ref));
    return;
  }
  try {
    const get=path=>fetch(path,{cache:'no-store',credentials:'same-origin',mode:'same-origin',redirect:'error',signal:AbortSignal.timeout(8000)});
    // Presence is a hint. A missing hint must not interrupt login or create a second POST.
    try {
      const presence=await get('/account/presence');
      if(presence.ok && (await presence.json()).signedIn===true){location.replace('/');return;}
    } catch { /* Continue through the normal Account session gate. */ }
    // Only take the CSRF field from the existing Account form. Never copy its DOM or a target URL.
    const challenge=await get('/account');
    if(challenge.ok){
      const page=new DOMParser().parseFromString(await challenge.text(),'text/html');
      const csrf=page.querySelector('form[method="post"][action="/account/login"] input[type="hidden"][name="csrf"]')?.value;
      if(/^[a-f0-9]{64}$/.test(csrf||'')){
        const form=document.getElementById('start-login');
        form.elements.csrf.value=csrf;
        form.requestSubmit();
        return;
      }
    }
  } catch { /* The manual Account entry remains available. */ }
  location.replace('/account');
})();
</script></html>`;

export default {async fetch(request,env){
  const url=new URL(request.url),path=url.pathname;
  if(url.origin===apexOrigin && path==='/login'){
    if(request.method!=='GET')return responseFailure(405);
    if(url.search)return responseFailure(400);
    if(env.APEX_AUTHORITY_ENABLED!=='1')return responseFailure(503);
    const nonce=crypto.randomUUID().replaceAll('-','');
    return new Response(entry.replace('<script>','<script nonce="'+nonce+'">'),{headers:{
      'content-type':'text/html; charset=utf-8','cache-control':'private, no-store',
      'referrer-policy':'no-referrer','x-content-type-options':'nosniff',
      'content-security-policy':"default-src 'none'; script-src 'nonce-"+nonce+"'; connect-src 'self'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'",
    }});
  }
  if(url.origin!==apexOrigin || ![login,login+'/',...authorityPaths].includes(path))return responseFailure(404);
  if(!routeEnabled(path,env))return responseFailure(404);
  if(env.APEX_AUTHORITY_ENABLED!=='1')return responseFailure(503);
  if(path==='/.well-known/openid-configuration')return publicDiscovery(await forwardAuthority(request,env));
  if(path===login || path===login+'/'){
    if(request.method!=='GET')return responseFailure(405);
    const q=url.searchParams,ref=q.get('authRequest');
    return pageRedirect(q.size===1 && ref && /^[A-Za-z0-9_-]{1,256}$/.test(ref)
      ?login+'/login?authRequest='+encodeURIComponent(ref):'/account');
  }
  // An unbound password form cannot sign the visitor into the website.
  // Start a real browser transaction at the account entry instead.
  if(path===login+'/login'&&request.method==='GET'&&!url.searchParams.get('authRequest')){
    const notice=url.searchParams.size===1 && url.searchParams.get('notice');
    if(notice==='verified'||notice==='password_reset')return pageRedirect('/account/?message='+notice);
    return pageRedirect('/account');
  }
  const post=request.method==='POST'&&isSignedAuthorityPath(path);
  const signedGet=isAuthoritySignedGet(path,request.method,env);
  if(!post&&!signedGet)return forwardAuthority(request,env);
  const visitor=originalVisitor(request);
  if(!visitor)return signedGet&&!isEnrollmentPath(path)?forwardAuthority(request,env):responseFailure(403);
  try{
    // Only direct-edge credential submissions count. OVH still owns the
    // authoritative account, invitation and delivery quotas.
    if(post&&path!==login+'/logout'){
      if(!env.ACCOUNT_FORM_LIMIT)return responseFailure(503);
      const result=await env.ACCOUNT_FORM_LIMIT.limit({key:visitor});
      if(!result.success){
        const denied=responseFailure(429);
        denied.headers.set('retry-after','10');
        return denied;
      }
    }
    const {sign}=await authorityIngressContract(ingressKey(env.APEX_AUTHORITY_INGRESS_KEY));
    return await forwardAuthority(request,env,{signIngress:facts=>sign({...facts,trustedIp:visitor})});
  }catch{return responseFailure(503);}
}};
