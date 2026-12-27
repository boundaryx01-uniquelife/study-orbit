// Conservative OCR row extractor: preserve uncertain numbered entries for human correction.
// Never invent a meaning. A blank meaning blocks saving until corrected or removed.
export const norm = value => String(value ?? '').trim().replace(/\s+/g, ' ').normalize('NFC');
const word="[A-Za-z][A-Za-z'’\\-]*(?:\\s+[A-Za-z][A-Za-z'’\\-]*)*";
const number='(?:\\d{1,3}(?:[.),:]+\\s*|\\s+))';
const english=new RegExp('^('+word+')$');
// Allow common Korean vocabulary punctuation, but no Latin letters or digits in automatic meanings.
// If they occur, keep the English and display the uncertain OCR line for review.
const korean=/^(?=.*[가-힣])[가-힣\s,;:()\[\]·•~\/–—\-]+$/;
const pair=new RegExp('^(?:'+number+')?('+word+')\\s*[|:–—-]?\\s+(.+)$');
const numbered=new RegExp('^'+number+'(.+)$');
function parseLine(line){
 const m=line.match(pair);
 if(m&&english.test(norm(m[1]))&&korean.test(norm(m[2])))return {en:norm(m[1]),ko:norm(m[2])};
 // Only a numbered entry can become a partial row. Keep raw OCR as a hint rather than display
 // garbled text as a confirmed meaning; an unnumbered continuation remains unmatched.
 const n=line.match(numbered);
 if(!n)return null;
 const p=n[1].match(new RegExp('^('+word+')(?:\\s*[|:–—]\\s*|\\s+|$)'));
 if(!p||!english.test(norm(p[1])))return null;
 return {en:norm(p[1]),ko:'',hint:line};
}
export function parsePhotoText(text){
 const found=[],unmatched=[];
 for(const source of String(text??'').split('\n').map(norm).filter(Boolean)){
  if(/^DAY\s*\d/i.test(source))continue;
  // Two text columns on the same OCR line: split only explicit numbered entries
  // after Korean text. Do not combine ambiguous unnumbered columns.
  let lines=[source];
  if(numbered.test(source)&&/[가-힣]/.test(source)){
   const boundary=/\s+(?=\d{1,3}[.),:]\s*[A-Za-z])/g;
   let start=0,segments=[];
   for(const match of source.matchAll(boundary)){
    if(!/[가-힣]/.test(source.slice(start,match.index)))continue;
    segments.push(source.slice(start,match.index));start=match.index+match[0].length;
   }
   if(segments.length)lines=[...segments,source.slice(start)];
  }
  for(const line of lines){const row=parseLine(line);if(row)found.push(row);else unmatched.push(line);}
 }
 return {found,unmatched};
}
