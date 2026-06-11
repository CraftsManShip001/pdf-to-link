import { ensureSchema, getSql } from "@/app/lib/db";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

function fmtDuration(ms: number): string {
  const s = Math.round(ms / 1000);
  if (s < 60) return `${s}초`;
  const m = Math.floor(s / 60);
  const rs = s % 60;
  return `${m}분 ${rs}초`;
}

function fmtDate(d: string | Date): string {
  const date = new Date(d);
  return date.toLocaleString("ko-KR", {
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });
}

type Session = {
  id: string;
  visitor_id: string;
  visit_number: number;
  started_at: string;
  active_ms: number;
  max_scroll_pct: number;
  max_page: number;
  num_pages: number;
  referrer: string | null;
  country: string | null;
  user_agent: string | null;
  doc: string | null;
};

async function getData(doc: string | null) {
  await ensureSchema();
  const sql = getSql();
  // neon 태그드 템플릿은 .query 가 없으므로 doc 필터 유무로 분기한다.

  const kpiRows = doc
    ? await sql`
        SELECT COUNT(*)::int AS sessions,
               COUNT(DISTINCT visitor_id)::int AS visitors,
               COUNT(*) FILTER (WHERE visit_number > 1)::int AS returning_sessions,
               COALESCE(ROUND(AVG(active_ms)),0)::bigint AS avg_active_ms,
               COALESCE(ROUND(AVG(max_scroll_pct)),0)::int AS avg_scroll,
               COALESCE(MAX(num_pages),0)::int AS num_pages
        FROM sessions WHERE doc = ${doc}`
    : await sql`
        SELECT COUNT(*)::int AS sessions,
               COUNT(DISTINCT visitor_id)::int AS visitors,
               COUNT(*) FILTER (WHERE visit_number > 1)::int AS returning_sessions,
               COALESCE(ROUND(AVG(active_ms)),0)::bigint AS avg_active_ms,
               COALESCE(ROUND(AVG(max_scroll_pct)),0)::int AS avg_scroll,
               COALESCE(MAX(num_pages),0)::int AS num_pages
        FROM sessions`;
  const kpi = kpiRows[0];

  // 문서별 요약 (항상 전체)
  const byDoc = await sql`
    SELECT doc,
           COUNT(*)::int                       AS sessions,
           COUNT(DISTINCT visitor_id)::int      AS visitors,
           COALESCE(ROUND(AVG(active_ms)),0)::bigint AS avg_active_ms,
           COALESCE(ROUND(AVG(max_scroll_pct)),0)::int AS avg_scroll,
           MAX(started_at)                      AS last_at
    FROM sessions
    GROUP BY doc
    ORDER BY sessions DESC
  `;

  const recent = doc
    ? await sql`
        SELECT id, visitor_id, visit_number, started_at, active_ms,
               max_scroll_pct, max_page, num_pages, referrer, country, user_agent, doc
        FROM sessions WHERE doc = ${doc}
        ORDER BY started_at DESC LIMIT 100`
    : await sql`
        SELECT id, visitor_id, visit_number, started_at, active_ms,
               max_scroll_pct, max_page, num_pages, referrer, country, user_agent, doc
        FROM sessions
        ORDER BY started_at DESC LIMIT 100`;

  // 페이지 funnel: 각 페이지에 도달한 세션 수
  const funnel = doc
    ? await sql`
        SELECT gs AS page, COUNT(*) FILTER (WHERE max_page >= gs)::int AS reached
        FROM sessions,
             generate_series(1, GREATEST((SELECT COALESCE(MAX(num_pages),1) FROM sessions WHERE doc = ${doc}),1)) AS gs
        WHERE doc = ${doc}
        GROUP BY gs ORDER BY gs`
    : await sql`
        SELECT gs AS page, COUNT(*) FILTER (WHERE max_page >= gs)::int AS reached
        FROM sessions,
             generate_series(1, GREATEST((SELECT COALESCE(MAX(num_pages),1) FROM sessions),1)) AS gs
        GROUP BY gs ORDER BY gs`;

  // 페이지별 누적 머문 시간
  const pageTime = doc
    ? await sql`
        SELECT page, SUM(dwell_ms)::bigint AS total_ms, COUNT(DISTINCT session_id)::int AS viewers
        FROM page_dwell WHERE doc = ${doc} GROUP BY page ORDER BY page`
    : await sql`
        SELECT page, SUM(dwell_ms)::bigint AS total_ms, COUNT(DISTINCT session_id)::int AS viewers
        FROM page_dwell GROUP BY page ORDER BY page`;

  return {
    kpi: kpi as any,
    byDoc: byDoc as any[],
    recent: recent as unknown as Session[],
    funnel: funnel as any[],
    pageTime: pageTime as any[],
  };
}

