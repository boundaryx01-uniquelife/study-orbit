// Browser → authenticated RPC contract → real local Postgres-compatible
// PGlite migration. No operation touches a remote service or real user.
import assert from 'node:assert/strict';
import {chromium} from 'playwright-core';
import {PGlite} from '@electric-sql/pglite';
import {readFile,stat} from 'node:fs/promises';
import {createServer} from 'node:http';
import {join,resolve,extname} from 'node:path';
import master from '../public/master/data.js';
import {worksheets} from '../public/master/workbook-data.js';
const A='10000000-0000-4000-8000-000000000001',B='10000000-0000-4000-8000-000000000002',deckA='20000000-0000-4000-8000-000000000001',deckB='20000000-0000-4000-8000-000000000002';
const fake='https://orbit-test.invalid',db=new PGlite(),q=async(s,params=[]) => (await db.query(s,params)).rows;
await db.exec(`create schema auth;create role anon;create role authenticated;
 create table auth.users(id uuid primary key);
 create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('app.user_id',true),'')::uuid$$;
 grant usage on schema public,auth to anon,authenticated;
 alter default privileges in schema public grant all on tables to anon,authenticated;
 insert into auth.users values ('${A}'),('${B}');`);
for(const name of ['20261129_voca_battle.sql','20261129_voca_decks.sql','20261129_voca_time_pouch.sql','20261201_bookleader.sql','20261227_orbit_master_integration.sql','20261228000000_master_parent_basic.sql'])await db.exec(await readFile(new URL('../supabase/migrations/'+name,import.meta.url),'utf8'));
await db.exec(`insert into public.voca_decks(id,user_id,title,total_units) values('${deckA}','${A}','Browser fixture A',10),('${deckB}','${B}','Browser fixture B',10);`);
const bank=[];
for(const standard of [...new Set(master.items.map(x=>x.standard_code))])for(let i=0;i<10;i++){const id='PARENT-EASY-browser-'+standard+'-'+i;bank.push({item_id:id,version:1,standard,family:id,category:i<6?'concept':i<9?'application':'reasoning',prompt:'Synthetic test '+i,options:['wrong','right-'+id,'other'],answer:1,explanation:'fixture only'})}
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
let errors=[],outside=[],calls=[],failSync=false,dropSubmitAck=false,dropParentStartAck=false,dropParentSubmitAck=false;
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
    if(dropParentStartAck&&name==='master_teaching_start'){dropParentStartAck=false;return send(503,{message:'synthetic parent start response lost'})}
    if(dropParentSubmitAck&&name==='master_teaching_submit'){dropParentSubmitAck=false;return send(503,{message:'synthetic parent submit response lost'})}
    if(dropSubmitAck&&name==='master_sync'&&body.p_state?.exams?.length){dropSubmitAck=false;return send(503,{message:'synthetic committed response lost'})}
    return send(200,result)
   }
   if(path==='/rest/v1/profiles')return send(200,[{id:owner,display_name:'Browser fixture',grade:'고1',target_school_type:'학습 기록'}]);
   const table=path.split('/').at(-1);if(['voca_decks','voca_battles','voca_characters','voca_tickets','voca_ticket_uses','bookleader_coupons','bookleader_logs'].includes(table))return send(200,await as(owner,()=>q('select * from public.'+table)));
   return send(200,[])
  }catch(e){return send(400,{message:e.message})}
 });
 const page=await context.newPage();
 page.on('dialog',dialog=>dialog.accept());page.on('pageerror',e=>errors.push(e.message));page.on('request',r=>{const u=new URL(r.url());if(['http:','https:'].includes(u.protocol)&&u.origin!==base&&u.origin!==fake)outside.push(r.url())});
 console.log('root navigation');await page.goto(base+'/');await page.evaluate(({A})=>localStorage.setItem('study-orbit-session-v068',JSON.stringify({access_token:'browser-token-A',refresh_token:'browser-refresh-A',expires_at:Math.floor(Date.now()/1000)+3600,user:{id:A}})),{A});await page.reload();await page.locator('a[href="/master/"]').click();
 await page.locator('#learnBtn').waitFor();await page.locator('#learnBtn').focus();await page.locator('#learnBtn').press('Enter');await page.locator('#wb-concepts').waitFor();assert(await page.locator('.wb-intro h1').evaluate(el=>document.activeElement===el));
 const codes=Object.keys(worksheets);const intro=codes.slice(0,4);assert.equal(codes.length,31);
 const noOverflow=()=>page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth);
 for(const c of codes){
  await page.goto(base+'/master/?lesson='+encodeURIComponent(c));await page.locator('#wb-concepts').waitFor();
  const item=master.curriculum.find(x=>x.code===c);
  const label=await page.locator('#courseContext').innerText();assert(label.includes(item.course)&&label.includes(item.unit)&&label.includes(item.topic));
  assert(await noOverflow(),'horizontal overflow on '+c);
  assert((await page.locator('.wb-screen .wb-example').count())===2);
  assert.equal(await page.locator('.wb-screen .wb-check').count(),3);
  assert.equal(await page.locator('.wb-student').isVisible(),false);assert.equal(await page.locator('.wb-key').isVisible(),false);
  assert.equal((await as(A,()=>q('select public.master_sync() v')))[0].v.state.attempts.length,0);
  assert((await page.locator('.wb-intro').innerText()).includes('미평가'));
  if(process.env.WORKBOOK_OUTPUT){
   await page.evaluate(()=>document.body.dataset.workbookPrint='student');
   await page.pdf({format:'A4',printBackground:true,preferCSSPageSize:true,path:process.env.WORKBOOK_OUTPUT+'/unit-'+codes.indexOf(c)+'.pdf'});
  }
  await page.locator('.wb-screen .wb-check details summary').first().click();assert(await page.locator('.wb-screen .wb-check details[open] .answer').first().isVisible());
 }
 assert.equal((await as(A,()=>q('select public.master_sync() v')))[0].v.state.attempts.length,0);
 console.log('all 31 worksheets: 360px fit, self-check answers, no mastery/event written');
 // verify actual print CSS distinguishes student sheet and separate key.
 const wanted=codes[1];await page.goto(base+'/master/?lesson='+encodeURIComponent(wanted));await page.locator('#printWorkbook').waitFor();
 if(process.env.WORKBOOK_OUTPUT){await page.screenshot({path:process.env.WORKBOOK_OUTPUT+'/mobile-workbook.png',fullPage:true});}
 await page.evaluate(()=>{window.print=()=>{}});
 await page.locator('#printWorkbook').click();await page.emulateMedia({media:'print'});assert(await page.locator('.wb-student').isVisible());assert(!(await page.locator('.wb-key').isVisible()));assert(!(await page.locator('.wb-screen').first().isVisible()));assert(!(await page.locator('#courseContext').isVisible()));const pdf=await page.pdf({format:'A4',printBackground:true,preferCSSPageSize:true,path:process.env.WORKBOOK_OUTPUT?process.env.WORKBOOK_OUTPUT+'/student.pdf':undefined});assert(pdf.length>10000);
 await page.emulateMedia({media:'screen'});await page.locator('#printWorkbookKey').click();await page.emulateMedia({media:'print'});assert(await page.locator('.wb-key').isVisible());assert(!(await page.locator('.wb-student').isVisible()));const keyPDF=await page.pdf({format:'A4',printBackground:true,preferCSSPageSize:true,path:process.env.WORKBOOK_OUTPUT?process.env.WORKBOOK_OUTPUT+'/key.pdf':undefined});assert(keyPDF.length>5000);
 await page.emulateMedia({media:'screen'});console.log('actual A4 PDFs: learning sheet + separate answer key');
 // Run the real student practice flow, then use the result to return to explanation.
 await page.locator('#workbookPractice').click();
 let questions=0;
 while(await page.locator('#next').count()){
   if(await page.locator('[data-answer]').count())await page.locator('[data-answer]').first().click();else await page.locator('#ans').fill('1');
   await page.locator('#next').click();await page.locator('.answer').waitFor({state:'visible'});questions++;
   if(questions===4){await page.locator('#next').click();break}
   await page.locator('#next').click();
 }
 assert.equal(questions,4);await page.locator('#explainBtn').waitFor();await page.locator('#explainBtn').click();await page.locator('#workbookTeach').waitFor();assert((await page.locator('#courseContext').innerText()).includes('기본량과 단위'));
 const before=(await as(A,()=>q('select public.master_sync() v')))[0].v.state.attempts;assert.equal(before.length,4);assert(before.every(a=>a.standard===wanted&&a.mode==='practice'));
 await page.locator('#workbookTeach').click();await page.locator('#startExam').waitFor();
 assert.deepEqual(await page.locator('[data-code]:checked').evaluateAll(els=>els.map(x=>x.dataset.code)),[wanted]);
 assert((await page.locator('#fromWorkbook').innerText()).includes('기본량과 단위'));
 dropParentStartAck=true;await page.locator('#startExam').click();await page.locator('[data-option]').first().waitFor();
 const open=(await as(A,()=>q('select public.master_teaching_status() v')))[0].v.open;assert.equal(open.questions.length,10);assert.deepEqual(open.scope,[wanted]);assert(open.questions.every(q=>q.standard===wanted&&!('answer'in q)));
 for(let i=0;i<10;i++){
  const t=open.questions[i],choice=page.locator('[data-option="'+t.options.indexOf('right-'+t.id)+'"]');
  if(i===0)await page.evaluate(()=>{window.__oldSet=Storage.prototype.setItem;Storage.prototype.setItem=function(k,v){if(k.startsWith('orbit-teacher-resume-'))throw Error('synthetic storage blocked');return window.__oldSet.call(this,k,v)}});
  await choice.focus();await choice.press('Enter');assert(await page.locator('[data-option][aria-pressed=true]').evaluate(el=>document.activeElement===el));
  if(i===0){await page.locator('#parentStorageStatus').getByText('답안을 이 브라우저에 저장하지 못했어요.',{exact:false}).waitFor();await page.evaluate(()=>{Storage.prototype.setItem=window.__oldSet})}
  if(i===1){
   const key='orbit-teacher-resume-'+encodeURIComponent(A)+':'+open.id;
   await page.evaluate(key=>{const v=JSON.parse(localStorage.getItem(key));v.answers.bogus=999;localStorage.setItem(key,JSON.stringify(v))},key);
   failSync=true;await page.reload();await page.locator('[data-option][aria-pressed=true]').waitFor();
   assert((await page.locator('#parentStorageStatus').innerText()).includes('일부 저장 답안'));assert((await page.locator('[role=status]').allTextContents()).some(t=>t.includes('2/10 응답')));
   failSync=false;
   // Open second tab on the exact same parent attempt and save a different
   // choice. First tab must not silently overwrite; explicit reload recovers.
   const otherPage=await context.newPage();await otherPage.goto(page.url());
   await otherPage.locator('[data-option][aria-pressed=true]').waitFor();
   const alternate=(t.options.indexOf('right-'+t.id)+1)%t.options.length;
   await otherPage.locator('[data-option="'+alternate+'"]').click();
   await otherPage.locator('[data-option="'+alternate+'"][aria-pressed=true]').waitFor();
   await page.locator('#parentReload').waitFor();assert(await page.locator('#next').isDisabled());assert(await page.locator('[data-option]').first().isDisabled());
   await otherPage.close();await page.locator('#parentReload').click();await page.locator('[data-option="'+alternate+'"][aria-pressed=true]').waitFor();
   await page.locator('[data-option="'+t.options.indexOf('right-'+t.id)+'"]').click();await page.locator('[data-option="'+t.options.indexOf('right-'+t.id)+'"][aria-pressed=true]').waitFor();
   console.log('same-browser parent competing tab blocks stale checkpoint/submit and reloads exact latest answer');
  }
  if(i===9)dropParentSubmitAck=true;
  await page.locator('#next').click();
  if(i<9){await page.locator('[role=progressbar][aria-valuenow="'+(i+2)+'"]').waitFor();assert(await page.locator('#parentQuestion').evaluate(el=>document.activeElement===el))}
 }
 await page.getByText('10/10',{exact:true}).waitFor();assert.equal((await as(A,()=>q('select public.master_teaching_status() v')))[0].v.coupons.length,1);
 assert.equal((await as(A,()=>q('select public.master_sync() v')))[0].v.state.attempts.length,4);console.log('same-scope parent 10/10, lost start/submit ACK recovered, invalid local fields/storage failure handled, optional student sync outage does not block, learner unchanged');
 // Verify expanded exam selection, persisted exposure, and remaining availability.
 await page.goto(base+'/master/');await page.locator('#examBtn').click();const examTotal=master.items.filter(q=>q.pool==='exam'&&intro.includes(q.standard_code)).length;assert((await page.locator('#app').innerText()).includes('미노출 '+examTotal+'개'));if(examTotal>=30){assert.deepEqual(await page.locator('#examSize option').evaluateAll(els=>els.map(x=>x.textContent)),['10문항','20문항','30문항'])}assert((await page.locator('#mockBtn').innerText()).includes('10문항'));
 await page.locator('#mockBtn').click();await page.locator('#next').waitFor();
 const draftKey='orbit-master-exam-v1:'+encodeURIComponent(A);
 const readDraft=()=>page.evaluate(key=>JSON.parse(localStorage.getItem(key)),draftKey);
 const openDraft=await readDraft();assert.equal(openDraft.phase,'active');assert.equal(openDraft.qs.length,10);
 assert.equal((await as(A,()=>q('select public.master_sync() v')))[0].v.state.exposedExam.length,10);
 if(await page.locator('[data-answer]').count())await page.locator('[data-answer]').first().click();else await page.locator('#ans').fill('1');
 const answeredDraft=await readDraft();await page.locator('#next').click();await page.reload();await page.locator('#next').waitFor();
 const resumed=await readDraft();assert.equal(resumed.index,1);assert.equal(resumed.id,openDraft.id);assert.deepEqual(resumed.qs,openDraft.qs);assert.deepEqual(resumed.answers,answeredDraft.answers);
 await page.locator('#prev').click();assert.deepEqual((await readDraft()).answers,answeredDraft.answers);
 await page.locator('#quit').click();await page.locator('#resumeExam').waitFor();await page.locator('#resumeExam').click();await page.locator('#next').waitFor();
 assert.equal((await readDraft()).id,openDraft.id);
 console.log('exam exposure before display, same-device reload + answer/order, previous and explicit pause/resume');
 for(let i=0;i<10;i++){
  await page.locator('#next').waitFor();
  if(i===9){dropSubmitAck=true;await page.locator('#next').click();break}
  if(await page.locator('[data-answer]').count())await page.locator('[data-answer]').first().click();else await page.locator('#ans').fill('1');await page.locator('#next').click()
 }
 await page.locator('#resumeExam').waitFor();assert.equal((await readDraft()).phase,'submitting');
 const committed=(await as(A,()=>q('select public.master_sync() v')))[0].v.state;
 assert.equal(committed.exams.length,1);assert.equal(committed.attempts.filter(a=>a.mode==='exam'&&a.answer==='').length,1);
 await page.reload();await page.locator('#resumeExam').click();await page.getByText('모의고사 결과',{exact:true}).waitFor();
 assert.equal(await readDraft(),null);assert.equal((await as(A,()=>q('select public.master_sync() v')))[0].v.state.exams.length,1);
 console.log('blank answer confirmed, lost submit ACK, reload and exact once result retry');
 await page.locator('#home').click();await page.locator('#examBtn').click();assert.equal(await page.locator('#mockBtn').isDisabled(),examTotal===10);assert((await page.locator('#app').innerText()).includes('미노출 '+(examTotal-10)+'개'));
 let student=(await as(A,()=>q('select public.master_sync() v')))[0].v.state;for(let r=0;r<50&&student.exams.length<1;r++){await new Promise(r=>setTimeout(r,100));student=(await as(A,()=>q('select public.master_sync() v')))[0].v.state}assert.equal(student.exams.length,1);assert.equal(student.exams[0].itemIds.length,10);assert.equal(student.exposedExam.length,10);
 console.log('exam works: '+examTotal+' unseen -> '+(examTotal-10)+', results and remaining visible');
 if(examTotal>=30){
  await page.locator('#examSize').selectOption('20');assert((await page.locator('#mockBtn').innerText()).includes('20문항'));
  await page.locator('#mockBtn').click();
  for(let i=0;i<20;i++){await page.locator('#next').waitFor();if(await page.locator('[data-answer]').count())await page.locator('[data-answer]').first().click();else await page.locator('#ans').fill('1');await page.locator('#next').click()}
  await page.getByText('모의고사 결과',{exact:true}).waitFor();
  student=(await as(A,()=>q('select public.master_sync() v')))[0].v.state;for(let r=0;r<50&&student.exams.length<2;r++){await new Promise(r=>setTimeout(r,100));student=(await as(A,()=>q('select public.master_sync() v')))[0].v.state}
  assert.equal(student.exams.length,2);assert.equal(student.exams[1].itemIds.length,20);assert.equal(new Set(student.exposedExam).size,30);assert.equal(student.exposedExam.length,30);
  await page.locator('#home').click();await page.locator('#examBtn').click();if(examTotal>=60){await page.locator('#examSize').selectOption('30');assert((await page.locator('#mockBtn').innerText()).includes('30문항'))}
  console.log('second exam 20 questions, no repeated IDs; 30 question selection visible');
 }
 const extra=master.curriculum.find(c=>!intro.includes(c.code)&&master.items.some(q=>q.standard_code===c.code&&q.pool==='exam'));
 if(extra){
  for(const old of intro){const input=page.locator('input[type=checkbox][value="'+old+'"]');if(await input.isChecked())await input.uncheck()}
  const extraInput=page.locator('input[type=checkbox][value="'+extra.code+'"]');
  await extraInput.locator('xpath=ancestor::details').locator('summary').click();
  await extraInput.check();await page.locator('#mockBtn').click();
  for(let i=0;i<10;i++){await page.locator('#next').waitFor();if(await page.locator('[data-answer]').count())await page.locator('[data-answer]').first().click();else await page.locator('#ans').fill('1');await page.locator('#next').click()}
  await page.getByText('모의고사 결과',{exact:true}).waitFor();
  student=(await as(A,()=>q('select public.master_sync() v')))[0].v.state;for(let r=0;r<50&&student.exams.length<3;r++){await new Promise(r=>setTimeout(r,100));student=(await as(A,()=>q('select public.master_sync() v')))[0].v.state}
  assert.equal(student.exams.length,3);assert.equal(student.exams.at(-1).itemIds.length,10);
  assert(student.exams.at(-1).itemIds.every(id=>master.items.find(q=>q.id===id).standard_code===extra.code));
  await page.locator('#home').click();console.log('new unit grouped range exam records only selected standard');
 }


 await page.locator('#nav [data-tab="map"]').click();await page.locator('#course').selectOption('통합과학2');assert.equal(await page.locator('[data-workbook]').count(),15);assert(await page.locator('[data-practice]').count()===15);assert((await page.locator('#courseContext').innerText()).includes('통합과학2'));assert(await noOverflow());const course2=master.curriculum.find(c=>c.course==='통합과학2'&&master.items.some(i=>i.standard_code===c.code));await page.locator('[data-workbook="'+course2.code+'"]').click();await page.locator('#workbookPractice').click();
