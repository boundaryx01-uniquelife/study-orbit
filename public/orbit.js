const $ = (s) => document.querySelector(s);
const KEY = 'study-orbit-session-v068';
let cfg = null,
  session = readSession(),
  profile = null,
  screen = ['today','study','books','report','archive'].includes(new URLSearchParams(location.search).get('view')) ? new URLSearchParams(location.search).get('view') : 'today',
  timer = null,
  timerTick = null,
  reportMode = 'week';
let buildRecordCalendar, optionalErrors={};
let data = { goals: [], books: [], sessions: [], mistakes: [], academy: [], bookLogs: [] };
const subjects = ['국어', '영어', '수학', '과학', '사회', '기타'];
const localDateKey = (d) => {
  if(typeof d==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(d))return d;
  const x=d?new Date(d):new Date();
  return Number.isFinite(x.getTime())?new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Seoul',year:'numeric',month:'2-digit',day:'2-digit'}).format(x):'';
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
  refreshSeq = 0,
  dataRequestSeq = 0,
  authInvalidated = false;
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
// registerBook, addBookProgress, openBookLog, openTimerEnd, bookCard는 orbit-progress.js에 정의된다
// (bookCard·renderBooks·renderArchive는 orbit-archive.js가 한 번 더 감싼다). index.html에서 이 파일 뒤에 불러온다.
// main()은 /api/config 등 네트워크 응답을 기다린 뒤에야 화면을 그리므로, 첫 렌더 때는 두 파일이 이미 실행돼 있다.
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
    await restoreTimer();
    if (timer) screen = 'study';
    else if (openDashboard()) return;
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
  const trial = cfg?.isolatedTrial === true ? '<section class="panel" style="margin-bottom:12px"><div class="row"><span class="pill">격리 검증판 · 가상 계정</span><a href="/trial/">시험판 안내</a></div></section>' : '';
  $('#screen').innerHTML = trial + v;
}
function openDashboard(){
  if (new URLSearchParams(location.search).has('view') || cfg?.isolatedTrial || !navigator.onLine) return false;
  location.replace('/hub-preview/#home');return true;
}
function tabs(v) {
  const globalNav=$('.orbit-global-nav');if(globalNav)globalNav.hidden=!v;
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
function clearSession(explicitLogout = false) {
  const previous=session,latest=readSession();
  session=null;
  // An earlier request/refresh must never log out a newly signed-in account.
  if(latest?.access_token&&previous?.access_token&&(latest.access_token===previous.access_token||explicitLogout&&previous.user?.id&&latest.user?.id===previous.user.id))localStorage.removeItem(KEY);
}
function accountChanged(){
  const error=Error('로그인 계정이 변경되었습니다. 현재 계정의 화면으로 돌아갑니다.');
  if(!authInvalidated){
    authInvalidated=true;dataRequestSeq++;refreshSeq++;clearInterval(timerTick);timer=null;profile=null;
    data={goals:[],books:[],sessions:[],mistakes:[],academy:[],bookLogs:[]};
    $('#modal')?.close();tabs(false);setHead('계정 확인','현재 로그인 상태를 확인합니다.');
    html('<section class="panel light"><p role="status">현재 계정으로 다시 연결 중…</p></section>');
    location.reload();
  }
  return error;
}
function currentAccount(expected=session){
  const latest=readSession();
  if(authInvalidated||!expected?.access_token||!session?.access_token||!latest?.access_token)throw accountChanged();
  const owner=expected.user?.id,other=latest.user?.id;
  if(owner&&other&&owner!==other||expected.access_token!==latest.access_token&&(!owner||!other))throw accountChanged();
  // Same-account token rotation in another tab is legitimate. Use the
  // newest token rather than refreshing the spent token or writing it back.
  session=latest;
  return latest;
}
async function localJson(url) {
  const r = await fetch(url);
  const t = await r.text();
  if (!r.ok) throw Error(t || `HTTP ${r.status}`);
  return t ? JSON.parse(t) : null;
}
async function authJson(url) {
  await ensureFreshSession();
  const current=currentAccount();
  const r = await fetch(url, { headers:{Authorization:`Bearer ${current.access_token}`} });
  const t = await r.text();
  currentAccount(current);
  if (!r.ok) throw Error(r.status === 401 ? '로그인이 만료됐어요. 다시 로그인해 주세요.' : t || `HTTP ${r.status}`);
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
  const previous=currentAccount();
  if (!previous.refresh_token) return false;
  const expires = sessionExpiry();
  if (!force && expires && expires > Date.now() / 1000 + 60) return true;
  if (refreshPromise) return refreshPromise;
  refreshPromise = (async () => {
    const r = await fetch(`${cfg.supabaseUrl}/auth/v1/token?grant_type=refresh_token`, {
      method: 'POST',
      headers: hdr(false),
      body: JSON.stringify({ refresh_token: previous.refresh_token }),
    });
    const t = await r.text();
    const latest=currentAccount(previous);
    // Another tab may already have rotated this account's token. The
    // previous refresh response is now stale even if the HTTP call worked.
    if(latest.access_token!==previous.access_token)return true;
    if (!r.ok) throw Error('로그인 세션이 만료되었습니다. 다시 로그인해 주세요.');
    const next = JSON.parse(t);
    if (!next?.access_token || previous.user?.id&&next.user?.id&&next.user.id!==previous.user.id) throw Error('로그인 세션을 갱신할 수 없습니다.');
    saveSession({ ...previous, ...next });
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
  const before=currentAccount();
  const ok = await refreshSession(false);
  if (!ok) {
    if(authInvalidated)throw Error('로그인 계정이 변경되었습니다.');
    const latest=currentAccount(before);
    if(latest.access_token!==before.access_token)return true;
    clearSession();
    throw Error('로그인 세션이 만료되었습니다. 다시 로그인해 주세요.');
  }
  return true;
}
async function sb(path, opt = {}, retry = true) {
  const auth = opt.auth !== false;
  if (auth && !opt.skipRefresh) await ensureFreshSession();
  const expected=auth?currentAccount():null;
  const r = await fetch(cfg.supabaseUrl + path, {
    method: opt.method || 'GET',
    headers: { ...hdr(auth), ...(opt.headers || {}) },
    body: opt.body,
  });
  const t = await r.text();
  const latest=auth?currentAccount(expected):null;
  if (!r.ok) {
    if (r.status === 401 && auth && retry && (latest.access_token!==expected.access_token||await refreshSession(true)))
      return sb(path, { ...opt, skipRefresh: true }, false);
    let msg = t;
    try {
      const j = JSON.parse(t);
      msg = j.message || j.error_description || j.error || t;
    } catch {}
    throw Object.assign(Error(msg || `HTTP ${r.status}`),{status:r.status});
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
    if (!u?.id||session.user?.id&&session.user.id!==u.id) return false;
    const latest=currentAccount();
    saveSession({...latest,user:u});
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
  const expected=currentAccount(),run=++dataRequestSeq,errors={};
  buildRecordCalendar ||= (await import('./hub-preview/calendar-core.js')).buildCalendar;
  const paged=async(table,order,optional=false)=>{
    try{
      const all=[];let page;
      do{page=await sb('/rest/v1/'+table+'?select=*&user_id=eq.'+encodeURIComponent(expected.user.id)+'&order='+order+',id.asc&limit=500&offset='+all.length);if(!Array.isArray(page))throw Error('기록 형식 오류');all.push(...page)}while(page.length===500);
      return all;
    }catch(e){if(!optional)throw e;errors[table]=true;return []}
  };
  const [p,b,g,s,m,a,l]=await Promise.all([
    sb('/rest/v1/profiles?select=*&id=eq.'+encodeURIComponent(expected.user.id)),
    paged('books','created_at.desc'),paged('daily_goals','goal_date.desc'),paged('study_sessions','created_at.desc'),
    paged('memorable_mistakes','created_at.desc'),
    paged('academy_tasks','created_at.desc',true),paged('book_progress_logs','created_at.desc',true)
  ]);
  currentAccount(expected);
  if(run!==dataRequestSeq)return false;
  profile=p?.[0]||profile;optionalErrors=errors;
  data={books:b||[],goals:g||[],sessions:s||[],mistakes:m||[],academy:a||[],bookLogs:l||[]};
  return true;
}
function orbitRecordDays(start,end){
  return buildRecordCalendar({start,end,sessions:data.sessions,academy:data.academy,bookLogs:data.bookLogs,books:data.books,goals:data.goals});
}
function orbitRecordTotals(days){
 const sm={};let selfMin=0,academyMin=0;
 const subjects=[];
 for(const d of Object.values(days))for(const a of d.actual){
  if(!Number.isFinite(a.minutes)||a.durationKind!=='manual')continue;
  if(a.mode==='academy'||a.source==='academy')academyMin+=a.minutes;else selfMin+=a.minutes;
  sm[a.subject]=(sm[a.subject]||0)+a.minutes;
 }
 subjects.push(...Object.entries(sm).map(([subject,minutes])=>({subject,minutes})).sort((a,b)=>b.minutes-a.minutes));
 return {minutes:selfMin+academyMin,selfMin,academyMin,solved:Object.values(days).reduce((n,d)=>n+d.bookSolved+d.sessionSolved,0),subjects,maxSubject:subjects[0]?.minutes||0};
}
// Timer transitions are serialized across tabs before touching the shared
// storage record. The lock never spans a network request; a durable pending
// completion payload is recorded first and may safely be retried in any tab.
const TIMER_LOCK = 'study-orbit-timer-transition-v1';
function withTimerLock(fn) {
  const run = () => { currentAccount(); return fn(); };
  return navigator.locks?.request ? navigator.locks.request(TIMER_LOCK, run) : Promise.resolve().then(run);
}
function timerStorageKey(){return TIMER_KEY+':'+session.user.id;}
function parseStoredTimer(raw){
  if(!raw)return null;
  let t;
  try{t=JSON.parse(raw)}catch{throw Error('보관된 타이머 형식을 확인할 수 없습니다. 새로고침 후 확인해 주세요.')}
  if(!t||!t.startedAt||!Number.isFinite(t.accumulatedMs)||(!t.paused&&!Number.isFinite(t.runningSince)))throw Error('보관된 타이머 형식을 확인할 수 없습니다.');
  return t;
}
function ownTimer(t){return !!t&&t.uid===session?.user?.id;}
function legacyOwnTimer(){
  // Only migrate legacy storage with a known matching owner. Never infer
  // ownership from the newly signed-in account or destroy somebody else's.
  const raw=localStorage.getItem(TIMER_KEY);
  if(!raw)return null;
  let t;try{t=JSON.parse(raw)}catch{return null}
  return ownTimer(t)?parseStoredTimer(raw):null;
}
function readStoredTimer(){
  return parseStoredTimer(localStorage.getItem(timerStorageKey()))||legacyOwnTimer();
}
function adoptTimer(t){
  timer=ownTimer(t)?t:null;
  if(!timer)clearInterval(timerTick);
  return timer;
}
function persistTimer(t){
  const scoped=timerStorageKey();
  if(t){t={...t,uid:session.user.id};localStorage.setItem(scoped,JSON.stringify(t));}
  else localStorage.removeItem(scoped);
  if(legacyOwnTimer())localStorage.removeItem(TIMER_KEY);
  return adoptTimer(t);
}
async function restoreTimer() {
  try{return await withTimerLock(()=>{
    const t=readStoredTimer();
    if(!ownTimer(t))return adoptTimer(null);
    // Legacy timers acquire one shared stable ID under the transition lock.
    if(!t.requestId||!localStorage.getItem(timerStorageKey()))return persistTimer({...t,requestId:t.requestId||crypto.randomUUID(),revision:t.revision||0});
    return adoptTimer(t);
  })}catch(e){console.warn('timer restore failed',e);return adoptTimer(null)}
}
function timerConflict(){return Error('다른 창에서 타이머가 변경됐습니다. 현재 기록을 확인해 주세요.');}
async function transitionTimer(expected,change){
  return withTimerLock(()=>{
    const stored=readStoredTimer(),current=ownTimer(stored)?stored:null;
    adoptTimer(current);
    if(expected===null){
      if(stored)throw Error(current?'이미 다른 창에서 타이머를 시작했습니다.':'보관된 타이머 계정을 확인해 주세요.');
    }else if(!current||current.requestId!==expected.requestId){
      throw timerConflict();
    }
    return persistTimer(change(current));
  });
}
function syncTimerDisplay(){
  if(screen==='study'&&profile&&session?.user?.id&&!authInvalidated)renderStudy();
}
function reportTimerError(e){toast(e?.message||String(e));syncTimerDisplay();}
async function timerSnapshot(){
  return withTimerLock(()=>{
    const stored=readStoredTimer();
    const current=ownTimer(stored)?stored:null;
    adoptTimer(current);
    // The initiating UI might be stale; never open an unrelated timer.
    return current;
  });
}
async function prepareTimerCompletion(expected,makePayload){
  return transitionTimer(expected,current=>{
    if(current.pending)return current; // Follow the same immutable request.
    if((current.revision||0)!==(expected.revision||0))throw timerConflict();
    return {...current,paused:true,pending:makePayload(),revision:(current.revision||0)+1};
  });
}
// Submission serialization is separate from the short transition lock.
// A waiting tab never blocks on an unresponsive network call. In a browser
// without Web Locks, immutable retries still use the same ID but we cannot
// safely release a rejected record based on an absence check.
async function submitTimerCompletion(prepared,send){
  const run=async canRelease=>{
    const current=await timerSnapshot();
    if(!current||current.requestId!==prepared.requestId||!current.pending||current.revision!==prepared.revision)throw timerConflict();
    try{await send(current.pending)}
    catch(error){if(canRelease&&await releaseRejectedTimerCompletion(current,error))return {rejected:true};throw error}
    await acknowledgeTimerCompletion(current.requestId);
    return {saved:true,subject:current.subject};
  };
  if(navigator.locks?.request)return navigator.locks.request(TIMER_LOCK+':submit:'+session.user.id+':'+prepared.requestId,{ifAvailable:true},lock=>{
    if(!lock)throw Error('다른 창에서 저장을 확인 중입니다. 잠시 후 같은 요청을 다시 확인해 주세요.');
    return run(true);
  });
  return run(false);
}
async function releaseRejectedTimerCompletion(prepared,error){
  if(![400,403,404,409,422].includes(error?.status))return false;
  const pending=prepared.pending;
  const path=pending.kind==='book'?'/rest/v1/book_progress_logs?request_id=eq.'+encodeURIComponent(prepared.requestId):'/rest/v1/study_sessions?id=eq.'+encodeURIComponent(prepared.requestId);
  let rows;
  try{rows=await sb(path)}catch{return false}
  // Only a definitive rejection AND confirmed absent row permits changes.
  if(!Array.isArray(rows)||rows.length)return false;
  return withTimerLock(()=>{
    const stored=readStoredTimer();
    if(!ownTimer(stored)||stored.requestId!==prepared.requestId||!stored.pending)return false;
    // Keep elapsed study intact, paused, so it can be corrected and saved.
    const {pending:discard,...rest}=stored;
    persistTimer({...rest,accumulatedMs:pending.ms,paused:true,revision:(stored.revision||0)+1});
    return true;
  });
}
async function acknowledgeTimerCompletion(requestId){
  return withTimerLock(()=>{
    const stored=readStoredTimer();
    if(ownTimer(stored)&&stored.requestId===requestId)return persistTimer(null);
    return adoptTimer(stored);
  });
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
    before = JSON.stringify([data,optionalErrors]);
  try {
    if(!await loadData()||seq !== refreshSeq || view !== viewSeq) return;
    if (JSON.stringify([data,optionalErrors]) !== before) render();
  } catch (e) {
    console.warn('background refresh failed', e);
    if (seq === refreshSeq) toast('최신 데이터를 불러오지 못해 저장된 화면을 보여 드립니다.');
  }
}
function sideApps() {
  return `<nav class="side-apps" aria-label="함께 쓰는 공간"><a href="/voca/"><img src="/img/tabs/battle.webp" alt="" width="32" height="32"><span>Voca Battle</span></a><a href="/bookleader/"><img src="/img/tabs/books.webp" alt="" width="32" height="32"><span>북리더 리그</span></a><a href="/master/"><img src="/master/assets/logo.webp" alt="" width="32" height="32"><span>ORBIT MASTER</span></a></nav>`;
}
function bindTabs() {
  document.querySelectorAll('.tabbar button').forEach(
    (btn) =>
      (btn.onclick = () => {
        screen = btn.dataset.screen;
        history.replaceState(null,'','/?view='+screen);
        render();
        refreshData();
      }),
  );
}
function render() {
  tabs(true);
  document.querySelectorAll('.tabbar button').forEach((b) => { const active=b.dataset.screen===screen; b.classList.toggle('active',active); if(active)b.setAttribute('aria-current','page');else b.removeAttribute('aria-current'); });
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
      clearSession(true);
      dataRequestSeq++;refreshSeq++;profile=null;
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
        await restoreTimer();
        if(!timer&&openDashboard())return;
        await loadData();
        screen = timer ? 'study' : screen;
        render();
      },
      { busy: '확인 중…', fail: '인증 실패' },
    );
  };
  apply();
}
function calendarHubCard() {
  return `<section class="panel light" style="margin-top:12px"><div class="section-title"><div><h2>학습 달력</h2><p class="muted">월간·주간 · 학원 예정과 실제 학습 기록</p></div></div><a class="primary wide" href="/hub-preview/#calendar">학습 달력 열기</a><a class="secondary wide" style="margin-top:8px" href="/hub-preview/#schedule">학원 일정 입력</a></section>`;
}
function rewardHubCard() {
  return `<section class="panel light" style="margin-top:12px"><div class="section-title"><div><h2>🎁 통합 보상함</h2><p class="muted">VOCA 승리 · MASTER 만점 자율시간 · 북리더 쿠폰</p></div></div><p class="today-line" id="rewardHubSummary" role="status" aria-live="polite">보상 잔액 확인 중…</p><a class="primary wide" href="/hub-preview/#reward">보상 확인하고 사용하기</a></section>`;
}
// Read-only, non-blocking summary. Do not let this optional dashboard request
// initiate an auth refresh or replace another account's session.
let rewardSummarySeq=0;
async function loadRewardHubSummary(){
  const slot=$('#rewardHubSummary'),owner=session?.user?.id,token=session?.access_token;
  if(!slot||!owner||!token||!cfg?.supabaseUrl)return;
  const run=++rewardSummarySeq;
  const current=()=>{const latest=readSession();return run===rewardSummarySeq&&slot.isConnected&&$('#rewardHubSummary')===slot&&session?.user?.id===owner&&latest?.user?.id===owner&&latest?.access_token===token};
  if(!current()){slot.textContent='다시 로그인하거나 새로고침하여 보상을 확인하세요.';return}
  slot.textContent='보상 잔액 확인 중…';
  const headers={apikey:cfg.supabaseAnonKey,Authorization:'Bearer '+token,'Content-Type':'application/json'};
  const fetchOwn=async(path,body)=>{const resp=await fetch(cfg.supabaseUrl+path,{cache:'no-store',headers,method:body===undefined?'GET':'POST',...(body===undefined?{}:{body:JSON.stringify(body)})});if(!resp.ok)throw Error('보상 조회 실패');return resp.json()};
  const countCoupons=async()=>{let n=0,page,offset=0;do{page=await fetchOwn('/rest/v1/bookleader_coupons?select=id,status&user_id=eq.'+encodeURIComponent(owner)+'&status=neq.used&order=id.asc&limit=500&offset='+offset);if(!Array.isArray(page))throw Error('쿠폰 조회 실패');n+=page.filter(c=>['issued','requested','approved'].includes(c.status)).length;offset+=page.length;if(!current())throw Error('계정 변경')}while(page.length===500);return n};
  const results=await Promise.allSettled([fetchOwn('/rest/v1/rpc/orbit_reward_status',{}),countCoupons()]);
  if(!current()){
    if(run===rewardSummarySeq&&slot.isConnected&&$('#rewardHubSummary')===slot)slot.textContent='계정이나 로그인 상태가 변경됐습니다. 새로고침해 주세요.';
    return;
  }
  const w=results[0].status==='fulfilled'?results[0].value:null;
  const receiver=Array.isArray(w?.characters)?w.characters.find(c=>c.id===w.recipient_id):null;
  const balance=Number(receiver?.balance),pending=Number(w?.pending_minutes);
  const time=w&&Array.isArray(w.characters)?receiver&&Number.isSafeInteger(balance)&&balance>=0?`학습자 자율시간 ${balance}분${Number.isSafeInteger(pending)&&pending>0?` · 대기 ${pending}분`:''}`:`학습자 미지정${Number.isSafeInteger(pending)&&pending>0?` · 대기 ${pending}분`:''}`:'자율시간 조회 실패';
  const coupons=results[1].status==='fulfilled'?`보유 쿠폰 ${results[1].value}장`:'쿠폰 조회 실패';
  slot.textContent=time+' | '+coupons;
}
addEventListener('storage',e=>{if(e.key===KEY||e.key===null){
 const latest=readSession();
 if(session?.access_token){
  try{currentAccount()}catch{return}
  if(latest?.access_token===session.access_token&&$('#rewardHubSummary'))void loadRewardHubSummary();
 }else if(latest?.access_token){location.reload();}
}});
addEventListener('storage',e=>{if(e.key===TIMER_KEY||e.key===TIMER_KEY+':'+session?.user?.id||e.key===null){
 if(!session?.user?.id||authInvalidated)return;
 try{currentAccount();adoptTimer(readStoredTimer());syncTimerDisplay()}catch(e){reportTimerError(e)}
}});
addEventListener('pageshow',e=>{if(e.persisted&&session?.access_token){try{currentAccount();adoptTimer(readStoredTimer());syncTimerDisplay()}catch{return}}});
addEventListener('pageshow',e=>{if(e.persisted&&$('#rewardHubSummary'))void loadRewardHubSummary()});
function renderToday() {
  setHead('오늘의 궤도', '목표를 보고, 체크하고, 공부로 이어갑니다.');
  const goals = data.goals.filter((g) => g.goal_date === today());
  const {selfMin,academyMin}=orbitRecordTotals(orbitRecordDays(today(),today()));
  html(
    `${userStrip()}<div class="desktop-two"><section class="panel"><div class="section-title"><div><h2>오늘의 목표</h2><div class="muted">${goals.filter((g) => g.is_done).length}/${goals.length} 완료</div></div><button id="addGoal" class="secondary">+ 추가</button></div><div class="stack">${goals.length ? goals.map(goalCard).join('') : '<div class="muted">아직 오늘 목표가 없습니다.</div>'}</div></section><section class="panel"><p class="today-line"><b>오늘 ${(optionalErrors.academy_tasks||optionalErrors.book_progress_logs?'조회 불가':fmtShort(selfMin + academyMin))}</b><span class="muted"> · 개인공부 ${(optionalErrors.book_progress_logs?'일부 조회 불가':fmtShort(selfMin))} · 학원숙제 ${optionalErrors.academy_tasks?'조회 불가':fmtShort(academyMin)}</span></p><button id="goStudy" class="primary wide" style="margin-top:14px">학습 궤도 진입</button></section></div>${timer ? '' : rewardHubCard() + sideApps()}`,
  );
  bindLogout();
  void loadRewardHubSummary();
  $('#addGoal').onclick = () => openGoal();
  $('#goStudy').onclick = () => {
    screen = 'study';
    render();
  };
  document
    .querySelectorAll('[data-goal-toggle]')
    .forEach((b) => (b.onclick = () => act(() => toggleGoal(b.dataset.goalToggle))));
  document
    .querySelectorAll('[data-goal-edit]')
    .forEach((b) => (b.onclick = () => openGoal(data.goals.find((x) => x.id === b.dataset.goalEdit))));
  document
    .querySelectorAll('[data-goal-delete]')
    .forEach((b) => (b.onclick = () => act(() => deleteGoal(b.dataset.goalDelete))));
}
function goalCard(g) {
  return `<div class="goal-card ${g.is_done ? 'done' : ''}"><button type="button" class="goal-check" data-goal-toggle="${g.id}" aria-label="${g.is_done ? '완료 취소' : '완료 표시'}" aria-pressed="${g.is_done ? 'true' : 'false'}">${g.is_done ? '✓' : ''}</button><div><strong>${esc(g.title)}</strong><div class="muted small">${esc(g.subject)}${g.target_amount ? ' · ' + esc(g.target_amount) : ''}</div></div><div class="task-actions"><button class="ghost small" data-goal-edit="${g.id}">수정</button><button class="ghost small" data-goal-delete="${g.id}">삭제</button></div></div>`;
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
async function saveNewRecord(table,body){
  await sb('/rest/v1/'+table,{method:'POST',headers:{Prefer:'resolution=ignore-duplicates,return=minimal'},body:JSON.stringify(body)});
  const rows=await sb('/rest/v1/'+table+'?id=eq.'+encodeURIComponent(body.id));
  const row=rows?.[0];
  if(!row)throw Error('저장 결과를 확인하지 못했습니다. 같은 요청을 다시 확인해 주세요.');
  if(Object.keys(body).some(k=>row[k]!==body[k]))throw Error('이 요청의 다른 내용이 이미 저장됐습니다. 창을 닫고 저장 목록에서 확인·수정해 주세요.');
}
function openGoal(g) {
  const requestId=crypto.randomUUID(),goalDate=today();
  const m = $('#modal');
  m.innerHTML = `<form class="modal-body" id="goalForm"><h3>${g ? '오늘 목표 수정' : '오늘 목표 추가'}</h3><div class="field"><label class="label" for="gs">과목</label><select id="gs">${subjectOptions(g?.subject)}</select></div><div class="field"><label class="label" for="gt">내용</label><input id="gt" required placeholder="예: 수학 4단원 문제 풀기" value="${esc(g?.title || '')}"></div><div class="field"><label class="label" for="ga">목표량 (선택)</label><input id="ga" placeholder="예: 30문제" value="${esc(g?.target_amount || '')}"></div><div class="modal-actions"><button type="button" class="secondary" onclick="this.closest('dialog').close()">취소</button><button class="primary">저장</button></div></form>`;
  m.showModal();
  $('#goalForm').onsubmit = (e) => {
    e.preventDefault();
    saveForm(e.currentTarget, async () => {
      if (g) {
        await sb(`/rest/v1/daily_goals?id=eq.${g.id}`, {
          method: 'PATCH',
          headers: { Prefer: 'return=minimal' },
          body: JSON.stringify({
            subject: $('#gs').value,
            title: $('#gt').value.trim(),
            target_amount: $('#ga').value.trim(),
            updated_at: new Date().toISOString(),
          }),
        });
      } else {
        await saveNewRecord('daily_goals',{
          id:requestId,user_id:session.user.id,goal_date:goalDate,
          subject:$('#gs').value,title:$('#gt').value.trim(),target_amount:$('#ga').value.trim(),is_done:false
        });
      }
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
  $('#addTask').onclick = () => openAcademyTask();
  document.querySelectorAll('[data-task-done]').forEach((b) => (b.onclick = () => completeTask(b.dataset.taskDone)));
  document
    .querySelectorAll('[data-task-undo]')
    .forEach((b) => (b.onclick = () => act(() => undoTask(b.dataset.taskUndo))));
  document
    .querySelectorAll('[data-task-edit]')
    .forEach((b) => (b.onclick = () => openAcademyTask(data.academy.find((x) => x.id === b.dataset.taskEdit))));
  document
    .querySelectorAll('[data-task-delete]')
    .forEach((b) => (b.onclick = () => act(() => deleteTask(b.dataset.taskDelete))));
}
function timerMarkup() {
  return `<div class="timer-box"><div class="pill">${esc(timer.subject)}${timer.title ? ' · ' + esc(timer.title) : ''}</div><div class="timer-clock" id="timerClock">${clock(timerElapsed())}</div><div class="timer-status">${timer.pending ? '종료 저장 확인 필요' : timer.paused ? '일시정지' : '집중 중'}${timer.bookId ? ' · ' + esc(bookById(timer.bookId)?.title || '문제집') : ''}</div><div class="timer-actions"><button id="pauseTimer" class="secondary" ${timer.pending?'disabled':''}>${timer.paused ? '계속' : '일시정지'}</button><button id="endTimer" class="primary">${timer.pending?'저장 다시 확인':'종료·기록'}</button></div><button id="cancelTimer" type="button" class="ghost" ${timer.pending?'disabled':''}>기록 없이 취소</button></div>`;
}
function timerElapsed() {
  if (!timer) return 0;
  return timer.pending?.ms ?? (timer.accumulatedMs + (timer.paused ? 0 : Math.max(0,Date.now() - timer.runningSince)));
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
  // Capture the timer identity and explicit pause/resume intent at render.
  // A stale click may not operate on the next timer.
  const expected=timer, resume=!!timer.paused;
  $('#pauseTimer').onclick = async () => {
    try{
      await transitionTimer(expected,current=>{
        if(current.pending)throw Error('종료 저장 여부부터 확인해 주세요.');
        if(!!current.paused!==resume)return current; // Same action already applied.
        if(resume)return {...current,paused:false,runningSince:Date.now(),revision:(current.revision||0)+1};
        return {...current,accumulatedMs:current.accumulatedMs+Math.max(0,Date.now()-current.runningSince),paused:true,revision:(current.revision||0)+1};
      });syncTimerDisplay();
    }catch(e){reportTimerError(e)}
  };
  $('#endTimer').onclick = () => openTimerEnd(expected);
  $('#cancelTimer').onclick = async () => {
    if (!confirm('측정을 취소할까요? 지금까지의 시간은 기록되지 않습니다.'))return;
    try{
      await transitionTimer(expected,current=>{if(current.pending)throw Error('종료 저장 여부부터 확인해 주세요.');return null});
      syncTimerDisplay();
    }catch(e){reportTimerError(e)}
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
    const next={startedAt:new Date().toISOString(),subject:$('#ts').value,title:$('#tt').value.trim(),bookId:$('#tb').value||null,accumulatedMs:0,runningSince:Date.now(),paused:false,requestId:crypto.randomUUID(),revision:0};
    saveForm(e.currentTarget,async()=>{
      await transitionTimer(null,()=>next);
      rememberSubject(next.subject);m.close();renderStudy();
    });
  };
}
function taskCard(t) {
  return `<div class="task-card ${t.is_done ? 'done' : ''}"><div><strong>${esc(t.title)}</strong><div class="muted small">${esc(t.subject)}${t.due_date ? ' · ' + esc(t.due_date) : ''}${Number(t.minutes || 0) ? ' · ' + fmtShort(t.minutes) : ''}</div>${t.memo ? `<div class="small" style="margin-top:5px">${esc(t.memo)}</div>` : ''}</div><div class="task-actions">${t.is_done ? `<button class="ghost small" data-task-undo="${t.id}">되돌리기</button>` : `<button class="primary small" data-task-done="${t.id}">완료</button>`}<button class="ghost small" data-task-edit="${t.id}">수정</button><button class="ghost small" data-task-delete="${t.id}">삭제</button></div></div>`;
}
function openAcademyTask(t) {
  const requestId=crypto.randomUUID();
  const m = $('#modal');
  m.innerHTML = `<form class="modal-body" id="taskForm"><h3>${t ? '학원 숙제 수정' : '학원 숙제 추가'}</h3><div class="field"><label class="label" for="as">과목</label><select id="as">${subjectOptions(t?.subject)}</select></div><div class="field"><label class="label" for="at">숙제 내용</label><input id="at" required placeholder="예: 학원 교재 72~76쪽" value="${esc(t?.title || '')}"></div><div class="grid2"><div class="field"><label class="label" for="ad">기한 (선택)</label><input id="ad" type="date" value="${t ? esc(t.due_date || '') : today()}"></div><div class="field"><label class="label" for="am">예상/소요시간(분) (선택)</label><input id="am" type="number" inputmode="numeric" min="0" value="${Number(t?.minutes || 0)}"></div></div><div class="field"><label class="label" for="an">메모 (선택)</label><input id="an" value="${esc(t?.memo || '')}"></div><div class="modal-actions"><button type="button" class="secondary" onclick="this.closest('dialog').close()">취소</button><button class="primary">저장</button></div></form>`;
  m.showModal();
  $('#taskForm').onsubmit = (e) => {
    e.preventDefault();
    saveForm(e.currentTarget, async () => {
      const fields = {
        subject: $('#as').value,
        title: $('#at').value.trim(),
        due_date: $('#ad').value || null,
        minutes: Number($('#am').value || 0),
        memo: $('#an').value.trim(),
      };
      if (t) {
        await sb(`/rest/v1/academy_tasks?id=eq.${t.id}`, {
          method: 'PATCH',
          headers: { Prefer: 'return=minimal' },
          body: JSON.stringify({ ...fields, updated_at: new Date().toISOString() }),
        });
      } else {
        await saveNewRecord('academy_tasks',{id:requestId,user_id:session.user.id,...fields,is_done:false});
      }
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
function openBookSearch() {
  const m = $('#modal');
  m.innerHTML = `<form class="modal-body" id="bookSearchForm"><h3>문제집 검색</h3><div class="field"><label class="label" for="bq">문제집 제목</label><input id="bq" type="search" autocomplete="off" required placeholder="예: 쎈 중등수학"></div><button id="bs" class="primary wide">검색</button><div id="br" class="stack" style="margin-top:12px" aria-live="polite"></div><button type="button" class="secondary wide" style="margin-top:10px" onclick="this.closest('dialog').close()">닫기</button></form>`;
  m.showModal();
  $('#bookSearchForm').onsubmit = (e) => {
    e.preventDefault();
    saveForm(
      e.currentTarget,
      async () => {
        const r = await authJson('/api/book-search?q=' + encodeURIComponent($('#bq').value.trim())),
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
  setHead('리포트','ORBIT 기록만 표시합니다. 통합 리포트는 상단 리포트에서 확인하세요.');
  const range = reportRange(reportMode),
    rows = reportRows(range.start, range.end),
    summary = reportSummary(range.start, range.end);
  html(
    `${userStrip()}<section class="panel light"><div class="report-switch"><button class="secondary ${reportMode === 'day' ? 'active' : ''}" data-report="day">오늘</button><button class="secondary ${reportMode === 'week' ? 'active' : ''}" data-report="week">최근 7일</button><button class="secondary ${reportMode === 'month' ? 'active' : ''}" data-report="month">이번 달</button></div><div class="statgrid"><div class="stat"><b>${(optionalErrors.academy_tasks||optionalErrors.book_progress_logs?'조회 불가':fmtShort(summary.minutes))}</b><small>총 학습</small></div><div class="stat"><b>${optionalErrors.book_progress_logs?'일부 조회 불가':summary.selfMin}</b><small>개인공부 분</small></div><div class="stat"><b>${optionalErrors.academy_tasks?'조회 불가':summary.academyMin}</b><small>학원숙제 분</small></div><div class="stat"><b>${optionalErrors.book_progress_logs?'조회 불가':summary.solved}</b><small>문제 풀이</small></div></div><div class="subject-bars">${summary.subjects.map((s) => `<div class="subject-bar"><span>${esc(s.subject)}</span><div class="subject-track"><span style="width:${summary.maxSubject ? Math.round((s.minutes / summary.maxSubject) * 100) : 0}%"></span></div><b>${s.minutes}m</b></div>`).join('')}</div></section><section class="panel light"><div class="section-title"><h2>${range.label} 기록</h2><span class="pill">${rows.length}일</span></div>${rows.length ? rows.map((r) => `<div class="daily-row"><b>${r.date.slice(5)}</b><div><div>${optionalErrors.academy_tasks||optionalErrors.book_progress_logs?'시간 조회 불가':fmtShort(r.minutes)} · ${optionalErrors.book_progress_logs?'문제 조회 불가':r.solved+'문제'}</div><div class="muted small">목표 ${r.goalDone}/${r.goalTotal} · 학원숙제 ${optionalErrors.academy_tasks?'조회 불가':r.academyDone+'개'}</div></div><strong>${optionalErrors.academy_tasks||optionalErrors.book_progress_logs?'—':r.minutes+'m'}</strong></div>`).join('') : '<div class="empty muted">기록이 없습니다.</div>'}</section>`,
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
 const end=today();
 if(mode==='day')return {start:end,end,label:'오늘'};
 if(mode==='week'){const d=new Date(end+'T12:00:00Z');d.setUTCDate(d.getUTCDate()-6);return {start:d.toISOString().slice(0,10),end,label:'최근 7일'}}
 return {start:end.slice(0,7)+'-01',end,label:Number(end.slice(5,7))+'월'};
}
function inRange(k, s, e) {
  return k >= s && k <= e;
}
function reportSummary(start,end){return orbitRecordTotals(orbitRecordDays(start,end))}
function reportRows(start,end){
 return Object.values(orbitRecordDays(start,end)).map(d=>({date:d.date,minutes:d.manualMinutes,solved:d.bookSolved+d.sessionSolved,goalTotal:d.goals.length,goalDone:d.goals.filter(g=>g.done).length,academyDone:d.academyDone}));
}
function renderArchive() {
  setHead('기록관', '완주한 문제집과 누적 기록입니다.');
  const books = data.books.filter((b) => b.status === 'archived');
  html(
    `${userStrip()}${books.length ? `<div class="stack">${books.map((b) => `<section class="panel light history-card"><div class="row"><div><h3 style="margin:0">${esc(b.title)}</h3><div class="muted small">${esc(b.subject)} · ${b.solved_count || 0}문제 · 오답 ${b.wrong_count || 0}</div></div><span class="pill">${acc(b)}%</span></div><div class="muted" style="margin-top:10px">총 ${fmtShort(b.total_minutes || 0)} · 완료 ${b.archived_at ? localDateKey(b.archived_at) : ''}</div></section>`).join('')}</div>` : '<section class="panel light empty"><h2>아직 완주한 문제집이 없습니다.</h2></section>'}`,
  );
  bindLogout();
}
