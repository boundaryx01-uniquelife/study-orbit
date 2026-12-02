import { textOn } from '../utils/contrast';
import { useState } from 'react';
import { COUPON_STATUS } from '../utils/rewards';

const toDate = (t) => {
  const d = t?.toDate?.() ?? (t instanceof Date ? t : null);
  return d && !isNaN(d) ? d : null;
};
const fmt = (t) => {
  const d = toDate(t);
  return d ? `${d.getMonth() + 1}/${d.getDate()}` : '';
};

const isLive = (c) => c.status !== 'used';

const css = `
  @keyframes cb-stamp {
    0%   { transform: translate(-50%,-50%) rotate(-30deg) scale(3); opacity: 0; }
    55%  { transform: translate(-50%,-50%) rotate(-14deg) scale(.92); opacity: 1; }
    70%  { transform: translate(-50%,-50%) rotate(-17deg) scale(1.04); }
    85%  { transform: translate(-50%,-50%) rotate(-13deg) scale(.99); }
    100% { transform: translate(-50%,-50%) rotate(-15deg) scale(1); opacity: .92; }
  }
  @keyframes cb-shake {
    0%,100% { transform: translate(0,0); } 25% { transform: translate(-2px,1px); }
    50% { transform: translate(2px,-1px); } 75% { transform: translate(-1px,-1px); }
  }
  .cb-stamp { animation: cb-stamp .6s cubic-bezier(.2,.9,.3,1) both; }
  .cb-card-used { animation: cb-shake .25s ease-out .35s 1; }
  .cb-btn { min-height: 44px; font-family: inherit; cursor: pointer; border: none; border-radius: 10px; font-size: 14px; font-weight: 800; padding: 8px 14px; }
  .cb-btn:disabled { opacity: .55; cursor: not-allowed; }
  .cb-btn:focus-visible { outline: 3px solid var(--gold-line); outline-offset: 2px; }
  @media (prefers-reduced-motion: reduce) {
    .cb-stamp { animation: none; transform: translate(-50%,-50%) rotate(-15deg); opacity: .92; }
    .cb-card-used { animation: none; }
  }
`;

// 부모님 확인: 버튼 → 그 자리에서 관리 키 입력 → 맞으면 onConfirm 실행 (관리자 잠금을 따로 풀 필요 없음)
function ParentGate({ label, color, verifyKey, onConfirm }) {
  const [open, setOpen] = useState(false);
  const [key, setKey] = useState('');
  const [bad, setBad] = useState(false);

  function submit(e) {
    e.preventDefault();
    if (verifyKey?.(key)) { setOpen(false); setKey(''); setBad(false); onConfirm(); }
    else { setBad(true); setKey(''); }
  }

  if (!open) {
    return (
      <button type="button" className="cb-btn" onClick={() => setOpen(true)}
        style={{ marginTop: 10, background: color, color: 'var(--on-gold)' }}>
        👨‍👩‍👦 {label}
      </button>
    );
  }
  return (
    <form onSubmit={submit} style={{ marginTop: 10 }}>
      <div style={{ display: 'flex', gap: 6 }}>
        <input
          type="password" autoFocus placeholder="부모님 관리 키" value={key}
          onChange={e => { setKey(e.target.value); setBad(false); }}
          style={{ flex: 1, minWidth: 0, minHeight: 44, borderColor: bad ? 'var(--red)' : undefined }}
        />
        <button type="submit" className="cb-btn" style={{ background: color, color: 'var(--on-gold)' }}>확인</button>
        <button type="button" className="cb-btn" onClick={() => { setOpen(false); setKey(''); setBad(false); }}
          style={{ background: 'var(--glass-2)', color: 'var(--text-muted)' }}>취소</button>
      </div>
      {bad && <p style={{ marginTop: 6, fontSize: 12, color: 'var(--red)' }}>🚫 관리 키가 틀렸어요.</p>}
    </form>
  );
}

