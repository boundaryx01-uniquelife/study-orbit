import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import { PGlite } from '@electric-sql/pglite';

const USER = '10000000-0000-4000-8000-000000000001';
const OTHER = '10000000-0000-4000-8000-000000000002';
const req = n => `30000000-0000-4000-8000-${String(n).padStart(12, '0')}`;

test('voca battle: tickets, balance, retries, deletion and ownership', async () => {
  const db = new PGlite();
  try {
    // Supabase처럼 새 테이블에 기본 권한이 열려 있는 상태에서 시작한다.
    await db.exec(`create schema auth; create role anon; create role authenticated;
      create table auth.users(id uuid primary key);
      create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('app.user_id',true),'')::uuid $$;
      grant usage on schema public, auth to anon, authenticated;
      alter default privileges in schema public grant all on tables to anon, authenticated;
      insert into auth.users values ('${USER}'),('${OTHER}');`);
    const sql = await fs.readFile(new URL('../supabase/migrations/20261129_voca_battle.sql', import.meta.url), 'utf8');
    await db.exec(sql);
    await db.exec(sql); // 다시 실행해도 안전하다.
    const decksSql = await fs.readFile(new URL('../supabase/migrations/20261129_voca_decks.sql', import.meta.url), 'utf8');
    await db.exec(decksSql);
    await db.exec(decksSql);
    const pouchSql = await fs.readFile(new URL('../supabase/migrations/20261129_voca_time_pouch.sql', import.meta.url), 'utf8');
    await db.exec(pouchSql);
    await db.exec(pouchSql);
    await db.exec(`set role authenticated; set app.user_id='${USER}';`);

    const character = async name => (await db.query(
      `insert into public.voca_characters(name,avatar_key,color) values($1,'cat','#56ccf2') returning id`, [name])).rows[0].id;
    const a = await character('하늘'), b = await character('아빠');
    const deck = (await db.query(`insert into public.voca_decks(title,total_units) values('능률보카',30) returning id`)).rows[0].id;
    const battle = async (n, sa, sb, { total = 20, pa = a, pb = b, d = deck, from = 1, to = 3 } = {}) => (await db.query(
      `select public.record_voca_battle($1,$2,$3,$4,'mixed',$5,$6,$7,$8,$9,'2026-11-29') as id`,
      [req(n), d, from, to, total, pa, pb, sa, sb])).rows[0].id;
    const use = async (n, who, minutes) => (await db.query(
      `select public.use_voca_ticket($1,$2,$3,'게임','2026-11-29') as id`, [req(n), who, minutes])).rows[0].id;
    const count = async table => Number((await db.query(`select count(*) c from public.${table}`)).rows[0].c);

    const win = await battle(1, 18, 15);
    assert.equal(await battle(1, 18, 15), win); // 재시도: 중복 발급 없음
    await battle(2, 10, 10); // 무승부
    assert.equal(await count('voca_battles'), 2);
    const tickets = (await db.query('select character_id, minutes from public.voca_tickets')).rows;
    assert.deepEqual(tickets, [{ character_id: a, minutes: 10 }]); // 패자·무승부 발급 없음

    for (const bad of [[3, 21, 0], [3, -1, 0], [3, 1.5, 0], [3, null, 0]]) await assert.rejects(battle(...bad));
    await assert.rejects(battle(3, 1, 0, { pb: a }));
    for (const range of [{ from: 0 }, { to: 31 }, { from: 4, to: 3 }, { from: null }, { d: null }]) await assert.rejects(battle(3, 1, 0, range));
    const saved = (await db.query('select deck_title, unit_from, unit_to from public.voca_battles where id=$1', [win])).rows[0];
    assert.deepEqual(saved, { deck_title: '능률보카', unit_from: 1, unit_to: 3 });
    await assert.rejects(db.query('update public.voca_decks set total_units=2 where id=$1', [deck]), /줄일 수 없습니다/);
    await db.query('update public.voca_decks set total_units=3 where id=$1', [deck]);
    await db.query('update public.voca_decks set total_units=30 where id=$1', [deck]);
    await assert.rejects(db.query(`insert into public.voca_decks(title,total_units,thumbnail_url) values('x',1,'javascript:alert(1)')`));
    await assert.rejects(db.query('delete from public.voca_decks'), /permission denied/);

    await assert.rejects(use(10, b, 10)); // 패자 잔액 0
    await assert.rejects(use(10, a, 20));
    await assert.rejects(use(10, a, -10));
    const used = await use(11, a, 10);
    assert.equal(await use(11, a, 10), used);
    await assert.rejects(use(12, a, 10));
    assert.equal(await count('voca_ticket_uses'), 1);

    await assert.rejects(db.query('select public.delete_voca_battle($1)', [win]), /이미 사용한 티켓/);
    assert.equal(await count('voca_tickets'), 1);

    // 직접 쓰기는 막힌다.
    await assert.rejects(db.query(`insert into public.voca_tickets(user_id,battle_id,character_id) values($1,$2,$3)`, [USER, win, b]), /permission denied/);
    await assert.rejects(db.query('delete from public.voca_ticket_uses'), /permission denied/);
    await assert.rejects(db.query('update public.voca_battles set score_a=0'), /permission denied/);
    await assert.rejects(db.query('delete from public.voca_characters'), /permission denied/);
    await assert.rejects(db.query(`insert into public.voca_characters(user_id,name,avatar_key,color) values($1,'x','cat','#000000')`, [OTHER]), /permission denied/);

    // 타 계정
    await db.exec(`set app.user_id='${OTHER}'`);
    for (const table of ['voca_decks', 'voca_characters', 'voca_battles', 'voca_tickets', 'voca_ticket_uses']) assert.equal(await count(table), 0);
    await assert.rejects(battle(20, 1, 0));
    await assert.rejects(use(21, a, 10));
    await assert.rejects(db.query('select public.cancel_voca_ticket_use($1)', [used]));
    await assert.rejects(db.query('select public.delete_voca_battle($1)', [win]));

    // 로그인 없음
    await db.exec(`set role anon; set app.user_id=''`);
    await assert.rejects(count('voca_battles'), /permission denied/);
    await assert.rejects(battle(22, 1, 0), /permission denied/);

    await db.exec(`set role authenticated; set app.user_id='${USER}'`);
    await db.query('select public.cancel_voca_ticket_use($1)', [used]);
    await db.query('select public.delete_voca_battle($1)', [win]);
    assert.equal(await count('voca_tickets'), 0);
    assert.equal(await count('voca_battles'), 1);

    // 숨긴 캐릭터는 새 대결에 참가할 수 없다.
    await db.query('update public.voca_characters set hidden=true where id=$1', [b]);
    await assert.rejects(battle(23, 1, 0));
    await db.query('update public.voca_characters set hidden=false where id=$1', [b]);
    await db.query('update public.voca_decks set archived=true where id=$1', [deck]);
    await assert.rejects(battle(24, 1, 0), /단어장/);
    // 계정을 지우면 단어장과 대결 기록이 함께 지워진다.
    await db.exec(`reset role; delete from auth.users where id='${USER}'`);
    assert.equal(await count('voca_decks'), 0);
    assert.equal(await count('voca_battles'), 0);
  } finally { await db.close(); }
});

