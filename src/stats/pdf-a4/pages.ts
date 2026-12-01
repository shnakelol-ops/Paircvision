// Full Review PDF — pages redesigned natively at A4 (Phase 3, owner-approved).
// Presentation only: every value arrives already calculated by the existing
// report code; these functions lay it out (positions, sizes, pagination, bar
// lengths). No statistic is derived here.

import type { PlayerStatsFull, MatchSwingItem, SummarySection } from "../reviewPdfExport";
import { buildDirectScoringBreakdown, fmtLedgerSide, fmtMarginLabel, fmtNet, fmtScoreLine } from "../ledger/scoreLedger";
import type { PdfExportEvent } from "../reviewPdfExport";
import { resolvePlayerDisplayName } from "../player-display";
import { A4_H, A4_W, A4Page } from "./kit";
import { DATA, LIGHT as LIGHT_ACCENT } from "./palette";

type Side = "FOR" | "OPP";

// ─── Match Summary (cover, dark) ──────────────────────────────────────────────
export function coverPageA4(o: {
  homeTeam: string; awayTeam: string; venueName?: string; totalPages: number;
  /** Score-header names (production truncates long names here; the team blocks show them in full). */
  homeHeader: string; awayHeader: string;
  homeScore: string; awayScore: string; homeSections: SummarySection[]; awaySections: SummarySection[];
  validEventCount: number; drawCrests?: (ctx: CanvasRenderingContext2D, homeCX: number, awayCX: number, nameY: number, scoreY: number) => void;
}): HTMLCanvasElement {
  const pg = new A4Page("dark", "Match Summary");
  const venue = o.venueName ? `  ·  ${o.venueName}` : "";
  pg.header("Match Summary", `PáircVision Report${venue}`, 1, o.totalPages);
  const homeCX = 480, awayCX = 1440;
  pg.text(o.homeHeader, homeCX, 196, { px: 50, weight: 700, colour: pg.p.home, align: "center", maxW: 860, fitMin: 34 });
  pg.text(o.awayHeader, awayCX, 196, { px: 50, weight: 700, colour: pg.p.away, align: "center", maxW: 860, fitMin: 34 });
  pg.text(o.homeScore, homeCX, 284, { px: 92, weight: 700, colour: pg.p.pos, align: "center" });
  pg.text(o.awayScore, awayCX, 284, { px: 92, weight: 700, colour: pg.p.away, align: "center" });
  pg.text("v", A4_W / 2, 240, { px: 44, weight: 600, colour: pg.p.ink3, align: "center" });
  o.drawCrests?.(pg.ctx, homeCX, awayCX, 196, 284);
  // Two team blocks, each in two sub-columns (shooting & placed balls | possession).
  const top = 360, blockW = 892, gapX = 48, x0 = 44;
  [o.homeSections, o.awaySections].forEach((secs, ti) => {
    const bx = x0 + ti * (blockW + gapX);
    const accent = ti === 0 ? pg.p.home : pg.p.away;
    pg.rect(bx, top, blockW, 48, pg.p.band2);
    pg.rect(bx, top, 6, 48, accent);
    pg.text(ti === 0 ? o.homeTeam : o.awayTeam, bx + 20, top + 24, { px: 26, weight: 700, maxW: blockW - 40 });
    const subW = (blockW - 24) / 2;
    const left = secs.filter((s) => !/KICKOUTS|PUCKOUTS|TURNOVERS/.test(s.label));
    const right = secs.filter((s) => /KICKOUTS|PUCKOUTS|TURNOVERS/.test(s.label));
    const rows = (ss: SummarySection[]) => ss.reduce((n, s) => n + s.rows.length, 0);
    const avail = A4_H - 80 - (top + 64);
    const rowH = Math.min(44, Math.floor((avail - 2 * 40 - 12) / Math.max(rows(left) + (left.length - 2) * 0.9, rows(right))));
    [left, right].forEach((col, ci) => {
      let y = top + 64; const sx = bx + ci * (subW + 24);
      col.forEach((sec) => {
        pg.rect(sx, y, subW, 36, pg.p.band2);
        pg.rect(sx, y, 4, 36, sec.accent);
        pg.text(sec.label, sx + 14, y + 18, { px: 20, weight: 700, colour: sec.accent });
        y += 40;
        sec.rows.forEach((r, ri) => {
          if (ri % 2 === 1) pg.rect(sx, y, subW, rowH, pg.p.band);
          const vw = pg.measure(r.value, 26, 700);
          pg.text(r.label, sx + 12, y + rowH / 2, { px: 23, colour: pg.p.ink2, maxW: subW - vw - 36, fitMin: 20 });
          pg.text(r.value, sx + subW - 12, y + rowH / 2, { px: 26, weight: 700, align: "right", colour: r.vColor ? (/4ade80/i.test(r.vColor) ? pg.p.pos : /fb7185|f87171/i.test(r.vColor) ? pg.p.neg : pg.p.ink2) : pg.p.ink });
          y += rowH;
        });
        y += 12;
      });
    });
  });
  pg.footer("", `${o.validEventCount} total events`);
  return pg.canvas;
}

