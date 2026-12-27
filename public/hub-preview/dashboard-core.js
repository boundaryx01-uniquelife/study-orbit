// Account-scoped read-only projection. No plans, rewards, parent scores,
// reading pages, or Voca games are converted into learner minutes.
import {datePlus,mondayOf} from './core.js';
import {recordedSources} from './calendar-core.js';
const sum=(rows,key)=>rows.reduce((n,row)=>n+(Number.isFinite(row[key])?row[key]:0),0);
const isKnown=n=>Number.isFinite(n)&&n>=0;
const validNumeric=n=>typeof n==='number'&&Number.isFinite(n)&&n>=0;
export function dashboardRange(today){
 const weekStart=mondayOf(today),monthStart=today.slice(0,7)+'-01',recentStart=datePlus(today,-29);
 return {start:[weekStart,monthStart,recentStart].sort()[0],end:datePlus(today,1),weekStart,weekEnd:datePlus(weekStart,6),monthStart,recentStart};
}
export function summarizeDays(days,errors={}){
 const studyRows=days.flatMap(d=>d.actual||[]).filter(a=>!errors[a.source]);
 const subjectMap=new Map();
 for(const a of studyRows){
  if(!recordedSources.includes(a.source)&&a.source!=='master')continue;
  if(!a.subject)continue;
  const s=subjectMap.get(a.subject)||{subject:a.subject,manual:0,manualKnown:0,estimated:0,estimatedKnown:0,hasRecord:true};
  if(recordedSources.includes(a.source)&&a.durationKind==='manual'&&isKnown(a.minutes)){s.manual+=a.minutes;s.manualKnown++}
  if(a.source==='master'&&a.durationKind==='timed'&&isKnown(a.minutes)){s.estimated+=a.minutes;s.estimatedKnown++}
  subjectMap.set(a.subject,s);
 }
 const subjects=[...subjectMap.values()].sort((a,b)=>a.subject.localeCompare(b.subject,'ko'));
 const reading=studyRows.filter(a=>a.source==='bookleader');
 const master=studyRows.filter(a=>a.source==='master'&&a.kind==='outcome');
 const manualFailed=recordedSources.some(k=>errors[k]),manualKnown=manualFailed?0:sum(days,'manualKnown'),estimated=errors.master?null:sum(days,'measuredMinutes');
 const logRows=studyRows.filter(a=>a.source==='booklog'),problemRows=studyRows.filter(a=>a.source==='booklog'||a.source==='orbit'&&('items' in a||'wrong' in a)),problemFailed=errors.booklog||errors.orbit,goals=days.flatMap(d=>d.goals||[]);
 const academyRows=studyRows.filter(a=>a.source==='academy');
 return {
  manual:manualFailed?null:sum(days,'manualMinutes'),manualKnown,manualUnknown:manualFailed?0:sum(days,'manualUnknown'),
  // Direct-study and book-log problems: one result per linked pair. A
  // failed source cannot be treated as a complete zero-filled count.
  problemSolved:problemFailed?null:sum(days,'bookSolved')+sum(days,'sessionSolved'),problemWrong:problemFailed?null:sum(days,'bookWrong')+sum(days,'sessionWrong'),
  problemKnown:problemRows.some(a=>validNumeric(a.items)),problemUnknown:problemRows.some(a=>!validNumeric(a.items)),
  problemWrongKnown:problemRows.some(a=>validNumeric(a.wrong)),problemWrongUnknown:problemRows.some(a=>!validNumeric(a.wrong)),
  bookSolved:errors.booklog?null:sum(days,'bookSolved'),bookWrong:errors.booklog?null:sum(days,'bookWrong'),bookKnown:logRows.some(a=>validNumeric(a.items)),bookUnknown:logRows.some(a=>!validNumeric(a.items)),academyDone:errors.academy?null:academyRows.length,goalDone:errors.goals?null:goals.filter(g=>g.done).length,goalTotal:errors.goals?null:goals.length,
  estimated,masterDurationUnknown:errors.master?0:sum(days,'masterDurationUnknown'),
  subjects,learnerDays:days.filter(d=>d.actual.some(a=>!errors[a.source]&&[...recordedSources,'master','bookleader'].includes(a.source))).length,
  learnerDaysPartial:!!(manualFailed||errors.master||errors.bookleader),
  masterItems:errors.master?null:sum(days,'masterItems'),masterExamEvents:errors.master?null:sum(days,'masterExamEvents'),masterExamItems:errors.master?null:sum(days,'masterExamItems'),
  masterUnknown:master.some(a=>!validNumeric(a.items)),masterKnown:master.filter(a=>validNumeric(a.items)).length,masterRecords:master.length,
  readingLogs:errors.bookleader?null:sum(days,'readingLogs'),readingPages:errors.bookleader?null:sum(days,'readingPages'),readingBooks:errors.bookleader?null:sum(days,'readingBooks'),
  readingPagesUnknown:reading.some(a=>!validNumeric(a.pages)),readingBooksUnknown:reading.some(a=>!validNumeric(a.books)),readingPagesKnown:reading.filter(a=>validNumeric(a.pages)).length,readingBooksKnown:reading.filter(a=>validNumeric(a.books)).length,
  vocaBattles:errors.voca?null:sum(days,'vocaBattles'),teachingAttempts:errors.teaching?null:sum(days,'teachingAttempts'),
  teachingPerfect:errors.teaching?null:studyRows.filter(a=>a.source==='teaching'&&validNumeric(a.score)&&validNumeric(a.total)&&a.total>0&&a.score===a.total).length,
  earned:errors.rewards?null:sum(days,'earnedMinutes')-sum(days,'pendingMinutes'),pending:errors.rewards?null:sum(days,'pendingMinutes'),
  coupons:errors.rewardCoupons?null:days.reduce((n,d)=>n+d.rewardCoupons.length,0)
 };
}
export function dashboardSummary(byDay,today,errors={}){
 const r=dashboardRange(today),between=(start,end)=>Object.values(byDay).filter(d=>d.date>=start&&d.date<=end);
 const week=between(r.weekStart,today),month=between(r.monthStart,today);
 // Latest dated activity groups, never claim a time of day for unknown timestamps.
 // Keep all available subjects and source types, excluding failed sources.
 const latest=[];
 for(const d of between(r.recentStart,today).reverse()){
  const groups=new Map();
  for(const a of d.actual){
   if(errors[a.source])continue;
   const name=['bookleader','academy','booklog'].includes(a.source)?a.title:a.source==='voca'?'VOCA 대결':a.source==='teaching'?'아빠 평가':a.subject||a.title||'학습';
   const k=a.source+'|'+name;
   const g=groups.get(k)||{date:d.date,source:a.source,title:name,manual:0,estimated:0,manualKnown:0,estimatedKnown:0,items:0,itemsKnown:0,pages:0,pagesKnown:0,count:0,score:null,total:null};
   if(recordedSources.includes(a.source)&&a.durationKind==='manual'&&isKnown(a.minutes)){g.manual+=a.minutes;g.manualKnown++}
   if(a.source==='master'&&a.durationKind==='timed'&&isKnown(a.minutes)){g.estimated+=a.minutes;g.estimatedKnown++}
   if(['master','booklog','orbit'].includes(a.source)&&validNumeric(a.items)){g.items+=a.items;g.itemsKnown++}
   if(a.source==='bookleader'&&validNumeric(a.pages)){g.pages+=a.pages;g.pagesKnown++}
   if(a.source==='voca'&&validNumeric(a.count))g.count+=a.count;
   if(a.source==='teaching'){g.count++;if(g.count===1){g.score=a.score;g.total=a.total}else{g.score=null;g.total=null}}
   groups.set(k,g);
  }
  latest.push(...groups.values());
 }
 return {range:r,today:byDay[today],tomorrow:byDay[r.end],weekly:summarizeDays(week,errors),monthly:summarizeDays(month,errors),daily:Array.from({length:7},(_,i)=>{const date=datePlus(r.weekStart,i);return {date,future:date>today,day:byDay[date]||null}}),recent:latest.slice(0,5)};
}
