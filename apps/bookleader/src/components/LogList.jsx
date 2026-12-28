import { useState } from 'react';
import { categoryEmoji, getPagesRead } from '../utils/scoring';
import { formatTimeKorean } from '../utils/kst';

const DEFAULT_SHOW = 3;
function latestFirst(a,b) {
  const date = String(b.readDate || '').localeCompare(String(a.readDate || ''));
  if (date) return date;
  if (a.readTime && b.readTime && a.readTime !== b.readTime) return String(b.readTime).localeCompare(String(a.readTime));
  return (b.createdAt?.seconds || 0) - (a.createdAt?.seconds || 0) || String(b.id || '').localeCompare(String(a.id || ''));
}
const safeScore = l => Number.isSafeInteger(Number(l.score)) && Number(l.score) >= 0 ? Number(l.score) : 0;

// ── 개별 세션 로그 (접혔을 때 사용) ───────────────────────
function SessionItem({ log, onEdit, onDelete, deletingId }) {
  const pagesRead = getPagesRead(log);
  const pageLabel = log.startPage != null
    ? `${log.startPage}~${log.endPage}쪽 (${pagesRead}쪽)`
    : `${pagesRead}쪽`;

  return (
    <div style={{
      display: 'flex', alignItems: 'flex-start', gap: 10,
      padding: '10px 0', borderTop: '1px solid var(--line)',
    }}>
      <div style={{ flex: 1, minWidth: 0 }}>
        <div style={{ fontSize: 13, color: 'var(--text)', fontWeight: 500 }}>{pageLabel}</div>
        <div style={{ display: 'flex', gap: 8, marginTop: 2, fontSize: 11, color: 'var(--text-muted)', flexWrap: 'wrap' }}>
          {log.readDate && <span>{log.readDate}{log.readTime ? ` ${formatTimeKorean(log.readTime)}` : ''}</span>}
          {log.memo && <span style={{ fontStyle: 'italic' }}>"{log.memo}"</span>}
        </div>
      </div>
      <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-end', gap: 4, flexShrink: 0 }}>
        <span style={{ fontSize: 12, fontWeight: 700, color: 'var(--green)' }}>+{log.score ?? 0}점</span>
        <div style={{ display: 'flex', gap: 2 }}>
          <button onClick={() => onEdit(log)} title="수정" aria-label="독서 기록 수정"
            style={{ background: 'none', border: 'none', cursor: 'pointer', fontSize: 14, minHeight:44, minWidth:44, padding: '2px 4px', color: 'var(--primary)' }}>✏️</button>
          <button onClick={() => onDelete(log.id)} disabled={deletingId === log.id} title="삭제" aria-label="독서 기록 삭제"
            style={{ background: 'none', border: 'none', cursor: 'pointer', fontSize: 14, minHeight:44, minWidth:44, padding: '2px 4px', color: 'var(--red)' }}>
            {deletingId === log.id ? '⏳' : '🗑️'}
          </button>
        </div>
      </div>
    </div>
  );
}

