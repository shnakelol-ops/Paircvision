// pages.ts — page-utilisation trials and the font specimen (EXPERIMENT, not production).

import { buildDirectScoringBreakdown, fmtLedgerSide, fmtMarginLabel, fmtNet, fmtScoreLine } from "../../../../src/stats/ledger/scoreLedger";
import type { PdfExportEvent } from "../../../../src/stats/reviewPdfExport";
import { C, FONTS, Page, type FontSpec, A4_W, A4_H, PX_TO_PT } from "./kit";

// ─── Scoring Breakdown — production data and formatters, larger hierarchy ─────
export function scoringBreakdown(events: readonly PdfExportEvent[], home: string, away: string, font: FontSpec): Page {
  const pg = new Page(font, "scoring-breakdown");
  const b = buildDirectScoringBreakdown(events);
  const hy = pg.header("Scoring Breakdown", `${home} v ${away}`, "");
  // Content block ≈ 230 + 130 + rows·124 + 110 px tall: centre it in the space below the header.
  const block = 230 + 130 + b.rows.length * 124 + 110;
  let y = hy + Math.max(0, Math.round((pg.H - 70 - hy - 60 - block) / 2));
  pg.text("How was the score recorded? Direct event classification only — no restart or turnover attribution.", 40, hy + 22, { px: 26, color: C.ink2 });
  // Scoreline: two team blocks.
  const cy = y + 150;
  const half = A4_W / 2;
  pg.text(home, half - 70, cy - 46, { px: 40, w: "bold", color: C.home, align: "right", maxW: 760 });
  pg.text(fmtScoreLine(b.forScore), half - 70, cy + 40, { px: 108, w: "bold", align: "right" });
  pg.text("v", half, cy + 40, { px: 44, color: C.ink3, align: "center" });
  pg.text(away, half + 70, cy - 46, { px: 40, w: "bold", color: C.away, maxW: 760 });
  pg.text(fmtScoreLine(b.oppScore), half + 70, cy + 40, { px: 108, w: "bold" });
  pg.text(fmtMarginLabel(b.margin, home, away), half, cy + 140, { px: 44, w: "bold", align: "center", color: b.margin > 0 ? C.pos : b.margin < 0 ? C.neg : C.ink2 });
  // Table.
  const TX = 160, TW = 1600; const cols = [TX + 28, TX + TW * 0.56, TX + TW * 0.80, TX + TW - 28];
  let ty = cy + 230;
  pg.text("SOURCE", cols[0], ty, { px: 24, w: "bold", color: C.ink2 });
  pg.text(home.toUpperCase(), cols[1], ty, { px: 24, w: "bold", color: C.ink2, align: "right", maxW: 380 });
  pg.text(away.toUpperCase(), cols[2], ty, { px: 24, w: "bold", color: C.ink2, align: "right", maxW: 380 });
  pg.text("NET", cols[3], ty, { px: 24, w: "bold", color: C.ink2, align: "right" });
  ty += 26; pg.hline(TX, TX + TW, ty, C.ink3, 2);
  const ROW = 124;
  b.rows.forEach((row, i) => {
    const mid = ty + ROW / 2;
    if (i % 2 === 1) pg.rect(TX, ty, TW, ROW, C.band);
    pg.text(row.label, cols[0], mid, { px: 44, w: "bold", color: row.id === "UNATTRIBUTED" ? C.warn : C.ink });
    pg.text(fmtLedgerSide(row, row.us), cols[1], mid, { px: 44, align: "right" });
    pg.text(fmtLedgerSide(row, row.them), cols[2], mid, { px: 44, align: "right" });
    pg.text(fmtNet(row.net), cols[3], mid, { px: 52, w: "bold", align: "right", color: row.net > 0 ? C.pos : row.net < 0 ? C.neg : C.ink2 });
    ty += ROW;
  });
  pg.hline(TX, TX + TW, ty, C.rule, 2);
  const sum = b.rows.reduce((s, r) => s + r.net, 0);
  pg.text(`Source nets sum to the final margin: ${fmtNet(sum)}`, TX + TW, ty + 40, { px: 26, color: C.ink2, align: "right" });
  pg.text("Where a scoring possession began is a different question — see Game Origin Analysis (Part 3).", TX + TW, ty + 80, { px: 26, color: C.ink2, align: "right" });
  pg.footer("", `${events.filter((e) => !e.id.includes("-instant-score-")).length} events`);
  return pg;
}

