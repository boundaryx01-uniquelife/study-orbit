# 📚 북리더 리그

초등학생 독서 습관 형성 웹서비스 MVP  
**듀오링고식 10리그 시스템 · Firebase Firestore 기반 · 목표: 210권 완독**

---

## 🚀 빠른 시작

### 1. 의존성 설치
```bash
npm install
```

### 2. Firebase 설정
```bash
# .env.local.example 을 복사
cp .env.local.example .env.local
```

`.env.local` 파일을 열고 Firebase 값 채우기:
```
VITE_FIREBASE_API_KEY=AIza...
VITE_FIREBASE_AUTH_DOMAIN=your-project.firebaseapp.com
VITE_FIREBASE_PROJECT_ID=your-project-id
VITE_FIREBASE_STORAGE_BUCKET=your-project.appspot.com
VITE_FIREBASE_MESSAGING_SENDER_ID=123456789
VITE_FIREBASE_APP_ID=1:123456789:web:abc...
```

### 3. 개발 서버 실행
```bash
npm run dev
```

브라우저에서 `http://localhost:5173` 접속

---

## 🔥 Firebase 설정 방법

1. [Firebase 콘솔](https://console.firebase.google.com) 접속
2. **새 프로젝트** 생성
3. **Firestore Database** 생성 (테스트 모드로 시작)
4. **프로젝트 설정 > 앱 추가 (웹)** 에서 설정값 복사
5. `.env.local` 에 붙여넣기

### Firestore 보안 규칙 (개발용)

Firebase 콘솔 > Firestore > 규칙 탭에 아래 규칙 적용:

```
rules_version = '2';
service cloud.firestore {
  match /databases/{database}/documents {
    match /users/{userCode}/{document=**} {
      allow read, write: if true;
    }
  }
}
```

> ⚠️ **주의**: 위 규칙은 개발 테스트용입니다.  
> 실제 공개 서비스에서는 반드시 Firebase Auth와 함께 보안 규칙을 강화해야 합니다.

---

## 🧪 테스트 방법

1. `npm run dev` 실행
2. 사용자 코드 `son` 으로 새 프로필 생성
3. 독서 기록 3개 이상 직접 추가
4. **새로고침** → 기록 유지 확인
5. **시크릿 창**에서 같은 코드 `son` 으로 접속 → 동일 데이터 확인
6. **샘플 데이터** 버튼으로 7개 기록 일괄 추가 → 리그 상승 확인
7. 기록 삭제 확인
8. **사용자 변경** 버튼으로 다른 사용자 전환

---

## 📁 프로젝트 구조

```
bookleader/
├── src/
│   ├── firebase/
│   │   ├── config.js        # Firebase 초기화
│   │   └── firestore.js     # Firestore CRUD 함수
│   ├── utils/
│   │   ├── scoring.js       # 점수 계산 / 스트릭 / 집계
│   │   └── league.js        # 리그 시스템 / 가상 경쟁자
│   ├── components/
│   │   ├── LoginScreen.jsx  # 사용자 코드 입력
│   │   ├── Dashboard.jsx    # 메인 대시보드
│   │   ├── LogForm.jsx      # 독서 기록 폼
│   │   ├── LogList.jsx      # 기록 목록
│   │   ├── LeagueCard.jsx   # 리그 카드 + 전체 리그 목록
│   │   └── RivalBoard.jsx   # 가상 경쟁자 순위
│   ├── App.jsx              # 앱 진입점 / 인증 상태 관리
│   ├── main.jsx
│   └── index.css
├── .env.local.example
└── README.md
```

---

## 🏆 리그 시스템

| 리그 | 필요 완독 권수 |
|------|--------------|
| 🥉 브론즈 | 5권 |
| 🥈 실버 | 10권 |
| 🏆 골드 | 15권 |
| 💙 사파이어 | 20권 |
| ❤️ 루비 | 25권 |
| 💚 에메랄드 | 30권 |
| 💜 자수정 | 35권 |
| 🌸 펄 | 40권 |
| ⚫ 흑요석 | 45권 |
| 💎 다이아몬드 | 50권 |
| 🔥 히든 브론즈~👑 히든 다이아몬드 | 65~210권 |

---

## 📊 점수 계산 방식

```
점수 = (완독 기본점수 + 페이지 보너스) × 장르 보정

완독 기본점수: 완독 100점 / 미완독 0점
페이지 보너스: ~49쪽 +10 / 50~149쪽 +30 / 150~299쪽 +60 / 300쪽~ +100
장르 보정: 영어책 ×1.4 / 인문 ×1.3 / 과학·역사 ×1.2 / 문학·기타 ×1.0 / 만화 ×0.6
```

---

## 🔮 향후 개선 계획

- [ ] Firebase Auth 로그인 (이메일/구글)
- [ ] 사용자별 권한 제한
- [ ] 가족 관리자 계정
- [ ] 읽기 전용 공유 링크
- [ ] 데이터 내보내기 (CSV)
- [ ] 주간/월간 독서 통계
- [ ] 뱃지 / 업적 시스템
