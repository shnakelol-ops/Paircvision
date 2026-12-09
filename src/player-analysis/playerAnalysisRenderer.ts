/**
 * playerAnalysisRenderer.ts — draws ONE Player Analysis card per player (see playerAnalysisModel.ts) as a 1080-wide
 * PNG in the Match Analysis visual identity: dark navy page, PáircVision wordmark, HALF-TIME / FULL-TIME pill, team
 * banner with the club crest (else the two-colour flag), cyan / pink / purple / orange event colours.
 *
 * Presentation only: every figure arrives pre-formatted in the view. Two layouts:
 *   • Outfield and Substitutes (1080 × 1350) — identity (number disc + name, or the number alone when no name is
 *     recorded), headline score with total points and, when it can be verified, the shooting-accuracy ring; then
 *     shots / wides / recorded actions; then turnovers, kickouts / puckouts and frees as large numbers with their
 *     Won / Lost / Conceded labels underneath. A player with no recorded shots gets a slim score strip and larger
 *     supporting figures instead of a dominant 0-00.
 *   • Goalkeeper (1080 × 1920) — identity and the goalkeeper's own statistics first, then, clearly separate, the
 *     TEAM kickout / puckout outcomes (counts beside the existing retained / lost pitch map).
 * Offline: no fonts, images or network.
 */

import {
  MARGIN,
  MUTED,
  SECTION,
  TEXT,
  drawHeader,
  fittedLine,
  roundRectPath,
  text,
} from "../pro-tagger/dashboard/htFtDashboardRenderer";
import {
  KICKOUT_LOST_COLOUR,
  KICKOUT_MARKER_R,
  KICKOUT_RETAINED_COLOUR,
  MAP_WIDTH,
  TURNOVER_LOST_COLOUR,
  TURNOVER_WON_COLOUR,
  disc,
  drawKickoutThirds,
  drawMapBackground,
  drawMapFooter,
  drawPortraitPitch,
  drawTeamBanner,
  framePoint,
  panelAt,
  pitchFrame,
  renderPng,
  resolveTeam,
  type ResolvedTeam,
} from "../pro-tagger/dashboard/matchMapRenderer";
import { KICKOUT_AS_CAPTURED_CAPTION } from "../pro-tagger/dashboard/kickoutMapView";
import type { CrestArtwork } from "../pro-tagger/crest/crest-artwork";
import type { PlayerAnalysisView, PlayerRow } from "./playerAnalysisModel";

// ─── Geometry ────────────────────────────────────────────────────────────────

/** Both card layouts are 1080 wide; outfield cards are the Match Analysis size, the goalkeeper card is taller. */
export const OUTFIELD_HEIGHT = 1350;
export const GOALKEEPER_HEIGHT = 1920;
const BODY_TOP = 366;
const FOOTER_TOP = 1286;
const GK_FOOTER_TOP = 1862;
const W = MAP_WIDTH;
const INNER_W = W - MARGIN * 2;
/** Scoring colour for the accuracy ring: the locked Point colour. */
const RING_COLOUR = "#4ade80";
/** Disclaimer colour: readable on the navy page (the old FAINT grey was not). */
const NOTE_COLOUR = "#cbd5e1";

/** Canvas height for a view: the goalkeeper card is taller; every other card is 1080 × 1350. */
export function playerAnalysisHeight(view: PlayerAnalysisView): number {
  return view.group === "goalkeeper" ? GOALKEEPER_HEIGHT : OUTFIELD_HEIGHT;
}

// ─── Shared pieces ───────────────────────────────────────────────────────────

/** Number disc + name + position, or — with no recorded name — the jersey number alone, large. */
function drawIdentity(ctx: CanvasRenderingContext2D, team: ResolvedTeam, row: PlayerRow, position: string): void {
  if (row.hasName) {
    const cy = BODY_TOP + 92;
    disc(ctx, MARGIN + 84, cy, 66, team.primary, team.needsOutline ? team.secondary : team.primary, team.needsOutline ? 4 : 0);
    fittedLine(ctx, String(row.number ?? "—"), MARGIN + 84, cy + 24, 92, { weight: 800, maxSize: 66, minSize: 34, color: team.monogramText });
    fittedLine(ctx, row.nameText, MARGIN + 190, cy + 8, INNER_W - 190, { weight: 800, maxSize: 78, minSize: 40, color: TEXT, align: "left" });
    text(ctx, position, MARGIN + 192, cy + 52, { weight: 700, size: 30, color: SECTION });
  } else {
    fittedLine(ctx, row.number != null ? `#${row.number}` : "—", MARGIN + 6, BODY_TOP + 124, INNER_W, { weight: 800, maxSize: 140, minSize: 80, color: TEXT, align: "left" });
    text(ctx, position, MARGIN + 10, BODY_TOP + 168, { weight: 700, size: 30, color: SECTION });
  }
}

