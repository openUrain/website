import {issuer} from '../oidc.mjs';
const escape = value => String(value).replace(/[&<>"']/g, c=>({
  '&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'
})[c]);
const icons = {
  user:'M20 21v-2a5 5 0 0 0-5-5H9a5 5 0 0 0-5 5v2 M16 7a4 4 0 1 1-8 0a4 4 0 1 1 8 0',
  shield:'M12 2 4 5v6c0 5 3 8 8 11 5-3 8-6 8-11V5z M8.5 11.5l2.5 2.5 4.5-5',
  devices:'M12 18H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v2M7 21h5M9 18v3M15 10h7v11h-7zM18.5 18.5h.1',
  key:'M12 13a6 6 0 1 1-1-6l9 0v4h-3v3h-3v-3h-2z M6 9h.1',
  logout:'M10 4H5a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h5 M9 12h12m-5-5 5 5-5 5',
  arrow:'M4 12h16m-6-6 6 6-6 6', back:'M20 12H4m6-6-6 6 6 6',
  external:'M6 18 18 6M7 6h11v11', next:'M9 6l6 6-6 6',
  camera:'M5 7H3v13h18V7h-5l-1.5-3h-5L8 7H5z M16 13a4 4 0 1 1-8 0 4 4 0 1 1 8 0',
  check:'M4 12l5 5L20 6', close:'M6 6l12 12M18 6 6 18',
  mail:'M3 5h18v14H3z M3 6l9 7 9-7',
  edit:'M14 5l5 5M4 20l5-1L21 7l-4-4L5 15z',
  lock:'M5 10h14v11H5z M8 10V7a4 4 0 0 1 8 0v3M12 15v2',
};
const icon = (id,size = 20) => '<svg aria-hidden="true" width="'+size+'" height="'+size+'" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="'+icons[id]+'"/></svg>';
const csrfField = token => '<input type="hidden" name="csrf" value="'+escape(token)+'">';
const labels = {
  '/account':['user','个人资料'],
  '/account/security':['shield','登录与安全'],
  '/account/sessions':['devices','登录设备']
};
const notice = {
  saved:'昵称已更新。', uploaded:'头像已更新。', revoked:'其他设备的主站会话已退出。',
  logout:'已退出此浏览器的主站会话。', expired:'登录已过期，请重新登录。',
  invalid:'昵称不能留空，最多 80 个字符。', failed:'无法完成登录，请重新尝试。',
  image:'请选择 2 MB 以内的 PNG 或 JPEG 图片。', unavailable:'暂时无法保存，请稍后再试。',
};
function shell(title, body, {preview, message, signedIn}) {
  return `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8">
  <meta name="viewport" content="width=device-width,initial-scale=1">
  <meta name="robots" content="noindex,nofollow"><title>${title} · openUrain</title>
  <link rel="icon" href="/favicon.ico"><link rel="stylesheet" href="/account/ui.css">
  <script src="/account/ui.js" defer></script></head>
  <body class="${signedIn?'settings':'welcome'}"><a class="skip" href="#main">跳到主要内容</a>
  <header><div class="wrap top"><a class="brand" href="/" aria-label="openUrain 官网">
    <img src="/brand/openurain-mark.webp" width="28" height="32" alt=""><img src="/brand/openurain-wordmark.webp" width="92" height="19" alt=""></a>
    <span class="product">账号中心</span><a class="home" href="/">返回官网 ${icon('external',16)}</a></div></header>
  ${message && Object.hasOwn(notice,message)?'<p class="notice" role="status">'+notice[message]+'</p>':''}
  ${body}
  ${preview?'<footer>本地预览 · 使用示例账号，不会修改真实资料</footer>':''}
  </body></html>`;
}
export function signedOut({csrf,preview,message,authority=issuer}) {
  return shell('登录',`<main id="main" class="login">
    <div class="art" aria-hidden="true"><div class="mark">
      <img src="/images/openurain-base.webp" alt=""><img src="/images/openurain-cap.webp" alt="">
    </div></div>
    <div class="login-panel">
      <h1>登录 openUrain</h1>
      <p>在这里管理个人资料、账号安全和已登录的设备。</p>
      <form action="/account/login" method="post">${csrfField(csrf)}
        <button class="primary">继续登录 ${icon('arrow')}</button>
      </form>
      <a class="recovery" href="${authority}/ui/v2/login/recovery">忘记密码？</a>
    </div>
  </main>`,{preview,message});
}
function modal(id,title,action,csrf,content,confirm,upload=false) {
  return `<dialog id="${id}" aria-labelledby="${id}-title">
    <div class="between"><h2 id="${id}-title">${title}</h2>
      <button type="button" class="close" data-close aria-label="关闭">${icon('close')}</button></div>
    <form method="post" action="/account/${action}" ${upload?'enctype="multipart/form-data"':''}>
      ${csrfField(csrf)}${content}
      <div class="actions"><button type="button" data-close>取消</button><button class="primary">${confirm}</button></div>
    </form></dialog>`;
}
function avatar(profile) {
  return profile.avatar ? '<img class="avatar" src="/account/avatar" alt="">'
    : '<span class="avatar" aria-hidden="true">'+escape(Array.from(profile.name)[0] || 'U')+'</span>';
}
function profilePage({profile,csrf}) {
  const editName = profile.allowProfile === true;
  const editImage = profile.allowAvatar === true;
  return `<section class="portrait">
    ${avatar(profile)}
    <div class="name"><h2>${escape(profile.name)}</h2><span>${escape(profile.email)}</span></div>
    ${editImage?`<button class="secondary" data-dialog="photo">${icon('camera',18)}更换头像</button>`:''}
    </section>
    <h2 class="group-title">基本信息</h2>
    <section class="group">
      <div class="row"><div class="entry"><span class="label">昵称</span><span class="value">${escape(profile.name)}</span></div>
        ${editName?`<button data-dialog="rename" class="subtle">${icon('edit',17)}编辑</button>`:''}
      </div>
      <div class="row"><div class="entry"><span class="label">登录邮箱</span><span class="value">${escape(profile.email)}</span></div>
        <span class="verified">${profile.verified?icon('check',16)+'已验证':'待验证'}</span></div>
    </section>
    ${editName?modal('rename','编辑昵称','profile',csrf,
    `<label for="name">昵称</label><input id="name" name="name" autofocus required maxlength="160" autocomplete="nickname" value="${escape(profile.name)}">`,'保存'):''}
    ${editImage?modal('photo','更换头像','avatar',csrf,
    `<div class="photo-box">${avatar(profile)}<img id="preview" class="avatar" alt="新头像预览" hidden></div>
    <label for="photo-file">选择图片</label>
    <input type="file" id="photo-file" name="avatar" required accept="image/png,image/jpeg" aria-describedby="format">
    <p class="hint" id="format">支持 PNG 和 JPEG，最大 2 MB。图片将居中裁为正方形。</p>`,'保存头像',true):''}`;
}
function linked(iconName, title, description, url, outside = false) {
  return `<a class="row link" href="${url}"><span class="glyph">${icon(iconName,22)}</span>
    <span class="stack"><strong>${title}</strong><span>${description}</span></span>${icon(outside?'external':'next')}</a>`;
}
function securityPage({profile,authority=issuer}) {
  return `<section class="group">
    ${linked('lock','修改密码','前往独立的 openUrain 安全页面，可能需要再次验证。',authority+'/ui/v2/login/security',true)}
    ${linked('mail','找回密码','前往统一认证页面验证邮箱。',authority+'/ui/v2/login/recovery',true)}
  </section>
  <h2 class="group-title">设备管理</h2>
  <section class="group">${linked('devices','登录设备','查看或退出其他浏览器的主站会话。','/account/sessions')}</section>`;
}
function devicesPage({sessions,session,csrf}) {
  const rows = sessions.map(item=>{
    const current = item.id === session.id;
    const timestamp = new Intl.DateTimeFormat('zh-CN',{month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit',timeZone:'Asia/Shanghai'}).format(item.started*1000);
    return `<div class="row"><span class="glyph">${icon('devices',22)}</span><span class="stack"><strong>${escape(item.device)}</strong>
      <span>${escape(timestamp)} 登录 · 北京时间</span></span>${current?'<span class="verified">当前设备</span>':''}</div>`;
  }).join('');
  return `<section class="group">${rows}</section>
  ${sessions.length>1?`<button class="secondary revoke" data-dialog="revoke">退出其他设备</button>
  ${modal('revoke','退出其他设备？','revoke-others',csrf,
    '<p>其他浏览器需要重新登录主站。当前浏览器会保持登录。</p>','确认退出')}`:''}
  <p class="hint session-hint">这里只显示 openUrain 主站的登录会话，不会退出统一认证或独立客户端。</p>`;
}
export function signedIn(args) {
  const {path,session,preview,message} = args;
  const title = labels[path][1];
  const csrf = session.csrf;
  const body = ({'/account':profilePage,'/account/security':securityPage,'/account/sessions':devicesPage})[path];
  return shell(title,`<div class="wrap frame">
    <aside><nav aria-label="账号设置">${Object.entries(labels).map(([url,[glyph,text]])=>
      `<a ${url===path?'aria-current="page"':''} href="${url}">${icon(glyph)}${text}</a>`).join('')}</nav>
    <form class="leave" action="/account/logout" method="post">${csrfField(csrf)}<button>${icon('logout',19)}退出登录</button></form></aside>
    <main id="main"><h1>${title}</h1>${body({...args,csrf})}</main>
  </div>`,{preview,message,signedIn:true});
}
