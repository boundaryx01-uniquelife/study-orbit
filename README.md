# STUDY ORBIT

특목고·과학고·영재학교 준비 학생을 위한 설치형 웹앱(PWA) 학습 기록장입니다.

**Record less. Learn more.** 기록은 짧게, 학습은 깊게.
제품 원칙은 [docs/PRODUCT_PRINCIPLES.md](docs/PRODUCT_PRINCIPLES.md)와 [AGENTS.md](AGENTS.md)를 따릅니다.

## 구성

| 화면 | 주소 | 만든 방식 |
|---|---|---|
| ORBIT 본체 (오늘·학습·문제집·리포트·기록관) | `/` | 순수 JS (`public/orbit*.js`) |
| Voca Battle (단어 대결) | `/voca/` | 순수 JS (`public/voca/`) |
| 북리더 리그 (독서 기록) | `/bookleader/` | React + Vite (`apps/bookleader` → 빌드 결과 `public/bookleader`) |

세 화면 모두 같은 STUDY ORBIT 로그인(Supabase Auth)과 같은 Supabase DB를 씁니다. 모든 표는 본인 기록만 보이도록 권한 규칙(RLS)이 걸려 있습니다.

## 폴더

```text
public/            배포되는 화면 (Vercel outputDirectory)
apps/bookleader/   북리더 원본 소스 (빌드하면 public/bookleader로 나옴)
api/               Vercel 서버 함수: 설정, 카카오 책 검색, 도서관 정보나루 프록시
lib/               서버 함수가 함께 쓰는 코드
server.js          로컬 개발 서버 (api/와 같은 경로를 흉내 냄)
supabase/          schema.sql(신규 설치용)과 migrations/(기존 DB 갱신용)
scripts/           배포 점검, 북리더 기록 이전 스크립트
tests/             node --test 테스트 (PGlite로 DB 규칙까지 검사)
docs/              설계·설정 문서 (옛 패치 노트는 docs/history)
```

## 환경변수

로컬은 `.env`(`.env.example` 복사), 배포는 Vercel 프로젝트 환경변수에 넣습니다.

| 이름 | 용도 |
|---|---|
| `SUPABASE_URL` | Supabase 프로젝트 주소 |
| `SUPABASE_ANON_KEY` | Supabase 공개(anon) 키 |
| `KAKAO_REST_API_KEY` | 문제집 검색 (카카오 책 검색) |
| `LIBRARY_API_KEY` | 북리더 도서관 소장·대출 조회 (도서관 정보나루) |

`service_role` 키는 절대 넣지 않습니다. 키는 서버에만 있고 브라우저로 보내지 않습니다.

## 실행

```powershell
npm install
npm run dev        # http://localhost:8000
npm test           # DB 규칙·계산 테스트 (브라우저 불필요)
npm run test:ui    # 화면 흐름 테스트 (가짜 Supabase + 브라우저)
npm run build      # 배포 전 파일 점검
```

`test:ui`는 메모리 DB인 `tests/ui/fake-supabase.js`를 띄우므로 운영 DB에 닿지 않습니다. 브라우저는 설치된 Chrome·Edge를 쓰고, 없으면 `npx playwright-core install chromium`으로 받습니다. 특정 브라우저는 `UI_BROWSER_CHANNEL=msedge`처럼 고릅니다.

북리더 화면을 고쳤다면 다시 빌드해서 결과물을 함께 커밋합니다.

```powershell
cd apps/bookleader
npm install
npm run build      # public/bookleader 갱신
```

## DB 변경

- 신규 설치: `supabase/schema.sql` 실행 후 `supabase/migrations/`를 날짜 순서로 실행
- 기존 DB: 아직 적용하지 않은 `supabase/migrations/` 파일만 날짜 순서로 실행
- 표를 바꿀 때는 누적 학습 기록이 보존되는지 먼저 확인합니다.

## 북리더 옛 기록 이전

옛 Firebase 북리더 기록은 2026-12-02에 Supabase로 옮겼습니다. 다시 옮겨야 하면 `scripts/bookleader-import.js`로 SQL을 만듭니다. 여러 번 실행해도 중복되지 않고 새 기록만 더해집니다. 백업 파일에는 개인 기록이 들어 있으므로 저장소에 넣지 않습니다.