function drawRule(ctx: CanvasRenderingContext2D, x0: number, x1: number, y: number): void {
  ctx.strokeStyle = "rgba(255,255,255,0.09)";
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(x0, y);
  ctx.lineTo(x1, y);
  ctx.stroke();
}

type Pair = { a: { value: string; label: string; colour: string }; b: { value: string; label: string; colour: string } };

/** One event row: its name on the left, then two large numbers with their label underneath each. */
function drawPairRow(ctx: CanvasRenderingContext2D, title: string, pair: Pair, top: number, h: number, numSize: number, labelSize: number): void {
  const mid = top + h / 2;
  fittedLine(ctx, title, MARGIN + 36, mid + 13, 360, { weight: 800, maxSize: 40, minSize: 26, color: TEXT, align: "left" });
  const colX = [W - MARGIN - 420, W - MARGIN - 150];
  [pair.a, pair.b].forEach((m, i) => {
    text(ctx, m.value, colX[i], top + h * 0.56, { weight: 800, size: numSize, color: m.colour, align: "center" });
    text(ctx, m.label, colX[i], top + h * 0.56 + labelSize + 8, { weight: 600, size: labelSize, color: MUTED, align: "center" });
  });
}

function drawEventRows(ctx: CanvasRenderingContext2D, rows: { title: string; pair: Pair }[], top: number, rowH: number, numSize: number, labelSize: number): number {
  const pad = 6;
  const panelH = rows.length * rowH + pad * 2;
  panelAt(ctx, MARGIN, top, INNER_W, panelH);
  rows.forEach((r, i) => {
    const y = top + pad + i * rowH;
    drawPairRow(ctx, r.title, r.pair, y, rowH, numSize, labelSize);
    if (i > 0) drawRule(ctx, MARGIN + 30, W - MARGIN - 30, y);
  });
  return top + panelH;
}

function eventRows(row: PlayerRow, term: string, includeKickouts: boolean): { title: string; pair: Pair }[] {
  const v = row.values;
  const out: { title: string; pair: Pair }[] = [
    { title: "Turnovers", pair: { a: { value: v.toWon, label: "Won", colour: TURNOVER_WON_COLOUR }, b: { value: v.toLost, label: "Lost", colour: TURNOVER_LOST_COLOUR } } },
  ];
  if (includeKickouts) out.push({ title: `${term}s`, pair: { a: { value: v.koWon, label: "Won", colour: KICKOUT_RETAINED_COLOUR }, b: { value: v.koLost, label: "Lost", colour: KICKOUT_LOST_COLOUR } } });
  out.push({ title: "Frees", pair: { a: { value: v.freesWon, label: "Won", colour: TEXT }, b: { value: v.freesCon, label: "Conceded", colour: TEXT } } });
  return out;
}

/** Disclaimer lines (centred, readable), placed between the last panel and the footer rule. */
function drawNotes(ctx: CanvasRenderingContext2D, notes: readonly string[], panelBottom: number, footerTop: number): void {
  const lines = notes.slice(0, 2);
  const lh = 28;
  const block = lines.length * lh;
  const start = panelBottom + (footerTop - panelBottom - block) / 2 + 22;
  lines.forEach((n, i) => fittedLine(ctx, n, W / 2, start + i * lh, INNER_W - 40, { weight: 600, maxSize: 24, minSize: 17, color: NOTE_COLOUR }));
}

const MISS_COLOUR = "#fb7185";
const SEGMENT_GAP = 6;
const MAX_SEGMENTS = 20; // above this many shots the bar is one continuous proportional bar

export interface AccuracySegment { x: number; w: number; scored: boolean }
/**
 * Layout of the shooting-accuracy bar over `width` pixels: one equal segment per recorded shot, scoring shots first
 * (grouped by outcome, not by time). With more than MAX_SEGMENTS shots the bar is continuous: a scoring part and a
 * missing part in proportion. 100% is entirely scoring, 0% entirely missing.
 */
