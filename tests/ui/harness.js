// 화면 테스트 공통 준비: 가짜 Supabase + 앱 서버(server.js) + 브라우저.
// 운영 DB에 닿지 않도록 SUPABASE_URL을 가짜 서버로 고정하고, .env가 없는 폴더에서 서버를 띄운다.
import { spawn } from 'node:child_process';
import net from 'node:net';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';
import { startFakeSupabase, TEST_USER, TEST_TOKEN } from './fake-supabase.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '../..');
export const SESSION_KEY = 'study-orbit-session-v068';

function freePort() {
  return new Promise((resolve, reject) => {
    const s = net.createServer();
    s.once('error', reject);
    s.listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => resolve(port)); });
  });
}

async function waitFor(url, ms = 15000) {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    try { if ((await fetch(url)).ok) return; } catch { /* 아직 안 뜸 */ }
    await new Promise(r => setTimeout(r, 100));
  }
  throw Error(`서버가 응답하지 않습니다: ${url}`);
}

// 브라우저: UI_BROWSER_CHANNEL(예: chrome, msedge)이 있으면 그것, 없으면
// Playwright 크로미움(npx playwright-core install chromium) → 설치된 Chrome → Edge 순서로 찾는다.
async function launchBrowser() {
  if(process.env.CHROMIUM)return chromium.launch({executablePath:process.env.CHROMIUM,headless:true,args:['--no-sandbox','--disable-dev-shm-usage']});
  const wanted = process.env.UI_BROWSER_CHANNEL;
  const tries = wanted ? [{ channel: wanted }] : [{}, { channel: 'chrome' }, { channel: 'msedge' }];
  let last;
  for (const opt of tries) {
    try { return await chromium.launch({ headless: process.env.UI_HEADED ? false : true, ...opt }); } catch (e) { last = e; }
  }
  throw Error(`브라우저를 실행하지 못했습니다. Chrome/Edge를 설치하거나 "npx playwright-core install chromium"을 실행하세요.\n${last?.message}`);
}

export async function startHarness() {
  const supa = await startFakeSupabase();
  const port = await freePort();
  const app = spawn(process.execPath, [path.join(root, 'server.js')], {
    cwd: here, // .env를 읽지 않게 한다(server.js는 현재 폴더의 .env만 읽음).
    env: { ...process.env, PORT: String(port), SUPABASE_URL: supa.url, SUPABASE_ANON_KEY: 'fake-anon-key', KAKAO_REST_API_KEY: '' },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let log = '';
  app.stdout.on('data', d => { log += d; });
  app.stderr.on('data', d => { log += d; });
  const baseUrl = `http://127.0.0.1:${port}`;
  try { await waitFor(`${baseUrl}/api/config`); } catch (e) { app.kill(); await supa.close(); throw Error(`${e.message}\n${log}`); }
  const browser = await launchBrowser();

  const control = async (pathname, body) => {
    const r = await fetch(supa.url + pathname, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body ?? {}) });
    return r.json();
  };

  return {
    baseUrl,
    supabaseUrl: supa.url,
    reset: db => control('/__test/reset', { db }),
    db: () => control('/__test/db'),
    calls: () => control('/__test/calls'),
    failNext: (method, pathPrefix) => control('/__test/fail-next', { method, pathPrefix }),

    // loggedIn=true면 로그인 세션을 localStorage에 넣고 연다.
    async open(pathname = '/', { loggedIn = true, timezoneId = 'Asia/Seoul', bookleaderConfigFault = false } = {}) {
      const context = await browser.newContext({ serviceWorkers: 'block', timezoneId, locale: 'ko-KR', viewport: { width: 420, height: 900 } });
      if (loggedIn) {
        const value = JSON.stringify({ access_token: TEST_TOKEN, refresh_token: 'fake-refresh-token', expires_at: Math.floor(Date.now() / 1000) + 3600, user: { id: TEST_USER.id } });
        await context.addInitScript(([k, v]) => { if (!localStorage.getItem(k)) localStorage.setItem(k, v); }, [SESSION_KEY, value]);
      }
      // The production bridge deliberately denies plain-HTTP Supabase URLs.
      // Test only: HTTPS fixture origin is intercepted before any network call;
      // the backing DB is the existing in-memory local harness.
      if (pathname.startsWith('/bookleader')) {
        const fixtureOrigin = 'https://bookleader-fixture.invalid';
        let configFault=bookleaderConfigFault;
        await context.route(baseUrl + '/api/config', route => {
          if(configFault){configFault=false;return route.fulfill({status:503,body:'fixture outage'});}
          return route.fulfill({json:{supabaseUrl:fixtureOrigin,supabaseAnonKey:'test-bookleader-anon'}});
        });
        await context.route(fixtureOrigin + '/**', async route => {
          const u = new URL(route.request().url());
          try {
            const response = await route.fetch({url:supa.url + u.pathname + u.search});
            await route.fulfill({response});
          } catch (e) {
            // Browser navigation intentionally abandons old account requests.
            // Treat only browser-closed/aborted route lifecycle as cancellation.
            if (!/Target page, context or browser has been closed|Request context disposed|Request was aborted|Request is already handled/i.test(String(e))) throw e;
          }
        });
      }
      const page = await context.newPage();
      const errors = [];
      page.on('pageerror', e => errors.push(e.message));
      page.on('dialog', d => d.accept());
      await page.goto(baseUrl + pathname);
      return { page, context, errors };
    },

    async close() {
      await browser.close();
      app.kill();
      await supa.close();
    },
  };
}

// 화면이 쓰는 '오늘'(한국 시간) 날짜 키.
export function todayKST(offsetDays = 0) {
  const d = new Date(Date.now() + offsetDays * 86400000);
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Seoul', year: 'numeric', month: '2-digit', day: '2-digit' }).format(d);
}

export { TEST_USER };
