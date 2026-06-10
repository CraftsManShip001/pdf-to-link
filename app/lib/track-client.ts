// 방문자 추적 클라이언트.
// - 방문자 식별(localStorage) + 재방문 횟수
// - 세션별 탭 활성 체류시간(보이고 포커스 있을 때만 누적)
// - 최대 스크롤 %, 최대 도달 페이지
// - 페이지별 머문 시간(page_dwell)
// 모든 이벤트는 /api/track 으로 전송. 페이지 이탈 시 sendBeacon 으로 마지막 flush.

const ENDPOINT = "/api/track";
const HEARTBEAT_MS = 5000;

function uuid(): string {
  if (typeof crypto !== "undefined" && crypto.randomUUID) return crypto.randomUUID();
  return "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    const v = c === "x" ? r : (r & 0x3) | 0x8;
    return v.toString(16);
  });
}

function getVisitor(): { visitorId: string; visitNumber: number } {
  let visitorId = "";
  let visitNumber = 1;
  try {
    visitorId = localStorage.getItem("pf_visitor") || "";
    if (!visitorId) {
      visitorId = uuid();
      localStorage.setItem("pf_visitor", visitorId);
    }
    visitNumber = parseInt(localStorage.getItem("pf_visits") || "0", 10) + 1;
    localStorage.setItem("pf_visits", String(visitNumber));
  } catch {
    visitorId = visitorId || uuid();
  }
  return { visitorId, visitNumber };
}

type StartPayload = {
  numPages?: number;
};

export class Tracker {
  private sessionId = uuid();
  private visitorId: string;
  private visitNumber: number;
  private doc: string;

  private activeMs = 0; // 아직 서버로 안 보낸 활성 시간 델타
  private lastTick = Date.now();
  private visible =
    typeof document !== "undefined" ? document.visibilityState === "visible" : true;

  private maxScrollPct = 0;
  private maxPage = 0;
  private currentPage = 1;
  private pageEnteredAt = Date.now();
  private numPages = 0;

  private timer: ReturnType<typeof setInterval> | null = null;
  private bound = false;

  constructor(doc = "") {
    this.doc = doc;
    const v = getVisitor();
    this.visitorId = v.visitorId;
    this.visitNumber = v.visitNumber;
  }

  private send(type: string, extra: Record<string, unknown> = {}, beacon = false) {
    const body = JSON.stringify({
      sessionId: this.sessionId,
      visitorId: this.visitorId,
      visitNumber: this.visitNumber,
      doc: this.doc,
      type,
      ...extra,
    });
    try {
      if (beacon && navigator.sendBeacon) {
        navigator.sendBeacon(ENDPOINT, new Blob([body], { type: "application/json" }));
      } else {
        fetch(ENDPOINT, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body,
          keepalive: true,
        }).catch(() => {});
      }
    } catch {
      /* noop */
    }
  }

  private accumulate() {
    const now = Date.now();
    if (this.visible) this.activeMs += now - this.lastTick;
    this.lastTick = now;
  }

  private flush(beacon = false) {
    this.accumulate();
    const delta = Math.round(this.activeMs);
    this.activeMs = 0;
    this.send(
      beacon ? "end" : "heartbeat",
      {
        activeMs: delta,
        maxScrollPct: this.maxScrollPct,
        maxPage: this.maxPage,
        numPages: this.numPages,
      },
      beacon,
    );
  }

  private onVisibility = () => {
    this.accumulate();
    this.visible = document.visibilityState === "visible";
    this.lastTick = Date.now();
  };

  private onPageHide = () => {
    this.flushPageDwell();
    this.flush(true);
  };

  private flushPageDwell() {
    const dwell = Date.now() - this.pageEnteredAt;
    if (dwell > 300 && this.currentPage > 0) {
      this.send("page", { page: this.currentPage, dwellMs: Math.round(dwell) });
    }
    this.pageEnteredAt = Date.now();
  }

  start({ numPages }: StartPayload = {}) {
    if (this.numPages === 0 && numPages) this.numPages = numPages;
    this.send("start", {
      numPages: this.numPages,
      referrer: typeof document !== "undefined" ? document.referrer : "",
      screen:
        typeof window !== "undefined"
          ? `${window.innerWidth}x${window.innerHeight}`
          : "",
    });

    if (!this.bound && typeof window !== "undefined") {
      this.bound = true;
      document.addEventListener("visibilitychange", this.onVisibility);
      window.addEventListener("pagehide", this.onPageHide);
      this.timer = setInterval(() => this.flush(false), HEARTBEAT_MS);
    }
  }

  setNumPages(n: number) {
    this.numPages = n;
  }

  reportScroll(pct: number) {
    const v = Math.max(0, Math.min(100, Math.round(pct)));
    if (v > this.maxScrollPct) this.maxScrollPct = v;
  }

  reportPage(page: number) {
    if (page === this.currentPage) return;
    this.flushPageDwell();
    this.currentPage = page;
    if (page > this.maxPage) this.maxPage = page;
  }

  stop() {
    if (this.timer) clearInterval(this.timer);
    if (this.bound) {
      document.removeEventListener("visibilitychange", this.onVisibility);
      window.removeEventListener("pagehide", this.onPageHide);
      this.bound = false;
    }
    this.flushPageDwell();
    this.flush(true);
  }
}
