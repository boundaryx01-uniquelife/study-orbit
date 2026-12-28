import data from './data.js';
import {hasWorksheet,lessonURL,workbookView} from './workbook.js';
import {accountContext,accountGuard,unavailable} from '../shared/session.js';
import {masterBridge} from '../shared/master-sync.js';
import {fresh,day,grade,shuffleChoices,addAttempt,selectDaily,pickExam,selectExam,conceptStatus,progressSummary,currentPracticeRecords,dueReviewRecords,historicalResultRows} from './core.js';
import * as studyCore from './core.js';
import {draftKey,newDraft,readDraft,writeDraft,removeDraft,unanswered,submission} from './exam-draft.js';
const KEY='orbit-master-rehearsal-v2';const app=document.querySelector('#app'),nav=document.querySelector('#nav');
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const all=data.curriculum,items=data.items,active=all.filter(s=>items.some(i=>i.standard_code===s.code)),codes=active.map(s=>s.code);
const byCode=c=>all.find(s=>s.code===c);const itemBy=id=>items.find(q=>q.id===id);const bankCounts=new Map(all.map(s=>[s.code,{practice:0,exam:0}]));for(const i of items){const c=bankCounts.get(i.standard_code);if(c&&Object.hasOwn(c,i.pool))c[i.pool]++}
const records=[];
let ctx,bridge,trialLedger,syncStatus='',syncingExam=false;
const statusMessage=message=>{syncStatus=message;let el=document.querySelector('#syncStatus');if(el)el.textContent=message};
try{ctx=await accountContext();accountGuard();if(ctx.trial){trialLedger=await import('../ledger/local.js');document.querySelector('.preview').textContent='시제품'}else {
 document.querySelector('.preview').textContent='학습 베타';bridge=masterBridge(ctx.owner,statusMessage);
}}catch(e){nav.hidden=true;unavailable(app,e);throw e}
let state=fresh();let storageOK=true;
if(ctx.trial){try{const raw=localStorage.getItem(KEY);if(!raw){const old=JSON.parse(localStorage.getItem('orbit-master-rehearsal-v1')||'{}');state.exposedExam=[...new Set([...(old.exposedExam||[]),...(old.attempts||[]).map(a=>a.itemId)])]}if(raw){let st=JSON.parse(raw);if(st.v===1&&Array.isArray(st.attempts)&&Array.isArray(st.exams)&&(st.scope===null||Array.isArray(st.scope))&&st.links)state=st}}catch{storageOK=false}}
else{try{state=(await bridge.sync()).state;}catch(e){nav.hidden=true;unavailable(app,e);throw e}}

let tracker=null,trackingError=false;let tab='today',quiz=null,result=null,course='통합과학1',search='',filter='all',examSize=10,reviewAll=false;
const examKey=draftKey(ctx.owner,ctx.trial);let draft=null,draftError='',draftBusy=false;
function loadDraft(){try{draft=readDraft(localStorage,examKey,items);draftError='';return draft}catch(e){draft=null;draftError=e.message;return null}}
loadDraft();
const requestedLesson=new URLSearchParams(location.search).get('lesson');
const currentLessonKey='orbit-master-current-lesson-'+(ctx.trial?'trial':encodeURIComponent(ctx.owner));
let savedLesson=null;try{savedLesson=localStorage.getItem(currentLessonKey)}catch{}
let currentLesson=active.find(s=>s.code===requestedLesson&&hasWorksheet(s.code))?.code
 || active.find(s=>s.code===savedLesson&&hasWorksheet(s.code))?.code
 || [...state.attempts].reverse().find(a=>a.mode==='practice'&&hasWorksheet(a.standard)&&codes.includes(a.standard))?.standard
 || codes.find(hasWorksheet);
if(requestedLesson===currentLesson)tab='learn';
 if(currentLesson)course=byCode(currentLesson)?.course||course;
