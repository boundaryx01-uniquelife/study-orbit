// Synthetic browser and in-memory account fixture; no live account or writes.
import assert from 'node:assert/strict';
import {chromium} from 'playwright-core';
import {createServer} from 'node:http';
import {readFile,stat} from 'node:fs/promises';
import {resolve,join,extname} from 'node:path';
const root=resolve('public'),fake='https://voca-reliability.invalid';
const mime={'.js':'text/javascript','.html':'text/html','.css':'text/css','.webp':'image/webp','.png':'image/png','.svg':'image/svg+xml'};
const server=createServer(async(req,res)=>{try{const u=new URL(req.url,'http://localhost');if(u.pathname==='/api/config'){res.setHeader('Content-Type','application/json');return res.end(JSON.stringify({supabaseUrl:fake,supabaseAnonKey:'test-anon'}))}
 let file=resolve(join(root,decodeURIComponent(u.pathname)));assert(file.startsWith(root+'/')||file===root);if((await stat(file)).isDirectory())file=join(file,'index.html');res.setHeader('Content-Type',mime[extname(file)]||'application/octet-stream');res.end(await readFile(file));}catch{res.statusCode=404;res.end('missing')}});
await new Promise(r=>server.listen(0,'127.0.0.1',r));const base='http://127.0.0.1:'+server.address().port;
const browser=await chromium.launch({headless:true,executablePath:process.env.CHROMIUM||'/tmp/chromium',args:['--no-sandbox','--disable-gpu','--single-process']});
const owner='fixture-a',other='fixture-b',session=id=>({access_token:'token-'+id,refresh_token:'refresh-'+id,expires_at:4102444800,user:{id}}),key='study-orbit-session-v068';
const deck='11111111-1111-4111-8111-111111111111',photoDeck='11111111-1111-4111-8111-111111111112',examId='22222222-2222-4222-8222-222222222222';
const decks=[{id:deck,title:'일반 단어장',total_units:10,archived:false,created_at:'2026-12-01'},{id:photoDeck,title:'사진으로 만든 시험',publisher:'ORBIT 사진 대결 자동 단어장',total_units:500,archived:false,created_at:'2026-12-02'}];
const characters=[{id:'student',name:'시험용학습자',avatar_key:'cat',color:'#123456'},{id:'parent',name:'시험용보호자',avatar_key:'owl',color:'#345678'}];
const entries=[{id:'w1',deck:photoDeck,day:314,en:'word',ko:'단어',version:1}],exams=[{id:examId,deck:photoDeck,title:'사진으로 만든 시험',from:314,to:314,kind:'en_ko',createdAt:'2026-12-27T12:00:00Z',qs:[{wordId:'w1',wordIds:['w1'],prompt:'word',answer:'단어',version:1}]}];
const battles=[],tickets=[],writes=[],errors=[];let failReload=false,failMode='reload',failOnce=true;
try{
 const ctx=await browser.newContext({viewport:{width:320,height:700},locale:'ko-KR',timezoneId:'Asia/Seoul',reducedMotion:'reduce',serviceWorkers:'block'});
 await ctx.addInitScript(({key,session})=>{if(!localStorage.getItem(key))localStorage.setItem(key,JSON.stringify(session))},{key,session:session(owner)});
 await ctx.route(fake+'/**',async route=>{
  const req=route.request(),u=new URL(req.url()),name=u.pathname.split('/').at(-1);
  const reply=(status,data)=>route.fulfill({status,headers:{'access-control-allow-origin':'*','access-control-allow-methods':'GET,POST,PATCH,OPTIONS','access-control-allow-headers':'authorization,apikey,content-type','content-type':'application/json'},body:JSON.stringify(data)});
  if(req.method()==='OPTIONS')return reply(200,{});
  const account=req.headers().authorization?.endsWith('token-'+other)?other:owner;
  if(u.pathname==='/auth/v1/user')return reply(200,{id:account});
  if(account===other)return reply(200,[]);
  if(name==='orbit_reward_status')return reply(200,{recipient_id:'student',transactions:[]});
  if(name==='voca_photo_bank')return reply(200,req.postDataJSON().p_deck===photoDeck?{entries,exams}:{entries:[],exams:[]});
  if(name==='record_voca_battle'){
   const p=req.postDataJSON();writes.push(p);let b=battles.find(x=>x.request_id===p.p_request_id);
   if(!b){b={id:'b'+(battles.length+1),request_id:p.p_request_id,deck_id:p.p_deck_id,deck_title:decks.find(d=>d.id===p.p_deck_id)?.title,unit_from:p.p_unit_from,unit_to:p.p_unit_to,total:p.p_total,player_a:p.p_player_a,player_b:p.p_player_b,score_a:p.p_score_a,score_b:p.p_score_b,winner:p.p_score_a===p.p_score_b?null:p.p_score_a>p.p_score_b?p.p_player_a:p.p_player_b,played_on:'2026-12-28',created_at:'2026-12-28T01:00:00Z'};battles.unshift(b);if(b.winner)tickets.push({id:'t'+b.id,battle_id:b.id,character_id:b.winner,minutes:10,created_at:b.created_at})}
   if(failOnce){failOnce=false;if(failMode==='reload')failReload=true;else if(failMode==='ack')return route.abort('failed');}
   return reply(200,b.id);
  }
  if(name==='voca_battles'&&failReload){failReload=false;return reply(503,{message:'fixture reload failed'})}
  if(req.method()!=='GET')return reply(400,{message:'unexpected write'});
  const rows=({voca_decks:decks,voca_characters:characters,voca_battles:battles,voca_tickets:tickets,voca_ticket_uses:[]})[name]||[];
  if(u.searchParams.has('offset')){assert.equal(u.searchParams.get('user_id'),'eq.'+owner);const offset=Number(u.searchParams.get('offset')),limit=Number(u.searchParams.get('limit'));return reply(200,rows.slice(offset,offset+limit));}
  return reply(200,rows);
 });
 const page=await ctx.newPage();const noOverflow=async()=>assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));page.on('pageerror',e=>errors.push(e.message));
 await page.goto(base+'/voca/#battle');await page.getByRole('heading',{name:'대결 시작',exact:true}).waitFor();if(await page.locator('.intro').count())await page.locator('.intro').waitFor({state:'detached'});
 await page.getByRole('button',{name:'결과 직접 입력',exact:true}).click();await noOverflow();
 await page.locator('[name=deck]').selectOption(deck);await page.locator('[name=from]').fill('1');await page.locator('[name=total]').fill('10');await page.locator('[name=scoreA]').fill('8');await page.locator('[name=scoreB]').fill('3');
 await page.getByRole('button',{name:'결과 저장',exact:true}).click();
 await page.getByRole('heading',{name:'대결 결과 저장 확인',exact:true}).waitFor();
 assert.equal(writes.length,1);assert.equal(battles.length,1);assert.equal(tickets.length,1);assert.equal(await page.locator('#battleForm').count(),0);
 await page.getByRole('button',{name:'같은 결과 확인',exact:true}).click();
 await page.getByText('시험용학습자 승리!',{exact:true}).waitFor();
 assert.equal(writes.length,1);assert.equal(battles.length,1);assert.equal(tickets.length,1);
 await page.getByRole('button',{name:'확인',exact:true}).click();
 // Lost acknowledgement: retry exactly the same immutable request.
 failMode='ack';failOnce=true;
 await page.getByRole('button',{name:'결과 직접 입력',exact:true}).click();
 assert.equal(await page.locator('[name=deck] option[value="'+photoDeck+'"]').count(),0);
 await page.locator('[name=from]').fill('2');await page.locator('[name=total]').fill('10');await page.locator('[name=scoreA]').fill('9');await page.locator('[name=scoreB]').fill('4');
 await page.getByRole('button',{name:'결과 저장',exact:true}).click();
 await page.getByRole('heading',{name:'대결 결과 저장 확인',exact:true}).waitFor();
 assert.equal(writes.length,2);assert.equal(await page.locator('#battleForm').count(),0);
 await page.getByRole('button',{name:'같은 결과 확인',exact:true}).click();
 await page.getByText('시험용학습자 승리!',{exact:true}).waitFor();
 assert.deepEqual(writes[1],writes[2]);assert.equal(battles.length,2);assert.equal(tickets.length,2);
 await page.getByRole('button',{name:'확인',exact:true}).click();
 // Refresh after an ambiguous write resolves the canonical server record without resubmitting.
 failOnce=true;
 await page.getByRole('button',{name:'결과 직접 입력',exact:true}).click();
 await page.locator('[name=from]').fill('3');await page.locator('[name=total]').fill('10');await page.locator('[name=scoreA]').fill('7');await page.locator('[name=scoreB]').fill('5');
 await page.getByRole('button',{name:'결과 저장',exact:true}).click();await page.getByRole('heading',{name:'대결 결과 저장 확인',exact:true}).waitFor();
 await page.reload();await page.getByText('이전 대결 결과가 저장되었습니다.',{exact:false}).waitFor();
 assert.equal(writes.length,4);assert.equal(battles.length,3);assert.equal(tickets.length,3);
 if(await page.locator('.intro').count())await page.locator('.intro').waitFor({state:'detached'});
 // Recover a printed photo set after a browser reload; no hidden slot or advanced manual set.
 await page.getByRole('link',{name:'저장된 사진 시험 다시 열기',exact:true}).click();
 await page.locator('[data-saved="0"]').waitFor();await noOverflow();await page.locator('[data-saved="0"]').click();
 await page.getByText('1문항 · 동일 시험지 2부 + 정답지 1부',{exact:true}).waitFor();await noOverflow();
 const papers=page.locator('#paper article');assert.equal(await papers.count(),3);
 assert.deepEqual(await papers.nth(0).locator('td:nth-child(2)').allTextContents(),['word']);
 assert.deepEqual(await papers.nth(1).locator('td:nth-child(2)').allTextContents(),['word']);
 assert.deepEqual(await papers.nth(2).locator('td:nth-child(3)').allTextContents(),['단어']);
 await page.locator('#record').click();await page.getByText('저장된 시험 세트',{exact:true}).waitFor();
 assert.equal(await page.getByRole('button',{name:'결과 직접 입력으로 전환'}).count(),0);
 await page.locator('[name=scoreA]').fill('1');await page.locator('[name=scoreB]').fill('0');await page.getByRole('button',{name:'결과 저장',exact:true}).click();await page.getByText('시험용학습자 승리!',{exact:true}).waitFor();
 assert.equal(writes.at(-1).p_request_id,examId);assert.equal(battles.length,4);assert.equal(tickets.length,4);
 await page.getByRole('button',{name:'확인',exact:true}).click();
 await page.locator('.vtabs a[href="#dashboard"]').click();await page.getByText('기준 학습자 전적',{exact:true}).waitFor();
 assert.match(await page.locator('.learner-stats').innerText(),/4승 0무 0패/);
 await page.getByText('자세한 통계',{exact:true}).click();
 assert.match(await page.locator('#view').innerText(),/사진 시험 대결 1회/);
 assert(!(await page.locator('#view').innerText()).includes('500 Day'));assert(!(await page.locator('#view').innerText()).includes('Day 314'));
 await noOverflow();
 // Verify >1000 historical rows are included. This is all synthetic fixtures.
 for(let j=0;j<1002;j++)battles.push({id:'historic-'+j,request_id:'historic-request-'+j,deck_id:deck,deck_title:'일반 단어장',unit_from:1,unit_to:1,total:10,player_a:'student',player_b:'parent',score_a:6,score_b:4,winner:'student',played_on:'2026-01-01',created_at:'2026-01-01T00:00:00Z'});
 await page.reload();await page.locator('.learner-stats strong').filter({hasText:'1006승 0무 0패'}).waitFor();await noOverflow();
 if(await page.locator('.intro').count())await page.locator('.intro').waitFor({state:'detached'});
 // A second tab switches account. Original tab must leave old private records immediately.
 const second=await ctx.newPage();await second.goto(base+'/voca/review.html');
 await second.evaluate(({key,n})=>localStorage.setItem(key,JSON.stringify(n)),{key,n:session(other)});
 await page.waitForURL(base+'/',{timeout:10000});
 assert.equal(await page.getByText('시험용학습자',{exact:false}).count(),0);
 assert.deepEqual(errors,[]);
 console.log('PASS confirmed write/reload failure, lost acknowledgement immutable retry, reload reconciliation, photo exact set recovery, private account switch, 320px stats, rewards once per battle');
} finally {await browser.close();server.close()}
