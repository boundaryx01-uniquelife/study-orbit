import { useEffect, useRef, useState } from 'react';
import { PRIZES, drawPrize } from '../utils/rewards';

const CX = 150;
const CY = 150;
const R = 140;

const SHORT = {
  pts30: '+30점', free20: '자유시간', pts50: '+50점', dinner: '저녁선택',
  snack: '간식', pts100: '+100점', game30: '보드게임', book: '책선물',
  allowance: '용돈2천', karaoke: '노래방', miss: '꽝!',
};

const pt = (deg, r) => {
  const a = (deg * Math.PI) / 180;
  return [CX + r * Math.sin(a), CY - r * Math.cos(a)];
};

const segPath = (i, SEG) => {
  const [x1, y1] = pt(i * SEG - SEG / 2, R);
  const [x2, y2] = pt(i * SEG + SEG / 2, R);
  return `M${CX},${CY} L${x1.toFixed(2)},${y1.toFixed(2)} A${R},${R} 0 0 1 ${x2.toFixed(2)},${y2.toFixed(2)} Z`;
};

const prefersReduced = () =>
  typeof window !== 'undefined' && window.matchMedia &&
  window.matchMedia('(prefers-reduced-motion: reduce)').matches;

export default function Roulette({ tickets = [], onResult, onBusyChange, prizes = PRIZES }) {
  const N = prizes.length;
  const SEG = 360 / N;
  const [rotation, setRotation] = useState(0);
  const [duration, setDuration] = useState(0);
  const [spinning, setSpinning] = useState(false);
  const [saving, setSaving] = useState(false);
  const [result, setResult] = useState(null);
  const [error, setError] = useState('');

  const rotRef = useRef(0);
  const pendingRef = useRef(null); // { ticket, prize }
  const timerRef = useRef(null);
  const spinButton=useRef(null), dialogRef=useRef(null);

  useEffect(() => () => { clearTimeout(timerRef.current); onBusyChange?.(false); }, [onBusyChange]);
  useEffect(()=>{if(result)dialogRef.current?.focus();},[result]);
  useEffect(()=>{
    if(!spinning && !saving) return;
    const warn=e=>{e.preventDefault();e.returnValue='';};
    window.addEventListener('beforeunload',warn);
    return ()=>window.removeEventListener('beforeunload',warn);
  },[spinning,saving]);

  const remain = tickets.length;
  const busy = spinning || saving;
  const disabled = busy || remain === 0 || !!result;

  const finish = async () => {
    const pending = pendingRef.current;
    if (!pending) return; // 중복 호출 방지
    pendingRef.current = null;
    clearTimeout(timerRef.current);
    setSpinning(false);
    setResult(pending.prize);
    setSaving(true);
    try {
      const outcome=await pending.save; if(!outcome.ok)throw outcome.error;
    } catch (e) {
      setError(e?.message ? `저장에 실패했어요: ${e.message}` : '저장에 실패했어요. 잠시 후 다시 시도해 주세요.');
    } finally {
      setSaving(false);
      onBusyChange?.(false);
    }
  };

  const spin = () => {
    if (disabled || pendingRef.current) return;
    const ticket = tickets[0];
    const prize = drawPrize(prizes);
    const idx = Math.max(0, prizes.findIndex((p) => p.id === prize.id));
    onBusyChange?.(true);
    const save=Promise.resolve().then(()=>onResult(ticket,prize)).then(()=>({ok:true}),error=>({ok:false,error}));
    pendingRef.current = { ticket, prize, save };

    const jitter = (Math.random() - 0.5) * (SEG * 0.6); // 세그먼트 안쪽 임의 위치
    const cur = rotRef.current;
    const delta = ((((-idx * SEG + jitter - cur) % 360) + 360) % 360);
    const target = cur + 5 * 360 + delta;
    const reduced = prefersReduced();
    const dur = reduced ? 0.8 : 4.5;

    rotRef.current = target;
    setError('');
    setResult(null);
    setDuration(dur);
    setSpinning(true);
    // 한 프레임 뒤에 회전 적용 (transition 보장)
    requestAnimationFrame(() => setRotation(target));
    timerRef.current = setTimeout(finish, dur * 1000 + 400); // transitionend 누락 대비
  };

  const onTransitionEnd = (e) => {
    if (e.target !== e.currentTarget) return;
    finish();
  };

  const close = () => {
    if (saving) return;
    setResult(null);
    setError('');
    requestAnimationFrame(()=>spinButton.current?.focus());
  };

  return (
    <div style={{ textAlign: 'center', wordBreak: 'keep-all' }}>
      <style>{`
        @keyframes rl-pop { 0% { transform: scale(.6); opacity: 0; } 70% { transform: scale(1.08); opacity: 1; } 100% { transform: scale(1); } }
        @keyframes rl-fade { from { opacity: 0; } to { opacity: 1; } }
        @keyframes rl-bounce { 0%,100% { transform: translateX(-50%) translateY(0); } 50% { transform: translateX(-50%) translateY(3px); } }
        .rl-btn:focus-visible { outline: 3px solid var(--gold-line); outline-offset: 2px; }
        @media (prefers-reduced-motion: reduce) {
          .rl-modal, .rl-overlay, .rl-pointer { animation: none !important; }
        }
      `}</style>

      <div style={{ position: 'relative', width: '100%', maxWidth: 300, margin: '0 auto' }}>
        <div
          className="rl-pointer"
          aria-hidden="true"
          style={{
            position: 'absolute', top: -6, left: '50%', zIndex: 2,
            width: 0, height: 0,
            borderLeft: '13px solid transparent', borderRight: '13px solid transparent',
            borderTop: '26px solid #fb7185',
            filter: 'drop-shadow(0 2px 2px rgba(0,0,0,.35))',
            transform: 'translateX(-50%)',
            animation: spinning ? 'rl-bounce .25s ease-in-out infinite' : 'none',
          }}
        />
        <div
          style={{
            borderRadius: '50%', padding: 6,
            background: 'var(--btn-grad)',
            boxShadow: '0 8px 24px rgba(255,196,107,0.25)',
          }}
        >
          <svg
            viewBox="0 0 300 300"
            role="img"
            aria-label="룰렛 휠"
            onTransitionEnd={onTransitionEnd}
            style={{
              display: 'block', width: '100%', height: 'auto', borderRadius: '50%',
              background: 'var(--surface)',
              transform: `rotate(${rotation}deg)`,
              transition: duration ? `transform ${duration}s cubic-bezier(.12,.6,.1,1)` : 'none',
              willChange: 'transform',
            }}
          >
            {prizes.map((p, i) => (
              <path key={p.id} d={segPath(i, SEG)} fill={p.color} stroke="#070b1e" strokeWidth="2" />
            ))}
            {prizes.map((p, i) => (
              <g key={`t${p.id}`} transform={`rotate(${i * SEG} ${CX} ${CY})`}>
                <text x={CX} y={50} textAnchor="middle" fontSize="24">{p.emoji}</text>
                <text
                  x={CX} y={76} textAnchor="middle" fontSize="11" fontWeight="800"
                  fill="#fff" stroke="rgba(26,18,6,.75)" strokeWidth="3" paintOrder="stroke"
                >
                  {SHORT[p.id] || p.label}
                </text>
              </g>
            ))}
            <circle cx={CX} cy={CY} r="22" fill="#ffe8a3" stroke="#f4a259" strokeWidth="4" />
            <text x={CX} y={CY + 7} textAnchor="middle" fontSize="20">🎟️</text>
          </svg>
        </div>
      </div>

      <button
        type="button"
        className="rl-btn"
        onClick={spin} ref={spinButton}
        disabled={disabled}
        style={{
          marginTop: 18, minHeight: 48, padding: '12px 28px', border: 'none', borderRadius: 14,
          fontSize: 17, fontWeight: 800, fontFamily: 'inherit', color: 'var(--on-gold)',
          background: disabled ? 'var(--text-muted)' : 'var(--btn-grad)',
          cursor: disabled ? 'not-allowed' : 'pointer',
          boxShadow: disabled ? 'none' : '0 4px 14px rgba(244,162,89,0.35)',
          wordBreak: 'keep-all',
        }}
      >
        {spinning ? '돌아가는 중...' : saving ? '저장 중...' : `🎰 룰렛 돌리기 (남은 ${remain}회)`}
      </button>

      {remain > 0 && tickets[0]?.label && !busy && (
        <p style={{ marginTop: 8, fontSize: 12, color: 'var(--text-muted)' }}>🎟️ {tickets[0].label}</p>
      )}
      {remain === 0 && !result && (
        <p style={{ marginTop: 10, fontSize: 13, color: 'var(--text-muted)', lineHeight: 1.6 }}>
          독서 1,500점마다, 한 달 연속 독서를 달성하면 룰렛 기회가 생겨요
        </p>
      )}

      {result && (
        <div
          className="rl-overlay"
          role="dialog"
          aria-modal="true"
          aria-label="룰렛 결과"
          ref={dialogRef} tabIndex={-1}
          onKeyDown={e=>{if(e.key==="Escape"&&!saving){e.preventDefault();close();} if(e.key==="Tab"){e.preventDefault();e.currentTarget.querySelector("button:not(:disabled)")?.focus();}}}
          style={{
            position: 'fixed', inset: 0, zIndex: 1000, background: 'rgba(7,11,30,.72)',
            display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 16,
            animation: 'rl-fade .2s ease-out',
          }}
        >
          <div
            className="rl-modal"
            style={{
              background: 'var(--surface)', borderRadius: 24, padding: '28px 24px', width: '100%', maxWidth: 340,
              textAlign: 'center', boxShadow: '0 20px 60px rgba(0,0,0,.3)',
              borderTop: `8px solid ${result.color}`,
              animation: 'rl-pop .45s cubic-bezier(.34,1.56,.64,1)',
              wordBreak: 'keep-all',
            }}
          >
            <div style={{ fontSize: 14, fontWeight: 700, color: 'var(--text-muted)' }}>{result.kind === 'none' ? '😢 아쉬워요!' : '🎉 축하해요!'}</div>
            <div style={{ fontSize: 68, lineHeight: 1.2, margin: '8px 0' }}>{result.emoji}</div>
            <div style={{ fontSize: 22, fontWeight: 800, color: 'var(--text)' }}>{result.label}</div>
            <p style={{ marginTop: 10, fontSize: 14, color: 'var(--text-muted)', lineHeight: 1.6 }}>
              {saving ? '지급 서버 확인 중입니다.' : error ? '지급 여부를 확인하지 못했습니다. 보상함을 다시 확인하세요.' : result.kind === 'none'
                ? '다음 기회에 다시 도전해요!'
                : result.kind === 'points'
                  ? `+${result.points}점이 총점에 더해졌어요!`
                  : '쿠폰함에 담겼어요!'}
            </p>
            {saving && <p style={{ marginTop: 8, fontSize: 12, color: 'var(--text-muted)' }}>저장하는 중...</p>}
            {error && (
              <p role="alert" style={{ marginTop: 10, fontSize: 13, color: 'var(--red)', background: 'var(--red-soft)', borderRadius: 10, padding: '8px 12px' }}>
                {error}
              </p>
            )}
            <button
              type="button"
              className="rl-btn"
              onClick={close}
              disabled={saving}
              style={{
                marginTop: 18, minHeight: 46, width: '100%', border: 'none', borderRadius: 12,
                fontSize: 16, fontWeight: 800, fontFamily: 'inherit', color: 'var(--on-gold)',
                background: saving ? 'var(--text-muted)' : 'var(--btn-grad)', cursor: saving ? 'not-allowed' : 'pointer',
              }}
            >
              확인
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
