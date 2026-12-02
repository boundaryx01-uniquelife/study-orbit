import { useState } from 'react';
import { createUserProfile } from '../data/orbitStore';
import { GatePage } from './OrbitHero';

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
    <GatePage>
      <h2 className="gate-title">리그 입장</h2>
      <p className="gate-text">독서로 리그를 올려요. 목표는 210권 완독 🏆</p>
      {error && <div className="error-box">{error}</div>}
      <form onSubmit={handleCreate}>
        <div className="form-group">
          <label>닉네임</label>
          <input type="text" placeholder="예: 북리더, 독서왕 민준" value={nickname}
            onChange={e => { setNickname(e.target.value); setError(''); }} autoFocus maxLength={20} />
        </div>
        <button className="btn btn-primary gate-btn" type="submit" disabled={loading}>
          {loading ? '만드는 중…' : '프로필 만들기'}
        </button>
      </form>
    </GatePage>
  );
}
