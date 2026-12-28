import { useState, useEffect, useCallback, useRef } from 'react';
import {
  getUserProfile, getReadingLogs, addReadingLog,
  updateReadingLog, deleteReadingLog, deleteAllReadingLogs, addSampleLogs,
  getRewardData, setRewardBaseline, setPrizeWeights, grantTicketsAndBonuses, recordSpin, updateCouponStatus,
} from '../data/orbitStore';
import { computeEligible, unclaimedReward, getWheelPrizes, SCORE_PER_TICKET } from '../utils/rewards';
import { todayKST, formatNowKST } from '../utils/kst';
import { calculateReadingScore, aggregateLogs, calculateStreakWindow, continuationDefaults } from '../utils/scoring';
import { calculateLeague, generateVirtualRivals } from '../utils/league';
import LeagueCard, { AllLeaguesList } from './LeagueCard';
import LogForm from './LogForm';
import LogList from './LogList';
import RivalBoard from './RivalBoard';
import BookDiscovery from './BookDiscovery';
import StreakCard from './StreakCard';
import Roulette from './Roulette';
import CouponBox from './CouponBox';
import PrizeSettings from './PrizeSettings';
import ScorePopup from './ScorePopup';
import OrbitHero from './OrbitHero';

const ADMIN_KEY = 'master';

const NAV_TABS = [
  { id: 'home',     label: '기록',  img: '/img/tabs/books.webp' },
  { id: 'discover', label: '탐색',  img: '/img/tabs/decks.webp' },
  { id: 'reward',   label: '보상',  img: '/img/tabs/tickets.webp' },
  { id: 'league',   label: '리그',  img: '/img/tabs/report.webp' },
];

