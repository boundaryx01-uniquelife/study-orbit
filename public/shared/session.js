// ORBIT in-app authentication bridge. Only authenticated Supabase calls on a
// verified account, with account-scoped caches. The local trial is opt-in by
// server config and loopback origin, never a fallback for production.
const KEY='study-orbit-session-v068';
export const readSession=()=>{try{return JSON.parse(localStorage.getItem(KEY)||'null')}catch{return null}};
export class LoginRequired extends Error{
 constructor(message='로그인을 확인하지 못했습니다. STUDY ORBIT에서 다시 로그인해 주세요.'){super(message);this.name='LoginRequired';this.status=401}
}
const failLogin=()=>new LoginRequired();
const expiry=s=>{if(Number(s.expires_at))return Number(s.expires_at);try{return Number(JSON.parse(atob(s.access_token.split('.')[1].replace(/-/g,'+').replace(/_/g,'/'))).exp||0)}catch{return 0}};
let config,contextPromise,owner,verifiedToken,refreshing;
async function getConfig(){
 if(config)return config;
 const r=await fetch('/api/config',{cache:'no-store'});if(!r.ok)throw Error('환경설정을 불러오지 못했습니다.');
 const c=await r.json();if(!c.supabaseUrl||!c.supabaseAnonKey)throw Error('Supabase 환경설정이 비어 있습니다.');
 const local=location.hostname==='127.0.0.1'&&/^http:\/\/127\.0\.0\.1:\d+$/.test(c.supabaseUrl)&&c.supabaseAnonKey==='fake-anon-key';
 if(c.isolatedTrial===true&&!local||c.supabaseAnonKey==='fake-anon-key'&&!local)throw Error('격리 시험판 환경이 아닙니다.');
 if(c.isolatedTrial!==true&&!/^https:\/\//.test(c.supabaseUrl))throw Error('안전한 운영 DB 주소가 아닙니다.');
 return config=c;
}
async function verify(token){
 const r=await fetch(config.supabaseUrl+'/auth/v1/user',{headers:{apikey:config.supabaseAnonKey,Authorization:'Bearer '+token},cache:'no-store'});
 if(!r.ok)throw failLogin();const u=await r.json();if(!u.id||owner&&owner!==u.id)throw failLogin();
 owner=u.id;verifiedToken=token;return token;
}
async function token(force=false){
 const s=readSession();if(!s?.access_token||owner&&s.user?.id&&owner!==s.user.id)throw failLogin();
 const exp=expiry(s);
 if(!force&&(!exp||exp>Date.now()/1000+60))return s.access_token===verifiedToken?s.access_token:verify(s.access_token);
 if(!s.refresh_token)throw failLogin();
 refreshing||=(async()=>{
  const res=await fetch(config.supabaseUrl+'/auth/v1/token?grant_type=refresh_token',{method:'POST',headers:{apikey:config.supabaseAnonKey,'Content-Type':'application/json'},body:JSON.stringify({refresh_token:s.refresh_token})});
  const latest=readSession();
  // Another tab may have refreshed, logged out or switched users. Never
  // replace its session with a response to our earlier refresh request.
  if(latest?.access_token!==s.access_token)return latest?.access_token?verify(latest.access_token):Promise.reject(failLogin());
  if(!res.ok)throw failLogin();
  const n=await res.json();if(!n.access_token)throw failLogin();
  await verify(n.access_token);
  if(readSession()?.access_token!==s.access_token)throw failLogin();
  localStorage.setItem(KEY,JSON.stringify({...s,...n}));return n.access_token;
 })().finally(()=>{refreshing=null});
 return refreshing;
}
export function accountContext(){
 // Transient config/user lookup failures may be retried. Once verified,
 // the owner remains locked for the lifetime of the current page.
 contextPromise||=(async()=>{const c=await getConfig();if(c.isolatedTrial===true)return{trial:true,owner:'demo-orbit-student'};await token();return {trial:false,owner}})().catch(error=>{contextPromise=null;throw error});
 return contextPromise;
}
// The same verified-account contract is available to local API calls such as
// book search. A different account or logout must never inherit an old response.
export async function accountAccessToken(force=false){
 const ctx=await accountContext();if(ctx.trial)throw failLogin();
 return token(force);
}
export async function assertAccountAccess(access){
 const active=readSession();if(!active?.access_token||active.user?.id&&active.user.id!==owner)throw failLogin();
 if(active.access_token!==access||active.access_token!==verifiedToken)await verify(active.access_token);
 if(readSession()?.access_token!==active.access_token)throw failLogin();
 return active.access_token;
}
export async function request(path,body,opts={},retry=true){
 const ctx=await accountContext();
 if(ctx.trial){const {trialRequest}=await import('../trial/api.js');return trialRequest(path,body);}
 const access=await assertAccountAccess(await token());
 const r=await fetch(config.supabaseUrl+path,{method:opts.method|| (body===undefined?'GET':'POST'),cache:'no-store',headers:{...opts.headers,apikey:config.supabaseAnonKey,Authorization:'Bearer '+access,'Content-Type':'application/json'},...(body===undefined?{}:{body:JSON.stringify(body)})});
 if(r.status===401&&retry){const active=await assertAccountAccess(access);if(active===access)await token(true);return request(path,body,opts,false)}
 // Check both before and after reading the body; parsing could be delayed.
 await assertAccountAccess(access);
 const t=await r.text();let j;try{j=t?JSON.parse(t):null}catch{j=null}
 await assertAccountAccess(access);
 if(!r.ok){
  const err=r.status===401?failLogin():new Error(['PGRST205','PGRST202','42P01'].includes(j?.code)?'운영 DB에 새 기능이 아직 연결되지 않았습니다. ('+j.code+')':j?.message||('서버 오류 HTTP '+r.status));
  err.status=r.status;if(j?.code)err.code=j.code;throw err;
 }
 return j;
}
export const rpc=(name,body={})=>request('/rest/v1/rpc/'+name,body);
export function accountGuard(){
 addEventListener('storage',e=>{if((e.key===KEY||e.key===null)&&owner&&(!readSession()?.access_token||readSession()?.user?.id!==owner))location.replace('/')});
}
export function unavailable(root,e){root.replaceChildren();const p=document.createElement('p');p.setAttribute('role','alert');p.textContent=e.message||String(e);const a=document.createElement('a');a.href='/';a.textContent='ORBIT로 돌아가기';root.append(p,a)}
