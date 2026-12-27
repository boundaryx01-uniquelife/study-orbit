import test from 'node:test';
import assert from 'node:assert/strict';
import { parseScore, winnerOf, summarize, monthly, deckStats, reviewDays, unitLabel, ticketSource, ticketDate, kstDate, learnerRecord } from '../public/voca/js/core.js';

test('parseScore accepts only integers within range', () => {
  assert.equal(parseScore('0', 20), 0);
  assert.equal(parseScore(' 20 ', 20), 20);
  for (const bad of ['', '21', '-1', '1.5', 'a', null]) assert.throws(() => parseScore(bad, 20));
});

test('summaries count results and free time per character', () => {
  const characters = [{ id: 'a' }, { id: 'b' }];
  const battles = [
    { id: 1, player_a: 'a', player_b: 'b', score_a: 5, score_b: 3, played_on: '2026-10-31' },
    { id: 2, player_a: 'b', player_b: 'a', score_a: 4, score_b: 4, played_on: '2026-11-01' },
    { id: 3, player_a: 'b', player_b: 'a', score_a: 1, score_b: 2, played_on: '2026-11-29' },
  ];
  assert.equal(winnerOf(battles[0]), 'a');
  assert.equal(winnerOf(battles[1]), null);
  const tickets = [{ battle_id: 1, character_id: 'a', minutes: 10 }, { battle_id: 3, character_id: 'a', minutes: 10 }];
  const uses = [{ character_id: 'a', minutes: 10, used_on: '2026-11-02' }];
  const stats = summarize(characters, battles, tickets, uses);
  assert.deepEqual(stats.get('a'), { win: 2, draw: 1, loss: 0, issued: 20, used: 10, left: 10 });
  assert.deepEqual(stats.get('b'), { win: 0, draw: 1, loss: 2, issued: 0, used: 0, left: 0 });
  assert.deepEqual(monthly(battles, tickets, uses, '2026-11-29', 2), [
    { month: '2026-10', battles: 1, issued: 10, used: 0 },
    { month: '2026-11', battles: 2, issued: 10, used: 10 },
  ]);
  assert.equal(monthly([], [], [], '2026-02-15', 3)[0].month, '2025-12');
  // 취소된 사용은 쓴 시간에 넣지 않는다.
  const withCanceled = [...uses, { character_id: 'a', minutes: 7, used_on: '2026-11-03', canceled_at: '2026-11-04T00:00:00Z' }];
  assert.deepEqual(summarize(characters, battles, tickets, withCanceled).get('a'), { win: 2, draw: 1, loss: 0, issued: 20, used: 10, left: 10 });
  assert.equal(monthly(battles, tickets, withCanceled, '2026-11-29', 2)[1].used, 10);
});

test('deck progress, accuracy and review recommendations', () => {
  const deck = { id: 'd', total_units: 10 };
  const battle = (from, to, score_a, score_b, played_on, deck_id = 'd') =>
    ({ deck_id, unit_from: from, unit_to: to, total: 20, player_a: 'a', player_b: 'b', score_a, score_b, played_on, created_at: `${played_on}T00:00:00Z` });
  const old = [battle(1, 2, 10, 20, '2026-11-01'), battle(2, 3, 18, 12, '2026-11-02'),
    battle(5, 5, 0, 0, '2026-11-02', 'other'), battle(null, null, 0, 0, '2026-11-02')];
  const a = deckStats(deck, old).get('a');
  assert.equal(a.done, 3);
  assert.equal(a.progress, 30);
  assert.equal(a.accuracy, 70);
  assert.equal(a.days.size, 0);
  assert.deepEqual(a.ranges.get('1~2'), { accuracy: 50, latest: 50 });
  assert.deepEqual(a.ranges.get('2~3'), { accuracy: 90, latest: 90 });
  assert.deepEqual(reviewDays(deck, old, ['a','b']), []);
  const single = [...old, battle(2, 2, 10, 20, '2026-11-03')];
  assert.deepEqual(deckStats(deck,single).get('a').days.get(2),{accuracy:50,latest:50});
  assert.deepEqual(reviewDays(deck,single,['a','b']),[{day:2,latest:50,characterId:'a'}]);
  const mixed = [...single,battle(1,3,20,20,'2026-11-04')];
  assert.deepEqual(reviewDays(deck,mixed,['a','b']),[{day:2,latest:50,characterId:'a'}]);
  // 실제 단일 Day를 다시 응시해서 80% 이상이면 추천에서 빠진다.
  const retried = [...mixed, battle(2, 2, 16, 20, '2026-11-05')];
  assert.deepEqual(reviewDays(deck, retried, ['a', 'b']), []);
  assert.deepEqual(reviewDays(deck, [], ['a']), []);
  assert.equal(unitLabel(old[0]), 'Day 1~2');
  assert.equal(unitLabel(old[3]), '');
});


test('MASTER award shares balances but not battle records, KST monthly date and cancellation', () => {
  const characters = [{id:'learner'}, {id:'parent'}];
  const battles = [{id:'b',player_a:'learner',player_b:'parent',score_a:10,score_b:7,played_on:'2026-11-30'}];
  const tickets = [
    {battle_id:'b',master_attempt_id:null,character_id:'learner',minutes:10,created_at:'2026-12-01T12:00:00Z'},
    {battle_id:null,master_attempt_id:'m1',character_id:'learner',minutes:10,created_at:'2026-11-30T15:00:00Z'},
    {battle_id:null,master_attempt_id:'m2',character_id:'learner',minutes:10,created_at:'2026-11-30T14:59:59Z'},
  ];
  const uses = [
    {character_id:'learner',minutes:7,used_on:'2026-12-01'},
    {character_id:'learner',minutes:3,used_on:'2026-12-01',canceled_at:'2026-12-01T18:00:00Z'},
  ];
  assert.equal(ticketSource(tickets[0]),'voca');
  assert.equal(ticketSource(tickets[1]),'master');
  assert.equal(ticketDate(tickets[0],battles[0].played_on),'2026-11-30');
  assert.equal(ticketDate(tickets[1]),'2026-12-01');
  assert.equal(ticketDate(tickets[2]),'2026-11-30');
  assert.equal(kstDate('not a date'),'');
  assert.deepEqual(summarize(characters,battles,tickets,uses).get('learner'),{win:1,draw:0,loss:0,issued:30,used:7,left:23});
  assert.deepEqual(monthly(battles,tickets,uses,'2026-12-01',2),[
    {month:'2026-11',battles:1,issued:20,used:0},
    {month:'2026-12',battles:0,issued:10,used:7}
  ]);
});

test('explicit learner streak counts chronological wins, breaks on draw, recomputes after delete/edit', () => {
 const b=(id,date,a,b)=>({id,played_on:date,created_at:date+'T10:00:00Z',player_a:'learner',player_b:'parent',score_a:a,score_b:b,total:10});
 const a=b('1','2026-12-01',10,9),c=b('2','2026-12-02',8,7),d=b('3','2026-12-03',8,8),e=b('4','2026-12-04',9,8);
 assert.equal(learnerRecord([a],null),null);
 assert.deepEqual(learnerRecord([e,d,c,a,c],'learner'),{win:3,draw:1,loss:0,current:1,best:2});
 assert.deepEqual(learnerRecord([e,c,a],'learner'),{win:3,draw:0,loss:0,current:3,best:3});
 assert.deepEqual(learnerRecord([a,c,{...d,score_a:7},e],'learner'),{win:3,draw:0,loss:1,current:1,best:2});
});
