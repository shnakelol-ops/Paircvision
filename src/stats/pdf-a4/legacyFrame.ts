// Full Review PDF — Option C presentation for pages not yet redesigned at A4.
//
// 1. Theme: while a legacy page builder runs (synchronously), every 2-D context
//    it creates is given Option C colours at draw time and the bundled Inter
//    family at Roboto-equivalent metrics (PDF_FONT_FAMILY_COMPAT). Colour is remapped per draw call by role (text / fill / line); text
//    strings, positions, font sizes and every computed value are untouched.
//    Pitch drawings (anything inside a turf rectangle) are never altered, so
//    turf, markings, markers and their positions are exactly as before.
//    This is the remapping validated in the Phase 1 trial (integrity: identical
//    text, positions and sizes on all pages).
// 2. A4: the legacy 1920 × 1080 page canvas is enlarged to 1920 × 1358 before
//    drawing and the page draws 1:1, top-aligned, so it is no longer stretched
//    1.257× vertically. Circles stay circles; every pitch keeps its drawn shape.

import { PDF_FONT_FAMILY_COMPAT } from "./fonts";
import { A4_H, A4_W } from "./kit";
import { paletteFor, type PdfTone } from "./palette";

type RGBA = [number, number, number, number];

function parse(c: unknown): RGBA | null {
  if (typeof c !== "string") return null;
  let m = /^#([0-9a-f]{6})$/i.exec(c);
  if (m) { const n = parseInt(m[1], 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255, 1]; }
  m = /^#([0-9a-f]{3})$/i.exec(c);
  if (m) { const h = m[1]; return [parseInt(h[0] + h[0], 16), parseInt(h[1] + h[1], 16), parseInt(h[2] + h[2], 16), 1]; }
  m = /^rgba?\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)\s*(?:,\s*([\d.]+)\s*)?\)$/i.exec(c);
  if (m) return [+m[1], +m[2], +m[3], m[4] === undefined ? 1 : +m[4]];
  return null;
}
const hex = (r: number, g: number, b: number) => "#" + [r, g, b].map((v) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, "0")).join("");
const fmt = (r: number, g: number, b: number, a: number) => (a >= 0.999 ? hex(r, g, b) : `rgba(${Math.round(r)},${Math.round(g)},${Math.round(b)},${+a.toFixed(3)})`);
const lin = (v: number) => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); };
const lum = (r: number, g: number, b: number) => 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
function hsl(r: number, g: number, b: number): [number, number, number] {
  r /= 255; g /= 255; b /= 255;
  const mx = Math.max(r, g, b), mn = Math.min(r, g, b); const l = (mx + mn) / 2;
  if (mx === mn) return [0, 0, l];
  const d = mx - mn; const s = l > 0.5 ? d / (2 - mx - mn) : d / (mx + mn);
  const h = mx === r ? (g - b) / d + (g < b ? 6 : 0) : mx === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return [h * 60, s, l];
}
type Family = "neutral" | "red" | "orange" | "amber" | "green" | "cyan" | "blue" | "purple" | "pink";
function family(r: number, g: number, b: number): Family {
  const [h, s] = hsl(r, g, b);
  if (s < 0.28 || Math.max(r, g, b) - Math.min(r, g, b) < 28) return "neutral";
  if (h >= 345 || h < 15) return "red";
  if (h < 45) return "orange";
  if (h < 65) return "amber";
  if (h < 170) return "green";
  if (h < 200) return "cyan";
  if (h < 250) return "blue";
  if (h < 290) return "purple";
  return "pink";
}
function isTurf([r, g, b]: RGBA): boolean {
  const [h, s] = hsl(r, g, b); const L = lum(r, g, b);
  return h >= 85 && h <= 165 && s >= 0.2 && L >= 0.015 && L <= 0.3;
}

type Map3 = {
  text(c: RGBA): string | null;
  shape(c: RGBA, bb: number[] | null): string | null | "drop";
  line(c: RGBA, w: number): string | null | "drop";
};

