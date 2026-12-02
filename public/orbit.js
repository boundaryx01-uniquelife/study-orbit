const $ = (s) => document.querySelector(s);
const KEY = 'study-orbit-session-v068';
let cfg = null,
  session = readSession(),
  profile = null,
  screen = 'today',
  timer = null,
  timerTick = null,
  reportMode = 'week';
let data = { goals: [], books: [], sessions: [], mistakes: [], academy: [], bookLogs: [] };
const subjects = ['국어', '영어', '수학', '과학', '사회', '기타'];
const localDateKey = (d) => {
  const x = d ? new Date(d) : new Date();
  return `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}-${String(x.getDate()).padStart(2, '0')}`;
};
const today = () => localDateKey();
const esc = (v) =>
  String(v ?? '').replace(
    /[&<>"']/g,
    (m) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#039;' })[m],
  );
const fmt = (m) => `${Math.floor(Number(m || 0) / 60)}시간 ${Number(m || 0) % 60}분`;
const fmtShort = (m) =>
  Number(m || 0) >= 60 ? `${Math.floor(Number(m) / 60)}h ${Number(m) % 60}m` : `${Number(m || 0)}m`;
const TIMER_KEY = 'study-orbit-timer',
  SUBJECT_KEY = 'study-orbit-last-subject';
let viewSeq = 0,
  refreshSeq = 0;
const lastSubject = () => {
  try {
    const s = localStorage.getItem(SUBJECT_KEY);
    if (subjects.includes(s)) return s;
  } catch {}
  return data.sessions.find((x) => subjects.includes(x.subject))?.subject || '수학';
};
const rememberSubject = (s) => {
  try {
    localStorage.setItem(SUBJECT_KEY, s);
  } catch {}
};
const subjectOptions = (selected) => {
  const cur = subjects.includes(selected) ? selected : lastSubject();
  return subjects.map((s) => `<option ${s === cur ? 'selected' : ''}>${s}</option>`).join('');
};
main();
async function main() {
  bindTabs();
  tabs(false);
  setHead('ORBIT 로딩', '환경설정을 확인합니다.');
  html('<section class="panel light"><h2>잠시만요</h2><p class="muted">앱을 준비하고 있습니다.</p></section>');
  try {
    cfg = await localJson('/api/config');
    if (!cfg?.supabaseUrl || !cfg?.supabaseAnonKey) return setup('Supabase 환경변수가 비어 있습니다.');
    if (!session?.access_token) return auth('signin');
    if (!(await loadUser())) {
      clearSession();
      return auth('signin');
    }
    await ensureProfile();
    restoreTimer();
    if (timer) screen = 'study';
    await loadData();
    render();
  } catch (e) {
    setup(e.message);
  }
}
function setHead(t, s) {
  $('#screenTitle').textContent = t;
  $('#screenSub').textContent = s || '기록은 짧게, 학습은 깊게.';
}
function html(v) {
  viewSeq++;
  $('#screen').innerHTML = v;
}
function tabs(v) {
  const el = $('.tabbar');
  if (!el) return;
  if (v) el.style.removeProperty('display');
  else el.style.display = 'none';
}
function setup(m) {
  tabs(false);
  setHead('설정 필요', '환경변수 또는 DB 스키마를 확인하세요.');
  html(`<section class="panel light"><h2>설정 오류</h2><p class="muted">${esc(m)}</p></section>`);
}
function readSession() {
  try {
    return JSON.parse(localStorage.getItem(KEY) || 'null');
  } catch {
    return null;
  }
}
function saveSession(s) {
  session = s;
  localStorage.setItem(KEY, JSON.stringify(s));
}
function clearSession() {
  session = null;
  localStorage.removeItem(KEY);
}
async function localJson(url) {
  const r = await fetch(url);
  const t = await r.text();
  if (!r.ok) throw Error(t || `HTTP ${r.status}`);
  return t ? JSON.parse(t) : null;
}
function hdr(auth = true) {
  const h = { apikey: cfg.supabaseAnonKey, 'Content-Type': 'application/json' };
  if (auth && session?.access_token) h.Authorization = `Bearer ${session.access_token}`;
  return h;
}
let refreshPromise = null;
function sessionExpiry() {
  if (!session) return 0;
  if (Number(session.expires_at)) return Number(session.expires_at);
  try {
    return Number(JSON.parse(atob(session.access_token.split('.')[1])).exp || 0);
  } catch {
    return 0;
  }
}
async function refreshSession(force = false) {
  if (!session?.refresh_token) return false;
  const expires = sessionExpiry();
  if (!force && expires && expires > Date.now() / 1000 + 60) return true;
  if (refreshPromise) return refreshPromise;
  refreshPromise = (async () => {
    const r = await fetch(`${cfg.supabaseUrl}/auth/v1/token?grant_type=refresh_token`, {
      method: 'POST',
      headers: hdr(false),
      body: JSON.stringify({ refresh_token: session.refresh_token }),
    });
    const t = await r.text();
    if (!r.ok) throw Error('로그인 세션이 만료되었습니다. 다시 로그인해 주세요.');
    const next = JSON.parse(t);
    if (!next?.access_token) throw Error('로그인 세션을 갱신할 수 없습니다.');
    saveSession({ ...session, ...next });
    return true;
  })()
    .catch(() => false)
    .finally(() => {
      refreshPromise = null;
    });
  return refreshPromise;
}
async function ensureFreshSession() {
  if (!session?.access_token) return false;
  const ok = await refreshSession(false);
  if (!ok) {
    clearSession();
    throw Error('로그인 세션이 만료되었습니다. 다시 로그인해 주세요.');
  }
  return true;
}
async function sb(path, opt = {}, retry = true) {
  const auth = opt.auth !== false;
  if (auth && !opt.skipRefresh) await ensureFreshSession();
  const r = await fetch(cfg.supabaseUrl + path, {
    method: opt.method || 'GET',
    headers: { ...hdr(auth), ...(opt.headers || {}) },
    body: opt.body,
  });
  const t = await r.text();
  if (!r.ok) {
    if (r.status === 401 && auth && retry && (await refreshSession(true)))
      return sb(path, { ...opt, skipRefresh: true }, false);
    let msg = t;
    try {
      const j = JSON.parse(t);
      msg = j.message || j.error_description || j.error || t;
    } catch {}
    throw Error(msg || `HTTP ${r.status}`);
  }
  return t ? JSON.parse(t) : null;
}
async function optional(path) {
  try {
    return await sb(path);
  } catch (e) {
    console.warn('optional data unavailable', path, e.message);
    return [];
  }
}
async function loadUser() {
  try {
    const u = await sb('/auth/v1/user');
    if (!u?.id) return false;
    session.user = u;
    localStorage.setItem(KEY, JSON.stringify(session));
    return true;
  } catch {
    return false;
  }
}
async function ensureProfile(meta = {}) {
  if (!session?.user?.id && !(await loadUser())) throw Error('로그인 사용자 정보를 확인할 수 없습니다.');
  const uid = encodeURIComponent(session.user.id);
  const rows = await sb(`/rest/v1/profiles?select=*&id=eq.${uid}`);
  if (rows?.length) {
    profile = rows[0];
    return;
  }
  const body = {
    id: session.user.id,
    display_name: meta.display_name || session.user.user_metadata?.display_name || session.user.email || 'ORBIT 사용자',
    grade: meta.grade || session.user.user_metadata?.grade || '미지정',
    target_school_type: meta.target_school_type || session.user.user_metadata?.target_school_type || '나의 학습 기록',
  };
  const ins = await sb('/rest/v1/profiles', {
    method: 'POST',
    headers: { Prefer: 'return=representation' },
    body: JSON.stringify(body),
  });
  profile = ins?.[0] || body;
}
async function loadData() {
  const [p, b, g, s, m, a, l] = await Promise.all([
    sb(`/rest/v1/profiles?select=*&id=eq.${encodeURIComponent(session.user.id)}`),
    sb('/rest/v1/books?select=*&order=created_at.desc'),
    sb('/rest/v1/daily_goals?select=*&order=goal_date.desc&limit=500'),
    sb('/rest/v1/study_sessions?select=*&order=created_at.desc&limit=1000'),
    sb('/rest/v1/memorable_mistakes?select=*&order=created_at.desc&limit=300'),
    optional('/rest/v1/academy_tasks?select=*&order=created_at.desc&limit=500'),
    optional('/rest/v1/book_progress_logs?select=*&order=created_at.desc&limit=1000'),
  ]);
  profile = p?.[0] || profile;
  data = { books: b || [], goals: g || [], sessions: s || [], mistakes: m || [], academy: a || [], bookLogs: l || [] };
}
function saveTimer() {
  try {
    if (timer) localStorage.setItem(TIMER_KEY, JSON.stringify({ ...timer, uid: session?.user?.id || null }));
    else localStorage.removeItem(TIMER_KEY);
  } catch (e) {
    console.warn('timer persist failed', e);
  }
}
function clearTimer() {
  timer = null;
  clearInterval(timerTick);
  saveTimer();
}
function restoreTimer() {
  timer = null;
  try {
    const t = JSON.parse(localStorage.getItem(TIMER_KEY) || 'null');
    const ok = t && t.startedAt && Number.isFinite(t.accumulatedMs) && (t.paused || Number.isFinite(t.runningSince));
    if (ok && (!t.uid || t.uid === session?.user?.id)) {
      const { uid, ...rest } = t;
      timer = rest;
    }
  } catch (e) {
    console.warn('timer restore failed', e);
  }
  return timer;
}
function toast(msg) {
  let t = $('#toast');
  if (!t) {
    t = document.createElement('div');
    t.id = 'toast';
    t.setAttribute('role', 'status');
    document.body.appendChild(t);
  }
  t.textContent = msg;
  t.classList.add('show');
  clearTimeout(t._h);
  t._h = setTimeout(() => t.classList.remove('show'), 4500);
}
async function act(fn) {
  try {
    await fn();
  } catch (e) {
    console.error(e);
    toast('실패: ' + (e?.message || e));
  }
}
function formMsg(form, msg, kind = 'error') {
  let el = form.querySelector('.form-msg');
  if (!el) {
    if (!msg) return;
    el = document.createElement('p');
    const anchor = form.querySelector('.modal-actions');
    anchor ? anchor.before(el) : form.append(el);
  }
  el.className = 'form-msg ' + kind;
  el.setAttribute('role', kind === 'error' ? 'alert' : 'status');
  el.textContent = msg || '';
  el.hidden = !msg;
  if (msg && el.scrollIntoView) el.scrollIntoView({ block: 'nearest' });
}
async function saveForm(form, action, { busy = '저장 중…', fail = '저장 실패' } = {}) {
  if (form.dataset.saving) return;
  form.dataset.saving = 'true';
  const submit = form.querySelector('button.primary'),
    label = submit ? submit.textContent : '',
    buttons = [...form.querySelectorAll('button')];
  buttons.forEach((b) => (b.disabled = true));
  if (submit) submit.textContent = busy;
  formMsg(form, '');
  try {
    await action();
  } catch (error) {
    console.error(error);
    const msg = String(error?.message || error);
    const hint =
      /record_book_progress|update_book_progress|delete_book_progress|total_pages|completed_pages|schema cache|PGRST202|academy_tasks|book_progress_logs|does not exist/i.test(
        msg,
      )
        ? '\nSupabase에서 최신 마이그레이션 SQL을 실행하거나 스키마 캐시를 새로고침해 주세요.'
        : '';
    formMsg(form, `${fail}: ${msg}${hint}\n입력한 내용은 그대로 남아 있습니다.`);
  } finally {
    delete form.dataset.saving;
    buttons.forEach((b) => (b.disabled = false));
    if (submit && submit.textContent === busy) submit.textContent = label;
  }
}
async function refreshData() {
  const seq = ++refreshSeq,
    view = viewSeq,
    before = JSON.stringify(data);
  try {
    await loadData();
    if (seq !== refreshSeq || view !== viewSeq) return;
    if (JSON.stringify(data) !== before) render();
  } catch (e) {
    console.warn('background refresh failed', e);
    if (seq === refreshSeq) toast('최신 데이터를 불러오지 못해 저장된 화면을 보여 드립니다.');
  }
}
function vocaBanner() {
  return `<a class="voca-link" href="/voca/"><img src="/img/tabs/battle.webp" alt="" width="40" height="40"><span><strong>Voca Battle</strong><small>단어 대결로 자유시간 받기</small></span><i aria-hidden="true">›</i></a>`;
}
function bookBanner() {
  return `<a class="voca-link" href="/bookleader/"><img src="/img/tabs/books.webp" alt="" width="40" height="40"><span><strong>북리더 리그</strong><small>읽은 책 기록하고 리그 올리기</small></span><i aria-hidden="true">›</i></a>`;
}
function bindTabs() {
  document.querySelectorAll('.tabbar button').forEach(
    (btn) =>
      (btn.onclick = () => {
        screen = btn.dataset.screen;
        render();
        refreshData();
      }),
  );
}
function render() {
  tabs(true);
  document.querySelectorAll('.tabbar button').forEach((b) => b.classList.toggle('active', b.dataset.screen === screen));
  if (screen === 'today') renderToday();
  if (screen === 'study') renderStudy();
  if (screen === 'books') renderBooks();
  if (screen === 'report') renderReport();
  if (screen === 'archive') renderArchive();
}
function userStrip() {
  return `<section class="panel"><div class="row"><div><strong>${esc(profile?.display_name || session?.user?.email || 'ORBIT')}</strong><div class="muted small">${esc(profile?.grade || '')} · ${esc(profile?.target_school_type || '')}</div></div><button id="logoutBtn" class="secondary">로그아웃</button></div></section>`;
}
function bindLogout() {
  const b = $('#logoutBtn');
  if (b)
    b.onclick = () => {
      clearInterval(timerTick);
      timer = null;
      clearSession();
      profile = null;
      data = { goals: [], books: [], sessions: [], mistakes: [], academy: [], bookLogs: [] };
      auth('signin');
    };
}
function auth(mode = 'signin') {
  tabs(false);
  setHead('ORBIT 로그인', '웹 DB에 나의 학습 기록을 저장합니다.');
  html(
    `<section class="panel"><h2>학습 궤도 입장</h2><form id="authForm"><div class="field"><label class="label" for="email">이메일</label><input id="email" name="email" type="email" autocomplete="email" autocapitalize="off" required></div><div class="field"><label class="label" for="password">비밀번호</label><input id="password" name="password" type="password" autocomplete="current-password" minlength="6" required></div><div id="signupOnly"><div class="field"><label class="label" for="displayName">이름 또는 별명 (선택)</label><input id="displayName" name="nickname" autocomplete="nickname"></div><div class="grid2"><div class="field"><label class="label" for="grade">학년</label><select id="grade"><option>초6</option><option>중1</option><option>중2</option><option>중3</option><option>고1</option><option>기타</option></select></div><div class="field"><label class="label" for="target">목표</label><select id="target"><option>과학고 준비</option><option>한국과학영재학교 준비</option><option>특목고 준비</option><option>수학·과학 심화</option><option>나의 학습 기록</option></select></div></div></div><button class="primary big wide" id="authSubmit"></button></form><button class="secondary wide" id="authToggle" style="margin-top:10px"></button></section>`,
  );
  const apply = () => {
    $('#signupOnly').style.display = mode === 'signup' ? 'block' : 'none';
    $('#authSubmit').textContent = mode === 'signup' ? '회원가입' : '로그인';
    $('#password').autocomplete = mode === 'signup' ? 'new-password' : 'current-password';
    $('#authToggle').textContent = mode === 'signup' ? '이미 계정이 있어요' : '새 계정 만들기';
  };
  $('#authToggle').onclick = () => {
    mode = mode === 'signup' ? 'signin' : 'signup';
    apply();
    formMsg($('#authForm'), '');
  };
  $('#authForm').onsubmit = (e) => {
    e.preventDefault();
    const form = e.currentTarget;
    saveForm(
      form,
      async () => {
        if (mode === 'signup') {
          const meta = {
            display_name: $('#displayName').value.trim() || $('#email').value.trim(),
            grade: $('#grade').value,
            target_school_type: $('#target').value,
          };
          const r = await sb('/auth/v1/signup', {
            method: 'POST',
            auth: false,
            body: JSON.stringify({ email: $('#email').value.trim(), password: $('#password').value, data: meta }),
          });
          if (!r?.access_token) {
            mode = 'signin';
            apply();
            formMsg(
              form,
              '회원가입 요청이 접수되었습니다. 이메일 확인이 필요할 수 있으니 확인 후 로그인해 주세요.',
              'info',
            );
            return;
          }
          saveSession(r);
          await ensureProfile(meta);
        } else {
          const r = await sb('/auth/v1/token?grant_type=password', {
            method: 'POST',
            auth: false,
            body: JSON.stringify({ email: $('#email').value.trim(), password: $('#password').value }),
          });
          if (!r?.access_token) throw Error('로그인 토큰이 없습니다.');
          saveSession(r);
          await ensureProfile();
        }
        restoreTimer();
        await loadData();
        screen = timer ? 'study' : 'today';
        render();
      },
      { busy: '확인 중…', fail: '인증 실패' },
    );
  };
  apply();
}
function renderToday() {
  setHead('오늘의 궤도', '목표를 보고, 체크하고, 공부로 이어갑니다.');
  const goals = data.goals.filter((g) => g.goal_date === today());
  const todaySessions = data.sessions.filter((s) => localDateKey(s.started_at || s.created_at) === today());
  const todayAcademy = data.academy.filter((a) => localDateKey(a.due_date || a.created_at) === today() && a.is_done);
  const selfMin = todaySessions.filter((s) => s.mode === 'self').reduce((a, s) => a + Number(s.minutes || 0), 0);
  const academyMin = todayAcademy.reduce((a, s) => a + Number(s.minutes || 0), 0);
  html(
    `${userStrip()}<div class="desktop-two"><section class="panel"><div class="section-title"><div><h2>오늘의 목표</h2><div class="muted">${goals.filter((g) => g.is_done).length}/${goals.length} 완료</div></div><button id="addGoal" class="secondary">+ 추가</button></div><div class="stack">${goals.length ? goals.map(goalCard).join('') : '<div class="muted">아직 오늘 목표가 없습니다.</div>'}</div></section><section class="panel"><p class="today-line"><b>오늘 ${fmtShort(selfMin + academyMin)}</b><span class="muted"> · 개인공부 ${fmtShort(selfMin)} · 학원숙제 ${fmtShort(academyMin)}</span></p><button id="goStudy" class="primary wide" style="margin-top:14px">학습 궤도 진입</button></section></div>${timer ? '' : vocaBanner() + bookBanner()}`,
  );
  bindLogout();
  $('#addGoal').onclick = openGoal;
  $('#goStudy').onclick = () => {
    screen = 'study';
    render();
  };
  document
    .querySelectorAll('[data-goal-toggle]')
    .forEach((b) => (b.onclick = () => act(() => toggleGoal(b.dataset.goalToggle))));
  document
    .querySelectorAll('[data-goal-delete]')
    .forEach((b) => (b.onclick = () => act(() => deleteGoal(b.dataset.goalDelete))));
}
function goalCard(g) {
  return `<div class="goal-card ${g.is_done ? 'done' : ''}"><button type="button" class="goal-check" data-goal-toggle="${g.id}" aria-label="${g.is_done ? '완료 취소' : '완료 표시'}" aria-pressed="${g.is_done ? 'true' : 'false'}">${g.is_done ? '✓' : ''}</button><div><strong>${esc(g.title)}</strong><div class="muted small">${esc(g.subject)}${g.target_amount ? ' · ' + esc(g.target_amount) : ''}</div></div><button class="ghost small" data-goal-delete="${g.id}">삭제</button></div>`;
}
async function toggleGoal(id) {
  const g = data.goals.find((x) => x.id === id);
  if (!g) return;
  await sb(`/rest/v1/daily_goals?id=eq.${id}`, {
    method: 'PATCH',
    headers: { Prefer: 'return=minimal' },
    body: JSON.stringify({ is_done: !g.is_done, updated_at: new Date().toISOString() }),
  });
  await loadData();
  renderToday();
}
async function deleteGoal(id) {
  if (!confirm('이 목표를 삭제할까요?')) return;
  await sb(`/rest/v1/daily_goals?id=eq.${id}`, { method: 'DELETE', headers: { Prefer: 'return=minimal' } });
  await loadData();
  renderToday();
}
function openGoal() {
  const m = $('#modal');
  m.innerHTML = `<form class="modal-body" id="goalForm"><h3>오늘 목표 추가</h3><div class="field"><label class="label" for="gs">과목</label><select id="gs">${subjectOptions()}</select></div><div class="field"><label class="label" for="gt">내용</label><input id="gt" required placeholder="예: 수학 4단원 문제 풀기"></div><div class="field"><label class="label" for="ga">목표량 (선택)</label><input id="ga" placeholder="예: 30문제"></div><div class="modal-actions"><button type="button" class="secondary" onclick="this.closest('dialog').close()">취소</button><button class="primary">저장</button></div></form>`;
  m.showModal();
  $('#goalForm').onsubmit = (e) => {
    e.preventDefault();
    saveForm(e.currentTarget, async () => {
      await sb('/rest/v1/daily_goals', {
        method: 'POST',
        headers: { Prefer: 'return=minimal' },
        body: JSON.stringify({
          user_id: session.user.id,
          goal_date: today(),
          subject: $('#gs').value,
          title: $('#gt').value.trim(),
          target_amount: $('#ga').value.trim(),
          is_done: false,
        }),
      });
      await loadData();
      m.close();
      renderToday();
    });
  };
}
function renderStudy() {
  setHead('학습', '타이머와 학원숙제를 한 곳에서 기록합니다.');
  const activeTasks = data.academy.filter((a) => !a.is_done),
    doneTasks = data.academy.filter((a) => a.is_done).slice(0, 8);
  html(
    `${userStrip()}<div class="desktop-two"><section class="panel">${timer ? timerMarkup() : `<div class="section-title"><div><h2>개인공부 타이머</h2><div class="muted">앱을 닫아도 계속 측정됩니다.</div></div></div><button id="startTimer" class="primary big wide">타이머 시작</button>`}</section><section class="panel light"><div class="section-title"><div><h2>학원 숙제</h2><div class="muted">내용·완료 여부·소요시간을 누적합니다.</div></div><button id="addTask" class="secondary">+ 숙제</button></div><div class="stack">${activeTasks.length ? activeTasks.map(taskCard).join('') : '<div class="muted">남은 숙제가 없습니다.</div>'}</div>${doneTasks.length ? `<h3 style="margin-top:18px">최근 완료</h3><div class="stack">${doneTasks.map(taskCard).join('')}</div>` : ''}</section></div>`,
  );
  bindLogout();
  if (timer) {
    bindTimerButtons();
    startTimerTick();
  } else $('#startTimer').onclick = openTimerStart;
  $('#addTask').onclick = openAcademyTask;
  document.querySelectorAll('[data-task-done]').forEach((b) => (b.onclick = () => completeTask(b.dataset.taskDone)));
  document
    .querySelectorAll('[data-task-undo]')
    .forEach((b) => (b.onclick = () => act(() => undoTask(b.dataset.taskUndo))));
  document
    .querySelectorAll('[data-task-delete]')
    .forEach((b) => (b.onclick = () => act(() => deleteTask(b.dataset.taskDelete))));
}
function timerMarkup() {
  return `<div class="timer-box"><div class="pill">${esc(timer.subject)}${timer.title ? ' · ' + esc(timer.title) : ''}</div><div class="timer-clock" id="timerClock">${clock(timerElapsed())}</div><div class="timer-status">${timer.paused ? '일시정지' : '집중 중'}${timer.bookId ? ' · ' + esc(bookById(timer.bookId)?.title || '문제집') : ''}</div><div class="timer-actions"><button id="pauseTimer" class="secondary">${timer.paused ? '계속' : '일시정지'}</button><button id="endTimer" class="primary">종료·기록</button></div><button id="cancelTimer" type="button" class="ghost">기록 없이 취소</button></div>`;
}
function timerElapsed() {
  if (!timer) return 0;
  return timer.accumulatedMs + (timer.paused ? 0 : Date.now() - timer.runningSince);
}
function clock(ms) {
  const s = Math.floor(ms / 1000);
  return `${String(Math.floor(s / 3600)).padStart(2, '0')}:${String(Math.floor((s % 3600) / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
}
function startTimerTick() {
  clearInterval(timerTick);
  timerTick = setInterval(() => {
    const el = $('#timerClock');
    if (el && timer) el.textContent = clock(timerElapsed());
  }, 1000);
}
function bindTimerButtons() {
  $('#pauseTimer').onclick = () => {
    if (timer.paused) {
      timer.paused = false;
      timer.runningSince = Date.now();
    } else {
      timer.accumulatedMs += Date.now() - timer.runningSince;
      timer.paused = true;
    }
    saveTimer();
    renderStudy();
  };
  $('#endTimer').onclick = openTimerEnd;
  $('#cancelTimer').onclick = () => {
    if (confirm('측정을 취소할까요? 지금까지의 시간은 기록되지 않습니다.')) {
      clearTimer();
      renderStudy();
    }
  };
}
function openTimerStart() {
  const m = $('#modal');
  m.innerHTML = `<form class="modal-body" id="timerStartForm"><h3>개인공부 시작</h3><div class="field"><label class="label" for="ts">과목</label><select id="ts">${subjectOptions()}</select></div><div class="field"><label class="label" for="tt">공부 내용 (선택)</label><input id="tt" placeholder="예: 함수 단원 복습"></div><div class="field"><label class="label" for="tb">문제집 연결 (선택)</label><select id="tb"><option value="">연결 안 함</option>${data.books
    .filter((b) => b.status !== 'archived')
    .map((b) => `<option value="${b.id}">${esc(b.title)}</option>`)
    .join(
      '',
    )}</select></div><div class="modal-actions"><button type="button" class="secondary" onclick="this.closest('dialog').close()">취소</button><button class="primary">시작</button></div></form>`;
  m.showModal();
  $('#timerStartForm').onsubmit = (e) => {
    e.preventDefault();
    timer = {
      startedAt: new Date().toISOString(),
      subject: $('#ts').value,
      title: $('#tt').value.trim(),
      bookId: $('#tb').value || null,
      accumulatedMs: 0,
      runningSince: Date.now(),
      paused: false,
      requestId: crypto.randomUUID(),
    };
    rememberSubject(timer.subject);
    saveTimer();
    m.close();
    renderStudy();
  };
}
function openTimerEnd() {
  if (!timer) return;
  const ms = timerElapsed();
  const minutes = Math.max(1, Math.round(ms / 60000));
  const m = $('#modal');
  m.innerHTML = `<form class="modal-body" id="timerEndForm"><h3>학습 종료</h3><p><b>${clock(ms)}</b> 공부했습니다.</p><div class="grid2"><div class="field"><label class="label">풀이 문제</label><input id="tes" type="number" min="0" value="0"></div><div class="field"><label class="label">틀린 문제</label><input id="tew" type="number" min="0" value="0"></div></div><div class="field"><label class="label">메모</label><textarea id="tem" placeholder="오늘 공부에서 남길 한 줄"></textarea></div><div class="modal-actions"><button type="button" class="secondary" onclick="this.closest('dialog').close()">계속 공부</button><button class="primary">종료 저장</button></div></form>`;
  m.showModal();
  $('#timerEndForm').onsubmit = async (e) => {
    e.preventDefault();
    const solved = Number($('#tes').value || 0),
      wrong = Number($('#tew').value || 0),
      memo = $('#tem').value.trim();
    const inserted = await sb('/rest/v1/study_sessions', {
      method: 'POST',
      headers: { Prefer: 'return=representation' },
      body: JSON.stringify({
        user_id: session.user.id,
        book_id: timer.bookId,
        subject: timer.subject,
        mode: 'self',
        started_at: timer.startedAt,
        ended_at: new Date().toISOString(),
        minutes,
        solved_count: solved,
        wrong_count: wrong,
      }),
    });
    if (timer.bookId)
      await addBookProgress(timer.bookId, {
        solved,
        wrong,
        minutes,
        memo,
        study_session_id: inserted?.[0]?.id || null,
      });
    timer = null;
    clearInterval(timerTick);
    await loadData();
    m.close();
    renderStudy();
  };
}
function taskCard(t) {
  return `<div class="task-card ${t.is_done ? 'done' : ''}"><div><strong>${esc(t.title)}</strong><div class="muted small">${esc(t.subject)}${t.due_date ? ' · ' + esc(t.due_date) : ''}${Number(t.minutes || 0) ? ' · ' + fmtShort(t.minutes) : ''}</div>${t.memo ? `<div class="small" style="margin-top:5px">${esc(t.memo)}</div>` : ''}</div><div class="task-actions">${t.is_done ? `<button class="ghost small" data-task-undo="${t.id}">되돌리기</button>` : `<button class="primary small" data-task-done="${t.id}">완료</button>`}<button class="ghost small" data-task-delete="${t.id}">삭제</button></div></div>`;
}
function openAcademyTask() {
  const m = $('#modal');
  m.innerHTML = `<form class="modal-body" id="taskForm"><h3>학원 숙제 추가</h3><div class="field"><label class="label" for="as">과목</label><select id="as">${subjectOptions()}</select></div><div class="field"><label class="label" for="at">숙제 내용</label><input id="at" required placeholder="예: 학원 교재 72~76쪽"></div><div class="grid2"><div class="field"><label class="label" for="ad">기한 (선택)</label><input id="ad" type="date" value="${today()}"></div><div class="field"><label class="label" for="am">예상/소요시간(분) (선택)</label><input id="am" type="number" inputmode="numeric" min="0" value="0"></div></div><div class="field"><label class="label" for="an">메모 (선택)</label><input id="an"></div><div class="modal-actions"><button type="button" class="secondary" onclick="this.closest('dialog').close()">취소</button><button class="primary">저장</button></div></form>`;
  m.showModal();
  $('#taskForm').onsubmit = (e) => {
    e.preventDefault();
    saveForm(e.currentTarget, async () => {
      await sb('/rest/v1/academy_tasks', {
        method: 'POST',
        headers: { Prefer: 'return=minimal' },
        body: JSON.stringify({
          user_id: session.user.id,
          subject: $('#as').value,
          title: $('#at').value.trim(),
          due_date: $('#ad').value || null,
          minutes: Number($('#am').value || 0),
          memo: $('#an').value.trim(),
          is_done: false,
        }),
      });
      await loadData();
      m.close();
      renderStudy();
    });
  };
}
function completeTask(id) {
  const t = data.academy.find((x) => x.id === id);
  if (!t) return;
  const m = $('#modal');
  m.innerHTML = `<form class="modal-body" id="taskDoneForm"><h3>숙제 완료</h3><p>${esc(t.title)}</p><div class="field"><label class="label" for="taskMin">실제 소요시간(분)</label><input id="taskMin" type="number" inputmode="numeric" min="0" value="${Number(t.minutes || 0)}"></div><div class="modal-actions"><button type="button" class="secondary" onclick="this.closest('dialog').close()">취소</button><button class="primary">완료 저장</button></div></form>`;
  m.showModal();
  $('#taskDoneForm').onsubmit = (e) => {
    e.preventDefault();
    saveForm(e.currentTarget, async () => {
      await sb(`/rest/v1/academy_tasks?id=eq.${id}`, {
        method: 'PATCH',
        headers: { Prefer: 'return=minimal' },
        body: JSON.stringify({
          is_done: true,
          minutes: Number($('#taskMin').value || 0),
          completed_at: new Date().toISOString(),
          updated_at: new Date().toISOString(),
        }),
      });
      await loadData();
      m.close();
      renderStudy();
    });
  };
}
async function undoTask(id) {
  await sb(`/rest/v1/academy_tasks?id=eq.${id}`, {
    method: 'PATCH',
    headers: { Prefer: 'return=minimal' },
    body: JSON.stringify({ is_done: false, completed_at: null, updated_at: new Date().toISOString() }),
  });
  await loadData();
  renderStudy();
}
async function deleteTask(id) {
  if (!confirm('이 숙제를 삭제할까요?')) return;
  await sb(`/rest/v1/academy_tasks?id=eq.${id}`, { method: 'DELETE', headers: { Prefer: 'return=minimal' } });
  await loadData();
  renderStudy();
}
function cover(b) {
  return b.thumbnail_url
    ? `<div class="cover"><img src="${esc(b.thumbnail_url)}" alt=""></div>`
    : `<div class="cover">${esc(b.subject || '기타')}</div>`;
}
function acc(b) {
  return b.solved_count
    ? (((Number(b.solved_count) - Number(b.wrong_count)) / Number(b.solved_count)) * 100).toFixed(1)
    : '0.0';
}
function bookById(id) {
  return data.books.find((b) => b.id === id);
}
function renderBooks() {
  setHead('문제집 행성', '문제집마다 학습 이력을 계속 쌓습니다.');
  const books = data.books.filter((b) => b.status !== 'archived');
  html(
    `${userStrip()}<div class="section-title"><div><h2>진행 중 문제집</h2><div class="muted">${books.length}권</div></div><button id="addBook" class="primary">+ 문제집 등록</button></div><div class="stack">${books.length ? books.map(bookCard).join('') : '<section class="panel light empty"><h2>등록된 문제집이 없습니다.</h2><p class="muted">도서 검색으로 첫 문제집을 추가하세요.</p></section>'}</div>`,
  );
  bindLogout();
  $('#addBook').onclick = openBookSearch;
  document.querySelectorAll('[data-book-log]').forEach((b) => (b.onclick = () => openBookLog(b.dataset.bookLog)));
  document
    .querySelectorAll('[data-book-archive]')
    .forEach((b) => (b.onclick = () => act(() => archiveBook(b.dataset.bookArchive))));
}
function bookCard(b) {
  const logs = data.bookLogs.filter((l) => l.book_id === b.id).slice(0, 3),
    pct = b.total_problems
      ? Math.min(100, Math.round((Number(b.solved_count || 0) / Number(b.total_problems)) * 100))
      : 0;
  return `<section class="panel book-card">${cover(b)}<div><div class="row"><div><strong>${esc(b.title)}</strong><div class="muted small">${esc(b.publisher || '')} · ${esc(b.subject || '기타')}</div></div><span class="pill">${pct}%</span></div><div class="progress"><span style="width:${pct}%"></span></div><div class="muted small">누적 ${b.solved_count || 0}/${b.total_problems || 0}문제 · 오답 ${b.wrong_count || 0} · 정답률 ${acc(b)}% · ${fmtShort(b.total_minutes || 0)}</div><div class="book-actions"><button class="primary" data-book-log="${b.id}">+ 학습 기록</button><button class="secondary" data-book-archive="${b.id}">완료 보관</button></div>${logs.length ? `<div class="log-list">${logs.map((l) => `<div class="log-row"><b>${esc(l.log_date)}</b> · ${l.solved_count || 0}문제 / 오답 ${l.wrong_count || 0} · ${fmtShort(l.minutes || 0)}${l.memo ? ' · ' + esc(l.memo) : ''}</div>`).join('')}</div>` : '<div class="muted small" style="margin-top:10px">아직 누적 학습 기록이 없습니다.</div>'}</div></section>`;
}
function openBookSearch() {
  const m = $('#modal');
  m.innerHTML = `<form class="modal-body" id="bookSearchForm"><h3>문제집 검색</h3><div class="field"><label class="label" for="bq">문제집 제목</label><input id="bq" type="search" autocomplete="off" required placeholder="예: 쎈 중등수학"></div><button id="bs" class="primary wide">검색</button><div id="br" class="stack" style="margin-top:12px" aria-live="polite"></div><button type="button" class="secondary wide" style="margin-top:10px" onclick="this.closest('dialog').close()">닫기</button></form>`;
  m.showModal();
  $('#bookSearchForm').onsubmit = (e) => {
    e.preventDefault();
    saveForm(
      e.currentTarget,
      async () => {
        const r = await localJson('/api/book-search?q=' + encodeURIComponent($('#bq').value.trim())),
          items = r?.items || [];
        $('#br').innerHTML = items.length
          ? items
              .map(
                (b, i) =>
                  `<button type="button" class="goal-card book-result" data-i="${i}">${cover({ thumbnail_url: b.thumbnail })}<div><strong>${esc(b.title)}</strong><div class="muted small">${esc(b.publisher || '')}</div></div><span class="pill">선택</span></button>`,
              )
              .join('')
          : '<div class="muted">검색 결과가 없습니다.</div>';
        document
          .querySelectorAll('[data-i]')
          .forEach((el) => (el.onclick = () => registerBook(items[Number(el.dataset.i)], m)));
      },
      { busy: '검색 중…', fail: '검색 실패' },
    );
  };
}
function registerBook(b, m) {
  m.innerHTML = `<form class="modal-body" id="rb"><h3>문제집 등록</h3><p><b>${esc(b.title)}</b></p><div class="field"><label class="label">과목</label><select id="rbs">${subjectOptions()}</select></div><div class="field"><label class="label">전체 문제 수</label><input id="rbt" type="number" min="0" value="0"></div><div class="modal-actions"><button type="button" class="secondary" onclick="this.closest('dialog').close()">취소</button><button class="primary">등록</button></div></form>`;
  $('#rb').onsubmit = async (e) => {
    e.preventDefault();
    await sb('/rest/v1/books', {
      method: 'POST',
      headers: { Prefer: 'return=minimal' },
      body: JSON.stringify({
        user_id: session.user.id,
        title: b.title,
        authors: b.authors || [],
        publisher: b.publisher || '',
        isbn: b.isbn || '',
        thumbnail_url: b.thumbnail || '',
        source_url: b.url || '',
        subject: $('#rbs').value,
        total_problems: Number($('#rbt').value || 0),
        solved_count: 0,
        wrong_count: 0,
        total_minutes: 0,
        status: 'active',
      }),
    });
    await loadData();
    m.close();
    renderBooks();
  };
}
function openBookLog(id) {
  const b = bookById(id),
    m = $('#modal');
  m.innerHTML = `<form class="modal-body" id="bookLogForm"><h3>학습 기록</h3><p><b>${esc(b.title)}</b></p><div class="field"><label class="label">날짜</label><input id="bld" type="date" value="${today()}"></div><div class="grid3"><div class="field"><label class="label">풀이</label><input id="bls" type="number" min="0" value="0"></div><div class="field"><label class="label">오답</label><input id="blw" type="number" min="0" value="0"></div><div class="field"><label class="label">시간(분)</label><input id="blm" type="number" min="0" value="0"></div></div><div class="field"><label class="label">메모</label><textarea id="bln" placeholder="예: 4단원 비례식, 계산 실수 2개"></textarea></div><div class="modal-actions"><button type="button" class="secondary" onclick="this.closest('dialog').close()">취소</button><button class="primary">누적 저장</button></div></form>`;
  m.showModal();
  $('#bookLogForm').onsubmit = async (e) => {
    e.preventDefault();
    try {
      await addBookProgress(id, {
        date: $('#bld').value,
        solved: Number($('#bls').value || 0),
        wrong: Number($('#blw').value || 0),
        minutes: Number($('#blm').value || 0),
        memo: $('#bln').value.trim(),
      });
      await loadData();
      m.close();
      renderBooks();
    } catch (err) {
      alert('먼저 Supabase에 ORBIT v0.7 마이그레이션 SQL을 실행해 주세요.\n' + err.message);
    }
  };
}
async function addBookProgress(
  id,
  { date = today(), solved = 0, wrong = 0, minutes = 0, memo = '', study_session_id = null },
) {
  const b = bookById(id);
  await sb('/rest/v1/book_progress_logs', {
    method: 'POST',
    headers: { Prefer: 'return=minimal' },
    body: JSON.stringify({
      user_id: session.user.id,
      book_id: id,
      study_session_id,
      log_date: date,
      solved_count: solved,
      wrong_count: wrong,
      minutes,
      memo,
    }),
  });
  await sb(`/rest/v1/books?id=eq.${id}`, {
    method: 'PATCH',
    headers: { Prefer: 'return=minimal' },
    body: JSON.stringify({
      solved_count: Number(b?.solved_count || 0) + solved,
      wrong_count: Number(b?.wrong_count || 0) + wrong,
      total_minutes: Number(b?.total_minutes || 0) + minutes,
      updated_at: new Date().toISOString(),
    }),
  });
}
async function archiveBook(id) {
  if (!confirm('이 문제집을 완료 기록관으로 보낼까요?')) return;
  await sb(`/rest/v1/books?id=eq.${id}`, {
    method: 'PATCH',
    headers: { Prefer: 'return=minimal' },
    body: JSON.stringify({
      status: 'archived',
      archived_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    }),
  });
  await loadData();
  renderBooks();
}
function renderReport() {
  setHead('리포트', '일간·주간·월간 학습 흐름을 봅니다.');
  const range = reportRange(reportMode),
    rows = reportRows(range.start, range.end),
    summary = reportSummary(range.start, range.end);
  html(
    `${userStrip()}<section class="panel light"><div class="report-switch"><button class="secondary ${reportMode === 'day' ? 'active' : ''}" data-report="day">오늘</button><button class="secondary ${reportMode === 'week' ? 'active' : ''}" data-report="week">최근 7일</button><button class="secondary ${reportMode === 'month' ? 'active' : ''}" data-report="month">이번 달</button></div><div class="statgrid"><div class="stat"><b>${fmtShort(summary.minutes)}</b><small>총 학습</small></div><div class="stat"><b>${summary.selfMin}</b><small>개인공부 분</small></div><div class="stat"><b>${summary.academyMin}</b><small>학원숙제 분</small></div><div class="stat"><b>${summary.solved}</b><small>문제 풀이</small></div></div><div class="subject-bars">${summary.subjects.map((s) => `<div class="subject-bar"><span>${esc(s.subject)}</span><div class="subject-track"><span style="width:${summary.maxSubject ? Math.round((s.minutes / summary.maxSubject) * 100) : 0}%"></span></div><b>${s.minutes}m</b></div>`).join('')}</div></section><section class="panel light"><div class="section-title"><h2>${range.label} 기록</h2><span class="pill">${rows.length}일</span></div>${rows.length ? rows.map((r) => `<div class="daily-row"><b>${r.date.slice(5)}</b><div><div>${fmtShort(r.minutes)} · ${r.solved}문제</div><div class="muted small">목표 ${r.goalDone}/${r.goalTotal} · 학원숙제 ${r.academyDone}개</div></div><strong>${r.minutes}m</strong></div>`).join('') : '<div class="empty muted">기록이 없습니다.</div>'}</section>`,
  );
  bindLogout();
  document.querySelectorAll('[data-report]').forEach(
    (b) =>
      (b.onclick = () => {
        reportMode = b.dataset.report;
        renderReport();
      }),
  );
}
function reportRange(mode) {
  const now = new Date();
  if (mode === 'day') {
    const k = today();
    return { start: k, end: k, label: '오늘' };
  }
  if (mode === 'week') {
    const s = new Date(now);
    s.setDate(now.getDate() - 6);
    return { start: localDateKey(s), end: today(), label: '최근 7일' };
  }
  const start = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-01`;
  return { start, end: today(), label: `${now.getMonth() + 1}월` };
}
function inRange(k, s, e) {
  return k >= s && k <= e;
}
function reportSummary(start, end) {
  let selfMin = 0,
    academyMin = 0,
    solved = 0;
  const sm = {};
  data.sessions
    .filter((x) => inRange(localDateKey(x.started_at || x.created_at), start, end) && x.mode === 'self')
    .forEach((x) => {
      selfMin += Number(x.minutes || 0);
      sm[x.subject] = (sm[x.subject] || 0) + Number(x.minutes || 0);
    });
  data.academy
    .filter((x) => x.is_done && inRange(localDateKey(x.completed_at || x.due_date || x.created_at), start, end))
    .forEach((x) => {
      academyMin += Number(x.minutes || 0);
      sm[x.subject] = (sm[x.subject] || 0) + Number(x.minutes || 0);
    });
  data.bookLogs.filter((x) => inRange(x.log_date, start, end)).forEach((x) => (solved += Number(x.solved_count || 0)));
  const subjects = Object.entries(sm)
    .map(([subject, minutes]) => ({ subject, minutes }))
    .sort((a, b) => b.minutes - a.minutes);
  return {
    minutes: selfMin + academyMin,
    selfMin,
    academyMin,
    solved,
    subjects,
    maxSubject: subjects[0]?.minutes || 0,
  };
}
function reportRows(start, end) {
  const map = {};
  for (let d = new Date(start + 'T12:00:00'); localDateKey(d) <= end; d.setDate(d.getDate() + 1)) {
    const k = localDateKey(d);
    map[k] = { date: k, minutes: 0, solved: 0, goalTotal: 0, goalDone: 0, academyDone: 0 };
  }
  data.sessions.forEach((x) => {
    const k = localDateKey(x.started_at || x.created_at);
    if (map[k] && x.mode === 'self') map[k].minutes += Number(x.minutes || 0);
  });
  data.academy.forEach((x) => {
    const k = localDateKey(x.completed_at || x.due_date || x.created_at);
    if (map[k] && x.is_done) {
      map[k].minutes += Number(x.minutes || 0);
      map[k].academyDone++;
    }
  });
  data.bookLogs.forEach((x) => {
    if (map[x.log_date]) map[x.log_date].solved += Number(x.solved_count || 0);
  });
  data.goals.forEach((x) => {
    if (map[x.goal_date]) {
      map[x.goal_date].goalTotal++;
      if (x.is_done) map[x.goal_date].goalDone++;
    }
  });
  return Object.values(map).sort((a, b) => b.date.localeCompare(a.date));
}
function renderArchive() {
  setHead('기록관', '완주한 문제집과 누적 기록입니다.');
  const books = data.books.filter((b) => b.status === 'archived');
  html(
    `${userStrip()}${books.length ? `<div class="stack">${books.map((b) => `<section class="panel light history-card"><div class="row"><div><h3 style="margin:0">${esc(b.title)}</h3><div class="muted small">${esc(b.subject)} · ${b.solved_count || 0}문제 · 오답 ${b.wrong_count || 0}</div></div><span class="pill">${acc(b)}%</span></div><div class="muted" style="margin-top:10px">총 ${fmtShort(b.total_minutes || 0)} · 완료 ${b.archived_at ? localDateKey(b.archived_at) : ''}</div></section>`).join('')}</div>` : '<section class="panel light empty"><h2>아직 완주한 문제집이 없습니다.</h2></section>'}`,
  );
  bindLogout();
}
