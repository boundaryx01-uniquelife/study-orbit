import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import {PGlite} from '@electric-sql/pglite';
const A='10000000-0000-4000-8000-000000000001',B='10000000-0000-4000-8000-000000000002';
const request=n=>`30000000-0000-4000-8000-${String(n).padStart(12,'0')}`;
const sql=n=>fs.readFile(new URL('../supabase/migrations/'+n,import.meta.url),'utf8');
const rewardMigration='20261229000000_orbit_unified_rewards.sql';

test('unified wallet: legacy records, one/day, pending then recipient, same Voca ledger, isolation and replay',async()=>{
 const db=new PGlite();
 try{
  await db.exec(`create schema auth;create role anon;create role authenticated;create table auth.users(id uuid primary key);
   create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('app.user_id',true),'')::uuid$$;
   grant usage on schema public,auth to anon,authenticated;
   alter default privileges in schema public grant all on tables to anon,authenticated;
   insert into auth.users values ('${A}'),('${B}');`);
  for(const name of ['20261129_voca_battle.sql','20261129_voca_decks.sql','20261129_voca_time_pouch.sql','20261201_bookleader.sql','20261227_orbit_master_integration.sql'])await db.exec(await sql(name));
  const q=async(s,p=[]) => (await db.query(s,p)).rows;
  const rpc=async(name,params=[],casts=[]) => (await q(`select public.${name}(${params.map((_,i)=>'$'+(i+1)+(casts[i]?'::'+casts[i]:'')).join(',')}) v`,params))[0].v;
  const as=async uid=>db.exec(`reset role;set role authenticated;set app.user_id='${uid}'`);
  const id=async(s,p=[]) => (await q(s,p))[0].id;
  const character=name=>id("insert into public.voca_characters(name,avatar_key,color) values($1,'cat','#abcdef') returning id",[name]);
  const balance=(w,c)=>w.characters.find(x=>x.id===c).balance;
  const status=()=>rpc('orbit_reward_status');
  const pick=c=>rpc('orbit_reward_set_recipient',[c],['uuid']);
  const use=(n,c,m)=>rpc('use_voca_ticket',[request(n),c,m,'게임','2026-12-20'],['uuid','uuid','int','text','date']);
  const cancel=id=>rpc('cancel_voca_ticket_use',[id],['uuid']);
  const remove=id=>rpc('delete_voca_battle',[id],['uuid']);
  const start=s=>rpc('master_teaching_start',[[s]],['text[]']);
  const submit=(x,wrong=false)=>{
   const answers=Object.fromEntries(x.questions.map(z=>[z.id,z.options.indexOf('right-'+z.id)]));
   if(wrong)answers[x.questions[0].id]=(answers[x.questions[0].id]+1)%4;
   return rpc('master_teaching_submit',[x.id,JSON.stringify(answers)],['uuid','jsonb']);
  };
  const parentStatus=()=>rpc('master_teaching_status');
  const mk=(item_id,standard,category)=>({item_id,version:1,standard,family:item_id,category,prompt:'Synthetic '+item_id,options:['wrong','right-'+item_id,'other','another'],answer:1,explanation:'fixture'});
  const rows=[
   ...Array.from({length:10},(_,i)=>mk('legacy-'+i,'legacy',i<3?'concept':i<7?'application':'reasoning')),
   ...Array.from({length:8},(_,s)=>Array.from({length:20},(_,i)=>mk('PARENT-EASY-fixture-'+s+'-'+i,'scope-'+s,i<12?'concept':i<18?'application':'reasoning'))).flat()
  ];
  await q('insert into orbit_private.teaching_bank select * from jsonb_to_recordset($1::jsonb) x(item_id text,version int,standard text,family text,category text,prompt text,options jsonb,answer int,explanation text)',[JSON.stringify(rows)]);
  await as(A);
  const a=await character('학습자'),adult=await character('아빠');
  const deck=await id("insert into public.voca_decks(title,total_units) values('기존 단어장',10) returning id");
  const battle=n=>rpc('record_voca_battle',[request(n),deck,1,1,'mixed',20,a,adult,15,5,'2026-12-20'],['uuid','uuid','int','int','text','int','uuid','uuid','int','int','date']);
  const b1=await battle(1),b2=await battle(2);
  const u1=await use(10,a,7),u2=await use(11,a,3);await cancel(u2);
  await q("insert into public.bookleader_coupons(id,label,status) values('old-reward','기존 독서 보상','issued')");
  const old=await start('legacy'),oldDone=await submit(old);
  assert.equal(oldDone.result.couponGranted,true);assert.equal(oldDone.result.score,10);
  const oldCoupon=(await parentStatus()).coupons[0];assert.equal(oldCoupon.issuer,'master_teaching');
  const oldUse=(await q('select * from public.voca_ticket_uses where id=$1',[u2]))[0];assert.ok(oldUse.canceled_at);
  const oldTicketRows=await q('select id,battle_id,character_id,minutes,created_at from public.voca_tickets order by id');
  await as(B);const other=await character('다른 학습자');
  await db.exec('reset role');
  await db.exec(await sql('20261228000000_master_parent_basic.sql'));
  await db.exec(await sql(rewardMigration));await db.exec(await sql(rewardMigration)); // safe replay
  assert.equal((await q('select count(*)::int n from orbit_private.reward_master_earns'))[0].n,0);
  assert.deepEqual(await q('select id,battle_id,character_id,minutes,created_at from public.voca_tickets order by id'),oldTicketRows);
  await as(A);
  let w=await status();assert.equal(w.recipient_id,null);assert.equal(w.pending_minutes,0);assert.equal(w.characters.length,2);
  assert.deepEqual(w.characters.find(x=>x.id===a),{id:a,name:'학습자',hidden:false,issued:20,used:7,balance:13});
  assert.equal(w.transactions.filter(x=>x.kind==='earn'&&x.source==='VOCA').length,2);
  assert.equal(w.transactions.filter(x=>x.kind==='use').length,2);
  assert.equal(w.transactions.filter(x=>x.canceled_at).length,1);
  assert.deepEqual((await parentStatus()).coupons[0],oldCoupon);
  assert.deepEqual(await rpc('master_teaching_submit',[old.id,'{}'],['uuid','jsonb']),oldDone);
  // Existing same-day historical coupon prevents a new time reward.
  const blocked=await start('scope-0');const blockedDone=await submit(blocked);
  assert.equal(blockedDone.result.score,10);assert.equal(blockedDone.result.timeGranted,false);assert.equal(blockedDone.result.minutesGranted,0);
  assert.equal(blockedDone.result.couponGranted,false);assert.equal((await status()).pending_minutes,0);
  // A foreign/hidden character cannot be selected, and no auto-assignment.
  await assert.rejects(pick(other),/내 캐릭터/);
  await q('update public.voca_characters set hidden=true where id=$1',[adult]);
  await assert.rejects(pick(adult),/내 캐릭터/);
  await q('update public.voca_characters set hidden=false where id=$1',[adult]);
  // Historical date shift is a privileged fixture simulation, not app behavior.
  await db.exec('reset role');
  await q("update orbit_private.teaching_awards set day_kst=day_kst-1 where attempt_id=$1",[old.id]);
  await q("update orbit_private.teaching_attempts set day_kst=day_kst-1 where id=$1",[old.id]);
  await as(A);
  const imperfect=await start('scope-1');assert.equal((await submit(imperfect,true)).result.score,9);assert.equal((await status()).pending_minutes,0);
  const fresh=await start('scope-2');
  assert(fresh.questions.every(x=>!('answer' in x)&&!('explanation' in x)&&!('family' in x)));
  const done=await submit(fresh);assert.equal(done.result.score,10);assert.equal(done.result.timeGranted,true);assert.equal(done.result.minutesGranted,10);
  assert.equal(done.result.rewardPending,true);assert.equal(done.result.couponGranted,false);
  assert.deepEqual(await rpc('master_teaching_submit',[fresh.id,'{}'],['uuid','jsonb']),done);
  w=await status();assert.equal(w.pending_minutes,10);assert.equal(balance(w,a),13);
  assert.equal(w.transactions.filter(x=>x.source==='MASTER').length,1);
  const pending=w.transactions.find(x=>x.source==='MASTER');
  assert.equal(pending.id,fresh.id);assert.equal(pending.pending,true);assert.equal(pending.character_id,null);assert.equal(pending.minutes,10);
  assert.equal((await parentStatus()).history.find(x=>x.id===fresh.id).rewardPending,true);
  // Pending credit cannot be spent before allocation. No account can write it.
  await assert.rejects(use(12,a,14),/부족/);
  await assert.rejects(q('insert into public.voca_tickets(user_id,master_attempt_id,character_id) values($1,$2,$3)',[A,fresh.id,a]),/permission denied/);
  await assert.rejects(q('update public.voca_tickets set master_attempt_id=$1',[fresh.id]),/permission denied/);
  await assert.rejects(q('select * from orbit_private.reward_master_earns'),/permission denied/);
  await assert.rejects(q('insert into orbit_private.reward_recipients(user_id,character_id) values($1,$2)',[A,a]),/permission denied/);
  await assert.rejects(q('select * from orbit_private.teaching_bank'),/permission denied/);
  // Select the learner: earlier award is assigned once, same ledger as Voca.
  w=await pick(a);assert.equal(w.recipient_id,a);assert.equal(w.pending_minutes,0);assert.equal(balance(w,a),23);
  const posted=w.transactions.find(x=>x.source==='MASTER');assert.equal(posted.id,pending.id);assert.equal(posted.date,pending.date);assert.equal(posted.character_id,a);assert.equal(posted.pending,false);
  assert.equal((await parentStatus()).history.find(x=>x.id===fresh.id).rewardPending,false);
  assert.equal((await rpc('master_teaching_result',[fresh.id],['uuid'])).result.rewardPending,false);
  assert.deepEqual(await rpc('master_teaching_submit',[fresh.id,'{}'],['uuid','jsonb']),{...done,result:{...done.result,rewardPending:false}});
  w=await pick(a);assert.equal(balance(w,a),23);assert.equal(w.transactions.filter(x=>x.source==='MASTER').length,1);
  await db.exec('reset role');
  assert.deepEqual((await q('select t.created_at=a.earned_at same,t.battle_id,t.character_id from public.voca_tickets t join orbit_private.reward_master_earns a on a.attempt_id=t.master_attempt_id where t.master_attempt_id=$1',[fresh.id]))[0],{same:true,battle_id:null,character_id:a});
  // Both/neither source constraints.
  await assert.rejects(q('insert into public.voca_tickets(user_id,character_id) values($1,$2)',[A,a]),/orbit_ticket_one_source/);
  await assert.rejects(q('insert into public.voca_tickets(user_id,character_id,battle_id,master_attempt_id) values($1,$2,$3,$4)',[A,a,b1,fresh.id]));
  await as(A);
  // This second deletion would fail without IS DISTINCT FROM (NULL master ticket).
  await remove(b1);assert.equal(balance(await status(),a),13);
  await remove(b2);assert.equal(balance(await status(),a),3);
  assert.equal((await q('select count(*)::int n from public.voca_tickets'))[0].n,1);
  await assert.rejects(use(13,a,4),/부족/);
  const last=await use(14,a,3);assert.equal(await use(14,a,3),last);assert.equal(balance(await status(),a),0);
  await assert.rejects(use(15,a,1),/부족/);
  await cancel(last);await cancel(last);assert.equal(balance(await status(),a),3);
  assert.deepEqual((await q('select * from public.voca_ticket_uses where id=$1',[u2]))[0],oldUse);
  // Changing recipient never moves existing wallet credits or spends the learner's time.
  w=await pick(adult);assert.equal(w.recipient_id,adult);assert.equal(balance(w,a),3);assert.equal(balance(w,adult),0);
  const again=await submit(await start('scope-3'));assert.equal(again.result.timeGranted,false);assert.equal(again.result.minutesGranted,0);
  assert.equal((await status()).transactions.filter(x=>x.source==='MASTER').length,1);
  // Next day simulation, selected hidden -> pending award, choose visible actor.
  await db.exec('reset role');await q('update orbit_private.teaching_awards set day_kst=day_kst-2 where attempt_id=$1',[fresh.id]);
  await q('update orbit_private.reward_master_earns set day_kst=day_kst-2 where attempt_id=$1',[fresh.id]);
  await q('update orbit_private.teaching_attempts set day_kst=day_kst-2 where id=$1',[fresh.id]);
  await as(A);await q('update public.voca_characters set hidden=true where id=$1',[adult]);
  const hidden=await submit(await start('scope-4'));assert.equal(hidden.result.rewardPending,true);assert.equal((await status()).recipient_id,null);
  w=await pick(a);assert.equal(w.pending_minutes,0);assert.equal(balance(w,a),13);assert.equal(balance(w,adult),0);
  // Another account gets no A history/credits and cannot spend or cancel A's.
  await as(B);w=await status();assert.equal(w.pending_minutes,0);assert.equal(w.transactions.length,0);assert.equal(w.characters.length,1);
  await assert.rejects(pick(a),/내 캐릭터/);await assert.rejects(use(16,a,1),/캐릭터/);
  await assert.rejects(cancel(last),/찾을 수/);await assert.rejects(rpc('master_teaching_result',[fresh.id],['uuid']),/찾지/);
  await assert.rejects(rpc('master_teaching_submit',[fresh.id,'{}'],['uuid','jsonb']),/찾지/);
  assert.equal((await parentStatus()).history.length,0);
  await pick(other);const otherDone=await submit(await start('scope-5'));
  assert.equal(otherDone.result.timeGranted,true);assert.equal(otherDone.result.rewardPending,false);
  w=await status();assert.equal(balance(w,other),10);assert.equal(w.pending_minutes,0);assert.equal(w.transactions.length,1);
  // Selected recipient now receives future awards directly, no Bookleader coupon.
  assert.equal((await parentStatus()).coupons.length,0);
  await db.exec('reset role;set role anon;set app.user_id=\'\'');
  await assert.rejects(status(),/permission denied/);await assert.rejects(pick(other),/permission denied/);
  await db.exec('reset role');await db.exec(await sql(rewardMigration));
  await as(A);w=await status();assert.equal(w.pending_minutes,0);assert.equal(balance(w,a),13);
  assert.equal(w.transactions.filter(x=>x.source==='MASTER').length,2);
  assert.deepEqual((await parentStatus()).coupons[0],oldCoupon);
  assert.deepEqual(await q('select id,label,issuer from public.bookleader_coupons order by id'),[
   {id:oldCoupon.id,label:oldCoupon.label,issuer:'master_teaching'},{id:'old-reward',label:'기존 독서 보상',issuer:'legacy'}
  ]);
  assert.equal((await rpc('master_sync')).state.attempts.length,0);
 }finally{await db.close()}
});
