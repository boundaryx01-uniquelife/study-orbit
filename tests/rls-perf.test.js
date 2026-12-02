import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import { PGlite } from '@electric-sql/pglite';

const USER = '10000000-0000-4000-8000-000000000001';
const OTHER = '10000000-0000-4000-8000-000000000002';
// PGlite에는 pgcrypto가 없지만 gen_random_uuid()는 기본으로 있다.
const read = async name => (await fs.readFile(new URL(`../supabase/${name}`, import.meta.url), 'utf8')).replace(/create extension if not exists pgcrypto;/gi, '');

test('rls perf migration keeps every policy meaning and adds fk indexes', async () => {
  const db = new PGlite();
  try {
    await db.exec(`create schema auth; create role anon; create role authenticated;
      create table auth.users(id uuid primary key);
      create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('app.user_id',true),'')::uuid $$;
      grant usage on schema public, auth to anon, authenticated;
      alter default privileges in schema public grant all on tables to anon, authenticated;
      insert into auth.users values ('${USER}'),('${OTHER}');`);
    await db.exec(await read('schema.sql'));
    const migrations = (await fs.readdir(new URL('../supabase/migrations/', import.meta.url))).filter(f => f.endsWith('.sql')).sort();
    for (const f of migrations) await db.exec(await read(`migrations/${f}`));
    // 마지막 마이그레이션을 한 번 더 실행해도 안전하다.
    await db.exec(await read('migrations/20261202_rls_perf.sql'));

    const policies = (await db.query(`select tablename, policyname, cmd, qual, with_check from pg_policies where schemaname='public'`)).rows;
    assert.ok(policies.length >= 20);
    for (const p of policies) {
      for (const expr of [p.qual, p.with_check]) {
        if (!expr) continue;
        // 모든 규칙이 감싼 형태로 바뀌었고, 본인 확인 조건은 그대로다.
        assert.match(expr, /SELECT auth\.uid\(\)/i, `${p.tablename}.${p.policyname}: ${expr}`);
        assert.match(expr, /= (user_id|id)\)$/, `${p.tablename}.${p.policyname}: ${expr}`);
      }
    }

    const idx = (await db.query(`select indexname from pg_indexes where schemaname='public'`)).rows.map(r => r.indexname);
    for (const name of ['book_progress_logs_book_id_idx', 'study_sessions_book_id_idx', 'voca_battles_winner_idx', 'voca_tickets_user_id_idx'])
      assert.ok(idx.includes(name), name);

    // 본인 기록만 보인다: 다른 사람 행은 읽을 수도, 대신 쓸 수도 없다.
    await db.exec(`set role authenticated; set app.user_id='${USER}';`);
    await db.query(`insert into public.daily_goals(user_id, goal_date, subject, title) values($1, current_date, '수학', '내 목표')`, [USER]);
    await db.query(`insert into public.bookleader_logs(user_id, id, data) values($1, 'l1', '{}')`, [USER]);
    await assert.rejects(db.query(`insert into public.daily_goals(user_id, goal_date, subject, title) values($1, current_date, '수학', '남의 목표')`, [OTHER]));
    await db.exec(`set app.user_id='${OTHER}';`);
    assert.equal((await db.query(`select count(*)::int n from public.daily_goals`)).rows[0].n, 0);
    assert.equal((await db.query(`select count(*)::int n from public.bookleader_logs`)).rows[0].n, 0);
    await db.exec(`set app.user_id='${USER}';`);
    assert.equal((await db.query(`select count(*)::int n from public.daily_goals`)).rows[0].n, 1);
    assert.equal((await db.query(`select count(*)::int n from public.bookleader_logs`)).rows[0].n, 1);
  } finally {
    await db.close();
  }
});
