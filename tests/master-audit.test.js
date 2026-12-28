import test from 'node:test';
import assert from 'node:assert/strict';
import {fresh,currentPracticeRecords,dueReviewRecords,historicalResultRows,addAttempt} from '../public/master/core.js';
import {validateParentAttempt,readParentCheckpoint,commitParentCheckpoint,withParentCheckpointLock,clearParentCheckpoint} from '../public/master/parent-checkpoint.js';
const make=(id,version=1,family=id,pool='practice')=>({id,version,family,pool,standard_code:'S',difficulty:'기초',skill:'fixture',answer:'current answer',type:'choice',options:['current answer','other']});
test('MASTER review uses chronological current-version last attempt; old version and retired attempts are not silently reinterpreted',()=>{
 const q=make('p1',2),old=make('p1'),related=make('p2',1,'family-b'),dup=make('p3',1,'family-b'),gone=make('retired');
 let state=fresh();
 for(const [id,item,answer,correct,at] of [['newer',q,'correct',true,'2026-12-27'],['lateOld',q,'wrong',false,'2026-12-25'],['staleVersion',old,'wrong',false,'2026-12-28'],['wrong',related,'other',false,'2026-12-25'],['repeat',dup,'other',true,'2026-12-26'],['retired',gone,'other',false,'2026-12-27']])state=addAttempt(state,{id,item,answer,correct,mode:'practice',at});
 const rows=currentPracticeRecords([q,related,dup],state,['S']);
 assert.equal(rows.length,3);assert.equal(rows.find(x=>x.q.id==='p1').a.id,'newer');
 assert.deepEqual(dueReviewRecords(rows,'2026-12-28').map(x=>x.q.id),['p2','p1']);
 assert.deepEqual(dueReviewRecords(rows,'2026-12-24'),[]);
});
test('historical result preserves answer/outcome and order, hides absent or changed current-bank explanations',()=>{
 const qa=make('old-id',3,'fa','exam'),qb=make('still-valid',1,'fb','exam');
 const old={itemId:'old-id',version:2,answer:'historical response',correct:false,standard:'S'};
 const valid={itemId:'still-valid',version:1,answer:'current answer',correct:true,standard:'S'};
 const retired={itemId:'retired',version:1,answer:'retired answer',correct:true,standard:'S'};
 const rows=historicalResultRows([qa,qb],[valid,retired,old],['old-id','still-valid','retired','no-saved-response']);
 assert.deepEqual(rows.map(x=>x.id),['old-id','still-valid','retired','no-saved-response']);
 assert.equal(rows[0].q,null);assert.equal(rows[0].a.answer,'historical response');assert.equal(rows[0].a.correct,false);
 assert.equal(rows[1].q,qb);assert.equal(rows[2].q,null);assert.equal(rows[3].a,null);
 assert.deepEqual(rows.map(x=>x.reason),['문항 버전 변경','','기존 문항이 현재 은행에 없음','응답 기록 없음']);
});
const exam={id:'parent',status:'open',questions:Array.from({length:10},(_,i)=>({id:'question-'+i,version:1,standard:'S',prompt:'fixture',options:['A','B','C','D']}))};
class Store{data=new Map();getItem(k){return this.data.get(k)??null}setItem(k,v){this.data.set(k,v)}removeItem(k){this.data.delete(k)}}
test('parent checkpoint validates shape and exact order, preserves legitimate legacy drafts and discards invalid choices',()=>{
 const storage=new Store(),key='parent:'+exam.id;
 assert.equal(validateParentAttempt(exam),exam);
 assert.deepEqual(readParentCheckpoint(storage,key,exam),{index:0,answers:{},warning:'',token:null});
 const committed=commitParentCheckpoint(storage,key,exam,2,{'question-0':1,'question-1':3},null);assert.equal(committed.warning,'');assert(!committed.conflict);
 assert.deepEqual(readParentCheckpoint(storage,key,exam),{index:2,answers:{'question-0':1,'question-1':3},warning:'',token:committed.token});
 const altered=structuredClone(exam);altered.questions[0].options.reverse();
 assert.match(readParentCheckpoint(storage,key,altered).warning,/순서를 확인할 수 없어요/);
 storage.setItem(key,JSON.stringify({index:8,answers:{'question-0':0,bogus:0,'question-5':-1,'question-6':8,'question-7':'1'}}));
 const restored=readParentCheckpoint(storage,key,exam);
 assert.deepEqual(restored.answers,{'question-0':0});assert.equal(restored.index,8);assert.match(restored.warning,/일부 저장 답안/);
 clearParentCheckpoint(storage,key);assert.equal(storage.getItem(key),null);
 const leaked=structuredClone(exam);leaked.questions[0].answer=0;assert.throws(()=>validateParentAttempt(leaked),/시험 문항/);
 assert.throws(()=>validateParentAttempt({...exam,questions:exam.questions.slice(1)}),/시험 문항/);
});
test('parent storage failure is reported and cleanup never misreports a completed submit as a storage error',()=>{
 const broken={getItem(){throw Error('blocked')},setItem(){throw Error('blocked')},removeItem(){throw Error('blocked')}};
 assert.match(readParentCheckpoint(broken,'parent',exam).warning,/읽을 수 없어요/);
 assert.match(commitParentCheckpoint(broken,'parent',exam,1,{'question-0':2},null).warning,/저장하지 못했어요/);
 assert.doesNotThrow(()=>clearParentCheckpoint(broken,'parent'));
});

test('parent stale tab cannot overwrite or clear a newer exact checkpoint; scoped lock delegates serial execution',async()=>{
 const storage=new Store(),key='parent:two-tab';
 const a=readParentCheckpoint(storage,key,exam),b=readParentCheckpoint(storage,key,exam);
 const first=commitParentCheckpoint(storage,key,exam,1,{'question-0':1},a.token);assert.equal(first.conflict,false);
 const stale=commitParentCheckpoint(storage,key,exam,3,{'question-0':3},b.token);assert.equal(stale.conflict,true);
 assert.match(stale.warning,/다른 탭/);assert.equal(storage.getItem(key),first.token);
 clearParentCheckpoint(storage,key,b.token);assert.equal(storage.getItem(key),first.token);
 const latest=readParentCheckpoint(storage,key,exam);assert.equal(latest.answers['question-0'],1);
 const second=commitParentCheckpoint(storage,key,exam,2,{'question-0':1,'question-1':2},latest.token);
 assert.equal(second.conflict,false);assert.equal(JSON.parse(second.token).index,2);
 clearParentCheckpoint(storage,key,first.token);assert.equal(storage.getItem(key),second.token);
 clearParentCheckpoint(storage,key,second.token);assert.equal(storage.getItem(key),null);
 let lockName='';assert.equal(await withParentCheckpointLock({request:async(k,fn)=>{lockName=k;return fn()}},'orbit-teacher-checkpoint:two-tab',()=>42),42);
 assert.equal(lockName,'orbit-teacher-checkpoint:two-tab');assert.equal(await withParentCheckpointLock(null,'unused',()=>7),7);
});