// ── 완독 도서 카드 (제목별로 묶인 세션들) ─────────────────
function BookCard({ title, sessions, onEdit, onDelete, deletingId }) {
  const [open, setOpen] = useState(false);

  const totalPages   = sessions.reduce((s, l) => s + getPagesRead(l), 0);
  const totalScore   = sessions.reduce((s, l) => s + safeScore(l), 0);
  const category     = sessions[0]?.category;
  const completedLog = sessions.find(l => l.completed) ?? sessions[0];
  const completedDate = completedLog?.readDate ?? '';
  const firstDate     = [...sessions].sort((a, b) => (a.readDate ?? '') < (b.readDate ?? '') ? -1 : 1)[0]?.readDate;
  const dateRange     = firstDate && completedDate && firstDate !== completedDate
    ? `${firstDate} ~ ${completedDate}`
    : completedDate;

  return (
    <div style={{
      borderRadius: 14, border: '1px solid var(--green-line)',
      background: open ? 'var(--green-soft)' : 'var(--glass-2)',
      marginBottom: 8, overflow: 'hidden',
      transition: 'background 0.2s',
    }}>
      {/* 카드 헤더 — 클릭으로 펼치기 */}
      <button
        onClick={() => setOpen(v => !v)}
        aria-expanded={open}
        style={{
          width: '100%', display: 'flex', alignItems: 'center', gap: 12,
          padding: '14px 16px', background: 'none', border: 'none',
          cursor: 'pointer', textAlign: 'left',
        }}
      >
        <div style={{
          width: 40, height: 40, borderRadius: 10, flexShrink: 0,
          background: 'linear-gradient(135deg,var(--green),var(--green-soft))',
          display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 20,
        }}>
          {categoryEmoji(category)}
        </div>

        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{
            fontWeight: 800, fontSize: 14, color: 'var(--text)',
            whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis',
          }}>{title}</div>
          <div style={{ fontSize: 11, color: 'var(--text-muted)', marginTop: 2 }}>
            {dateRange && <span>{dateRange} · </span>}
            {sessions.length}회 세션 · {totalPages.toLocaleString()}쪽
          </div>
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-end', flexShrink: 0, gap: 4 }}>
          <span style={{
            background: 'var(--green-soft)', color: 'var(--green)',
            fontSize: 12, fontWeight: 700, padding: '2px 8px', borderRadius: 99,
          }}>+{totalScore.toLocaleString()}점</span>
          <span style={{ fontSize: 11, color: 'var(--text-muted)' }}>{open ? '▲ 접기' : '▼ 세션 보기'}</span>
        </div>
      </button>

      {/* 세션 목록 */}
      {open && (
        <div style={{ padding: '0 16px 12px' }}>
          <div style={{ fontSize: 11, color: 'var(--text-muted)', fontWeight: 600, marginBottom: 4 }}>
            📋 독서 세션 ({sessions.length}회)
          </div>
          {sessions.map(log => (
            <SessionItem
              key={log.id} log={log}
              onEdit={onEdit} onDelete={onDelete} deletingId={deletingId}
            />
          ))}
        </div>
      )}
    </div>
  );
}

