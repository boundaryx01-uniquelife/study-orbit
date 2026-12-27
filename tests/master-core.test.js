import test from 'node:test';import assert from 'node:assert/strict';import data from '../public/master/data.js';import {fresh,day,plusDay,grade,shuffleChoices,addAttempt,selectDaily,pickExam,selectExam,examDifficultyProfile,conceptStatus,masteryStage,progressSummary} from '../public/master/core.js';
const q=data.items, codes=data.curriculum.slice(0,4).map(s=>s.code),today='2026-12-26';
test('data contracts: 31 standards, 237 terms, versioned original items, separate pools',()=>{assert.equal(data.curriculum.length,31);assert.equal(data.curriculum.flatMap(s=>s.words).length,237);assert.equal(new Set(q.map(i=>i.id)).size,q.length);assert.equal(q.length,1280);assert.equal(q.filter(i=>i.pool==='practice').length,650);assert.equal(q.filter(i=>i.pool==='exam').length,630);assert.equal(new Set(q.map(i=>i.standard_code)).size,31);for(const i of q){assert.ok(data.curriculum.some(s=>s.code===i.standard_code));assert.equal(i.review_status,'draft_pending_teacher_review');if(i.type==='choice')assert.equal(i.options.filter(o=>o===i.answer).length,1)}});
test('KST dates and strict numeric/choice/written grading',()=>{assert.equal(day(new Date('2026-12-25T15:00:00Z')),today);assert.equal(plusDay('2026-12-31',1),'2027-01-01');let n=q.find(x=>x.type==='number'), c=q.find(x=>x.type==='choice'), w=q.find(x=>x.type==='written');assert.equal(grade(n,n.answer),true);assert.equal(grade(n,n.answer+'abc'),false);assert.equal(grade(n,''),false);assert.equal(grade(c,c.answer),true);assert.equal(grade(w,'arbitrary'),null)});
test('practice and holdout disjoint; exposed holdout cannot be re-used',()=>{let s=fresh(),d=selectDaily(q,s,codes,today),e=pickExam(q,s,codes);assert.equal(d.length,8);assert(e.length>=10);assert.ok(e.every(i=>!d.some(j=>j.id===i.id)));assert.equal(pickExam(q,{...s,exposedExam:e.map(x=>x.id)},codes).length,0);assert.equal(pickExam(q,s,[]).length,0)});
test('duplicate idempotency, successive due dates, unknown not mastery',()=>{let s=fresh(),i=q.find(x=>x.pool==='practice'&&x.type==='choice');assert.equal(conceptStatus(q,s,i.standard_code).label,'미평가');s=addAttempt(s,{id:'a',item:i,answer:i.answer,correct:true,mode:'practice',at:today});assert.equal(s.attempts[0].due,'2026-12-27');let dup=addAttempt(s,{id:'a',item:i,answer:i.answer,correct:true,mode:'practice',at:today});assert.equal(dup.attempts.length,1);assert.ok(!selectDaily(q,s,codes,today,99).some(x=>x.id===i.id));s=addAttempt(s,{id:'b',item:i,answer:i.answer,correct:true,mode:'practice',at:'2026-12-27'});assert.equal(s.attempts.at(-1).due,'2026-12-30');s=addAttempt(s,{id:'c',item:i,answer:'x',correct:false,mode:'practice',at:'2026-12-30'});assert.equal(conceptStatus(q,s,i.standard_code).label,'복습 필요');assert.equal(s.attempts.at(-1).due,'2026-12-31')});

