import fs from "fs";
import path from "path";
import { list } from "@vercel/blob";

export type PdfItem = {
  slug: string; // URL 경로 (파일명에서 .pdf 제거)
  name: string; // 실제 파일명
  file: string; // 로드 경로 (로컬: /pdfs/..., Blob: 절대 URL)
  sizeMB: number;
  source: "local" | "blob";
  url?: string; // Blob 원본 URL (삭제용)
};

const DIR = path.join(process.cwd(), "public", "pdfs");

function stem(name: string) {
  return name.replace(/\.pdf$/i, "");
}

// 저장소에 커밋된 PDF (public/pdfs/*.pdf)
function listLocal(): PdfItem[] {
  try {
    return fs
      .readdirSync(DIR)
      .filter((f) => f.toLowerCase().endsWith(".pdf"))
      .map((f) => {
        const st = fs.statSync(path.join(DIR, f));
        return {
          slug: stem(f),
          name: f,
          file: "/pdfs/" + encodeURIComponent(f),
          sizeMB: +(st.size / 1048576).toFixed(1),
          source: "local" as const,
        };
      });
  } catch {
    return [];
  }
}

// Vercel Blob 에 업로드된 PDF (prefix: pdfs/)
async function listBlob(): Promise<PdfItem[]> {
  if (!process.env.BLOB_READ_WRITE_TOKEN) return [];
  try {
    const out: PdfItem[] = [];
    let cursor: string | undefined;
    do {
      const res = await list({ prefix: "pdfs/", cursor, limit: 1000 });
      for (const b of res.blobs) {
        const base = b.pathname.split("/").pop() || b.pathname;
        if (!base.toLowerCase().endsWith(".pdf")) continue;
        out.push({
          slug: stem(base),
          name: base,
          file: b.url,
          sizeMB: +(b.size / 1048576).toFixed(1),
          source: "blob",
          url: b.url,
        });
      }
      cursor = res.hasMore ? res.cursor : undefined;
    } while (cursor);
    return out;
  } catch {
    return [];
  }
}

export async function listPdfs(): Promise<PdfItem[]> {
  const [local, blob] = await Promise.all([
    Promise.resolve(listLocal()),
    listBlob(),
  ]);
  // slug 충돌 시 Blob(업로드된 최신본) 우선
  const map = new Map<string, PdfItem>();
  for (const p of local) map.set(p.slug, p);
  for (const p of blob) map.set(p.slug, p);
  return [...map.values()].sort((a, b) => a.name.localeCompare(b.name, "ko"));
}

export async function findPdf(slug: string): Promise<PdfItem | undefined> {
  return (await listPdfs()).find((p) => p.slug === slug);
}

// 루트(/)에서 보여줄 기본 PDF
export async function defaultPdf(): Promise<PdfItem | undefined> {
  const all = await listPdfs();
  if (!all.length) return undefined;
  if (process.env.PORTFOLIO_PDF) {
    const want = stem(process.env.PORTFOLIO_PDF.replace(/^\/+/, ""));
    const hit = all.find((p) => p.slug === want);
    if (hit) return hit;
  }
  return all[0];
}
