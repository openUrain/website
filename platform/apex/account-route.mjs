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
  if (path==='/account/logout' && request.method==='POST' && env.APEX_ACCOUNT_ISSUER_MODE==='apex' &&
      response.status===303 && response.headers.get('location')==='/account?message=logout') {
    // Only a completed CSRF-checked local logout may clear browser credentials.
    // A global sign-out is a separately authenticated action.
    for(const name of ['__Host-ou_login_sid','__Host-ou_csrf']){
      response.headers.append('set-cookie',name+'=; Path=/; Secure; HttpOnly; SameSite=Lax; Max-Age=0');
    }
  }
  return websiteResponse(path,response);
}};

export function websiteResponse(path,response){
  const location=response.headers.get('location');
  if(path==='/account/callback'&&response.status===303&&location==='/account'){
    const cookies=response.headers.getSetCookie?.()??response.headers.getAll?.('set-cookie')??[];
    if(cookies.some(value=>/^__Host-urain=[a-f0-9]{64}; .*Max-Age=[1-9]/.test(value))){
      response.headers.set('location','/');
    }
  }
  if(response.status===303&&location?.startsWith('/account?message=')){
    response.headers.set('location',location.replace('/account?','/account/?'));
  }
  return response;
}