const context=document.querySelector('#courseContext');
function setContext(list, fallbackCourse='통합과학1'){
 const unique=[...new Set(list)].map(byCode).filter(Boolean);
 const courseText=unique.length?[...new Set(unique.map(s=>s.course))].join(' / '):fallbackCourse;
 const unitText=unique.length?[...new Set(unique.map(s=>s.unit))].join(' / '):'전체 단원';
 const topicText=unique.length?unique.slice(0,2).map(s=>s.topic).join(' · ')+(unique.length>2?' 외 '+(unique.length-2)+'개':''):'소단원을 선택하세요';
 context.querySelector('strong').textContent=courseText;
 context.querySelector('span').textContent=unitText+' · '+topicText;
}
function updateContext(){
 if(quiz){setContext([quiz.qs[quiz.index].standard_code]);return}
 if(result){setContext([...result.itemIds.map(id=>itemBy(id)?.standard_code),...result.attempts.map(a=>a.standard)].filter(Boolean));return}
 if(tab==='learn'||tab==='today'){setContext(currentLesson?[currentLesson]:[]);return}
 if(tab==='exam'){setContext(state.scope??scope());return}
 if(tab==='map'){setContext([],course);return}
 setContext(codes);
}
function openWorksheet(code,explain=false){
 if(!hasWorksheet(code)||!codes.includes(code))return;
 if(quiz)return;
 result=null;currentLesson=code;course=byCode(code)?.course||course;try{localStorage.setItem(currentLessonKey,code)}catch{}tab='learn';render();
 if(explain)document.querySelector('#explain')?.scrollIntoView({block:'start'});else window.scrollTo(0,0);const heading=document.querySelector(explain?'#explain h2':'.wb-intro h1');if(heading){heading.tabIndex=-1;heading.focus({preventScroll:true})}
}
function renderLesson(){
 const standard=byCode(currentLesson),available=selectDaily(items,state,[currentLesson],day(),4);
 if(!standard||!hasWorksheet(standard.code)){map();return}
 const ordered=active.filter(s=>hasWorksheet(s.code)),pos=ordered.findIndex(s=>s.code===standard.code),previous=ordered[pos-1],next=ordered[pos+1];
 app.innerHTML=workbookView(standard,conceptStatus(items,state,standard.code),available.length)+`<section class="card wb-screen"><div class="row wrap"><strong>개념학습지 ${pos+1}/${ordered.length}</strong><span class="tag">${esc(standard.course)} · ${esc(standard.unit)}</span></div><div class="row wrap"><button id="prevWorksheet" ${previous?'':'disabled'}>‹ 이전 소단원</button><button id="nextWorksheet" class="primary" ${next?'':'disabled'}>다음 소단원 ${next?esc(next.topic):'완료'} ›</button></div><p class="hint">학습한 범위에 따라 다음 소단원을 직접 선택하세요. 다음 학습지로 이동한 것만으로 숙달되거나 학습 완료로 기록하지 않습니다.</p></section>`+warn();
 document.querySelector('#prevWorksheet').onclick=()=>previous&&openWorksheet(previous.code);
 document.querySelector('#nextWorksheet').onclick=()=>next&&openWorksheet(next.code);
 document.querySelector('#backMap').onclick=()=>switchTab('map');
 document.querySelector('#workbookPractice').onclick=()=>start(available,'practice',standard.code);
 const print=mode=>{document.body.dataset.workbookPrint=mode;window.print()};
 document.querySelector('#printWorkbook').onclick=()=>print('student');
 document.querySelector('#printWorkbookKey').onclick=()=>print('key');
}
window.addEventListener('afterprint',()=>delete document.body.dataset.workbookPrint);
function save(){if(!ctx.trial){bridge.submitState(state);bridge.flush();return}try{localStorage.setItem(KEY,JSON.stringify(state));storageOK=true}catch{storageOK=false}}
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
 const refresh=async()=>{if(quiz||syncingExam||draftBusy){bridge.flush();return}try{const next=await bridge.sync();if(!quiz&&!syncingExam&&!draftBusy){state=next.state;render()}}catch{}};
 addEventListener('online',refresh);document.addEventListener('visibilitychange',()=>{if(!document.hidden)refresh()});
}