// ─── Chapter divider (dark) ───────────────────────────────────────────────────
export function chapterPageA4(o: { chapterNum: number; title: string; layerName: string; description: string; coachQuestion: string; contents: readonly string[]; accent: string; pageNum: number; totalPages: number }): HTMLCanvasElement {
  const pg = new A4Page("dark", o.title);
  pg.rect(0, 0, 16, A4_H, o.accent);
  pg.text(`${o.pageNum} / ${o.totalPages}`, A4_W - 44, 54, { px: 26, weight: 500, colour: pg.p.ink2, align: "right" });
  let y = 200;
  pg.text(`CHAPTER ${o.chapterNum}`, 120, y, { px: 28, weight: 700, colour: o.accent });
  y += 92;
  pg.text(o.title, 120, y, { px: 96, weight: 700, maxW: 1680, fitMin: 60 });
  y += 92;
  pg.text(o.layerName, 120, y, { px: 46, weight: 600, colour: o.accent });
  y += 50; pg.hline(120, 760, y, pg.p.rule, 3); y += 60;
  y = pg.para(`"${o.description}"`, 120, y, 1600, 44, { px: 32, italic: true, colour: pg.p.ink2 });
  y += 14;
  pg.text(`Coach question answered: "${o.coachQuestion}"`, 120, y, { px: 28, colour: pg.p.ink3, maxW: 1680 });
  y += 80;
  pg.text("THIS CHAPTER CONTAINS", 120, y, { px: 22, weight: 700, colour: pg.p.ink3 });
  y += 50;
  const perCol = Math.ceil(o.contents.length / 2);
  o.contents.forEach((item, i) => pg.text(`·  ${item}`, 120 + Math.floor(i / perCol) * 760, y + (i % perCol) * 52, { px: 30, colour: pg.p.ink, maxW: 720 }));
  pg.text("PÁIRCVISION", A4_W - 44, A4_H - 40, { px: 22, weight: 700, colour: pg.p.ink3, align: "right" });
  return pg.canvas;
}

