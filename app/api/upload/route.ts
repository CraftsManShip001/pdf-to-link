import { put, del } from "@vercel/blob";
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

export async function POST(req: Request) {
  const denied = checkAuth(req);
  if (denied) return denied;
  if (!blobConfigured()) {
    return NextResponse.json(
      { ok: false, error: "Vercel Blob이 연결되지 않았습니다 (BLOB_READ_WRITE_TOKEN)." },
      { status: 503 },
    );
  }

  let form: FormData;
  try {
    form = await req.formData();
  } catch {
    return NextResponse.json({ ok: false, error: "잘못된 요청" }, { status: 400 });
  }

  const files = form.getAll("file").filter((f): f is File => f instanceof File);
  if (!files.length) {
    return NextResponse.json({ ok: false, error: "파일이 없습니다." }, { status: 400 });
  }

  // 파일이 1개일 때만 원하는 링크 이름을 적용 (여러 개면 각자 파일명 사용)
  const desired = String(form.get("name") || "").trim();

  const saved: string[] = [];
  for (const file of files) {
    if (!/\.pdf$/i.test(file.name) && file.type !== "application/pdf") {
      return NextResponse.json(
        { ok: false, error: `PDF만 업로드할 수 있습니다: ${file.name}` },
        { status: 400 },
      );
    }
    if (file.size > MAX_BYTES) {
      return NextResponse.json(
        { ok: false, error: `파일이 너무 큽니다(>100MB): ${file.name}` },
        { status: 400 },
      );
    }
    const name = safeName(desired && files.length === 1 ? desired : file.name);
    await put(`pdfs/${name}`, file, {
      access: "public",
      addRandomSuffix: false,
      allowOverwrite: true,
      contentType: "application/pdf",
    });
    saved.push(name);
  }

  return NextResponse.json({ ok: true, saved, pdfs: await listPdfs() });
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
