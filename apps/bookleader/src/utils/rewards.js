import { addDaysKey } from './kst.js';

// ── 룰렛 상품표 (여기만 고치면 룰렛·확률이 바뀐다) ─────────────────
// kind: 'points' = 점수 즉시 지급 / 'coupon' = 쿠폰함으로 (관리자 승인 후 사용)
export const PRIZES = [
  { id: 'pts30',     kind: 'points', points: 30,  label: '+30점',               emoji: '✨', weight: 18, color: '#ffc46b' },
  { id: 'free20',    kind: 'coupon', label: '자유시간 20분',        emoji: '🎮', weight: 16, color: '#8a5a1f' },
  { id: 'pts50',     kind: 'points', points: 50,  label: '+50점',               emoji: '⭐', weight: 12, color: '#f4a259' },
  { id: 'dinner',    kind: 'coupon', label: '저녁 메뉴 선택권',     emoji: '🍽️', weight: 12, color: '#6b4a1e' },
  { id: 'snack',     kind: 'coupon', label: '간식 고르기',          emoji: '🍪', weight: 10, color: '#ffd98a' },
  { id: 'pts100',    kind: 'points', points: 100, label: '+100점 대박',         emoji: '💰', weight: 5,  color: '#b7791f' },
  { id: 'game30',    kind: 'coupon', label: '아빠와 보드게임 30분', emoji: '🎲', weight: 6,  color: '#ffe8a3' },
  { id: 'book',      kind: 'coupon', label: '읽고 싶은 책 1권 선물', emoji: '📚', weight: 3, color: '#9c4f2a' },
  { id: 'allowance', kind: 'coupon', label: '용돈 2,000원',         emoji: '💵', weight: 4,  color: '#e8b44c' },
  { id: 'karaoke',   kind: 'coupon', label: '노래방 데이트',        emoji: '🎤', weight: 4,  color: '#7a3e1d' },
  { id: 'miss',      kind: 'none',   label: '꽝!',                  emoji: '💨', weight: 10, color: '#4a4560' },
];

/** 관리자가 저장한 비율(weights)을 적용한 룰렛 상품 목록. 비율 0이면 룰렛에서 제외. */
export function getWheelPrizes(weights) {
  const list = PRIZES
    .map(p => ({ ...p, weight: Number.isFinite(weights?.[p.id]) ? weights[p.id] : p.weight }))
    .filter(p => p.weight > 0);
  return list.length > 0 ? list : PRIZES;
}

export function drawPrize(prizes = PRIZES) {
  const total = prizes.reduce((s, p) => s + p.weight, 0);
  let r = Math.random() * total;
  for (const p of prizes) { r -= p.weight; if (r < 0) return p; }
  return prizes[0];
}

// ── 티켓 발급 조건 ─────────────────────────────────────────────
export const SCORE_PER_TICKET = 1500;              // 기준선 이후 독서 점수 1,500점마다 룰렛 1회
export const STREAK_EVENTS = [                     // 연속 독서 이벤트
  { days: 3,  bonus: 20,  ticket: false, label: '3일 연속' },
  { days: 7,  bonus: 50,  ticket: false,  label: '일주일 연속' },
  { days: 14, bonus: 100, ticket: false,  label: '2주 연속' },
  { days: 30, bonus: 300, ticket: true,  label: '한 달 연속' },
];

/**
 * 지금 받을 자격이 있는 티켓/보너스 목록 (ID가 고정이라 여러 번 계산해도 중복 발급 없음)
 * - logScore: 독서 기록 점수 합계 (보너스 점수는 제외 → 보너스가 티켓을 낳는 순환 방지)
 * - baseline: 보상 기능을 처음 켠 시점의 점수. 그 이전 점수는 소급하지 않는다.
 * - streak:   현재 연속일, streakEnd: 실제 연속 마지막 독서일(KST)
 */
export function computeEligible(logScore, baseline, streak, streakEnd) {
  const tickets = [];
  const bonuses = [];
  if (![logScore, baseline].every(v => Number.isSafeInteger(v) && v >= 0) ||
      !Number.isSafeInteger(streak) || streak < 0 ||
      Math.floor((logScore - baseline) / SCORE_PER_TICKET) > 10000) {
    return { tickets, bonuses, invalid: true };
  }

  for (let k = 1; baseline + k * SCORE_PER_TICKET <= logScore; k++) {
    tickets.push({ id: `pts_${k}`, label: `독서 ${(baseline + k * SCORE_PER_TICKET).toLocaleString()}점 달성` });
  }

  // 연속 구간의 시작일을 ID에 넣어, 끊겼다가 새로 달성하면 다시 받을 수 있게 함
  if (streak > 0 && streakEnd) {
    const startKey = addDaysKey(streakEnd, -(streak - 1));
    for (const ev of STREAK_EVENTS) {
      if (streak < ev.days) continue;
      const id = `streak_${ev.days}_${startKey}`;
      bonuses.push({ id, points: ev.bonus, label: `${ev.label} 보너스`, source: 'streak' });
      if (ev.ticket) tickets.push({ id, label: `${ev.label} 달성` });
    }
  }
  return { tickets, bonuses };
}

export const COUPON_STATUS = {
  issued:    { label: '보관중',      color: '#b7791f' },
  requested: { label: '승인 대기중', color: '#F59E0B' },
  approved:  { label: '승인됨',      color: '#10B981' },
  used:      { label: '사용완료',    color: '#9CA3AF' },
};

export function unclaimedReward(item, existing) {
  if (existing.has(item.id)) return false;
  const match = /^(streak_\d+_)(\d{4}-\d{2}-\d{2})$/.exec(item.id);
  return !match || !existing.has(match[1] + addDaysKey(match[2], 1));
}
