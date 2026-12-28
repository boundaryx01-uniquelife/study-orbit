// Use conservative page budgets for A4 print. Participant copies paginate by
// prompt only (and are identical); the key also budgets long explanations.
const width=text=>[...String(text??'')].reduce((n,c)=>n+(/\s/.test(c)?.4:/[\u0000-\u00ff]/.test(c)?.65:1),0);
const lines=(text,limit)=>String(text??'').split('\n').reduce((n,t)=>n+Math.max(1,Math.ceil(width(t)/limit)),0);
export function paperPages(questions,answer=false){
 const pages=[];let entries=[],cost=0,index=0;
 const push=()=>{if(entries.length)pages.push({start:index-entries.length,entries});entries=[];cost=0;};
 for(const q of questions){
  // A4, 12mm margins and 12px text: budget less than the actual printable
  // height, accounting for cell padding/wrapping and the page header.
  const n=Math.max(lines(q.prompt,23),answer?lines(q.answer,18):1);
  const rowCost=28+18*(n-1);
  if(entries.length&&(entries.length>=20||cost+rowCost>620))push();
  entries.push(q);cost+=rowCost;index++;
 }
 push();return pages;
}
export const oversizedRow=(questions,answer=false)=>questions.some(q=>28+18*(Math.max(lines(q.prompt,23),answer?lines(q.answer,18):1)-1)>620);
