import test from 'node:test';
import assert from 'node:assert/strict';
import {buildCalendar} from '../public/hub-preview/calendar-core.js';
import {expandMonth,freezeMonth} from '../public/hub-preview/core.js';

const master=(id,date,segments,extra={})=>({id,source:'master',kind:'activity',subject:'통합과학',mode:'self',date,durationKind:'timed',segments:segments.map(([start,end])=>({start,end})),revision:1,...extra});
const outcome=(id,date,standard,extra={})=>({id,source:'master',kind:'outcome',subject:'통합과학',date,standard,items:1,correct:1,wrong:0,written:0,revision:1,durationKind:'unknown',...extra});
const std='10통과1-01-01';
test('KST clipping and overlap union, deduped MASTER outcomes by standard, no reward/plans/time for unknown',()=>{
 const events=[
  master('m1','2026-12-31',[['2026-12-31T14:50:00Z','2026-12-31T15:10:00Z']]),
  master('m2','2027-01-01',[['2027-01-01T00:05:00+09:00','2027-01-01T00:20:00+09:00']]),
  master('m2','2027-01-01',[['2027-01-01T00:05:00+09:00','2027-01-01T00:20:00+09:00']]),
  master('m3','2027-01-01',[['2027-01-01T00:40:00+09:00','2027-01-01T00:41:00+09:00']]),
  master('midnight','2027-01-01',[['2027-01-01T23:50:00+09:00','2027-01-02T00:00:00+09:00']]),
  master('unassigned','2027-01-01',[['2027-01-01T12:00:00+09:00','2027-01-01T13:00:00+09:00']],{learnerConfirmed:false}),
  master('bad','2027-01-01',[['2027-01-01T12:00:00','2027-01-01T13:00:00']]),
  outcome('o1','2027-01-01',std),outcome('o2','2027-01-01',std,{correct:0,wrong:1}),
  outcome('o2','2027-01-01',std,{correct:1,wrong:0,revision:2}),
  outcome('o3','2027-01-01','10통과1-01-02',{correct:0,written:1}),
  outcome('deleted','2027-01-01',std),outcome('deleted','2027-01-01',std,{revision:2,deleted:true}),
  {id:'reward1',source:'master',kind:'reward',date:'2027-01-01',durationKind:'manual',minutes:10},
  {id:'plan1',source:'academy',kind:'plan',date:'2027-01-01',durationKind:'manual',minutes:120}
 ];
 const days=buildCalendar({start:'2026-12-30',end:'2027-01-03',events,curriculum:[{code:std,topic:'시간과 공간'}]});
 assert.deepEqual(Object.keys(days),['2026-12-30','2026-12-31','2027-01-01','2027-01-02','2027-01-03']);
 assert.equal(days['2026-12-31'].measuredMinutes,10);
 assert.deepEqual([days['2026-12-31'].actual[0].from,days['2026-12-31'].actual[0].to],['23:50','24:00']);
 const day=days['2027-01-01'];
 assert.equal(day.measuredMinutes,31);assert.equal(day.manualMinutes,0);assert.equal(days['2027-01-02'].measuredMinutes,0);
 const timed=day.actual.filter(x=>x.durationKind==='timed');
 assert.deepEqual(timed.map(x=>[x.from,x.to,x.minutes]),[['00:00','00:20',20],['00:40','00:41',1],['23:50','24:00',10]]);
 assert(timed.every(x=>x.note.includes('추정')));
 const outcomes=day.actual.filter(x=>x.kind==='outcome');assert.equal(outcomes.length,2);
 const g=outcomes.find(x=>x.standard===std);
 assert.equal(g.title,'시간과 공간');assert.equal(g.items,2);assert.equal(g.correct,2);assert.equal(g.wrong,0);assert.equal(g.minutes,null);assert.equal(g.from,undefined);
 assert.equal(day.masterItems,3);assert.equal(day.planned.length,0);
 assert.equal(day.masterDurationUnknown,1);assert.equal(day.actual.find(x=>x.id==='master-unmeasured:bad').minutes,null);
 assert.equal(day.actual.length,6);assert.equal(days['2027-01-02'].actual.length,0);
});

