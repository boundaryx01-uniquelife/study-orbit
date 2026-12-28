import {accountContext,accountGuard,rpc,request} from '../shared/session.js';
import {reviewPool,reviewQuestions} from './review-core.js';
const $=id=>document.getElementById(id);let pool=[],questions=[],index=0;
try{
 const context=await accountContext();accountGuard();if(context.trial)throw Error('로그인 후 복습할 수 있습니다.');
 const decks=await request('/rest/v1/voca_decks?select=id,archived&user_id=eq.'+encodeURIComponent(context.owner));
 if(!Array.isArray(decks))throw Error('단어장 목록을 읽지 못했습니다.');
 const active=decks.filter(d=>!d.archived);const rows=[];let failed=0;
 for(let i=0;i<active.length;i+=4){
  const results=await Promise.allSettled(active.slice(i,i+4).map(d=>rpc('voca_photo_bank',{p_deck:d.id})));
  for(const r of results){if(r.status==='fulfilled'&&Array.isArray(r.value?.entries))rows.push(...r.value.entries);else failed++}
 }
 pool=reviewPool(rows);
 $('status').textContent=pool.length?'저장된 고유 영어 단어 '+pool.length+'개'+(failed?' · '+failed+'개 단어장 조회 실패':''):failed?'단어 조회에 실패했습니다. 다시 열어 주세요.':'사진으로 확인한 단어가 아직 없어요.';
 $('start').disabled=!pool.length;
 $('scope').textContent=failed?'일부 활성 단어장만 조회됐습니다. 전체 복습하려면 다시 열어 주세요.':'현재 사용 중인 단어장의 확인된 단어만 복습합니다. 보관된 단어장은 제외합니다.';
}catch(e){$('status').textContent='복습을 불러올 수 없습니다. '+(e.message||'다시 시도해 주세요.')}
function show(){
 $('progress').textContent=(index+1)+' / '+questions.length;
 $('prompt').textContent=questions[index].prompt;$('meaning').hidden=true;$('meaning').textContent=questions[index].answer;
 $('reveal').hidden=false;$('next').hidden=true;$('reveal').focus();
}
$('start').onclick=()=>{questions=reviewQuestions(pool);if(!questions.length)return;index=0;$('quiz').hidden=false;$('start').hidden=true;show()};
$('reveal').onclick=()=>{$('meaning').hidden=false;$('reveal').hidden=true;$('next').hidden=false;$('next').focus()};
$('next').onclick=()=>{if(++index<questions.length){show();return}$('quiz').hidden=true;$('status').textContent=questions.length+'개 복습 완료!';$('start').textContent='다시 10개 복습';$('start').hidden=false;$('start').focus()}
