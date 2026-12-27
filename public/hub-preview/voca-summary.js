import {learnerRecord} from '../voca/js/core.js';

// The reward recipient was explicitly designated by the owner. Never guess a
// learner from participant names, the first character, or account-wide wins.
export function vocaSummary(battles,wallet,from,to){
 const selected=wallet?.characters?.find(c=>c.id===wallet.recipient_id);
 if(!selected||typeof selected.id!=='string')return null;
 const rows=Array.isArray(battles)?battles:[];
 const focus=rows.filter(b=>b.played_on>=from&&b.played_on<=to);
 const record=learnerRecord(focus,selected.id),all=learnerRecord(rows.filter(b=>b.played_on<=to),selected.id);
 if(!record||!all)return null;
 const played=new Set(focus.filter(b=>b.player_a===selected.id||b.player_b===selected.id).map(b=>b.id)).size;
 return {name:String(selected.name||'기준 학습자'),...record,current:all.current,best:all.best,partial:played>record.win+record.draw+record.loss};
}
