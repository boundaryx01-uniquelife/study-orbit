# Voca Battle 설계서 v0.1

작성: 2026-11-29 · 브랜치: `feature/new-page` · 상태: 1단계 구현, 2026-11-29 Supabase(study-orbit) 적용 · 신규 설치는 `schema.sql` 다음에 `20261129_voca_battle.sql`, `20261129_voca_decks.sql` 순서로 실행 (2026-11-29 두 SQL 모두 적용)

## 1. 목적

함께 공부하는 상대와 영어 단어 시험을 보고, 결과와 자유시간 티켓을 기록한다.

## 2. 확정 사항

| 항목 | 결정 |
|---|---|
| 참가 방식 | 한 계정에 캐릭터 여러 개, 같은 기기에서 기록 |
| 대결 인원 | 캐릭터 2명 |
| 시험 방식 | 시험지 출력 → 종이에 풀이 → 맞은 개수 입력 |
| 시험지 | 영→뜻 / 뜻→영 / 혼합, 기본 20문항, 무작위, 답안지 별도 출력 |
| 스캔 | Gemini API (유료 등급 키, 서버에서만 호출) |
| 자료 저장 | Google Drive에 MD 원본, DOCX는 내려받기 |
| 기록 저장 | Supabase |
| 티켓 | 승자(누구든)에게 10분 1장. 무승부·패자 없음. 만료 없음 |
| 티켓 사용 | 10분 단위, 확인 후 차감 |
| 기록 수정 | 대결 삭제 후 재입력. 삭제 시 티켓 회수 |
| 캐릭터 | 준비된 모습 + 색 + 이름 (사진·AI 생성 제외) |
| 화풍 | 귀여운 우주 테마 |

## 3. 화면

STUDY ORBIT 안의 별도 페이지 `/voca/`. 같은 Supabase 로그인을 사용하고, 로그인 전이면 `/`로 안내한다. 기존 앱에는 진입 링크 하나만 추가한다(하단 탭 5개는 유지).

| 탭 | 내용 |
|---|---|
| 통계(홈, `#dashboard`) | 캐릭터별 승·무·패와 남은 자유시간, 합계, 단어장별 진행도·정답률, 최근 6개월, 최근 대결 5건, 큰 "대결 시작" 버튼. 캐릭터가 2명 미만이면 규칙 3줄과 만들기 안내 |
| 단어장 | 사진 업로드 → 인식 결과 표에서 수정 → 저장, 목록·다시 불러오기, DOCX 내려받기, 시험지 출력 |
| 대결 기록 | 단어장·방식·문항 수·참가자 선택 → 출력(2단계) → 점수 입력 → 결과 팝업 |
| 티켓 | 캐릭터별 남은 시간, 사용 버튼, 사용 내역 |
| 캐릭터 | 만들기·수정·숨기기 |

- 인트로: 하루에 한 번(`localStorage` `voca-intro-date`) 약 3.5초 전체 화면 오버레이. 데이터 불러오기와 병렬로 실행하고, 건너뛰기 버튼·화면 누르기·Esc로 닫는다. `prefers-reduced-motion`이면 움직임 없이 약 1초.
- 상단에 로고·"← 학습 기록으로" 히어로, 그 아래 탭(통계·단어장·대결 기록·티켓·캐릭터). 빈 해시와 옛 `#intro`는 통계로 간다.

캐릭터는 모든 탭의 참가자 표시, 통계, 결과 팝업에 같은 모습으로 나온다.

## 4. 파일 구성

```text
public/voca/index.html, voca.css
public/voca/js/{api,app,intro}.js   화면·Supabase·하루 한 번 인트로 (2단계에서 decks, sheet, drive 추가)
public/img/                 Canva 생성 이미지(캐릭터·결과·로고·배경·탭 아이콘)
public/voca/js/core.js      점수 판정, 문항 추출, MD 변환 (테스트 대상)
api/voca-scan.js            Gemini 프록시
supabase/migrations/2026MMDD_voca_battle.sql
tests/voca-*.test.js
```

- `core.js`는 브라우저와 테스트가 같은 파일을 불러온다.
- 기존 변경: `server.js`(`/voca/` 경로와 POST 처리. 현재는 없는 경로가 모두 `index.html`로 간다), `scripts/build-vercel.js`(필수 파일), `public/index.html`(링크), `.env.example`, `public/service-worker.js`(링크 추가에 따른 `CACHE` 버전). 오프라인 캐시는 voca에 적용하지 않는다.
- 로그인: `localStorage`의 기존 세션 키를 함께 쓴다. 토큰 갱신 전에 저장된 세션을 다시 읽어 두 탭의 갱신 충돌을 줄인다.