test('recorded ORBIT time without verification; readings, games, parent scores and missing metrics remain separate',()=>{
 const sessions=[
  {id:'s1',subject:'수학',minutes:25,started_at:'2026-12-31T14:50:00Z',ended_at:'2026-12-31T15:30:00Z'},
  {id:'s1',subject:'수학',minutes:25,started_at:'2026-12-31T14:50:00Z',ended_at:'2026-12-31T15:30:00Z'},
  {id:'s2',subject:'영어',minutes:12,created_at:'2026-12-31T17:00:00Z'},
  {id:'s3',subject:'영어',minutes:null,created_at:'2026-12-31T18:00:00Z',ended_at:'2026-12-31T18:30:00Z'},
  {id:'s4',subject:'국어',minutes:0,started_at:'2027-01-01T08:00:00+09:00'},
  {id:'s5',subject:'역사',minutes:'',created_at:'2027-01-01T09:00:00+09:00'},
  {id:'missing-date',subject:'과학',minutes:99}
 ];
 const reading=[
  {id:'r1',data:{readDate:'2027-01-01',title:'책',pagesRead:25,completed:true}},
  {id:'r1',data:{readDate:'2027-01-01',title:'책',pagesRead:25,completed:true}},
  {id:'r2',data:{readDate:'2027-01-01',title:'미완독',pagesRead:7,completed:false,readTime:'13:30'}},
  {id:'r3',data:{readDate:'2027-01-01',title:'옛 기록'}},
  {id:'r4',data:{readDate:'not-a-date',pagesRead:100,completed:true}}
 ];
 const battles=[{id:'b1',played_on:'2027-01-01',total:100},{id:'b1',played_on:'2027-01-01',total:100},{id:'b2',played_on:'2027-01-01',total:20}];
 const teaching=[{id:'t1',date:'2027-01-01',score:10,timeGranted:true,minutesGranted:10},{id:'t1',date:'2027-01-01',score:10},{id:'t2',date:'2027-01-01',score:9,status:'complete'},{id:'open',date:'2027-01-01',status:'open'}];
 const events=[master('m','2027-01-01',[['2027-01-01T02:00:00+09:00','2027-01-01T02:05:00+09:00']]),
  {id:'s2',source:'orbit',kind:'activity',subject:'영어',date:'2027-01-01',durationKind:'manual',minutes:12,revision:1},
  {id:'sOld',source:'orbit',kind:'activity',subject:'수학',date:'2027-01-01',durationKind:'manual',minutes:11,revision:1,learnerConfirmed:false},
  {id:'b-reward',source:'voca',kind:'reward',date:'2027-01-01',durationKind:'manual',minutes:90}
 ];
 const days=buildCalendar({start:'2026-12-31',end:'2027-01-01',sessions,reading,battles,teaching,events});
 assert.equal(days['2026-12-31'].manualMinutes,25);assert.equal(days['2026-12-31'].measuredMinutes,0);
 const cross=days['2026-12-31'].actual[0];assert.deepEqual([cross.from,cross.to,cross.toDate,cross.minutes],['23:50','00:30','2027-01-01',25]);
 const day=days['2027-01-01'];assert.equal(day.manualMinutes,12);assert.equal(day.manualUnknown,2);assert.equal(day.measuredMinutes,5);
 assert.equal(day.readingLogs,3);assert.equal(day.readingPages,32);assert.equal(day.readingBooks,1);
 assert.equal(day.readingBooksUnknown,1);assert.equal(day.readingPagesUnknown,1);
 assert.equal(day.vocaBattles,2);assert.equal(day.teachingAttempts,2);assert.equal(day.masterItems,0);
 const s2=day.actual.find(x=>x.id==='orbit:s2');assert.equal(s2.minutes,12);assert.equal(s2.from,undefined);assert(s2.note.includes('시작 시각 없음'));
 const s3=day.actual.find(x=>x.id==='orbit:s3');assert.equal(s3.minutes,null);assert.equal(s3.from,undefined);assert.equal(s3.to,'03:30');
 assert.equal(day.actual.find(x=>x.id==='orbit:s4').minutes,0);assert.equal(day.actual.find(x=>x.id==='orbit:s5').minutes,null);
 const r3=day.actual.find(x=>x.id==='bookleader:r3');assert.equal(r3.pages,null);assert.equal(r3.books,null);assert.equal(r3.minutes,null);assert.equal(r3.from,undefined);
 const game=day.actual.find(x=>x.source==='voca');assert.equal(game.unassigned,true);assert.equal(game.count,2);assert.equal(game.minutes,null);assert.equal(game.items,undefined);
 const parent=day.actual.filter(x=>x.source==='teaching');assert.deepEqual(parent.map(x=>x.score).sort(),[10,9]);assert(parent.every(x=>x.total===10&&x.minutes===null&&!('minutesGranted' in x)));
 assert(!day.actual.some(x=>x.kind==='reward'||x.id==='missing-date'));
});

