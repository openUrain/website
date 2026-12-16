import {forwardAccount,privateOrigin,responseFailure,settingsIssuer} from './bridge.mjs';
// No workers.dev/preview URLs/routes. Only the Pages service binding can invoke this Worker.
export default {fetch(request,env) {
  try {return forwardAccount(request,env.APEX_BFF_ORIGIN,{
    target:privateOrigin,issuer:settingsIssuer(env.APEX_ACCOUNT_ISSUER_MODE)
  });} catch {return responseFailure(503);}
}};
