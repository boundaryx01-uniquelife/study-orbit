// Isolated prototype contract. Owner is supplied by trusted caller, never by event payload.
export const day=d=>new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Seoul',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date(d));
const iso=ms=>new Date(ms).toISOString();
const sources=new Set(['master','orbit','bookleader','voca','academy']);
const kinds=new Set(['activity','outcome','reward','plan']);
export function checkEvent(e){
 if(!e||!sources.has(e.source)||!kinds.has(e.kind)||typeof e.id!=='string'||!e.id.length||e.id.length>180||!Number.isSafeInteger(e.revision)||e.revision<1||!Number.isFinite(Date.parse(e.updatedAt))||!/^\d{4}-\d{2}-\d{2}$/.test(e.date))throw Error('invalid event');
 if(!['timed','manual','unknown'].includes(e.durationKind))throw Error('invalid duration kind');
 if(e.durationKind==='timed'&&(!Array.isArray(e.segments)||e.segments.some(s=>!Number.isFinite(Date.parse(s.start))||!Number.isFinite(Date.parse(s.end))||Date.parse(s.end)<=Date.parse(s.start))))throw Error('invalid segment');
 if(e.durationKind==='manual'&&(!Number.isFinite(e.minutes)||e.minutes<0))throw Error('invalid minutes');
 for(const k of ['items','correct','wrong','written','books','pages'])if(e[k]!=null&&(!Number.isSafeInteger(e[k])||e[k]<0))throw Error('invalid metric');
 if(e.source==='master'&&e.kind==='outcome'&&e.items!==(e.correct||0)+(e.wrong||0)+(e.written||0))throw Error('inconsistent counts');
 return e;
}
export function accept(prior,incoming){
 checkEvent(incoming);
 if(!prior)return incoming;
 if(prior.source!==incoming.source||prior.id!==incoming.id)throw Error('identity mismatch');
 if(incoming.revision<prior.revision)return prior;
 if(incoming.revision===prior.revision){if(JSON.stringify(prior)!==JSON.stringify(incoming))throw Error('revision conflict');return prior}
 return incoming;
}
// Estimator: foreground + recent interaction. Skip oversized timer gaps (sleep, suspension).
// The time is an active-window estimate, not a claim of measured human attention.
export class ActiveClock {
 constructor(now,{idleMs=90000,maxGapMs=15000}={}){this.last=now;this.lastInput=now;this.active=true;this.idleMs=idleMs;this.maxGapMs=maxGapMs;this.segments=[]}
 tick(now){
  if(now<this.last){this.last=now;this.lastInput=now;return}
  const end=Math.min(now,this.lastInput+this.idleMs);
  if(this.active&&now-this.last<=this.maxGapMs&&end>this.last){
   const start=iso(this.last),finish=iso(end),tail=this.segments.at(-1);
   if(tail?.end===start)tail.end=finish;else this.segments.push({start,end:finish});
  }
  this.last=now;
 }
 input(now){this.tick(now);this.lastInput=now}
 setActive(on,now){this.tick(now);if(on&&!this.active)this.lastInput=now;this.active=on}
}
const base=(id,source,kind,date,updatedAt)=>({id,source,kind,date,updatedAt,revision:1,learnerConfirmed:true,subject:'통합과학',mode:'self',durationKind:'unknown'});
export function attemptEvent(a,now){
 return {...base(a.id,'master','outcome',a.at,iso(now)),items:1,correct:Number(a.correct===true),wrong:Number(a.correct===false),written:Number(a.correct===null),standard:a.standard,assessmentMode:a.mode,itemId:a.itemId,itemVersion:a.version};
}
export function sessionEvent(id,clock,started,now,revision){
 return {...base(id,'master','activity',day(started),iso(now)),revision,durationKind:'timed',segments:clock.segments.map(s=>({...s}))};
}
// Existing record adapters are read-only. Explicitly supplied learner association required.
export function orbitSession(row,confirmed=false){
 const start=Date.parse(row.started_at),end=Date.parse(row.ended_at);
 // Existing rows may contain manually adjusted time. Only an explicit, proven timer interval is timed.
 const timed=row.verifiedTimer===true&&Number.isFinite(start)&&Number.isFinite(end)&&end>start;
 const manual=Number.isFinite(Number(row.minutes))&&row.minutes!=null&&Number(row.minutes)>=0;
 return {...base(String(row.id),'orbit','activity',day(row.started_at||row.created_at),row.updated_at||row.created_at||iso(start)),subject:row.subject||'미분류',mode:row.mode||'self',learnerConfirmed:confirmed,
 durationKind:timed?'timed':manual?'manual':'unknown',...(timed?{segments:[{start:iso(start),end:iso(end)}]}:manual?{minutes:Number(row.minutes)}:{})};
}
export function readingLog(row,confirmed=false){
 const d=row.data||{};
 return {...base(String(row.id),'bookleader','outcome',d.readDate,row.updated_at||row.created_at),subject:'독서',learnerConfirmed:confirmed,
 books:d.completed===true?1:0,pages:Number.isSafeInteger(d.pagesRead)&&d.pagesRead>=0?d.pagesRead:0};
}
export function vocaBattle(row,confirmed=false){
 return {...base(String(row.id),'voca','outcome',row.played_on,row.created_at),subject:'영어',learnerConfirmed:confirmed};
}
