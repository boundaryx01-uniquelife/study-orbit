// 장르별 추천 도서 — 출처 있는 책만 수록
// source: 추천 근거 (수상, 교과 연계, 공식 추천 기관 등)
export const RECOMMENDED_BOOKS = {
  '문학': [
    {
      title: '어린왕자', author: '생텍쥐페리', pages: 120, tag: '세계 명작',
      desc: '별에서 온 어린 왕자가 전하는 사랑과 우정 이야기',
      source: '초등 교과서 수록 · 세계 100대 소설',
    },
    {
      title: '빨간 머리 앤', author: '루시 모드 몽고메리', pages: 380, tag: '세계 명작',
      desc: '상상력 넘치는 앤의 성장과 우정 이야기',
      source: '초등 교과 연계 · 국립어린이청소년도서관 권장',
    },
    {
      title: '아낌없이 주는 나무', author: '쉘 실버스타인', pages: 56, tag: '그림책',
      desc: '사랑과 나눔의 의미를 담은 감동 그림책',
      source: '뉴욕타임스 베스트셀러 · 전 세계 30개국 번역',
    },
    {
      title: '오즈의 마법사', author: 'L. 프랭크 바움', pages: 224, tag: '세계 명작',
      desc: '도로시와 친구들의 신비로운 모험',
      source: '초등 교과 연계 · 미국 의회도서관 선정 어린이 명작',
    },
    {
      title: '15소년 표류기', author: '쥘 베른', pages: 296, tag: '모험',
      desc: '무인도에 남겨진 소년들의 생존과 우정',
      source: '세계 명작 · 어린이도서연구회 권장도서',
    },
    {
      title: '나니아 연대기', author: 'C.S.루이스', pages: 400, tag: '판타지',
      desc: '옷장 너머 펼쳐지는 마법의 세계 나니아',
      source: '카네기 메달 수상(1956) · 초등 교과 연계',
    },
  ],
  '과학': [
    {
      title: '파브르 곤충기', author: '장 앙리 파브르', pages: 200, tag: '자연',
      desc: '평생 곤충을 관찰한 파브르의 생생한 기록',
      source: '초등 교과서 수록 · 국립어린이청소년도서관 권장',
    },
    {
      title: '종의 기원 (어린이판)', author: '찰스 다윈', pages: 152, tag: '생물',
      desc: '생명의 다양성과 진화를 이해하는 첫걸음',
      source: '과학사 필독서 · 초등 교과 연계(생물 단원)',
    },
    {
      title: '왜 물고기는 물에 사나요?', author: '이정모', pages: 188, tag: '생물',
      desc: '생물의 진화와 환경 적응을 재미있게 설명',
      source: '한국과학창의재단 우수과학도서 · 학교도서관저널 추천',
    },
    {
      title: '별을 삼킨 블랙홀', author: '이광식', pages: 200, tag: '우주',
      desc: '블랙홀, 빅뱅 등 우주의 신비를 탐험하는 책',
      source: '한국과학창의재단 우수과학도서',
    },
  ],
  '역사': [
    {
      title: '그리스 로마 신화', author: '토머스 불핀치', pages: 350, tag: '신화',
      desc: '올림포스 신들과 영웅들의 흥미진진한 이야기',
      source: '초등 교과 연계(사회·역사) · 세계 고전',
    },
    {
      title: '삼국유사 (어린이판)', author: '일연', pages: 220, tag: '한국사',
      desc: '우리 역사 속 신화와 전설을 담은 소중한 기록',
      source: '초등 교과서 수록 · 어린이도서연구회 권장',
    },
    {
      title: '용선생의 시끌벅적 한국사', author: '사회평론 역사연구소', pages: 280, tag: '한국사',
      desc: '선생님과 아이들이 함께 배우는 한국사 탐험',
      source: '초등 교과 연계(사회) · 학교도서관저널 추천',
    },
    {
      title: '이집트 미라의 비밀', author: '호베르트 리머르', pages: 168, tag: '세계사',
      desc: '고대 이집트 문명과 미라의 신비를 파헤치다',
      source: '어린이도서연구회 권장도서',
    },
  ],
  '인문': [
    {
      title: '어린이를 위한 정의란 무엇인가', author: '마이클 샌델 원작', pages: 200, tag: '철학',
      desc: '어려운 철학을 어린이 눈높이로 쉽게 풀어낸 책',
      source: '하버드대 인기 강의 원작 · 학교도서관저널 추천',
    },
    {
      title: '어떻게 살 것인가', author: '유시민', pages: 216, tag: '에세이',
      desc: '삶의 의미와 방향을 찾아가는 인문학 에세이',
      source: '한국 베스트셀러 · 청소년 권장도서',
    },
  ],
  '영어책': [
    {
      title: 'Magic Tree House #1', author: 'Mary Pope Osborne', pages: 96, tag: '모험',
      desc: 'Jack과 Annie의 마법 트리하우스 타임 트래블 이야기',
      source: '미국 초등 필독서 · IRA/CBC 어린이 선택상 수상',
    },
    {
      title: "Charlotte's Web", author: 'E.B. White', pages: 184, tag: '고전',
      desc: '거미 샬롯과 돼지 윌버의 아름다운 우정 이야기',
      source: '뉴베리 아너 수상(1953) · 미국 초등 교과 연계',
    },
    {
      title: 'Holes', author: 'Louis Sachar', pages: 233, tag: '모험',
      desc: '소년원 캠프에서 구덩이를 파는 스탠리의 미스터리 이야기',
      source: '뉴베리 메달 수상(1999) · 내셔널 북 어워드 수상',
    },
    {
      title: 'The Giving Tree', author: 'Shel Silverstein', pages: 64, tag: '그림책',
      desc: '나무의 사랑을 담은 감동적인 영어 그림책',
      source: '뉴욕타임스 베스트셀러 · 전 세계 30개국 번역',
    },
  ],
  '만화': [
    {
      title: '과학실험왕', author: '홍종현', pages: 160, tag: '학습만화',
      desc: '과학 실험을 주제로 한 실험 대결 학습만화',
      source: '초등 교과 연계(과학) · 학교도서관저널 추천',
    },
    {
      title: '수학도둑', author: '송도수', pages: 168, tag: '학습만화',
      desc: '수학 개념을 스토리로 배우는 인기 학습만화',
      source: '초등 교과 연계(수학)',
    },
    {
      title: '살아남기 시리즈', author: '곰돌이 co.', pages: 176, tag: '서바이벌',
      desc: '화산, 지진, 정글 등 극한 상황 서바이벌 만화',
      source: '초등 교과 연계(과학·사회)',
    },
  ],
};

