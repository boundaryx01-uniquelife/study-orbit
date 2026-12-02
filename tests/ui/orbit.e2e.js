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
  const page = await open('/', { loggedIn: false });
  await page.locator('#authForm').waitFor({ timeout: T });
  assert.equal(await page.locator('#screenTitle').textContent(), 'ORBIT 로그인');
  assert.equal(await page.locator('.tabbar').isVisible(), false, '로그인 전에는 탭을 숨긴다');
  await page.fill('#email', 'student@example.test');
  await page.fill('#password', 'secret123');
  await page.click('#authSubmit');
  await page.locator('#screenTitle', { hasText: '오늘의 궤도' }).waitFor({ timeout: T });
});

test('Today 화면이 목표·오늘 공부시간과 함께 렌더된다', async () => {
  const page = await open('/');
  await page.locator('#screenTitle', { hasText: '오늘의 궤도' }).waitFor({ timeout: T });
  assert.match(await page.locator('#screen').textContent(), /테스트 학생/);
  assert.match(await page.locator('.goal-card').first().textContent(), /기존 목표/);
  assert.match(await page.locator('.today-line').textContent(), /오늘 45m/);
  assert.equal(await page.locator('.tabbar').isVisible(), true);
});

test('목표를 추가하면 화면과 DB에 한 번만 생긴다', async () => {
  const page = await open('/');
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
  const stored = await page.evaluate(() => JSON.parse(localStorage.getItem('study-orbit-timer')));
  assert.ok(stored?.requestId, '타이머 시작 때 요청 ID를 저장한다');
  await page.locator('#endTimer').click();
  await page.locator('#timerEndForm').waitFor({ timeout: T });
  return stored.requestId;
}

test('타이머 시작→종료 저장: 두 번 눌러도, 응답이 끊겨 다시 눌러도 기록은 하나', async () => {
  const page = await open('/');
  await page.locator('#screenTitle', { hasText: '오늘의 궤도' }).waitFor({ timeout: T });
  const requestId = await runTimer(page);
  // 문제집을 연결하지 않으면 풀이·페이지 입력 없이 메모만 받는다(20초 기록 원칙).
  assert.equal(await page.locator('#tes').count(), 0);
  await page.fill('#tem', '단원 정리');
  // 첫 저장은 서버에 들어갔지만 응답이 실패한 것으로 만든다.
  await h.failNext('POST', '/rest/v1/study_sessions');
  await page.locator('#timerEndForm button.primary').dblclick();
  await page.locator('#timerEndForm .form-msg.error').waitFor({ timeout: T });
  assert.equal(await page.inputValue('#tem'), '단원 정리', '실패해도 입력은 남는다');
  await page.locator('#timerEndForm button.primary').click();
  await page.locator('#startTimer').waitFor({ timeout: T });

  const sessions = (await h.db()).study_sessions.filter(s => s.id === requestId);
  assert.equal(sessions.length, 1, '같은 요청 ID로는 한 번만 저장된다');
  assert.equal(sessions[0].subject, '과학');
  assert.equal(sessions[0].minutes, 1);
  assert.equal((await h.db()).study_sessions.length, 2, '기존 1건 + 새 1건');
  assert.equal(await page.evaluate(() => localStorage.getItem('study-orbit-timer')), null, '저장 후 타이머를 지운다');
  const posts = (await h.calls()).filter(c => c.method === 'POST' && c.path.startsWith('/rest/v1/study_sessions'));
  assert.equal(posts.length, 2, '두 번 클릭은 한 번 요청, 재시도로 한 번 더');
});

test('문제집을 연결한 타이머는 종료 때 문제집 누적 기록으로 한 번만 저장된다', async () => {
  const page = await open('/');
  await page.locator('#screenTitle', { hasText: '오늘의 궤도' }).waitFor({ timeout: T });
  const requestId = await runTimer(page, { book: BOOK_ID });
  await page.fill('#pageValue', '5');
  await page.fill('#tes', '8');
  await page.fill('#tew', '1');
  await page.locator('#timerEndForm button.primary').dblclick();
  await page.locator('#startTimer').waitFor({ timeout: T });
  const db = await h.db();
  const logs = db.book_progress_logs.filter(l => l.request_id === requestId);
  assert.equal(logs.length, 1);
  const book = db.books.find(b => b.id === BOOK_ID);
  assert.deepEqual([book.completed_pages, book.solved_count, book.wrong_count], [25, 18, 3]);
  assert.equal(db.study_sessions.filter(s => s.book_id === BOOK_ID).length, 1);
});

test('타이머 측정 중에 새로고침하면 학습 화면에서 이어진다', async () => {
  const page = await open('/');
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
  const page = await open('/');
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
  const page = await open('/');
  await tab(page, 'report');
  await page.locator('.statgrid').waitFor({ timeout: T });
  assert.equal(await page.locator('#screenTitle').textContent(), '리포트');
  assert.match(await page.locator('.statgrid').textContent(), /45m/);
  await page.locator('[data-report="month"]').click();
  await page.locator('[data-report="month"].active').waitFor({ timeout: T });
  await page.locator('[data-report="day"]').click();
  assert.match(await page.locator('.section-title h2').textContent(), /오늘 기록/);
});

test('기록관: 완주 서고와 기억문제를 보여 주고 상세로 들어간다', async () => {
  const page = await open('/');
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
