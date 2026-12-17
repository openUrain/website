import {apexOrigin,responseFailure} from './bridge.mjs';
import {authorityPaths,forwardAuthority,isSignedAuthorityPath,isEnrollmentSignedGet,isEnrollmentPath} from './authority.mjs';
import {authorityIngressContract,ingressKey} from './authority-ingress.mjs';
import {originalVisitor} from './composition.mjs';

const login='/ui/v2/login';
const pageRedirect=path=>new Response(null,{status:303,headers:{
  location:path,'cache-control':'private, no-store','referrer-policy':'no-referrer',
  'content-security-policy':"default-src 'none'; frame-ancestors 'none'",'x-content-type-options':'nosniff',
}});

export default {async fetch(request,env){
  const url=new URL(request.url),path=url.pathname;
  if(url.origin!==apexOrigin || ![login,login+'/',...authorityPaths].includes(path))return responseFailure(404);
  if(env.APEX_AUTHORITY_ENABLED!=='1')return responseFailure(503);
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
  const enrollment=isEnrollmentSignedGet(path,request.method,env);
  if(!post&&!enrollment)return forwardAuthority(request,env);
  const visitor=originalVisitor(request);
  if(!visitor)return enrollment&&!isEnrollmentPath(path)?forwardAuthority(request,env):responseFailure(403);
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

