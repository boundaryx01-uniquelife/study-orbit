import test from 'node:test';
import assert from 'node:assert/strict';
import {reviewPool,reviewQuestions} from '../public/voca/review-core.js';
test('복습은 여러 단어장의 동일 영어 질문을 한 개로 합치고 뜻을 보존',()=>{
 const p=reviewPool([{en:'Bank',ko:'은행'},{en:'bank',ko:'강둑'},{en:'bank',ko:'은행'},{en:'study',ko:'공부하다'}]);
 assert.equal(p.length,2);assert.equal(p[0].answer,'은행 / 강둑');assert.equal(reviewQuestions(p,()=>0).length,2);
 const many=Array.from({length:25},(_,i)=>({en:'word'+i,ko:'뜻'+i}));assert.equal(reviewQuestions(reviewPool(many),()=>.5).length,10)
});