test('progress requires independent evidence; same-family repeats and page exposure do not advance',()=>{let s=fresh(),code=codes[0],practice=q.filter(x=>x.pool==='practice'&&x.standard_code===code),exam=q.find(x=>x.pool==='exam'&&x.standard_code===code);assert.deepEqual(progressSummary(q,s,codes,today),{total:4,learned:0,verified:0});const one=practice.find(x=>x.family==='time-scale-order'),two=practice.find(x=>x.family==='laser-round-trip'),three=practice.find(x=>x.family==='instrument-matching');s=addAttempt(s,{id:'a1',item:one,answer:one.answer,mode:'practice',correct:true,at:today});assert.equal(masteryStage(q,s,code,today).stage,1);s=addAttempt(s,{id:'a2',item:one,answer:one.answer,mode:'practice',correct:true,at:'2026-12-27'});assert.equal(masteryStage(q,s,code,today).stage,1);s=addAttempt(s,{id:'a3',item:two,answer:two.answer,mode:'practice',correct:true,at:today});assert.equal(masteryStage(q,s,code,today).stage,2);const other=practice.find(x=>x.family==='spatial-ratio'&&x.type==='number');s=addAttempt(s,{id:'a4',item:other,answer:other.answer,mode:'practice',correct:true,at:today});assert.equal(masteryStage(q,s,code,today).stage,3);const unseen=pickExam(q,s,[code]).filter(x=>x.type!=='written');assert.equal(unseen.length>=3,true);
 for(let i=0;i<3;i++){const item=unseen[i];s=addAttempt(s,{id:'delayed'+i,item,answer:item.answer,mode:'exam',correct:true,at:'2026-12-29'});assert.equal(masteryStage(q,s,code,'2026-12-29').stage,i===2?4:3)}
 assert.equal(masteryStage(q,s,code,'2026-12-29').delayedCorrect,3);
 s=addAttempt(s,{id:'late-wrong',item:one,answer:'x',mode:'practice',correct:false,at:'2026-12-30'});const after=masteryStage(q,s,code,'2026-12-30');
 assert.ok(after.stage<4);assert.equal(after.reviewNeeded,true);assert.equal(after.recentError,true);assert.equal(conceptStatus(q,s,code).label,'복습 필요');
 s=addAttempt(s,{id:'remedied',item:one,answer:one.answer,mode:'practice',correct:true,at:'2026-12-31'});assert.equal(masteryStage(q,s,code,'2026-12-31').stage,4)});

test('exam sizes, balanced standards, and family-level exclusion',()=>{const pool=codes.flatMap((code,j)=>Array.from({length:36},(_,i)=>({id:'Q-'+j+'-'+i,version:1,standard_code:code,pool:'exam',family:'f-'+j+'-'+i,difficulty:['기초','적용','전이'][i%3]})));let state=fresh();for(const size of [10,20,30]){let out=selectExam(pool,state,codes,size);assert.equal(out.length,size);let counts=codes.map(c=>out.filter(i=>i.standard_code===c).length);assert(Math.max(...counts)-Math.min(...counts)<=1);assert.deepEqual(new Set(out.map(i=>i.family)).size,size);assert.ok(out.every(i=>!state.exposedExam.includes(i.id)));state.exposedExam.push(...out.map(i=>i.id))}const related={...pool[0],id:'related'};assert(!pickExam([...pool,related],{...fresh(),exposedExam:[pool[0].id]},codes).some(q=>q.family===related.family));assert.deepEqual(selectExam(pool,state,codes,31),[]);assert.equal(selectExam(pool,fresh(),[],10).length,0)});

test('choice order is independently shuffled at attempt start without changing source or grading',()=>{const source={id:'shuffle',type:'choice',options:['one','two','three','four'],answer:'one'};const result=shuffleChoices([source],()=>0)[0];assert.deepEqual(result.options,['two','three','four','one']);assert.deepEqual(source.options,['one','two','three','four']);assert.equal(grade(result,'one'),true);assert.equal(grade(result,'two'),false);assert.notEqual(result,source)});
test('every standard supports at least two complete independent learner and parent assessments',()=>{
 const intro=new Set(codes);assert.equal(Object.keys(data.parentBankCounts).length,31);
 assert.equal(Object.values(data.parentBankCounts).reduce((a,b)=>a+b,0),620);
 for(const s of data.curriculum){const p=q.filter(x=>x.standard_code===s.code&&x.pool==='practice'),e=q.filter(x=>x.standard_code===s.code&&x.pool==='exam');
  assert(p.length>=20);assert(e.length>=20);assert.equal(new Set(e.map(x=>x.family)).size,e.length);
  assert.equal(data.parentBankCounts[s.code],20);
  if(!intro.has(s.code)){assert.equal(p.length,20);assert.equal(e.length,20)}
 }
});
test('31/31 actual learner pools yield two ten-item forms after a practice exposure, with no shared item or family',()=>{
 for(const s of data.curriculum){
  const practice=q.filter(x=>x.standard_code===s.code&&x.pool==='practice');
  const state=fresh();state.attempts=practice.slice(0,Math.min(4,practice.length)).map((x,i)=>({id:'test-'+i,itemId:x.id,family:x.family,standard:x.standard_code,mode:'practice',version:x.version}));
  const a=selectExam(q,state,[s.code],10);assert.equal(a.length,10,s.code);
  state.exposedExam=a.map(x=>x.id);
  const b=selectExam(q,state,[s.code],10);assert.equal(b.length,10,s.code);
  assert.equal(new Set([...a,...b].map(x=>x.id)).size,20,s.code);
  assert.equal(new Set([...a,...b].map(x=>x.family)).size,20,s.code);
  assert([...a,...b].every(x=>x.standard_code===s.code&&x.pool==='exam'&&!state.attempts.some(p=>p.itemId===x.id||p.family===x.family)),s.code);
 }
});

