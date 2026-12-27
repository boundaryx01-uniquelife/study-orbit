// Presentation only. The compact calendar keeps plans, study minutes,
// completed assessment and earned rewards as four distinct signals.
import {datePlus,mondayOf,weekday,kstDay} from './core.js';
const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const dayNames=['일','월','화','수','목','금','토'];
const sourceNames={orbit:'ORBIT',master:'MASTER',bookleader:'북리더',voca:'VOCA',teaching:'아빠 평가',schedule:'학원 일정',rewards:'자율시간 보상',rewardCoupons:'쿠폰 보상'};
const planStatus={planned:'예정',moved:'보강',cancelled:'휴강'};
const finite=n=>n!==null&&n!==undefined&&Number.isFinite(Number(n))&&Number(n)>=0;
const num=n=>finite(n)?Math.round(Number(n)*10)/10:0;
const short=d=>d.slice(5).replace('-','.');
const dayTitle=d=>d.slice(0,4)+'년 '+Number(d.slice(5,7))+'월 '+Number(d.slice(8))+'일 ('+dayNames[weekday(d)]+')';
const glyphs=[
 [/수학|math/i,'🧮','수학'],[/과학|물리|화학|생명|지구|science/i,'🧪','과학'],
 [/영어|영문|english/i,'🔤','영어'],[/국어|독서|논술|언어/i,'📖','국어·독서'],
 [/사회|역사|지리/i,'🌏','사회'],[/코딩|컴퓨터|정보/i,'💻','정보'],
 [/체육|스포츠|축구|야구|태권도/i,'⚽','체육'],[/음악|피아노|바이올린/i,'🎵','음악'],[/미술|그림/i,'🎨','미술']
];
const subjectIcon=s=>{const found=glyphs.find(([pattern])=>pattern.test(s||''));return found?{icon:found[1],label:found[2]}:{icon:'📚',label:'기타 과목'}};
function activeSubjects(d){
 const seen=new Map();
 for(const p of d.planned||[]){
  if(p.status==='cancelled')continue;
  const subject=String(p.subject||p.title||'학원').trim(),item=subjectIcon(subject),old=seen.get(item.icon);
  if(old){if(!old.subjects.includes(subject))old.subjects.push(subject)}
  else seen.set(item.icon,{...item,subjects:[subject]});
 }
 return [...seen.values()];
}
function dates(start,end){const a=[];for(let d=start;d<=end;d=datePlus(d,1))a.push(d);return a}
function monthAt(d,delta){const x=new Date(d+'T12:00:00Z');x.setUTCDate(1);x.setUTCMonth(x.getUTCMonth()+delta);return x.toISOString().slice(0,10)}
export function calendarPeriod(mode,focus){if(mode==='week'){const start=mondayOf(focus);return {start,end:datePlus(start,6)}}const start=focus.slice(0,7)+'-01';return {start,end:datePlus(monthAt(start,1),-1)}}
export function shiftCalendarDate(mode,focus,step){if(mode==='week')return datePlus(focus,7*step);const month=monthAt(focus,step),last=Number(datePlus(monthAt(month,1),-1).slice(8));return month.slice(0,8)+String(Math.min(Number(focus.slice(8)),last)).padStart(2,'0')}
const otherRecord=a=>a.source==='voca'||a.source==='teaching'||a.unassigned===true;
const clockText=(n,compact=false)=>{if(!finite(n))return '—';if(n===0)return '0분';if(n<1)return compact?'&lt;1분':'1분 미만';return (compact?Math.round(n):num(n))+'분'};
const manualKnown=(d,errors)=>!errors.orbit&&d.manualKnown>0;
const estimateKnown=(d,errors)=>!errors.master&&d.measuredMinutes>0;
const assessmentPresent=(d,errors)=>(!errors.master&&d.masterExamEvents>0)||(!errors.voca&&d.vocaBattles>0)||(!errors.teaching&&d.teachingAttempts>0);
const rewardPresent=(d,errors)=>(!errors.rewards&&d.rewardEarns.length>0)||(!errors.rewardCoupons&&d.rewardCoupons.length>0);
function assessmentSummary(d,errors){
 const a=[];
 if(!errors.master&&d.masterExamEvents>0)a.push('MASTER 평가 '+(d.masterExamItems?d.masterExamItems+'문항':'기록'));
 if(!errors.voca&&d.vocaBattles>0)a.push('VOCA 대결 '+d.vocaBattles+'회');
 if(!errors.teaching&&d.teachingAttempts>0)a.push('아빠 평가 '+d.teachingAttempts+'회');
 return a;
}
function rewardSummary(d,errors){
 const a=[];
 if(!errors.rewards&&d.rewardEarns.length){
  for(const kind of ['VOCA','MASTER']){
   const earned=d.rewardEarns.filter(r=>r.source===kind),sum=earned.reduce((n,r)=>n+r.minutes,0),pending=earned.filter(r=>r.pending).reduce((n,r)=>n+r.minutes,0);
   if(sum>pending)a.push(kind+' +'+(sum-pending)+'분 적립');if(pending)a.push(kind+' '+pending+'분 적립 대기');
  }
 }
 if(!errors.rewardCoupons&&d.rewardCoupons.length){const counts=new Map();for(const c of d.rewardCoupons)counts.set(c.source,(counts.get(c.source)||0)+1);for(const [src,n] of counts)a.push(src+(src.includes('쿠폰')?' ':' 쿠폰 ')+n+'장')}
 return a;
}
function visibleTimeLines(d,errors,compact){
 const manual=manualKnown(d,errors),estimated=estimateKnown(d,errors);
 const m=manual?clockText(d.manualMinutes,compact):'—';
 const e=estimated?'≈'+clockText(d.measuredMinutes,compact):'';
 return {m,e,manual,estimated};
}
function daySignals(d,errors,compact=true){
 const time=visibleTimeLines(d,errors,compact),assessment=assessmentPresent(d,errors),reward=rewardPresent(d,errors);
 return `<span class="cal-study-time"><span class="cal-primary-time ${time.manual?'':'cal-unknown'}" title="ORBIT 기록 시간">${compact?'':time.manual?'ORBIT ':''}${time.m}</span><span class="cal-est-time" title="MASTER 활동 추정 (별도)">${time.e}</span></span><span class="cal-markers">${assessment?'<span class="cal-mark-assessment" aria-hidden="true" title="평가">📝</span>':''}${reward?'<span class="cal-mark-reward" aria-hidden="true" title="보상 적립">🎁</span>':''}</span>`;
}
function icons(d,errors){
 if(errors.schedule)return '';
 const subjects=activeSubjects(d),extra=subjects.length-2;
 return subjects.slice(0,2).map(x=>`<span class="cal-subject-icon" aria-hidden="true" title="${esc(x.subjects.join(', '))}">${x.icon}</span>`).join('')+(extra>0?`<span class="cal-subject-more" aria-hidden="true" title="${esc(subjects.flatMap(x=>x.subjects).join(', '))}">+${extra}</span>`:'');
}
function ariaLabel(d,errors){
 const labels=[dayTitle(d.date)];
 if(errors.schedule)labels.push('학원 일정 조회 실패');
 else{
  const plans=d.planned||[],active=plans.filter(p=>p.status!=='cancelled');
  if(active.length)labels.push('학원 '+active.map(p=>p.subject||p.title).join(', '));
  const cancelled=plans.filter(p=>p.status==='cancelled').length;if(cancelled)labels.push('휴강 '+cancelled+'건');
 }
 labels.push('ORBIT '+(errors.orbit?'조회 실패':manualKnown(d,errors)?clockText(d.manualMinutes):'시간 기록 없음'));
 if(estimateKnown(d,errors))labels.push('MASTER 활동 추정 '+clockText(d.measuredMinutes)+' (별도)');
 else if(errors.master)labels.push('MASTER 조회 실패');
 labels.push(...assessmentSummary(d,errors),...rewardSummary(d,errors));
 if(['master','voca','teaching','rewards','rewardCoupons'].some(k=>errors[k]))labels.push('일부 기록 조회 실패');
 return esc(labels.join(' · '));
}
function actualMetrics(a){const m=[];
 if(a.source==='orbit')m.push(finite(a.minutes)?'기록 '+num(a.minutes)+'분 (미검증)':'학습 시간 미기록');
 if(a.source==='master'){
  if(a.durationKind==='timed'&&finite(a.minutes))m.push('활성 추정 '+num(a.minutes)+'분');
  if(finite(a.items)&&Number(a.items)>0)m.push('응답 '+num(a.items)+'문항');
  if(finite(a.correct))m.push('정답 '+num(a.correct));
  if(finite(a.wrong))m.push('오답 '+num(a.wrong));
  if(finite(a.written)&&Number(a.written)>0)m.push('서술 '+num(a.written));
 }
 if(a.source==='bookleader'){
  if(finite(a.pages))m.push('읽은 쪽 '+num(a.pages)+'쪽');else m.push('쪽수 기록 없음');
  if(finite(a.books)&&Number(a.books)>0)m.push('완독 '+num(a.books)+'권');
 }
 if(a.source==='voca'){if(finite(a.count))m.push('대결 '+num(a.count)+'회');m.push('계정 활동 · 학습시간 합산 제외')}
 if(a.source==='teaching'){if(finite(a.score))m.push('아빠 '+num(a.score)+'/'+(finite(a.total)?num(a.total):'—')+'점');m.push('학습자 성취·시간 합산 제외')}
 return m;
}
function timeLabel(a){if(!a.from&&!a.to)return '';const label=a.source==='master'&&a.durationKind==='timed'?'활성 구간 추정':'기록 시각';return label+' '+[a.from||'',a.to||''].filter(Boolean).join('–')}
function actualTitle(a){return [a.title||a.subject||'학습 기록',a.subject&&a.subject!==a.title?a.subject:''].filter(Boolean).join(' · ')}
function pickupSummary(p){
 const list=Array.isArray(p.pickupAlerts)?p.pickupAlerts:[];
 if(!list.length)return '';
 return `<p class="pickup-occurrence pickup-enabled"><span>🔔 픽업 예정</span> ${list.map(a=>`<span>${esc(a.kind==='start'?'시작':'종료')} ${a.leadMinutes}분 전 · ${esc(a.alertDate!==p.date?a.alertDate+' ': '')}${esc(a.alertTime)}</span>`).join('')}</p>`;
}
function planRow(p){
 const origin=p.sourceDate&&p.sourceDate!==p.date?'원래 '+p.sourceDate:'',state=p.status==='cancelled'?'휴강':p.status==='moved'?'보강':'';
 return `<article class="cal-plan-row ${p.status==='cancelled'?'cal-canceled':''}" data-source-month="${esc(p.sourceMonth||p.date.slice(0,7))}"><div class="cal-plan-main"><strong><span aria-hidden="true">${subjectIcon(p.subject).icon}</span> ${esc(p.title||p.subject)}</strong><span class="cal-record-clock">${esc(p.start)}–${esc(p.end)}</span></div>${state||origin||p.frozen?`<p class="cal-note">${[state,origin,p.frozen?'확정':''].filter(Boolean).map(esc).join(' · ')}</p>`:''}${pickupSummary(p)}${p.crossMonth&&!p.frozen?`<button type="button" class="cal-origin" data-calendar-origin="${esc(p.sourceMonth)}">원래 월 일정 수정</button>`:''}</article>`;
}
function actualRow(a){
 const duration=timeLabel(a),metrics=actualMetrics(a),isOther=otherRecord(a),knownDuration=finite(a.minutes)&&!isOther&&(a.durationKind==='manual'||a.durationKind==='timed');
 return `<article class="${isOther?'cal-other-row':'cal-study-row'} ${knownDuration||duration?'':'cal-untimed-row'}"><div class="cal-row-head"><span class="cal-tag ${isOther?'cal-other':'cal-record'}">${esc(sourceNames[a.source]||a.source)}</span>${duration?'<span class="cal-record-clock">'+esc(duration)+'</span>':''}</div><strong>${esc(actualTitle(a))}</strong>${metrics.length?'<p>'+metrics.map(esc).join(' · ')+'</p>':''}${a.note?'<p class="cal-note">'+esc(a.note)+'</p>':''}${!knownDuration&&!duration&&!isOther?'<p class="cal-note">시간 기록 없음 · 성과 기록만 표시</p>':''}</article>`;
}
const hasErrors=(errors,keys)=>keys.some(k=>errors[k]);
function details(d,errors){
 const plans=d.planned||[],actual=d.actual||[],studyErr=hasErrors(errors,['orbit','master','bookleader']),assessErr=hasErrors(errors,['master','voca','teaching']),rewardErr=hasErrors(errors,['rewards','rewardCoupons']);
 const assess=assessmentSummary(d,errors),reward=rewardSummary(d,errors);
 const topTime=errors.orbit?'조회 실패':manualKnown(d,errors)?clockText(d.manualMinutes):'—';
 const altTime=errors.master?'조회 실패':estimateKnown(d,errors)?clockText(d.measuredMinutes):'—';
 const hints=[d.manualUnknown&&!errors.orbit?'일부 ORBIT 시간 미기록':'',d.masterDurationUnknown&&!errors.master?'일부 MASTER 시간 미기록':''].filter(Boolean);
 return `<section id="calendarDayDetails" class="card cal-details" aria-live="polite"><div class="cal-detail-head"><h2>${esc(dayTitle(d.date))}</h2><button type="button" id="calendarSchedule" class="cal-edit-link">학원 일정 수정</button></div>
 <div class="cal-detail-totals"><div class="cal-total-primary"><span>학습 시간 · ORBIT 기록</span><strong>${esc(topTime)}</strong><small>기록된 시간</small></div><div class="cal-total-secondary"><span>MASTER 활동 추정</span><strong>${esc(altTime)}</strong><small>별도 · 합산하지 않음</small></div></div>
 ${hints.length?'<p class="cal-note">'+hints.map(esc).join(' · ')+'</p>':''}
 <section class="cal-day-section"><h3>학원</h3>${errors.schedule?'<p class="cal-note">학원 일정 조회 실패</p>':(plans.map(planRow).join('')||'<p class="cal-note">등록한 학원 일정이 없습니다.</p>')+(plans.some(p=>p.pickupAlerts?.length)?'<p class="cal-note">픽업 예정 시각만 표시 · 닷 연결 전에는 알림을 보내지 않습니다.</p>':'')}</section>
 <section class="cal-day-section"><h3>평가 · 보상</h3><div class="cal-summary-assessment"><span aria-hidden="true">📝</span><div><strong>평가</strong><p>${assess.map(esc).join(' · ')|| (assessErr?'조회 불가':'기록 없음')}${assess.length&&assessErr?' · 일부 조회 불가':''}</p></div></div><div class="cal-summary-reward"><span aria-hidden="true">🎁</span><div><strong>${!errors.rewards&&d.pendingMinutes?'보상 (대기 포함)':'보상 적립'}</strong><p>${reward.map(esc).join(' · ')|| (rewardErr?'조회 불가':'기록 없음')}${reward.length&&rewardErr?' · 일부 조회 불가':''}</p></div></div></section>
 <details class="cal-record-details" id="calendarRecordDetails"><summary>상세 학습·평가 기록 ${actual.length?'<span>'+actual.length+'건</span>':''}</summary>${studyErr||assessErr?'<p class="cal-note">일부 기록을 불러오지 못했습니다.</p>':''}${actual.map(actualRow).join('')||'<p class="cal-note">확인 가능한 기록이 없습니다.</p>'}<p class="hint">학원 예정 시간, ORBIT 기록 시간, MASTER 활성 추정 시간을 합산하지 않습니다. 평가·독서량·보상은 학습 시간으로 바꾸지 않습니다.</p></details></section>`;
}
export function calendarMarkup({byDay,focus,mode,errors={},today=kstDay(Date.now())}){
 const {start,end}=calendarPeriod(mode,focus),days=dates(start,end),dayClass=d=>`${d===today?'cal-today ':''}${d===focus?'cal-selected ':''}`;
 const errorKeys=Object.keys(errors).filter(k=>errors[k]);
 const legendSubjects=new Map();
 if(!errors.schedule)for(const d of days)for(const x of activeSubjects(byDay[d]))legendSubjects.set(x.icon,x.label);
 const subjects=[...legendSubjects].map(([icon,label])=>`<span><span aria-hidden="true">${icon}</span> ${esc(label)}</span>`).join('');
 const buttonAttrs=d=>`data-calendar-day="${d}" aria-label="${ariaLabel(byDay[d],errors)}" aria-pressed="${d===focus}" ${d===today?'aria-current="date"':''}`;
 const grid=mode==='month'?
 `<div class="cal-weekdays">${['월','화','수','목','금','토','일'].map(x=>'<span>'+x+'</span>').join('')}</div><div class="cal-month-grid">${Array.from({length:(weekday(start)+6)%7},()=>'<span class="cal-blank" aria-hidden="true"></span>').join('')}${days.map(d=>`<button type="button" class="cal-cell ${dayClass(d)}" ${buttonAttrs(d)}><span class="cal-date-head"><span class="cal-date-num">${Number(d.slice(8))}</span><span class="cal-subject-icons">${icons(byDay[d],errors)}</span></span>${daySignals(byDay[d],errors)}</button>`).join('')}</div>`:
 `<div class="cal-week-list">${days.map(d=>`<button type="button" class="cal-week-day ${dayClass(d)}" ${buttonAttrs(d)}><span class="cal-date-head"><span class="cal-date-num">${Number(d.slice(8))}<small> ${dayNames[weekday(d)]}</small></span><span class="cal-subject-icons">${icons(byDay[d],errors)}</span></span>${daySignals(byDay[d],errors,false)}</button>`).join('')}</div>`;
 return `<div class="eyebrow">STUDY CALENDAR</div><h1>학습 달력</h1>
 ${errorKeys.length?'<section id="calendarSourceErrors" role="alert" class="cal-errors"><strong>일부 기록 조회 실패</strong><p>'+errorKeys.map(k=>esc(sourceNames[k]||k)+': '+esc(errors[k])).join(' · ')+'</p><p>조회하지 못한 항목은 기록 없음으로 판단하지 않습니다.</p><button type="button" id="calendarRetry">다시 확인</button></section>':''}
 <section class="card cal-board"><div class="cal-top"><div class="cal-mode"><button type="button" id="calendarMonth" aria-pressed="${mode==='month'}">월간</button><button type="button" id="calendarWeek" aria-pressed="${mode==='week'}">주간</button></div><button type="button" id="calendarToday" class="cal-today-btn">오늘</button></div>
 <div class="cal-period"><button type="button" id="calendarPrev" aria-label="이전 ${mode==='week'?'주':'달'}">‹</button><strong>${mode==='month'?start.slice(0,4)+'년 '+Number(start.slice(5,7))+'월':start.slice(0,4)+'년 '+short(start)+'–'+short(end)}</strong><button type="button" id="calendarNext" aria-label="다음 ${mode==='week'?'주':'달'}">›</button></div>
 <div class="cal-legend"><span class="cal-legend-time">분 · 기록된 시간</span><span class="cal-legend-est">≈ · MASTER 추정</span><span>📝 평가</span><span>🎁 보상</span></div>
 ${subjects?`<div class="cal-subject-legend" aria-label="학원 과목 아이콘">${subjects}</div>`:''}
 ${grid}<p class="hint cal-board-hint">— 시간 기록 없음 · 날짜를 누르면 하루 상세를 볼 수 있어요.</p><div class="cal-bottom-actions"><button type="button" id="calendarScheduleTop" class="ghost">학원 일정 수정</button><button type="button" id="calendarRefresh" class="ghost">새로고침</button></div></section>${details(byDay[focus],errors)}`;
}
