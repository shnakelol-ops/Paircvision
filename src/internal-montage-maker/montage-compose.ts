// Montage Maker — frame drawing: branded background, contained (optionally
// cropped) media, caption band, title cards and the PáircVision wordmark. Layout
// maths is pure (exported for tests); drawing works on any 2D context.
// Text fitting and the bundled Barlow fonts are reused from Matchday Cover.

import { fitText, type FittedText, type MeasureText } from "../internal-matchday-pack/matchday-cover-text";
import { COVER_DISPLAY_STACK, COVER_TEXT_STACK } from "../internal-matchday-pack/matchday-cover-fonts";
import { DEFAULT_CAPTION_STYLE, normalizeHex, type TitleStyle, placeItem, type Background, type CaptionColour, type CaptionPreset, type CaptionSize, type CaptionStyle, type MediaItem, type Rect } from "./montage-plan";

export type Ctx2D = OffscreenCanvasRenderingContext2D | CanvasRenderingContext2D;

// wordPairc / wordVision are the Analysis Card wordmark colours (htFtDashboardRenderer TEXT / ACCENT); a test keeps them identical.
export const BRAND = { navy: "#0b1428", deep: "#050a16", green: "#16a34a", text: "#f8fafc", muted: "#cbd5e1", wordPairc: "#f8fafc", wordVision: "#22c55e" } as const;

export const captionFont = (size: number) => `600 ${size}px ${COVER_TEXT_STACK}`;
export const titleFont = (size: number) => `italic 800 ${size}px ${COVER_DISPLAY_STACK}`;
export const subtitleFont = (size: number) => `600 ${size}px ${COVER_DISPLAY_STACK}`;

type SpacedCtx = Ctx2D & { letterSpacing?: string };
export const measureWith = (ctx: Ctx2D, font: (size: number) => string, spacingEm = 0): MeasureText => (text, size) => {
  ctx.font = font(size);
  if ("letterSpacing" in ctx) (ctx as SpacedCtx).letterSpacing = spacingEm ? `${(spacingEm * size).toFixed(2)}px` : "0px";
  return ctx.measureText(text).width;
};

export interface TitleLook { font: (size: number) => string; subFont: (size: number) => string; upper: boolean; spacingEm: number; maxK: number; lineK: number; outline: boolean }
const ELEGANT_STACK = `Georgia, "Times New Roman", serif`;
/** Title typography. Classic is the original look, unchanged. Only fonts already bundled (Barlow) or the device's own serif are used: no downloads. */
export const TITLE_LOOKS: Record<TitleStyle, TitleLook> = {
  classic: { font: titleFont, subFont: subtitleFont, upper: true, spacingEm: 0, maxK: 1, lineK: 1.02, outline: false },
  normal: { font: captionFont, subFont: captionFont, upper: false, spacingEm: 0, maxK: 0.9, lineK: 1.1, outline: false },
  bold: { font: (n) => `800 ${n}px ${COVER_DISPLAY_STACK}`, subFont: subtitleFont, upper: true, spacingEm: 0, maxK: 1, lineK: 1.02, outline: false },
  italic: { font: (n) => `italic 600 ${n}px ${COVER_TEXT_STACK}`, subFont: (n) => `italic 600 ${n}px ${COVER_TEXT_STACK}`, upper: false, spacingEm: 0, maxK: 0.9, lineK: 1.1, outline: false },
  elegant: { font: (n) => `italic 400 ${n}px ${ELEGANT_STACK}`, subFont: (n) => `400 ${n}px ${ELEGANT_STACK}`, upper: false, spacingEm: 0.02, maxK: 0.95, lineK: 1.15, outline: false },
  cinematic: { font: (n) => `600 ${n}px ${COVER_DISPLAY_STACK}`, subFont: (n) => `600 ${n}px ${COVER_DISPLAY_STACK}`, upper: true, spacingEm: 0.22, maxK: 0.85, lineK: 1.15, outline: false },
  sportsBold: { font: titleFont, subFont: subtitleFont, upper: true, spacingEm: 0, maxK: 1.18, lineK: 0.98, outline: true },
};
export const titleLook = (style?: TitleStyle): TitleLook => TITLE_LOOKS[style ?? "classic"] ?? TITLE_LOOKS.classic;

export interface CaptionLook { font: (size: number) => string; upper: boolean; band: "box" | "banner" | null; underline: boolean; sizeK: number; lineK: number }

