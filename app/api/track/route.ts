import { createHash } from "crypto";
import { NextResponse } from "next/server";
import { ensureSchema, getSql } from "@/app/lib/db";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function hashIp(req: Request): string | null {
  const fwd = req.headers.get("x-forwarded-for") || "";
  const ip = fwd.split(",")[0].trim();
  if (!ip) return null;
  const salt = process.env.TRACK_SALT || "portfolio-salt";
  return createHash("sha256").update(ip + salt).digest("hex").slice(0, 16);
}

function clampInt(v: unknown, min: number, max: number): number {
  const n = Math.round(Number(v) || 0);
  return Math.max(min, Math.min(max, n));
}

export async function POST(req: Request) {
  let body: any;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ ok: false }, { status: 400 });
  }

  const sessionId = String(body?.sessionId || "").slice(0, 64);
  const visitorId = String(body?.visitorId || "").slice(0, 64);
  const doc = String(body?.doc || "").slice(0, 200);
  const type = String(body?.type || "");
  if (!sessionId || !type) {
    return NextResponse.json({ ok: false }, { status: 400 });
  }

  try {
    await ensureSchema();
    const sql = getSql();

    if (type === "start") {
      const ua = (req.headers.get("user-agent") || "").slice(0, 400);
      const country = req.headers.get("x-vercel-ip-country") || null;
      const ipHash = hashIp(req);
      const referrer = String(body?.referrer || "").slice(0, 500);
      const screen = String(body?.screen || "").slice(0, 32);
      const visitNumber = clampInt(body?.visitNumber, 1, 100000);
      const numPages = clampInt(body?.numPages, 0, 10000);

      await sql`
        INSERT INTO sessions
          (id, visitor_id, visit_number, num_pages, user_agent, referrer, screen, ip_hash, country, doc)
        VALUES
          (${sessionId}, ${visitorId}, ${visitNumber}, ${numPages}, ${ua}, ${referrer}, ${screen}, ${ipHash}, ${country}, ${doc})
        ON CONFLICT (id) DO NOTHING
      `;
      return NextResponse.json({ ok: true });
    }

    if (type === "heartbeat" || type === "end") {
      const activeMs = clampInt(body?.activeMs, 0, 1000 * 60 * 60);
      const maxScrollPct = clampInt(body?.maxScrollPct, 0, 100);
      const maxPage = clampInt(body?.maxPage, 0, 10000);
      const numPages = clampInt(body?.numPages, 0, 10000);

      await sql`
        UPDATE sessions SET
          active_ms      = active_ms + ${activeMs},
          max_scroll_pct = GREATEST(max_scroll_pct, ${maxScrollPct}),
          max_page       = GREATEST(max_page, ${maxPage}),
          num_pages      = GREATEST(num_pages, ${numPages}),
          last_seen_at   = now()
        WHERE id = ${sessionId}
      `;
      return NextResponse.json({ ok: true });
    }

    if (type === "page") {
      const page = clampInt(body?.page, 1, 10000);
      const dwellMs = clampInt(body?.dwellMs, 0, 1000 * 60 * 60);
      if (dwellMs > 0) {
        await sql`
          INSERT INTO page_dwell (session_id, page, dwell_ms, doc)
          VALUES (${sessionId}, ${page}, ${dwellMs}, ${doc})
        `;
      }
      return NextResponse.json({ ok: true });
    }

    return NextResponse.json({ ok: false }, { status: 400 });
  } catch (e) {
    console.error("track error", e);
    return NextResponse.json({ ok: false }, { status: 500 });
  }
}
