import { todayKST, addDaysKey } from './kst.js';

export const CATEGORY_MULTIPLIERS = {
  '문학':   1.6,
  '과학':   1.2,
  '역사':   1.2,
  '인문':   1.3,
  '영어책':  2.0,
  '만화':   0.5,
  '기타':   1.0,
};

export const COMPLETION_BONUS = 100; // 완독 보너스

// 세 줄 쓰기: 문장(줄)당 +10점, 세 줄 모두 쓰면 +50점 추가 (최대 80점)
export const MEMO_LINES        = 3;
export const MEMO_LINE_SCORE   = 10;
export const MEMO_FULL_BONUS   = 50;
export const MEMO_MIN_CHARS    = 2; // 한두 글자 장난 입력 방지

/** 점수로 인정되는 문장만 추려낸다 (공백 제거 후 MEMO_MIN_CHARS 이상) */
export function validMemoLines(lines) {
  return (lines ?? []).map(l => (l ?? '').trim()).filter(l => l.length >= MEMO_MIN_CHARS).slice(0, MEMO_LINES);
}

export function calculateMemoScore(lines) {
  const n = validMemoLines(lines).length;
  return n * MEMO_LINE_SCORE + (n >= MEMO_LINES ? MEMO_FULL_BONUS : 0);
}

/** 구버전 호환: memoLines가 없고 memo(한 줄)만 있는 기록 */
export function getMemoLines(log) {
  if (Array.isArray(log?.memoLines)) return log.memoLines;
  return log?.memo ? [log.memo] : [];
}

/**
 * 점수 계산 (새 방식)
 * = 당일 읽은 페이지 × 장르 보정 + 완독 보너스 + 세 줄 쓰기 점수
 */
export function calculateReadingScore({ pagesRead, category, completed, memoLines, memo }) {
  const multiplier = CATEGORY_MULTIPLIERS[category] ?? 1.0;
  const pageScore  = Math.round((pagesRead || 0) * multiplier);
  const bonus      = completed ? COMPLETION_BONUS : 0;
  const memoScore  = calculateMemoScore(memoLines ?? getMemoLines({ memo }));
  return pageScore + bonus + memoScore;
}

/** 구버전 호환: pages 필드만 있는 기록 */
function nonnegativeInt(value) {
  if (typeof value !== 'number' && !(typeof value === 'string' && /^\d+$/.test(value.trim()))) return 0;
  const n = Number(value);
  return Number.isSafeInteger(n) && n >= 0 ? n : 0;
}
export function getPagesRead(log) {
  return nonnegativeInt(log.pagesRead ?? log.pages);
}

export const CATEGORIES = ['문학', '과학', '역사', '인문', '영어책', '만화', '기타'];

export function categoryEmoji(category) {
  const map = {
    '문학': '📖', '과학': '🔬', '역사': '🏛️', '인문': '🧠',
    '영어책': '🇬🇧', '만화': '🎨', '기타': '📚',
  };
  return map[category] ?? '📚';
}

export function calculateStreakWindow(logs, today=todayKST()) {
  const dates = new Set((logs || []).map(l => l.readDate).filter(Boolean));
  const end = dates.has(today) ? today : addDaysKey(today, -1);
  let cur = end, days = 0;
  while (dates.has(cur)) { days++; cur = addDaysKey(cur, -1); }
  return { days, end: days ? end : null };
}
export function calculateStreak(logs) { return calculateStreakWindow(logs).days; }

// 이어 읽기는 기존 제목 그룹을 사용하고, 판본·페이지가 모호하면 수치를 추측하지 않는다.
export function continuationDefaults(logs, title) {
  const sessions = logs.filter(l => l.title === title);
  if (!sessions.length || sessions.some(l => l.completed)) return null;
  const positiveInt = v => Number.isSafeInteger(Number(v)) && Number(v) > 0 ? Number(v) : null;
  const latest = [...sessions].sort((a,b) => {
    const day = String(b.readDate || '').localeCompare(String(a.readDate || ''));
    if (day) return day;
    if (a.readTime && b.readTime && a.readTime !== b.readTime) return String(b.readTime).localeCompare(String(a.readTime));
    return (b.createdAt?.seconds || 0) - (a.createdAt?.seconds || 0);
  })[0];
  const totals = new Set(sessions.map(l => positiveInt(l.totalPages)).filter(Boolean));
  const categories = new Set(sessions.map(l => l.category).filter(Boolean));
  const total = positiveInt(latest.totalPages);
  const end = positiveInt(latest.endPage);
  const consistent = totals.size <= 1 && categories.size <= 1;
  return {
    title,
    category: CATEGORIES.includes(latest.category) ? latest.category : '문학',
    totalPages: consistent && total ? total : '',
    startPage: consistent && total && end && end < total ? end + 1 : '',
  };
}

export function aggregateLogs(logs) {
  // 완독 권수: completed=true가 있는 '제목' 수 (같은 책 중복 집계 방지)
  const completedTitles = new Set(logs.filter(l => l.completed).map(l => l.title));
  const totalScore = logs.reduce((s, l) => s + nonnegativeInt(l.score), 0);
  const totalPages = logs.reduce((s, l) => s + (getPagesRead(l)), 0);

  const byCategory = {};
  for (const l of logs) {
    byCategory[l.category] = (byCategory[l.category] || 0) + 1;
  }

  return {
    totalLogs:      logs.length,
    completedCount: completedTitles.size,
    totalScore,
    totalPages,
    byCategory,
    streak: calculateStreak(logs),
  };
}
