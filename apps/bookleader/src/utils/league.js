import { todayKST } from './kst';

// 일반 리그 10개 → 히든 리그 10개
export const LEAGUES = [
  { id:  0, name: '브론즈',      threshold:   5, hidden: false, color: '#CD7F32', bg: '#FFF3E0', emoji: '🥉', text: '#7D4E00' },
  { id:  1, name: '실버',        threshold:  10, hidden: false, color: '#9E9E9E', bg: '#FAFAFA', emoji: '🥈', text: '#424242' },
  { id:  2, name: '골드',        threshold:  15, hidden: false, color: '#FFC107', bg: '#FFFDE7', emoji: '🏆', text: '#E65100' },
  { id:  3, name: '사파이어',    threshold:  20, hidden: false, color: '#1565C0', bg: '#E3F2FD', emoji: '💙', text: '#0D47A1' },
  { id:  4, name: '루비',        threshold:  25, hidden: false, color: '#C62828', bg: '#FFEBEE', emoji: '❤️', text: '#B71C1C' },
  { id:  5, name: '에메랄드',    threshold:  30, hidden: false, color: '#2E7D32', bg: '#E8F5E9', emoji: '💚', text: '#1B5E20' },
  { id:  6, name: '자수정',      threshold:  35, hidden: false, color: '#7B1FA2', bg: '#F3E5F5', emoji: '💜', text: '#4A148C' },
  { id:  7, name: '펄',          threshold:  40, hidden: false, color: '#E91E63', bg: '#FCE4EC', emoji: '🌸', text: '#880E4F' },
  { id:  8, name: '흑요석',      threshold:  45, hidden: false, color: '#37474F', bg: '#ECEFF1', emoji: '⚫', text: '#263238' },
  { id:  9, name: '다이아몬드',  threshold:  50, hidden: false, color: '#00ACC1', bg: '#E0F7FA', emoji: '💎', text: '#006064' },
  { id: 10, name: '히든 브론즈', threshold:  65, hidden: true,  color: '#8D4E00', bg: '#FFF3E0', emoji: '🔥', text: '#7D4E00' },
  { id: 11, name: '히든 실버',   threshold:  80, hidden: true,  color: '#78909C', bg: '#ECEFF1', emoji: '⚡', text: '#37474F' },
  { id: 12, name: '히든 골드',   threshold:  95, hidden: true,  color: '#F9A825', bg: '#FFFDE7', emoji: '✨', text: '#E65100' },
  { id: 13, name: '히든 사파이어',threshold:110, hidden: true,  color: '#0D47A1', bg: '#E3F2FD', emoji: '🌊', text: '#0D47A1' },
  { id: 14, name: '히든 루비',   threshold: 125, hidden: true,  color: '#B71C1C', bg: '#FFEBEE', emoji: '💥', text: '#B71C1C' },
  { id: 15, name: '히든 에메랄드',threshold:140, hidden: true,  color: '#1B5E20', bg: '#E8F5E9', emoji: '🌿', text: '#1B5E20' },
  { id: 16, name: '히든 자수정', threshold: 160, hidden: true,  color: '#4A148C', bg: '#F3E5F5', emoji: '🔮', text: '#4A148C' },
  { id: 17, name: '히든 펄',     threshold: 180, hidden: true,  color: '#880E4F', bg: '#FCE4EC', emoji: '🌺', text: '#880E4F' },
  { id: 18, name: '히든 흑요석', threshold: 195, hidden: true,  color: '#263238', bg: '#ECEFF1', emoji: '🌑', text: '#263238' },
  { id: 19, name: '히든 다이아몬드',threshold:210, hidden: true, color: '#006064', bg: '#E0F7FA', emoji: '👑', text: '#006064' },
];

const HIDDEN_UNLOCKED_AT = 50; // 다이아몬드 완료 기준

