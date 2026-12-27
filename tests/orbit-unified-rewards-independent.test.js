import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import {PGlite} from '@electric-sql/pglite';

const A='10000000-0000-4000-8000-000000000001';
const B='10000000-0000-4000-8000-000000000002';
const C='10000000-0000-4000-8000-000000000003';
const request=n=>'30000000-0000-4000-8000-'+String(n).padStart(12,'0');
const migration='20261229000000_orbit_unified_rewards.sql';
const source=n=>fs.readFile(new URL('../supabase/migrations/'+n,import.meta.url),'utf8');

test('unified wallet independent: populated legacy balances/coupons, source-safe spend and recipient ownership, replay and rollback', async()=>{
 const db=new PGlite();
 const q=async(s,params=[]) => (await db.query(s,params)).rows;
 const rpc=async(name,params=[],casts=[]) => (await q(`select public.${name}(${params.map((_,i)=>'$'+(i+1)+(casts[i]?'::'+casts[i]:'')).join(',')}) as v`,params))[0].v;
 const as=uid=>db.exec(`reset role;set role authenticated;set app.user_id='${uid}';`);
 const day='2026-12-27';
 try{
  await db.exec(`create schema auth;create role anon;create role authenticated;
  create table auth.users(id uuid primary key);
  create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('app.user_id',true),'')::uuid$$;
  grant usage on schema public,auth to anon,authenticated;
  alter default privileges in schema public grant all on tables to anon,authenticated;
  insert into auth.users values('${A}'),('${B}'),('${C}');`);
  for(const n of ['20261129_voca_battle.sql','20261129_voca_decks.sql','20261129_voca_time_pouch.sql','20261201_bookleader.sql','20261227_orbit_master_integration.sql','20261228000000_master_parent_basic.sql']) await db.exec(await source(n));
  const rows=Array.from({length:80},(_,i)=>{
   const id='PARENT-EASY-fixture-'+i,p=i%20;
   return {item_id:id,version:1,standard:'fixture-'+Math.floor(i/20),family:id,category:p<12?'concept':p<18?'application':'reasoning',prompt:'Synthetic reward test '+id,options:['bad','right-'+id,'other','other2'],answer:1,explanation:'fixture only'};
  });
  await q('insert into orbit_private.teaching_bank select * from jsonb_to_recordset($1::jsonb) as x(item_id text,version int,standard text,family text,category text,prompt text,options jsonb,answer int,explanation text)',[JSON.stringify(rows)]);
  const newCharacter=async(name)=>(await q("insert into public.voca_characters(name,avatar_key,color) values($1,'cat','#56ccf2') returning id",[name]))[0].id;
  const start=scope=>rpc('master_teaching_start',[[scope]],['text[]']);
  const solve=exam=>Object.fromEntries(exam.questions.map(z=>[z.id,z.options.indexOf('right-'+z.id)]));
  const submit=async(exam,answers=solve(exam))=>rpc('master_teaching_submit',[exam.id,JSON.stringify(answers)],['uuid','jsonb']);
  const setRecipient=id=>rpc('orbit_reward_set_recipient',[id],['uuid']);
  const status=()=>rpc('orbit_reward_status');
  const balance=(w,id)=>Number(w.characters.find(c=>c.id===id).balance);
  const use=(n,id,minutes)=>rpc('use_voca_ticket',[request(n),id,minutes,'독립 검증',day],['uuid','uuid','int','text','date']);
  const cancel=id=>rpc('cancel_voca_ticket_use',[id],['uuid']);
  const remove=id=>rpc('delete_voca_battle',[id],['uuid']);
  await as(A);
  const a=await newCharacter('A');
  const old=await start('fixture-0'), oldResult=await submit(old);
  assert.equal(oldResult.result.couponGranted,true);
  const originalCoupon=(await rpc('master_teaching_status')).coupons[0];
  await q("update public.bookleader_coupons set status='requested' where id=$1",[originalCoupon.id]);
  await q("update public.bookleader_coupons set status='approved' where id=$1",[originalCoupon.id]);
  const legacyBefore=(await rpc('master_teaching_status')).coupons[0]; // pending approved legacy stays unchanged
  await as(B);
  const b1=await newCharacter('B1'), b2=await newCharacter('B2'), hidden=await newCharacter('hidden-learner');
  await q('update public.voca_characters set hidden=true where id=$1',[hidden]);
  const deck=(await q("insert into public.voca_decks(title,total_units) values('독립 검증 덱',5) returning id"))[0].id;
  const battle=(n,sa,sb)=>rpc('record_voca_battle',[request(n),deck,1,1,'mixed',20,b1,b2,sa,sb,day],['uuid','uuid','int','int','text','int','uuid','uuid','int','int','date']);
  const oldWin1=await battle(1,18,2), oldWin2=await battle(2,18,2), oldWinOther=await battle(3,2,18);
  const oldUse=await use(4,b1,7);
  const cancelledPre=await use(5,b2,3);
  await cancel(cancelledPre);
  const ticketsBefore=await q('select * from public.voca_tickets order by id');
  const usesBefore=await q('select * from public.voca_ticket_uses order by id');
  const pendingExam=await start('fixture-0'); // Open before transition, grade preserved after migration.

  // A migration failure just before COMMIT must not alter persisted legacy records.
  await db.exec('reset role');
  const sql=await source(migration);
  const preservedFunctions=()=>q(`select n.nspname,p.proname,md5(pg_get_functiondef(p.oid)) as definition
    from pg_proc p join pg_namespace n on n.oid=p.pronamespace
    where (n.nspname='public' and p.proname in ('record_voca_battle','use_voca_ticket','cancel_voca_ticket_use','bookleader_record_spin','master_teaching_start'))
       or (n.nspname='orbit_private' and p.proname='guard_master_coupon') order by n.nspname,p.proname,p.oid`);
  const untouched=await preservedFunctions();assert.equal(untouched.length,6);
  assert.match(sql,/^begin;/m);assert.match(sql,/commit;\s*$/i);
  await assert.rejects(db.exec(sql.replace(/commit;\s*$/i,'select 1/0;\ncommit;')),/division by zero/);
  await db.exec('rollback;');
  assert.equal((await q("select count(*)::int n from information_schema.columns where table_schema='public' and table_name='voca_tickets' and column_name='master_attempt_id'"))[0].n,0);
  await as(B);
  assert.deepEqual(await q('select * from public.voca_tickets order by id'),ticketsBefore);
  assert.deepEqual(await q('select * from public.voca_ticket_uses order by id'),usesBefore);
  await db.exec('reset role');
  await db.exec(sql);
  await db.exec(sql);
  assert.deepEqual(await preservedFunctions(),untouched);
  for(const sig of ['public.orbit_reward_status()','public.orbit_reward_set_recipient(uuid)','public.master_teaching_status()','public.master_teaching_submit(uuid,jsonb)','public.delete_voca_battle(uuid)']){
   const canRole=async role=>(await q('select has_function_privilege($1,$2,\'EXECUTE\') as allowed',[role,sig]))[0].allowed;
   assert.equal(await canRole('anon'),false);assert.equal(await canRole('authenticated'),true);
  }
  for(const sig of ['orbit_private.credit_pending_master_rewards(uuid,uuid)','orbit_private.teaching_public(orbit_private.teaching_attempts)'])
   for(const role of ['anon','authenticated'])assert.equal((await q('select has_function_privilege($1,$2,\'EXECUTE\') as allowed',[role,sig]))[0].allowed,false);
  for(const table of ['orbit_private.reward_master_earns','orbit_private.reward_recipients']){
   assert.equal((await q("select relrowsecurity from pg_class where oid=$1::regclass",[table]))[0].relrowsecurity,true);
   for(const role of ['anon','authenticated'])for(const permission of ['SELECT','INSERT','UPDATE','DELETE'])assert.equal((await q('select has_table_privilege($1,$2,$3) as allowed',[role,table,permission]))[0].allowed,false);
  }
  await as(B);
  let s=await status();assert.equal(s.recipient_id,null);assert.equal(Number(s.pending_minutes),0);
  assert.equal(balance(s,b1),13);assert.equal(balance(s,b2),10);
  assert.equal(s.transactions.filter(x=>x.source==='VOCA').length,3);
  assert.equal(s.transactions.filter(x=>x.canceled_at).length,1);
  assert.deepEqual(await q('select id,user_id,character_id,battle_id,minutes,created_at from public.voca_tickets order by id'),ticketsBefore);
  assert.deepEqual(await q('select * from public.voca_ticket_uses order by id'),usesBefore);

  // User A already received the pre-transition coupon today; that same day cannot be rewarded twice.
  await as(A);await setRecipient(a);
  assert.deepEqual((await rpc('master_teaching_status')).coupons[0],legacyBefore);
  const dup=await submit(await start('fixture-1'));assert.equal(dup.result.score,10);assert.equal(dup.result.timeGranted,false);
  assert.equal(balance(await status(),a),0);
  assert.equal(await rpc('master_teaching_result',[old.id],['uuid']).then(x=>x.result.couponGranted),true);
  await q("update public.bookleader_coupons set status='used' where id=$1",[legacyBefore.id]);
  assert.equal((await rpc('master_teaching_status')).coupons[0].status,'used');

  // User B must explicitly select their own visible character, not another user's or hidden one.
  await as(B);
  await assert.rejects(setRecipient(a),/캐릭터/);await assert.rejects(setRecipient(hidden),/캐릭터/);
  assert.deepEqual(await start('fixture-1'),pendingExam);
  const result=await submit(pendingExam);
  assert.equal(result.result.score,10);assert.equal(result.result.timeGranted,true);assert.equal(result.result.rewardPending,true);
  assert.deepEqual(await submit(pendingExam,{}),result);
  s=await status();
  assert.equal(Number(s.pending_minutes),10);assert.equal(balance(s,b1),13);
  assert.equal(s.transactions.filter(x=>x.source==='MASTER').length,1);assert.equal(s.transactions.find(x=>x.source==='MASTER').pending,true);
  await assert.rejects(use(6,b1,14),/부족/); // Cannot spend the pending 10 minutes.
  s=await setRecipient(b1);assert.equal(s.recipient_id,b1);assert.equal(Number(s.pending_minutes),0);assert.equal(balance(s,b1),23);
  assert.equal(s.transactions.filter(x=>x.source==='MASTER').length,1);
  assert.equal(s.transactions.find(x=>x.source==='MASTER').pending,false);
  assert.equal(s.transactions.find(x=>x.source==='MASTER').character_id,b1);
  assert.equal((await q('select count(*)::int n from public.voca_tickets where master_attempt_id is not null'))[0].n,1);
  s=await setRecipient(b2);assert.equal(s.recipient_id,b2);assert.equal(balance(s,b1),23);assert.equal(balance(s,b2),10);
  await setRecipient(b1);assert.equal(balance(await status(),b1),23);
  assert.equal((await submit(await start('fixture-1'))).result.timeGranted,false);
  assert.equal((await rpc('master_teaching_status')).coupons.length,0); // New +10 is not a second coupon.
  assert.equal((await rpc('master_teaching_status')).history.find(h=>h.id===pendingExam.id).rewardPending,false);
  assert.equal((await rpc('master_teaching_result',[pendingExam.id],['uuid'])).result.rewardPending,false);
  assert.deepEqual(await submit(pendingExam,{}), {...result,result:{...result.result,rewardPending:false}});

  // One shared ledger, independently use through existing Voca API and delete/cancel safely.
  const spent=await use(7,b1,23);assert.equal(await use(7,b1,23),spent);
  assert.equal(balance(await status(),b1),0);
  await assert.rejects(use(8,b1,1),/부족/);await assert.rejects(remove(oldWin1),/이미 사용한/);
  await cancel(spent);await cancel(spent);
  assert.equal(balance(await status(),b1),23);
  const use13=await use(9,b1,13);
  await remove(oldWin1);assert.equal(balance(await status(),b1),0); // NULL battle_id MASTER minutes MUST count for this deletion.
  await assert.rejects(remove(oldWin2),/이미 사용한/);
  await cancel(use13);await remove(oldWin2);assert.equal(balance(await status(),b1),3);
  assert.equal(balance(await status(),b2),10);
  await assert.rejects(q('update public.voca_tickets set minutes=99'),/permission denied/);
  await assert.rejects(q('select * from orbit_private.reward_master_earns'),/permission denied/);
  await assert.rejects(q('select * from orbit_private.reward_recipients'),/permission denied/);

  // Separate account sees nothing from others and cannot spend/cancel/claim an award.
  await as(C);
  assert.deepEqual((await status()).characters,[]);assert.deepEqual((await status()).transactions,[]);
  await assert.rejects(setRecipient(b1),/캐릭터/);
  await assert.rejects(use(10,b1,1),/캐릭터/);
  await assert.rejects(cancel(oldUse),/찾을 수 없습니다/);
  await assert.rejects(remove(oldWinOther),/찾을 수 없습니다/);
  await assert.rejects(rpc('master_teaching_result',[pendingExam.id],['uuid']),/찾지/);
  await assert.rejects(submit(pendingExam),/찾지/);
  const c=await newCharacter('C');await setRecipient(c);
  const cExam=await start('fixture-2'),cResult=await submit(cExam);
  assert.equal(cResult.result.timeGranted,true);assert.equal(cResult.result.rewardPending,false);assert.equal(balance(await status(),c),10);
  assert.equal((await status()).transactions.length,1);assert.equal((await rpc('master_teaching_status')).coupons.length,0);
  await db.exec("reset role;set role anon;set app.user_id='';");
  await assert.rejects(status(),/permission denied/);
  await assert.rejects(setRecipient(b1),/permission denied/);
  await db.exec('reset role');
  assert.equal((await q('select count(*)::int n from orbit_private.reward_master_earns'))[0].n,2);
  assert.equal((await q('select count(*)::int n from public.voca_tickets where master_attempt_id is not null'))[0].n,2);
 }finally{await db.close();}
});
