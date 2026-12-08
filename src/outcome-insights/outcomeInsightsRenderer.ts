/**
 * outcomeInsightsRenderer.ts
 *
 * Draws the four Outcomes graphics (1080 x 1350, 4:5) from an
 * OutcomeGraphicView. Presentation only: every string and number arrives
 * pre-computed in the view, and nothing is calculated here except bar
 * geometry and text fitting.
 *
 * It reuses the Dashboard's and Scoring Map's own primitives (background,
 * header and stage pill, panels, badge, crest, footer, text fitting) so the
 * pages share one visual identity. Team colours are the user's; figures stay
 * white; dark team colours get the light outline.
 *
 * drawOutcomeGraphic() is pure canvas drawing (no awaits, no I/O).
 * renderOutcomesPng() creates the canvas and encodes the PNG, on demand only.
 */

import type { CrestArtwork, MatchCrests } from "../pro-tagger/crest/crest-artwork";
import { drawCrest } from "../pro-tagger/dashboard/crestDraw";
import {
  DASHBOARD_HEIGHT,
  DASHBOARD_WIDTH,
  FAINT,
  MARGIN,
  MUTED,
  SECTION,
  TEXT,
  drawBackground,
  drawHeader,
  fitText,
  fittedLine,
  font,
  roundRectPath,
  text,
} from "../pro-tagger/dashboard/htFtDashboardRenderer";
import { drawBadge, drawMapFooter, panelAt } from "../pro-tagger/dashboard/matchMapRenderer";
import type { OutcomeGraphicView, OutcomePanel, OutcomeRow, OutcomeTeam } from "./outcomeInsightsModel";

export const OUTCOME_WIDTH = DASHBOARD_WIDTH;
export const OUTCOME_HEIGHT = DASHBOARD_HEIGHT;

const STACK_TOP = 356;
const STACK_BOTTOM = 1268;
const GAP = 16;
const PANEL_X = MARGIN;
const PANEL_W = DASHBOARD_WIDTH - MARGIN * 2;
const PAD_X = 34;
const CENTRE = DASHBOARD_WIDTH / 2;
const BAR_H = 22;
const TRACK = "rgba(255,255,255,0.10)";
const DETAIL = "#cbd5e1";
const NAME = "#94a3b8";

// Butterfly rows: number | bar | label | bar | number (positions inside the 984 px panel).
const ROW_NUM_L_RIGHT = 154;
const ROW_BAR_L = { x: 164, w: 168 };
const ROW_LABEL = { x: 344, w: 392 };
const ROW_BAR_R = { x: 744, w: 168 };
const ROW_NUM_R_LEFT = 922;

/** Length of a bar fill: exactly share x track width (share clamped to 0-1). */
export function fillWidth(share: number, trackW: number): number {
  return Math.max(0, Math.min(1, share)) * trackW;
}

// ─── Bars ─────────────────────────────────────────────────────────────────────

function drawBar(ctx: CanvasRenderingContext2D, team: OutcomeTeam, x: number, y: number, w: number, share: number | null, grow: "left" | "right"): void {
  roundRectPath(ctx, x, y, w, BAR_H, BAR_H / 2);
  ctx.fillStyle = TRACK;
  ctx.fill();
  if (share === null) return;
  const fw = fillWidth(share, w);
  if (fw <= 0) return;
  const fx = grow === "left" ? x + w - fw : x;
  roundRectPath(ctx, fx, y, fw, BAR_H, Math.min(BAR_H / 2, fw / 2));
  ctx.fillStyle = team.primary;
  ctx.fill();
  if (team.needsOutline) {
    ctx.strokeStyle = "rgba(255,255,255,0.55)";
    ctx.lineWidth = 2;
    ctx.stroke();
  }
}

// ─── Score block (compact, Dashboard identity) ────────────────────────────────

const BLOCK = { y: 140, h: 196 };

