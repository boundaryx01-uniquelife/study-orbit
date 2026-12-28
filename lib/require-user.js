// 서버 프록시(카카오 책 검색, 도서관 정보나루)는 STUDY ORBIT에 로그인한 사용자만 쓰게 한다.
// 우리 API 키 사용량을 모르는 사람이 써 버리지 않도록 막는다.
// 토큰은 Supabase Auth에 물어 확인하고, 같은 토큰은 잠시 기억해 매번 묻지 않는다.

const CACHE_MS = 5 * 60 * 1000;
const seen = new Map(); // token -> 확인 유효 기한
// exp는 서명 검증을 대신하지 않는다. Supabase가 확인한 토큰의 캐시 수명을
// 더 짧게 제한하는 용도로만 읽는다.
function verifiedCacheDeadline(token, checkedAt) {
  let deadline = checkedAt + CACHE_MS;
  try {
    const parts = token.split('.');
    if (parts.length === 3) {
      const { exp } = JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8'));
      if (typeof exp === 'number' && Number.isFinite(exp)) deadline = Math.min(deadline, exp * 1000);
    }
  } catch { /* 불투명 토큰도 서버 확인 후에만 캐시한다. */ }
  return deadline;
}

export async function requireUser(authorization, { fetchImpl = fetch, now = Date.now } = {}) {
  const url = process.env.SUPABASE_URL, key = process.env.SUPABASE_ANON_KEY;
  if (!url || !key) return false;
  const m = /^Bearer\s+(\S+)$/i.exec(String(authorization || ''));
  if (!m) return false;
  const token = m[1];
  const t = seen.get(token);
  if (t !== undefined && now() < t) return true;
  const checkedAt = now();
  const deadline = verifiedCacheDeadline(token, checkedAt);
  if (deadline <= checkedAt) { seen.delete(token); return false; }
  try {
    const r = await fetchImpl(`${url}/auth/v1/user`, { headers: { apikey: key, Authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(8000) });
    if (!r.ok) { seen.delete(token); return false; }
  } catch {
    return false;
  }
  if (seen.size > 500) seen.clear();
  if (now() >= deadline) return false;
  seen.set(token, deadline);
  return true;
}

export const LOGIN_REQUIRED = { error: 'LOGIN_REQUIRED' };
