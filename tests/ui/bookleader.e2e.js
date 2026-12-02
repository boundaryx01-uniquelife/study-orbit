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
  assert.ok(chips.some(c => /^1\s*완독 권수$/.test(c.trim())), `완독 1권이 보여야 합니다: ${chips}`);

  const tabs = page.locator('nav.tabbar button');
  assert.deepEqual((await tabs.allTextContents()).map(s => s.trim()), ['기록', '탐색', '보상', '리그']);
  for (const [label, heading] of [['탐색', '책 탐색'], ['보상', '이벤트 룰렛'], ['리그', '이번 주 리그 순위'], ['기록', '독서 기록 추가']]) {
    await tabs.filter({ hasText: label }).click();
    await page.locator('.card-title', { hasText: heading }).first().waitFor({ timeout: T });
    assert.equal(await tabs.filter({ hasText: label }).getAttribute('aria-current'), 'page');
  }
});