export function calculateLeague(completedCount) {
  const hiddenUnlocked = completedCount >= HIDDEN_UNLOCKED_AT;

  // 현재 속한 리그 탐색: threshold를 아직 못 채운 첫 번째 리그
  for (let i = 0; i < LEAGUES.length; i++) {
    if (completedCount < LEAGUES[i].threshold) {
      const prevThreshold = i === 0 ? 0 : LEAGUES[i - 1].threshold;
      const booksInLeague = completedCount - prevThreshold;
      const booksNeeded   = LEAGUES[i].threshold - prevThreshold;
      return {
        current:       LEAGUES[i],
        next:          LEAGUES[i + 1] ?? null,
        prevThreshold,
        booksInLeague,
        booksNeeded,
        progress:      Math.round((booksInLeague / booksNeeded) * 100),
        leagueIndex:   i,
        booksToNext:   LEAGUES[i].threshold - completedCount,
        hiddenUnlocked,
        allDone:       false,
      };
    }
  }

  // 모든 리그 완료 (210권 달성)
  const last = LEAGUES[LEAGUES.length - 1];
  return {
    current:       last,
    next:          null,
    prevThreshold: LEAGUES[LEAGUES.length - 2].threshold,
    booksInLeague: last.threshold - LEAGUES[LEAGUES.length - 2].threshold,
    booksNeeded:   last.threshold - LEAGUES[LEAGUES.length - 2].threshold,
    progress:      100,
    leagueIndex:   LEAGUES.length - 1,
    booksToNext:   0,
    hiddenUnlocked: true,
    allDone:       true,
  };
}

// ── 가상 경쟁자 ────────────────────────────────────────

const RIVAL_TEMPLATES = [
  { name: '독서토끼',   emoji: '🐰' },
  { name: '책벌레 기사', emoji: '🐛' },
  { name: '페이지닌자', emoji: '🥷' },
  { name: '문장마법사', emoji: '🧙' },
  { name: '도서관 용',  emoji: '🐉' },
  { name: '느긋한 고양이', emoji: '😺' },
  { name: '번개 독서왕', emoji: '⚡' },
];

// 경쟁 느낌이 나도록 사용자 점수 기준 ±범위로 생성
const RIVAL_RATIOS = [0.65, 0.82, 0.91, 1.08, 1.22, 1.45, 1.70];

// 날짜 + 라이벌 이름으로 고정된 난수 (하루 동안은 같은 값, 날이 바뀌면 순위가 흔들림)
function seededRandom(seedStr) {
  let h = 1779033703 ^ seedStr.length;
  for (let i = 0; i < seedStr.length; i++) {
    h = Math.imul(h ^ seedStr.charCodeAt(i), 3432918353);
    h = (h << 13) | (h >>> 19);
  }
  h = Math.imul(h ^ (h >>> 16), 2246822507) ^ Math.imul(h ^ (h >>> 13), 3266489909);
  h ^= h >>> 16;
  let a = h >>> 0;
  a = (a + 0x6D2B79F5) >>> 0;
  let t = Math.imul(a ^ (a >>> 15), 1 | a);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}

const JITTER = 0.5;            // 라이벌 점수 하루 변동폭 (±25%)
const STREAK_DRAG = 0.01;      // 연속 독서 1일당 라이벌 점수 1% 하락
const STREAK_DRAG_MAX = 0.15;  // 최대 15%

export function generateVirtualRivals(userTotalScore, userNickname, streak = 0) {
  const base = Math.max(userTotalScore, 50);
  const day  = todayKST();
  const drag = 1 - Math.min(streak * STREAK_DRAG, STREAK_DRAG_MAX);

  const rivals = RIVAL_TEMPLATES.map((t, i) => {
    const jitter = 1 + (seededRandom(`${day}:${t.name}`) - 0.5) * JITTER;
    return {
      ...t,
      score:  Math.round(base * RIVAL_RATIOS[i] * jitter * drag),
      isUser: false,
    };
  });

  const all = [
    ...rivals,
    { name: userNickname ?? '나', emoji: '⭐', score: userTotalScore, isUser: true },
  ];

  return all
    .sort((a, b) => b.score - a.score)
    .map((p, i) => ({ ...p, rank: i + 1 }));
}
