import test from 'node:test';
import assert from 'node:assert/strict';
import {buildCalendar} from '../public/hub-preview/calendar-core.js';
import {freezeMonth,kstDay} from '../public/hub-preview/core.js';
import {calendarMarkup,calendarPeriod} from '../public/hub-preview/calendar-view.js';
const evt=(id,kind,date,more={})=>({id,source:'master',kind,date,updatedAt:'2027-03-05T16:00:00Z',revision:1,learnerConfirmed:true,subject:'통합과학',mode:'self',durationKind:'unknown',...more});
const seg=(start,end)=>({start,end});
test('frozen origin and arbitrary cross-month make-up preserve source snapshot and separate planned/actual',()=>{
 const start='2027-03-01',end='2027-03-07';
 const old=[{id:'archived',title:'1월 과학',subject:'과학',weekdays:[1],start:'16:00',end:'17:00'}];
 const moved=[{key:'archived:2027-01-04',status:'moved',date:'2027-03-03',start:'19:00',end:'20:00'}];
 const frozenJan=freezeMonth('2027-01',old,moved,'2026-12-26T12:00:00Z');
 const rules=[{id:'live',title:'수학',subject:'수학',weekdays:[3],start:'17:00',end:'18:00'}];
 const exceptions=[{key:'live:2027-02-03',status:'moved',date:'2027-03-03',start:'13:00',end:'14:00'},{key:'live:2027-03-03',status:'cancelled'},{key:'live:2027-05-05',status:'moved',date:'2027-03-03',start:'11:00',end:'12:00'}];
 const frozenMarch=freezeMonth('2027-03',rules,exceptions,'2026-12-26T12:00:00Z');
 const schedule={rules,exceptions,frozenByMonth:{'2027-01':frozenJan,'2027-03':frozenMarch}},original=structuredClone(schedule);
 const r=buildCalendar({start,end,schedule}),d=r['2027-03-03'];
 assert.deepEqual(d.planned.map(p=>[p.key,p.status,p.sourceDate,p.frozen,p.crossMonth]),[
  ['live:2027-05-05','moved','2027-05-05',false,true],
  ['live:2027-02-03','moved','2027-02-03',false,true],
  ['live:2027-03-03','cancelled','2027-03-03',true,false],
  ['archived:2027-01-04','moved','2027-01-04',true,true]
 ]);
 assert.equal(d.actual.length,0);assert.equal(d.measuredMinutes,0);assert.equal(d.manualMinutes,0);assert.deepEqual(schedule,original);
});
test('KST rollover, overlapping records, unknown durations, and nonlearner results stay separate',()=>{
 const start='2027-03-05',d='2027-03-06',end='2027-03-07';
 const events=[
  evt('cross','activity',start,{durationKind:'timed',segments:[seg('2027-03-05T14:50:00Z','2027-03-05T15:10:00Z')]}),
  evt('overlap','activity',d,{durationKind:'timed',segments:[seg('2027-03-05T15:05:00Z','2027-03-05T15:15:00Z')]}),
  evt('overlap','activity',d,{revision:2,durationKind:'timed',segments:[seg('2027-03-05T15:05:00Z','2027-03-05T15:20:00Z')]}),
  evt('invalid-local','activity',d,{durationKind:'timed',segments:[seg('2027-03-06T12:00:00','2027-03-06T14:00:00')]}),
  evt('unassigned','activity',d,{learnerConfirmed:false,durationKind:'timed',segments:[seg('2027-03-06T09:00:00+09:00','2027-03-06T10:00:00+09:00')]}),
  evt('plan','plan',d,{durationKind:'manual',minutes:999}),
  evt('reward','reward',d,{durationKind:'timed',segments:[seg('2027-03-06T11:00:00+09:00','2027-03-06T12:00:00+09:00')]}),
  evt('out','outcome',d,{items:1,correct:1,wrong:0,written:0}),
  evt('out','outcome',d,{items:1,correct:1,wrong:0,written:0}),
 ];
 const session={id:'cross',subject:'수학',started_at:'2027-03-05T14:55:00Z',ended_at:'2027-03-05T23:11:00Z',minutes:30,verifiedTimer:true,created_at:'2027-03-05T15:20:00Z'};
 const sessions=[session,{...session,minutes:45,updated_at:'2027-03-05T15:30:00Z'},{id:'unknown',subject:'영어',started_at:null,created_at:'2027-03-05T15:30:00Z',minutes:null}];
 const read={id:'r1',data:{readDate:d,pagesRead:12,completed:true,readTime:'13:00',minutes:800}};
 const reading=[read,read,{id:'r2',data:{readDate:d,readTime:'23:00'}}];
 const battle={id:'v1',played_on:d,total:500,minutes:700};
 const battles=[battle,battle],teaching=[{id:'p1',date:d,score:10,minutesGranted:10,timeGranted:true},{id:'p2',date:d,score:8,status:'open'}];
 const r=buildCalendar({start,end,events,sessions,reading,battles,teaching});
 assert.equal(kstDay('2027-03-05T15:00:00Z'),d);
 assert.equal(r[start].measuredMinutes,10);assert.equal(r[start].manualMinutes,45);
 assert.equal(r[d].measuredMinutes,20);assert.equal(r[d].manualMinutes,0);assert.equal(r[d].actual.find(a=>a.id==='orbit:unknown').minutes,null);
 assert.equal(r[d].masterItems,1);assert.equal(r[d].readingPages,12);assert.equal(r[d].readingPagesUnknown,1);assert.equal(r[d].readingBooks,1);assert.equal(r[d].readingBooksUnknown,1);
 assert.equal(r[d].vocaBattles,1);assert.equal(r[d].teachingAttempts,1);
 assert(r[d].actual.filter(a=>['voca','bookleader','teaching'].includes(a.source)).every(a=>a.minutes===null&&a.durationKind==='unknown'));
 assert.equal(r[start].actual.filter(a=>a.source==='orbit').length,1);assert.equal(r[start].actual.find(a=>a.source==='orbit').durationKind,'manual');
 assert.deepEqual(r[end].actual,[]);assert.throws(()=>buildCalendar({start:'2027-02-30',end:'2027-03-01'}),/invalid calendar/);
});

