"use client";

import { useCallback, useEffect, useState } from "react";
import { upload as blobUpload } from "@vercel/blob/client";
import type { PdfItem } from "./lib/pdfs";

// 서버(safeName)와 동일 규칙: 경로 제거·공백 정리·.pdf 보장
function safeName(raw: string): string {
  let n = raw.split(/[/\\]/).pop() || "file.pdf";
  n = n.replace(/\s+/g, "_").replace(/[^\p{L}\p{N}._-]/gu, "");
  if (!/\.pdf$/i.test(n)) n += ".pdf";
  if (n === ".pdf") n = "file.pdf";
  return n;
}

export default function EditConsole({
  initial,
  token,
  siteUrl,
  blobConfigured,
}: {
  initial: PdfItem[];
  token: string;
  siteUrl: string;
  blobConfigured: boolean;
}) {
  const [pdfs, setPdfs] = useState<PdfItem[]>(initial);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");
  const [drag, setDrag] = useState(false);
  const [customName, setCustomName] = useState("");
  const [origin, setOrigin] = useState(siteUrl);

  // 배포 도메인 우선, 없으면 현재 접속 주소
  useEffect(() => {
    if (!siteUrl) setOrigin(window.location.origin);
  }, [siteUrl]);

  const headers = { "x-upload-token": token };

  const upload = useCallback(
    async (files: FileList | File[]) => {
      const list = Array.from(files).filter((f) => /\.pdf$/i.test(f.name));
      if (!list.length) return setMsg("PDF 파일만 올릴 수 있어요.");
      if (!blobConfigured)
        return setMsg("⚠ Vercel Blob이 연결돼 있지 않아요 (BLOB_READ_WRITE_TOKEN).");
      setBusy(true);
      setMsg(`업로드 중… (${list.length}개)`);
      try {
        const saved: string[] = [];
        for (const f of list) {
          const base =
            customName.trim() && list.length === 1 ? customName.trim() : f.name;
          const name = safeName(base);
          // 브라우저 → Blob 직접 업로드 (서버리스 4.5MB 제한 우회)
          await blobUpload(`pdfs/${name}`, f, {
            access: "public",
            handleUploadUrl: "/api/upload",
            contentType: "application/pdf",
            clientPayload: token,
          });
          saved.push(name);
        }
        // 최신 목록 다시 불러오기
        const res = await fetch("/api/upload", { headers });
        const data = await res.json();
        if (data.pdfs) setPdfs(data.pdfs);
        setCustomName("");
        setMsg(`✓ ${saved.join(", ")} 업로드됨 — 바로 공유 가능`);
      } catch (e: any) {
        setMsg("⚠ " + (e?.message || "업로드 실패"));
      } finally {
        setBusy(false);
      }
    },
    [blobConfigured, token, customName],
  );

  const rename = useCallback(
    async (p: PdfItem) => {
      if (p.source !== "blob") {
        setMsg("‘고정’ 파일은 이름 변경이 안 돼요 — 원하는 이름으로 새로 업로드하세요.");
        return;
      }
      const input = prompt("새 링크 이름 (확장자 제외, 영문 권장):", p.slug);
      if (input == null) return;
      const newName = input.trim();
      if (!newName || newName === p.slug) return;
      setBusy(true);
      try {
        const res = await fetch("/api/upload", {
          method: "PATCH",
          headers: { ...headers, "Content-Type": "application/json" },
          body: JSON.stringify({ url: p.url, newName }),
        });
        const data = await res.json();
        if (!data.ok) throw new Error(data.error || "이름 변경 실패");
        setPdfs(data.pdfs);
        setMsg(`✓ 이름 변경됨 → ${newName}`);
      } catch (e: any) {
        setMsg("⚠ " + (e?.message || "이름 변경 실패"));
      } finally {
        setBusy(false);
      }
    },
    [token],
  );

  const remove = useCallback(
    async (p: PdfItem) => {
      if (p.source !== "blob") {
        setMsg("이 파일은 저장소(git)에 포함돼 있어요 — public/pdfs/ 에서 지우고 push 하세요.");
        return;
      }
      if (!confirm(`'${p.name}' 을(를) 삭제할까요?`)) return;
      setBusy(true);
      try {
        const res = await fetch("/api/upload", {
          method: "DELETE",
          headers: { ...headers, "Content-Type": "application/json" },
          body: JSON.stringify({ url: p.url }),
        });
        const data = await res.json();
        if (!data.ok) throw new Error(data.error || "삭제 실패");
        setPdfs(data.pdfs);
        setMsg(`✓ ${p.name} 삭제됨`);
      } catch (e: any) {
        setMsg("⚠ " + (e?.message || "삭제 실패"));
      } finally {
        setBusy(false);
      }
    },
    [token],
  );

  const linkFor = (slug: string) =>
    `${origin || ""}/${encodeURIComponent(slug)}`;

  const copy = useCallback((url: string) => {
    navigator.clipboard?.writeText(url).then(
      () => setMsg("✓ 링크 복사됨: " + url),
      () => setMsg("복사 실패 — 직접 복사: " + url),
    );
  }, []);

  return (
    <main style={S.main}>
      <header style={{ marginBottom: 16 }}>
        <h1 style={{ fontSize: 22 }}>📁 PDF 관리</h1>
        <p style={{ color: "#888", fontSize: 13, marginTop: 4 }}>
          업로드하면 클라우드(Vercel Blob)에 저장되어 <b>바로 공유</b>할 수 있어요. 따로
          배포(push)할 필요 없습니다.
        </p>
      </header>

      {!blobConfigured && (
        <div style={S.warn}>
          ⚠ Vercel Blob이 연결돼 있지 않아 업로드가 비활성화됩니다. Vercel → Storage →
          Blob 생성 후 <code>BLOB_READ_WRITE_TOKEN</code> 을 연결하세요. (아래 목록의 기존
          파일은 그대로 보입니다)
        </div>
      )}

      {/* 링크 이름 지정 (1개 업로드 시 적용) */}
      <div style={{ marginBottom: 10 }}>
        <input
          type="text"
          value={customName}
          onChange={(e) => setCustomName(e.target.value)}
          placeholder="링크 이름 (선택, 영문 권장) — 예: company-a  →  /company-a"
          disabled={busy || !blobConfigured}
          style={S.input}
        />
        <div style={{ color: "#999", fontSize: 12, marginTop: 4 }}>
          비워두면 파일명이 그대로 링크가 됩니다. 한 번에 1개 업로드할 때만 적용돼요.
        </div>
      </div>

      {/* 업로드 영역 */}
      <label
        onDragOver={(e) => {
          e.preventDefault();
          setDrag(true);
        }}
        onDragLeave={() => setDrag(false)}
        onDrop={(e) => {
          e.preventDefault();
          setDrag(false);
          if (e.dataTransfer.files?.length) upload(e.dataTransfer.files);
        }}
        style={{
          ...S.drop,
          ...(drag ? S.dropActive : {}),
          ...(busy || !blobConfigured ? { opacity: 0.6, cursor: "not-allowed" } : {}),
        }}
      >
        <input
          type="file"
          accept="application/pdf,.pdf"
          multiple
          hidden
          disabled={busy || !blobConfigured}
          onChange={(e) => e.target.files && upload(e.target.files)}
        />
        <div style={{ fontSize: 32, marginBottom: 6 }}>⬆️</div>
        <div style={{ fontWeight: 600 }}>여기로 PDF를 끌어다 놓거나 클릭해서 선택</div>
        <div style={{ color: "#999", fontSize: 12, marginTop: 4 }}>
          여러 개 동시 가능 · 최대 100MB
        </div>
      </label>

      {msg && <div style={S.msg}>{msg}</div>}

      <h2 style={{ fontSize: 15, margin: "24px 0 10px" }}>
        등록된 PDF ({pdfs.length})
      </h2>
      {pdfs.length === 0 && (
        <p style={{ color: "#aaa", fontSize: 14 }}>아직 없습니다. 위에서 추가하세요.</p>
      )}
      <ul style={{ listStyle: "none", display: "grid", gap: 10, padding: 0 }}>
        {pdfs.map((p) => (
          <li key={p.slug} style={S.card}>
            <div style={{ minWidth: 0, flex: 1 }}>
              <div style={{ fontWeight: 600, wordBreak: "break-all" }}>
                {p.name}{" "}
                <span style={S.tag}>{p.source === "blob" ? "업로드" : "고정"}</span>
              </div>
              <div style={S.link}>{linkFor(p.slug)}</div>
              <div style={{ color: "#999", fontSize: 12 }}>{p.sizeMB} MB</div>
            </div>
            <div style={{ display: "flex", gap: 6, flexShrink: 0 }}>
              <button style={S.btn} onClick={() => copy(linkFor(p.slug))}>
                링크 복사
              </button>
              <a
                style={{ ...S.btn, textDecoration: "none" }}
                href={`/${encodeURIComponent(p.slug)}`}
                target="_blank"
                rel="noreferrer"
              >
                열기
              </a>
              {p.source === "blob" && (
                <>
                  <button style={S.btn} disabled={busy} onClick={() => rename(p)}>
                    이름변경
                  </button>
                  <button
                    style={{ ...S.btn, ...S.del }}
                    disabled={busy}
                    onClick={() => remove(p)}
                  >
                    삭제
                  </button>
                </>
              )}
            </div>
          </li>
        ))}
      </ul>

      <footer style={{ marginTop: 28, color: "#999", fontSize: 13 }}>
        통계 보기:{" "}
        <a href="/stats" style={{ color: "#3b82f6" }}>
          /stats
        </a>
      </footer>
    </main>
  );
}

