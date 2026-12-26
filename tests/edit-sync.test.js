import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import { PGlite } from '@electric-sql/pglite';

const USER = '10000000-0000-4000-8000-000000000001';
const OTHER = '10000000-0000-4000-8000-000000000002';
const BOOK = '20000000-0000-4000-8000-000000000001';
const id = n => `30000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const read = async name => (await fs.readFile(new URL(`../supabase/${name}`, import.meta.url), 'utf8')).replace(/create extension if not exists pgcrypto;/gi, '');
const MIGRATION = 'migrations/20261203_orbit_edit_sync_session.sql';

async function setup() {
  const db = new PGlite();
  await db.exec(`create schema auth; create role anon; create role authenticated;
    create table auth.users(id uuid primary key);
    create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('app.user_id',true),'')::uuid $$;
    grant usage on schema public, auth to anon, authenticated;
    alter default privileges in schema public grant all on tables to anon, authenticated;
    insert into auth.users values ('${USER}'),('${OTHER}');`);
  await db.exec(await read('schema.sql'));
  const files = (await fs.readdir(new URL('../supabase/migrations/', import.meta.url))).filter(f => f.endsWith('.sql')).sort();
  for (const f of files) await db.exec(await read(`migrations/${f}`));
  await db.exec(`grant select,insert,update,delete on all tables in schema public to authenticated;
    insert into public.books(id,user_id,title,total_pages) values('${BOOK}','${USER}','책',500);
    set role authenticated; set app.user_id='${USER}';`);
  return db;
}
const record = (db, n, o = {}) => db.query(
  `select public.record_book_progress($1,$2,$3,$4,$5,$6,'',0,null,$7,$8,'수학') as id`,
  [BOOK, id(n), o.date ?? '2026-09-15', o.solved ?? 0, o.wrong ?? 0, o.minutes ?? 0, o.start ?? null, o.end ?? null]);
const edit = (db, logId, date, solved, wrong, minutes) =>
  db.query(`select public.update_book_progress($1,$2,$3,$4,$5,'수정',0,null)`, [logId, date, solved, wrong, minutes]);
const iso = d => new Date(d).toISOString();
const count = async (db, table) => (await db.query(`select count(*)::int n from public.${table}`)).rows[0].n;

test('수정하면 연결된 세션의 분·풀이·오답과 시작/종료 시각이 따라 바뀐다', async () => {
  const db = await setup();
  try {
    const { rows: [{ id: logId }] } = await record(db, 1, { solved: 10, wrong: 2, minutes: 30, start: '2026-09-15T01:00:00Z', end: '2026-09-15T01:30:00Z' });
    await edit(db, logId, '2026-09-16', 20, 4, 45);
    const s = (await db.query('select * from public.study_sessions')).rows[0];
    assert.equal(s.minutes, 45); assert.equal(s.solved_count, 20); assert.equal(s.wrong_count, 4);
    assert.equal(iso(s.started_at), '2026-09-16T01:00:00.000Z');
    assert.equal(iso(s.ended_at), '2026-09-16T01:45:00.000Z');

    // 분은 그대로, 날짜만 -2일: 간격 유지
    await edit(db, logId, '2026-09-14', 20, 4, 45);
    const t = (await db.query('select * from public.study_sessions')).rows[0];
    assert.equal(iso(t.started_at), '2026-09-14T01:00:00.000Z');
    assert.equal(iso(t.ended_at), '2026-09-14T01:45:00.000Z');
  } finally { await db.close(); }
});

test('타이머 없는 기록은 세션 없이도 수정되고 책 누적치가 재계산된다', async () => {
  const db = await setup();
  try {
    const { rows: [{ id: logId }] } = await record(db, 1, { solved: 10, wrong: 2, minutes: 20 });
    assert.equal(await count(db, 'study_sessions'), 0);
    await edit(db, logId, '2026-09-16', 7, 1, 25);
    const b = (await db.query('select * from public.books')).rows[0];
    assert.equal(b.solved_count, 7); assert.equal(b.wrong_count, 1); assert.equal(b.total_minutes, 25);
  } finally { await db.close(); }
});

test('다른 사용자는 남의 기록을 수정하지 못한다', async () => {
  const db = await setup();
  try {
    const { rows: [{ id: logId }] } = await record(db, 1, { solved: 5, minutes: 10, start: '2026-09-15T01:00:00Z', end: '2026-09-15T01:10:00Z' });
    await db.exec(`set app.user_id='${OTHER}'`);
    await assert.rejects(edit(db, logId, '2026-09-16', 1, 0, 1));
    await db.exec(`set app.user_id='${USER}'`);
    assert.equal((await db.query('select * from public.study_sessions')).rows[0].minutes, 10);
  } finally { await db.close(); }
});

test('삭제하면 연결 세션도 함께 지워진다', async () => {
  const db = await setup();
  try {
    const { rows: [{ id: logId }] } = await record(db, 1, { solved: 5, minutes: 10, start: '2026-09-15T01:00:00Z', end: '2026-09-15T01:10:00Z' });
    assert.equal(await count(db, 'study_sessions'), 1);
    await db.query('select public.delete_book_progress($1)', [logId]);
    assert.equal(await count(db, 'study_sessions'), 0);
    assert.equal(await count(db, 'book_progress_logs'), 0);
  } finally { await db.close(); }
});

test('새 마이그레이션을 두 번 실행해도 오류가 없다', async () => {
  const db = await setup();
  try {
    await db.exec('reset role;');
    await db.exec(await read(MIGRATION));
    await db.exec(await read(MIGRATION));
  } finally { await db.close(); }
});