for(let i=0;i<4;i++){await page.locator('#next').waitFor();if(await page.locator('[data-answer]').count())await page.locator('[data-answer]').first().click();else await page.locator('#ans').fill('1');await page.locator('#next').click();await page.locator('.answer').waitFor();await page.locator('#next').click()}
await page.getByText('오늘 복습 결과',{exact:true}).waitFor();assert.equal(await page.locator('#explainBtn').count(),1);assert((await page.locator('#courseContext').innerText()).includes('통합과학2'));const c2State=(await as(A,()=>q('select public.master_sync() v')))[0].v.state;assert(c2State.attempts.filter(a=>a.standard===course2.code&&a.mode==='practice').length===4);
await page.locator('#explainBtn').click();await page.locator('#workbookTeach').waitFor();assert((await page.locator('#courseContext').innerText()).includes('통합과학2'));assert((await page.locator('#workbookTeach').getAttribute('href')).includes(encodeURIComponent(course2.code)));await page.locator('#nextWorksheet').click();assert(await page.locator('#wb-concepts').isVisible());console.log('course2 worksheet, four practice outcomes, same scope teaching link, next lesson navigation');
 assert.equal((await as(B,()=>q('select public.master_sync() v')))[0].v.state.attempts.length,0);
 // Synthetic retired and version-changed exam: show saved outcome, never the current answer.
 const archivedState=(await as(A,()=>q('select public.master_sync() v')))[0].v.state;
 const archivedCode=codes[1],current=master.items.find(q=>q.standard_code===archivedCode&&q.pool==='exam'),archiveId='archive-version-fixture';
 archivedState.attempts.push({id:archiveId+':'+current.id,itemId:current.id,version:current.version+100,standard:archivedCode,skill:'historical skill',family:current.family,difficulty:current.difficulty,answer:'historical response',correct:true,mode:'exam',at:'2026-01-01'},{id:archiveId+':retired-item',itemId:'retired-item',version:1,standard:archivedCode,skill:'historical skill',family:'retired-family',difficulty:'기초',answer:'old response',correct:false,mode:'exam',at:'2026-01-01'});
 archivedState.exams.push({id:archiveId,date:'2026-01-01',itemIds:[current.id,'retired-item'],correct:1,auto:2,written:0});archivedState.scope=[archivedCode];
 archivedState.exposedExam=[...new Set([...archivedState.exposedExam,...master.items.filter(q=>q.standard_code===archivedCode&&q.pool==='exam').map(q=>q.id)])];
 await db.exec('reset role');await db.query('update orbit_private.master_accounts set state=$1::jsonb where user_id=$2::uuid',[JSON.stringify(archivedState),A]);
 await page.goto(base+'/master/');await page.locator('#examBtn').click();assert(await page.locator('#mockBtn').isDisabled());assert((await page.locator('#app').innerText()).includes('미노출 문항이 없는 범위'));
 await page.locator('[data-report="'+archiveId+'"]').click();await page.getByText('모의고사 결과',{exact:true}).waitFor();
 assert((await page.locator('#app').innerText()).includes('2개 기존 문항의 당시 해설'));assert((await page.locator('#app').innerText()).includes('1/2'));assert.equal(await page.locator('#app .answer').count(),0);
 await page.locator('#app details summary').first().click();assert((await page.locator('#app').innerText()).includes('historical response'));assert((await page.locator('#app').innerText()).includes('문항 버전 변경'));assert(!await page.locator('#app').getByText(current.answer,{exact:true}).count());
 for(const width of [320,768,1440]){await page.setViewportSize({width,height:800});assert(await noOverflow(),'historical result overflow '+width)}
 await page.setViewportSize({width:360,height:800});
 console.log('archived results retain score/response without reinterpreting old versions; exhausted scope blocked; 320/768/1440px fit');

 // Earlier multi-scope session must be visibly identified, not silently
 // treated as a match just because the requested one lesson is contained.
 const multi=[codes[0],codes[2]];
 await as(A,()=>q('select public.master_teaching_start($1::text[]) v',[multi]));
 await page.goto(base+'/master/teach.html?scope='+encodeURIComponent(multi[0]));
 await page.locator('[data-option]').first().waitFor();
 await page.getByText('이 학습지와 다른 범위의 시험이 이미 진행 중입니다.',{exact:false}).waitFor();
 console.log('open multi-scope session mismatch warning shown');
 assert.equal(outside.length,0,outside.join(';'));assert.equal(errors.length,0,errors.join(';'));
 console.log('PASS 360px workbook → practice → explanation → parent same scope, print separated, exam actual persisted/exhaustion, unsupported-course honest, account isolation, zero external requests');
}finally{await browser.close();srv.close();await dbQueue;await db.close()}
