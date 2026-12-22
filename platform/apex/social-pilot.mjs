import pilot from './identity-route.mjs';
import {originalVisitor} from './composition.mjs';
import {isSocialRoute} from './social-policy.mjs';
import {responseFailure} from './bridge.mjs';

// Wrap the exact deployed identity Worker. Only the pilot owns social tickets.
// All ordinary credentials and app-specific OIDC rules stay with that Worker.
export function socialPilot(current) {
  return {async fetch(request,env,ctx) {
    const url=new URL(request.url);
    const path=url.pathname;
    const social=isSocialRoute(path);
    const entry=request.method==='GET' && (path==='/ui/v2/login/login'||path==='/ui/v2/login/security');
    const ticket=request.method==='GET' && path==='/ui/v2/login/callback' &&
      /^social_[A-Za-z0-9_-]{43}$/.test(url.searchParams.get('ticket')||'');
    if (!social&&!entry&&!ticket) return current.fetch(request,env,ctx);
    const ip=originalVisitor(request);
    if (env.APEX_SOCIAL_LOGIN_ENABLED!=='1'||!ip||ip!==env.APEX_SOCIAL_PILOT_IP) {
      return entry ? current.fetch(request,env,ctx) : responseFailure(404);
    }
    const upstream=env.APEX_AUTHORITY_ORIGIN;
    if (!upstream?.fetch) return responseFailure(503);
    // Both Workers construct fresh upstream headers. Add this only on the private hop.
    const scoped={...env,APEX_AUTHORITY_ORIGIN:{fetch(req){
      const headers=new Headers(req.headers);
      headers.set('x-openurain-social-pilot','1');
      return upstream.fetch(new Request(req,{headers}));
    }}};
    return (ticket?current:pilot).fetch(request,scoped,ctx);
  }};
}
