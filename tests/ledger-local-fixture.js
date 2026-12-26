import {accept,attemptEvent,sessionEvent,ActiveClock} from '../public/ledger/core.js';
// Only fake account on this rehearsal origin. Not an authorization boundary.
export const DEMO='demo-orbit-student';
const prefix='orbit-ledger-rehearsal-v1:';
export function listLocal(storage=localStorage,owner=DEMO){
 const out=[];const p=prefix+encodeURIComponent(owner)+':';
 for(let i=0;i<storage.length;i++){const k=storage.key(i);if(k?.startsWith(p)){try{out.push(JSON.parse(storage.getItem(k)))}catch{}}}
 return out;
}
export function putLocal(e,storage=localStorage,owner=DEMO){
 const key=prefix+encodeURIComponent(owner)+':'+encodeURIComponent(e.source)+':'+encodeURIComponent(e.id);
 const prior=JSON.parse(storage.getItem(key)||'null');
 const res=accept(prior,e);if(res!==prior)storage.setItem(key,JSON.stringify(res));return res;
}
export function putAttempt(a,storage=localStorage,now=Date.now()){
 const key=prefix+encodeURIComponent(DEMO)+':master:'+encodeURIComponent(a.id);
 const prior=storage.getItem(key);
 if(prior)return JSON.parse(prior);
 return putLocal(attemptEvent(a,now),storage);
}
export function createTracker(id,{now=Date.now,storage=localStorage}={}){
 const started=now(),clock=new ActiveClock(started);let revision=0,ended=false,lastJSON='';
 function checkpoint(){
  if(ended)return;
  const t=now();clock.tick(t);const data=JSON.stringify(clock.segments);
  if(data===lastJSON||!clock.segments.length)return;
  putLocal(sessionEvent(id,clock,started,t,++revision),storage);lastJSON=data;
 }
 return {clock,checkpoint,input(){clock.input(now())},active(on){clock.setActive(on,now());checkpoint()},finish(){checkpoint();ended=true},attempt(a){putAttempt(a,storage,now());}};
}
