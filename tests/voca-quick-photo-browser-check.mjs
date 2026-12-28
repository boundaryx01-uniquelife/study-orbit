// Synthetic OCR worker and Supabase response; actual Chromium UI / print.
// Do not run against any real account.
import assert from 'node:assert/strict';
import {chromium} from 'playwright-core';
import {createServer} from 'node:http';
import {readFile,stat} from 'node:fs/promises';
import {resolve,join,extname} from 'node:path';
const long=process.env.QUICK_LONG_MEANINGS==='1';
const fresh=process.env.QUICK_NEW_ACCOUNT==='1'||long;
let words=fresh?[['apple','사과'],['bread','빵'],['chair','의자'],['desk','책상'],['earth','지구'],['flower','꽃'],['green','초록'],['house','집'],['idea','생각'],['juice','주스'],['kite','연'],['leaf','잎'],['moon','달'],['night','밤'],['orange','오렌지'],['paper','종이'],['queen','여왕'],['river','강'],['stone','돌'],['tree','나무'],['under','아래'],['voice','목소리'],['water','물'],['year','해'],['zebra','얼룩말']]:[['alpha','알파'],['beta','베타']];
if(long)words=words.map(([en,ko])=>[en,ko+' 아주 긴 한국어 설명으로 의미를 분명하게 나타내는 문장과 비슷한 뜻의 추가 설명입니다'.repeat(5)]);
const root=resolve('public'),fake='https://quick-voca.invalid';
const mime={'.js':'text/javascript','.html':'text/html','.css':'text/css','.webp':'image/webp','.png':'image/png','.svg':'image/svg+xml'};
const server=createServer(async(req,res)=>{try{const u=new URL(req.url,'http://localhost');if(u.pathname==='/api/config'){res.setHeader('Content-Type','application/json');return res.end(JSON.stringify({supabaseUrl:fake,supabaseAnonKey:'test-anon'}))}
 if(u.pathname==='/voca/photo/vendor/tesseract.min.js'){res.setHeader('Content-Type','text/javascript');return res.end("window.Tesseract={PSM:{SINGLE_BLOCK:6},createWorker:async()=>({setParameters:async()=>{},recognize:async f=>({data:{text:f.name.includes('second')?'gamma 감마\\ndelta 델타':"+JSON.stringify(words.map(w=>w.join(' ')).join('\n'))+"}}),terminate:async()=>{}})}")}
 let f=resolve(join(root,decodeURIComponent(u.pathname)));assert(f.startsWith(root+'/')||f===root);if((await stat(f)).isDirectory())f=join(f,'index.html');res.setHeader('Content-Type',mime[extname(f)]||'application/octet-stream');res.end(await readFile(f));
 }catch{res.statusCode=404;res.end('missing')}});
