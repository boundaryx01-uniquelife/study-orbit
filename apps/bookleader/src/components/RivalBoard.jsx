export default function RivalBoard({ rivals }) {
  if (!rivals || rivals.length === 0) return null;

  return (
    <div>
      {rivals.map(r => {
        const rankClass = r.rank === 1 ? 'top1' : r.rank === 2 ? 'top2' : r.rank === 3 ? 'top3' : '';
        return (
          <div key={r.name} className={`rival-item ${r.isUser ? 'is-user' : ''}`}>
            <div className={`rival-rank ${rankClass}`}>
              {r.rank === 1 ? '🥇' : r.rank === 2 ? '🥈' : r.rank === 3 ? '🥉' : `#${r.rank}`}
            </div>
            <div className="rival-emoji">{r.emoji}</div>
            <div className="rival-name">
              {r.name}
              {r.isUser && (
                <span style={{ marginLeft: 6, fontSize: 11, background: 'var(--btn-grad)', color: 'var(--on-gold)', padding: '1px 7px', borderRadius: 10 }}>나</span>
              )}
            </div>
            <div className="rival-score">{r.score.toLocaleString()}점</div>
          </div>
        );
      })}
    </div>
  );
}
