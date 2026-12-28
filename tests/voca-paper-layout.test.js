import test from 'node:test';
import assert from 'node:assert/strict';
import {paperPages,oversizedRow} from '../public/voca/photo/paper-layout.js';
test('A/B copies use same 20-item pages, long answers only expand key and keep numbering',()=>{
 const qs=Array.from({length:25},(_,i)=>({prompt:'word '+i,answer:'긴 설명입니다 '.repeat(23)}));
 const a=paperPages(qs),b=paperPages(qs),key=paperPages(qs,true);
 assert.deepEqual(a,b);assert.deepEqual(a.map(p=>p.entries.length),[20,5]);
 assert(key.length>a.length);assert.deepEqual(key.flatMap(p=>p.entries),qs);
 let start=0;for(const p of key){assert.equal(p.start,start);start+=p.entries.length}
 assert.equal(oversizedRow(qs,true),false);
});
test('exceptionally long answer gets explicit continuation warning rather than false page count',()=>{
 const qs=[{prompt:'word',answer:'긴 정답 '.repeat(500)}];
 assert.equal(oversizedRow(qs,true),true);
 assert.equal(oversizedRow(qs,false),false);
 assert.deepEqual(paperPages(qs,true)[0].entries,qs);
});
