/**
 * Lightweight, dependency-free performance probe for the Creation Studio export.
 * It only accumulates numbers (a few additions per frame); it never changes what is rendered.
 */
export type PerfPhase =
  | "audioDecode" | "audioRender" | "audioFeed"
  | "videoDecodeWait" | "draw" | "sampleCreate" | "encodeAddVideo" | "encodeAddStill" | "encodeAddMotion";

export interface PerfSummary {
  ms: Record<PerfPhase, number>;
  counts: { videoFrames: number; stillFrames: number; motionFrames: number; audioNodes: number; slowFrames: number };
  slowestFrameMs: number;
  /** [frames done, elapsed ms since the video phase began] about every 300 frames. */
  checkpoints: [number, number][];
  hiddenMs: number;
  audioSampleRates: number[];
  pressure: string | null;
}

export interface PerfProbe {
  add(phase: PerfPhase, ms: number): void;
  frame(kind: "video" | "still" | "motion", ms: number, framesDone: number): void;
  audioNode(sampleRate: number): void;
  beginVideo(): void;
  summary(): PerfSummary;
  dispose(): void;
}

const PHASES: PerfPhase[] = ["audioDecode", "audioRender", "audioFeed", "videoDecodeWait", "draw", "sampleCreate", "encodeAddVideo", "encodeAddStill", "encodeAddMotion"];
export const SLOW_FRAME_MS = 100;
export const CHECKPOINT_EVERY = 300;

export function createPerfProbe(now: () => number = () => performance.now()): PerfProbe {
  const ms = Object.fromEntries(PHASES.map((p) => [p, 0])) as Record<PerfPhase, number>;
  const counts = { videoFrames: 0, stillFrames: 0, motionFrames: 0, audioNodes: 0, slowFrames: 0 };
  const checkpoints: [number, number][] = [];
  const rates = new Set<number>();
  let slowest = 0;
  let videoStart = now();
  let hiddenMs = 0;
  let hiddenSince: number | null = typeof document !== "undefined" && document.visibilityState === "hidden" ? now() : null;
  const onVis = () => {
    if (document.visibilityState === "hidden") hiddenSince ??= now();
    else if (hiddenSince !== null) { hiddenMs += now() - hiddenSince; hiddenSince = null; }
  };
  if (typeof document !== "undefined") document.addEventListener("visibilitychange", onVis);
  let pressure: string | null = null;
  let observer: { disconnect(): void } | null = null;
  try {
    const PO = (globalThis as { PressureObserver?: new (cb: (r: { state: string }[]) => void) => { observe(s: string): Promise<void>; disconnect(): void } }).PressureObserver;
    if (PO) {
      const o = new PO((records) => { const last = records[records.length - 1]; if (last) pressure = last.state; });
      o.observe("cpu").catch(() => undefined);
      observer = o;
    }
  } catch { /* not supported */ }
  return {
    add(phase, v) { ms[phase] += v; },
    frame(kind, v, done) {
      if (kind === "video") counts.videoFrames++; else if (kind === "motion") counts.motionFrames++; else counts.stillFrames++;
      if (v > slowest) slowest = v;
      if (v > SLOW_FRAME_MS) counts.slowFrames++;
      if (done % CHECKPOINT_EVERY === 0) checkpoints.push([done, Math.round(now() - videoStart)]);
    },
    audioNode(sr) { counts.audioNodes++; rates.add(sr); },
    beginVideo() { videoStart = now(); },
    summary() {
      const hidden = hiddenMs + (hiddenSince !== null ? now() - hiddenSince : 0);
      return { ms: { ...ms }, counts: { ...counts }, slowestFrameMs: slowest, checkpoints: checkpoints.slice(), hiddenMs: hidden, audioSampleRates: [...rates].sort((a, b) => a - b), pressure };
    },
    dispose() {
      if (typeof document !== "undefined") document.removeEventListener("visibilitychange", onVis);
      observer?.disconnect();
    },
  };
}

const s = (v: number) => `${(v / 1000).toFixed(1)} s`;

/** Report lines for the diagnostics. Wording is plain: what took the time, not a verdict. */
export function perfReportLines(p: PerfSummary): string[] {
  const out: string[] = [];
  const v = p.ms;
  out.push(`Video phase: waiting for decoded video ${s(v.videoDecodeWait)}, drawing ${s(v.draw)}, frame creation ${s(v.sampleCreate)}, encoding video frames ${s(v.encodeAddVideo)}, encoding photo frames ${s(v.encodeAddStill)}, encoding moving-photo frames ${s(v.encodeAddMotion)}.`);
  out.push(`Frames: ${p.counts.videoFrames} from video, ${p.counts.stillFrames} from still photos/titles, ${p.counts.motionFrames} from moving photos; ${p.counts.slowFrames} took over ${SLOW_FRAME_MS} ms (slowest ${Math.round(p.slowestFrameMs)} ms).`);
  out.push(`Audio phase: decoding ${s(v.audioDecode)}, mixing ${s(v.audioRender)}, encoding ${s(v.audioFeed)}; ${p.counts.audioNodes} decoded sound pieces (joined into ~1 s blocks before mixing)${p.audioSampleRates.length ? `, source rates ${p.audioSampleRates.join("/")} Hz` : ""}.`);
  if (p.checkpoints.length) {
    const rows = p.checkpoints.map(([f, t], i) => {
      const prev = p.checkpoints[i - 1] ?? [0, 0];
      const fps = (f - prev[0]) / Math.max(0.001, (t - prev[1]) / 1000);
      return `${f}:${fps.toFixed(1)}`;
    });
    out.push(`Speed (frames per second by frame count): ${rows.join(" ")}.`);
  }
  out.push(`Page hidden during export: ${s(p.hiddenMs)}. CPU pressure last seen: ${p.pressure ?? "not reported"}.`);
  return out;
}