/** The four caption presets. Standard is the original caption, unchanged. */
export const CAPTION_LOOKS: Record<CaptionPreset, CaptionLook> = {
  standard: { font: captionFont, upper: false, band: "box", underline: false, sizeK: 1, lineK: 1.22 },
  bold: { font: titleFont, upper: true, band: null, underline: false, sizeK: 1.35, lineK: 1.04 },
  banner: { font: subtitleFont, upper: true, band: "banner", underline: false, sizeK: 1.15, lineK: 1.12 },
  signature: { font: captionFont, upper: false, band: null, underline: true, sizeK: 1.05, lineK: 1.22 },
};
export const CAPTION_SIZE_K: Record<CaptionSize, number> = { small: 0.8, medium: 1, large: 1.25 };

export interface CaptionLayout {
  fitted: FittedText;
  /** Background band (box or banner), or the text block when the preset has no band. */
  band: Rect;
  lineHeight: number;
  firstBaseline: number;
  align: "center" | "left";
  /** Text anchor: centre x when centred, left x when left-aligned. */
  textX: number;
  accent: Rect | null;
  underline: Rect | null;
}

/**
 * Caption block: up to two lines, never wider than the safe margin, at the top (below the watermark), middle or
 * bottom of the frame. The default style gives exactly the original bottom caption band.
 */
export function captionLayout(measure: MeasureText, rawText: string, W: number, H: number, style: CaptionStyle = DEFAULT_CAPTION_STYLE): CaptionLayout | null {
  if (!rawText.trim()) return null;
  const look = CAPTION_LOOKS[style.preset];
  const text = look.upper ? rawText.toUpperCase() : rawText;
  const unit = Math.min(W, H);
  const margin = Math.round(unit * 0.06);
  const padX = Math.round(unit * 0.035);
  const padY = Math.round(unit * 0.025);
  const accentW = look.band === "banner" ? Math.round(unit * 0.012) : 0;
  const maxSize = Math.round(unit * 0.058 * look.sizeK * CAPTION_SIZE_K[style.size]);
  const minSize = Math.min(maxSize, Math.round(unit * 0.03));
  const fitted = fitText(measure, text, { maxWidth: W - 2 * margin - 2 * padX - accentW, maxSize, minSize, maxLines: 2, wrapBelow: Math.round(maxSize * 0.8) });
  const lineHeight = Math.round(fitted.size * look.lineK);
  const textWidth = Math.max(...fitted.lines.map((l) => measure(l, fitted.size)));
  const bandW = Math.min(W - 2 * margin, Math.ceil(textWidth) + 2 * padX + accentW);
  const bandH = lineHeight * fitted.lines.length + 2 * padY;
  const lineGap = Math.round(fitted.size * 0.3);
  const underlineH = look.underline ? Math.max(2, Math.round(unit * 0.008)) : 0;
  const underlineTop = padY + Math.round(lineHeight * 0.8) + (fitted.lines.length - 1) * lineHeight + lineGap;
  const blockH = look.underline ? Math.max(bandH, underlineTop + underlineH) : bandH;
  const bottomGap = Math.round(H * (H > W ? 0.1 : 0.07));
  const wm = watermarkLayout(W, H);
  const topGap = Math.max(Math.round(H * (H > W ? 0.08 : 0.07)), wm.baseline + Math.round(wm.size * 0.3) + Math.round(unit * 0.03));
  const y = style.position === "top" ? topGap : style.position === "middle" ? Math.round((H - blockH) / 2) : H - bottomGap - blockH;
  const x = look.band === "banner" ? margin : Math.round((W - bandW) / 2);
  const band = { x, y, width: bandW, height: bandH };
  const firstBaseline = band.y + padY + Math.round(lineHeight * 0.8);
  const accent = accentW ? { x: band.x, y: band.y, width: accentW, height: bandH } : null;
  const uw = Math.min(Math.ceil(textWidth), Math.round(unit * 0.16));
  const underline = look.underline ? { x: Math.round((W - uw) / 2), y: band.y + underlineTop, width: uw, height: underlineH } : null;
  return { fitted, band, lineHeight, firstBaseline, align: accentW ? "left" : "center", textX: accentW ? band.x + accentW + padX : W / 2, accent, underline };
}

export interface TitleLayout { title: FittedText; subtitle: FittedText | null; titleY: number; subtitleY: number; accent: Rect }

