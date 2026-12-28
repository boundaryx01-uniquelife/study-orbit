// VOCA uses ORBIT's single verified owner/token bridge. Never refresh a
// different account or reuse records from the account previously in this tab.
import {accountContext,accountGuard,accountAccessToken,assertAccountAccess,request as sharedRequest,LoginRequired} from '../../shared/session.js';
export {LoginRequired};
let owner=null;
export const ownerId=()=>owner;
export async function init(){
 const ctx=await accountContext();
 if(ctx.trial)throw new LoginRequired();
 owner=ctx.owner;accountGuard();
}
const request=(path,{method='GET',body,headers={}}={})=>sharedRequest(path,body,{method,headers});
// RLS protects the tables; the extra explicit owner filter avoids accidental
// cross-account reads if the provider returns unexpected rows.
async function all(table,order){
 const rows=[];
 for(;;){
  const page=await request('/rest/v1/'+table+'?select=*&user_id=eq.'+encodeURIComponent(owner)+'&order='+order+',id&limit=1000&offset='+rows.length);
  if(!Array.isArray(page))throw Error('기록 응답 형식 오류');
  rows.push(...page);if(page.length<1000)return [...new Map(rows.map(row=>[row.id,row])).values()];
 }
}
export async function loadAll(){
 const [decks,characters,battles,tickets,uses]=await Promise.all([
  all('voca_decks','created_at.desc'),all('voca_characters','created_at.asc'),all('voca_battles','created_at.desc'),all('voca_tickets','created_at.desc'),all('voca_ticket_uses','created_at.desc')
 ]);
 return {decks,characters,battles,tickets,uses};
}
export const createCharacter=body=>request('/rest/v1/voca_characters',{method:'POST',body});
export const updateCharacter=(id,body)=>request('/rest/v1/voca_characters?id=eq.'+encodeURIComponent(id),{method:'PATCH',body});
export const createDeck=body=>request('/rest/v1/voca_decks',{method:'POST',body});
export const updateDeck=(id,body)=>request('/rest/v1/voca_decks?id=eq.'+encodeURIComponent(id),{method:'PATCH',body});
export async function searchBooks(query,retry=true){
 const access=await accountAccessToken();
 const r=await fetch('/api/book-search?q='+encodeURIComponent(query),{cache:'no-store',headers:{Authorization:'Bearer '+access}});
 await assertAccountAccess(access);
 if(r.status===401&&retry){await accountAccessToken(true);return searchBooks(query,false)}
 if(r.status===401)throw new LoginRequired();
 if(!r.ok)throw Error('도서 검색에 실패했습니다. 직접 입력해 주세요.');
 const result=await r.json();await assertAccountAccess(access);return result.items||[];
}
export const rpc=(name,body)=>request('/rest/v1/rpc/'+name,{method:'POST',body});
