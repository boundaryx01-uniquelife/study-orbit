import { useState, useEffect, useCallback } from 'react';
import { initOrbit, getUserProfile, LoginRequired } from './data/orbitStore';
import LoginScreen from './components/LoginScreen';
import Dashboard from './components/Dashboard';

// STUDY ORBIT 안의 페이지. ORBIT 로그인을 그대로 쓰고, 로그인 전이면 ORBIT 첫 화면으로 보낸다.
export default function App() {
  const [state, setState] = useState('loading'); // loading | login | setup | ready | error
  const [error, setError] = useState('');

  const check = useCallback(async () => {
    try {
      await initOrbit();
      setState((await getUserProfile()) ? 'ready' : 'setup');
    } catch (e) {
      if (e instanceof LoginRequired) { setState('login'); return; }
      setError(e?.message || String(e)); setState('error');
    }
  }, []);

  useEffect(() => { check(); }, [check]);

  if (state === 'loading') return <div className="login-wrap"><div className="login-card">⏳ 불러오는 중...</div></div>;
  if (state === 'login' || state === 'error') {
    return (
      <div className="login-wrap">
        <div className="login-card" style={{ textAlign: 'center' }}>
          <div className="login-logo">📚</div>
          <h1 className="login-title">북리더 리그</h1>
          {state === 'login'
            ? <p className="login-subtitle">STUDY ORBIT에 먼저 로그인해 주세요.</p>
            : <div className="error-box">{error}</div>}
          <a className="btn btn-primary" href="/" style={{ display: 'block', textDecoration: 'none' }}>STUDY ORBIT로 가기</a>
        </div>
      </div>
    );
  }
  if (state === 'setup') return <div className="app"><LoginScreen onCreated={check} /></div>;
  return <div className="app"><Dashboard userCode="" onLogout={() => { location.href = '/'; }} /></div>;
}
