// Tactical Player — opt-in real-device frame-cadence probe for owner testing.
//
// Active ONLY in builds that include Tactical Player AND only when the page URL carries `?tpstats`
// (loaded as a separate lazy chunk, so normal sessions never download or run it). It adds no stored data and
// touches no board state. It measures requestAnimationFrame cadence of the page — a proxy for rendered-frame
// pacing on the device — NOT GPU time. Idle boards still tick at the display rate, so record while orbiting
// the camera or playing a phase. Results are measurements; how the app *feels* is owner feedback.
import type { TacticalPlayerController } from "./tacticalPlayerController";

export type FrameSummary = {
  frames: number;
  seconds: number;
  fpsAvg: number;
  p50Ms: number;
  p95Ms: number;
  p99Ms: number;
  maxMs: number;
  over33Pct: number;
  over50Count: number;
  over100Count: number;
};

const pct = (sorted: number[], q: number): number => {
  if (sorted.length === 0) return 0;
  const i = Math.min(sorted.length - 1, Math.max(0, Math.ceil(q * sorted.length) - 1));
  return sorted[i];
};
const r1 = (n: number): number => Math.round(n * 10) / 10;

/** Frame-to-frame deltas (ms) → summary. Pure; unit-tested. */
export function summariseFrameTimes(deltasMs: readonly number[]): FrameSummary {
  const d = deltasMs.filter((x) => Number.isFinite(x) && x > 0);
  if (d.length === 0) return { frames: 0, seconds: 0, fpsAvg: 0, p50Ms: 0, p95Ms: 0, p99Ms: 0, maxMs: 0, over33Pct: 0, over50Count: 0, over100Count: 0 };
  const total = d.reduce((a, b) => a + b, 0);
  const s = [...d].sort((a, b) => a - b);
  return {
    frames: d.length,
    seconds: r1(total / 1000),
    fpsAvg: r1((d.length / total) * 1000),
    p50Ms: r1(pct(s, 0.5)),
    p95Ms: r1(pct(s, 0.95)),
    p99Ms: r1(pct(s, 0.99)),
    maxMs: r1(s[s.length - 1]),
    over33Pct: r1((d.filter((x) => x > 33.4).length / d.length) * 100),
    over50Count: d.filter((x) => x > 50).length,
    over100Count: d.filter((x) => x > 100).length,
  };
}

type PerfMemory = { usedJSHeapSize: number; jsHeapSizeLimit: number };

function gpuRenderer(canvas: HTMLCanvasElement | null): string {
  try {
    const gl = (canvas?.getContext("webgl2") ?? canvas?.getContext("webgl")) as WebGLRenderingContext | null;
    if (!gl) return "unknown (no WebGL context)";
    const ext = gl.getExtension("WEBGL_debug_renderer_info");
    return ext ? String(gl.getParameter(ext.UNMASKED_RENDERER_WEBGL)) : String(gl.getParameter(gl.RENDERER));
  } catch {
    return "unknown";
  }
}

export type PerfProbeHost = {
  getCanvas: () => HTMLCanvasElement | null;
  controller: TacticalPlayerController;
};