/** Option A rules — dark pages of Option C (front matter). */
const DARK_MAP: Map3 = {
  text([r, g, b, a]) {
    const L = lum(r, g, b); const f = family(r, g, b);
    if (f === "neutral") {
      if (L >= 0.55) return fmt(248, 250, 252, Math.max(a, 0.98));
      if (L >= 0.12) return fmt(203, 213, 225, Math.max(a, 0.95));
      return fmt(148, 163, 184, 1);
    }
    const m: Partial<Record<Family, RGBA>> = { blue: [241, 245, 249, 1], cyan: [103, 232, 249, 1], purple: [196, 181, 253, 1], green: [74, 222, 128, 1], red: [252, 129, 129, 1], pink: [251, 113, 133, 1], amber: [251, 191, 36, 1], orange: [251, 146, 60, 1] };
    const v = m[f]; return v ? fmt(v[0], v[1], v[2], v[3]) : null;
  },
  shape([r, g, b, a], bb) {
    if (family(r, g, b) === "neutral" && lum(r, g, b) > 0.5 && a < 0.08) {
      if (bb && bb[3] - bb[1] > 60) return "drop";
      return fmt(255, 255, 255, Math.min(a, 0.035));
    }
    return null;
  },
  line([r, g, b, a], w) {
    const f = family(r, g, b);
    if (w <= 2.01 && a < 0.3 && f === "neutral") return "drop";
    if (w <= 2.01 && f === "neutral" && lum(r, g, b) < 0.04 && a >= 0.3) return "drop";
    return null;
  },
};

/** Option B rules — light analytical pages of Option C. */
const LIGHT_MAP: Map3 = {
  text([r, g, b]) {
    const L = lum(r, g, b); const f = family(r, g, b);
    if (f === "neutral") {
      if (L >= 0.55) return "#0f172a";
      if (L >= 0.12) return "#475569";
      if (L >= 0.03) return "#52627a";
      return "#0f172a";
    }
    const m: Partial<Record<Family, string>> = { blue: "#1e40af", cyan: "#0e7490", purple: "#6d28d9", green: "#166534", red: "#b91c1c", pink: "#b91c1c", amber: "#92400e", orange: "#9a3412" };
    return m[f] ?? null;
  },
  shape([r, g, b, a]) {
    const f = family(r, g, b); const L = lum(r, g, b);
    if (f === "neutral") {
      if (L < 0.02 && a > 0.9) return fmt(248, 250, 252, a);
      if (L < 0.06 && a > 0.5) return fmt(255, 255, 255, a);
      if (L > 0.5 && a < 0.2) return fmt(15, 23, 42, Math.min(a * 0.6, 0.04));
      if (L > 0.5) return fmt(15, 23, 42, a);
      if (L < 0.2) return fmt(226, 232, 240, a);
      return fmt(148, 163, 184, a);
    }
    if (L < 0.06 && a > 0.5) {
      const m: Partial<Record<Family, [number, number, number]>> = { blue: [243, 248, 255], cyan: [241, 253, 255], green: [245, 253, 248], red: [254, 245, 245], pink: [253, 245, 249], purple: [248, 246, 255], amber: [255, 252, 240], orange: [255, 249, 242] };
      const v = m[f] ?? [255, 255, 255]; return fmt(v[0], v[1], v[2], a);
    }
    if (a < 0.35) return fmt(r, g, b, Math.min(a * 0.9, 0.18));
    return null;
  },
  line([r, g, b, a], w) {
    const f = family(r, g, b); const L = lum(r, g, b);
    if (f === "neutral") {
      if (w <= 2.01 && a < 0.3) return "drop";
      if (L < 0.06) return "#e2e8f0";
      return "#cbd5e1";
    }
    if (L < 0.06) return "#e2e8f0";
    return null;
  },
};

const DIM_BELOW = 0.62;

type PathState = { bb: number[] | null; curved: boolean };

