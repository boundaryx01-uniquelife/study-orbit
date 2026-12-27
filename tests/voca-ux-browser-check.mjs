// Synthetic same-origin service, in-memory server response. NO live data or authentication.
import assert from 'node:assert/strict';
import {chromium} from 'playwright-core';
import {createServer} from 'node:http';
import {readFile,stat} from 'node:fs/promises';
import {resolve,join,extname} from 'node:path';
const root=resolve('public'),fake='https://voca-test.invalid';
const mime={'.js':'text/javascript','.html':'text/html','.css':'text/css','.webp':'image/webp','.png':'image/png','.svg':'image/svg+xml','.json':'application/json'};
const server=createServer(async(req,res)=>{
 try{const u=new URL(req.url,'http://localhost');if(u.pathname==='/api/book-search'){res.setHeader('Content-Type','application/json');res.end(JSON.stringify({items:[{title:'검색 도서',publisher:'출판사',isbn:'9780000000001'}]}));return}if(u.pathname==='/api/config'){res.setHeader('Content-Type','application/json');res.end(JSON.stringify({supabaseUrl:fake,supabaseAnonKey:'test-anon'}));return}
 let file=resolve(join(root,decodeURIComponent(u.pathname)));assert(file.startsWith(root+'/')||file===root);
 if((await stat(file)).isDirectory())file=join(file,'index.html');
 res.setHeader('Content-Type',mime[extname(file)]||'application/octet-stream');res.end(await readFile(file));
 }catch{res.statusCode=404;res.end('missing')}
});
await new Promise(r=>server.listen(0,'127.0.0.1',r));const base='http://127.0.0.1:'+server.address().port;
const browser=await chromium.launch({headless:true,executablePath:process.env.CHROMIUM||'/tmp/chromium',args:['--no-sandbox','--disable-gpu','--single-process']});
const errors=[],writes=[],generated=[];
const deckId='11111111-1111-4111-8111-111111111111',examId='22222222-2222-4222-8222-222222222222';
const decks=[{id:deckId,title:'테스트 단어장',total_units:5,archived:false,created_at:'2026-12-01'}];
const characters=[{id:'learner',name:'학습자',avatar_key:'cat',color:'#123456'},{id:'parent',name:'보호자',avatar_key:'owl',color:'#456789'}];
const battles=[{id:'b1',deck_id:deckId,deck_title:'테스트 단어장',unit_from:1,unit_to:3,player_a:'learner',player_b:'parent',score_a:3,score_b:2,total:5,winner:'learner',played_on:'2026-12-01',created_at:'2026-12-01T01:00:00Z'}];
const entries=[{id:'a',deck:deckId,day:2,en:'test',ko:'테스트',version:1},{id:'b',deck:deckId,day:3,en:'word',ko:'단어',version:1}];
const exams=[{id:examId,deck:deckId,title:'테스트 단어장',from:2,to:3,kind:'mixed',qs:[{wordId:'a',prompt:'test',answer:'테스트'},{wordId:'b',prompt:'word',answer:'단어'}],createdAt:'2026-12-27'}];
try{
 const ctx=await browser.newContext({viewport:{width:360,height:800},locale:'ko-KR',timezoneId:'Asia/Seoul',reducedMotion:'reduce',serviceWorkers:'block'});
 await ctx.addInitScript(()=>localStorage.setItem('study-orbit-session-v068',JSON.stringify({access_token:'test-token',refresh_token:'test-refresh',expires_at:4102444800,user:{id:'owner',email:'fixture@example.test'}})));
 await ctx.route(fake+'/**',async route=>{
  const req=route.request(),u=new URL(req.url()),name=u.pathname.split('/').at(-1);
  const reply=(status,data)=>route.fulfill({status,headers:{'access-control-allow-origin':'*','access-control-allow-methods':'GET,POST,OPTIONS','access-control-allow-headers':'authorization,apikey,content-type','content-type':'application/json'},body:JSON.stringify(data)});
  if(req.method()==='OPTIONS')return reply(200,{});
  if(u.pathname==='/auth/v1/user')return reply(200,{id:'owner'});
  if(name==='orbit_reward_status')return reply(200,{recipient_id:'learner',transactions:[]});
  if(name==='voca_photo_bank'){const deck=req.postDataJSON().p_deck;if(deck===deckId)return reply(200,{exams,entries});return reply(200,{exams:[],entries:[{id:'meaning2',deck,day:1,en:'test',ko:'시험'},{id:'third',deck,day:1,en:'apple',ko:'사과'}]})}
  if(name==='voca_photo_generate'){const b=req.postDataJSON();generated.push(b);assert.equal(b.p_deck,deckId);assert.equal(b.p_from,2);assert.equal(b.p_to,3);assert.equal(b.p_count,2);assert.equal(b.p_direction,'mixed');return reply(200,exams[0]);}
  if(name==='record_voca_battle'){
   const b=req.postDataJSON();writes.push(b);
   assert.equal(b.p_request_id,examId);assert.equal(b.p_deck_id,deckId);assert.equal(b.p_unit_from,2);assert.equal(b.p_unit_to,3);assert.equal(b.p_total,2);assert.equal(b.p_direction,'mixed');
   battles.push({id:'linked-battle',request_id:b.p_request_id,deck_id:deckId,deck_title:'테스트 단어장',unit_from:b.p_unit_from,unit_to:b.p_unit_to,player_a:b.p_player_a,player_b:b.p_player_b,score_a:b.p_score_a,score_b:b.p_score_b,total:b.p_total,winner:b.p_player_a,played_on:'2026-12-27',created_at:'2026-12-27T10:00:00Z'});
   return reply(200,'linked-battle');
  }
  if(name==='voca_decks'&&req.method()==='POST'){const b=req.postDataJSON();assert.equal(b.title,'검색 도서');assert.equal(b.total_units,20);assert.equal(b.publisher,'출판사');decks.push({id:'33333333-3333-4333-8333-333333333333',...b,archived:false,created_at:'2026-12-28'});return reply(201,{});}
  if(req.method()!=='GET')return reply(400,{message:'unexpected write'});
  return reply(200,({voca_characters:characters,voca_decks:decks,voca_battles:battles,voca_tickets:[],voca_ticket_uses:[]})[name]||[]);
 });
 const page=await ctx.newPage();page.on('pageerror',e=>errors.push(e.message));
 await page.goto(base+'/voca/');
 await page.getByText('기준 학습자 전적',{exact:true}).waitFor();
 if(await page.locator('.intro').count())await page.locator('.intro').waitFor({state:'detached'});
 assert.match(await page.locator('.learner-stats').innerText(),/1승 0무 0패/);
 assert.match(await page.locator('.learner-stats').innerText(),/현재 연승/);
 await page.getByRole('link',{name:'대결 시작',exact:true}).click();
 await page.getByRole('heading',{name:'대결 시작',exact:true}).waitFor();
 assert.equal(await page.locator('#photoPrepare').getAttribute('href'),'/voca/photo/quick.html');
 assert.equal(await page.locator('#prepareDeck').count(),0);
 assert.equal(await page.locator('#battleForm').count(),0);
 await page.getByRole('button',{name:'결과 직접 입력',exact:true}).click();
 await page.locator('#battleForm').waitFor();
 await page.locator('.vtabs a[href="#dashboard"]').click();
 await page.getByText('기준 학습자 전적',{exact:true}).waitFor();
 await page.locator('.vtabs a[href="#decks"]').click();
 await page.getByText('내 단어장',{exact:true}).waitFor();
 assert.equal(await page.locator('#view > h2').first().innerText(),'내 단어장');
 assert.equal(await page.locator('#searchForm,#deckForm').count(),0);
 await page.getByRole('button',{name:'새 단어장 추가',exact:false}).click();
 assert(await page.locator('#searchForm').isVisible());assert.equal(await page.locator('#deckForm').count(),0);
 await page.getByRole('button',{name:'직접 등록',exact:true}).click();
 assert(await page.locator('#deckForm').isVisible());assert.equal(await page.locator('#searchForm').count(),0);
 await page.getByRole('button',{name:'책 검색',exact:true}).click();
 await page.locator('#searchForm [name=q]').fill('검색 도서');
 await page.getByRole('button',{name:'검색',exact:true}).click();
 await page.getByRole('button',{name:'이 단어장 등록',exact:true}).click();
 assert.equal(await page.locator('#deckForm [name=title]').inputValue(),'검색 도서');
 assert.equal(await page.locator('#searchForm').count(),0);
 await page.locator('#deckForm [name=total_units]').fill('20');
 await page.getByRole('button',{name:'등록',exact:true}).click();
 await page.getByText('검색 도서',{exact:true}).waitFor();
 assert.equal(await page.locator('#searchForm,#deckForm').count(),0);
 assert.equal(await page.locator('#view > section .who strong').first().innerText(),'테스트 단어장');

 await page.getByText('Day별 실측 · 복합 범위',{exact:true}).first().click();
 assert.match(await page.locator('#view').innerText(),/단일 Day 실측 기록 없음/);
 assert.match(await page.locator('#view').innerText(),/Day 1~3/);
 await page.getByText('저장 단어 복습',{exact:true}).first().click();
 await page.getByText('범위·셔플 시험지 만들기',{exact:true}).first().click();
 await page.getByText('③ 종이 시험지 생성',{exact:true}).waitFor();
 await page.getByText('계정 단어장 연결 완료',{exact:false}).waitFor();
 assert.equal(await page.locator('#deck').inputValue(),deckId);
 await page.locator('#from').fill('2');await page.locator('#to').fill('3');
 await page.locator('#direction').selectOption('mixed');await page.locator('#n').fill('2');
 assert(await page.locator('#print').isDisabled());
 assert.match(await page.locator('#rangeCount').innerText(),/저장된 단어 2개/);
 await page.locator('#generate').click();
 await page.getByText('동일 문제 2부 + 정답 1부',{exact:false}).waitFor();
 assert.equal(generated.length,1);assert(await page.locator('#print').isEnabled());
 const papers=page.locator('#paper article');
 assert.equal(await papers.count(),3);
 assert.match(await papers.nth(0).locator('h3').textContent(),/참가자 A/);
 assert.match(await papers.nth(1).locator('h3').textContent(),/참가자 B/);
 assert.match(await papers.nth(2).locator('h3').textContent(),/정답지/);
 const column=async(i,n)=>papers.nth(i).locator('tbody td:nth-child('+n+')').allTextContents();
 assert.deepEqual(await column(0,2),await column(1,2));
 assert.deepEqual(await column(0,2),await column(2,2));
 assert((await column(0,3)).every(x=>!x.trim()));assert((await column(1,3)).every(x=>!x.trim()));
 assert.deepEqual(await column(2,3),['테스트','단어']);
 await page.emulateMedia({media:'print'});
 assert(await page.locator('#paper').isVisible());assert(await page.locator('.screen').isHidden());
 const pdf=await page.pdf({preferCSSPageSize:true});assert.equal((pdf.toString('latin1').match(/\/Type\s*\/Page\b/g)||[]).length,3);
 await page.emulateMedia({media:'screen'});
 await page.locator('#savedExams').selectOption(examId);await page.locator('#recall').click();
 assert.deepEqual(await column(0,2),['test','word']);assert.equal(generated.length,1);
 assert.equal(await page.locator('#recordExam').getAttribute('href'),'/voca/?deck='+deckId+'&exam='+examId+'#battle');
 await page.locator('#recordExam').click();
 await page.getByText('저장된 시험 세트',{exact:true}).waitFor();
 assert.equal(await page.locator('[name=from]').inputValue(),'2');
 assert.equal(await page.locator('[name=to]').inputValue(),'3');
 assert.equal(await page.locator('[name=total]').inputValue(),'2');
 assert.equal(await page.locator('[name=direction]').inputValue(),'mixed');
 assert(await page.locator('[name=deck]').isDisabled());
 await page.locator('[name=scoreA]').fill('2');await page.locator('[name=scoreB]').fill('1');
 await page.getByRole('button',{name:'결과 저장',exact:true}).click();
 await page.getByText('학습자 승리!',{exact:true}).waitFor();
 assert.equal(writes.length,1);
 await page.getByRole('button',{name:'확인',exact:true}).click();
 await page.goto(base+'/voca/?deck='+deckId+'&exam='+examId+'#battle');
 await page.getByText('이미 결과를 저장한 시험 세트입니다.',{exact:false}).waitFor();
 assert.equal(await page.locator('#battleForm').count(),0);assert.equal(writes.length,1);
 assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
 await page.goto(base+'/voca/#decks');await page.getByRole('link',{name:'전체 단어 복습'}).click();
 await page.getByText('저장된 고유 영어 단어 3개',{exact:true}).waitFor();await page.locator('#start').click();
 let shown=new Map();
 for(let i=0;i<3;i++){const word=await page.locator('#prompt').innerText();await page.locator('#reveal').click();shown.set(word,await page.locator('#meaning').innerText());await page.locator('#next').click()}
 assert.equal(shown.size,3);assert.match(shown.get('test'),/테스트/);assert.match(shown.get('test'),/시험/);assert.equal(writes.length,1);
 await page.getByText('3개 복습 완료!',{exact:true}).waitFor();assert.deepEqual(errors,[]);
 console.log('PASS learner streak, recent deck, mixed-range distinction, 3-page A4 print with separate key and exact-set recall, verified score form, idempotent re-entry, no overflow at 360px');
}finally{await browser.close();server.close()}
