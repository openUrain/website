(() => {
  const menu = document.querySelector('.account-menu');
  if (!menu) return;
  const login = menu.querySelector('.nav-account');
  const toggle = menu.querySelector('.account-toggle');
  const avatar = menu.querySelector('img');
  const panel = menu.querySelector('#account-actions');
  const logout = menu.querySelector('.sign-out');
  const error = menu.querySelector('[role="alert"]');
  const options = { credentials: 'same-origin', mode: 'same-origin', cache: 'no-store', redirect: 'error' };
  let revision = 0;

  // A deliberate click in this tab can continue straight to the credentials form.
  // Keep the ordinary link as the fallback. No credentials or OAuth data are stored.
  login.addEventListener('click', event => {
    if (!event.isTrusted || event.defaultPrevented || event.button !== 0 ||
        event.ctrlKey || event.shiftKey || event.metaKey || event.altKey || login.hidden) return;
    try { sessionStorage.setItem('openurain.loginClick', String(Date.now())); }
    catch { /* Storage is optional. */ }
  });

  function expand(open) {
    panel.hidden = !open;
    toggle.setAttribute('aria-expanded', String(open));
  }

  async function refresh() {
    const current = ++revision;
    try {
      const result = await fetch('/account/presence', options);
      const state = result.ok && await result.json();
      if (current !== revision || typeof state?.signedIn !== 'boolean') return;
      login.hidden = state.signedIn;
      toggle.hidden = !state.signedIn;
      avatar.hidden = true;
      if (state.signedIn) {
        avatar.src = '/account/avatar';
      } else {
        expand(false);
        avatar.removeAttribute('src');
        error.textContent = '';
      }
      return state.signedIn;
    } catch { /* The ordinary Account link still works without presence. */ }
  }

  avatar.addEventListener('load', () => { avatar.hidden = false; });
  avatar.addEventListener('error', () => { avatar.hidden = true; });
  toggle.addEventListener('click', () => expand(panel.hidden));
  menu.addEventListener('keydown', event => {
    if (event.key === 'Escape' && !panel.hidden) {
      expand(false);
      toggle.focus();
    }
  });
  document.addEventListener('click', event => {
    if (!menu.contains(event.target)) expand(false);
  });
  document.addEventListener('focusin', event => {
    if (!menu.contains(event.target)) expand(false);
  });

  logout.addEventListener('click', async () => {
    if (logout.disabled) return;
    logout.disabled = true;
    error.textContent = '';
    ++revision;
    try {
      const challenge = await fetch('/account/logout', options);
      if (!challenge.ok) throw Error();
      const { csrf } = await challenge.json();
      if (!/^[a-f0-9]{64}$/.test(csrf)) throw Error();
      const result = await fetch('/account/logout', {
        ...options, method: 'POST', redirect: 'follow', body: new URLSearchParams({ csrf }),
      });
      const target = new URL(result.url);
      if (!result.ok || !result.redirected || !['/account', '/account/'].includes(target.pathname) ||
          target.search !== '?message=logout') throw Error();
    } catch {
      logout.disabled = false;
      error.textContent = '无法确认注销，请重试或前往个人主页。';
      return;
    }
    const signedIn = await refresh();
    logout.disabled = false;
    if (signedIn === false) {
      if (menu.contains(document.activeElement)) login.focus();
    } else {
      error.textContent = '无法确认注销，请重试或前往个人主页。';
    }
  });
  refresh();
  addEventListener('pageshow', event => { if (event.persisted) refresh(); });
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible' && !logout.disabled) refresh();
  });
})();
