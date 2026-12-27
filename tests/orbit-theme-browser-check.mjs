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
 academy_tasks:[{id:'home-t',user_id:A,subject:'영어',title:'완료 숙제 fixture',minutes:45,is_done:true,due_date:previous,completed_at:'2027-01-01T00:58:00+09:00',created_at:'2026-12-30T12:00:00Z'}],
 books:[{id:'home-b',user_id:A,subject:'수학',title:'문제집 fixture',created_at:'2026-12-31T12:00:00Z'}],
 book_progress_logs:[{id:'home-l',user_id:A,book_id:'home-b',study_session_id:'a-orbit',log_date:today,solved_count:15,wrong_count:2,minutes:25,created_at:'2026-12-31T15:55:00Z'}],
 daily_goals:[{id:'home-g',user_id:A,goal_date:today,subject:'과학',title:'오늘 목표 fixture',is_done:false,created_at:'2026-12-31T15:30:00Z'}],

 bookleader_coupons:[{id:'a-coupon',user_id:A,issuer:'legacy',label:'독서 보상 fixture',status:'issued',issued_at:'2026-12-31T15:35:00Z'}],
 master:{events,state:{attempts:[]}},
 study_sessions:[{id:'a-orbit',user_id:A,subject:'수학 ORBIT fixture',mode:'self',started_at:'2026-12-31T15:30:00Z',ended_at:'2027-01-01T00:55:00+09:00',minutes:25,solved_count:15,wrong_count:2,created_at:'2026-12-31T15:40:00Z'},
  ...Array.from({length:500},(_,i)=>({id:'history-'+i,user_id:A,subject:'기존 기록',mode:'self',started_at:'2026-10-01T00:00:00Z',minutes:1,solved_count:0,wrong_count:0,created_at:'2026-10-01T00:00:00Z'})),
  {id:'direct-after-page',user_id:A,subject:'직접 과학',mode:'self',started_at:'2027-01-01T11:00:00+09:00',minutes:5,solved_count:11,wrong_count:2,created_at:'2027-01-01T11:05:00+09:00'},
  {id:'direct-previous-week',user_id:A,subject:'직접 영어 과거',mode:'self',started_at:'2026-12-25T11:00:00+09:00',minutes:5,solved_count:20,wrong_count:3,created_at:'2026-12-25T11:05:00+09:00'}],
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
    if(name==='orbit_schedule_save')return send(200,await scheduleSave(actual,body.p_data,body.p_revision));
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
 const {page}=await contextFor(A);
 const capture=async(name,width,section)=>{
  await page.setViewportSize({width,height:900});await page.evaluate(()=>window.scrollTo(0,0));await page.waitForTimeout(120);assert(await noOverflow(page),name+' overflow at '+width);
  if(process.env.ORBIT_THEME_QA_DIR)await page.screenshot({path:process.env.ORBIT_THEME_QA_DIR+'/'+name+'-'+width+'.png',fullPage:true});
  const bodyScheme=await page.locator('body').evaluate(el=>getComputedStyle(el).colorScheme);assert.equal(bodyScheme,'light',name+' canvas must be light');
  const observed=await page.locator(section).first().evaluate(el=>{const c=getComputedStyle(el);return {background:c.backgroundColor,foreground:c.color,scheme:c.colorScheme}});
  console.log(name,width,observed);assert(observed.scheme.includes('light'),name+' foreground must have light surfaces');
 };
 await page.goto(base+'/');await page.locator('.hub-dashboard').waitFor({timeout:15000});assert.match(page.url(),/hub-preview/);
 assert.match(await page.locator('.hub-time-manual').innerText(),/75분/);
 assert(calls.some(c=>c.path.endsWith('/study_sessions')&&new URLSearchParams(c.query).get('offset')==='500'));
 assert(calls.some(c=>c.path.endsWith('/study_sessions')&&new URLSearchParams(c.query).get('select')?.includes('solved_count,wrong_count')));
 assert.match(await page.locator('.hub-metric-table').innerText(),/26문제/);
 assert.match(await page.locator('.hub-metric-table').innerText(),/4문제/);
 assert.match(await page.locator('.hub-action-caption').innerText(),/0\/1/);
 await page.locator('.hub-start-action').click();await page.locator('#startTimer').waitFor({timeout:15000});
 await page.locator('[data-screen=today]').click();await page.locator('#addGoal').waitFor({timeout:15000});
 assert.match(await page.locator('.today-line').first().innerText(),/1h 15m/);
 await page.locator('[data-screen=report]').click();assert.match(await page.locator('.statgrid').innerText(),/1h 15m/);assert.match(await page.locator('.statgrid').innerText(),/26/);

 for(const view of (process.env.SKIP_CORE?[]:['today','study','books','report','archive'])){
  await page.locator('[data-screen="'+view+'"]').click();await page.locator('#screen .panel').first().waitFor();
  for(const width of [390,1440])await capture('core-'+view,width,'#screen .panel');
 }
 for(const [view,selector] of [['home','.hub-dashboard'],['calendar','.cal-board'],['report','.hero'],['schedule','#ruleForm'],['reward','.reward-hero']]){
  if(view==='home')await page.goto(base+'/hub-preview/#home');else if(view==='schedule'){await page.locator('#nav [data-view=calendar]').click();await page.locator('#calendarScheduleTop').click();}else await page.locator('#nav [data-view='+view+']').click();await page.locator(selector).first().waitFor();
  assert.equal(await page.locator('#nav [data-view="'+(view==='schedule'?'calendar':view)+'"]').getAttribute('aria-current'),'page');
  if(view==='calendar'){
   const day=page.locator('[data-calendar-day="'+today+'"]');
   await day.focus();await day.press('Enter');await page.locator('#calendarDayDetails').waitFor({state:'visible'});
   assert.equal(await day.evaluate(el=>document.activeElement===el),true,'keyboard selected date retains focus');
   await page.locator('#calendarRecordDetails summary').click();
   assert.match(await page.locator('#calendarDayDetails').innerText(),/풀이 11문제/);
  }
  for(const width of [360,768,1440])await capture('hub-'+view,width,view==='home'?'.hub-dashboard-card':view==='report'||view==='reward'?'.hero':'.card');if(view==='report'){await page.locator('#prev').click();await page.getByText('20문제',{exact:true}).waitFor();await page.locator('#cur').click();await page.getByText('26문제',{exact:true}).waitFor()}
  if(view==='calendar'){await page.locator('#calendarMonth').click();for(const width of [360,1440])await capture('hub-month',width,'.cal-board')}
 }
 assert.equal(external.length,0,external.join(';'));assert.equal(errors.length,0,errors.join(';'));assert.equal(readWrites.length,0,readWrites.join(';'));
 console.log('PASS all root + hub screens with account-scoped fixture, light surfaces, no overflow, no external network, no data writes');
}finally{if(browserB)await browserB.close().catch(()=>{});await browser.close().catch(()=>{});srv.close();await queue;await db.close()}
