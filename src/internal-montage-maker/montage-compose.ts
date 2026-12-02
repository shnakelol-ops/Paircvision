// Montage Maker — frame drawing: branded background, contained (optionally
// cropped) media, caption band, title cards and the PáircVision logo. Layout
// maths is pure (exported for tests); drawing works on any 2D context.
// Text fitting and the bundled Barlow fonts are reused from Matchday Cover.

import { fitText, type FittedText, type MeasureText } from "../internal-matchday-pack/matchday-cover-text";
import { COVER_DISPLAY_STACK, COVER_TEXT_STACK } from "../internal-matchday-pack/matchday-cover-fonts";
import { containRect, cropSourceRect, NO_CROP, type Background, type Crop, type Rect } from "./montage-plan";

export type Ctx2D = OffscreenCanvasRenderingContext2D | CanvasRenderingContext2D;

export const BRAND = { navy: "#0b1428", deep: "#050a16", green: "#16a34a", text: "#f8fafc", muted: "#cbd5e1" } as const;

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

export interface TitleLayout { title: FittedText; subtitle: FittedText | null; titleY: number; subtitleY: number; accent: Rect; logo: Rect | null }

export function titleLayout(measureTitle: MeasureText, measureSub: MeasureText, title: string, subtitle: string, W: number, H: number, withLogo: boolean, logoAspect: number): TitleLayout {
  const unit = Math.min(W, H);
  const maxWidth = W * 0.84;
  const t = fitText(measureTitle, title.toUpperCase(), { maxWidth, maxSize: Math.round(unit * 0.14), minSize: Math.round(unit * 0.06), maxLines: 2, wrapBelow: Math.round(unit * 0.1) });
  const s = subtitle.trim() ? fitText(measureSub, subtitle, { maxWidth, maxSize: Math.round(unit * 0.055), minSize: Math.round(unit * 0.03), maxLines: 2, wrapBelow: Math.round(unit * 0.045) }) : null;
  const titleLine = Math.round(t.size * 1.02);
  const subLine = s ? Math.round(s.size * 1.25) : 0;
  const gap = Math.round(unit * 0.04);
  const logoW = withLogo ? Math.round(unit * 0.3) : 0;
  const logoH = withLogo ? Math.round(logoW / logoAspect) : 0;
  const blockH = (withLogo ? logoH + gap * 1.5 : 0) + titleLine * t.lines.length + gap + Math.round(unit * 0.012) + (s ? gap + subLine * s.lines.length : 0);
  let y = Math.round((H - blockH) / 2);
  const logo = withLogo ? { x: Math.round((W - logoW) / 2), y, width: logoW, height: logoH } : null;
  if (withLogo) y += logoH + Math.round(gap * 1.5);
  const titleY = y + Math.round(titleLine * 0.82);
  y += titleLine * t.lines.length + gap;
  const accentW = Math.round(unit * 0.16);
  const accent = { x: Math.round((W - accentW) / 2), y, width: accentW, height: Math.round(unit * 0.012) };
  y += accent.height + gap;
  return { title: t, subtitle: s, titleY, subtitleY: y + Math.round(subLine * 0.8), accent, logo };
}

/** Small corner watermark. */
export function logoRect(W: number, H: number, aspect: number): Rect {
  const unit = Math.min(W, H);
  const width = Math.round(unit * 0.17);
  const height = Math.round(width / aspect);
  const m = Math.round(unit * 0.04);
  return { x: W - m - width, y: m, width, height };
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
export function drawContained(ctx: Ctx2D, src: CanvasImageSource, srcW: number, srcH: number, W: number, H: number, crop: Crop = NO_CROP): void {
  const s = cropSourceRect(srcW, srcH, crop);
  const d = containRect(s.width, s.height, W, H);
  ctx.drawImage(src, s.x, s.y, s.width, s.height, d.x, d.y, d.width, d.height);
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
  layout.fitted.lines.forEach((line, i) => ctx.fillText(line, W / 2, layout.firstBaseline + i * layout.lineHeight));
}

export function drawLogo(ctx: Ctx2D, logo: ImageBitmap | null, W: number, H: number): void {
  if (!logo) return;
  const r = logoRect(W, H, logo.width / logo.height);
  ctx.globalAlpha = 0.9;
  ctx.drawImage(logo, r.x, r.y, r.width, r.height);
  ctx.globalAlpha = 1;
}

export function drawTitleCard(ctx: Ctx2D, title: string, subtitle: string, W: number, H: number, bg: Background, logo: ImageBitmap | null): void {
  drawBackground(ctx, W, H, bg);
  const L = titleLayout(measureWith(ctx, titleFont), measureWith(ctx, subtitleFont), title, subtitle, W, H, !!logo, logo ? logo.width / logo.height : 1);
  if (logo && L.logo) ctx.drawImage(logo, L.logo.x, L.logo.y, L.logo.width, L.logo.height);
  ctx.textAlign = "center";
  ctx.textBaseline = "alphabetic";
  ctx.fillStyle = BRAND.text;
  ctx.font = titleFont(L.title.size);
  const titleLine = Math.round(L.title.size * 1.02);
  L.title.lines.forEach((line, i) => ctx.fillText(line, W / 2, L.titleY + i * titleLine));
  ctx.fillStyle = BRAND.green;
  ctx.fillRect(L.accent.x, L.accent.y, L.accent.width, L.accent.height);
  if (L.subtitle) {
    ctx.fillStyle = BRAND.muted;
    ctx.font = subtitleFont(L.subtitle.size);
    const subLine = Math.round(L.subtitle.size * 1.25);
    L.subtitle.lines.forEach((line, i) => ctx.fillText(line, W / 2, L.subtitleY + i * subLine));
  }
}

/** Loads the PáircVision primary logo (public/pv-logo-primary.svg) as a bitmap; null if unavailable. */
export async function loadLogo(url = "/pv-logo-primary.svg", width = 880): Promise<ImageBitmap | null> {
  try {
    if (typeof Image === "undefined") return null;
    const img = new Image();
    img.decoding = "async";
    img.src = url;
    await img.decode();
    const height = Math.round(width * (img.naturalHeight / img.naturalWidth || 300 / 880));
    return await createImageBitmap(img, { resizeWidth: width, resizeHeight: height, resizeQuality: "high" });
  } catch {
    return null;
  }
}
