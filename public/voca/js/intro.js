// 하루에 한 번 보여 주는 짧은 인트로. 건너뛰기·화면 누르기·Esc로 닫는다.
const KEY = 'voca-intro-date';
const pad = n => String(n).padStart(2, '0');
const todayKey = () => { const d = new Date(); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };

export function showIntro(left = 'cat', right = 'fox') {
  try { if (localStorage.getItem(KEY) === todayKey()) return; } catch { /* 저장소를 못 쓰면 매번 보여 준다 */ }
  const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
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
  const skip = el.querySelector('.intro-skip');
  skip.focus();

  let timer;
  let closed = false;
  const onKey = event => { if (event.key === 'Escape') close(); };
  function close() {
    if (closed) return;
    closed = true;
    clearTimeout(timer);
    document.removeEventListener('keydown', onKey);
    try { localStorage.setItem(KEY, todayKey()); } catch { /* 무시 */ }
    el.classList.add('out');
    setTimeout(() => el.remove(), reduced ? 0 : 300);
  }
  el.addEventListener('click', close);
  document.addEventListener('keydown', onKey);
  timer = setTimeout(close, reduced ? 1000 : 3500);
}
