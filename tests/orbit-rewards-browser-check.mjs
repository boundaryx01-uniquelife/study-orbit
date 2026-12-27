// Local 360 px browser -> authenticated RPC -> isolated PGlite database.
// No actual user, production DB, remote network, or live reward is touched.
// Run explicitly: npm run build && CHROMIUM=/path/to/chromium node tests/orbit-rewards-browser-check.mjs
import assert from 'node:assert/strict';
import {chromium} from 'playwright-core';
import {PGlite} from '@electric-sql/pglite';
import {readFile,stat} from 'node:fs/promises';
import {createServer} from 'node:http';
import {join,resolve,extname} from 'node:path';
import {randomUUID} from 'node:crypto';

const A='10000000-0000-4000-8000-000000000001',B='10000000-0000-4000-8000-000000000002';
const child='20000000-0000-4000-8000-000000000001',father='20000000-0000-4000-8000-000000000002';
const sibling='20000000-0000-4000-8000-000000000003',opponent='20000000-0000-4000-8000-000000000004';
const deckA='30000000-0000-4000-8000-000000000001',deckB='30000000-0000-4000-8000-000000000002';
const standard='10통과1-01-01',day=new Date(Date.now()+9*3600e3).toISOString().slice(0,10);
const fake='https://orbit-reward-test.invalid', db=new PGlite();
const q=async(sql,args=[])=>(await db.query(sql,args)).rows;
await db.exec(`create schema auth;create role anon;create role authenticated;
 create table auth.users(id uuid primary key);
 create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('app.user_id',true),'')::uuid$$;
 grant usage on schema public,auth to anon,authenticated;
 alter default privileges in schema public grant all on tables to anon,authenticated;
 insert into auth.users values ('${A}'),('${B}');`);
for(const name of ['20261129_voca_battle.sql','20261129_voca_decks.sql','20261129_voca_time_pouch.sql','20261201_bookleader.sql','20261227_orbit_master_integration.sql','20261228000000_master_parent_basic.sql']){
 await db.exec(await readFile(new URL('../supabase/migrations/'+name,import.meta.url),'utf8'));
}
await db.exec(`insert into public.voca_characters(id,user_id,name,avatar_key,color) values
 ('${child}','${A}','학습자 A','rocket','#123abc'),('${father}','${A}','부모 A','cat','#aa00cc'),
 ('${sibling}','${B}','학습자 B','fox','#123abc'),('${opponent}','${B}','부모 B','owl','#aa00cc');
 insert into public.voca_decks(id,user_id,title,total_units) values ('${deckA}','${A}','fixture A deck',10),('${deckB}','${B}','fixture B deck',10);
 insert into public.bookleader_coupons(user_id,id,label,status,issued_at) values
 ('${A}','legacy-A','독서 보상 fixture','issued',now()-interval '2 days'),
 ('${B}','legacy-B','B 비공개 fixture','issued',now()-interval '2 days');
 insert into public.bookleader_coupons(user_id,id,prize_id,label,status,issued_at,issuer)
 values('${A}','master-teach:2020-01-01','master_teaching','MASTER · 가르치기 만점','issued','2020-01-01T00:00:00Z','master_teaching');`);
