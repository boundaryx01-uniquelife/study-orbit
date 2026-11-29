if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/service-worker.js').catch(error => console.warn('PWA registration failed', error));
  });
}

// 첫 접속 때 "홈 화면에 설치할까요?"를 한 번 묻는다.
// 안드로이드는 브라우저 설치 창을 띄우고, iOS Safari는 설치 API가 없어 방법만 안내한다.
// 이미 설치된 앱으로 열었거나 PC면 묻지 않는다. '나중에'는 7일 동안, 설치하면 다시 묻지 않는다.
(() => {
  const KEY = 'study-orbit-install-prompt';
  const WAIT_DAYS = 7;
  const standalone = matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
  const mobile = /Android|iPhone|iPad|iPod/i.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  const ios = /iPhone|iPad|iPod/i.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  const iosSafari = ios && !/CriOS|FxiOS|EdgiOS/i.test(navigator.userAgent);

  const read = () => { try { return JSON.parse(localStorage.getItem(KEY) || '{}'); } catch { return {}; } };
  const write = value => { try { localStorage.setItem(KEY, JSON.stringify(value)); } catch { /* 저장 불가 환경은 무시 */ } };
  const state = read();
  if (standalone || !mobile || state.installed || (state.snoozedAt && Date.now() - state.snoozedAt < WAIT_DAYS * 864e5)) return;

  let deferred = null;
  let shown = false;

  function show(message, canInstall) {
    if (shown) return;
    shown = true;
    const bar = document.createElement('div');
    bar.className = 'install-bar';
    bar.setAttribute('role', 'dialog');
    bar.setAttribute('aria-label', '앱 설치 안내');
    bar.innerHTML = `<img src="/icons/icon-192.png" alt="" width="40" height="40">
      <p><strong>앱으로 설치할까요?</strong><span>${message}</span></p>
      <div>${canInstall ? '<button type="button" data-install>설치</button>' : ''}<button type="button" data-later>나중에</button></div>`;
    const style = document.createElement('style');
    style.textContent = `.install-bar{position:fixed;left:12px;right:12px;bottom:calc(96px + env(safe-area-inset-bottom));z-index:50;display:flex;gap:10px;align-items:center;padding:12px;border-radius:18px;background:rgba(18,26,58,.96);color:#f8fafc;border:1px solid rgba(148,197,255,.35);box-shadow:0 10px 30px rgba(0,0,0,.45);font:14px/1.4 system-ui,sans-serif}
      .install-bar img{flex:none;border-radius:10px}.install-bar p{flex:1;min-width:0;margin:0;word-break:keep-all}.install-bar strong{display:block}.install-bar span{color:#c7d2e4;font-size:13px}
      .install-bar div{display:flex;gap:6px;flex:none}.install-bar button{min-height:44px;padding:0 12px;border-radius:12px;border:1px solid rgba(148,197,255,.4);background:transparent;color:#f8fafc;font-weight:700}
      .install-bar [data-install]{background:#5bd0f5;border-color:#5bd0f5;color:#071024}`;
    document.head.append(style);
    document.body.append(bar);
    const close = () => bar.remove();
    bar.querySelector('[data-later]').onclick = () => { write({ snoozedAt: Date.now() }); close(); };
    bar.querySelector('[data-install]')?.addEventListener('click', async () => {
      close();
      deferred.prompt();
      const { outcome } = await deferred.userChoice;
      deferred = null;
      write(outcome === 'accepted' ? { installed: true } : { snoozedAt: Date.now() });
    });
  }

  window.addEventListener('beforeinstallprompt', event => {
    event.preventDefault();
    deferred = event;
    show('앱처럼 바로 열고, 화면을 넓게 쓸 수 있어요.', true);
  });
  window.addEventListener('appinstalled', () => { write({ installed: true }); document.querySelector('.install-bar')?.remove(); });
  if (iosSafari) {
    window.addEventListener('load', () => setTimeout(() => show('아래 공유 버튼 ⬆️ → "홈 화면에 추가"를 눌러 주세요.', false), 1500));
  }
})();
