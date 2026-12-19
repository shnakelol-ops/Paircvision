/** Capture the decoded video frame at its native resolution (never a screenshot of the page or the player controls). */
export type CaptureFailure = "no-video" | "no-dimensions" | "not-ready" | "seeking" | "draw-failed";
export class FrameCaptureError extends Error {
  readonly code: CaptureFailure;
  constructor(code: CaptureFailure, message: string) { super(message); this.name = "FrameCaptureError"; this.code = code; }
}
export interface CapturedFrame {
  canvas: HTMLCanvasElement;
  /** video.currentTime at the moment of capture, in seconds. */
  time: number;
  width: number;
  height: number;
  /** True when every sampled pixel is black: some decoders return an empty frame before the first paint. Surface a hint, do not block. */
  looksBlank: boolean;
}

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
  return { canvas, time: video.currentTime, width: w, height: h, looksBlank: sampleIsBlank(g, w, h) };
}

function sampleIsBlank(g: CanvasRenderingContext2D, w: number, h: number): boolean {
  try {
    const n = 8; let sum = 0;
    for (let iy = 0; iy < n; iy++) for (let ix = 0; ix < n; ix++) { const d = g.getImageData(Math.min(w - 1, Math.floor(((ix + 0.5) / n) * w)), Math.min(h - 1, Math.floor(((iy + 0.5) / n) * h)), 1, 1).data; sum += d[0] + d[1] + d[2]; }
    return sum === 0;
  } catch { return false; }
}
