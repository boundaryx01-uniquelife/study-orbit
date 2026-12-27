import test from 'node:test';
import assert from 'node:assert/strict';
import {vocaSummary} from '../public/hub-preview/voca-summary.js';
const wallet={recipient_id:'student',characters:[{id:'student',name:'학습자'},{id:'parent',name:'보호자'}]};
const b=(id,day,a,b)=>({id,played_on:day,player_a:'student',player_b:'parent',total:10,score_a:a,score_b:b});
test('허브는 명시 지정 학습자만 집계하고 기간 전적과 누적 연승을 구분',()=>{
 const battles=[b('1','2026-12-10',9,8),b('2','2026-12-21',9,8),b('3','2026-12-22',8,8),b('4','2026-12-23',7,6)];
 assert.equal(vocaSummary(battles,{characters:wallet.characters},'2026-12-21','2026-12-24'),null);
 const r=vocaSummary(battles,wallet,'2026-12-21','2026-12-24');assert.deepEqual([r.win,r.draw,r.loss,r.current,r.best],[2,1,0,1,2]);
 const day=vocaSummary(battles,wallet,'2026-12-22','2026-12-22');assert.deepEqual([day.win,day.draw,day.loss],[0,1,0]);
});
