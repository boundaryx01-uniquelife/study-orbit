// 서버 프록시(카카오 책 검색, 도서관 정보나루)는 STUDY ORBIT에 로그인한 사용자만 쓰게 한다.
// 우리 API 키 사용량을 모르는 사람이 써 버리지 않도록 막는다.
// 토큰은 Supabase Auth에 물어 확인하고, 같은 토큰은 잠시 기억해 매번 묻지 않는다.

const CACHE_MS = 5 * 60 * 1000;
const seen = new Map(); // token -> 확인한 시각

export async function requireUser(authorization, { fetchImpl = fetch, now = Date.now } = {}) {
  const url = process.env.SUPABASE_URL, key = process.env.SUPABASE_ANON_KEY;
  if (!url || !key) return false;
  const m = /^Bearer\s+(\S+)$/i.exec(String(authorization || ''));
  if (!m) return false;
  const token = m[1];
  const t = seen.get(token);
  if (t && now() - t < CACHE_MS) return true;
  try {
    const r = await fetchImpl(`${url}/auth/v1/user`, { headers: { apikey: key, Authorization: `Bearer ${token}` } });
    if (!r.ok) { seen.delete(token); return false; }
  } catch {
    return false;
  }
  if (seen.size > 500) seen.clear();
  seen.set(token, now());
  return true;
}

export const LOGIN_REQUIRED = { error: 'LOGIN_REQUIRED' };
