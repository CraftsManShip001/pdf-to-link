# 포트폴리오 PDF 뷰어 + 방문 추적

링크 하나로 제출하는 포트폴리오용. 접속하면 **UI 없이 PDF만** 풀스크린으로 보이고,
방문자의 행동(체류시간·스크롤·도달 페이지·재방문 등)을 추적해 `/stats` 대시보드에서 확인한다.

## PDF 넣기 / 바꾸기 (여러 개 가능)

PDF는 **`public/pdfs/` 폴더**에 넣는다. 파일마다 자동으로 링크가 생긴다.

| 파일 | 링크 |
|---|---|
| `public/pdfs/portfolio.pdf` | `https://<도메인>/portfolio` |
| `public/pdfs/회사A.pdf` | `https://<도메인>/회사A` |

- `/` (루트)는 **기본 PDF**(첫 번째 파일, 또는 `PORTFOLIO_PDF=파일명.pdf` 지정)를 보여준다.
- 각 PDF는 `/<파일명(확장자 제외)>` 으로 개별 링크가 생긴다. 회사마다 다른 링크를 제출하면 추적도 문서별로 분리된다.
- 링크를 깔끔하게 하려면 파일명을 영문으로(예: `company-a.pdf` → `/company-a`).
- 원본을 그대로 표시한다(화질 손실 없음). 한 페이지씩 렌더라 대용량도 첫 표시는 빠른 편.
- 파일을 추가/교체하면 Vercel에 다시 배포(push)해야 반영된다.

### 브라우저로 PDF 추가/삭제 ( `/edit` , 배포 사이트에서도 동작)

**`https://<도메인>/edit`** 에 접속(브라우저 Basic Auth 팝업에 STATS 계정 입력)하면 관리 콘솔이 열린다.

- PDF를 드래그&드롭(또는 클릭)해서 업로드 → **Vercel Blob(클라우드)** 에 저장
- 업로드 즉시 공유 가능한 링크 생성 — **git push / 재배포 불필요**
- 각 파일의 링크 복사 / 뷰어 열기 / 삭제(업로드한 파일)
- `public/pdfs/` 에 커밋해 둔 파일은 "고정"으로 함께 표시된다(삭제는 git에서).

> `/edit` 은 Basic Auth 로 보호되고, 업로드 API 는 토큰(`UPLOAD_TOKEN`, 없으면 `STATS_PASSWORD`)으로 한 번 더 검증한다.
> 링크에 한글 파일명을 쓰면 URL 이 길게 인코딩되니, 깔끔한 링크를 원하면 **영문 파일명** 권장.

## 로컬 실행

```bash
npm install
cp .env.example .env.local   # 값 채우기 (최소 STATS_PASSWORD)
npm run dev                  # http://localhost:3000
```

추적 데이터를 로컬에서도 보려면 `POSTGRES_URL` 이 필요하다. (Vercel/Neon Postgres 연결 문자열)
DB가 없어도 PDF 뷰어 자체는 동작하며, 추적 전송만 무시된다.

## 배포 (Vercel)

1. 이 폴더를 GitHub에 올리고 Vercel에서 Import.
2. Vercel 프로젝트 → **Storage** 에서 두 개 생성·연결:
   - **Postgres(Neon)** → 추적 데이터. `DATABASE_URL` 자동 주입.
   - **Blob** → 업로드한 PDF. `BLOB_READ_WRITE_TOKEN` 자동 주입.
3. 환경변수 추가:
   - `STATS_PASSWORD` (필수, `/stats` · `/edit` 비밀번호)
   - `STATS_USER` (선택, 기본 `admin`)
   - `UPLOAD_TOKEN` (선택, 미설정 시 `STATS_PASSWORD` 사용)
   - `TRACK_SALT` (선택, 아무 랜덤 문자열)
4. 배포 후:
   - 제출용 링크: `https://<도메인>/<파일명>` (또는 기본 `https://<도메인>/`)
   - PDF 관리: `https://<도메인>/edit`
   - 통계 보기: `https://<도메인>/stats`
   - (`/edit`·`/stats` 는 Basic Auth 팝업에 위 계정 입력)

DB 테이블은 첫 요청 시 자동 생성된다 (별도 마이그레이션 불필요).

## 추적 항목

| 항목 | 설명 |
|---|---|
| 순 방문자 / 세션 | localStorage 기반 방문자 구분, 열람(로드) 단위 세션 |
| 재방문 | 같은 브라우저의 2회차 이상 방문 |
| 체류시간 | 탭이 **활성**일 때만 누적되는 실제 열람 시간 |
| 스크롤 | 문서 최대 스크롤 도달 % |
| 도달 페이지 / funnel | 각 페이지까지 본 사람 수 (이탈 지점 파악) |
| 페이지별 머문 시간 | 어느 페이지에서 오래 머물렀는지 |
| 유입 / 국가 / 기기 | referrer, 국가(Vercel), PC/모바일 |

> 개인정보: IP는 솔트와 함께 해시 후 16자만 저장(원본 미저장). 검색엔진 noindex 설정.
