import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import { PGlite } from '@electric-sql/pglite';
import { buildImportSql } from '../scripts/bookleader-import.js';

const USER = '10000000-0000-4000-8000-000000000001';
const OTHER = '10000000-0000-4000-8000-000000000002';
// 실제 백업처럼 Firestore Timestamp의 JSON 모양({seconds, nanoseconds})으로 둔다.
const T = iso => { const ms = Date.parse(iso); return { seconds: Math.floor(ms / 1000), nanoseconds: (ms % 1000) * 1e6 }; };

const backup = {
  users: {
    kid: {
      profile: { nickname: "독서왕's", targetBooks: 210, createdAt: T('2026-04-30T01:00:00.000Z'), updatedAt: T('2026-04-30T01:00:00.000Z') },
      readingLogs: [
        { id: 'a1', title: '어린왕자 $bl$ $json$x', category: '문학', pagesRead: 120, completed: true, readDate: '2026-05-01', score: 292, memoLines: ['별', '장미가 좋다', ''], createdAt: T('2026-05-01T10:00:00.000Z'), updatedAt: T('2026-05-01T10:00:00.000Z') },
        { id: 'a2', title: "It's fine", category: '영어책', pages: 80, completed: false, readDate: '2026-05-02', score: 60, readTime: '19:30', createdAt: T('2026-05-02T10:00:00.000Z') }
      ],
      spins: [{ id: 'pts_1', label: '독서 1,500점 달성', result: { prizeId: 'snack', label: '간식 고르기', emoji: '🍪' }, createdAt: T('2026-06-01T00:00:00.000Z'), spunAt: T('2026-06-01T00:01:00.000Z') }, { id: 'pts_2', label: 'x', result: null, createdAt: T('2026-07-01T00:00:00.000Z') }],
      coupons: [{ id: 'coupon_pts_1', prizeId: 'snack', label: '간식 고르기', emoji: '🍪', status: 'used', issuedAt: T('2026-06-01T00:01:00.000Z'), usedAt: T('2026-06-02T00:00:00.000Z') }],
      bonuses: [{ id: 'streak_3_2026-05-01', points: 20, label: '3일 연속 보너스', source: 'streak', createdAt: T('2026-05-03T00:00:00.000Z') }],
      rewardMeta: { baseline: { score: 1200 }, prizeWeights: null }
    }
  }
};

async function setup() {
  const db = new PGlite();
  await db.exec(`create schema auth; create role anon; create role authenticated;
    create table auth.users(id uuid primary key);
    create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('app.user_id',true),'')::uuid $$;
    grant usage on schema public, auth to anon, authenticated;
    alter default privileges in schema public grant all on tables to anon, authenticated;
    insert into auth.users values ('${USER}'),('${OTHER}');
    create table public.profiles(id uuid primary key references auth.users(id), display_name text not null);
    insert into public.profiles values ('${USER}','테스트계정'),('${OTHER}','다른사람');`);
  const sql = await fs.readFile(new URL('../supabase/migrations/20261201_bookleader.sql', import.meta.url), 'utf8');
  await db.exec(sql);
  await db.exec(sql); // 다시 실행해도 안전하다.
  return db;
}

