import {weekday} from './core.js';
import {recordedSources} from './calendar-core.js';
const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const names={orbit:'ORBIT',academy:'숙제',booklog:'문제집',master:'MASTER',bookleader:'독서',voca:'VOCA',teaching:'아빠 평가'};
const weekdays=['일','월','화','수','목','금','토'];
const short=d=>Number(d.slice(5,7))+'/'+Number(d.slice(8));
const minute=n=>n>0&&n<1?'1분 미만':Math.round(n)+'분';
const time=(value,known,failed,unknown=0)=>failed?'조회 불가':known?minute(value)+(unknown?'*':''):unknown?'시간 미기록':'기록 없음';
const count=(n,unit,known=true,partial=false)=>n===null?'조회 불가':!known?(partial?'미기록':'기록 없음'):n+unit+(partial?'*':'');
const dayNames=d=>[...new Set(d.actual.filter(a=>[...recordedSources,'master','bookleader'].includes(a.source)).map(a=>a.source==='bookleader'?'독서':a.source==='voca'?'VOCA 대결':a.source==='teaching'?'아빠 평가':a.subject||'학습'))];
function scheduleLine(d,label,failed){
 const plans=d.planned||[];
 return `<div class="hub-today-plan"><span>${label}</span><div>${failed?'<span class="hub-muted">조회 불가</span>':plans.length?plans.map(o=>`<span class="hub-plan-brief ${o.status==='cancelled'?'hub-cancel':''}"><b>${esc(o.subject||o.title)}</b> <time>${esc(o.start)}–${esc(o.end)}</time>${o.status==='cancelled'?' <small>휴강</small>':o.status==='moved'?' <small>보강</small>':''}${(o.pickupAlerts||[]).length?' <small class="hub-pickup-time">픽업 예정 시각 · 발송 미확인 '+o.pickupAlerts.map(a=>esc((a.kind==='start'?'등원':'하원')+' '+(a.alertDate!==o.date?a.alertDate+' ':'')+a.alertTime)).join(' · ')+'</small>':''}</span>`).join(''):'<span class="hub-muted">학원 없음</span>'}</div></div>`;
}
function overviewTime(d,w,m,errors){
 const value=(s,kind)=>kind==='manual'?time(s.manual,s.manualKnown,recordedSources.some(k=>errors[k]),s.manualUnknown):time(s.estimated,s.estimated>0,errors.master,s.masterDurationUnknown);
 const todayManual=time(d.manualMinutes,d.manualKnown,recordedSources.some(k=>errors[k]),d.manualUnknown),todayEstimate=time(d.measuredMinutes,d.measuredMinutes>0,errors.master,d.masterDurationUnknown);
 const days=s=>s.learnerDaysPartial&&!s.learnerDays?'조회 불가':s.learnerDays+'일'+(s.learnerDaysPartial?'*':'');
 return `<table class="hub-overview-time"><thead><tr><th scope="col">학습 기록</th><th scope="col">오늘</th><th scope="col">이번 주</th><th scope="col">이번 달</th></tr></thead><tbody><tr class="hub-time-manual"><th scope="row"><i></i> ORBIT 기록</th><td>${esc(todayManual)}</td><td>${esc(value(w,'manual'))}</td><td>${esc(value(m,'manual'))}</td></tr><tr class="hub-time-estimate"><th scope="row"><i></i> MASTER 추정</th><td>${esc(todayEstimate)}</td><td>${esc(value(w,'estimate'))}</td><td>${esc(value(m,'estimate'))}</td></tr></tbody></table><p class="hub-time-days">학습 기록일 · 이번 주 <b>${esc(days(w))}</b> · 이번 달 <b>${esc(days(m))}</b></p>`;
}
function metrics(s){
 return [
  ['MASTER 응답 (전체)',count(s.masterItems,'문항',s.masterKnown>0,s.masterUnknown)],
  ['그중 시험 응답',count(s.masterExamItems,'문항',s.masterExamEvents>0&&(s.masterExamItems>0||!s.masterUnknown),s.masterExamEvents>0&&s.masterUnknown)],
  ['학원 숙제 완료',count(s.academyDone,'개',s.academyDone>0)],
  ['ORBIT 문제 풀이',count(s.problemSolved,'문제',s.problemKnown,s.problemUnknown)],
  ['ORBIT 문제 오답',count(s.problemWrong,'문제',s.problemWrongKnown,s.problemWrongUnknown)],
  ['목표 완료',s.goalTotal===null?'조회 불가':s.goalTotal?s.goalDone+'/'+s.goalTotal+'개':'목표 없음'],
  ['독서량',count(s.readingPages,'쪽',s.readingPagesKnown>0,s.readingPagesUnknown)],
  ['완독 기록',count(s.readingBooks,'건',s.readingBooksKnown>0,s.readingBooksUnknown)],
  ['VOCA 대결 (계정)',count(s.vocaBattles,'회',s.vocaBattles>0)],
  ['아빠 평가',count(s.teachingAttempts,'회',s.teachingAttempts>0)],
  ['아빠 평가 만점',count(s.teachingPerfect,'회',s.teachingAttempts>0)],
 ];
}
const metricTable=(w,m)=>{const a=metrics(w),b=metrics(m);return `<table class="hub-metric-table"><thead><tr><th scope="col">활동</th><th scope="col">이번 주</th><th scope="col">이번 달</th></tr></thead><tbody>${a.map(([label,value],i)=>`<tr><th scope="row">${esc(label)}</th><td>${esc(value)}</td><td>${esc(b[i][1])}</td></tr>`).join('')}</tbody></table>`};
function graph(summary,errors){
 const max=Math.max(1,...summary.daily.flatMap(x=>x.day&&!x.future?[!recordedSources.some(k=>errors[k])&&x.day.manualKnown?x.day.manualMinutes:0,!errors.master?x.day.measuredMinutes:0]:[]));
 const band=(x,type,value,known,failed)=>{const h=known&&value>0?Math.max(4,Math.round(value/max*100)):0;return `<span class="hub-track ${type} ${x.future?'hub-future':failed?'hub-failed':!known?'hub-no-record':''}" aria-hidden="true">${x.future?'':failed?'<i>?</i>':known?value===0?'<i>0</i>':'<i style="height:'+h+'%"></i>':'<i>·</i>'}</span>`};
 return `<div class="hub-chart-legend"><span><i></i> 기록 시간</span><span><i></i> MASTER 추정</span><span>· 미기록</span>${recordedSources.some(k=>errors[k])||errors.master?'<span>? 조회 불가</span>':''}</div><div class="hub-7day" aria-label="이번 주 날짜별 학습시간">${summary.daily.map(x=>{const d=x.day||{},a=!!d.manualKnown,b=d.measuredMinutes>0,label=x.future?'아직 오지 않은 날':'ORBIT '+time(d.manualMinutes,a,recordedSources.some(k=>errors[k]),d.manualUnknown)+' · MASTER '+time(d.measuredMinutes,b,errors.master,d.masterDurationUnknown);return `<button type="button" data-hub-date="${x.date}" class="hub-graph-day ${x.future?'hub-future':''}" aria-label="${esc(x.date+' '+label)}" title="${esc(label)}"><span class="hub-graph-bars">${band(x,'manual',d.manualMinutes,a,recordedSources.some(k=>errors[k]))}${band(x,'estimate',d.measuredMinutes,b,errors.master)}</span><span>${weekdays[weekday(x.date)]}<small>${Number(x.date.slice(8))}</small></span></button>`}).join('')}</div>`;
}
function subjects(s){
 const rows=s.subjects;
 if(!rows.length)return '<p class="hub-empty">확인된 과목 기록 없음</p>';
 return `<div class="hub-subject-list">${rows.map(a=>`<div><strong>${esc(a.subject)}</strong><span>${a.manualKnown?'기록 '+minute(a.manual):''}${a.manualKnown&&a.estimatedKnown?' · ':''}${a.estimatedKnown?'추정 '+minute(a.estimated):''}${!a.manualKnown&&!a.estimatedKnown?'활동 기록':''}</span></div>`).join('')}</div>`;
}
function recent(r){
 const m=[];
 if(r.manualKnown)m.push('기록 '+minute(r.manual));
 if(r.estimatedKnown)m.push('추정 '+minute(r.estimated));
 if(r.itemsKnown)m.push(r.items+(['booklog','orbit'].includes(r.source)?'문제':'문항'));
 if(r.pagesKnown)m.push(r.pages+'쪽');
 if(r.source==='voca')m.push(r.count+'회');
 if(r.source==='teaching')m.push(r.score!==null&&r.total!==null?r.score+'/'+r.total+'점':r.count+'회');
 return m.join(' · ')||'활동 기록';
}
export function dashboardMarkup(s,errors={},context={}){
 const d=s.today,n=s.tomorrow,w=s.weekly,m=s.monthly;
 const weekLabel=short(s.range.weekStart)+'–'+short(d.date),monthLabel=Number(d.date.slice(5,7))+'월 1일–'+Number(d.date.slice(8))+'일';
 const todayActivities=dayNames(d);
 const goals=d.goals||[],pendingGoal=goals.filter(g=>!g.done).length;
 const wallet=context.wallet,selected=wallet?.characters?.find(c=>c.id===wallet.recipient_id);
 const balance=selected&&Number.isSafeInteger(selected.balance)&&selected.balance>=0?selected.balance:null;
 const parentOpen=!!context.parentOpen;
 const walletSummary=balance!==null?'<p>'+esc(selected.name)+' 남은 자율시간 <b>'+balance+'분</b> · <a href="#reward" data-hub-reward>보상함</a></p>':wallet?'<p class="hint">보상함에서 받을 학습자를 지정하세요.</p>':'';
 const parentSummary=parentOpen?'<p class="hint">아빠 평가 응시 대기 중 · <a href="/master/teach.html">평가 열기</a></p>':'';
 const learner=context.learner?.week,learnerMonth=context.learner?.month;
 const recordText=r=>r.win+'승 '+r.draw+'무 '+r.loss+'패'+(r.partial?' (일부 미확인)':'');
 const learnerLine=learner&&learnerMonth?'<div class="hub-voca-summary"><strong>'+esc(learner.name)+' · VOCA 개인 전적</strong><p>주간 '+esc(recordText(learner))+' · 월간 '+esc(recordText(learnerMonth))+'</p><p>현재 '+learner.current+'연승 · 최고 '+learner.best+'연승</p></div>':'';
 const goalText=errors.goals?'목표 조회 불가':goals.length?'오늘 목표 '+(goals.length-pendingGoal)+'/'+goals.length+' 완료':'오늘 공부를 시작해 볼까요?';

 return `<div class="hub-dashboard hub-overview hub-layout-refined"><section class="hub-overview-head"><div><h1>학습 현황</h1><p>${esc(d.date.replaceAll('-','.'))} (${weekdays[weekday(d.date)]})</p></div><div class="hub-app-strip" aria-label="학습 앱"><a href="/master/"><img src="../master/assets/logo.webp" alt=""><b>MASTER</b></a><a href="/voca/"><img src="../img/tabs/battle.webp" alt=""><b>VOCA</b></a><a href="/bookleader/"><img src="../img/tabs/books.webp" alt=""><b>BookLeader</b></a></div></section>
 ${Object.values(errors).some(Boolean)?'<p class="notice hub-notice" role="alert">일부 기록 조회에 실패했습니다. 조회 불가 항목은 0으로 표시하지 않습니다.</p>':''}
 <section class="hub-dashboard-card hub-today-strip"><div><h2>오늘의 학습</h2><p>${todayActivities.length?todayActivities.map(esc).join(' · '):'아직 공부 기록이 없어요.'}</p><p class="hub-action-caption">${esc(goalText)}</p><a class="hub-start-action" href="/?view=study">${context.timerActive?'공부 이어하기':'공부 시작하기'} →</a></div><div class="hub-schedule-brief">${scheduleLine(d,'오늘',errors.schedule)}${scheduleLine(n,'내일',errors.schedule)}</div></section>
 <section class="hub-dashboard-card hub-time-overview"><div class="hub-section-head"><h2>학습 시간</h2></div>${overviewTime(d,w,m,errors)}<p class="hint">ORBIT는 공부·완료 숙제·문제집 직접 기록 시간입니다. MASTER 추정은 별도입니다.</p></section>
 <div class="hub-overview-grid"><section class="hub-dashboard-card hub-week-overview"><div class="hub-section-head"><h2>이번 주 학습 흐름</h2><span class="hub-period">${weekLabel}</span></div>${graph(s,errors)}<div class="hub-section-head hub-divider"><h3>과목별 실적</h3><span class="hint">기록 / 추정 구분</span></div>${subjects(w)}</section>
 <section class="hub-dashboard-card hub-month-overview"><div class="hub-section-head"><h2>학습 활동 실적</h2><span class="hub-period">주간 · 월간</span></div>${metricTable(w,m)}${learnerLine}<div class="hub-reward-summary"><h3>이번 주 보상</h3>${walletSummary}${parentSummary}<div><span>자율시간 적립 <b>${w.earned===null?'조회 불가':w.earned+'분'}</b></span><span>적립 대기 <b>${w.pending===null?'조회 불가':w.pending+'분'}</b></span></div><p class="hint">이번 달 적립 ${m.earned===null?'조회 불가':m.earned+'분'} · 쿠폰 ${m.coupons===null?'조회 불가':m.coupons+'장'}</p></div></section>
 <section class="hub-dashboard-card hub-recent"><div class="hub-section-head"><h2>최근 학습 활동</h2><span class="hub-period">최근 30일 · 날짜별</span></div>${s.recent.length?s.recent.map(r=>`<button type="button" class="hub-recent-row" data-hub-date="${r.date}"><time>${short(r.date)}</time><span class="hub-recent-source">${esc(names[r.source]||r.source)}</span><span class="hub-recent-name">${esc(r.source==='voca'?'단어 대결':r.source==='teaching'?'설명 활동':r.title)}</span><b>${esc(recent(r))}</b><span aria-hidden="true">›</span></button>`).join(''):'<p class="hub-empty">확인된 최근 활동이 없습니다.</p>'}</section></div>
 <p class="hint hub-disclaimer">* 시간·성과 일부 미기록. VOCA는 계정 활동 수, 아빠 평가는 설명 활동 결과입니다.</p></div>`;
}