function drawTeamBlock(ctx: CanvasRenderingContext2D, team: OutcomeTeam, dashTeam: OutcomeGraphicView["dash"]["home"], crest: CrestArtwork | null, side: "left" | "right"): void {
  const cx = side === "left" ? 132 : DASHBOARD_WIDTH - 132;
  const cy = BLOCK.y + BLOCK.h / 2;
  if (!drawCrest(ctx, crest, { cx, cy, maxW: 124, maxH: 132, targetSide: 106 })) drawBadge(ctx, dashTeam, cx, cy, 52);
  const align: CanvasTextAlign = side === "left" ? "left" : "right";
  const tx = side === "left" ? 206 : DASHBOARD_WIDTH - 206;
  const maxW = CENTRE - 36 - 206;
  fittedLine(ctx, team.name, tx, 212, maxW, { weight: 700, maxSize: 36, minSize: 26, color: TEXT, align });
  // Score then "(total)", fitted together so a long score never reaches the divider.
  const totalSize = 34;
  ctx.font = font(600, totalSize);
  const totalW = ctx.measureText(team.totalText).width;
  const scoreMax = maxW - totalW - 12;
  const fit = fitText(ctx, team.scoreText, scoreMax, { weight: 800, maxSize: 76, minSize: 48, maxLines: 1 });
  ctx.font = font(800, fit.size);
  const scoreW = ctx.measureText(fit.lines[0]).width;
  if (side === "left") {
    text(ctx, fit.lines[0], tx, 288, { weight: 800, size: fit.size, color: TEXT, align: "left" });
    text(ctx, team.totalText, tx + scoreW + 12, 288, { weight: 600, size: totalSize, color: MUTED, align: "left" });
  } else {
    text(ctx, fit.lines[0], tx, 288, { weight: 800, size: fit.size, color: TEXT, align: "right" });
    text(ctx, team.totalText, tx - scoreW - 12, 288, { weight: 600, size: totalSize, color: MUTED, align: "right" });
  }
}

function drawScoreBlock(ctx: CanvasRenderingContext2D, view: OutcomeGraphicView, crests: MatchCrests | undefined): void {
  panelAt(ctx, MARGIN, BLOCK.y, PANEL_W, BLOCK.h);
  drawTeamBlock(ctx, view.home, view.dash.home, crests?.home ?? null, "left");
  drawTeamBlock(ctx, view.away, view.dash.away, crests?.away ?? null, "right");
  ctx.strokeStyle = "rgba(255,255,255,0.10)";
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(CENTRE, BLOCK.y + 24);
  ctx.lineTo(CENTRE, BLOCK.y + BLOCK.h - 24);
  ctx.stroke();
  text(ctx, "v", CENTRE, BLOCK.y + BLOCK.h / 2 + 12, { weight: 600, size: 34, color: FAINT, align: "center" });
}

// ─── Panel title row ──────────────────────────────────────────────────────────

/** Team names left and right, panel title centred: every figure below is attributed. */
function drawTitleRow(ctx: CanvasRenderingContext2D, view: OutcomeGraphicView, y: number, title: string): void {
  const nameMax = 250;
  fittedLine(ctx, view.home.name, PANEL_X + PAD_X, y, nameMax, { weight: 700, maxSize: 26, minSize: 18, color: NAME, align: "left" });
  fittedLine(ctx, view.away.name, PANEL_X + PANEL_W - PAD_X, y, nameMax, { weight: 700, maxSize: 26, minSize: 18, color: NAME, align: "right" });
  fittedLine(ctx, title.toUpperCase(), CENTRE, y, PANEL_W - 2 * (PAD_X + nameMax + 12), {
    weight: 800, maxSize: 30, minSize: 20, color: SECTION, align: "center",
  });
}

// ─── Stat panel (hero number + comparison bar) ────────────────────────────────

function statHeight(size: number, hasDetail: boolean): number {
  return Math.round(44 + 12 + 0.72 * size + (hasDetail ? 36 : 0) + 18);
}

