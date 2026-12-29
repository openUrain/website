import {Expired} from './settings-gateway.mjs';
import {opaque} from './store.mjs';
import {callback} from './oidc.mjs';
import {signedIn, signedOut} from './web/views.mjs';

const sessionName = '__Host-urain', transaction = '__Host-urain-tx', loginCsrf = '__Host-urain-entry';
const cookie = (name, value, seconds) => name + '=' + value + '; Path=/; Secure; HttpOnly; SameSite=Lax; Max-Age='+seconds;
const clear = name => cookie(name,'',0);
function readCookie(req, name) {
  const found = (req.headers.get('cookie')||'').split(';').map(s=>s.trim()).filter(s=>s.startsWith(name+'='));
  const value = found.length===1 ? found[0].slice(name.length+1):'';
  return /^[a-f0-9]{64}$/.test(value) ? value : '';
}
const device = req => {
  const ua = req.headers.get('user-agent') || '';
  const os = /iPhone/.test(ua)?'iPhone':/iPad/.test(ua)?'iPad':/Android/.test(ua)?'Android':/Windows/.test(ua)?'Windows':/Macintosh/.test(ua)?'macOS':/Linux/.test(ua)?'Linux':'浏览器';
  const name = /Edg\//.test(ua)?'Edge':/Firefox/.test(ua)?'Firefox':/Chrome/.test(ua)?'Chrome':/Safari/.test(ua)?'Safari':'网页';
  return name+' · '+os;
};
const answer = (status, body, cookies=[], headers = {}, formAction = "'none'") => {
  const h=new Headers({
    'content-type':'text/html; charset=utf-8', 'cache-control':'private, no-store, max-age=0',
    'content-security-policy':"default-src 'none'; style-src 'self'; script-src 'self'; img-src 'self' blob:; frame-ancestors 'none'; base-uri 'none'; object-src 'none'; form-action "+formAction,
    'x-frame-options':'DENY','x-content-type-options':'nosniff','referrer-policy':'no-referrer',
    'permissions-policy':'camera=(), microphone=(), geolocation=()', 'x-robots-tag':'noindex, nofollow', ...headers,
  });
  for(const value of cookies) h.append('set-cookie',value);
  return new Response(body,{status,headers:h});
};
const redirect = (target,cookies=[]) => answer(303,null,cookies,{location:String(target)});
const fail = code => answer(code,'无法完成请求。<a href="/account">返回账号中心</a>');
const pages=['/account','/account/security','/account/sessions'];
const writes=['/account/logout','/account/login','/account/revoke-others','/account/profile','/account/avatar'];
function fromAccountForm(request, expectedOrigin) {
  const origin = request.headers.get('origin');
  const site = request.headers.get('sec-fetch-site');
  if (origin === expectedOrigin) return site === null || site === 'same-origin';
  // no-referrer serializes a browser's native form Origin as "null".
  // Require browser-owned same-origin navigation metadata and still check CSRF below.
  return origin === 'null' && site === 'same-origin' &&
    request.headers.get('sec-fetch-mode') === 'navigate' &&
    request.headers.get('sec-fetch-dest') === 'document';
}

