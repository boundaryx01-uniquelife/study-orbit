import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import {PGlite} from '@electric-sql/pglite';
import {freezeMonth} from '../public/hub-preview/core.js';
import {buildCalendar} from '../public/hub-preview/calendar-core.js';
import {pickupAlerts} from '../public/hub-preview/pickup-core.js';
import {effectiveOccurrences,amendFrozen,reviseRecurring,endRecurring} from '../public/hub-preview/schedule-amendments.js';
const instant=new Date().toISOString(),today='2027-02-08',key='eng:2027-02-09';
const rule={id:'eng',subject:'영어',title:'영어 학원',weekdays:[2],start:'16:00',end:'17:00',validFrom:'2027-01-01',pickupStartLeadMinutes:40,pickupLeadMinutes:30,pickupWeekdays:[2]};
const fixture=()=>({rules:[structuredClone(rule)],exceptions:[],frozenByMonth:{'2027-02':freezeMonth('2027-02',[rule],[],instant)}});
test('approved month remains immutable across move/cancel/restore; calendar and pickup follow effective date',()=>{
 const s=fixture(),before=structuredClone(s.frozenByMonth);
 assert.throws(()=>amendFrozen(s,'2027-02','eng:2027-02-02','cancel',{},today,instant),/지난/);
 amendFrozen(s,'2027-02',key,'move',{date:'2027-03-06',start:'13:30',end:'14:30'},today,instant);
 assert.deepEqual(s.frozenByMonth,before);
 let plan=buildCalendar({start:'2027-03-06',end:'2027-03-06',schedule:s})['2027-03-06'].planned;
 assert.equal(plan.length,1);assert.equal(plan[0].key,key);assert.equal(plan[0].status,'moved');assert.equal(plan[0].amended,true);assert.equal(plan[0].amendmentCount,1);
 assert.deepEqual(pickupAlerts(s,'2027-03-06','2027-03-06').map(a=>a.alertTime),['12:50','14:00']);
 assert.equal(buildCalendar({start:'2027-02-09',end:'2027-02-09',schedule:s})['2027-02-09'].planned.length,0);
 amendFrozen(s,'2027-02',key,'cancel',{},today,instant);
 assert.equal(buildCalendar({start:'2027-03-06',end:'2027-03-06',schedule:s})['2027-03-06'].planned[0].status,'cancelled');
 assert.equal(pickupAlerts(s,'2027-03-06','2027-03-06').length,0);
 amendFrozen(s,'2027-02',key,'restore',{},today,instant);
 assert.equal(effectiveOccurrences('2027-02',s.rules,s.exceptions,s.frozenByMonth).find(o=>o.key===key).status,'planned');
 assert.equal(s.exceptions.find(e=>e.key===key).amendment.history.length,3);
 assert.deepEqual(s.frozenByMonth,before);
});
test('repeat edit preserves old rule, frozen months, and compatible future exception',()=>{
 const s=fixture();s.exceptions.push({key:'eng:2027-03-09',status:'moved',date:'2027-03-10',start:'18:00',end:'19:00'});
 const before=structuredClone(s.frozenByMonth);
 assert.throws(()=>reviseRecurring(s,'eng',{...rule,id:'new',validFrom:'2027-02-15'},today),/미확정/);
 assert.throws(()=>reviseRecurring(s,'eng',{...rule,id:'new',validFrom:'2027-03-01',weekdays:[3]},today),/휴강/);
 reviseRecurring(s,'eng',{...rule,id:'new',validFrom:'2027-03-01',start:'17:00',end:'18:00'},today);
 assert.deepEqual(s.frozenByMonth,before);assert.equal(s.rules[0].validTo,'2027-02-28');assert.equal(s.rules[1].previousRuleId,'eng');
 assert.equal(effectiveOccurrences('2027-01',s.rules,s.exceptions,s.frozenByMonth)[0].start,'16:00');
 assert.equal(effectiveOccurrences('2027-03',s.rules,s.exceptions,s.frozenByMonth).find(o=>o.key==='new:2027-03-09').date,'2027-03-10');
 assert(s.exceptions.some(e=>e.key==='eng:2027-03-09'));
 assert.throws(()=>endRecurring(s,'new','2027-03-01'),/휴강/);
});
test('actual schedule RPC accepts amendment metadata while keeping original snapshot',async()=>{
 const db=new PGlite(),uid='10000000-0000-4000-8000-000000000001';
 try{
  await db.exec(`create schema auth;create role anon;create role authenticated;create table auth.users(id uuid primary key);
  create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('app.user_id',true),'')::uuid$$;
  grant usage on schema public,auth to anon,authenticated;alter default privileges in schema public grant all on tables to anon,authenticated;insert into auth.users values ('${uid}');`);
  for(const name of ['20261129_voca_battle.sql','20261129_voca_decks.sql','20261129_voca_time_pouch.sql','20261201_bookleader.sql','20261227_orbit_master_integration.sql'])await db.exec(await fs.readFile(new URL('../supabase/migrations/'+name,import.meta.url),'utf8'));
  await db.exec(`set role authenticated;set app.user_id='${uid}'`);
  const save=async(s,r)=>(await db.query('select public.orbit_schedule_save($1::jsonb,$2::int) as v',[JSON.stringify(s),r])).rows[0].v;
  let s=await save(fixture(),0),before=structuredClone(s.frozenByMonth);
  amendFrozen(s,'2027-02',key,'move',{date:'2027-03-06',start:'13:30',end:'14:30'},today,instant);
  s=await save(s,1);assert.equal(s.revision,2);assert.deepEqual(s.frozenByMonth,before);assert.equal(s.exceptions[0].amendment.history.length,1);
  assert.deepEqual(pickupAlerts(s,'2027-03-06','2027-03-06').map(a=>a.alertTime),['12:50','14:00']);
  amendFrozen(s,'2027-02',key,'restore',{},today,instant);s=await save(s,2);assert.equal(s.exceptions[0].amendment.history.length,2);assert.deepEqual(s.frozenByMonth,before);
  const invalid=structuredClone(s);invalid.frozenByMonth['2027-02'].occurrences=[];
  await assert.rejects(save(invalid,3),/확정/);
 }finally{await db.close()}
});
