// Full Review PDF — A4 page kit (Phase 3).
//
// Geometry: every page canvas is 1920 × 1358 px, the proportions of A4
// landscape (297 × 210 mm), so jsPDF places it on the page 1:1 — one canvas px
// is 0.1547 mm in BOTH directions. (Before Phase 3 a 1920 × 1080 canvas was
// stretched onto A4: 0.1547 mm across but 0.1944 mm down, 1.257× too tall.)
//
// Type: the bundled Inter family, minimum 20 px (≈ 3.1 mm em, ≈ 8.8 pt printed).
// Text that does not fit is first stepped down — never below the minimum.
// If it still does not fit (e.g. a 70-character name in a table column) it is
// kept whole at the minimum height and narrowed horizontally to the space —
// never truncated, never shorter than the minimum — and recorded in
// `pdfTextExceptions` for owner review.

import { pdfFont, type PdfWeight } from "./fonts";
import { paletteFor, type PdfPalette, type PdfTone } from "./palette";

export const A4_W = 1920;
export const A4_H = 1358;
export const MIN_TEXT_PX = 20;

export type TextOpts = {
  px: number; weight?: PdfWeight; colour?: string; align?: CanvasTextAlign; base?: CanvasTextBaseline;
  italic?: boolean; maxW?: number; fitMin?: number;
};

/** Texts narrowed to fit at MIN_TEXT_PX height (for the owner exception list). */
export const pdfTextExceptions: { page: string; text: string; px: number; widthRatio: number }[] = [];

export class A4Page {
  readonly canvas: HTMLCanvasElement;
  readonly ctx: CanvasRenderingContext2D;
  readonly p: PdfPalette;
  readonly tone: PdfTone;
  readonly name: string;
  constructor(tone: PdfTone, name: string) {
    this.tone = tone;
    this.name = name;
    this.canvas = document.createElement("canvas");
    this.canvas.width = A4_W;
    this.canvas.height = A4_H;
    this.ctx = this.canvas.getContext("2d") as CanvasRenderingContext2D;
    this.p = paletteFor(tone);
    this.rect(0, 0, A4_W, A4_H, this.p.bg);
  }

  rect(x: number, y: number, w: number, h: number, fill: string): void {
    this.ctx.fillStyle = fill; this.ctx.fillRect(x, y, w, h);
  }
  outline(x: number, y: number, w: number, h: number, colour: string, lw = 2): void {
    this.ctx.strokeStyle = colour; this.ctx.lineWidth = lw; this.ctx.strokeRect(x + lw / 2, y + lw / 2, w - lw, h - lw);
  }
  hline(x0: number, x1: number, y: number, colour: string, lw = 2): void {
    const c = this.ctx; c.strokeStyle = colour; c.lineWidth = lw;
    c.beginPath(); c.moveTo(x0, y); c.lineTo(x1, y); c.stroke();
  }
  bar(x: number, y: number, w: number, h: number, fill: string, edge: string): void {
    if (w <= 0) return;
    this.rect(x, y, w, h, fill); this.outline(x, y, w, h, edge, 2);
  }

  measure(s: string, px: number, weight: PdfWeight = 400, italic = false): number {
    this.ctx.font = pdfFont(Math.max(px, MIN_TEXT_PX), weight, italic);
    return this.ctx.measureText(s).width;
  }

  /** Draws one line; returns the width drawn. Never below MIN_TEXT_PX. */
  text(s: string, x: number, y: number, o: TextOpts): number {
    const c = this.ctx;
    const weight = o.weight ?? 400;
    let px = Math.max(o.px, MIN_TEXT_PX);
    const floor = Math.max(o.fitMin ?? px, MIN_TEXT_PX);
    c.font = pdfFont(px, weight, o.italic);
    if (o.maxW) while (px > floor && c.measureText(s).width > o.maxW) { px--; c.font = pdfFont(px, weight, o.italic); }
    const natural = c.measureText(s).width;
    const narrowed = !!o.maxW && natural > o.maxW;
    if (narrowed) pdfTextExceptions.push({ page: this.name, text: s, px, widthRatio: +(o.maxW! / natural).toFixed(2) });
    c.fillStyle = o.colour ?? this.p.ink;
    c.textAlign = o.align ?? "left";
    c.textBaseline = o.base ?? "middle";
    if (narrowed) c.fillText(s, x, y, o.maxW); else c.fillText(s, x, y);
    return narrowed ? o.maxW! : natural;
  }

  /** Word-wraps `s` into maxW; returns the y after the last line. */
  para(s: string, x: number, y: number, maxW: number, lineH: number, o: TextOpts): number {
    const words = s.split(/\s+/); let line = "";
    const lines: string[] = [];
    for (const w of words) {
      const t = line ? `${line} ${w}` : w;
      if (line && this.measure(t, o.px, o.weight, o.italic) > maxW) { lines.push(line); line = w; } else line = t;
    }
    if (line) lines.push(line);
    lines.forEach((l, i) => this.text(l, x, y + i * lineH, { ...o }));
    return y + lines.length * lineH;
  }

  /**
   * Brand bar, title, subtitle, page number, wordmark, optional layer chip. Returns content top.
   * The title sits at y = 38, x < 100 — the position the Guardian browser laboratory
   * (lab/event-stats/scripts/compare.mjs) uses to identify a page by its title.
   */
  header(title: string, subtitle: string, pageNum: number, totalPages: number, opts: { accent?: string; layer?: string } = {}): number {
    const g = this.ctx.createLinearGradient(0, 0, A4_W, 0);
    g.addColorStop(0, "#7dd3fc"); g.addColorStop(1, "#a78bfa");
    this.ctx.fillStyle = g; this.ctx.fillRect(0, 0, A4_W, 8);
    const tx = opts.accent ? 66 : 44;
    if (opts.accent) this.rect(44, 18, 8, 84, opts.accent);
    this.text(title, tx, 38, { px: 44, weight: 700, maxW: 1240, fitMin: 34 });
    this.text(subtitle, tx, 84, { px: 26, colour: this.p.ink2, maxW: 1240 });
    this.text(`${pageNum} / ${totalPages}`, A4_W - 44, 38, { px: 26, weight: 500, colour: this.p.ink2, align: "right" });
    let wx = A4_W - 44;
    this.text("PáircVision", wx, 84, { px: 24, weight: 600, colour: this.p.ink3, align: "right" });
    if (opts.layer) {
      wx -= this.measure("PáircVision", 24, 600) + 22;
      const w = this.measure(opts.layer, 20, 700) + 24;
      this.rect(wx - w, 68, w, 32, this.p.band2);
      this.text(opts.layer, wx - w / 2, 84, { px: 20, weight: 700, colour: this.p.ink2, align: "center" });
    }
    this.hline(44, A4_W - 44, 116, this.p.rule, 2);
    return 136;
  }

  footer(left: string, right?: string): void {
    if (left) this.text(left, 44, A4_H - 34, { px: 21, colour: this.p.ink3, maxW: right ? 1500 : A4_W - 88 });
    if (right) this.text(right, A4_W - 44, A4_H - 34, { px: 21, colour: this.p.ink3, align: "right" });
  }
}

