/**
 * Shared, deterministic photo motion (V1.3 Stages A and B).
 *
 * One pure description of "where is the photograph at time t" used by BOTH the live preview and the MP4 export,
 * so what you preview is what you get. Nothing here is random and nothing reads the clock: the same
 * (motion, t, seed, seconds, intensity) always gives the same state.
 *
 * Stage A (camera moves): zoom and pan. Pan amounts are fractions of the picture's overflow past the frame, so
 * the edges of a photograph that fills the frame never come into view.
 *
 * Stage B (playful effects) move the WHOLE photograph, never captions, titles or the background:
 *  - every periodic effect runs a whole number of cycles over the photograph's own duration, so it starts and ends
 *    in the same neutral pose (clean cuts between photos) and its speed does not depend on rounding;
 *  - everything is a smooth sine/ease curve. Nothing blinks or flashes: no effect repeats faster than
 *    {@link MAX_RHYTHM_HZ} and the small-amplitude shake stays under {@link MAX_SHAKE_HZ};
 *  - Gentle / Normal / Wild only scale amplitude and speed within those limits.
 */
import { placeItem, type MediaItem, type MotionIntensity, type PhotoMotion, type Rect } from "./montage-plan";

export interface MotionState {
  /** Size relative to the framed photograph (1 = as framed). */
  scale: number;
  /** -1…1 of the available overflow: +1 moves the picture right / down, -1 left / up. (Camera pans.) */
  panX: number;
  panY: number;
  /** Extra offset as a fraction of the frame width / height (+x right, +y down). (Playful effects.) */
  shiftX: number;
  shiftY: number;
  /** Rotation about the photograph's centre, radians (+ = clockwise). */
  rot: number;
}

export const NO_MOTION: MotionState = Object.freeze({ scale: 1, panX: 0, panY: 0, shiftX: 0, shiftY: 0, rot: 0 });
/** Normal zoom: 12 % bigger at the end (or the start, zooming out). */
export const ZOOM_AMOUNT = 0.12;
export const CINEMATIC_ZOOM = 0.15;
export const PAN_REACH = 0.8;
/** On an axis where the picture does not cover the frame (Fit with bars), pan moves it by at least this fraction of the frame. */
export const MIN_PAN_FRACTION = 0.04;
/** Slowest-to-fastest repetition rates (per second) allowed for bouncing, pulsing and swinging. */
export const MAX_RHYTHM_HZ = 3;
/** Fastest component of the (tiny, smooth) shake. */
export const MAX_SHAKE_HZ = 6;

const TAU = Math.PI * 2;
const clamp01 = (v: number) => Math.min(1, Math.max(0, Number.isFinite(v) ? v : 0));
/** Smooth start and finish (sine). */
export const ease = (t: number) => 0.5 - 0.5 * Math.cos(Math.PI * clamp01(t));
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const deg = (d: number) => (d * Math.PI) / 180;

/** Progress 0…1 of frame `i` of `n`; the last frame is exactly 1 so a motion always completes. */
export const frameT = (i: number, n: number) => (n > 1 ? clamp01(i / (n - 1)) : 0);

/** Stable 32-bit hash of an id (FNV-1a), for choices that must not change between preview and export. */
export function seedOf(id: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < id.length; i++) { h ^= id.charCodeAt(i); h = Math.imul(h, 0x01000193); }
  return h >>> 0;
}

export interface MotionOptions {
  /** How long the photograph is shown (seconds); sets how many whole cycles an effect makes. */
  seconds?: number;
  intensity?: MotionIntensity;
}
const DEFAULT_OPTIONS: Required<MotionOptions> = { seconds: 4, intensity: "normal" };

export const isFunMotion = (m: PhotoMotion) => m === "bounce" || m === "shake" || m === "wobble" || m === "swing" || m === "pulse" || m === "spin" || m === "dance" || m === "punch";

type Trio = readonly [number, number, number];
const IDX: Record<MotionIntensity, 0 | 1 | 2> = { gentle: 0, normal: 1, wild: 2 };
/** Whole cycles over the photograph's duration for a rate in Hz (at least one). */
const cycles = (hz: number, seconds: number) => Math.max(1, Math.round(hz * seconds));
/** A phase 0…2π taken from the seed, so shake looks different for each photograph but is the same every time. */
const phase = (seed: number, k: number) => (((seed >>> (k * 5)) & 31) / 32) * TAU;