test('frozen origin-month cross-month moves and cancellation, including distant January to March and frozen target',()=>{
 const rules=[{id:'math',weekdays:[1],subject:'수학',title:'수학 학원',start:'18:00',end:'20:00'},{id:'science',weekdays:[3],subject:'과학',title:'과학 학원',start:'15:00',end:'16:00'}];
 const janExceptions=[{key:'math:2027-01-04',status:'cancelled'},{key:'math:2027-01-11',status:'moved',date:'2027-03-03',start:'10:00',end:'11:00'}];
 const janFrozen=freezeMonth('2027-01',rules,janExceptions,'2026-12-31T12:00:00Z');
 const marFrozen=freezeMonth('2027-03',rules,[],'2027-02-28T12:00:00Z');
 const laterRules=rules.filter(r=>r.id!=='math').map(r=>({...r,title:'새 과학'}));
 const exceptions=[{key:'science:2027-02-03',status:'moved',date:'2027-03-03',start:'12:00',end:'13:00'},{key:'science:2027-03-03',status:'cancelled'}];
 const schedule={rules:laterRules,exceptions,frozenByMonth:{'2027-01':janFrozen,'2027-03':marFrozen}};
 const copy=JSON.stringify(schedule),days=buildCalendar({start:'2027-03-01',end:'2027-03-07',schedule});
 const planned=days['2027-03-03'].planned;
 assert.deepEqual(planned.map(x=>[x.key,x.start,x.status,x.frozen,x.sourceMonth,x.crossMonth]),[
  ['math:2027-01-11','10:00','moved',true,'2027-01',true],['science:2027-02-03','12:00','moved',false,'2027-02',true],
  ['science:2027-03-03','15:00','planned',true,'2027-03',false]
 ]);
 assert.equal(planned[0].sourceDate,'2027-01-11');assert.equal(planned[0].title,'수학 학원');assert.equal(planned[2].title,'과학 학원');
 assert.equal(days['2027-03-03'].measuredMinutes,0);assert.equal(days['2027-03-03'].manualMinutes,0);assert.equal(days['2027-03-03'].actual.length,0);
 assert.equal(JSON.stringify(schedule),copy);
 const jan=buildCalendar({start:'2027-01-01',end:'2027-01-31',schedule}),jPlan=Object.values(jan).flatMap(x=>x.planned);
 assert.equal(jan['2027-01-04'].planned.find(x=>x.key.startsWith('math')).status,'cancelled');
 assert(!jPlan.some(x=>x.key==='math:2027-01-11'));assert.equal(new Set(jPlan.map(x=>x.key)).size,jPlan.length);
 const all=buildCalendar({start:'2027-02-26',end:'2027-03-04',schedule});assert.deepEqual(all['2027-03-03'].planned,planned);
 assert(expandMonth('2027-02',laterRules,exceptions).some(x=>x.date==='2027-03-03'&&x.crossMonth===true));
});

