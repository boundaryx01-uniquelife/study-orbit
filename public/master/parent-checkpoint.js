// Parent responses are kept in the current browser only. The server controls
// exam identity, immutable shuffled options, expiration, scoring and rewards.
const length=10;
export function validateParentAttempt(exam){
 if(!exam||typeof exam.id!=='string'||!exam.id||!['open','complete'].includes(exam.status))throw Error('시험 응답 형식을 확인할 수 없어요. 다시 연결해 주세요.');
 if(exam.status==='complete'){
  if(!exam.result||!Array.isArray(exam.result.details)||!Number.isInteger(exam.result.score)||exam.result.score<0||exam.result.score>length)throw Error('시험 결과 형식을 확인할 수 없어요.');
  return exam;
 }
 const qs=exam.questions;
 if(!Array.isArray(qs)||qs.length!==length||new Set(qs.map(q=>q?.id)).size!==length||qs.some(q=>!q||typeof q.id!=='string'||typeof q.prompt!=='string'||typeof q.standard!=='string'||!Array.isArray(q.options)||q.options.length<2||q.options.length>8||q.options.some(x=>typeof x!=='string')||'answer' in q||'explanation' in q))throw Error('시험 문항을 확인할 수 없어요. 다시 연결해 주세요.');
 return exam;
}
function identity(exam){return JSON.stringify(exam.questions.map(q=>[q.id,q.version??null,q.options]));}
export function readParentCheckpoint(storage,key,exam){
 const blank={index:0,answers:{},warning:'',token:null};
 validateParentAttempt(exam);if(exam.status!=='open')return blank;
 let token=null;
 try{
  token=storage.getItem(key);if(token===null)return blank;
  const saved=JSON.parse(token);
  if(!saved||typeof saved!=='object'||Array.isArray(saved)||saved.signature&&saved.signature!==identity(exam))return {...blank,token,warning:'저장 답안의 순서를 확인할 수 없어요. 기존 시험을 처음부터 다시 확인해 주세요.'};
  const answers={};let invalid=false;
  if(saved.answers&&typeof saved.answers==='object'&&!Array.isArray(saved.answers)){
   const allowed=new Map(exam.questions.map(q=>[q.id,q.options.length]));
   for(const [id,v] of Object.entries(saved.answers)){
    if(allowed.has(id)&&Number.isInteger(v)&&v>=0&&v<allowed.get(id))answers[id]=v;
    else invalid=true;
   }
  }else invalid=true;
  const index=Number.isInteger(saved.index)&&saved.index>=0&&saved.index<length?saved.index:0;
  return {index,answers,token,warning:invalid?'일부 저장 답안을 복구하지 못했어요. 남은 문항을 다시 확인해 주세요.':''};
 }catch{return {...blank,token,warning:'브라우저의 답안 저장 내용을 읽을 수 없어요. 중단하면 답안이 복구되지 않을 수 있어요.'}}
}
export const checkpointChangedWarning='다른 탭에서 시험 답안이 변경되었어요. 최신 저장 답안을 확인한 뒤 이어서 답해 주세요.';
const storageFailure='답안을 이 브라우저에 저장하지 못했어요. 페이지를 닫으면 현재 답안을 잃을 수 있어요. 제출하기 전에는 이 화면을 유지해 주세요.';
// Compare the exact previous checkpoint (including legacy format), not wall
// clock or guesswork. The UI wraps read/compare/write in an exam-scoped Web
// Lock where supported; fallback compare+readback is best-effort.
export function commitParentCheckpoint(storage,key,exam,index,answers,expectedToken){
 try{
  if(storage.getItem(key)!==expectedToken)return {token:expectedToken,conflict:true,warning:checkpointChangedWarning};
  const payload=JSON.stringify({v:2,signature:identity(exam),index,answers});
  storage.setItem(key,payload);if(storage.getItem(key)!==payload)return {token:expectedToken,conflict:true,warning:checkpointChangedWarning};
  return {token:payload,conflict:false,warning:''};
 }catch{return {token:expectedToken,conflict:false,warning:storageFailure}}
}
export async function withParentCheckpointLock(locks,key,work){
 if(locks?.request)return locks.request(key,work);
 return work();
}
export function clearParentCheckpoint(storage,key,expectedToken){try{
 if(expectedToken===undefined||storage.getItem(key)===expectedToken)storage.removeItem(key)
}catch{}}
