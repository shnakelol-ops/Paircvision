/**
 * scoreKeeperGraphic.ts
 *
 * The Score Keeper HT / FT share graphic: one template for both periods, drawn
 * with the existing Event Stats dashboard renderer's pieces (background,
 * header, score block with crests or monograms, team-attributed stat panels)
 * at the same 1080 × 1350 size. Only the panels and footer differ:
 *
 *  - shooting confirmed complete: Shooting accuracy · Total shots · Wides
 *  - otherwise (score-only):      Scores (goals · points · 2-pointers)
 *
 * No kickout, turnover, free or player section exists here, and shooting is
 * never drawn unless the user confirmed every shot was recorded.
 *
 * Club identity: a saved club crest where one exists; otherwise a rectangular
 * two-colour club flag (primary | secondary, 50/50 vertical split, no
 * letters). The flag is handed to the existing crest drawing as artwork, so
 * it gets the crest's size and position without changing the shared
 * Event Stats renderer.
 */

import type { CrestArtwork, MatchCrests } from "../pro-tagger/crest/crest-artwork";
import { isDrawableCrest } from "../pro-tagger/dashboard/crestDraw";
import {
  ACCENT,
  DASHBOARD_HEIGHT,
  DASHBOARD_WIDTH,
  FAINT,
  MARGIN,
  MUTED,
  drawBackground,
  drawHeader,
  drawScoreBlock,
  drawStatPanel,
  font,
  text,
} from "../pro-tagger/dashboard/htFtDashboardRenderer";
import {
  DASHBOARD_BG,
  DEFAULT_COLOURS,
  MIN_BG_CONTRAST,
  NO_VALUE,
  buildMetaLine,
  contrastRatio,
  fileSlug,
  normaliseHex,
  readableTextOn,
  teamMonogram,
  type DashboardPeriod,
  type DashboardStat,
  type DashboardTeamView,
  type HtFtDashboardView,
} from "../pro-tagger/dashboard/htFtDashboardView";
import { fmtGP } from "../pro-tagger/pro-tagger-score";
import { eventsForPeriod, marginText, scoreKeeperTeamStats, type ScoreKeeperTeamStats } from "./score-keeper-stats";
import type { ScoreKeeperMatch, ScoreKeeperTeam } from "./score-keeper-storage";

export type ScoreKeeperGraphic = {
  /** Score block, header and margin — the existing dashboard view shape. */
  view: HtFtDashboardView;
  /** Shooting panels are drawn only when true. */
  showShooting: boolean;
  home: ScoreKeeperTeamStats;
  away: ScoreKeeperTeamStats;
};

/**
 * Placeholder for the two Event Stats-only fields of the shared view type
 * (own kickouts, turnovers). The Score Keeper template never draws them.
 */
const NOT_SHOWN: DashboardStat = { value: NO_VALUE, detail: "", ratio: null };

function plural(n: number, one: string, many: string): string {
  return `${n} ${n === 1 ? one : many}`;
}

function shootingStat(s: ScoreKeeperTeamStats): DashboardStat {
  const { num, den, pct } = s.accuracy;
  if (den === 0) return { value: NO_VALUE, detail: "No shots", ratio: null };
  return { value: `${pct}%`, detail: `${num} of ${plural(den, "shot", "shots")} scored`, ratio: num / den };
}

function teamView(team: ScoreKeeperTeam, defaults: { primary: string; secondary: string }, stats: ScoreKeeperTeamStats): DashboardTeamView {
  const primary = normaliseHex(team.primaryColour, defaults.primary);
  const secondary = normaliseHex(team.secondaryColour, defaults.secondary);
  return {
    name: team.name,
    monogram: teamMonogram(team.name),
    primary,
    secondary,
    monogramText: readableTextOn(primary),
    needsOutline: contrastRatio(primary, DASHBOARD_BG) < MIN_BG_CONTRAST,
    score: { ...stats.score },
    scoreText: fmtGP(stats.score.goals, stats.score.points),
    totalText: `(${stats.score.total})`,
    shooting: shootingStat(stats),
    restarts: NOT_SHOWN,
    turnoversWon: NOT_SHOWN,
  };
}

/** Display name with the same fallback the live scoreboard uses. */
export function teamName(team: ScoreKeeperTeam, fallback: string): string {
  return team.name.trim() || fallback;
}

export function buildScoreKeeperGraphic(match: ScoreKeeperMatch, period: DashboardPeriod): ScoreKeeperGraphic {
  const scoped = eventsForPeriod(match.events, period);
  const home = scoreKeeperTeamStats(scoped, "FOR");
  const away = scoreKeeperTeamStats(scoped, "OPP");
  const homeName = teamName(match.home, "Home");
  const awayName = teamName(match.away, "Away");
  const view: HtFtDashboardView = {
    period,
    stageLabel: period === "HT" ? "HALF-TIME" : "FULL-TIME",
    marginText: marginText(homeName, awayName, home.score.total, away.score.total, period === "FT"),
    metaLine: buildMetaLine(match),
    restartTitle: "",
    restartOwnerNote: null,
    home: teamView({ ...match.home, name: homeName }, DEFAULT_COLOURS.home, home),
    away: teamView({ ...match.away, name: awayName }, DEFAULT_COLOURS.away, away),
  };
  return { view, showShooting: match.shootingComplete[period] === true, home, away };
}

function scoresDetail(s: ScoreKeeperTeamStats, twoPointersApply: boolean): string {
  const parts = [plural(s.goals, "goal", "goals"), plural(s.points, "point", "points")];
  if (twoPointersApply || s.twoPointers > 0) parts.push(plural(s.twoPointers, "2-pointer", "2-pointers"));
  return parts.join(" · ");
}