// ─── Scoring Breakdown (light) ────────────────────────────────────────────────
export function scoringBreakdownPageA4(events: readonly PdfExportEvent[], home: string, away: string, pageNum: number, totalPages: number): HTMLCanvasElement {
  const pg = new A4Page("light", "Scoring Breakdown");
  const b = buildDirectScoringBreakdown(events);
  const hy = pg.header("Scoring Breakdown", `${home} v ${away}`, pageNum, totalPages, { layer: "STATISTICS" });
  pg.text("How was the score recorded? Direct event classification only — no restart or turnover attribution.", 44, hy + 26, { px: 26, colour: pg.p.ink2, maxW: 1830 });
  const ROW = 124;
  const block = 230 + 130 + b.rows.length * ROW + 110;
  const y = hy + 60 + Math.max(0, Math.round((A4_H - 70 - hy - 60 - block) / 2));
  const cy = y + 90, half = A4_W / 2;
  pg.text(home, half - 70, cy - 46, { px: 40, weight: 700, colour: pg.p.home, align: "right", maxW: 760, fitMin: 28 });
  pg.text(fmtScoreLine(b.forScore), half - 70, cy + 40, { px: 108, weight: 700, align: "right" });
  pg.text("v", half, cy + 40, { px: 44, colour: pg.p.ink3, align: "center" });
  pg.text(away, half + 70, cy - 46, { px: 40, weight: 700, colour: pg.p.away, maxW: 760, fitMin: 28 });
  pg.text(fmtScoreLine(b.oppScore), half + 70, cy + 40, { px: 108, weight: 700 });
  pg.text(fmtMarginLabel(b.margin, home, away), half, cy + 140, { px: 44, weight: 700, align: "center", colour: b.margin > 0 ? pg.p.pos : b.margin < 0 ? pg.p.neg : pg.p.ink2 });
  const TX = 120, TW = 1680; const cols = [TX + 28, TX + TW * 0.53, TX + TW * 0.81, TX + TW - 28];
  let ty = cy + 230;
  pg.text("SOURCE", cols[0], ty, { px: 24, weight: 700, colour: pg.p.ink2 });
  pg.text(home.toUpperCase(), cols[1], ty, { px: 24, weight: 700, colour: pg.p.ink2, align: "right", maxW: 380, fitMin: 20 });
  pg.text(away.toUpperCase(), cols[2], ty, { px: 24, weight: 700, colour: pg.p.ink2, align: "right", maxW: 380, fitMin: 20 });
  pg.text("NET", cols[3], ty, { px: 24, weight: 700, colour: pg.p.ink2, align: "right" });
  ty += 26; pg.hline(TX, TX + TW, ty, pg.p.ink3, 2);
  b.rows.forEach((row, i) => {
    const mid = ty + ROW / 2;
    if (i % 2 === 1) pg.rect(TX, ty, TW, ROW, pg.p.band);
    pg.text(row.label, cols[0], mid, { px: 44, weight: 700, colour: row.id === "UNATTRIBUTED" ? pg.p.warn : pg.p.ink, maxW: cols[1] - 460 - cols[0], fitMin: 30 });
    pg.text(fmtLedgerSide(row, row.us), cols[1], mid, { px: 44, align: "right", maxW: 440, fitMin: 30 });
    pg.text(fmtLedgerSide(row, row.them), cols[2], mid, { px: 44, align: "right", maxW: 440, fitMin: 30 });
    pg.text(fmtNet(row.net), cols[3], mid, { px: 52, weight: 700, align: "right", colour: row.net > 0 ? pg.p.pos : row.net < 0 ? pg.p.neg : pg.p.ink2 });
    ty += ROW;
  });
  pg.hline(TX, TX + TW, ty, pg.p.rule, 2);
  const sum = b.rows.reduce((s, r) => s + r.net, 0);
  pg.text(`Source nets sum to the final margin: ${fmtNet(sum)}`, TX + TW, ty + 40, { px: 26, colour: pg.p.ink2, align: "right" });
  pg.text("Where a scoring possession began is a different question — see Game Origin Analysis (Part 3).", TX + TW, ty + 80, { px: 26, colour: pg.p.ink2, align: "right" });
  pg.footer("", `${events.filter((e) => !e.id.includes("-instant-score-")).length} events`);
  return pg.canvas;
}

