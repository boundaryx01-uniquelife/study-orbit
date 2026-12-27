// Rendering only: calendar-core projects account-scoped source records.
import {datePlus,mondayOf,weekday,kstDay} from './core.js';
const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const dayNames=['일','월','화','수','목','금','토'];
const sourceNames={orbit:'ORBIT',master:'MASTER',bookleader:'북리더',voca:'VOCA',teaching:'아빠 평가',schedule:'학원 일정'};
const planStatus={planned:'예정',moved:'보강',cancelled:'휴강'};
const finite=n=>n!==null&&n!==undefined&&Number.isFinite(Number(n))&&Number(n)>=0;
const num=n=>finite(n)?Math.round(Number(n)*10)/10:0;
const short=d=>d.slice(5).replace('-','.');
const dayTitle=d=>d.slice(0,4)+'년 '+Number(d.slice(5,7))+'월 '+Number(d.slice(8))+'일 ('+dayNames[weekday(d)]+')';
function dates(start,end){const a=[];for(let d=start;d<=end;d=datePlus(d,1))a.push(d);return a}
function monthAt(d,delta){const x=new Date(d+'T12:00:00Z');x.setUTCDate(1);x.setUTCMonth(x.getUTCMonth()+delta);return x.toISOString().slice(0,10)}
export function calendarPeriod(mode,focus){if(mode==='week'){const start=mondayOf(focus);return {start,end:datePlus(start,6)}}const start=focus.slice(0,7)+'-01';return {start,end:datePlus(monthAt(start,1),-1)}}
export function shiftCalendarDate(mode,focus,step){if(mode==='week')return datePlus(focus,7*step);const month=monthAt(focus,step),last=Number(datePlus(monthAt(month,1),-1).slice(8));return month.slice(0,8)+String(Math.min(Number(focus.slice(8)),last)).padStart(2,'0')}
const otherRecord=a=>a.source==='voca'||a.source==='teaching'||a.unassigned===true;
function dayStats(d){const plans=d.planned||[],records=d.actual||[];return {plans,active:plans.filter(p=>p.status!=='cancelled'),cancelled:plans.filter(p=>p.status==='cancelled'),learn:records.filter(a=>!otherRecord(a)),other:records.filter(otherRecord)}}
function daySummary(d,errors,compact){
 const st=dayStats(d),otherCount=st.other.reduce((n,a)=>n+(a.source==='voca'&&finite(a.count)?Number(a.count):1),0),studyErr=['orbit','master','bookleader'].some(k=>errors[k]),otherErr=['voca','teaching'].some(k=>errors[k]),pieces=[];
 if(errors.schedule)pieces.push(['cal-plan',compact?'예 ?':'학원 일정 확인 불가']);
 else{
  if(st.active.length)pieces.push(['cal-plan',compact?'예 '+st.active.length:'학원 예정·보강 '+st.active.length+'건']);
  if(st.cancelled.length)pieces.push(['cal-canceled',compact?'휴 '+st.cancelled.length:'휴강 '+st.cancelled.length+'건']);
 }
 if(st.learn.length||studyErr)pieces.push(['cal-record',compact?'학 '+(st.learn.length||'?')+(st.learn.length&&studyErr?'*':''):'학습 기록 '+(st.learn.length?st.learn.length+'건':'확인 불가')+(st.learn.length&&studyErr?' (일부)':'')]);
 if(!errors.orbit&&d.manualMinutes>0)pieces.push(['cal-time',compact?'수'+num(d.manualMinutes):'기록 '+num(d.manualMinutes)+'분 (미검증)']);
 if(!errors.master&&d.measuredMinutes>0)pieces.push(['cal-estimate',compact?'활'+num(d.measuredMinutes):'활성 추정 '+num(d.measuredMinutes)+'분']);
 if(otherCount||otherErr)pieces.push(['cal-other',compact?'별 '+(otherCount||'?')+(otherCount&&otherErr?'*':''):'별도 활동 '+(otherCount?otherCount+'건':'확인 불가')+(otherCount&&otherErr?' (일부)':'')]);
 return pieces;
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
function previewPlan(p){return `<span class="cal-preview cal-plan ${p.status==='cancelled'?'cal-canceled':''}">${esc(p.start)}–${esc(p.end)} ${esc(p.title||p.subject)} <small>${esc(planStatus[p.status]||'예정')}</small></span>`}
function previewActual(a){const metric=actualMetrics(a)[0],time=timeLabel(a);return `<span class="cal-preview ${otherRecord(a)?'cal-other':'cal-record'}">${esc(sourceNames[a.source]||a.source)} · ${esc(actualTitle(a))}${metric?' · '+esc(metric):''}${time?' <small>'+esc(time)+'</small>':''}</span>`}
function planRow(p){const origin=p.sourceDate&&p.sourceDate!==p.date?' · 원래 '+p.sourceDate:'';return `<article class="cal-plan-row ${p.status==='cancelled'?'cal-canceled':''}" data-source-month="${esc(p.sourceMonth||p.date.slice(0,7))}"><div class="cal-row-head"><span class="cal-tag cal-plan">${esc(planStatus[p.status]||'예정')}</span><span class="cal-record-clock">${esc(p.start)}–${esc(p.end)}</span>${p.frozen?'<span class="cal-tag">확정</span>':''}</div><strong>${esc(p.title||p.subject)}</strong><p>${esc(p.subject||'')}${esc(origin)}</p>${p.crossMonth&&!p.frozen?`<button type="button" class="cal-origin" data-calendar-origin="${esc(p.sourceMonth)}">원래 월 일정 수정</button>`:''}</article>`}
function actualRow(a){const duration=timeLabel(a),metrics=actualMetrics(a),isOther=otherRecord(a),knownDuration=finite(a.minutes)&&!isOther&&(a.durationKind==='manual'||a.durationKind==='timed');return `<article class="${isOther?'cal-other-row':'cal-study-row'} ${knownDuration||duration?'':'cal-untimed-row'}"><div class="cal-row-head"><span class="cal-tag ${isOther?'cal-other':'cal-record'}">${esc(sourceNames[a.source]||a.source)}</span>${duration?'<span class="cal-record-clock">'+esc(duration)+'</span>':''}</div><strong>${esc(actualTitle(a))}</strong>${metrics.length?'<p>'+metrics.map(esc).join(' · ')+'</p>':''}${a.note?'<p class="cal-note">'+esc(a.note)+'</p>':''}${!knownDuration&&!duration&&!isOther?'<p class="cal-note">시간 기록 없음 · 성과 기록만 표시</p>':''}</article>`}
function details(d,errors){
 const st=dayStats(d),studyErrors=['orbit','master','bookleader'].filter(k=>errors[k]),otherErrors=['voca','teaching'].filter(k=>errors[k]);
 return `<section id="calendarDayDetails" class="card cal-details" aria-live="polite"><div class="cal-detail-head"><div><span class="eyebrow">DAY DETAIL</span><h2>${esc(dayTitle(d.date))}</h2></div><button type="button" id="calendarSchedule" class="cal-edit-link">학원 일정 입력·수정</button></div>
 <h3 class="cal-section-title"><span class="cal-dot cal-plan"></span>학원 예정 일정</h3>${errors.schedule?'<p class="cal-note">학원 일정 연결 실패 · 일정 없음으로 간주하지 않습니다.</p>':st.plans.map(planRow).join('')||'<p class="cal-note">등록한 학원 일정이 없습니다.</p>'}
 <h3 class="cal-section-title"><span class="cal-dot cal-record"></span>학습 기록</h3>
 <div class="cal-detail-totals"><span>ORBIT 기록 <strong>${errors.orbit?'조회 실패':d.manualUnknown&&!d.manualMinutes?'시간 미기록':num(d.manualMinutes)+'분'+(d.manualUnknown?' + 미기록':'')}</strong> <small>미검증</small></span><span>MASTER 활성 추정 <strong>${errors.master?'조회 실패':d.masterDurationUnknown&&!d.measuredMinutes?'시간 미기록':num(d.measuredMinutes)+'분'+(d.masterDurationUnknown?' + 미기록':'')}</strong></span></div>
 ${studyErrors.length?'<p class="cal-note">일부 조회 실패: '+studyErrors.map(k=>sourceNames[k]).join(' · ')+'</p>':''}
 ${st.learn.map(actualRow).join('')||'<p class="cal-note">'+(studyErrors.length?'확인 가능한 기록이 없습니다.':'이날 학습 기록이 없습니다.')+'</p>'}
 <h3 class="cal-section-title"><span class="cal-dot cal-other"></span>별도 활동 · 학습시간 제외</h3>${otherErrors.length?'<p class="cal-note">일부 조회 실패: '+otherErrors.map(k=>sourceNames[k]).join(' · ')+'</p>':''}${st.other.map(actualRow).join('')||'<p class="cal-note">'+(otherErrors.length?'확인 가능한 별도 기록이 없습니다.':'별도 기록이 없습니다.')+'</p>'}
 <p class="hint">예정 시간, 입력된 학습시간, 활성 창 추정 시간은 서로 합산하지 않습니다. 시간 없는 응답·독서·대결·아빠 평가는 시각을 만들어 넣지 않습니다.</p></section>`;
}
export function calendarMarkup({byDay,focus,mode,errors={},today=kstDay(Date.now())}){
 const {start,end}=calendarPeriod(mode,focus),days=dates(start,end);
 const dayClass=d=>`${d===today?'cal-today ':''}${d===focus?'cal-selected ':''}`;
 const aria=(d,parts)=>esc(dayTitle(d)+(parts.length?' · '+parts.map(([,x])=>x).join(' · '):''));
 const errorKeys=Object.keys(errors).filter(k=>errors[k]),grid=mode==='month'?
 `<div class="cal-weekdays">${['월','화','수','목','금','토','일'].map(x=>'<span>'+x+'</span>').join('')}</div><div class="cal-month-grid">${Array.from({length:(weekday(start)+6)%7},()=>'<span class="cal-blank" aria-hidden="true"></span>').join('')}${days.map(d=>{const parts=daySummary(byDay[d],errors,true);return `<button type="button" class="cal-cell ${dayClass(d)}" data-calendar-day="${d}" aria-label="${aria(d,daySummary(byDay[d],errors,false))}" aria-pressed="${d===focus}" ${d===today?'aria-current="date"':''}><span class="cal-date-num">${Number(d.slice(8))}</span>${parts.map(([c,t])=>`<span class="cal-cell-line ${c}">${esc(t)}</span>`).join('')}</button>`}).join('')}</div>`:
 `<div class="cal-week-list">${days.map(d=>{const day=byDay[d],parts=daySummary(day,errors,false),st=dayStats(day),preview=[...st.plans.slice(0,2).map(previewPlan),...st.learn.slice(0,2).map(previewActual),...st.other.slice(0,1).map(previewActual)],extra=st.plans.length+st.learn.length+st.other.length-preview.length;return `<button type="button" class="cal-week-day ${dayClass(d)}" data-calendar-day="${d}" aria-label="${aria(d,parts)}" aria-pressed="${d===focus}" ${d===today?'aria-current="date"':''}><span class="cal-week-date"><b>${Number(d.slice(8))}</b><small>${dayNames[weekday(d)]}요일</small></span><span class="cal-week-body"><span class="cal-week-summary">${parts.length?parts.map(([c,t])=>`<span class="${c}">${esc(t)}</span>`).join(''):'<span class="cal-note">일정·기록 없음</span>'}</span>${preview.join('')}${extra>0?'<span class="cal-note">외 '+extra+'건 · 날짜를 눌러 상세 확인</span>':''}</span></button>`}).join('')}</div>`;
 return `<div class="eyebrow">STUDY CALENDAR</div><h1>학습 달력</h1><p class="hint">학원 계획과 기록된 학습을 같은 날짜에서 비교합니다. 시간을 확인할 수 없는 성과 기록은 별도로 표시합니다.</p>
 ${errorKeys.length?'<section id="calendarSourceErrors" role="alert" class="cal-errors"><strong>일부 기록을 불러오지 못했습니다.</strong><p>'+errorKeys.map(k=>esc(sourceNames[k]||k)+': '+esc(errors[k])).join(' · ')+'</p><p>조회 실패 항목을 0건이나 0분으로 간주하지 않습니다. * 확인 가능한 일부 기록만 표시합니다.</p><button type="button" id="calendarRetry">다시 확인</button></section>':''}
 <section class="card cal-board"><div class="cal-top"><div class="cal-mode"><button type="button" id="calendarMonth" aria-pressed="${mode==='month'}">월간</button><button type="button" id="calendarWeek" aria-pressed="${mode==='week'}">주간</button></div><button type="button" id="calendarToday" class="cal-today-btn">오늘</button></div>
 <div class="cal-period"><button type="button" id="calendarPrev" aria-label="이전 ${mode==='week'?'주':'달'}">‹</button><strong>${mode==='month'?start.slice(0,4)+'년 '+Number(start.slice(5,7))+'월':start.slice(0,4)+'년 '+short(start)+'–'+short(end)}</strong><button type="button" id="calendarNext" aria-label="다음 ${mode==='week'?'주':'달'}">›</button></div>
 <div class="cal-legend"><span class="cal-plan">예: 학원 예정</span><span class="cal-record">학: 학습 기록</span><span class="cal-time">수: ORBIT 기록 분</span><span class="cal-estimate">활: 활성 추정 분</span><span class="cal-canceled">휴: 휴강</span><span class="cal-other">별: 대결·아빠 평가 등</span></div>
 ${grid}<p class="hint">날짜를 눌러 하루 상세를 확인하세요.</p><div class="cal-bottom-actions"><button type="button" id="calendarScheduleTop" class="primary">학원 일정 입력·수정</button><button type="button" id="calendarRefresh" class="ghost">최신 기록 새로고침</button></div></section>${details(byDay[focus],errors)}`;
}