// ── 읽는 중 도서 카드 (제목별로 묶인 세션들 + 진행률) ────
function ReadingBookCard({ title, sessions, onEdit, onDelete, deletingId, onContinue, continuingDisabled }) {
  const [open, setOpen] = useState(false);

  const totalPagesRead = sessions.reduce((s, l) => s + getPagesRead(l), 0);
  const totalScore     = sessions.reduce((s, l) => s + safeScore(l), 0);
  const category       = sessions[0]?.category;
  const latest         = sessions[0]; // 최신 세션 (내림차순 정렬됨)
  const total = Number(latest?.totalPages), end = Number(latest?.endPage);
  const progressPct = Number.isSafeInteger(total) && Number.isSafeInteger(end) && total > 0 && end > 0 && end <= total ? Math.round(end / total * 100) : null;
  const lastDate = latest?.readDate ?? '';

  return (
    <div style={{
      borderRadius: 14, border: '1px solid var(--gold-line)',
      background: open ? 'var(--gold-soft)' : 'var(--glass-2)',
      marginBottom: 8, overflow: 'hidden',
      transition: 'background 0.2s',
    }}>
      <button
        onClick={() => setOpen(v => !v)}
        aria-expanded={open}
        style={{
          width: '100%', display: 'flex', alignItems: 'center', gap: 12,
          padding: '14px 16px', background: 'none', border: 'none',
          cursor: 'pointer', textAlign: 'left',
        }}
      >
        <div style={{
          width: 40, height: 40, borderRadius: 10, flexShrink: 0,
          background: 'var(--btn-grad)',
          display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 20,
        }}>
          {categoryEmoji(category)}
        </div>

        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{
            fontWeight: 800, fontSize: 14, color: 'var(--text)',
            whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis',
          }}>{title}</div>
          <div style={{ fontSize: 11, color: 'var(--text-muted)', marginTop: 2 }}>
            {lastDate && <span>{lastDate} · </span>}
            {sessions.length}회 세션 · {totalPagesRead.toLocaleString()}쪽 읽음
          </div>
          {progressPct != null && (
            <div style={{ marginTop: 5 }}>
              <div style={{ height: 4, background: 'var(--glass-2)', borderRadius: 99, overflow: 'hidden' }}>
                <div style={{
                  height: '100%', borderRadius: 99, width: `${progressPct}%`,
                  background: 'var(--btn-grad)',
                }} />
              </div>
              <span style={{ fontSize: 10, color: 'var(--text-muted)' }}>{progressPct}% 진행</span>
            </div>
          )}
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-end', flexShrink: 0, gap: 4 }}>
          <span style={{
            background: 'var(--gold-soft)', color: 'var(--primary)',
            fontSize: 12, fontWeight: 700, padding: '2px 8px', borderRadius: 99,
          }}>+{totalScore.toLocaleString()}점</span>
          <span style={{ fontSize: 11, color: 'var(--text-muted)' }}>{open ? '▲ 접기' : '▼ 세션 보기'}</span>
        </div>
      </button>

      {onContinue && <div style={{ padding: '0 16px 10px' }}>
        <button type="button" className="btn btn-secondary" disabled={continuingDisabled}
          onClick={() => onContinue(title)} aria-label={title + ' 이어 읽기'}>
          📖 이어 읽기
        </button>
      </div>}

      {open && (
        <div style={{ padding: '0 16px 12px' }}>
          <div style={{ fontSize: 11, color: 'var(--text-muted)', fontWeight: 600, marginBottom: 4 }}>
            📋 독서 세션 ({sessions.length}회)
          </div>
          {sessions.map(log => (
            <SessionItem
              key={log.id} log={log}
              onEdit={onEdit} onDelete={onDelete} deletingId={deletingId}
            />
          ))}
        </div>
      )}
    </div>
  );
}

function ReadingSection({ books, onEdit, onDelete, deletingId, onContinue, continuingDisabled }) {
  const [expanded, setExpanded] = useState(false);
  const visible = expanded ? books : books.slice(0, DEFAULT_SHOW);
  const hidden  = books.length - DEFAULT_SHOW;

  return (
    <>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '8px 0 10px', marginTop: 4 }}>
        <span style={{ fontSize: 16 }}>📖</span>
        <span style={{ fontWeight: 700, fontSize: 14, color: 'var(--primary)' }}>읽는 중</span>
        <span style={{ background: 'rgba(255,196,107,.2)', color: 'var(--primary)', fontSize: 12, fontWeight: 700, padding: '1px 8px', borderRadius: 99 }}>
          {books.length}권
        </span>
        <span style={{ fontSize: 11, color: 'var(--text-muted)', marginLeft: 2 }}>클릭하면 세션 기록을 볼 수 있어요</span>
      </div>
      {visible.map(({ title, sessions }) => (
        <ReadingBookCard
          key={title} title={title} sessions={sessions}
          onContinue={onContinue} continuingDisabled={continuingDisabled}
          onEdit={onEdit} onDelete={onDelete} deletingId={deletingId}
        />
      ))}
      {books.length > DEFAULT_SHOW && (
        <button onClick={() => setExpanded(v => !v)} style={{
          width: '100%', padding: '9px 0', marginTop: 6,
          background: 'rgba(255,196,107,.08)', border: '1px solid rgba(255,196,107,.3)',
          borderRadius: 10, color: 'var(--primary)', fontSize: 13, fontWeight: 600, cursor: 'pointer',
        }}>
          {expanded ? '▲ 접기' : `▼ 더 보기 (${hidden}권 더)`}
        </button>
      )}
    </>
  );
}

