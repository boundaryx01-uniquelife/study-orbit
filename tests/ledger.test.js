import test from 'node:test';import assert from 'node:assert/strict';
import {ActiveClock,sessionEvent,attemptEvent,accept,orbitSession,readingLog,vocaBattle} from '../public/ledger/core.js';
import {fakeLedger} from './ledger-fixture.js';
import {putLocal,listLocal,createTracker} from './ledger-local-fixture.js';
import {aggregate} from '../public/hub-preview/core.js';
const start=Date.parse('2026-12-26T23:59:50+09:00');
const mockStorage=()=>{let m=new Map();return {get length(){return m.size},key:i=>[...m.keys()][i],getItem:k=>m.get(k)||null,setItem:(k,v)=>m.set(k,v)}};
const a={id:'a1',at:'2026-12-27',correct:true,standard:'10통과1-01-01',mode:'practice',itemId:'x',version:1};
test('foreground, idle cap, suspended gaps, pause, midnight slices',()=>{
 const c=new ActiveClock(start,{idleMs:10000,maxGapMs:15000});c.tick(start+5000);c.tick(start+12000);c.tick(start+20000);
 c.input(start+21000);c.tick(start+25000);c.setActive(false,start+26000);c.tick(start+50000);c.setActive(true,start+50000);c.tick(start+55000);c.tick(start+100000);
 const e=sessionEvent('s',c,start,start+100000,1);
 assert.equal(aggregate([e],'2026-12-26','2026-12-26').measured,10);
 assert.equal(aggregate([e],'2026-12-27','2026-12-27').measured,10);
});
test('durable browser checkpoint, outcome deduplication, isolated demo namespaces',()=>{
 let t=start,s=mockStorage(),tr=createTracker('session',{storage:s,now:()=>t});t+=5000;tr.checkpoint();t+=5000;tr.checkpoint();tr.attempt(a);tr.attempt(a);tr.finish();
 let e=listLocal(s);assert.equal(e.length,2);assert.equal(e.find(x=>x.kind==='activity').revision,2);assert.equal(e.filter(x=>x.kind==='outcome').length,1);assert.equal(listLocal(s,'other').length,0);
 assert.equal(aggregate(e,'2026-12-26','2026-12-27').measured,10);assert.equal(aggregate(e,'2026-12-26','2026-12-27').modules.master.correct,1);
});
test('fake server owner, duplicate retry, revision conflict, stale replay, deletion, logout',()=>{
 const server=fakeLedger();server.login('A','t1');server.login('A','t2');server.login('B','t3');
 const e=attemptEvent(a,start);server.put('t1',e);server.put('t2',e);assert.equal(server.list('t1').length,1);assert.equal(server.list('t3').length,0);
 assert.throws(()=>server.put('t3',{...e,ownerId:'A'}),/forbidden/);assert.throws(()=>server.put('t1',{...e,correct:0,wrong:1}),/revision conflict/);
 const del={...e,revision:2,deleted:true};server.put('t2',del);server.put('t1',e);assert.equal(server.list('t1')[0].deleted,true);assert.equal(aggregate(server.list('t1'),'2026-12-27','2026-12-27').modules.master,undefined);
 server.logout('t1');assert.throws(()=>server.list('t1'),/unauthorized/);assert.throws(()=>server.put('t1',e),/unauthorized/);
});
test('old ORBIT time only manual absent provenance; reading clock and game excluded; confirmed overlap once',()=>{
 const c=new ActiveClock(start);c.tick(start+10000);
 const e=sessionEvent('s',c,start,start+10000,1);
 const row={id:'s0',started_at:new Date(start).toISOString(),ended_at:new Date(start+10000).toISOString(),created_at:new Date(start).toISOString(),minutes:1,subject:'통합과학',mode:'self'};
 const book=readingLog({id:'b',created_at:row.created_at,data:{readDate:'2026-12-26',readTime:'19:30',pagesRead:30,completed:true}},true);
 const voca=vocaBattle({id:'v',played_on:'2026-12-26',created_at:row.created_at},true);
 assert.equal(book.durationKind,'unknown');assert.equal(voca.durationKind,'unknown');assert.equal(orbitSession(row,true).durationKind,'manual');
 const r=aggregate([e,orbitSession({...row,verifiedTimer:true},true),book,{...voca,minutes:99,durationKind:'manual'}],'2026-12-26','2026-12-26');
 assert.equal(r.measured,10);assert.equal(r.overlap,10);assert.equal(r.modules.bookleader.pages,30);assert.equal(r.modules.voca.count,1);
 const old=aggregate([orbitSession(row,true)],'2026-12-26','2026-12-26');assert.equal(old.measured,0);assert.equal(old.manualSeconds,60);
});
