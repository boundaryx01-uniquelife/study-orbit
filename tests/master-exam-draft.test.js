import {test} from 'node:test';
import assert from 'node:assert/strict';
import {draftKey,newDraft,readDraft,writeDraft,removeDraft,unanswered,submission} from '../public/master/exam-draft.js';
import {fresh,day} from '../public/master/core.js';
import data from '../public/master/data.js';
const items=data.items, qs=items.filter(q=>q.pool==='exam').slice(0,10);
const mem=()=>{const m=new Map;return {getItem:k=>m.get(k)??null,setItem:(k,v)=>m.set(k,v),removeItem:k=>m.delete(k)}};
test('draft checkpoint preserves exact form, choice order, index, answer, account and compare-write revision',()=>{
 const s=mem(),a=draftKey('a'),b=draftKey('b');let d=writeDraft(s,a,items,newDraft(qs,'id',Date.now(),()=>0),null);
 const order=d.qs.map(q=>[q.id,q.options]);let value=qs[0].type==='choice'?qs[0].options[0]:'1';
 d=writeDraft(s,a,items,{...d,phase:'active',index:2,answers:{[qs[0].id]:value}},d.rev);
 const saved=readDraft(s,a,items);assert.deepEqual(saved.qs.map(q=>[q.id,q.options]),order);assert.equal(saved.index,2);assert.equal(saved.answers[qs[0].id],value);assert.equal(readDraft(s,b,items),null);
 assert.throws(()=>writeDraft(s,a,items,{...saved,index:0},0),/다른 탭/);assert.equal(unanswered(saved).length,9);
 assert.throws(()=>removeDraft(s,a,items,'id',0),/다른 탭/);removeDraft(s,a,items,'id',saved.rev);assert.equal(readDraft(s,a,items),null)
});
test('submission freezes day, includes blanks, and is idempotent on a completed stable ID',()=>{
 const at=Date.now(),d={...newDraft(qs,'fixed',at,()=>0),phase:'submitting',submittedAt:at,submittedDay:day(new Date(at))};
 const result=submission(fresh(),d);assert.equal(result.attempts.length,10);assert.equal(result.exams.length,1);assert.equal(result.exams[0].date,d.submittedDay);assert(result.attempts.every(a=>a.answer===''&&a.at===d.submittedDay));
 assert.deepEqual(submission(result,d),result);
});
