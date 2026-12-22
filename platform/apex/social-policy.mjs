// Public relay supports only the opt-in GitHub and Google Login V2 hops.
export const brokerCallback='/idps/callback';
export const socialStart='/ui/v2/login/social/start';
export const socialCallback='/ui/v2/login/social/callback';
export const socialCookie='__Host-ou_social_tx';
const opaque=/^[A-Za-z0-9_-]{43}$/;
const id=/^[A-Za-z0-9_-]{1,200}$/;
const providers=new Map([
  ['https://github.com/login/oauth/authorize',new Set(['user:email'])],
  ['https://accounts.google.com/o/oauth2/v2/auth',new Set(['openid','email','profile'])],
]);
export const isSocialRoute=path=>[brokerCallback,socialStart,socialCallback].includes(path);
export function socialCookieValue(value,age){
  return age===undefined?opaque.test(value):age==='0'?value==='':age==='300'&&opaque.test(value);
}
function pick(url,keys,{discard=false}={}){
  const out=new URLSearchParams();
  for(const [k,v] of url.searchParams){
    if(!keys.includes(k)){if(discard)continue;throw Error('social query key');}
    if(out.has(k)||v.length>2048||/[\r\n\0]/.test(v)||(!v&&k!=='error_description'))throw Error('social query value');
    out.append(k,v);
  }
  return out;
}
export function socialQuery(path,url){
  if(url.search.length>8192)throw Error('social query length');
  if(path===socialStart){
    if(url.search)throw Error('social start query');
    return '';
  }
  if(path===brokerCallback){
    const out=pick(url,['state','code','error','error_description'],{discard:true});
    if(!id.test(out.get('state')||'')||out.has('code')===out.has('error')||
       (!out.has('error')&&out.has('error_description')))throw Error('invalid provider return');
    return out.toString();
  }
  const failed=url.searchParams.get('failed')==='1';
  const out=pick(url,failed?['attempt','id','failed','error','error_description']:['attempt','id','token','user']);
  if(!opaque.test(out.get('attempt')||'')||!id.test(out.get('id')||'')||
     (failed?(!out.has('error')||!out.has('error_description')):!(/^[!-~]{1,500}$/.test(out.get('token')||'')))||
     (out.has('user')&&!id.test(out.get('user')||'')))throw Error('invalid broker return');
  return out.toString();
}
export function socialLocation(source,url,apexOrigin){
  if(source===brokerCallback){
    if(url.origin!==apexOrigin||url.pathname!==socialCallback)throw Error('broker return authority');
    return socialCallback+'?'+socialQuery(socialCallback,url);
  }
  if(source!==socialStart)throw Error('unexpected social redirect');
  const expected=providers.get(url.origin+url.pathname);
  const query=url.searchParams;
  const scopes=(query.get('scope')||'').split(/[ ,]+/).filter(Boolean);
  if(!expected||new Set(query.keys()).size!==query.size||
     query.get('redirect_uri')!==apexOrigin+brokerCallback||query.get('response_type')!=='code'||
     !id.test(query.get('state')||'')||!query.get('client_id')||
     scopes.length!==expected.size||new Set(scopes).size!==expected.size||scopes.some(s=>!expected.has(s))||
     (query.has('access_type')&&query.get('access_type')!=='online')||query.has('response_mode'))
    throw Error('provider redirect contract');
  return url.href;
}