await new Promise(r=>server.listen(0,'127.0.0.1',r));const base='http://127.0.0.1:'+server.address().port;
const browser=await chromium.launch({headless:true,executablePath:process.env.CHROMIUM||'/tmp/chromium',args:['--no-sandbox','--disable-gpu','--single-process']});
const did='11111111-1111-4111-8111-111111111111',owner='fixture-owner',existing='33333333-3333-4333-8333-333333333333';
const decks=fresh?[]:[{id:existing,title:'과거 단어장',publisher:'테스트',total_units:10,archived:false}];
const entries=fresh?[]:[{id:'legacy',deck:existing,day:1,en:'old',ko:'과거',version:1}],exams=[],battles=[],created=[],added=[],generated=[],scored=[],errors=[];
const players=[{id:'a',name:'준이',avatar_key:'cat',color:'#123456'},{id:'b',name:'아빠',avatar_key:'owl',color:'#456789'}];
try{
 const ctx=await browser.newContext({viewport:{width:360,height:800},locale:'ko-KR',timezoneId:'Asia/Seoul',reducedMotion:'reduce',serviceWorkers:'block'});
 await ctx.addInitScript(owner=>localStorage.setItem('study-orbit-session-v068',JSON.stringify({access_token:'test-token',refresh_token:'test-refresh',expires_at:4102444800,user:{id:owner}})),owner);
 await ctx.route(fake+'/**',async route=>{
  const req=route.request(),u=new URL(req.url()),name=u.pathname.split('/').at(-1);
  const reply=(status,data)=>route.fulfill({status,headers:{'access-control-allow-origin':'*','access-control-allow-methods':'GET,POST,OPTIONS','access-control-allow-headers':'authorization,apikey,content-type','content-type':'application/json'},body:JSON.stringify(data)});
  if(req.method()==='OPTIONS')return reply(200,{});
  if(u.pathname==='/auth/v1/user')return reply(200,{id:owner});
  if(name==='orbit_reward_status')return reply(200,{recipient_id:'a',transactions:[]});
  if(name==='voca_decks'&&req.method()==='POST'){const b=req.postDataJSON();created.push(b);assert.equal(b.total_units,500);decks.push({id:did,...b,archived:false,created_at:'2026-12-27'});return reply(201,[decks.at(-1)])}
  const bank=deck=>({entries:entries.filter(w=>w.deck===deck),exams:exams.filter(e=>e.deck===deck)});
  if(name==='voca_photo_bank')return reply(200,bank(req.postDataJSON().p_deck));
  if(name==='voca_photo_add'){
   const b=req.postDataJSON();added.push(b);assert.equal(b.p_deck,did);
   for(const p of b.p_rows)if(!entries.some(x=>x.deck===did&&x.day===b.p_day&&x.en===p.en&&x.ko===p.ko))entries.push({id:'w'+entries.length,deck:did,day:b.p_day,version:1,...p});
   return reply(200,{...bank(did),added:b.p_rows.length});
  }
  if(name==='voca_photo_generate'){
   const b=req.postDataJSON();generated.push(b);assert.equal(b.p_deck,did);assert.equal(b.p_from,b.p_to);assert.equal(b.p_direction,'en_ko');assert.equal(b.p_count,entries.filter(w=>w.deck===did&&w.day===b.p_from).length);
   let e=exams.find(x=>x.request===b.p_request_id);
   if(!e){e={id:'22222222-2222-4222-8222-'+String(exams.length+1).padStart(12,'0'),deck:did,title:'사진으로 만든 시험',from:b.p_from,to:b.p_to,kind:b.p_direction,request:b.p_request_id,qs:entries.filter(w=>w.deck===did&&w.day===b.p_from).map(w=>({wordId:w.id,wordIds:[w.id],version:1,prompt:w.en,answer:w.ko}))};exams.push(e)}
   return reply(200,e);
  }
  if(name==='record_voca_battle'){
   const b=req.postDataJSON();scored.push(b);const e=exams.find(e=>e.id===b.p_request_id);assert(e);assert.equal(b.p_unit_from,e.from);assert.equal(b.p_total,2);battles.push({id:'battle1',request_id:e.id,deck_id:did,deck_title:e.title,unit_from:e.from,unit_to:e.to,player_a:b.p_player_a,player_b:b.p_player_b,score_a:b.p_score_a,score_b:b.p_score_b,total:2,winner:b.p_player_a,played_on:'2026-12-27',created_at:'2026-12-27T12:00:00Z'});return reply(200,'battle1');
  }
  if(req.method()!=='GET')return reply(400,{message:'unexpected write'});
  return reply(200,({voca_decks:decks,voca_characters:players,voca_battles:battles,voca_tickets:[],voca_ticket_uses:[]})[name]||[]);
 });
 const page=await ctx.newPage();page.on('pageerror',e=>errors.push(e.message));
 await page.goto(base+'/voca/#battle');await page.getByRole('heading',{name:'대결 시작',exact:true}).waitFor();
 if(await page.locator('.intro').count())await page.locator('.intro').waitFor({state:'detached'});
 assert.equal(await page.locator('#prepareDeck').count(),0);
 await page.getByRole('link',{name:'사진 찍고 시험지 만들기',exact:false}).click();
 await page.getByText('사진을 찍거나 선택하세요.',{exact:true}).waitFor();
 assert.equal(created.length,0);assert.equal(added.length,0);
 const photo=async name=>page.locator('#photo').setInputFiles({name,mimeType:'image/png',buffer:Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a7f8AAAAASUVORK5CYII=','base64')});
 await photo('first.png');
 await page.getByText('인식 완료 · 단어와 뜻을 확인하세요.',{exact:true}).waitFor();
 assert.equal(await page.locator('#rows input[data-field=en]').count(),words.length);
 assert.equal(created.length,0);assert.equal(added.length,0);
 await page.getByRole('button',{name:'시험지 만들기',exact:true}).click();
 await page.getByText(words.length+'문항 · 동일 시험지 2부 + 정답지 1부',{exact:true}).waitFor();
 assert.equal(created.length,1);assert.equal(added.length,1);assert.equal(generated.length,1);
 assert(added[0].p_day>=1&&added[0].p_day<=500);
 const papers=page.locator('#paper article');
 const col=(i,n)=>papers.nth(i).locator('tbody td:nth-child('+n+')').allTextContents();
 const pageCount=Math.ceil(words.length/20);
 const aPages=papers.filter({hasText:'참가자 A'}),bPages=papers.filter({hasText:'참가자 B'}),keyPages=papers.filter({hasText:'정답지'});
 assert.equal(await aPages.count(),pageCount);assert.equal(await bPages.count(),pageCount);
 if(long)assert(await keyPages.count()>pageCount);else assert.equal(await keyPages.count(),pageCount);
 const allCol=(pg,n)=>pg.locator('tbody td:nth-child('+n+')').allTextContents();
 assert.deepEqual(await allCol(aPages,2),words.map(w=>w[0]));assert.deepEqual(await allCol(bPages,2),await allCol(aPages,2));
 assert((await allCol(aPages,3)).every(x=>!x.trim()));assert((await allCol(bPages,3)).every(x=>!x.trim()));
 assert.deepEqual(await allCol(keyPages,3),words.map(w=>w[1]));assert.deepEqual(await allCol(keyPages,1),words.map((w,i)=>String(i+1)));
 await page.emulateMedia({media:'print'});assert(await page.locator('#screen').isHidden());const pdf=await page.pdf({preferCSSPageSize:true});assert.equal((pdf.toString('latin1').match(/\/Type\s*\/Page\b/g)||[]).length,await papers.count());if(long)console.log('LONG verified A4 pages:',await papers.count(),'(A/B:',await aPages.count(),'each, key:',await keyPages.count(),')');await page.emulateMedia({media:'screen'});
 await page.getByRole('button',{name:'시험지 만들기',exact:true}).click();await page.waitForFunction(()=>document.querySelector('#makeStatus').textContent==='시험지 만들기 완료!');
 assert.equal(created.length,1);assert.equal(exams.length,1);assert.equal(generated[0].p_request_id,generated[1].p_request_id);
 await photo('second.png');await page.getByText('인식 완료 · 단어와 뜻을 확인하세요.',{exact:true}).waitFor();await page.getByRole('button',{name:'시험지 만들기',exact:true}).click();
 await page.waitForFunction(()=>document.querySelector('#makeStatus').textContent==='시험지 만들기 완료!');
 assert.equal(created.length,1);assert.equal(exams.length,2);assert.notEqual(added.at(-1).p_day,added[0].p_day);assert(added.at(-1).p_day>=1&&added.at(-1).p_day<=500);assert.deepEqual(await col(0,2),['gamma','delta']);
 assert.deepEqual(await col(2,3),['감마','델타']);assert.equal(entries.filter(x=>x.deck===existing).length,fresh?0:1);
 await page.locator('#record').click();await page.getByText('저장된 시험 세트',{exact:true}).waitFor();
 assert(await page.locator('[name=from]').isHidden());assert.equal(await page.locator('[name=from]').inputValue(),String(added.at(-1).p_day));
 await page.locator('[name=scoreA]').fill('2');await page.locator('[name=scoreB]').fill('1');await page.getByRole('button',{name:'결과 저장',exact:true}).click();await page.getByText('준이 승리!',{exact:true}).waitFor();
 assert.equal(scored.length,1);assert.equal(scored[0].p_request_id,exams[1].id);assert.deepEqual(errors,[]);assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
 console.log('PASS 360px photo OCR stub auto-run, no writes until create, exact current-photo test, A4 separate key and multi-page, idempotent retry, auto deck reused / second photo isolated, result linked, prior data intact');
}finally{await browser.close();server.close()}