/** Mounts the probe pill; returns a disposer. */
export function startTacticalPlayerPerfProbe(host: PerfProbeHost): () => void {
  if (typeof document === "undefined") return () => {};
  const RECORD_MS = 60_000;
  const ring: number[] = [];
  let recording: number[] | null = null;
  let recordStart = 0;
  let last = 0;
  let raf = 0;
  let disposed = false;
  let lastResult: { summary: FrameSummary; text: string } | null = null;

  const root = document.createElement("div");
  root.setAttribute("data-testid", "tp-perf-probe");
  Object.assign(root.style, {
    position: "fixed", top: "112px", left: "8px", zIndex: "99999", font: "11px/1.35 ui-monospace, monospace",
    color: "#e2e8f0", background: "rgba(8,15,26,0.88)", border: "1px solid #334155", borderRadius: "10px",
    padding: "6px 8px", maxWidth: "min(300px, 86vw)", touchAction: "manipulation",
  } as Partial<CSSStyleDeclaration>);
  const head = document.createElement("button");
  head.type = "button";
  Object.assign(head.style, { all: "unset", cursor: "pointer", fontWeight: "700", minHeight: "32px", display: "block" } as Partial<CSSStyleDeclaration>);
  const body = document.createElement("div");
  body.style.display = "none";
  const live = document.createElement("div");
  const btnRow = document.createElement("div");
  Object.assign(btnRow.style, { display: "flex", gap: "6px", margin: "6px 0 2px" } as Partial<CSSStyleDeclaration>);
  const mkBtn = (label: string): HTMLButtonElement => {
    const b = document.createElement("button");
    b.type = "button";
    b.textContent = label;
    Object.assign(b.style, { minHeight: "40px", flex: "1", borderRadius: "8px", border: "1px solid #475569", background: "#0f2a3a", color: "#e2e8f0", font: "inherit" } as Partial<CSSStyleDeclaration>);
    return b;
  };
  const recBtn = mkBtn("Record 60 s");
  const copyBtn = mkBtn("Copy report");
  const note = document.createElement("div");
  note.style.opacity = "0.75";
  note.textContent = "Tap PERF to collapse this, then orbit the camera or play a phase while recording. Frame cadence only — not GPU time.";
  const out = document.createElement("textarea");
  out.readOnly = true;
  Object.assign(out.style, { display: "none", width: "100%", height: "110px", marginTop: "6px", font: "inherit", background: "#0b1428", color: "#e2e8f0" } as Partial<CSSStyleDeclaration>);
  btnRow.append(recBtn, copyBtn);
  body.append(live, btnRow, note, out);
  root.append(head, body);
  document.body.appendChild(root);

  let open = false;
  const setOpen = (v: boolean) => { open = v; body.style.display = v ? "block" : "none"; };
  head.addEventListener("click", () => setOpen(!open));

  const env = () => {
    const snap = host.controller.getSnapshot();
    const mem = (performance as unknown as { memory?: PerfMemory }).memory;
    return {
      capturedAt: new Date().toISOString(),
      page: window.location.host + window.location.pathname,
      userAgent: navigator.userAgent,
      gpuRenderer: gpuRenderer(host.getCanvas()),
      devicePixelRatio: window.devicePixelRatio,
      viewport: `${window.innerWidth}x${window.innerHeight}`,
      screen: `${screen.width}x${screen.height}`,
      cores: navigator.hardwareConcurrency ?? null,
      deviceMemoryGB: (navigator as unknown as { deviceMemory?: number }).deviceMemory ?? null,
      jsHeapUsedMB: mem ? r1(mem.usedJSHeapSize / 1048576) : null,
      goalView: document.querySelector('[data-experimental="goal-view-quick-toggle"]')?.getAttribute("aria-label") ?? null,
      tacticalPlayer: { appearance: snap.prefs.appearance, size: snap.prefs.size, labels: snap.prefs.labels, arrows: snap.prefs.arrows, status: snap.status },
    };
  };

  const fmt = (s: FrameSummary): string =>
    `${s.fpsAvg} fps avg · p50 ${s.p50Ms} ms · p95 ${s.p95Ms} ms · max ${s.maxMs} ms · >33 ms ${s.over33Pct}%`;

  const render = () => {
    const recent = ring.slice(-180);
    const sum = summariseFrameTimes(recent);
    const snap = host.controller.getSnapshot();
    head.textContent = `PERF ${open ? "▾" : "▸"} ${sum.fpsAvg ? Math.round(sum.fpsAvg) + " fps" : "…"}${recording ? ` · REC ${Math.max(0, Math.ceil((RECORD_MS - (performance.now() - recordStart)) / 1000))}s` : ""}`;
    live.textContent = `${snap.prefs.appearance === "tacticalPlayer" ? "Tactical Player" : "Classic"} (${snap.status}) · last ~3 s: ${fmt(sum)}`;
  };

  const finish = () => {
    if (!recording) return;
    const summary = summariseFrameTimes(recording);
    recording = null;
    recBtn.textContent = "Record 60 s";
    const text = JSON.stringify({
      kind: "tactical-player-device-frame-cadence",
      note: "Measured: requestAnimationFrame cadence over the recording window (a rendered-frame pacing proxy, NOT GPU time). Owner feel/usability is reported separately.",
      environment: env(),
      recording: summary,
    }, null, 2);
    lastResult = { summary, text };
    out.value = text;
    out.style.display = "block";
    setOpen(true);
  };

  recBtn.addEventListener("click", () => {
    if (recording) { finish(); return; }
    recording = [];
    recordStart = performance.now();
    recBtn.textContent = "Stop";
  });
  copyBtn.addEventListener("click", async () => {
    const text = lastResult?.text ?? JSON.stringify({ environment: env(), live: summariseFrameTimes(ring.slice(-300)) }, null, 2);
    out.value = text;
    out.style.display = "block";
    try {
      await navigator.clipboard.writeText(text);
      copyBtn.textContent = "Copied ✓";
    } catch {
      out.select();
      copyBtn.textContent = "Select + copy below";
    }
    window.setTimeout(() => { copyBtn.textContent = "Copy report"; }, 2500);
  });

  let sinceRender = 0;
  const tick = (now: number) => {
    if (disposed) return;
    if (last > 0) {
      const dt = now - last;
      if (dt > 1500) { last = now; raf = requestAnimationFrame(tick); return; } // tab was hidden / app backgrounded: not a frame
      ring.push(dt);
      if (ring.length > 600) ring.splice(0, ring.length - 600);
      if (recording) {
        recording.push(dt);
        if (now - recordStart >= RECORD_MS) finish();
      }
      sinceRender += dt;
      if (sinceRender >= 500) { sinceRender = 0; render(); }
    }
    last = now;
    raf = requestAnimationFrame(tick);
  };
  raf = requestAnimationFrame(tick);
  render();

  return () => {
    disposed = true;
    cancelAnimationFrame(raf);
    root.remove();
  };
}