test('bookleader import: lossless, idempotent, scoped to one ORBIT account', async () => {
  const db = await setup();
  try {
    const importSql = buildImportSql(backup, 'kid', '테스트계정');
    await db.exec(importSql);
    await db.exec(importSql); // 재실행: 중복 없음, 오류 없음

    const one = async q => (await db.query(q)).rows;
    assert.deepEqual(await one(`select user_id, nickname, reward_baseline::int as b, legacy_code from public.bookleader_profiles`),
      [{ user_id: USER, nickname: "독서왕's", b: 1200, legacy_code: 'kid' }]);
    const logs = await one(`select id, data, created_at from public.bookleader_logs order by id`);
    assert.equal(logs.length, 2);
    assert.deepEqual(logs[0].data, { title: '어린왕자 $bl$ $json$x', category: '문학', pagesRead: 120, completed: true, readDate: '2026-05-01', score: 292, memoLines: ['별', '장미가 좋다', ''] });
    assert.equal(logs[1].data.readTime, '19:30');
    assert.equal(new Date(logs[0].created_at).toISOString(), '2026-05-01T10:00:00.000Z');
    assert.deepEqual((await one(`select id, result from public.bookleader_spins order by id`)).map(r => [r.id, r.result?.prizeId ?? null]), [['pts_1', 'snack'], ['pts_2', null]]);
    assert.deepEqual(await one(`select id, status from public.bookleader_coupons`), [{ id: 'coupon_pts_1', status: 'used' }]);
    // 시각이 now()로 바뀌지 않고 원본 그대로 옮겨진다.
    const times = (await one(`select (select created_at from public.bookleader_profiles) p, (select used_at from public.bookleader_coupons) u, (select spun_at from public.bookleader_spins where id='pts_1') s`))[0];
    assert.equal(new Date(times.p).toISOString(), '2026-04-30T01:00:00.000Z');
    assert.equal(new Date(times.u).toISOString(), '2026-06-02T00:00:00.000Z');
    assert.equal(new Date(times.s).toISOString(), '2026-06-01T00:01:00.000Z');
    assert.deepEqual(await one(`select id, points::int as p from public.bookleader_bonuses`), [{ id: 'streak_3_2026-05-01', p: 20 }]);

    // 이미 있는 행(앱에서 바뀐 값)은 재실행으로 덮어쓰지 않는다.
    await db.exec(`update public.bookleader_coupons set status='approved'`);
    await db.exec(importSql);
    assert.equal((await one(`select status from public.bookleader_coupons`))[0].status, 'approved');

    // 계정 이름이 없거나 여러 개면 아무것도 넣지 않는다.
    await assert.rejects(db.exec(buildImportSql(backup, 'kid', '없는사람')), /정확히 하나/);
    await db.exec('rollback');

    // RLS: 본인 행만 보이고, 남의 행은 쓸 수 없다.
    await db.exec(`set role authenticated; set app.user_id='${OTHER}';`);
    assert.equal((await one(`select count(*)::int c from public.bookleader_logs`))[0].c, 0);
    await assert.rejects(db.exec(`insert into public.bookleader_logs(user_id, id, data) values ('${USER}', 'x', '{}')`));
    await db.exec(`set app.user_id='${USER}';`);
    assert.equal((await one(`select count(*)::int c from public.bookleader_logs`))[0].c, 2);
    await db.exec(`insert into public.bookleader_logs(id, data) values ('new', '{"title":"새 책"}')`);
    assert.equal((await one(`select user_id from public.bookleader_logs where id='new'`))[0].user_id, USER);
    // 룰렛: 안 돌린 티켓만 한 번 소진, 상품 지급은 한 번만.
    const spin = async (id, prize) => (await db.query(`select public.bookleader_record_spin($1, $2::jsonb) as ok`, [id, JSON.stringify(prize)])).rows[0].ok;
    assert.equal(await spin('pts_2', { id: 'pts50', kind: 'points', points: 50, label: '+50점' }), true);
    assert.equal(await spin('pts_2', { id: 'book', kind: 'coupon', label: '책' }), false);
    assert.equal(await spin('pts_1', { id: 'book', kind: 'coupon', label: '책' }), false); // 이전된 사용 티켓
    assert.deepEqual(await one(`select id, points::int as p from public.bookleader_bonuses where source='roulette'`), [{ id: 'roulette_pts_2', p: 50 }]);
    assert.equal((await one(`select count(*)::int c from public.bookleader_coupons`))[0].c, 1);
    await db.exec(`insert into public.bookleader_spins(id, label) values ('pts_3', 'x')`);
    assert.equal(await spin('pts_3', { id: 'snack', kind: 'coupon', label: '간식', emoji: '🍪' }), true);
    assert.equal((await one(`select status from public.bookleader_coupons where id='coupon_pts_3'`))[0].status, 'issued');
    await db.exec(`set app.user_id='${OTHER}';`);
    await db.exec(`insert into public.bookleader_spins(id, label) values ('pts_9', 'x')`);
    await db.exec(`set app.user_id='${USER}';`);
    assert.equal(await spin('pts_9', { id: 'pts30', kind: 'points', points: 30, label: '+30' }), false); // 남의 티켓
    await db.exec(`set app.user_id='';`);
    await db.exec(`reset role; set role anon;`);
    await assert.rejects(db.query(`select * from public.bookleader_logs`));
  } finally {
    await db.close();
  }
});