function Card({ c, isAdmin, verifyKey, onRequest, onApprove, onStamp }) {
  const st = COUPON_STATUS[c.status] || COUPON_STATUS.issued;
  const used = c.status === 'used';
  const dateText =
    used ? fmt(c.usedAt) && `${fmt(c.usedAt)} 사용`
    : c.status === 'approved' ? fmt(c.approvedAt) && `${fmt(c.approvedAt)} 승인`
    : c.status === 'requested' ? fmt(c.requestedAt) && `${fmt(c.requestedAt)} 요청`
    : fmt(c.issuedAt) && `${fmt(c.issuedAt)} 받음`;

  return (
    <div
      className={used ? 'cb-card-used' : ''}
      style={{
        position: 'relative', display: 'flex', background: 'var(--glass-2)', borderRadius: 14, overflow: 'hidden',
        boxShadow: '0 2px 8px rgba(0,0,0,0.25)', marginBottom: 12,
        border: `2px solid ${used ? 'var(--line)' : st.color}`,
        wordBreak: 'keep-all',
      }}
    >
      {/* 좌측 이모지 */}
      <div
        style={{
          flex: '0 0 76px', display: 'flex', alignItems: 'center', justifyContent: 'center',
          fontSize: 38, filter: used ? 'grayscale(1)' : 'none', opacity: used ? 0.7 : 1, background: used ? 'var(--glass-2)' : 'linear-gradient(135deg, var(--gold-soft), var(--gold-soft))',
        }}
      >
        {c.emoji || '🎟️'}
      </div>
      {/* 절취선 */}
      <div style={{ flex: '0 0 0', borderLeft: '2px dashed var(--line)', margin: '8px 0', position: 'relative' }}>
        <span style={{ position: 'absolute', top: -14, left: -8, width: 14, height: 14, borderRadius: '50%', background: 'var(--gold-soft)' }} />
        <span style={{ position: 'absolute', bottom: -14, left: -8, width: 14, height: 14, borderRadius: '50%', background: 'var(--gold-soft)' }} />
      </div>
      {/* 본문 */}
      <div style={{ flex: 1, minWidth: 0, padding: '12px 14px', filter: used ? 'grayscale(1)' : 'none', opacity: used ? 0.7 : 1 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap', marginBottom: 4 }}>
          <span
            style={{
              fontSize: 11, fontWeight: 700, color: textOn(st.color), background: st.color,
              borderRadius: 20, padding: '2px 9px',
            }}
          >
            {st.label}
          </span>
          {dateText && <span style={{ fontSize: 11, color: 'var(--text-muted)' }}>{dateText}</span>}
        </div>
        <div style={{ fontSize: 16, fontWeight: 800, color: 'var(--text)', lineHeight: 1.35 }}>{c.label}</div>

        {c.status === 'issued' && (
          <button
            type="button" className="cb-btn" onClick={() => onRequest?.(c.id)}
            style={{ marginTop: 10, background: 'var(--btn-grad)', color: 'var(--on-gold)' }}
          >
            사용 요청
          </button>
        )}
        {c.status === 'requested' && !isAdmin && (
          <>
            <p style={{ marginTop: 8, fontSize: 13, fontWeight: 700, color: 'var(--gold)' }}>⏳ 부모님 승인 대기중</p>
            <ParentGate label="부모님 승인" color="var(--green)" verifyKey={verifyKey} onConfirm={() => onApprove?.(c.id)} />
          </>
        )}
        {c.status === 'approved' && !isAdmin && (
          <>
            <p style={{ marginTop: 8, fontSize: 13, fontWeight: 700, color: 'var(--green)' }}>✅ 승인됐어요! 부모님께 보여주세요</p>
            <ParentGate label="사용완료 도장" color="var(--red)" verifyKey={verifyKey} onConfirm={() => onStamp?.(c.id)} />
          </>
        )}

        {isAdmin && c.status === 'requested' && (
          <button
            type="button" className="cb-btn" onClick={() => onApprove?.(c.id)}
            style={{ marginTop: 10, background: 'var(--green)', color: 'var(--on-gold)' }}
          >
            승인
          </button>
        )}
        {isAdmin && c.status === 'approved' && (
          <button
            type="button" className="cb-btn" onClick={() => onStamp?.(c.id)}
            style={{ marginTop: 10, background: 'var(--red)', color: 'var(--on-gold)' }}
          >
            사용완료 도장 찍기
          </button>
        )}
      </div>

      {used && (
        <div
          className="cb-stamp"
          aria-label="사용완료"
          style={{
            position: 'absolute', top: '50%', left: '50%', pointerEvents: 'none',
            padding: '4px 14px', border: '4px solid var(--red)', borderRadius: 10, color: 'var(--red)',
            fontSize: 26, fontWeight: 900, letterSpacing: 2, whiteSpace: 'nowrap',
            background: 'rgba(18,26,58,.6)',
            boxShadow: 'inset 0 0 0 2px rgba(251,113,133,.45)',
            transform: 'translate(-50%,-50%) rotate(-15deg)',
          }}
        >
          사용완료
        </div>
      )}
    </div>
  );
}

export default function CouponBox({ coupons = [], isAdmin = false, verifyKey, onRequest, onApprove, onStamp }) {
  const sorted = [...coupons].sort((a, b) => Number(!isLive(a)) - Number(!isLive(b)));
  const usable = coupons.filter(isLive).length;
  const usedN = coupons.length - usable;

  return (
    <div style={{ wordBreak: 'keep-all' }}>
      <style>{css}</style>
      {coupons.length === 0 ? (
        <div style={{ textAlign: 'center', padding: 24, color: 'var(--text-muted)', fontSize: 14 }}>
          아직 쿠폰이 없어요. 룰렛을 돌려보세요!
        </div>
      ) : (
        <>
          <div style={{ fontSize: 13, fontWeight: 700, color: 'var(--primary)', marginBottom: 12 }}>
            사용 가능 {usable}장 · 사용완료 {usedN}장
          </div>
          {sorted.map((c) => (
            <Card key={c.id} c={c} isAdmin={isAdmin} verifyKey={verifyKey} onRequest={onRequest} onApprove={onApprove} onStamp={onStamp} />
          ))}
        </>
      )}
    </div>
  );
}
