// 북리더 데이터 계층 — STUDY ORBIT의 Supabase와 같은 로그인 세션을 쓴다.
// 예전 Firestore 함수와 이름·모양을 맞춰 화면 코드는 거의 그대로 둔다(userCode 인자는 무시).
import { todayKST, addDaysKey } from '../utils/kst';

import {
  accountContext, accountAccessToken, assertAccountAccess, accountGuard,
  LoginRequired, request as sharedRequest,
} from '/shared/session.js';
export { LoginRequired };
let guardInstalled = false;
export async function initOrbit() {
  const ctx = await accountContext();
  if (ctx.trial) throw new LoginRequired();
  if (!guardInstalled) { accountGuard(); guardInstalled = true; }
  return { id: ctx.owner };
}

// Proxy auth stays account-bound, including during a token refresh.
export async function orbitApi(path, retry = true) {
  const access = await accountAccessToken();
  await assertAccountAccess(access);
  const r = await fetch(path, { headers: { Authorization: `Bearer ${access}` }, cache: 'no-store' });
  const active = await assertAccountAccess(access);
  if (r.status === 401 && retry) { if (active === access) await accountAccessToken(true); return orbitApi(path, false); }
  if (!r.ok) throw new Error(r.status === 401 ? '로그인이 만료됐어요. STUDY ORBIT에 다시 로그인해 주세요.' : `HTTP ${r.status}`);
  const result = await r.json();
  await assertAccountAccess(access);
  return result;
}
async function request(path, { method = 'GET', body, headers = {} } = {}) {
  try { return await sharedRequest(path, body, { method, headers }); }
  catch (e) {
    if (['PGRST205', '42P01'].includes(e.code)) throw Error('북리더 DB가 아직 연결되지 않았습니다.');
    throw e;
  }
}

const enc = encodeURIComponent;

async function all(table, order) {
  const rows = [];
  for (;;) {
    const page = await request(`/rest/v1/${table}?select=*&order=${order},id&limit=1000&offset=${rows.length}`);
    rows.push(...page);
    if (page.length < 1000) return rows;
  }
}

// 화면 코드가 Firestore Timestamp처럼 .toDate()·.seconds를 쓰므로 같은 모양으로 감싼다.
function stamp(iso) {
  if (!iso) return null;
  const d = new Date(iso);
  return { toDate: () => new Date(d), seconds: Math.floor(d.getTime() / 1000), toISOString: () => d.toISOString() };
}

const now = () => new Date().toISOString();
const upsert = { Prefer: 'resolution=ignore-duplicates,return=minimal' };
const minimal = { Prefer: 'return=minimal' };

// ── 프로필 ──────────────────────────────────────────────

export async function getUserProfile() {
  const [p] = await request('/rest/v1/bookleader_profiles?select=*');
  if (!p) return null;
  return { id: p.user_id, nickname: p.nickname, targetBooks: p.target_books, createdAt: stamp(p.created_at), updatedAt: stamp(p.updated_at), _row: p };
}

export async function createUserProfile(_code, nickname) {
  await request('/rest/v1/bookleader_profiles?on_conflict=user_id', { method: 'POST', headers: upsert, body: { nickname, target_books: 210 } });
  return getUserProfile();
}

// ── 독서 기록 ────────────────────────────────────────────

const toLog = r => ({ id: r.id, ...r.data, createdAt: stamp(r.created_at), updatedAt: stamp(r.updated_at) });
const cleanLog = ({ id, createdAt, updatedAt, ...data }) => data;

export async function getReadingLogs() {
  return (await all('bookleader_logs', 'created_at.desc')).map(toLog);
}

export async function addReadingLog(_code, logData, requestId) {
  // 같은 폼의 재시도에서는 동일한 ID를 사용해 이미 처리된 POST를 중복 적립하지 않는다.
  const [row] = await request('/rest/v1/bookleader_logs?on_conflict=user_id,id', {
    method: 'POST',
    headers: { Prefer: 'resolution=ignore-duplicates,return=representation' },
    body: { id: requestId, data: cleanLog(logData) },
  });
  if (row) return row.id;
  // 응답 유실 뒤 동일 요청인 경우: 새로 만들었던 바로 그 기록에 입력값을 반영한다.
  // 기존 기록 수정과 동일하게 RLS가 허용한 ID만 조회·수정한다.
  await updateReadingLog(_code, requestId, logData);
  return requestId;
}

export async function updateReadingLog(_code, logId, logData) {
  // Firestore updateDoc처럼 기존 필드에 덮어쓴다(빠진 필드는 유지).
  const [cur] = await request(`/rest/v1/bookleader_logs?id=eq.${enc(logId)}&select=data`);
  if (!cur) throw Error('기록을 찾지 못했습니다.');
  await request(`/rest/v1/bookleader_logs?id=eq.${enc(logId)}`, { method: 'PATCH', headers: minimal, body: { data: { ...cur.data, ...cleanLog(logData) }, updated_at: now() } });
}