test('voca time pouch: free minutes, soft cancel and balance', async () => {
  const db = new PGlite();
  try {
    await db.exec(`create schema auth; create role anon; create role authenticated;
      create table auth.users(id uuid primary key);
      create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('app.user_id',true),'')::uuid $$;
      grant usage on schema public, auth to anon, authenticated;
      alter default privileges in schema public grant all on tables to anon, authenticated;
      insert into auth.users values ('${USER}'),('${OTHER}');`);
    for (const name of ['battle', 'decks', 'time_pouch']) {
      await db.exec(await fs.readFile(new URL(`../supabase/migrations/20261129_voca_${name}.sql`, import.meta.url), 'utf8'));
    }
    await db.exec(`set role authenticated; set app.user_id='${USER}';`);
    const id = async (sql, args) => (await db.query(sql, args)).rows[0].id;
    const a = await id(`insert into public.voca_characters(name,avatar_key,color) values('하늘','cat','#56ccf2') returning id`);
    const b = await id(`insert into public.voca_characters(name,avatar_key,color) values('아빠','fox','#56ccf2') returning id`);
    const deck = await id(`insert into public.voca_decks(title,total_units) values('보카',30) returning id`);
    for (const n of [1, 2]) await db.query(
      `select public.record_voca_battle($1,$2,1,1,'mixed',20,$3,$4,18,10,'2026-11-29')`, [req(n), deck, a, b]);
    const use = (n, minutes, who = a) => db.query(
      `select public.use_voca_ticket($1,$2,$3,'게임','2026-11-29') as id`, [req(n), who, minutes]).then(r => r.rows[0].id);
    const left = async () => Number((await db.query(
      `select (select coalesce(sum(minutes),0) from public.voca_tickets where character_id=$1)
            - (select coalesce(sum(minutes),0) from public.voca_ticket_uses where character_id=$1 and canceled_at is null) as n`, [a])).rows[0].n);
    const row = async uid => (await db.query('select minutes, canceled_at from public.voca_ticket_uses where id=$1', [uid])).rows[0];
    assert.equal(await left(), 20);

    const seven = await use(10, 7); // 10분 단위가 아니어도 된다.
    assert.equal(await use(10, 7), seven); // 재시도는 같은 기록
    assert.equal(await left(), 13);
    await assert.rejects(use(11, 14), /부족/); // 잔액 초과
    for (const bad of [0, 601, -5, null]) await assert.rejects(use(12, bad), /1~600/);
    await assert.rejects(db.query(`update public.voca_ticket_uses set minutes=1`), /permission denied/);
    const rest = await use(13, 13);
    assert.equal(await left(), 0);
    await assert.rejects(use(14, 1), /부족/);

    // 취소는 행을 남기고 시간을 돌려준다.
    await db.query('select public.cancel_voca_ticket_use($1)', [rest]);
    const canceled = await row(rest);
    assert.equal(canceled.minutes, 13);
    assert.ok(canceled.canceled_at);
    assert.equal(await left(), 13);
    assert.equal(Number((await db.query('select count(*) c from public.voca_ticket_uses')).rows[0].c), 2);
    await db.query('select public.cancel_voca_ticket_use($1)', [rest]); // 두 번째는 아무 일 없음
    assert.deepEqual(await row(rest), canceled);
    assert.equal(await left(), 13);
    await assert.rejects(db.query('select public.cancel_voca_ticket_use($1)', [req(99)]), /찾을 수 없습니다/);

    // 취소된 사용은 대결 삭제 검사에도 세지 않는다. 한 판 지운 뒤 남은 20-10=10 안에서만 쓸 수 있다.
    const battles = (await db.query('select id from public.voca_battles order by created_at')).rows;
    await db.query('select public.delete_voca_battle($1)', [battles[0].id]);
    await assert.rejects(db.query('select public.delete_voca_battle($1)', [battles[1].id]), /이미 사용한 티켓/);
    await db.query('select public.cancel_voca_ticket_use($1)', [seven]);
    await db.query('select public.delete_voca_battle($1)', [battles[1].id]);
    assert.equal(await left(), 0);

    await db.exec(`set app.user_id='${OTHER}'`);
    await assert.rejects(db.query('select public.cancel_voca_ticket_use($1)', [seven]), /찾을 수 없습니다/);
    await db.exec(`set app.user_id='${USER}'`);
  } finally { await db.close(); }
});
