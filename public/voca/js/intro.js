// 하루에 한 번 보여 주는 짧은 인트로. 건너뛰기·화면 누르기·Esc로 닫고, 1.5초 뒤 저절로 닫힌다.
const KEY = 'voca-intro-date';
const SESSION_KEY = 'study-orbit-session-v068'; // api.js와 같은 로그인 저장 키
const pad = n => String(n).padStart(2, '0');
const todayKey = () => { const d = new Date(); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };

function loggedIn() {
  try { return Boolean(JSON.parse(localStorage.getItem(SESSION_KEY) || 'null')?.access_token); } catch { return false; }
}

export function showIntro(left = 'cat', right = 'fox') {
  // 로그인하지 않았다면 곧 로그인 안내가 나오므로 인트로를 건너뛴다.
  if (!loggedIn()) return;
  try {
    if (localStorage.getItem(KEY) === todayKey()) return;
    // 도중에 새로고침해도 다시 뜨지 않도록 보여 주는 즉시 기록한다.
    localStorage.setItem(KEY, todayKey());
  } catch { /* 저장소를 못 쓰면 매번 보여 준다 */ }
  const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const before = document.activeElement;
  const el = document.createElement('div');
  el.className = `intro${reduced ? ' still' : ''}`;
  el.setAttribute('role', 'dialog');
  el.setAttribute('aria-modal', 'true');
  el.setAttribute('aria-label', 'Voca Battle 소개');
  el.innerHTML = `<button type="button" class="intro-skip">건너뛰기</button>
    <div class="intro-stage">
      <img class="intro-logo" src="/img/logo.webp" alt="">
      <div class="intro-vs">
        <img class="intro-a" src="/img/avatars/${left}.webp" alt="">
        <span class="intro-badge" aria-hidden="true">VS</span>
        <img class="intro-b" src="/img/avatars/${right}.webp" alt="">
      </div>
      <div class="intro-text"><h2>Voca Battle</h2><p>같이 외우고, 겨뤄 보자</p></div>
    </div>`;
  document.body.append(el);
  el.querySelector('.intro-skip').focus();

  let closed = false;
  const onKey = event => { if (event.key === 'Escape') close(); };
  function close() {
    if (closed) return;
    closed = true;
    clearTimeout(timer);
    document.removeEventListener('keydown', onKey);
    el.classList.add('out');
    setTimeout(() => el.remove(), reduced ? 0 : 300);
    if (before && before !== document.body && before.isConnected) before.focus();
  }
  el.addEventListener('click', close);
  document.addEventListener('keydown', onKey);
  const timer = setTimeout(close, 1500);
}
