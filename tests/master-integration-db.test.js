import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import {PGlite} from '@electric-sql/pglite';
import {freezeMonth} from '../public/hub-preview/core.js';
const A='10000000-0000-4000-8000-000000000001',B='10000000-0000-4000-8000-000000000002';
const migration='20261227_orbit_master_integration.sql';
const sql=n=>fs.readFile(new URL('../supabase/migrations/'+n,import.meta.url),'utf8');
async function setup(){
 const db=new PGlite();
 await db.exec(`create schema auth;create role anon;create role authenticated;
 create table auth.users(id uuid primary key);
 create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('app.user_id',true),'')::uuid$$;
 grant usage on schema public,auth to anon,authenticated;
 alter default privileges in schema public grant all on tables to anon,authenticated;
 insert into auth.users values ('${A}'),('${B}');`);
 for(const name of ['20261129_voca_battle.sql','20261129_voca_decks.sql','20261129_voca_time_pouch.sql','20261201_bookleader.sql'])await db.exec(await sql(name));
 // Existing populated fixture: must not be affected by migration/replay.
 await db.exec(`insert into public.bookleader_coupons(user_id,id,label,status) values('${A}','legacy1','기존 간식','issued');
 insert into public.voca_decks(id,user_id,title,total_units) values ('20000000-0000-4000-8000-000000000001','${A}','test deck',10),('20000000-0000-4000-8000-000000000002','${B}','other deck',10);`);
 await db.exec(await sql(migration));
 await db.exec(await sql(migration));
 // Synthetic test bank only! Actual question key is seeded privately outside Git.
 const rows=[];
 for(let s=1;s<=4;s++)for(let i=0;i<10;i++){
  let id='mock-'+s+'-'+i;rows.push({item_id:id,version:1,standard:'mock-standard-'+s,family:id,category:i<3?'concept':i<7?'application':'reasoning',prompt:'Synthetic arithmetic '+(s+i),options:['bad','right-'+id,'other'],answer:1,explanation:'fixture only'})
 }
 await db.query(`insert into orbit_private.teaching_bank select * from jsonb_to_recordset($1::jsonb) as x(item_id text,version int,standard text,family text,category text,prompt text,options jsonb,answer int,explanation text)`,[JSON.stringify(rows)]);
 return db;
}
test('additive integration: role isolation, server-only marking and reward redemption, saved learner/schedule/voca data',async()=>{
 const db=await setup();
 const q=async(s,params=[]) => (await db.query(s,params)).rows;
 const rpc=async(name,params=[],casts=[]) => (await q(`select public.${name}(${params.map((p,i)=>'$'+(i+1)+(casts[i]?'::'+casts[i]:'')).join(',')}) as v`,params))[0].v;
 const as=async uid=>{await db.exec('reset role;set role authenticated;set app.user_id=\''+uid+'\'');};
 const deck='20000000-0000-4000-8000-000000000001',otherDeck='20000000-0000-4000-8000-000000000002';
 try{
  await as(A);
  assert.equal((await q('select count(*)::int c from public.bookleader_coupons'))[0].c,1);
  await db.exec(`update public.bookleader_coupons set status='requested' where id='legacy1'`);
  await assert.rejects(q('select * from orbit_private.teaching_bank'),/permission denied/);
  const mk=async(s)=>rpc('master_teaching_start',[[s]],['text[]']);
  let x=await mk('mock-standard-1');assert.equal(x.questions.length,10);
  assert.deepEqual(x.questions.reduce((a,q)=>(a[q.category]=(a[q.category]||0)+1,a),{}),{concept:3,application:4,reasoning:3});
  assert(x.questions.every(q=>!('answer'in q)&&!('explanation'in q)&&q.standard==='mock-standard-1'));
  assert.equal((await mk('mock-standard-2')).id,x.id);
  await assert.rejects(rpc('master_teaching_result',[x.id],['uuid']),/완료/);
  let answers=Object.fromEntries(x.questions.map(q=>[q.id,q.options.indexOf('right-'+q.id)]));
  answers[x.questions[0].id]=(answers[x.questions[0].id]+1)%3;
  await assert.rejects(rpc('master_teaching_submit',[x.id,'{}'],['uuid','jsonb']),/10문항/);
  let done=await rpc('master_teaching_submit',[x.id,JSON.stringify(answers)],['uuid','jsonb']);
  assert.equal(done.result.score,9);assert.equal(done.result.couponGranted,false);
  await as(B);assert.equal((await rpc('master_teaching_status')).history.length,0);
  await assert.rejects(rpc('master_teaching_result',[x.id],['uuid']),/찾지/);
  await assert.rejects(rpc('master_teaching_submit',[x.id,JSON.stringify(answers)],['uuid','jsonb']),/찾지/);
  await as(A);
  let y=await mk('mock-standard-2');answers=Object.fromEntries(y.questions.map(q=>[q.id,q.options.indexOf('right-'+q.id)]));
  done=await rpc('master_teaching_submit',[y.id,JSON.stringify(answers)],['uuid','jsonb']);assert.equal(done.result.score,10);assert.equal(done.result.couponGranted,true);
  assert.deepEqual(await rpc('master_teaching_submit',[y.id,'{}'],['uuid','jsonb']),done);
  let z=await mk('mock-standard-3');answers=Object.fromEntries(z.questions.map(q=>[q.id,q.options.indexOf('right-'+q.id)]));
  assert.equal((await rpc('master_teaching_submit',[z.id,JSON.stringify(answers)],['uuid','jsonb'])).result.couponGranted,false);
  const cp=(await rpc('master_teaching_status')).coupons[0];assert.equal(cp.issuer,'master_teaching');
  await assert.rejects(q(`insert into public.bookleader_coupons(id,label,issuer) values('fake','fake','master_teaching')`),/서버/);
  await assert.rejects(q(`insert into public.bookleader_coupons(id,label) values('master-teach:fake','fake')`),/서버/);
  await assert.rejects(q(`update public.bookleader_coupons set label='fake' where id=$1`,[cp.id]),/발행 정보/);
  await assert.rejects(q(`delete from public.bookleader_coupons where id=$1`,[cp.id]),/삭제/);
  await assert.rejects(q(`update public.bookleader_coupons set status='used' where id=$1`,[cp.id]),/순서/);
  for (const status of ['requested','approved','used'])await q('update public.bookleader_coupons set status=$1 where id=$2',[status,cp.id]);
  await assert.rejects(q('update public.bookleader_coupons set status=\'issued\' where id=$1',[cp.id]),/순서/);
  assert.equal((await rpc('master_sync')).state.attempts.length,0);assert.equal((await rpc('master_sync')).events.length,0);
  const date=(await q(`select timezone('Asia/Seoul',clock_timestamp())::date::text as v`))[0].v;
  const instant=new Date().toISOString();
  const a={id:'a1',mode:'practice',at:date,itemId:'KR22-SCI1-BASIC-001',version:2,standard:'10통과1-01-01',answer:'가',correct:true};
  const ev={id:'a1',source:'master',kind:'outcome',date,updatedAt:instant,revision:1,learnerConfirmed:true,subject:'통합과학',mode:'self',durationKind:'unknown',items:1,correct:1,wrong:0,written:0,itemId:a.itemId,itemVersion:a.version,standard:a.standard,assessmentMode:a.mode};
  const merged=await rpc('master_sync',[JSON.stringify({v:1,attempts:[a]}),JSON.stringify([ev])],['jsonb','jsonb']);
  assert.deepEqual(merged.state.attempts,[a]);assert.deepEqual(merged.events,[ev]);
  assert.deepEqual(await rpc('master_sync',[JSON.stringify({v:1,attempts:[a]}),JSON.stringify([ev])],['jsonb','jsonb']),merged);
  await assert.rejects(rpc('master_sync',[JSON.stringify({attempts:[{...a,correct:false}]}),'[]'],['jsonb','jsonb']),/충돌/);
  const t0=new Date(Date.now()-60000).toISOString(), t1=new Date(Date.now()-30000).toISOString();
  // Valid active-window observation; future/overlap and changed event kind rejected.
  const act={id:'active1',source:'master',kind:'activity',date,updatedAt:instant,revision:1,learnerConfirmed:true,subject:'통합과학',mode:'self',durationKind:'timed',segments:[{start:t0,end:t1}]};
  const evSync=(v)=>rpc('master_sync',['{}',JSON.stringify([v])],['jsonb','jsonb']);
  assert.equal((await evSync(act)).events.length,2);
  await assert.rejects(evSync({...act,revision:2,segments:[{start:new Date(Date.now()+3600000).toISOString(),end:new Date(Date.now()+7200000).toISOString()}]}),/구간/);
  await assert.rejects(evSync({...act,revision:2,segments:[{start:t0,end:t1},{start:t0,end:t1}]}),/구간/);
  await assert.rejects(evSync({...act,revision:2,segments:[]}),/시간 형식/);
  await assert.rejects(evSync({...act,id:'a1',revision:2}),/식별 정보/);
  await assert.rejects(evSync({...ev,id:'no-attempt'}),/일치하지/);
  await assert.rejects(evSync({...ev,revision:2,correct:0,wrong:1}),/일치하지/);
  const sched=await rpc('orbit_schedule_get');assert.equal(sched.revision,0);
  await assert.rejects(rpc('orbit_schedule_save',[JSON.stringify({rules:[true],exceptions:[false],frozenByMonth:{garbage:'xx'}}),0],['jsonb','int']),/일정 형식/);
  const saved=await rpc('orbit_schedule_save',[JSON.stringify({rules:[],exceptions:[],frozenByMonth:{'2027-01':{month:'2027-01',revision:1,approvedAt:instant,rules:[],exceptions:[],occurrences:[]}}}),0],['jsonb','int']);
  assert.equal(saved.revision,1);await assert.rejects(rpc('orbit_schedule_save',[JSON.stringify(saved),0],['jsonb','int']),/다른 기기/);
  await assert.rejects(rpc('orbit_schedule_save',[JSON.stringify({...saved,frozenByMonth:{}}),1],['jsonb','int']),/확정/);
  const rules=[{id:'science-1',weekdays:[1],subject:'과학',title:'학원',start:'16:00',end:'17:00'}];
  const exceptions=[{key:'science-1:2027-02-01',status:'cancelled'},{key:'science-1:2027-02-22',status:'moved',date:'2027-03-01',start:'15:00',end:'16:00'}];
  const feb=freezeMonth('2027-02',rules,exceptions,instant);
  await assert.rejects(rpc('orbit_schedule_save',[JSON.stringify({rules,exceptions,frozenByMonth:{...saved.frozenByMonth,'2027-02':{...feb,occurrences:[]}}}),1],['jsonb','int']),/일치하지/);
  const febSaved=await rpc('orbit_schedule_save',[JSON.stringify({rules,exceptions,frozenByMonth:{...saved.frozenByMonth,'2027-02':feb}}),1],['jsonb','int']);
  assert.equal(febSaved.revision,2);assert.deepEqual(febSaved.frozenByMonth['2027-02'],feb);
  const words=[{en:'Alpha',ko:'첫째'},{en:'alpha',ko:'첫째'},{en:'Beta',ko:'둘째'}];
  const bank=await rpc('voca_photo_add',[deck,8,JSON.stringify(words)],['uuid','int','jsonb']);assert.equal(bank.added,2);
  assert.equal((await rpc('voca_photo_add',[deck,8,JSON.stringify(words)],['uuid','int','jsonb'])).added,0);
  const setId='30000000-0000-4000-8000-000000000001';
  const gen=()=>rpc('voca_photo_generate',[deck,8,8,'mixed',2,setId],['uuid','int','int','text','int','uuid']);
  const exam=await gen();assert.equal(exam.qs.length,2);assert.deepEqual(await gen(),exam);
  assert.deepEqual((await rpc('voca_photo_bank',[deck],['uuid'])).exams,[exam]);
  // Preserve different legitimate meanings but don't print duplicate ambiguous prompts.
  await rpc('voca_photo_add',[deck,8,JSON.stringify([{en:'Alpha',ko:'다른 뜻'}])],['uuid','int','jsonb']);
  const many=await rpc('voca_photo_generate',[deck,8,8,'en_ko',2,'30000000-0000-4000-8000-000000000002'],['uuid','int','int','text','int','uuid']);
  assert.equal(new Set(many.qs.map(q=>q.prompt.toLowerCase())).size,2);
  assert(many.qs.find(q=>q.prompt.toLowerCase()==='alpha').answer.includes('첫째'));
  assert(many.qs.find(q=>q.prompt.toLowerCase()==='alpha').answer.includes('다른 뜻'));
  await assert.rejects(rpc('voca_photo_generate',[deck,8,8,'en_ko',3,'30000000-0000-4000-8000-000000000003'],['uuid','int','int','text','int','uuid']),/부족/);
  await assert.rejects(q('update public.voca_decks set total_units=2 where id=$1',[deck]),/작게/);
  await as(B);
  assert.equal((await rpc('master_sync')).state.attempts.length,0);
  assert.equal((await rpc('orbit_schedule_get')).revision,0);
  await assert.rejects(rpc('voca_photo_bank',[deck],['uuid']),/내 단어장/);
  await assert.rejects(rpc('voca_photo_add',[deck,8,JSON.stringify(words)],['uuid','int','jsonb']),/내 단어장/);
  assert.equal((await rpc('voca_photo_bank',[otherDeck],['uuid'])).entries.length,0);
  await db.exec("reset role;set role anon;set app.user_id=''");
  await assert.rejects(rpc('master_teaching_status'),/permission denied/);
  await assert.rejects(rpc('master_sync'),/permission denied/);
 }finally{await db.close()}
});
