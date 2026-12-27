import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import {PGlite} from '@electric-sql/pglite';
const A='10000000-0000-4000-8000-000000000001', B='10000000-0000-4000-8000-000000000002';
const actual=process.env.ORBIT_PRIVATE_BASIC_BANK;
test('parent-only basic mode: 6/3/1, two unseen forms, archived bank and history preserved',async()=>{
 const db=new PGlite();
 try{
  await db.exec(`create schema auth;create role anon;create role authenticated;create table auth.users(id uuid primary key);
 create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('app.user_id',true),'')::uuid$$;
 grant usage on schema public,auth to anon,authenticated; alter default privileges in schema public grant all on tables to anon,authenticated;
 insert into auth.users values ('${A}'),('${B}');`);
  for(const n of ['20261129_voca_battle.sql','20261129_voca_decks.sql','20261129_voca_time_pouch.sql','20261201_bookleader.sql','20261227_orbit_master_integration.sql']) await db.exec(await fs.readFile(new URL('../supabase/migrations/'+n,import.meta.url),'utf8'));
  const bank=actual?JSON.parse(await fs.readFile(actual,'utf8')):Array.from({length:31},(_,j)=>Array.from({length:20},(_,i)=>{const id='PARENT-EASY-fixture-'+j+'-'+i;return {item_id:id,version:1,standard:'fixture-'+j,family:id,category:i<12?'concept':i<18?'application':'reasoning',prompt:'Synthetic '+id,options:['wrong','right '+id,'other','another'],answer:1,explanation:'fixture'}})).flat();
  const scopes=[...new Set(bank.map(x=>x.standard))];assert.equal(scopes.length,31);assert.equal(bank.length,620);
  const legacy=Array.from({length:10},(_,i)=>({item_id:'legacy-'+i,version:1,standard:scopes[0],family:'legacy-'+i,category:i<3?'concept':i<7?'application':'reasoning',prompt:'old high difficulty',options:['bad','right legacy-'+i,'other','other2'],answer:1,explanation:'legacy fixture'}));
  const insert=async rows=>db.query('insert into orbit_private.teaching_bank select * from jsonb_to_recordset($1::jsonb) as x(item_id text,version int,standard text,family text,category text,prompt text,options jsonb,answer int,explanation text)',[JSON.stringify(rows)]);
  await insert(legacy);
  const q=async(s,params=[]) => (await db.query(s,params)).rows;
  const rpc=async(name,params=[],casts=[]) => (await q(`select public.${name}(${params.map((p,i)=>'$'+(i+1)+(casts[i]?'::'+casts[i]:'')).join(',')}) as v`,params))[0].v;
  const as=async uid=>db.exec("reset role;set role authenticated;set app.user_id='"+uid+"';");
  await as(A);const start=scope=>rpc('master_teaching_start',[scope],['text[]']);
  const old=await start([scopes[0]]);assert(old.questions.every(x=>x.id.startsWith('legacy-')));
  await db.exec('reset role');await insert(bank);const migration=await fs.readFile(new URL('../supabase/migrations/20261228000000_master_parent_basic.sql',import.meta.url),'utf8');await db.exec(migration);await db.exec(migration);
  await as(A);assert.equal((await start([scopes[0]])).id,old.id); // open old attempt kept, not rewritten
  const map=Object.fromEntries([...bank,...legacy].map(x=>[x.item_id,x]));
  const submit=async x=>rpc('master_teaching_submit',[x.id,JSON.stringify(Object.fromEntries(x.questions.map(z=>[z.id,z.options.indexOf(map[z.id].options[map[z.id].answer])])) )],['uuid','jsonb']);
  assert.equal((await submit(old)).result.score,10);assert.equal((await rpc('master_teaching_status')).history.length,1);
  const all=new Set();
  for(const s of scopes) for(let i=0;i<2;i++){
   const a=await start([s]);assert(a.questions.every(x=>x.id.startsWith('PARENT-EASY-')&&x.standard===s&&!all.has(x.id)&&!('answer' in x)&&!('explanation' in x)));
   assert.deepEqual(a.questions.reduce((o,x)=>(o[x.category]=(o[x.category]||0)+1,o),{}),{concept:6,application:3,reasoning:1});
   for(const x of a.questions)all.add(x.id);
   const done=await submit(a);assert.equal(done.result.score,10);assert.equal(done.result.couponGranted,false);
  }
  assert.equal(all.size,620);assert.equal((await rpc('master_teaching_status')).history.length,63);
  await assert.rejects(start([scopes[0]]),/미노출 문항이 부족/);assert.equal((await rpc('master_sync')).state.attempts.length,0);
  await as(B);const newTest=await start(scopes.slice(0,10));assert.equal(new Set(newTest.questions.map(x=>x.standard)).size,10);
  await assert.rejects(q('select * from orbit_private.teaching_bank'),/permission denied/);
  await assert.rejects(rpc('master_teaching_result',[old.id],['uuid']),/찾지/);
  await db.exec('reset role');assert.equal((await q('select count(*)::int n from orbit_private.teaching_bank'))[0].n,630);
 }finally{await db.close()}
});