// 편집 큐레이션 추천 도서 — 실시간 판매 순위 아님
// 선정 기준: 어린이도서연구회·한국과학창의재단·학교도서관저널 등 공신력 있는 기관의
//            추천 목록과 초등 교과 연계도를 기준으로 편집부가 선정 (2024년 기준)
export const CURATED_PICKS = [
  {
    title: '어린왕자', author: '생텍쥐페리', genre: '문학',
    basis: '초등 교과서 수록 · 세계 100대 소설',
    desc: '별에서 온 어린 왕자가 전하는 사랑과 우정 이야기',
  },
  {
    title: '파브르 곤충기', author: '장 앙리 파브르', genre: '과학',
    basis: '초등 교과서 수록 · 국립어린이청소년도서관 권장',
    desc: '평생 곤충을 관찰한 파브르의 생생한 기록',
  },
  {
    title: '용선생의 시끌벅적 한국사', author: '사회평론 역사연구소', genre: '역사',
    basis: '초등 교과 연계(사회) · 학교도서관저널 추천',
    desc: '선생님과 아이들이 함께 배우는 한국사 탐험',
  },
  {
    title: "Charlotte's Web", author: 'E.B. White', genre: '영어책',
    basis: '뉴베리 아너 수상(1953) · 미국 초등 교과 연계',
    desc: '거미 샬롯과 돼지 윌버의 아름다운 우정 이야기',
  },
  {
    title: '과학실험왕', author: '홍종현', genre: '만화',
    basis: '초등 교과 연계(과학) · 학교도서관저널 추천',
    desc: '과학 실험을 주제로 한 실험 대결 학습만화',
  },
  {
    title: '그리스 로마 신화', author: '토머스 불핀치', genre: '역사',
    basis: '초등 교과 연계(사회·역사) · 세계 고전',
    desc: '올림포스 신들과 영웅들의 흥미진진한 이야기',
  },
  {
    title: 'Holes', author: 'Louis Sachar', genre: '영어책',
    basis: '뉴베리 메달 수상(1999) · 내셔널 북 어워드 수상',
    desc: '소년원 캠프에서 구덩이를 파는 스탠리의 미스터리 이야기',
  },
  {
    title: '삼국유사 (어린이판)', author: '일연', genre: '역사',
    basis: '초등 교과서 수록 · 어린이도서연구회 권장',
    desc: '우리 역사 속 신화와 전설을 담은 소중한 기록',
  },
  {
    title: '왜 물고기는 물에 사나요?', author: '이정모', genre: '과학',
    basis: '한국과학창의재단 우수과학도서 · 학교도서관저널 추천',
    desc: '생물의 진화와 환경 적응을 재미있게 설명',
  },
  {
    title: 'Magic Tree House #1', author: 'Mary Pope Osborne', genre: '영어책',
    basis: '미국 초등 필독서 · IRA/CBC 어린이 선택상 수상',
    desc: 'Jack과 Annie의 마법 트리하우스 타임 트래블 이야기',
  },
];
