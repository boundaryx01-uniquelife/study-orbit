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
 const previous=state.attempts.filter(x=>x.itemId===item.id&&x.version===item.version&&x.mode==='practice');
 const streak=correct===true?1+((previous.at(-1)?.correct===true)?(previous.at(-1).streak||1):0):0;
 if(mode==='practice')Object.assign(a,{streak,due:plusDay(at,correct===true?[1,3,7][Math.min(streak-1,2)]:1)})
 return {...state,attempts:[...state.attempts,a]}
}
export function selectDaily(items,state,scope,today=day(),count=8){
 const all=items.filter(x=>x.pool==='practice'&&scope.includes(x.standard_code)); const last=x=>state.attempts.filter(a=>a.itemId===x.id&&a.version===x.version&&a.mode==='practice').at(-1);
 const sort=(a,b)=>{const rank=x=>{let l=last(x);return !l?1:l.due<=today&&l.correct===false?0:l.due<=today?2:3};return rank(a)-rank(b)|| (a.difficulty==='기초')-(b.difficulty==='기초')||a.id.localeCompare(b.id)};
 const eligible=all.filter(x=>!last(x)||last(x).due<=today).sort(sort);
 // Before filling by rank, cycle among active standards. Due errors retain priority within each round.
 const ranks=[...new Set(scope)],out=[],usedFamilies=new Set();
 while(out.length<count){let added=false;for(const code of ranks){const i=eligible.findIndex(x=>x.standard_code===code&&!usedFamilies.has(x.family||x.id));if(i>=0){let [q]=eligible.splice(i,1);out.push(q);usedFamilies.add(q.family||q.id);added=true;if(out.length===count)break}}if(!added)break}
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
// Select a fixed-size exam: balance selected standards first, then aim for
// 30% basic / 40% application / 30% transfer. Never reuse a known family.
export function selectExam(items,state,scope,count=10){
 if(!Number.isInteger(count)||count<1||count>30)return [];
 const remaining=pickExam(items,state,scope),out=[],byStandard=new Map(),byDifficulty=new Map();
 const target={기초:count*.3,적용:count*.4,전이:count*.3};
 while(out.length<count&&remaining.length){
  remaining.sort((a,b)=>(byStandard.get(a.standard_code)||0)-(byStandard.get(b.standard_code)||0)
   || ((target[b.difficulty]||0)-(byDifficulty.get(b.difficulty)||0))-((target[a.difficulty]||0)-(byDifficulty.get(a.difficulty)||0))
   || a.id.localeCompare(b.id));
  const q=remaining.shift();out.push(q);byStandard.set(q.standard_code,(byStandard.get(q.standard_code)||0)+1);
  byDifficulty.set(q.difficulty,(byDifficulty.get(q.difficulty)||0)+1);
 }
 return out
}
export function masteryStage(items,state,code,today=day()){
 const relevant=items.filter(q=>q.standard_code===code);
 const histories=new Map(relevant.map(q=>[q.id,state.attempts.filter(a=>a.itemId===q.id&&a.version===q.version)]));
 let firstSuccess=[],lastPractice=[],practiceSuccess=[];
 for(const q of relevant){let h=histories.get(q.id);if(!h.length)continue;
  let f=h[0],lastP=h.filter(a=>a.mode==='practice').at(-1);
  if(f.correct===true)firstSuccess.push({...f,family:q.family||q.id,difficulty:q.difficulty});
  if(lastP)lastPractice.push(lastP);
  let passed=h.find(a=>a.mode==='practice'&&a.correct===true);if(passed)practiceSuccess.push({...passed,family:q.family||q.id});
 }
 let unique=new Set(practiceSuccess.map(x=>x.family)),stage=0;
 if(practiceSuccess.length||firstSuccess.length)stage=1;
 if(unique.size>=2)stage=2;
 if(stage>=2&&firstSuccess.some(a=>['적용','전이'].includes(a.difficulty))&&new Set(firstSuccess.map(a=>a.family)).size>=3)stage=3;
 const firstDate=practiceSuccess.map(x=>x.at).sort()[0],practiceFamilies=new Set(practiceSuccess.map(x=>x.family));
 if(stage>=3&&firstDate&&firstSuccess.some(a=>a.mode==='exam'&&a.at>=plusDay(firstDate,3)&&!practiceFamilies.has(a.family)))stage=4;
 const reviewNeeded=lastPractice.some(a=>a.correct===false||a.due<=today);
 return {stage,label:['미평가','개념 확인','기본 확인','응용 확인','시간차 독립 검증'][stage],reviewNeeded,seen:histories.size-[...histories.values()].filter(h=>!h.length).length,practiceFamilies:unique.size}
}
export function progressSummary(items,state,codes,today=day()){
 let stages=codes.map(c=>masteryStage(items,state,c,today));
 return {total:codes.length,learned:stages.filter(s=>s.stage>=1).length,verified:stages.filter(s=>s.stage===4).length};
}
export function conceptStatus(items,state,code){
 const practice=items.filter(q=>q.pool==='practice'&&q.standard_code===code),a=state.attempts.filter(a=>a.standard===code&&a.mode==='practice');
 const last=practice.map(q=>a.filter(x=>x.itemId===q.id&&x.version===q.version).at(-1)).filter(Boolean);
 const m=masteryStage(items,state,code);
 return {...m,label:last.some(x=>x.correct===false)?'복습 필요':m.label,n:last.length,total:practice.length}
}
