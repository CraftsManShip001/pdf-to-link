"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Document, Page, pdfjs } from "react-pdf";
import "react-pdf/dist/Page/AnnotationLayer.css";
import "react-pdf/dist/Page/TextLayer.css";
import { Tracker } from "./lib/track-client";

// 워커는 scripts/copy-worker.mjs 가 public/ 으로 복사한다 (predev/prebuild).
pdfjs.GlobalWorkerOptions.workerSrc = "/pdf.worker.min.mjs";

const PAD = 24; // 페이지 주변 여백
const BOTTOM = 56; // 하단 컨트롤 영역 높이

// 속도 개선은 PDF 자체를 linearize(웹 최적화) + 이미지 다운샘플(21MB→7.7MB)로 달성.
// pdf.js 기본 스트리밍이 linearized 파일의 첫 페이지를 먼저 받아 빠르게 표시한다.

export default function PdfViewer({
  file,
  docSlug = "",
}: {
  file: string;
  docSlug?: string;
}) {
  const [pdf, setPdf] = useState<any>(null);
  const [numPages, setNumPages] = useState(0);
  const [pageNumber, setPageNumber] = useState(1);
  const [ratio, setRatio] = useState(16 / 9); // 페이지 가로/세로 비
  const [box, setBox] = useState({ w: 0, h: 0 });
  const [progress, setProgress] = useState(0);
  const [error, setError] = useState(false);

  const wrapRef = useRef<HTMLDivElement>(null);
  const trackerRef = useRef<Tracker | null>(null);
  const touchX = useRef<number | null>(null);

  // 트래커 시작/종료
  useEffect(() => {
    const t = new Tracker(docSlug);
    trackerRef.current = t;
    t.start();
    return () => t.stop();
  }, [docSlug]);

  // 가용 영역 측정
  useEffect(() => {
    const el = wrapRef.current;
    if (!el) return;
    const update = () => setBox({ w: el.clientWidth, h: el.clientHeight });
    update();
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // 최신 값을 콜백에서 안전하게 읽기 위한 ref (stale closure 방지 → 빠른 연타 정상 동작)
  const pageRef = useRef(1);
  const numPagesRef = useRef(0);

  const onDocLoad = useCallback((doc: any) => {
    setPdf(doc);
    setNumPages(doc.numPages);
    numPagesRef.current = doc.numPages;
    trackerRef.current?.setNumPages(doc.numPages);
    trackerRef.current?.reportPage(1);
  }, []);

  // 현재 페이지의 실제 비율을 가져와 화면에 꽉 맞춤
  useEffect(() => {
    if (!pdf) return;
    let cancelled = false;
    pdf.getPage(pageNumber).then((p: any) => {
      if (cancelled) return;
      const v = p.getViewport({ scale: 1 });
      if (v.height > 0) setRatio(v.width / v.height);
    });
    return () => {
      cancelled = true;
    };
  }, [pdf, pageNumber]);

  const goto = useCallback((n: number) => {
    const total = numPagesRef.current;
    const target = Math.max(1, Math.min(total || 1, n));
    if (target === pageRef.current) return;
    pageRef.current = target;
    setPageNumber(target);
    trackerRef.current?.reportPage(target);
    if (total) trackerRef.current?.reportScroll((target / total) * 100);
  }, []);

  const prev = useCallback(() => goto(pageRef.current - 1), [goto]);
  const next = useCallback(() => goto(pageRef.current + 1), [goto]);

  // 키보드 네비게이션
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (["ArrowRight", "ArrowDown", "PageDown", " "].includes(e.key)) {
        e.preventDefault();
        next();
      } else if (["ArrowLeft", "ArrowUp", "PageUp"].includes(e.key)) {
        e.preventDefault();
        prev();
      } else if (e.key === "Home") {
        goto(1);
      } else if (e.key === "End") {
        goto(numPages);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [next, prev, goto, numPages]);

  // 모바일 스와이프
  const onTouchStart = (e: React.TouchEvent) => {
    touchX.current = e.touches[0].clientX;
  };
  const onTouchEnd = (e: React.TouchEvent) => {
    if (touchX.current == null) return;
    const dx = e.changedTouches[0].clientX - touchX.current;
    touchX.current = null;
    if (Math.abs(dx) > 50) (dx < 0 ? next : prev)();
  };

  // 페이지 렌더 너비: 가로/세로 둘 다 화면 안에 들어오도록
  const availW = Math.max(0, box.w - PAD * 2);
  const availH = Math.max(0, box.h - PAD * 2 - BOTTOM);
  const width = Math.max(0, Math.min(availW, availH * ratio));

  if (error) {
    return (
      <div style={S.center}>
        <p>PDF를 불러올 수 없습니다.</p>
      </div>
    );
  }

  return (
    <div
      ref={wrapRef}
      style={S.wrap}
      onTouchStart={onTouchStart}
      onTouchEnd={onTouchEnd}
    >
      <Document
        file={file}
        onLoadSuccess={onDocLoad}
        onLoadProgress={({ loaded, total }) =>
          setProgress(total ? Math.min(100, Math.round((loaded / total) * 100)) : 0)
        }
        onLoadError={() => setError(true)}
        loading={
          <div style={S.loading}>
            불러오는 중{progress ? ` … ${progress}%` : "…"}
          </div>
        }
        error={<div style={S.loading}>PDF를 불러올 수 없습니다.</div>}
      >
        {width > 0 && (
          <>
            <div style={S.pageStage}>
              <Page
                key={pageNumber}
                pageNumber={pageNumber}
                width={width}
                renderAnnotationLayer={false}
                renderTextLayer={false}
                loading={<div style={{ ...S.loading, width }}>…</div>}
              />
            </div>
            {/* 다음 페이지 1장 미리 렌더(지연 로딩 + 넘김 체감속도) */}
            {pageNumber < numPages && (
              <div style={S.preload} aria-hidden>
                <Page
                  key={`pre-${pageNumber + 1}`}
                  pageNumber={pageNumber + 1}
                  width={width}
                  renderAnnotationLayer={false}
                  renderTextLayer={false}
                  loading=""
                />
              </div>
            )}
          </>
        )}
      </Document>

      {/* 좌/우 클릭 영역 */}
      <button
        aria-label="이전 페이지"
        onClick={prev}
        disabled={pageNumber <= 1}
        style={{ ...S.zone, left: 0 }}
      />
      <button
        aria-label="다음 페이지"
        onClick={next}
        disabled={pageNumber >= numPages}
        style={{ ...S.zone, right: 0 }}
      />

      {/* 좌/우 화살표 */}
      {pageNumber > 1 && (
        <button aria-label="이전" onClick={prev} style={{ ...S.arrow, left: 16 }}>
          ‹
        </button>
      )}
      {numPages > 0 && pageNumber < numPages && (
        <button aria-label="다음" onClick={next} style={{ ...S.arrow, right: 16 }}>
          ›
        </button>
      )}

      {/* 하단 페이지 표시 */}
      {numPages > 0 && (
        <div style={S.counter}>
          {pageNumber} / {numPages}
        </div>
      )}
    </div>
  );
}

const S: Record<string, React.CSSProperties> = {
  wrap: {
    position: "relative",
    height: "100dvh",
    width: "100%",
    overflow: "hidden",
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    paddingBottom: BOTTOM,
    userSelect: "none",
    touchAction: "pan-y",
  },
  pageStage: {
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    boxShadow: "0 8px 40px rgba(0,0,0,0.4)",
  },
  preload: {
    position: "absolute",
    width: 1,
    height: 1,
    overflow: "hidden",
    opacity: 0,
    pointerEvents: "none",
    left: -9999,
  },
  zone: {
    position: "absolute",
    top: 0,
    bottom: BOTTOM,
    width: "28%",
    background: "transparent",
    border: "none",
    cursor: "pointer",
    padding: 0,
    zIndex: 5,
  },
  arrow: {
    position: "absolute",
    top: "50%",
    transform: "translateY(-50%)",
    width: 44,
    height: 64,
    borderRadius: 8,
    border: "none",
    background: "rgba(0,0,0,0.35)",
    color: "#fff",
    fontSize: 32,
    lineHeight: 1,
    cursor: "pointer",
    zIndex: 10,
    display: "grid",
    placeItems: "center",
    transition: "background 0.15s",
  },
  counter: {
    position: "absolute",
    bottom: 14,
    left: "50%",
    transform: "translateX(-50%)",
    background: "rgba(0,0,0,0.55)",
    color: "#fff",
    fontSize: 13,
    padding: "6px 14px",
    borderRadius: 20,
    zIndex: 10,
    letterSpacing: 0.5,
  },
  center: { height: "100dvh", display: "grid", placeItems: "center", color: "#ddd" },
  loading: { color: "#ddd", textAlign: "center", padding: 40 },
};