function drawStatPanel(ctx: CanvasRenderingContext2D, view: OutcomeGraphicView, y: number, h: number, size: number, p: Extract<OutcomePanel, { kind: "stat" }>): void {
  panelAt(ctx, PANEL_X, y, PANEL_W, h);
  drawTitleRow(ctx, view, y + 44, p.title);
  const baseline = y + 44 + 12 + Math.round(0.72 * size);
  const numMax = 210;
  const sizeFor = (v: string): number => fitText(ctx, v, numMax, { weight: 800, maxSize: size, minSize: 36, maxLines: 1 }).size;
  const s = Math.min(sizeFor(p.home.value), sizeFor(p.away.value));
  ctx.font = font(800, s);
  const numW = Math.max(ctx.measureText(p.home.value).width, ctx.measureText(p.away.value).width);
  text(ctx, p.home.value, PANEL_X + PAD_X, baseline, { weight: 800, size: s, color: TEXT, align: "left" });
  text(ctx, p.away.value, PANEL_X + PANEL_W - PAD_X, baseline, { weight: 800, size: s, color: TEXT, align: "right" });
  // Equal-length tracks either side of the centre, so bar lengths compare directly.
  const trackL = PANEL_X + PAD_X + numW + 20;
  const gapHalf = 14;
  const wL = CENTRE - gapHalf - trackL;
  const barY = baseline - Math.round(0.36 * s) - BAR_H / 2;
  drawBar(ctx, view.home, trackL, barY, wL, p.home.share, "left");
  drawBar(ctx, view.away, CENTRE + gapHalf, barY, wL, p.away.share, "right");
  const detailY = baseline + 34;
  const detailMax = PANEL_W / 2 - PAD_X - 20;
  if (p.home.detail) fittedLine(ctx, p.home.detail, PANEL_X + PAD_X, detailY, detailMax, { weight: 600, maxSize: 28, minSize: 20, color: DETAIL, align: "left" });
  if (p.away.detail) fittedLine(ctx, p.away.detail, PANEL_X + PANEL_W - PAD_X, detailY, detailMax, { weight: 600, maxSize: 28, minSize: 20, color: DETAIL, align: "right" });
}

// ─── Butterfly rows ───────────────────────────────────────────────────────────

type RowLayout = { row: OutcomeRow; lines: string[]; size: number; h: number };

/** Largest label size (34 down to 26) at which every row fits in `avail` px; rows may use two lines. */
function layoutRows(ctx: CanvasRenderingContext2D, rows: readonly OutcomeRow[], avail: number, minRowH: number): RowLayout[] {
  let best: RowLayout[] = [];
  for (let size = 34; size >= 26; size -= 2) {
    best = rows.map((row) => {
      const fit = fitText(ctx, row.label, ROW_LABEL.w, { weight: row.strong ? 800 : 600, maxSize: size, minSize: size, maxLines: 2 });
      const noteH = row.homeNote || row.awayNote ? 26 : 0;
      const h = Math.max(minRowH, Math.round(fit.lines.length * fit.size * 1.12 + 12)) + noteH;
      return { row, lines: fit.lines, size: fit.size, h };
    });
    if (best.reduce((n, r) => n + r.h, 0) <= avail) return best;
  }
  return best;
}

