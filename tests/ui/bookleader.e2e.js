// 북리더(/bookleader/) 화면 흐름 테스트 (npm run test:ui). 가짜 Supabase를 쓴다.
import { test, before, after, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { startHarness, todayKST, TEST_USER } from './harness.js';

const T = 10000;

function seed() {
  const created = new Date(Date.now() - 60000).toISOString();
  return {
    bookleader_profiles: [{ user_id: TEST_USER.id, nickname: '책벌레', target_books: 210, reward_baseline: null, prize_weights: null, created_at: created, updated_at: created }],
    bookleader_logs: [{
      id: '60000000-0000-4000-8000-000000000001', user_id: TEST_USER.id, created_at: created, updated_at: created,
      data: { title: '어린왕자', category: '문학', totalPages: 120, startPage: 1, endPage: 120, pagesRead: 120, completed: true, readDate: todayKST(), memo: '', score: 100 },
    }],
    bookleader_spins: [], bookleader_coupons: [], bookleader_bonuses: [],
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

test('로그인 전에는 ORBIT 로그인 안내를 보여 준다', async () => {
  view = await h.open('/bookleader/', { loggedIn: false });
  await view.page.locator('.gate-title', { hasText: '로그인이 필요해요' }).waitFor({ timeout: T });
  assert.equal(await view.page.locator('a.gate-btn').getAttribute('href'), '/');
});

test('대시보드가 기록과 함께 렌더되고 하단 탭으로 이동한다', async () => {
  view = await h.open('/bookleader/');
  const { page } = view;
  await page.locator('nav.tabbar').waitFor({ timeout: T });
  await page.getByText('어린왕자').first().waitFor({ timeout: T });
  const chips = await page.locator('.stat-chip').allTextContents();
  assert.ok(chips.some(c => /^1\s*완독 제목 수$/.test(c.trim())), `완독 1권이 보여야 합니다: ${chips}`);

  const tabs = page.locator('nav.tabbar button');
  assert.deepEqual((await tabs.allTextContents()).map(s => s.trim()), ['기록', '탐색', '보상', '리그']);
  for (const [label, heading] of [['탐색', '책 탐색'], ['보상', '이벤트 룰렛'], ['리그', '가상 라이벌 · 누적 점수'], ['기록', '독서 기록 추가']]) {
    await tabs.filter({ hasText: label }).click();
    await page.locator('.card-title', { hasText: heading }).first().waitFor({ timeout: T });
    assert.equal(await tabs.filter({ hasText: label }).getAttribute('aria-current'), 'page');
  }
});

test('장르 집계는 세션 횟수, 가상 리그는 실제 이용자 순위가 아님을 표시', async () => {
  const d = seed();
  d.bookleader_logs.push({ ...d.bookleader_logs[0], id: '60000000-0000-4000-8000-000000000002', data: { ...d.bookleader_logs[0].data, completed: false, startPage: 1, endPage: 20, pagesRead: 20 } });
  await h.reset(d);
  view = await h.open('/bookleader/');
  const { page } = view;
  const chart = page.locator('.card').filter({ has: page.locator('.card-title', { hasText: '장르별 독서 기록 횟수' }) });
  await chart.waitFor({ timeout: T });
  assert.match(await chart.innerText(), /문학\s*2회/);
  assert.match(await chart.innerText(), /완독은 제목 기준 중복 제외 1권/);
  await page.locator('nav.tabbar button').filter({ hasText: '리그' }).click();
  await page.getByText('가상 라이벌 · 누적 점수').waitFor({ timeout: T });
  await page.getByText(/실제 이용자 순위가 아닙니다/).waitFor();
});

test('이어 읽기 시작 쪽 자동 채움, POST 실패 이후 입력값 유지 및 같은 ID로 재저장', async () => {
  const d = seed();
  d.bookleader_logs.push({ ...d.bookleader_logs[0], id: '60000000-0000-4000-8000-000000000002', data: { title: '과학 이야기', category: '과학', totalPages: 100, startPage: 1, endPage: 35, pagesRead: 35, completed: false, readDate: todayKST(), score: 42 } });
  await h.reset(d);
  view = await h.open('/bookleader/');
  const { page } = view;
  await page.setViewportSize({ width: 360, height: 800 });
  await page.getByRole('button', { name: '과학 이야기 이어 읽기', exact: true }).click();
  assert.equal(await page.locator('#reading-title').inputValue(), '과학 이야기');
  assert.equal(await page.locator('#reading-total').inputValue(), '100');
  assert.equal(await page.locator('#reading-start').inputValue(), '36');
  assert.equal(await page.locator('#reading-end').inputValue(), '');
  assert.equal(await page.locator('#reading-category').inputValue(), '과학');
  await page.locator('#reading-end').fill('50');
  await page.getByRole('textbox', { name: '세 줄 쓰기 1번', exact: true }).fill('실패해도 남아야 할 메모');
  await h.failNext('POST','/rest/v1/bookleader_logs');
  await page.getByRole('button', { name: /기록 추가하기/ }).click();
  await page.getByRole('alert').filter({ hasText: '저장이 확인되지 않았어요' }).waitFor({ timeout: T });
  assert.equal(await page.locator('#reading-end').inputValue(), '50');
  assert.equal(await page.getByRole('textbox', { name: '세 줄 쓰기 1번', exact: true }).inputValue(), '실패해도 남아야 할 메모');
  // 네트워크 응답만 유실된 첫 저장은 이미 가상 DB에 들어 있다. 재시도로 하나 더 생기면 안 된다.
  await page.getByRole('button', { name: /기록 추가하기/ }).click();
  await page.getByRole('button', { name: /새 독서 기록 추가/ }).waitFor({ timeout: T });
  const records = (await h.db()).bookleader_logs.filter(x => x.data.title === '과학 이야기');
  assert.equal(records.length, 2);
  assert.equal(records.filter(x => x.data.startPage === 36 && x.data.endPage === 50).length, 1);
  assert.equal(records.find(x => x.data.startPage === 36).data.memoLines[0], '실패해도 남아야 할 메모');
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
});