/** Gives one 2-D context Option C colours and the bundled font (instance-level). */
function themeContext(ctx: CanvasRenderingContext2D, tone: PdfTone, useBundledFont: boolean): void {
  const c = ctx as CanvasRenderingContext2D & { __pvThemed?: boolean };
  if (c.__pvThemed || typeof c.getTransform !== "function") return;
  c.__pvThemed = true;
  const M = tone === "dark" ? DARK_MAP : LIGHT_MAP;
  const dimColour = tone === "dark" ? "#94a3b8" : "#52627a";
  const pitch: number[][] = [];
  let path: PathState = { bb: null, curved: false };
  const tx = (x: number, y: number) => { const t = c.getTransform(); return [t.a * x + t.c * y + t.e, t.b * x + t.d * y + t.f]; };
  const grow = (x: number, y: number) => { const [X, Y] = tx(x, y); const b = path.bb; if (!b) path.bb = [X, Y, X, Y]; else { b[0] = Math.min(b[0], X); b[1] = Math.min(b[1], Y); b[2] = Math.max(b[2], X); b[3] = Math.max(b[3], Y); } };
  // Pitch drawing = wholly inside a turf rectangle, or centred inside one and no larger
  // than ~1.5 pitches (markings such as the football 40 m arcs extend past the turf edge).
  const inPitch = (bb: number[] | null) => !!bb && pitch.some((r) => {
    if (bb[0] >= r[0] - 2 && bb[1] >= r[1] - 2 && bb[2] <= r[2] + 2 && bb[3] <= r[3] + 2) return true;
    const cx = (bb[0] + bb[2]) / 2, cy = (bb[1] + bb[3]) / 2;
    const area = (bb[2] - bb[0]) * (bb[3] - bb[1]), pitchArea = (r[2] - r[0]) * (r[3] - r[1]);
    return cx >= r[0] && cx <= r[2] && cy >= r[1] && cy <= r[3] && area <= 1.5 * pitchArea;
  });
  const turfStyle = (st: unknown) => (typeof st === "string" ? (() => { const v = parse(st); return !!v && isTurf(v); })() : !!(st as { __pvTurf?: boolean } | null)?.__pvTurf);
  const proto = Object.getPrototypeOf(c) as CanvasRenderingContext2D;
  const call = <K extends keyof CanvasRenderingContext2D>(k: K, args: unknown[]) => (proto[k] as unknown as (...a: unknown[]) => unknown).apply(c, args);
  const withStyle = <T>(prop: "fillStyle" | "strokeStyle" | "globalAlpha", value: string | number | null, fn: () => T): T => {
    if (value == null) return fn();
    const prev = c[prop]; (c as unknown as Record<string, unknown>)[prop] = value;
    try { return fn(); } finally { (c as unknown as Record<string, unknown>)[prop] = prev; }
  };

  // Font family → bundled Inter (sizes and weights unchanged).
  if (useBundledFont) {
    const desc = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(c), "font");
    if (desc?.get && desc.set) {
      Object.defineProperty(c, "font", {
        configurable: true,
        get: () => desc.get!.call(c),
        set: (v: string) => desc.set!.call(c, typeof v === "string" && !v.includes(PDF_FONT_FAMILY_COMPAT) ? v.replace(/(^|[\s,])sans-serif\b/, `$1"${PDF_FONT_FAMILY_COMPAT}", sans-serif`) : v),
      });
      c.font = desc.get.call(c) as string;
    }
  }

  c.beginPath = function () { path = { bb: null, curved: false }; return call("beginPath", []) as void; };
  c.moveTo = function (x: number, y: number) { grow(x, y); return call("moveTo", [x, y]) as void; };
  c.lineTo = function (x: number, y: number) { grow(x, y); return call("lineTo", [x, y]) as void; };
  for (const k of ["rect", "roundRect"] as const) {
    if (typeof proto[k] !== "function") continue;
    (c as unknown as Record<string, unknown>)[k] = function (x: number, y: number, w: number, h: number, ...rest: unknown[]) { grow(x, y); grow(x + w, y + h); return call(k, [x, y, w, h, ...rest]); };
  }
  for (const k of ["arc", "ellipse", "arcTo", "bezierCurveTo", "quadraticCurveTo"] as const) {
    if (typeof proto[k] !== "function") continue;
    (c as unknown as Record<string, unknown>)[k] = function (...a: number[]) {
      path.curved = true;
      if (k === "arc" || k === "ellipse") { const r = k === "arc" ? a[2] : Math.max(a[2], a[3]); grow(a[0] - r, a[1] - r); grow(a[0] + r, a[1] + r); }
      else for (let i = 0; i + 1 < a.length; i += 2) grow(a[i], a[i + 1]);
      return call(k, a);
    };
  }

  c.fillText = function (t: string, x: number, y: number, maxWidth?: number) {
    const [X, Y] = tx(x, y);
    const args = maxWidth === undefined ? [t, x, y] : [t, x, y, maxWidth];
    if (inPitch([X, Y, X, Y])) return call("fillText", args) as void;
    const rgba = parse(c.fillStyle);
    const dimmed = c.globalAlpha < DIM_BELOW;
    const col = dimmed ? dimColour : rgba ? M.text(rgba) : null;
    return withStyle("fillStyle", col, () => withStyle("globalAlpha", dimmed ? 1 : null, () => call("fillText", args) as void));
  };

  const fillLike = (k: "fill" | "fillRect") => function (...args: unknown[]) {
    const st = c.fillStyle;
    let bb: number[] | null;
    if (k === "fillRect") {
      const [x, y, w, h] = args as number[]; const a = tx(x, y), b = tx(x + w, y + h);
      bb = [Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[0], b[0]), Math.max(a[1], b[1])];
    } else bb = path.bb;
    if (bb && turfStyle(st) && (bb[2] - bb[0]) * (bb[3] - bb[1]) > 20000) { pitch.push(bb.slice()); return call(k, args); }
    if (inPitch(bb)) return call(k, args);
    const rgba = parse(st);
    if (k === "fillRect" && rgba && bb) {
      const w = bb[2] - bb[0], h = bb[3] - bb[1];
      if ((h <= 2.01 && w >= 60) || (w <= 2.01 && h >= 60)) {
        const lc = M.line(rgba, Math.min(w, h));
        if (lc === "drop") return undefined;
        return withStyle("fillStyle", lc, () => call(k, args));
      }
    }
    const col = rgba ? M.shape(rgba, bb) : null;
    if (col === "drop") return undefined;
    return withStyle("fillStyle", col, () => call(k, args));
  };
  c.fill = fillLike("fill") as CanvasRenderingContext2D["fill"];
  c.fillRect = fillLike("fillRect") as CanvasRenderingContext2D["fillRect"];

  const strokeLike = (k: "stroke" | "strokeRect") => function (...args: unknown[]) {
    let bb: number[] | null; let straight = !path.curved;
    if (k === "strokeRect") { const [x, y, w, h] = args as number[]; const a = tx(x, y), b = tx(x + w, y + h); bb = [Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[0], b[0]), Math.max(a[1], b[1])]; straight = true; }
    else bb = path.bb;
    if (inPitch(bb)) return call(k, args);
    const rgba = parse(c.strokeStyle);
    const col = rgba ? M.line(rgba, c.lineWidth) : null;
    if (col === "drop") return straight ? undefined : call(k, args);
    return withStyle("strokeStyle", col, () => call(k, args));
  };
  c.stroke = strokeLike("stroke") as CanvasRenderingContext2D["stroke"];
  c.strokeRect = strokeLike("strokeRect") as CanvasRenderingContext2D["strokeRect"];

  for (const k of ["createLinearGradient", "createRadialGradient"] as const) {
    (c as unknown as Record<string, unknown>)[k] = function (...a: number[]) {
      const g = call(k, a) as CanvasGradient & { __pvTurf?: boolean };
      const add = g.addColorStop.bind(g);
      g.addColorStop = (o: number, col: string) => {
        const v = parse(col);
        if (v && isTurf(v)) { g.__pvTurf = true; return add(o, col); }
        const m = v ? M.shape(v, null) : null;
        return add(o, m && m !== "drop" ? m : col);
      };
      return g;
    };
  }
}

