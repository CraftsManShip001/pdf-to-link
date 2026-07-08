import { put, del } from "@vercel/blob";
import { handleUpload, type HandleUploadBody } from "@vercel/blob/client";
import { NextResponse } from "next/server";
import { listPdfs } from "@/app/lib/pdfs";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const MAX_BYTES = 100 * 1024 * 1024; // 100MB

function authToken() {
  return process.env.UPLOAD_TOKEN || process.env.STATS_PASSWORD || "";
}

// /edit (Basic Auth 보호) 에서 전달한 토큰으로 검증
function checkAuth(req: Request) {
  const expected = authToken();
  if (!expected) {
    return NextResponse.json(
      { ok: false, error: "UPLOAD_TOKEN(또는 STATS_PASSWORD)이 설정되지 않았습니다." },
      { status: 503 },
    );
  }
  const got = req.headers.get("x-upload-token");
  if (got !== expected) {
    return NextResponse.json({ ok: false, error: "인증 실패" }, { status: 401 });
  }
  return null;
}

function blobConfigured() {
  return !!process.env.BLOB_READ_WRITE_TOKEN;
}

// 안전한 파일명: 경로 제거, 공백 정리, .pdf 보장
function safeName(raw: string): string {
  let n = raw.split(/[/\\]/).pop() || "file.pdf";
  n = n.replace(/\s+/g, "_").replace(/[^\p{L}\p{N}._-]/gu, "");
  if (!/\.pdf$/i.test(n)) n += ".pdf";
  if (n === ".pdf") n = "file.pdf";
  return n;
}

export async function GET(req: Request) {
  const denied = checkAuth(req);
  if (denied) return denied;
  return NextResponse.json({ ok: true, pdfs: await listPdfs() });
}

// 브라우저에서 Blob 으로 직접 업로드(client upload). 서버리스 4.5MB 본문 제한을 우회한다.
// 클라이언트가 upload(pathname, file, {handleUploadUrl:'/api/upload', clientPayload: token})
// 를 호출하면 여기서 토큰 검증 후 업로드 토큰을 발급한다.
export async function POST(req: Request) {
  const expected = authToken();
  if (!expected) {
    return NextResponse.json(
      { ok: false, error: "UPLOAD_TOKEN(또는 STATS_PASSWORD)이 설정되지 않았습니다." },
      { status: 503 },
    );
  }
  if (!blobConfigured()) {
    return NextResponse.json(
      { ok: false, error: "Vercel Blob이 연결되지 않았습니다 (BLOB_READ_WRITE_TOKEN)." },
      { status: 503 },
    );
  }

  const body = (await req.json()) as HandleUploadBody;
  try {
    const jsonResponse = await handleUpload({
      body,
      request: req,
      onBeforeGenerateToken: async (pathname, clientPayload) => {
        if (clientPayload !== expected) throw new Error("인증 실패");
        if (!pathname.startsWith("pdfs/") || !/\.pdf$/i.test(pathname)) {
          throw new Error("허용되지 않은 경로입니다.");
        }
        return {
          allowedContentTypes: ["application/pdf"],
          maximumSizeInBytes: MAX_BYTES,
          addRandomSuffix: false,
          allowOverwrite: true,
        };
      },
      onUploadCompleted: async () => {
        // 완료 웹훅(로컬에서는 호출 안 됨). 목록은 클라이언트가 GET 으로 갱신한다.
      },
    });
    return NextResponse.json(jsonResponse);
  } catch (e: any) {
    return NextResponse.json(
      { ok: false, error: e?.message || "업로드 실패" },
      { status: 400 },
    );
  }
}

// 업로드(Blob)된 파일의 링크 이름 변경: 새 이름으로 복사 후 기존 삭제
export async function PATCH(req: Request) {
  const denied = checkAuth(req);
  if (denied) return denied;
  if (!blobConfigured()) {
    return NextResponse.json(
      { ok: false, error: "Vercel Blob이 연결되지 않았습니다." },
      { status: 503 },
    );
  }

  let body: any;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ ok: false }, { status: 400 });
  }

  const url = String(body?.url || "");
  const newName = safeName(String(body?.newName || ""));
  if (!url || !newName || newName === "file.pdf") {
    return NextResponse.json({ ok: false, error: "이름이 필요합니다." }, { status: 400 });
  }

  try {
    const res = await fetch(url);
    if (!res.ok) throw new Error("원본을 가져오지 못했습니다.");
    const data = await res.arrayBuffer();
    await put(`pdfs/${newName}`, Buffer.from(data), {
      access: "public",
      addRandomSuffix: false,
      allowOverwrite: true,
      contentType: "application/pdf",
    });
    const oldBase = url.split("/").pop() || "";
    if (decodeURIComponent(oldBase).toLowerCase() !== newName.toLowerCase()) {
      await del(url);
    }
  } catch (e: any) {
    return NextResponse.json(
      { ok: false, error: e?.message || "이름 변경 실패" },
      { status: 500 },
    );
  }
  return NextResponse.json({ ok: true, pdfs: await listPdfs() });
}

export async function DELETE(req: Request) {
  const denied = checkAuth(req);
  if (denied) return denied;

  let body: any;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ ok: false }, { status: 400 });
  }

  const url = String(body?.url || "");
  if (!url) {
    return NextResponse.json(
      { ok: false, error: "삭제는 업로드한(Blob) 파일만 가능합니다." },
      { status: 400 },
    );
  }
  try {
    await del(url);
  } catch {
    return NextResponse.json({ ok: false, error: "삭제 실패" }, { status: 500 });
  }
  return NextResponse.json({ ok: true, pdfs: await listPdfs() });
}
