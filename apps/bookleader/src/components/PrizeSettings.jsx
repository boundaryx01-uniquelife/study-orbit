import { useState } from 'react';
import { PRIZES } from '../utils/rewards';

// 관리자용: 룰렛 상품별 비율(가중치) 조절. 0 = 룰렛에서 제외.
export default function PrizeSettings({ weights, onSave }) {
  const initial = () => Object.fromEntries(PRIZES.map(p => [p.id, weights?.[p.id] ?? p.weight]));
  const [values, setValues] = useState(initial);
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState('');

  const num = (id) => Math.max(0, Math.floor(Number(values[id]) || 0));
  const total = PRIZES.reduce((s, p) => s + num(p.id), 0);

  async function save() {
    if (total <= 0) { setMsg('비율이 모두 0일 수 없어요. 최소 한 개는 1 이상으로 해주세요.'); return; }
    setSaving(true); setMsg('');
    try {
      await onSave(Object.fromEntries(PRIZES.map(p => [p.id, num(p.id)])));
      setMsg('저장했어요 ✅');
    } catch {
      setMsg('저장에 실패했어요. 잠시 후 다시 시도해 주세요.');
    } finally {
      setSaving(false);
    }
  }

  function reset() {
    setValues(Object.fromEntries(PRIZES.map(p => [p.id, p.weight])));
    setMsg('기본값으로 되돌렸어요. 저장을 눌러야 적용돼요.');
  }

  return (
    <div style={{ wordBreak: 'keep-all' }}>
      <p className="text-muted" style={{ marginBottom: 10, lineHeight: 1.5 }}>
        숫자가 클수록 잘 나와요. <strong>0이면 룰렛에서 빠져요.</strong> 오른쪽 %는 현재 입력 기준 확률이에요.
      </p>
      {PRIZES.map(p => {
        const pct = total > 0 ? (num(p.id) / total) * 100 : 0;
        return (
          <div key={p.id} style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '6px 0', borderTop: '1px solid var(--line)' }}>
            <span style={{ fontSize: 20, width: 28, textAlign: 'center' }}>{p.emoji}</span>
            <span style={{ flex: 1, fontSize: 14, color: num(p.id) === 0 ? 'var(--text-muted)' : 'var(--text)', fontWeight: 600 }}>{p.label}</span>
            <input
              type="number" min={0} step={1} inputMode="numeric"
              value={values[p.id]}
              onChange={e => { setValues(v => ({ ...v, [p.id]: e.target.value })); setMsg(''); }}
              aria-label={`${p.label} 비율`}
              style={{ width: 64, textAlign: 'center', padding: '8px 4px' }}
            />
            <span style={{ width: 52, textAlign: 'right', fontSize: 13, fontWeight: 700, color: 'var(--primary)' }}>{pct.toFixed(1)}%</span>
          </div>
        );
      })}
      <div style={{ display: 'flex', gap: 8, marginTop: 12 }}>
        <button className="btn btn-secondary btn-sm" onClick={reset} disabled={saving} style={{ flex: 1 }}>기본값</button>
        <button className="btn btn-primary btn-sm" onClick={save} disabled={saving} style={{ flex: 2 }}>
          {saving ? '저장 중...' : '비율 저장'}
        </button>
      </div>
      {msg && <p style={{ marginTop: 8, fontSize: 13, color: msg.includes('실패') || msg.includes('없') ? 'var(--red)' : 'var(--green)' }}>{msg}</p>}
    </div>
  );
}
