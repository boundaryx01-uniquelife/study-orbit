import {accountContext,accountGuard,rpc,request} from '../../shared/session.js';
import {paperPages,oversizedRow} from './paper-layout.js';
import {kstDate} from '../js/core.js?v=0.5.2';
import {norm,parsePhotoText} from './quick-ocr.js';
const $=id=>document.getElementById(id);
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const marker='ORBIT 사진 대결 자동 단어장',title='사진으로 만든 시험';
let context=null, rows=[], photo=null, objectUrl=null, busy=false, draft=null, currentExam=null, savedExams=[];
const pairKey=r=>JSON.stringify([norm(r.en).toLowerCase(),norm(r.ko)]);
function pairs(){return [...new Map(rows.filter(r=>norm(r.en)&&norm(r.ko)).map(r=>[pairKey(r),{en:norm(r.en),ko:norm(r.ko)}])).values()]}
const kind='en_ko';
function maxCount(p){return Math.min(40,new Set(p.map(r=>r.en.toLowerCase())).size)}
function updateSummary(){
 const p=pairs(),n=maxCount(p),missing=rows.filter(r=>!norm(r.en)||!norm(r.ko)).length;
 $('wordSummary').textContent='사진에서 확인한 단어 '+p.length+'개 · '+n+'문항 (영어 → 뜻)'+(p.length>40?' (한 시험 최대 40문항)':'')+' · 동일 단어는 중복 출제하지 않습니다.'+(missing?' 확인 필요 '+missing+'개 (빈 칸을 채우거나 삭제해 주세요.)':'');
 $('make').disabled=busy||!context||!p.length||!!missing;
}
function setBusy(value){busy=value;$('photo').disabled=busy||!context;$('retry').disabled=busy;$('addWord').disabled=busy;$('loadSaved').disabled=busy||!context;document.querySelectorAll('#savedList button').forEach(x=>x.disabled=busy);document.querySelectorAll('#rows input,#rows button').forEach(x=>x.disabled=busy);updateSummary()}
function invalidate(){currentExam=null;$('finished').hidden=true;$('paper').replaceChildren()}
function render(){
 $('review').hidden=false;
 $('rows').innerHTML=rows.map((r,i)=>`<div class="qrow"><span>${i+1}</span><input aria-label="영어 ${i+1}" data-i="${i}" data-field="en" value="${esc(r.en)}"><input aria-label="뜻 ${i+1}" data-i="${i}" data-field="ko" placeholder="뜻 입력" value="${esc(r.ko)}"><button type="button" data-remove="${i}" aria-label="${i+1}번 단어 삭제">×</button>${r.hint?`<small class="qraw">원문: ${esc(r.hint)} · 뜻을 확인하세요.</small>`:''}</div>`).join('');
 updateSummary();
}
async function recognize(){
 if(!photo||busy)return;
 setBusy(true);invalidate();rows=[];$('review').hidden=true;$('unmatched').hidden=true;$('unmatchedText').textContent='';$('status').textContent='사진 읽는 중…';$('retry').hidden=true;
 let worker;
 try{
   worker=await Tesseract.createWorker('eng+kor',1,{workerPath:'/voca/photo/vendor/worker.min.js',corePath:'/voca/photo/vendor/core',langPath:'/voca/photo/vendor/lang',logger:m=>{$('status').textContent='사진 인식 중 '+Math.round((m.progress||0)*100)+'%'}});
   await worker.setParameters({tessedit_pageseg_mode:Tesseract.PSM.SINGLE_BLOCK});
   const out=await worker.recognize(photo),p=parsePhotoText(out.data.text);rows=p.found;
   $('status').textContent=rows.length?'인식 완료 · 단어와 뜻을 확인하세요.':'자동으로 확인할 단어를 찾지 못했습니다. 사진을 다시 찍거나 빠진 단어를 직접 입력해 주세요.';
   const partial=rows.filter(r=>r.hint).length;
   $('warnings').textContent=(partial?'뜻 확인이 필요한 '+partial+'개는 빈 칸에 직접 입력하거나 삭제해 주세요. ':'잘못 읽은 글자만 수정해 주세요. ')+(p.unmatched.length?'분류하지 못한 '+p.unmatched.length+'줄도 확인해 주세요.':'');
   $('unmatched').hidden=!p.unmatched.length;$('unmatchedText').textContent=p.unmatched.join('\n');
   render();$('review').scrollIntoView({block:'start'});
 }catch(e){$('status').textContent='사진을 읽지 못했습니다. 다시 시도하거나 단어를 직접 적어 주세요.';rows=[];$('unmatched').hidden=true;render()}
 finally{if(worker)try{await worker.terminate()}catch{}$('retry').hidden=false;setBusy(false)}
}
$('photo').onchange=e=>{const f=e.target.files?.[0];if(!f||busy)return;photo=f;draft=null;invalidate();$('saved').hidden=true;if(objectUrl)URL.revokeObjectURL(objectUrl);objectUrl=URL.createObjectURL(f);$('preview').src=objectUrl;$('preview').hidden=false;recognize()};
$('retry').onclick=recognize;
$('rows').oninput=e=>{const i=e.target.dataset.i,k=e.target.dataset.field;if(i!=null&&rows[Number(i)]&&['en','ko'].includes(k)){rows[Number(i)][k]=e.target.value;invalidate();updateSummary()}};
$('rows').onclick=e=>{const button=e.target.closest('[data-remove]');if(button&&!busy){rows.splice(Number(button.dataset.remove),1);invalidate();render()}};
$('addWord').onclick=()=>{rows.push({en:'',ko:''});invalidate();render();$('rows').lastElementChild?.querySelector('input')?.focus()};

