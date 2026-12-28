import test from 'node:test';
import assert from 'node:assert/strict';
import { aggregateLogs, calculateStreakWindow, continuationDefaults } from '../apps/bookleader/src/utils/scoring.js';

test('같은 제목의 여러 세션은 횟수로, 완료 제목은 중복 없이 집계한다', () => {
  const logs = [{title:'책',category:'과학',pagesRead:10,completed:false},{title:'책',category:'과학',pagesRead:15,completed:true},{title:'책',category:'과학',pagesRead:20,completed:true}];
  const a=aggregateLogs(logs);
  assert.equal(a.completedCount,1);
  assert.equal(a.byCategory.과학,3);
  assert.equal(a.totalPages,45);
});
test('이어 읽기: 최신 세션의 명확한 총 페이지와 끝 쪽만 채운다', () => {
  const first={title:'책',category:'과학',totalPages:100,endPage:25,readDate:'2026-12-25'};
  const last={...first,endPage:45,readDate:'2026-12-26'};
  assert.deepEqual(continuationDefaults([first,last],'책'),{title:'책',category:'과학',totalPages:100,startPage:46});
  assert.deepEqual(continuationDefaults([first,{...last,totalPages:120}],'책'),{title:'책',category:'과학',totalPages:'',startPage:''});
  assert.equal(continuationDefaults([first,{...last,completed:true}],'책'),null);
  assert.equal(continuationDefaults([{title:'책',category:'과학',pages:30,readDate:'2026-12-27'}],'책').startPage,'');
});

import { computeEligible, unclaimedReward } from '../apps/bookleader/src/utils/rewards.js';
import { addDaysKey } from '../apps/bookleader/src/utils/kst.js';
test('streak reward identity stays unchanged across midnight before new reading', () => {
  const logs = ['2026-12-25','2026-12-26','2026-12-27'].map(readDate => ({readDate}));
  const w1=calculateStreakWindow(logs,'2026-12-27'), w2=calculateStreakWindow(logs,'2026-12-28');
  assert.deepEqual(w1,{days:3,end:'2026-12-27'});
  assert.deepEqual(w2,w1);
  const bonus=({days,end})=>computeEligible(0,0,days,end).bonuses[0];
  const first=bonus(w1);
  assert.equal(first.id,'streak_3_2026-12-25');
  assert.equal(bonus(w2).id,first.id);
  assert.equal(bonus(calculateStreakWindow([...logs,{readDate:'2026-12-28'}],'2026-12-28')).id,first.id);
  assert.equal(unclaimedReward(first,new Set(['streak_3_2026-12-26'])),false);
  assert.equal(unclaimedReward(first,new Set([first.id])),false);
  assert.equal(unclaimedReward(first,new Set()),true);
  assert.equal(unclaimedReward({id:'pts_1'},new Set(['pts_2'])),true);
  const thirty=Array.from({length:30},(_,i)=>({readDate:addDaysKey('2026-11-28',i)}));
  const w=calculateStreakWindow(thirty,'2026-12-28');
  assert.deepEqual(w,{days:30,end:'2026-12-27'});
  const earned=computeEligible(0,0,w.days,w.end);
  assert.equal(earned.tickets[0].id,'streak_30_2026-11-28');
  assert.equal(unclaimedReward(earned.tickets[0],new Set(['streak_30_2026-11-29'])),false);
  assert.equal(calculateStreakWindow(thirty,'2026-12-29').days,0);
});
test('historical numeric strings aggregate as integers, invalid counts do not inflate totals', () => {
  const logs=[{pagesRead:'12',score:'15'},{pagesRead:3,score:6},{pagesRead:-5,score:-1},{pagesRead:'x',score:'bad'},{pagesRead:1.5,score:2.5}];
  assert.equal(aggregateLogs(logs).totalPages,15);
  assert.equal(aggregateLogs(logs).totalScore,21);
});

test('corrupt reward totals do not attempt excessive or negative ticket allocation',()=>{
  for(const [score,baseline] of [[Infinity,0], [1,-1], [Number.MAX_SAFE_INTEGER,0]]) assert.equal(computeEligible(score,baseline,3,'2026-12-27').invalid,true);
});
