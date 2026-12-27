import data from './data.js';
import {scopeFromQuery,lessonURL,hasWorksheet} from './workbook.js';
import {accountContext,accountGuard,unavailable,rpc} from '../shared/session.js';
import {day} from './core.js';
const $=s=>document.querySelector(s),root=$('#teachingApp');
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const active=data.curriculum.filter(s=>data.items.some(q=>q.standard_code===s.code));
const topic=c=>active.find(s=>s.code===c)?.topic||c;
const requestedScope=scopeFromQuery(location.search,active);
const context=document.querySelector('#courseContext');
function setContext(codes){
 const selected=[...new Set(codes)].map(c=>active.find(s=>s.code===c)).filter(Boolean);
 context.querySelector('strong').textContent=selected.length?[...new Set(selected.map(s=>s.course))].join(' / '):'통합과학1';
 context.querySelector('span').textContent=selected.length?[...new Set(selected.map(s=>s.unit))].join(' / ')+' · '+selected.slice(0,2).map(s=>s.topic).join(' · ')+(selected.length>2?' 외 '+(selected.length-2)+'개':''):'과학의 기초 · 설명할 소단원을 선택하세요';
 const back=document.querySelector('a.back');back.href=requestedScope.length===1?lessonURL(requestedScope[0],true):'./';
}
const label={concept:'개념',application:'생활 속 적용',reasoning:'간단한 생각하기'};
const rewardURL='/hub-preview/#reward';
const rewardMinutes=r=>Number.isFinite(Number(r?.minutesGranted))&&Number(r.minutesGranted)>0?Number(r.minutesGranted):10;
function rewardMessage(r){
 if(r.timeGranted&&r.rewardPending)return '🎉 만점 · 자율시간 +'+rewardMinutes(r)+'분 적립 대기. 통합 보상함에서 받을 학습자를 지정하면 됩니다.';
 if(r.timeGranted)return '🎉 만점 · 학습자에게 자율시간 +'+rewardMinutes(r)+'분 적립!';
 if(r.couponGranted)return '🎉 만점 · 이전 방식의 '+(ctx.trial?'가상 ':'')+'쿠폰 1장 지급 기록';
 return r.score===10?'만점 · 오늘의 만점 보상은 이미 기록되었어요.':'오답은 학습자가 다시 설명해 주세요. 만점일 때 자율시간이 적립됩니다.';
}
function historyReward(h){
 if(h.timeGranted)return h.rewardPending?' · +'+rewardMinutes(h)+'분 (적립 대기)':' · +'+rewardMinutes(h)+'분 적립';
 return h.couponGranted?' · 기존 쿠폰 1장 지급':'';
}

let status=null,exam=null,index=0,answers={},scope=new Set(),busy=false,ctx,trialRequest,studyState={};
try{ctx=await accountContext();accountGuard();if(ctx.trial){({trialRequest}=await import('../trial/api.js'));document.querySelector('.preview').textContent='격리 시험판'}else document.querySelector('.preview').textContent='설명 활동'}catch(e){unavailable(root,e);throw e}
const api=(action,body)=>ctx.trial?trialRequest('/__trial/teaching'+(action==='status'?'':action==='result'?'/result?id='+encodeURIComponent(body.p_id):'/'+action),action==='start'?{scope:body.p_scope}:action==='submit'?{id:body.p_id,answers:body.p_answers}:undefined):rpc('master_teaching_'+action,body||{});
const resumeKey=id=>'orbit-teacher-resume-'+(ctx.trial?'':encodeURIComponent(ctx.owner)+':')+id;
const state=()=>{if(!ctx.trial)return studyState;try{return JSON.parse(localStorage.getItem('orbit-master-rehearsal-v2')||'{}')}catch{return {}}};
const todayScope=()=>[...new Set((state().attempts||[]).filter(a=>a.mode==='practice'&&a.at===day()).map(a=>a.standard))];
const latestScope=()=>{const as=(state().attempts||[]).filter(a=>a.mode==='practice');const d=as.map(a=>a.at).sort().at(-1);return [...new Set(as.filter(a=>a.at===d).map(a=>a.standard))]};
const title=(a,b)=>`<p class="eyebrow">REVERSE LESSON</p><h1>${esc(a)}</h1><p class="hint">${esc(b)}</p>`;
const note=()=>ctx.trial?'<p class="fine">가상 계정 · 실제 성적·운영 보상과 무관합니다. 새 문항은 독립 검수 및 교사 승인 전 초안입니다.</p>':'<p class="fine">개인 학습 베타 · 이 학습 계정으로 부모 역할에서 응시합니다. 신원 인증 기능은 아닙니다. 문항은 학교 성적이 아닌 보조 학습용입니다.</p>';
const error=e=>{const n=$('#teachError');if(n)n.textContent=e.message||String(e)};
async function load(){try{status=await api('status');if(!ctx.trial){const sync=await rpc('master_sync',{p_state:{},p_events:[]});studyState=sync.state||{}}
 if(status.open){exam=status.open;restore();renderQuiz()}else{scope=new Set((requestedScope.length?requestedScope:latestScope()).filter(c=>active.some(s=>s.code===c)));renderHome()}
 }catch(e){unavailable(root,e)}}
