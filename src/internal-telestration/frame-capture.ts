/** Capture the decoded video frame at its native resolution (never a screenshot of the page or the player controls). */
import { recordCapture, type CaptureAttempt, type CaptureFailureCode, type CaptureMethod, type CaptureReport } from "./capture-diagnostics";

export type CaptureFailure = CaptureFailureCode;
export class FrameCaptureError extends Error {
  readonly code: CaptureFailure;
  /** Present when the failure came from captureFrameReliably(): the full attempt log. */
  report: CaptureReport | null = null;
  constructor(code: CaptureFailure, message: string) { super(message); this.name = "FrameCaptureError"; this.code = code; }
}
export interface CapturedFrame {
  canvas: HTMLCanvasElement;
  /** video.currentTime at the moment of capture, in seconds. */
  time: number;
  width: number;
  height: number;
  /** True when every sampled pixel is black/transparent (an undecoded or unreadable frame). captureFrameReliably never returns such a frame. */
  looksBlank: boolean;
  method?: CaptureMethod;
  report?: CaptureReport;
}

/** One synchronous attempt (drawImage). Kept for callers/tests that need a single, immediate read. */
export function captureVideoFrame(video: HTMLVideoElement | null | undefined, make: () => HTMLCanvasElement = () => document.createElement("canvas")): CapturedFrame {
  if (!video) throw new FrameCaptureError("no-video", "Open a match video first.");
  const w = video.videoWidth, h = video.videoHeight;
  if (!w || !h) throw new FrameCaptureError("no-dimensions", "The video hasn't loaded its picture yet. Wait for it to load, then try again.");
  if (video.readyState < 2) throw new FrameCaptureError("not-ready", "This frame isn't ready yet. Pause for a moment and try again.");
  if (video.seeking) throw new FrameCaptureError("seeking", "The video is still moving to this position. Try again in a moment.");
  const canvas = make(); canvas.width = w; canvas.height = h;
  const g = canvas.getContext("2d", { willReadFrequently: true });
  if (!g) throw new FrameCaptureError("draw-failed", "This browser couldn't read the video frame.");
  try { g.drawImage(video, 0, 0, w, h); } catch { throw new FrameCaptureError("draw-failed", "This browser couldn't read the video frame."); }
  return { canvas, time: video.currentTime, width: w, height: h, looksBlank: sampleIsBlank(g, w, h), method: "drawImage" };
}

/** True when a grid of sampled pixels is all transparent or all (near-)black: what an undecoded/unreadable hardware frame produces. */
export function sampleIsBlank(g: CanvasRenderingContext2D, w: number, h: number): boolean {
  try {
    const n = 24; let lit = 0;
    for (let iy = 0; iy < n; iy++) for (let ix = 0; ix < n; ix++) {
      const d = g.getImageData(Math.min(w - 1, Math.floor(((ix + 0.5) / n) * w)), Math.min(h - 1, Math.floor(((iy + 0.5) / n) * h)), 1, 1).data;
      if (d[3] > 0 && d[0] + d[1] + d[2] > 6) { if (++lit >= 2) return false; }
    }
    return true;
  } catch { return false; }
}

// ───────────────────────── reliable capture ─────────────────────────

export interface ReliableCaptureOptions {
  /** The timestamp the coach paused at. The video is returned to it before capture and after any recovery step. */
  time?: number;
  signal?: AbortSignal;
  make?: () => HTMLCanvasElement;
  maxAttempts?: number;
  /** Hard wall-clock budget for all attempts. */
  budgetMs?: number;
  /** Longest wait for a seek / decode to settle. */
  settleMs?: number;
  /** Longest wait for a presented-frame callback per attempt. */
  presentMs?: number;
  onAttempt?: (n: number, step: string) => void;
}

const STEPS = ["settle", "wait-and-present", "reseek-in-place", "nudge-and-return", "play-pulse"] as const;
const TIME_TOLERANCE = 0.06;   // a frame at 25–60 fps is 17–40 ms apart

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
const raf2 = () => new Promise<void>((r) => { if (typeof requestAnimationFrame !== "function") { setTimeout(r, 32); return; } requestAnimationFrame(() => requestAnimationFrame(() => r())); });

function waitFor(video: HTMLVideoElement, events: string[], ms: number): Promise<boolean> {
  return new Promise((resolve) => {
    let done = false; const fin = (v: boolean) => { if (done) return; done = true; clearTimeout(t); for (const e of events) video.removeEventListener(e, on); resolve(v); };
    const on = () => fin(true); const t = setTimeout(() => fin(false), ms);
    for (const e of events) video.addEventListener(e, on, { once: true });
  });
}

async function settle(video: HTMLVideoElement, ms: number): Promise<void> {
  const end = performance.now() + ms;
  while (performance.now() < end) {
    if (video.videoWidth && video.videoHeight && !video.seeking && video.readyState >= 2) return;
    await waitFor(video, ["seeked", "canplay", "loadeddata", "loadedmetadata"], Math.min(250, Math.max(10, end - performance.now())));
  }
}