// Amplitudes and rates per intensity (Gentle, Normal, Wild).
const BOUNCE_AMP: Trio = [0.025, 0.045, 0.085]; // fraction of frame height
const BOUNCE_HZ: Trio = [1.2, 1.5, 2];
const SHAKE_AMP: Trio = [0.004, 0.01, 0.022]; // fraction of frame width
const SHAKE_HZ: readonly [number, number][] = [[2.5, 3.5], [3.5, 4.7], [4.5, MAX_SHAKE_HZ]];
const WOBBLE_DEG: Trio = [1.5, 3.5, 7];
const WOBBLE_HZ: Trio = [1, 1.3, 1.8];
const SWING_DEG: Trio = [3, 7, 14];
const SWING_HZ: Trio = [0.4, 0.5, 0.7];
const PULSE_AMP: Trio = [0.03, 0.06, 0.12];
const PULSE_HZ: Trio = [1, 1.4, 1.8];
const SPIN_REV_PER_S: Trio = [0.25, 0.5, 0.9];
const DANCE_BOUNCE: Trio = [0.015, 0.03, 0.055];
const DANCE_SWAY: Trio = [0.015, 0.03, 0.05];
const DANCE_DEG: Trio = [3, 6, 10];
const DANCE_HZ: Trio = [1.5, 2, 2.5];
const PUNCH_AMOUNT: Trio = [0.12, 0.28, 0.5];

function set(out: MotionState, scale: number, panX: number, panY: number, shiftX: number, shiftY: number, rot: number): MotionState {
  out.scale = scale; out.panX = panX; out.panY = panY; out.shiftX = shiftX; out.shiftY = shiftY; out.rot = rot;
  return out;
}

/**
 * The photograph's pose at progress `t` (0…1). Pass `out` to reuse one object for every frame of an export
 * (no allocation per frame); without it a new object is returned.
 */
