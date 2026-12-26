import {compareWeeks,expandMonth,freezeMonth,kstDay,mondayOf,datePlus} from './core.js';
import {orbitSession,readingLog} from '../ledger/core.js';
import {accountContext,accountGuard,rpc,request,unavailable} from '../shared/session.js';
import masterData from '../master/data.js';
import {progressSummary} from '../master/core.js';
const root=document.querySelector('#app'),nav=document.querySelector('#nav');
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const title=(k,h,t)=>`<div class="eyebrow">${k}</div><h1>${h}</h1><p class="hint">${t}</p>`;
const weekdays=['일','월','화','수','목','금','토'];
const minutes=s=>Math.round(s/60);
const notice=(s)=>`<p role="alert" class="notice">${esc(s)}</p>`;
let ctx;
try{ctx=await accountContext();accountGuard()}catch(e){nav.hidden=true;unavailable(root,e);throw e}
if(ctx.trial){document.querySelector('.preview').textContent='가상 데이터 시안';await import('../trial/hub-app.js')}else{
 document.querySelector('.preview').textContent='운영 학습 기록';
 let view=['report','schedule','reward'].includes(location.hash.slice(1))?location.hash.slice(1):'report',month=kstDay(Date.now()).slice(0,7),showPast=false,seq=0,schedule=null;
 let working=false;
 nav.querySelectorAll('button').forEach(b=>b.onclick=()=>{view=b.dataset.view;history.replaceState(null,'','#'+view);render();scrollTo(0,0)});
 // RLS is primary. Explicit owner filtration additionally protects accidental
 // broad read permissions and makes each page's requested scope visible.
 async function rows(table,query='select=*',order='created_at.desc,id.asc'){
  let all=[],page;
  do{page=await request('/rest/v1/'+table+'?'+query+'&user_id=eq.'+encodeURIComponent(ctx.owner)+'&limit=500&offset='+all.length+'&order='+order);if(!Array.isArray(page))throw Error(table+' 응답 형식 오류');all.push(...page)}while(page.length===500);
  return all;
 }
 async function report(seqId){
  const day=kstDay(Date.now()),start=mondayOf(day),previous=datePlus(start,-7),periodStart=previous+'T00:00:00+09:00';
  const sources=await Promise.allSettled([rpc('master_sync',{p_state:{},p_events:[]}),rows('study_sessions','select=id,subject,mode,started_at,ended_at,minutes,created_at&started_at=gte.'+encodeURIComponent(periodStart)),rows('bookleader_logs','select=id,data,created_at,updated_at'),rows('voca_battles','select=id,total,played_on,created_at'),rpc('master_teaching_status')]);
  if(seqId!==seq)return;
  const value=i=>sources[i].status==='fulfilled'?sources[i].value:null;
  const problems=sources.map((r,i)=>r.status==='rejected'?['MASTER','ORBIT','북리더','VOCA','설명 활동'][i]+': '+r.reason.message:null).filter(Boolean);
  const m=value(0),events=Array.isArray(m?.events)?m.events:[];
  for(const r of value(1)||[]){try{if(r.started_at)events.push(orbitSession(r,true))}catch{}}
  for(const r of value(2)||[]){try{if(/^\d{4}-\d\d-\d\d$/.test(r.data?.readDate||''))events.push(readingLog(r,true))}catch{}}
  const compare=compareWeeks(events,day),c=showPast?compare.previous:compare.current,from=showPast?compare.previousStart:compare.start,to=showPast?compare.previousComparisonEnd:day;
  const sorted=Object.entries(c.subjects).sort((a,b)=>b[1]-a[1]),max=Math.max(...Object.values(c.days),1);
  const battles=value(3)?.filter(b=>b.played_on>=from&&b.played_on<=to),teaching=value(4)?.history?.filter(h=>h.date>=from&&h.date<=to);
  const codes=[...new Set(masterData.items.map(q=>q.standard_code))],progress=m?progressSummary(masterData.items,m.state||{attempts:[]},codes,day):null;
  root.innerHTML=title('WEEKLY REVIEW','한 주의 학습 궤도','실제 계정 기록만 표시합니다. 다른 앱 활동·보상은 공부 시간에 포함하지 않습니다.')+
  (problems.length?notice(problems.join(' / ')+' · 연결되지 않은 항목은 합산하지 않습니다.'):'')+
  `<section class="hero"><div class="row"><span class="kicker">${from} ~ ${to}</span><span class="badge">동요일 비교</span></div><div class="grid"><div class="stat"><b>${m?minutes(c.measured)+'분':'연결 안 됨'}</b><span>MASTER 활동 추정</span></div><div class="stat"><b>${m?(compare.delta>=0?'+':'')+minutes(compare.delta)+'분':'—'}</b><span>전주 대비 증감</span></div></div><div class="seg"><button id="cur" class="${showPast?'':'active'}">이번 주</button><button id="prev" class="${showPast?'active':''}">전주</button></div><p class="hint">ORBIT 기록 ${value(1)?minutes(c.manualSeconds)+'분':'연결 안 됨'} (수동·현재 타이머 기록; 시간 구간 검증 전 합산 제외)</p><div class="spark">${Object.entries(c.days).map(([k,v])=>`<div><i style="height:${Math.max(2,Math.round(v/max*70))}px"></i>${k.slice(8)}일</div>`).join('')}</div></section>
  <div class="layout"><section class="card"><h2>과목별 학습 비중</h2>${sorted.map(([k,v])=>`<div class="subline"><span>${esc(k)}</span><strong>${Math.round(v/c.measured*100)}% · ${minutes(v)}분</strong></div><div class="bar"><span style="width:${v/c.measured*100}%"></span></div>`).join('')||'<p class="hint">활동 추정 기록이 없습니다.</p>'}<h3>별도 기록</h3>${Object.entries(c.manual).map(([k,v])=>`<div class="entry row"><span>${esc(k)}</span><b>${minutes(v)}분</b></div>`).join('')||'<p class="hint">수동 기록이 없습니다.</p>'}<p class="hint">과목 비중만으로 편향을 판정하지 않습니다.</p></section>
  <section class="card"><h2>인앱 학습 성과</h2><div class="entry row"><span>MASTER 응답 문항</span><span class="tag">${m?(c.modules.master?.items||0)+'개':'—'}</span></div><div class="entry row"><span>북리더 완독</span><span class="tag">${value(2)?(c.modules.bookleader?.books||0)+'권':'—'}</span></div><div class="entry row"><span>북리더 읽은 쪽</span><span class="tag">${value(2)?(c.modules.bookleader?.pages||0)+'쪽':'—'}</span></div><div class="entry row"><span>VOCA 대결 (계정 전체)</span><span class="tag">${battles?battles.length+'회':'—'}</span></div><p class="hint">VOCA 참여자별 학습 시간은 표시하지 않습니다. 북리더 과거 기록 시각은 독서 시간이 아닙니다.</p></section></div>
  <section class="card"><h2>MASTER 1단원</h2><p>${progress?'개념 확인 '+progress.learned+'/'+progress.total+' · 시간차 독립 검증 '+progress.verified+'/'+progress.total:'연결 안 됨'}</p><p class="hint">응답과 실제 이해도를 구분합니다. 시간은 최근 조작과 활성 화면을 기준으로 추정하며 독립 검증은 개인 학습 지표입니다.</p><a href="../master/">MASTER 학습 열기 ↗</a></section>
  <section class="card"><h2>내가 선생님 · 설명 활동</h2><div class="grid"><div class="stat"><b>${teaching?teaching.length+'회':'—'}</b><span>아빠 응시 완료</span></div><div class="stat"><b>${teaching?teaching.filter(h=>h.couponGranted).length+'장':'—'}</b><span>쿠폰 발급</span></div></div><p class="hint">아빠 성적·시간은 학습자의 성취도에 합산하지 않습니다.</p><a href="../master/teach.html">설명 활동 ↗</a></section>`;
  root.querySelector('#cur').onclick=()=>{showPast=false;render()};root.querySelector('#prev').onclick=()=>{showPast=true;render()}
 }
 async function rewards(seqId){
  const results=await Promise.allSettled([rows('voca_tickets','select=id,character_id,minutes,created_at'),rows('voca_ticket_uses','select=id,character_id,minutes,created_at'),rows('voca_characters','select=id,name,created_at'),rows('bookleader_coupons','select=id,status,issued_at','issued_at.desc,id.asc')]);
  if(seqId!==seq)return;
  const v=i=>results[i].status==='fulfilled'?results[i].value:null;
  const tickets=v(0),uses=v(1),chars=v(2),coupons=v(3);
  root.innerHTML=title('REWARDS','보상함','각 인앱의 실제 보상을 조회합니다. 서로 다른 보상 단위를 환산하거나 합치지 않습니다.')+
   `<section class="card"><h2>VOCA 자유시간</h2>${tickets&&uses&&chars?chars.map(c=>`<div class="entry row"><span>${esc(c.name)}</span><strong>${tickets.filter(t=>t.character_id===c.id).reduce((a,t)=>a+Number(t.minutes||0),0)-uses.filter(t=>t.character_id===c.id).reduce((a,t)=>a+Number(t.minutes||0),0)}분</strong></div>`).join('')||'<p class="hint">기록 없음</p>':notice('VOCA 보상 조회 실패: '+results.slice(0,3).filter(x=>x.status==='rejected').map(x=>x.reason.message).join(' / '))}<a href="../voca/#reward">VOCA 열기 ↗</a></section>
   <section class="card"><h2>북리더 · 내가 선생님 쿠폰</h2>${coupons?`<div class="grid"><div class="stat"><b>${coupons.filter(c=>c.status!=='used').length}장</b><span>사용 전</span></div><div class="stat"><b>${coupons.filter(c=>c.status==='used').length}장</b><span>사용 완료</span></div></div>`:notice('쿠폰 조회 실패: '+results[3].reason.message)}<p class="hint">MASTER 만점 쿠폰은 이 원장에서 조회됩니다.</p><a href="../bookleader/">기존 쿠폰함에서 확인·사용 ↗</a></section>`
 }
 async function loadSchedule(seqId){schedule=await rpc('orbit_schedule_get');if(seqId===seq)showSchedule()}
 function errorSchedule(s){const el=document.querySelector('#scheduleError');if(el)el.textContent=s}
 async function mutateSchedule(fn){if(working)return;working=true;const current=seq;let data=structuredClone(schedule);try{fn(data);const next=await rpc('orbit_schedule_save',{p_data:data,p_revision:schedule.revision});schedule=next;if(current===seq)showSchedule()}catch(e){if(current===seq)errorSchedule(e.message+' · 변경 사항은 저장되지 않았습니다. 새로고침 후 다시 시도해 주세요.')}finally{working=false}}
 function showSchedule(){
  if(!schedule)return;
  const {rules=[],exceptions=[],frozenByMonth={}}=schedule,frozen=frozenByMonth[month],occ=frozen?frozen.occurrences:expandMonth(month,rules,exceptions),active=occ.filter(x=>x.status!=='cancelled'),fixed=!!frozen;
  root.innerHTML=title('MONTHLY PLAN','월별 고정 학원 시간표','주간 수업주기는 자유롭게 설정합니다. 시급한 변동을 반영한 뒤 월별 확정할 수 있습니다.')+
   `<section class="card"><label>계획 월 <input type="month" id="month" value="${month}"></label><h2>기본 반복 일정</h2>${rules.map(r=>`<div class="entry row"><div><strong>${esc(r.title)}</strong><p class="hint">${esc(r.subject)} · ${r.weekdays.map(x=>weekdays[x]).join('·')} ${esc(r.start)}–${esc(r.end)}</p></div><button data-delete="${esc(r.id)}" ${fixed?'disabled':''}>삭제</button></div>`).join('')||'<p class="hint">등록한 반복 일정이 없습니다. 필요한 경우에만 추가해 주세요.</p>'}
   <form id="ruleForm"><h3>반복 일정 추가</h3><label>과목<input required name="subject" maxlength="30" placeholder="예: 통합과학"></label><label>수업명<input required name="title" maxlength="80" placeholder="예: 과학 학원"></label><fieldset><legend>반복 요일</legend>${weekdays.map((d,i)=>`<label style="display:inline-flex;align-items:center;gap:4px;margin:5px"><input type="checkbox" name="weekday" value="${i}">${d}</label>`).join('')}</fieldset><div class="row"><label>시작<input required type="time" name="start"></label><label>종료<input required type="time" name="end"></label></div><button class="primary" ${fixed?'disabled':''}>추가</button></form>
   <p class="notice">공휴일·학교 일정은 자동으로 휴강 처리하지 않습니다. 아래에서 직접 조정하세요. 예정 시간은 실제 학습 시간과 별개입니다.</p><div class="grid"><div class="stat"><b>${active.length}</b><span>예정·보강 수업</span></div><div class="stat"><b>${occ.length-active.length}</b><span>휴강</span></div></div>${fixed?'<span class="frozen">월 확정됨 · 기존 스냅샷은 유지</span>':'<button id="freeze" class="primary">이 달 일정 확정</button>'}<p class="error" role="alert" id="scheduleError"></p><button id="reloadSchedule">서버에서 새로고침</button></section>
   <section class="card"><h2>날짜별 일정</h2><div class="list">${occ.map(o=>`<div class="schedule"><div class="titlebar"><div><span class="date">${esc(o.date)} (${weekdays[new Date(o.date+'T12:00:00Z').getUTCDay()]})</span><p><strong>${esc(o.title)}</strong> · ${esc(o.start)}–${esc(o.end)}</p></div><span class="pill">${o.status==='cancelled'?'휴강':o.status==='moved'?'보강':'예정'}</span></div><div class="row wrap"><button data-toggle="${esc(o.key)}" ${fixed?'disabled':''}>${o.status==='planned'?'휴강 처리':'복구'}</button><button data-move="${esc(o.key)}" ${fixed?'disabled':''}>보강 날짜·시간</button></div></div>`).join('')||'<p class="hint">이 달의 일정이 없습니다.</p>'}</div><p id="moveSlot"></p></section>`;
  root.querySelector('#month').onchange=e=>{if(e.target.value){month=e.target.value;showSchedule()}};
  root.querySelector('#reloadSchedule').onclick=()=>render();
  root.querySelector('#ruleForm').onsubmit=e=>{e.preventDefault();if(fixed)return;const f=new FormData(e.target),rule={id:crypto.randomUUID(),subject:String(f.get('subject')).trim(),title:String(f.get('title')).trim(),weekdays:f.getAll('weekday').map(Number),start:f.get('start'),end:f.get('end')};if(!rule.subject||!rule.title||!rule.weekdays.length||rule.start>=rule.end){errorSchedule('과목·수업명·요일·시작/종료 시간을 확인해 주세요.');return}mutateSchedule(s=>s.rules.push(rule))};
  root.querySelectorAll('[data-delete]').forEach(b=>b.onclick=()=>{if(fixed||!confirm('반복 일정을 삭제할까요? 확정한 월 기록은 유지됩니다.'))return;mutateSchedule(s=>{s.rules=s.rules.filter(r=>r.id!==b.dataset.delete);s.exceptions=s.exceptions.filter(x=>!x.key.startsWith(b.dataset.delete+':'))})});
  root.querySelector('#freeze')?.addEventListener('click',()=>{if(confirm(month+' 일정을 확정하면 이 달 스냅샷은 변경할 수 없습니다. 확정할까요?'))mutateSchedule(s=>{s.frozenByMonth[month]=freezeMonth(month,s.rules,s.exceptions,new Date().toISOString())})});
  root.querySelectorAll('[data-toggle]').forEach(b=>b.onclick=()=>{if(fixed)return;mutateSchedule(s=>{const found=s.exceptions.find(x=>x.key===b.dataset.toggle);s.exceptions=s.exceptions.filter(x=>x.key!==b.dataset.toggle);if(!found)s.exceptions.push({key:b.dataset.toggle,status:'cancelled'})})});
  root.querySelectorAll('[data-move]').forEach(b=>b.onclick=()=>{if(fixed)return;const o=occ.find(x=>x.key===b.dataset.move);const slot=root.querySelector('#moveSlot');slot.innerHTML=`<form id="moveForm"><h3>보강 · ${esc(o.title)}</h3><label>날짜<input required name="date" type="date" value="${esc(o.date)}"></label><div class="row"><label>시작<input required name="start" type="time" value="${esc(o.start)}"></label><label>종료<input required name="end" type="time" value="${esc(o.end)}"></label></div><button class="primary">보강 저장</button><p id="moveError" role="alert"></p></form>`;slot.scrollIntoView({behavior:'smooth'});slot.querySelector('form').onsubmit=e=>{e.preventDefault();const f=new FormData(e.target);if(f.get('start')>=f.get('end')){slot.querySelector('#moveError').textContent='종료 시간은 시작 시간보다 늦어야 합니다.';return}mutateSchedule(s=>{s.exceptions=s.exceptions.filter(x=>x.key!==o.key);s.exceptions.push({key:o.key,status:'moved',date:f.get('date'),start:f.get('start'),end:f.get('end')})})}})
 }
 async function render(){
  const current=++seq;nav.querySelectorAll('button').forEach(b=>b.classList.toggle('active',b.dataset.view===view));root.innerHTML='<section class="card"><p>계정 기록을 불러오는 중…</p></section>';
  try{if(view==='report')await report(current);if(view==='reward')await rewards(current);if(view==='schedule')await loadSchedule(current)}catch(e){if(current===seq)root.innerHTML=notice(e.message)+'<button id="retry">다시 확인</button>';root.querySelector('#retry')?.addEventListener('click',render)}
 }
 render();
}
