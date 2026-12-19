import { beforeEach, describe, expect, it, vi } from "vitest";
import { captureFrameReliably, FrameCaptureError } from "./frame-capture";
import { captureReports, clearCaptureReports, formatCaptureReports, telestrationDiagnostics } from "./capture-diagnostics";

class FakeVideo extends EventTarget {
  videoWidth = 1280; videoHeight = 720; readyState = 4; networkState = 1; seeking = false; paused = false; duration = 100;
  ignoreSeek = false; drift = 0; seekLog: number[] = [];
  private t = 10;
  get currentTime() { return this.t + this.drift; }
  set currentTime(v: number) { if (this.ignoreSeek) return; this.seekLog.push(v); this.seeking = true; this.t = v; setTimeout(() => { this.seeking = false; this.dispatchEvent(new Event("seeked")); }, 3); }
  pause() { this.paused = true; }
  async play() { this.paused = false; }
}
/** drawImage(video) draws a lit frame only when `lit(n)` says so; createImageBitmap path likewise via `bitmapLit`. */
function rig(lit: (n: number) => boolean, bitmapLit = false) {
  let draws = 0, bitmaps = 0;
  const make = () => { let on = false; const ctx = { drawImage: (src: unknown) => { if (src && (src as { __bmp?: boolean }).__bmp) on = bitmapLit; else { draws++; on = lit(draws); } }, getImageData: () => ({ data: new Uint8ClampedArray(on ? [90, 140, 70, 255] : [0, 0, 0, 0]) }) }; return { width: 0, height: 0, getContext: () => ctx } as unknown as HTMLCanvasElement; };
  vi.stubGlobal("createImageBitmap", async () => { bitmaps++; return { __bmp: true, close() {} }; });
  return { make, draws: () => draws, bitmaps: () => bitmaps };
}
const V = (v: FakeVideo) => v as unknown as HTMLVideoElement;
const fast = { settleMs: 120, presentMs: 10 };

beforeEach(() => { clearCaptureReports(); vi.unstubAllGlobals(); });

describe("captureFrameReliably", () => {
  it("captures a good frame on the first attempt and records it", async () => {
    const v = new FakeVideo(), r = rig(() => true);
    const f = await captureFrameReliably(V(v), { make: r.make, ...fast });
    expect(f.looksBlank).toBe(false); expect(f.method).toBe("drawImage"); expect(f.report!.retryCount).toBe(0);
    expect([f.width, f.height]).toEqual([1280, 720]); expect(v.paused).toBe(true); expect(captureReports()).toHaveLength(1);
  });
  it("falls back to the ImageBitmap read when drawImage returns an empty frame", async () => {
    const v = new FakeVideo(), r = rig(() => false, true);
    const f = await captureFrameReliably(V(v), { make: r.make, ...fast });
    expect(f.method).toBe("imageBitmap"); expect(f.report!.attempts[0]!.blank).toBe(false); expect(r.bitmaps()).toBe(1);
  });
  it("recovers from a transient blank frame with a bounded retry and returns to the paused time", async () => {
    const v = new FakeVideo(), r = rig((n) => n > 2);               // 1st and 2nd reads are blank (both methods blank on attempts 1–2)
    const f = await captureFrameReliably(V(v), { make: r.make, time: 10, ...fast });
    expect(f.report!.retryCount).toBeGreaterThanOrEqual(1); expect(f.report!.outcome).toBe("ok"); expect(f.looksBlank).toBe(false);
    expect(f.time).toBeCloseTo(10, 2); expect(v.paused).toBe(true);
  });
  it("never resolves with a blank frame: fails after the bounded ladder with the full attempt log, video back at the requested time", async () => {
    const v = new FakeVideo(), r = rig(() => false);
    const err = await captureFrameReliably(V(v), { make: r.make, time: 10, ...fast }).then(() => null, (e) => e as FrameCaptureError);
    expect(err).toBeInstanceOf(FrameCaptureError); expect(err!.code).toBe("blank-frame");
    expect(err!.report!.attempts).toHaveLength(5); expect(err!.report!.attempts.map((a) => a.step)).toEqual(["settle", "wait-and-present", "reseek-in-place", "nudge-and-return", "play-pulse"]);
    expect(err!.report!.attempts.every((a) => a.blank === true)).toBe(true);
    expect(v.currentTime).toBeCloseTo(10, 3); expect(v.paused).toBe(true);
    expect(telestrationDiagnostics(V(v))).toContain("FAILED (blank-frame)");
  });
  it("is bounded by maxAttempts and the wall-clock budget", async () => {
    const v = new FakeVideo(), r = rig(() => false);
    const e1 = await captureFrameReliably(V(v), { make: r.make, maxAttempts: 2, ...fast }).catch((e) => e as FrameCaptureError);
    expect((e1 as FrameCaptureError).report!.attempts).toHaveLength(2);
    const e2 = await captureFrameReliably(V(v), { make: r.make, budgetMs: 0, ...fast }).catch((e) => e as FrameCaptureError);
    expect((e2 as FrameCaptureError).report!.attempts).toHaveLength(1);
  });
  it("waits for an in-flight seek to finish before reading", async () => {
    const v = new FakeVideo(), r = rig(() => true);
    v.seeking = true; setTimeout(() => { v.seeking = false; v.dispatchEvent(new Event("seeked")); }, 25);
    const f = await captureFrameReliably(V(v), { make: r.make, ...fast });
    expect(f.report!.attempts[0]!.seeking).toBe(false); expect(f.report!.retryCount).toBe(0);
  });
  it("brings a drifted video back to the requested timestamp before capturing", async () => {
    const v = new FakeVideo(), r = rig(() => true);
    const f = await captureFrameReliably(V(v), { make: r.make, time: 42.5, ...fast });
    expect(v.seekLog).toContain(42.5); expect(f.time).toBeCloseTo(42.5, 3);
  });
  it("rejects a frame from the wrong moment", async () => {
    const v = new FakeVideo(), r = rig(() => true); v.ignoreSeek = true;
    const err = await captureFrameReliably(V(v), { make: r.make, time: 20, ...fast }).catch((e) => e as FrameCaptureError);
    expect((err as FrameCaptureError).code).toBe("wrong-time");
  });
  it("reports a video with no picture, and honours an abort without touching the frame", async () => {
    const v = new FakeVideo(); v.videoWidth = 0; v.videoHeight = 0;
    const e1 = await captureFrameReliably(V(v), { make: rig(() => true).make, maxAttempts: 1, ...fast }).catch((e) => e as FrameCaptureError);
    expect((e1 as FrameCaptureError).code).toBe("no-dimensions");
    const ac = new AbortController(); ac.abort();
    const e2 = await captureFrameReliably(V(new FakeVideo()), { signal: ac.signal, make: rig(() => true).make, ...fast }).catch((e) => e as FrameCaptureError);
    expect((e2 as FrameCaptureError).code).toBe("aborted");
    expect(captureReports().length).toBe(2);
  });
  it("diagnostics carry readyState, seeking, timestamp, dimensions, method, retry count and failure reason", async () => {
    const v = new FakeVideo(), r = rig(() => false);
    await captureFrameReliably(V(v), { make: r.make, maxAttempts: 2, ...fast }).catch(() => undefined);
    const t = formatCaptureReports();
    for (const k of ["FAILED (blank-frame)", "retries=1", "readyState=4", "seeking=false", "t=10.000", "size=1280x720", "method=", "presented=", "blank=true"]) expect(t).toContain(k);
  });
});