async function seekTo(video: HTMLVideoElement, t: number, ms: number): Promise<void> {
  const seeked = waitFor(video, ["seeked"], ms);
  try { video.currentTime = t; } catch { /* ignored: caught by validation */ }
  if (video.seeking) await seeked; else await sleep(0);
  await settle(video, ms);
}

type VFC = HTMLVideoElement & { requestVideoFrameCallback?: (cb: (now: number, meta: { mediaTime: number }) => void) => number; cancelVideoFrameCallback?: (id: number) => void };

/** Waits until the browser reports a decoded frame was presented (or the timeout passes: a paused, already-presented frame never fires again). */
function presented(video: HTMLVideoElement, ms: number): Promise<{ ok: boolean | null; mediaTime: number | null }> {
  const v = video as VFC;
  if (typeof v.requestVideoFrameCallback !== "function") return Promise.resolve({ ok: null, mediaTime: null });
  return new Promise((resolve) => {
    let done = false; let id = 0;
    const t = setTimeout(() => { if (done) return; done = true; try { v.cancelVideoFrameCallback?.(id); } catch { /* */ } resolve({ ok: false, mediaTime: null }); }, ms);
    id = v.requestVideoFrameCallback!((_n, meta) => { if (done) return; done = true; clearTimeout(t); resolve({ ok: true, mediaTime: meta?.mediaTime ?? null }); });
  });
}

function quality(video: HTMLVideoElement): { decoded: number | null; dropped: number | null } {
  try { const q = video.getVideoPlaybackQuality?.(); return { decoded: q ? q.totalVideoFrames : null, dropped: q ? q.droppedVideoFrames : null }; } catch { return { decoded: null, dropped: null }; }
}

const MESSAGES: Record<CaptureFailureCode, string> = {
  "no-video": "Open a match video first.",
  "no-dimensions": "The video hasn't finished loading its picture. Wait a moment, then try again.",
  "not-ready": "The phone hasn't decoded this frame yet. Try again.",
  "seeking": "The video is still moving to this position. Try again.",
  "draw-failed": "This browser couldn't read the video frame. Try again.",
  "blank-frame": "The phone returned an empty picture for this frame. Your position and clips are untouched. Try again.",
  "wrong-time": "The phone showed a different moment from the one you paused at. Try again.",
  "aborted": "Capture cancelled.",
};

async function readFrame(video: HTMLVideoElement, method: CaptureMethod, make: () => HTMLCanvasElement): Promise<{ canvas: HTMLCanvasElement; blank: boolean }> {
  const w = video.videoWidth, h = video.videoHeight;
  const canvas = make(); canvas.width = w; canvas.height = h;
  const g = canvas.getContext("2d", { willReadFrequently: true });
  if (!g) throw new FrameCaptureError("draw-failed", MESSAGES["draw-failed"]);
  try {
    if (method === "drawImage") g.drawImage(video, 0, 0, w, h);
    else {
      if (typeof createImageBitmap !== "function") throw new Error("createImageBitmap unavailable");
      const bmp = await createImageBitmap(video);
      try { g.drawImage(bmp, 0, 0, w, h); } finally { bmp.close?.(); }
    }
  } catch (e) { canvas.width = 0; canvas.height = 0; throw new FrameCaptureError("draw-failed", e instanceof Error ? e.message : MESSAGES["draw-failed"]); }
  const blank = sampleIsBlank(g, w, h);
  if (blank) { canvas.width = 0; canvas.height = 0; }
  return { canvas, blank };
}

/**
 * Pause, wait for a decoded frame, read it, and validate it. Transient failures (undecoded/blank/unreadable frames,
 * seeks still in flight) are retried through a bounded recovery ladder; the video is always returned to `time`, paused.
 * Never resolves with a blank frame: it throws a FrameCaptureError carrying the attempt log instead.
 */