// ─── Match Swing Timeline (light) ─────────────────────────────────────────────
export function swingTimelinePageA4(o: { col1: MatchSwingItem[]; col2: MatchSwingItem[]; home: string; away: string; koLower: string; eventsAnalysed: number; pageNum: number; totalPages: number }): HTMLCanvasElement {
  const pg = new A4Page("light", "Match Swing Timeline");
  const top = pg.header("Match Swing Timeline", `${o.home} v ${o.away}`, o.pageNum, o.totalPages, { layer: "STATISTICS" });
  const colW = 900, xs = [44, 976];
  const colour = (s: MatchSwingItem) => (s.teamSide === "FOR" ? pg.p.pos : s.teamSide === "OPP" ? pg.p.neg : pg.p.warn);
  const badge = (s: MatchSwingItem) =>
    (s.kind === "SCORE_RUN" ? "scoring run" : s.kind === "KICKOUT_CLUSTER" ? o.koLower : s.kind === "TURNOVER_CLUSTER" ? "turnover" : s.kind === "LEAD_CHANGE" ? "lead change" : "equalised").toUpperCase();
  [o.col1, o.col2].forEach((items, h) => {
    const x = xs[h];
    pg.rect(x, top + 6, colW, 54, pg.p.band2);
    pg.text(h === 0 ? "FIRST HALF" : "SECOND HALF", x + 20, top + 33, { px: 26, weight: 700, colour: pg.p.ink2 });
    const y0 = top + 82; const ih = Math.min(96, (A4_H - 90 - y0) / Math.max(1, items.length));
    if (!items.length) { pg.text(`No significant swings detected in the ${h === 0 ? "first" : "second"} half`, x + 20, y0 + 30, { px: 26, italic: true, colour: pg.p.ink2, maxW: colW - 40 }); return; }
    items.forEach((s, k) => {
      const yy = y0 + k * ih;
      pg.text(s.sublabel, x + 150, yy + 22, { px: 24, weight: 500, colour: pg.p.ink2, align: "right", maxW: 146, fitMin: 20 });
      pg.rect(x + 166, yy + 10, 6, ih - 22, colour(s));
      pg.text(s.label, x + 190, yy + 22, { px: 30, weight: 700, colour: colour(s), maxW: colW - 200, fitMin: 22 });
      pg.text(badge(s), x + 190, yy + 58, { px: 21, weight: 600, colour: pg.p.ink3 });
    });
  });
  pg.rect(959, top + 6, 2, A4_H - top - 76, pg.p.rule);
  pg.footer(`Green = ${o.home} swing  ·  Red = ${o.away} swing  ·  Amber = scores level  ·  every line names the team`, `${o.eventsAnalysed} events`);
  return pg.canvas;
}

// ─── Player Contributions Dashboard + Player Breakdown table (light) ─────────
export const NOTE_RECEIVERS = "Player totals include only identified receivers.";
export const NOTE_ATTRIBUTION = "Player stats show only events logged with a selected player.";

type PCtx = { players: PlayerStatsFull[]; home: string; away: string; ko: string; attributionNote: boolean };
const STAT_KEYS = ["score", "shots", "wides", "toWon", "toLost", "netTo", "koWon", "koLost", "freesWon", "freesCon", "actions"] as const;
type StatKey = typeof STAT_KEYS[number];

/** Production Player Breakdown display strings (unchanged formats). */
function values(ps: PlayerStatsFull): Record<StatKey, string> {
  const net = ps.toWon - ps.toLost;
  return {
    score: `${ps.goals}-${String(ps.scorePoints).padStart(2, "0")} (${ps.scoreTotal})`,
    shots: String(ps.shots), wides: String(ps.wides), toWon: String(ps.toWon), toLost: String(ps.toLost),
    netTo: net >= 0 ? `+${net}` : String(net), koWon: String(ps.koWon), koLost: String(ps.koCon),
    freesWon: String(ps.freesWon), freesCon: String(ps.freesCon), actions: String(ps.actions),
  };
}
const numStr = (ps: PlayerStatsFull) => (ps.number != null ? `#${ps.number}` : "—");
const nameStr = (ps: PlayerStatsFull) => resolvePlayerDisplayName(ps.name, ps.number);

const TABLE_ROW_H = 46;
const TABLE_TOP = 136 + 46 + 52 + 30 + 40;      // header, notes, group band, column titles, team banner
const TABLE_ROWS = Math.floor((A4_H - 76 - TABLE_TOP) / TABLE_ROW_H);

/** Pages the player section needs: one dashboard per team (when any player is listed) + table pages. */
export function playerSectionPageCount(players: readonly PlayerStatsFull[]): { dashboards: number; table: number } {
  if (players.length === 0) return { dashboards: 0, table: 1 };
  const per = (s: Side) => Math.ceil(players.filter((p) => p.teamSide === s).length / TABLE_ROWS);
  const sides = (["FOR", "OPP"] as Side[]).filter((s) => players.some((p) => p.teamSide === s));
  return { dashboards: sides.length, table: sides.reduce((n, s) => n + per(s), 0) };
}

function notes(pg: A4Page, c: PCtx, y: number): void {
  const w = pg.text(NOTE_RECEIVERS, 44, y, { px: 22, colour: pg.p.ink2 });
  if (c.attributionNote) pg.text(NOTE_ATTRIBUTION, 44 + w + 28, y, { px: 22, weight: 500, colour: pg.p.warn });
}

