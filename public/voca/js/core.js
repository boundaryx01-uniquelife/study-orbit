// Voca Battle의 순수 계산. 브라우저와 테스트가 같은 파일을 쓴다.

export const AVATARS = { rocket: '🚀', cat: '🐱', fox: '🦊', panda: '🐼', alien: '👽', owl: '🦉' };
export const DIRECTIONS = { en_ko: '영→뜻', ko_en: '뜻→영', mixed: '혼합' };

/** 입력 문자열을 0 이상 total 이하의 정수로 바꾼다. 아니면 오류. */
export function parseScore(value, total) {
  const text = String(value ?? '').trim();
  if (!/^\d+$/.test(text) || Number(text) > total) throw Error(`점수는 0~${total} 사이의 정수로 입력해 주세요.`);
  return Number(text);
}

/** 승자 id를 돌려준다. 무승부면 null. */
export function winnerOf(battle) {
  if (battle.score_a === battle.score_b) return null;
  return battle.score_a > battle.score_b ? battle.player_a : battle.player_b;
}

/** 캐릭터별 전적과 자유시간(분). Map<characterId, stats> */
export function summarize(characters, battles, tickets, uses) {
  const stats = new Map(characters.map(c => [c.id, { win: 0, draw: 0, loss: 0, issued: 0, used: 0, left: 0 }]));
  for (const b of battles) {
    const winner = winnerOf(b);
    for (const id of [b.player_a, b.player_b]) {
      const s = stats.get(id);
      if (s) s[winner === null ? 'draw' : winner === id ? 'win' : 'loss'] += 1;
    }
  }
  for (const t of tickets) { const s = stats.get(t.character_id); if (s) s.issued += t.minutes; }
  for (const u of uses) { const s = stats.get(u.character_id); if (s && !u.canceled_at) s.used += u.minutes; }
  for (const s of stats.values()) s.left = s.issued - s.used;
  return stats;
}

// 통합 보상함에서 사용하는 시간 기준과 동일한 한국 날짜.
const koreaDateFormat = new Intl.DateTimeFormat('en-US', {
  timeZone: 'Asia/Seoul', year: 'numeric', month: '2-digit', day: '2-digit',
});
export function kstDate(timestamp) {
  if (timestamp == null || timestamp === '') return '';
  const d = new Date(timestamp);
  if (!Number.isFinite(d.getTime())) return '';
  const parts = koreaDateFormat.formatToParts(d);
  const get = type => parts.find(p => p.type === type)?.value || '';
  return `${get('year')}-${get('month')}-${get('day')}`;
}

export const ticketSource = ticket => ticket.master_attempt_id ? 'master' : 'voca';

/** MASTER는 발급 시각의 한국 날짜, 기존 VOCA 티켓은 대결일을 사용한다. */
export function ticketDate(ticket, playedOn) {
  return ticketSource(ticket) === 'master' ? kstDate(ticket.created_at)
    : playedOn || kstDate(ticket.created_at);
}

/** 최근 count개월의 발급·사용 분. 오래된 달부터. today는 'YYYY-MM-DD'. */
export function monthly(battles, tickets, uses, today, count = 6) {
  const [year, month] = today.split('-').map(Number);
  const rows = Array.from({ length: count }, (_, i) => {
    const d = new Date(Date.UTC(year, month - count + i, 1));
    return { month: d.toISOString().slice(0, 7), battles: 0, issued: 0, used: 0 };
  });
  const byMonth = new Map(rows.map(r => [r.month, r]));
  const playedOn = new Map(battles.map(b => [b.id, b.played_on]));
  const add = (date, key, amount) => { const row = byMonth.get(String(date || '').slice(0, 7)); if (row) row[key] += amount; };
  for (const b of battles) add(b.played_on, 'battles', 1);
  for (const t of tickets) add(ticketDate(t, playedOn.get(t.battle_id)), 'issued', t.minutes);
  for (const u of uses) if (!u.canceled_at) add(u.used_on, 'used', u.minutes);
  return rows;
}

/** 시험 범위 표시. 범위가 없는 예전 기록은 빈 문자열. */
export function unitLabel(b) {
  if (!b.unit_from) return '';
  return b.unit_from === b.unit_to ? `Day ${b.unit_from}` : `Day ${b.unit_from}~${b.unit_to}`;
}

const percent = (part, whole) => whole ? Math.round(part / whole * 100) : null;
const newer = (a, b) => `${b.played_on} ${b.created_at}`.localeCompare(`${a.played_on} ${a.created_at}`);

/**
 * 단어장 하나의 캐릭터별 진행도와 정답률.
 * 여러 Day를 한 번에 본 대결은 점수를 나눌 수 없어 범위의 모든 Day에 같은 비율로 반영한다.
 * 반환: Map<characterId, { done, progress, accuracy, days: Map<day, { accuracy, latest }> }>
 * days의 accuracy는 누적, latest는 가장 최근 대결의 정답률(%).
 */
export function deckStats(deck, battles) {
  const result = new Map();
  const mine = battles.filter(b => b.deck_id === deck.id && b.unit_from).sort(newer);
  for (const b of mine) {
    for (const [id, score] of [[b.player_a, b.score_a], [b.player_b, b.score_b]]) {
      if (!result.has(id)) result.set(id, { correct: 0, asked: 0, days: new Map() });
      const s = result.get(id);
      s.correct += score; s.asked += b.total;
      for (let day = b.unit_from; day <= Math.min(b.unit_to, deck.total_units); day += 1) {
        const d = s.days.get(day) || { correct: 0, asked: 0, latest: percent(score, b.total) };
        d.correct += score; d.asked += b.total;
        s.days.set(day, d);
      }
    }
  }
  for (const s of result.values()) {
    s.done = s.days.size;
    s.progress = percent(s.done, deck.total_units);
    s.accuracy = percent(s.correct, s.asked);
    s.days = new Map([...s.days].sort((a, b) => a[0] - b[0])
      .map(([day, d]) => [day, { accuracy: percent(d.correct, d.asked), latest: d.latest }]));
  }
  return result;
}

export const REVIEW_BELOW = 80;

/**
 * 복습 추천: 최근 대결 정답률이 기준보다 낮은 Day. 낮은 순으로 limit개.
 * 다시 봐서 기준을 넘으면 추천에서 빠진다.
 */
export function reviewDays(deck, battles, characterIds, limit = 3) {
  const stats = deckStats(deck, battles);
  const worst = new Map();
  for (const id of characterIds) {
    for (const [day, d] of stats.get(id)?.days || []) {
      if (d.latest < REVIEW_BELOW && !(worst.get(day)?.latest <= d.latest)) worst.set(day, { day, latest: d.latest, characterId: id });
    }
  }
  return [...worst.values()].sort((a, b) => a.latest - b.latest || a.day - b.day).slice(0, limit);
}
