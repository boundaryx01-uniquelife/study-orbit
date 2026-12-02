// Supabase 접근. 로그인 세션은 STUDY ORBIT 본 앱과 같은 저장 키를 쓴다.
const KEY = 'study-orbit-session-v068';
let config = null;
let refreshing = null;

function readSession() {
  try { return JSON.parse(localStorage.getItem(KEY) || 'null'); } catch { return null; }
}

export class LoginRequired extends Error {}

export async function init() {
  const r = await fetch('/api/config');
  if (!r.ok) throw Error('환경설정을 불러오지 못했습니다.');
  config = await r.json();
  if (!config.supabaseUrl || !config.supabaseAnonKey) throw Error('Supabase 환경변수가 비어 있습니다.');
  if (!readSession()?.access_token) throw new LoginRequired();
}

function expiresAt(s) {
  if (Number(s.expires_at)) return Number(s.expires_at);
  try { return Number(JSON.parse(atob(s.access_token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/'))).exp || 0); } catch { return 0; }
}

async function token(force = false) {
  // 다른 탭이 먼저 갱신했을 수 있어 매번 저장된 세션을 읽는다.
  const s = readSession();
  if (!s?.access_token) throw new LoginRequired();
  const expires = expiresAt(s);
  if (!force && (!expires || expires > Date.now() / 1000 + 60)) return s.access_token;
  refreshing ||= (async () => {
    const r = await fetch(`${config.supabaseUrl}/auth/v1/token?grant_type=refresh_token`, {
      method: 'POST',
      headers: { apikey: config.supabaseAnonKey, 'Content-Type': 'application/json' },
      body: JSON.stringify({ refresh_token: s.refresh_token })
    });
    if (r.ok) {
      const next = { ...s, ...(await r.json()) };
      localStorage.setItem(KEY, JSON.stringify(next));
      return next.access_token;
    }
    const latest = readSession();
    if (latest?.access_token && latest.refresh_token !== s.refresh_token) return latest.access_token;
    throw new LoginRequired();
  })().finally(() => { refreshing = null; });
  return refreshing;
}

async function request(path, { method = 'GET', body, headers = {} } = {}, retry = true) {
  const r = await fetch(config.supabaseUrl + path, {
    method,
    headers: { apikey: config.supabaseAnonKey, Authorization: `Bearer ${await token()}`, 'Content-Type': 'application/json', ...headers },
    body: body === undefined ? undefined : JSON.stringify(body)
  });
  if (r.status === 401 && retry) { await token(true); return request(path, { method, body, headers }, false); }
  const text = await r.text();
  if (!r.ok) {
    let error = {};
    try { error = JSON.parse(text); } catch { /* 본문이 JSON이 아니면 그대로 보여 준다 */ }
    if (['PGRST205', 'PGRST202', '42P01'].includes(error.code)) {
      throw Error('Voca Battle DB가 아직 없습니다. supabase/migrations의 20261129_voca_battle.sql, 20261129_voca_decks.sql, 20261129_voca_time_pouch.sql을 차례로 실행해 주세요.');
    }
    throw Error(error.message || text || `HTTP ${r.status}`);
  }
  return text ? JSON.parse(text) : null;
}

// Supabase는 한 번에 최대 1000행을 돌려주므로 끝까지 나눠 읽는다.
async function all(table, order) {
  const rows = [];
  for (;;) {
    const page = await request(`/rest/v1/${table}?select=*&order=${order},id&limit=1000&offset=${rows.length}`);
    rows.push(...page);
    if (page.length < 1000) return rows;
  }
}

export async function loadAll() {
  const [decks, characters, battles, tickets, uses] = await Promise.all([
    all('voca_decks', 'created_at.desc'),
    all('voca_characters', 'created_at.asc'),
    all('voca_battles', 'created_at.desc'),
    all('voca_tickets', 'created_at.desc'),
    all('voca_ticket_uses', 'created_at.desc')
  ]);
  return { decks, characters, battles, tickets, uses };
}

export const createCharacter = body => request('/rest/v1/voca_characters', { method: 'POST', body });
export const updateCharacter = (id, body) => request(`/rest/v1/voca_characters?id=eq.${encodeURIComponent(id)}`, { method: 'PATCH', body });
export const createDeck = body => request('/rest/v1/voca_decks', { method: 'POST', body });
export const updateDeck = (id, body) => request(`/rest/v1/voca_decks?id=eq.${encodeURIComponent(id)}`, { method: 'PATCH', body });
// 책 검색 프록시는 로그인한 사용자만 쓸 수 있어 Supabase 토큰을 함께 보낸다.
export async function searchBooks(query, retry = true) {
  const r = await fetch(`/api/book-search?q=${encodeURIComponent(query)}`, {
    headers: { Authorization: `Bearer ${await token()}` }
  });
  if (r.status === 401 && retry) { await token(true); return searchBooks(query, false); }
  if (r.status === 401) throw Error('로그인이 만료됐어요. STUDY ORBIT에 다시 로그인해 주세요.');
  if (!r.ok) throw Error('도서 검색에 실패했습니다. 직접 입력해 주세요.');
  return (await r.json()).items || [];
}
export const rpc = (name, body) => request(`/rest/v1/rpc/${name}`, { method: 'POST', body });