export function titleLayout(measureTitle: MeasureText, measureSub: MeasureText, title: string, subtitle: string, W: number, H: number, look: TitleLook = TITLE_LOOKS.classic, underline = true): TitleLayout {
  const unit = Math.min(W, H);
  const maxWidth = W * 0.84;
  const t = fitText(measureTitle, look.upper ? title.toUpperCase() : title, { maxWidth, maxSize: Math.round(unit * 0.14 * look.maxK), minSize: Math.round(unit * 0.06), maxLines: 2, wrapBelow: Math.round(unit * 0.1 * look.maxK) });
  const s = subtitle.trim() ? fitText(measureSub, subtitle, { maxWidth, maxSize: Math.round(unit * 0.055), minSize: Math.round(unit * 0.03), maxLines: 2, wrapBelow: Math.round(unit * 0.045) }) : null;
  const titleLine = Math.round(t.size * look.lineK);
  const subLine = s ? Math.round(s.size * 1.25) : 0;
  const gap = Math.round(unit * 0.04);
  const accentH = underline ? Math.round(unit * 0.012) : 0;
  const blockH = titleLine * t.lines.length + (underline ? gap + accentH : 0) + (s ? gap + subLine * s.lines.length : 0);
  let y = Math.round((H - blockH) / 2);
  const titleY = y + Math.round(titleLine * 0.82);
  y += titleLine * t.lines.length + gap;
  const accentW = Math.round(unit * 0.16);
  const accent = { x: Math.round((W - accentW) / 2), y, width: accentW, height: Math.round(unit * 0.012) };
  y += underline ? accent.height + gap : 0;
  return { title: t, subtitle: s, titleY, subtitleY: y + Math.round(subLine * 0.8), accent };
}

export interface TextRun { text: string; color: string | null }

/** Splits a line so every "PáircVision" (any case, with or without the fada) reads as white Páirc + green Vision. */
export function brandRuns(line: string): TextRun[] {
  const runs: TextRun[] = [];
  const re = /(p[áa]irc)(vision)/giu;
  let last = 0;
  for (const m of line.matchAll(re)) {
    const i = m.index ?? 0;
    if (i > last) runs.push({ text: line.slice(last, i), color: null });
    runs.push({ text: m[1], color: BRAND.wordPairc }, { text: m[2], color: BRAND.wordVision });
    last = i + m[0].length;
  }
  if (last < line.length || runs.length === 0) runs.push({ text: line.slice(last), color: null });
  return runs;
}

/** Draws a line centred on `cx`, colouring any PáircVision wordmark; other text uses the current fillStyle. */
function setSpacing(ctx: Ctx2D, px: number): void {
  if ("letterSpacing" in ctx) (ctx as SpacedCtx).letterSpacing = px ? `${px.toFixed(2)}px` : "0px";
}

function fillBranded(ctx: Ctx2D, line: string, cx: number, y: number, outline = 0): void {
  const runs = brandRuns(line);
  const stroke = (t: string, x: number) => {
    if (!outline) return;
    ctx.save();
    ctx.lineWidth = outline;
    ctx.lineJoin = "round";
    ctx.strokeStyle = "rgba(0,0,0,0.6)";
    ctx.strokeText(t, x, y);
    ctx.restore();
  };
  if (runs.length === 1 && runs[0].color === null) {
    ctx.textAlign = "center";
    stroke(line, cx);
    ctx.fillText(line, cx, y);
    return;
  }
  const base = ctx.fillStyle;
  const widths = runs.map((r) => ctx.measureText(r.text).width);
  let x = cx - widths.reduce((a, b) => a + b, 0) / 2;
  ctx.textAlign = "left";
  runs.forEach((r, i) => {
    ctx.fillStyle = r.color ?? base;
    stroke(r.text, x);
    ctx.fillText(r.text, x, y);
    x += widths[i];
  });
  ctx.fillStyle = base;
  ctx.textAlign = "center";
}

export const wordmarkFont = (size: number) => `800 ${size}px ${COVER_DISPLAY_STACK}`;

export interface WatermarkLayout { size: number; right: number; baseline: number; margin: number }

/** Corner wordmark: top-right, inset from both edges by at least 5% of the short side. */
export function watermarkLayout(W: number, H: number): WatermarkLayout {
  const unit = Math.min(W, H);
  const size = Math.round(unit * 0.042);
  const margin = Math.round(unit * 0.05);
  return { size, right: W - margin, baseline: margin + Math.round(size * 0.8), margin };
}

