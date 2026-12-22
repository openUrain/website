import {apexOrigin,responseFailure} from './bridge.mjs';
import {authorityPaths,authorityOrigin,machineOrigin,authorityBinding,machineBinding,forwardAuthority,isMachineAuthorityPath,isSignedAuthorityPath,isAuthoritySignedGet,isEnrollmentPath,routeEnabled} from './authority.mjs';
import {authorityIngressContract,ingressKey} from './authority-ingress.mjs';

export function privateAuthorityWorker(machine){
  const target=machine?machineOrigin:authorityOrigin;
  const binding=machine?machineBinding:authorityBinding;
  return {async fetch(request,env){
    const url=new URL(request.url);
    if(url.origin!==target||url.username||url.password||url.hash||!authorityPaths.includes(url.pathname)||
      isMachineAuthorityPath(url.pathname)!==machine||!routeEnabled(url.pathname,env))return responseFailure(404);
    if(env.APEX_AUTHORITY_ENABLED!=='1')return responseFailure(503);
    try{
      const workerEnv={
        APEX_AUTHORITY_ENABLED:env.APEX_AUTHORITY_ENABLED,
        APEX_SOCIAL_LOGIN_ENABLED:env.APEX_SOCIAL_LOGIN_ENABLED,
      APEX_SECURITY_UI_ENABLED:env.APEX_SECURITY_UI_ENABLED,APEX_ENROLLMENT_UI_ENABLED:env.APEX_ENROLLMENT_UI_ENABLED,
        APEX_AUTHORITY_WEB_CLIENT_ID:env.APEX_AUTHORITY_WEB_CLIENT_ID,
        APEX_AUTHORITY_NATIVE_CLIENT_ID:env.APEX_AUTHORITY_NATIVE_CLIENT_ID,
        APEX_AUTHORITY_ZIBBLU_DESKTOP_CLIENT_ID:env.APEX_AUTHORITY_ZIBBLU_DESKTOP_CLIENT_ID,
        [binding]:env[binding],
      };
      const normalized=new URL(apexOrigin);
      normalized.pathname=url.pathname;normalized.search=url.search;
      const copy=new Request(normalized,request);
      const marker=copy.headers.get('x-openurain-authority-ingress');
      const signedGet=isAuthoritySignedGet(url.pathname,request.method,env)&&(marker||isEnrollmentPath(url.pathname));
      if(!(request.method==='POST'&&isSignedAuthorityPath(url.pathname))&&!signedGet)return forwardAuthority(copy,workerEnv);
      if(env.APEX_INGRESS_VERIFIED!=='1')return responseFailure(503);
      const ingressVerifier=await authorityIngressContract(ingressKey(env.APEX_AUTHORITY_INGRESS_KEY));
      return forwardAuthority(copy,workerEnv,{trustedIngress:marker,ingressVerifier});
    }catch{return responseFailure(503);}
  }};
}