export function accuracySegments(scored: number, shots: number, width: number): { mode: "segments" | "continuous"; segments: AccuracySegment[] } {
  if (shots <= MAX_SEGMENTS) {
    const w = (width - SEGMENT_GAP * (shots - 1)) / shots;
    return { mode: "segments", segments: Array.from({ length: shots }, (_, i) => ({ x: i * (w + SEGMENT_GAP), w, scored: i < scored })) };
  }
  const sw = (width * scored) / shots;
  const segments: AccuracySegment[] = [];
  if (scored > 0) segments.push({ x: 0, w: sw, scored: true });
  if (scored < shots) segments.push({ x: sw, w: width - sw, scored: false });
  return { mode: "continuous", segments };
}

function drawAccuracyBar(ctx: CanvasRenderingContext2D, x: number, y: number, width: number, height: number, scored: number, shots: number): void {
  const { mode, segments } = accuracySegments(scored, shots, width);
  if (mode === "continuous") {
    ctx.save();
    roundRectPath(ctx, x, y, width, height, 8);
    ctx.clip();
    for (const s of segments) { ctx.fillStyle = s.scored ? RING_COLOUR : MISS_COLOUR; ctx.fillRect(x + s.x, y, s.w, height); }
    ctx.restore();
    return;
  }
  for (const s of segments) {
    roundRectPath(ctx, x + s.x, y, s.w, height, Math.min(8, s.w / 2));
    ctx.fillStyle = s.scored ? RING_COLOUR : MISS_COLOUR;
    ctx.fill();
  }
}

const POSITION: Record<string, string> = { goalkeeper: "Goalkeeper", defenders: "Defender", midfielders: "Midfielder", forwards: "Forward", substitutes: "Substitute" };

// ─── Outfield / substitute card ──────────────────────────────────────────────

function drawEmptyGroup(ctx: CanvasRenderingContext2D, view: PlayerAnalysisView): void {
  panelAt(ctx, MARGIN, BODY_TOP + 20, INNER_W, 240);
  const msg = view.group === "substitutes" ? "No substitutes recorded" : "No players recorded for this group";
  fittedLine(ctx, msg, W / 2, BODY_TOP + 130, INNER_W - 80, { weight: 800, maxSize: 44, minSize: 26, color: TEXT });
  const why = view.group === "substitutes" ? "No substitute has a recorded action or is confirmed on the pitch." : "No player in these jersey numbers has a recorded action or name.";
  fittedLine(ctx, why, W / 2, BODY_TOP + 184, INNER_W - 80, { weight: 500, maxSize: 26, minSize: 18, color: MUTED });
  drawNotes(ctx, view.notes, BODY_TOP + 260, FOOTER_TOP);
}

