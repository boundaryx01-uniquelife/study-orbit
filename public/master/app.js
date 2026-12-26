import data from './data.js';
import {accountContext,accountGuard,unavailable} from '../shared/session.js';
import {masterBridge} from '../shared/master-sync.js';
import {fresh,day,grade,addAttempt,selectDaily,pickExam,conceptStatus,progressSummary} from './core.js';
const KEY='orbit-master-rehearsal-v2';const app=document.querySelector('#app'),nav=document.querySelector('#nav');
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const all=data.curriculum,items=data.items,active=all.filter(s=>items.some(i=>i.standard_code===s.code)),codes=active.map(s=>s.code);
const byCode=c=>all.find(s=>s.code===c);const itemBy=id=>items.find(q=>q.id===id);
const records=[];
let ctx,bridge,trialLedger,syncStatus='',syncingExam=false;
const statusMessage=message=>{syncStatus=message;let el=document.querySelector('#syncStatus');if(el)el.textContent=message};
try{ctx=await accountContext();accountGuard();if(ctx.trial){trialLedger=await import('../ledger/local.js');document.querySelector('.preview').textContent='시제품'}else {
 document.querySelector('.preview').textContent='학습 베타';bridge=masterBridge(ctx.owner,statusMessage);
}}catch(e){nav.hidden=true;unavailable(app,e);throw e}
let state=fresh();let storageOK=true;
if(ctx.trial){try{const raw=localStorage.getItem(KEY);if(!raw){const old=JSON.parse(localStorage.getItem('orbit-master-rehearsal-v1')||'{}');state.exposedExam=[...new Set([...(old.exposedExam||[]),...(old.attempts||[]).map(a=>a.itemId)])]}if(raw){let st=JSON.parse(raw);if(st.v===1&&Array.isArray(st.attempts)&&Array.isArray(st.exams)&&(st.scope===null||Array.isArray(st.scope))&&st.links)state=st}}catch{storageOK=false}}
else{try{state=(await bridge.sync()).state;}catch(e){nav.hidden=true;unavailable(app,e);throw e}}

let tracker=null,trackingError=false;let tab='today',quiz=null,result=null,course='통합과학1',search='',filter='all';
function save(){if(!ctx.trial){bridge.submitState(state);bridge.flush();return}try{localStorage.setItem(KEY,JSON.stringify(state))}catch{storageOK=false}}
function record(fn){try{fn()}catch{trackingError=true}}
function endTracking(){if(tracker){record(()=>tracker.finish());tracker=null}}
const visible=()=>!document.hidden&&document.hasFocus();
const checkpoint=()=>{if(tracker)record(()=>tracker.checkpoint())};
const changeActive=()=>{if(tracker)record(()=>tracker.active(visible()))};
setInterval(checkpoint,5000);
document.addEventListener('visibilitychange',changeActive);
window.addEventListener('focus',changeActive);window.addEventListener('blur',changeActive);
window.addEventListener('pagehide',()=>{if(tracker)record(()=>tracker.active(false))});
window.addEventListener('pageshow',changeActive);
for(const type of ['pointerdown','keydown','input','scroll'])document.addEventListener(type,()=>{if(tracker)record(()=>tracker.input())},{passive:true});
function flushPending(){
 const pending=state.ledgerPending||[];if(!pending.length)return;
 const keep=[];
 for(const id of pending){const a=state.attempts.find(x=>x.id===id);if(!a)continue;try{trialLedger.putAttempt(a)}catch{keep.push(id);trackingError=true}}
 state.ledgerPending=keep;save();
}
function queueAttempts(ids){
 if(!ctx.trial){for(const id of ids){const a=state.attempts.find(x=>x.id===id);if(a)bridge.attempt(a)}save();return}
 state.ledgerPending=[...new Set([...(state.ledgerPending||[]),...ids])];save();flushPending()
}
if(ctx.trial)flushPending();
else{
 const refresh=async()=>{if(quiz||syncingExam){bridge.flush();return}try{const next=await bridge.sync();if(!quiz&&!syncingExam){state=next.state;render()}}catch{}};
 addEventListener('online',refresh);document.addEventListener('visibilitychange',()=>{if(!document.hidden)refresh()});
}