export default function Dashboard({ userCode, onLogout }) {
  const [navTab, setNavTab] = useState(() => NAV_TABS.find(t => '#' + t.id === location.hash)?.id || 'home');
  const [profile, setProfile]         = useState(null);
  const [logs, setLogs]               = useState([]);
  const [loading, setLoading]         = useState(true);
  const [formLoading, setFormLoading] = useState(false);
  const [deletingId, setDeletingId]   = useState(null);
  const [error, setError]             = useState('');
  const [reward, setReward]           = useState({ spins: [], coupons: [], bonuses: [], baseline: null, weights: null });
  const [rewardReady, setRewardReady] = useState(false);
  const [spinBusy,setSpinBusy] = useState(false);
  const grantingRef = useRef(false);
  const [scorePopup, setScorePopup] = useState(null);
  const [clock, setClock] = useState(() => formatNowKST());
  useEffect(() => {
    const t = setInterval(() => setClock(formatNowKST()), 15000);
    return () => clearInterval(t);
  }, []);

  // 폼 상태
  const [showForm, setShowForm]     = useState(false);
  const [continuationData, setContinuationData] = useState(null);
  const [editingLog, setEditingLog] = useState(null); // null=새 기록, log=수정 모드
  const formRef = useRef(null);
  const pendingCreateRef = useRef(null);

  // 관리자 잠금
  const [adminUnlocked, setAdminUnlocked] = useState(false);
  const [showKeyInput, setShowKeyInput]   = useState(false);
  const [keyInput, setKeyInput]           = useState('');
  const [keyError, setKeyError]           = useState(false);

  function handleKeySubmit(e) {
    e.preventDefault();
    if (keyInput === ADMIN_KEY) {
      setAdminUnlocked(true); setShowKeyInput(false);
      setKeyInput(''); setKeyError(false);
    } else {
      setKeyError(true); setKeyInput('');
    }
  }

  const fetchAll = useCallback(async () => {
    setLoading(true); setError('');
    try {
      const [p, l, r] = await Promise.all([getUserProfile(userCode), getReadingLogs(userCode), getRewardData(userCode)]);
      setProfile(p); setLogs(l); setReward(r); setRewardReady(true);
    } catch (e) {
      setRewardReady(false);
      setError('데이터를 불러오지 못했습니다. 잠시 후 다시 시도해 주세요.');
    } finally {
      setLoading(false);
    }
  }, [userCode]);

  useEffect(() => { fetchAll(); }, [fetchAll]);

  const logStats   = aggregateLogs(logs);
  const bonusTotal = reward.bonuses.reduce((sum, b) => sum + (b.points || 0), 0);
  const stats      = { ...logStats, logScore: logStats.totalScore, totalScore: logStats.totalScore + bonusTotal };
  const leagueInfo = calculateLeague(stats.completedCount);
  const rivals     = generateVirtualRivals(stats.totalScore, profile?.nickname, stats.streak);

  // 옛 규칙(score_N) 티켓은 무시 — 캐시된 구버전 화면이 다시 만들어도 룰렛 횟수에 안 잡힘
  const unspentTickets = reward.spins.filter(t => !t.result && !t.id.startsWith('score_')).sort((a, b) => a.id.localeCompare(b.id, undefined, { numeric: true }));
  const pendingCoupons = reward.coupons.filter(c => c.status === 'requested').length;

  // 티켓·보너스 자동 지급 (고정 ID라 이미 받은 건 건너뜀)
  useEffect(() => {
    if (!rewardReady || grantingRef.current) return;
    if (reward.baseline == null) {   // 처음 한 번: 현재 점수를 기준선으로 저장 (과거 점수 소급 지급 방지)
      grantingRef.current = true;
      setRewardBaseline(userCode, logStats.totalScore)
        .then(() => getRewardData(userCode)).then(setReward)
        .catch(() => setError('보상 초기화에 실패했습니다.'))
        .finally(() => { grantingRef.current = false; });
      return;
    }
    const streakWindow = calculateStreakWindow(logs);
    const { tickets, bonuses, invalid } = computeEligible(logStats.totalScore, reward.baseline, streakWindow.days, streakWindow.end);
    if(invalid){setError('보상 점수 또는 기준선 확인이 필요합니다. 보상을 추가 지급하지 않았습니다.');return;}
    const haveSpin  = new Set(reward.spins.map(t => t.id));
    const haveBonus = new Set(reward.bonuses.map(b => b.id));
    const newTickets = tickets.filter(t => unclaimedReward(t, haveSpin));
    const newBonuses = bonuses.filter(b => unclaimedReward(b, haveBonus));
    if (newTickets.length === 0 && newBonuses.length === 0) return;
    grantingRef.current = true;
    grantTicketsAndBonuses(userCode, newTickets, newBonuses)
      .then(() => getRewardData(userCode)).then(setReward)
      .catch(() => setError('보상 지급에 실패했습니다.'))
      .finally(() => { grantingRef.current = false; });
  }, [rewardReady, logStats.totalScore, logStats.streak, logs, reward, userCode]);

  async function handleSpinResult(spin, prize) {
    let originalError;
    try { await recordSpin(userCode, spin, prize); } catch (e) { originalError = e; }
    const confirmed = await getRewardData(userCode);
    setReward(confirmed);
    if (!confirmed.spins.some(s => s.id === spin.id && s.result?.prizeId === prize.id)) throw originalError || Error('룰렛 지급 결과를 확인하지 못했어요.');
  }

  async function handleSaveWeights(weights) {
    await setPrizeWeights(userCode, weights);
    setReward(await getRewardData(userCode));
  }

  async function handleCouponStatus(couponId, status) {
    try {
      await updateCouponStatus(userCode, couponId, status);
      setReward(await getRewardData(userCode));
    } catch (e) {
      setError('쿠폰 상태 변경에 실패했습니다.');
    }
  }

  // ── 폼 열기 ──────────────────────────────────────────
  function openNewForm() {
    if (formLoading) return;
    setError('');
    pendingCreateRef.current = null;
    setContinuationData(null);
    setEditingLog(null);
    setShowForm(true);
    setTimeout(() => formRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 100);
  }

  function openContinueForm(title) {
    if (formLoading) return;
    const next = continuationDefaults(logs, title);
    if (!next) return;
    setError('');
    pendingCreateRef.current = null;
    setEditingLog(null);
    setContinuationData(next);
    setShowForm(true);
    setTimeout(() => formRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 100);
  }

  function openEditForm(log) {
    if (formLoading) return;
    setError('');
    setContinuationData(null);
    setEditingLog(log);
    setShowForm(true);
    setTimeout(() => formRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 100);
  }

  function closeForm() {
    pendingCreateRef.current = null;
    setShowForm(false);
    setEditingLog(null);
    setContinuationData(null);
  }

  // ── 핸들러 ───────────────────────────────────────────
  async function handleAddLog(logData) {
    setFormLoading(true);
    setError('');
    try {
      pendingCreateRef.current ??= crypto.randomUUID();
      const id = await addReadingLog(userCode, logData, pendingCreateRef.current);
      // 이번 기록으로 새로 열리는 룰렛 기회 수 (점수 기준)
      const before = logs.reduce((sum, l) => sum + (l.score || 0), 0);
      const base   = reward.baseline ?? before;
      const newTickets = Math.floor((before + (logData.score || 0) - base) / SCORE_PER_TICKET)
                       - Math.floor((before - base) / SCORE_PER_TICKET);
      setLogs(prev => [{ id, ...logData }, ...prev.filter(l => l.id !== id)]);
      setScorePopup({
        title: logData.title, category: logData.category, pagesRead: logData.pagesRead,
        completed: logData.completed, memoCount: (logData.memoLines ?? []).length,
        score: logData.score, newTickets,
      });
      closeForm();
      return true;
    } catch (e) {
      return false;
    } finally {
      setFormLoading(false);
    }
  }

  async function handleUpdateLog(logData) {
    if (!editingLog) return false;
    setFormLoading(true);
    setError('');
    try {
      await updateReadingLog(userCode, editingLog.id, logData);
      setLogs(prev => prev.map(l => l.id === editingLog.id ? { ...l, ...logData } : l));
      closeForm();
      return true;
    } catch (e) {
      return false;
    } finally {
      setFormLoading(false);
    }
  }

  async function handleDelete(logId) {
    if (!confirm('이 기록을 삭제할까요?')) return;
    setDeletingId(logId);
    try {
      await deleteReadingLog(userCode, logId);
      setLogs(prev => prev.filter(l => l.id !== logId));
      if (editingLog?.id === logId) closeForm();
    } catch (e) {
      setError('삭제에 실패했습니다.');
    } finally {
      setDeletingId(null);
    }
  }

  async function handleDeleteAll() {
    if (!confirm('모든 독서 기록을 삭제할까요? 이 작업은 되돌릴 수 없습니다.')) return;
    setLoading(true);
    try {
      await deleteAllReadingLogs(userCode);
      setLogs([]); closeForm();
    } catch (e) {
      setError('전체 삭제에 실패했습니다.');
    } finally {
      setLoading(false);
    }
  }

  async function handleAddSample() {
    if (!confirm('샘플 독서 기록 7개를 추가할까요?')) return;
    setLoading(true);
    try {
      await addSampleLogs(userCode, calculateReadingScore);
      await fetchAll();
    } catch (e) {
      setError('샘플 추가에 실패했습니다.');
    } finally {
      setLoading(false);
    }
  }

  if (loading) return (
    <div style={{ minHeight: '100vh', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 48 }}>📚</div>
  );

  const nickname = profile?.nickname ?? userCode;

  // LogList와 동일한 중복 제거 로직으로 실제 표시 권수 계산
  const completedTitlesSet = new Set(logs.filter(l => l.completed).map(l => l.title));
  const readingBookCount   = new Set(
    logs.filter(l => !l.completed && !completedTitlesSet.has(l.title)).map(l => l.title)
  ).size;

  // 독서 리그 시작일 및 경과일
  const startDate    = profile?.createdAt?.toDate?.();
  const daysElapsed  = startDate
    ? Math.floor((Date.now() - startDate.getTime()) / 86400000)
    : null;
  const startDateStr = startDate
    ? `${startDate.getFullYear()}.${String(startDate.getMonth() + 1).padStart(2, '0')}.${String(startDate.getDate()).padStart(2, '0')}`
    : null;

  if (!profile && error) return <div className="dash-wrap"><OrbitHero/><div className="section"><div className="card"><p role="alert">{error}</p><button className="btn btn-secondary" onClick={fetchAll}>다시 시도</button></div></div></div>;
  return (
    <div className="dash-wrap">
      {scorePopup && <ScorePopup info={scorePopup} onClose={() => setScorePopup(null)} />}

      {/* ── 머리글 (Voca Battle과 같은 틀) ── */}
      <OrbitHero />

      <div className="section">
        {/* ── 요약 카드 ── */}
        <div className="card summary-card">
          <div className="summary-top">
            <div>
              <div className="summary-nick">
                {nickname}
                {stats.streak > 0 && <span className="streak-badge" style={{ marginLeft: 8 }}>🔥 {stats.streak}일 연속</span>}
              </div>
              <div className="summary-sub">🕒 {clock}</div>
            </div>
            <button className="btn-icon" onClick={fetchAll} disabled={showForm || formLoading || spinBusy} title="새로고침" aria-label="새로고침">🔄</button>
          </div>
          <div className="stat-grid">
            <div className="stat-chip"><div className="stat-chip-val">{stats.completedCount}</div><div className="stat-chip-lbl">완독 제목 수</div></div>
            <div className="stat-chip"><div className="stat-chip-val">{stats.totalScore.toLocaleString()}</div><div className="stat-chip-lbl">총 점수</div></div>
            <div className="stat-chip"><div className="stat-chip-val">{stats.totalPages.toLocaleString()}</div><div className="stat-chip-lbl">읽은 쪽수</div></div>
            <div className="stat-chip"><div className="stat-chip-val">{stats.totalLogs}</div><div className="stat-chip-lbl">세션 수</div></div>
          </div>
          {daysElapsed !== null && (
            <div className="summary-days">
              <span>📅 {startDateStr} 시작</span>
              <span className="summary-dplus">D+{daysElapsed}</span>
            </div>
          )}
        </div>

        {error && <div className="error-box" role="alert">{error}</div>}

        {/* ── 기록 탭 ── */}
        {navTab === 'home' && (
          <>
            <LeagueCard leagueInfo={leagueInfo} totalCompleted={stats.completedCount} />

            <StreakCard logs={logs} streak={stats.streak} />

            <div className="card" ref={formRef}>
              <div className="card-title">
                {editingLog ? '✏️ 기록 수정' : continuationData ? '📖 이어 읽기 기록' : '📝 독서 기록 추가'}
                {showForm && (
                  <button className="btn btn-secondary btn-sm" style={{ marginLeft: 'auto' }} onClick={closeForm} disabled={formLoading}>
                    접기 ▲
                  </button>
                )}
              </div>
              {showForm ? (
                <LogForm
                  onSubmit={editingLog ? handleUpdateLog : handleAddLog}
                  onCancel={closeForm}
                  loading={formLoading}
                  initialData={editingLog}
                  continuationData={continuationData}
                />
              ) : (
                <button className="btn btn-primary" onClick={openNewForm}>
                  ➕ 새 독서 기록 추가
                </button>
              )}
            </div>

            <div className="card">
              <div className="card-title" style={{ flexWrap: 'wrap', rowGap: 4 }}>
                <span style={{ whiteSpace: 'nowrap' }}>📖 독서 기록</span>
                <span style={{ fontSize: 12, fontWeight: 400, color: 'var(--text-muted)' }}>
                  완독 {stats.completedCount}권 · 읽는 중 {readingBookCount}권
                  <span style={{ color: 'var(--text-muted)' }}> · 총 {stats.totalLogs}회 세션</span>
                </span>
              </div>
              <LogList
                logs={logs}
                onEdit={openEditForm}
                onContinue={openContinueForm}
                continuingDisabled={formLoading}
                onDelete={handleDelete}
                deletingId={deletingId}
              />
            </div>

            {Object.keys(stats.byCategory).length > 0 && (
              <div className="card">
                <div className="card-title">📊 장르별 독서 기록 횟수</div>
                <p className="text-muted">한 권을 여러 번 읽은 기록도 각각 집계됩니다. 완독은 제목 기준 중복 제외 {stats.completedCount}권입니다.</p>
                {Object.entries(stats.byCategory).sort((a, b) => b[1] - a[1]).map(([cat, cnt]) => (
                  <div key={cat} style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 8 }}>
                    <span style={{ minWidth: 80, fontSize: 14 }}>{cat}</span>
                    <div style={{ flex: 1, height: 10, background: 'var(--glass-2)', borderRadius: 99, overflow: 'hidden' }}>
                      <div style={{ height: '100%', borderRadius: 99, background: 'var(--btn-grad)', width: `${Math.min(100, (cnt / stats.totalLogs) * 100)}%` }} />
                    </div>
                    <span style={{ fontSize: 13, fontWeight: 700, minWidth: 28 }}>{cnt}회</span>
                  </div>
                ))}
              </div>
            )}

            {/* 관리자 잠금 */}
            <div style={{ textAlign: 'center', marginTop: 8, marginBottom: 4 }}>
              {!adminUnlocked ? (
                <button
                  onClick={() => { setShowKeyInput(v => !v); setKeyError(false); setKeyInput(''); }}
                  style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'var(--violet)', fontSize: 13, opacity: 0.5, display: 'inline-flex', alignItems: 'center', gap: 4, padding: '6px 10px', borderRadius: 8, transition: 'opacity 0.2s' }}
                  onMouseEnter={e => e.currentTarget.style.opacity = 1}
                  onMouseLeave={e => e.currentTarget.style.opacity = 0.5}
                >🔒 관리자</button>
              ) : (
                <button
                  onClick={() => { setAdminUnlocked(false); setShowKeyInput(false); }}
                  style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'var(--primary)', fontSize: 13, display: 'inline-flex', alignItems: 'center', gap: 4, padding: '6px 10px', borderRadius: 8 }}
                >🔓 관리자 잠금</button>
              )}
            </div>
            {showKeyInput && !adminUnlocked && (
              <div className="card" style={{ padding: '16px 20px' }}>
                <form onSubmit={handleKeySubmit} style={{ display: 'flex', gap: 8 }}>
                  <input type="password" placeholder="관리 키 입력" value={keyInput}
                    onChange={e => { setKeyInput(e.target.value); setKeyError(false); }}
                    autoFocus style={{ flex: 1, borderColor: keyError ? 'var(--red)' : undefined }} />
                  <button className="btn btn-primary" type="submit" style={{ width: 'auto', padding: '11px 18px' }}>확인</button>
                </form>
                {keyError && <p style={{ color: 'var(--red)', fontSize: 13, marginTop: 8 }}>🚫 관리 키가 틀렸습니다.</p>}
              </div>
            )}
            {adminUnlocked && rewardReady && (
              <div className="card" style={{ border: '2px solid var(--primary)' }}>
                <div className="card-title">🔓 관리자 패널</div>
                <div className="action-grid">
                  <button className="btn btn-secondary btn-sm" onClick={fetchAll}>🔄 새로고침</button>
                  <button className="btn btn-secondary btn-sm" onClick={handleAddSample}>🎲 샘플 데이터</button>
                  <button className="btn btn-danger btn-sm" onClick={handleDeleteAll}>🗑️ 전체 삭제</button>
                </div>
                <p className="text-muted mt-12">
                  쿠폰 승인 대기 <strong>{pendingCoupons}</strong>건 {pendingCoupons > 0 && '→ 🎁 보상 탭에서 처리'}
                </p>
              </div>
            )}
          </>
        )}

        {/* ── 탐색 탭 ── */}
        {navTab === 'discover' && (
          <div className="card">
            <div className="card-title">📚 책 탐색</div>
            <BookDiscovery logs={logs} />
          </div>
        )}

        {/* ── 보상 탭 ── */}
        {navTab === 'reward' && (
          <>
            <div className="card">
              <div className="card-title">🎰 이벤트 룰렛</div>
              {!rewardReady && <p role="status">보상 데이터를 다시 확인해 주세요. 마지막 상태를 기준으로 지급하지 않습니다.</p>}
              <Roulette tickets={rewardReady ? unspentTickets : []} onResult={handleSpinResult} onBusyChange={setSpinBusy} prizes={getWheelPrizes(reward.weights)} />
            </div>
            <div className="card">
              <div className="card-title">🎟️ 쿠폰함</div>
              {rewardReady ? <CouponBox
                coupons={reward.coupons}
                isAdmin={adminUnlocked}
                verifyKey={k => k === ADMIN_KEY}
                onRequest={id => handleCouponStatus(id, 'requested')}
                onApprove={id => handleCouponStatus(id, 'approved')}
                onStamp={id => handleCouponStatus(id, 'used')}
              /> : <p>보상 데이터를 확인한 후 쿠폰을 사용할 수 있어요.</p>}
              <p><a className="btn-link" href="/hub-preview/#reward">ORBIT 통합 보상함</a></p>
            </div>
            {adminUnlocked && rewardReady && (
              <div className="card" style={{ border: '2px solid var(--primary)' }}>
                <div className="card-title">⚙️ 룰렛 비율 설정 (관리자)</div>
                <PrizeSettings weights={reward.weights} onSave={handleSaveWeights} />
              </div>
            )}

            {reward.bonuses.length > 0 && (
              <div className="card">
                <div className="card-title">✨ 보너스 점수 내역 <span style={{ fontSize: 12, fontWeight: 400, color: 'var(--text-muted)', marginLeft: 8 }}>합계 +{bonusTotal.toLocaleString()}점</span></div>
                {[...reward.bonuses].sort((a, b) => (b.createdAt?.seconds ?? 0) - (a.createdAt?.seconds ?? 0)).map(b => (
                  <div key={b.id} style={{ display: 'flex', justifyContent: 'space-between', padding: '8px 0', borderTop: '1px solid var(--line)', fontSize: 13 }}>
                    <span style={{ color: 'var(--text)' }}>{b.label}</span>
                    <span style={{ fontWeight: 700, color: 'var(--green)' }}>+{b.points}점</span>
                  </div>
                ))}
              </div>
            )}
          </>
        )}

        {/* ── 리그 탭 ── */}
        {navTab === 'league' && (
          <>
            <div className="card">
              <div className="card-title">🏆 가상 라이벌 · 누적 점수</div>
              <p className="text-muted">실제 이용자 순위가 아닙니다. 내 누적 점수를 기준으로 모의 라이벌 점수가 매일 바뀝니다.</p>
              <RivalBoard rivals={rivals} />
            </div>
            <div className="card">
              <div className="card-title">🗺️ 전체 리그 지도</div>
              <AllLeaguesList completedCount={stats.completedCount} />
            </div>
          </>
        )}
      </div>

      {/* ── 하단 탭 내비게이션 ── */}
      <nav className="tabbar" aria-label="북리더 메뉴">
        {NAV_TABS.map(tab => (
          <button
            key={tab.id}
            type="button"
            className={navTab === tab.id ? 'active' : ''}
            aria-current={navTab === tab.id ? 'page' : undefined}
            disabled={spinBusy && navTab !== tab.id}
            onClick={() => { if (formLoading || spinBusy) return; if (showForm && tab.id !== navTab && !window.confirm("작성 중인 독서 기록을 닫을까요?")) return; if (showForm && tab.id !== navTab) { setShowForm(false); setEditingLog(null); setContinuationData(null); pendingCreateRef.current=null; } setNavTab(tab.id); history.replaceState(null, "", "#" + tab.id); }}
          >
            <img src={tab.img} alt="" width="36" height="36" />
            <span>{tab.label}</span>
          </button>
        ))}
      </nav>
    </div>
  );
}
