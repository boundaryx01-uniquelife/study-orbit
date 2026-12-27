import {fresh} from '../master/core.js';
import {attemptEvent,sessionEvent,ActiveClock} from '../ledger/core.js';
import {rpc} from './session.js';
// Each pending batch has an immutable account-scoped key. Multiple tabs can
// drain the same batch (server upsert is idempotent); deleting an acknowledged
// key can never erase a later batch from another tab.
export function masterBridge(owner,onStatus=()=>{}){
 const prefix='orbit-master-outbox-v2:'+encodeURIComponent(owner)+':';
 const memory=new Map(),acknowledged=new Set(),writer=crypto.randomUUID();let ordinal=0,running=null,lastState=fresh(),lastEvents=[],attemptsQueue=[];
 function append(state,events){
  // Immutable keys include unique writer and ordinal; lexical date order
  // preserves local edits when several tabs wrote pending preferences.
  const key=prefix+String(Date.now()).padStart(13,'0')+':'+writer+':'+String(++ordinal).padStart(8,'0');
  const batch=JSON.stringify({state,events});
  try{localStorage.setItem(key,batch)}catch{memory.set(key,batch);onStatus('기기 저장 실패 · 연결을 유지해야 이 기록을 동기화할 수 있어요.')}
 }
 function pending(){
  const all=new Map(memory);
  try{for(let i=0;i<localStorage.length;i++){const k=localStorage.key(i);if(k?.startsWith(prefix)){const b=localStorage.getItem(k);if(b)all.set(k,b)}}}catch{}
  return [...all.entries()].filter(([k])=>!acknowledged.has(k)).sort(([a],[b])=>a.localeCompare(b))
 }
 function submitState(s){
  const attempts=new Set((lastState.attempts||[]).map(a=>a.id)),exams=new Set((lastState.exams||[]).map(a=>a.id)),exposed=new Set(lastState.exposedExam||[]);
  const delta=structuredClone({...s,attempts:s.attempts.filter(a=>!attempts.has(a.id)),exams:s.exams.filter(a=>!exams.has(a.id)),exposedExam:s.exposedExam.filter(id=>!exposed.has(id))});
  delete delta.ledgerPending;
  append(delta,attemptsQueue.splice(0));onStatus('학습 기록 동기화 대기')
 }
 async function send(state,events){
  const result=await rpc('master_sync',{p_state:state,p_events:events});
  if(!result?.state||!Array.isArray(result.events))throw Error('학습 기록 응답 형식이 올바르지 않습니다.');
  lastState={...fresh(),...result.state};lastEvents=result.events;
 }
 async function drain(){
  try{
   let batches=pending();
   if(!batches.length)await send({},[]);
   while(batches.length){const [key,raw]=batches[0];const b=JSON.parse(raw);await send(b.state||{},b.events||[]);
    // No future write uses this key, so acknowledgment is safe across tabs.
    memory.delete(key);try{localStorage.removeItem(key)}catch{acknowledged.add(key)}
    batches=pending().filter(([k])=>k!==key);
   }
   onStatus('학습 기록 동기화 완료');return {state:structuredClone(lastState),events:structuredClone(lastEvents)}
  }catch(e){onStatus('동기화 실패 · '+e.message);throw e}
 }
 function sync(){
  if(running)return running;
  // Web Locks serialize each account's drain if supported; unique immutable
  // keys + server idempotence cover other browsers too.
  running=(navigator.locks?.request?navigator.locks.request('orbit-master-sync:'+owner,drain):drain()).finally(()=>{running=null});
  return running
 }
 function flush(){if(!running)sync().catch(()=>{})}
 function tracker(id,{now=Date.now}={}){
  const started=now(),clock=new ActiveClock(started);let revision=0,ended=false,lastJSON='';
  function checkpoint(){
   if(ended)return;
   const t=now();clock.tick(t);const data=JSON.stringify(clock.segments);
   if(data===lastJSON||!clock.segments.length)return;
   append({},[sessionEvent(id,clock,started,t,++revision)]);lastJSON=data;flush()
  }
  return {clock,checkpoint,input(){clock.input(now())},active(on){clock.setActive(on,now());checkpoint()},finish(){checkpoint();ended=true}};
 }
 return {sync,flush,submitState,attempt(a,now=Date.now()){attemptsQueue.push(attemptEvent(a,now))},tracker};
}