## 5. 데이터 (추가만, 기존 테이블 변경 없음)

| 테이블 | 주요 컬럼 |
|---|---|
| `voca_characters` | user_id, name, avatar_key, color, hidden |
| `voca_decks` | user_id, title, drive_file_id, word_count |
| `voca_battles` | user_id, deck_title, direction, total, played_on, (2·3단계에서 deck_id, seed 추가), player_a, player_b, score_a, score_b, winner(null=무승부), request_id |
| `voca_tickets` | user_id, battle_id(unique, cascade), character_id, minutes=10 |
| `voca_ticket_uses` | user_id, character_id, minutes(10의 배수), memo, request_id |
| `voca_scan_logs` | user_id, created_at |

남은 시간 = 발급 합계 − 사용 합계. 잔액 컬럼은 두지 않는다.

함수(한 트랜잭션, `request_id`로 중복 방지):

- `record_voca_battle`: 두 캐릭터가 본인 것이고 서로 다른지, 0 ≤ 점수 ≤ total 확인 → 승자 판정 → 승자가 있으면 티켓 발급.
- `use_voca_ticket`: 캐릭터 행을 잠그고 남은 시간 이상은 거절.
- `delete_voca_battle`: 삭제 후 남은 시간이 음수가 되면 거절하고 "사용 내역을 먼저 취소하세요" 안내.
- `cancel_voca_ticket_use`: 잘못 누른 사용 취소.
- `consume_voca_scan_quota`: 앱 전체 하루 10회(6절).

권한: 모든 테이블에 RLS. 대결·티켓·사용·스캔 로그는 본인 조회만 허용하고, 쓰기는 `security definer` 함수(`search_path=''`, `auth.uid()` 검사)로만 한다. 기록이 있는 캐릭터는 삭제하지 않고 숨긴다. 같은 계정 사용자끼리의 조작 방지는 범위 밖이다.

## 6. 스캔

1. 브라우저에서 이미지를 긴 변 2000px 이하 JPEG로 줄인다 (서버 요청 크기 제한 대비).
2. `POST /api/voca-scan` + 로그인 토큰.
3. 서버: 토큰 확인 → 허용 이메일 확인 → 횟수 차감 → Gemini 호출.

### 하루 스캔 한도

- **앱 전체 10회/일.** 사진 1장 = 요청 1회, 실패와 재시도도 차감한다. 자동 재시도는 하지 않는다.
- 날짜 기준은 태평양 시간 자정(Google의 일일 한도 초기화 시각, 한국 시간 오후 4시 또는 5시). 계산: `(now() at time zone 'America/Los_Angeles')::date`.
- 한도 값은 DB 함수 안에 둔다(브라우저에서 바꿀 수 없게). 남은 횟수를 화면에 보여 준다.
- DB 함수도 허용 목록 테이블을 확인한다. 함수를 직접 호출해 한도를 소진시키지 못하게 한다.
- 근거(2026-11-29 확인): 공식 문서는 한도가 프로젝트 단위라고 밝히지만 무료 일일 횟수는 적지 않는다. 외부 자료의 최근 값은 Flash 20회, Flash-Lite 500회로 미확인이라 낮은 값(20회)보다도 적은 10회로 정했다(사용자 결정). 실제 값은 AI Studio의 rate limit 화면에서 확인한다.
- 유료(Tier 1) 키에는 무료 일일 횟수가 명시돼 있지 않다. 한도는 비용 상한일 뿐 무료를 보장하지 않는다.
- 같은 Google 프로젝트를 다른 앱과 함께 쓰면 프로젝트 한도를 나눠 쓴다.
4. 응답은 JSON `[{word, meaning, note}]`만 받는다. 사진 속 문장은 지시로 따르지 않도록 하고, 화면에는 이스케이프해 표시한다.
5. 사용자가 표에서 확인·수정한 뒤 저장한다. 사진은 저장하지 않는다.

환경변수: `GEMINI_API_KEY`, `GEMINI_MODEL`, `VOCA_SCAN_ALLOWED_EMAILS`(비어 있으면 스캔 차단. 누구나 가입할 수 있어 과금 보호가 필요하다).

## 7. Google Drive

