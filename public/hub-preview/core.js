// Isolated design rehearsal. No production API or personal data.
export const kstDay=d=>new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Seoul',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date(d));
export const datePlus=(d,n)=>{const x=new Date(d+'T12:00:00Z');x.setUTCDate(x.getUTCDate()+n);return x.toISOString().slice(0,10)};
export const weekday=d=>new Date(d+'T12:00:00Z').getUTCDay();
export function mondayOf(d){return datePlus(d,-((weekday(d)+6)%7))}
export function weekRanges(day){let start=mondayOf(day),end=datePlus(start,6);return {start,end,previousStart:datePlus(start,-7),previousEnd:datePlus(end,-7),comparisonEnd:day,previousComparisonEnd:datePlus(day,-7)}}
// Dedupe same source event, latest valid update wins (not same timestamp across sources).
export function latestEvents(events){
 const m=new Map();for(const e of events){if(!e.id||!e.source)continue;const k=e.source+':'+e.id,old=m.get(k);if(!old||(e.revision!=null&&old.revision!=null?e.revision>old.revision:String(e.updatedAt||'')>=String(old.updatedAt||'')))m.set(k,e)}return [...m.values()].filter(e=>!e.deleted)
}
const ts=d=>Date.parse(d+'T00:00:00+09:00');
export function aggregate(events,start,end){
 const from=ts(start),to=ts(datePlus(end,1)),ev=latestEvents(events),intervals=[],manual={},unknown={},subjects={},modules={},days={};
 for(let k=start;k<=end;k=datePlus(k,1))days[k]=0;
 const within=d=>d>=start&&d<=end;
 function metric(e){let m=modules[e.source]??={count:0,items:0,books:0,pages:0,seconds:0,missingDuration:0};m.count++;m.items+=e.items||0;m.correct=(m.correct||0)+(e.correct||0);m.wrong=(m.wrong||0)+(e.wrong||0);m.written=(m.written||0)+(e.written||0);m.books+=e.books||0;m.pages+=e.pages||0;return m}
 // Results are counted only once per known learner. Legacy account/character without confirmed mapping remains unassigned.
 for(const e of ev){
  const d=e.date||kstDay(e.startedAt||e.createdAt);
  if(e.learnerConfirmed===false){if(within(d))unknown.unassigned=(unknown.unassigned||0)+1;continue}
  if(e.kind==='reward'||e.kind==='plan')continue;
  if(within(d)){let m=metric(e);if(e.durationKind==='unknown'&&e.source!=='voca'&&e.source!=='master')m.missingDuration++}
  if(e.source==='voca')continue; // Game module: performance only, all timing excluded.
  if(e.durationKind==='timed'&&Array.isArray(e.segments)){
   for(const z of e.segments){let a=Math.max(from,Date.parse(z.start)),b=Math.min(to,Date.parse(z.end));if(Number.isFinite(a)&&Number.isFinite(b)&&b>a)intervals.push({a,b,subject:e.subject||'미분류',mode:e.mode||'self',source:e.source,link:e.linkId||null})}
  }else if(within(d)&&e.durationKind==='manual'&&Number.isFinite(e.minutes)&&e.minutes>=0){
   // Manual totals lack intervals; do not add to verified unique time.
   manual[e.subject||'미분류']=(manual[e.subject||'미분류']||0)+e.minutes*60
  }
 }
 const allEdges=new Set(intervals.flatMap(i=>[i.a,i.b]));for(let d=start;d<=datePlus(end,1);d=datePlus(d,1))allEdges.add(ts(d));
 const edges=[...allEdges].sort((a,b)=>a-b);let measured=0,overlap=0,conflict=0;
 for(let i=0;i<edges.length-1;i++){let a=edges[i],b=edges[i+1],active=intervals.filter(x=>x.a<=a&&x.b>=b);if(!active.length||b<=a)continue;let s=(b-a)/1000;measured+=s;
  let keys=new Set(active.map(x=>x.subject+'|'+x.mode)),sub=keys.size===1?active[0].subject:'동시 기록(확인 필요)';
  if(active.length>1)overlap+=s;if(keys.size>1)conflict+=s;
  subjects[sub]=(subjects[sub]||0)+s;let d=kstDay(a);days[d]=(days[d]||0)+s;
  // Source durations count uniquely only if one source; simultaneous module time bucket explicit.
  let srcSet=new Set(active.map(x=>x.source)),src=srcSet.size===1?active[0].source:'overlap';(modules[src]??={count:0,items:0,books:0,pages:0,seconds:0,missingDuration:0}).seconds+=s
 }
 return {measured,manual,manualSeconds:Object.values(manual).reduce((a,b)=>a+b,0),overlap,conflict,unknown,subjects,modules,days}
}
export function compareWeeks(events,day){let r=weekRanges(day);let current=aggregate(events,r.start,r.comparisonEnd),previous=aggregate(events,r.previousStart,r.previousComparisonEnd);return {...r,current,previous,delta:current.measured-previous.measured,pct:previous.measured>0?(current.measured-previous.measured)/previous.measured*100:null}}
export function expandMonth(month,rules,exceptions=[]){
 if(!/^\d{4}-(0[1-9]|1[0-2])$/.test(month))throw Error('invalid month');
 let out=[],ym=month+'-01';
 for(const rule of rules){if(!rule.id||!Array.isArray(rule.weekdays)||!/^([01]\d|2[0-3]):[0-5]\d$/.test(rule.start)||!/^([01]\d|2[0-3]):[0-5]\d$/.test(rule.end)||rule.start>=rule.end)throw Error('invalid rule');
  for(let d=ym;d.slice(0,7)===month;d=datePlus(d,1)){
   if(!rule.weekdays.includes(weekday(d))||(rule.validFrom&&d<rule.validFrom)||(rule.validTo&&d>rule.validTo))continue;
   const k=rule.id+':'+d,ex=exceptions.find(x=>x.key===k);
   const event={key:k,ruleId:rule.id,date:d,subject:rule.subject,title:rule.title,start:rule.start,end:rule.end,status:'planned'};
   if(ex){if(ex.status==='cancelled')event.status='cancelled';else if(ex.status==='moved'){Object.assign(event,{date:ex.date||d,start:ex.start||rule.start,end:ex.end||rule.end,status:'moved'})}}
   if(event.date.slice(0,7)!==month)event.crossMonth=true;out.push(event)
  }
 }
 return out.sort((a,b)=>(a.date+'T'+a.start).localeCompare(b.date+'T'+b.start))
}
export function freezeMonth(month,rules,exceptions,approvedAt){return {month,revision:1,approvedAt,rules:JSON.parse(JSON.stringify(rules)),exceptions:JSON.parse(JSON.stringify(exceptions)),occurrences:expandMonth(month,rules,exceptions)}}