export function drawBackground(ctx: Ctx2D, W: number, H: number, bg: Background): void {
  if (bg === "black") {
    ctx.fillStyle = "#000";
    ctx.fillRect(0, 0, W, H);
    return;
  }
  const g = ctx.createLinearGradient(0, 0, 0, H);
  g.addColorStop(0, BRAND.navy);
  g.addColorStop(1, BRAND.deep);
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, W, H);
  const glow = ctx.createRadialGradient(W / 2, H * 1.05, 0, W / 2, H * 1.05, Math.max(W, H) * 0.6);
  glow.addColorStop(0, "rgba(22,163,74,0.20)");
  glow.addColorStop(1, "rgba(22,163,74,0)");
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, W, H);
}

/** Draws the whole (cropped) source inside the frame, keeping its aspect ratio. */
/**
 * Draws an item with its edge crop and framing. `src` is the item's picture at any uniform scale of its display size
 * (a full-size bitmap, or a smaller decoded video frame); the canvas clips anything outside the frame.
 */
export function drawItem(ctx: Ctx2D, src: CanvasImageSource, srcW: number, srcH: number, item: Pick<MediaItem, "width" | "height" | "crop" | "framing">, W: number, H: number): void {
  const { src: s, dest: d } = placeItem(item, W, H);
  const kx = srcW / item.width, ky = srcH / item.height;
  ctx.drawImage(src, s.x * kx, s.y * ky, s.width * kx, s.height * ky, d.x, d.y, d.width, d.height);
}

function roundRect(ctx: Ctx2D, r: Rect, radius: number): void {
  ctx.beginPath();
  if (typeof (ctx as CanvasRenderingContext2D).roundRect === "function") (ctx as CanvasRenderingContext2D).roundRect(r.x, r.y, r.width, r.height, radius);
  else ctx.rect(r.x, r.y, r.width, r.height);
}

/** Colour pieces of caption line `i` of `n`: White & Green makes the second line (or a single line's last word) green. */
export function captionRuns(line: string, i: number, n: number, colour: CaptionColour, custom?: string): TextRun[] {
  const white = BRAND.text, green = BRAND.wordVision;
  let parts: TextRun[];
  const hex = colour === "custom" ? normalizeHex(custom) : null;
  if (hex) parts = [{ text: line, color: hex }];
  else if (colour === "white" || colour === "custom") parts = [{ text: line, color: white }];
  else if (colour === "green") parts = [{ text: line, color: green }];
  else if (n > 1) parts = [{ text: line, color: i === 0 ? white : green }];
  else {
    const cut = line.lastIndexOf(" ");
    parts = cut > 0 ? [{ text: line.slice(0, cut + 1), color: white }, { text: line.slice(cut + 1), color: green }] : [{ text: line, color: green }];
  }
  return parts.flatMap((p) => brandRuns(p.text).map((r) => ({ text: r.text, color: r.color ?? p.color })));
}

function fillRuns(ctx: Ctx2D, runs: TextRun[], x: number, y: number, align: "center" | "left", stroke: boolean): void {
  const draw = (t: string, at: number, color: string | null) => {
    if (stroke) ctx.strokeText(t, at, y);
    else {
      ctx.fillStyle = color ?? BRAND.text;
      ctx.fillText(t, at, y);
    }
  };
  if (runs.length === 1) {
    ctx.textAlign = align;
    draw(runs[0].text, x, runs[0].color);
    return;
  }
  const widths = runs.map((r) => ctx.measureText(r.text).width);
  let at = align === "center" ? x - widths.reduce((a, b) => a + b, 0) / 2 : x;
  ctx.textAlign = "left";
  runs.forEach((r, i) => {
    draw(r.text, at, r.color);
    at += widths[i];
  });
}

