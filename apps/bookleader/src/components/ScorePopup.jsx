import { useEffect } from 'react';
import { CATEGORY_MULTIPLIERS, COMPLETION_BONUS, MEMO_LINE_SCORE, MEMO_FULL_BONUS, MEMO_LINES } from '../utils/scoring';

// 독서 기록을 저장한 직후 "이번 독서로 얻은 점수"를 보여주는 팝업
// info: { title, category, pagesRead, completed, memoCount, score, newTickets }
export default function ScorePopup({ info, onClose }) {
  useEffect(() => {
    const onKey = (e) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  if (!info) return null;

  const multiplier = CATEGORY_MULTIPLIERS[info.category] ?? 1.0;
  const pageScore  = Math.round((info.pagesRead || 0) * multiplier);
  const memoScore  = info.memoCount * MEMO_LINE_SCORE + (info.memoCount >= MEMO_LINES ? MEMO_FULL_BONUS : 0);

  const rows = [
    { label: `${info.pagesRead}쪽 × ${multiplier}`, value: pageScore },
    info.completed && { label: '🎉 완독 보너스', value: COMPLETION_BONUS },
    memoScore > 0 && {
      label: info.memoCount >= MEMO_LINES ? '✍️ 세 줄 쓰기 완성' : `✍️ 세 줄 쓰기 ${info.memoCount}문장`,
      value: memoScore,
    },
  ].filter(Boolean);

  return (
    <div
      role="dialog" aria-modal="true" aria-label="이번 독서 점수"
      onClick={onClose}
      style={{
        position: 'fixed', inset: 0, zIndex: 1000, background: 'rgba(7,11,30,.72)',
        display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 16,
        animation: 'sp-fade .2s ease-out',
      }}
    >
      <style>{`
        @keyframes sp-fade { from { opacity: 0; } to { opacity: 1; } }
        @keyframes sp-pop  { 0% { transform: scale(.6); opacity: 0; } 70% { transform: scale(1.06); opacity: 1; } 100% { transform: scale(1); } }
        @keyframes sp-count { from { transform: scale(.5); opacity: 0; } to { transform: scale(1); opacity: 1; } }
        @media (prefers-reduced-motion: reduce) { .sp-modal, .sp-total { animation: none !important; } }
      `}</style>
      <div
        className="sp-modal"
        onClick={e => e.stopPropagation()}
        style={{
          background: 'var(--surface)', borderRadius: 24, padding: '26px 22px 22px', width: '100%', maxWidth: 340,
          textAlign: 'center', boxShadow: '0 20px 60px rgba(0,0,0,.3)', borderTop: '8px solid var(--primary)',
          animation: 'sp-pop .45s cubic-bezier(.34,1.56,.64,1)', wordBreak: 'keep-all',
        }}
      >
        <div style={{ fontSize: 14, fontWeight: 700, color: 'var(--text-muted)' }}>📖 독서 기록 완료!</div>
        <div style={{ fontSize: 13, color: 'var(--text-muted)', marginTop: 4, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{info.title}</div>

        <div className="sp-total" style={{ fontSize: 46, fontWeight: 800, color: 'var(--primary)', margin: '10px 0 4px', animation: 'sp-count .5s .15s both' }}>
          +{info.score}점
        </div>
        <div style={{ fontSize: 13, color: 'var(--text-muted)', marginBottom: 14 }}>이번 독서로 얻은 점수</div>

        <div style={{ background: 'var(--gold-soft)', borderRadius: 12, padding: '8px 14px', textAlign: 'left' }}>
          {rows.map(r => (
            <div key={r.label} style={{ display: 'flex', justifyContent: 'space-between', padding: '5px 0', fontSize: 14, color: 'var(--text)' }}>
              <span>{r.label}</span>
              <strong style={{ color: 'var(--green)' }}>+{r.value}</strong>
            </div>
          ))}
        </div>

        {info.memoCount < MEMO_LINES && (
          <p style={{ marginTop: 10, fontSize: 12, color: 'var(--text-muted)' }}>
            💡 세 줄을 모두 쓰면 +{MEMO_FULL_BONUS}점 보너스!
          </p>
        )}
        {info.newTickets > 0 && (
          <p style={{ marginTop: 10, fontSize: 14, fontWeight: 800, color: 'var(--gold)', background: 'var(--gold-soft)', borderRadius: 10, padding: '8px 10px' }}>
            🎟️ 룰렛 기회 +{info.newTickets}회 추가 예상 · 보상 탭에서 확인하세요
          </p>
        )}

        <button
          type="button" onClick={onClose} autoFocus
          style={{
            marginTop: 16, minHeight: 46, width: '100%', border: 'none', borderRadius: 12,
            fontSize: 16, fontWeight: 800, fontFamily: 'inherit', color: 'var(--on-gold)', background: 'var(--btn-grad)', cursor: 'pointer',
          }}
        >
          확인
        </button>
      </div>
    </div>
  );
}
