// Only an uncached boolean is used to personalize this otherwise static navigation.
const accountLink=document.querySelector('.nav-account');
let presenceVersion=0;
function refreshAccountLink(){
  if(!accountLink)return;
  const version=++presenceVersion;
  fetch('/account/presence',{credentials:'same-origin',cache:'no-store',redirect:'error'})
    .then(result=>result.ok && result.json())
    .then(state=>{
      if(version===presenceVersion&&typeof state?.signedIn==='boolean')accountLink.textContent=state.signedIn?'Account':'Log in';
    }).catch(()=>{});
}
refreshAccountLink();
addEventListener('pageshow',event=>{if(event.persisted)refreshAccountLink();});
document.addEventListener('visibilitychange',()=>{
  if(document.visibilityState==='visible')refreshAccountLink();
});
