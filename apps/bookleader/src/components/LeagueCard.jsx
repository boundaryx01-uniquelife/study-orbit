import { textOn } from '../utils/contrast';
import { LEAGUES } from '../utils/league';

export default function LeagueCard({ leagueInfo, totalCompleted }) {
  const { current, next, progress, booksToNext, hiddenUnlocked, allDone } = leagueInfo;

  const overallPct = Math.min(100, Math.round((totalCompleted / 210) * 100));

  return (
    <div className="league-card" style={{ borderColor: current.color, background: 'var(--card)' }}>
      {/* 현재 리그 배지 */}
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8 }}>
        <div className="league-badge" style={{ background: current.color + '22', color: 'var(--text)' }}>
          <span style={{ fontSize: 28 }}>{current.emoji}</span>
          <span>{current.name} 리그</span>
        </div>
        {current.hidden && (
          <span style={{ background: 'var(--glass-2)', color: 'var(--cream)', padding: '4px 12px', borderRadius: 20, fontSize: 12, fontWeight: 700 }}>
            🔓 히든 해금!
          </span>
        )}
      </div>

      {/* 리그 진행률 */}
      <div className="progress-bar-wrap">
        <div className="progress-bar-label">
          <span>리그 진행률</span>
          <span style={{ color: 'var(--text)', fontWeight: 700 }}>
            {allDone ? '완료! 🎉' : `${booksToNext}권 남음`}
          </span>
        </div>
        <div className="progress-bar">
          <div
            className="progress-bar-fill"
            style={{ width: `${progress}%`, background: `linear-gradient(90deg, ${current.color}, ${current.color}aa)` }}
          />
        </div>
      </div>

      {/* 210권 전체 목표 진행률 */}
      <div className="progress-bar-wrap" style={{ marginTop: 14 }}>
        <div className="progress-bar-label">
          <span>🎯 210권 목표</span>
          <span style={{ fontWeight: 700 }}>{totalCompleted} / 210권 ({overallPct}%)</span>
        </div>
        <div className="progress-bar">
          <div className="progress-bar-fill green" style={{ width: `${overallPct}%` }} />
        </div>
      </div>

      {/* 다음 리그 안내 */}
      {next && (
        <p className="league-meta" style={{ marginTop: 12, marginBottom: 0 }}>
          다음 리그: {next.emoji} {next.name} — {booksToNext}권 더 완독하면 승격!
        </p>
      )}
      {allDone && (
        <p style={{ marginTop: 12, fontWeight: 700, color: 'var(--sky)', fontSize: 15 }}>
          🏆 축하합니다! 210권 완독 달성! 히든 다이아몬드 리그 최종 완료!
        </p>
      )}

      {/* 히든 리그 잠금 안내 */}
      {!hiddenUnlocked && (
        <p className="league-meta" style={{ marginTop: 10, marginBottom: 0 }}>
          🔒 히든 리그는 다이아몬드 리그 완료(50권) 후 해금됩니다
        </p>
      )}
    </div>
  );
}

export function AllLeaguesList({ completedCount }) {
  const hiddenUnlocked = completedCount >= 50;

  return (
    <div>
      {LEAGUES.map((league, i) => {
        if (league.hidden && !hiddenUnlocked) {
          return (
            <div key={league.id} className="league-list-item locked" style={{ background: 'var(--glass-2)' }}>
              <span className="league-list-emoji">🔒</span>
              <span className="league-list-name" style={{ color: 'var(--text-muted)' }}>히든 리그 (다이아몬드 완료 후 해금)</span>
            </div>
          );
        }

        const prevThreshold = i === 0 ? 0 : LEAGUES[i - 1].threshold;
        const isDone    = completedCount >= league.threshold;
        const isActive  = completedCount >= prevThreshold && completedCount < league.threshold;

        return (
          <div
            key={league.id}
            className={`league-list-item ${isDone ? 'done' : ''} ${isActive ? 'active' : ''}`}
            style={{ background: isActive ? 'var(--gold-soft)' : isDone ? 'var(--glass-2)' : 'var(--glass-2)', borderColor: isActive ? league.color : 'transparent' }}
          >
            <span className="league-list-emoji">{league.emoji}</span>
            <span className="league-list-name" style={{ color: isActive ? 'var(--text)' : undefined }}>
              {league.name} 리그
              {isActive && <span style={{ marginLeft: 6, fontSize: 11, background: league.color, color: textOn(league.color), padding: '1px 6px', borderRadius: 10 }}>현재</span>}
            </span>
            <span className="league-list-target">{league.threshold}권</span>
            {isDone && <span className="league-list-check">✅</span>}
          </div>
        );
      })}
    </div>
  );
}
