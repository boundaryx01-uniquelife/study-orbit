import test from 'node:test';
import assert from 'node:assert/strict';
import {buildCalendar} from '../public/hub-preview/calendar-core.js';
import {dashboardRange,dashboardSummary} from '../public/hub-preview/dashboard-core.js';
import {dashboardMarkup} from '../public/hub-preview/dashboard-view.js';
const today='2027-01-01',range=dashboardRange(today),prev='2026-12-31';
const evt=(id,date,kind,v={})=>({id,source:'master',date,kind,revision:1,learnerConfirmed:true,subject:'통합과학',durationKind:'unknown',...v});
const make=()=>{
 const sessions=[{id:'r',subject:'수학',minutes:30,started_at:'2027-01-01T09:00:00+09:00'},{id:'r',subject:'수학',minutes:35,started_at:'2027-01-01T09:00:00+09:00',updated_at:'2027-01-01T09:30:00+09:00'},{id:'rprev',subject:'영어',minutes:20,started_at:'2026-12-31T10:00:00+09:00'},{id:'lost',subject:'국어',minutes:null,started_at:'2027-01-01T10:00:00+09:00'}];
 const events=[evt('a',prev,'activity',{durationKind:'timed',segments:[{start:'2026-12-31T23:50:00+09:00',end:'2027-01-01T00:10:00+09:00'}]}),evt('b',today,'activity',{durationKind:'timed',segments:[{start:'2027-01-01T00:05:00+09:00',end:'2027-01-01T00:25:00+09:00'}]}),evt('c',today,'outcome',{assessmentMode:'exam',items:4}),evt('c',today,'outcome',{revision:2,assessmentMode:'exam',items:10}),evt('d',today,'outcome',{items:null}),evt('ignored',today,'activity',{durationKind:'manual',minutes:600,learnerConfirmed:false})];
 const reading=[{id:'b1',data:{readDate:today,pagesRead:20,completed:true,title:'<script>위험</script>'}},{id:'b2',data:{readDate:today,pagesRead:null,completed:false,title:'다른 책'}}];
 const battles=[{id:'v',played_on:today},{id:'v',played_on:today}];
 const teaching=[{id:'t',date:today,score:10,total:10},{id:'t',date:today,score:10,total:10}];
 const rewards=[{id:'m',kind:'earn',source:'MASTER',minutes:10,date:today,pending:true,character_id:null},{id:'v',kind:'earn',source:'VOCA',minutes:10,date:today},{id:'use',kind:'use',source:'VOCA',minutes:40,date:today},{id:'canceled',kind:'earn',source:'MASTER',minutes:300,date:today,canceled_at:'x'}];
 return buildCalendar({...range,sessions,events,reading,battles,teaching,rewards,rewardCoupons:[{id:'legacy',issued_at:'2027-01-01T00:00:00+09:00',issuer:'legacy',label:'책 쿠폰'}]});
};
test('week and month crossing KST midnight: no ambiguous sum, deduplication, source-separated metrics',()=>{
 const s=dashboardSummary(make(),today);
 assert.equal(s.range.weekStart,'2026-12-28');assert.equal(s.range.monthStart,today);
 assert.equal(s.weekly.manual,55);assert.equal(s.monthly.manual,35);
 assert.equal(s.weekly.estimated,35);assert.equal(s.monthly.estimated,25);
 assert.equal(s.weekly.manualUnknown,1);assert.equal(s.monthly.learnerDays,1);
 assert.equal(s.weekly.masterItems,10);assert.equal(s.weekly.masterExamEvents,1);assert.equal(s.weekly.readingPages,20);assert.equal(s.weekly.readingPagesUnknown,true);
 assert.equal(s.weekly.readingBooks,1);assert.equal(s.weekly.vocaBattles,1);assert.equal(s.weekly.teachingAttempts,1);assert.equal(s.weekly.teachingPerfect,1);assert.equal(s.weekly.pending,10);assert.equal(s.weekly.earned,10);assert.equal(s.monthly.coupons,1);
 assert.equal(s.daily.length,7);assert.equal(s.daily.filter(x=>x.future).length,2);
 assert.equal(s.recent.length,5);assert(s.recent.every(r=>r.date<=today));
 const html=dashboardMarkup(s);
 assert.match(html,/이번 주 학습/);assert.match(html,/이번 달 누적/);assert.match(html,/55분/);assert.match(html,/25분/);assert.match(html,/20쪽\*/);assert.doesNotMatch(html,/90분|60분|hub-quick|data-hub-go|<script>위험/);
});
test('missing / failed sources do not produce confident zero',()=>{
 const s=dashboardSummary(make(),today,{master:'down',orbit:'down',bookleader:'down',rewards:'down'});
 assert.equal(s.weekly.manual,null);assert.equal(s.weekly.estimated,null);assert.equal(s.weekly.readingPages,null);assert.equal(s.weekly.earned,null);assert.equal(s.weekly.learnerDays,0);assert.equal(s.weekly.learnerDaysPartial,true);
 const html=dashboardMarkup(s,{master:'down',orbit:'down',bookleader:'down',rewards:'down'});
 assert.match(html,/조회 불가/);assert.doesNotMatch(html,/55분|25분|20쪽/);
});
test('empty data is not actual zero time; future days carry no graph data',()=>{
 const s=dashboardSummary(buildCalendar(range),today);
 const html=dashboardMarkup(s);
 assert.match(html,/기록 없음/);assert.match(html,/아직 오지 않은 날/);assert.equal(s.recent.length,0);
 assert.equal(s.weekly.manualKnown,0);
});
