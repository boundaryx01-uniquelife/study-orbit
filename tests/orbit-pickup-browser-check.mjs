// Local 360 px browser, account-scoped synthetic read-only learning fixtures,
// and real isolated PGlite academy schedule get/save RPC.
// Run: npm run build && CHROMIUM=/tmp/chromium node tests/orbit-pickup-browser-check.mjs
// No production data, account, API or external network is accessed.
import assert from 'node:assert/strict';
import {chromium} from 'playwright-core';
import {PGlite} from '@electric-sql/pglite';
import {readFile,stat} from 'node:fs/promises';
import {createServer} from 'node:http';
import {join,resolve,extname} from 'node:path';
import {freezeMonth} from '../public/hub-preview/core.js';

const A='10000000-0000-4000-8000-000000000001',B='10000000-0000-4000-8000-000000000002';
const fake='https://orbit-calendar-test.invalid', db=new PGlite(),q=async(s,args=[])=>(await db.query(s,args)).rows;
const today='2027-01-01',previous='2026-12-31',next='2027-01-02',clockTime=new Date('2026-12-31T16:00:00Z'); // UTC Dec, KST Jan
const rules=[
 {id:'science',subject:'과학',title:'과학학원 fixture',weekdays:[4],start:'16:00',end:'17:30'},
 {id:'math',subject:'수학',title:'수학학원 fixture',weekdays:[5],start:'19:00',end:'20:00'},
 {id:'english',subject:'영어',title:'영어학원 fixture',weekdays:[6],start:'09:00',end:'10:00',pickupLeadMinutes:10}
];
const exceptions=[
 {key:'science:2026-12-31',status:'moved',date:today,start:'16:10',end:'18:10'},
 {key:'english:2027-01-02',status:'cancelled'}
];
const scheduleA={rules,exceptions,frozenByMonth:{'2026-12':freezeMonth('2026-12',rules,exceptions,new Date().toISOString())}};
const scheduleB={rules:[{id:'secret-b',subject:'음악',title:'B 비공개 학원',weekdays:[5],start:'21:00',end:'22:00'}],exceptions:[],frozenByMonth:{}};
await db.exec(`create schema auth;create role anon;create role authenticated;create table auth.users(id uuid primary key);
 create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('app.user_id',true),'')::uuid$$;
 grant usage on schema public,auth to anon,authenticated;alter default privileges in schema public grant all on tables to anon,authenticated;
 insert into auth.users values ('${A}'),('${B}');`);
