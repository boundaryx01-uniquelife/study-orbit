// Focused, isolated frontend contract check. No actual account or DB writes.
import assert from 'node:assert/strict';
import {chromium} from 'playwright-core';
import {createServer} from 'node:http';
import {readFile,stat} from 'node:fs/promises';
import {resolve,join,extname} from 'node:path';
const root=resolve('public'), fake='https://reward-ui-test.invalid', owner='test-owner';
const mime={'.js':'text/javascript','.html':'text/html','.css':'text/css','.webp':'image/webp','.png':'image/png','.svg':'image/svg+xml','.json':'application/json'};
const server=createServer(async(req,res)=>{
 try{
  const url=new URL(req.url,'http://localhost');
  if(url.pathname==='/api/config'){res.setHeader('Content-Type','application/json');res.end(JSON.stringify({supabaseUrl:fake,supabaseAnonKey:'test-anon'}));return;}
  let file=resolve(join(root,decodeURIComponent(url.pathname)));assert(file.startsWith(root+'/')||file===root);
  if((await stat(file)).isDirectory())file=join(file,'index.html');
  res.setHeader('Content-Type',mime[extname(file)]||'application/octet-stream');res.end(await readFile(file));
 }catch{res.statusCode=404;res.end('missing')}
});
await new Promise(r=>server.listen(0,'127.0.0.1',r));
const base='http://127.0.0.1:'+server.address().port;
const browser=await chromium.launch({headless:true,executablePath:process.env.CHROMIUM||'/tmp/chromium',args:['--no-sandbox','--disable-gpu','--single-process']});
const errors=[],writeCalls=[];
try{
 const ctx=await browser.newContext({viewport:{width:360,height:800},locale:'ko-KR',timezoneId:'Asia/Seoul',reducedMotion:'reduce',serviceWorkers:'block'});
 await ctx.addInitScript(({owner})=>localStorage.setItem('study-orbit-session-v068',JSON.stringify({access_token:'test-token',expires_at:Math.floor(Date.now()/1000)+3600,user:{id:owner}})),{owner});
 const scope=['10통과1-01-01'];
 const hist=[
  {id:'pending',date:'2026-12-01',score:10,scope,timeGranted:true,minutesGranted:10,rewardPending:true,couponGranted:false},
  {id:'legacy',date:'2026-11-30',score:10,scope,timeGranted:false,minutesGranted:0,rewardPending:false,couponGranted:true},
  {id:'assigned',date:'2026-11-29',score:10,scope,timeGranted:true,minutesGranted:10,rewardPending:false,couponGranted:false}
 ];
 let assignedSinceStatus=false;
 const characters=[{id:'learner',name:'학습자',avatar_key:'cat',color:'#123456',hidden:false},{id:'parent',name:'아빠',avatar_key:'owl',color:'#456789',hidden:false}];
 const battles=[{id:'b',player_a:'learner',player_b:'parent',score_a:9,score_b:7,total:10,winner:'learner',played_on:'2026-11-30',created_at:'2026-12-01T00:00:00Z',deck_title:'fixture'}];
 const tickets=[{id:'master',master_attempt_id:'assigned',battle_id:null,character_id:'learner',minutes:10,created_at:'2026-11-30T15:00:00Z'},{id:'voca',master_attempt_id:null,battle_id:'b',character_id:'learner',minutes:10,created_at:'2026-12-01T00:00:00Z'}];
 const uses=[{id:'spent',character_id:'learner',minutes:3,used_on:'2026-12-01',created_at:'2026-12-01T02:00:00Z'},{id:'canceled',character_id:'learner',minutes:2,used_on:'2026-12-01',created_at:'2026-12-01T03:00:00Z',canceled_at:'2026-12-01T04:00:00Z'}];
 await ctx.route(fake+'/**',async route=>{
  const req=route.request(),url=new URL(req.url()),path=url.pathname,method=req.method(),name=path.split('/').at(-1);
  const reply=(status,data)=>route.fulfill({status,headers:{'access-control-allow-origin':'*','access-control-allow-methods':'GET,POST,OPTIONS','access-control-allow-headers':'authorization,apikey,content-type','content-type':'application/json'},body:JSON.stringify(data)});
  if(method==='OPTIONS')return reply(200,{});
  if(path==='/auth/v1/user')return reply(200,{id:owner});
  if(name==='master_teaching_status')return reply(200,{open:null,history:hist,coupons:[{id:'old',status:'issued'}]});
  if(name==='orbit_reward_status')return reply(200,{recipient_id:'learner',transactions:[]});
  if(name==='master_sync')return reply(200,{state:{attempts:[]}});
  if(name==='master_teaching_result'){
   const h=hist.find(x=>x.id===req.postDataJSON().p_id);
   return reply(200,{id:h.id,scope,status:'complete',result:{...h,rewardPending:h.id==='pending'&&assignedSinceStatus?false:h.rewardPending,details:[]}});
  }
  if(method!=='GET'){writeCalls.push(path);return reply(400,{message:'Unexpected write'});}
  const rows={voca_characters:characters,voca_decks:[],voca_battles:battles,voca_tickets:tickets,voca_ticket_uses:uses};
  return reply(200,rows[name]||[]);
 });
 const page=await ctx.newPage();page.on('pageerror',e=>errors.push(e.message));
 await page.goto(base+'/master/teach.html?scope='+encodeURIComponent(scope[0]));
 await page.getByText('아빠가 10/10이면 학습자 자율시간 +10분!').waitFor();
 assert((await page.locator('#teachingApp').innerText()).includes('기존 쿠폰 1장'));
 assert((await page.locator('#teachingApp').innerText()).includes('10분 적립 대기'));
 assert(await page.locator('a[href="/hub-preview/#reward"]').count());
 await page.locator('[data-result="pending"]').click();
 await page.getByText('🎉 만점 · 자율시간 +10분 적립 대기.',{exact:false}).waitFor();
 assert.equal(await page.getByText('받을 학습자 지정 ↗',{exact:true}).getAttribute('href'),'/hub-preview/#reward');
 assignedSinceStatus=true; // cached history still pending: fresh result must win.
 await page.locator('#home').click();
 await page.locator('[data-result="pending"]').click();
 await page.getByText('🎉 만점 · 학습자에게 자율시간 +10분 적립!',{exact:true}).waitFor();
 await page.locator('#home').click();
 await page.locator('[data-result="legacy"]').click();
 await page.getByText('이전 방식의 쿠폰 1장 지급 기록',{exact:false}).waitFor();
 assert(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth));
 console.log('PASS MASTER pending, assigned, legacy coupon display; central reward link');
 await page.goto(base+'/voca/#tickets');
 await page.getByText('통합 시간 주머니',{exact:true}).waitFor();
 if(await page.locator('.intro').count())await page.locator('.intro').waitFor({state:'detached'});
 assert((await page.locator('.pouch-list').innerText()).includes('17분'));
 assert((await page.locator('#pouchLog').innerText()).includes('MASTER · 아빠 만점 · 2026-12-01'));
 assert((await page.locator('#pouchLog').innerText()).includes('VOCA · 대결 승리 · 2026-11-30'));
 assert((await page.locator('#pouchLog').innerText()).includes('취소됨'));
 assert.equal(await page.locator('#useForm,[data-use],[data-cancel]').count(),0);
 assert.equal(await page.getByText('통합 보상함 · 시간 사용 ↗',{exact:true}).getAttribute('href'),'/hub-preview/#reward');
 assert(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth));
 await page.locator('a[href="#dashboard"]').click();
 await page.getByText('남은 통합 자유시간',{exact:true}).waitFor();
 assert((await page.locator('#view').innerText()).includes('17분'));
 assert.equal(writeCalls.length,0);assert.equal(errors.length,0,errors.join(';'));
 console.log('PASS VOCA shared balance, MASTER/Voca source dates, read-only log and centralized spending link');
}finally{await browser.close();server.close();}