function drawOutfieldCard(ctx: CanvasRenderingContext2D, view: PlayerAnalysisView, row: PlayerRow, team: ResolvedTeam): void {
  drawIdentity(ctx, team, row, POSITION[view.group] ?? "");
  const v = row.stats;
  const acc = row.accuracy;
  const hasShots = v.shots > 0;
  let y = 548;

  if (hasShots) {
    // Headline: the score, its points, and the shooting-accuracy ring when it can be verified.
    const h = 228;
    panelAt(ctx, MARGIN, y, INNER_W, h);
    const lx = acc ? MARGIN + INNER_W / 4 : W / 2;
    text(ctx, row.score.main, lx, y + 128, { weight: 800, size: 116, color: TEXT, align: "center" });
    text(ctx, `${v.scoreTotal} ${v.scoreTotal === 1 ? "point" : "points"}`, lx, y + 176, { weight: 800, size: 38, color: v.scoreTotal > 0 ? RING_COLOUR : MUTED, align: "center" });
    text(ctx, "Total score", lx, y + 212, { weight: 600, size: 24, color: MUTED, align: "center" });
    if (acc) {
      // Shooting accuracy: large percentage above a segmented bar, the plain-words count underneath.
      const bx = MARGIN + INNER_W / 2 + 10;
      const bw = INNER_W / 2 - 50;
      const cx = bx + bw / 2;
      text(ctx, "Shooting accuracy", cx, y + 44, { weight: 600, size: 24, color: MUTED, align: "center" });
      text(ctx, `${Math.round((acc.scored / acc.shots) * 100)}%`, cx, y + 128, { weight: 800, size: 84, color: TEXT, align: "center" });
      drawAccuracyBar(ctx, bx, y + 148, bw, 30, acc.scored, acc.shots);
      text(ctx, `${acc.scored} of ${acc.shots} ${acc.shots === 1 ? "shot" : "shots"} scored`, cx, y + 212, { weight: 700, size: 26, color: TEXT, align: "center" });
    }
    y += h + 12;
  } else {
    // No recorded shots: a slim score strip, so the space goes to the figures that were recorded.
    const h = 100;
    panelAt(ctx, MARGIN, y, INNER_W, h);
    text(ctx, row.score.main, MARGIN + 40, y + 70, { weight: 800, size: 58, color: MUTED });
    text(ctx, `${v.scoreTotal} ${v.scoreTotal === 1 ? "point" : "points"}`, MARGIN + 250, y + 66, { weight: 700, size: 32, color: MUTED });
    text(ctx, "No shots recorded", W - MARGIN - 36, y + 64, { weight: 600, size: 28, color: MUTED, align: "right" });
    y += h + 12;
  }

  // Supporting figures.
  const sh = hasShots ? 124 : 176;
  panelAt(ctx, MARGIN, y, INNER_W, sh);
  const cw = INNER_W / 3;
  const supporting: [string, string][] = [["Shots", row.values.shots], ["Wides", row.values.wides], ["Recorded actions", row.values.actions]];
  supporting.forEach(([label, value], i) => {
    const cx = MARGIN + cw * i + cw / 2;
    text(ctx, value, cx, y + (hasShots ? 76 : 106), { weight: 800, size: hasShots ? 68 : 92, color: TEXT, align: "center" });
    text(ctx, label, cx, y + (hasShots ? 110 : 152), { weight: 600, size: hasShots ? 26 : 30, color: MUTED, align: "center" });
  });
  y += sh + 12;

  // Turnovers / Kickouts / Frees: the card's remaining height, three rows.
  const rows = eventRows(row, view.term, true);
  const rowH = hasShots ? 90 : 112;
  const bottom = drawEventRows(ctx, rows, y, rowH, hasShots ? 56 : 66, hasShots ? 24 : 28);
  drawNotes(ctx, view.notes, bottom, FOOTER_TOP);
}

// ─── Goalkeeper card ─────────────────────────────────────────────────────────