for(const name of ['20261129_voca_battle.sql','20261129_voca_decks.sql','20261129_voca_time_pouch.sql','20261201_bookleader.sql','20261227_orbit_master_integration.sql','20261228000000_master_parent_basic.sql','20261229000000_orbit_unified_rewards.sql']){
 await db.exec(await readFile(new URL('../supabase/migrations/'+name,import.meta.url),'utf8'));
}
let queue=Promise.resolve();
function as(owner,fn){const job=queue.then(async()=>{await db.exec(`reset role;set role authenticated;set app.user_id='${owner}'`);return fn()});queue=job.catch(()=>{});return job}
const scheduleGet=owner=>as(owner,async()=>(await q('select public.orbit_schedule_get() as v'))[0].v);
const scheduleSave=(owner,data,revision)=>as(owner,async()=>(await q('select public.orbit_schedule_save($1::jsonb,$2::integer) as v',[JSON.stringify(data),revision]))[0].v);
await scheduleSave(A,scheduleA,0);await scheduleSave(B,scheduleB,0);
const evt=(id,date,kind,more={})=>({id,source:'master',kind,date,updatedAt:'2026-12-31T15:40:00Z',revision:1,learnerConfirmed:true,subject:'통합과학',mode:'self',durationKind:'unknown',...more});
const events=[
 evt('master-cross',previous,'activity',{durationKind:'timed',segments:[{start:'2026-12-31T14:50:00Z',end:'2026-12-31T15:10:00Z'}]}),
 evt('master-one',today,'activity',{durationKind:'timed',segments:[{start:'2026-12-31T15:10:00Z',end:'2026-12-31T15:25:00Z'}]}),
 evt('master-result',today,'outcome',{items:4,correct:3,wrong:1,written:0,standard:'10통과1-01-01',assessmentMode:'practice',itemId:'synthetic',itemVersion:1}),
 evt('master-exam',today,'outcome',{items:10,correct:8,wrong:1,written:1,standard:'10통과1-01-01',assessmentMode:'exam',itemId:'synthetic-exam',itemVersion:1}),
 evt('master-reward',today,'reward',{durationKind:'manual',minutes:100}),
 evt('master-plan',today,'plan',{durationKind:'manual',minutes:200}),
 evt('master-unassigned',today,'activity',{learnerConfirmed:false,durationKind:'manual',minutes:300})
];
const ARead={
 bookleader_coupons:[{id:'a-coupon',user_id:A,issuer:'legacy',label:'독서 보상 fixture',status:'issued',issued_at:'2026-12-31T15:35:00Z'}],
 master:{events,state:{attempts:[]}},
 study_sessions:[{id:'a-orbit',user_id:A,subject:'수학 ORBIT fixture',mode:'academy',started_at:'2026-12-31T15:30:00Z',ended_at:'2027-01-01T00:55:00+09:00',minutes:35,created_at:'2026-12-31T15:40:00Z'}],
 bookleader_logs:[{id:'a-read',user_id:A,data:{title:'독서 fixture 책',readDate:today,pagesRead:26,completed:true},created_at:'2026-12-31T15:45:00Z',updated_at:'2026-12-31T15:45:00Z'}],
 voca_battles:[{id:'a-voca-1',user_id:A,deck_title:'단어장 fixture',total:10,played_on:today,created_at:'2026-12-31T15:45:00Z'},{id:'a-voca-2',user_id:A,deck_title:'단어장 fixture 2',total:20,played_on:today,created_at:'2026-12-31T15:50:00Z'}],
 teaching:{open:null,history:[{id:'a-parent',date:today,scope:['10통과1-01-01'],score:10,total:10,timeGranted:true,minutesGranted:10,rewardPending:false,couponGranted:false}],coupons:[]}
};
const BRead={bookleader_coupons:[],master:{events:[],state:{attempts:[]}},study_sessions:[{id:'b-orbit',user_id:B,subject:'B 비공개 공부',mode:'self',started_at:'2026-12-31T15:05:00Z',ended_at:'2026-12-31T15:20:00Z',minutes:15,created_at:'2026-12-31T15:30:00Z'}],bookleader_logs:[],voca_battles:[],teaching:{open:null,history:[],coupons:[]}};
const staticDir=resolve('dist'),mime={'.html':'text/html','.js':'text/javascript','.css':'text/css','.webp':'image/webp','.png':'image/png','.svg':'image/svg+xml','.json':'application/json','.webmanifest':'application/manifest+json'};
const srv=createServer(async(req,res)=>{try{const u=new URL(req.url,'http://localhost');if(u.pathname==='/api/config'){res.setHeader('Content-Type','application/json');res.end(JSON.stringify({supabaseUrl:fake,supabaseAnonKey:'calendar-test-key'}));return}let file=resolve(join(staticDir,decodeURIComponent(u.pathname)));if(!file.startsWith(staticDir+'/')&&file!==staticDir)throw Error('path');if((await stat(file)).isDirectory())file=join(file,'index.html');res.setHeader('Content-Type',mime[extname(file)]||'application/octet-stream');res.end(await readFile(file))}catch{res.statusCode=404;res.end('missing')}});
await new Promise(r=>srv.listen(0,'127.0.0.1',r));const base='http://127.0.0.1:'+srv.address().port;
const launch=()=>chromium.launch({executablePath:process.env.CHROMIUM||'/tmp/chromium',headless:true,args:['--no-sandbox','--disable-gpu','--single-process']});
const browser=await launch();let browserB;
const headers={'access-control-allow-origin':'*','access-control-allow-methods':'GET,POST,OPTIONS','access-control-allow-headers':'authorization,apikey,content-type,prefer','content-type':'application/json'};
let failures=new Set(),calls=[],external=[],errors=[],readWrites=[];
const pick=(row,key)=>key.includes('->>')?row[key.split('->>')[0]]?.[key.split('->>')[1]]:row[key];
function filterRows(rows,search){
 // Honor common PostgREST range and owner filters. Return all selected fields
 // because the production app should decide what to display, not the fixture.
 for(const [key,filter] of search){
  if(['select','limit','offset','order','or'].includes(key))continue;
  const m=/^(eq|gte|lte|gt|lt|neq)\.(.*)$/.exec(filter);if(!m)continue;
  const [_,op,test]=m;
  rows=rows.filter(row=>{
   const v=pick(row,key);if(v==null)return false;
   let l=String(v),r=test;
   if(l.includes('T')&&r.includes('T')){l=Date.parse(l);r=Date.parse(r)}
   return op==='eq'?l===r:op==='neq'?l!==r:op==='gte'?l>=r:op==='lte'?l<=r:op==='gt'?l>r:l<r
  })
 }
 const offset=Number(search.get('offset')||0),limit=Number(search.get('limit')||1000);return rows.slice(offset,offset+limit)
}
let saveLoss=false,saveRejected=false,saveUnknown=false;
async function contextFor(owner,instance=browser){
 const ctx=await instance.newContext({viewport:{width:360,height:800},locale:'ko-KR',timezoneId:'Asia/Seoul',serviceWorkers:'block'});
 await ctx.addInitScript(({owner,A})=>localStorage.setItem('study-orbit-session-v068',JSON.stringify({access_token:owner===A?'calendar-A':'calendar-B',refresh_token:'calendar-fixture-refresh',expires_at:4102444800,user:{id:owner,email:'stale-client@example.test'}})),{owner,A});
 await ctx.route('**/*',async route=>{
  const req=route.request(),url=new URL(req.url());if(url.origin===base||!['http:','https:'].includes(url.protocol))return route.continue();
  if(url.origin!==fake){external.push(req.url());return route.abort()}
  const send=(status,data)=>route.fulfill({status,headers,body:JSON.stringify(data)});
  if(req.method()==='OPTIONS')return send(200,{});
  const bearer=req.headers()['authorization'],actual=bearer==='Bearer calendar-A'?A:bearer==='Bearer calendar-B'?B:null;
  if(actual!==owner){errors.push('unexpected fixture account '+url.pathname);return send(401,{message:'not signed in'})}
  const path=url.pathname,body=req.method()==='POST'?req.postDataJSON():undefined,read=actual===A?ARead:BRead;
  calls.push({owner:actual,path,query:url.search,method:req.method(),body});
  if(path==='/auth/v1/user')return send(200,{id:actual,email:actual===A?'pickup-a@example.test':'pickup-b@example.test',user_metadata:{}});
  try{
   if(path.startsWith('/rest/v1/rpc/')){
    const name=path.split('/').at(-1);
    if(failures.has(name))return send(503,{message:'fixture source unavailable'});
    if(name==='orbit_schedule_get')return send(200,await scheduleGet(actual));
    if(name==='orbit_schedule_save'){
     if(saveUnknown){failures.add('orbit_schedule_get');return send(503,{message:'fixture lost both'})}
     if(saveRejected)return send(400,{message:'fixture rejected'});
     const persisted=await scheduleSave(actual,body.p_data,body.p_revision);
     if(saveLoss){saveLoss=false;return send(503,{message:'fixture response lost'})}
     return send(200,persisted);
    }
    if(name==='master_sync'){if(Object.keys(body?.p_state||{}).length||body?.p_events?.length)readWrites.push(name);return send(200,read.master)}
    if(name==='master_teaching_status')return send(200,read.teaching);
    if(name==='orbit_reward_status')return send(200,{recipient_id:null,pending_minutes:actual===A?10:0,characters:[],transactions:actual===A?[{id:'a-reward-master',kind:'earn',source:'MASTER',minutes:10,date:today,pending:true},{id:'a-reward-voca',kind:'earn',source:'VOCA',minutes:10,date:today,pending:false},{id:'a-use',kind:'use',source:'사용',minutes:5,date:today}]:[]});
    readWrites.push('unexpected rpc: '+name);return send(404,{message:'unexpected RPC'})
   }
   if(path==='/rest/v1/profiles')return send(200,[{id:actual,display_name:'Fixture account',grade:'고1',target_school_type:'학습 기록'}]);
   const table=path.split('/').at(-1);
   if(failures.has(table))return send(503,{message:'fixture source unavailable'});
   if(req.method()!=='GET'){readWrites.push('unexpected write: '+path);return send(400,{message:'read-only fixture'})}
   return send(200,filterRows(read[table]||[],url.searchParams))
  }catch(e){return send(400,{message:e.message})}
 });
 const page=await ctx.newPage();await page.clock.install({time:clockTime});page.on('pageerror',e=>errors.push(e.message));page.on('dialog',d=>d.accept());return {ctx,page}
}
const waitFor=async(ready,msg)=>{for(let i=0;i<100;i++){if(await ready())return;await new Promise(r=>setTimeout(r,100))}throw Error('timeout: '+msg)};
const noOverflow=async page=>{await page.evaluate(async()=>await document.fonts.ready);await page.waitForTimeout(100);const info=await page.evaluate(()=>({width:innerWidth,scrollWidth:document.documentElement.scrollWidth,children:[...document.querySelectorAll('*')].map(e=>({tag:e.tagName,id:e.id,class:String(e.className),right:Math.round(e.getBoundingClientRect().right)})).filter(x=>x.right>innerWidth+1).slice(0,12)}));if(info.scrollWidth>info.width){console.error('360px overflow',JSON.stringify(info));return false}return true};
const detailText=page=>page.locator('#calendarDayDetails').innerText();
const selectDay=async(page,date)=>{await page.locator('button[data-calendar-day="'+date+'"]').click();await page.locator('#calendarDayDetails').waitFor()};
const expectText=(text,pattern)=>assert.match(text,pattern);
try{
 const {page}=await contextFor(A),before=await scheduleGet(A),frozen=structuredClone(before.frozenByMonth);
 await page.goto(base+'/hub-preview/');await page.locator('.hub-dashboard').waitFor();assert.equal(await page.locator('#nav button.active').getAttribute('data-view'),'home');assert.deepEqual(await page.locator('#nav button').evaluateAll(e=>e.map(x=>x.dataset.view)),['home','calendar','study','report','reward']);
 const home=await page.locator('.hub-dashboard').innerText();expectText(home,/학습 현황/);expectText(home,/과학/);expectText(home,/이번 주 학습/);expectText(home,/이번 달/);expectText(home,/35분/);expectText(home,/25분/);expectText(home,/10분/);expectText(home,/26쪽/);assert.doesNotMatch(home,/B 비공개|60분|원하는 기능으로 이동/);assert.equal(await page.locator('.hub-quick,[data-hub-go]').count(),0);assert.equal(await page.locator('.hub-app-strip a').count(),3);assert.equal(await page.locator('.hub-graph-day').count(),7);assert(await page.locator('.hub-time-overview').innerText().then(t=>t.includes('35분')));
 for(const width of [360,390,768,1024,1440]){await page.setViewportSize({width,height:900});assert(await noOverflow(page));if(process.env.ORBIT_PICKUP_QA_DIR)await page.locator('.hub-dashboard').screenshot({path:process.env.ORBIT_PICKUP_QA_DIR+'/home-'+width+'.png'});}
 await page.locator('.hub-graph-day[data-hub-date="'+today+'"]').click();await page.locator('#calendarWeek').waitFor();assert.equal(await page.locator('#calendarWeek').getAttribute('aria-pressed'),'true');assert(await page.locator('#calendarDayDetails').isVisible());await page.locator('#nav [data-view=home]').click();await page.locator('.hub-dashboard').waitFor();await page.locator('#nav [data-view=calendar]').click();await page.locator('#calendarScheduleTop').click();await page.locator('#ruleForm').waitFor();assert(await noOverflow(page));
 const f=page.locator('#ruleForm'),startLead=f.locator('[name=pickupStartLeadMinutes]'),endLead=f.locator('[name=pickupLeadMinutes]');assert.equal(await startLead.inputValue(),'off');assert.equal(await endLead.inputValue(),'off');assert.deepEqual(await scheduleGet(A),before);
 const legacy=page.locator('.schedule').filter({hasText:'영어학원 fixture'}).filter({hasText:'2027-01-09'});expectText(await legacy.locator('.pickup-occurrence').innerText(),/09:50/);assert(!(await legacy.locator('.pickup-occurrence').innerText()).includes('08:20'));
 assert(await page.locator('#pickupAccountEmail').isHidden());const authBefore=calls.filter(c=>c.path==='/auth/v1/user').length;await page.locator('#pickupAccountCheck').click();await page.getByText('pickup-a@example.test',{exact:false}).waitFor();assert(!(await page.locator('#pickupAccountEmail').innerText()).includes('stale-client@example.test'));assert(calls.filter(c=>c.path==='/auth/v1/user').length>authBefore);
 for(const width of [360,390,1440]){await page.setViewportSize({width,height:900});assert(await noOverflow(page));assert(await f.evaluate(e=>{const b=e.getBoundingClientRect();return [...e.querySelectorAll('input,button,select')].filter(x=>x.getClientRects().length).every(x=>{const r=x.getBoundingClientRect();return r.width>0&&r.left>=b.left-1&&r.right<=b.right+1})}))}
 await page.setViewportSize({width:360,height:800});
 await f.locator('[name=subject]').fill('사회');await f.locator('[name=title]').fill('새벽 학원 fixture');await f.locator('[name=weekday][value="5"]').check();await f.locator('[name=weekday][value="6"]').check();await f.locator('[name=start]').fill('00:00');await f.locator('[name=end]').fill('00:10');
 assert.equal(await startLead.inputValue(),'off');assert.equal(await endLead.inputValue(),'off');await page.locator('#pickupNewPreset').click();assert.equal(await startLead.inputValue(),'40');assert.equal(await endLead.inputValue(),'30');assert.deepEqual(await scheduleGet(A),before);
 assert(await f.locator('[name=pickupWeekday][value="6"]').isChecked());assert(!(await f.locator('[name=pickupWeekday][value="5"]').isChecked()));
 const preview=await page.locator('#pickupNewPreview').innerText();expectText(preview,/23:20/);expectText(preview,/23:40/);assert(await noOverflow(page));await f.getByRole('button',{name:'추가',exact:true}).click();
 await waitFor(async()=> (await scheduleGet(A)).rules.some(r=>r.title==='새벽 학원 fixture'&&r.pickupStartLeadMinutes===40&&r.pickupLeadMinutes===30),'new dual pickup rule persisted');const added=(await scheduleGet(A)).rules.find(r=>r.title==='새벽 학원 fixture');assert.deepEqual([...added.weekdays].sort(),[5,6]);assert.deepEqual([...added.pickupWeekdays].sort(),[6]);
 await page.locator('#month').fill('2026-12');await page.locator('.frozen').waitFor();assert(await page.locator('#ruleForm button.primary').isDisabled());assert(await page.locator('[data-pickup-start-select="science"]').isEnabled());assert(await page.locator('[data-pickup-select="science"]').isEnabled());
 assert.equal((await scheduleGet(A)).rules.find(r=>r.id==='science').pickupStartLeadMinutes,undefined);await page.locator('#pickupPreset').click();await waitFor(async()=> (await scheduleGet(A)).rules.find(r=>r.id==='science').pickupStartLeadMinutes===40,'frozen preset saved');
 const after=await scheduleGet(A),science=after.rules.find(r=>r.id==='science');assert.equal(science.pickupLeadMinutes,30);assert.deepEqual(science.pickupWeekdays,[4]);assert.deepEqual(after.frozenByMonth,frozen);assert.deepEqual(after.exceptions,before.exceptions);assert.equal(science.end,'17:30');assert.equal(after.frozenByMonth['2026-12'].occurrences.find(o=>o.key==='science:2026-12-31').end,'18:10');
 const moved=page.locator('.schedule').filter({hasText:'과학학원 fixture'}).filter({hasText:'2027-01-01'});await waitFor(async()=>/15:30/.test(await moved.locator('.pickup-occurrence').innerText())&&/17:40/.test(await moved.locator('.pickup-occurrence').innerText()),'moved actual start/end');assert(await noOverflow(page));expectText(await page.locator('#pickupSettingsNotice').innerText(),/실제 발송 상태는 확인하지 않습니다/);
 await page.locator('#scheduleCalendar').click();await page.locator('#calendarToday').waitFor();await page.locator('#calendarToday').click();await page.locator('button[data-calendar-day="'+today+'"]').waitFor();await selectDay(page,today);
 assert.equal(await page.locator('#calendarWeek').getAttribute('aria-pressed'),'true');
 const cell=page.locator('button[data-calendar-day="'+today+'"]');
 const weekText=await cell.innerText();expectText(weekText,/학원/);expectText(weekText,/과학/);expectText(weekText,/수학/);expectText(weekText,/기록/);expectText(weekText,/통합과학/);expectText(weekText,/독서/);expectText(weekText,/평가/);expectText(weekText,/보상/);expectText(weekText,/ORBIT 기록/);expectText(weekText,/35분/);expectText(weekText,/MASTER 추정/);expectText(weekText,/25분/);assert.doesNotMatch(weekText,/≈|15:30|17:40|60분/);
 for(const width of [360,390,768,1024,1440]){await page.setViewportSize({width,height:900});assert(await noOverflow(page));const columns=await page.locator('.cal-week-list').evaluate(el=>getComputedStyle(el).gridTemplateColumns.split(' ').length);assert.equal(columns,width>=768?7:1);if(process.env.ORBIT_PICKUP_QA_DIR)await page.locator('.cal-board').screenshot({path:process.env.ORBIT_PICKUP_QA_DIR+'/week-'+width+'.png'});}
 await page.setViewportSize({width:360,height:800});await page.locator('#calendarMonth').click();assert(await page.locator('#calendarDayDetails').isHidden());assert(await cell.locator('.cal-subject-icon').count()>=1);assert(await cell.locator('.cal-subject-icon').count()<=2);assert(await cell.locator('.cal-mark-assessment').isVisible());assert(await cell.locator('.cal-mark-reward').isVisible());assert.doesNotMatch(await cell.innerText(),/35분|25분|≈|15:30|17:40|60분/);assert(await noOverflow(page));await selectDay(page,today);if(process.env.ORBIT_PICKUP_QA_DIR){await page.locator('.cal-board').screenshot({path:process.env.ORBIT_PICKUP_QA_DIR+'/month.png'});await page.locator('#calendarDayDetails').screenshot({path:process.env.ORBIT_PICKUP_QA_DIR+'/day.png'});}
 const plans=page.locator('.cal-plan-row'),m=plans.filter({hasText:'과학학원 fixture'}),n=plans.filter({hasText:'새벽 학원 fixture'});const mt=await m.locator('.pickup-occurrence').innerText();expectText(mt,/15:30/);expectText(mt,/17:40/);assert.equal(await n.locator('.pickup-occurrence').count(),0);
 const totals=await page.locator('.cal-detail-totals').innerText();expectText(totals,/35분/);expectText(totals,/25분/);assert(!totals.includes('60분'));const assessment=await page.locator('.cal-summary-assessment').innerText();expectText(assessment,/MASTER 평가 10문항/);expectText(assessment,/VOCA/);expectText(assessment,/아빠/);const rewards=await page.locator('.cal-summary-reward').innerText();expectText(rewards,/VOCA \+10분/);expectText(rewards,/MASTER 10분 적립 대기/);expectText(rewards,/쿠폰/);
 const records=page.locator('#calendarRecordDetails');assert(!(await records.evaluate(e=>e.open)));await records.locator('summary').click();assert(await records.evaluate(e=>e.open));let detail=await detailText(page);expectText(detail,/26쪽/);expectText(detail,/10\/10/);expectText(detail,/35분/);expectText(detail,/25분/);assert(!detail.includes('60분'));assert(await noOverflow(page));
 await page.locator('#calendarWeek').click();await page.locator('button[data-calendar-day="'+next+'"]').waitFor();await selectDay(page,next);const saturday=page.locator('button[data-calendar-day="'+next+'"]');assert.doesNotMatch(await saturday.innerText(),/23:20|23:40|픽업 알림 예정|새벽 학원 fixture/);const cancelled=plans.filter({hasText:'영어학원 fixture'});expectText(await cancelled.innerText(),/휴강/);assert.equal(await cancelled.locator('.pickup-occurrence').count(),0);const overnightText=await n.locator('.pickup-occurrence').innerText();expectText(overnightText,/23:20/);expectText(overnightText,/23:40/);expectText(overnightText,/2027-01-01|전날/);assert(await noOverflow(page));
 assert.equal(calls.filter(c=>c.path==='/rest/v1/rpc/orbit_schedule_save').length,2);assert.equal(readWrites.length,0,readWrites.join(';'));assert.equal(external.length,0,external.join(';'));assert.equal(errors.length,0,errors.join(';'));
 // Exercise approved-month amendment through the actual form and RPC. The
 // moved source is fixed December but actual date January 1 is still today.
 await page.locator('#calendarScheduleTop').click();await page.locator('#ruleForm').waitFor();
 await page.locator('#month').fill('2026-12');await page.locator('.frozen').waitFor();
 const amend=page.locator('[data-move="science:2026-12-31"]');assert(await amend.isEnabled());assert(await page.locator('[data-move="science:2026-12-24"]').isDisabled());
 await amend.click();const moveForm=page.locator('#moveForm');
 await moveForm.locator('[name=date]').fill('2027-01-04');await moveForm.locator('[name=start]').fill('14:00');await moveForm.locator('[name=end]').fill('16:00');await moveForm.getByRole('button',{name:'보강 저장'}).click();
 await waitFor(async()=> (await scheduleGet(A)).exceptions.some(e=>e.key==='science:2026-12-31'&&e.date==='2027-01-04'&&e.amendment?.history.length===1),'amendment persisted');
 assert.deepEqual((await scheduleGet(A)).frozenByMonth,frozen);
 expectText(await page.locator('.schedule').filter({hasText:'과학학원 fixture'}).filter({hasText:'2027-01-04'}).innerText(),/확정 후 변경/);
 await page.locator('#scheduleCalendar').click();await page.locator('#calendarToday').waitFor();await page.locator('#calendarToday').click();await page.locator('#calendarNext').click();await selectDay(page,'2027-01-04');
 const revised=page.locator('.cal-plan-row').filter({hasText:'과학학원 fixture'});expectText(await revised.innerText(),/확정 후 변경/);expectText(await revised.innerText(),/13:20/);expectText(await revised.innerText(),/15:30/);
 await page.locator('#calendarSchedule').click();await page.locator('#ruleForm').waitFor();assert.equal(await page.locator('#month').inputValue(),'2027-01');
 await page.locator('[data-rule-edit="math"]').click();await page.locator('#ruleFormTitle').getByText('반복 일정 수정',{exact:true}).waitFor();
 const ef=page.locator('#ruleForm');assert.equal(await ef.locator('[name=start]').inputValue(),'19:00');await ef.locator('[name=validFrom]').fill('2027-01-15');await ef.locator('[name=start]').fill('18:00');await ef.locator('[name=end]').fill('19:00');await ef.locator('#ruleSubmit').click();
 await waitFor(async()=> (await scheduleGet(A)).rules.some(r=>r.previousRuleId==='math'&&r.start==='18:00'&&r.validFrom==='2027-01-15'),'versioned repeat saved');
 const edited=await scheduleGet(A);assert.equal(edited.rules.find(r=>r.id==='math').validTo,'2027-01-14');assert.deepEqual(edited.frozenByMonth,frozen);assert(await noOverflow(page));assert.equal(errors.length,0,errors.join(';'));assert.equal(external.length,0);
 await page.locator('#month').fill('2026-12');await page.locator('.frozen').waitFor();await page.locator('[data-cancel-amend="science:2026-12-31"]').click();
 await waitFor(async()=> (await scheduleGet(A)).exceptions.some(e=>e.key==='science:2026-12-31'&&e.status==='cancelled'&&e.amendment?.history.length===2),'cancel moved approved occurrence');
 assert.deepEqual((await scheduleGet(A)).frozenByMonth,frozen);
 const canceledAmend=page.locator('.schedule').filter({hasText:'과학학원 fixture'}).filter({hasText:'2027-01-04'});expectText(await canceledAmend.innerText(),/휴강/);expectText(await canceledAmend.locator('.pickup-occurrence').innerText(),/알림 없음/);
 // Exercise lost acknowledgement after real server commit, definite
 // rejection, and both save/read failure. Never replay in the background.
 await page.locator('#month').fill('2027-01');
 const ff=page.locator('#ruleForm');
 const fillNew=async title=>{await ff.locator('[name=subject]').fill('과학');await ff.locator('[name=title]').fill(title);await ff.locator('[name=weekday][value="5"]').check();await ff.locator('[name=start]').fill('11:10');await ff.locator('[name=end]').fill('12:10')};
 const priorWrites=calls.filter(c=>c.path==='/rest/v1/rpc/orbit_schedule_save').length;
 await fillNew('응답 유실 확인 fixture');saveLoss=true;await ff.locator('#ruleSubmit').click();
 await page.getByText('저장 응답이 끊겼지만 서버에서 변경 내용을 확인했습니다.',{exact:true}).waitFor();
 assert.equal((await scheduleGet(A)).rules.filter(r=>r.title==='응답 유실 확인 fixture').length,1);
 assert.equal(calls.filter(c=>c.path==='/rest/v1/rpc/orbit_schedule_save').length,priorWrites+1);
 await fillNew('실패 내용 유지 fixture');saveRejected=true;await ff.locator('#ruleSubmit').click();
 await page.locator('#scheduleSaveStatus').getByText('서버에서 저장되지 않은 것을 확인했습니다.',{exact:false}).waitFor();
 assert.equal(await ff.locator('[name=title]').inputValue(),'실패 내용 유지 fixture');saveRejected=false;
 assert(!(await scheduleGet(A)).rules.some(r=>r.title==='실패 내용 유지 fixture'));
 saveUnknown=true;await ff.locator('#ruleSubmit').click();
 await page.locator('#scheduleSaveStatus').getByText('저장 여부를 확인하지 못했습니다.',{exact:false}).waitFor();
 const uncertainWrites=calls.filter(c=>c.path==='/rest/v1/rpc/orbit_schedule_save').length;
 await ff.locator('#ruleSubmit').click();await page.locator('#scheduleSaveStatus').getByText('서버에서 새로고침하여 최신 일정을 확인한 다음 변경하세요.',{exact:false}).waitFor();
 assert.equal(calls.filter(c=>c.path==='/rest/v1/rpc/orbit_schedule_save').length,uncertainWrites);
 saveUnknown=false;failures.clear();await page.locator('#reloadSchedule').click();await page.locator('#ruleForm').waitFor();
 assert.deepEqual((await scheduleGet(A)).frozenByMonth,frozen);
 console.log('PASS schedule save recovery: real commit response lost reconciles once; rejection retains draft; unknown stops retry until reload');
 console.log('PASS approved month adjustment UI and effective-date recurring edit: immutable snapshots and past days preserved');
 console.log('PASS dual reminder & compact calendar: no auto enable, explicit preset, original weekday, moved times, KST, frozen unchanged, legacy/cancelled, minimal grid, hidden expandable detail, separate time/reward/assessments, 360/390/1440, no push');
}finally{if(browserB)await browserB.close().catch(()=>{});await browser.close().catch(()=>{});srv.close();await queue;await db.close()}