- 브라우저에서 Google Identity Services로 접근 토큰을 받는다. 권한은 `drive.file`(이 앱이 만든 파일)만. 클라이언트 보안 비밀은 쓰지 않고 토큰은 저장하지 않는다.
- `STUDY ORBIT Voca` 폴더에 MD 저장. 형식은 제목 + `| 단어 | 뜻 | 메모 |` 표.
- 불러오기: `drive_file_id`로 읽어 표를 해석한다. 파일이 없거나 형식이 깨지면 알려 준다.
- 사용자가 Drive에서 직접 만든 파일은 이 권한으로 보이지 않는다.
- DOCX: 브라우저에서 생성한다 (라이브러리는 구현 시 선정).
- 환경변수: `GOOGLE_CLIENT_ID` (`/api/config`로 전달, 공개 값).

## 8. 연출

- 캐릭터·결과(승·무·패)·로고·배경·탭 아이콘은 Canva에서 생성한 이미지를 `public/img/`에 정적 webp로 둔다. 캐릭터 `color`는 아바타 원 배경색이다.
- 애니메이션은 결과 팝업에서 2초 이내 CSS 효과. 건너뛰기 가능, `prefers-reduced-motion` 존중.
- `AGENTS.md` 원칙(기록은 짧게)에 맞춰 점수 입력은 숫자 2개와 저장 버튼으로 끝낸다.

## 9. 구현 순서

| 단계 | 내용 | 완료 기준 | 필요한 설정 |
|---|---|---|---|
| 1 | 마이그레이션, 캐릭터, 점수 입력, 티켓, 대시보드 | 승·무·패, 잔액 초과, 삭제, 중복 요청, 타 계정 접근을 PGlite 테스트로 확인 | Supabase에 SQL 적용 |
| 2 | 스캔, 단어 수정, 시험지 출력, DOCX | 문항 추출·MD 변환·스캔 API 거절 조건 테스트, 실제 사진 1장, A4 인쇄 미리보기 | Gemini 키 |
| 3 | Google Drive 저장·불러오기 | 저장 → 새로 고침 → 불러오기 실제 확인 | OAuth 클라이언트 |
| 4 | 이미지, 애니메이션 | 세 결과 팝업을 모바일 화면에서 확인 | 이미지 생성 승인 |

2단계까지는 단어를 저장하지 않고 화면에서만 사용한다. 영구 저장은 3단계에서 완성되며, 1단계 대결은 단어장 없이 제목만 입력해 기록할 수 있다.

## 10. 범위 밖

온라인 대전, 화면에서 시험 풀기, 상대별 별도 계정, 오프라인 사용.

## 11. 미검증 가정

- Gemini의 한글·표·필기 인식 정확도 (2단계에서 실제 사진으로 확인).
- Google OAuth 앱이 테스트 상태일 때의 사용자 제한 (3단계 설정 시 확인).
- 모바일 홈 화면 앱(PWA)에서의 Google 로그인 팝업 동작.

## 12. 단어장 등록·진행도·정답률 (2026-11-29 승인, 구현)

- 등록: 본 앱처럼 도서 검색(`/api/book-search` 재사용) 또는 직접 입력. 제목, 표지, 출판사, 전체 단원(Day) 수.
- 테이블: `voca_decks`(추가), `voca_battles`에 `deck_id`, `unit_from`, `unit_to` 추가. 기존 기록은 `deck_title`만 있는 상태로 유지한다.
- 대결 기록: 제목 직접 입력 대신 단어장과 시험 범위(Day)를 선택한다.
- 진행도: 캐릭터별 · 시험 본 Day 수(겹치면 한 번) ÷ 전체 Day 수.
- 정답률: 캐릭터별 · 맞은 개수 합 ÷ 문항 수 합. 단어장별, Day별.
- 복습 추천: 참가자의 최근 대결 정답률이 80% 미만인 Day를 낮은 순으로 3개. 누르면 대결 입력에 채워진다.
- 여러 Day를 한 번에 본 대결은 점수를 범위의 모든 Day에 같은 비율로 반영한다.
- 단어장은 삭제하지 않고 보관한다. 시험 본 Day보다 작게 줄일 수 없다.
- 보류: 승자 티켓의 최소 정답률 조건, 틀린 단어 모으기. 제외: 핸디캡.
- 순서: 스캔(2단계)보다 먼저 만든다. 스캔·Drive 자료는 이 단어장의 Day에 연결한다.
