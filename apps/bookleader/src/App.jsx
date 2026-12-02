import { useState, useEffect, useCallback } from 'react';
import { initOrbit, getUserProfile, LoginRequired } from './data/orbitStore';
import LoginScreen from './components/LoginScreen';
import Dashboard from './components/Dashboard';
import { GatePage } from './components/OrbitHero';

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

  if (state === 'loading') {
    return (
      <GatePage>
        <div className="gate-loading">
          <span className="gate-spinner" aria-hidden="true" />
          <span>독서 기록을 불러오는 중…</span>
        </div>
      </GatePage>
    );
  }
  if (state === 'login' || state === 'error') {
    return (
      <GatePage>
        <h2 className="gate-title">{state === 'login' ? '로그인이 필요해요' : '불러오지 못했어요'}</h2>
        {state === 'login'
          ? <p className="gate-text">STUDY ORBIT에서 로그인한 뒤 다시 들어와 주세요.</p>
          : <div className="error-box">{error}</div>}
        <a className="btn btn-primary gate-btn" href="/">로그인하러 가기</a>
        {state === 'error' && (
          <button className="btn btn-secondary gate-btn" onClick={() => { setState('loading'); check(); }}>다시 시도</button>
        )}
      </GatePage>
    );
  }
  if (state === 'setup') return <LoginScreen onCreated={check} />;
  return <div className="app"><Dashboard userCode="" onLogout={() => { location.href = '/'; }} /></div>;
}
