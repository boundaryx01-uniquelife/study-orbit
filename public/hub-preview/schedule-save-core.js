// Compare the three server-owned schedule payload fields, independent of
// JSONB's object-key order. Array order matters; snapshots are immutable.
const canonical=v=>Array.isArray(v)?'['+v.map(canonical).join(',')+']':v&&typeof v==='object'?'{'+Object.keys(v).sort().map(k=>JSON.stringify(k)+':'+canonical(v[k])).join(',')+'}':JSON.stringify(v);
export const validSchedule=s=>!!(s&&Number.isSafeInteger(s.revision)&&s.revision>=0&&Array.isArray(s.rules)&&Array.isArray(s.exceptions)&&s.frozenByMonth&&typeof s.frozenByMonth==='object'&&!Array.isArray(s.frozenByMonth));
const payload=s=>({rules:s.rules,exceptions:s.exceptions,frozenByMonth:s.frozenByMonth});
const same=(a,b)=>validSchedule(a)&&validSchedule(b)&&canonical(payload(a))===canonical(payload(b));

// Never replay a lost write automatically: revisioned state may have already
// been committed. Read it back and clearly distinguish confirmed/uncertain.
export async function confirmScheduleSave(previous,desired,save,read){
 const confirmed=s=>validSchedule(s)&&s.revision>=previous.revision&&same(s,desired);
 let error;
 try{
  const result=await save(desired,previous.revision);
  if(confirmed(result))return {status:'saved',schedule:result};
  error=Error('저장 응답 형식이 올바르지 않습니다.');
 }catch(e){error=e}
 try{
  const latest=await read();
  if(confirmed(latest))return {status:'saved',schedule:latest,reconciled:true};
  if(validSchedule(latest)&&latest.revision===previous.revision&&same(latest,previous))return {status:'not-saved',error};
  if(validSchedule(latest))return {status:'conflict',error};
 }catch{}
 return {status:'unknown',error};
}