export function drawCaption(ctx: Ctx2D, text: string, W: number, H: number, style: CaptionStyle = DEFAULT_CAPTION_STYLE): void {
  const look = CAPTION_LOOKS[style.preset];
  const layout = captionLayout(measureWith(ctx, look.font), text, W, H, style);
  if (!layout) return;
  const unit = Math.min(W, H);
  ctx.save();
  if (look.band === "box") {
    ctx.fillStyle = "rgba(5,10,22,0.82)";
    roundRect(ctx, layout.band, Math.round(unit * 0.02));
    ctx.fill();
  } else if (look.band === "banner") {
    ctx.fillStyle = "rgba(11,20,40,0.92)";
    ctx.fillRect(layout.band.x, layout.band.y, layout.band.width, layout.band.height);
  }
  if (layout.accent) {
    ctx.fillStyle = BRAND.green;
    ctx.fillRect(layout.accent.x, layout.accent.y, layout.accent.width, layout.accent.height);
  }
  ctx.textBaseline = "alphabetic";
  ctx.font = look.font(layout.fitted.size);
  const n = layout.fitted.lines.length;
  const pass = (stroke: boolean) => layout.fitted.lines.forEach((line, i) => fillRuns(ctx, captionRuns(line, i, n, style.colour, style.customColour), layout.textX, layout.firstBaseline + i * layout.lineHeight, layout.align, stroke));
  if (look.band === null) {
    // No band behind the text: a dark outline with a soft shadow, drawn under all the letters, keeps it readable on bright footage.
    ctx.save();
    ctx.strokeStyle = "rgba(5,10,22,0.88)";
    ctx.lineWidth = Math.max(3, Math.round(layout.fitted.size * 0.16));
    ctx.lineJoin = "round";
    ctx.shadowColor = "rgba(0,0,0,0.6)";
    ctx.shadowBlur = Math.round(layout.fitted.size * 0.25);
    ctx.shadowOffsetY = Math.max(1, Math.round(layout.fitted.size * 0.05));
    pass(true);
    ctx.restore();
  }
  pass(false);
  if (layout.underline) {
    ctx.fillStyle = BRAND.green;
    ctx.fillRect(layout.underline.x, layout.underline.y, layout.underline.width, layout.underline.height);
  }
  ctx.restore();
}

/** Subtle "PáircVision" wordmark (white Páirc, green Vision) with a soft shadow so it reads over bright video. */
export function drawWatermark(ctx: Ctx2D, W: number, H: number): void {
  const L = watermarkLayout(W, H);
  ctx.save();
  ctx.font = wordmarkFont(L.size);
  ctx.textBaseline = "alphabetic";
  ctx.textAlign = "left";
  const pw = ctx.measureText("Páirc").width;
  const vw = ctx.measureText("Vision").width;
  const x = L.right - pw - vw;
  ctx.globalAlpha = 0.85;
  ctx.shadowColor = "rgba(0,0,0,0.55)";
  ctx.shadowBlur = Math.round(L.size * 0.25);
  ctx.shadowOffsetY = Math.max(1, Math.round(L.size * 0.04));
  ctx.fillStyle = BRAND.wordPairc;
  ctx.fillText("Páirc", x, L.baseline);
  ctx.fillStyle = BRAND.wordVision;
  ctx.fillText("Vision", x + pw, L.baseline);
  ctx.restore();
}

export function drawTitleCard(ctx: Ctx2D, title: string, subtitle: string, W: number, H: number, bg: Background, colour?: string | null, style?: TitleStyle, underline?: boolean): void {
  const custom = normalizeHex(colour);
  const look = titleLook(style);
  const line = underline !== false; // absent = the original green line
  drawBackground(ctx, W, H, bg);
  const L = titleLayout(measureWith(ctx, look.font, look.spacingEm), measureWith(ctx, look.subFont, look.spacingEm), title, subtitle, W, H, look, line);
  ctx.textAlign = "center";
  ctx.textBaseline = "alphabetic";
  ctx.fillStyle = custom ?? BRAND.text;
  ctx.font = look.font(L.title.size);
  setSpacing(ctx, look.spacingEm * L.title.size);
  const titleLine = Math.round(L.title.size * look.lineK);
  const outline = look.outline ? Math.max(2, Math.round(L.title.size * 0.07)) : 0;
  L.title.lines.forEach((l, i) => fillBranded(ctx, l, W / 2, L.titleY + i * titleLine, outline));
  if (line) {
    ctx.fillStyle = BRAND.green;
    ctx.fillRect(L.accent.x, L.accent.y, L.accent.width, L.accent.height);
  }
  if (L.subtitle) {
    ctx.fillStyle = custom ?? BRAND.muted;
    ctx.font = look.subFont(L.subtitle.size);
    setSpacing(ctx, look.spacingEm * L.subtitle.size);
    const subLine = Math.round(L.subtitle.size * 1.25);
    L.subtitle.lines.forEach((l, i) => fillBranded(ctx, l, W / 2, L.subtitleY + i * subLine, 0));
  }
  setSpacing(ctx, 0);
}