test('month and range validation; adjacent distinct subjects do not claim overlap',()=>{
 assert.equal(Object.keys(buildCalendar({start:'2028-02-01',end:'2028-02-29'})).length,29);
 assert.throws(()=>buildCalendar({start:'2027-02-30',end:'2027-03-01'}),/invalid calendar date range/);
 assert.throws(()=>buildCalendar({start:'2027-03-02',end:'2027-03-01'}),/invalid calendar date range/);
 const x=buildCalendar({start:'2027-03-01',end:'2027-03-01',events:[
  master('a','2027-03-01',[['2027-03-01T10:00:00+09:00','2027-03-01T10:10:00+09:00']],{subject:'통합과학'}),
  master('b','2027-03-01',[['2027-03-01T10:10:00+09:00','2027-03-01T10:20:00+09:00']],{subject:'물리'})
 ]});
 assert.equal(x['2027-03-01'].measuredMinutes,20);
 assert.deepEqual(x['2027-03-01'].actual.map(z=>z.subject),['통합과학','물리']);
 assert.deepEqual(x['2027-03-01'].planned,[]);
});

test('assessment and earned reward signals remain separate from learning minutes',()=>{
 const date='2027-01-01',end='2027-01-02';
 const days=buildCalendar({start:date,end,events:[
  master('a',date,[['2027-01-01T00:00:00+09:00','2027-01-01T00:05:00+09:00']]),
  outcome('practice',date,std,{assessmentMode:'practice'}),
  outcome('exam',date,std,{assessmentMode:'exam',items:10,correct:8,wrong:2}),
  outcome('exam2',date,std,{assessmentMode:'exam',items:1,revision:1}),
  outcome('exam2',date,std,{assessmentMode:'exam',items:1,revision:2,deleted:true}),
  {id:'wrong-reward-event',source:'master',kind:'reward',date,durationKind:'manual',minutes:100}
 ],sessions:[{id:'s1',subject:'수학',minutes:0,date},{id:'s2',subject:'영어',minutes:null,date}],
 battles:[{id:'b',played_on:date}],teaching:[{id:'t',date,status:'complete',score:10,timeGranted:true,minutesGranted:10},{id:'open',date,status:'open'}],
 rewards:[
  {id:'m',kind:'earn',source:'MASTER',date,minutes:10,character_id:null,pending:true},
  {id:'m',kind:'earn',source:'MASTER',date,minutes:10,character_id:null,pending:true},
  {id:'v',kind:'earn',source:'VOCA',date,minutes:10,character_id:'a',pending:false},
  {id:'use',kind:'use',source:'사용',date:end,minutes:7,canceled_at:null},
  {id:'cancel-use',kind:'use',source:'사용',date:end,minutes:9,canceled_at:'2027-01-02T12:00:00Z'},
  {id:'cancel-earn',kind:'earn',source:'VOCA',date:end,minutes:99,canceled_at:'2027-01-02T12:00:00Z'}
 ],
 rewardCoupons:[
  {id:'old-parent',issuer:'master_teaching',label:'예전쿠폰',issued_at:'2026-12-31T15:00:00Z',status:'used'},
  {id:'book',issuer:'bookleader',label:'독서쿠폰',issued_at:'2026-12-31T15:30:00Z',status:'approved'},
  {id:'invalid',issuer:'bookleader',issued_at:'not-a-date'}
 ]});
 const d=days[date];
 assert.equal(d.measuredMinutes,5);assert.equal(d.manualKnown,1);assert.equal(d.manualMinutes,0);assert.equal(d.manualUnknown,1);
 assert.equal(d.masterItems,11);assert.equal(d.masterExamEvents,1);assert.equal(d.masterExamItems,10);
 assert.equal(d.vocaBattles,1);assert.equal(d.teachingAttempts,1);
 assert.equal(d.rewardEarns.length,2);assert.equal(d.earnedMinutes,20);assert.equal(d.pendingMinutes,10);
 assert.equal(d.rewardCoupons.length,2);assert.deepEqual(d.rewardCoupons.map(c=>c.source),['MASTER 기존 쿠폰','북리더']);
 assert(!d.actual.some(x=>x.kind==='reward'||x.id==='m'||x.id==='v'||x.id==='old-parent'));
 const noEarn=days[end];assert.equal(noEarn.rewardEarns.length,0);assert.equal(noEarn.rewardCoupons.length,0);
 assert.equal(noEarn.masterExamEvents,0);assert.equal(noEarn.manualKnown,0);
});
