// Immutable approved months + explicit, dated amendments. Uses existing RPC's
// validated exception records; extra JSON metadata is persisted without schema changes.
import {expandMonth,datePlus,weekday} from './core.js';
const dateOK=d=>typeof d==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(d)&&Number.isFinite(Date.parse(d+'T12:00:00Z'))&&new Date(d+'T12:00:00Z').toISOString().slice(0,10)===d;
const timeOK=t=>typeof t==='string'&&/^([01]\d|2[0-3]):[0-5]\d$/.test(t);
const when=k=>typeof k==='string'?k.match(/:(\d{4}-\d{2}-\d{2})$/)?.[1]:null;
const point=o=>({date:o.date,start:o.start,end:o.end,status:o.status});
function validPoint(o){return dateOK(o?.date)&&timeOK(o.start)&&timeOK(o.end)&&o.start<o.end}
function originalOccurrence(snapshot,key){
 const d=when(key),r=snapshot.rules?.find(x=>x.id+':'+d===key);
 if(!r)return snapshot.occurrences?.find(x=>x.key===key&&x.status==='planned');
 return {key,ruleId:r.id,subject:r.subject,title:r.title,date:d,start:r.start,end:r.end,status:'planned'};
}
export function effectiveOccurrences(month,rules=[],exceptions=[],frozenByMonth={}){
 const snapshot=frozenByMonth[month];
 if(!snapshot)return expandMonth(month,rules,exceptions);
 return (snapshot.occurrences||[]).map(base=>{
  const ex=exceptions.find(x=>x?.key===base.key),a=ex?.amendment;
  if(!a||a.approvedAt!==snapshot.approvedAt||!Array.isArray(a.history)||!a.history.length||!['cancelled','moved'].includes(ex.status)||!validPoint(ex))return base;
  const original=originalOccurrence(snapshot,base.key);
  const restored=a.restorePlanned===true&&original&&ex.status==='moved'&&['date','start','end'].every(k=>ex[k]===original[k]);
  const next={...base,date:ex.date,start:ex.start,end:ex.end,status:restored?'planned':ex.status,amended:true,amendmentCount:a.history.length,approvedPlan:point(base)};
  if(next.date.slice(0,7)!==month)next.crossMonth=true;else delete next.crossMonth;
  return next;
 }).sort((a,b)=>(a.date+'T'+a.start).localeCompare(b.date+'T'+b.start));
}
export function amendFrozen(schedule,month,key,operation,change,today,changedAt){
 const snapshot=schedule.frozenByMonth?.[month],base=snapshot?.occurrences?.find(o=>o.key===key);
 if(!base||!snapshot.approvedAt)throw Error('확정 원본 일정을 찾을 수 없습니다.');
 const current=effectiveOccurrences(month,schedule.rules,schedule.exceptions,schedule.frozenByMonth).find(o=>o.key===key);
 if(!current||!dateOK(today)||current.date<today)throw Error('지난 날짜의 확정 일정은 수정하지 않습니다.');
 let target,restorePlanned=false;
 if(operation==='restore'){target=originalOccurrence(snapshot,key);restorePlanned=true}
 else if(operation==='cancel')target={...current,status:'cancelled'};
 else if(operation==='move')target={...current,...change,status:'moved'};
 else throw Error('지원하지 않는 변경입니다.');
 if(!validPoint(target)||target.date<today)throw Error('오늘 이후 날짜와 올바른 수업 시간을 선택하세요.');
 const previous=schedule.exceptions.find(e=>e.key===key),history=previous?.amendment?.approvedAt===snapshot.approvedAt&&Array.isArray(previous.amendment.history)?previous.amendment.history:[];
 // The SQL contract recognizes cancelled/moved only. Restoring the original
 // planned occurrence is serialized as a move to its original time, with
 // explicit restoration metadata; only this projection renders it planned.
 const next={key,date:target.date,start:target.start,end:target.end,status:restorePlanned?'moved':target.status,amendment:{approvedAt:snapshot.approvedAt,restorePlanned,history:[...history,{at:changedAt,kind:operation,from:point(current),to:point(target)}]}};
 schedule.exceptions=schedule.exceptions.filter(e=>e.key!==key).concat(next);
 return next;
}
export function reviseRecurring(schedule,id,newRule,today){
 const old=schedule.rules.find(r=>r.id===id),effective=newRule.validFrom;
 if(!old||!dateOK(effective)||effective<today||old.validFrom&&effective<=old.validFrom||old.validTo&&effective>old.validTo||schedule.frozenByMonth?.[effective.slice(0,7)])throw Error('기존 시작일보다 늦은 오늘 이후의 미확정 월을 선택하세요.');
 if(schedule.rules.some(r=>r.id===newRule.id))throw Error('새 일정 ID가 중복됩니다.');
 const futureExceptions=schedule.exceptions.filter(e=>e.key.startsWith(id+':')&&when(e.key)>=effective&&!schedule.frozenByMonth?.[when(e.key).slice(0,7)]);
 for(const e of futureExceptions){
  const d=when(e.key);
  if(!newRule.weekdays.includes(weekday(d))||newRule.validTo&&d>newRule.validTo)throw Error('변경 범위에 해당 요일의 휴강·보강이 있습니다. 날짜별 일정을 먼저 조정해 주세요.');
 }
 old.validTo=datePlus(effective,-1);
 schedule.rules.push({...newRule,previousRuleId:id});
 // Preserve old exception objects as history; compatible future exceptions
 // remain effective via a new key. Frozen source-month amendments stay on old IDs.
 for(const e of futureExceptions)schedule.exceptions.push({...e,key:newRule.id+':'+when(e.key),previousKey:e.key});
}
export function endRecurring(schedule,id,today){
 const r=schedule.rules.find(x=>x.id===id),effective=datePlus(today,1);
 if(!r||r.validTo&&r.validTo<effective)throw Error('이미 종료된 일정입니다.');
 if(schedule.exceptions.some(e=>e.key.startsWith(id+':')&&when(e.key)>=effective&&!schedule.frozenByMonth?.[when(e.key).slice(0,7)]))throw Error('향후 휴강·보강이 등록되어 있습니다. 날짜별 일정을 먼저 조정해 주세요.');
 if(r.validFrom&&r.validFrom>=effective){
  if(Object.values(schedule.frozenByMonth||{}).some(m=>m.occurrences?.some(o=>o.ruleId===id)))throw Error('확정 월의 수업이 남아 있습니다. 날짜별 일정에서 변경하세요.');
  // Never remove a rule that has begun or has recorded exceptions.
  if(schedule.exceptions.some(e=>e.key.startsWith(id+':')))throw Error('이 일정의 변경 이력이 있습니다.');
  schedule.rules=schedule.rules.filter(x=>x.id!==id);
 }else r.validTo=today;
}
