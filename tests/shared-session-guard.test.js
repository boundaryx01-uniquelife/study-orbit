import test from 'node:test';
import assert from 'node:assert/strict';
const KEY='study-orbit-session-v068',A='test-a',B='test-b',url='https://fixture.invalid';
const json=(data,status=200)=>new Response(JSON.stringify(data),{status});
function session(id,token,expiry=4102444800){return {access_token:token,refresh_token:token+'-r',expires_at:expiry,user:{id}}}
let serial=0;
async function fixture(fn){
 const original={fetch:globalThis.fetch,localStorage:globalThis.localStorage,location:globalThis.location,addEventListener:globalThis.addEventListener};
 let saved=new Map(),handlers=new Map(),visits=[],calls=[];
 globalThis.localStorage={getItem:k=>saved.get(k)??null,setItem:(k,v)=>saved.set(k,v),removeItem:k=>saved.delete(k)};
 globalThis.location={hostname:'fixture.invalid',replace:p=>visits.push(p)};
 globalThis.addEventListener=(name,cb)=>handlers.set(name,cb);
 const put=s=>s?localStorage.setItem(KEY,JSON.stringify(s)):localStorage.removeItem(KEY);
 const read=()=>JSON.parse(localStorage.getItem(KEY)||'null');
 put(session(A,'a'));
 let route=async(path,opt)=>{if(path==='/api/config')return json({supabaseUrl:url,supabaseAnonKey:'fixture'});if(path.startsWith(url+'/auth/v1/user'))return json({id:['Bearer a','Bearer a-new','Bearer a-old'].includes(opt.headers.Authorization)?A:B});throw Error('unexpected '+path)};
 globalThis.fetch=(path,opt={})=>{calls.push({path,opt});return route(path,opt)};
 try{
  const mod=await import('../public/shared/session.js?fixture='+ ++serial);
  await fn({mod,put,read,visits,handlers,calls,route:f=>route=f,defaultRoute:route});
 }finally{Object.assign(globalThis,original)}
}
test('retry context after config outage; verified account PATCH uses typed status and protected token',async()=>fixture(async({mod,route,defaultRoute,calls})=>{
 let fail=true;
 route((p,o)=>p==='/api/config'&&fail?(fail=false,json({},503)):p===url+'/rest/v1/rows'?json({code:'23505',message:'duplicate'},409):defaultRoute(p,o));
 await assert.rejects(mod.accountContext(),/환경설정/);
 assert.equal((await mod.accountContext()).owner,A);
 await assert.rejects(mod.request('/rest/v1/rows',{value:2},{method:'PATCH',headers:{Authorization:'malicious',Prefer:'return=minimal'}}),e=>e.status===409&&e.code==='23505');
 const call=calls.at(-1);assert.equal(call.opt.method,'PATCH');assert.equal(call.opt.headers.Authorization,'Bearer a');assert.equal(call.opt.headers.Prefer,'return=minimal');
}));
test('same owner token rotation accepted, different owner while body is read rejected',async()=>fixture(async({mod,route,defaultRoute,put,handlers,visits})=>{
 assert.equal(await mod.accountAccessToken(),'a');
 put(session(A,'a-new'));
 assert.equal(await mod.assertAccountAccess('a'),'a-new');
 route((p,o)=>p===url+'/rest/v1/rows'?Promise.resolve({ok:true,status:200,text:async()=>{put(session(B,'b'));return JSON.stringify(['private prior account'])}}):defaultRoute(p,o));
 await assert.rejects(mod.request('/rest/v1/rows'),mod.LoginRequired);
 mod.accountGuard();handlers.get('storage')({key:KEY});handlers.get('storage')({key:null});assert.deepEqual(visits,['/','/']);
 await assert.rejects(mod.accountAccessToken(),mod.LoginRequired);
}));
test('delayed refresh cannot overwrite a new account or logout',async()=>fixture(async({mod,route,defaultRoute,put,read})=>{
 await mod.accountAccessToken();
 let release,reached;const pending=new Promise(r=>release=r),arrived=new Promise(r=>reached=r);
 route(async(p,o)=>p.includes('grant_type=refresh_token')?(reached(),await pending,json(session(A,'a-old'))):defaultRoute(p,o));
 const refreshing=mod.accountAccessToken(true);await arrived;put(session(B,'b'));release();
 await assert.rejects(refreshing,mod.LoginRequired);
 assert.equal(read().user.id,B);assert.equal(read().access_token,'b');
}));