const ownedDecks=async()=>await request('/rest/v1/voca_decks?select=id,title,total_units,archived,publisher,created_at&user_id=eq.'+encodeURIComponent(context.owner));
async function photoDeck(){
 let all=await ownedDecks(),same=all.filter(d=>d.publisher===marker).sort((a,b)=>String(a.created_at||'').localeCompare(String(b.created_at||'')));
 const active=same.find(d=>!d.archived);if(active)return active;
 if(same.length)throw Error('사진 시험 단어장이 보관되어 있습니다. 단어장 메뉴에서 다시 사용해 주세요.');
 await request('/rest/v1/voca_decks',{title,total_units:500,publisher:marker},{headers:{Prefer:'return=representation'}});
 all=await ownedDecks();const d=all.find(x=>x.publisher===marker&&!x.archived);if(!d)throw Error('사진 시험 단어장 연결 실패');return d;
}
async function makeSet(){
 const p=pairs(),n=maxCount(p);
 if(!rows.length||rows.some(r=>!norm(r.en)||!norm(r.ko))||n<1)throw Error('빈 단어 또는 뜻이 없는지 확인하세요.');
 const deck=await photoDeck(),bank=await rpc('voca_photo_bank',{p_deck:deck.id});
 if(!Array.isArray(bank?.entries))throw Error('사진 단어장 조회 실패');
 const signature=JSON.stringify(p.map(pairKey).sort()),used=new Set(bank.entries.map(w=>Number(w.day)));
 if(!draft||draft.signature!==signature||draft.deck!==deck.id){
   const valid=Array.from({length:Math.min(500,deck.total_units)},(_,i)=>i+1).filter(d=>!used.has(d));
   if(!valid.length)throw Error('사진 시험 단어장이 모두 찼습니다. 저장된 단어는 유지됩니다.');
   // Random empty slot reduces collisions across devices.
   draft={deck:deck.id,day:valid[crypto.getRandomValues(new Uint32Array(1))[0]%valid.length],signature,id:crypto.randomUUID()};
 }
 const d=draft.day;
 const saved=await rpc('voca_photo_add',{p_deck:deck.id,p_day:d,p_rows:p});
 const owned=saved?.entries?.filter(w=>w.deck===deck.id&&Number(w.day)===d)||[];
 const want=new Set(p.map(pairKey)),got=new Set(owned.map(pairKey));
 if(want.size!==got.size||[...want].some(k=>!got.has(k))){draft=null;throw Error('동시에 다른 사진이 저장되어 시험을 분리했습니다. 다시 만들기를 눌러 주세요.')}
 const exam=await rpc('voca_photo_generate',{p_deck:deck.id,p_from:d,p_to:d,p_direction:kind,p_count:n,p_request_id:draft.id});
 const ids=new Set(owned.map(w=>w.id));
 if(!exam||exam.deck!==deck.id||exam.from!==d||exam.to!==d||!Array.isArray(exam.qs)||exam.qs.length!==n||exam.qs.some(q=>!ids.has(q.wordId)||(q.wordIds||[]).some(id=>!ids.has(id)))){draft=null;throw Error('이번 사진과 시험 문제가 일치하지 않아 출력하지 않았습니다. 다시 만들어 주세요.')}
 return exam;
}
async function loadSaved(){
 if(!context||busy||photo)return;
 setBusy(true);$('savedStatus').textContent='저장된 사진 시험을 불러오는 중…';$('savedList').hidden=true;$('loadSaved').setAttribute('aria-expanded','false');
 try{
  const decks=(await ownedDecks()).filter(x=>x.publisher===marker&&!x.archived),all=[];
  for(const d of decks){
   const bank=await rpc('voca_photo_bank',{p_deck:d.id});
   for(const e of bank?.exams||[])if(e?.deck===d.id&&typeof e.id==='string'&&Array.isArray(e.qs)&&e.qs.length>0&&e.qs.length<=40&&e.qs.every(q=>typeof q.prompt==='string'&&typeof q.answer==='string'))all.push(e);
  }
  savedExams=all.sort((a,b)=>String(b.createdAt||'').localeCompare(String(a.createdAt||'')));
  $('savedStatus').textContent=savedExams.length?'다시 출력할 시험을 선택하세요. 이미 기록한 결과는 대결 기록에서 확인됩니다.':'저장된 사진 시험이 없습니다.';
  $('savedList').innerHTML=savedExams.slice(0,10).map((e,i)=>`<button class="qaction qghost" style="margin-top:8px" type="button" data-saved="${i}">${esc(kstDate(e.createdAt)||'날짜 미확인')} · ${e.qs.length}문항 · ${esc(e.id.slice(0,8))}</button>`).join('');
  if(savedExams.length>10)$('savedList').insertAdjacentHTML('beforeend','<button class="qaction qghost" type="button" id="moreSaved" style="margin-top:8px">이전 시험 더 보기</button>');
  $('savedList').hidden=!savedExams.length;$('loadSaved').setAttribute('aria-expanded',String(!!savedExams.length));
 }catch(e){$('savedStatus').textContent=e.message||'시험 목록을 불러오지 못했습니다. 다시 시도해 주세요.'}
 finally{setBusy(false);}
}
$('loadSaved').onclick=loadSaved;
$('savedList').onclick=e=>{
 if(busy||photo)return;
 const button=e.target.closest('button');
 if(button?.id==='moreSaved'){
  const shown=$('savedList').querySelectorAll('[data-saved]').length;
  button.insertAdjacentHTML('beforebegin',savedExams.slice(shown,shown+10).map((x,j)=>`<button class="qaction qghost" style="margin-top:8px" type="button" data-saved="${shown+j}">${esc(kstDate(x.createdAt)||'날짜 미확인')} · ${x.qs.length}문항 · ${esc(x.id.slice(0,8))}</button>`).join(''));
  if(shown+10>=savedExams.length)button.remove();
  return;
 }
 const exam=savedExams[Number(button?.dataset.saved)];
 if(exam){invalidate();ready(exam);}
};
function ready(exam){
 currentExam=exam;
 const n=exam.qs.length;
 const make=(label,answer)=>{
  const pages=paperPages(exam.qs,answer),oversized=oversizedRow(exam.qs,answer);
  return pages.map(({start,entries},p)=>`<article class="paperPage"><header><h1>VOCA BATTLE</h1><h3>${label} · ${oversized?'긴 답안은 다음 페이지로 이어집니다.':(p+1)+'/'+pages.length}<br>세트 ${esc(exam.id.slice(0,8))}</h3></header><p>${answer?'정답지':'이름: ________________　　점수: ______ / '+n}</p><table><thead><tr><th>No.</th><th>문제</th><th>${answer?'정답':'답안'}</th></tr></thead><tbody>${entries.map((q,i)=>`<tr><td>${start+i+1}</td><td>${esc(q.prompt)}</td><td>${answer?esc(q.answer):'&nbsp;'}</td></tr>`).join('')}</tbody></table></article>`).join('');
 };
 $('paper').innerHTML=make('참가자 A',false)+make('참가자 B',false)+make('정답지',true);
 $('examStatus').textContent=n+'문항 · 동일 시험지 2부 + 정답지 1부';
 $('record').href='/voca/?deck='+encodeURIComponent(exam.deck)+'&exam='+encodeURIComponent(exam.id)+'#battle';
 $('finished').hidden=false;$('finished').scrollIntoView({block:'start'});
}
$('make').onclick=async()=>{
 if(!context||busy)return;
 setBusy(true);invalidate();$('makeStatus').textContent='이 사진의 단어만 저장하고 시험지를 만드는 중…';
 try{const job=()=>makeSet();const exam=navigator.locks?await navigator.locks.request('orbit-voca-photo-'+context.owner,job):await job();ready(exam);$('makeStatus').textContent='시험지 만들기 완료!'}
 catch(e){$('makeStatus').textContent=e.message||'시험지 생성에 실패했습니다. 다시 시도해 주세요.'}
 finally{setBusy(false)}
};
$('print').onclick=()=>{if(currentExam)print()};
try{context=await accountContext();accountGuard();if(context.trial){context=null;throw Error('실제 계정으로 로그인해 주세요.')} $('status').textContent='사진을 찍거나 선택하세요.';setBusy(false);if(location.hash==='#saved')await loadSaved()}catch(e){context=null;setBusy(false);$('status').textContent=e.message||'로그인이 필요합니다.'}
