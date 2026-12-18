/**
 * Shared, deterministic photo motion (V1.3 Stage A).
 *
 * One pure description of "where is the photograph at time t" used by BOTH the live preview and the MP4 export,
 * so what you preview is what you get. Nothing here is random and nothing reads the clock: the same
 * (motion, t, seed) always gives the same state. Pan amounts are fractions of the picture's overflow past the frame,
 * so the picture's edges never come into view when it fills the frame.
 */
import { placeItem, type MediaItem, type PhotoMotion, type Rect } from "./montage-plan";

export interface MotionState {
  /** Size relative to the framed photograph (1 = as framed). */
  scale: number;
  /** -1…1 of the available overflow: +1 moves the picture right / down, -1 left / up. */
  panX: number;
  panY: number;
}

export const NO_MOTION: MotionState = { scale: 1, panX: 0, panY: 0 };
/** Normal zoom: 12 % bigger at the end (or the start, zooming out). */
export const ZOOM_AMOUNT = 0.12;
export const CINEMATIC_ZOOM = 0.15;
export const PAN_REACH = 0.8;
/** When the picture has no spare size on an axis (Fit with bars), pan still moves it by this fraction of the frame. */
export const MIN_PAN_FRACTION = 0.04;

const clamp01 = (v: number) => Math.min(1, Math.max(0, Number.isFinite(v) ? v : 0));
/** Smooth start and finish (sine). */
export const ease = (t: number) => 0.5 - 0.5 * Math.cos(Math.PI * clamp01(t));
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

/** Progress 0…1 of frame `i` of `n`; the last frame is exactly 1 so a motion always completes. */
export const frameT = (i: number, n: number) => (n > 1 ? clamp01(i / (n - 1)) : 0);

/** Stable 32-bit hash of an id (FNV-1a), for choices that must not change between preview and export. */
export function seedOf(id: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < id.length; i++) { h ^= id.charCodeAt(i); h = Math.imul(h, 0x01000193); }
  return h >>> 0;
}

export function motionAt(motion: PhotoMotion, t: number, seed = 0): MotionState {
  const e = ease(t);
  switch (motion) {
    case "zoomIn": return { scale: 1 + ZOOM_AMOUNT * e, panX: 0, panY: 0 };
    case "zoomOut": return { scale: 1 + ZOOM_AMOUNT * (1 - e), panX: 0, panY: 0 };
    case "panLeft": return { scale: 1 + ZOOM_AMOUNT, panX: lerp(PAN_REACH, -PAN_REACH, e), panY: 0 };
    case "panRight": return { scale: 1 + ZOOM_AMOUNT, panX: lerp(-PAN_REACH, PAN_REACH, e), panY: 0 };
    case "panUp": return { scale: 1 + ZOOM_AMOUNT, panX: 0, panY: lerp(PAN_REACH, -PAN_REACH, e) };
    case "panDown": return { scale: 1 + ZOOM_AMOUNT, panX: 0, panY: lerp(-PAN_REACH, PAN_REACH, e) };
    case "cinematic": {
      // Slow push-in with a gentle drift; the drift direction is chosen from the item id, so it varies between photos
      // but is identical every time the same project is previewed or exported.
      const dx = seed & 1 ? 1 : -1;
      const dy = seed & 2 ? 1 : -1;
      return { scale: 1 + CINEMATIC_ZOOM * e, panX: dx * lerp(-0.5, 0.5, e), panY: dy * lerp(-0.3, 0.3, e) };
    }
    default: return NO_MOTION;
  }
}

/** The framed photograph's destination rectangle moved by `m` about its own centre, in output pixels (not rounded). */
export function moveRect(dest: Rect, m: MotionState, W: number, H: number): Rect {
  const w = dest.width * m.scale;
  const h = dest.height * m.scale;
  // Where the photograph covers the frame on an axis, it may only move by its real overflow (an edge never shows).
  // Where it does not (Fit leaves bars), there is no edge to protect, so panning moves it a small fixed amount.
  const spare = (size: number, frame: number, base: number) => (base >= frame - 1 ? Math.max(0, (size - frame) / 2) : Math.max((size - frame) / 2, MIN_PAN_FRACTION * frame, 0));
  const spareX = spare(w, W, dest.width);
  const spareY = spare(h, H, dest.height);
  return {
    x: dest.x + dest.width / 2 - w / 2 + m.panX * spareX,
    y: dest.y + dest.height / 2 - h / 2 + m.panY * spareY,
    width: w,
    height: h,
  };
}


/**
 * Draws a photograph with its existing crop and framing, moved by `m`. With NO_MOTION this is the same
 * rectangle `drawItem` uses (apart from rounding). `src` may be a decoded bitmap at any resolution.
 */
export function drawMovedItem(
  ctx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D,
  src: CanvasImageSource,
  srcW: number,
  srcH: number,
  item: Pick<Extract<MediaItem, { kind: "image" }>, "width" | "height" | "crop" | "framing">,
  W: number,
  H: number,
  m: MotionState,
): void {
  const { src: s, dest } = placeItem(item, W, H);
  const d = moveRect(dest, m, W, H);
  const kx = srcW / item.width, ky = srcH / item.height;
  ctx.drawImage(src, s.x * kx, s.y * ky, s.width * kx, s.height * ky, d.x, d.y, d.width, d.height);
}

/** How a photograph segment is rendered: the original draw-once path unless the photo has motion. */
export function stillStrategy(item: MediaItem | null | undefined, motion: PhotoMotion): "static" | "motion" {
  return item?.kind === "image" && motion !== "none" ? "motion" : "static";
}
