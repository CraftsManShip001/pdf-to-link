import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";

// /stats, /edit 경로를 Basic Auth 로 보호한다.
// 환경변수: STATS_USER(기본 admin), STATS_PASSWORD(필수)
export function middleware(req: NextRequest) {
  const password = process.env.STATS_PASSWORD;

  // 비밀번호 미설정 시 접근 차단(실수로 공개되는 것 방지)
  if (!password) {
    return new NextResponse("STATS_PASSWORD 환경변수가 설정되지 않았습니다.", {
      status: 503,
    });
  }

  const user = process.env.STATS_USER || "admin";
  const header = req.headers.get("authorization") || "";

  if (header.startsWith("Basic ")) {
    try {
      const decoded = atob(header.slice(6));
      const idx = decoded.indexOf(":");
      const u = decoded.slice(0, idx);
      const p = decoded.slice(idx + 1);
      if (u === user && p === password) {
        return NextResponse.next();
      }
    } catch {
      /* fallthrough */
    }
  }

  return new NextResponse("Authentication required", {
    status: 401,
    headers: { "WWW-Authenticate": 'Basic realm="stats", charset="UTF-8"' },
  });
}

export const config = {
  matcher: ["/stats/:path*", "/edit/:path*"],
};
