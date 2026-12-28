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

test('historical standalone study problem counts are included once beside linked and direct book logs',()=>{
 const old='2026-12-08',yesterday='2026-12-26';
 const days=buildCalendar({...range,sessions:[
  {id:'historic-direct',subject:'과학',minutes:21,started_at:old+'T12:00:00+09:00',solved_count:12,wrong_count:2},
  {id:'today-direct',subject:'수학',minutes:35,started_at:today+'T12:00:00+09:00',solved_count:18,wrong_count:1},
  {id:'linked',subject:'영어',minutes:40,started_at:today+'T13:00:00+09:00',solved_count:20,wrong_count:4},
  {id:'different-date-link',subject:'수학',minutes:8,started_at:today+'T14:00:00+09:00',solved_count:5,wrong_count:1},
  {id:'time-only',subject:'과학',minutes:10,started_at:today+'T15:00:00+09:00',solved_count:0,wrong_count:0},
  {id:'legacy-missing',subject:'영어',minutes:12,started_at:today+'T16:00:00+09:00'}
 ],bookLogs:[
  {id:'linked-booklog',log_date:today,study_session_id:'linked',minutes:40,solved_count:20,wrong_count:4},
  {id:'different-date-booklog',log_date:yesterday,study_session_id:'different-date-link',minutes:8,solved_count:5,wrong_count:1},
  {id:'book-direct',log_date:today,minutes:15,solved_count:9,wrong_count:0}
 ]});
 const s=dashboardSummary(days,today),d=days[today];
 assert.equal(s.weekly.problemSolved,52);assert.equal(s.weekly.problemWrong,6);
 assert.equal(s.monthly.problemSolved,64);assert.equal(s.monthly.problemWrong,8);
 assert.equal(s.weekly.bookSolved,34);assert.equal(s.monthly.bookSolved,34);
 assert.equal(s.today.sessionSolved,18);assert.equal(d.bookSolved,29);
 assert.equal(d.manualMinutes,120); // 35 + 40 + 8 + 10 + 12 + 15
 assert.equal(d.actual.find(a=>a.id==='orbit:today-direct').items,18);
 assert.equal(d.actual.find(a=>a.id==='orbit:linked').items,undefined);
 assert.equal(d.actual.find(a=>a.id==='orbit:time-only').items,undefined);
 assert.equal(d.actual.find(a=>a.id==='orbit:legacy-missing').items,undefined);
 assert.equal(d.actual.find(a=>a.id==='orbit:different-date-link').items,undefined);
 const markup=dashboardMarkup(s,{});assert.match(markup,/ORBIT 문제 풀이/);assert.match(markup,/52문제/);assert.match(markup,/64문제/);
 const details=calendarMarkup({byDay:days,focus:today,showDetail:true});assert.match(details,/풀이 18문제/);assert.match(details,/오답 1문제/);
 assert.equal(summarizeDays(Object.values(days),{booklog:'down'}).problemSolved,null);
 assert.equal(summarizeDays(Object.values(days),{orbit:'down'}).problemWrong,null);
});

test('zero-default time-only rows are not mislabeled as known problems; partial legacy counts are honest',()=>{
 const days=buildCalendar({...range,sessions:[
  {id:'default-zero',subject:'수학',minutes:10,started_at:today+'T12:00:00+09:00',solved_count:0,wrong_count:0},
  {id:'absent',subject:'영어',minutes:3,started_at:today+'T13:00:00+09:00'}
 ]});
 let s=dashboardSummary(days,today);assert.equal(s.weekly.problemKnown,false);assert.equal(s.weekly.problemUnknown,false);
 assert.equal(s.weekly.problemSolved,0);
 const partial=buildCalendar({...range,sessions:[{id:'p',subject:'수학',minutes:10,started_at:today+'T12:00:00+09:00',solved_count:7}]});
 s=dashboardSummary(partial,today);assert.equal(s.weekly.problemSolved,7);assert.equal(s.weekly.problemWrongKnown,false);assert.equal(s.weekly.problemWrongUnknown,true);
 assert.match(dashboardMarkup(s,{}),/ORBIT 문제 오답<\/th><td>미기록/);
});

test('legacy BookLeader pages field is counted and completion rows are labeled as records',()=>{
 const days=buildCalendar({...range,reading:[
  {id:'old',data:{readDate:today,title:'반복 독서',pages:16,completed:true}},
  {id:'repeat',data:{readDate:today,title:'반복 독서',pagesRead:'7',completed:true}},
  {id:'missing',data:{readDate:today,title:'미상',pagesRead:' 잘못된 숫자 ',completed:false}}
 ]});
 const s=dashboardSummary(days,today);
 assert.equal(s.weekly.readingPages,23);assert.equal(s.weekly.readingPagesUnknown,true);
 assert.equal(s.weekly.readingBooks,2);
 const markup=dashboardMarkup(s,{});assert.match(markup,/완독 기록<\/th><td>2건/);
 assert.match(calendarMarkup({byDay:days,focus:today,showDetail:true}),/완독 기록 1건/);
});