function drawRow(ctx: CanvasRenderingContext2D, view: OutcomeGraphicView, x0: number, y: number, l: RowLayout, scaleMax: number): void {
  const { row } = l;
  const numSize = Math.max(36, l.size + 10);
  const lineH = Math.round(l.size * 1.12);
  const labelBlockH = l.lines.length * lineH;
  const hasNote = !!(row.homeNote || row.awayNote);
  const mainH = l.h - (hasNote ? 26 : 0);
  const mid = y + mainH / 2;
  const barY = mid - BAR_H / 2;
  const num = (v: number | null) => (v === null ? "—" : String(v));
  const numColour = (v: number | null) => (v === null || (v === 0 && row.home === 0 && row.away === 0) ? FAINT : TEXT);
  text(ctx, num(row.home), x0 + ROW_NUM_L_RIGHT, mid + numSize * 0.36, { weight: 800, size: numSize, color: numColour(row.home), align: "right" });
  text(ctx, num(row.away), x0 + ROW_NUM_R_LEFT, mid + numSize * 0.36, { weight: 800, size: numSize, color: numColour(row.away), align: "left" });
  drawBar(ctx, view.home, x0 + ROW_BAR_L.x, barY, ROW_BAR_L.w, row.home === null ? null : scaleMax > 0 ? row.home / scaleMax : 0, "left");
  drawBar(ctx, view.away, x0 + ROW_BAR_R.x, barY, ROW_BAR_R.w, row.away === null ? null : scaleMax > 0 ? row.away / scaleMax : 0, "right");
  const labelTop = mid - labelBlockH / 2;
  l.lines.forEach((line, i) => {
    text(ctx, line, x0 + ROW_LABEL.x + ROW_LABEL.w / 2, labelTop + (i + 1) * lineH - Math.round(l.size * 0.2), {
      weight: row.strong ? 800 : 600, size: l.size, color: row.strong ? "#ffffff" : DETAIL, align: "center",
    });
  });
  if (row.homeNote) fittedLine(ctx, row.homeNote, x0 + ROW_BAR_L.x, y + mainH + 16, 250, { weight: 500, maxSize: 22, minSize: 18, color: MUTED, align: "left" });
  if (row.awayNote) fittedLine(ctx, row.awayNote, x0 + ROW_BAR_R.x + ROW_BAR_R.w, y + mainH + 16, 250, { weight: 500, maxSize: 22, minSize: 18, color: MUTED, align: "right" });
}

function scaleOf(rows: readonly OutcomeRow[]): number {
  return rows.reduce((m, r) => Math.max(m, r.home ?? 0, r.away ?? 0), 0);
}

/** "Own kickouts retained / lost / Opposition's kickouts won": rows with a detail line under each bar. */
function drawRowsPanel(ctx: CanvasRenderingContext2D, view: OutcomeGraphicView, y: number, h: number, p: Extract<OutcomePanel, { kind: "rows" }>): void {
  panelAt(ctx, PANEL_X, y, PANEL_W, h);
  const x0 = PANEL_X + 24;
  const scaleMax = scaleOf(p.rows);
  const detailRows: number[] = p.rows.map((r) => (r.homeDetail || r.awayDetail ? 30 : 0));
  const dividers = p.dividerBefore === undefined ? 0 : 14;
  const fixed = detailRows.reduce((a, b) => a + b, 0) + dividers + 28;
  const rowH = Math.floor((h - fixed) / p.rows.length);
  const size = Math.max(26, Math.min(34, Math.floor(rowH * 0.6)));
  let cy = y + 14;
  p.rows.forEach((row, i) => {
    if (p.dividerBefore === i) {
      ctx.strokeStyle = "rgba(255,255,255,0.10)";
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(PANEL_X + 32, cy + 6);
      ctx.lineTo(PANEL_X + PANEL_W - 32, cy + 6);
      ctx.stroke();
      cy += dividers;
    }
    const extra = detailRows[i];
    const fit = fitText(ctx, row.label, ROW_LABEL.w, { weight: row.strong ? 800 : 600, maxSize: size, minSize: 24, maxLines: 1 });
    const layout: RowLayout = { row, lines: fit.lines, size: fit.size, h: rowH };
    drawRow(ctx, view, x0, cy, layout, scaleMax);
    if (extra) {
      const dy = cy + rowH + 2;
      if (row.homeDetail) fittedLine(ctx, row.homeDetail, x0 + ROW_BAR_L.x + ROW_BAR_L.w / 2, dy + 14, ROW_BAR_L.w + 24, { weight: 600, maxSize: 26, minSize: 18, color: DETAIL });
      if (row.awayDetail) fittedLine(ctx, row.awayDetail, x0 + ROW_BAR_R.x + ROW_BAR_R.w / 2, dy + 14, ROW_BAR_R.w + 24, { weight: 600, maxSize: 26, minSize: 18, color: DETAIL });
    }
    cy += rowH + extra;
  });
}

