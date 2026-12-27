import {compareWeeks,expandMonth,freezeMonth,kstDay,mondayOf,datePlus,weekday} from './core.js';
import {orbitSession,readingLog} from '../ledger/core.js';
import {accountContext,accountGuard,rpc,request,unavailable,readSession} from '../shared/session.js';
import masterData from '../master/data.js';
import {progressSummary} from '../master/core.js';
import {buildCalendar} from './calendar-core.js';
import {calendarMarkup,calendarPeriod,shiftCalendarDate} from './calendar-view.js';
import {PICKUP_LEADS,pickupLead,pickupForOccurrence,pickupRemindersForOccurrence,pickupStartLead,pickupWeekdays} from './pickup-core.js';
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
 let view=['home','report','schedule','reward','calendar'].includes(location.hash.slice(1))?location.hash.slice(1):'home',month=kstDay(Date.now()).slice(0,7),showPast=false,seq=0,schedule=null;
 let working=false,calendarMode='week',calendarFocus=kstDay(Date.now()),calendarData=null,calendarErrors={};
 // A use request is retained across refresh and replayed unchanged until the
 // server acknowledges it. An uncertain response must never generate a new ID.
 const rewardUseKey='orbit-reward-use-v1:'+ctx.owner;
 let rewardBusy=false,rewardFeedback='',rewardFeedbackError=false,rewardUse=null;
 const int=n=>Number.isSafeInteger(Number(n))&&Number(n)>=0?Number(n):0;
 const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
 try{const saved=JSON.parse(sessionStorage.getItem(rewardUseKey)||'null');
  if(saved&&uuid.test(saved.p_request_id)&&uuid.test(saved.p_character_id)&&Number.isInteger(saved.p_minutes)&&saved.p_minutes>=1&&saved.p_minutes<=600&&typeof saved.p_memo==='string'&&saved.p_memo.length<=80&&/^\d{4}-\d{2}-\d{2}$/.test(saved.p_used_on))rewardUse=saved;
 }catch{}
 function setRewardUse(body){rewardUse=body;try{if(body)sessionStorage.setItem(rewardUseKey,JSON.stringify(body));else sessionStorage.removeItem(rewardUseKey)}catch{}}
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
  <section class="card"><h2>월간·주간 학습 달력</h2><p class="hint">학원 예정 일정과 실제 기록을 날짜별로 확인하세요.</p><a href="#calendar" data-open-calendar>학습 달력 열기 ↗</a></section><div class="layout"><section class="card"><h2>과목별 학습 비중</h2>${sorted.map(([k,v])=>`<div class="subline"><span>${esc(k)}</span><strong>${Math.round(v/c.measured*100)}% · ${minutes(v)}분</strong></div><div class="bar"><span style="width:${v/c.measured*100}%"></span></div>`).join('')||'<p class="hint">활동 추정 기록이 없습니다.</p>'}<h3>별도 기록</h3>${Object.entries(c.manual).map(([k,v])=>`<div class="entry row"><span>${esc(k)}</span><b>${minutes(v)}분</b></div>`).join('')||'<p class="hint">수동 기록이 없습니다.</p>'}<p class="hint">과목 비중만으로 편향을 판정하지 않습니다.</p></section>
  <section class="card"><h2>인앱 학습 성과</h2><div class="entry row"><span>MASTER 응답 문항</span><span class="tag">${m?(c.modules.master?.items||0)+'개':'—'}</span></div><div class="entry row"><span>북리더 완독</span><span class="tag">${value(2)?(c.modules.bookleader?.books||0)+'권':'—'}</span></div><div class="entry row"><span>북리더 읽은 쪽</span><span class="tag">${value(2)?(c.modules.bookleader?.pages||0)+'쪽':'—'}</span></div><div class="entry row"><span>VOCA 대결 (계정 전체)</span><span class="tag">${battles?battles.length+'회':'—'}</span></div><p class="hint">VOCA 참여자별 학습 시간은 표시하지 않습니다. 북리더 과거 기록 시각은 독서 시간이 아닙니다.</p></section></div>
  <section class="card"><h2>MASTER 1단원</h2><p>${progress?'개념 확인 '+progress.learned+'/'+progress.total+' · 시간차 독립 검증 '+progress.verified+'/'+progress.total:'연결 안 됨'}</p><p class="hint">응답과 실제 이해도를 구분합니다. 시간은 최근 조작과 활성 화면을 기준으로 추정하며 독립 검증은 개인 학습 지표입니다.</p><a href="../master/">MASTER 학습 열기 ↗</a></section>
  <section class="card"><h2>내가 선생님 · 설명 활동</h2><div class="grid"><div class="stat"><b>${teaching?teaching.length+'회':'—'}</b><span>아빠 응시 완료</span></div><div class="stat"><b>${teaching?teaching.reduce((n,h)=>n+int(h.minutesGranted),0)+'분':'—'}</b><span>가르치기 보상 적립</span></div></div>${teaching?.some(h=>h.couponGranted)?'<p class="hint">과거 만점 쿠폰 '+teaching.filter(h=>h.couponGranted).length+'장 (기존 쿠폰함 별도 유지)</p>':''}<p class="hint">아빠 성적·시간은 학습자의 성취도에 합산하지 않습니다. 신규 만점 보상은 통합 자율시간 지갑에 적립됩니다.</p><div class="row wrap"><a href="../master/teach.html">설명 활동 ↗</a><a href="#reward" data-open-reward>보상함 ↗</a></div></section>`;
  root.querySelector('#cur').onclick=()=>{showPast=false;render()};root.querySelector('#prev').onclick=()=>{showPast=true;render()};root.querySelector('[data-open-calendar]')?.addEventListener('click',e=>{e.preventDefault();view='calendar';history.replaceState(null,'','#calendar');render();scrollTo(0,0)});root.querySelector('[data-open-reward]')?.addEventListener('click',e=>{e.preventDefault();view='reward';history.replaceState(null,'','#reward');render();scrollTo(0,0)})
 }
 const statusLabel={issued:'사용 가능',requested:'승인 대기',approved:'사용 승인',used:'사용 완료'};
 function setRewardFeedback(message,error=false){rewardFeedback=message;rewardFeedbackError=error;const r=root.querySelector('#rewardFeedback');if(r){r.textContent=message;r.classList.toggle('error',error)}}
 async function rewardAction(fn,success){
  if(rewardBusy)return;
  rewardBusy=true;
  const controls=[...root.querySelectorAll('button,input,select')].filter(el=>!el.disabled);
  controls.forEach(el=>{el.disabled=true});setRewardFeedback('서버에서 확인 중…');
  try{await fn();rewardFeedback=success;rewardFeedbackError=false}
  catch(e){rewardFeedback=e.message||String(e);rewardFeedbackError=true}
  finally{rewardBusy=false;
   if(view==='reward'){controls.forEach(el=>{el.disabled=false});await render()}
  }
 }
 async function useReward(body){
  // Preserve this exact request and payload when the response is lost.
  setRewardUse(body);
  try{await rpc('use_voca_ticket',body);setRewardUse(null)}
  catch(e){
   // These explicit server rejections happen after the idempotency check or
   // before a write, so the rejected request can be edited and resubmitted.
   if(/남은 자유시간이 부족|사용 시간은 1~600분|캐릭터를 찾을 수 없습니다/.test(e.message))setRewardUse(null);
   throw e;
  }
 }
 async function rewards(seqId){
  const results=await Promise.allSettled([rpc('orbit_reward_status'),rows('bookleader_coupons','select=id,issuer,label,status,issued_at','issued_at.desc,id.asc')]);
  if(seqId!==seq)return;
  const wallet=results[0].status==='fulfilled'?results[0].value:null,coupons=results[1].status==='fulfilled'?results[1].value:null;
  const valid=wallet&&Array.isArray(wallet.characters)&&Array.isArray(wallet.transactions);
  const chars=valid?wallet.characters:[],tx=valid?wallet.transactions:[],byId=id=>chars.find(c=>c.id===id),charName=id=>id===null?'받을 사람 미지정':byId(id)?.name||'캐릭터 기록';
  const pending=int(wallet?.pending_minutes),recipient=byId(wallet?.recipient_id),available=chars.filter(c=>!c.hidden),usable=chars.filter(c=>int(c.balance)>0),selectable=available.map(c=>`<option value="${esc(c.id)}" ${recipient?.id===c.id?'selected':''}>${esc(c.name)}</option>`).join('');
  const sourceTotal=kind=>tx.filter(t=>t.kind==='earn'&&t.source===kind).reduce((n,t)=>n+int(t.minutes),0);
  const ordered=[...tx].sort((a,b)=>String(b.date||'').localeCompare(String(a.date||'')));
  root.innerHTML=title('REWARDS','통합 보상함','VOCA 승리와 MASTER 설명 만점의 자율시간(기존 자유시간)을 한 지갑에서 관리합니다. 독서 쿠폰과 과거 쿠폰은 별도로 보관합니다.')+
   `<p id="rewardFeedback" class="${rewardFeedbackError?'error':'hint'}" role="status" aria-live="polite">${esc(rewardFeedback)}</p>`+
   (!valid?notice('시간 지갑을 불러오지 못했습니다. '+(results[0].status==='rejected'?results[0].reason.message:'응답 형식을 확인해 주세요.')):`
   <section class="hero reward-hero"><div class="row wrap"><div><span class="kicker">TIME WALLET</span><h2>자율시간 지갑</h2></div><span class="badge">캐릭터별 잔액</span></div><div class="grid"><div class="stat"><b>${sourceTotal('VOCA')}분</b><span>VOCA 적립 누계</span></div><div class="stat"><b>${sourceTotal('MASTER')}분</b><span>MASTER 적립 누계</span></div></div><p class="hint">아빠 설명 평가 10/10 → 학습자 자율시간 10분 · 한국 시간 기준 하루 1회.</p><p class="hint">분 단위 자율시간만 함께 관리하며 기존 독서 쿠폰은 자동 환산하지 않습니다.</p></section>
   <section class="card"><h2>1. 만점 보상을 받을 학습자</h2><p class="hint">지금 받는 사람: <strong>${recipient?esc(recipient.name)+(recipient.hidden?' (숨김)':''):'아직 미지정'}</strong></p>
   ${pending?`<div class="reward-pending"><strong>${pending}분 적립 대기</strong><p>학습자를 설정하면 대기 중인 MASTER 시간도 함께 지급됩니다.</p></div>`:''}
   ${available.length?`<form id="recipientForm"><label for="rewardRecipient">받을 사람 선택</label><select id="rewardRecipient" name="recipient" required><option value="" ${!recipient||recipient.hidden?'selected':''}>받을 사람을 직접 선택하세요</option>${selectable}</select><button type="submit" class="primary">${recipient?'받을 사람 지정·변경':'받는 학습자 지정'}</button></form>`:`<p class="hint">선택 가능한 캐릭터가 없습니다. VOCA에서 학습자 캐릭터를 만든 후 돌아오세요.</p><a href="../voca/#characters">캐릭터 관리 ↗</a>`}
   <p class="hint">받는 사람을 바꿔도 이미 적립한 시간은 원래 캐릭터 지갑에 남습니다.</p></section>
   <section class="card"><h2>2. 남은 시간 확인</h2>${chars.map(c=>`<div class="entry reward-character"><div class="row"><div><strong>${esc(c.name)}${recipient?.id===c.id?' <span class="tag ok">MASTER 수령</span>':''}</strong>${c.hidden?' <span class="tag">숨김</span>':''}<p class="hint">받은 시간 ${int(c.issued)}분 · 사용 ${int(c.used)}분</p></div><strong class="reward-balance">${int(c.balance)}분</strong></div></div>`).join('')||'<p class="hint">등록한 캐릭터가 없습니다.</p>'}</section>
   <section class="card"><h2>3. 자율시간 사용</h2>
   ${rewardUse?`<div class="reward-pending"><strong>확인하지 못한 사용 요청</strong><p>${esc(charName(rewardUse.p_character_id))} · ${rewardUse.p_minutes}분 · ${esc(rewardUse.p_used_on)}</p><p>같은 요청을 다시 확인하면 이미 사용한 경우에도 중복 차감하지 않습니다.</p><button type="button" id="rewardRetry" class="primary">이 요청 다시 확인</button></div>`:usable.length?`<form id="rewardUseForm"><label for="rewardUseChar">사용할 사람</label><select id="rewardUseChar" name="character" required><option value="">캐릭터 선택</option>${usable.map(c=>`<option value="${esc(c.id)}">${esc(c.name)}${c.hidden?' (숨김)':''} · ${int(c.balance)}분</option>`).join('')}</select><label for="rewardMinutes">사용 시간 (분)</label><input id="rewardMinutes" name="minutes" class="reward-number" type="number" inputmode="numeric" min="1" max="600" step="1" required disabled placeholder="1분부터"><div class="reward-quick" aria-label="빠른 시간 선택">${[5,10,15,30].map(n=>`<button type="button" data-reward-quick="${n}" disabled>${n}분</button>`).join('')}</div><p id="rewardUseLimit" class="hint">먼저 사용할 캐릭터를 선택하세요.</p><label for="rewardMemo">메모 (선택)</label><input name="memo" id="rewardMemo" type="text" maxlength="80" placeholder="예: 게임 15분"><button id="rewardUseBtn" class="primary" disabled>자율시간 사용</button></form>`:'<p class="hint">사용할 수 있는 잔액이 없습니다.</p>'}
   <p class="hint">시간은 1~600분 범위에서 잔액 이내로 사용합니다. 사용 기록을 취소하면 차감했던 시간이 돌아오며 내역은 남습니다.</p><a href="../voca/">VOCA 대결 열기 ↗</a></section>
   <section class="card"><div class="row wrap"><h2>자율시간 내역</h2><button type="button" id="rewardRefresh">새로고침</button></div>
   ${ordered.map(t=>`<div class="entry reward-tx"><div class="row"><div><div class="tags"><span class="tag ${t.kind==='earn'?'ok':''}">${esc(t.source)}</span>${t.canceled_at?'<span class="tag warn">취소됨</span>':t.pending||t.character_id===null?'<span class="tag warn">적립 대기</span>':''}</div><strong>${esc(charName(t.character_id))}</strong><p class="hint">${esc(t.date)}${t.memo?' · '+esc(t.memo):''}</p></div><strong class="${t.canceled_at?'reward-canceled':''}">${t.kind==='earn'?'+':'−'}${int(t.minutes)}분</strong></div>${t.kind==='use'&&!t.canceled_at?`<button type="button" class="ghost reward-cancel" data-reward-cancel="${esc(t.id)}">사용 취소</button>`:''}</div>`).join('')||'<p class="hint">아직 적립·사용 기록이 없습니다.</p>'}</section>`)+
   `<section class="card"><h2>북리더 · 기존 쿠폰함</h2>${coupons?'<div class="grid"><div class="stat"><b>'+coupons.filter(c=>c.status!=='used').length+'장</b><span>사용 전</span></div><div class="stat"><b>'+coupons.filter(c=>c.status==='used').length+'장</b><span>사용 완료</span></div></div>'+coupons.map(c=>`<div class="entry row reward-coupon"><div><span class="tag">${c.issuer==='master_teaching'?'MASTER 기존 쿠폰':'북리더'}</span><p><strong>${esc(c.label||'쿠폰')}</strong></p><p class="hint">${c.issued_at?esc(kstDay(c.issued_at)):''}</p></div><span class="tag ${c.status==='used'?'':'ok'}">${esc(statusLabel[c.status]||'상태 확인')}</span></div>`).join(''):notice('쿠폰 조회 실패: '+results[1].reason.message)}<p class="hint">북리더 쿠폰은 기존의 사용 요청 → 관리자 승인 → 도장 처리 절차를 유지합니다. 새 자율시간 지갑에서 임의로 바꾸거나 사용하지 않습니다.</p><a href="../bookleader/">북리더 보상 탭에서 확인·사용 ↗</a></section>`;
  const recipientForm=root.querySelector('#recipientForm');
  if(recipientForm)recipientForm.onsubmit=e=>{e.preventDefault();const id=new FormData(recipientForm).get('recipient'),c=available.find(x=>x.id===id);if(!c)return;const description=`${c.name}에게 앞으로 받을 MASTER 보상을 적립합니다.${pending?' 대기 중인 '+pending+'분도 지급됩니다.':''} 기존 잔액은 옮기지 않습니다. 지정할까요?`;if(!confirm(description))return;rewardAction(()=>rpc('orbit_reward_set_recipient',{p_character_id:id}),'받을 사람을 지정했습니다. 잔액을 확인하세요.')};
  const useForm=root.querySelector('#rewardUseForm');
  if(useForm){const select=useForm.querySelector('#rewardUseChar'),input=useForm.querySelector('#rewardMinutes'),submit=useForm.querySelector('#rewardUseBtn'),limit=useForm.querySelector('#rewardUseLimit'),quick=[...useForm.querySelectorAll('[data-reward-quick]')];
   function updateUse(){const c=usable.find(x=>x.id===select.value),max=c?Math.min(600,int(c.balance)):0;input.max=String(max||600);input.disabled=!max;submit.disabled=!max;quick.forEach(b=>{b.disabled=!max||Number(b.dataset.rewardQuick)>max});if(c){limit.textContent=`${c.name} 잔여 ${int(c.balance)}분 · 한 번에 최대 ${max}분`;if(Number(input.value)>max)input.value=''}else{limit.textContent='먼저 사용할 캐릭터를 선택하세요.';input.value=''}}
   select.onchange=updateUse;quick.forEach(b=>{b.onclick=()=>{input.value=b.dataset.rewardQuick}});updateUse();
   useForm.onsubmit=e=>{e.preventDefault();if(rewardBusy||rewardUse)return;const f=new FormData(useForm),c=usable.find(x=>x.id===f.get('character')),m=Number(f.get('minutes')),memo=String(f.get('memo')||'').trim();if(!c||!Number.isInteger(m)||m<1||m>Math.min(600,int(c.balance))||memo.length>80){setRewardFeedback('캐릭터, 잔액 이내의 시간과 메모를 확인하세요.',true);return}if(!confirm(`${c.name}의 자율시간 ${m}분을 사용하시겠어요? 남은 시간 ${int(c.balance)-m}분`))return;const body={p_request_id:crypto.randomUUID(),p_character_id:c.id,p_minutes:m,p_memo:memo,p_used_on:kstDay(Date.now())};rewardAction(()=>useReward(body),`${m}분 사용했습니다.`)}
  }
  root.querySelector('#rewardRetry')?.addEventListener('click',()=>{if(!rewardUse||rewardBusy)return;const body=rewardUse;if(confirm('이전과 같은 사용 요청을 다시 확인할까요?'))rewardAction(()=>useReward(body),'사용 요청 확인을 마쳤습니다.')});
  root.querySelectorAll('[data-reward-cancel]').forEach(b=>{b.onclick=()=>{const t=tx.find(x=>x.id===b.dataset.rewardCancel&&x.kind==='use'&&!x.canceled_at);if(!t||!confirm(`${charName(t.character_id)}의 ${int(t.minutes)}분 사용 기록을 취소할까요? 시간이 돌아오고 취소된 내역은 남습니다.`))return;rewardAction(()=>rpc('cancel_voca_ticket_use',{p_use_id:t.id}),'사용을 취소하고 시간을 복구했습니다.')}});
  root.querySelector('#rewardRefresh')?.addEventListener('click',()=>render());
 }
 // Calendar has only read-only source requests. Missing/malformed responses
 // remain individually unavailable instead of being counted as zero.
 async function loadCalendar(seqId){
  const specs=[
   ['master',rpc('master_sync',{p_state:{},p_events:[]}),v=>Array.isArray(v?.events),v=>v.events],
   ['orbit',rows('study_sessions','select=id,subject,mode,started_at,ended_at,minutes,created_at'),Array.isArray,v=>v],
   ['bookleader',rows('bookleader_logs','select=id,data,created_at,updated_at'),Array.isArray,v=>v],
   ['voca',rows('voca_battles','select=id,total,played_on,created_at'),Array.isArray,v=>v],
   ['teaching',rpc('master_teaching_status'),v=>Array.isArray(v?.history),v=>v.history],
   ['rewards',rpc('orbit_reward_status'),v=>Array.isArray(v?.transactions),v=>v.transactions],
   ['rewardCoupons',rows('bookleader_coupons','select=id,issuer,label,issued_at','issued_at.desc,id.asc'),Array.isArray,v=>v],
   ['schedule',rpc('orbit_schedule_get'),v=>Array.isArray(v?.rules)&&Array.isArray(v?.exceptions)&&v.frozenByMonth&&typeof v.frozenByMonth==='object'&&!Array.isArray(v.frozenByMonth),v=>v],
  ];
  const response=await Promise.allSettled(specs.map(spec=>spec[1]));
  if(seqId!==seq)return;
  calendarErrors={};const data={};
  specs.forEach(([key,,valid,pick],i)=>{const r=response[i];if(r.status==='fulfilled'&&valid(r.value)){data[key]=pick(r.value)}else{calendarErrors[key]=r.status==='rejected'?r.reason?.message||String(r.reason):'응답 형식 오류';data[key]=key==='schedule'?null:[]}});
  calendarData={events:data.master,sessions:data.orbit,reading:data.bookleader,battles:data.voca,teaching:data.teaching,rewards:data.rewards,rewardCoupons:data.rewardCoupons,schedule:data.schedule,curriculum:masterData.curriculum};
  if(view==='home')showDashboard();else showCalendar();
 }
 function showDashboard(){
  if(!calendarData||view!=='home')return;
  const today=kstDay(Date.now()),tomorrow=datePlus(today,1);
  const args={...calendarData,start:today,end:tomorrow};
  let byDay;
  try{byDay=buildCalendar(args)}catch(e){if(!args.schedule)throw e;calendarErrors.schedule=e?.message||'일정 형식 오류';calendarData.schedule=null;byDay=buildCalendar({...args,schedule:null})}
  const day=byDay[today],next=byDay[tomorrow],errors=calendarErrors;
  const dateLabel=today.slice(0,4)+'년 '+Number(today.slice(5,7))+'월 '+Number(today.slice(8))+'일 '+weekdays[weekday(today)]+'요일';
  const timeText=(value,known,failed)=>failed?'조회 불가':known?(value>0&&value<1?'1분 미만':Math.round(value)+'분'):'기록 없음';
  const plans=(d,label)=>`<div class="hub-plan-day"><h3>${label}</h3>${errors.schedule?'<p class="hub-empty">일정 조회 불가</p>':d.planned.length?d.planned.map(o=>`<div class="hub-plan ${o.status==='cancelled'?'hub-plan-cancelled':''}"><span><strong>${esc(o.subject||o.title)}</strong>${o.title&&o.title!==o.subject?'<small>'+esc(o.title)+'</small>':''}</span><span><b>${esc(o.start)}–${esc(o.end)}</b>${o.status==='moved'?'<small>보강</small>':o.status==='cancelled'?'<small>휴강</small>':''}</span></div>`).join(''):'<p class="hub-empty">학원 일정 없음</p>'}</div>`;
  const names=[...new Set(day.actual.filter(a=>!errors[a.source]).map(a=>a.source==='orbit'||a.source==='master'?a.subject||'학습':a.source==='bookleader'?'독서':a.source==='voca'?'영어 단어 대결':a.source==='teaching'?'아빠 평가':'' ).filter(Boolean))];
  const rewardKnown=!errors.rewards,earned=day.earnedMinutes-day.pendingMinutes,assessKnown=!errors.master&&!errors.voca&&!errors.teaching,assessment=day.masterExamEvents||day.vocaBattles||day.teachingAttempts;
  const quick=(view,icon,label,desc)=>`<button type="button" class="hub-quick" data-hub-go="${view}"><span class="hub-quick-icon" aria-hidden="true">${icon}</span><span><strong>${label}</strong><small>${desc}</small></span><span class="hub-arrow" aria-hidden="true">›</span></button>`;
  root.innerHTML=`<div class="hub-dashboard"><section class="hub-welcome"><div><span class="eyebrow">YOUR STUDY ORBIT</span><p class="hub-date">${esc(dateLabel)}</p><h1>오늘의 학습 궤도</h1><p>일정과 기록을 한곳에서 확인하세요.</p></div><img src="../img/logo.webp" alt="" class="hub-logo"></section>
  ${Object.values(errors).some(Boolean)?'<p class="notice hub-notice" role="alert">일부 기록을 불러오지 못했습니다. 조회되지 않은 항목은 기록 없음으로 처리하지 않습니다.</p>':''}
  <div class="hub-dashboard-grid"><section class="hub-dashboard-card hub-schedule-card"><div class="hub-section-head"><h2>오늘 · 내일 학원</h2><button type="button" class="hub-inline" data-hub-go="schedule">일정 수정 ›</button></div>${plans(day,'오늘')}${plans(next,'내일')}</section>
  <section class="hub-dashboard-card"><div class="hub-section-head"><h2>오늘 학습 기록</h2><button type="button" class="hub-inline" data-hub-go="calendar">달력 보기 ›</button></div><div class="hub-time-grid"><div><small>ORBIT 기록</small><strong>${timeText(day.manualMinutes,day.manualKnown>0,errors.orbit)}</strong></div><div><small>MASTER 활동 추정</small><strong>${timeText(day.measuredMinutes,day.measuredMinutes>0,errors.master)}</strong></div></div><div class="hub-activity-tags">${names.map(n=>'<span>'+esc(n)+'</span>').join('')||'<p class="hub-empty">'+(Object.values(errors).some(Boolean)?'확인된 활동 없음':'아직 기록된 활동 없음')+'</p>'}</div><div class="hub-mini-stats"><span>📝 평가 <b>${assessment?'기록 있음':assessKnown?'없음':'조회 불가'}</b></span><span>🎁 오늘 적립 <b>${rewardKnown?earned+'분':'조회 불가'}</b></span></div>${rewardKnown&&day.pendingMinutes?'<p class="hint">보상 '+day.pendingMinutes+'분 적립 대기</p>':''}<p class="hint">기록 시간과 추정 시간은 합산하지 않습니다.</p></section></div>
  <section class="hub-dashboard-card"><div class="hub-section-head"><h2>학습 관리</h2><span class="hint">원하는 기능으로 이동</span></div><div class="hub-quick-grid">${quick('calendar','▦','학습 달력','주간·월간 일정과 기록')}${quick('report','▥','주간 리포트','학습량과 과목별 변화')}${quick('schedule','◷','학원 일정','반복 일정·휴강·픽업')}${quick('reward','◇','통합 보상함','자율시간과 기존 쿠폰')}</div></section>
  <section class="hub-dashboard-card"><div class="hub-section-head"><h2>학습 앱</h2></div><div class="hub-app-grid"><a href="../master/"><img src="../master/icon.svg" alt=""><strong>MASTER</strong><small>과학 개념·평가</small></a><a href="../voca/"><img src="../img/tabs/battle.webp" alt=""><strong>VOCA</strong><small>단어 학습</small></a><a href="../bookleader/"><img src="../img/tabs/books.webp" alt=""><strong>BookLeader</strong><small>독서 기록</small></a></div></section></div>`;
  root.querySelectorAll('[data-hub-go]').forEach(b=>b.onclick=()=>{view=b.dataset.hubGo;if(view==='calendar'){calendarMode='week';calendarFocus=today}history.replaceState(null,'','#'+view);render();scrollTo(0,0)});
 }
 function openScheduleFor(target){
  if(!/^\d{4}-(0[1-9]|1[0-2])$/.test(target))return;
  month=target;view='schedule';history.replaceState(null,'','#schedule');render();scrollTo(0,0)
 }
 function showCalendar(scrollDetail=false){
  if(!calendarData||view!=='calendar')return;
  const range=calendarPeriod(calendarMode,calendarFocus),args={...calendarData,...range};
  let byDay;
  try{byDay=buildCalendar(args)}
  catch(e){if(!args.schedule)throw e;calendarErrors.schedule=e?.message||'일정 형식 오류';calendarData.schedule=null;byDay=buildCalendar({...args,schedule:null})}
  // Pickup preference is current metadata, not part of immutable occurrences.
  // Attach it only to the transient view, never to a saved month snapshot.
  const currentRules=calendarData.schedule?.rules||[];
  for(const day of Object.values(byDay))day.planned=day.planned.map(o=>({...o,pickupAlerts:pickupRemindersForOccurrence(o,currentRules)}));
  root.innerHTML=calendarMarkup({byDay,focus:calendarFocus,mode:calendarMode,errors:calendarErrors,showDetail:scrollDetail});
  const change=fn=>{fn();showCalendar()};
  root.querySelector('#calendarMonth').onclick=()=>change(()=>calendarMode='month');
  root.querySelector('#calendarWeek').onclick=()=>change(()=>calendarMode='week');
  root.querySelector('#calendarPrev').onclick=()=>change(()=>calendarFocus=shiftCalendarDate(calendarMode,calendarFocus,-1));
  root.querySelector('#calendarNext').onclick=()=>change(()=>calendarFocus=shiftCalendarDate(calendarMode,calendarFocus,1));
  root.querySelector('#calendarToday').onclick=()=>change(()=>calendarFocus=kstDay(Date.now()));
  root.querySelectorAll('[data-calendar-day]').forEach(b=>b.onclick=()=>{calendarFocus=b.dataset.calendarDay;showCalendar(true)});
  root.querySelector('#calendarSchedule').onclick=()=>openScheduleFor(calendarFocus.slice(0,7));
  root.querySelector('#calendarScheduleTop')?.addEventListener('click',()=>openScheduleFor(calendarFocus.slice(0,7)));
  root.querySelectorAll('[data-calendar-origin]').forEach(b=>b.onclick=()=>openScheduleFor(b.dataset.calendarOrigin));
  root.querySelector('#calendarRefresh').onclick=()=>render();
  root.querySelector('#calendarRetry')?.addEventListener('click',render);
  if(scrollDetail)root.querySelector('#calendarDayDetails')?.scrollIntoView({behavior:'smooth',block:'start'});
 }
 const preferredPickupDays=[0,2,4,6];
 const pickupChoice=value=>value==='off'?null:typeof value==='string'&&/^\d+$/.test(value)&&Number.isSafeInteger(Number(value))&&Number(value)>=0&&Number(value)<=120?Number(value):null;
 const pickupOptions=(lead,kind='end')=>{const text=kind==='start'?'시작':'종료';return '<option value="off" '+(lead===null?'selected':'')+'>알림 없음</option>'+(lead!==null&&!PICKUP_LEADS.includes(lead)?[...PICKUP_LEADS,lead].sort((a,b)=>a-b):PICKUP_LEADS).map(n=>`<option value="${n}" ${lead===n?'selected':''}>${n===0?text+' 시각(0분 전)':text+' '+n+'분 전'}</option>`).join('')};
 const normalizeDays=days=>[...new Set(days.filter(d=>Number.isInteger(d)&&d>=0&&d<=6))].sort((a,b)=>a-b);
 const ruleDays=r=>normalizeDays(Array.isArray(r.weekdays)?r.weekdays:[]);
 const chosenPickupDays=r=>normalizeDays(pickupWeekdays(r).filter(d=>ruleDays(r).includes(d)));
 const preferredDays=r=>ruleDays(r).filter(d=>preferredPickupDays.includes(d));
 const sameDays=(a,b)=>JSON.stringify(normalizeDays(a))===JSON.stringify(normalizeDays(b));
 function writePickup(rule,startLead,endLead,days){
  if(startLead===null)delete rule.pickupStartLeadMinutes;else rule.pickupStartLeadMinutes=startLead;
  if(endLead===null)delete rule.pickupLeadMinutes;else rule.pickupLeadMinutes=endLead;
  rule.pickupWeekdays=normalizeDays(days.filter(d=>ruleDays(rule).includes(d)));
 }
 const clockValid=t=>/^([01]\d|2[0-3]):[0-5]\d$/.test(t||'');
 function reminderLabel(p,date){
  const isStart=p.kind==='start';
  return (isStart?'등원 알림 예정 ':'픽업 알림 예정 ')+(p.alertDate!==date?p.alertDate+' (전날) ':'')+p.alertTime+' · '+(p.leadMinutes===0?(isStart?'시작':'종료')+' 시각':(isStart?'시작':'종료')+' '+p.leadMinutes+'분 전');
 }
 function pickupPreview(start,end,startValue,endValue,days){
  const first=pickupChoice(startValue),last=pickupChoice(endValue);
  if(first===null&&last===null)return '등원·픽업 알림 없음';
  const selected=normalizeDays(days);
  if(!selected.length)return '등원·픽업 알림 없음 · 알림 요일을 선택하세요.';
  if(!clockValid(start)||!clockValid(end)||start>=end)return '수업 시작·종료 시각을 입력하면 예정 알림 시각을 표시합니다.';
  // Sunday 2000-01-02 + selected original weekday; use the very same
  // projection as actual saved occurrences (including previous-day alerts).
  const date=datePlus('2000-01-02',selected[0]),rule={id:'pickup-preview',weekdays:selected,pickupWeekdays:selected,pickupStartLeadMinutes:first,pickupLeadMinutes:last};
  const p=pickupRemindersForOccurrence({key:rule.id+':'+date,ruleId:rule.id,date,start,end,status:'planned',title:'픽업 미리보기'},[rule]);
  return p.length?p.map(x=>(x.kind==='start'?'등원 ':'픽업 ')+(x.alertDate!==date?'전날 ':'')+x.alertTime+' ('+(x.kind==='start'?'시작':'종료')+(x.leadMinutes===0?' 시각':' '+x.leadMinutes+'분 전')+')').join(' · ')+' · '+selected.map(d=>weekdays[d]).join('·')+'요일':'등원·픽업 알림 없음';
 }
 function pickupOccurrence(o,rules){
  const p=pickupRemindersForOccurrence(o,rules);
  if(!p.length)return o.status==='cancelled'?'휴강 · 등원·픽업 알림 없음':'등원·픽업 알림 없음';
  return p.map(x=>reminderLabel(x,o.date)).join(' / ');
 }
 function pickupRuleMarkup(r,fixed){
  const startLead=pickupStartLead(r),endLead=pickupLead(r),days=chosenPickupDays(r),preview=pickupPreview(r.start,r.end,startLead===null?'off':String(startLead),endLead===null?'off':String(endLead),days);
  return `<div class="entry pickup-rule"><div class="row wrap pickup-rule-title"><div><strong>${esc(r.title)}</strong><p class="hint">${esc(r.subject)} · ${r.weekdays.map(x=>weekdays[x]).join('·')} ${esc(r.start)}–${esc(r.end)}${r.validFrom||r.validTo?' · '+esc(r.validFrom||'시작일 미지정')+' ~ '+esc(r.validTo||'종료일 미지정'):''}</p></div><button data-delete="${esc(r.id)}" ${fixed?'disabled':''}>삭제</button></div>
  <div class="pickup-settings dual-pickup"><label>등원 알림 시점<select data-pickup-start-select="${esc(r.id)}">${pickupOptions(startLead,'start')}</select></label><label>픽업 알림 시점<select data-pickup-select="${esc(r.id)}">${pickupOptions(endLead,'end')}</select></label></div>
  <fieldset class="pickup-weekdays"><legend>알림 적용 요일</legend>${ruleDays(r).map(d=>`<label><input type="checkbox" data-pickup-day value="${d}" ${days.includes(d)?'checked':''}>${weekdays[d]}</label>`).join('')}</fieldset>
  <p class="hint pickup-preview" data-pickup-preview="${esc(r.id)}">${esc(preview)}</p><button type="button" class="pickup-save" data-pickup-save="${esc(r.id)}" disabled>설정 저장</button></div>`;
 }
 async function loadSchedule(seqId){schedule=await rpc('orbit_schedule_get');if(seqId===seq)showSchedule()}
 function errorSchedule(s){const el=document.querySelector('#scheduleError');if(el)el.textContent=s}
 async function mutateSchedule(fn,pickupFeedback=''){if(working)return;working=true;const current=seq;let data=structuredClone(schedule);try{fn(data);const next=await rpc('orbit_schedule_save',{p_data:data,p_revision:schedule.revision});schedule=next;if(current===seq){showSchedule();if(pickupFeedback)root.querySelector('#pickupStatus').textContent=pickupFeedback}}catch(e){if(current===seq){const msg=e.message+' · 변경 사항은 저장되지 않았습니다. 새로고침 후 다시 시도해 주세요.';errorSchedule(msg);if(pickupFeedback){const el=root.querySelector('#pickupStatus');if(el){el.textContent=msg;el.classList.add('error')}}}}finally{working=false}}
 function showSchedule(){
  if(!schedule)return;
  const {rules=[],exceptions=[],frozenByMonth={}}=schedule,frozen=frozenByMonth[month],occ=frozen?frozen.occurrences:expandMonth(month,rules,exceptions),active=occ.filter(x=>x.status!=='cancelled'),fixed=!!frozen;
  const today=kstDay(Date.now()),effectiveStart=today.slice(0,7)===month?today:month+'-01';
  root.innerHTML=title('MONTHLY PLAN','월별 고정 학원 시간표','주간 수업주기는 자유롭게 설정합니다. 시급한 변동을 반영한 뒤 월별 확정할 수 있습니다.')+
   `<section class="card"><label for="month">계획 월</label><input type="month" id="month" value="${month}"><div class="schedule-guide"><h3>학원 일정 입력 방법</h3><ol><li>과목 · 수업명 · 요일 · 시간을 입력하고 반복 일정 추가</li><li>계획 월을 바꾸어 날짜별 휴강·보강을 조정</li><li>일정이 확정되면 아래 월 확정 버튼을 누르세요. 확정한 월은 바뀌지 않습니다.</li></ol><button type="button" id="scheduleCalendar" class="ghost">학습 달력에서 보기 ↗</button></div><div id="pickupSettingsNotice" class="schedule-guide pickup-notice"><h3>등원·픽업 알림 설정</h3><p class="hint">수업 시작·종료 기준으로 각각 알림 시점을 저장합니다. 원래 지정된 수업 요일에 적용되며, 보강은 이동한 실제 시작·종료 시각을 따릅니다. 휴강은 알림이 없습니다.</p><button type="button" class="primary" id="pickupPreset" ${rules.some(r=>preferredDays(r).length)?'':'disabled'}>화·목·토·일 등원 40분/픽업 30분 적용</button><p class="hint">한 번에 모든 반복 일정의 알림 설정을 위 요일로 제한합니다. 수업 시간과 월 확정 기록은 그대로 유지됩니다.</p><p class="hint">월 일정이 확정되어도 알림 시점만 변경할 수 있습니다. 이전에 저장된 학원 수업 시간과 확정 내역은 바뀌지 않습니다.</p><p class="notice">앱 밖 닷 알림은 오빗 계정 연결 완료 후 작동합니다. 현재는 설정과 예정 시각만 표시하며 실제로 발송되지 않습니다.</p><button type="button" id="pickupAccountCheck" class="ghost">픽업 알림 연결 계정 확인</button><p id="pickupAccountEmail" class="hint" hidden role="status"></p><p id="pickupStatus" class="hint" aria-live="polite" role="status"></p></div><h2>기본 반복 일정</h2>${rules.map(r=>pickupRuleMarkup(r,fixed)).join('')||'<p class="hint">등록한 반복 일정이 없습니다. 필요한 경우에만 추가해 주세요.</p>'}
   <form id="ruleForm"><h3>반복 일정 추가</h3><label>과목<input type="text" required name="subject" maxlength="30" placeholder="예: 통합과학"></label><label>수업명<input type="text" required name="title" maxlength="80" placeholder="예: 과학 학원"></label><fieldset class="schedule-weekdays"><legend>반복 요일</legend>${weekdays.map((d,i)=>`<label><input type="checkbox" name="weekday" value="${i}">${d}</label>`).join('')}</fieldset><div class="schedule-field-pair"><label>수업 시작<input required type="time" name="start"></label><label>수업 종료<input required type="time" name="end"></label></div><div class="schedule-field-pair"><label>적용 시작일<input type="date" name="validFrom" value="${effectiveStart}" required></label><label>적용 종료일 (선택)<input type="date" name="validTo"></label></div><p class="hint">적용 시작일부터 반복됩니다. 종료일을 지정하지 않으면 이후에도 반복됩니다.</p><div class="schedule-field-pair"><label>등원 알림 (선택)<select name="pickupStartLeadMinutes">${pickupOptions(null,'start')}</select></label><label>픽업 알림 (선택)<select name="pickupLeadMinutes">${pickupOptions(null,'end')}</select></label></div><fieldset class="pickup-weekdays" id="pickupNewDays"><legend>알림 적용 요일 (선택)</legend>${weekdays.map((d,i)=>`<label><input type="checkbox" name="pickupWeekday" value="${i}" disabled>${d}</label>`).join('')}</fieldset><p class="hint">먼저 반복 수업 요일을 선택하세요.</p><button type="button" id="pickupNewPreset" class="ghost">화·목·토·일 등원 40분/픽업 30분 설정</button><p class="hint pickup-preview" id="pickupNewPreview">등원·픽업 알림 없음</p><button class="primary" ${fixed?'disabled':''}>추가</button></form>
   <p class="notice">공휴일·학교 일정은 자동으로 휴강 처리하지 않습니다. 아래에서 직접 조정하세요. 예정 시간은 실제 학습 시간과 별개입니다.</p><div class="grid"><div class="stat"><b>${active.length}</b><span>예정·보강 수업</span></div><div class="stat"><b>${occ.length-active.length}</b><span>휴강</span></div></div>${fixed?'<span class="frozen">월 확정됨 · 기존 스냅샷은 유지</span>':'<button id="freeze" class="primary">이 달 일정 확정</button>'}<p class="error" role="alert" id="scheduleError"></p><button id="reloadSchedule">서버에서 새로고침</button></section>
   <section class="card"><h2>날짜별 일정</h2><p class="hint">이 달의 원래 날짜 기준 · 다른 달로 옮긴 보강 포함. 실제 날짜별 계획은 학습 달력에서 확인하세요.</p><div class="list">${occ.map(o=>`<div class="schedule"><div class="titlebar"><div><span class="date">${esc(o.date)} (${weekdays[new Date(o.date+'T12:00:00Z').getUTCDay()]})</span><p><strong>${esc(o.title)}</strong> · ${esc(o.start)}–${esc(o.end)}</p></div><span class="pill">${o.status==='cancelled'?'휴강':o.status==='moved'?'보강':'예정'}</span></div><p class="hint pickup-occurrence">${esc(pickupOccurrence(o,rules))}</p><div class="row wrap"><button data-toggle="${esc(o.key)}" ${fixed?'disabled':''}>${o.status==='planned'?'휴강 처리':'복구'}</button><button data-move="${esc(o.key)}" ${fixed?'disabled':''}>보강 날짜·시간</button></div></div>`).join('')||'<p class="hint">이 달의 일정이 없습니다.</p>'}</div><p id="moveSlot"></p></section>`;
  root.querySelector('#scheduleCalendar').onclick=()=>{const now=kstDay(Date.now());calendarFocus=calendarFocus.slice(0,7)===month?calendarFocus:month===now.slice(0,7)?now:month+'-01';calendarMode='week';view='calendar';history.replaceState(null,'','#calendar');render();scrollTo(0,0)};
  root.querySelector('#month').onchange=e=>{if(e.target.value){month=e.target.value;showSchedule()}};
  root.querySelector('#reloadSchedule').onclick=()=>render();
  const newForm=root.querySelector('#ruleForm'),newStartLead=newForm.querySelector('[name=pickupStartLeadMinutes]'),newEndLead=newForm.querySelector('[name=pickupLeadMinutes]'),newStart=newForm.querySelector('[name=start]'),newEnd=newForm.querySelector('[name=end]');
  const newScheduleDays=()=>normalizeDays([...newForm.querySelectorAll('[name=weekday]:checked')].map(x=>Number(x.value)));
  const newPickupDays=()=>normalizeDays([...newForm.querySelectorAll('[name=pickupWeekday]:checked:not(:disabled)')].map(x=>Number(x.value)));
  const updateNewPreview=()=>root.querySelector('#pickupNewPreview').textContent=pickupPreview(newStart.value,newEnd.value,newStartLead.value,newEndLead.value,newPickupDays());
  const syncPickupDays=()=>{const allowed=newScheduleDays();newForm.querySelectorAll('[name=pickupWeekday]').forEach(c=>{c.disabled=!allowed.includes(Number(c.value));if(c.disabled)c.checked=false});updateNewPreview()};
  newForm.querySelectorAll('[name=weekday]').forEach(c=>c.onchange=syncPickupDays);
  newForm.querySelectorAll('[name=pickupWeekday]').forEach(c=>c.onchange=updateNewPreview);
  for(const c of [newStartLead,newEndLead,newStart,newEnd]){c.oninput=updateNewPreview;c.onchange=updateNewPreview}
  root.querySelector('#pickupNewPreset').onclick=()=>{const selected=newScheduleDays().filter(d=>preferredPickupDays.includes(d));if(!selected.length){root.querySelector('#pickupNewPreview').textContent='화·목·토·일 중 반복 수업 요일을 먼저 선택하세요.';return}newStartLead.value='40';newEndLead.value='30';newForm.querySelectorAll('[name=pickupWeekday]').forEach(c=>{c.checked=selected.includes(Number(c.value))});updateNewPreview()};
  root.querySelector('#pickupPreset').onclick=e=>{
   const button=e.currentTarget;if(working||button.disabled)return;const matches=rules.filter(r=>preferredDays(r).length).length;if(!matches)return;
   if(!confirm(`모든 반복 일정의 알림 설정을 화·목·토·일 수업으로 제한할까요?\n${matches}개 반복 일정에 시작 40분 전 등원·종료 30분 전 픽업을 설정하고 다른 요일의 기존 알림은 해제합니다. 수업 시간·확정 기록은 그대로 유지합니다.`))return;
   button.disabled=true;button.textContent='저장 중…';
   mutateSchedule(s=>{for(const rule of s.rules){const days=preferredDays(rule);writePickup(rule,days.length?40:null,days.length?30:null,days)}},'화·목·토·일 등원 40분 / 픽업 30분 설정을 저장했습니다.').finally(()=>{if(button.isConnected){button.disabled=false;button.textContent='화·목·토·일 등원 40분/픽업 30분 적용'}});
  };
  root.querySelector('#pickupAccountCheck').onclick=async e=>{
   const button=e.currentTarget,el=root.querySelector('#pickupAccountEmail'),current=seq;
   const same=()=>seq===current&&view==='schedule'&&el.isConnected&&root.querySelector('#pickupAccountEmail')===el&&readSession()?.user?.id===ctx.owner;
   el.hidden=false;el.textContent='로그인 계정 확인 중…';button.disabled=true;
   try{const user=await request('/auth/v1/user');if(!same())return;const email=user?.id===ctx.owner&&typeof user.email==='string'&&user.email.trim();el.textContent=email?'현재 오빗 로그인 계정: '+email:'현재 로그인 계정의 이메일을 확인할 수 없습니다.';}
   catch{if(same())el.textContent='현재 로그인 계정의 이메일을 확인할 수 없습니다.';}
   finally{if(button.isConnected&&seq===current){button.disabled=false;if(!same()&&el.isConnected)el.textContent='현재 로그인 계정의 이메일을 확인할 수 없습니다.';}}
  };
  root.querySelectorAll('.pickup-rule').forEach(card=>{
   const startSelect=card.querySelector('[data-pickup-start-select]'),endSelect=card.querySelector('[data-pickup-select]'),button=card.querySelector('[data-pickup-save]'),preview=card.querySelector('[data-pickup-preview]'),r=rules.find(x=>x.id===endSelect.dataset.pickupSelect);if(!r)return;
   const checks=[...card.querySelectorAll('[data-pickup-day]')],selected=()=>normalizeDays(checks.filter(c=>c.checked).map(c=>Number(c.value)));
   const changed=()=>pickupChoice(startSelect.value)!==pickupStartLead(r)||pickupChoice(endSelect.value)!==pickupLead(r)||!sameDays(selected(),chosenPickupDays(r));
   const update=()=>{preview.textContent=pickupPreview(r.start,r.end,startSelect.value,endSelect.value,selected());button.disabled=!changed()};
   for(const c of [startSelect,endSelect,...checks])c.onchange=update;
   button.onclick=()=>{if(working||button.disabled||!changed())return;const first=pickupChoice(startSelect.value),last=pickupChoice(endSelect.value),days=selected();
    button.disabled=true;button.textContent='저장 중…';for(const c of [startSelect,endSelect,...checks])c.disabled=true;
    mutateSchedule(s=>{const current=s.rules.find(x=>x.id===r.id);if(!current)throw Error('반복 일정을 찾을 수 없습니다.');writePickup(current,first,last,days)},r.title+' 등원·픽업 알림 설정 저장 완료').finally(()=>{if(button.isConnected){button.textContent='설정 저장';for(const c of [startSelect,endSelect,...checks])c.disabled=false;button.disabled=!changed()}});
   };
  });
  newForm.onsubmit=e=>{e.preventDefault();if(fixed)return;const f=new FormData(e.target),first=pickupChoice(String(f.get('pickupStartLeadMinutes'))),last=pickupChoice(String(f.get('pickupLeadMinutes'))),days=newPickupDays(),rule={id:crypto.randomUUID(),subject:String(f.get('subject')).trim(),title:String(f.get('title')).trim(),weekdays:f.getAll('weekday').map(Number),start:f.get('start'),end:f.get('end'),validFrom:f.get('validFrom'),...(f.get('validTo')?{validTo:f.get('validTo')}: {})};if(!rule.subject||!rule.title||!rule.weekdays.length||rule.start>=rule.end||!rule.validFrom||rule.validTo&&rule.validTo<rule.validFrom){errorSchedule('과목·수업명·요일·수업 시간과 적용 기간을 확인해 주세요.');return}if(first!==null||last!==null){if(!days.length){root.querySelector('#pickupNewPreview').textContent='알림을 설정하려면 적용 요일을 하나 이상 선택하세요.';return}writePickup(rule,first,last,days)}mutateSchedule(s=>s.rules.push(rule))};
  root.querySelectorAll('[data-delete]').forEach(b=>b.onclick=()=>{if(fixed||!confirm('반복 일정을 삭제할까요? 확정한 월 기록은 유지됩니다.'))return;mutateSchedule(s=>{s.rules=s.rules.filter(r=>r.id!==b.dataset.delete);s.exceptions=s.exceptions.filter(x=>!x.key.startsWith(b.dataset.delete+':'))})});
  root.querySelector('#freeze')?.addEventListener('click',()=>{if(confirm(month+' 일정을 확정하면 이 달 스냅샷은 변경할 수 없습니다. 확정할까요?'))mutateSchedule(s=>{s.frozenByMonth[month]=freezeMonth(month,s.rules,s.exceptions,new Date().toISOString())})});
  root.querySelectorAll('[data-toggle]').forEach(b=>b.onclick=()=>{if(fixed)return;mutateSchedule(s=>{const found=s.exceptions.find(x=>x.key===b.dataset.toggle);s.exceptions=s.exceptions.filter(x=>x.key!==b.dataset.toggle);if(!found)s.exceptions.push({key:b.dataset.toggle,status:'cancelled'})})});
  root.querySelectorAll('[data-move]').forEach(b=>b.onclick=()=>{if(fixed)return;const o=occ.find(x=>x.key===b.dataset.move);const slot=root.querySelector('#moveSlot');slot.innerHTML=`<form id="moveForm"><h3>보강 · ${esc(o.title)}</h3><label>날짜<input required name="date" type="date" value="${esc(o.date)}"></label><div class="schedule-field-pair"><label>시작<input required name="start" type="time" value="${esc(o.start)}"></label><label>종료<input required name="end" type="time" value="${esc(o.end)}"></label></div><button class="primary">보강 저장</button><p id="moveError" role="alert"></p></form>`;slot.scrollIntoView({behavior:'smooth'});slot.querySelector('form').onsubmit=e=>{e.preventDefault();const f=new FormData(e.target);if(f.get('start')>=f.get('end')){slot.querySelector('#moveError').textContent='종료 시간은 시작 시간보다 늦어야 합니다.';return}mutateSchedule(s=>{s.exceptions=s.exceptions.filter(x=>x.key!==o.key);s.exceptions.push({key:o.key,status:'moved',date:f.get('date'),start:f.get('start'),end:f.get('end')})})}})
 }
 async function render(){
  const current=++seq;nav.querySelectorAll('button').forEach(b=>b.classList.toggle('active',b.dataset.view===view));root.innerHTML='<section class="card"><p>계정 기록을 불러오는 중…</p></section>';
  try{if(view==='report')await report(current);if(view==='reward')await rewards(current);if(view==='schedule')await loadSchedule(current);if(view==='calendar'||view==='home')await loadCalendar(current)}catch(e){if(current===seq)root.innerHTML=notice(e.message)+'<button id="retry">다시 확인</button>';root.querySelector('#retry')?.addEventListener('click',render)}
 }
 render();
}