const docLabel = (d: string | null) => (d ? d : "(기본/미지정)");

export default async function StatsPage({
  searchParams,
}: {
  searchParams?: { doc?: string };
}) {
  const docFilter = searchParams?.doc ? decodeURIComponent(searchParams.doc) : null;
  let data;
  try {
    data = await getData(docFilter);
  } catch (e) {
    return (
      <main style={{ padding: 32, fontFamily: "system-ui", color: "#111" }}>
        <h1>통계</h1>
        <p style={{ color: "#c00" }}>
          데이터베이스에 연결할 수 없습니다. Vercel Postgres(POSTGRES_URL) 환경변수를
          확인하세요.
        </p>
        <pre style={{ color: "#888", fontSize: 12 }}>{String(e)}</pre>
      </main>
    );
  }

  const { kpi, byDoc, recent, funnel, pageTime } = data;
  const maxReached = Math.max(1, ...funnel.map((f: any) => Number(f.reached)));
  const maxPageMs = Math.max(1, ...pageTime.map((p: any) => Number(p.total_ms)));
  const multiDoc = byDoc.length > 1;

  return (
    <main style={S.main}>
      <h1 style={{ fontSize: 22, marginBottom: 4 }}>📊 포트폴리오 방문 통계</h1>
      <p style={{ color: "#888", fontSize: 13, marginBottom: 16 }}>
        {docFilter ? (
          <>
            문서 <b>{docFilter}</b> 기준 ·{" "}
            <a href="/stats" style={{ color: "#3b82f6" }}>
              전체 보기
            </a>
          </>
        ) : (
          <>전체 문서 합산 · 자동 새로고침 없음</>
        )}
      </p>

      {/* 문서별 요약 */}
      {byDoc.length > 0 && (
        <section style={{ ...S.card, marginBottom: 20 }}>
          <h2 style={S.h2}>문서별 요약</h2>
          <div style={{ overflowX: "auto" }}>
            <table style={S.table}>
              <thead>
                <tr>
                  <th style={S.th}>문서</th>
                  <th style={S.th}>세션</th>
                  <th style={S.th}>순방문</th>
                  <th style={S.th}>평균체류</th>
                  <th style={S.th}>평균진행</th>
                  <th style={S.th}>최근</th>
                </tr>
              </thead>
              <tbody>
                {byDoc.map((d: any) => (
                  <tr key={d.doc ?? "_"}>
                    <td style={S.td}>
                      {d.doc ? (
                        <a
                          href={`/stats?doc=${encodeURIComponent(d.doc)}`}
                          style={{ color: "#3b82f6" }}
                        >
                          {d.doc}
                        </a>
                      ) : (
                        docLabel(d.doc)
                      )}
                    </td>
                    <td style={S.td}>{d.sessions}</td>
                    <td style={S.td}>{d.visitors}</td>
                    <td style={S.td}>{fmtDuration(Number(d.avg_active_ms))}</td>
                    <td style={S.td}>{d.avg_scroll}%</td>
                    <td style={S.td}>{d.last_at ? fmtDate(d.last_at) : "-"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      <section style={S.kpiGrid}>
        <Kpi label="순 방문자" value={String(kpi.visitors)} />
        <Kpi label="총 세션(열람)" value={String(kpi.sessions)} />
        <Kpi label="재방문 세션" value={String(kpi.returning_sessions)} />
        <Kpi label="평균 체류시간" value={fmtDuration(Number(kpi.avg_active_ms))} />
        <Kpi label="평균 진행률" value={`${kpi.avg_scroll}%`} />
      </section>

      {multiDoc && !docFilter && (
        <p style={{ color: "#b45309", fontSize: 12, margin: "4px 0 12px" }}>
          ※ 아래 페이지별 그래프는 여러 문서가 합산돼 있어요. 정확히 보려면 위 표에서
          문서를 선택하세요.
        </p>
      )}

      <div style={S.cols}>
        <section style={S.card}>
          <h2 style={S.h2}>페이지 도달률 (funnel)</h2>
          {funnel.length === 0 && <Empty />}
          {funnel.map((f: any) => (
            <Bar
              key={f.page}
              label={`p.${f.page}`}
              value={`${f.reached}명`}
              pct={(Number(f.reached) / maxReached) * 100}
              color="#3b82f6"
            />
          ))}
        </section>

        <section style={S.card}>
          <h2 style={S.h2}>페이지별 머문 시간</h2>
          {pageTime.length === 0 && <Empty />}
          {pageTime.map((p: any) => (
            <Bar
              key={p.page}
              label={`p.${p.page}`}
              value={fmtDuration(Number(p.total_ms))}
              pct={(Number(p.total_ms) / maxPageMs) * 100}
              color="#10b981"
            />
          ))}
        </section>
      </div>

      <section style={{ ...S.card, marginTop: 20 }}>
        <h2 style={S.h2}>최근 방문 (최대 100건)</h2>
        {recent.length === 0 && <Empty />}
        {recent.length > 0 && (
          <div style={{ overflowX: "auto" }}>
            <table style={S.table}>
              <thead>
                <tr>
                  <th style={S.th}>시각</th>
                  <th style={S.th}>문서</th>
                  <th style={S.th}>방문자</th>
                  <th style={S.th}>방문#</th>
                  <th style={S.th}>체류</th>
                  <th style={S.th}>진행률</th>
                  <th style={S.th}>도달</th>
                  <th style={S.th}>국가</th>
                  <th style={S.th}>유입</th>
                  <th style={S.th}>기기</th>
                </tr>
              </thead>
              <tbody>
                {recent.map((s) => (
                  <tr key={s.id}>
                    <td style={S.td}>{fmtDate(s.started_at)}</td>
                    <td style={S.td}>{docLabel(s.doc)}</td>
                    <td style={S.td} title={s.visitor_id}>
                      {s.visitor_id?.slice(0, 6)}
                    </td>
                    <td style={S.td}>{s.visit_number}</td>
                    <td style={S.td}>{fmtDuration(Number(s.active_ms))}</td>
                    <td style={S.td}>{s.max_scroll_pct}%</td>
                    <td style={S.td}>
                      {s.max_page}/{s.num_pages || "?"}
                    </td>
                    <td style={S.td}>{s.country || "-"}</td>
                    <td style={S.td} title={s.referrer || ""}>
                      {refLabel(s.referrer)}
                    </td>
                    <td style={S.td}>{deviceLabel(s.user_agent)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </main>
  );
}

function refLabel(ref: string | null): string {
  if (!ref) return "직접";
  try {
    return new URL(ref).hostname;
  } catch {
    return ref.slice(0, 20);
  }
}

function deviceLabel(ua: string | null): string {
  if (!ua) return "-";
  if (/Mobile|Android|iPhone/i.test(ua)) return "📱 모바일";
  if (/iPad|Tablet/i.test(ua)) return "📱 태블릿";
  return "💻 PC";
}

function Kpi({ label, value }: { label: string; value: string }) {
  return (
    <div style={S.kpi}>
      <div style={{ fontSize: 24, fontWeight: 700 }}>{value}</div>
      <div style={{ fontSize: 12, color: "#888", marginTop: 2 }}>{label}</div>
    </div>
  );
}

function Bar({
  label,
  value,
  pct,
  color,
}: {
  label: string;
  value: string;
  pct: number;
  color: string;
}) {
  return (
    <div style={{ display: "flex", alignItems: "center", gap: 8, margin: "4px 0" }}>
      <span style={{ width: 40, fontSize: 12, color: "#666", flexShrink: 0 }}>
        {label}
      </span>
      <div style={{ flex: 1, background: "#f0f0f0", borderRadius: 4, height: 18 }}>
        <div
          style={{
            width: `${Math.max(2, pct)}%`,
            background: color,
            height: "100%",
            borderRadius: 4,
          }}
        />
      </div>
      <span style={{ width: 70, fontSize: 12, color: "#444", textAlign: "right" }}>
        {value}
      </span>
    </div>
  );
}

function Empty() {
  return <p style={{ color: "#aaa", fontSize: 13 }}>아직 데이터가 없습니다.</p>;
}

const S: Record<string, React.CSSProperties> = {
  main: {
    maxWidth: 1000,
    margin: "0 auto",
    padding: "32px 20px 64px",
    fontFamily: "system-ui, sans-serif",
    color: "#111",
    background: "#fff",
    minHeight: "100dvh",
  },
  kpiGrid: {
    display: "grid",
    gridTemplateColumns: "repeat(auto-fit, minmax(140px, 1fr))",
    gap: 12,
    marginBottom: 24,
  },
  kpi: {
    background: "#fafafa",
    border: "1px solid #eee",
    borderRadius: 10,
    padding: "16px 18px",
  },
  cols: {
    display: "grid",
    gridTemplateColumns: "repeat(auto-fit, minmax(300px, 1fr))",
    gap: 20,
  },
  card: {
    background: "#fff",
    border: "1px solid #eee",
    borderRadius: 10,
    padding: 18,
  },
  h2: { fontSize: 15, marginBottom: 12 },
  table: { width: "100%", borderCollapse: "collapse", fontSize: 12 },
  th: {
    textAlign: "left",
    padding: "8px 10px",
    borderBottom: "2px solid #eee",
    color: "#888",
    whiteSpace: "nowrap",
  },
  td: {
    padding: "8px 10px",
    borderBottom: "1px solid #f3f3f3",
    whiteSpace: "nowrap",
  },
};
