import {accept} from '../public/ledger/core.js';
// Fake server interface used in tests. Does not authenticate real users or contact Supabase.
export function fakeLedger(){
 const data=new Map(),sessions=new Map();
 const owner=token=>{if(!sessions.has(token))throw Error('unauthorized');return sessions.get(token)};
 return {login(user,token){sessions.set(token,user)},logout(token){sessions.delete(token)},
  put(token,e){const u=owner(token);if(e.ownerId&&e.ownerId!==u)throw Error('forbidden');const key=JSON.stringify([u,e.source,e.id]);const clean={...e};delete clean.ownerId;const incoming=structuredClone(clean);data.set(key,accept(data.get(key),incoming));return structuredClone(data.get(key))},
  list(token){const u=owner(token);return [...data.entries()].filter(([k])=>JSON.parse(k)[0]===u).map(([,v])=>structuredClone(v))}
 };
}
