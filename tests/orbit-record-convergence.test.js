import test from 'node:test';
import assert from 'node:assert/strict';
import {buildCalendar} from '../public/hub-preview/calendar-core.js';
import {dashboardRange,dashboardSummary,summarizeDays} from '../public/hub-preview/dashboard-core.js';
import {dashboardMarkup} from '../public/hub-preview/dashboard-view.js';
import {calendarMarkup} from '../public/hub-preview/calendar-view.js';
import compact from '../public/hub-preview/master-curriculum.js';
import data from '../public/master/data.js';
const today='2026-12-27',range=dashboardRange(today);
test('same day 25m timer plus 45m completed homework, 15 solved and 2 wrong; linked log time once',()=>{
 const days=buildCalendar({...range,
 sessions:[{id:'s',subject:'수학',mode:'self',minutes:25,started_at:today+'T14:10:00+09:00'}],
 academy:[{id:'a',subject:'영어',title:'학원 숙제',is_done:true,minutes:45,completed_at:today+'T16:00:00+09:00',due_date:'2026-12-26'},{id:'todo',is_done:false,due_date:today,minutes:80}],
 books:[{id:'b',subject:'수학',title:'수학 문제집'}],bookLogs:[{id:'l',study_session_id:'s',book_id:'b',log_date:today,minutes:25,solved_count:15,wrong_count:2}],
 goals:[{id:'g1',goal_date:today,subject:'수학',title:'목표',is_done:false},{id:'g2',goal_date:today,subject:'영어',title:'완료 목표',is_done:true}]
 });
 const sum=dashboardSummary(days,today);
 assert.equal(sum.today.manualMinutes,70);assert.equal(days['2026-12-26'].manualMinutes,0);
 assert.equal(sum.weekly.manual,70);assert.equal(sum.monthly.manual,70);assert.equal(sum.weekly.bookSolved,15);assert.equal(sum.weekly.bookWrong,2);
 assert.equal(sum.weekly.academyDone,1);assert.equal(sum.weekly.goalDone,1);assert.equal(sum.weekly.goalTotal,2);assert.equal(sum.today.actual.length,3);
 const markup=dashboardMarkup(sum,{}, {timerActive:true});assert.match(markup,/70분/);assert.match(markup,/15문제/);assert.match(markup,/공부 이어하기/);
 const day=calendarMarkup({byDay:days,focus:today,showDetail:true});assert.match(day,/70분/);assert.match(day,/풀이 15문제/);
 const partial=summarizeDays(Object.values(days),{academy:'down'});assert.equal(partial.manual,null);assert.equal(partial.academyDone,null);
});
test('direct book record time retained, missing linkage never duplicated',()=>{
 const days=buildCalendar({...range,bookLogs:[{id:'l',log_date:today,minutes:20,solved_count:4,wrong_count:0},{id:'m',log_date:today,minutes:30,solved_count:3,wrong_count:1,study_session_id:'unavailable'}]});
 assert.equal(days[today].manualMinutes,20);assert.equal(days[today].bookSolved,7);assert.equal(days[today].manualKnown,1);
});
test('home compact curriculum exactly matches MASTER topics',()=>assert.deepEqual(compact,data.curriculum.map(({code,topic})=>({code,topic}))));