function drawGoalkeeperCard(ctx: CanvasRenderingContext2D, view: PlayerAnalysisView, row: PlayerRow | undefined, team: ResolvedTeam): void {
  const ko = view.teamKickouts;
  const term = view.term.toUpperCase();

  // 1. The goalkeeper's own recorded statistics.
  if (!row) {
    panelAt(ctx, MARGIN, BODY_TOP + 20, INNER_W, 300);
    fittedLine(ctx, "No goalkeeper recorded", W / 2, BODY_TOP + 150, INNER_W - 80, { weight: 800, maxSize: 44, minSize: 26, color: TEXT });
    fittedLine(ctx, "No player numbered 1 has a recorded action or name.", W / 2, BODY_TOP + 204, INNER_W - 80, { weight: 500, maxSize: 26, minSize: 18, color: MUTED });
  } else {
    drawIdentity(ctx, team, row, POSITION.goalkeeper);
    const v = row.values;
    text(ctx, "INDIVIDUAL GOALKEEPER STATISTICS", MARGIN + 4, 566, { weight: 800, size: 26, color: SECTION });
    panelAt(ctx, MARGIN, 584, INNER_W, 150);
    const cw = INNER_W / 4;
    const cells: [string, string][] = [["Score", row.score.main], ["Shots", v.shots], ["Wides", v.wides], ["Actions", v.actions]];
    cells.forEach(([label, value], i) => {
      const cx = MARGIN + cw * i + cw / 2;
      fittedLine(ctx, value, cx, 664, cw - 20, { weight: 800, maxSize: 64, minSize: 36, color: TEXT });
      text(ctx, label, cx, 710, { weight: 600, size: 26, color: MUTED, align: "center" });
    });
    // Individual turnovers and frees (the goalkeeper's own; team kickouts are below, never here).
    drawEventRows(ctx, eventRows(row, view.term, false), 750, 92, 54, 24);
  }

  // 2. Team kickout / puckout outcomes — visibly separate.
  ctx.strokeStyle = "rgba(255,255,255,0.16)";
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(MARGIN, 972);
  ctx.lineTo(W - MARGIN, 972);
  ctx.stroke();
  text(ctx, `TEAM ${term} OUTCOMES`, MARGIN + 4, 1026, { weight: 800, size: 32, color: SECTION });
  const totals = ko?.totals;
  const cells: [string, string, string][] = [
    [String(totals?.total ?? 0), "Taken", TEXT],
    [String(totals?.retained ?? 0), "Retained", KICKOUT_RETAINED_COLOUR],
    [String(totals?.lost ?? 0), "Lost", KICKOUT_LOST_COLOUR],
    [totals?.percent == null ? "—" : `${totals.percent}%`, "Retention", TEXT],
  ];
  cells.forEach(([value, label, colour], i) => {
    const x = MARGIN + (i % 2) * 262;
    const y = 1062 + Math.floor(i / 2) * 196;
    panelAt(ctx, x, y, 246, 180);
    fittedLine(ctx, value, x + 123, y + 98, 226, { weight: 800, maxSize: 84, minSize: 44, color: colour });
    text(ctx, label, x + 123, y + 148, { weight: 600, size: 28, color: MUTED, align: "center" });
  });

  const frame = pitchFrame({ x: 580, y: 1062, w: 452, h: 722 }, 1);
  drawPortraitPitch(ctx, view.sport, frame);
  if (ko?.orientation.status === "ATTACKING_UP") drawKickoutThirds(ctx, frame);
  for (const m of ko?.markers ?? []) {
    if (!m.point) continue;
    const p = framePoint(frame, m.point);
    disc(ctx, p.x, p.y, KICKOUT_MARKER_R - 4, m.outcome === "RETAINED" ? KICKOUT_RETAINED_COLOUR : KICKOUT_LOST_COLOUR);
  }
  disc(ctx, MARGIN + 20, 1490, 11, KICKOUT_RETAINED_COLOUR, KICKOUT_RETAINED_COLOUR, 0);
  text(ctx, "Retained", MARGIN + 42, 1499, { weight: 700, size: 28, color: KICKOUT_RETAINED_COLOUR });
  disc(ctx, MARGIN + 220, 1490, 11, KICKOUT_LOST_COLOUR, KICKOUT_LOST_COLOUR, 0);
  text(ctx, "Lost", MARGIN + 242, 1499, { weight: 700, size: 28, color: KICKOUT_LOST_COLOUR });
  const caption = ko?.orientation.status === "ATTACKING_UP" ? `${view.term}s: ${view.scope === "HT" ? "1st Half" : "1st & 2nd Half Combined"} ↑` : KICKOUT_AS_CAPTURED_CAPTION;
  fittedLine(ctx, caption, MARGIN + 4, 1552, 500, { weight: 600, maxSize: 24, minSize: 16, color: "#e2e8f0", align: "left" });
  if (view.kickoutLocationNote) fittedLine(ctx, view.kickoutLocationNote, MARGIN + 4, 1594, 500, { weight: 600, maxSize: 24, minSize: 16, color: "#fbbf24", align: "left" });
  if (!totals || totals.total === 0) fittedLine(ctx, `No ${view.term.toLowerCase()}s recorded`, MARGIN + 4, 1594, 500, { weight: 600, maxSize: 24, minSize: 16, color: MUTED, align: "left" });

  drawNotes(ctx, view.notes, 1790, GK_FOOTER_TOP);
}

// ─── Page ────────────────────────────────────────────────────────────────────

export function drawPlayerAnalysis(ctx: CanvasRenderingContext2D, view: PlayerAnalysisView, crest?: CrestArtwork | null): void {
  const team = resolveTeam(view.team);
  const height = playerAnalysisHeight(view);
  drawMapBackground(ctx, team, height);
  drawHeader(ctx, { stageLabel: view.scopeLabel, period: view.period });
  drawTeamBanner(ctx, `${view.scopeLabel} · ${view.group === "goalkeeper" ? "GOALKEEPER" : "PLAYER"} ANALYSIS`, team, view.team, view.scoreline, view.metaLine, crest);
  const row = view.rows[0];
  if (view.group === "goalkeeper") drawGoalkeeperCard(ctx, view, row, team);
  else if (!row) drawEmptyGroup(ctx, view);
  else drawOutfieldCard(ctx, view, row, team);
  drawMapFooter(ctx, "Player Analysis", view.group === "goalkeeper" ? GK_FOOTER_TOP : FOOTER_TOP);
}

export function renderPlayerAnalysisPng(view: PlayerAnalysisView, doc: Document = document, crest?: CrestArtwork | null): Promise<File> {
  return renderPng((ctx) => drawPlayerAnalysis(ctx, view, crest), view.filename, doc, playerAnalysisHeight(view));
}

