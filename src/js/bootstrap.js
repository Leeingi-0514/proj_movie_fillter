/* This classic script still runs when a module cannot be loaded. */
(() => {
  const revision = 'web-fix-20261130-2';
  document.documentElement.dataset.appRevision = revision;
  const filePage = location.protocol === 'file:';
  function showProblem(text) {
    let message = document.querySelector('#startupMessage');
    if (message) return;
    message = document.createElement('div'); message.id = 'startupMessage'; message.setAttribute('role', 'alert');
    message.style.cssText = 'margin:16px auto;padding:18px;max-width:1000px;border:1px solid #d9f56866;border-radius:12px;background:#14241c;color:#fff;font:16px/1.6 system-ui';
    const copy = document.createElement('p'); copy.textContent = text; message.append(copy);
    const action = document.createElement(filePage ? 'a' : 'button');
    action.textContent = filePage ? '로컬 서버에서 열기' : '다시 불러오기';
    action.style.cssText = 'display:inline-block;padding:9px 14px;border:0;border-radius:8px;background:#d9f568;color:#14241c;font:inherit;text-decoration:none;cursor:pointer';
    if (filePage) action.href = `http://127.0.0.1:8000/index.html?v=${revision}`;
    else { action.type = 'button'; action.addEventListener('click', () => location.reload()); }
    message.append(action); (document.querySelector('main') || document.body).prepend(message);
    const listMessage = document.querySelector('#listMessage');
    if (listMessage) { listMessage.hidden = false; listMessage.textContent = text; }
    document.querySelector('#catalogContent')?.setAttribute('aria-busy', 'false');
  }
  function refreshLink(link) {
    const href = link.getAttribute('href');
    if (!href || href.startsWith('#') || link.hasAttribute('download')) return;
    try {
      const url = new URL(href, location.href);
      if (url.origin === location.origin && /\/(?:index|videos|player|review)\.html$/.test(url.pathname)) {
        url.searchParams.set('v', revision); link.href = url.href;
      }
    } catch { /* Leave unrelated or malformed links to the browser. */ }
  }
  // Each page gets a new URL too: old HTML from the previous folder layout may still be cached.
  document.querySelectorAll('a[href]').forEach(refreshLink);
  document.addEventListener('click', event => {
    const link = event.target instanceof Element ? event.target.closest('a[href]') : null;
    if (link) refreshLink(link);
  }, true);
  if (filePage) showProblem('파일을 직접 열면 영상 목록을 읽을 수 없어요. 프로젝트 서버를 실행한 뒤 로컬 서버에서 열어 주세요.');
  window.addEventListener('error', event => {
    if (!filePage && event.target instanceof HTMLScriptElement) showProblem('화면을 불러오지 못했어요. 다시 불러오기를 눌러 주세요.');
  }, true);
})();
