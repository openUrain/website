import { laboratoryGateway, labOrigin, Expired } from './gateway.mjs';
import { codeFlow } from '../oidc.mjs';
import { createHandler } from '../account.mjs';
import { normalize } from './normalize.mjs';

// Node-only staging composition. The separately trusted operator supplies fixed transport,
// synthetic clients and an isolated SQL authority. No production or browser endpoint is bound.
export async function laboratoryHandler({origin,issuer,gatewayOrigin,projectId,clientId,
    secret,transportProof,store,identityFetch,gatewayFetch}) {
  if(new Set([origin,issuer,gatewayOrigin].map(labOrigin)).size!==3 || !secret ||
     transportProof===secret || !clientId) throw Error('isolated configuration required');
  const accounts=await laboratoryGateway({origin:gatewayOrigin,transportProof,
    internalFetch:gatewayFetch,normalize});
  const flow=codeFlow({clientId,secret,store,lab:{origin,issuer,projectId,identityFetch,bind:accounts.bind}});
  const handler=createHandler({flow,store,accounts});
  return async request=>{
    try { return await handler(request); }
    catch(error) {
      return new Response('账号服务暂不可用，请稍后再试。',{status:error instanceof Expired?401:503,
        headers:{'cache-control':'private, no-store','referrer-policy':'no-referrer','content-type':'text/plain; charset=utf-8',
          'content-security-policy':"default-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'"}
      });
    }
  };
}