test('source failures are unknown in calendar markup; successful source text is escaped',()=>{
 const focus='2027-03-03',mode='week';
 const {start,end}=calendarPeriod(mode,focus);
 const reading=[{id:'r',data:{readDate:focus,title:'<script>malicious</script>',pagesRead:12,completed:false}}];
 const byDay=buildCalendar({start,end,reading});
 const html=calendarMarkup({byDay,focus,mode,errors:{orbit:'<b>fail</b>',master:'failure',schedule:'blocked'},today:focus});
 assert.match(html,/id="calendarSourceErrors"/);assert.match(html,/ORBIT: &lt;b&gt;fail&lt;\/b&gt;/);
 assert.match(html,/학원 일정 (?:연결|조회) 실패/);assert.match(html,/ORBIT 기록(?:<\/span>)?\s*<strong>조회 실패<\/strong>/);
 assert.match(html,/MASTER (?:활성|활동) 추정(?:<\/span>)?\s*<strong>조회 실패<\/strong>/);assert.match(html,/읽은 쪽 12쪽/);
 assert.match(html,/&lt;script&gt;malicious&lt;\/script&gt;/);assert(!html.includes('<script>malicious</script>'));
 assert(!/ORBIT 기록(?:<\/span>)?\s*<strong>0분/.test(html));assert(!/MASTER (?:활성|활동) 추정(?:<\/span>)?\s*<strong>0분/.test(html));
});
test('unknown minutes are not displayed as recorded zero',()=>{
 const focus='2027-03-03',mode='week';
 const {start,end}=calendarPeriod(mode,focus);
 const sessions=[{id:'missing-duration',subject:'수학',started_at:'2027-03-03T09:00:00+09:00',ended_at:'2027-03-03T09:30:00+09:00',minutes:null}];
 const events=[evt('missing-activity','activity',focus,{durationKind:'unknown'})];
 const byDay=buildCalendar({start,end,sessions,events});
 assert.equal(byDay[focus].manualUnknown,1);assert.equal(byDay[focus].masterDurationUnknown,1);
 const html=calendarMarkup({byDay,focus,mode,today:focus});
 assert.match(html,/ORBIT 기록(?:<\/span>)?\s*<strong>(?:시간 미기록|—)<\/strong>/);
 assert.match(html,/MASTER (?:활성|활동) 추정(?:<\/span>)?\s*<strong>(?:시간 미기록|—)<\/strong>/);
 assert.match(html,/기록 시각 09:00–09:30/);
 assert(!/ORBIT 기록(?:<\/span>)?\s*<strong>0분/.test(html));assert(!/MASTER (?:활성|활동) 추정(?:<\/span>)?\s*<strong>0분/.test(html));
});

