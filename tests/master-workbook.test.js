import test from 'node:test';
import assert from 'node:assert/strict';
import data from '../public/master/data.js';
import {worksheets} from '../public/master/workbook-data.js';
import {hasWorksheet,scopeFromQuery,teachingURL,workbookView} from '../public/master/workbook.js';
import {fresh,conceptStatus,pickExam} from '../public/master/core.js';
test('all 31 original worksheets contain independent concept, examples, self-check and teaching prompts, not assessment items',()=>{
 const active=data.curriculum.filter(s=>hasWorksheet(s.code)&&data.items.some(i=>i.standard_code===s.code));
 assert.deepEqual(Object.keys(worksheets),active.map(s=>s.code));
 for(const s of active){
  let w=worksheets[s.code];assert(w.goals.length>=2);assert(w.sections.length>=2);
  assert(w.sections.every(sec=>sec.text.length>=2));
  assert(w.table.rows.length>=3&&w.table.rows.every(row=>row.length===w.table.headers.length));
  assert(w.diagram.labels.length>=3);
  assert(w.examples.length>=2&&w.examples.every(e=>e.steps.length>=2));
  assert(w.checks.length>=3&&w.checks.every(c=>c.q&&c.a));
  assert(w.explain.length>=3);
  assert(w.checks.every(c=>!data.items.some(i=>i.prompt===c.q)));
  const state=fresh(),html=workbookView(s,conceptStatus(data.items,state,s.code),4);
  assert.equal(state.attempts.length,0);assert.equal(conceptStatus(data.items,state,s.code).label,'미평가');
  assert(html.includes('wb-student')&&html.includes('wb-key')&&html.includes('booklet')===false);
  assert(html.includes(teachingURL(s.code)));
 }
 assert(!hasWorksheet('bogus'));assert(!hasWorksheet('__proto__'));
 assert(pickExam(data.items,fresh(),active.map(s=>s.code)).length>=10);
});
test('worksheet-to-teacher links accept only known worksheet standards, deduped; unknown scope excluded',()=>{
 const active=data.curriculum.filter(s=>data.items.some(i=>i.standard_code===s.code)),code=active[1].code;
 const params=new URLSearchParams({scope:code});params.append('scope',code);params.append('scope','bad');params.append('scope','__proto__');assert.deepEqual(scopeFromQuery(params,active),[code]);
 assert.deepEqual(scopeFromQuery('?scope='+encodeURIComponent(data.curriculum[4].code),active),[data.curriculum[4].code]);assert.deepEqual(scopeFromQuery('?scope=not-real',active),[]);assert.equal(Object.keys(worksheets).length,31);
});
