import test from 'node:test';
import assert from 'node:assert/strict';
import {PICKUP_LEADS,pickupLead,pickupStartLead,pickupWeekdays,pickupForOccurrence,pickupRemindersForOccurrence,pickupAlerts,planPickupDispatch} from '../public/hub-preview/pickup-core.js';
import {freezeMonth} from '../public/hub-preview/core.js';

const rule=(extra={})=>({id:'study',title:'수학 학원',subject:'수학',weekdays:[1],start:'17:00',end:'18:00',pickupLeadMinutes:15,...extra});
const occ=(extra={})=>({key:'study:2027-01-04',ruleId:'study',date:'2027-01-04',title:'수학 학원',start:'17:00',end:'18:00',status:'planned',...extra});
test('pickup lead is strict, explicit zero valid and legacy/off values disabled',()=>{
 assert.deepEqual(PICKUP_LEADS,[0,5,10,15,20,30,40,45,60,90,120]);assert(Object.isFrozen(PICKUP_LEADS));
 for(const v of [null,undefined,'','0','10',false,true,-1,121,1.5,NaN,Infinity,{},[]])assert.equal(pickupLead({pickupLeadMinutes:v}),null);
 assert.equal(pickupLead(null),null);assert.equal(pickupLead({}),null);
 assert.equal(pickupLead(rule({pickupLeadMinutes:0})),0);
 for(const v of [1,7,120])assert.equal(pickupLead(rule({pickupLeadMinutes:v})),v);
});
test('current exact rule only: zero, changed lead, cancellation, deletion, malformed fields',()=>{
 const r=rule();assert.deepEqual(pickupForOccurrence(occ(),[r]),{
  leadMinutes:15,alertAt:'2027-01-04T08:45:00.000Z',alertDate:'2027-01-04',alertTime:'17:45',
  occurrenceKey:'study:2027-01-04',title:'수학 학원',end:'18:00',date:'2027-01-04'
 });
 assert.equal(pickupForOccurrence(occ(),[rule({pickupLeadMinutes:0})]).alertTime,'18:00');
 assert.equal(pickupForOccurrence(occ(),[rule({pickupLeadMinutes:30})]).alertTime,'17:30');
 for(const rules of [null,[],[rule({id:'other'})],[rule({pickupLeadMinutes:null})],[rule({pickupLeadMinutes:'15'})],[r,r]])assert.equal(pickupForOccurrence(occ(),rules),null);
 for(const invalid of [{status:'cancelled'},{status:'unknown'},{end:'24:00'},{end:'17:60'},{end:'6:30'},{date:'2027-02-30'},{date:'not-date'},{ruleId:''},{key:''},{title:''}])assert.equal(pickupForOccurrence(occ(invalid),[r]),null);
 const moved=pickupForOccurrence(occ({status:'moved',date:'2027-01-05',start:'19:00',end:'20:00'}),[r]);
 assert.equal(moved.alertTime,'19:45');assert.equal(moved.alertDate,'2027-01-05');assert.equal(moved.occurrenceKey,'study:2027-01-04');
});
test('KST alert can cross midnight and view range represents occurrence end date',()=>{
 const r=rule({weekdays:[5],start:'00:15',end:'00:30',pickupLeadMinutes:60,validFrom:'2027-01-01',validTo:'2027-01-01'});
 const schedule={rules:[r],exceptions:[],frozenByMonth:{}};
 const a=pickupAlerts(schedule,'2027-01-01','2027-01-01');
 assert.deepEqual(a,[{id:'study:2027-01-01:end',kind:'end',leadMinutes:60,alertAt:'2026-12-31T14:30:00.000Z',alertDate:'2026-12-31',alertTime:'23:30',occurrenceKey:'study:2027-01-01',title:'수학 학원',start:'00:15',end:'00:30',date:'2027-01-01'}]);
 assert.deepEqual(pickupAlerts(schedule,'2026-12-31','2026-12-31'),[]);
});
test('distant moved/frozen date and end stay frozen, live lead overrides old snapshot, cancellation/deletion/off skip and duplicates avoided',()=>{
 const old=rule({pickupLeadMinutes:5});
 const exceptions=[{key:'study:2027-01-04',status:'cancelled'},{key:'study:2027-01-11',status:'moved',date:'2027-03-03',start:'14:00',end:'15:00'}];
 const jan=freezeMonth('2027-01',[old],exceptions,'2026-12-30T12:00:00Z');
 const march=freezeMonth('2027-03',[old],[],'2027-02-28T12:00:00Z');
 const active=rule({pickupLeadMinutes:30,start:'19:00',end:'20:00',title:'현재 수업명'});
 const data={rules:[active],exceptions:[],frozenByMonth:{'2027-01':jan,'2027-03':march}};
 const raw=JSON.stringify(data);
 const moves=pickupAlerts(data,'2027-03-01','2027-03-07');
 const moved=moves.find(x=>x.occurrenceKey==='study:2027-01-11');
 assert.deepEqual(moved,{id:'study:2027-01-11:end',kind:'end',leadMinutes:30,alertAt:'2027-03-03T05:30:00.000Z',alertDate:'2027-03-03',alertTime:'14:30',occurrenceKey:'study:2027-01-11',title:'수학 학원',start:'14:00',end:'15:00',date:'2027-03-03'});
 assert.equal(moves.find(x=>x.occurrenceKey==='study:2027-03-01').alertTime,'17:30'); // frozen old end 18, not new 20
 assert.equal(moves.filter(x=>x.occurrenceKey==='study:2027-01-11').length,1);
 assert.equal(JSON.stringify(data),raw); // no changes to snapshots
 assert.equal(pickupAlerts(data,'2027-01-04','2027-01-04').length,0);
 assert.equal(pickupAlerts(data,'2027-01-11','2027-01-11').length,0);
 assert.deepEqual(pickupAlerts({...data,rules:[]},'2027-03-01','2027-03-07'),[]);
 assert.deepEqual(pickupAlerts({...data,rules:[rule({pickupLeadMinutes:null})]},'2027-03-01','2027-03-07'),[]);
 assert.equal(pickupAlerts({...data,rules:[rule({pickupLeadMinutes:0})]},'2027-03-03','2027-03-03')[0].alertTime,'15:00');
});
test('live arbitrary source month moves without a frozen snapshot, no fake alerts',()=>{
 const active=rule({pickupLeadMinutes:10,validFrom:'2027-01-01'});
 const schedule={rules:[active],exceptions:[{key:'study:2027-01-11',status:'moved',date:'2027-06-01',start:'21:00',end:'22:00'}]};
 const a=pickupAlerts(schedule,'2027-06-01','2027-06-01');
 assert.equal(a.length,1);assert.equal(a[0].alertTime,'21:50');assert.equal(a[0].occurrenceKey,'study:2027-01-11');
 assert.deepEqual(pickupAlerts(null,'2027-06-01','2027-06-01'),[]);
 assert.throws(()=>pickupAlerts(schedule,'2027-02-30','2027-03-01'),/invalid calendar date range/);
});