export function createHandler({flow,store,accounts,refresh,preview = false}) {
  if (!accounts || (preview && !flow.origin.startsWith('https://127.0.0.1:'))) throw Error('not configured');
  // Chromium checks the redirect following the login form against form-action.
  // No settings form needs to leave the apex.
  const loginFormAction = "'self' " + new URL(flow.authority).origin;
  return async (request) => {
    const url = new URL(request.url);
    if(url.origin !== flow.origin) return fail(400);
    const path = url.pathname;
    const sessionCookie = readCookie(request,sessionName);
    if(path===callback && request.method==='GET') {
      const pending=readCookie(request,transaction);
      if(!pending) return redirect('/account?message=expired',[clear(transaction)]);
      try {
        const result = await flow.finish(url,pending,device(request),sessionCookie);
        if(!flow.atomicRotation) await store.logout(sessionCookie);
        return redirect('/account',[clear(transaction),clear(loginCsrf),cookie(sessionName,result.cookie,result.ttl)]);
      } catch {
        return redirect('/account?message=failed',[clear(transaction)]);
      }
    }
    let session = await store.session(sessionCookie);
    if(session && refresh && path!=='/account/logout'){
      try { await refresh(session); }
      catch(e){ if(e instanceof Expired)session=null;else throw e; }
    }
    // No bearer or identity details are exposed to other same-site pages.
    const active = session && path!=='/account/logout' && await accounts.active(session);
    const renewed = () => {
      if(!active||!store.grant||!store.renew)return [];
      const grant=store.grant(session);
      if(!grant.refreshToken)return [];
      store.renew(session,grant.refreshToken,null,true);
      return [cookie(sessionName,sessionCookie,34560000)];
    };
    if(request.method==='GET') {
      if(path==='/account/logout') {
        // A menu click needs no profile or upstream call. A GET never signs anyone out.
        if(request.headers.get('sec-fetch-site')!=='same-origin') return fail(403);
        const csrf=session?.csrf || readCookie(request,loginCsrf) || opaque();
        const cookies=session?[]:[cookie(loginCsrf,csrf,600)];
        return answer(200,JSON.stringify({csrf}),cookies,{'content-type':'application/json'});
      }
      if(path==='/account/presence') return answer(200,JSON.stringify({signedIn:Boolean(active)}),renewed(),{'content-type':'application/json'});
      if(path==='/account/') return redirect('/account');
      if(path==='/account/avatar') {
        if(!active) return fail(401);
        const png = await accounts.photo(session);
        return png ? answer(200,png,[],{'content-type':'image/png'}) : fail(404);
      }
      if(!pages.includes(path)) return fail(404);
      if(!active) {
        const csrf = readCookie(request,loginCsrf) || opaque();
        return answer(200,signedOut({authority:flow.authority,csrf,preview,message:sessionCookie?'expired':url.searchParams.get('message')}),
          [cookie(loginCsrf,csrf,600),clear(sessionName)],{},loginFormAction);
      }
      const profile = await accounts.profile(session,path==='/account');
      if(!profile || profile.sub!==session.subject) return fail(403);
      const sessions = path==='/account/sessions'?await store.list(session.subject):[];
      return answer(200,signedIn({authority:flow.authority,session,profile,sessions,path,preview,message:url.searchParams.get('message')}),renewed(),{},"'self'");
    }
    if(request.method!=='POST'|| !writes.includes(path)) return fail(405);
    if(!fromAccountForm(request,flow.origin)) return fail(403);
    const up = path==='/account/avatar';
    const limit = up ? 2*1024*1024 + 8192 : 4096;
    const len = Number(request.headers.get('content-length'));
    if(!Number.isSafeInteger(len) || len<1 || len>limit) return fail(413);
    if(request.headers.get('content-type')?.split(';')[0] !==
      (up?'multipart/form-data':'application/x-www-form-urlencoded')) return fail(415);
    let form;
    try { form=await request.formData(); } catch {return fail(400);}
    const entryRequest=path==='/account/login' || (path==='/account/logout' && !session);
    const csrf=entryRequest?readCookie(request,loginCsrf)
      :(path==='/account/logout'||active) && session?.csrf;
    if(!csrf || form.getAll('csrf').length!==1 || form.get('csrf')!==csrf) return fail(403);
    if(path==='/account/login') {
      if(active) return redirect('/account');
      const start = await flow.begin();
      return redirect(start.url,[cookie(transaction,start.cookie,300),clear(loginCsrf)]);
    }
    // Local logout remains possible during an issuer/gateway outage.
    if(path==='/account/logout') {
      if(session) {
        await store.logout(sessionCookie);
        accounts.forget?.(session);
      }
      return redirect('/account?message=logout',[clear(sessionName),clear(transaction),clear(loginCsrf)]);
    }
    if(!active) return fail(401);
    if(path==='/account/revoke-others') {
      await store.revokeOthers(session);
      accounts.revokeOthers?.(session);
      return redirect('/account/sessions?message=revoked');
    }
    // Profile writes take their identity exclusively from the website session.
    // Accept one value and the CSRF field, including for multipart uploads.
    const field = up ? 'avatar' : 'name';
    if([...form.keys()].length!==2 || form.getAll(field).length!==1) return fail(400);
    if(path==='/account/profile') {
      const name = form.get('name');
      if(typeof name !== 'string' || !name.trim() || Array.from(name.trim()).length>80 || /\p{Cc}/u.test(name)) return redirect('/account?message=invalid');
      await accounts.edit(session,name.trim());
      return redirect('/account?message=saved');
    }
    if(up) {
      const file=form.get('avatar');
      if(!(file instanceof File) || !file.size || file.size>2*1024*1024 || !['image/jpeg','image/png'].includes(file.type))
        return redirect('/account?message=image');
      const ok=await accounts.upload(session,file);
      return redirect('/account?message='+(ok?'uploaded':'image'));
    }
    return fail(404);
  };
}