export function motionAt(motion: PhotoMotion, t: number, seed = 0, options: MotionOptions = DEFAULT_OPTIONS, out?: MotionState): MotionState {
  const o = out ?? { scale: 1, panX: 0, panY: 0, shiftX: 0, shiftY: 0, rot: 0 };
  const e = ease(t);
  // Photographs shorter than a second are paced as if they were one second long and the effect is simply cut short,
  // so a very short photograph is never jerkier than a normal one.
  const real = Math.max(0.5, options.seconds ?? DEFAULT_OPTIONS.seconds);
  const seconds = Math.max(1, real);
  const u = clamp01(t) * Math.min(1, real);
  const i = IDX[options.intensity ?? "normal"] ?? 1;
  switch (motion) {
    case "zoomIn": return set(o, 1 + ZOOM_AMOUNT * e, 0, 0, 0, 0, 0);
    case "zoomOut": return set(o, 1 + ZOOM_AMOUNT * (1 - e), 0, 0, 0, 0, 0);
    case "panLeft": return set(o, 1 + ZOOM_AMOUNT, lerp(PAN_REACH, -PAN_REACH, e), 0, 0, 0, 0);
    case "panRight": return set(o, 1 + ZOOM_AMOUNT, lerp(-PAN_REACH, PAN_REACH, e), 0, 0, 0, 0);
    case "panUp": return set(o, 1 + ZOOM_AMOUNT, 0, lerp(PAN_REACH, -PAN_REACH, e), 0, 0, 0);
    case "panDown": return set(o, 1 + ZOOM_AMOUNT, 0, lerp(-PAN_REACH, PAN_REACH, e), 0, 0, 0);
    case "cinematic": {
      // Slow push-in with a gentle drift; the drift direction is chosen from the item id, so it varies between photos
      // but is identical every time the same project is previewed or exported.
      const dx = seed & 1 ? 1 : -1;
      const dy = seed & 2 ? 1 : -1;
      return set(o, 1 + CINEMATIC_ZOOM * e, dx * lerp(-0.5, 0.5, e), dy * lerp(-0.3, 0.3, e), 0, 0, 0);
    }
    case "bounce": {
      // Hops off the "floor" and lands back where it started, with a hint of size as it rises.
      const hop = Math.abs(Math.sin(Math.PI * cycles(BOUNCE_HZ[i], seconds) * u));
      return set(o, 1 + 0.4 * BOUNCE_AMP[i] * hop, 0, 0, 0, -BOUNCE_AMP[i] * hop, 0);
    }
    case "shake": {
      // Two smooth sines per axis, never faster than MAX_SHAKE_HZ, with a seed-dependent phase.
      const [ha, hb] = SHAKE_HZ[i];
      const a = TAU * cycles(ha, seconds) * u, b = TAU * cycles(hb, seconds) * u;
      const amp = SHAKE_AMP[i];
      return set(o, 1, 0, 0,
        amp * (0.6 * Math.sin(a + phase(seed, 0)) + 0.4 * Math.sin(b + phase(seed, 1))),
        amp * 0.8 * (0.5 * Math.sin(b + phase(seed, 2)) + 0.5 * Math.sin(a + phase(seed, 3))) * (1080 / 1920),
        amp * 1.2 * Math.sin(a + phase(seed, 4)));
    }
    case "wobble": return set(o, 1, 0, 0, 0, 0, deg(WOBBLE_DEG[i]) * Math.sin(TAU * cycles(WOBBLE_HZ[i], seconds) * u));
    case "swing": {
      // A pendulum: it tilts and its centre swings with it, as if hung from above.
      const rot = deg(SWING_DEG[i]) * Math.sin(TAU * cycles(SWING_HZ[i], seconds) * u);
      return set(o, 1, 0, 0, 0.5 * Math.sin(rot), -0.12 * (1 - Math.cos(rot)), rot);
    }
    case "pulse": {
      const s = Math.sin(Math.PI * cycles(PULSE_HZ[i], seconds) * u);
      return set(o, 1 + PULSE_AMP[i] * s * s, 0, 0, 0, 0, 0);
    }
    case "spin": {
      // Whole turns, easing in and out, ending upright; the direction is chosen from the seed.
      const turns = Math.max(1, Math.round(SPIN_REV_PER_S[i] * seconds));
      return set(o, 1 - 0.08 * Math.sin(Math.PI * u), 0, 0, 0, 0, (seed & 4 ? -1 : 1) * TAU * turns * ease(u));
    }
    case "dance": {
      // Bounce + sway + tilt + a little pulse, all in step (the sway and tilt run at half the bounce rate).
      const cb = cycles(DANCE_HZ[i], seconds);
      const cs = Math.max(1, Math.round(cb / 2));
      const hop = Math.abs(Math.sin(Math.PI * cb * u));
      const sway = Math.sin(TAU * cs * u); // tilt follows the sway like a dancer leaning into each step
      return set(o, 1 + 0.025 * hop, 0, 0, DANCE_SWAY[i] * sway, -DANCE_BOUNCE[i] * hop, -deg(DANCE_DEG[i]) * sway);
    }
    case "punch": {
      // A fast, dramatic push-in with a small overshoot, then a slow creep so it never looks frozen.
      const amount = PUNCH_AMOUNT[i];
      const hit = Math.min(0.9, 0.5 / seconds);
      if (u < hit) {
        const x = u / hit - 1;
        const back = 1 + 2 * x * x * x + x * x; // 0 → 1 with a small overshoot (easeOutBack, c1 = 1)
        return set(o, 1 + amount * back, 0, 0, 0, 0, 0);
      }
      return set(o, 1 + amount * (1 + 0.08 * ((u - hit) / (1 - hit))), 0, 0, 0, 0, 0);
    }
    default: return set(o, 1, 0, 0, 0, 0, 0);
  }
}

/** The framed photograph's destination rectangle moved by `m` about its own centre, in output pixels (not rounded). Rotation is applied when drawing. */
export function moveRectInto(out: Rect, dest: Rect, m: MotionState, W: number, H: number): Rect {
  const w = dest.width * m.scale;
  const h = dest.height * m.scale;
  // Where the photograph covers the frame on an axis, it may only pan by its real overflow (an edge never shows).
  // Where it does not (Fit leaves bars), there is no edge to protect, so panning moves it a small fixed amount.
  const spare = (size: number, frame: number, base: number) => (base >= frame - 1 ? Math.max(0, (size - frame) / 2) : Math.max((size - frame) / 2, MIN_PAN_FRACTION * frame, 0));
  out.x = dest.x + dest.width / 2 - w / 2 + m.panX * spare(w, W, dest.width) + m.shiftX * W;
  out.y = dest.y + dest.height / 2 - h / 2 + m.panY * spare(h, H, dest.height) + m.shiftY * H;
  out.width = w;
  out.height = h;
  return out;
}
export function moveRect(dest: Rect, m: MotionState, W: number, H: number): Rect {
  return moveRectInto({ x: 0, y: 0, width: 0, height: 0 }, dest, m, W, H);
}