test('two leads with exact Tuesday Thursday Saturday Sunday restrictions, legacy default and strict invalid metadata',()=>{
 const settings=rule({weekdays:[0,1,2,3,4,5,6],pickupStartLeadMinutes:40,pickupLeadMinutes:30,pickupWeekdays:[2,4,6,0]});
 assert.deepEqual(pickupWeekdays(settings),[2,4,6,0]);assert.equal(pickupStartLead(settings),40);assert.equal(pickupLead(settings),30);
 assert.deepEqual(pickupWeekdays(rule()),[0,1,2,3,4,5,6]);
 for(const bad of [null,false,'2,4',[2,'4'],[2,7],[-1],[1,1],{},[]]){
  assert.deepEqual(pickupWeekdays(rule({pickupWeekdays:bad})),[]);
  assert.deepEqual(pickupRemindersForOccurrence(occ(),[rule({pickupWeekdays:bad,pickupStartLeadMinutes:40})]),[]);
 }
 for(const v of [null,undefined,'40',true,-1,121,0.1,NaN])assert.equal(pickupStartLead({pickupStartLeadMinutes:v}),null);
 assert.equal(pickupStartLead({pickupStartLeadMinutes:0}),0);
 const a=pickupAlerts({rules:[settings]},'2027-01-04','2027-01-10');
 assert.equal(a.length,8);assert.equal(new Set(a.map(x=>x.id)).size,8);
 assert.deepEqual([...new Set(a.map(x=>x.date))],['2027-01-05','2027-01-07','2027-01-09','2027-01-10']);
 assert(a.every(x=>x.kind==='start'?x.alertTime==='16:20'&&x.leadMinutes===40:x.kind==='end'&&x.alertTime==='17:30'&&x.leadMinutes===30));
 assert(pickupForOccurrence(occ(),[settings])===null); // Monday not selected
 const tuesday=occ({key:'study:2027-01-05',date:'2027-01-05'});
 assert.equal(pickupForOccurrence(tuesday,[settings]).alertTime,'17:30');
 assert(!('kind' in pickupForOccurrence(tuesday,[settings]))); // legacy output shape
 assert.deepEqual(pickupRemindersForOccurrence(tuesday,[rule({...settings,pickupLeadMinutes:null})]).map(x=>x.kind),['start']);
 assert.deepEqual(pickupRemindersForOccurrence(tuesday,[rule({...settings,pickupStartLeadMinutes:null})]).map(x=>x.kind),['end']);
});