export async function deleteReadingLog(_code, logId) {
  await request(`/rest/v1/bookleader_logs?id=eq.${enc(logId)}`, { method: 'DELETE', headers: minimal });
}

export async function deleteAllReadingLogs() {
  await request('/rest/v1/bookleader_logs?id=not.is.null', { method: 'DELETE', headers: minimal });
}

export async function addSampleLogs(_code, calculateScore) {
  const fmt = offset => addDaysKey(todayKST(), -offset);
  const samples = [
    { title: '해리포터와 마법사의 돌', category: '문학', totalPages: 350, startPage: 1, endPage: 350, pagesRead: 350, completed: true, readDate: fmt(6), memo: '정말 재미있었어요!' },
    { title: '파브르 곤충기', category: '과학', totalPages: 180, startPage: 1, endPage: 180, pagesRead: 180, completed: true, readDate: fmt(5), memo: '곤충이 신기해요' },
    { title: '어린왕자', category: '문학', totalPages: 120, startPage: 1, endPage: 120, pagesRead: 120, completed: true, readDate: fmt(2), memo: '별이 생각나요' },
  ];
  await request('/rest/v1/bookleader_logs', { method: 'POST', headers: minimal, body: samples.map(s => ({ data: { ...s, score: calculateScore(s) } })) });
}

// ── 보상: 룰렛 티켓 / 쿠폰 / 보너스 점수 ─────────────────

export async function getRewardData() {
  const [spins, coupons, bonuses, profile] = await Promise.all([
    all('bookleader_spins', 'created_at.asc'), all('bookleader_coupons', 'issued_at.asc'), all('bookleader_bonuses', 'created_at.asc'),
    request('/rest/v1/bookleader_profiles?select=reward_baseline,prize_weights'),
  ]);
  const p = profile[0] || {};
  return {
    spins: spins.map(s => ({ id: s.id, label: s.label, result: s.result, createdAt: stamp(s.created_at), spunAt: stamp(s.spun_at) })),
    coupons: coupons.map(c => ({ id: c.id, prizeId: c.prize_id, label: c.label, emoji: c.emoji, status: c.status,
      issuedAt: stamp(c.issued_at), requestedAt: stamp(c.requested_at), approvedAt: stamp(c.approved_at), usedAt: stamp(c.used_at) })),
    bonuses: bonuses.map(b => ({ id: b.id, points: Number(b.points), label: b.label, source: b.source, createdAt: stamp(b.created_at) })),
    baseline: p.reward_baseline == null ? null : Number(p.reward_baseline),
    weights: p.prize_weights ?? null,
  };
}

export async function setPrizeWeights(_code, weights) {
  await request('/rest/v1/bookleader_profiles?user_id=not.is.null', { method: 'PATCH', headers: minimal, body: { prize_weights: weights, updated_at: now() } });
}

export async function setRewardBaseline(_code, score) {
  // 기준선은 처음 한 번만 정한다(이미 있으면 덮어쓰지 않음).
  await request('/rest/v1/bookleader_profiles?reward_baseline=is.null', { method: 'PATCH', headers: minimal, body: { reward_baseline: score, updated_at: now() } });
}

// 고정 ID — 이미 있는 ID는 무시되어 중복 발급이 없다.
export async function grantTicketsAndBonuses(_code, newTickets, newBonuses) {
  if (newTickets.length) await request('/rest/v1/bookleader_spins?on_conflict=user_id,id', { method: 'POST', headers: upsert, body: newTickets.map(t => ({ id: t.id, label: t.label, result: null })) });
  if (newBonuses.length) await request('/rest/v1/bookleader_bonuses?on_conflict=user_id,id', { method: 'POST', headers: upsert, body: newBonuses.map(b => ({ id: b.id, points: b.points, label: b.label, source: b.source })) });
}

export async function recordSpin(_code, spin, prize) {
  // 티켓 소진과 상품 지급을 DB 함수 하나로 처리한다. 이미 돌린 티켓이면 상품을 다시 주지 않는다.
  const ok = await request('/rest/v1/rpc/bookleader_record_spin', {
    method: 'POST',
    body: { p_spin_id: spin.id, p_prize: { id: prize.id, kind: prize.kind, label: prize.label, emoji: prize.emoji, points: prize.points ?? null } },
  });
  if (!ok) throw Error('이미 사용한 룰렛 티켓입니다.');
}

// status: 'requested' | 'approved' | 'used'
export async function updateCouponStatus(_code, couponId, status) {
  const field = { requested: 'requested_at', approved: 'approved_at', used: 'used_at' }[status];
  if (!field) throw Error('알 수 없는 쿠폰 상태');
  await request(`/rest/v1/bookleader_coupons?id=eq.${enc(couponId)}`, { method: 'PATCH', headers: minimal, body: { status, [field]: now() } });
}