function renderHome(){
 const today=todayScope().filter(c=>active.some(s=>s.code===c)),latest=latestScope().filter(c=>active.some(s=>s.code===c));setContext([...scope]);const history=status.history||[],oldCoupons=(status.coupons||[]).filter(c=>c.status!=='used').length;const earned=history.filter(h=>h.timeGranted&&!h.rewardPending).reduce((sum,h)=>sum+rewardMinutes(h),0),pending=history.filter(h=>h.timeGranted&&h.rewardPending).reduce((sum,h)=>sum+rewardMinutes(h),0);const groups=new Map();for(const s of active){const key=s.course+' · '+s.unit;(groups.get(key)||groups.set(key,[]).get(key)).push(s)}
 root.innerHTML=title('오늘은 내가 선생님','아이에게 들은 핵심 설명을 이해했는지 확인하는 기본 평가예요. 설명을 잘 들었다면 충분히 풀 수 있어요.')+
 `<section class="hero"><div class="row"><div><span class="kicker">10문항 · 핵심 개념 6 / 적용 3 / 간단한 추론 1</span><h2>아빠가 10/10이면 학습자 자율시간 +10분!</h2><p>하루 최대 10분 · 받을 학습자를 지정하지 않았다면 적립 대기합니다. 시간 사용은 통합 보상함에서 할 수 있어요.</p><p><a href="${rewardURL}">통합 보상함 ↗</a></p></div><img class="teach-logo" src="./assets/logo.webp" alt=""></div></section>
 <section class="card"><h2>설명할 범위</h2>${requestedScope.length?`<p class="tag" id="fromWorkbook">개념학습지에서 선택한 범위: ${requestedScope.map(topic).map(esc).join(" · ")}</p><p class="hint">학습지의 설명을 마쳤다면 그대로 시작하세요. 필요할 경우 아래 범위를 직접 조정할 수 있습니다.</p>`:""}<div class="row wrap"><button id="latest" ${latest.length?'':'disabled'}>최근 학습 범위</button><button id="todayScope" ${today.length?'':'disabled'}>오늘 학습 범위</button></div><p class="hint">최근 학습 기록이 없는 경우 배운 소단원을 직접 선택해 주세요. 한 번에 최대 10개 소단원. 학습지가 준비 중인 범위도 이미 배운 내용이라면 평가에 활용할 수 있습니다.</p>
 ${[...groups].map(([k,ss],i)=>`<details class="details" data-scope-group="${esc(k)}" ${ss.some(s=>scope.has(s.code))||(!scope.size&&i===0)?'open':''}><summary>${esc(k)} · ${ss.filter(s=>scope.has(s.code)).length}/${ss.length} 선택</summary>${ss.map(s=>`<label class="check"><input type="checkbox" data-code="${esc(s.code)}" ${scope.has(s.code)?'checked':''}>${esc(s.topic)}${hasWorksheet(s.code)?'':' · 학습지 준비 중'}${data.parentBankCounts?.[s.code]?` · 기본 평가 ${data.parentBankCounts[s.code]}문항`:''}</label>`).join('')}</details>`).join('')}
 <button id="startExam" class="primary" ${scope.size&&scope.size<=10?'':'disabled'}>설명을 마쳤어요 · 아빠 시험 시작</button><p id="teachError" class="error" role="alert">${scope.size>10?'한 번에 소단원을 10개 이하로 선택하세요.':''}</p><p class="hint">시작한 시험은 범위 변경·새로고침으로 다시 뽑을 수 없습니다. 설명한 개념을 확인하는 쉬운 문항을 출제합니다. 이미 노출된 문항은 재출제하지 않으며 부족 시 범위 확대를 안내합니다.</p></section>
 <section class="card"><h2>설명 활동 기록</h2><div class="grid"><div class="stat"><b>${history.length}</b><span>아빠 응시 완료</span></div><div class="stat"><b>${earned}분</b><span>누적 시간 적립</span></div></div>${pending?`<p class="tag">학습자 미지정 · ${pending}분 적립 대기</p>`:""}${oldCoupons?`<p class="hint">기존 쿠폰 ${oldCoupons}장 (사용 전) · 이전 기록은 그대로 유지됩니다.</p>`:""}${history.map(h=>`<div class="entry"><div class="row wrap"><span>${esc(h.date)} · ${h.score}/10${esc(historyReward(h))}</span><button data-result="${esc(h.id)}">해설 확인</button></div><p class="hint">${h.scope.map(topic).map(esc).join(' · ')}</p></div>`).join('')||'<p class="hint">아직 설명 활동이 없어요.</p>'}<a href="${rewardURL}">ORBIT 통합 보상함 ↗</a></section>`+note();
 $('#latest').onclick=()=>{scope=new Set(latest);renderHome()};$('#todayScope').onclick=()=>{scope=new Set(today);renderHome()};
 root.querySelectorAll('[data-code]').forEach(b=>b.onchange=()=>{if(b.checked)scope.add(b.dataset.code);else scope.delete(b.dataset.code);setContext([...scope]);$('#startExam').disabled=!scope.size||scope.size>10;$('#teachError').textContent=scope.size>10?'한 번에 소단원을 10개 이하로 선택하세요.':'';for(const group of root.querySelectorAll('details[data-scope-group]')){const inputs=group.querySelectorAll('[data-code]');group.querySelector('summary').textContent=group.dataset.scopeGroup+' · '+[...inputs].filter(x=>x.checked).length+'/'+inputs.length+' 선택'}});
 $('#startExam').onclick=async()=>{if(busy||!scope.size||scope.size>10)return;busy=true;$('#startExam').disabled=true;try{exam=await api('start',{p_scope:[...scope]});restore();renderQuiz()}catch(e){error(e);$('#startExam').disabled=!scope.size||scope.size>10}finally{busy=false}};
 root.querySelectorAll('[data-result]').forEach(b=>b.onclick=async()=>{try{exam=await api('result',{p_id:b.dataset.result});renderResult()}catch(e){error(e)}});
}
function restore(){index=0;answers={};try{const saved=JSON.parse(localStorage.getItem(resumeKey(exam.id))||'{}');if(saved.answers&&typeof saved.answers==='object')answers=saved.answers;if(Number.isInteger(saved.index)&&saved.index>=0&&saved.index<10)index=saved.index}catch{}}
function checkpoint(){try{localStorage.setItem(resumeKey(exam.id),JSON.stringify({index,answers}))}catch{}}
function renderQuiz(){
 if(exam.status==='complete')return renderResult();
 const q=exam.questions[index],selected=answers[q.id];setContext([q.standard]);
 root.innerHTML=title('아빠 시험 · '+(index+1)+'/10','정답과 해설은 모든 문항을 제출한 뒤 공개합니다.')+(requestedScope.length&&Array.isArray(exam.scope)&&(requestedScope.length!==new Set(exam.scope).size||!requestedScope.every(c=>exam.scope.includes(c)))?'<p class="hint">이 학습지와 다른 범위의 시험이 이미 진행 중입니다. 새 시험을 뽑지 않고 기존 시험을 이어갑니다. 완료 뒤 학습지 범위로 새 시험을 시작하세요.</p>':'')+`<div class="progress"><div style="width:${(index+1)*10}%"></div></div><section class="card"><div class="tags"><span class="tag">${esc(topic(q.standard))}</span><span class="badge">${label[q.category]}</span></div><div class="question">${esc(q.prompt)}</div>${q.options.map((o,i)=>`<button class="choice ${selected===i?'selected':''}" data-option="${i}" aria-pressed="${selected===i}"><span class="num">${i+1}</span><span>${esc(o)}</span></button>`).join('')}<div class="row wrap"><button id="prev" ${index===0?'disabled':''}>이전</button><button id="next" class="primary" ${selected===undefined?'disabled':''}>${index===9?'시험 제출':'다음 문항'}</button></div><p id="teachError" class="error" role="alert"></p><p class="hint">${Object.keys(answers).length}/10 응답 · 중간에 나가도 같은 시험을 이어갈 수 있습니다.</p></section>`+note();
 root.querySelectorAll('[data-option]').forEach(b=>b.onclick=()=>{if(busy)return;answers[q.id]=Number(b.dataset.option);checkpoint();renderQuiz()});
 $('#prev').onclick=()=>{if(index>0){index--;checkpoint();renderQuiz();scrollTo(0,0)}};
 $('#next').onclick=async()=>{if(busy||answers[q.id]===undefined)return;if(index<9){index++;checkpoint();renderQuiz();scrollTo(0,0);return}
  if(exam.questions.some(q=>answers[q.id]===undefined)){error(Error('10문항 모두 답해 주세요.'));return}
  busy=true;$('#next').disabled=true;try{exam=await api('submit',{p_id:exam.id,p_answers:answers});localStorage.removeItem(resumeKey(exam.id));renderResult();scrollTo(0,0)}catch(e){error(e);$('#next').disabled=false}finally{busy=false}
 };
}
function renderResult(){
 // The latest result has current pending state; use history only for legacy replies without this field.
 const historical=status?.history?.find(h=>h.id===exam.id),r={...exam.result,...(typeof exam.result.rewardPending!=='boolean'&&historical?.timeGranted?{rewardPending:historical.rewardPending}:{})},wrong=r.details.filter(q=>!q.correct);setContext(Array.isArray(exam.scope)?exam.scope:r.details.map(q=>q.standard));
 root.innerHTML=title('아빠 시험 결과','점수는 아빠의 결과이며 학습자의 개인 학습 성적과 별개입니다.')+
 `<section class="hero"><h1>${r.score}/10</h1><p>${esc(rewardMessage(r))}</p><button id="home" class="primary">설명 활동으로 돌아가기</button><p><a href="${rewardURL}">${r.rewardPending?'받을 학습자 지정 ↗':'통합 보상함에서 확인 ↗'}</a></p></section><section class="card"><h2>함께 설명할 개념 ${wrong.length}개</h2>${wrong.length?wrong.map(q=>`<p>${esc(topic(q.standard))} · ${label[q.category]}</p>`).join(''):'<p>모든 문항을 맞혔어요.</p>'}</section><section class="card"><h2>전체 정답·해설</h2>${r.details.map((q,n)=>`<details class="details" ${q.correct?'':'open'}><summary>${q.correct?'✓':'✗'} ${n+1}번 · ${esc(topic(q.standard))}</summary><p>${esc(q.prompt)}</p><p>아빠 답: ${esc(q.selected)}</p><div class="answer ${q.correct?'':'wrong'}">정답: ${esc(q.answer)}<br>${esc(q.explanation)}</div></details>`).join('')}</section>`+note();
 $('#home').onclick=load;
}
// 보상함에서 받을 학습자를 지정한 뒤 뒤로 가도 현재 적립 상태를 갱신한다.
addEventListener('pageshow',e=>{if(e.persisted&&!busy)load()});
load();
