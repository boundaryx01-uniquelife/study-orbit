import { useMemo, useState } from 'react';
import { todayKST } from '../utils/kst';

const MESSAGES = [
  { min: 50, emoji: '👑', title: '전설의 독서왕!' },
  { min: 30, emoji: '🏆', title: '한 달 연속 달성!' },
  { min: 14, emoji: '⭐', title: '2주 연속!' },
  { min:  7, emoji: '🔥', title: '일주일 연속!' },
  { min:  3, emoji: '🌿', title: '3일 연속!' },
  { min:  1, emoji: '📖', title: '좋은 시작!' },
  { min:  0, emoji: '🌱', title: '오늘 시작해봐요' },
];

const WEEKDAYS = ['일', '월', '화', '수', '목', '금', '토'];

function getMessage(streak) {
  return MESSAGES.find(m => streak >= m.min) ?? MESSAGES[MESSAGES.length - 1];
}

function getBestStreak(logs) {
  const dates = [...new Set(logs.map(l => l.readDate).filter(Boolean))].sort();
  if (dates.length === 0) return 0;
  let best = 1, cur = 1;
  for (let i = 1; i < dates.length; i++) {
    const diff = (new Date(dates[i]) - new Date(dates[i - 1])) / 86400000;
    if (diff === 1) { cur++; if (cur > best) best = cur; }
    else if (diff > 1) cur = 1;
  }
  return best;
}

