import { useState, useEffect, useCallback, useRef } from 'react';
import {
  getUserProfile, getReadingLogs, addReadingLog,
  updateReadingLog, deleteReadingLog, deleteAllReadingLogs, addSampleLogs,
  getRewardData, setRewardBaseline, setPrizeWeights, grantTicketsAndBonuses, recordSpin, updateCouponStatus,
} from '../data/orbitStore';
import { computeEligible, getWheelPrizes, SCORE_PER_TICKET } from '../utils/rewards';
import { todayKST, formatNowKST } from '../utils/kst';
import { calculateReadingScore, aggregateLogs } from '../utils/scoring';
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

const ADMIN_KEY = 'master';

const NAV_TABS = [
  { id: 'home',     label: '기록',  icon: '📖' },
  { id: 'discover', label: '탐색',  icon: '🔍' },
  { id: 'reward',   label: '보상',  icon: '🎁' },
  { id: 'league',   label: '리그',  icon: '🏆' },
];

export default function Dashboard({ userCode, onLogout }) {
  const [navTab, setNavTab] = useState('home');
  const [profile, setProfile]         = useState(null);
  const [logs, setLogs]               = useState([]);
  const [loading, setLoading]         = useState(true);
  const [formLoading, setFormLoading] = useState(false);
  const [deletingId, setDeletingId]   = useState(null);
  const [error, setError]             = useState('');
  const [reward, setReward]           = useState({ spins: [], coupons: [], bonuses: [], baseline: null, weights: null });
  const [rewardReady, setRewardReady] = useState(false);
  const grantingRef = useRef(false);
  const [scorePopup, setScorePopup] = useState(null);
  const [clock, setClock] = useState(() => formatNowKST());
  useEffect(() => {
    const t = setInterval(() => setClock(formatNowKST()), 15000);
    return () => clearInterval(t);
  }, []);

  // 폼 상태
  const [showForm, setShowForm]     = useState(false);
  const [editingLog, setEditingLog] = useState(null); // null=새 기록, log=수정 모드
  const formRef = useRef(null);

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
    const { tickets, bonuses } = computeEligible(logStats.totalScore, reward.baseline, logStats.streak, todayKST());
    const haveSpin  = new Set(reward.spins.map(t => t.id));
    const haveBonus = new Set(reward.bonuses.map(b => b.id));
    const newTickets = tickets.filter(t => !haveSpin.has(t.id));
    const newBonuses = bonuses.filter(b => !haveBonus.has(b.id));
    if (newTickets.length === 0 && newBonuses.length === 0) return;
    grantingRef.current = true;
    grantTicketsAndBonuses(userCode, newTickets, newBonuses)
      .then(() => getRewardData(userCode)).then(setReward)
      .catch(() => setError('보상 지급에 실패했습니다.'))
      .finally(() => { grantingRef.current = false; });
  }, [rewardReady, logStats.totalScore, logStats.streak, reward, userCode]);

  async function handleSpinResult(spin, prize) {
    await recordSpin(userCode, spin, prize);
    setReward(await getRewardData(userCode));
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
    setEditingLog(null);
    setShowForm(true);
    setTimeout(() => formRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 100);
  }

  function openEditForm(log) {
    setEditingLog(log);
    setShowForm(true);
    setTimeout(() => formRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 100);
  }

  function closeForm() {
    setShowForm(false);
    setEditingLog(null);
  }

  // ── 핸들러 ───────────────────────────────────────────
  async function handleAddLog(logData) {
    setFormLoading(true);
    try {
      const id = await addReadingLog(userCode, logData);
      // 이번 기록으로 새로 열리는 룰렛 기회 수 (점수 기준)
      const before = logs.reduce((sum, l) => sum + (l.score || 0), 0);
      const base   = reward.baseline ?? before;
      const newTickets = Math.floor((before + (logData.score || 0) - base) / SCORE_PER_TICKET)
                       - Math.floor((before - base) / SCORE_PER_TICKET);
      setLogs(prev => [{ id, ...logData }, ...prev]);
      setScorePopup({
        title: logData.title, category: logData.category, pagesRead: logData.pagesRead,
        completed: logData.completed, memoCount: (logData.memoLines ?? []).length,
        score: logData.score, newTickets,
      });
      closeForm();
    } catch (e) {
      setError('기록 추가에 실패했습니다.');
    } finally {
      setFormLoading(false);
    }
  }

  async function handleUpdateLog(logData) {
    if (!editingLog) return;
    setFormLoading(true);
    try {
      await updateReadingLog(userCode, editingLog.id, logData);
      setLogs(prev => prev.map(l => l.id === editingLog.id ? { ...l, ...logData } : l));
      closeForm();
    } catch (e) {
      setError('수정에 실패했습니다.');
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

  return (
    <div className="dash-wrap" style={{ paddingBottom: 72 }}>
      {scorePopup && <ScorePopup info={scorePopup} onClose={() => setScorePopup(null)} />}

      {/* ── 헤더 ── */}
      <div className="dash-header">
        <div className="dash-header-top">
          <div>
            <div className="dash-header-title">📚 북리더 리그</div>
            <div style={{ fontSize: 13, opacity: 0.85, marginTop: 2 }}>
              {nickname}
              {stats.streak > 0 && <span className="streak-badge" style={{ marginLeft: 8 }}>🔥 {stats.streak}일 연속</span>}
            </div>
            <div style={{ fontSize: 12, opacity: 0.8, marginTop: 2 }}>🕒 {clock}</div>
          </div>
          <div className="dash-header-actions">
            <button className="btn-icon" onClick={fetchAll}>🔄</button>
            <button className="btn-icon" onClick={onLogout} title="학습 기록으로" aria-label="STUDY ORBIT 학습 기록으로">🪐</button>
          </div>
        </div>
        <div className="stat-grid">
          <div className="stat-chip"><div className="stat-chip-val">{stats.completedCount}</div><div className="stat-chip-lbl">완독 권수</div></div>
          <div className="stat-chip"><div className="stat-chip-val">{stats.totalScore.toLocaleString()}</div><div className="stat-chip-lbl">총 점수</div></div>
          <div className="stat-chip"><div className="stat-chip-val">{stats.totalPages.toLocaleString()}</div><div className="stat-chip-lbl">읽은 쪽수</div></div>
          <div className="stat-chip"><div className="stat-chip-val">{stats.totalLogs}</div><div className="stat-chip-lbl">세션 수</div></div>
        </div>
        {daysElapsed !== null && (
          <div style={{
            display: 'flex', alignItems: 'center', justifyContent: 'center',
            gap: 10, marginTop: 10, paddingTop: 10,
            borderTop: '1px solid rgba(255,255,255,0.15)',
            fontSize: 13, opacity: 0.9,
          }}>
            <span>📅 {startDateStr} 시작</span>
            <span style={{
              background: 'rgba(255,255,255,0.2)', borderRadius: 99,
              padding: '2px 10px', fontWeight: 800, letterSpacing: 0.5,
            }}>D+{daysElapsed}</span>
          </div>
        )}
      </div>

      <div className="section">
        {error && <div className="error-box">{error}</div>}

        {/* ── 기록 탭 ── */}
        {navTab === 'home' && (
          <>
            <LeagueCard leagueInfo={leagueInfo} totalCompleted={stats.completedCount} />

            <StreakCard logs={logs} streak={stats.streak} />

            <div className="card" ref={formRef}>
              <div className="card-title">
                {editingLog ? '✏️ 기록 수정' : '📝 독서 기록 추가'}
                {showForm && (
                  <button className="btn btn-secondary btn-sm" style={{ marginLeft: 'auto' }} onClick={closeForm}>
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
                />
              ) : (
                <button className="btn btn-primary" onClick={openNewForm}>
                  ➕ 새 독서 기록 추가
                </button>
              )}
            </div>

            <div className="card">
              <div className="card-title">
                📖 독서 기록
                <span style={{ fontSize: 12, fontWeight: 400, color: 'var(--text-muted)', marginLeft: 8 }}>
                  완독 {stats.completedCount}권 · 읽는 중 {readingBookCount}권
                  <span style={{ color: 'var(--text-muted)' }}> · 총 {stats.totalLogs}회 세션</span>
                </span>
              </div>
              <LogList
                logs={logs}
                onEdit={openEditForm}
                onDelete={handleDelete}
                deletingId={deletingId}
              />
            </div>

            {Object.keys(stats.byCategory).length > 0 && (
              <div className="card">
                <div className="card-title">📊 장르별 독서 현황</div>
                {Object.entries(stats.byCategory).sort((a, b) => b[1] - a[1]).map(([cat, cnt]) => (
                  <div key={cat} style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 8 }}>
                    <span style={{ minWidth: 80, fontSize: 14 }}>{cat}</span>
                    <div style={{ flex: 1, height: 10, background: 'var(--glass-2)', borderRadius: 99, overflow: 'hidden' }}>
                      <div style={{ height: '100%', borderRadius: 99, background: 'var(--btn-grad)', width: `${Math.min(100, (cnt / stats.totalLogs) * 100)}%` }} />
                    </div>
                    <span style={{ fontSize: 13, fontWeight: 700, minWidth: 28 }}>{cnt}권</span>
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
            {adminUnlocked && (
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
              <Roulette tickets={unspentTickets} onResult={handleSpinResult} prizes={getWheelPrizes(reward.weights)} />
            </div>
            <div className="card">
              <div className="card-title">🎟️ 쿠폰함</div>
              <CouponBox
                coupons={reward.coupons}
                isAdmin={adminUnlocked}
                verifyKey={k => k === ADMIN_KEY}
                onRequest={id => handleCouponStatus(id, 'requested')}
                onApprove={id => handleCouponStatus(id, 'approved')}
                onStamp={id => handleCouponStatus(id, 'used')}
              />
            </div>
            {adminUnlocked && (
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
              <div className="card-title">🏆 이번 주 리그 순위</div>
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
      <nav style={{
        position: 'fixed', bottom: 0, left: 0, right: 0,
        background: 'var(--surface)', borderTop: '1px solid var(--line)',
        display: 'flex', zIndex: 100,
        paddingBottom: 'env(safe-area-inset-bottom)',
        boxShadow: '0 -2px 12px rgba(0,0,0,0.35)',
      }}>
        {NAV_TABS.map(tab => (
          <button
            key={tab.id}
            onClick={() => setNavTab(tab.id)}
            style={{
              flex: 1, border: 'none', background: 'none', cursor: 'pointer',
              padding: '10px 0 8px',
              display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 3,
              color: navTab === tab.id ? 'var(--primary)' : 'var(--text-muted)',
              transition: 'color 0.15s',
            }}
          >
            <span style={{ fontSize: 20 }}>{tab.icon}</span>
            <span style={{ fontSize: 11, fontWeight: navTab === tab.id ? 700 : 400 }}>{tab.label}</span>
            {navTab === tab.id && (
              <span style={{ position: 'absolute', bottom: 0, width: 32, height: 2, background: 'var(--btn-grad)', borderRadius: 2 }} />
            )}
          </button>
        ))}
      </nav>
    </div>
  );
}
