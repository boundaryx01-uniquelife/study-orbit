// Pickup reminder time projection only: no actual sending, triggers or
// stored schedule changes. Frozen/moved occurrence controls actual start/end;
// the live rule controls which original weekdays and lead times are enabled.
import {buildCalendar} from './calendar-core.js';
import {kstDay,weekday} from './core.js';

export const PICKUP_LEADS=Object.freeze([0,5,10,15,20,30,40,45,60,90,120]);
const lead=v=>Number.isSafeInteger(v)&&v>=0&&v<=120?v:null;
export const pickupLead=rule=>lead(rule?.pickupLeadMinutes);
export const pickupStartLead=rule=>lead(rule?.pickupStartLeadMinutes);
export function pickupWeekdays(rule){
 // Legacy rules without the field apply every weekday. Explicit [] means
 // disabled; invalid metadata must not silently re-enable reminders.
 if(rule==null||!Object.prototype.hasOwnProperty.call(rule,'pickupWeekdays'))return [0,1,2,3,4,5,6];
 const days=rule.pickupWeekdays;
 return Array.isArray(days)&&days.every(d=>Number.isSafeInteger(d)&&d>=0&&d<=6)&&new Set(days).size===days.length?[...days]:[];
}

const dateValid=d=>typeof d==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(d)&&Number.isFinite(Date.parse(d+'T12:00:00Z'))&&new Date(d+'T12:00:00Z').toISOString().slice(0,10)===d;
const timeValid=t=>typeof t==='string'&&/^([01]\d|2[0-3]):[0-5]\d$/.test(t);
const clock=instant=>new Intl.DateTimeFormat('en-GB',{timeZone:'Asia/Seoul',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).format(new Date(instant));

function activeRule(occ,rules){
 if(!occ||!['planned','moved'].includes(occ.status)||!dateValid(occ.date)||!timeValid(occ.end)
  ||typeof occ.ruleId!=='string'||!occ.ruleId||typeof occ.key!=='string'||!occ.key
  ||typeof occ.title!=='string'||!occ.title.trim()||!Array.isArray(rules))return null;
 // The key identifies the ORIGINAL scheduled day; a moved class still gets
 // its source weekday's settings. Refuse deleted/ambiguous live rules.
 const prefix=occ.ruleId+':';
 if(!occ.key.startsWith(prefix))return null;
 const original=occ.key.slice(prefix.length);
 if(!dateValid(original))return null;
 const matches=rules.filter(r=>r?.id===occ.ruleId);
 if(matches.length!==1||!pickupWeekdays(matches[0]).includes(weekday(original)))return null;
 return matches[0];
}

function alertFor(occ,leadMinutes,at){
 if(leadMinutes===null||!timeValid(at))return null;
 const eventAt=Date.parse(occ.date+'T'+at+':00+09:00');
 if(!Number.isFinite(eventAt))return null;
 const date=new Date(eventAt-leadMinutes*60000);
 return {leadMinutes,alertAt:date.toISOString(),alertDate:kstDay(date),alertTime:clock(date),occurrenceKey:occ.key,title:occ.title,end:occ.end,date:occ.date};
}

// Legacy end-only projection keeps its previous shape/API.
export function pickupForOccurrence(occ,rules){
 const rule=activeRule(occ,rules);
 return rule?alertFor(occ,pickupLead(rule),occ.end):null;
}

// Both kinds have separate stable IDs even when their alert times coincide.
// The current occurrence's actual start/end are never replaced with the
// edited live rule's times, so a rescheduled/frozen date stays stable.
export function pickupRemindersForOccurrence(occ,rules){
 const rule=activeRule(occ,rules);
 if(!rule)return [];
 const start=timeValid(occ.start)&&occ.start<occ.end?occ.start:null;
 const result=[];
 for(const [kind,minutes,at] of [['start',pickupStartLead(rule),start],['end',pickupLead(rule),occ.end]]){
  const a=alertFor(occ,minutes,at);
  if(a)result.push({id:occ.key+':'+kind,kind,...a,start});
 }
 return result;
}

// Inclusive occurrence date window (NOT reminder date). Fetch an extra day
// and filter alertAt for dispatch windows that cross KST midnight.
export function pickupAlerts(schedule,startDate,endDate){
 const days=buildCalendar({start:startDate,end:endDate,schedule}),seen=new Set(),alerts=[];
 for(const day of Object.values(days))for(const occ of day.planned){
  for(const a of pickupRemindersForOccurrence(occ,schedule?.rules)){
   if(seen.has(a.id))continue;
   seen.add(a.id);alerts.push(a);
  }
 }
 return alerts.sort((a,b)=>a.alertAt.localeCompare(b.alertAt)||a.id.localeCompare(b.id));
}
