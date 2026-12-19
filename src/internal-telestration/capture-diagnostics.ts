/** Copyable record of every telestration frame capture (read-only, in memory, no video bytes). */
export type CaptureMethod = "drawImage" | "imageBitmap";
export type CaptureFailureCode = "no-video" | "no-dimensions" | "not-ready" | "seeking" | "draw-failed" | "blank-frame" | "wrong-time" | "aborted";

export interface CaptureAttempt {
  n: number;
  /** Recovery step used before this attempt. */
  step: string;
  method: CaptureMethod | null;
  readyState: number;
  networkState: number;
  seeking: boolean;
  paused: boolean;
  currentTime: number;
  videoWidth: number;
  videoHeight: number;
  /** requestVideoFrameCallback fired (a decoded frame was presented) before capture; null = API unavailable. */
  presented: boolean | null;
  presentedMediaTime: number | null;
  decodedFrames: number | null;
  droppedFrames: number | null;
  /** null = not analysed (failed before drawing). */
  blank: boolean | null;
  ms: number;
  error: string | null;
}

export interface CaptureReport {
  at: string;
  requestedTime: number;
  finalTime: number | null;
  outcome: "ok" | "failed";
  failure: CaptureFailureCode | null;
  retryCount: number;
  method: CaptureMethod | null;
  totalMs: number;
  frameCallbackSupported: boolean;
  userAgent: string;
  attempts: CaptureAttempt[];
}

const MAX_REPORTS = 12;
const reports: CaptureReport[] = [];

export function recordCapture(r: CaptureReport): void { reports.push(r); while (reports.length > MAX_REPORTS) reports.shift(); }
export function captureReports(): readonly CaptureReport[] { return reports; }
export function clearCaptureReports(): void { reports.length = 0; }

const f3 = (n: number | null) => (n === null ? "-" : n.toFixed(3));

export function formatCaptureReport(r: CaptureReport): string {
  const L = [`capture ${r.at}: ${r.outcome.toUpperCase()}${r.failure ? ` (${r.failure})` : ""} requested=${f3(r.requestedTime)}s final=${f3(r.finalTime)}s method=${r.method ?? "-"} retries=${r.retryCount} total=${r.totalMs}ms rVFC=${r.frameCallbackSupported}`];
  for (const a of r.attempts) {
    L.push(`  #${a.n} step=${a.step} method=${a.method ?? "-"} readyState=${a.readyState} network=${a.networkState} seeking=${a.seeking} paused=${a.paused} t=${f3(a.currentTime)} size=${a.videoWidth}x${a.videoHeight} presented=${a.presented === null ? "n/a" : a.presented}${a.presentedMediaTime !== null ? `@${f3(a.presentedMediaTime)}` : ""} decoded=${a.decodedFrames ?? "-"} dropped=${a.droppedFrames ?? "-"} blank=${a.blank === null ? "-" : a.blank} ${a.ms}ms${a.error ? ` error="${a.error}"` : ""}`);
  }
  return L.join("\n");
}

export function formatCaptureReports(list: readonly CaptureReport[] = reports): string {
  if (!list.length) return "  (no telestration captures yet)";
  return list.map(formatCaptureReport).join("\n");
}

/** Section for the Match Clipper diagnostics report: live video state plus the last captures. Empty when no capture has run. */
export function telestrationDiagnostics(video: HTMLVideoElement | null): string | undefined {
  if (!reports.length) return undefined;
  const live = video ? `  video now: readyState=${video.readyState} seeking=${video.seeking} paused=${video.paused} t=${video.currentTime.toFixed(3)} size=${video.videoWidth}x${video.videoHeight}\n` : "";
  return live + formatCaptureReports();
}