function drawPlacedPanel(ctx: CanvasRenderingContext2D, view: OutcomeGraphicView, y: number, h: number, p: Extract<OutcomePanel, { kind: "placed" }>): void {
  panelAt(ctx, PANEL_X, y, PANEL_W, h);
  roundRectPath(ctx, PANEL_X, y, PANEL_W, h, 24);
  ctx.strokeStyle = "rgba(147,197,253,0.5)";
  ctx.lineWidth = 2;
  ctx.stroke();
  drawTitleRow(ctx, view, y + 44, p.title);
  const size = 72;
  const baseline = y + 44 + 12 + Math.round(0.72 * size);
  text(ctx, p.home, PANEL_X + PAD_X, baseline, { weight: 800, size, color: TEXT, align: "left" });
  text(ctx, p.away, PANEL_X + PANEL_W - PAD_X, baseline, { weight: 800, size, color: TEXT, align: "right" });
  fittedLine(ctx, p.note, CENTRE, y + h - 20, PANEL_W - 2 * PAD_X, { weight: 500, maxSize: 26, minSize: 18, color: MUTED });
}

function drawOutcomesPanel(ctx: CanvasRenderingContext2D, view: OutcomeGraphicView, y: number, h: number, p: Extract<OutcomePanel, { kind: "outcomes" }>): void {
  panelAt(ctx, PANEL_X, y, PANEL_W, h);
  fittedLine(ctx, p.title.toUpperCase(), CENTRE, y + 42, PANEL_W - 2 * PAD_X, { weight: 800, maxSize: 30, minSize: 20, color: SECTION });
  // Scoring returns: the goals-points those possessions produced (a goal is 3 on the board).
  const ry = y + 54;
  ctx.strokeStyle = "rgba(255,255,255,0.08)";
  ctx.lineWidth = 2;
  ctx.beginPath(); ctx.moveTo(PANEL_X + 24, ry); ctx.lineTo(PANEL_X + PANEL_W - 24, ry); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(PANEL_X + 24, ry + 66); ctx.lineTo(PANEL_X + PANEL_W - 24, ry + 66); ctx.stroke();
  fittedLine(ctx, p.returns.home, PANEL_X + 32, ry + 52, 260, { weight: 800, maxSize: 60, minSize: 40, color: TEXT, align: "left" });
  fittedLine(ctx, p.returns.away, PANEL_X + PANEL_W - 32, ry + 52, 260, { weight: 800, maxSize: 60, minSize: 40, color: TEXT, align: "right" });
  fittedLine(ctx, "SCORING RETURNS", CENTRE, ry + 42, 400, { weight: 800, maxSize: 26, minSize: 18, color: SECTION });

  // Window note at the bottom, up to two lines, never clipped.
  const noteFit = fitText(ctx, p.note, PANEL_W - 2 * PAD_X, { weight: 500, maxSize: 22, minSize: 18, maxLines: 2 });
  const noteLH = Math.round(noteFit.size * 1.25);
  const noteH = noteFit.lines.length * noteLH + 14;
  const rowsTop = ry + 66 + 10;
  const avail = y + h - noteH - rowsTop - 6;
  const layouts = layoutRows(ctx, p.rows, avail, 44);
  const used = layouts.reduce((n, r) => n + r.h, 0);
  const slack = Math.max(0, Math.min(14 * layouts.length, avail - used));
  const pad = layouts.length > 0 ? slack / layouts.length : 0;
  const scaleMax = scaleOf(p.rows);
  let cy = rowsTop;
  for (const l of layouts) {
    const padded = { ...l, h: l.h + pad };
    drawRow(ctx, view, PANEL_X + 24, cy, padded, scaleMax);
    cy += padded.h;
  }
  noteFit.lines.forEach((line, i) => text(ctx, line, CENTRE, y + h - noteH + 10 + (i + 1) * noteLH - 6, { weight: 500, size: noteFit.size, color: MUTED, align: "center" }));
}

// ─── Page ─────────────────────────────────────────────────────────────────────

