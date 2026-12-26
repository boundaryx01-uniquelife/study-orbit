// Browser → authenticated RPC contract → real local Postgres-compatible
// PGlite migration. No operation touches a remote service or real user.
import assert from 'node:assert/strict';
import {chromium} from 'playwright-core';
import {PGlite} from '@electric-sql/pglite';
import {readFile,stat} from 'node:fs/promises';
import {createServer} from 'node:http';
import {join,resolve,extname} from 'node:path';
import master from '../public/master/data.js';
const A='10000000-0000-4000-8000-000000000001',B='10000000-0000-4000-8000-000000000002',deckA='20000000-0000-4000-8000-000000000001',deckB='20000000-0000-4000-8000-000000000002';
const fake='https://orbit-test.invalid',db=new PGlite(),q=async(s,params=[]) => (await db.query(s,params)).rows;
await db.exec(`create schema auth;create role anon;create role authenticated;
 create table auth.users(id uuid primary key);
 create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('app.user_id',true),'')::uuid$$;
 grant usage on schema public,auth to anon,authenticated;
 alter default privileges in schema public grant all on tables to anon,authenticated;
 insert into auth.users values ('${A}'),('${B}');`);
for(const name of ['20261129_voca_battle.sql','20261129_voca_decks.sql','20261129_voca_time_pouch.sql','20261201_bookleader.sql','20261227_orbit_master_integration.sql'])await db.exec(await readFile(new URL('../supabase/migrations/'+name,import.meta.url),'utf8'));
await db.exec(`insert into public.voca_decks(id,user_id,title,total_units) values('${deckA}','${A}','Browser fixture A',10),('${deckB}','${B}','Browser fixture B',10);`);
const bank=[];
for(const standard of [...new Set(master.items.map(x=>x.standard_code))])for(let i=0;i<10;i++){const id='browser-'+standard+'-'+i;bank.push({item_id:id,version:1,standard,family:id,category:i<3?'concept':i<7?'application':'reasoning',prompt:'Synthetic test '+i,options:['wrong','right-'+id,'other'],answer:1,explanation:'fixture only'})}
await db.query('insert into orbit_private.teaching_bank select * from jsonb_to_recordset($1::jsonb) as x(item_id text,version int,standard text,family text,category text,prompt text,options jsonb,answer int,explanation text)',[JSON.stringify(bank)]);
const argTypes={master_sync:['jsonb','jsonb'],master_teaching_status:[],master_teaching_start:['text[]'],master_teaching_submit:['uuid','jsonb'],master_teaching_result:['uuid'],orbit_schedule_get:[],orbit_schedule_save:['jsonb','integer'],voca_photo_bank:['uuid'],voca_photo_add:['uuid','integer','jsonb'],voca_photo_generate:['uuid','integer','integer','text','integer','uuid']};
const argKeys={master_sync:['p_state','p_events'],master_teaching_start:['p_scope'],master_teaching_submit:['p_id','p_answers'],master_teaching_result:['p_id'],orbit_schedule_save:['p_data','p_revision'],voca_photo_bank:['p_deck'],voca_photo_add:['p_deck','p_day','p_rows'],voca_photo_generate:['p_deck','p_from','p_to','p_direction','p_count','p_request_id']};
let dbQueue=Promise.resolve();
function as(owner,fn){const next=dbQueue.then(async()=>{await db.exec(`reset role;set role authenticated;set app.user_id='${owner}'`);return fn()});dbQueue=next.catch(()=>{});return next}
const staticDir=resolve('dist');
const mime={'.html':'text/html','.js':'text/javascript','.css':'text/css','.webp':'image/webp','.png':'image/png','.svg':'image/svg+xml','.wasm':'application/wasm','.gz':'application/gzip','.json':'application/json','.webmanifest':'application/manifest+json'};
const srv=createServer(async(req,res)=>{try{const u=new URL(req.url,'http://localhost');if(u.pathname==='/api/config'){res.setHeader('Content-Type','application/json');res.end(JSON.stringify({supabaseUrl:fake,supabaseAnonKey:'browser-test-key'}));return}let file=resolve(join(staticDir,decodeURIComponent(u.pathname)));if(!file.startsWith(staticDir+'/')&&file!==staticDir)throw Error('path');if((await stat(file)).isDirectory())file=join(file,'index.html');res.setHeader('Content-Type',mime[extname(file)]||'application/octet-stream');res.end(await readFile(file))}catch{res.statusCode=404;res.end('missing')}});
await new Promise(r=>srv.listen(0,'127.0.0.1',r));const base='http://127.0.0.1:'+srv.address().port;
const browser=await chromium.launch({executablePath:process.env.CHROMIUM||'/tmp/chromium',headless:true,args:['--no-sandbox','--disable-gpu','--single-process']});
const headers={'access-control-allow-origin':'*','access-control-allow-methods':'GET,POST,OPTIONS','access-control-allow-headers':'authorization,apikey,content-type,prefer','content-type':'application/json'};
let errors=[],outside=[],calls=[],failSync=false;
try{
 const context=await browser.newContext({viewport:{width:360,height:800},locale:'ko-KR',timezoneId:'Asia/Seoul',serviceWorkers:'block'});
 await context.route(fake+'/**',async route=>{
  const req=route.request(),url=new URL(req.url()),path=url.pathname,method=req.method();
  const send=(status,data)=>route.fulfill({status,headers,body:JSON.stringify(data)});
  if(method==='OPTIONS')return send(200,{});
  const bearer=req.headers()['authorization'];const owner=bearer==='Bearer browser-token-A'?A:bearer==='Bearer browser-token-B'?B:null;
  if(!owner)return send(401,{message:'not signed in'});
  calls.push({owner,path});
  if(path==='/auth/v1/user')return send(200,{id:owner,user_metadata:{}});
  try{
   if(path.startsWith('/rest/v1/rpc/')){const name=path.split('/').at(-1);if(!(name in argTypes))return send(404,{message:'unknown RPC'});
    if(failSync&&name==='master_sync')return send(503,{message:'synthetic outage'});
    const body=req.postDataJSON()||{},types=argTypes[name],args=(argKeys[name]||[]).map((k,i)=>types[i]==='jsonb'?JSON.stringify(body[k]):body[k]);
    const result=await as(owner,async()=> (await q(`select public.${name}(${types.map((t,i)=>'$'+(i+1)+'::'+t).join(',')}) as v`,args))[0].v);
    return send(200,result)
   }
   if(path==='/rest/v1/profiles')return send(200,[{id:owner,display_name:'Browser fixture',grade:'고1',target_school_type:'학습 기록'}]);
   const table=path.split('/').at(-1);if(['voca_decks','voca_battles','voca_characters','voca_tickets','voca_ticket_uses','bookleader_coupons','bookleader_logs'].includes(table))return send(200,await as(owner,()=>q('select * from public.'+table)));
   return send(200,[])
  }catch(e){return send(400,{message:e.message})}
 });
 const page=await context.newPage();
 page.on('pageerror',e=>errors.push(e.message));page.on('request',r=>{const u=new URL(r.url());if(['http:','https:'].includes(u.protocol)&&u.origin!==base&&u.origin!==fake)outside.push(r.url())});
 console.log('root navigation');await page.goto(base+'/');await page.evaluate(({A})=>localStorage.setItem('study-orbit-session-v068',JSON.stringify({access_token:'browser-token-A',refresh_token:'browser-refresh-A',expires_at:Math.floor(Date.now()/1000)+3600,user:{id:A}})),{A});await page.reload();await page.locator('.tabbar button').first().waitFor({state:'visible'});assert.equal(await page.locator('.tabbar button').count(),5);
 console.log('master navigation');await page.locator('a[href="/master/"]').click();await page.locator('#dailyBtn').waitFor();assert.match(await page.locator('.preview').innerText(),/베타/);assert(!((await page.locator('#app').innerText()).includes('격리')));
 await page.locator('#dailyBtn').click();const q1=page.locator('[data-answer]').first();if(await q1.count())await q1.click();else await page.locator('#ans').fill('1');await page.locator('#next').click();
 await page.waitForFunction(()=>document.querySelector('#syncStatus')?.textContent.includes('동기화 완료'));
 assert.equal((await as(A,()=>q('select public.master_sync() v')))[0].v.state.attempts.length,1);
 console.log('first attempt persisted');
 // Two same-account tabs writing while service unavailable, then drain both.
 failSync=true;
 const other=await context.newPage();await other.goto(base+'/master/');await other.getByText('synthetic outage',{exact:false}).first().waitFor();await other.close();
 // Existing learner page keeps offline pending activity only in account A.
 await page.locator('#next').click();if(await page.locator('[data-answer]').count())await page.locator('[data-answer]').first().click();else await page.locator('#ans').fill('1');await page.locator('#next').click();await page.waitForFunction(()=>document.querySelector('#syncStatus')?.textContent.includes('동기화 실패'));
 assert((await page.evaluate(()=>Object.keys(localStorage))).some(k=>k.startsWith('orbit-master-outbox-v2:')));
 failSync=false;await page.reload();await page.locator('#dailyBtn').waitFor();assert.equal((await as(A,()=>q('select public.master_sync() v')))[0].v.state.attempts.length,2);
 console.log('retry persisted');
 // Parent flow and actual SQL coupon row.
 await page.locator('a[href="./teach.html"]').click();await page.locator('#startExam').waitFor();const first=page.locator('[data-code]').first();if(!await first.isChecked())await first.check();await page.locator('#startExam').click();await page.locator('[data-option]').first().waitFor();
 const open=(await as(A,()=>q('select public.master_teaching_status() v')))[0].v.open;assert.equal(open.questions.length,10);assert(open.questions.every(q=>!('answer'in q)));
 for(let i=0;i<10;i++){const t=open.questions[i];await page.locator('[data-option="'+t.options.indexOf('right-'+t.id)+'"]').click();if(i===1){await page.reload();await page.locator('[data-option][aria-pressed=true]').waitFor()}await page.locator('#next').click()}
 await page.getByText('10/10',{exact:true}).waitFor();assert.equal((await as(A,()=>q('select public.master_teaching_status() v')))[0].v.coupons.length,1);assert.equal((await as(A,()=>q('select public.master_sync() v')))[0].v.state.attempts.length,2);
 console.log('parent persisted');
 // Actual HUB, no sample data, monthly rule and immutable snapshot.
 await page.goto(base+'/hub-preview/#report');await page.getByText('한 주의 학습 궤도').waitFor();assert(!(await page.locator('#app').innerText()).includes('가상 예시'));
 await page.getByRole('button',{name:'월 고정 일정'}).click();await page.locator('#ruleForm').waitFor();await page.locator('[name=subject]').fill('과학');await page.locator('[name=title]').fill('수업');await page.locator('[name=weekday][value="1"]').check();await page.locator('[name=start]').fill('17:00');await page.locator('[name=end]').fill('18:00');await page.locator('#ruleForm button').click();await page.locator('[data-delete]').first().waitFor();await page.reload();await page.locator('[data-delete]').first().waitFor();
 await page.locator('[data-toggle]').first().click();await page.getByText('복구',{exact:true}).first().waitFor();page.once('dialog',d=>d.accept());await page.locator('#freeze').click();await page.getByText('월 확정됨',{exact:false}).waitFor();
 console.log('schedule persisted');
 // Voca synthetic photo file processed by actual locally shipped OCR.
 await page.goto(base+'/voca/photo/?deck='+deckA);await page.waitForFunction(()=>document.querySelector('#status').textContent.includes('계정 단어장 연결 완료'));
 await page.locator('#photo').setInputFiles('tests/fixtures/voca-ocr-synthetic.png');await page.locator('#photoPreview').waitFor({state:'visible'});await page.locator('#ocr').click();await page.waitForFunction(()=>document.querySelector('#status').textContent.includes('인식 완료'),null,{timeout:90000});assert.equal(await page.locator('#rows input[data-k=en]').count(),8);
 await page.locator('#confirmed').check();await page.locator('#save').click();await page.waitForFunction(()=>document.querySelector('#saved').textContent.includes('8개 추가'));await page.locator('#generate').click();await page.locator('#print:not([disabled])').waitFor();assert.equal(await page.locator('.paperPage').count(),3);await page.reload();await page.waitForFunction(()=>document.querySelector('#savedExams').options.length>1);await page.locator('#savedExams').selectOption({index:1});await page.locator('#recall').click();assert.equal(await page.locator('.paperPage').count(),3);
 console.log('voca persisted');
 // Account B never inherits A's prior local outbox/state/word bank/coupon.
 await page.evaluate(({B})=>localStorage.setItem('study-orbit-session-v068',JSON.stringify({access_token:'browser-token-B',refresh_token:'browser-refresh-B',expires_at:Math.floor(Date.now()/1000)+3600,user:{id:B}})),{B});await page.goto(base+'/master/');await page.locator('#dailyBtn').waitFor();assert.equal((await as(B,()=>q('select public.master_sync() v')))[0].v.state.attempts.length,0);await page.goto(base+'/voca/photo/?deck='+deckA);await page.waitForFunction(()=>document.querySelector('#status').textContent.includes('계정 단어장 연결 완료'));assert.equal(await page.locator('#deck').inputValue(),deckB);assert.match(await page.locator('#bankSummary').innerText(),/전체 0개/);
 assert.equal(await (await fetch(base+'/trial/')).status,404);assert.equal(await (await fetch(base+'/ledger/local.js')).status,404);
 assert(outside.length===0);assert(errors.filter(e=>!e.includes('synthetic outage')).length===0,errors.join('\n'));assert(calls.some(c=>c.owner===A&&c.path.includes('master_sync'))&&calls.some(c=>c.owner===B&&c.path.includes('master_sync')));
 console.log('PASS production dist browser → verified-token RPC → actual PGlite migration; learner retry, parent isolated coupon, schedule, real local OCR, persisted print, account isolation, no trial assets, no external requests');
}finally{await browser.close();srv.close();await dbQueue;await db.close()}