test('source weekday restriction follows original frozen moved class, not actual moved day or live changed times',()=>{
 const original=rule({weekdays:[1,2],pickupWeekdays:[1,2],pickupLeadMinutes:5,pickupStartLeadMinutes:5});
 const ex=[{key:'study:2027-01-04',status:'moved',date:'2027-03-02',start:'14:00',end:'15:00'}, // Monday -> Tuesday: excluded
  {key:'study:2027-01-05',status:'moved',date:'2027-03-03',start:'19:00',end:'20:00'}, // Tuesday -> Wednesday: selected
  {key:'study:2027-01-12',status:'cancelled'}];
 const jan=freezeMonth('2027-01',[original],ex,'2026-12-30T12:00:00Z');
 const current=rule({weekdays:[1,2],pickupWeekdays:[2,4,6,0],pickupLeadMinutes:30,pickupStartLeadMinutes:40,start:'11:00',end:'12:00'});
 const s={rules:[current],exceptions:[],frozenByMonth:{'2027-01':jan}};
 const originalStr=JSON.stringify(s);
 const a=pickupAlerts(s,'2027-03-01','2027-03-07');
 const m=a.filter(x=>x.occurrenceKey==='study:2027-01-05');
 assert.deepEqual(m.map(x=>({id:x.id,kind:x.kind,date:x.date,time:x.alertTime,start:x.start,end:x.end})),[
  {id:'study:2027-01-05:start',kind:'start',date:'2027-03-03',time:'18:20',start:'19:00',end:'20:00'},
  {id:'study:2027-01-05:end',kind:'end',date:'2027-03-03',time:'19:30',start:'19:00',end:'20:00'}
 ]);
 assert(!a.some(x=>x.occurrenceKey==='study:2027-01-04'));
 assert(!pickupAlerts(s,'2027-01-12','2027-01-12').length);
 assert.equal(JSON.stringify(s),originalStr);
 assert.deepEqual(pickupAlerts({...s,rules:[]},'2027-03-03','2027-03-03'),[]);
 assert.deepEqual(pickupAlerts({...s,rules:[{...current,pickupWeekdays:[]}]},'2027-03-03','2027-03-03'),[]);
});

test('start and end reminders independently KST-cross midnight; same timestamp still distinct',()=>{
 const r=rule({weekdays:[0],start:'00:15',end:'00:30',pickupStartLeadMinutes:40,pickupLeadMinutes:30,pickupWeekdays:[0]});
 const a=pickupAlerts({rules:[r]},'2027-01-03','2027-01-03');
 assert.deepEqual(a.map(x=>[x.kind,x.alertAt,x.alertDate,x.alertTime]),[
  ['start','2027-01-02T14:35:00.000Z','2027-01-02','23:35'],
  ['end','2027-01-02T15:00:00.000Z','2027-01-03','00:00']
 ]);
 const same=pickupRemindersForOccurrence(occ({start:'17:30',end:'18:00'}),[rule({pickupStartLeadMinutes:10,pickupLeadMinutes:40})]);
 assert.equal(same.length,2);assert.equal(same[0].alertAt,same[1].alertAt);assert.notEqual(same[0].id,same[1].id);
 assert.deepEqual(pickupRemindersForOccurrence(occ({status:'cancelled'}),[r]),[]);
 assert.deepEqual(pickupRemindersForOccurrence(occ({key:'other:2027-01-04'}),[r]),[]);
});


