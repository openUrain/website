import {accountAssets} from './account-assets.mjs';
import settings,{apexOrigin,isAccountPath,responseFailure} from './bridge.mjs';

const assets=new Set(accountAssets.map(name=>'/account/'+name));

export default {async fetch(request,env){
  const url=new URL(request.url);
  const path=url.pathname;
  if(url.origin!==apexOrigin||(!isAccountPath(path)&&!assets.has(path)))return responseFailure(404);
  if(env.APEX_ACCOUNT_ROUTE_ENABLED!=='1')return responseFailure(503);
  if(assets.has(path)){
    if(!['GET','HEAD'].includes(request.method))return responseFailure(405);
    try{
      return await env.ASSETS.fetch(new Request(apexOrigin+path.slice('/account'.length),{method:request.method}));
    }catch{return responseFailure(503);}
  }
  // Exact /account does not match queries in Workers Routes. Only map GET
  // notices, never turn a POST to the directory into another operation.
  if(path==='/account/'&&request.method==='GET'&&url.searchParams.has('message')){
    url.pathname='/account';
    request=new Request(url,{headers:request.headers});
  }
  const response=await settings.fetch(request,env);
  const location=response.headers.get('location');
  if(response.status===303&&location?.startsWith('/account?message=')){
    response.headers.set('location',location.replace('/account?','/account/?'));
  }
  return response;
}};