let queue=Promise.resolve();
function as(owner,fn){const job=queue.then(async()=>{await db.exec(`reset role;set role authenticated;set app.user_id='${owner}'`);return fn()});queue=job.catch(()=>{});return job}
const argTypes={master_sync:['jsonb','jsonb'],master_teaching_status:[],master_teaching_start:['text[]'],master_teaching_submit:['uuid','jsonb'],master_teaching_result:['uuid'],orbit_reward_status:[],orbit_reward_set_recipient:['uuid'],use_voca_ticket:['uuid','uuid','integer','text','date'],cancel_voca_ticket_use:['uuid'],record_voca_battle:['uuid','uuid','integer','integer','text','integer','uuid','uuid','integer','integer','date']};
const argKeys={master_sync:['p_state','p_events'],master_teaching_start:['p_scope'],master_teaching_submit:['p_id','p_answers'],master_teaching_result:['p_id'],orbit_reward_set_recipient:['p_character_id'],use_voca_ticket:['p_request_id','p_character_id','p_minutes','p_memo','p_used_on'],cancel_voca_ticket_use:['p_use_id'],record_voca_battle:['p_request_id','p_deck_id','p_unit_from','p_unit_to','p_direction','p_total','p_player_a','p_player_b','p_score_a','p_score_b','p_played_on']};
function call(owner,name,body={}){
 const types=argTypes[name],vals=(argKeys[name]||[]).map((k,i)=>types[i]==='jsonb'?JSON.stringify(body[k]):body[k]);
 return as(owner,async()=>(await q('select public.'+name+'('+types.map((t,i)=>'$'+(i+1)+'::'+t).join(',')+') as v',vals))[0].v)
}
const battle=(owner,a,b)=>call(owner,'record_voca_battle',{p_request_id:randomUUID(),p_deck_id:owner===A?deckA:deckB,p_unit_from:1,p_unit_to:1,p_direction:'mixed',p_total:10,p_player_a:a,p_player_b:b,p_score_a:9,p_score_b:6,p_played_on:day});
await battle(A,child,father);await battle(B,sibling,opponent);
const existingUse=async minutes=>call(A,'use_voca_ticket',{p_request_id:randomUUID(),p_character_id:child,p_minutes:minutes,p_memo:'기존 사용 fixture',p_used_on:day});
await existingUse(4);
const canceledUse=await existingUse(2);
await call(A,'cancel_voca_ticket_use',{p_use_id:canceledUse});
await db.exec('reset role');
await db.exec(await readFile(new URL('../supabase/migrations/20261229000000_orbit_unified_rewards.sql',import.meta.url),'utf8'));
const parentBank=Array.from({length:20},(_,i)=>{const id='PARENT-EASY-fixture-'+i;return {item_id:id,version:1,standard,family:id,category:i<12?'concept':i<18?'application':'reasoning',prompt:'Synthetic test '+i,options:['wrong','right-'+id,'other','another'],answer:1,explanation:'fixture only'}});
await db.query('insert into orbit_private.teaching_bank select * from jsonb_to_recordset($1::jsonb) as x(item_id text,version int,standard text,family text,category text,prompt text,options jsonb,answer int,explanation text)',[JSON.stringify(parentBank)]);
const staticDir=resolve('dist'),mime={'.html':'text/html','.js':'text/javascript','.css':'text/css','.webp':'image/webp','.png':'image/png','.svg':'image/svg+xml','.json':'application/json','.webmanifest':'application/manifest+json'};
const srv=createServer(async(req,res)=>{try{const u=new URL(req.url,'http://localhost');if(u.pathname==='/api/config'){res.setHeader('Content-Type','application/json');res.end(JSON.stringify({supabaseUrl:fake,supabaseAnonKey:'reward-test-key'}));return}
 let file=resolve(join(staticDir,decodeURIComponent(u.pathname)));if(!file.startsWith(staticDir+'/')&&file!==staticDir)throw Error('path');if((await stat(file)).isDirectory())file=join(file,'index.html');res.setHeader('Content-Type',mime[extname(file)]||'application/octet-stream');res.end(await readFile(file))
}catch{res.statusCode=404;res.end('missing')}});
await new Promise(r=>srv.listen(0,'127.0.0.1',r));const base='http://127.0.0.1:'+srv.address().port;
const launch=()=>chromium.launch({executablePath:process.env.CHROMIUM||'/tmp/chromium',headless:true,args:['--no-sandbox','--disable-gpu','--single-process']});
const browser=await launch();let browserB;
const headers={'access-control-allow-origin':'*','access-control-allow-methods':'GET,POST,OPTIONS','access-control-allow-headers':'authorization,apikey,content-type,prefer','content-type':'application/json'};
let lostOnce=false,loseNextUse=false,errors=[],external=[],calls=[];
const allowed=new Set(['voca_decks','voca_characters','voca_battles','voca_tickets','voca_ticket_uses','bookleader_coupons','bookleader_logs']);
async function contextFor(owner,instance=browser){
 const ctx=await instance.newContext({viewport:{width:360,height:800},locale:'ko-KR',timezoneId:'Asia/Seoul',serviceWorkers:'block'});
 await ctx.addInitScript(({owner,A,B})=>localStorage.setItem('study-orbit-session-v068',JSON.stringify({access_token:owner===A?'reward-A':'reward-B',refresh_token:'reward-refresh',expires_at:Math.floor(Date.now()/1000)+3600,user:{id:owner}})),{owner,A,B});
 await ctx.route('**/*',async route=>{
  const req=route.request(),url=new URL(req.url());if(url.origin===base||!['http:','https:'].includes(url.protocol))return route.continue();
  if(url.origin!==fake){external.push(req.url());return route.abort()}
  const send=(status,data)=>route.fulfill({status,headers,body:JSON.stringify(data)});
  if(req.method()==='OPTIONS')return send(200,{});
  const bearer=req.headers()['authorization'],actual=bearer==='Bearer reward-A'?A:bearer==='Bearer reward-B'?B:null;
  if(!actual)return send(401,{message:'not signed in'});
  if(actual!==owner){errors.push('cross-context owner token '+url.pathname);return send(401,{message:'wrong fixture owner'})}
  const path=url.pathname;calls.push({owner:actual,path,body:req.method()==='POST'?req.postDataJSON():undefined});
  if(path==='/auth/v1/user')return send(200,{id:actual,user_metadata:{}});
  try{
   if(path.startsWith('/rest/v1/rpc/')){const name=path.split('/').at(-1);if(!(name in argTypes))return send(404,{message:'unknown RPC '+name});
    const body=req.postDataJSON()||{},result=await call(actual,name,body);
    // Simulate committed mutation with lost response; a retry must reuse its ID.
    if(loseNextUse&&name==='use_voca_ticket'){loseNextUse=false;lostOnce=true;return route.abort('connectionreset')}
    return send(200,result)
   }
   if(path==='/rest/v1/profiles')return send(200,[{id:actual,display_name:'Browser fixture',grade:'고1',target_school_type:'학습 기록'}]);
   const table=path.split('/').at(-1);if(req.method()==='GET'&&allowed.has(table))return send(200,await as(actual,()=>q('select * from public.'+table)));
   return send(200,[])
  }catch(e){return send(400,{message:e.message})}
 });
 const pg=await ctx.newPage();pg.on('pageerror',e=>errors.push(e.message));pg.on('dialog',d=>d.accept());return {ctx,pg}
}
const waitFor=async(ready,msg)=>{for(let i=0;i<100;i++){if(await ready())return;await new Promise(r=>setTimeout(r,100))}throw Error('timeout: '+msg)};
const wallet=()=>call(A,'orbit_reward_status');
const balance=(w,id=child)=>w.characters.find(c=>c.id===id).balance;
const waitBalance=async(pg,n)=>waitFor(async()=>await pg.locator('.reward-character').filter({hasText:'학습자 A'}).locator('.reward-balance').textContent().catch(()=>null)===n+'분','displayed balance '+n);
const noOverflow=async pg=>{await pg.evaluate(async()=>{await document.fonts.ready});await pg.waitForTimeout(100);const info=await pg.evaluate(()=>({width:window.innerWidth,scrollWidth:document.documentElement.scrollWidth,overflow:[...document.querySelectorAll('*')].map(e=>({tag:e.tagName,class:e.className?.baseVal??e.className,id:e.id,text:e.innerText?.slice(0,100),right:Math.round(e.getBoundingClientRect().right),width:Math.round(e.getBoundingClientRect().width)})).filter(x=>x.right>window.innerWidth+1).slice(0,20)}));if(info.scrollWidth>info.width){console.error('mobile overflow',JSON.stringify(info));await pg.screenshot({path:'/tmp/orbit-reward-overflow.png',fullPage:true});return false}return true};
try{
 assert.equal(balance(await wallet()),6);assert.equal((await wallet()).pending_minutes,0);
 const {ctx,pg}=await contextFor(A);
 await pg.goto(base+'/');await pg.locator('a[href="/hub-preview/#reward"]').first().waitFor({timeout:15000});await waitFor(async()=>((await pg.locator('#rewardHubSummary').innerText()).includes('학습자 미지정')&&(await pg.locator('#rewardHubSummary').innerText()).includes('보유 쿠폰 2장')),'main wallet summary');await pg.locator('a[href="/hub-preview/#reward"]').first().click();
 await pg.getByRole('heading',{name:'통합 보상함'}).waitFor();
 await waitBalance(pg,6);assert(await noOverflow(pg));
 assert.equal(await pg.locator('.reward-coupon').count(),2);assert(await pg.locator('.reward-coupon').filter({hasText:'MASTER 기존 쿠폰'}).isVisible());assert(await pg.locator('.reward-coupon').filter({hasText:'독서 보상 fixture'}).isVisible());
 assert((await pg.locator('.reward-tx').filter({hasText:'취소됨'}).count())===1);
 console.log('root link and preexisting VOCA balance 6분, canceled history/legacy coupons preserved');
 // Perform true parent evaluation in isolated browser. No server key is sent.
 await pg.goto(base+'/master/teach.html?scope='+encodeURIComponent(standard));await pg.locator('#startExam').waitFor();await pg.locator('#startExam').click();await pg.locator('[data-option]').first().waitFor();
 const open=(await call(A,'master_teaching_status')).open;assert.equal(open.questions.length,10);assert.equal(open.questions.filter(x=>x.category==='concept').length,6);assert.equal(open.questions.filter(x=>x.category==='application').length,3);assert(open.questions.every(x=>!('answer' in x)));
 for(const question of open.questions){const selected=question.options.indexOf('right-'+question.id);assert(selected>=0);await pg.locator('[data-option="'+selected+'"]').click();await pg.locator('#next').click()}
 await pg.getByRole('heading',{name:'10/10'}).waitFor();assert((await pg.locator('.hero').innerText()).includes('10분 적립 대기'));
 assert.equal((await wallet()).pending_minutes,10);assert.equal(balance(await wallet()),6);
 await pg.locator('a[href="/hub-preview/#reward"]').first().click();await pg.locator('.reward-pending').getByText('10분 적립 대기',{exact:true}).waitFor();
 assert.equal(await pg.locator('#rewardRecipient').inputValue(),'');assert.equal(await pg.locator('.reward-coupon').count(),2);
 assert((await pg.locator('#rewardRecipient').locator('option').allTextContents()).every(s=>!s.includes('학습자 B')));
 assert(await noOverflow(pg));console.log('perfect MASTER assessment +10 pending, no coupon generated, explicit recipient required');
 // User explicitly assigns the pending reward.
 await pg.locator('#rewardRecipient').selectOption(child);await pg.locator('#recipientForm button[type=submit]').click();
 await waitBalance(pg,16);assert.equal((await wallet()).recipient_id,child);assert.equal((await wallet()).pending_minutes,0);
 assert.equal(await pg.locator('.reward-pending').count(),0);assert(await pg.locator('.reward-tx').filter({hasText:'MASTER'}).filter({hasText:'학습자 A'}).isVisible());
 await pg.locator('#rewardUseChar').selectOption(child);assert(await pg.locator('[data-reward-quick="30"]').isDisabled());assert(await pg.locator('[data-reward-quick="10"]').isEnabled());
 await pg.locator('[data-reward-quick="10"]').click();assert.equal(await pg.locator('#rewardMinutes').inputValue(),'10');await pg.locator('#rewardMemo').fill('브라우저 사용 확인');await pg.locator('#rewardUseBtn').click();await waitBalance(pg,6);assert.equal(balance(await wallet()),6);
 const used=(await wallet()).transactions.find(t=>t.kind==='use'&&t.memo==='브라우저 사용 확인');assert(used&&!used.canceled_at);
 await pg.locator('[data-reward-cancel="'+used.id+'"]').click();await waitBalance(pg,16);assert.equal(balance(await wallet()),16);assert((await wallet()).transactions.find(t=>t.id===used.id).canceled_at);
 assert(await pg.locator('.reward-tx').filter({hasText:'브라우저 사용 확인'}).getByText('취소됨').isVisible());
 assert.equal(await pg.locator('.reward-coupon').count(),2);
 console.log('assigned 16분 -> 10분 spend -> 6분 -> cancel -> 16분; retained legacy coupons');
 // Lost response retry is exactly one charge and same request ID.
 loseNextUse=true;await pg.locator('#rewardUseChar').selectOption(child);await pg.locator('[data-reward-quick="5"]').click();await pg.locator('#rewardMemo').fill('응답 유실 fixture');await pg.locator('#rewardUseBtn').click();
 await pg.locator('#rewardRetry').waitFor();assert(lostOnce);assert.equal(balance(await wallet()),11);
 await pg.reload();await pg.locator('#rewardRetry').waitFor();await pg.locator('#rewardRetry').click();await waitBalance(pg,11);await pg.locator('#rewardRetry').waitFor({state:'detached'});
 const retries=calls.filter(c=>c.body?.p_memo==='응답 유실 fixture');assert.equal(retries.length,2);assert.deepEqual(retries[0].body,retries[1].body);assert.equal((await wallet()).transactions.filter(t=>t.memo==='응답 유실 fixture').length,1);
 // Recipient change never moves existing balance to the other character.
 await pg.locator('#rewardRecipient').selectOption(father);await pg.locator('#recipientForm button[type=submit]').click();await waitFor(async()=> (await wallet()).recipient_id===father,'recipient changed');
 await pg.locator('.reward-character').filter({hasText:'부모 A'}).getByText('MASTER 수령').waitFor();assert.equal(balance(await wallet()),11);assert.equal(balance(await wallet(),father),0);
 assert(await noOverflow(pg));
 console.log('lost response replays same request exactly once; recipient change does not transfer earned minutes');
 // Verify Voca reads the same underlying ticket ledger; no separate spend control.
 await pg.goto(base+'/voca/#tickets');await pg.getByText('통합 시간 주머니',{exact:true}).waitFor({timeout:20000});
 assert((await pg.locator('#view').innerText()).includes('11분'));await pg.locator('a[href="/hub-preview/#reward"]').first().click();await waitBalance(pg,11);
 assert(await noOverflow(pg));console.log('Voca balance uses same ledger and routes to shared hub');
 await pg.goto(base+'/');await pg.locator('#rewardHubSummary').waitFor();await waitFor(async()=>((await pg.locator('#rewardHubSummary').innerText()).includes('학습자 자율시간 0분')&&(await pg.locator('#rewardHubSummary').innerText()).includes('보유 쿠폰 2장')),'updated main summary');
 // Lambda headless Chromium single-process may share ephemeral networking
 // across contexts; use a completely new browser process for account B.
 await browser.close();browserB=await launch();
 const b=await contextFor(B,browserB);await b.pg.goto(base+'/hub-preview/#reward');await b.pg.getByRole('heading',{name:'통합 보상함'}).waitFor();await b.pg.locator('.reward-character').filter({hasText:'학습자 B'}).waitFor();
 assert((await b.pg.locator('.reward-character').filter({hasText:'학습자 B'}).locator('.reward-balance').innerText())==='10분');
 assert.equal(await b.pg.locator('.reward-character').filter({hasText:'학습자 A'}).count(),0);
 assert.equal(await b.pg.locator('.reward-coupon').count(),1);
 assert((await b.pg.locator('.reward-coupon').innerText()).includes('B 비공개 fixture'));assert(await noOverflow(b.pg));await b.ctx.close();
 assert.equal(external.length,0,external.join('\n'));assert.equal(errors.length,0,errors.join('\n'));
 console.log('PASS: 360px root -> hub + isolated actual RPC, existing VOCA and legacy coupons, MASTER credit, explicit assignment, spend/cancel/retry, account isolation; zero external requests');
}finally{if(browserB)await browserB.close().catch(()=>{});await browser.close().catch(()=>{});srv.close();await queue;await db.close()}
