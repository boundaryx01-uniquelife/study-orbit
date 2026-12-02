import test from 'node:test';
import assert from 'node:assert/strict';
import { requireUser } from '../lib/require-user.js';

test('server proxies accept only signed-in STUDY ORBIT users', async () => {
  process.env.SUPABASE_URL = 'https://example.supabase.co';
  process.env.SUPABASE_ANON_KEY = 'anon';
  const calls = [];
  const fetchImpl = async (url, opt) => {
    calls.push([url, opt.headers.Authorization]);
    return { ok: opt.headers.Authorization === 'Bearer good-token' };
  };

  // 토큰이 없거나 모양이 틀리면 Supabase에 묻지도 않고 거절한다.
  assert.equal(await requireUser(undefined, { fetchImpl }), false);
  assert.equal(await requireUser('Basic abc', { fetchImpl }), false);
  assert.equal(calls.length, 0);

  // 가짜 토큰은 Supabase가 거절한다.
  assert.equal(await requireUser('Bearer bad-token', { fetchImpl }), false);
  // 진짜 토큰은 통과하고, 잠시 동안은 다시 묻지 않는다.
  let t = 1_000;
  const now = () => t;
  assert.equal(await requireUser('Bearer good-token', { fetchImpl, now }), true);
  const before = calls.length;
  t += 60_000;
  assert.equal(await requireUser('Bearer good-token', { fetchImpl, now }), true);
  assert.equal(calls.length, before);
  // 기억 시간이 지나면 다시 확인한다.
  t += 10 * 60_000;
  assert.equal(await requireUser('Bearer good-token', { fetchImpl, now }), true);
  assert.equal(calls.length, before + 1);
  assert.equal(calls.at(-1)[0], 'https://example.supabase.co/auth/v1/user');

  // 네트워크 오류나 서버 설정 누락이면 열어 주지 않는다.
  assert.equal(await requireUser('Bearer other', { fetchImpl: async () => { throw new Error('down'); } }), false);
  delete process.env.SUPABASE_URL;
  assert.equal(await requireUser('Bearer good-token', { fetchImpl }), false);
});
