// Cloudflare Pages advanced-mode entry and shared runtime policy for the dedicated Worker.
export const apexOrigin='https://openurain.com';
export const accountIssuer='https://account.openurain.com';
export const privateOrigin='https://apex-bff.openurain.internal:19453';
const getPaths=['/account','/account/','/account/security','/account/sessions','/account/presence','/account/callback'];
const formPaths=['/account/login','/account/profile','/account/logout','/account/revoke-others'];
export const paths=[...getPaths,...formPaths,'/account/avatar'];
const get=new Set([...getPaths,'/account/avatar']);
const post=new Set([...formPaths,'/account/avatar']);
const safeCookie=/^__Host-urain(?:-entry|-tx)?=[a-f0-9]{0,64}; Path=\/; Secure; HttpOnly; SameSite=Lax; Max-Age=\d{1,4}$/;
const requestHeaders=['origin','sec-fetch-site','sec-fetch-mode','sec-fetch-dest','content-type','user-agent'];
const responseHeaders=['content-type','content-security-policy','x-frame-options','x-content-type-options','permissions-policy','x-robots-tag'];
const cookieNames=new Set(['__Host-urain','__Host-urain-entry','__Host-urain-tx']);

export const isAccountPath=path=>get.has(path)||post.has(path);
export const supportsRequest=(path,method)=>method==='GET'?get.has(path):method==='POST'&&post.has(path);
export const inputLimit=path=>path==='/account/avatar'?2*1024*1024+8192:4096;
export function responseFailure(status) {
  const message=status===503?'账号服务暂不可用，请稍后再试。':'无法完成请求。';
  return new Response(message,{status,headers:{'content-type':'text/plain; charset=utf-8','cache-control':'private, no-store',
    'referrer-policy':'no-referrer','content-security-policy':"default-src 'none'; form-action 'none'; frame-ancestors 'none'",
    'x-content-type-options':'nosniff','x-robots-tag':'noindex, nofollow'}});
}
export function accountHeaders(source) {
  const headers=new Headers();
  for(const key of requestHeaders)if(source.has(key))headers.set(key,source.get(key));
  const cookie=(source.get('cookie')||'').split(';').map(x=>x.trim()).filter(x=>{
    const end=x.indexOf('=');
    return end>0&&cookieNames.has(x.slice(0,end));
  }).join('; ');
  if(cookie)headers.set('cookie',cookie);
  return headers;
}
export async function boundedBody(stream,limit) {
  if(!stream)throw new RangeError('missing body');
  const reader=stream.getReader();
  const bytes=new Uint8Array(limit);
  let size=0;
  try {
    while(true) {
      const {value,done}=await reader.read();
      if(done)break;
      if(size+value.length>limit)throw new RangeError('too large');
      bytes.set(value,size);
      size+=value.length;
    }
  } finally { await reader.cancel().catch(()=>{}); }
  return bytes.slice(0,size);
}
const sessionQuery=new Set(['saved','uploaded','revoked','logout','expired','failed','invalid','image']);
function allowedLocation(location,path) {
  if(typeof location!=='string'||location.length>8192 || /[\\\r\n]/.test(location))return false;
  if(location.startsWith('/account')) {
    const url=new URL(location,apexOrigin);
    return url.origin===apexOrigin && ['/account','/account/sessions'].includes(url.pathname) &&
      !url.hash && (!url.search || (url.searchParams.size===1 && sessionQuery.has(url.searchParams.get('message'))));
  }
  const url=new URL(location);
  return path==='/account/login' && url.origin===accountIssuer && url.pathname==='/oauth/v2/authorize' &&
    !url.username&&!url.password&&!url.hash&&url.searchParams.get('redirect_uri')===apexOrigin+'/account/callback';
}
function outgoing(response,path) {
  const headers=new Headers({'cache-control':'private, no-store','referrer-policy':'no-referrer'});
  if(![200,303,400,401,403,404,405,413,415,429,503].includes(response.status))throw Error('unexpected upstream status');
  for(const key of responseHeaders)if(response.headers.has(key))headers.set(key,response.headers.get(key));
  const cookies=response.headers.getSetCookie?.()??response.headers.getAll?.('set-cookie')??[];
  for(const cookie of cookies){
    if(!safeCookie.test(cookie))throw Error('unexpected upstream cookie');
    headers.append('set-cookie',cookie);
  }
  const location=response.headers.get('location');
  if(response.status===303) {
    if(!allowedLocation(location,path))throw Error('unexpected upstream redirect');
    headers.set('location',location);
  } else if(location)throw Error('unexpected upstream redirect');
  return new Response(response.body,{status:response.status,headers});
}
export async function forwardAccount(request,binding,{target=apexOrigin}={}) {
  try {
    const url=new URL(request.url);
    if(url.origin!==apexOrigin||url.username||url.password||url.hash||!isAccountPath(url.pathname))
      return responseFailure(404);
    if(!supportsRequest(url.pathname,request.method))return responseFailure(405);
    if(url.search.length>8192)return responseFailure(400);
    if(!binding?.fetch)return responseFailure(503);
    const headers=accountHeaders(request.headers);
    let body;
    if(request.method==='POST') {
      const max=inputLimit(url.pathname);
      if(Number(request.headers.get('content-length'))>max)return responseFailure(413);
      try {body=await boundedBody(request.body,max);}
      catch {return responseFailure(413);}
      if(body.length===0)return responseFailure(400);
    }
    const cleanUrl=new URL(target);
    cleanUrl.pathname=url.pathname;
    cleanUrl.search=url.search;
    const result=await binding.fetch(new Request(cleanUrl,{method:request.method,headers,body,redirect:'manual',
      signal:AbortSignal.timeout(20000)}));
    return outgoing(result,url.pathname);
  } catch { return responseFailure(503); }
}
export default {
  fetch(request,env) {
    const url=new URL(request.url);
    if(!isAccountPath(url.pathname))return env.ASSETS.fetch(request);
    if(url.origin===apexOrigin&&url.pathname==='/account/presence'&&request.method==='GET'&&
       !/(?:^|;\s*)__Host-urain=[a-f0-9]{64}(?:;|$)/.test(request.headers.get('cookie')||'')){
      return Response.json({signedIn:false},{headers:{'cache-control':'private, no-store',
        'referrer-policy':'no-referrer','x-content-type-options':'nosniff'}});
    }
    return forwardAccount(request,env.APEX_ACCOUNT_BRIDGE);
  },
};
