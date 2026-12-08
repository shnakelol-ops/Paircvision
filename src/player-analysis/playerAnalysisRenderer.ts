/**
 * playerAnalysisRenderer.ts — draws the Player Analysis graphics (see playerAnalysisModel.ts) as 1080-wide PNGs
 * in the Match Analysis visual identity: dark navy page, PáircVision wordmark, HALF-TIME / FULL-TIME pill,
 * team banner with the club crest (else the two-colour flag), cyan / pink / purple / orange event colours.
 *
 * Presentation only: every figure arrives pre-formatted in the view. Two layouts:
 *   • Goalkeeper — TEAM Kickout / Puckout performance (counts + the existing retained / lost pitch map), then,
 *     clearly separate, the goalkeeper's own recorded statistics.
 *   • Outfield groups and Substitutes — one full-width card per player.
 * Offline: no fonts, images or network.
 */

import {
  FAINT,
  MARGIN,
  MUTED,
  SECTION,
  TEXT,
  drawHeader,
  fitText,
  fittedLine,
  font,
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
  drawEmptyPitchMessage,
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

const BODY_TOP = 374;
const CARD_GAP = 10;
const CARD_BASE_H = 246;
const CARD_MAX_H = 300;
const NOTE_LINE_H = 30;
/** Roughly how many characters of a note fit on one line at the note size (used only to size the page). */
const NOTE_CHARS_PER_LINE = 80;
const GK_HEIGHT = 2040;
const GK_FOOTER_TOP = 1976;
/** Up to this many cards, each is drawn larger (and the page is shorter) so a few players still fill the graphic. */
const SHORT_PAGE_MAX_CARDS = 3;
const MIN_PAGE_HEIGHT = 1200;

function cardHeightFor(n: number): number {
  return n <= SHORT_PAGE_MAX_CARDS ? CARD_MAX_H : CARD_BASE_H;
}

function noteLines(notes: readonly string[]): number {
  return notes.reduce((n, note) => n + Math.max(1, Math.ceil(note.length / NOTE_CHARS_PER_LINE)), 0);
}

/** Canvas height for a view: the page grows with its cards so nothing is cropped or left empty. */
export function playerAnalysisHeight(view: PlayerAnalysisView): number {
  if (view.group === "goalkeeper") return GK_HEIGHT;
  const n = view.rows.length;
  if (n === 0) return MIN_PAGE_HEIGHT;
  const bottom = BODY_TOP + n * cardHeightFor(n) + (n - 1) * CARD_GAP;
  return Math.max(MIN_PAGE_HEIGHT, bottom + 22 + 16 + noteLines(view.notes) * NOTE_LINE_H + 68);
}

function footerTopFor(view: PlayerAnalysisView): number {
  if (view.group === "goalkeeper") return GK_FOOTER_TOP;
  return playerAnalysisHeight(view) - 68;
}

// ─── Shared pieces ───────────────────────────────────────────────────────────

/** "2 won  ·  1 lost" with each half in its own colour, shrunk to fit. Drawn left-aligned at x. */
function drawPair(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  maxW: number,
  a: { value: string; label: string; colour: string },
  b: { value: string; label: string; colour: string },
  size: number,
): void {
  const sep = "  ·  ";
  const partA = `${a.value} ${a.label}`;
  const partB = `${b.value} ${b.label}`;
  let s = size;
  const widthAt = (px: number) => {
    ctx.font = font(800, px);
    return ctx.measureText(partA).width + ctx.measureText(sep).width + ctx.measureText(partB).width;
  };
  while (s > 18 && widthAt(s) > maxW) s -= 1;
  ctx.font = font(800, s);
  const wA = ctx.measureText(partA).width;
  const wSep = ctx.measureText(sep).width;
  text(ctx, partA, x, y, { weight: 800, size: s, color: a.colour });
  text(ctx, sep, x + wA, y, { weight: 800, size: s, color: FAINT });
  text(ctx, partB, x + wA + wSep, y, { weight: 800, size: s, color: b.colour });
}

function noteBlock(ctx: CanvasRenderingContext2D, notes: readonly string[], y: number): void {
  let at = y;
  for (const note of notes) {
    const fit = fitText(ctx, note, MAP_WIDTH - MARGIN * 2 - 32, { weight: 500, maxSize: 22, minSize: 18, maxLines: 2 });
    for (const line of fit.lines) {
      text(ctx, line, MAP_WIDTH / 2, at, { weight: 500, size: fit.size, color: MUTED, align: "center" });
      at += NOTE_LINE_H;
    }
  }
}

// ─── Player card ─────────────────────────────────────────────────────────────

function drawPlayerCard(
  ctx: CanvasRenderingContext2D,
  row: PlayerRow,
  team: ResolvedTeam,
  term: string,
  x: number,
  y: number,
  w: number,
  h: number,
): void {
  const s = h / CARD_BASE_H;
  const v = row.values;
  panelAt(ctx, x, y, w, h);

  // Jersey number badge in the team colour.
  const bx = x + 58 * s;
  const by = y + 46 * s;
  disc(ctx, bx, by, 34 * s, team.primary, team.needsOutline ? team.secondary : team.primary, team.needsOutline ? 3 : 0);
  fittedLine(ctx, row.number != null ? String(row.number) : "—", bx, by + 12 * s, 54 * s, { weight: 800, maxSize: Math.round(36 * s), minSize: 20, color: team.monogramText });

  // Name (or a plain note when none is recorded) and the score.
  const nameX = x + 112 * s;
  const scoreW = 230 * s;
  const nameW = w - 112 * s - scoreW - 28 * s;
  if (row.hasName) fittedLine(ctx, row.nameText, nameX, y + 58 * s, nameW, { weight: 800, maxSize: Math.round(46 * s), minSize: 26, color: TEXT, align: "left" });
  else fittedLine(ctx, "Name not recorded", nameX, y + 56 * s, nameW, { weight: 600, maxSize: Math.round(32 * s), minSize: 22, color: MUTED, align: "left" });
  text(ctx, row.score.main, x + w - 28 * s, y + 58 * s, { weight: 800, size: Math.round(52 * s), color: TEXT, align: "right" });
  text(ctx, `Score ${row.score.pts}`, x + w - 28 * s, y + 84 * s, { weight: 600, size: Math.round(22 * s), color: MUTED, align: "right" });

  ctx.strokeStyle = "rgba(255,255,255,0.10)";
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(x + 24 * s, y + 94 * s);
  ctx.lineTo(x + w - 24 * s, y + 94 * s);
  ctx.stroke();

  // Two rows of three cells.
  const cellW = (w - 48 * s) / 3;
  const cx = (i: number) => x + 24 * s + i * cellW;
  const label = (value: string, i: number, ly: number) =>
    fittedLine(ctx, value, cx(i), ly, cellW - 12 * s, { weight: 700, maxSize: Math.round(22 * s), minSize: 16, color: SECTION, align: "left" });
  const plain = (value: string, i: number, vy: number) =>
    text(ctx, value, cx(i), vy, { weight: 800, size: Math.round(42 * s), color: TEXT });

  const rowA = y + 126 * s;
  label("SHOTS", 0, rowA);
  plain(v.shots, 0, rowA + 38 * s);
  label("WIDES", 1, rowA);
  plain(v.wides, 1, rowA + 38 * s);
  label("RECORDED ACTIONS", 2, rowA);
  plain(v.actions, 2, rowA + 38 * s);

  const rowB = y + 200 * s;
  const pairSize = Math.round(32 * s);
  const pairW = cellW - 12 * s;
  label("TURNOVERS", 0, rowB);
  drawPair(ctx, cx(0), rowB + 34 * s, pairW, { value: v.toWon, label: "won", colour: TURNOVER_WON_COLOUR }, { value: v.toLost, label: "lost", colour: TURNOVER_LOST_COLOUR }, pairSize);
  label(`${term.toUpperCase()}S`, 1, rowB);
  drawPair(ctx, cx(1), rowB + 34 * s, pairW, { value: v.koWon, label: "won", colour: KICKOUT_RETAINED_COLOUR }, { value: v.koLost, label: "lost", colour: KICKOUT_LOST_COLOUR }, pairSize);
  label("FREES", 2, rowB);
  drawPair(ctx, cx(2), rowB + 34 * s, pairW, { value: v.freesWon, label: "won", colour: TEXT }, { value: v.freesCon, label: "conceded", colour: TEXT }, pairSize);
}

function drawCards(ctx: CanvasRenderingContext2D, view: PlayerAnalysisView, team: ResolvedTeam): void {
  const n = view.rows.length;
  const x = MARGIN;
  const w = MAP_WIDTH - MARGIN * 2;
  if (n === 0) {
    panelAt(ctx, x, BODY_TOP, w, 220);
    const msg = view.group === "substitutes" ? "No substitutes recorded" : "No players recorded for this group";
    fittedLine(ctx, msg, MAP_WIDTH / 2, BODY_TOP + 108, w - 80, { weight: 800, maxSize: 44, minSize: 26, color: TEXT });
    const why = view.group === "substitutes" ? "No substitute has a recorded action or is confirmed on the pitch." : "No player in these jersey numbers has a recorded action or name.";
    fittedLine(ctx, why, MAP_WIDTH / 2, BODY_TOP + 160, w - 80, { weight: 500, maxSize: 26, minSize: 18, color: MUTED });
    noteBlock(ctx, view.notes, BODY_TOP + 270);
    return;
  }
  const h = cardHeightFor(n);
  view.rows.forEach((row, i) => drawPlayerCard(ctx, row, team, view.term, x, BODY_TOP + i * (h + CARD_GAP), w, h));
  const bottom = BODY_TOP + n * h + (n - 1) * CARD_GAP;
  noteBlock(ctx, view.notes, bottom + 22 + 16);
}

// ─── Goalkeeper ──────────────────────────────────────────────────────────────

function drawGoalkeeper(ctx: CanvasRenderingContext2D, view: PlayerAnalysisView): void {
  const ko = view.teamKickouts;
  const term = view.term.toUpperCase();
  const x = MARGIN;
  const w = MAP_WIDTH - MARGIN * 2;

  // Team figures — labelled as the TEAM's, never attributed to the goalkeeper.
  panelAt(ctx, x, BODY_TOP, w, 200);
  fittedLine(ctx, `TEAM ${term} PERFORMANCE`, x + 30, BODY_TOP + 52, w - 60, { weight: 800, maxSize: 30, minSize: 22, color: SECTION, align: "left" });
  const totals = ko?.totals;
  const cols: { value: string; label: string; colour: string }[] = [
    { value: String(totals?.total ?? 0), label: "Taken", colour: TEXT },
    { value: String(totals?.retained ?? 0), label: "Retained", colour: KICKOUT_RETAINED_COLOUR },
    { value: String(totals?.lost ?? 0), label: "Lost", colour: KICKOUT_LOST_COLOUR },
    { value: totals?.percent == null ? "—" : `${totals.percent}%`, label: "Retention", colour: TEXT },
  ];
  const colW = (w - 60) / 4;
  cols.forEach((c, i) => {
    const cx = x + 30 + i * colW;
    fittedLine(ctx, c.value, cx, BODY_TOP + 140, colW - 16, { weight: 800, maxSize: 80, minSize: 40, color: c.colour, align: "left" });
    fittedLine(ctx, c.label, cx, BODY_TOP + 180, colW - 16, { weight: 600, maxSize: 28, minSize: 20, color: MUTED, align: "left" });
  });

  // The existing retained / lost pitch, team attacking up.
  const frame = pitchFrame({ x: (MAP_WIDTH - 480) / 2, y: 596, w: 480, h: 768 }, 1);
  drawPortraitPitch(ctx, view.sport, frame);
  if (ko?.orientation.status === "ATTACKING_UP") drawKickoutThirds(ctx, frame);
  for (const m of ko?.markers ?? []) {
    if (!m.point) continue;
    const p = framePoint(frame, m.point);
    disc(ctx, p.x, p.y, KICKOUT_MARKER_R - 2, m.outcome === "RETAINED" ? KICKOUT_RETAINED_COLOUR : KICKOUT_LOST_COLOUR);
  }
  if (!totals || totals.total === 0) drawEmptyPitchMessage(ctx, frame, `No ${view.term.toLowerCase()}s recorded`);

  const cxMid = MAP_WIDTH / 2;
  const legendY = 1404;
  disc(ctx, cxMid - 210, legendY - 8, 11, KICKOUT_RETAINED_COLOUR, KICKOUT_RETAINED_COLOUR, 0);
  text(ctx, "Retained", cxMid - 190, legendY, { weight: 700, size: 28, color: KICKOUT_RETAINED_COLOUR });
  disc(ctx, cxMid + 40, legendY - 8, 11, KICKOUT_LOST_COLOUR, KICKOUT_LOST_COLOUR, 0);
  text(ctx, "Lost", cxMid + 60, legendY, { weight: 700, size: 28, color: KICKOUT_LOST_COLOUR });
  const caption = ko?.orientation.status === "ATTACKING_UP" ? ko.orientation.caption : KICKOUT_AS_CAPTURED_CAPTION;
  fittedLine(ctx, caption, cxMid, 1440, w, { weight: 600, maxSize: 22, minSize: 16, color: "#e2e8f0" });
  const extra = [ko?.location.note, ko && ko.unknownTaker > 0 ? `${ko.unknownTaker} ${view.term.toLowerCase()}${ko.unknownTaker === 1 ? "" : "s"} with no recorded taker — not included` : null]
    .filter((n): n is string => !!n)
    .join(" · ");
  if (extra) fittedLine(ctx, extra, cxMid, 1468, w, { weight: 600, maxSize: 20, minSize: 15, color: "#fbbf24" });

  // Divider, then the goalkeeper's own recorded statistics.
  ctx.strokeStyle = "rgba(255,255,255,0.14)";
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(x, 1490);
  ctx.lineTo(x + w, 1490);
  ctx.stroke();
  fittedLine(ctx, "INDIVIDUAL PLAYER STATISTICS", x + 4, 1532, w, { weight: 800, maxSize: 28, minSize: 20, color: SECTION, align: "left" });

  const row = view.rows[0];
  if (!row) {
    panelAt(ctx, x, 1556, w, 150);
    fittedLine(ctx, "No goalkeeper recorded", cxMid, 1630, w - 80, { weight: 800, maxSize: 40, minSize: 24, color: TEXT });
    fittedLine(ctx, "No player numbered 1 has a recorded action or name.", cxMid, 1676, w - 80, { weight: 500, maxSize: 24, minSize: 16, color: MUTED });
  } else {
    const who = row.hasName ? `#${row.number ?? "—"} · ${row.nameText}` : `#${row.number ?? "—"} · Name not recorded`;
    fittedLine(ctx, who, x + 4, 1578, w, { weight: 800, maxSize: 40, minSize: 24, color: row.hasName ? TEXT : MUTED, align: "left" });
    const v = row.values;
    const tw = (w - 16) / 2;
    const th = 130;
    const tile = (i: number, title: string, a: { value: string; label: string; colour?: string }, b: { value: string; label: string; colour?: string }) => {
      const tx = x + (i % 2) * (tw + 16);
      const ty = 1596 + Math.floor(i / 2) * (th + 12);
      panelAt(ctx, tx, ty, tw, th);
      fittedLine(ctx, title, tx + 24, ty + 36, tw - 48, { weight: 800, maxSize: 24, minSize: 16, color: SECTION, align: "left" });
      [a, b].forEach((m, k) => {
        const mx = tx + 24 + k * ((tw - 48) / 2);
        const mw = (tw - 48) / 2 - 12;
        fittedLine(ctx, m.value, mx, ty + 88, mw, { weight: 800, maxSize: 52, minSize: 28, color: m.colour ?? TEXT, align: "left" });
        fittedLine(ctx, m.label, mx, ty + 118, mw, { weight: 600, maxSize: 22, minSize: 15, color: MUTED, align: "left" });
      });
    };
    tile(0, "Turnovers", { value: v.toWon, label: "Won", colour: TURNOVER_WON_COLOUR }, { value: v.toLost, label: "Lost", colour: TURNOVER_LOST_COLOUR });
    tile(1, "Frees", { value: v.freesWon, label: "Won" }, { value: v.freesCon, label: "Conceded" });
    tile(2, "Shooting", { value: v.shots, label: "Shots" }, { value: v.wides, label: "Wides" });
    tile(3, "Contribution", { value: row.score.main, label: `Score ${row.score.pts}` }, { value: v.actions, label: "Actions" });
  }

  const notes = [`${view.term} figures are team outcomes, not the goalkeeper's own.`, ...view.notes];
  noteBlock(ctx, notes.slice(0, 2), 1906);
}

// ─── Page ────────────────────────────────────────────────────────────────────

export function drawPlayerAnalysis(ctx: CanvasRenderingContext2D, view: PlayerAnalysisView, crest?: CrestArtwork | null): void {
  const team = resolveTeam(view.team);
  drawMapBackground(ctx, team, playerAnalysisHeight(view));
  drawHeader(ctx, { stageLabel: view.scopeLabel, period: view.period });
  drawTeamBanner(ctx, `${view.scopeLabel} · ${view.title}`, team, view.team, view.scoreline, view.metaLine, crest);
  if (view.group === "goalkeeper") drawGoalkeeper(ctx, view);
  else drawCards(ctx, view, team);
  drawMapFooter(ctx, "Player Analysis", footerTopFor(view));
}

export function renderPlayerAnalysisPng(view: PlayerAnalysisView, doc: Document = document, crest?: CrestArtwork | null): Promise<File> {
  return renderPng((ctx) => drawPlayerAnalysis(ctx, view, crest), view.filename, doc, playerAnalysisHeight(view));
}
