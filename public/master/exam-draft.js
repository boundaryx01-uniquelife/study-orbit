import {addAttempt,day,grade,shuffleChoices} from './core.js';

// Private, account-scoped, same-device checkpoint. The published question bank
// remains the source of question text, version and answer truth.
export const draftKey=(owner,trial=false)=>'orbit-master-exam-v1:'+ (trial?'trial':encodeURIComponent(owner));
const answered=v=>String(v??'').trim().length>0;
export const unanswered=d=>d.qs.filter(q=>!answered(d.answers[q.id])).map(q=>q.id);
export function newDraft(qs,id,now=Date.now(),random=Math.random){
 return {v:1,id,qs:shuffleChoices(qs,random),answers:{},index:0,phase:'reserved',paused:false,rev:0,createdAt:now};
}
export function validateDraft(d,items){
 if(!d||d.v!==1||typeof d.id!=='string'||d.id.length>100||!Array.isArray(d.qs)||!d.qs.length||d.qs.length>30||
 !Number.isInteger(d.index)||d.index<0||d.index>=d.qs.length||!Number.isInteger(d.rev)||d.rev<0||
 !['reserved','active','submitting'].includes(d.phase)||typeof d.paused!=='boolean'||!d.answers||typeof d.answers!=='object'||Array.isArray(d.answers)||
 !Number.isFinite(d.createdAt)||d.phase==='submitting'&&(!Number.isFinite(d.submittedAt)||d.submittedDay!==day(new Date(d.submittedAt)))) throw Error('시험 임시 저장 형식이 올바르지 않아요.');
 const bank=new Map(items.map(q=>[q.id,q])),seen=new Set();
 const qs=d.qs.map(old=>{
  const q=bank.get(old?.id);
  if(!q||q.pool!=='exam'||q.version!==old.version||seen.has(q.id))throw Error('시험 문항 버전이 변경되었어요. 저장된 시험은 그대로 보관됩니다.');
  seen.add(q.id);
  if(q.type==='choice'&&(!Array.isArray(old.options)||q.options.length!==old.options.length||
    JSON.stringify([...q.options].sort())!==JSON.stringify([...old.options].sort())))throw Error('시험 선택지 순서 정보를 복구할 수 없어요.');
  return q.type==='choice'?{...q,options:[...old.options]}:q;
 });
 const answers={};
 for(const [id,v] of Object.entries(d.answers)){
  if(!seen.has(id)||typeof v!=='string'||v.length>4000)throw Error('시험 답안 형식이 올바르지 않아요.');
  const q=bank.get(id);if(q.type==='choice'&&v&&!q.options.includes(v))throw Error('시험 선택지 응답 형식이 올바르지 않아요.');
  answers[id]=v;
 }
 return {...d,qs,answers};
}
export function readDraft(storage,key,items){
 const raw=storage.getItem(key);
 return raw===null?null:validateDraft(JSON.parse(raw),items);
}
export function writeDraft(storage,key,items,d,expectedRev){
 const old=readDraft(storage,key,items);
 if(expectedRev===null?old!==null:!old||old.id!==d.id||old.rev!==expectedRev)throw Error('다른 탭에서 시험 상태가 변경되었어요. 최신 상태로 이어서 진행하세요.');
 const next=validateDraft({...d,rev:expectedRev===null?0:expectedRev+1},items);
 storage.setItem(key,JSON.stringify(next));
 return next;
}
export function removeDraft(storage,key,items,id,expectedRev){
 const old=readDraft(storage,key,items);if(old&&(old.id!==id||expectedRev!==undefined&&old.rev!==expectedRev))throw Error('다른 탭에서 시험 상태가 변경되었어요. 최신 상태를 확인하세요.');
 storage.removeItem(key);
}
export function submission(state,d){
 if(d.phase!=='submitting')throw Error('제출할 시험 상태가 아닙니다.');
 if(state.exams.some(e=>e.id===d.id))return state;
 let s=state;
 for(const q of d.qs){
  const answer=d.answers[q.id]??'';
  s=addAttempt(s,{id:d.id+':'+q.id,item:q,answer,correct:grade(q,answer),mode:'exam',at:d.submittedDay});
 }
 const a=s.attempts.filter(x=>x.id.startsWith(d.id+':'));
 return {...s,exams:[...s.exams,{id:d.id,date:d.submittedDay,itemIds:d.qs.map(q=>q.id),
   correct:a.filter(x=>x.correct===true).length,auto:a.filter(x=>x.correct!==null).length,written:a.filter(x=>x.correct===null).length}]};
}