const S: Record<string, React.CSSProperties> = {
  main: {
    maxWidth: 760,
    margin: "0 auto",
    padding: "32px 20px 64px",
    fontFamily: "system-ui, sans-serif",
    color: "#111",
    background: "#fff",
    minHeight: "100dvh",
  },
  warn: {
    background: "#fff7ed",
    border: "1px solid #fed7aa",
    color: "#9a3412",
    fontSize: 13,
    padding: "10px 12px",
    borderRadius: 8,
    marginBottom: 14,
    lineHeight: 1.5,
  },
  drop: {
    display: "block",
    border: "2px dashed #cbd5e1",
    borderRadius: 12,
    padding: "32px 20px",
    textAlign: "center",
    cursor: "pointer",
    background: "#fafafa",
    transition: "all 0.15s",
  },
  dropActive: { borderColor: "#3b82f6", background: "#eff6ff" },
  input: {
    width: "100%",
    fontSize: 14,
    padding: "10px 12px",
    borderRadius: 8,
    border: "1px solid #d1d5db",
    boxSizing: "border-box",
  },
  msg: {
    marginTop: 12,
    fontSize: 13,
    color: "#334155",
    background: "#f1f5f9",
    padding: "8px 12px",
    borderRadius: 8,
    wordBreak: "break-all",
  },
  card: {
    display: "flex",
    alignItems: "center",
    gap: 12,
    border: "1px solid #eee",
    borderRadius: 10,
    padding: 14,
  },
  tag: {
    fontSize: 11,
    color: "#64748b",
    background: "#f1f5f9",
    borderRadius: 6,
    padding: "1px 6px",
    marginLeft: 4,
    verticalAlign: "middle",
  },
  link: {
    fontSize: 12,
    color: "#3b82f6",
    margin: "2px 0",
    wordBreak: "break-all",
    fontFamily: "ui-monospace, monospace",
  },
  btn: {
    fontSize: 13,
    padding: "6px 12px",
    borderRadius: 8,
    border: "1px solid #d1d5db",
    background: "#fff",
    color: "#111",
    cursor: "pointer",
    whiteSpace: "nowrap",
  },
  del: { borderColor: "#fecaca", color: "#dc2626" },
};