function switchTab(t){if(quiz&&!confirm('진행 중인 시험 화면을 나갑니다. 제출하지 않은 응답은 저장되지 않습니다. 모의고사에서 노출된 문항은 다시 출제되지 않습니다. 나갈까요?'))return;endTracking();quiz=null;result=null;tab=t;render();window.scrollTo(0,0)}
nav.querySelectorAll('button').forEach(b=>b.onclick=()=>switchTab(b.dataset.tab));
function btn(label,id,cls=''){return `<button id="${id}" class="${cls}">${esc(label)}</button>`}
function title(k,h,sub){return `<div class="eyebrow">${esc(k)}</div><h1>${esc(h)}</h1><p class="hint">${esc(sub)}</p>`}
function badge(t){return `<span class="tag ${t==='복습 필요'?'warn':t==='시간차 독립 검증'?'ok':''}">${esc(t)}</span>`}
function warn(){return ctx.trial?`<p class="fine">시제품 · 문항은 교육 전문가 검수 전 예시입니다. 실제 성적·계정·운영 데이터와 연결되지 않습니다. 학습 활동은 이 기기의 통합 기록 시안으로 연결됩니다.${storageOK&&!trackingError?'':' 저장소 오류: 일부 기록이 누락되었을 수 있습니다.'}</p>`:`<p class="fine">개인 학습 베타 · 운영 계정의 학습 기록과 연결됩니다. 교사 최종 승인 전 보조 학습 자료이며 학교 성적과 무관합니다. <span id="syncStatus" role="status">${esc(syncStatus)}</span></p>`}
function scope(){return codes} // Default scope is the app's own study pack, never imported progress.
function render(){
 nav.hidden=!!quiz;nav.querySelectorAll('button').forEach(b=>b.classList.toggle('active',b.dataset.tab===tab));
 if(quiz){renderQuiz();return}if(result){renderResults();return}
 if(tab==='today')today();if(tab==='map')map();if(tab==='exam')exam();if(tab==='review')review();
}
function today(){const sc=scope(),daily=selectDaily(items,state,sc),done=state.attempts.filter(a=>a.at===day()&&a.mode==='practice');
 const unique=new Set(done.map(a=>a.itemId)).size;const progress=progressSummary(items,state,codes);
 app.innerHTML=title('TODAY · '+day(),'오늘의 학습 궤도','기록하지 않아도 시작할 수 있는 독립 학습. 앱 안의 응답으로 다음 공부를 추천합니다.')+
 `<section class="hero"><div class="row"><span class="kicker">통합과학 1 · 과학의 기초</span><span class="badge">개념팩 01</span></div><img class="hero-art" src="./assets/measurement.webp" alt="측정 기구 일러스트"><h1>${daily.length?'오늘의 복습':'오늘 복습 완료'}<br><em style="font-style:normal;color:var(--mint)">${daily.length?daily.length+'문항':'다음 복습 대기'}</em></h1><p>${state.attempts.length?'앱 안에서 답한 결과와 복습 시점으로 추천합니다.':'입력 없이 첫 단원 진단부터 시작합니다.'}</p><div class="grid"><div class="stat"><b>${unique}</b><span>오늘 응답 문항</span></div><div class="stat"><b>${daily.length?Math.max(3,daily.length)+'~'+Math.max(5,daily.length*2)+'분':'완료'}</b><span>예상 소요 (가이드)</span></div></div>${btn(daily.length?'바로 학습 진단':'다음 복습 보기','dailyBtn','primary')}<div class="spacer"></div>${btn('개념 먼저 학습','learnBtn','ghost')}<p><a href="../hub-preview/">통합 학습 기록 열기 ↗</a></p><div class="teach-entry"><div><strong>내가 선생님</strong><p class="hint">아빠에게 설명하고 10문항 도전하기</p></div><a href="./teach.html">시작 ↗</a></div>${warn()}</section>
 <div class="layout"><section class="card"><h2>내 학습 지도</h2><div class="grid"><div class="stat"><b>${progress.learned}/${progress.total}</b><span>개념 확인 기준</span></div><div class="stat"><b>${progress.verified}/${progress.total}</b><span>시간차 독립 검증</span></div></div><p class="hint">단원 내 4개 성취기준 기준. 미평가 → 개념 → 기본 → 응용 → 시간차 독립 검증. 반복 정답이나 개념 화면 열람만으로 단계 상승하지 않습니다.</p>${active.map(s=>{let st=conceptStatus(items,state,s.code);return `<div class="entry row"><span>${esc(s.topic)}</span>${badge(st.label)}</div>`}).join('')}${btn('전체 개념지도','mapBtn','ghost')}</section><section class="card"><h2>내신 준비</h2><p class="hint">시험 전에는 실제 시험 범위를 선택하고 미노출 문항으로 점검합니다. 평소에는 범위 설정이 필요 없습니다.</p>${btn('시험 대비로 이동','examBtn','ghost')}${ctx.trial&&records.length?`<details class="details"><summary>기존 학습 기록 연결 (선택)</summary><p class="hint">추후 기존 ORBIT 기록을 참고할 때만 사용할 가상 연결 화면입니다. 연결하지 않아도 전체 학습 기능이 작동하며, 실력 판정이나 추천 범위를 강제로 바꾸지 않습니다.</p>${records.map(r=>`<div class="entry"><div class="row"><div><h3>${r.mode} · ${r.label}</h3><p>${r.detail}</p></div>${badge(state.links[r.id]?'범위 확인':'미분류')}</div><select aria-label="${esc(r.label)} 학습 범위" id="link-${r.id}"><option value="">미분류 유지</option>${active.map(s=>`<option value="${esc(s.code)}" ${state.links[r.id]===s.code?'selected':''}>${esc(s.topic)}</option>`).join('')}</select></div>`).join('')}</details>`:''}</section></div>`;
 document.querySelector('#dailyBtn').onclick=()=>daily.length?start(daily,'practice'):switchTab('review');
 document.querySelector('#mapBtn').onclick=()=>switchTab('map');document.querySelector('#learnBtn').onclick=()=>switchTab('map');document.querySelector('#examBtn').onclick=()=>switchTab('exam');
 records.forEach(r=>document.querySelector('#link-'+r.id).onchange=e=>{if(e.target.value)state.links[r.id]=e.target.value;else delete state.links[r.id];save();today()})
}
const lessons={
 '10통과1-01-01':['물리량을 비교할 때 단위를 통일해야 한다. 1 μm = 10⁻⁶ m, 1 nm = 10⁻⁹ m이다.','크기 차이가 매우 큰 대상은 지수 표기로 비교할 수 있다. 10⁻⁶ m는 10⁻⁹ m보다 1,000배 길다.','광년은 시간 단위가 아니다. 빛이 진공에서 1년 동안 이동한 거리다.','1 ms=10⁻³ s, 1 μs=10⁻⁶ s. 원자시계는 원자의 특정 전이 주파수를 기준으로 시간을 측정한다. 레이저 왕복 시간으로 편도 거리를 구할 때는 이동 거리의 절반을 적용한다.'],
 '10통과1-01-02':['길이·질량·시간처럼 기준으로 정한 물리량이 기본량이다.','속력 = 이동 거리 ÷ 시간, 밀도 = 질량 ÷ 부피처럼 기본량으로 표현하는 물리량은 유도량이다.','예: 12 m를 4초에 이동하면 평균 속력은 3 m/s다.','SI 기본 단위 예: 길이 m, 질량 kg, 시간 s, 전류 A, 열역학적 온도 K. 질량 농도는 용질 질량/용액 부피로 표시할 수 있고, 유도량의 단위는 기본 단위를 조합하여 표현한다.'],
 '10통과1-01-03':['측정 표준은 대상을 같은 기준으로 비교하고 실험 결과를 재현하기 위해 필요하다.','여러 번 비슷한 값이 나와도 기준값과 멀 수 있다. 반복 측정의 일관성과 정확성은 서로 다르다.','직접 재기 어려운 길이는 여러 개를 모아 전체를 측정하고 개수로 나누어 간접적으로 구할 수 있다.','어림은 가정과 대표 자료를 이용하는 근삿값이다. 표시 분해능이 높다고 실제 정확도가 높은 것은 아니다. 공통 표준과 교정은 거래·과학 연구의 비교와 재현을 돕는다.'],
 '10통과1-01-04':['물리적 변화에 대한 값이 시간에 따라 연속적으로 변하면 아날로그 신호로 나타낼 수 있다.','센서로 감지한 값을 일정한 간격과 단계로 디지털화하면 저장·처리·전송이 편리하다.','측정 간격 사이의 변화 또는 센서 오차는 기록값만으로 확정할 수 없다.','디지털 변환은 시간 간격에 따라 값을 표본화하고 단계로 구분한다. 같은 부호라도 실제 값이 조금씩 다를 수 있다. 센서 자료 저장·전송과 자동 경보는 원격 관찰을 돕지만 오차, 연결 장애와 정보 손실을 고려해야 한다.']
};
function map(){let list=all.filter(s=>s.course===course&&(!search||[s.topic,s.unit,s.skill,...s.words.flat()].join(' ').includes(search.trim())));
 if(filter==='active')list=list.filter(s=>codes.includes(s.code));
 app.innerHTML=title('CONCEPT MAP','교과 개념지도','2022 개정 성취기준별 핵심 어휘와 역량. 문제은행은 첫 단원만 시범 제공.')+
 `<div class="card"><div class="grid"><div class="stat"><b>${all.length}</b><span>성취기준</span></div><div class="stat"><b>${all.reduce((a,s)=>a+s.words.length,0)}</b><span>핵심 어휘</span></div></div><label>과목<select id="course">${[...new Set(all.map(s=>s.course))].map(c=>`<option ${c===course?'selected':''}>${c}</option>`).join('')}</select></label><label>용어 또는 단원 검색<input type="text" id="search" value="${esc(search)}" placeholder="예: 광년, 밀도" /></label><div class="row"><strong>${list.length}개 성취기준</strong><button id="activeToggle">${filter==='active'?'전체 보기':'시범 단원만'}</button></div></div>`+
 list.map(s=>`<section class="card"><div class="eyebrow">${esc(s.unit)} · ${esc(s.code)}</div><div class="row wrap"><h2 style="margin:6px 0">${esc(s.topic)}</h2>${codes.includes(s.code)?badge(conceptStatus(items,state,s.code).label):'<span class="badge">자료만</span>'}</div><div class="tags"><span class="tag">${esc(s.skill)}</span></div><p class="hint">${esc(s.task)}</p>${lessons[s.code]?`<details class="details"><summary>핵심 개념 학습</summary><ul>${lessons[s.code].map(x=>`<li>${esc(x)}</li>`).join('')}</ul></details><button data-practice="${esc(s.code)}" class="ghost">이 개념 연습</button>`:''}<details class="details"><summary>핵심 어휘 ${s.words.length}개</summary>${s.words.map(w=>`<div class="term"><strong>${esc(w[0])}</strong><span>${esc(w[1])}</span></div>`).join('')}</details></section>`).join('')+(list.length?'':'<p class="empty">해당하는 개념이 없습니다.</p>')+warn();
 document.querySelector('#course').onchange=e=>{course=e.target.value;map()};document.querySelector('#search').onchange=e=>{search=e.target.value;map()};document.querySelector('#activeToggle').onclick=()=>{filter=filter==='active'?'all':'active';map()};app.querySelectorAll('[data-practice]').forEach(b=>b.onclick=()=>{const q=selectDaily(items,state,[b.dataset.practice],day(),4);if(q.length)start(q,'practice');else alert('오늘 새로운 연습 문항 또는 기한이 도래한 문항이 없습니다.')})
}
function exam(){let sc=state.scope??codes,available=pickExam(items,state,sc),history=state.exams.slice().reverse();
 app.innerHTML=title('EXAM MODE','내신 시험 대비','연습에서 노출하지 않은 문항으로 처음 보는 문제 해결을 확인합니다.')+
 `<section class="card"><h2>시험 범위 설정</h2><label>시험 날짜 (선택)<input id="examDate" type="date" value="${esc(state.examDate)}"></label><label>출제 범위 · 첫 단원</label>${active.map(s=>`<label class="check"><input type="checkbox" value="${esc(s.code)}" ${sc.includes(s.code)?'checked':''}>${esc(s.topic)}</label>`).join('')}<p class="hint">현재 미노출 모의고사 문항 ${available.length}개. 이전 시제품을 이미 본 문제는 독립 검증에 사용하지 않습니다. 실제 내신 난이도를 보장하지 않습니다.</p>${btn('미노출 모의고사 시작','mockBtn','primary')}${available.length?'':'<p class="hint">해당 범위의 새로운 시험 문항이 없습니다. 문항팩 확장이 필요합니다.</p>'}</section><section class="card"><h2>시험 기록</h2>${history.map(x=>`<div class="entry"><div class="row"><strong>${esc(x.date)} · ${x.itemIds.length}문항</strong><span class="tag">${x.correct}/${x.auto} 자동채점</span></div><p class="hint">서술형 ${x.written}개는 자기검토/교사 검수 필요</p><button data-report="${esc(x.id)}">시험 결과·해설 보기</button></div>`).join('')||'<div class="empty">아직 응시한 시험이 없습니다.</div>'}</section>${warn()}`;
 document.querySelector('#examDate').onchange=e=>{state.examDate=e.target.value;save()};
 app.querySelectorAll('input[type=checkbox]').forEach(c=>c.onchange=()=>{let selected=[...app.querySelectorAll('input[type=checkbox]:checked')].map(x=>x.value);state.scope=selected;save();exam()});
 document.querySelector('#mockBtn').disabled=!available.length;document.querySelector('#mockBtn').onclick=()=>start(available,'exam');
 app.querySelectorAll('[data-report]').forEach(b=>b.onclick=()=>{let e=state.exams.find(x=>x.id===b.dataset.report);result={mode:'exam',attempts:state.attempts.filter(x=>x.id.startsWith(e.id+':')),itemIds:e.itemIds};renderResults()})
}
function review(){const recs=items.filter(i=>i.pool==='practice').map(i=>({q:i,a:state.attempts.filter(a=>a.itemId===i.id&&a.mode==='practice').at(-1)})).filter(x=>x.a);
 const wrong=recs.filter(x=>x.a.correct===false),due=recs.filter(x=>x.a.due<=day()),written=recs.filter(x=>x.a.correct===null);
 app.innerHTML=title('REVIEW · EVIDENCE','취약점 복습','오답을 모두 옮겨 적지 않아도, 학습 결과를 다음 연습으로 연결합니다.')+
 `<section class="card"><div class="grid"><div class="stat"><b>${wrong.length}</b><span>최근 오답</span></div><div class="stat"><b>${due.length}</b><span>오늘 복습 도래</span></div></div>${btn('복습 시작','retry','primary')}<p class="hint">1·3·7일 간격의 초기 규칙. 같은 문항 반복 성공은 독립 문항 성공으로 계산하지 않습니다.</p></section>
 <section class="card"><h2>어디서 막혔을까?</h2>${wrong.map(({q,a})=>`<div class="entry"><div class="row wrap"><strong>${esc(byCode(q.standard_code).topic)}</strong>${badge(q.skill)}</div><p>${esc(q.prompt)}</p><p class="hint">다음 확인: ${a.due} · 응답: ${esc(a.answer)}</p></div>`).join('')||'<div class="empty">현재 기록된 최근 오답이 없습니다.</div>'}</section><section class="card"><h2>서술형 확인 ${written.length}개</h2><p class="hint">정답을 자동 단정하지 않습니다. 채점 요소를 보고 직접 확인하세요.</p>${written.map(({q,a})=>`<details class="details"><summary>${esc(byCode(q.standard_code).topic)}</summary><p>${esc(q.prompt)}</p><p>내 답: ${esc(a.answer)}</p><p class="answer">${esc(q.explanation_or_rubric)}</p></details>`).join('')}</section>${warn()}`;
 document.querySelector('#retry').disabled=!due.length;document.querySelector('#retry').onclick=()=>start(due.slice(0,8).map(x=>x.q),'practice')
}
async function start(qs,mode){if(!qs.length||syncingExam)return;
 if(mode==='exam'){state.exposedExam=[...new Set([...(state.exposedExam||[]),...qs.map(q=>q.id)])];
 if(!ctx.trial){syncingExam=true;const startButton=document.querySelector('#mockBtn');if(startButton)startButton.disabled=true;bridge.submitState(state);try{await bridge.sync()}catch(e){alert('시험 노출 기록을 동기화하지 못했어요. 다시 연결한 후 시도하세요. '+e.message);render();return}finally{syncingExam=false}}else save()}
 quiz={id:globalThis.crypto?.randomUUID?.()||Date.now()+'-'+Math.random(),mode,qs,index:0,answers:{},feedback:false};record(()=>{tracker=ctx.trial?trialLedger.createTracker(quiz.id):bridge.tracker(quiz.id);tracker.active(visible())});result=null;render();window.scrollTo(0,0)
}
function renderQuiz(){let q=quiz.qs[quiz.index],a=quiz.answers[q.id]??'',attempt=quiz.feedback?{correct:grade(q,a)}:null;
 const options=q.type==='choice'?q.options.map((x,i)=>`<button class="choice ${a===x?'selected':''}" data-answer="${esc(x)}" ${quiz.feedback?'disabled':''}><span class="num">${i+1}</span><span>${esc(x)}</span></button>`).join(''):q.type==='number'?`<label for="ans">숫자로 입력 (${esc(q.unit||'문제의 단위')})</label><input id="ans" type="text" inputmode="decimal" value="${esc(a)}" ${quiz.feedback?'disabled':''}>`:`<label for="ans">내 설명</label><textarea id="ans" ${quiz.feedback?'disabled':''}>${esc(a)}</textarea>`;
 app.innerHTML=`<div class="row"><span class="eyebrow">${quiz.mode==='exam'?'모의고사':'오늘 복습'} · ${quiz.index+1}/${quiz.qs.length}</span>${btn('나가기','quit','ghost')}</div><div class="progress"><div style="width:${(quiz.index+1)/quiz.qs.length*100}%"></div></div><section class="card"><div class="tags"><span class="tag">${esc(byCode(q.standard_code).topic)}</span><span class="tag">${esc(q.skill)}</span><span class="badge">${esc(q.difficulty)}</span></div><div class="question">${esc(q.prompt)}</div>${options}${quiz.feedback?`<div class="answer ${attempt.correct===false?'wrong':''}"><strong>${attempt.correct===null?'채점 요소 확인':attempt.correct?'정답':'다시 확인'}</strong><p>${esc(q.answer)}${q.unit?' '+esc(q.unit):''}</p>${esc(q.explanation_or_rubric)}</div>`:''}<div class="spacer"></div>${btn(quiz.mode==='exam'?(quiz.index===quiz.qs.length-1?'시험 제출':'다음 문제'):quiz.feedback?(quiz.index===quiz.qs.length-1?'복습 결과 보기':'다음 문제'):'답 확인','next','primary')}<p class="error" id="qError" hidden>답을 입력해 주세요.</p></section><p class="fine">${quiz.mode==='exam'?'제출 전 정답·해설은 표시하지 않습니다.':'서술형은 채점 요소를 표시하며 자동 점수를 부여하지 않습니다.'}</p>${!ctx.trial?`<p class="fine" role="status" id="syncStatus">${esc(syncStatus)}</p>`:''}`;
 app.querySelectorAll('[data-answer]').forEach(b=>b.onclick=()=>{quiz.answers[q.id]=b.dataset.answer;renderQuiz()});
 const input=document.querySelector('#ans');if(input)input.oninput=e=>{quiz.answers[q.id]=e.target.value};
 document.querySelector('#quit').onclick=()=>switchTab(tab);document.querySelector('#next').onclick=()=>{
 let value=quiz.answers[q.id];if(!String(value??'').trim()){document.querySelector('#qError').hidden=false;return}
 if(quiz.mode==='practice'&&!quiz.feedback){state=addAttempt(state,{id:quiz.id+':'+q.id,item:q,answer:value,correct:grade(q,value),mode:'practice'});queueAttempts([quiz.id+':'+q.id]);checkpoint();quiz.feedback=true;renderQuiz();return}
 if(quiz.index<quiz.qs.length-1){quiz.index++;quiz.feedback=false;renderQuiz();window.scrollTo(0,0);return}
 let id=quiz.id,qs=quiz.qs,mode=quiz.mode;
 if(mode==='exam'){if(!state.exams.some(e=>e.id===id)){for(const q of qs)state=addAttempt(state,{id:id+':'+q.id,item:q,answer:quiz.answers[q.id],correct:grade(q,quiz.answers[q.id]),mode});let aset=state.attempts.filter(x=>x.id.startsWith(id+':'));state.exams.push({id,date:day(),itemIds:qs.map(x=>x.id),correct:aset.filter(a=>a.correct===true).length,auto:aset.filter(a=>a.correct!==null).length,written:aset.filter(a=>a.correct===null).length});queueAttempts(qs.map(q=>id+':'+q.id))}}
 result={mode,attempts:state.attempts.filter(a=>a.id.startsWith(id+':')),itemIds:qs.map(q=>q.id)};endTracking();quiz=null;render();window.scrollTo(0,0)
 }
}
function renderResults(){nav.hidden=false;const a=result.attempts,correct=a.filter(x=>x.correct===true).length,auto=a.filter(x=>x.correct!==null).length,written=a.length-auto;
 app.innerHTML=title('SESSION COMPLETE',result.mode==='exam'?'모의고사 결과':'오늘 복습 결과','학습량 대신 확인한 이해를 기록합니다.')+
 `<section class="hero"><div class="grid"><div class="stat"><b>${correct}/${auto}</b><span>자동채점 정답</span></div><div class="stat"><b>${written}</b><span>서술형 확인 필요</span></div></div>${btn('오늘로 돌아가기','home','primary')}</section><section class="card"><h2>정답 및 해설</h2>${a.map(x=>{let q=itemBy(x.itemId);return `<details class="details"><summary>${x.correct===true?'✓':x.correct===false?'↻':'◇'} ${esc(byCode(q.standard_code).topic)} · ${esc(q.skill)}</summary><p>${esc(q.prompt)}</p><p>내 답: ${esc(x.answer)}</p><div class="answer ${x.correct===false?'wrong':''}">${esc(q.answer)}${q.unit?' '+esc(q.unit):''}<br>${esc(q.explanation_or_rubric)}</div></details>`}).join('')}</section>${btn('결과·해설 인쇄','print','ghost')}${warn()}<section class="paper"><h1>ORBIT MASTER · 결과 및 해설</h1><p>${correct}/${auto} 자동채점 · 서술형 ${written}개 검토 필요</p>${a.map((x,n)=>{let q=itemBy(x.itemId);return `<article><h3>${n+1}. ${esc(q.prompt)}</h3><p>응답: ${esc(x.answer)} / 정답: ${esc(q.answer)}${q.unit?' '+esc(q.unit):''}</p><p>${esc(q.explanation_or_rubric)}</p><hr></article>`}).join('')}</section>`;
 document.querySelector('#home').onclick=()=>switchTab('today');document.querySelector('#print').onclick=()=>window.print()
}
render();
