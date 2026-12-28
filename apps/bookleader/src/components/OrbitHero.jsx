// ORBIT·Voca Battle과 같은 머리글: 행성 로고 + STUDY ORBIT + 제목 + 돌아가기.
export default function OrbitHero() {
  return (
    <header className="dash-hero">
      <img src="/img/logo.webp" alt="" className="dash-logo" width="58" height="58" />
      <div className="dash-hero-text">
        <p className="dash-eyebrow">STUDY ORBIT</p>
        <h1 className="dash-title">북리더 리그</h1>
        <a className="dash-back" href="/hub-preview/#home">← ORBIT로 돌아가기</a>
      </div>
    </header>
  );
}

// 로딩·로그인 안내·프로필 만들기 화면의 공통 틀.
export function GatePage({ children }) {
  return (
    <div className="dash-wrap gate-wrap">
      <OrbitHero />
      <div className="section">
        <div className="card gate-card">{children}</div>
      </div>
    </div>
  );
}
