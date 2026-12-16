// Only an uncached boolean is used to personalize this otherwise static navigation.
const accountLink=document.querySelector('.nav-account');
function refreshAccountLink(){
  if(!accountLink)return;
  fetch('/account/presence',{credentials:'same-origin',cache:'no-store',redirect:'error'})
    .then(result=>result.ok && result.json())
    .then(state=>{
      if(typeof state?.signedIn==='boolean')accountLink.textContent=state.signedIn?'Account':'Log in';
    }).catch(()=>{});
}
refreshAccountLink();
addEventListener('pageshow',event=>{if(event.persisted)refreshAccountLink();});
