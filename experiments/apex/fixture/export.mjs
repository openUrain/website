// Standalone, offline design preview. No issuer, sign-in credentials, remote calls or persistence.
import { readFileSync, writeFileSync } from 'node:fs';
import { signedIn, signedOut } from '../web/views.mjs';
const local = file=>new URL(file,import.meta.url);
const read = file=>readFileSync(local(file),'utf8');
const data=(path,type)=>'data:'+type+';base64,'+readFileSync(local(path)).toString('base64');
const media={
  '/brand/openurain-mark.webp':data('../../../public/brand/openurain-mark.webp','image/webp'),
  '/brand/openurain-wordmark.webp':data('../../../public/brand/openurain-wordmark.webp','image/webp'),
  '/images/openurain-base.webp':data('../../../public/images/openurain-base.webp','image/webp'),
  '/images/openurain-cap.webp':data('../../../public/images/openurain-cap.webp','image/webp'),
  '/images/ripple.webp':data('../../../public/images/ripple.webp','image/webp'),
  '/account/coast.svg':data('../web/coast.svg','image/svg+xml'),
};
const session={id:'current',device:'此浏览器',started:Math.floor(Date.now()/1000),csrf:'offline'};
const sessions=[session,{id:'other',device:'Safari · iPhone',started:session.started-3600}];
const demo={session, sessions,profile:{name:'林澈',email:'lin@example.test',verified:true,allowProfile:true,allowAvatar:true}};
const paths=['/account','/account/security','/account/sessions'];
const pages=[signedOut({csrf:'offline'}),...paths.map(path=>signedIn({...demo,path}))];
const templates=pages.map((doc,i)=>{
  let body=doc.split('<body')[1].split('>').slice(1).join('>').split('</body>')[0];
  body=body.replaceAll('href="/"','href="#welcome"').replaceAll('返回官网','回到预览')
    .replaceAll('openUrain 官网','返回预览首页')
    .replaceAll(/href="https:[^"]+"/g,'href="#offline"')
    .replaceAll(/href="\/account([^"]*)"/g,'href="#account$1"')
    .replaceAll(/action="\/account\/([^"]*)"/g,'data-form="$1"')
    .replaceAll(/<input type="hidden"[^>]+>/g,'')
    .replaceAll('登录 openUrain','体验登录')
    .replaceAll('在 openUrain 安全页面完成验证。','正式版会前往安全页面验证。');
  return '<template id="page'+i+'">'+body+'</template>';
}).join('');
let html=`<!doctype html><html lang="zh-CN"><head><meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data: blob:; style-src 'unsafe-inline'; script-src 'unsafe-inline'; connect-src 'none'; object-src 'none'; base-uri 'none'; form-action 'none'">
<meta name="viewport" content="width=device-width,initial-scale=1"><title>openUrain 账号中心 · 离线体验</title>
<style>${read('../web/ui.css')}#demo{display:contents}.offline{font-size:.8rem;color:#315795;text-align:center;background:#e9f3ff;padding:8px 14px}
#msg{color:#244980;font-size:.9rem;text-align:center;padding:8px 12px}#msg:empty{display:none}</style>
</head><body>
<div class="offline">离线体验 · 示例账号，刷新后重置。图片仅在本机预览。</div>
<p role="status" id="msg"></p><div id="demo"></div>${templates}
<script>
document.addEventListener('pointerdown',()=>document.documentElement.setAttribute('data-pointer-focus',''),true);
document.addEventListener('keydown',event=>{
  if(event.key==='Tab'&&!event.ctrlKey&&!event.metaKey&&!event.altKey)document.documentElement.removeAttribute('data-pointer-focus');
},true);
const root=document.getElementById('demo'),message=document.getElementById('msg');
let name='林澈',photo=null,other=true,loggedIn=false;
const paths=['#welcome','#account','#account/security','#account/sessions'];
function show(index,info=''){
  if(index===0) loggedIn=false;
  if(!loggedIn) index=0;
  message.textContent=info;
  document.body.className=index?'settings':'welcome';
  root.replaceChildren(document.querySelector('#page'+index).content.cloneNode(true));
  for(const n of root.querySelectorAll('.name h2,.entry .value')) if(n.textContent==='林澈') n.textContent=name;
  const field=root.querySelector('#name'); if(field) field.defaultValue=name;
  for(const item of root.querySelectorAll('span.avatar')){
    if(photo){const a=new Image();a.src=photo;a.alt='';a.className='avatar';item.replaceWith(a);}
    else item.textContent=Array.from(name)[0];
  }
  if(index===3){
    root.querySelectorAll('.stack>span').forEach((n,i)=>n.textContent=i?'示例设备':'本次体验');
    if(!other){root.querySelector('.row+.row')?.remove();root.querySelector('.revoke')?.remove();}
  }
  for (const b of root.querySelectorAll('[data-dialog]')) {
    const d=document.getElementById(b.dataset.dialog);
    b.onclick=()=>d.showModal();
    for(const close of d.querySelectorAll('[data-close]')) close.onclick=()=>d.close();
    d.onclose=()=>d.querySelector('form').reset();
  }
  const input=root.querySelector('#photo-file');
  if(input){
    const preview=root.querySelector('#preview');
    const clear=()=>{if(preview.hasAttribute('src'))URL.revokeObjectURL(preview.src);preview.removeAttribute('src');preview.hidden=true;preview.previousElementSibling.hidden=false;input.setCustomValidity('');};
    input.form.onreset=clear;
    input.onchange=()=>{
      clear();
      const file=input.files[0]; if(!file)return;
      if(!['image/png','image/jpeg'].includes(file.type)||file.size>2097152){input.setCustomValidity('请选择 2 MB 以内的 PNG 或 JPEG 图片。');input.reportValidity();return;}
      preview.src=URL.createObjectURL(file);preview.hidden=false;preview.previousElementSibling.hidden=true;
    };
  }
  window.scrollTo(0,0);
}
root.addEventListener('click',e=>{
  const link=e.target.closest('a');if(!link)return;
  if(link.hash==='#main')return;
  e.preventDefault();
  const index=paths.indexOf(link.hash);
  if(index<0){message.textContent='离线体验不连接真实账号，也不会索取密码。';return;}
  show(index);
});
root.addEventListener('submit',e=>{
  e.preventDefault();const f=e.target,action=f.dataset.form;
  if(action==='login'){loggedIn=true;show(1);}
  if(action==='logout')show(0,'已退出示例账号。');
  if(action==='profile'){
    const n=f.elements.namedItem('name').value.trim();if(!n){f.elements.namedItem('name').focus();return;}
    name=n;show(1,'示例昵称已更新。');
  }
  if(action==='avatar'){
    const p=document.getElementById('preview');if(!p.naturalWidth){message.textContent='请先选择图片。';return;}
    if(photo)URL.revokeObjectURL(photo); photo=p.src; show(1,'示例头像已更新。');
  }
  if(action==='revoke-others'){other=false;show(3,'已退出其他示例设备。');}
});
show(0);
</script></body></html>`;
for(const [path,uri] of Object.entries(media))html=html.replaceAll(path,uri);
if(html.includes('https://')||html.includes('type="password"'))throw Error('offline preview contains external links or password entry');
writeFileSync(process.argv[2],html,{mode:0o600});
