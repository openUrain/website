import {forwardAccount,privateOrigin} from './bridge.mjs';
// No workers.dev/preview URLs/routes. Only the Pages service binding can invoke this Worker.
export default {fetch(request,env) {
  return forwardAccount(request,env.APEX_BFF_ORIGIN,{target:privateOrigin});
}};