// ─── Match Swing Timeline — production items, re-laid out ────────────────────
export type SwingItem = { half: 1 | 2; clock: string; title: string; cat: string; colour: string };
export type SwingInput = { items: SwingItem[]; empty: { half: 1 | 2; text: string }[]; footer: string; subtitle: string; home: string; away: string };

export function swingTimeline(sw: SwingInput, font: FontSpec): Page {
  const pg = new Page(font, "swing-timeline");
  const top = pg.header("Match Swing Timeline", sw.subtitle, "");
  const colW = 900; const xs = [40, 980];
  const mapColour = (c: string) => (/4ade80/i.test(c) ? C.pos : /f87171|fb7185/i.test(c) ? C.neg : /fbbf24/i.test(c) ? C.warn : C.ink);
  [1, 2].forEach((half) => {
    const x = xs[half - 1];
    pg.rect(x, top + 10, colW, 52, C.band2);
    pg.text(half === 1 ? "FIRST HALF" : "SECOND HALF", x + 20, top + 36, { px: 26, w: "bold", color: C.ink2 });
    const items = sw.items.filter((i) => i.half === half);
    const y0 = top + 90; const avail = pg.H - 90 - y0;
    const ih = Math.min(96, avail / Math.max(1, items.length));
    items.forEach((it, k) => {
      const yy = y0 + k * ih;
      pg.text(it.clock, x + 150, yy + 22, { px: 24, w: "medium", color: C.ink2, align: "right" });
      pg.rect(x + 166, yy + 12, 6, ih - 24, mapColour(it.colour));
      let tpx = 30; while (tpx > 24 && pg.measure(it.title, tpx, "bold") > colW - 200) tpx--;
      pg.text(it.title, x + 190, yy + 22, { px: tpx, w: "bold", color: mapColour(it.colour) });
      if (pg.measure(it.title, tpx, "bold") > colW - 200) throw new Error(`swing title does not fit: ${it.title}`);
      pg.text(it.cat, x + 190, yy + 58, { px: 21, w: "medium", color: C.ink3 });
    });
    for (const e of sw.empty.filter((e) => e.half === half)) pg.text(e.text, x + 20, y0 + 30, { px: 26, italic: true, color: C.ink2 });
  });
  pg.ctx.fillStyle = C.rule; pg.ctx.fillRect(959, top + 10, 2, pg.H - top - 80);
  pg.footer(`Green = ${sw.home} swing · Red = ${sw.away} swing · every line also names the team`, sw.footer);
  return pg;
}

// ─── Font specimen & metrics ──────────────────────────────────────────────────
const SAMPLE_ROW = ["#11", "Ciarán Fitzgerald", "1-09 (12)", "8", "1", "0", "3", "-3", "0", "0", "2", "0", "14"];
export function fontMetrics(): Record<string, unknown> {
  const c = document.createElement("canvas").getContext("2d")!;
  const out: Record<string, unknown> = {};
  for (const [k, f] of Object.entries(FONTS)) {
    const m = (s: string, w = 400) => { c.font = `${w} 100px "${f.family}"`; return c.measureText(s); };
    const x = m("x"), H = m("H");
    const digits = "0123456789".split("").map((d) => +m(d).width.toFixed(1));
    out[k] = {
      family: f.family,
      xHeightPerEm: +(x.actualBoundingBoxAscent / 100).toFixed(3),
      capHeightPerEm: +(H.actualBoundingBoxAscent / 100).toFixed(3),
      widthPerEm_sentence: +(m("Turnovers won and lost by player").width / 100).toFixed(2),
      widthPerEm_name: +(m("Ciarán Fitzgerald").width / 100).toFixed(2),
      tabularDigits: new Set(digits).size === 1,
      digitWidths: digits,
      ambiguous_Il1: [m("I").width, m("l").width, m("1").width].map((v) => +v.toFixed(1)),
    };
  }
  return out;
}

