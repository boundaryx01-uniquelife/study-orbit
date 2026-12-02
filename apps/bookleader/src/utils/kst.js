// 한국 시간(KST, UTC+9) 기준 날짜 유틸 — toISOString()은 UTC라 0~9시에 하루 밀린다.
const KST_OFFSET_MS = 9 * 60 * 60 * 1000;

/** Date → 'YYYY-MM-DD' (KST) */
export function kstDateKey(date = new Date()) {
  return new Date(date.getTime() + KST_OFFSET_MS).toISOString().split('T')[0];
}

export const todayKST = () => kstDateKey();

/** 'YYYY-MM-DD'에 일수를 더한 키 (달력 연산이라 시간대 무관) */
export function addDaysKey(key, days) {
  const [y, m, d] = key.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + days));
  return dt.toISOString().split('T')[0];
}

/** 지금 시각 'HH:MM' (KST, 24시간) — 기록 저장 시각용 */
export function nowTimeKST(date = new Date()) {
  return new Date(date.getTime() + KST_OFFSET_MS).toISOString().slice(11, 16);
}

/** 화면 표시용: '10월 18일 (일) 오전 9:04' (KST) */
export function formatNowKST(date = new Date()) {
  return date.toLocaleString('ko-KR', {
    timeZone: 'Asia/Seoul', month: 'long', day: 'numeric', weekday: 'short',
    hour: 'numeric', minute: '2-digit', hour12: true,
  });
}

/** 'HH:MM' → '오전 9:04' */
export function formatTimeKorean(hhmm) {
  if (!hhmm) return '';
  const [h, m] = hhmm.split(':').map(Number);
  return `${h < 12 ? '오전' : '오후'} ${h % 12 === 0 ? 12 : h % 12}:${String(m).padStart(2, '0')}`;
}
