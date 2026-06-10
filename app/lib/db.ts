import { neon, type NeonQueryFunction } from "@neondatabase/serverless";

// Neon(=Vercel Postgres 후속) 연결. 태그드 템플릿 sql`...` 은 rows 배열을 직접 반환한다.
let _sql: NeonQueryFunction<false, false> | null = null;

export function getSql(): NeonQueryFunction<false, false> {
  if (_sql) return _sql;
  const url =
    process.env.DATABASE_URL ||
    process.env.POSTGRES_URL ||
    process.env.POSTGRES_PRISMA_URL;
  if (!url) throw new Error("데이터베이스 URL(DATABASE_URL)이 설정되지 않았습니다.");
  _sql = neon(url);
  return _sql;
}

let initPromise: Promise<void> | null = null;

export function ensureSchema(): Promise<void> {
  if (!initPromise) {
    const sql = getSql();
    initPromise = (async () => {
      await sql`
        CREATE TABLE IF NOT EXISTS sessions (
          id              TEXT PRIMARY KEY,
          visitor_id      TEXT,
          visit_number    INT DEFAULT 1,
          started_at      TIMESTAMPTZ DEFAULT now(),
          last_seen_at    TIMESTAMPTZ DEFAULT now(),
          active_ms       BIGINT DEFAULT 0,
          max_scroll_pct  INT DEFAULT 0,
          max_page        INT DEFAULT 0,
          num_pages       INT DEFAULT 0,
          user_agent      TEXT,
          referrer        TEXT,
          screen          TEXT,
          ip_hash         TEXT,
          country         TEXT
        )
      `;
      await sql`
        CREATE TABLE IF NOT EXISTS page_dwell (
          id          BIGSERIAL PRIMARY KEY,
          session_id  TEXT,
          page        INT,
          dwell_ms    BIGINT,
          ts          TIMESTAMPTZ DEFAULT now()
        )
      `;
      // 문서(어느 PDF) 차원 추가 — 기존 DB에도 안전하게 적용
      await sql`ALTER TABLE sessions   ADD COLUMN IF NOT EXISTS doc TEXT`;
      await sql`ALTER TABLE page_dwell ADD COLUMN IF NOT EXISTS doc TEXT`;
    })().catch((e) => {
      initPromise = null; // 실패 시 다음 요청에서 재시도
      throw e;
    });
  }
  return initPromise;
}
