// Marketing remains browsable when logged out or when Account is unavailable.
fetch('/account/presence',{credentials:'same-origin',cache:'no-store',redirect:'error'})
  .then(result=>result.ok && result.json())
  .then(state=>{
    const link=document.querySelector('.nav-account');
    if(link && state?.signedIn) link.textContent='Account';
  })
  .catch(()=>{});