/**
 * Runs a legacy page builder with Option C colours and the bundled font, then
 * places its 1920 × 1080 canvas 1:1 on an A4-proportioned page.
 */
export function renderLegacyPageA4(tone: PdfTone, build: () => HTMLCanvasElement, useBundledFont: boolean): HTMLCanvasElement {
  const Canvas = typeof HTMLCanvasElement !== "undefined" ? HTMLCanvasElement : null;
  if (!Canvas) return build();   // no real canvas (e.g. unit-test canvas mocks): nothing to recolour or resize
  const bg = paletteFor(tone).bg;
  const orig = Canvas.prototype.getContext;
  Canvas.prototype.getContext = function (this: HTMLCanvasElement & { __pvA4?: boolean }, type: string, ...rest: unknown[]) {
    // A 1920 × 1080 page canvas becomes A4-proportioned (1920 × 1358) before anything is drawn:
    // the page then draws 1:1 at its usual coordinates (top-aligned), so its text keeps the
    // positions the Guardian laboratory reads, and the extra 278 px is a plain band below.
    if (type === "2d" && !this.__pvA4 && this.width === 1920 && this.height === 1080) {
      this.__pvA4 = true;
      this.height = A4_H;
      const raw = (orig as (...a: unknown[]) => RenderingContext | null).call(this, type, ...rest) as CanvasRenderingContext2D | null;
      if (raw) { raw.fillStyle = bg; raw.fillRect(0, 0, A4_W, A4_H); }
    }
    const ctx = (orig as (...a: unknown[]) => RenderingContext | null).call(this, type, ...rest);
    if (type === "2d" && ctx) themeContext(ctx as CanvasRenderingContext2D, tone, useBundledFont);
    return ctx;
  } as typeof orig;
  let page: HTMLCanvasElement;
  try { page = build(); } finally { Canvas.prototype.getContext = orig; }
  return page.height === A4_H ? page : frameA4(page, tone);
}

/** Copies a canvas 1:1 onto an A4 page (fallback when a builder's page was not resized). */
export function frameA4(legacy: HTMLCanvasElement, tone: PdfTone): HTMLCanvasElement {
  const page = document.createElement("canvas");
  page.width = A4_W; page.height = A4_H;
  const ctx = page.getContext("2d");
  if (!ctx) return legacy;
  ctx.fillStyle = paletteFor(tone).bg;
  ctx.fillRect(0, 0, A4_W, A4_H);
  ctx.drawImage(legacy, 0, 0, legacy.width, legacy.height);   // 1:1 — no scaling in either axis
  legacy.width = 0; legacy.height = 0;                          // release early (Android memory)
  return page;
}
