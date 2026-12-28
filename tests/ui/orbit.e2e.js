// ORBIT 화면 흐름 테스트 (npm run test:ui). 가짜 Supabase를 쓰므로 운영 DB에 닿지 않는다.
import { test, before, after, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { startHarness, todayKST, TEST_USER } from './harness.js';

const BOOK_ID = '20000000-0000-4000-8000-000000000001';
const DONE_BOOK_ID = '20000000-0000-4000-8000-000000000002';
const T = 10000; // 화면 대기 시간(ms)

function seed() {
  const created = new Date(Date.now() - 60000).toISOString();
  return {
    profiles: [{ id: TEST_USER.id, display_name: '테스트 학생', grade: '중2', target_school_type: '나의 학습 기록', created_at: created }],
    daily_goals: [{ id: '30000000-0000-4000-8000-000000000001', user_id: TEST_USER.id, goal_date: todayKST(), subject: '수학', title: '기존 목표', target_amount: '', is_done: false, created_at: created }],
    books: [
      { id: BOOK_ID, user_id: TEST_USER.id, title: '테스트 수학 문제집', publisher: '오르빗', subject: '수학', total_pages: 200, completed_pages: 20, total_problems: 100, solved_count: 10, wrong_count: 2, total_minutes: 30, status: 'active', created_at: created },
      { id: DONE_BOOK_ID, user_id: TEST_USER.id, title: '끝낸 과학 문제집', publisher: '오르빗', subject: '과학', total_pages: 100, completed_pages: 100, total_problems: 50, solved_count: 50, wrong_count: 5, total_minutes: 120, status: 'archived', archived_at: created, created_at: created },
    ],
    study_sessions: [{ id: '40000000-0000-4000-8000-000000000001', user_id: TEST_USER.id, subject: '수학', mode: 'self', started_at: created, ended_at: created, minutes: 45, solved_count: 0, wrong_count: 0, created_at: created }],
    memorable_mistakes: [{ id: '50000000-0000-4000-8000-000000000001', user_id: TEST_USER.id, book_id: DONE_BOOK_ID, problem_label: 'p.12 3번', reason: '[오답] 조건을 반대로 읽음', memo: '', review_status: 'needs_review', created_at: created }],
    academy_tasks: [],
    book_progress_logs: [],
  };
}

let h, view;
before(async () => { h = await startHarness(); });
after(async () => { await h?.close(); });
beforeEach(async () => { await h.reset(seed()); });
afterEach(async () => {
  if (!view) return;
  const { context, errors } = view;
  view = null;
  await context.close();
  assert.deepEqual(errors, [], '페이지 스크립트 오류가 없어야 합니다');
});

async function open(pathname, opts) {
  view = await h.open(pathname, opts);
  return view.page;
}
async function tab(page, name) {
  await page.locator(`.tabbar button[data-screen="${name}"]`).click();
}

test('로그인 전에는 로그인 화면이 나오고, 로그인하면 Today로 간다', async () => {
  const page = await open('/?view=today', { loggedIn: false });
  await page.locator('#authForm').waitFor({ timeout: T });
  assert.equal(await page.locator('#screenTitle').textContent(), 'ORBIT 로그인');
  assert.equal(await page.locator('.tabbar').isVisible(), false, '로그인 전에는 탭을 숨긴다');
  await page.fill('#email', 'student@example.test');
  await page.fill('#password', 'secret123');
  await page.click('#authSubmit');
  await page.locator('#screenTitle', { hasText: '오늘의 궤도' }).waitFor({ timeout: T });
});

test('Today 화면이 목표·오늘 공부시간과 함께 렌더된다', async () => {
  const page = await open('/?view=today');
  await page.locator('#screenTitle', { hasText: '오늘의 궤도' }).waitFor({ timeout: T });
  assert.match(await page.locator('#screen').textContent(), /테스트 학생/);
  assert.match(await page.locator('.goal-card').first().textContent(), /기존 목표/);
  assert.match(await page.locator('.desktop-two .today-line').textContent(), /오늘 45m/);
  assert.equal(await page.locator('.tabbar').isVisible(), true);
});

test('목표를 추가하면 화면과 DB에 한 번만 생긴다', async () => {
  const page = await open('/?view=today');
  await page.locator('#addGoal').click({ timeout: T });
  await page.selectOption('#gs', '영어');
  await page.fill('#gt', '영단어 50개');
  await page.fill('#ga', '50개');
  await page.locator('#goalForm button.primary').click();
  await page.locator('.goal-card', { hasText: '영단어 50개' }).waitFor({ timeout: T });
  const goals = (await h.db()).daily_goals.filter(g => g.title === '영단어 50개');
  assert.equal(goals.length, 1);
  assert.equal(goals[0].subject, '영어');
  assert.equal(goals[0].goal_date, todayKST());
});

async function runTimer(page, { book } = {}) {
  await tab(page, 'study');
  await page.locator('#startTimer').click({ timeout: T });
  await page.selectOption('#ts', '과학');
  if (book) await page.selectOption('#tb', book);
  await page.locator('#timerStartForm button.primary').click();
  await page.locator('#timerClock').waitFor({ timeout: T });
  const stored = await page.evaluate(() => JSON.parse(localStorage.getItem('study-orbit-timer:'+JSON.parse(localStorage.getItem('study-orbit-session-v068')).user.id)));
  assert.ok(stored?.requestId, '타이머 시작 때 요청 ID를 저장한다');
  await page.locator('#endTimer').click();
  await page.locator('#timerEndForm').waitFor({ timeout: T });
  return stored.requestId;
}

test('타이머 시작→종료 저장: 두 번 눌러도, 응답이 끊겨 다시 눌러도 기록은 하나', async () => {
  const page = await open('/?view=today');
  await page.locator('#screenTitle', { hasText: '오늘의 궤도' }).waitFor({ timeout: T });
  const requestId = await runTimer(page);
  // 문제집을 연결하지 않으면 풀이·페이지 입력 없이 메모만 받는다(20초 기록 원칙).
  assert.equal(await page.locator('#tes').count(), 0);
  assert.equal(await page.locator('#tem').count(),0,'저장되지 않는 메모 입력을 보여주지 않는다');
  // 첫 저장은 서버에 들어갔지만 응답이 실패한 것으로 만든다.
  await h.failNext('POST', '/rest/v1/study_sessions');
  await page.locator('#timerEndForm button.primary').dblclick();
  await page.locator('#timerEndForm .form-msg.error').waitFor({ timeout: T });
  assert.equal(await page.locator('#timerEndForm').isVisible(),true,'실패해도 동일한 요청을 다시 확인할 수 있다');
  await page.locator('#timerEndForm button.primary').click();
  await page.locator('#startTimer').waitFor({ timeout: T });

  const sessions = (await h.db()).study_sessions.filter(s => s.id === requestId);
  assert.equal(sessions.length, 1, '같은 요청 ID로는 한 번만 저장된다');
  assert.equal(sessions[0].subject, '과학');
  assert.equal(sessions[0].minutes, 1);
  assert.equal((await h.db()).study_sessions.length, 2, '기존 1건 + 새 1건');
  assert.equal(await page.evaluate(() => localStorage.getItem('study-orbit-timer:'+JSON.parse(localStorage.getItem('study-orbit-session-v068')).user.id)), null, '저장 후 타이머를 지운다');
  const posts = (await h.calls()).filter(c => c.method === 'POST' && c.path.startsWith('/rest/v1/study_sessions'));
  assert.equal(posts.length, 2, '두 번 클릭은 한 번 요청, 재시도로 한 번 더');
});

test('문제집을 연결한 타이머는 종료 때 문제집 누적 기록으로 한 번만 저장된다', async () => {
  const page = await open('/?view=today');
  await page.locator('#screenTitle', { hasText: '오늘의 궤도' }).waitFor({ timeout: T });
  const requestId = await runTimer(page, { book: BOOK_ID });
  await page.fill('#pageValue', '5');
  await page.fill('#tem','문제집 메모 저장');
  await page.fill('#tes', '8');
  await page.fill('#tew', '1');
  await page.locator('#timerEndForm button.primary').dblclick();
  await page.locator('#startTimer').waitFor({ timeout: T });
  const db = await h.db();
  const logs = db.book_progress_logs.filter(l => l.request_id === requestId);
  assert.equal(logs.length, 1);
  assert.equal(logs[0].memo,'문제집 메모 저장');
  const book = db.books.find(b => b.id === BOOK_ID);
  assert.deepEqual([book.completed_pages, book.solved_count, book.wrong_count], [25, 18, 3]);
  assert.equal(db.study_sessions.filter(s => s.book_id === BOOK_ID).length, 1);
});

test('타이머 측정 중에 새로고침하면 학습 화면에서 이어진다', async () => {
  const page = await open('/?view=today');
  await tab(page, 'study');
  await page.locator('#startTimer').click({ timeout: T });
  await page.locator('#timerStartForm button.primary').click();
  await page.locator('#timerClock').waitFor({ timeout: T });
  await page.reload();
  await page.locator('#screenTitle', { hasText: '학습' }).waitFor({ timeout: T });
  await page.locator('#endTimer').click({ timeout: T });
  await page.locator('#timerEndForm').waitFor({ timeout: T });
});

test('문제집 화면: 진행률을 보여 주고 학습 기록을 누적한다', async () => {
  const page = await open('/?view=today');
  await tab(page, 'books');
  const card = page.locator('.book-card', { hasText: '테스트 수학 문제집' });
  await card.waitFor({ timeout: T });
  const text = await card.textContent();
  assert.match(text, /페이지 20\/200쪽 · 진행률 10%/);
  assert.match(text, /정답률 80\.0% · 오답률 20\.0%/);
  assert.match(text, /기억문제 0개/);
  assert.equal(await page.locator('.book-card', { hasText: '끝낸 과학 문제집' }).count(), 0, '보관한 책은 숨긴다');

  await card.locator('[data-book-log]').click();
  await page.fill('#pageValue', '10');
  await page.fill('#bls', '5');
  await page.fill('#blw', '0');
  await page.fill('#blm', '20');
  await page.locator('#bookLogForm button.primary').dblclick();
  await page.locator('.book-card', { hasText: '페이지 30/200쪽' }).waitFor({ timeout: T });
  const db = await h.db();
  assert.equal(db.book_progress_logs.length, 1);
  assert.equal(db.books.find(b => b.id === BOOK_ID).solved_count, 15);
});

test('리포트 화면이 기간별 요약을 보여 준다', async () => {
  const page = await open('/?view=today');
  await tab(page, 'report');
  await page.locator('.statgrid').waitFor({ timeout: T });
  assert.equal(await page.locator('#screenTitle').textContent(), '리포트');
  assert.match(await page.locator('.statgrid').textContent(), /45m/);
  await page.locator('[data-report="month"]').click();
  await page.locator('[data-report="month"].active').waitFor({ timeout: T });
  await page.locator('[data-report="day"]').click();
  assert.match(await page.getByRole('heading',{name:'오늘 기록',exact:true}).textContent(), /오늘 기록/);
});

test('기록관: 완주 서고와 기억문제를 보여 주고 상세로 들어간다', async () => {
  const page = await open('/?view=today');
  await tab(page, 'archive');
  const shelf = page.locator('.shelf-book', { hasText: '끝낸 과학 문제집' });
  await shelf.waitFor({ timeout: T });
  assert.match(await shelf.textContent(), /정답률 90\.0%/);
  assert.match(await page.locator('.memory-book-list').textContent(), /1개/);
  await shelf.click();
  await page.locator('.archive-detail').waitFor({ timeout: T });
  assert.match(await page.locator('.memory-card').textContent(), /p\.12 3번/);
  await page.locator('#backShelf').click();
  await page.locator('.bookshelf').waitFor({ timeout: T });
});

// ── 기록한 뒤 고치기 ──
const LINKED_SESSION_ID = '40000000-0000-4000-8000-000000000002';
const LINKED_LOG_ID = '60000000-0000-4000-8000-000000000001';

// 수학 문제집(BOOK_ID)에 연결된 공부기록 1건(+ 로그·기억문제)을 더한 시드. 책 누적치는 로그와 맞춰 둔다.
function linkedSeed() {
  const db = seed();
  const created = new Date(Date.now() - 120000).toISOString();
  db.study_sessions.push({ id: LINKED_SESSION_ID, user_id: TEST_USER.id, book_id: BOOK_ID, subject: '수학', mode: 'self', started_at: created, ended_at: new Date(Date.parse(created) + 30 * 60000).toISOString(), minutes: 30, solved_count: 10, wrong_count: 2, created_at: created });
  db.book_progress_logs.push({ id: LINKED_LOG_ID, user_id: TEST_USER.id, book_id: BOOK_ID, study_session_id: LINKED_SESSION_ID, log_date: todayKST(), solved_count: 10, wrong_count: 2, minutes: 30, memo: '', pages_added: 20, current_page: null, request_id: 'req-1', created_at: created });
  Object.assign(db.books[0], { orbit_legacy_solved_count: 0, orbit_legacy_wrong_count: 0, orbit_legacy_minutes: 0, orbit_legacy_pages: 0 });
  db.memorable_mistakes.push({ id: '50000000-0000-4000-8000-000000000002', user_id: TEST_USER.id, book_id: BOOK_ID, problem_label: 'p.5 1번', reason: '[개념] 공식 착각', memo: '', review_status: 'needs_review', created_at: created });
  return db;
}
async function waitDb(pred, what) {
  const end = Date.now() + T;
  let db;
  while (Date.now() < end) {
    db = await h.db();
    if (pred(db)) return db;
    await new Promise(r => setTimeout(r, 100));
  }
  assert.fail(`가짜 DB에 반영되지 않았습니다: ${what}`);
}
const sessionRow = (page, text) => page.locator('.log-details .log-entry', { hasText: text });

test('문제집 없는 공부기록: 분을 고치면 Today 시간에 반영되고, 삭제하면 빠진다', async () => {
  const page = await open('/?view=today');
  await page.locator('.today-line', { hasText: '오늘 45m' }).waitFor({ timeout: T });
  await tab(page, 'study');
  const details = page.locator('.log-details', { hasText: '최근 공부 기록' });
  await details.locator('summary').click({ timeout: T });
  await details.locator('[data-session-edit]').click();
  assert.equal(await page.inputValue('#msMinutes'), '45', '기존 시간으로 채운다');
  await page.fill('#msMinutes', '90');
  await page.locator('#studyEditForm button.primary').click();
  await sessionRow(page, '1h 30m').waitFor({ timeout: T, state: 'attached' });
  const s = (await h.db()).study_sessions[0];
  assert.equal(s.minutes, 90);
  assert.equal((Date.parse(s.ended_at) - Date.parse(s.started_at)) / 60000, 90, '종료 시각도 분에 맞춘다');
  const patch = (await h.calls()).find(c => c.method === 'PATCH' && c.path.startsWith('/rest/v1/study_sessions'));
  assert.deepEqual(Object.keys(patch.body).sort(), ['ended_at', 'minutes', 'started_at', 'subject'], 'study_sessions에는 updated_at을 보내지 않는다');
  await tab(page, 'today');
  await page.locator('.today-line', { hasText: '오늘 1h 30m' }).waitFor({ timeout: T });

  await tab(page, 'study');
  await page.locator('.log-details summary').click();
  await page.locator('[data-session-delete]').click();
  await page.locator('.log-details', { hasText: '최근 공부 기록 0개' }).waitFor({ timeout: T });
  assert.equal((await waitDb(d => d.study_sessions.length === 0, '세션 삭제')).study_sessions.length, 0);
  await tab(page, 'today');
  await page.locator('.today-line', { hasText: '오늘 0m' }).waitFor({ timeout: T });
});

test('문제집에 연결된 공부기록: 학습 화면 목록에서 고치면 로그·세션·책 누적이 함께 바뀐다', async () => {
  await h.reset(linkedSeed());
  const page = await open('/?view=today');
  await tab(page, 'study');
  const row = sessionRow(page, '테스트 수학 문제집');
  await row.waitFor({ timeout: T, state: 'attached' });
  assert.match(await row.textContent(), /30m/);
  await page.locator('.log-details summary').click();
  await row.locator('[data-session-edit]').click();
  await page.locator('#editLogForm').waitFor({ timeout: T });
  await page.fill('#elMinutes', '50');
  await page.locator('#editLogForm button.primary').click();
  await sessionRow(page, '50m').waitFor({ timeout: T, state: 'attached' });
  assert.equal(await page.locator('#startTimer').count(), 1, '학습 화면으로 돌아온다');
  const db = await h.db();
  const log = db.book_progress_logs.find(l => l.id === LINKED_LOG_ID);
  const session = db.study_sessions.find(x => x.id === LINKED_SESSION_ID);
  assert.equal(log.minutes, 50);
  assert.equal(session.minutes, 50);
  assert.equal((Date.parse(session.ended_at) - Date.parse(session.started_at)) / 60000, 50);
  assert.equal(db.books.find(b => b.id === BOOK_ID).total_minutes, 50, '책 누적 시간도 다시 계산');

  // 같은 로그를 지우면 세션도 함께 빠진다.
  await page.locator('.log-details summary').click();
  await sessionRow(page, '테스트 수학 문제집').locator('[data-session-delete]').click();
  const after = await waitDb(d => !d.book_progress_logs.length, '로그 삭제');
  assert.equal(after.study_sessions.some(x => x.id === LINKED_SESSION_ID), false);
  assert.equal(after.books.find(b => b.id === BOOK_ID).total_minutes, 0);
});

test('오늘 목표를 고친다', async () => {
  const page = await open('/?view=today');
  await page.locator('[data-goal-edit]').click({ timeout: T });
  assert.equal(await page.locator('#goalForm h3').textContent(), '오늘 목표 수정');
  assert.equal(await page.inputValue('#gt'), '기존 목표');
  await page.selectOption('#gs', '영어');
  await page.fill('#gt', '영단어 100개');
  await page.fill('#ga', '100개');
  await page.locator('#goalForm button.primary').click();
  const card = page.locator('.goal-card', { hasText: '영단어 100개' });
  await card.waitFor({ timeout: T });
  assert.match(await card.textContent(), /영어 · 100개/);
  const goals = (await h.db()).daily_goals;
  assert.equal(goals.length, 1, '새 목표가 생기지 않는다');
  assert.deepEqual([goals[0].subject, goals[0].title, goals[0].target_amount], ['영어', '영단어 100개', '100개']);
});

test('학원 숙제를 고친다(완료된 숙제도)', async () => {
  const db = seed();
  const created = new Date().toISOString();
  db.academy_tasks.push(
    { id: '70000000-0000-4000-8000-000000000001', user_id: TEST_USER.id, subject: '수학', title: '진행 숙제', due_date: todayKST(), minutes: 20, memo: '', is_done: false, created_at: created },
    { id: '70000000-0000-4000-8000-000000000002', user_id: TEST_USER.id, subject: '영어', title: '끝낸 숙제', due_date: null, minutes: 10, memo: '기존 메모', is_done: true, created_at: created },
  );
  await h.reset(db);
  const page = await open('/?view=today');
  await tab(page, 'study');
  await page.locator('.task-card', { hasText: '진행 숙제' }).locator('[data-task-edit]').click({ timeout: T });
  assert.equal(await page.locator('#taskForm h3').textContent(), '학원 숙제 수정');
  await page.fill('#at', '진행 숙제 수정본');
  await page.fill('#am', '35');
  await page.locator('#taskForm button.primary').click();
  await page.locator('.task-card', { hasText: '진행 숙제 수정본' }).waitFor({ timeout: T });

  const done = page.locator('.task-card.done', { hasText: '끝낸 숙제' });
  await done.locator('[data-task-edit]').click();
  assert.equal(await page.inputValue('#at'), '끝낸 숙제');
  assert.equal(await page.inputValue('#an'), '기존 메모');
  assert.equal(await page.inputValue('#ad'), '');
  await page.selectOption('#as', '과학');
  await page.fill('#an', '새 메모');
  await page.fill('#ad', todayKST(1));
  await page.locator('#taskForm button.primary').click();
  await page.locator('.task-card.done', { hasText: '새 메모' }).waitFor({ timeout: T });
  const tasks = (await h.db()).academy_tasks;
  assert.equal(tasks.length, 2);
  const a = tasks.find(t => t.id.endsWith('1')), b = tasks.find(t => t.id.endsWith('2'));
  assert.deepEqual([a.title, a.minutes, a.is_done], ['진행 숙제 수정본', 35, false]);
  assert.deepEqual([b.subject, b.memo, b.due_date, b.is_done], ['과학', '새 메모', todayKST(1), true], '완료 상태는 그대로');
});

test('기억문제를 고친다: 구분·위치·이유·메모가 채워져 열리고 저장 후 상세로 돌아온다', async () => {
  const page = await open('/?view=today');
  await tab(page, 'archive');
  await page.locator('.shelf-book', { hasText: '끝낸 과학 문제집' }).click({ timeout: T });
  await page.locator('[data-memory-edit]').click({ timeout: T });
  assert.equal(await page.inputValue('#memoryType'), '오답');
  assert.equal(await page.inputValue('#memoryLabel'), 'p.12 3번');
  assert.equal(await page.inputValue('#memoryReason'), '조건을 반대로 읽음');
  await page.selectOption('#memoryType', '개념');
  await page.fill('#memoryLabel', 'p.13 4번');
  await page.fill('#memoryReason', '공식을 착각');
  await page.fill('#memoryMemo', '다시 풀기');
  await page.locator('#memoryForm button.primary').click();
  const card = page.locator('.memory-card', { hasText: 'p.13 4번' });
  await card.waitFor({ timeout: T });
  assert.match(await card.textContent(), /개념/);
  assert.equal(await page.locator('#backShelf').count(), 1, '기록관 상세에 머문다');
  const ms = (await h.db()).memorable_mistakes;
  assert.equal(ms.length, 1);
  assert.deepEqual([ms[0].problem_label, ms[0].reason, ms[0].memo, ms[0].review_status], ['p.13 4번', '[개념] 공식을 착각', '다시 풀기', 'needs_review']);
});

test('문제집 제목·과목을 고친다', async () => {
  const page = await open('/?view=today');
  await tab(page, 'books');
  await page.locator('[data-book-counts]').click({ timeout: T });
  assert.equal(await page.inputValue('#ebt'), '테스트 수학 문제집');
  await page.fill('#ebt', '새 제목 문제집');
  await page.selectOption('#ebs', '영어');
  await page.locator('#editCounts button.primary').click();
  const card = page.locator('.book-card', { hasText: '새 제목 문제집' });
  await card.waitFor({ timeout: T });
  assert.match(await card.textContent(), /영어/);
  const b = (await h.db()).books.find(x => x.id === BOOK_ID);
  assert.deepEqual([b.title, b.subject], ['새 제목 문제집', '영어']);
});

test('서고에서 꺼내면 진행 중 문제집 목록에 다시 나온다', async () => {
  const page = await open('/?view=today');
  await tab(page, 'archive');
  await page.locator('.shelf-book', { hasText: '끝낸 과학 문제집' }).click({ timeout: T });
  await page.locator('#unarchiveBook').click({ timeout: T });
  await page.locator('.book-card', { hasText: '끝낸 과학 문제집' }).waitFor({ timeout: T });
  assert.equal(await page.locator('#screenTitle').textContent(), '문제집 행성');
  const b = (await h.db()).books.find(x => x.id === DONE_BOOK_ID);
  assert.deepEqual([b.status, b.archived_at], ['active', null]);
});

test('문제집을 삭제하면 그 책의 로그·공부시간·기억문제도 함께 사라진다', async () => {
  await h.reset(linkedSeed());
  const page = await open('/?view=today');
  await tab(page, 'books');
  await page.locator('.book-card', { hasText: '테스트 수학 문제집' }).locator('[data-book-counts]').click({ timeout: T });
  await page.locator('#deleteBook').click();
  await page.locator('.book-card', { hasText: '테스트 수학 문제집' }).waitFor({ state: 'detached', timeout: T });
  const db = await h.db();
  assert.equal(db.books.some(b => b.id === BOOK_ID), false);
  assert.equal(db.book_progress_logs.length, 0);
  assert.deepEqual(db.study_sessions.map(s => s.id), ['40000000-0000-4000-8000-000000000001'], '연결 없는 공부기록은 남는다');
  assert.deepEqual(db.memorable_mistakes.map(m => m.book_id), [DONE_BOOK_ID], '다른 책의 기억문제는 남는다');
  assert.equal(db.books.length, 1);
});

test('문제집 없이 직접 기록한 풀이 수가 상세 통계에 반영된다', async () => {
  const page = await open('/?view=study');
  await page.locator('#manualStudy').click({timeout:T});
  await page.selectOption('#msSubject','수학');
  await page.fill('#msMinutes','20');
  await page.fill('#mss','13');
  await page.fill('#msw','2');
  await page.locator('#manualStudyForm button.primary').click();
  await page.locator('#manualStudyForm').waitFor({state:'hidden'});
  const saved=await waitDb(db=>db.study_sessions.some(s=>s.solved_count===13),'직접 풀이 기록');
  const direct=saved.study_sessions.find(s=>s.solved_count===13);
  assert.equal(direct.wrong_count,2);
  assert.equal(direct.book_id,null);
  assert.equal(saved.book_progress_logs.length,0);
  await tab(page,'report');
  await page.locator('.statgrid').waitFor({timeout:T});
  await page.locator('.statgrid .stat').filter({hasText:'문제 풀이'}).locator('b').getByText('13',{exact:true}).waitFor();
  assert.match(await page.locator('.daily-row').last().innerText(),/13문제/);
});

test('다른 탭에서 로그아웃하면 기존 화면 데이터와 제어를 제거한다',async()=>{
 const page=await open('/?view=today',{loggedIn:false});
 await page.locator('#authForm').waitFor({timeout:T});
 await page.fill('#email','student@example.test');await page.fill('#password','secret123');await page.click('#authSubmit');
 await page.locator('#addGoal').waitFor({timeout:T});
 const other=await view.context.newPage();
 await other.goto(h.baseUrl+'/?view=today');await other.locator('#logoutBtn').waitFor({timeout:T});
 await other.locator('#logoutBtn').click();
 await page.locator('#authForm').waitFor({timeout:T});
 assert.equal(await page.locator('.goal-card').count(),0);assert.equal(await page.locator('#addGoal').count(),0);
 assert.equal(await page.evaluate(()=>localStorage.getItem('study-orbit-session-v068')),null);
 await other.close();
});
test('직접 기록은 응답 유실에도 조회로 저장 확인하고 같은 ID로 중복 저장하지 않는다',async()=>{
 const page=await open('/?view=study');
 await page.locator('#manualStudy').click({timeout:T});
 assert(await page.locator('#manualMemoField').isHidden());await page.selectOption('#msBook',BOOK_ID);assert(await page.locator('#manualMemoField').isVisible());await page.selectOption('#msBook','');assert(await page.locator('#manualMemoField').isHidden());
 await page.fill('#msMinutes','20');await page.fill('#mss','15');await page.fill('#msw','3');
 await h.failNext('POST','/rest/v1/study_sessions');
 await page.locator('#manualStudyForm button.primary').click();await page.locator('#manualStudyForm').waitFor({state:'hidden'});
 const db=await h.db();assert.equal(db.study_sessions.filter(r=>r.solved_count===15).length,1);
 assert.equal((await h.calls()).filter(c=>c.method==='POST'&&c.path.startsWith('/rest/v1/study_sessions')).length,1);
});
test('해외 기기에서 직접 공부 날짜와 시각은 한국 시간으로 저장한다',async()=>{
 const page=await open('/?view=study',{timezoneId:'America/Los_Angeles'});
 await page.locator('#manualStudy').click({timeout:T});
 await page.fill('#msDate','2026-12-20');await page.fill('#msStart','23:00');await page.fill('#msEnd','23:20');
 await page.locator('#manualStudyForm button.primary').click();await page.locator('#manualStudyForm').waitFor({state:'hidden'});
 const db=await h.db();const recorded=db.study_sessions.find(r=>r.started_at==='2026-12-20T14:00:00.000Z');
 assert.ok(recorded);assert.equal(recorded.ended_at,'2026-12-20T14:20:00.000Z');assert.equal(recorded.minutes,20);
});
test('자정을 넘긴 기존 공부 기록은 시각 입력을 강요하지 않고 시간만 수정할 수 있다',async()=>{
 const db=seed(),date=todayKST(),start=new Date(date+'T23:50:00+09:00'),end=new Date(+start+30*60000),id='cross-midnight';
 db.study_sessions.push({id,user_id:TEST_USER.id,subject:'과학',mode:'self',minutes:30,solved_count:0,wrong_count:0,started_at:start.toISOString(),ended_at:end.toISOString(),created_at:start.toISOString()});await h.reset(db);
 const page=await open('/?view=study',{timezoneId:'America/Los_Angeles'});
 await page.locator('.log-details summary').first().click({timeout:T});
 await page.locator('[data-session-edit="'+id+'"]').click();await page.getByText('자정을 넘긴 기록은 분 단위로 수정하며 시작 시각을 유지합니다.',{exact:false}).waitFor();
 assert.equal(await page.inputValue('#msStart'),'');assert.equal(await page.inputValue('#msEnd'),'');
 await page.fill('#msMinutes','35');await page.locator('#studyEditForm button.primary').click();await page.locator('#studyEditForm').waitFor({state:'hidden'});
 const updated=(await h.db()).study_sessions.find(r=>r.id===id);assert.equal(updated.started_at,start.toISOString());assert.equal(updated.ended_at,new Date(+start+35*60000).toISOString());
});

test('문제집 연결 기록 조회 실패 시 기존 공부 기록의 직접 수정·삭제를 막고 복구 후 연결 로그를 사용한다',async()=>{
 const before=linkedSeed();await h.reset(before);await h.failNext('GET','/rest/v1/book_progress_logs');
 const page=await open('/?view=study');await page.locator('#studyLinkageWarning').waitFor({timeout:T});
 await page.locator('.log-details summary').first().click();
 assert(await page.locator('[data-session-edit="'+LINKED_SESSION_ID+'"]').isDisabled());
 assert(await page.locator('[data-session-delete="'+LINKED_SESSION_ID+'"]').isDisabled());
 // Guard the action, not just the button: stale controls cannot bypass it.
 await page.evaluate(id=>{editStudySession(id);deleteStudySession(id)},LINKED_SESSION_ID);
 assert.equal(await page.locator('#studyEditForm').count(),0);
 assert.equal((await h.calls()).filter(c=>['PATCH','DELETE'].includes(c.method)&&c.path.startsWith('/rest/v1/study_sessions')).length,0);
 const unchanged=await h.db();assert.equal(unchanged.study_sessions.length,before.study_sessions.length);assert.equal(unchanged.book_progress_logs.length,before.book_progress_logs.length);
 await page.reload();await page.locator('#manualStudy').waitFor({timeout:T});
 assert.equal(await page.locator('#studyLinkageWarning').count(),0);
 await page.locator('.log-details summary').first().click();
 await page.locator('[data-session-edit="'+LINKED_SESSION_ID+'"]').click();
 // The canonical linked editor, never the standalone study editor.
 await page.locator('#editLogForm').waitFor({timeout:T});
 assert.equal(await page.locator('#studyEditForm').count(),0);
});

const timerStorage=page=>page.evaluate(()=>JSON.parse(localStorage.getItem('study-orbit-timer:'+JSON.parse(localStorage.getItem('study-orbit-session-v068')).user.id)||'null'));
async function startOnStudy(page){
  await page.locator('#startTimer').click({timeout:T});
  await page.locator('#timerStartForm button.primary').click();
  await page.locator('#timerClock').waitFor({timeout:T});
  return timerStorage(page);
}
test('동시 두 창 시작 및 stale 종료·취소: 새 타이머를 지우지 않는다',async()=>{
  const a=await open('/?view=study'),b=await view.context.newPage();
  b.on('dialog',d=>d.accept());
  await b.goto(h.baseUrl+'/?view=study');
  await a.locator('#startTimer').click({timeout:T});
  await b.locator('#startTimer').click({timeout:T});
  await a.locator('#timerStartForm button.primary').click();
  await a.locator('#timerClock').waitFor({timeout:T});
  const first=await timerStorage(a);
  await b.locator('#timerStartForm button.primary').click();
  await b.locator('#timerStartForm .form-msg.error').waitFor({timeout:T});
  assert.equal((await timerStorage(b)).requestId,first.requestId);
  await b.locator('#timerStartForm button.secondary').click();
  await b.locator('#timerClock').waitFor({timeout:T});
  // Capture stale callbacks before the first timer is completed.
  await b.evaluate(()=>{window.oldCancel=document.querySelector('#cancelTimer').onclick;window.oldEnd=document.querySelector('#endTimer').onclick;});
  await a.locator('#endTimer').click();
  await a.locator('#timerEndForm button.primary').click();
  await a.locator('#startTimer').waitFor({timeout:T});
  const second=await startOnStudy(a);
  assert.notEqual(second.requestId,first.requestId);
  await b.evaluate(()=>window.oldCancel());
  assert.equal((await timerStorage(a)).requestId,second.requestId);
  await b.evaluate(()=>window.oldEnd());
  assert.equal(await b.locator('#timerEndForm').count(),0);
  assert.equal((await timerStorage(a)).requestId,second.requestId);
  await a.reload();await a.locator('#timerClock').waitFor({timeout:T});
  assert.equal((await timerStorage(a)).requestId,second.requestId);
});
test('두 창 pause/resume은 같은 저장 상태를 공유하며 반복 stale 동작은 토글하지 않는다',async()=>{
  const a=await open('/?view=study'),started=await startOnStudy(a),b=await view.context.newPage();
  await b.goto(h.baseUrl+'/?view=study');
  await b.locator('#timerClock').waitFor({timeout:T});
  await b.evaluate(()=>{window.stalePause=document.querySelector('#pauseTimer').onclick;});
  await a.locator('#pauseTimer').click();
  await a.locator('#pauseTimer',{hasText:'계속'}).waitFor({timeout:T});
  await b.locator('#pauseTimer',{hasText:'계속'}).waitFor({timeout:T});
  const paused=await timerStorage(a);
  await b.evaluate(()=>window.stalePause());
  assert.equal((await timerStorage(a)).revision,paused.revision);
  await b.locator('#pauseTimer').click();
  await a.locator('#pauseTimer',{hasText:'일시정지'}).waitFor({timeout:T});
  const resumed=await timerStorage(a);
  assert.equal(resumed.requestId,started.requestId);
  assert.equal(resumed.paused,false);assert.equal(resumed.revision,2);
  assert.equal(resumed.accumulatedMs,paused.accumulatedMs);
});
test('종료 ACK 유실 후 새로고침: 동일 시간·시각 요청으로 복구하며 한 행만 저장한다',async()=>{
 const page=await open('/?view=study'),started=await startOnStudy(page);
 await page.locator('#endTimer').click();
 await h.failNext('POST','/rest/v1/study_sessions');
 await page.locator('#timerEndForm button.primary').click();
 await page.locator('#timerEndForm .form-msg.error').waitFor({timeout:T});
 const pending=await timerStorage(page);
 assert.equal(pending.requestId,started.requestId);assert.equal(pending.pending.kind,'direct');
 await page.reload();await page.locator('#endTimer',{hasText:'저장 다시 확인'}).waitFor({timeout:T});
 assert.equal(await page.locator('#pauseTimer').isDisabled(),true);
 assert.equal(await page.locator('#cancelTimer').isDisabled(),true);
 await page.locator('#endTimer').click();await page.locator('#timerEndForm button.primary').click();
 await page.locator('#startTimer').waitFor({timeout:T});
 assert.equal(await timerStorage(page),null);
 const posts=(await h.calls()).filter(c=>c.method==='POST'&&c.path.startsWith('/rest/v1/study_sessions'));
 assert.equal(posts.length,2);assert.deepEqual(posts[0].body,posts[1].body);
 const rows=(await h.db()).study_sessions.filter(s=>s.id===started.requestId);
 assert.equal(rows.length,1);assert.equal(rows[0].ended_at,pending.pending.body.ended_at);
 assert.equal(rows[0].minutes,pending.pending.body.minutes);
});
test('다른 계정의 전역 타이머는 보존하며 현재 계정의 scoped 타이머를 시작한다',async()=>{
 const page=await open('/?view=study');
 await page.evaluate(()=>localStorage.setItem('study-orbit-timer',JSON.stringify({uid:'OTHER-OWNER',requestId:'legacy-other',startedAt:new Date().toISOString(),paused:false,runningSince:Date.now(),accumulatedMs:0})));
 const t=await startOnStudy(page);
 assert.equal(t.uid,TEST_USER.id);
 assert.equal(await page.evaluate(()=>JSON.parse(localStorage.getItem('study-orbit-timer')).requestId),'legacy-other');
 await page.locator('#cancelTimer').click();
 await page.locator('#startTimer').waitFor({timeout:T});
 assert.equal(await page.evaluate(()=>JSON.parse(localStorage.getItem('study-orbit-timer')).requestId),'legacy-other');
 // Matching legacy owner migrates stable request on refresh.
 await page.evaluate(owner=>localStorage.setItem('study-orbit-timer',JSON.stringify({uid:owner,requestId:'matching-legacy',startedAt:new Date().toISOString(),paused:true,runningSince:Date.now(),accumulatedMs:60000})),TEST_USER.id);
 await page.reload();await page.locator('#timerClock').waitFor({timeout:T});
 assert.equal((await timerStorage(page)).requestId,'matching-legacy');
 assert.equal(await page.evaluate(()=>localStorage.getItem('study-orbit-timer')),null);
});
test('명시적 종료 저장 거절과 행 부재 확인 시 타이머는 일시정지 보존된다',async()=>{
 const page=await open('/?view=study'),started=await startOnStudy(page);
 await page.route('**/rest/v1/study_sessions',route=>route.request().method()==='POST'?route.fulfill({status:400,json:{message:'fixture rejected'}}):route.continue());
 await page.locator('#endTimer').click();await page.locator('#timerEndForm button.primary').click();
 await page.locator('#pauseTimer',{hasText:'계속'}).waitFor({timeout:T});
 const retained=await timerStorage(page);
 assert.equal(retained.requestId,started.requestId);assert.equal(retained.pending,undefined);assert.equal(retained.paused,true);
 assert.equal((await h.db()).study_sessions.filter(r=>r.id===started.requestId).length,0);
 await page.unroute('**/rest/v1/study_sessions');
 await page.locator('#endTimer').click();await page.locator('#timerEndForm button.primary').click();
 await page.locator('#startTimer').waitFor({timeout:T});
 assert.equal((await h.db()).study_sessions.filter(r=>r.id===started.requestId).length,1);
});
test('목표 저장 응답 유실과 같은 폼 재시도는 정확히 한 행을 저장한다',async()=>{
 const page=await open('/?view=today');
 await page.locator('#addGoal').click({timeout:T});await page.fill('#gt','ACK 유실 목표');
 await h.failNext('POST','/rest/v1/daily_goals');
 await page.locator('#goalForm button.primary').click();await page.locator('#goalForm .form-msg.error').waitFor({timeout:T});
 await page.locator('#goalForm button.primary').click();await page.locator('.goal-card',{hasText:'ACK 유실 목표'}).waitFor({timeout:T});
 assert.equal((await h.db()).daily_goals.filter(r=>r.title==='ACK 유실 목표').length,1);
});
test('학원 숙제 저장 응답 유실과 같은 폼 재시도는 정확히 한 행을 저장한다',async()=>{
 const page=await open('/?view=study');
 await page.locator('#addTask').click({timeout:T});await page.fill('#at','ACK 유실 숙제');
 await h.failNext('POST','/rest/v1/academy_tasks');
 await page.locator('#taskForm button.primary').click();await page.locator('#taskForm .form-msg.error').waitFor({timeout:T});
 await page.locator('#taskForm button.primary').click();await page.locator('.task-card',{hasText:'ACK 유실 숙제'}).waitFor({timeout:T});
 assert.equal((await h.db()).academy_tasks.filter(r=>r.title==='ACK 유실 숙제').length,1);
});
test('다른 창에서 종료 저장 중일 때 두 번째 요청은 전송하지 않고 최초 거절 후만 수정한다',async()=>{
 const a=await open('/?view=study'),started=await startOnStudy(a),b=await view.context.newPage();
 await b.goto(h.baseUrl+'/?view=study');await b.locator('#endTimer').waitFor({timeout:T});
 let release,entered;const gate=new Promise(r=>release=r),postStarted=new Promise(r=>entered=r);
 await a.route('**/rest/v1/study_sessions',async route=>{
   if(route.request().method()!=='POST')return route.continue();
   entered();await gate;await route.fulfill({status:400,json:{message:'fixture rejected'}});
 });
 await a.locator('#endTimer').click();await a.locator('#timerEndForm button.primary').click();
 await postStarted;
 try{
   await b.locator('#endTimer',{hasText:'저장 다시 확인'}).click();
   await b.locator('#timerEndForm button.primary').click();
   await b.locator('#timerEndForm .form-msg.error').waitFor({timeout:T});
   assert.match(await b.locator('#timerEndForm .form-msg.error').textContent(),/다른 창에서 저장을 확인 중/);
   assert.equal((await h.db()).study_sessions.filter(r=>r.id===started.requestId).length,0);
   assert.equal((await timerStorage(b)).pending.kind,'direct');
 }finally{release()}
 await a.locator('#pauseTimer',{hasText:'계속'}).waitFor({timeout:T});
 assert.equal((await timerStorage(a)).pending,undefined);
 await a.unroute('**/rest/v1/study_sessions');
 await a.locator('#endTimer').click();await a.locator('#timerEndForm button.primary').click();
 await a.locator('#startTimer').waitFor({timeout:T});
 assert.equal((await h.db()).study_sessions.filter(r=>r.id===started.requestId).length,1);
});
test('문제집 타이머 응답 유실 후 새로고침에도 페이지·오답·메모까지 같은 요청으로 복구한다',async()=>{
 const page=await open('/?view=today');await page.locator('#screenTitle',{hasText:'오늘의 궤도'}).waitFor({timeout:T});
 const requestId=await runTimer(page,{book:BOOK_ID});
 await page.fill('#pageValue','5');await page.fill('#tes','8');await page.fill('#tew','1');await page.fill('#tem','복구 메모');
 await h.failNext('POST','/rest/v1/rpc/record_book_progress');
 await page.locator('#timerEndForm button.primary').click();
 await page.locator('#timerEndForm .form-msg.error').waitFor({timeout:T});
 assert.equal((await timerStorage(page)).pending.kind,'book');
 await page.reload();await page.locator('#endTimer',{hasText:'저장 다시 확인'}).click();
 await page.locator('#timerEndForm button.primary').click();await page.locator('#startTimer').waitFor({timeout:T});
 const db=await h.db(),log=db.book_progress_logs.filter(l=>l.request_id===requestId);
 assert.equal(log.length,1);assert.deepEqual([log[0].pages_added,log[0].solved_count,log[0].wrong_count,log[0].memo],[5,8,1,'복구 메모']);
 const posts=(await h.calls()).filter(c=>c.method==='POST'&&c.path.startsWith('/rest/v1/rpc/record_book_progress'));
 assert.equal(posts.length,2);assert.deepEqual(posts[0].body,posts[1].body);
});