// ── 메인 ──────────────────────────────────────────────────
export default function LogList({ logs, onEdit, onDelete, deletingId, onContinue, continuingDisabled }) {
  const [showAll, setShowAll] = useState(false);
  const BOOK_DEFAULT = 5;

  if (logs.length === 0) {
    return <p className="empty-msg">📭 아직 기록이 없어요.<br />첫 번째 독서 기록을 추가해 보세요!</p>;
  }

  // 완독된 제목 집합 (completed:true 가 하나라도 있는 제목)
  const completedTitles = new Set(logs.filter(l => l.completed).map(l => l.title));

  // 읽는 중: 완독된 적 없는 제목의 모든 로그를 제목별로 그룹화
  const readingMap = new Map();
  for (const log of logs) {
    if (completedTitles.has(log.title)) continue;
    if (!readingMap.has(log.title)) readingMap.set(log.title, []);
    readingMap.get(log.title).push(log);
  }
  const reading = [...readingMap.entries()]
    .map(([title, sessions]) => ({
      title,
      sessions: sessions.sort(latestFirst),
      lastDate: sessions.map(s => s.readDate ?? '').sort().reverse()[0] ?? '',
    }))
    .sort((a,b)=>b.lastDate.localeCompare(a.lastDate)||a.title.localeCompare(b.title));

  // 완독: 해당 제목의 모든 세션 포함 (이전 세션들도 completed:false일 수 있음)
  const completedLogsAll = logs.filter(l => completedTitles.has(l.title));
  const bookMap = new Map();
  for (const log of completedLogsAll) {
    if (!bookMap.has(log.title)) bookMap.set(log.title, []);
    bookMap.get(log.title).push(log);
  }
  // 완독일 기준 최신순 정렬
  const books = [...bookMap.entries()]
    .map(([title, sessions]) => ({
      title,
      sessions: sessions.sort(latestFirst),
      lastDate: sessions.map(s => s.readDate ?? '').sort().reverse()[0] ?? '',
    }))
    .sort((a,b)=>b.lastDate.localeCompare(a.lastDate)||a.title.localeCompare(b.title));

  const visibleBooks = showAll ? books : books.slice(0, BOOK_DEFAULT);
  const hiddenCount  = books.length - BOOK_DEFAULT;

  return (
    <div>
      {reading.length > 0 && (
        <ReadingSection books={reading} onEdit={onEdit} onDelete={onDelete} deletingId={deletingId} onContinue={onContinue} continuingDisabled={continuingDisabled} />
      )}

      {books.length > 0 && (
        <>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '8px 0 10px', marginTop: 4 }}>
            <span style={{ fontSize: 16 }}>✅</span>
            <span style={{ fontWeight: 700, fontSize: 14, color: 'var(--green)' }}>완독</span>
            <span style={{ background: 'rgba(128,237,153,.2)', color: 'var(--green)', fontSize: 12, fontWeight: 700, padding: '1px 8px', borderRadius: 99 }}>
              {books.length}권
            </span>
            <span style={{ fontSize: 11, color: 'var(--text-muted)', marginLeft: 2 }}>클릭하면 세션 기록을 볼 수 있어요</span>
          </div>

          {visibleBooks.map(({ title, sessions }) => (
            <BookCard
              key={title} title={title} sessions={sessions}
              onEdit={onEdit} onDelete={onDelete} deletingId={deletingId}
            />
          ))}

          {books.length > BOOK_DEFAULT && (
            <button onClick={() => setShowAll(v => !v)} style={{
              width: '100%', padding: '9px 0', marginTop: 2,
              background: 'rgba(128,237,153,.08)', border: '1px solid rgba(128,237,153,.3)',
              borderRadius: 10, color: 'var(--green)', fontSize: 13, fontWeight: 600, cursor: 'pointer',
            }}>
              {showAll ? '▲ 접기' : `▼ 더 보기 (${hiddenCount}권 더)`}
            </button>
          )}
        </>
      )}
    </div>
  );
}