type Chart = { title: string; kind: "single" | "diverging"; a: (p: PlayerStatsFull) => number; b?: (p: PlayerStatsFull) => number; aLabel: string; bLabel?: string; fill: readonly [string, string]; fillB?: readonly [string, string]; label: (p: PlayerStatsFull) => string };

export function playerSectionPagesA4(c: PCtx, startPage: number, totalPages: number): HTMLCanvasElement[] {
  const pages: HTMLCanvasElement[] = [];
  let n = startPage;
  if (c.players.length === 0) {
    const pg = new A4Page("light", "Player Breakdown");
    pg.header("Player Breakdown", `${c.home} v ${c.away}`, n, totalPages, { layer: "STATISTICS" });
    pg.text("No player-tagged events recorded.", A4_W / 2, A4_H / 2, { px: 32, colour: pg.p.ink2, align: "center" });
    if (c.attributionNote) pg.text("Team totals still include all logged events.", A4_W / 2, A4_H / 2 + 50, { px: 24, colour: pg.p.ink2, align: "center" });
    return [pg.canvas];
  }
  const sides = (["FOR", "OPP"] as Side[]).filter((s) => c.players.some((p) => p.teamSide === s));
  for (const side of sides) pages.push(dashboard(c, side, n++, totalPages));
  for (const side of sides) for (const pg of table(c, side, () => n++, totalPages)) pages.push(pg);
  return pages;
}

function dashboard(c: PCtx, side: Side, pageNum: number, totalPages: number): HTMLCanvasElement {
  const team = side === "FOR" ? c.home : c.away;
  const pg = new A4Page("light", "Player Contributions Dashboard");
  const top = pg.header("Player Contributions Dashboard", `${team}  ·  ${c.home} v ${c.away}`, pageNum, totalPages, { accent: side === "FOR" ? pg.p.home : pg.p.away, layer: "STATISTICS" });
  notes(pg, c, top + 14);
  const list = c.players.filter((p) => p.teamSide === side && p.actions > 0);
  const charts: Chart[] = [
    { title: "Scores", kind: "single", a: (p) => p.scoreTotal, aLabel: "points value", fill: DATA.score, label: (p) => values(p).score },
    { title: "Shots", kind: "single", a: (p) => p.shots, aLabel: "shots", fill: DATA.neutral, label: (p) => (p.wides > 0 ? `${p.shots} · ${p.wides} wide${p.wides === 1 ? "" : "s"}` : String(p.shots)) },
    { title: "Turnovers", kind: "diverging", a: (p) => p.toWon, b: (p) => p.toLost, aLabel: "won", bLabel: "lost", fill: DATA.toWon, fillB: DATA.toLost, label: () => "" },
    { title: `${c.ko}s`, kind: "diverging", a: (p) => p.koWon, b: (p) => p.koCon, aLabel: "won", bLabel: "lost", fill: DATA.koWon, fillB: DATA.koLost, label: () => "" },
    { title: "Frees", kind: "diverging", a: (p) => p.freesWon, b: (p) => p.freesCon, aLabel: "won", bLabel: "conceded", fill: DATA.neutral, fillB: DATA.neutralLight, label: () => "" },
    { title: "Recorded Actions", kind: "single", a: (p) => p.actions, aLabel: "logged events", fill: DATA.neutralLight, label: (p) => String(p.actions) },
  ];
  const y0 = top + 48, GAP = 36, W = (A4_W - 88 - GAP * 2) / 3, H = (A4_H - y0 - 76 - GAP) / 2;
  charts.forEach((ch, k) => drawChart(pg, ch, list, 44 + (k % 3) * (W + GAP), y0 + Math.floor(k / 3) * (H + GAP), W, H));
  pg.footer(`Bars show recorded counts · players with none are not listed · every ${team} figure is in the Player Breakdown table`);
  return pg.canvas;
}