function switchTab(t){if(quiz?.mode==='exam'){pauseExam(t);return}if(quiz&&!confirm('연습을 종료할까요? 이미 답 확인을 마친 문항은 기록되며, 확인하지 않은 답만 저장되지 않습니다.'))return;endTracking();quiz=null;result=null;tab=t;render();window.scrollTo(0,0)}
nav.querySelectorAll('button').forEach(b=>b.onclick=()=>switchTab(b.dataset.tab));
function btn(label,id,cls=''){return `<button id="${id}" class="${cls}">${esc(label)}</button>`}
function title(k,h,sub){return `<div class="eyebrow">${esc(k)}</div><h1>${esc(h)}</h1><p class="hint">${esc(sub)}</p>`}
function badge(t){return `<span class="tag ${t==='복습 필요'?'warn':t==='시간차 독립 검증'?'ok':''}">${esc(t)}</span>`}
function warn(){return ctx.trial?`<p class="fine">시제품 · 문항은 교육 전문가 검수 전 예시입니다. 실제 성적·계정·운영 데이터와 연결되지 않습니다. 학습 활동은 이 기기의 통합 기록 시안으로 연결됩니다.${storageOK&&!trackingError?'':' 저장소 오류: 일부 기록이 누락되었을 수 있습니다.'}</p>`:`<p class="fine">개인 학습 베타 · 운영 계정의 학습 기록과 연결됩니다. 교사 최종 승인 전 보조 학습 자료이며 학교 성적과 무관합니다. <span id="syncStatus" role="status">${esc(syncStatus)}</span></p>`}
function scope(){const current=byCode(currentLesson)||active[0];return active.filter(s=>s.course===current?.course&&s.unit===current?.unit).map(s=>s.code)}
// Group all prepared standards by subject+unit; keep selected and home unit open.
function groupedScope(list,selected,remaining){
 const groups=new Map();for(const s of list){const key=s.course+' · '+s.unit;(groups.get(key)||groups.set(key,[]).get(key)).push(s)}
 return [...groups].map(([key,ss])=>`<details class="details" ${ss.some(s=>selected.includes(s.code)||scope().includes(s.code))?'open':''}><summary>${esc(key)} · ${ss.filter(s=>selected.includes(s.code)).length}/${ss.length} 선택</summary>${ss.map(s=>`<label class="check"><input type="checkbox" value="${esc(s.code)}" ${selected.includes(s.code)?'checked':''}><span>${esc(s.topic)} <small>미노출 ${remaining.filter(q=>q.standard_code===s.code).length}</small></span></label>`).join('')}</details>`).join('')
}
function render(){
 updateContext();nav.hidden=!!quiz;nav.querySelectorAll('button').forEach(b=>{const current=b.dataset.tab===(tab==='learn'?'map':tab);b.classList.toggle('active',current);if(current)b.setAttribute('aria-current','page');else b.removeAttribute('aria-current')});
 if(quiz){renderQuiz();return}if(result){renderResults();return}
 if(tab==='today')today();if(tab==='map')map();if(tab==='learn')renderLesson();if(tab==='exam')exam();if(tab==='review')review();
}
function today(){const sc=scope(),daily=selectDaily(items,state,currentLesson?[currentLesson]:sc,day(),4),done=state.attempts.filter(a=>a.at===day()&&a.mode==='practice');
 const unique=new Set(done.map(a=>a.itemId)).size;const progress=progressSummary(items,state,sc);const current=byCode(currentLesson)||active[0];
 app.innerHTML=title('TODAY · '+day(),'오늘의 학습 궤도','개념학습지로 원리를 이해하고 확인 문제를 푼 뒤 아빠에게 설명하세요.')+
 `<section class="hero"><div class="row"><span class="kicker">${esc(current?.course||'통합과학')} · ${esc(current?.unit||'')}</span><span class="badge">개념학습</span></div><img class="hero-art" src="./assets/${current?.unit==='과학의 기초'?'measurement.webp':'logo.webp'}" alt="MASTER 학습 일러스트"><h1>개념학습 먼저<br><em style="font-style:normal;color:var(--mint)">${esc(byCode(currentLesson)?.topic||'첫 단원')}</em></h1><p>학습지 → 확인 문제 → 내가 선생님 → 같은 범위의 아빠 웹평가 순서입니다.</p><div class="grid"><div class="stat"><b>${unique}</b><span>오늘 응답 문항</span></div><div class="stat"><b>${daily.length?Math.max(3,daily.length)+'~'+Math.max(5,daily.length*2)+'분':'완료'}</b><span>예상 소요 (가이드)</span></div></div>${btn('현재 소단원 개념학습지 시작','learnBtn','primary')}<div class="spacer"></div>${btn(daily.length?'바로 복습 '+daily.length+'문항':'다음 복습 보기','dailyBtn','ghost')}<p><a href="../hub-preview/">통합 학습 기록 열기 ↗</a></p><div class="teach-entry"><div><strong>내가 선생님</strong><p class="hint">아빠에게 설명하고 10문항 도전하기</p></div><a href="./teach.html">시작 ↗</a></div>${warn()}</section>
 <div class="layout"><section class="card"><h2>내 학습 지도</h2><div class="grid"><div class="stat"><b>${progress.learned}/${progress.total}</b><span>개념 확인 기준</span></div><div class="stat"><b>${progress.verified}/${progress.total}</b><span>시간차 독립 검증</span></div></div><p class="hint">현재 단원 ${sc.length}개 성취기준 기준. 미평가 → 개념 → 기본 → 응용 → 시간차 독립 검증. 반복 정답이나 개념 화면 열람만으로 단계 상승하지 않습니다.</p>${active.filter(s=>sc.includes(s.code)).map(s=>{let st=conceptStatus(items,state,s.code);return `<div class="entry row"><span>${esc(s.topic)}</span>${badge(st.label)}${st.reviewNeeded&&!st.recentError?'<span class="tag">복습 도래</span>':''}</div>`}).join('')}${btn('전체 개념지도','mapBtn','ghost')}</section><section class="card"><h2>내신 준비</h2><p class="hint">시험 전에는 실제 시험 범위를 선택하고 미노출 문항으로 점검합니다. 평소에는 범위 설정이 필요 없습니다.</p>${btn('시험 대비로 이동','examBtn','ghost')}${ctx.trial&&records.length?`<details class="details"><summary>기존 학습 기록 연결 (선택)</summary><p class="hint">추후 기존 ORBIT 기록을 참고할 때만 사용할 가상 연결 화면입니다. 연결하지 않아도 전체 학습 기능이 작동하며, 실력 판정이나 추천 범위를 강제로 바꾸지 않습니다.</p>${records.map(r=>`<div class="entry"><div class="row"><div><h3>${r.mode} · ${r.label}</h3><p>${r.detail}</p></div>${badge(state.links[r.id]?'범위 확인':'미분류')}</div><select aria-label="${esc(r.label)} 학습 범위" id="link-${r.id}"><option value="">미분류 유지</option>${active.map(s=>`<option value="${esc(s.code)}" ${state.links[r.id]===s.code?'selected':''}>${esc(s.topic)}</option>`).join('')}</select></div>`).join('')}</details>`:''}</section></div>`;
 document.querySelector('#dailyBtn').onclick=()=>daily.length?start(daily,'practice',currentLesson):switchTab('review');
 document.querySelector('#mapBtn').onclick=()=>switchTab('map');document.querySelector('#learnBtn').disabled=!currentLesson;document.querySelector('#learnBtn').onclick=()=>openWorksheet(currentLesson);document.querySelector('#examBtn').onclick=()=>switchTab('exam');
 records.forEach(r=>document.querySelector('#link-'+r.id).onchange=e=>{if(e.target.value)state.links[r.id]=e.target.value;else delete state.links[r.id];save();today()})
}
function map(){setContext([],course);let list=all.filter(s=>s.course===course&&(!search||[s.topic,s.unit,s.skill,...s.words.flat()].join(' ').includes(search.trim())));
 if(filter==='active')list=list.filter(s=>codes.includes(s.code));
 app.innerHTML=title('CONCEPT MAP','교과 개념지도','2022 개정 성취기준별 핵심 어휘와 역량. 학습지 및 문제은행 제공 여부를 소단원마다 확인할 수 있습니다.')+
 `<div class="card"><div class="grid"><div class="stat"><b>${all.length}</b><span>성취기준</span></div><div class="stat"><b>${all.reduce((a,s)=>a+s.words.length,0)}</b><span>핵심 어휘</span></div></div><label>과목<select id="course">${[...new Set(all.map(s=>s.course))].map(c=>`<option ${c===course?'selected':''}>${c}</option>`).join('')}</select></label><label>용어 또는 단원 검색<input type="text" id="search" value="${esc(search)}" placeholder="예: 광년, 밀도" /></label><div class="row"><strong>${list.length}개 성취기준</strong><button id="activeToggle">${filter==='active'?'전체 보기':'시범 단원만'}</button></div></div>`+
 list.map(s=>`<section class="card"><div class="eyebrow">${esc(s.unit)} · ${esc(s.code)}</div><div class="row wrap"><h2 style="margin:6px 0">${esc(s.topic)}</h2>${codes.includes(s.code)?badge(conceptStatus(items,state,s.code).label):'<span class="badge">자료만</span>'}</div><div class="tags"><span class="tag">${esc(s.skill)}</span>${codes.includes(s.code)?`<span class="tag">연습 ${bankCounts.get(s.code).practice} · 시험 ${bankCounts.get(s.code).exam}</span>`:''}</div><p class="hint">${esc(s.task)}</p>${hasWorksheet(s.code)&&codes.includes(s.code)?`<button data-workbook="${esc(s.code)}" class="primary">개념학습지 열기</button><div class="spacer"></div><button data-practice="${esc(s.code)}" class="ghost">바로 확인 문제 풀기</button>`:codes.includes(s.code)?`<p class="hint">문제은행 제공 · 개념학습지 준비 중. 이미 배운 개념을 확인하거나 시험 대비에 활용할 수 있어요.</p><button data-practice="${esc(s.code)}" class="ghost">바로 확인 문제 풀기</button>`:'<p class="hint">핵심 어휘·성취기준만 제공 · 개념학습지 및 문제은행 준비 중.</p>'}<details class="details"><summary>핵심 어휘 ${s.words.length}개</summary>${s.words.map(w=>`<div class="term"><strong>${esc(w[0])}</strong><span>${esc(w[1])}</span></div>`).join('')}</details></section>`).join('')+(list.length?'':'<p class="empty">해당하는 개념이 없습니다.</p>')+warn();
 document.querySelector('#course').onchange=e=>{course=e.target.value;map()};document.querySelector('#search').onchange=e=>{search=e.target.value;map()};document.querySelector('#activeToggle').onclick=()=>{filter=filter==='active'?'all':'active';map()};app.querySelectorAll('[data-workbook]').forEach(b=>b.onclick=()=>openWorksheet(b.dataset.workbook));app.querySelectorAll('[data-practice]').forEach(b=>b.onclick=()=>{const q=selectDaily(items,state,[b.dataset.practice],day(),4);if(q.length)start(q,'practice',b.dataset.practice);else alert('오늘 새로운 연습 문항 또는 기한이 도래한 문항이 없습니다.')})
}
function exam(){
 loadDraft();if(draft||draftError){renderDraftEntry();return}
 let sc=(state.scope??scope()).filter(c=>codes.includes(c)),remaining=pickExam(items,state,codes),available=pickExam(items,state,sc),history=state.exams.slice().reverse(),total=items.filter(q=>q.pool==='exam'&&sc.includes(q.standard_code)).length;setContext(sc);
 const emptyScopes=sc.filter(c=>!available.some(q=>q.standard_code===c)),tooWide=sc.length>30;
 const sizes=[10,20,30].filter(n=>n<=available.length&&n>=sc.length);
 const fallback=available.length<10&&available.length>=sc.length?available.length:0;
 const size=sizes.includes(examSize)?examSize:(sizes[0]||fallback);
 const selected=emptyScopes.length||tooWide?[]:selectExam(items,state,sc,size);
 const profile=studyCore.examDifficultyProfile?.(selected);
 const distribution=profile&&selected.length?`<p class="hint">실제 난도: 기초 ${profile.actual['기초']} · 적용 ${profile.actual['적용']} · 전이 ${profile.actual['전이']}</p>${!profile.balanced?'<p class="hint">현재 문제은행 난도 구성이 목표(기초 30% · 적용 40% · 전이 30%)와 다릅니다. 기초가 부족하면 심화 점검으로 활용하세요. '+profile.shortages.map(x=>esc(x.difficulty+' '+x.missing+'문항 부족')).join(' · ')+'</p>':''}`:'';
 app.innerHTML=title('EXAM MODE','내신 시험 대비','연습에서 노출하지 않은 문항으로 처음 보는 문제 해결을 확인합니다.')+
 `<section class="card"><h2>시험 범위 설정</h2><label>시험 날짜 (선택)<input id="examDate" type="date" value="${esc(state.examDate)}"></label><label>출제 범위 · 준비된 소단원</label>${groupedScope(active,sc,remaining)}<label>시험 문항 수<select id="examSize" ${!sizes.length?'disabled':''}>${sizes.length?sizes.map(n=>`<option value="${n}" ${n===size?'selected':''}>${n}문항</option>`).join(''):`<option>${available.length?available.length+'문항 (잔여 점검)':'문항 없음'}</option>`}</select></label><p class="hint"><strong>선택 범위 시험 문항 ${total}개 · 미노출 ${available.length}개</strong><br>범위별 균형과 기초·적용·전이 난이도 비율을 우선합니다. 이미 노출된 문항과 같은 유형은 다시 출제하지 않습니다. 실제 내신 성적을 보장하지 않습니다.</p>${distribution}${btn(selected.length?'미노출 '+selected.length+'문항 '+(profile?.balanced?'모의고사':'심화 점검')+' 시작':'미노출 문항 없음','mockBtn','primary')}${emptyScopes.length?`<p class="hint">미노출 문항이 없는 범위: ${emptyScopes.map(c=>esc(byCode(c).topic)).join(' · ')}. 해당 소단원을 해제하거나 새 문항 등록 후 응시하세요.</p>`:tooWide?'<p class="hint">한 시험에 30개 이하 소단원을 선택하세요.</p>':!available.length?'<p class="hint">시험 범위를 선택하거나 새 문항 등록 후 응시하세요.</p>':''}</section><section class="card"><h2>시험 기록</h2>${history.map(x=>`<div class="entry"><div class="row"><strong>${esc(x.date)} · ${x.itemIds.length}문항</strong><span class="tag">${x.correct}/${x.auto} 자동채점</span></div><p class="hint">서술형 ${x.written}개는 자기검토/교사 검수 필요</p><button data-report="${esc(x.id)}">시험 결과·해설 보기</button></div>`).join('')||'<div class="empty">아직 응시한 시험이 없습니다.</div>'}</section>${warn()}`;
 document.querySelector('#examDate').onchange=e=>{state.examDate=e.target.value;save()};
 app.querySelectorAll('input[type=checkbox]').forEach(c=>c.onchange=()=>{let selected=[...app.querySelectorAll('input[type=checkbox]:checked')].map(x=>x.value);const key=c.value;state.scope=selected;save();exam();const next=[...app.querySelectorAll('input[type=checkbox]')].find(x=>x.value===key);if(next){next.closest('details').open=true;next.focus({preventScroll:true})}});
 document.querySelector('#examSize').onchange=e=>{examSize=Number(e.target.value);exam();document.querySelector('#examSize')?.focus({preventScroll:true})};
 document.querySelector('#mockBtn').disabled=!selected.length;document.querySelector('#mockBtn').onclick=()=>start(selected,'exam');
 app.querySelectorAll('[data-report]').forEach(b=>b.onclick=()=>{let e=state.exams.find(x=>x.id===b.dataset.report);if(!e)return;result={mode:'exam',attempts:state.attempts.filter(x=>x.id.startsWith(e.id+':')),itemIds:e.itemIds,recordedStats:{correct:e.correct,auto:e.auto,written:e.written}};renderResults()})
}
function review(){const sc=reviewAll?codes:scope(),recs=currentPracticeRecords(items,state,sc);
 const wrong=recs.filter(x=>x.a.correct===false),allDue=recs.filter(x=>typeof x.a.due==='string'&&x.a.due<=day()),due=dueReviewRecords(recs,day()),written=recs.filter(x=>x.a.correct===null);
 app.innerHTML=title('REVIEW · EVIDENCE','취약점 복습','오답을 모두 옮겨 적지 않아도, 학습 결과를 다음 연습으로 연결합니다.')+`<section class="card row wrap"><strong>${reviewAll?'전체 단원':'현재 학습 단원'}</strong><button id="reviewScope">${reviewAll?'현재 단원만':'전체 단원 보기'}</button></section>`+
 `<section class="card"><div class="grid"><div class="stat"><b>${wrong.length}</b><span>최근 오답</span></div><div class="stat"><b>${allDue.length}</b><span>오늘 복습 도래</span></div></div>${btn(due.length?'복습 '+due.length+'문항 시작':'복습 문항 없음','retry','primary')}<p class="hint">현재 문항 버전의 최신 응답을 기준으로, 기한이 도래한 오답을 우선합니다. 1·3·7일 간격의 초기 규칙이며 같은 가족의 반복 성공은 독립 문항 성공으로 계산하지 않습니다. 모의고사 오답은 시험 대비의 결과·해설에서 확인하세요.</p></section>
 <section class="card"><h2>어디서 막혔을까?</h2>${wrong.map(({q,a})=>`<div class="entry"><div class="row wrap"><strong>${esc(byCode(q.standard_code).topic)}</strong>${badge(q.skill)}</div><p>${esc(q.prompt)}</p><p class="hint">다음 확인: ${esc(a.due||'미정')} · 응답: ${esc(a.answer)}</p></div>`).join('')||'<div class="empty">현재 기록된 최근 오답이 없습니다.</div>'}</section><section class="card"><h2>서술형 확인 ${written.length}개</h2><p class="hint">정답을 자동 단정하지 않습니다. 채점 요소를 보고 직접 확인하세요.</p>${written.map(({q,a})=>`<details class="details"><summary>${esc(byCode(q.standard_code).topic)}</summary><p>${esc(q.prompt)}</p><p>내 답: ${esc(a.answer)}</p><p class="answer">${esc(q.explanation_or_rubric)}</p></details>`).join('')}</section>`+warn();
 document.querySelector('#reviewScope').onclick=()=>{reviewAll=!reviewAll;review();document.querySelector('#reviewScope').focus({preventScroll:true})};document.querySelector('#retry').disabled=!due.length;document.querySelector('#retry').onclick=()=>{const qs=due.map(x=>x.q),unique=[...new Set(qs.map(q=>q.standard_code))];start(qs,'practice',unique.length===1?unique[0]:null)}
}
function errorText(message){const el=document.querySelector('#qError')||document.querySelector('#draftError');if(el){el.hidden=false;el.textContent=message}else alert(message)}
function setDraft(next){
 draft=writeDraft(localStorage,examKey,items,next,draft?.rev??null);
 return draft;
}
const draftIds=d=>d.qs.map(q=>q.id);
const exposed=d=>draftIds(d).every(id=>state.exposedExam.includes(id));
function beginTracker(id){
 // A resumed sitting is a fresh active-time segment. Reusing the same ledger
 // event ID would restart its revision counter and overwrite earlier time.
 record(()=>{tracker=ctx.trial?trialLedger.createTracker(id):bridge.tracker(id);tracker.active(visible())});
}
function showExam(d){
 quiz={...d,mode:'exam',lessonCode:null,feedback:false};tab='exam';
 beginTracker(d.id+':'+crypto.randomUUID());result=null;render();window.scrollTo(0,0);
}
function restoreConflict(e){
 endTracking();quiz=null;tab='exam';loadDraft();draftError=draftError||e.message;render();
 // renderDraftEntry reloads the stored draft; show the actual error separately.
 errorText(e.message);
}
function renderDraftEntry(){
 nav.hidden=false;const d=draft;
 app.innerHTML=title('EXAM MODE','저장된 모의고사','시험 문제와 선택지 순서, 답안은 이 브라우저에 임시 저장됩니다. 한 브라우저에서 한 탭만 사용하세요. 다른 기기로 이동하면 이어 풀 수 없고, 여러 기기에서 동시에 시작하면 문항 중복을 방지할 수 없습니다.')+
 `<section class="card"><h2>${d?d.phase==='submitting'?'제출 확인 대기':'이어 풀 시험이 있어요':'시험 임시 저장 확인 필요'}</h2>${d?`<p>${d.qs.length}문항 · ${d.qs.length-unanswered(d).length}문항 응답 · ${d.index+1}번 문제</p>${btn(d.phase==='submitting'?'제출 다시 확인':'저장된 시험 이어 풀기','resumeExam','primary')}<div class="spacer"></div>${d.phase!=='submitting'?btn('시험 포기','abandonExam','ghost'):''}`:''}<p class="error" role="alert" id="draftError" ${draftError?'':'hidden'}>${esc(draftError)}</p><p class="hint">새 시험을 시작하려면 기존 시험을 완료하거나 포기하세요. 이미 노출된 문항은 포기 후에도 다시 미노출로 돌아가지 않습니다.</p>${!d&&draftError?btn('저장 내용 다시 확인','reloadDraft','primary')+btn('복구할 수 없는 임시 시험 삭제','discardBrokenDraft','ghost'):''}</section>`+warn();
 const resume=document.querySelector('#resumeExam');if(resume)resume.onclick=()=>resumeExam();
 const abandon=document.querySelector('#abandonExam');if(abandon)abandon.onclick=()=>abandonExam();
 const reload=document.querySelector('#reloadDraft');if(reload)reload.onclick=()=>{loadDraft();if(!draft&&draftError)errorText(draftError);else render()};
 const discard=document.querySelector('#discardBrokenDraft');if(discard)discard.onclick=()=>{if(!confirm('복구할 수 없는 임시 답안을 삭제할까요? 이미 노출된 문항은 다시 출제되지 않습니다.'))return;try{if(loadDraft()){render();return}localStorage.removeItem(examKey);draftError='';render()}catch(e){errorText(e.message)}};
}
async function reserveExam(){
 if(!draft)return false;
 if(!ctx.trial){
  // A prior network failure may have committed the immutable exposure batch.
  state=(await bridge.sync()).state;
  if(!exposed(draft)){
   const reserved={...state,exposedExam:[...new Set([...state.exposedExam,...draftIds(draft)])]};
   bridge.submitState(reserved);
   state=(await bridge.sync()).state;
  }
 }else{
  state={...state,exposedExam:[...new Set([...state.exposedExam,...draftIds(draft)])]};
  save();if(!storageOK)throw Error('시험 노출 기록을 이 기기에 저장하지 못했어요.');
 }
 if(!exposed(draft))throw Error('시험 노출 저장 확인에 실패했습니다. 같은 시험으로 다시 시도하세요.');
 return true;
}
async function resumeExam(){
 if(draftBusy||syncingExam)return;
 loadDraft();if(!draft){render();return}
 if(draft.phase==='submitting'){await completeExam();return}
 draftBusy=true;try{
  const d=draft;
  if(!await reserveExam())return;
  if(draft.id!==d.id)throw Error('시험 상태가 변경되었어요.');
  setDraft({...draft,phase:'active',paused:false});showExam(draft);
 }catch(e){restoreConflict(e)}finally{draftBusy=false}
}
function pauseExam(t='exam'){
 if(draftBusy)return;
 try{setDraft({...draft,paused:true});endTracking();quiz=null;result=null;tab=t;render();window.scrollTo(0,0)}
 catch(e){restoreConflict(e)}
}
function abandonExam(){
 if(draftBusy||!draft||draft.phase==='submitting')return;
 if(!confirm('시험을 포기할까요? 저장된 답안은 삭제되며 노출 문항은 복구되지 않습니다.'))return;
 try{removeDraft(localStorage,examKey,items,draft.id,draft.rev);draft=null;draftError='';endTracking();quiz=null;result=null;tab='exam';render()}
 catch(e){restoreConflict(e)}
}
function persistAnswer(q,value){
 if(draftBusy||draft?.phase!=='active')return false;
 try{setDraft({...draft,answers:{...draft.answers,[q.id]:String(value)}});quiz={...draft,mode:'exam',lessonCode:null,feedback:false};const status=document.querySelector('#examProgress');if(status)status.textContent=draft.qs.length-unanswered(draft).length+'/'+draft.qs.length+'문항 응답 · 미응답 '+unanswered(draft).length+'개';return true}
 catch(e){errorText('답안을 저장하지 못했어요. '+e.message);return false}
}
function examMove(index){
 if(draftBusy||draft?.phase!=='active'||!Number.isInteger(index)||index<0||index>=draft.qs.length)return;
 try{setDraft({...draft,index});quiz={...draft,mode:'exam',lessonCode:null,feedback:false};renderQuiz(true);window.scrollTo(0,0)}
 catch(e){restoreConflict(e)}
}
async function completeExam(){
 if(draftBusy||!draft)return;
 draftBusy=true;
 try{
  // Freeze answers/date and event timestamp before any write, so an interrupted
  // submit retries exactly the same immutable server records.
  if(draft.phase!=='submitting'){
   const n=unanswered(draft).length;if(n&&!confirm(n+'문항이 미응답입니다. 빈 답안도 포함해 제출할까요?'))return;
   const at=Date.now();setDraft({...draft,phase:'submitting',submittedAt:at,submittedDay:day(new Date(at))});
  }
  // Freeze all answer and navigation controls until server acknowledgement.
  app.querySelectorAll('button,input,textarea,select').forEach(el=>el.disabled=true);
  endTracking();
  if(!ctx.trial){
   state=(await bridge.sync()).state;
   if(!state.exams.some(e=>e.id===draft.id)){
    const previous=new Set(state.attempts.map(a=>a.id)),next=submission(state,draft);
    for(const a of next.attempts)if(a.id.startsWith(draft.id+':')&&!previous.has(a.id))bridge.attempt(a,draft.submittedAt);
    bridge.submitState(next);state=(await bridge.sync()).state;
   }
  }else{state=submission(state,draft);queueAttempts(draftIds(draft).map(id=>draft.id+':'+id));if(!storageOK)throw Error('시험 제출 결과를 이 기기에 저장하지 못했어요.')}
  if(!state.exams.some(e=>e.id===draft.id)||!draftIds(draft).every(id=>state.attempts.some(a=>a.id===draft.id+':'+id)))throw Error('시험 제출 확인에 실패했습니다. 같은 내용으로 다시 확인하세요.');
  const id=draft.id,ids=draftIds(draft);
  removeDraft(localStorage,examKey,items,id,draft.rev);draft=null;draftError='';
  result={mode:'exam',lessonCode:null,attempts:state.attempts.filter(a=>a.id.startsWith(id+':')),itemIds:ids};
  quiz=null;render();window.scrollTo(0,0);
 }catch(e){restoreConflict(e)}finally{draftBusy=false}
}
async function start(qs,mode,lessonCode=null){
 if(!qs.length||syncingExam||draftBusy)return;
 if(mode==='exam'){
  loadDraft();if(draft||draftError){tab='exam';render();return}
  syncingExam=true;const b=document.querySelector('#mockBtn');if(b)b.disabled=true;
  try{
   if(!ctx.trial)state=(await bridge.sync()).state;
   const eligible=new Set(pickExam(items,state,[...new Set(qs.map(q=>q.standard_code))]).map(q=>q.id));
   if(!qs.every(q=>eligible.has(q.id)))throw Error('다른 학습 기록이 반영되어 시험 문항이 변경되었습니다. 다시 선택하세요.');
   // Save a complete recoverable draft BEFORE reserving/exposing any questions.
   setDraft(newDraft(qs,crypto.randomUUID()));
   await reserveExam();
   setDraft({...draft,phase:'active'});showExam(draft);
  }catch(e){restoreConflict(e)}finally{syncingExam=false}
  return;
 }
 quiz={id:globalThis.crypto?.randomUUID?.()||Date.now()+'-'+Math.random(),mode,lessonCode,qs:shuffleChoices(qs),index:0,answers:{},feedback:false};beginTracker(quiz.id);result=null;render();window.scrollTo(0,0)
}
function renderQuiz(focusQuestion=false){updateContext();let q=quiz.qs[quiz.index],a=quiz.answers[q.id]??'',isExam=quiz.mode==='exam',attempt=quiz.feedback?{correct:grade(q,a)}:null;
 const options=q.type==='choice'?q.options.map((x,i)=>`<button class="choice ${a===x?'selected':''}" data-answer="${esc(x)}" aria-pressed="${a===x}" ${quiz.feedback?'disabled':''}><span class="num">${i+1}</span><span>${esc(x)}</span></button>`).join(''):q.type==='number'?`<label for="ans">숫자로 입력 (${esc(q.unit||'문제의 단위')})</label><input id="ans" type="text" maxlength="4000" inputmode="decimal" value="${esc(a)}" ${quiz.feedback?'disabled':''}>`:`<label for="ans">내 설명</label><textarea id="ans" maxlength="4000" ${quiz.feedback?'disabled':''}>${esc(a)}</textarea>`;
 app.innerHTML=`<div class="row"><span class="eyebrow">${quiz.mode==='exam'?'모의고사':'오늘 복습'} · ${quiz.index+1}/${quiz.qs.length}</span>${btn(isExam?'저장 후 나가기':'나가기','quit','ghost')}</div><div class="progress" role="progressbar" aria-label="문항 진행" aria-valuemin="0" aria-valuemax="${quiz.qs.length}" aria-valuenow="${quiz.index+1}"><div style="width:${(quiz.index+1)/quiz.qs.length*100}%"></div></div><section class="card"><div class="tags"><span class="tag">${esc(byCode(q.standard_code).topic)}</span><span class="tag">${esc(q.skill)}</span><span class="badge">${esc(q.difficulty)}</span></div><h2 class="question" id="quizQuestion" tabindex="-1">${esc(q.prompt)}</h2>${options}${quiz.feedback?`<div class="answer ${attempt.correct===false?'wrong':''}"><strong>${attempt.correct===null?'채점 요소 확인':attempt.correct?'정답':'다시 확인'}</strong><p>${esc(q.answer)}${q.unit?' '+esc(q.unit):''}</p>${esc(q.explanation_or_rubric)}</div>`:''}<div class="spacer"></div>${isExam?`<p class="hint" id="examProgress" role="status">${quiz.qs.length-unanswered(draft).length}/${quiz.qs.length}문항 응답 · 미응답 ${unanswered(draft).length}개</p><div class="row wrap"><button id="prev" class="ghost" ${quiz.index===0?'disabled':''}>이전 문제</button>${quiz.index<quiz.qs.length-1?btn('지금 제출','submitExam','ghost'):''}</div>`:''}${btn(quiz.mode==='exam'?(quiz.index===quiz.qs.length-1?'시험 제출':'다음 문제'):quiz.feedback?(quiz.index===quiz.qs.length-1?'복습 결과 보기':'다음 문제'):'답 확인','next','primary')}<p class="error" id="qError" role="alert" hidden>답을 입력해 주세요.</p></section><p class="fine">${quiz.mode==='exam'?'제출 전 정답·해설은 표시하지 않습니다.':'서술형은 채점 요소를 표시하며 자동 점수를 부여하지 않습니다.'}</p>${!ctx.trial?`<p class="fine" role="status" id="syncStatus">${esc(syncStatus)}</p>`:''}`;
 app.querySelectorAll('[data-answer]').forEach(b=>b.onclick=()=>{const value=b.dataset.answer,focused=document.activeElement===b;if(isExam){if(!persistAnswer(q,value))return}else quiz.answers[q.id]=value;renderQuiz();if(focused)[...app.querySelectorAll('[data-answer]')].find(x=>x.dataset.answer===value)?.focus({preventScroll:true})});
 const input=document.querySelector('#ans');if(input)input.oninput=e=>{if(isExam){if(!persistAnswer(q,e.target.value))e.target.value=draft.answers[q.id]??''}else quiz.answers[q.id]=e.target.value};
 if(isExam){document.querySelector('#prev').onclick=()=>examMove(quiz.index-1);const submit=document.querySelector('#submitExam');if(submit)submit.onclick=()=>completeExam()}
 document.querySelector('#quit').onclick=()=>switchTab(tab);document.querySelector('#next').onclick=()=>{
 if(isExam){if(quiz.index===quiz.qs.length-1)void completeExam();else examMove(quiz.index+1);return}
 let value=quiz.answers[q.id];if(!String(value??'').trim()){document.querySelector('#qError').hidden=false;return}
 if(quiz.mode==='practice'&&!quiz.feedback){state=addAttempt(state,{id:quiz.id+':'+q.id,item:q,answer:value,correct:grade(q,value),mode:'practice'});queueAttempts([quiz.id+':'+q.id]);checkpoint();quiz.feedback=true;renderQuiz();document.querySelector('#next')?.focus({preventScroll:true});return}
 if(quiz.index<quiz.qs.length-1){quiz.index++;quiz.feedback=false;renderQuiz(true);window.scrollTo(0,0);return}
 let id=quiz.id,qs=quiz.qs,mode=quiz.mode;

 result={mode,lessonCode:quiz.lessonCode,attempts:state.attempts.filter(a=>a.id.startsWith(id+':')),itemIds:qs.map(q=>q.id)};endTracking();quiz=null;render();window.scrollTo(0,0)
 }
 if(focusQuestion)document.querySelector('#quizQuestion')?.focus({preventScroll:true});
}
function renderResults(){updateContext();nav.hidden=false;const rows=historicalResultRows(items,result.attempts,result.itemIds),a=result.attempts,correct=result.recordedStats?.correct??a.filter(x=>x.correct===true).length,auto=result.recordedStats?.auto??a.filter(x=>x.correct!==null).length,written=result.recordedStats?.written??a.length-auto;
 const profile=result.mode==='exam'&&rows.length&&rows.every(x=>x.q)?studyCore.examDifficultyProfile(rows.map(x=>x.q)):null;
 const profileText=profile?'<p class="hint">'+(profile.balanced?'균형 모의고사':'난도 구성 차이가 있는 심화 점검')+' · 기초 '+profile.actual['기초']+' · 적용 '+profile.actual['적용']+' · 전이 '+profile.actual['전이']+'</p>':'';
 const missing=rows.filter(x=>!x.q).length,label=x=>byCode(x.a?.standard||x.q?.standard_code)?.topic||'기존 학습 문항',sig=x=>x.a?.correct===true?'✓':x.a?.correct===false?'↻':'◇',response=x=>x.a?esc(x.a.answer||'미응답'):'기록 없음';
 const details=rows.map(x=>`<details class="details"><summary>${sig(x)} ${esc(label(x))} · ${esc(x.q?.skill||x.a?.skill||'기존 기록')}</summary>${x.q?`<p>${esc(x.q.prompt)}</p>`:''}<p>내 답: ${response(x)}</p>${x.q?`<div class="answer ${x.a?.correct===false?'wrong':''}">${esc(x.q.answer)}${x.q.unit?' '+esc(x.q.unit):''}<br>${esc(x.q.explanation_or_rubric)}</div>`:`<p class="hint">${esc(x.reason)} · 현재 문항의 정답으로 당시 응답을 다시 판정하지 않습니다.</p>`}</details>`).join('');
 const paper=rows.map((x,n)=>`<article><h3>${n+1}. ${esc(x.q?.prompt||label(x))}</h3><p>응답: ${response(x)}${x.q?' / 정답: '+esc(x.q.answer)+(x.q.unit?' '+esc(x.q.unit):''):''}</p><p>${esc(x.q?.explanation_or_rubric||x.reason+' · 새 버전의 정답 미표시')}</p><hr></article>`).join('');
 app.innerHTML=title('SESSION COMPLETE',result.mode==='exam'?'모의고사 결과':'오늘 복습 결과','학습량 대신 확인한 이해를 기록합니다.')+
 `<section class="hero"><div class="grid"><div class="stat"><b>${correct}/${auto}</b><span>자동채점 정답</span></div><div class="stat"><b>${written}</b><span>서술형 확인 필요</span></div></div>${profileText}${result.lessonCode&&hasWorksheet(result.lessonCode)?btn('학습지를 보며 아빠에게 설명하기','explainBtn','primary')+btn('오늘로 돌아가기','home','ghost'):btn('오늘로 돌아가기','home','primary')}</section><section class="card"><h2>정답 및 해설</h2>${missing?`<p class="hint">${missing}개 기존 문항의 당시 해설을 복구할 수 없습니다. 저장된 응답과 결과는 유지합니다.</p>`:''}${details}</section>${btn('결과·해설 인쇄','print','ghost')}${warn()}<section class="paper"><h1>ORBIT MASTER · 결과 및 해설</h1><p>${correct}/${auto} 자동채점 · 서술형 ${written}개 검토 필요</p>${paper}</section>`;
 document.querySelector('#home').onclick=()=>switchTab('today');const explainBtn=document.querySelector('#explainBtn');if(explainBtn)explainBtn.onclick=()=>openWorksheet(result.lessonCode,true);document.querySelector('#print').onclick=()=>window.print()
}
if(draft?.phase==='active'&&!draft.paused){tab='exam';render();void resumeExam()}else if(draft||draftError){tab='exam';render()}else render();
if(tab==='learn'&&location.hash==='#explain')requestAnimationFrame(()=>document.querySelector('#explain')?.scrollIntoView({block:'start'}));