export default function StreakCard({ logs, streak }) {
  const [viewDate, setViewDate] = useState(new Date());

  const bestStreak = useMemo(() => getBestStreak(logs), [logs]);
  const readDates  = useMemo(() => new Set(logs.map(l => l.readDate).filter(Boolean)), [logs]);

  const { calendar, todayKey } = useMemo(() => {
    const year  = viewDate.getFullYear();
    const month = viewDate.getMonth();
    const firstDay    = new Date(year, month, 1).getDay();
    const daysInMonth = new Date(year, month + 1, 0).getDate();
    const tk = todayKST();
    const cells = Array(firstDay).fill(null);
    for (let d = 1; d <= daysInMonth; d++) {
      const key = `${year}-${String(month + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
      cells.push({ day: d, key, hasRead: readDates.has(key), isToday: key === tk });
    }
    return { calendar: cells, todayKey: tk };
  }, [viewDate, readDates]);

  const todayRead    = readDates.has(todayKey);
  const msg          = getMessage(streak);
  const now          = new Date();
  const isThisMonth  = viewDate.getFullYear() === now.getFullYear() && viewDate.getMonth() === now.getMonth();
  const MILESTONES   = [3, 7, 14, 30, 50];
  const nextTarget   = MILESTONES.find(m => m > streak);

  return (
    <div className="card" style={{ padding: '14px 16px' }}>
      {/* ── 헤더: 스트릭 요약 한 줄 ── */}
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 10 }}>
        <span style={{ fontSize: 20 }}>{msg.emoji}</span>
        <span style={{ fontWeight: 900, fontSize: 20, color: 'var(--primary)', lineHeight: 1 }}>{streak}</span>
        <span style={{ fontSize: 13, color: 'var(--text-muted)' }}>일 연속</span>
        <span style={{ fontSize: 13, fontWeight: 700, color: 'var(--text)' }}>{msg.title}</span>
        {nextTarget && streak > 0 && (
          <span style={{ marginLeft: 'auto', fontSize: 11, color: 'var(--violet)', fontWeight: 600 }}>
            목표 {nextTarget}일 (+{nextTarget - streak})
          </span>
        )}
        {bestStreak > 0 && !nextTarget && (
          <span style={{ marginLeft: 'auto', fontSize: 11, color: 'var(--text-muted)' }}>최고 {bestStreak}일</span>
        )}
        {bestStreak > 0 && nextTarget && (
          <span style={{ fontSize: 11, color: 'var(--text-muted)', marginLeft: 4 }}>최고 {bestStreak}일</span>
        )}
      </div>

      {/* ── 오늘 독려 (미기록 시만) ── */}
      {!todayRead && isThisMonth && (
        <div style={{
          fontSize: 12, padding: '6px 10px', borderRadius: 8, marginBottom: 10,
          background: streak > 0 ? 'var(--gold-soft)' : 'var(--gold-soft)',
          color: streak > 0 ? 'var(--gold-deep)' : 'var(--primary)',
        }}>
          {streak > 0
            ? `⚠️ 오늘 기록하지 않으면 ${streak}일 연속이 끊겨요!`
            : '✨ 오늘 독서 기록을 시작해보세요!'}
        </div>
      )}

      {/* ── 달력 ── */}
      <div>
        {/* 월 네비게이션 */}
        <div style={{ display: 'flex', alignItems: 'center', marginBottom: 6 }}>
          <button
            onClick={() => setViewDate(d => new Date(d.getFullYear(), d.getMonth() - 1, 1))}
            style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'var(--text-muted)', fontSize: 18, padding: '0 6px', lineHeight: 1 }}
          >‹</button>
          <span style={{ flex: 1, textAlign: 'center', fontSize: 13, fontWeight: 700, color: 'var(--text)' }}>
            {viewDate.getFullYear()}년 {viewDate.getMonth() + 1}월
          </span>
          <button
            onClick={() => setViewDate(d => new Date(d.getFullYear(), d.getMonth() + 1, 1))}
            disabled={isThisMonth}
            style={{ background: 'none', border: 'none', cursor: isThisMonth ? 'default' : 'pointer', color: isThisMonth ? 'var(--text-muted)' : 'var(--text-muted)', fontSize: 18, padding: '0 6px', lineHeight: 1 }}
          >›</button>
        </div>

        {/* 요일 헤더 */}
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(7, 1fr)', gap: 3, marginBottom: 3 }}>
          {WEEKDAYS.map(d => (
            <div key={d} style={{ textAlign: 'center', fontSize: 10, color: 'var(--text-muted)', fontWeight: 600 }}>{d}</div>
          ))}
        </div>

        {/* 날짜 셀 */}
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(7, 1fr)', gap: 3 }}>
          {calendar.map((cell, i) => (
            <div key={i} style={{
              height: 28,
              borderRadius: 5,
              display: 'flex', alignItems: 'center', justifyContent: 'center',
              fontSize: 11,
              fontWeight: cell?.hasRead ? 700 : 400,
              background: cell?.hasRead
                ? (cell.isToday ? 'var(--primary)' : 'var(--gold-soft)')
                : (cell?.isToday ? 'var(--gold-soft)' : 'transparent'),
              color: cell?.hasRead
                ? (cell.isToday ? 'var(--on-gold)' : 'var(--primary)')
                : (cell?.isToday ? 'var(--cream)' : 'var(--text-muted)'),
              border: cell?.isToday ? '1.5px solid var(--primary)' : '1.5px solid transparent',
            }}>
              {cell?.day ?? ''}
            </div>
          ))}
        </div>

        {/* 범례 */}
        <div style={{ display: 'flex', gap: 12, marginTop: 8, fontSize: 10, color: 'var(--text-muted)', alignItems: 'center' }}>
          {[
            { bg: 'var(--gold-soft)', border: 'none',             label: '독서함' },
            { bg: 'var(--glass-2)', border: '1px solid var(--line)', label: '미기록' },
            { bg: 'var(--primary)', border: 'none',             label: '오늘' },
          ].map(({ bg, border, label }) => (
            <span key={label} style={{ display: 'flex', alignItems: 'center', gap: 3 }}>
              <span style={{ width: 8, height: 8, borderRadius: 2, background: bg, border, display: 'inline-block' }} />
              {label}
            </span>
          ))}
        </div>
      </div>
    </div>
  );
}