function drawChart(pg: A4Page, ch: Chart, list: PlayerStatsFull[], x: number, y: number, w: number, h: number): void {
  pg.text(ch.title, x, y + 22, { px: 30, weight: 700 });
  pg.text(ch.kind === "diverging" ? `${ch.bLabel} ◂  ▸ ${ch.aLabel}` : ch.aLabel, x + w, y + 22, { px: 21, colour: pg.p.ink2, align: "right" });
  const rows = list.filter((p) => ch.a(p) > 0 || (ch.b ? ch.b(p) > 0 : false))
    .sort((p, q) => (ch.a(q) + (ch.b ? ch.b(q) : 0)) - (ch.a(p) + (ch.b ? ch.b(p) : 0)) || (p.number ?? 999) - (q.number ?? 999));
  const top = y + 54, rh = 36, fit = Math.floor((h - 62) / rh);
  if (!rows.length) { pg.text("None recorded", x, top + 22, { px: 22, italic: true, colour: pg.p.ink3 }); return; }
  const hidden = rows.length > fit ? rows.length - (fit - 1) : 0;
  if (hidden) { rows.splice(fit - 1); pg.text(`+ ${hidden} more players with smaller counts — see the table`, x, top + (fit - 1) * rh + rh / 2, { px: 21, italic: true, colour: pg.p.ink2 }); }
  const labelW = 330; const max = Math.max(1, ...rows.map((p) => Math.max(ch.a(p), ch.b ? ch.b(p) : 0)));
  rows.forEach((p, i) => {
    const mid = top + i * rh + rh / 2; const bh = 22;
    pg.text(`${numStr(p)} ${nameStr(p)}`, x, mid, { px: 22, weight: 500, maxW: labelW - 10, fitMin: 20 });
    if (ch.kind === "single") {
      const span = w - labelW - 140; const len = (ch.a(p) / max) * span;
      pg.bar(x + labelW, mid - bh / 2, len, bh, ch.fill[0], ch.fill[1]);
      pg.text(ch.label(p), x + labelW + len + 10, mid, { px: 22, weight: 700 });
    } else {
      const span = (w - labelW - 120) / 2; const cx = x + labelW + 60 + span;
      const la = (ch.a(p) / max) * span; const lb = ((ch.b ? ch.b(p) : 0) / max) * span;
      pg.bar(cx, mid - bh / 2, la, bh, ch.fill[0], ch.fill[1]);
      pg.bar(cx - lb, mid - bh / 2, lb, bh, ch.fillB![0], ch.fillB![1]);
      if (ch.a(p) > 0) pg.text(String(ch.a(p)), cx + la + 8, mid, { px: 22, weight: 700 });
      if (ch.b && ch.b(p) > 0) pg.text(String(ch.b(p)), cx - lb - 8, mid, { px: 22, weight: 700, align: "right" });
      pg.rect(cx - 1, mid - rh / 2, 2, rh, pg.p.ink3);
    }
  });
}