export function specimen(): Page[] {
  const pages: Page[] = [];
  // Page 1: the same table row and labels in every candidate font, same pixel size.
  const pg = new Page(FONTS.inter, "font-specimen");
  let y = pg.header("Font comparison — same text, same size", "Every line is drawn at the size shown; widths and heights are measured, not estimated", "");
  y += 20;
  for (const [k, f] of Object.entries(FONTS)) {
    const p2 = new Page(f, "tmp", 10, 10); void p2;
    const fnt = (px: number, w: number) => `${w} ${px}px "${f.family}", sans-serif`;
    pg.ctx.fillStyle = C.ink2; pg.ctx.font = fnt(22, 500); pg.ctx.textAlign = "left"; pg.ctx.textBaseline = "middle";
    pg.ctx.fillText(`${f.label}`, 40, y + 14);
    pg.ctx.fillStyle = C.ink;
    pg.ctx.font = fnt(30, 700); pg.ctx.fillText("Turnovers  Won  Lost  Net   Kickouts  Won  Lost", 40, y + 58);
    let x = 40; pg.ctx.font = fnt(28, 500);
    for (const s of SAMPLE_ROW) { pg.ctx.fillText(s, x, y + 104); x += pg.ctx.measureText(s).width + 36; }
    pg.ctx.font = fnt(22, 400); pg.ctx.fillStyle = C.ink2;
    pg.ctx.fillText("Player totals include only identified receivers. 0 = none recorded · Il1 O0 8B 5S 6b", 40, y + 146);
    pg.hline(40, 1880, y + 178, C.rule, 2);
    y += 196;
    void k;
  }
  pg.footer(`Sizes are canvas px on a 1920 px wide A4 page: 22 px ≈ ${(22 * PX_TO_PT).toFixed(1)} pt, 28 px ≈ ${(28 * PX_TO_PT).toFixed(1)} pt, 30 px ≈ ${(30 * PX_TO_PT).toFixed(1)} pt printed`);
  pages.push(pg);

  // Page 2: the stretch. Current 16:9 page squeezed onto A4 vs drawn at A4 proportions.
  const p2 = new Page(FONTS.roboto, "stretch-demo");
  let y2 = p2.header("Why the text looks condensed", "Left: drawn on a 16:9 canvas then stretched onto A4 (current). Right: drawn at A4 proportions (trial).", "");
  const demo = (w: number, h: number) => {
    const cv = document.createElement("canvas"); cv.width = w; cv.height = h; const g = cv.getContext("2d")!;
    g.fillStyle = C.panel; g.fillRect(0, 0, w, h); g.fillStyle = C.ink; g.textBaseline = "middle";
    g.font = `700 44px "Roboto"`; g.fillText("Player Breakdown", 20, 50);
    g.font = `500 28px "Roboto"`; g.fillText("Ciarán Fitzgerald   1-09 (12)   8   1", 20, 120);
    g.font = `400 18px "Roboto"`; g.fillText("Player totals include only identified receivers. (18 px)", 20, 180);
    return cv;
  };
  // Region of a 1920×1080 page (900×240) shown as it appears after the A4 stretch (×1.257 tall).
  const s = 1.0; const stretch = (A4_H / 1080);
  p2.ctx.drawImage(demo(900, 240), 40, y2 + 40, 900 * s, 240 * stretch);
  p2.ctx.drawImage(demo(900, 240), 980, y2 + 40, 900, 240);
  p2.text("Current: glyphs 1.257× taller than drawn", 40, y2 + 40 + 240 * stretch + 40, { px: 26, w: "medium", color: C.ink2 });
  p2.text("Trial: glyphs as designed", 980, y2 + 40 + 240 * stretch + 40, { px: 26, w: "medium", color: C.ink2 });
  // Size ladder in printed points.
  y2 += 520;
  p2.text("Type sizes on the printed A4 page (current smallest sizes on the left)", 40, y2, { px: 28, w: "bold" });
  y2 += 40;
  let x = 40;
  for (const px of [13, 15, 18, 22, 26, 30, 36]) {
    p2.ctx.font = `400 ${px}px "Inter"`; p2.ctx.fillStyle = px < 22 ? C.neg : C.ink; p2.ctx.textBaseline = "top"; p2.ctx.textAlign = "left";
    p2.ctx.fillText(`${px}px = ${(px * PX_TO_PT).toFixed(1)}pt`, x, y2 + 10);
    p2.ctx.fillText("Frees conceded", x, y2 + 60);
    x += 260;
  }
  p2.footer("Red sizes are below the 22 px (≈9.6 pt printed) minimum used in the trial pages");
  pages.push(p2);
  return pages;
}
