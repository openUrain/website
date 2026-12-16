import pages,{apexOrigin,responseFailure,settingsIssuer} from './bridge.mjs';
import {authorityPaths,authorityBinding,machineBinding,forwardAuthority,isSignedAuthorityPath} from './authority.mjs';
import {canonicalIngressIp,authorityIngressContract,ingressKey} from './authority-ingress.mjs';

export function originalVisitor(request){
  const cf=request.cf;
  if(!cf||typeof cf.colo!=='string'||!/^[A-Z]{3}$/.test(cf.colo)||
     cf.worker?.upstream_zone||request.headers.has('cf-worker')||request.headers.has('x-real-ip')||
     request.headers.has('cf-connecting-ipv6'))return null;
  const ip=canonicalIngressIp(request.headers.get('cf-connecting-ip'));
  return !ip||ip==='2a06:98c0:3600::103'?null:ip;
}

export default {async fetch(request,env){
  const url=new URL(request.url);
  if(!authorityPaths.includes(url.pathname))return pages.fetch(request,env);
  if(url.origin!==apexOrigin||env.APEX_AUTHORITY_ENABLED!=='1')return responseFailure(404);
  try{
    if(settingsIssuer(env.APEX_ACCOUNT_ISSUER_MODE)!==apexOrigin)return responseFailure(503);
    const endpoints={APEX_AUTHORITY_ENABLED:'1',
      APEX_AUTHORITY_WEB_CLIENT_ID:env.APEX_AUTHORITY_WEB_CLIENT_ID,
      APEX_AUTHORITY_NATIVE_CLIENT_ID:env.APEX_AUTHORITY_NATIVE_CLIENT_ID,
      [authorityBinding]:env.APEX_AUTHORITY_RELAY,[machineBinding]:env.APEX_MACHINE_RELAY,
    };
    if(request.method!=='POST'||!isSignedAuthorityPath(url.pathname))return forwardAuthority(request,endpoints);
    // Dedicated Pages enablement is not proof: operator must independently enforce and
    // verify the zone subrequest-deny rule before setting this separately gated switch.
    if(env.APEX_INGRESS_VERIFIED!=='1')return responseFailure(503);
    const trustedIp=originalVisitor(request);
    if(!trustedIp)return responseFailure(403);
    const {sign}=await authorityIngressContract(ingressKey(env.APEX_AUTHORITY_INGRESS_KEY));
    return forwardAuthority(request,endpoints,{signIngress:facts=>sign({...facts,trustedIp})});
  }catch{return responseFailure(503);}
}};
