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

test('verified token cache never outlives JWT expiration; expiry is not authentication', async () => {
  process.env.SUPABASE_URL = 'https://example.supabase.co';
  process.env.SUPABASE_ANON_KEY = 'anon';
  const encode = value => Buffer.from(JSON.stringify(value)).toString('base64url');
  const token = encode({alg:'HS256'})+'.'+encode({exp:100})+'.signature';
  let t = 99_000, calls = 0;
  const now=()=>t, fetchImpl=async()=>{calls++;return {ok:true}};
  assert.equal(await requireUser('Bearer '+token,{fetchImpl,now}),true);
  assert.equal(calls,1);
  t=99_500;
  assert.equal(await requireUser('Bearer '+token,{fetchImpl,now}),true);
  assert.equal(calls,1);
  t=100_000;
  assert.equal(await requireUser('Bearer '+token,{fetchImpl,now}),false);
  assert.equal(calls,1);
  const forged=encode({alg:'HS256'})+'.'+encode({exp:200})+'.fake';
  assert.equal(await requireUser('Bearer '+forged,{fetchImpl:async()=>({ok:false}),now}),false);
  const slow=encode({alg:'HS256'})+'.'+encode({exp:101})+'.slow';
  assert.equal(await requireUser('Bearer '+slow,{fetchImpl:async()=>{t=101_000;return {ok:true}},now}),false);
});