test('all 31 actual first confirmation forms begin with two basic and two application items',()=>{
 for(const standard of data.curriculum){
  const selected=selectDaily(q,fresh(),[standard.code],today,4);
  assert.deepEqual(selected.map(x=>x.difficulty),['기초','기초','적용','적용'],standard.code);
  assert.equal(new Set(selected.map(x=>x.family||x.id)).size,4);
 }
 const multi=selectDaily(q,fresh(),codes,today,8);
 for(const code of codes)assert.deepEqual(multi.filter(x=>x.standard_code===code).map(x=>x.difficulty),['기초','적용'],code);
});
test('difficulty profile exposes real shortages and replaces unavailable quotas with easier eligible items',()=>{
 const code=codes[0],pool=Array.from({length:18},(_,i)=>({id:'level-'+String(i).padStart(2,'0'),version:1,standard_code:code,pool:'exam',family:'level-family-'+i,difficulty:i<9?'적용':'전이'}));
 const selected=selectExam(pool,fresh(),[code],10),profile=examDifficultyProfile(selected);
 assert.deepEqual(profile.target,{기초:3,적용:4,전이:3});
 assert.deepEqual(profile.actual,{기초:0,적용:7,전이:3});
 assert.equal(profile.balanced,false);
 assert.deepEqual(profile.shortages,[{difficulty:'기초',actual:0,target:3,missing:3}]);
 const actual=examDifficultyProfile(selectExam(q,fresh(),['10통과1-01-02'],10));
 assert.equal(actual.actual.기초,0);assert.equal(actual.balanced,false);
 assert.deepEqual(examDifficultyProfile([]).target,{기초:0,적용:0,전이:0});
 for(let count=1;count<=30;count++){
  const profile=examDifficultyProfile(Array.from({length:count},()=>({difficulty:'기초'})));
  assert.equal(Object.values(profile.target).reduce((a,b)=>a+b,0),count)
 }
});
test('independent verification requires distinct delayed scored families and reacts to latest exam failure',()=>{
 const code=codes[0],make=(id,family,pool,difficulty)=>({id,version:1,standard_code:code,pool,difficulty,family,type:'choice',answer:'a'});
 const p=[make('p1','p1','practice','기초'),make('p2','p2','practice','기초'),make('p3','p3','practice','적용')];
 const e=[make('e1','e1','exam','적용'),make('e1-copy','e1','exam','적용'),make('e2','e2','exam','적용'),make('e3','e3','exam','전이'),make('e4','e4','exam','적용'),make('e5','e5','exam','전이')];
 const pool=[...p,...e];let state=fresh(),n=0;
 const add=(item,correct,mode,at)=>state=addAttempt(state,{id:'fixture-'+(++n),item,answer:correct?'a':'b',correct,mode,at});
 for(const item of p)add(item,true,'practice',today);
 add(e[0],true,'exam','2026-12-29'); add(e[1],true,'exam','2026-12-29');
 assert.equal(masteryStage(pool,state,code,'2026-12-29').delayedCorrect,1);
 add(e[2],null,'exam','2026-12-29');const unknownCopy={...e[2],id:'e2-copy'};pool.push(unknownCopy);add(unknownCopy,true,'exam','2026-12-29');assert.equal(masteryStage(pool,state,code,'2026-12-29').stage,3);
 add(e[3],true,'exam','2026-12-29');assert.equal(masteryStage(pool,state,code,'2026-12-29').stage,3);
 add(e[4],true,'exam','2026-12-29');assert.equal(masteryStage(pool,state,code,'2026-12-29').stage,4);
 add(e[5],false,'exam','2026-12-30');assert.equal(masteryStage(pool,state,code,'2026-12-30').stage,3);
 assert.equal(masteryStage(pool,state,code,'2026-12-30').recentError,true);
});
test('due errors outrank new exercises and stale offline answers do not replace newer dated evidence',()=>{
 const code=codes[0],item=q.find(x=>x.pool==='practice'&&x.standard_code===code&&x.type==='choice');let s=fresh();
 s=addAttempt(s,{id:'recent',item,answer:item.answer,correct:true,mode:'practice',at:'2026-12-30'});
 s=addAttempt(s,{id:'late-offline',item,answer:'x',correct:false,mode:'practice',at:'2026-12-26'});
 assert.equal(masteryStage(q,s,code,'2026-12-30').recentError,false);
 assert.ok(!selectDaily(q,s,[code],'2026-12-30',99).some(x=>x.id===item.id));
 s=addAttempt(s,{id:'error',item,answer:'x',correct:false,mode:'practice',at:'2026-12-31'});
 assert.equal(selectDaily(q,s,[code],'2027-01-01',4)[0].id,item.id);
});
