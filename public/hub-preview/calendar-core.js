// Read-only calendar projection: schedules are plans, not actual time; actual
// source records keep their own provenance. No learner time is inferred from
// rewards, parent tests, Voca games, reading logs or a stored session timestamp.
import {latestEvents,aggregate,kstDay,datePlus} from './core.js';
import {effectiveOccurrences} from './schedule-amendments.js';
import {orbitSession,readingLog} from '../ledger/core.js';

const array=v=>Array.isArray(v)?v:[];
const obj=v=>v&&typeof v==='object';
const validDate=v=>typeof v==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(v)&&Number.isFinite(Date.parse(v+'T12:00:00Z'))&&new Date(v+'T12:00:00Z').toISOString().slice(0,10)===v;
const validMonth=v=>typeof v==='string'&&/^\d{4}-(0[1-9]|1[0-2])$/.test(v);
const instant=v=>typeof v==='string'&&/(?:Z|[+-]\d{2}:?\d{2})$/i.test(v)?Date.parse(v):NaN;
const midnight=d=>Date.parse(d+'T00:00:00+09:00');
const localDate=ms=>Number.isFinite(ms)?kstDay(ms):null;
const clock=ms=>new Intl.DateTimeFormat('en-GB',{timeZone:'Asia/Seoul',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).format(new Date(ms));
const nonnegative=v=>(typeof v==='number'||typeof v==='string'&&v.trim()!=='')&&Number.isFinite(Number(v))&&Number(v)>=0?Number(v):null;
const count=v=>Number.isSafeInteger(v)&&v>=0?v:null;
const text=(v,fallback='')=>typeof v==='string'&&v.trim()?v.trim():fallback;
const subject=e=>text(e.subject,'미분류');
const idOf=v=>v!=null&&String(v)?String(v):null;
const inRange=(d,start,end)=>validDate(d)&&start<=d&&d<=end;
const dateFromKey=k=>typeof k==='string'?k.match(/:(\d{4}-\d{2}-\d{2})$/)?.[1]:null;
export const recordedSources=['orbit','academy','booklog'];
const sourceRank={master:0,orbit:1,academy:2,booklog:3,bookleader:4,voca:5,teaching:6};

// Use newest duplicate physical rows only. Each tied revision/date represents
// the same physical record, not another study session or battle.
function latestRows(rows){
 const m=new Map();
 for(const r of array(rows)){
  if(!obj(r)||!idOf(r.id))continue;
  const k=String(r.id),old=m.get(k),at=String(r.updated_at||r.updatedAt||r.created_at||''),prev=String(old?.updated_at||old?.updatedAt||old?.created_at||'');
  if(!old||at>=prev)m.set(k,r);
 }
 return [...m.values()];
}

// Generate the schedule from the original month of each occurrence, not the
// month containing its current moved date. Frozen snapshots take precedence
// over live rules for their source month. This finds moves from ANY month,
// including frozen rules that were subsequently removed.
function calendarPlans(schedule,days,start,end){
 if(!obj(schedule))return;
 const rules=array(schedule.rules),exceptions=array(schedule.exceptions),frozen=obj(schedule.frozenByMonth)?schedule.frozenByMonth:{};
 const months=new Set(Object.keys(days).map(d=>d.slice(0,7)));
 for(const ex of exceptions){
  if((ex?.status!=='moved'&&!ex?.amendment)||!inRange(ex.date,start,end))continue;
  const original=dateFromKey(ex.key);if(validDate(original))months.add(original.slice(0,7));
 }
 for(const [month,snapshot] of Object.entries(frozen)){
  if(validMonth(month)&&array(snapshot?.occurrences).some(x=>inRange(x?.date,start,end)))months.add(month);
 }
 const seen=new Set();
 for(const month of [...months].sort()){
  const isFrozen=Object.prototype.hasOwnProperty.call(frozen,month);
  const occurrences=effectiveOccurrences(month,rules,exceptions,frozen);
  for(const o of occurrences){
   if(!obj(o)||!inRange(o.date,start,end)||typeof o.key!=='string'||seen.has(o.key))continue;
   const original=dateFromKey(o.key);
   // Do not manufacture the same occurrence from another month's snapshots.
   if(validDate(original)&&original.slice(0,7)!==month)continue;
   seen.add(o.key);
   days[o.date].planned.push({...o,sourceDate:validDate(original)?original:o.date,sourceMonth:month,frozen:isFrozen,crossMonth:o.date.slice(0,7)!==month});
  }
 }
 for(const d of Object.values(days))d.planned.sort((a,b)=>String(a.start||'').localeCompare(String(b.start||''))||String(a.key).localeCompare(String(b.key)));
}

function sessionProjection(row){
 const started=instant(row.started_at),ended=instant(row.ended_at),created=instant(row.created_at),when=localDate(started)||localDate(created)||(validDate(row.date)?row.date:null);
 if(!when)return null;
 const minutes=nonnegative(row.minutes);
 let adapted;
 // Existing adapter intentionally treats legacy timestamps as manually
 // reported time. Do not pass a timer flag from client-supplied row metadata.
 try{
  if(Number.isFinite(started)||Number.isFinite(created))adapted=orbitSession({...row,started_at:Number.isFinite(started)?row.started_at:null,created_at:Number.isFinite(created)?row.created_at:row.started_at,minutes,verifiedTimer:false},true);
 }catch{}
 const event={...adapted,id:String(row.id),source:'orbit',kind:'activity',date:when,subject:text(row.subject,'미분류'),mode:text(row.mode,'self'),learnerConfirmed:true,durationKind:minutes==null?'unknown':'manual',minutes,updatedAt:row.updated_at||row.created_at||'',revision:1};
 // Timestamps remain separately labelled as recorded times; they are never
 // used to compute or split manually entered minutes or to add measured time.
 const meta={title:text(row.title)||text(row.book_title)||text(row.subject,'ORBIT 학습'),note:'기록된 학습 시간 · 실제 시간과 별도',...(Number.isFinite(started)?{from:clock(started),fromDate:localDate(started)}:{}),...(Number.isFinite(ended)?{to:clock(ended),toDate:localDate(ended)}:{})};
 if(!Number.isFinite(started))meta.note+=' · 시작 시각 없음'+(Number.isFinite(created)?' (기록 생성일 기준)':'');
 if(Number.isFinite(ended)&&localDate(ended)!==when)meta.note+=' · 종료일 '+localDate(ended);
 return {event,meta};
}

// Old BookLeader rows used pages instead of pagesRead. Keep a missing or
// invalid value unknown; valid nonnegative integer strings can be legacy data.
const readingPagesCount=v=>count(typeof v==='string'&&/^\d+$/.test(v.trim())?Number(v):v);
function readingProjection(row){
 const d=obj(row.data)?row.data:{};
 if(!validDate(d.readDate))return null;
 // The existing adapter supplies the canonical date/source association.
 // Missing historical page/completion values are kept null, not assumed zero.
 const adapted=readingLog(row,true);
 return {event:{...adapted,pages:readingPagesCount(d.pagesRead??d.pages),books:typeof d.completed==='boolean'?Number(d.completed):null},
  meta:{title:text(d.title,'북리더 독서'),note:'독서량 기록 · 소요시간 없음'+(typeof d.readTime==='string'&&/^([01]\d|2[0-3]):[0-5]\d$/.test(d.readTime)?' · 기록 시각 '+d.readTime:'')}};
}

function mergeSegments(pieces){
 const out=[];
 for(const p of [...pieces].sort((a,b)=>a.a-b.a||a.b-b.b)){
  const tail=out.at(-1);
  if(tail&&(p.a<tail.b||p.a===tail.b&&tail.subjects.size===1&&tail.modes.size===1&&tail.subjects.has(p.subject)&&tail.modes.has(p.mode))){
   tail.b=Math.max(tail.b,p.b);tail.subjects.add(p.subject);tail.modes.add(p.mode);
  }else out.push({a:p.a,b:p.b,subjects:new Set([p.subject]),modes:new Set([p.mode])});
 }
 return out;
}
const addCount=(a,b)=>b==null?a:(a??0)+b;

export function buildCalendar({start,end,events=[],sessions=[],academy=[],bookLogs=[],books=[],goals=[],reading=[],battles=[],teaching=[],rewards=[],rewardCoupons=[],schedule=null,curriculum=[]}={}){
 if(!validDate(start)||!validDate(end)||start>end)throw Error('invalid calendar date range');
 const days={},pieces={},groups=new Map(),sessionMeta=new Map(),readingMeta=new Map();
 for(let d=start;d<=end;d=datePlus(d,1)){
  days[d]={date:d,planned:[],goals:[],actual:[],bookSolved:0,bookWrong:0,bookLogs:0,sessionSolved:0,sessionWrong:0,academyDone:0,measuredMinutes:0,manualMinutes:0,manualKnown:0,manualUnknown:0,masterDurationUnknown:0,masterItems:0,masterExamItems:0,masterExamEvents:0,readingBooks:0,readingPages:0,readingLogs:0,readingBooksUnknown:0,readingPagesUnknown:0,vocaBattles:0,teachingAttempts:0,rewardEarns:[],earnedMinutes:0,pendingMinutes:0,rewardCoupons:[]};
  pieces[d]=[];
 }
 calendarPlans(schedule,days,start,end);
 const topics=new Map(array(curriculum).filter(obj).map(s=>[s.code||s.standard_code||s.standard,text(s.topic||s.title)]));
 if(!Array.isArray(curriculum)&&obj(curriculum))for(const [k,v] of Object.entries(curriculum))topics.set(k,typeof v==='string'?v:text(v?.topic||v?.title));
 // A linked book log is the canonical result record, regardless of the
 // currently visible date range. Standalone session results remain eligible.
 const latestBookLogs=latestRows(bookLogs);
 const linkedSessions=new Set(latestBookLogs.map(l=>idOf(l.study_session_id)).filter(Boolean));
 const normalized=array(events).filter(obj).map(e=>({...e,id:idOf(e.id)})).filter(e=>e.id&&e.source);
 for(const r of latestRows(sessions)){
  const p=sessionProjection(r);if(!p)continue;
  // Legacy and current direct-study records may carry problem counts in the
  // study_sessions table. Zero/zero is the DB default even for a time-only
  // session, so do not manufacture a recorded problem result from it.
  const solved=count(r.solved_count),wrong=count(r.wrong_count);
  if(!linkedSessions.has(String(r.id))&&((solved??0)>0||(wrong??0)>0)){
   p.meta.items=solved;p.meta.wrong=wrong;
  }
  normalized.push(p.event);sessionMeta.set(p.event.id,p.meta);
 }
 for(const r of latestRows(reading)){
  const p=readingProjection(r);if(!p)continue;normalized.push(p.event);readingMeta.set(p.event.id,p.meta);
 }
 const lower=midnight(start),upper=midnight(datePlus(end,1));
 for(const e of latestEvents(normalized)){
  // Rewards, calendar intentions and unconfirmed learner identity never
  // generate learner rows/time. Voca and parent assessment are handled below.
  if(e.kind==='reward'||e.kind==='plan'||e.learnerConfirmed===false)continue;
  if(e.source==='master'&&e.kind==='activity'&&e.durationKind==='timed'){
   let validSegment=false;
   for(const z of array(e.segments)){
    if(!obj(z))continue;const a0=instant(z.start),b0=instant(z.end);
    if(!Number.isFinite(a0)||!Number.isFinite(b0)||a0>=b0)continue;
    validSegment=true;const a=Math.max(lower,a0),b=Math.min(upper,b0);if(a>=b)continue;
    // Clip a segment across KST midnight into each visible date. End is
    // exclusive, so a segment that ends exactly at midnight appears once.
    for(let d=localDate(a);days[d]&&midnight(d)<b;d=datePlus(d,1)){
     const p={a:Math.max(a,midnight(d)),b:Math.min(b,midnight(datePlus(d,1))),subject:subject(e),mode:text(e.mode,'self')};
     if(p.a<p.b)pieces[d].push(p);
    }
   }
   if(validSegment)continue;
  }
  if(!inRange(e.date,start,end))continue;
  const day=days[e.date];
  if(e.source==='master'&&e.kind==='outcome'){
   const standard=text(e.standard||e.standard_code),sub=subject(e),k=e.date+'|'+standard+'|'+sub;
   const g=groups.get(k)||{id:'master-outcomes:'+k,source:'master',subject:sub,title:topics.get(standard)||standard||'단원 미분류',kind:'outcome',durationKind:'unknown',minutes:null,standard,items:null,correct:null,wrong:null,written:null,note:'MASTER 응답 기록 · 소요시간 별도'};
   for(const field of ['items','correct','wrong','written'])g[field]=addCount(g[field],count(e[field]));
   groups.set(k,g);
   day.masterItems+=count(e.items)??0;
   if(e.assessmentMode==='exam'){day.masterExamEvents++;day.masterExamItems+=count(e.items)??0;}
  }else if(e.source==='master'&&e.kind==='activity'){
   day.masterDurationUnknown++;day.actual.push({id:'master-unmeasured:'+e.id,source:'master',subject:subject(e),title:'MASTER 활동 기록',kind:'activity',durationKind:'unknown',minutes:null,note:'유효한 활동 시간 구간 없음'});
  }else if(e.source==='orbit'&&e.kind==='activity'){
   const stored=sessionMeta.get(String(e.id))||{};
   // Normalized ORBIT events from current ledger are manual/unknown. Never
   // derive minutes from a start-end gap, even if a stale raw row says timed.
   const m=e.durationKind==='manual'?nonnegative(e.minutes):null;
   day.actual.push({id:'orbit:'+e.id,source:'orbit',subject:subject(e),mode:e.mode,kind:'session',title:text(e.title,subject(e)+' 학습'),durationKind:m==null?'unknown':'manual',minutes:m,note:'기록된 학습 시간 · 실제 시간과 별도',...stored});
   if(m!=null){day.manualMinutes+=m;day.manualKnown++}else day.manualUnknown++;
   day.sessionSolved+=stored.items??0;day.sessionWrong+=stored.wrong??0;
  }else if(e.source==='bookleader'&&e.kind==='outcome'){
   const pages=count(e.pages),books=count(e.books);
   day.actual.push({id:'bookleader:'+e.id,source:'bookleader',subject:'독서',kind:'reading',title:'북리더 독서',durationKind:'unknown',minutes:null,pages,books,note:'독서량 기록 · 소요시간 없음',...readingMeta.get(String(e.id))});
   day.readingLogs++;if(pages==null)day.readingPagesUnknown++;else day.readingPages+=pages;
   if(books==null)day.readingBooksUnknown++;else day.readingBooks+=books;
  }
 }
 // Academy completion is a distinct actual record. A date-only due date is
 // only a legacy fallback when a completed task has no completion timestamp.
 // An unfinished task or goal must never become study time.
 for(const task of latestRows(academy)){
  if(task.is_done!==true)continue;
  const completed=localDate(instant(task.completed_at)),date=completed||(validDate(task.due_date)?task.due_date:null)||localDate(instant(task.created_at));
  if(!inRange(date,start,end))continue;
  const day=days[date],m=nonnegative(task.minutes);
  day.actual.push({id:'academy:'+task.id,source:'academy',kind:'task',mode:'academy',subject:text(task.subject,'미분류'),title:text(task.title,'학원 숙제'),durationKind:m==null?'unknown':'manual',minutes:m,note:completed?'숙제 완료 기록 · 완료일 기준':'과거 숙제 완료 기록 · 완료일 미기록(기한/등록일 기준)'});
  day.academyDone++;if(m==null)day.manualUnknown++;else{day.manualMinutes+=m;day.manualKnown++}
 }
 const bookMap=new Map(latestRows(books).map(b=>[String(b.id),b]));
 for(const log of latestBookLogs){
  if(!inRange(log.log_date,start,end))continue;
  const day=days[log.log_date],book=bookMap.get(String(log.book_id)),linked=!!log.study_session_id,raw=nonnegative(log.minutes),m=linked||!raw?null:raw;
  // Timer-linked log contributes results only; the linked study session owns
  // its time. Even if the linked session failed to fetch, never guess twice.
  const solved=count(log.solved_count),wrong=count(log.wrong_count);
  day.actual.push({id:'booklog:'+log.id,source:'booklog',kind:'book-progress',mode:'self',subject:text(book?.subject,'미분류'),title:text(book?.title,'문제집 풀이'),durationKind:m==null?'unknown':'manual',minutes:m,items:solved,wrong,linkedSession:linked,note:linked?'문제집 풀이 · 연결된 타이머 시간이 별도 기록됨':m==null?'문제집 풀이 · 시간 미기록':'문제집 풀이 · 직접 기록한 시간'});
  day.bookLogs++;day.bookSolved+=solved??0;day.bookWrong+=wrong??0;
  if(!linked){if(m!=null){day.manualMinutes+=m;day.manualKnown++}else day.manualUnknown++}
 }
 for(const goal of latestRows(goals)){
  if(!inRange(goal.goal_date,start,end))continue;
  days[goal.goal_date].goals.push({id:String(goal.id),title:text(goal.title,'학습 목표'),subject:text(goal.subject,'미분류'),done:goal.is_done===true});
 }
 for(const [k,g] of groups)days[k.slice(0,10)].actual.push(g);
 // Merge overlapping activity windows (including separate sessions/events).
 // Keep real idle gaps, and label mixed subject/mode windows as conflicts.
 const union=[];
 for(const [d,parts] of Object.entries(pieces)){
  let i=0;
  for(const m of mergeSegments(parts)){
   const ambiguous=m.subjects.size>1||m.modes.size>1,sub=ambiguous?'동시 기록(확인 필요)':[...m.subjects][0],seconds=(m.b-m.a)/1000;
   days[d].actual.push({id:'master-activity:'+d+':'+(++i),source:'master',subject:sub,title:'MASTER 활성 화면',kind:'activity',durationKind:'timed',from:clock(m.a),to:m.b===midnight(datePlus(d,1))?'24:00':clock(m.b),fromDate:d,toDate:d,minutes:seconds/60,seconds,note:'활성 화면·조작 기반 추정 시간'});
   union.push({id:'calendar-window:'+d+':'+i,source:'master',kind:'activity',date:d,subject:sub,mode:[...m.modes][0],durationKind:'timed',segments:[{start:new Date(m.a).toISOString(),end:new Date(m.b).toISOString()}]});
  }
 }
 const summary=aggregate(union,start,end);
 for(const day of Object.values(days))day.measuredMinutes=(summary.days[day.date]||0)/60;
 // Voca is an account-level game count, never mapped to a learning actor or
 // to learner minutes/questions. Keep it in its own source even when no actor.
 for(const b of latestRows(battles)){
  if(inRange(b.played_on,start,end))days[b.played_on].vocaBattles++;
 }
 for(const day of Object.values(days))if(day.vocaBattles){
  day.actual.push({id:'voca:'+day.date,source:'voca',subject:'영어',title:'VOCA 대결',kind:'battle',durationKind:'unknown',minutes:null,count:day.vocaBattles,unassigned:true,note:'계정 전체 대결 수 · 참여자별 학습시간 아님'});
 }
 // Parent exam results (already-completed history only) are not a child score
 // or a learning duration; no coupon or reward credit is shown as study time.
 for(const h of latestRows(teaching)){
  if(!inRange(h.date,start,end)||h.status&&h.status!=='complete')continue;
  const score=count(h.score),total=count(h.total)??10;
  days[h.date].actual.push({id:'teaching:'+h.id,source:'teaching',subject:'설명 활동',title:'내가 선생님 · 아빠 평가',kind:'teaching',durationKind:'unknown',minutes:null,score,total,note:'아빠 응시 결과 · 학습자 성취도/시간 제외'});
  days[h.date].teachingAttempts++;
 }
 // Earned rewards are overlays, never study activity. A pending MASTER
 // credit uses its original earning date and the same ID as the assigned
 // credit; one physical earn row naturally remains one record.
 for(const t of latestRows(rewards)){
  if(t.kind!=='earn'||!['MASTER','VOCA'].includes(t.source)||t.canceled_at||!inRange(t.date,start,end))continue;
  const m=count(t.minutes);if(!m)continue;
  const pending=t.source==='MASTER'&&(t.pending===true||t.character_id===null);
  const d=days[t.date];
  d.rewardEarns.push({id:String(t.id),source:t.source,minutes:m,pending});
  d.earnedMinutes+=m;if(pending)d.pendingMinutes+=m;
 }
 // Coupons are separate and are shown on their original KST issuance day,
 // including past/used coupons. No minutes are inferred from a coupon.
 for(const c of latestRows(rewardCoupons)){
  const d=localDate(instant(c.issued_at));if(!inRange(d,start,end))continue;
  days[d].rewardCoupons.push({id:String(c.id),source:c.issuer==='master_teaching'?'MASTER 기존 쿠폰':'북리더',label:text(c.label,'쿠폰')});
 }
 for(const day of Object.values(days)){
  day.actual.sort((a,b)=>String(a.from||'99:99').localeCompare(String(b.from||'99:99'))||(sourceRank[a.source]??99)-(sourceRank[b.source]??99)||a.title.localeCompare(b.title)||a.id.localeCompare(b.id));
 }
 return days;
}
