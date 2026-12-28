// Pure study engine: versioned items, separate pools, no external services.
export const fresh=()=>({v:1,attempts:[],links:{},exams:[],exposedExam:[],scope:null,examDate:''});
export const day=(date=new Date())=>new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Seoul',year:'numeric',month:'2-digit',day:'2-digit'}).format(date);
export function plusDay(date,n){const d=new Date(date+'T12:00:00Z');d.setUTCDate(d.getUTCDate()+n);return d.toISOString().slice(0,10)}
export function grade(q,value){
 if(q.type==='written')return null;
 if(q.type==='number'){let t=String(value).trim();if(!/^[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?$/i.test(t))return false;return Number.isFinite(+t)&&Math.abs(+t-Number(q.answer))<1e-8}
 return String(value)===String(q.answer)
}
// Shuffle once at attempt start, never on re-render; preserve answer text and source item.
export function shuffleChoices(items,random=Math.random){
 return items.map(q=>{if(q.type!=='choice')return q;const options=[...q.options];
  for(let i=options.length-1;i>0;i--){let j=Math.floor(random()*(i+1));[options[i],options[j]]=[options[j],options[i]]}
  return {...q,options}
 })
}
export function addAttempt(state,{id,item,answer,correct,mode,at=day()}){
 if(state.attempts.some(a=>a.id===id))return state;
 const a={id,itemId:item.id,version:item.version,standard:item.standard_code,skill:item.skill,family:item.family||item.id,difficulty:item.difficulty,answer,correct,mode,at}
 const previous=sortedAttempts(state).filter(x=>x.itemId===item.id&&x.version===item.version&&x.mode==='practice'&&x.at<=at);
 const streak=correct===true?1+((previous.at(-1)?.correct===true)?(previous.at(-1).streak||1):0):0;
 if(mode==='practice')Object.assign(a,{streak,due:plusDay(at,correct===true?[1,3,7][Math.min(streak-1,2)]:1)})
 return {...state,attempts:[...state.attempts,a]}
}
// Sort by the date of an answer rather than arrival order (offline answers
// may sync later). Preserve the existing insertion order within the same date.
const sortedAttempts=state=>[...(state.attempts||[])].sort((a,b)=>String(a.at||'').localeCompare(String(b.at||'')));
const levels=['기초','적용','전이'];
const difficultyRank=q=>{const rank=levels.indexOf(q.difficulty);return rank<0?levels.length:rank};
const itemKey=q=>q.id+':'+q.version;
const attemptKey=a=>a.itemId+':'+a.version;
// Current-version evidence only. Late offline writes may arrive after a newer
// dated attempt; the learner's review screen uses the same order as mastery.
export function currentPracticeRecords(items,state,scope){
 const allowed=new Set(scope),bank=new Map(items.filter(q=>q.pool==='practice'&&allowed.has(q.standard_code)).map(q=>[itemKey(q),q]));
 const last=new Map();
 for(const a of sortedAttempts(state))if(a.mode==='practice'&&bank.has(attemptKey(a)))last.set(attemptKey(a),a);
 return [...bank].filter(([key])=>last.has(key)).map(([key,q])=>({q,a:last.get(key)}));
}
export function dueReviewRecords(records,today=day(),count=8){
 const ordered=records.filter(({a})=>typeof a.due==='string'&&a.due<=today).sort((x,y)=>(x.a.correct===false?0:x.a.correct===true?1:2)-(y.a.correct===false?0:y.a.correct===true?1:2)||String(x.a.due).localeCompare(String(y.a.due))||x.q.id.localeCompare(y.q.id));
 const families=new Set(),out=[];
 for(const record of ordered){
  if(out.length>=count)break;
  const family=record.q.family||record.q.id;if(families.has(family))continue;
  families.add(family);out.push(record);
 }
 return out;
}
// Reports must not display a revised question/answer as historical truth.
// Preserve the recorded outcome, response and metadata even when the exact
// item version is not in the current bank.
export function historicalResultRows(items,attempts,itemIds){
 const bank=new Map(items.map(q=>[q.id,q]));
 const saved=new Map((attempts||[]).map(a=>[a.itemId,a]));
 return (itemIds||[]).map(id=>{
  const a=saved.get(id)||null,q=bank.get(id)||null;
  return {id,a,q:a&&q&&a.version===q.version?q:null,reason:!a?'응답 기록 없음':!q?'기존 문항이 현재 은행에 없음':a.version!==q.version?'문항 버전 변경':''};
 });
}

export function selectDaily(items,state,scope,today=day(),count=8){
 const ranks=[...new Set(scope)],scopeSet=new Set(ranks),all=items.filter(x=>x.pool==='practice'&&scopeSet.has(x.standard_code));
 const histories=new Map(),started=new Set();
 for(const a of sortedAttempts(state)){
  if(a.mode!=='practice')continue;
  histories.set(attemptKey(a),a);
 }
 for(const q of all)if(histories.has(itemKey(q)))started.add(q.standard_code);
 const last=x=>histories.get(itemKey(x));
 // Dated errors first, then scheduled successful reviews, then unseen items.
 // Ungraded written responses remain available but not counted as evidence.
 const rank=x=>{const l=last(x);return !l?2:l.correct===false?0:l.correct===true?1:3};
 const eligible=all.filter(x=>!last(x)||last(x).due<=today).sort((a,b)=>rank(a)-rank(b)||difficultyRank(a)-difficultyRank(b)||a.id.localeCompare(b.id));
 const out=[],usedFamilies=new Set(),chosenByStandard=new Map();
 // When encountering a new standard, establish the foundations before transfer.
 // For a four-question confirmation this is two basic + two application if available;
 // multi-standard sessions still cycle across standards and use at least one basic
 // before application whenever each standard has two slots.
 const nominalSlots=Math.ceil(count/Math.max(1,ranks.length));
 const basicQuota=Math.max(1,Math.min(2,Math.floor(nominalSlots/2)));
 while(out.length<count){
  let added=false;
  for(const code of ranks){
   const fits=x=>x.standard_code===code&&!usedFamilies.has(x.family||x.id);
   let i=-1;
   if(!started.has(code)){
    const n=chosenByStandard.get(code)||0;
    if(n<basicQuota)i=eligible.findIndex(x=>fits(x)&&x.difficulty==='기초');
    else i=eligible.findIndex(x=>fits(x)&&x.difficulty==='적용');
   }
   if(i<0)i=eligible.findIndex(fits);
   if(i<0)continue;
   const [q]=eligible.splice(i,1);out.push(q);usedFamilies.add(q.family||q.id);
   chosenByStandard.set(code,(chosenByStandard.get(code)||0)+1);added=true;
   if(out.length===count)break;
  }
  if(!added)break;
 }
 return out
}
export function pickExam(items,state,scope){
 const used=new Set([...state.attempts.map(a=>a.itemId),...(state.exposedExam||[])]);
 const families=new Set([...state.attempts.map(a=>a.family).filter(Boolean),...items.filter(q=>used.has(q.id)).map(q=>q.family||q.id)]);
 const freshFamilies=new Set();return items.filter(q=>{
  const f=q.family||q.id;if(q.pool!=='exam'||!scope.includes(q.standard_code)||used.has(q.id)||families.has(f)||freshFamilies.has(f))return false;
  freshFamilies.add(f);return true
 })
}
// Convert 30/40/30 into integral quotas even for a shorter partial form.
// Largest remainders are assigned in stable difficulty order.
function examTarget(count){
 const raw=[count*.3,count*.4,count*.3],target=raw.map(Math.floor);
 const order=levels.map((_,i)=>i).sort((a,b)=>(raw[b]-target[b])-(raw[a]-target[a])||a-b);
 const extra=count-target.reduce((a,b)=>a+b,0);
 for(let i=0;i<extra;i++)target[order[i]]++;
 return Object.fromEntries(levels.map((d,i)=>[d,target[i]]));
}
// The UI can display the actual difficulty composition instead of implying a
// balanced mock exam when the finite unseen pool cannot meet its quota.
export function examDifficultyProfile(questions){
 const count=questions.length,target=examTarget(count),actual=Object.fromEntries(levels.map(d=>[d,questions.filter(q=>q.difficulty===d).length]));
 const shortages=levels.filter(d=>actual[d]<target[d]).map(d=>({difficulty:d,actual:actual[d],target:target[d],missing:target[d]-actual[d]}));
 return {count,actual,target,balanced:levels.every(d=>actual[d]===target[d]),shortages};
}
// Select a fixed-size exam: balance selected standards first, then aim for
// 30% basic / 40% application / 30% transfer. Never reuse a known family.
// If a quota cannot be met, prefer the easier eligible replacement instead
// of systematically overloading the learner with transfer items.
export function selectExam(items,state,scope,count=10){
 if(!Number.isInteger(count)||count<1||count>30)return [];
 const remaining=pickExam(items,state,scope),out=[],byStandard=new Map(),byDifficulty=new Map();
 const target=examTarget(count),gap=q=>(target[q.difficulty]||0)-(byDifficulty.get(q.difficulty)||0);
 const compareDifficulty=(a,b)=>{
  const ga=gap(a),gb=gap(b);
  return Math.max(ga,gb)>0?gb-ga||difficultyRank(a)-difficultyRank(b):difficultyRank(a)-difficultyRank(b);
 };
 while(out.length<count&&remaining.length){
  remaining.sort((a,b)=>(byStandard.get(a.standard_code)||0)-(byStandard.get(b.standard_code)||0)
   || compareDifficulty(a,b)||a.id.localeCompare(b.id));
  const q=remaining.shift();out.push(q);byStandard.set(q.standard_code,(byStandard.get(q.standard_code)||0)+1);
  byDifficulty.set(q.difficulty,(byDifficulty.get(q.difficulty)||0)+1);
 }
 return out
}
export function masteryStage(items,state,code,today=day()){
 const relevant=items.filter(q=>q.standard_code===code),itemMap=new Map(relevant.map(q=>[itemKey(q),q]));
 const histories=new Map(),familyHistories=new Map(),practiceFamilies=new Set();
 for(const a of sortedAttempts(state)){
  const q=itemMap.get(attemptKey(a));if(!q)continue;
  const h=histories.get(itemKey(q))||[];h.push(a);histories.set(itemKey(q),h);
  const family=q.family||q.id;
  if(a.mode==='practice')practiceFamilies.add(family);
  // Include ungraded exposures in family history, even though they cannot
  // supply a successful result or advance mastery. A later same-family
  // scored answer must not masquerade as a fresh independent exam item.
  const f=familyHistories.get(family)||[];f.push({...a,family,difficulty:q.difficulty,pool:q.pool});familyHistories.set(family,f);
 }
 const lastPractice=[],lastScoredPractice=[],practiceSuccess=[],currentPracticeFamilies=new Set();
 for(const q of relevant){
  const h=histories.get(itemKey(q))||[],graded=h.filter(a=>a.mode==='practice'&&typeof a.correct==='boolean');
  const latest=graded.at(-1),passed=graded.find(a=>a.correct===true),family=q.family||q.id;
  // Retain all item-level review flags, even if another related family item succeeds.
  const last=h.filter(a=>a.mode==='practice').at(-1);
  if(last)lastPractice.push(last);
  if(latest)lastScoredPractice.push(latest);
  if(passed)practiceSuccess.push(passed);
  if(latest?.correct===true)currentPracticeFamilies.add(family);
 }
 const firstSuccess=[];
 for(const f of familyHistories.values()){
  const latestGraded=f.filter(a=>typeof a.correct==='boolean').at(-1);
  if(f[0].correct===true&&latestGraded?.correct===true)firstSuccess.push(f[0]);
 }
 // Current rather than purely historical proof: an unresolved failure can
 // revoke a verification stage without deleting its original attempt record.
 let stage=0;
 if(currentPracticeFamilies.size||firstSuccess.length)stage=1;
 if(currentPracticeFamilies.size>=2)stage=2;
 if(stage>=2&&firstSuccess.some(a=>a.difficulty==='적용'||a.difficulty==='전이')&&firstSuccess.length>=3)stage=3;
 const firstDate=practiceSuccess.map(x=>x.at).filter(x=>/^\d{4}-\d{2}-\d{2}$/.test(x||'')).sort()[0],delayed=[];
 if(firstDate){
  const threshold=plusDay(firstDate,3);
  for(const [family,history] of familyHistories){
   const a=history[0];if(a.mode==='exam'&&a.pool==='exam'&&typeof a.correct==='boolean'&&a.at>=threshold&&!practiceFamilies.has(family))delayed.push(a);
  }
 }
 // Three unique delayed independent exam items are the minimum. Use up to
 // the five most recent scored independent items so later learning can repair
 // earlier exam errors; the newest evidence must not itself be an error.
 delayed.sort((a,b)=>String(a.at).localeCompare(String(b.at)));
 const recentDelayed=delayed.slice(-5);
 const delayedCorrect=recentDelayed.filter(a=>a.correct===true).length;
 const recentPracticeError=lastScoredPractice.some(a=>a.correct===false);
 const latestExam=sortedAttempts(state).filter(a=>a.mode==='exam'&&typeof a.correct==='boolean'&&itemMap.has(attemptKey(a))).at(-1);
 const recentExamError=latestExam?.correct===false;
 const recentError=recentPracticeError||recentExamError;
 if(stage>=3&&recentDelayed.length>=3&&delayedCorrect>=3&&delayedCorrect/recentDelayed.length>=.8&&recentDelayed.at(-1)?.correct===true&&!recentError)stage=4;
 const reviewNeeded=recentError||lastPractice.some(a=>a.due<=today);
 return {stage,label:['미평가','개념 확인','기본 확인','응용 확인','시간차 독립 검증'][stage],reviewNeeded,recentError,seen:histories.size,practiceFamilies:currentPracticeFamilies.size,delayedCorrect,delayedTotal:recentDelayed.length}
}
export function progressSummary(items,state,codes,today=day()){
 let stages=codes.map(c=>masteryStage(items,state,c,today));
 return {total:codes.length,learned:stages.filter(s=>s.stage>=1).length,verified:stages.filter(s=>s.stage===4).length};
}
export function conceptStatus(items,state,code){
 const practice=items.filter(q=>q.pool==='practice'&&q.standard_code===code),last=currentPracticeRecords(items,state,[code]);
 const m=masteryStage(items,state,code);
 return {...m,label:m.recentError?'복습 필요':m.label,n:last.length,total:practice.length}
}