const scratch: Rect = { x: 0, y: 0, width: 0, height: 0 };
type Ctx = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;

function blit(ctx: Ctx, src: CanvasImageSource, sx: number, sy: number, sw: number, sh: number, d: Rect, rot: number): void {
  if (rot === 0) {
    ctx.drawImage(src, sx, sy, sw, sh, d.x, d.y, d.width, d.height);
    return;
  }
  ctx.save();
  ctx.translate(d.x + d.width / 2, d.y + d.height / 2);
  ctx.rotate(rot);
  ctx.drawImage(src, sx, sy, sw, sh, -d.width / 2, -d.height / 2, d.width, d.height);
  ctx.restore();
}

/**
 * Draws a photograph with its existing crop and framing, moved by `m`. With NO_MOTION this is the same
 * rectangle `drawItem` uses (apart from rounding). `src` may be a decoded bitmap at any resolution.
 * Uses no per-call allocation beyond what `placeItem` does.
 */
export function drawMovedItem(ctx: Ctx, src: CanvasImageSource, srcW: number, srcH: number, item: PhotoGeometry, W: number, H: number, m: MotionState): void {
  const { src: s, dest } = placeItem(item, W, H);
  const d = moveRectInto(scratch, dest, m, W, H);
  const kx = srcW / item.width, ky = srcH / item.height;
  blit(ctx, src, s.x * kx, s.y * ky, s.width * kx, s.height * ky, d, m.rot);
}

export type PhotoGeometry = Pick<Extract<MediaItem, { kind: "image" }>, "width" | "height" | "crop" | "framing">;

/** Effects that rotate the photograph. Rotating a 12-megapixel bitmap every frame is the expensive case (measured ~2x), so these use a framed layer. */
export const ROTATING_MOTIONS: readonly PhotoMotion[] = ["shake", "wobble", "swing", "spin", "dance"];
export const usesPhotoLayer = (m: PhotoMotion) => ROTATING_MOTIONS.includes(m);
/** Longest side of a photo layer in pixels (about the size the photograph is actually drawn at in a 1080×1920 frame). */
export const LAYER_MAX_EDGE = 2600;

/** The photograph already cropped and framed, drawn once at output size, then moved cheaply every frame. */
export interface PhotoLayer { canvas: CanvasImageSource; width: number; height: number; dest: Rect }

/** Resamples the photograph (crop + framing applied) into a layer once. The caller may close the decoded bitmap afterwards. */
export function buildPhotoLayer(
  create: (w: number, h: number) => { canvas: CanvasImageSource; ctx: Ctx },
  src: CanvasImageSource, srcW: number, srcH: number, item: PhotoGeometry, W: number, H: number,
): PhotoLayer {
  const { src: s, dest } = placeItem(item, W, H);
  const k = Math.min(1, LAYER_MAX_EDGE / Math.max(1, dest.width, dest.height));
  const width = Math.max(1, Math.round(dest.width * k));
  const height = Math.max(1, Math.round(dest.height * k));
  const c = create(width, height);
  c.ctx.imageSmoothingQuality = "high";
  const kx = srcW / item.width, ky = srcH / item.height;
  c.ctx.drawImage(src, s.x * kx, s.y * ky, s.width * kx, s.height * ky, 0, 0, width, height);
  return { canvas: c.canvas, width, height, dest };
}

export function drawMovedLayer(ctx: Ctx, layer: PhotoLayer, W: number, H: number, m: MotionState): void {
  blit(ctx, layer.canvas, 0, 0, layer.width, layer.height, moveRectInto(scratch, layer.dest, m, W, H), m.rot);
}

/** How a photograph segment is rendered: the original draw-once path unless the photo has motion. */
export function stillStrategy(item: MediaItem | null | undefined, motion: PhotoMotion): "static" | "motion" {
  return item?.kind === "image" && motion !== "none" ? "motion" : "static";
}
