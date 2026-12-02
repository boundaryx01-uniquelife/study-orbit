import { useState } from 'react';
import { createUserProfile } from '../data/orbitStore';

// ORBIT 로그인은 되어 있지만 북리더 프로필이 아직 없을 때: 닉네임만 정한다.
export default function LoginScreen({ onCreated }) {
  const [nickname, setNickname] = useState('');
  const [loading, setLoading]   = useState(false);
  const [error, setError]       = useState('');

  async function handleCreate(e) {
    e.preventDefault();
    const nick = nickname.trim();
    if (!nick) { setError('닉네임을 입력해 주세요.'); return; }
    setLoading(true); setError('');
    try {
      await createUserProfile(null, nick);
      onCreated();
    } catch (err) {
      setError('프로필 생성에 실패했습니다. ' + (err?.message || ''));
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="login-wrap">
      <div className="login-card">
        <div className="login-logo">📚</div>
        <h1 className="login-title">북리더 리그</h1>
        <p className="login-subtitle">독서로 리그를 올려라! 목표: 210권 완독 🏆</p>
        {error && <div className="error-box">{error}</div>}
        <form onSubmit={handleCreate}>
          <div className="form-group">
            <label>닉네임</label>
            <input type="text" placeholder="예: 북리더, 독서왕 민준" value={nickname}
              onChange={e => { setNickname(e.target.value); setError(''); }} autoFocus maxLength={20} />
          </div>
          <button className="btn btn-primary" type="submit" disabled={loading}>
            {loading ? '⏳ 생성 중...' : '✨ 프로필 만들기'}
          </button>
        </form>
        <a className="btn btn-secondary" href="/" style={{ display: 'block', textAlign: 'center', marginTop: 12, textDecoration: 'none' }}>← 학습 기록으로</a>
      </div>
    </div>
  );
}
