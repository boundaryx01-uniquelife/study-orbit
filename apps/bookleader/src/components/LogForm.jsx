import { useState, useEffect, useRef } from 'react';
import {
  CATEGORIES, calculateReadingScore, COMPLETION_BONUS, categoryEmoji,
  MEMO_LINES, MEMO_LINE_SCORE, MEMO_FULL_BONUS, validMemoLines, calculateMemoScore, getMemoLines,
} from '../utils/scoring';

import { todayKST, nowTimeKST, formatTimeKorean } from '../utils/kst';

const today = todayKST;

const emptyForm = () => ({
  title:      '',
  category:   '문학',
  totalPages: '',
  startPage:  '',
  endPage:    '',
  completed:  false,
  readDate:   today(),
  memoLines:  Array(MEMO_LINES).fill(''),
});

export default function LogForm({ onSubmit, onCancel, loading, initialData, continuationData }) {
  const isEdit = Boolean(initialData);
  const [form, setForm]   = useState(emptyForm);
  const submitting = useRef(false);
  const [error, setError] = useState('');

  // 수정 모드: 기존 데이터 채우기
  useEffect(() => {
    if (initialData) {
      setForm({
        title:      initialData.title      ?? '',
        category:   initialData.category   ?? '문학',
        totalPages: initialData.totalPages ?? initialData.pages ?? '',
        startPage:  initialData.startPage  ?? 1,
        endPage:    initialData.endPage    ?? initialData.pages ?? '',
        completed:  initialData.completed  ?? false,
        readDate:   initialData.readDate   ?? today(),
        memoLines:  Array.from({ length: MEMO_LINES }, (_, i) => getMemoLines(initialData)[i] ?? ''),
      });
    } else {
      setForm({ ...emptyForm(), ...(continuationData ?? {}) });
    }
    setError('');
  }, [initialData, continuationData]);

  const set = (field, value) => { setForm(f => ({ ...f, [field]: value })); setError(''); };

  // 당일 읽은 페이지 계산
  const pageNumber = value => /^\d+$/.test(String(value).trim()) && Number.isSafeInteger(Number(value)) && Number(value) <= 100000 ? Number(value) : 0;
  const startPage = pageNumber(form.startPage);
  const endPage = pageNumber(form.endPage);
  const totalPages = pageNumber(form.totalPages);
  const pagesRead  = (startPage > 0 && endPage >= startPage) ? (endPage - startPage + 1) : 0;

  const previewScore = form.title && pagesRead > 0
    ? calculateReadingScore({ pagesRead, category: form.category, completed: form.completed, memoLines: form.memoLines })
    : null;
  const memoCount = validMemoLines(form.memoLines).length;
  const memoScore = calculateMemoScore(form.memoLines);

  async function handleSubmit(e) {
    e.preventDefault();
    if (loading || submitting.current) return;
    const date = form.readDate;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || date > today() ||
        !Number.isFinite(Date.parse(date)) || new Date(date).toISOString().slice(0,10) !== date) {
      setError('읽은 날짜를 오늘 또는 이전의 실제 날짜로 입력해 주세요.'); return;
    }
    if (!form.title.trim())          { setError('책 제목을 입력해 주세요.'); return; }
    if (!totalPages || totalPages < 1) { setError('전체 페이지 수를 입력해 주세요.'); return; }
    if (!startPage || startPage < 1)   { setError('시작 쪽을 입력해 주세요.'); return; }
    if (!endPage || endPage < startPage) { setError('끝 쪽은 시작 쪽보다 커야 합니다.'); return; }
    if (endPage > totalPages)          { setError(`끝 쪽(${endPage})이 전체 페이지(${totalPages})를 초과합니다.`); return; }

    const lines   = validMemoLines(form.memoLines);
    const score   = calculateReadingScore({ pagesRead, category: form.category, completed: form.completed, memoLines: lines });
    const logData = {
      title:      form.title.trim(),
      category:   form.category,
      totalPages,
      startPage,
      endPage,
      pagesRead,
      completed:  form.completed,
      readDate:   form.readDate,
      memoLines:  lines,
      // 새 기록은 저장 순간의 시각을 자동 기록, 수정 땐 기존 시각 유지
      readTime:   isEdit ? (initialData.readTime ?? null) : nowTimeKST(),
      memo:       lines.join(' / '),   // 목록 표시·구버전 호환용
      score,
    };

    submitting.current = true;
    setError('');
    try {
      const saved = await onSubmit(logData);
      if (saved !== true) setError('저장이 확인되지 않았어요. 입력 내용은 유지됩니다. 연결을 확인하고 다시 시도해 주세요.');
    } catch {
      setError('저장이 확인되지 않았어요. 입력 내용은 유지됩니다. 연결을 확인하고 다시 시도해 주세요.');
    } finally {
      submitting.current = false;
    }
  }

  return (
    <form onSubmit={handleSubmit}>
      {error && <div className="error-box" role="alert">{error}</div>}
      {continuationData && !isEdit && <p className="text-muted">이전 기록을 불러왔어요. 전체 페이지와 시작 쪽을 확인하고 이번에 읽은 끝 쪽을 입력하세요.</p>}

      <div className="form-grid">
        {/* 책 제목 */}
        <div className="form-group full">
          <label htmlFor="reading-title">📖 책 제목</label>
          <input id="reading-title" type="text" placeholder="읽은 책 제목" value={form.title} onChange={e => set('title', e.target.value)} />
        </div>

        {/* 장르 / 날짜 */}
        <div className="form-group">
          <label htmlFor="reading-category">📂 장르</label>
          <select id="reading-category" value={form.category} onChange={e => set('category', e.target.value)}>
            {CATEGORIES.map(c => <option key={c} value={c}>{categoryEmoji(c)} {c}</option>)}
          </select>
        </div>

        <div className="form-group">
          <label htmlFor="reading-date">📅 읽은 날짜</label>
          <input id="reading-date" type="date" required max={today()} value={form.readDate} onChange={e => set('readDate', e.target.value)} />
          <div style={{ marginTop: 4, fontSize: 11, color: 'var(--text-muted)' }}>
            🕒 {isEdit
              ? (initialData?.readTime ? `기록 시각 ${formatTimeKorean(initialData.readTime)}` : '기록 시각 없음 (이전 기록)')
              : '저장할 때 시각이 자동으로 기록돼요'}
          </div>
        </div>

        {/* 전체 페이지 */}
        <div className="form-group full">
          <label htmlFor="reading-total">📄 전체 페이지 수</label>
          <input
            id="reading-total" type="number" placeholder="책 전체 페이지 (예: 350)" min={1}
            value={form.totalPages} onChange={e => set('totalPages', e.target.value)}
          />
        </div>

        {/* 읽은 구간 */}
        <div className="form-group">
          <label htmlFor="reading-start">▶ 시작 쪽</label>
          <input
            id="reading-start" type="number" placeholder="예: 1" min={1}
            value={form.startPage} onChange={e => set('startPage', e.target.value)}
          />
        </div>

        <div className="form-group">
          <label htmlFor="reading-end">⏹ 끝 쪽</label>
          <input
            id="reading-end" type="number" placeholder="예: 80" min={1}
            value={form.endPage} onChange={e => set('endPage', e.target.value)}
          />
        </div>

        {/* 당일 읽은 페이지 표시 */}
        {pagesRead > 0 && (
          <div className="full" style={{ background: 'var(--gold-soft)', borderRadius: 10, padding: '10px 14px', fontSize: 14, color: 'var(--primary)', fontWeight: 600 }}>
            📌 당일 읽은 페이지: <strong>{pagesRead}쪽</strong>
            {totalPages > 0 && (
              <span style={{ color: 'var(--text-muted)', fontWeight: 400, marginLeft: 8 }}>
                (전체 {Math.round((endPage / totalPages) * 100)}% 진행)
              </span>
            )}
          </div>
        )}

        {/* 완독 체크 */}
        <div className="form-group full">
          <label
            className="checkbox-row"
            style={{
              borderColor: form.completed ? 'var(--green)' : 'var(--line)',
              background:  form.completed ? 'var(--green-soft)' : 'var(--glass-2)',
            }}
          >
            <input type="checkbox" checked={form.completed} onChange={e => set('completed', e.target.checked)} />
            <span>
              {form.completed ? '🎉 완독 완료!' : '📖 읽는 중'}
              {form.completed && (
                <span style={{ marginLeft: 8, fontSize: 12, color: 'var(--green)' }}>
                  +{COMPLETION_BONUS}점 보너스
                </span>
              )}
            </span>
          </label>
        </div>

        {/* 세 줄 쓰기 */}
        <div className="form-group full">
          <label>
            ✍️ 세 줄 쓰기 (선택)
            <span style={{ marginLeft: 8, fontSize: 12, fontWeight: 400, color: 'var(--violet)' }}>
              한 문장당 +{MEMO_LINE_SCORE}점 · 세 줄 완성 +{MEMO_FULL_BONUS}점
            </span>
          </label>
          {form.memoLines.map((line, i) => (
            <input
              key={i} type="text" value={line} maxLength={100} aria-label={`세 줄 쓰기 ${i + 1}번`}
              placeholder={['1. 오늘 읽은 내용은?', '2. 가장 기억에 남는 장면이나 생각은?', '3. 나라면 어떻게 했을까?'][i]}
              onChange={e => setForm(f => ({ ...f, memoLines: f.memoLines.map((l, j) => (j === i ? e.target.value : l)) }))}
              style={{ marginTop: i === 0 ? 0 : 6 }}
            />
          ))}
          <div style={{ marginTop: 6, fontSize: 12, color: memoCount === MEMO_LINES ? 'var(--green)' : 'var(--text-muted)' }}>
            {memoCount === MEMO_LINES
              ? `🎉 세 줄 완성! +${memoScore}점 (${MEMO_LINES}문장 ${MEMO_LINES * MEMO_LINE_SCORE} + 완성 ${MEMO_FULL_BONUS})`
              : `${memoCount}/${MEMO_LINES}문장 · +${memoScore}점`}
          </div>
        </div>
      </div>

      {/* 점수 미리보기 */}
      {previewScore !== null && (
        <div style={{ textAlign: 'center', marginBottom: 14, padding: '12px', background: 'var(--gold-soft)', borderRadius: 10 }}>
          <div style={{ fontSize: 12, color: 'var(--violet)', marginBottom: 4 }}>
            {pagesRead}쪽 × {CATEGORY_MULTIPLIERS_LABEL[form.category]}
            {form.completed ? ` + 완독 보너스 ${COMPLETION_BONUS}점` : ''}
            {memoScore > 0 ? ` + 세 줄 쓰기 ${memoScore}점` : ''}
          </div>
          <span style={{ fontSize: 13, color: 'var(--primary)' }}>예상 점수: </span>
          <span style={{ fontSize: 24, fontWeight: 800, color: 'var(--primary)' }}>+{previewScore}점</span>
        </div>
      )}

      <div style={{ display: 'flex', gap: 8 }}>
        {isEdit && (
          <button type="button" className="btn btn-secondary" onClick={onCancel} disabled={loading} style={{ flex: 1 }}>
            취소
          </button>
        )}
        <button className="btn btn-primary" type="submit" disabled={loading} style={{ flex: 2 }}>
          {loading ? '⏳ 저장 중...' : isEdit ? '✏️ 수정 완료' : '📝 기록 추가하기'}
        </button>
      </div>
    </form>
  );
}

// 점수 미리보기용 라벨
import { CATEGORY_MULTIPLIERS } from '../utils/scoring';
const CATEGORY_MULTIPLIERS_LABEL = Object.fromEntries(
  Object.entries(CATEGORY_MULTIPLIERS).map(([k, v]) => [k, `×${v}`])
);