export async function captureFrameReliably(video: HTMLVideoElement | null | undefined, opts: ReliableCaptureOptions = {}): Promise<CapturedFrame> {
  if (!video) throw new FrameCaptureError("no-video", MESSAGES["no-video"]);
  const make = opts.make ?? (() => document.createElement("canvas"));
  const maxAttempts = Math.min(opts.maxAttempts ?? STEPS.length, STEPS.length), budget = opts.budgetMs ?? 8000, settleMs = opts.settleMs ?? 1500, presentMs = opts.presentMs ?? 300;
  const t0 = performance.now();
  video.pause();
  const requested = opts.time ?? video.currentTime;
  const report: CaptureReport = { at: new Date().toISOString(), requestedTime: requested, finalTime: null, outcome: "failed", failure: null, retryCount: 0, method: null, totalMs: 0, frameCallbackSupported: typeof (video as VFC).requestVideoFrameCallback === "function", userAgent: typeof navigator !== "undefined" ? navigator.userAgent : "", attempts: [] };
  const aborted = () => !!opts.signal?.aborted;
  let lastCode: CaptureFailureCode = "blank-frame";
  const finish = (): void => { try { video.pause(); } catch { /* */ } report.finalTime = video.currentTime; report.totalMs = Math.round(performance.now() - t0); recordCapture(report); };

  for (let n = 1; n <= maxAttempts; n++) {
    if (aborted()) { lastCode = "aborted"; break; }
    if (n > 1 && performance.now() - t0 > budget) break;
    const step = STEPS[n - 1]!; opts.onAttempt?.(n, step);
    const a0 = performance.now();
    const att: CaptureAttempt = { n, step, method: null, readyState: 0, networkState: 0, seeking: false, paused: true, currentTime: 0, videoWidth: 0, videoHeight: 0, presented: null, presentedMediaTime: null, decodedFrames: null, droppedFrames: null, blank: null, ms: 0, error: null };
    report.attempts.push(att); report.retryCount = n - 1;
    const snap = () => { att.readyState = video.readyState; att.networkState = video.networkState; att.seeking = video.seeking; att.paused = video.paused; att.currentTime = video.currentTime; att.videoWidth = video.videoWidth; att.videoHeight = video.videoHeight; const q = quality(video); att.decodedFrames = q.decoded; att.droppedFrames = q.dropped; };
    try {
      video.pause();
      await settle(video, settleMs);
      // Recovery ladder: each rung is a stronger way to make the decoder produce and present the frame at `requested`.
      if (step === "reseek-in-place" || step === "settle") { if (Math.abs(video.currentTime - requested) > 0.002 || step === "reseek-in-place") await seekTo(video, requested, settleMs); }
      else if (step === "wait-and-present") await sleep(250);
      else if (step === "nudge-and-return") {
        const dur = Number.isFinite(video.duration) ? video.duration : requested + 1;
        const away = requested > 0.12 ? requested - 0.08 : Math.min(dur, requested + 0.08);
        await seekTo(video, away, settleMs); await presented(video, presentMs); await seekTo(video, requested, settleMs);
      } else if (step === "play-pulse") {
        try { await video.play(); } catch { /* autoplay refused: fall through to a plain reseek */ }
        await sleep(140); video.pause(); await seekTo(video, requested, settleMs);
      }
      if (aborted()) { lastCode = "aborted"; att.error = "aborted"; break; }
      const p = await presented(video, presentMs); att.presented = p.ok; att.presentedMediaTime = p.mediaTime;
      await raf2();
      snap();
      if (!video.videoWidth || !video.videoHeight) throw new FrameCaptureError("no-dimensions", MESSAGES["no-dimensions"]);
      if (video.readyState < 2) throw new FrameCaptureError("not-ready", MESSAGES["not-ready"]);
      if (video.seeking) throw new FrameCaptureError("seeking", MESSAGES.seeking);
      if (Math.abs(video.currentTime - requested) > TIME_TOLERANCE) throw new FrameCaptureError("wrong-time", MESSAGES["wrong-time"]);
      let got: { canvas: HTMLCanvasElement; blank: boolean } | null = null; let methodErr: FrameCaptureError | null = null;
      for (const method of ["drawImage", "imageBitmap"] as const) {
        att.method = method;
        try { got = await readFrame(video, method, make); att.blank = got.blank; if (!got.blank) { report.method = method; break; } methodErr = new FrameCaptureError("blank-frame", MESSAGES["blank-frame"]); got = null; }
        catch (e) { methodErr = e instanceof FrameCaptureError ? e : new FrameCaptureError("draw-failed", MESSAGES["draw-failed"]); att.error = methodErr.message; }
      }
      if (!got) throw methodErr ?? new FrameCaptureError("blank-frame", MESSAGES["blank-frame"]);
      if (Math.abs(video.currentTime - requested) > TIME_TOLERANCE) { got.canvas.width = 0; got.canvas.height = 0; throw new FrameCaptureError("wrong-time", MESSAGES["wrong-time"]); }
      att.ms = Math.round(performance.now() - a0); report.outcome = "ok"; report.failure = null;
      const frame: CapturedFrame = { canvas: got.canvas, time: video.currentTime, width: got.canvas.width, height: got.canvas.height, looksBlank: false, method: report.method!, report };
      finish();
      return frame;
    } catch (e) {
      snap(); att.ms = Math.round(performance.now() - a0);
      if (e instanceof FrameCaptureError) { lastCode = e.code; att.error = att.error ?? `${e.code}: ${e.message}`; } else { lastCode = "draw-failed"; att.error = String(e); }
    }
  }
  // Failed: put the video back exactly where the coach had it.
  try { if (Math.abs(video.currentTime - requested) > 0.002) await seekTo(video, requested, settleMs); } catch { /* */ }
  report.failure = lastCode; finish();
  const err = new FrameCaptureError(lastCode, MESSAGES[lastCode]); err.report = report; throw err;
}
