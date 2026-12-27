// Local 360 px browser, account-scoped synthetic read-only learning fixtures,
// and real isolated PGlite academy schedule get/save RPC.
// Run: npm run build && CHROMIUM=/tmp/chromium node tests/orbit-calendar-browser-check.mjs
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
 {id:'english',subject:'영어',title:'영어학원 fixture',weekdays:[6],start:'09:00',end:'10:00'}
];
const exceptions=[
 {key:'science:2026-12-31',status:'moved',date:today,start:'16:00',end:'17:30'},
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
 evt('master-reward',today,'reward',{durationKind:'manual',minutes:100}),
 evt('master-plan',today,'plan',{durationKind:'manual',minutes:200}),
 evt('master-unassigned',today,'activity',{learnerConfirmed:false,durationKind:'manual',minutes:300})
];
const ARead={
 master:{events,state:{attempts:[]}},
 study_sessions:[{id:'a-orbit',user_id:A,subject:'수학 ORBIT fixture',mode:'academy',started_at:'2026-12-31T15:30:00Z',ended_at:'2027-01-01T00:55:00+09:00',minutes:35,created_at:'2026-12-31T15:40:00Z'}],
 bookleader_logs:[{id:'a-read',user_id:A,data:{title:'독서 fixture 책',readDate:today,pagesRead:26,completed:true},created_at:'2026-12-31T15:45:00Z',updated_at:'2026-12-31T15:45:00Z'}],
 voca_battles:[{id:'a-voca-1',user_id:A,deck_title:'단어장 fixture',total:10,played_on:today,created_at:'2026-12-31T15:45:00Z'},{id:'a-voca-2',user_id:A,deck_title:'단어장 fixture 2',total:20,played_on:today,created_at:'2026-12-31T15:50:00Z'}],
 teaching:{open:null,history:[{id:'a-parent',date:today,scope:['10통과1-01-01'],score:10,total:10,timeGranted:true,minutesGranted:10,rewardPending:false,couponGranted:false}],coupons:[]}
};
const BRead={master:{events:[],state:{attempts:[]}},study_sessions:[{id:'b-orbit',user_id:B,subject:'B 비공개 공부',mode:'self',started_at:'2026-12-31T15:05:00Z',ended_at:'2026-12-31T15:20:00Z',minutes:15,created_at:'2026-12-31T15:30:00Z'}],bookleader_logs:[],voca_battles:[],teaching:{open:null,history:[],coupons:[]}};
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
 await ctx.addInitScript(({owner,A})=>localStorage.setItem('study-orbit-session-v068',JSON.stringify({access_token:owner===A?'calendar-A':'calendar-B',refresh_token:'calendar-fixture-refresh',expires_at:4102444800,user:{id:owner}})),{owner,A});
 await ctx.route('**/*',async route=>{
  const req=route.request(),url=new URL(req.url());if(url.origin===base||!['http:','https:'].includes(url.protocol))return route.continue();
  if(url.origin!==fake){external.push(req.url());return route.abort()}
  const send=(status,data)=>route.fulfill({status,headers,body:JSON.stringify(data)});
  if(req.method()==='OPTIONS')return send(200,{});
  const bearer=req.headers()['authorization'],actual=bearer==='Bearer calendar-A'?A:bearer==='Bearer calendar-B'?B:null;
  if(actual!==owner){errors.push('unexpected fixture account '+url.pathname);return send(401,{message:'not signed in'})}
  const path=url.pathname,body=req.method()==='POST'?req.postDataJSON():undefined,read=actual===A?ARead:BRead;
  calls.push({owner:actual,path,query:url.search,method:req.method(),body});
  if(path==='/auth/v1/user')return send(200,{id:actual,user_metadata:{}});
  try{
   if(path.startsWith('/rest/v1/rpc/')){
    const name=path.split('/').at(-1);
    if(failures.has(name))return send(503,{message:'fixture source unavailable'});
    if(name==='orbit_schedule_get')return send(200,await scheduleGet(actual));
    if(name==='orbit_schedule_save')return send(200,await scheduleSave(actual,body.p_data,body.p_revision));
    if(name==='master_sync'){if(Object.keys(body?.p_state||{}).length||body?.p_events?.length)readWrites.push(name);return send(200,read.master)}
    if(name==='master_teaching_status')return send(200,read.teaching);
    if(name==='orbit_reward_status')return send(200,{recipient_id:null,pending_minutes:0,characters:[],transactions:[]});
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
const selectDay=async(page,date)=>{await page.locator('button[data-calendar-day="'+date+'"]').click();await page.locator('#calendarDayDetails').waitFor();const d=page.locator('#calendarRecordDetails');if(await d.count()&&!(await d.evaluate(el=>el.open)))await d.locator('summary').click()};
const expectText=(text,pattern)=>assert.match(text,pattern);
try{
 const {page}=await contextFor(A);
 await page.goto(base+'/');await page.locator('a[href="/hub-preview/#calendar"]').first().waitFor({timeout:15000});
 await page.locator('a[href="/hub-preview/#calendar"]').first().click();
 await page.locator('#calendarMonth').waitFor();assert.equal(await page.locator('#calendarWeek').getAttribute('aria-pressed'),'true');assert(await page.locator('#calendarDayDetails').isHidden());assert.equal(await page.locator('#nav button').count(),4);assert(await noOverflow(page));
 // KST Jan 1 is still Dec 31 UTC. The calendar must select Jan 1, not local UTC.
 await selectDay(page,today);let text=await detailText(page);
 expectText(text,/과학학원 fixture/);expectText(text,/수학학원 fixture/);expectText(text,/보강/);expectText(text,/원래 2026-12-31/);expectText(text,/확정/);assert.equal(await page.locator('.cal-plan-row').count(),2);assert.equal(await page.locator('.cal-other-row').count(),2);expectText(text,/수학 ORBIT fixture/);expectText(text,/35분/);
 expectText(text,/25분/);expectText(text,/26쪽/);expectText(text,/VOCA/);expectText(text,/10\/10/);
 assert(!text.includes('100분')&&!text.includes('200분')&&!text.includes('300분'));
 assert(await noOverflow(page));console.log('KST Jan1 shows moved + planned academy; actual MASTER 25 min/ORBIT 35 manual, reading/VOCA/parent results separate; no reward or plan inflation');
 await page.locator('#calendarWeek').click();await page.locator('button[data-calendar-day="'+previous+'"]').waitFor();
 await selectDay(page,previous);text=await detailText(page);expectText(text,/10분/);assert(!text.includes('25분'));
 await selectDay(page,next);text=await detailText(page);expectText(text,/영어학원 fixture/);expectText(text,/휴강/);assert(await noOverflow(page));console.log('week spans Dec-Jan, MASTER active time splits across KST midnight, canceled academy remains visible');
 await page.locator('#calendarMonth').click();await page.locator('#calendarPrev').click();await page.locator('button[data-calendar-day="'+previous+'"]').waitFor();await selectDay(page,previous);expectText(await detailText(page),/10분/);
 await page.locator('#calendarToday').click();await page.locator('button[data-calendar-day="'+today+'"]').waitFor();await selectDay(page,today);
 // Go from the chosen date to actual existing schedule editor. Only this
 // synthetic account schedule is modified, via the genuine RPC.
 await page.locator('#calendarSchedule').click();await page.locator('#ruleForm').waitFor();assert.equal(await page.locator('#month').inputValue(),'2027-01');
 const formFits=async selector=>page.locator(selector).evaluate(e=>{const b=e.getBoundingClientRect();return [...e.querySelectorAll('input,button,select')].filter(x=>x.type!=='hidden').every(x=>{const r=x.getBoundingClientRect();return r.width>0&&r.left>=b.left-1&&r.right<=b.right+1})});
 for(const width of [360,390,1440]){
  await page.setViewportSize({width,height:900});assert(await noOverflow(page));assert(await formFits('#ruleForm'));if(process.env.ORBIT_CALENDAR_SCREENSHOT_DIR){await page.locator('#ruleForm').screenshot({path:process.env.ORBIT_CALENDAR_SCREENSHOT_DIR+'/schedule-'+width+'.png'});}
  await page.locator('#month').fill('2027-02');assert.equal(await page.locator('#month').inputValue(),'2027-02');
  await page.locator('#month').fill('2027-01');assert.equal(await page.locator('#month').inputValue(),'2027-01');
  await page.locator('[data-move="math:2027-01-01"]').click();const mf=page.locator('#moveForm');
  await mf.locator('[name=date]').fill('2027-01-03');await mf.locator('[name=start]').fill('18:20');await mf.locator('[name=end]').fill('19:10');
  assert.equal(await mf.locator('[name=date]').inputValue(),'2027-01-03');assert.equal(await mf.locator('[name=start]').inputValue(),'18:20');assert.equal(await mf.locator('[name=end]').inputValue(),'19:10');assert(await formFits('#moveForm'));assert(await noOverflow(page));
  await page.locator('#month').fill('2027-02');await page.locator('#month').fill('2027-01');
 }
 console.log('360px, 390px and 1440px academy form controls fit and native month/date/time fields editable');
 await page.setViewportSize({width:360,height:800});
 const f=page.locator('#ruleForm');await f.locator('[name=subject]').fill('사회');await f.locator('[name=title]').fill('새 학원 fixture');await f.locator('[name=weekday][value="5"]').check();await f.locator('[name=start]').fill('20:10');await f.locator('[name=end]').fill('20:40');assert(await f.locator('[name=weekday][value="5"]').isChecked());assert.equal(await f.locator('[name=start]').inputValue(),'20:10');assert.equal(await f.locator('[name=end]').inputValue(),'20:40');await f.getByRole('button',{name:'추가',exact:true}).click();
 await waitFor(async()=> (await scheduleGet(A)).rules.some(r=>r.title==='새 학원 fixture'),'schedule persisted');
 await page.locator('#nav [data-view=calendar]').click();await page.locator('button[data-calendar-day="'+today+'"]').waitFor();await selectDay(page,today);expectText(await detailText(page),/새 학원 fixture/);
 assert(await noOverflow(page));console.log('calendar -> existing schedule editor, rule input, persisted real PGlite schedule, calendar redisplays');
 // Source outage must be called out, not displayed as successful zero.
 failures.add('master_sync');failures.add('study_sessions');
 await page.reload();await page.locator('#calendarSourceErrors').waitFor();let issue=await page.locator('#calendarSourceErrors').innerText();expectText(issue,/MASTER/);expectText(issue,/ORBIT/);await selectDay(page,today);text=await detailText(page);
 assert(!text.includes('25분')&&!text.includes('35분'));expectText(text,/과학학원 fixture/);expectText(text,/26쪽/);assert(await noOverflow(page));
 failures.clear();console.log('partial source outage identifies unknown sources; successful sources remain visible');
 // Independent browser process keeps single-process Lambda Chrome isolated.
 await browser.close();browserB=await launch();const b=await contextFor(B,browserB);await b.page.goto(base+'/hub-preview/#calendar');await b.page.locator('button[data-calendar-day="'+today+'"]').waitFor();await selectDay(b.page,today);text=await detailText(b.page);expectText(text,/B 비공개 학원/);expectText(text,/B 비공개 공부/);assert(!text.includes('학원 fixture')&&!text.includes('독서 fixture'));assert(await noOverflow(b.page));
 const allCalendarReads=calls.filter(c=>['/rest/v1/study_sessions','/rest/v1/bookleader_logs','/rest/v1/voca_battles'].includes(c.path)&&c.query.includes('user_id'));
 assert(allCalendarReads.length>=6);assert(allCalendarReads.every(c=>new URLSearchParams(c.query).get('user_id')==='eq.'+c.owner));
 assert.equal(readWrites.length,0,readWrites.join(';'));assert.equal(external.length,0,external.join(';'));assert.equal(errors.length,0,errors.join(';'));
 assert.equal(calls.filter(c=>c.path==='/rest/v1/rpc/orbit_schedule_save').length,1);
 console.log('PASS: 360px calendar root/weekly/monthly/day/schedule input, KST rollover, source failure, own-account data only, no non-schedule mutation or external requests');
}finally{if(browserB)await browserB.close().catch(()=>{});await browser.close().catch(()=>{});srv.close();await queue;await db.close()}