const dispatchRule=rule({weekdays:[0,1,2,3,4,5,6],pickupWeekdays:[0,2,4,6],pickupStartLeadMinutes:40,pickupLeadMinutes:30,start:'17:30',end:'22:00'});
const schedule=(rules=[dispatchRule],exceptions=[],frozenByMonth={})=>({rules,exceptions,frozenByMonth});
const plan=(now,s=schedule(),options={})=>planPickupDispatch(s,{now,allowedWeekdays:[0,2,4,6],startLead:40,endLead:30,...options});
test('dispatch uses rolling lookahead rather than tomorrow 08:00 cutoff; precise KST, no early or stale send',()=>{
 const p=plan('2026-12-28T20:01:00+09:00',schedule(),{lookAheadMinutes:1800});
 assert.deepEqual(p.future.map(x=>[x.date,x.kind,x.alertAt]),[
  ['2026-12-29','start','2026-12-29T07:50:00.000Z'],['2026-12-29','end','2026-12-29T12:30:00.000Z']]);
 assert.equal(p.due.length,0);
 assert.equal(plan('2026-12-29T16:49:59+09:00').due.length,0);
 assert.equal(plan('2026-12-29T16:50:00+09:00').due[0].remainingMinutes,40);
 assert.equal(plan('2026-12-29T16:55:00+09:00').due[0].remainingMinutes,35);
 assert.equal(plan('2026-12-29T16:55:01+09:00').due.length,0);
 assert.equal(plan('2026-12-29T17:31:00+09:00').due.length,0);
 const early=rule({...dispatchRule,start:'08:40',end:'09:40'});
 assert.equal(plan('2026-12-28T20:00:00+09:00',schedule([early])).future[0].alertAt,'2026-12-28T23:00:00.000Z');
});
test('dispatch respects original authorization even if saved metadata permits other days; legacy not external authorization',()=>{
 const tooBroad={...dispatchRule,pickupWeekdays:[0,1,2,3,4,5,6]};
 assert.equal(plan('2026-12-28T16:50:00+09:00',schedule([tooBroad])).due.length,0);
 const noDays={...dispatchRule};delete noDays.pickupWeekdays;
 assert.equal(plan('2026-12-29T16:50:00+09:00',schedule([noDays])).due.length,0);
 assert.equal(plan('2026-12-29T16:50:00+09:00',schedule([{...dispatchRule,pickupStartLeadMinutes:5}])).due.length,0);
 assert.equal(plan('2026-12-29T16:50:00+09:00',schedule([{...dispatchRule,pickupWeekdays:[]}])).due.length,0);
 assert.throws(()=>planPickupDispatch(schedule(),{now:'2026-12-29T16:50:00',allowedWeekdays:[2],startLead:40,endLead:30}),/invalid/);
});
test('same-time privacy-minimal notifications are coalesced and accepted/uncertain receipts suppress duplicates',()=>{
 const s=schedule([dispatchRule,{...dispatchRule,id:'extra',title:'private student text'}]);
 const p=plan('2026-12-29T16:50:00+09:00',s);
 assert.equal(p.due.length,1);
 assert.deepEqual(p.due[0].ids,['extra:2026-12-29:start','study:2026-12-29:start']);
 assert(!JSON.stringify(p).includes('private student text'));
 for(const state of ['accepted','uncertain']){
  const receipts=p.due[0].ids.map(id=>({id,alertAt:p.due[0].alertAt,noticeKey:p.due[0].noticeKey,state}));
  assert.equal(plan('2026-12-29T16:50:10+09:00',s,{receipts}).due.length,0);
 }
 assert.equal(plan('2026-12-29T16:50:10+09:00',s,{receipts:[{state:'accepted',noticeKey:p.due[0].noticeKey}]}).due.length,0);
});
test('amended class re-evaluated immediately, old time canceled, previously delivered ID flagged without repeat',()=>{
 const old=plan('2026-12-29T16:50:00+09:00').due[0];
 const s=schedule([dispatchRule],[{key:'study:2026-12-29',status:'moved',date:'2026-12-30',start:'10:00',end:'11:00'}]);
 assert.equal(plan('2026-12-29T16:50:00+09:00',s).due.length,0);
 assert(plan('2026-12-29T16:50:00+09:00',s).future.some(x=>x.alertAt==='2026-12-30T00:20:00.000Z'));
 const changed=plan('2026-12-30T09:20:00+09:00',s,{receipts:[{id:old.ids[0],alertAt:old.alertAt,state:'accepted',noticeKey:old.noticeKey}]});
 assert.equal(changed.due.length,0);assert.equal(changed.changedAfterReceipt.length,1);
 const cancelled=schedule([dispatchRule],[{key:'study:2026-12-29',status:'cancelled'}]);
 assert.equal(plan('2026-12-29T16:50:00+09:00',cancelled).due.length,0);
});
test('dispatch handles moved frozen original-date and KST cross-midnight',()=>{
 const r=rule({...dispatchRule,weekdays:[2],start:'00:00',end:'00:10',validFrom:'2026-12-01',validTo:'2026-12-31'});
 const ex=[{key:'study:2026-12-29',status:'moved',date:'2027-01-03',start:'00:00',end:'00:10'}];
 const frozen=freezeMonth('2026-12',[r],ex,'2026-11-30T00:00:00Z');
 const s=schedule([r],ex,{'2026-12':frozen});
 const p=plan('2027-01-02T23:20:00+09:00',s);
 assert.equal(p.due[0].date,'2027-01-03');assert.equal(p.due[0].kind,'start');
 assert.equal(p.due[0].ids[0],'study:2026-12-29:start');
 assert.equal(p.future[0].alertAt,'2027-01-02T14:40:00.000Z');
});
