// Group equivalent English prompts. Preserve all distinct verified meanings.
export function reviewPool(words){
 const groups=new Map();
 for(const w of words){
  const en=String(w?.en??'').trim().replace(/\s+/g,' ').normalize('NFC'),ko=String(w?.ko??'').trim().replace(/\s+/g,' ').normalize('NFC');
  if(!en||!ko)continue;const key=en.toLowerCase();
  if(!groups.has(key))groups.set(key,{prompt:en,meanings:new Set()});
  groups.get(key).meanings.add(ko);
 }
 return [...groups.values()].map(w=>({prompt:w.prompt,answer:[...w.meanings].join(' / ')}));
}
export function reviewQuestions(pool,random=Math.random){
 const copy=[...pool];for(let i=copy.length-1;i>0;i--){const j=Math.floor(random()*(i+1));[copy[i],copy[j]]=[copy[j],copy[i]]}return copy.slice(0,10)
}