/** Club flag artwork size (3:2). Drawn into the crest box at about 152 × 101 px. */
export const FLAG_WIDTH = 300;
export const FLAG_HEIGHT = 200;

/** A rectangular two-colour club flag: primary on the left half, secondary on the right. */
export function clubFlagArtwork(primary: string, secondary: string, doc: Document = document): CrestArtwork | null {
  const canvas = doc.createElement("canvas");
  canvas.width = FLAG_WIDTH;
  canvas.height = FLAG_HEIGHT;
  const g = canvas.getContext("2d");
  if (!g) return null;
  g.fillStyle = primary;
  g.fillRect(0, 0, FLAG_WIDTH / 2, FLAG_HEIGHT);
  g.fillStyle = secondary;
  g.fillRect(FLAG_WIDTH / 2, 0, FLAG_WIDTH / 2, FLAG_HEIGHT);
  // Light edge so a dark flag still stands out on the dark graphic background.
  g.strokeStyle = "rgba(255,255,255,0.55)";
  g.lineWidth = 6;
  g.strokeRect(3, 3, FLAG_WIDTH - 6, FLAG_HEIGHT - 6);
  return { image: canvas, width: FLAG_WIDTH, height: FLAG_HEIGHT, needsBacking: false, key: `flag:${primary}:${secondary}` };
}

/** Each team's crest when it has one; otherwise its club flag. */
export function crestsWithFlagFallback(crests: MatchCrests | undefined, g: ScoreKeeperGraphic, doc: Document = document): MatchCrests {
  const pick = (crest: CrestArtwork | null | undefined, team: DashboardTeamView) =>
    isDrawableCrest(crest) ? crest : clubFlagArtwork(team.primary, team.secondary, doc);
  return { home: pick(crests?.home, g.view.home), away: pick(crests?.away, g.view.away) };
}

function drawFooter(ctx: CanvasRenderingContext2D): void {
  ctx.strokeStyle = "rgba(255,255,255,0.10)";
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(MARGIN, 1282);
  ctx.lineTo(DASHBOARD_WIDTH - MARGIN, 1282);
  ctx.stroke();
  ctx.font = font(700, 26);
  const w = ctx.measureText("Páirc").width;
  text(ctx, "Páirc", MARGIN + 16, 1324, { weight: 700, size: 26, color: MUTED });
  text(ctx, "Vision", MARGIN + 16 + w, 1324, { weight: 700, size: 26, color: ACCENT });
  text(ctx, "Score Keeper", DASHBOARD_WIDTH - MARGIN - 16, 1324, { weight: 500, size: 24, color: FAINT, align: "right" });
}

/** Draws the whole graphic onto a 1080 × 1350 context. Pure: no I/O, no awaits. */
export function drawScoreKeeperGraphic(
  ctx: CanvasRenderingContext2D,
  g: ScoreKeeperGraphic,
  twoPointersApply: boolean,
  crests?: MatchCrests,
): void {
  const { view } = g;
  drawBackground(ctx, view);
  drawHeader(ctx, view);
  drawScoreBlock(ctx, view, crests);
  let y = 712;
  if (g.showShooting) {
    y = drawStatPanel(ctx, view, y, "Shooting accuracy", (t) => t.shooting, null);
    const statsOf = (t: DashboardTeamView) => (t === view.home ? g.home : g.away);
    y = drawStatPanel(ctx, view, y, "Total shots", (t) => {
      const s = statsOf(t);
      return { value: String(s.shots), detail: `${s.scores} scored · ${s.shots - s.scores} missed`, ratio: null };
    }, null);
    drawStatPanel(ctx, view, y, "Wides", (t) => {
      const s = statsOf(t);
      const detail = s.missed === 0 ? "No other missed shots" : `plus ${plural(s.missed, "other missed shot", "other missed shots")}`;
      return { value: String(s.wides), detail, ratio: null };
    }, null);
  } else {
    const statsOf = (t: DashboardTeamView) => (t === view.home ? g.home : g.away);
    drawStatPanel(ctx, view, y, "Scores", (t) => {
      const s = statsOf(t);
      return { value: String(s.scores), detail: scoresDetail(s, twoPointersApply), ratio: null };
    }, null);
  }
  drawFooter(ctx);
}

/** "ballylanders-v-galbally-ht-score.png" — ASCII-only, fadas folded. */
export function scoreKeeperFilename(g: ScoreKeeperGraphic): string {
  const home = fileSlug(g.view.home.name) || "home";
  const away = fileSlug(g.view.away.name) || "away";
  return `${home}-v-${away}-${g.view.period.toLowerCase()}-score.png`;
}

/** Creates the canvas, draws the graphic and encodes it as a PNG File. */
export async function renderScoreKeeperPng(
  g: ScoreKeeperGraphic,
  twoPointersApply: boolean,
  crests?: MatchCrests,
  doc: Document = document,
): Promise<File> {
  const identity = crestsWithFlagFallback(crests, g, doc);
  const canvas = doc.createElement("canvas");
  canvas.width = DASHBOARD_WIDTH;
  canvas.height = DASHBOARD_HEIGHT;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Canvas is not available on this device.");
  drawScoreKeeperGraphic(ctx, g, twoPointersApply, identity);
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob((b) => resolve(b), "image/png"));
  canvas.width = 0;
  if (!blob || blob.size === 0) throw new Error("Couldn't create the graphic.");
  return new File([blob], scoreKeeperFilename(g), { type: "image/png" });
}