/** Heights for a page's panels: fixed heights first, the Outcomes panel takes what is left. */
function planPanels(ctx: CanvasRenderingContext2D, panels: readonly OutcomePanel[]): { heights: number[]; statSize: number } {
  const avail = STACK_BOTTOM - STACK_TOP - GAP * (panels.length - 1);
  const statCount = panels.filter((p) => p.kind === "stat").length;
  const hasOutcomes = panels.some((p) => p.kind === "outcomes");
  // Scores page: only stat panels, so the figures grow to share the page; elsewhere the hero is moderate.
  let statSize = hasOutcomes ? 100 : 84;
  const detailed = (p: OutcomePanel) => p.kind === "stat" && !!(p.home.detail || p.away.detail);
  const heights = panels.map((p) => (p.kind === "stat" ? statHeight(statSize, detailed(p)) : p.kind === "placed" ? 150 : p.kind === "rows" ? 56 * p.rows.length + 62 + (p.dividerBefore !== undefined ? 14 : 0) : 0));
  if (!hasOutcomes) {
    // Shrink the figure size until every stat panel fits on the page.
    while (heights.reduce((a, b) => a + b, 0) > avail && statSize > 40) {
      statSize -= 4;
      panels.forEach((p, i) => { if (p.kind === "stat") heights[i] = statHeight(statSize, detailed(p)); });
    }
    const spare = avail - heights.reduce((a, b) => a + b, 0);
    if (spare > 0 && statCount > 0) panels.forEach((_p, i) => { heights[i] += Math.min(18, Math.floor(spare / statCount)); });
  } else {
    const fixed = heights.reduce((a, b) => a + b, 0);
    panels.forEach((p, i) => { if (p.kind === "outcomes") heights[i] = Math.max(300, avail - fixed); });
  }
  void ctx;
  return { heights, statSize };
}

export function drawOutcomeGraphic(ctx: CanvasRenderingContext2D, view: OutcomeGraphicView, crests?: MatchCrests): void {
  drawBackground(ctx, view.dash);
  drawHeader(ctx, view.dash);
  drawScoreBlock(ctx, view, crests);

  if (view.empty) {
    panelAt(ctx, PANEL_X, STACK_TOP, PANEL_W, 220);
    fittedLine(ctx, view.empty, CENTRE, STACK_TOP + 112, PANEL_W - 2 * PAD_X, { weight: 800, maxSize: 48, minSize: 28, color: TEXT });
    fittedLine(ctx, view.period === "HT" ? "in the first half" : "in this match", CENTRE, STACK_TOP + 164, PANEL_W - 2 * PAD_X, { weight: 600, maxSize: 30, minSize: 20, color: MUTED });
    drawMapFooter(ctx, view.pageName);
    return;
  }

  const { heights, statSize } = planPanels(ctx, view.panels);
  let y = STACK_TOP;
  view.panels.forEach((p, i) => {
    const h = heights[i];
    if (p.kind === "stat") drawStatPanel(ctx, view, y, h, statSize, p);
    else if (p.kind === "rows") drawRowsPanel(ctx, view, y, h, p);
    else if (p.kind === "placed") drawPlacedPanel(ctx, view, y, h, p);
    else drawOutcomesPanel(ctx, view, y, h, p);
    y += h + GAP;
  });
  drawMapFooter(ctx, view.pageName);
}

/** Creates the canvas, draws the graphic and encodes it as a PNG File. */
export async function renderOutcomesPng(view: OutcomeGraphicView, doc: Document = document, crests?: MatchCrests): Promise<File> {
  const canvas = doc.createElement("canvas");
  canvas.width = OUTCOME_WIDTH;
  canvas.height = OUTCOME_HEIGHT;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Canvas is not available on this device.");
  drawOutcomeGraphic(ctx, view, crests);
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob((b) => resolve(b), "image/png"));
  canvas.width = 0; // release the bitmap
  if (!blob || blob.size === 0) throw new Error("Couldn't create the outcomes image.");
  return new File([blob], view.filename, { type: "image/png" });
}