test('compact markers use actual exam and earned rewards, not ordinary practice or spending, and do not merge time',()=>{
 const focus='2027-03-03',mode='week',practice='2027-03-02',spend='2027-03-04';
 const {start,end}=calendarPeriod(mode,focus);
 const events=[
  evt('p','outcome',practice,{assessmentMode:'practice',items:1,correct:1,wrong:0,written:0}),
  evt('e','outcome',focus,{assessmentMode:'exam',items:1,correct:1,wrong:0,written:0}),
  evt('a','activity',focus,{durationKind:'timed',segments:[seg(focus+'T09:00:00+09:00',focus+'T09:20:00+09:00')]}),
 ];
 const sessions=[{id:'s',subject:'수학',started_at:focus+'T09:00:00+09:00',ended_at:focus+'T10:00:00+09:00',minutes:35}];
 const rewards=[
  {id:'p1',kind:'earn',source:'MASTER',date:focus,minutes:10,pending:true,character_id:null},
  {id:'p1',kind:'earn',source:'MASTER',date:focus,minutes:10,pending:true,character_id:null},
  {id:'v',kind:'earn',source:'VOCA',date:focus,minutes:10,character_id:'private-character-id'},
  {id:'spent',kind:'use',source:'사용',date:spend,minutes:20},
 ];
 const rewardCoupons=[{id:'c',issuer:'legacy',label:'간식',status:'used',issued_at:'2027-03-02T15:00:00Z',used_at:'2027-03-04T15:00:00Z'}];
 const byDay=buildCalendar({start,end,events,sessions,rewards,rewardCoupons});
 const d=byDay[focus];assert.equal(d.masterExamItems,1);assert.equal(d.earnedMinutes,20);assert.equal(d.pendingMinutes,10);assert.equal(d.rewardCoupons.length,1);assert.equal(byDay[spend].rewardEarns.length,0);assert.equal(byDay[spend].rewardCoupons.length,0);
 assert.equal(d.manualMinutes,35);assert.equal(d.measuredMinutes,20);
 const html=calendarMarkup({byDay,focus,mode,today:focus});
 const cell=date=>html.split('<button').find(p=>p.includes('data-calendar-day="'+date+'"'))?.split('</button>')[0]||'';
 assert.match(cell(focus),/cal-mark-assessment/);assert.match(cell(focus),/cal-mark-reward/);
 assert.match(cell(focus),/수학/);assert.match(cell(focus),/ORBIT 기록/);assert.match(cell(focus),/35분/);assert.match(cell(focus),/MASTER 추정/);assert.match(cell(focus),/20분/);assert.doesNotMatch(cell(focus),/55분|≈/);assert.match(html,/calendarDayDetails[^>]+hidden/);
 assert(!cell(practice).includes('cal-mark-assessment'));assert(!cell(spend).includes('cal-mark-reward'));
 assert.match(html,/적립 대기|대기/);assert(!html.includes('private-character-id'));
});
