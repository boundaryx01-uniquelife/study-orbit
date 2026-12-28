import test from 'node:test';import assert from 'node:assert/strict';
import {confirmScheduleSave} from '../public/hub-preview/schedule-save-core.js';
const before={revision:1,rules:[],exceptions:[],frozenByMonth:{}};
const desired={...before,rules:[{id:'rule-1',weekdays:[2],start:'10:00',end:'11:00'}]};
test('schedule write acknowledged or exact read-after-loss, never replay',async()=>{
 let writes=0,reads=0;
 const persisted={rules:[{end:'11:00',start:'10:00',weekdays:[2],id:'rule-1'}],exceptions:[],revision:2,frozenByMonth:{}};
 const out=await confirmScheduleSave(before,desired,async()=>{writes++;throw Error('response lost')},async()=>{reads++;return persisted});
 assert.equal(out.status,'saved');assert.equal(out.reconciled,true);assert.equal(writes,1);assert.equal(reads,1);
 const direct=await confirmScheduleSave(before,desired,async()=>persisted,async()=>assert.fail('unnecessary read'));
 assert.equal(direct.status,'saved');
});
test('read distinguishes rejected, new revision conflict, ambiguous network failure',async()=>{
 const fail=async()=>{throw Error('uncertain')};
 assert.equal((await confirmScheduleSave(before,desired,fail,async()=>before)).status,'not-saved');
 assert.equal((await confirmScheduleSave(before,desired,fail,async()=>({...before,revision:3}))).status,'conflict');
 assert.equal((await confirmScheduleSave(before,desired,fail,fail)).status,'unknown');
 assert.equal((await confirmScheduleSave(before,desired,async()=>({unexpected:1}),async()=>null)).status,'unknown');
});
