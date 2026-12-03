// Montage Maker — frame drawing: branded background, contained (optionally
// cropped) media, caption band, title cards and the PáircVision wordmark. Layout
// maths is pure (exported for tests); drawing works on any 2D context.
// Text fitting and the bundled Barlow fonts are reused from Matchday Cover.

import { fitText, type FittedText, type MeasureText } from "../internal-matchday-pack/matchday-cover-text";
import { COVER_DISPLAY_STACK, COVER_TEXT_STACK } from "../internal-matchday-pack/matchday-cover-fonts";
import { placeItem, type Background, type MediaItem, type Rect } from "./montage-plan";

export type Ctx2D = OffscreenCanvasRenderingContext2D | CanvasRenderingContext2D;

// wordPairc / wordVision are the Analysis Card wordmark colours (htFtDashboardRenderer TEXT / ACCENT); a test keeps them identical.
export const BRAND = { navy: "#0b1428", deep: "#050a16", green: "#16a34a", text: "#f8fafc", muted: "#cbd5e1", wordPairc: "#f8fafc", wordVision: "#22c55e" } as const;

export const captionFont = (size: number) => `600 ${size}px ${COVER_TEXT_STACK}`;
export const titleFont = (size: number) => `italic 800 ${size}px ${COVER_DISPLAY_STACK}`;
export const subtitleFont = (size: number) => `600 ${size}px ${COVER_DISPLAY_STACK}`;

export const measureWith = (ctx: Ctx2D, font: (size: number) => string): MeasureText => (text, size) => {
  ctx.font = font(size);
  return ctx.measureText(text).width;
};

export interface CaptionLayout { fitted: FittedText; band: Rect; lineHeight: number; firstBaseline: number }

/** Caption band near the bottom of the frame, up to two lines, never wider than the frame margin. */
export function captionLayout(measure: MeasureText, text: string, W: number, H: number): CaptionLayout | null {
  if (!text.trim()) return null;
  const unit = Math.min(W, H);
  const margin = Math.round(unit * 0.06);
  const padX = Math.round(unit * 0.035);
  const padY = Math.round(unit * 0.025);
  const maxSize = Math.round(unit * 0.058);
  const fitted = fitText(measure, text, { maxWidth: W - 2 * margin - 2 * padX, maxSize, minSize: Math.round(unit * 0.03), maxLines: 2, wrapBelow: Math.round(maxSize * 0.8) });
  const lineHeight = Math.round(fitted.size * 1.22);
  const textWidth = Math.max(...fitted.lines.map((l) => measure(l, fitted.size)));
  const bandW = Math.min(W - 2 * margin, Math.ceil(textWidth) + 2 * padX);
  const bandH = lineHeight * fitted.lines.length + 2 * padY;
  const bottomGap = Math.round(H * (H > W ? 0.1 : 0.07));
  const band = { x: Math.round((W - bandW) / 2), y: H - bottomGap - bandH, width: bandW, height: bandH };
  return { fitted, band, lineHeight, firstBaseline: band.y + padY + Math.round(lineHeight * 0.8) };
}

export interface TitleLayout { title: FittedText; subtitle: FittedText | null; titleY: number; subtitleY: number; accent: Rect }

export function titleLayout(measureTitle: MeasureText, measureSub: MeasureText, title: string, subtitle: string, W: number, H: number): TitleLayout {
  const unit = Math.min(W, H);
  const maxWidth = W * 0.84;
  const t = fitText(measureTitle, title.toUpperCase(), { maxWidth, maxSize: Math.round(unit * 0.14), minSize: Math.round(unit * 0.06), maxLines: 2, wrapBelow: Math.round(unit * 0.1) });
  const s = subtitle.trim() ? fitText(measureSub, subtitle, { maxWidth, maxSize: Math.round(unit * 0.055), minSize: Math.round(unit * 0.03), maxLines: 2, wrapBelow: Math.round(unit * 0.045) }) : null;
  const titleLine = Math.round(t.size * 1.02);
  const subLine = s ? Math.round(s.size * 1.25) : 0;
  const gap = Math.round(unit * 0.04);
  const blockH = titleLine * t.lines.length + gap + Math.round(unit * 0.012) + (s ? gap + subLine * s.lines.length : 0);
  let y = Math.round((H - blockH) / 2);
  const titleY = y + Math.round(titleLine * 0.82);
  y += titleLine * t.lines.length + gap;
  const accentW = Math.round(unit * 0.16);
  const accent = { x: Math.round((W - accentW) / 2), y, width: accentW, height: Math.round(unit * 0.012) };
  y += accent.height + gap;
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
function fillBranded(ctx: Ctx2D, line: string, cx: number, y: number): void {
  const runs = brandRuns(line);
  if (runs.length === 1 && runs[0].color === null) {
    ctx.textAlign = "center";
    ctx.fillText(line, cx, y);
    return;
  }
  const base = ctx.fillStyle;
  const widths = runs.map((r) => ctx.measureText(r.text).width);
  let x = cx - widths.reduce((a, b) => a + b, 0) / 2;
  ctx.textAlign = "left";
  runs.forEach((r, i) => {
    ctx.fillStyle = r.color ?? base;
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

export function drawCaption(ctx: Ctx2D, text: string, W: number, H: number): void {
  const layout = captionLayout(measureWith(ctx, captionFont), text, W, H);
  if (!layout) return;
  ctx.fillStyle = "rgba(5,10,22,0.82)";
  roundRect(ctx, layout.band, Math.round(Math.min(W, H) * 0.02));
  ctx.fill();
  ctx.fillStyle = BRAND.text;
  ctx.textAlign = "center";
  ctx.textBaseline = "alphabetic";
  ctx.font = captionFont(layout.fitted.size);
  layout.fitted.lines.forEach((line, i) => fillBranded(ctx, line, W / 2, layout.firstBaseline + i * layout.lineHeight));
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

export function drawTitleCard(ctx: Ctx2D, title: string, subtitle: string, W: number, H: number, bg: Background): void {
  drawBackground(ctx, W, H, bg);
  const L = titleLayout(measureWith(ctx, titleFont), measureWith(ctx, subtitleFont), title, subtitle, W, H);
  ctx.textAlign = "center";
  ctx.textBaseline = "alphabetic";
  ctx.fillStyle = BRAND.text;
  ctx.font = titleFont(L.title.size);
  const titleLine = Math.round(L.title.size * 1.02);
  L.title.lines.forEach((line, i) => fillBranded(ctx, line, W / 2, L.titleY + i * titleLine));
  ctx.fillStyle = BRAND.green;
  ctx.fillRect(L.accent.x, L.accent.y, L.accent.width, L.accent.height);
  if (L.subtitle) {
    ctx.fillStyle = BRAND.muted;
    ctx.font = subtitleFont(L.subtitle.size);
    const subLine = Math.round(L.subtitle.size * 1.25);
    L.subtitle.lines.forEach((line, i) => fillBranded(ctx, line, W / 2, L.subtitleY + i * subLine));
  }
}