function table(c: PCtx, side: Side, nextPage: () => number, totalPages: number): HTMLCanvasElement[] {
  // Geometry honours the Guardian browser laboratory's Player Breakdown reader
  // (lab/event-stats/scripts/compare.mjs playerPages): "#n" at x = 278, the team
  // name at x = 282 above the rows, and every value cell right of x = 600 on the
  // same row, in production column order. A player with no recorded actions shows
  // production's marker, "—" in every value cell (explained in the legend).
  const ko = c.ko.toUpperCase();
  const cols: { k: string; h: string; w: number; g: string }[] = [
    { k: "num", h: "#", w: 60, g: "" }, { k: "name", h: "Player", w: 272, g: "" },
    { k: "score", h: "Score", w: 160, g: "SCORING" },
    { k: "shots", h: "Shots", w: 100, g: "SHOOTING" }, { k: "wides", h: "Wides", w: 100, g: "SHOOTING" },
    { k: "toWon", h: "Won", w: 100, g: "TURNOVERS" }, { k: "toLost", h: "Lost", w: 100, g: "TURNOVERS" }, { k: "netTo", h: "Net", w: 100, g: "TURNOVERS" },
    { k: "koWon", h: "Won", w: 104, g: `${ko}S` }, { k: "koLost", h: "Lost", w: 104, g: `${ko}S` },
    { k: "freesWon", h: "Won", w: 104, g: "FREES" }, { k: "freesCon", h: "Conceded", w: 124, g: "FREES" },
    { k: "actions", h: "Recorded Actions", w: 200, g: "" },
  ];
  const X0 = 268;
  const xs: number[] = []; let x = X0; for (const col of cols) { xs.push(x); x += col.w; }
  const X1 = x;
  const list = c.players.filter((p) => p.teamSide === side);
  const team = side === "FOR" ? c.home : c.away;
  const accent = side === "FOR" ? LIGHT_ACCENT.home : LIGHT_ACCENT.away;
  const out: HTMLCanvasElement[] = [];
  for (let i = 0; i < list.length; i += TABLE_ROWS) {
    const pg = new A4Page("light", "Player Breakdown");
    const top = pg.header("Player Breakdown", `${team}  ·  ${c.home} v ${c.away}`, nextPage(), totalPages, { accent, layer: "STATISTICS" });
    notes(pg, c, top + 14);
    // Left margin: the team this page lists.
    pg.rect(44, top + 46, 8, A4_H - top - 46 - 76, accent);
    pg.para(team, 64, top + 70, 190, 34, { px: 26, weight: 700, colour: accent });
    const gy = top + 46;
    for (let gi = 2; gi < cols.length;) {
      const g = cols[gi].g; let gj = gi; let gx1 = xs[gi];
      while (gj < cols.length && cols[gj].g === g) { gx1 = xs[gj] + cols[gj].w; gj++; }
      if (g) { pg.rect(xs[gi] + 6, gy, gx1 - xs[gi] - 12, 34, gi % 2 ? pg.p.band : pg.p.band2); pg.text(g, (xs[gi] + gx1) / 2, gy + 17, { px: 20, weight: 700, colour: pg.p.ink2, align: "center" }); }
      gi = gj;
    }
    let y = gy + 52;
    cols.forEach((col, ci) => pg.text(col.h, ci >= 2 ? xs[ci] + col.w - 12 : xs[ci] + 10, y, { px: 22, weight: 500, colour: pg.p.ink2, align: ci >= 2 ? "right" : "left", maxW: col.w - 8, fitMin: 20 }));
    y += 26; pg.hline(X0, X1, y, pg.p.ink3, 2); y += 4;
    // Team banner row (also the lab's team marker at x = 282).
    pg.rect(X0, y, X1 - X0, 40, pg.p.band2);
    pg.text(team, X0 + 14, y + 20, { px: 24, weight: 700, colour: accent, maxW: X1 - X0 - 28 });
    y += 40;
    list.slice(i, i + TABLE_ROWS).forEach((ps, ri) => {
      const t = y + ri * TABLE_ROW_H, mid = t + TABLE_ROW_H / 2;
      if (ri % 2 === 1) pg.rect(X0, t, X1 - X0, TABLE_ROW_H, pg.p.band);
      const none = ps.actions === 0;
      pg.text(numStr(ps), xs[0] + 10, mid, { px: 24, weight: 700, colour: accent });
      pg.text(nameStr(ps), xs[1] + 8, mid, { px: 25, weight: none ? 400 : 500, colour: none ? pg.p.ink3 : pg.p.ink, maxW: cols[1].w - 14, fitMin: 20 });
      if (none) {
        // Production's marker for "no recorded actions": a dash in every value cell.
        cols.slice(2).forEach((col, k) => pg.text("—", xs[k + 2] + col.w - 12, mid, { px: 24, colour: pg.p.ink3, align: "right" }));
        return;
      }
      for (let ci = 2; ci < cols.length; ci++) if (cols[ci].g !== cols[ci - 1].g) pg.rect(xs[ci], t, 2, TABLE_ROW_H, pg.p.rule);
      const v = values(ps);
      cols.slice(2).forEach((col, k) => {
        const key = col.k as StatKey; const ci = k + 2; const net = ps.toWon - ps.toLost;
        const colour = key === "netTo" ? (net > 0 ? pg.p.pos : net < 0 ? pg.p.neg : pg.p.ink3) : key === "score" ? (ps.scoreTotal > 0 ? pg.p.ink : pg.p.ink3) : v[key] === "0" ? pg.p.ink3 : pg.p.ink;
        pg.text(v[key], xs[ci] + col.w - 12, mid, { px: 27, weight: key === "score" || key === "netTo" ? 700 : 500, colour, align: "right" });
      });
    });
    pg.hline(X0, X1, y + Math.min(TABLE_ROWS, list.length - i) * TABLE_ROW_H, pg.p.rule, 2);
    pg.footer("—  in every column = no recorded actions (no logged events)  ·  0 = none recorded for a player with other actions  ·  Recorded Actions = logged events only");
    out.push(pg.canvas);
  }
  return out;
}
