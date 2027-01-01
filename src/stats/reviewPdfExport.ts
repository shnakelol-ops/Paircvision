/**
 * reviewPdfExport.ts
 *
 * Builds a PáircVision Visual Review PDF report (page count is dynamic).
 *
 * Key design decisions:
 * - Uses a standalone 2D canvas renderer (no PixiJS dependency, no preserveDrawingBuffer needed).
 * - Pitch markings are sourced directly from pitchConfig so the visual matches the app exactly.
 * - Uses a STRICT PDF-only event selector (selectPdfEvents) with NO live-review inference.
 *   An event belongs to exactly one of FOR or AGAINST based solely on its stored teamSide field.
 *   TURNOVER_LOST/KICKOUT_CONCEDED/FREE_CONCEDED do NOT leak onto both sides.
 * - Live review selectors are untouched by this module.
 */

import jsPDF from "jspdf";
import { pitchConfig } from "../core/pitch/pitch-config";
import type { PitchSport, PitchMarking } from "../core/pitch/pitch-config";
import type {
  MatchEventKind,
  MatchEventPeriod,
  MatchEventSegment,
} from "../core/stats/stats-event-model";
import type { ChainAnalysis, ChainRuleId, RestartOwnerValue } from "./chains/chain-types";
import { buildMatchReport, type MatchReport } from "./reporting/matchReport";
import { buildTeamSummaryBlock, viewShootingConversion } from "./reporting/teamStatsViews";
import {
  buildSnapshotDashboardModel,
  snapshotMarginLabel,
  type SnapshotDashboardModel,
  type SnapshotDashboardTeam,
} from "./reporting/snapshotDashboardModel";
import {
  countPctLabel,
  fractionPctLabel,
  pctLabel,
  shareBarFraction,
  shareBarFromCounts,
  viewRestartLossPunishment,
  viewRestartShare,
  viewRestartShareOpposition,
  viewRestartWinsToScore,
  viewShootingConversionPct,
  viewTurnoverLossPunishment,
  viewTurnoverShare,
  viewTurnoverWinsToScore,
  viewTurnoverWonToShotOnly,
  viewRestartShareHalf,
} from "./reporting/pdfReportViews";
import {
  fmtRestartOriginConcededFor,
  fmtRestartOriginScoredFor,
  fmtRestartOriginScoredOpp,
  fmtTurnoverOriginConcededFor,
  fmtTurnoverOriginScoredFor,
  viewOwnKickoutLossOriginConcededFor,
  viewTurnoverOriginConcededFor,
  viewTurnoverOriginScoredFor,
} from "./reporting/scoringBreakdownViews";
import {
  RESTART_ORIGIN_HEADING,
  isOwnRestartRetained,
  resolveRestartOwner,
  restartWinningSide,
  restartOriginExplanation,
} from "./restarts/restartMetrics";
import {
  cpCol,
  cpRow,
  rankChainPatterns,
  type ChainPressureKind,
} from "./chains/chain-patterns";
import { deriveReviewPrompts } from "./chains/review-prompts";
import {
  formatRunWindow,
  freeRulesMeasurable,
  measureHalfCoverage,
  turnoverRulesMeasurable,
  type HalfCoverage,
} from "./chains/evidence-gates";
import type { ReviewPrompt, ReviewPromptCategory } from "./chains/review-prompts";
import {
  getTeamRelativeZoneCounts,
  getTeamRelativeZoneDisplayBounds,
  getTeamRelativeZoneHotspots,
  resolveForAttackingDirection,
  toTeamRelativeZoneEvent,
} from "./zones/zone-orientation";
import type { AttackingDirection, ZoneLabelPerspective } from "./zones/zone-orientation";
import type { ZoneCount } from "./zones/zone-types";
import { ZONE_MAP_V1_NINE_GRID } from "./zones/zone-maps";
import { eventSource, isFreeScore, isFreeMiss } from "./eventSource";
import { ensurePdfFonts, pdfFont } from "./pdf-a4/fonts";
import { A4_H, A4_W } from "./pdf-a4/kit";
import { renderLegacyPageA4 } from "./pdf-a4/legacyFrame";
import { chapterPageA4, coverPageA4, howToReadPageA4, oppositionFactsPageA4, playerSectionPageCount, playerSectionPagesA4, scoringBreakdownPageA4 } from "./pdf-a4/pages";
import { buildTimelineRows, isTimelineEvent, timelinePageCount, timelinePagesA4 } from "./pdf-a4/eventTimeline";
import { TURNOVER_HOW_WON_ROWS, countTurnoverHowWon, type TurnoverHowWonKey } from "./reporting/turnoverHowWon";
import { buildHalfMapModel, notPlottedNote, type HalfMapBlock, type HalfMapModel } from "./pdf-a4/halfMaps";
import { chainPageCount, chainPagesA4, type ChainBlock, type ChainPageModel } from "./pdf-a4/chainPages";
import type { ScoreSource } from "./eventSource";
import { summariseDiscipline, type DisciplineModel } from "./discipline/disciplineInterpretation";
import {
  buildPlayerNumberAliasMap,
  resolvePlayerDisplayName,
  resolvePlayerIdentityKey,
} from "./player-display";
import type { MatchTargets } from "./matchTargets";
import { computeTargetResults, hasEnabledTargets } from "./matchTargets";
import { buildMatchTargetsCard } from "./matchTargetsCard";
import {
  fmtFractionCounts,
  restartAttributionFootnote,
  restartExplainerLine,
  restartMetricLabel,
} from "./restarts/restartMetrics";
import {
  buildDirectScoringBreakdown,
  countPlacedRestartOriginScores,
  fmtLedgerSide,
  fmtMarginLabel,
  fmtNet,
  fmtScoreLine,
  isPlacedMiss,
  isPlacedScore,
  restartOriginBridgeNote,
  type DirectScoringBreakdown,
} from "./ledger/scoreLedger";
import {
  buildInfluenceAnalysis,
  fmtPlayerScore,
  influenceEvidenceLine,
  type TeamInfluence,
} from "./players/influence";
import { resolvePlayerPossessionCredit } from "./players/player-possession-credit";
import { viewScoringPossessionOrigins } from "./reporting/scoringBreakdownViews";
import { formatScoringBreakdownOrDash, scoringBreakdownTotal, type ScoringBreakdown } from "./reporting/scoringBreakdownFormat";
import type { ProvenanceRow } from "./reporting/reportProvenance";
import { GAME_ORIGIN_EXPLANATION, PART_QUESTIONS } from "./reporting/fullReviewCopy";
import { isBlockedOrSavedAttempt, normalizeEventsForReporting } from "./reporting/eventTagClassification";
import { splitPercentages } from "./reporting/splitPercentages";
import { drawPdfScoreCrests, type PdfScoreCrests } from "./reporting/pdfScoreCrests";

// ─── Input type ──────────────────────────────────────────────────────────────

/** Minimal shape required from LoggedMatchEvent. All fields are guaranteed
 *  present on LoggedMatchEvent — just pass loggedEvents directly. */
export type PdfExportEvent = {
  id: string;
  kind: MatchEventKind;
  /** Normalised team side — guaranteed "FOR" | "OPP" on LoggedMatchEvent */
  teamSide: "FOR" | "OPP";
  /** Guaranteed on LoggedMatchEvent */
  period: MatchEventPeriod;
  /** Guaranteed on LoggedMatchEvent */
  segment: MatchEventSegment;
  /** Normalised pitch x (0–1) */
  nx: number;
  /** Normalised pitch y (0–1) */
  ny: number;
  x?: number | null;
  y?: number | null;
  /** Sub-type tags (CLEAN, BREAK, TACKLE, SHORT, BLOCK_SAVE, etc.) from LoggedMatchEvent */
  tags?: string[] | null;
  /**
   * Match clock position in seconds. Present on LoggedMatchEvent; flows through to
   * chain analysis for temporal sequencing. Optional — chain engine falls back to
   * segment-based ordering when absent.
   */
  matchClockSeconds?: number | null;
  /** Player tagging — optional, present when an event was tagged to a specific player */
  playerId?: string | null;
  playerName?: string | null;
  playerNumber?: number | null;
  squadId?: string | null;
  /** V1.2+: which team took this restart. "UNKNOWN" when the record does not
   *  establish it; absent on pre-V1.2 events (legacy fallback = teamSide). */
  restartOwner?: RestartOwnerValue | null;
};

/** Minimal squad-player shape needed by the PDF export to seed the player report. */
export type PdfSquadPlayer = {
  id: string;
  number: number;
  name: string;
};

export type ReviewPdfExportInput = {
  events: readonly PdfExportEvent[];
  homeTeamName: string;
  awayTeamName: string;
  venueName?: string;
  /** Defaults to "gaelic" */
  sport?: PitchSport;
  /**
   * When provided, every squad member gets a row in the Player Report even if
   * they had zero tagged events. Home squad maps to the FOR (home) section.
   */
  homeSquadPlayers?: readonly PdfSquadPlayer[];
  /** Away squad maps to the OPP (away) section. */
  awaySquadPlayers?: readonly PdfSquadPlayer[];
  /** Optional pre-match performance targets. When set, a targets card is appended to reports. */
  targets?: MatchTargets;
  /**
   * First-half attacking direction for the home (FOR) team.
   * Drives team-relative zone labels on every pitch page — must match the
   * direction used to draw the pitch arrows on Restart Battle.
   */
  homeAttackingDirection?: "LEFT" | "RIGHT";
  /**
   * Scheduled half length in minutes, as saved by the capture tool (Pro
   * Tagger / Rapid Capture). Read-only: it only lets the half-comparison
   * gate (chains/evidence-gates.ts) judge whether both halves were fully
   * logged. When absent, first-half vs second-half comparisons are suppressed.
   */
  halfDurationMinutes?: number;
  /**
   * Present only for a Ladies Football match (which otherwise reports with the football layout,
   * sport "gaelic"): its cards are read under LGFA Official Guide 2026 Rule 327 — a first Yellow
   * is a sin bin, a second Yellow a dismissal — with the match's discipline model
   * (stats/discipline/disciplineInterpretation.ts). Absent: the recorded cards are counted as
   * recorded, as for every other sport.
   */
  ladiesDiscipline?: { model?: DisciplineModel };
  /**
   * Club crests for the page-1 score header, already decoded by the caller
   * (selected by Saved Team id). Optional and presentation-only: when absent,
   * or when neither crest is usable, page 1 is drawn exactly as before.
   */
  scoreCrests?: PdfScoreCrests;
};

// ─── Snapshot export types ────────────────────────────────────────────────────

/**
 * Lightweight report mode.
 * - HALF_TIME_SNAPSHOT: first-half events only; 5 visual/spatial pages for a
 *   90-second sideline intervention. VISION FIRST — spatial before statistical.
 * - FULL_TIME_SNAPSHOT: full-match events; 8 pages for concise post-match debrief.
 */
export type SnapshotMode = "HALF_TIME_SNAPSHOT" | "FULL_TIME_SNAPSHOT";

export type SnapshotPdfExportInput = ReviewPdfExportInput & {
  /** Controls which events are included and which pages are rendered. */
  snapshotMode: SnapshotMode;
  /**
   * First-half attacking direction for the home team.
   * Drives the "← Attacking" / "Attacking →" arrows on the Restart Battle header.
   * Defaults to "RIGHT" when absent (no arrow shown if not provided by caller).
   */
  homeAttackingDirection?: "LEFT" | "RIGHT";
};

// ─── Constants ───────────────────────────────────────────────────────────────

const CANVAS_W = 1920;
const CANVAS_H = 1080;

// ─── Strict PDF category kind sets (no inference, no overlap) ────────────────

type PdfCategory = "ALL" | "SCORES" | "SHOTS" | "TURNOVERS" | "KICKOUTS" | "FREES";

/**
 * Kind sets for the PDF-only strict selector.
 * SHOTS is deliberately broader than the live SHOTS filter —
 * it includes all shot outcomes per the report spec.
 */
const PDF_KIND_SETS: Record<Exclude<PdfCategory, "ALL">, ReadonlySet<MatchEventKind>> = {
  SCORES: new Set<MatchEventKind>([
    "GOAL", "POINT", "TWO_POINTER", "FORTY_FIVE_TWO_POINT", "FREE_SCORED",
  ]),
  SHOTS: new Set<MatchEventKind>([
    "SHOT", "GOAL", "POINT", "WIDE", "TWO_POINTER", "FORTY_FIVE_TWO_POINT",
    "FREE_MISSED", "FREE_SCORED",
  ]),
  TURNOVERS: new Set<MatchEventKind>(["TURNOVER_WON", "TURNOVER_LOST"]),
  KICKOUTS:  new Set<MatchEventKind>(["KICKOUT_WON", "KICKOUT_CONCEDED"]),
  FREES:     new Set<MatchEventKind>([
    "FREE_WON",
    "FREE_CONCEDED",
    "FREE_SCORED",
    "FREE_MISSED",
    "GOAL",
    "POINT",
    "TWO_POINTER",
    "FORTY_FIVE_TWO_POINT",
    "WIDE",
  ]),
};

function isFreeRelatedPdfEvent(event: PdfExportEvent): boolean {
  return (
    event.kind === "FREE_WON" ||
    event.kind === "FREE_CONCEDED" ||
    isFreeScore(event) ||
    isFreeMiss(event)
  );
}

// ─── Sport-aware restart terminology ─────────────────────────────────────────
// isPuck(sport) → true for hurling and camogie; false for gaelic/football.
// Use these helpers in every user-facing label that mentions kickouts/puckouts.

function isPuck(sport: PitchSport): boolean {
  return sport === "hurling" || sport === "camogie";
}

/**
 * A scoring run's length: the number of scoring events (a goal, point or
 * two-pointer each counts once), never scoreboard points. "1 score", "4 scores".
 */
function fmtScoreCount(n: number): string {
  return `${n} score${n === 1 ? "" : "s"}`;
}

/** "65" (hurling) or "45" (football, camogie — Camogie Official Guide Rule 11.14): the placed restart from the end line. */
function fortyFiveLabel(sport: PitchSport): string {
  return sport === "hurling" ? "65" : "45";
}

/** "Kickout" or "Puckout" (title case) */
function koLabel(sport: PitchSport): string {
  return isPuck(sport) ? "Puckout" : "Kickout";
}

/** "kickout" or "puckout" (lower case) */
function koLabelLC(sport: PitchSport): string {
  return isPuck(sport) ? "puckout" : "kickout";
}

/** "Kickouts" or "Puckouts" (title case, plural) */
function koLabelPlural(sport: PitchSport): string {
  return isPuck(sport) ? "Puckouts" : "Kickouts";
}

/** "kickouts" or "puckouts" (lower case, plural) */
function koLabelPluralLC(sport: PitchSport): string {
  return isPuck(sport) ? "puckouts" : "kickouts";
}

/** "KICKOUT" or "PUCKOUT" (all caps) */
function koLabelUC(sport: PitchSport): string {
  return isPuck(sport) ? "PUCKOUT" : "KICKOUT";
}

/** "KICKOUTS" or "PUCKOUTS" (all caps, plural) */
function koLabelPluralUC(sport: PitchSport): string {
  return isPuck(sport) ? "PUCKOUTS" : "KICKOUTS";
}

/** "Kicked Dead" (football) or "Puckout Dead" (hurling, camogie): an own restart that went dead. */
export function restartDeadLabel(sport: PitchSport): string {
  return isPuck(sport) ? "Puckout Dead" : "Kicked Dead";
}

/** "Free Kick Analysis" (football) or "Free Analysis" (hurling, camogie, whose frees are struck). */
export function freeAnalysisTitle(sport: PitchSport): string {
  return isPuck(sport) ? "Free Analysis" : "Free Kick Analysis";
}

/**
 * Whether the sport has a sin-bin sanction — football (men's and ladies') yes; hurling and camogie no.
 * Mirrors sportHasSinBin in src/pro-tagger/pro-tagger-discipline.ts (kept in step by a test). Ladies
 * Football reports as "gaelic" and has the sanction (its first Yellow is the sin bin).
 */
export function sportHasSinBin(sport: PitchSport): boolean {
  return !isPuck(sport);
}

/**
 * Replaces "kickout(s)" with "puckout(s)" in a string when sport is hurling/camogie.
 * Preserves original case (lower / Title / UPPER).
 */
function xRestartStr(s: string, sport: PitchSport): string {
  if (!isPuck(sport)) return s;
  return s.replace(/kickouts?/gi, (m) => {
    const allUp  = m === m.toUpperCase() && m !== m.toLowerCase();
    const capFst = !allUp && m[0] === m[0].toUpperCase() && m[0] !== m[0].toLowerCase();
    const plural = m.toLowerCase().endsWith("s");
    const base   = allUp ? "PUCKOUT" : capFst ? "Puckout" : "puckout";
    return plural ? base + (allUp ? "S" : "s") : base;
  });
}

// ─── Tactical side helper ─────────────────────────────────────────────────────

/**
 * Three event kinds where the recording team is NOT the tactical beneficiary:
 *
 *   TURNOVER_LOST    — the ball went to the other team
 *   KICKOUT_CONCEDED — the other team won possession at the kickout
 *   FREE_CONCEDED    — a free was awarded to the other team
 *
 * For these kinds, the tactical beneficiary is the OPPOSITE of event.teamSide.
 * All other kinds benefit the recording team, so tacticalSide === event.teamSide.
 */
const TACTICAL_INVERT_KINDS: ReadonlySet<MatchEventKind> = new Set<MatchEventKind>([
  "TURNOVER_LOST",
  "KICKOUT_CONCEDED",
  "FREE_CONCEDED",
]);

/**
 * Returns the tactical beneficiary side of an event.
 *
 * Examples:
 *   TURNOVER_LOST  (FOR) → "OPP"  (opposition gained the ball)
 *   KICKOUT_CONCEDED (FOR) → "OPP" (opposition won our kickout)
 *   FREE_CONCEDED  (FOR) → "OPP"  (opposition won the free)
 *   TURNOVER_LOST  (OPP) → "FOR"  (we gained the ball from them)
 *   KICKOUT_CONCEDED (OPP) → "FOR" (we won their kickout)
 *   TURNOVER_WON   (FOR) → "FOR"  (we won possession — no inversion)
 *   KICKOUT_WON    (FOR) → "FOR"  (we retained kickout — no inversion)
 *   GOAL           (OPP) → "OPP"  (they scored — no inversion)
 */
function tacticalSide(event: PdfExportEvent): "FOR" | "OPP" {
  const raw = event.teamSide === "OPP" ? "OPP" : "FOR";
  return TACTICAL_INVERT_KINDS.has(event.kind) ? (raw === "FOR" ? "OPP" : "FOR") : raw;
}

// ─── Strict PDF event selector ────────────────────────────────────────────────

/**
 * PDF-only tactical event selector.
 *
 * Filtering rules:
 *   - Half     : strict period match ("1H" or "2H")
 *   - Kind     : only kinds in the category set pass (or all if category === "ALL")
 *   - Side     : filtered by TACTICAL BENEFICIARY, not raw event ownership.
 *
 * Tactical beneficiary logic (see tacticalSide()):
 *   TURNOVER_WON   (FOR) → FOR   TURNOVER_LOST  (FOR) → OPP (they got the ball)
 *   KICKOUT_WON    (FOR) → FOR   KICKOUT_CONCEDED (FOR) → OPP (they won possession)
 *   FREE_WON       (FOR) → FOR   FREE_CONCEDED  (FOR) → OPP (their free)
 *   Mirrors apply for OPP events.
 *
 * This is PDF-only. Live-review selectors are untouched.
 * Each event appears on exactly one side — zero overlap.
 */
function selectPdfEvents(
  events: readonly PdfExportEvent[],
  half: "H1" | "H2",
  teamSide: "FOR" | "OPP" | "ALL",
  category: PdfCategory,
): PdfExportEvent[] {
  const periodTarget: MatchEventPeriod = half === "H1" ? "1H" : "2H";
  const kindSet = category === "ALL" ? null : PDF_KIND_SETS[category];

  return events.filter((event) => {
    // Skip virtual instant-score markers
    if (event.id.includes("-instant-score-")) return false;
    // Strict half filter
    if (event.period !== periodTarget) return false;
    // Kind filter
    if (kindSet !== null && !kindSet.has(event.kind)) return false;
    if (category === "FREES" && !isFreeRelatedPdfEvent(event)) return false;
    // Tactical side filter — groups by who BENEFITED, not raw event ownership
    if (teamSide !== "ALL" && tacticalSide(event) !== teamSide) return false;
    return true;
  });
}

// ─── Event colours (matches PáircVision CSS palette) ─────────────────────────

const EVENT_COLORS: Record<MatchEventKind, string> = {
  GOAL:                 "#16a34a",  // Dark green circle
  POINT:                "#4ade80",  // Light green circle
  TWO_POINTER:          "#fbbf24",  // Gold circle
  FORTY_FIVE_TWO_POINT: "#fbbf24",  // Gold circle (same as 2pt)
  WIDE:                 "#ef4444",  // Red
  SHOT:                 "#94a3b8",  // Grey (saved/blocked = neutral)
  FREE_MISSED:          "#ef4444",  // Red (miss = wide)
  FREE_SCORED:          "#4ade80",  // Light green (score = point)
  TURNOVER_WON:         "#a78bfa",  // Purple
  TURNOVER_LOST:        "#f97316",  // Orange
  KICKOUT_WON:          "#22d3ee",  // Cyan
  KICKOUT_CONCEDED:     "#fb7185",  // Pink
  FREE_WON:             "#818cf8",  // Indigo
  FREE_CONCEDED:        "#f472b6",  // Pink
  // Rapid Capture-only kinds — no PDF/report page emits these today.
  POSSESSION_WON:       "#a78bfa",  // Purple (parallels Turnover Won)
  POSSESSION_LOST:      "#f97316",  // Orange (parallels Turnover Lost)
  // Event Stats (Pro Tagger)-only kinds, deliberately not wired into any
  // PDF_KIND_SETS/page — present only so this exhaustive map compiles.
  // Colours follow the same paired-hue convention as the kinds above.
  FORTY_FIVE_WON:       "#22d3ee",  // Cyan (parallels Kickout Won)
  FORTY_FIVE_CONCEDED:  "#fb7185",  // Pink (parallels Kickout Conceded)
  SIDELINE_WON:         "#67e8f9",  // Light cyan
  SIDELINE_CONCEDED:    "#fda4af",  // Light pink
  YELLOW_CARD:          "#facc15",  // Yellow
  SIN_BIN:              "#fb923c",  // Amber-orange
  RED_CARD:             "#dc2626",  // Red
};


// ─── Score helpers ────────────────────────────────────────────────────────────

type ScoreResult = { goals: number; points: number; total: number };

function scoreFromEvents(evts: readonly PdfExportEvent[]): ScoreResult {
  let goals = 0;
  let points = 0;
  for (const e of evts) {
    if (!PDF_KIND_SETS.SCORES.has(e.kind)) continue;
    if (e.kind === "GOAL") { goals++; continue; }
    if (e.kind === "TWO_POINTER" || e.kind === "FORTY_FIVE_TWO_POINT") { points += 2; continue; }
    points++;
  }
  return { goals, points, total: goals * 3 + points };
}

function fmtScore(s: ScoreResult): string {
  return `${s.goals}-${String(s.points).padStart(2, "0")} (${s.total})`;
}

function countKinds(evts: readonly PdfExportEvent[], ...kinds: MatchEventKind[]): number {
  const set = new Set<MatchEventKind>(kinds);
  return evts.filter((e) => set.has(e.kind)).length;
}

export type DisciplineCounts = {
  yellowCards: number;
  sinBins:     number;
  redCards:    number;
};

/**
 * Per-team Yellow/Sin Bin/Red counts for the Intelligence Summary's Team
 * Comparison card. No combined "discipline score". Ladies Football (when
 * `ladiesDiscipline` is passed) reads sin bins and dismissals under LGFA Rule 327;
 * `events` must then be the whole match's events, and `period` limits the count to
 * one half. Exported and pure so the counts are directly unit-testable without
 * rendering the canvas page they're drawn on.
 */
export function computeDisciplineCounts(
  events: readonly PdfExportEvent[],
  teamSide: "FOR" | "OPP",
  ladiesDiscipline?: { model?: DisciplineModel },
  period?: "1H" | "2H",
): DisciplineCounts {
  // One shared interpretation with the live screen. Without ladiesDiscipline it counts the
  // recorded cards exactly as before; with it, Ladies Football's Rule 327 reading.
  return summariseDiscipline(events, teamSide, ladiesDiscipline ? { sport: "ladies_football", model: ladiesDiscipline.model, period } : { period });
}

// ─── Team name display helper ────────────────────────────────────────────────

/**
 * Truncates a team name to maxChars for tight label contexts.
 * Never cuts mid-word — always appends "…" so the reader knows the name
 * continues, rather than seeing a plausible-but-wrong partial name.
 */
function truncTeam(name: string, maxChars: number): string {
  if (name.length <= maxChars) return name;
  const cut = name.lastIndexOf(" ", maxChars - 2);
  if (cut > 0) return name.slice(0, cut) + "…";
  return name.slice(0, maxChars - 1) + "…";
}

// ─── Canvas helpers ───────────────────────────────────────────────────────────

/**
 * True only while exportSnapshotPdf is building pages (it is fully synchronous),
 * so the HT/FT Snapshot visual polish never reaches Full Review or other PDFs.
 */
let snapshotVisualStyle = false;

function fillDarkBg(ctx: CanvasRenderingContext2D): void {
  ctx.fillStyle = snapshotVisualStyle ? "#0b1428" : "#0d1117";
  ctx.fillRect(0, 0, CANVAS_W, CANVAS_H);
  if (snapshotVisualStyle) {
    // Match Analysis page glow (htFtDashboardRenderer drawBackground / matchMapRenderer).
    const glow = ctx.createLinearGradient(0, 0, 0, CANVAS_H);
    glow.addColorStop(0, "rgba(34,197,94,0.10)");
    glow.addColorStop(0.45, "rgba(11,20,40,0)");
    glow.addColorStop(1, "rgba(59,130,246,0.08)");
    ctx.fillStyle = glow;
    ctx.fillRect(0, 0, CANVAS_W, CANVAS_H);
  }
}

function drawTopAccentBar(ctx: CanvasRenderingContext2D): void {
  const g = ctx.createLinearGradient(0, 0, CANVAS_W, 0);
  g.addColorStop(0, "#7dd3fc");
  g.addColorStop(1, "#a78bfa");
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, CANVAS_W, 6);
}

function drawPageHeader(
  ctx: CanvasRenderingContext2D,
  title: string,
  subtitle: string,
  pageNum: number,
  totalPages: number,
): void {
  ctx.save();
  ctx.textBaseline = "middle";

  ctx.fillStyle = "#f8fafc";
  ctx.font = "bold 33px sans-serif";
  ctx.textAlign = "left";
  ctx.fillText(title, 24, 38);

  ctx.fillStyle = "#94a3b8";
  ctx.font = "22px sans-serif";
  ctx.textAlign = "left";
  let subDisplay = subtitle;
  const subMaxW = CANVAS_W - 420;   // stays clear of the layer chips + wordmark
  if (ctx.measureText(subDisplay).width > subMaxW) {
    while (subDisplay.length > 0 && ctx.measureText(subDisplay + "…").width > subMaxW) {
      subDisplay = subDisplay.slice(0, -1);
    }
    subDisplay += "…";
  }
  ctx.fillText(subDisplay, 24, 62);

  ctx.fillStyle = "#475569";
  ctx.font = "italic 18px sans-serif";
  ctx.textAlign = "right";
  ctx.fillText("PáircVision", CANVAS_W - 24, 62);

  ctx.fillStyle = "#94a3b8";
  ctx.font = "19px sans-serif";
  ctx.textAlign = "right";
  ctx.fillText(`${pageNum} / ${totalPages}`, CANVAS_W - 24, 38);
  ctx.textAlign = "left";

  ctx.strokeStyle = "rgba(255,255,255,0.07)";
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(0, 74);
  ctx.lineTo(CANVAS_W, 74);
  ctx.stroke();
  ctx.restore();
}

function drawEventCountFooter(ctx: CanvasRenderingContext2D, count: number): void {
  ctx.save();
  ctx.fillStyle = "#94a3b8";
  ctx.font = "18px sans-serif";
  ctx.textBaseline = "middle";
  ctx.textAlign = "right";
  ctx.fillText(`${count} event${count !== 1 ? "s" : ""}`, CANVAS_W - 24, CANVAS_H - 20);
  ctx.restore();
}

function drawShotAttemptFooter(ctx: CanvasRenderingContext2D, count: number): void {
  ctx.save();
  ctx.fillStyle = "#94a3b8";
  ctx.font = "18px sans-serif";
  ctx.textBaseline = "middle";
  ctx.textAlign = "right";
  ctx.fillText(`${count} shot attempt${count !== 1 ? "s" : ""}`, CANVAS_W - 24, CANVAS_H - 20);
  ctx.restore();
}

// ─── Readable-type helpers (phone readability prototype: pages 1, 12, 27) ─────
//
// Text that does not fit is stepped down in font size — never squeezed with
// fillText's maxWidth argument, which narrows glyphs and hurts legibility.

/**
 * Sets ctx.font to the largest size from maxPx down to minPx at which `text`
 * fits within maxW, and returns that size. At minPx the text may still be
 * wider than maxW; callers that must never overflow wrap instead.
 */
function setFittedFont(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxW: number,
  maxPx: number,
  minPx: number,
  weight = "",
): number {
  const prefix = weight ? `${weight} ` : "";
  for (let px = maxPx; px > minPx; px--) {
    ctx.font = `${prefix}${px}px sans-serif`;
    if (ctx.measureText(text).width <= maxW) return px;
  }
  ctx.font = `${prefix}${minPx}px sans-serif`;
  return minPx;
}

/**
 * Draws `text` word-wrapped to maxW using the font already set on ctx.
 * Lines are drawn top-down from y (each line's middle) at lineH spacing.
 * Returns the number of lines drawn.
 */
function drawWrappedLines(
  ctx: CanvasRenderingContext2D,
  text: string,
  x: number,
  y: number,
  maxW: number,
  lineH: number,
): number {
  const lines = wrapText(ctx, text, maxW);
  lines.forEach((line, i) => ctx.fillText(line, x, y + i * lineH));
  return lines.length;
}

/**
 * Readable panel kit for the three-column chain pages (Restart Chain,
 * Turnover Chain, Scoring Momentum) — the type scale approved on Chain
 * Intelligence: rows 40px, labels 22px (fitted to 18px, then wrapped onto a
 * 56px row), values 24px bold (fitted to ≤60% of the row), sub-headers 18px,
 * panel titles 20px, footnotes 17px italic #94a3b8, wrapped not squeezed.
 */
type ReadablePanelKit = {
  rowH: number;
  title(x: number, y: number, label: string, accentColor: string): number;
  statRow(
    x: number, cy: number, w: number,
    label: string, value: string, valueColor: string, isAlt: boolean,
  ): number;
  subHeader(x: number, cy: number, w: number, label: string, accentColor: string): number;
  footnote(x: number, cy: number, w: number, text: string): number;
  emptyText(text: string, cx: number, cy: number): void;
};

type ReadablePanelScale = {
  rowH: number; wrapRowH: number; labelPx: number; labelMinPx: number;
  valuePx: number; subH: number; subPx: number;
};
/** Default readable scale (matches Chain Intelligence). */
const PANEL_SCALE_STANDARD: ReadablePanelScale = {
  rowH: 40, wrapRowH: 56, labelPx: 22, labelMinPx: 18, valuePx: 24, subH: 30, subPx: 20,
};

function makeReadablePanelKit(
  ctx: CanvasRenderingContext2D,
  colW: number,
  scale: ReadablePanelScale = PANEL_SCALE_STANDARD,
): ReadablePanelKit {
  const ROW_H = scale.rowH;
  const WRAP_ROW_H = scale.wrapRowH;
  const SUB_H = scale.subH;
  const TITLE_H = 40;
  const SECONDARY = "#94a3b8";
  const halfLine = Math.round((WRAP_ROW_H - 12) / 4);

  function rowLayout(w: number, label: string, value: string) {
    ctx.save();
    const valueMaxW = Math.round((w - 28) * 0.6);
    const valuePx = setFittedFont(ctx, value, valueMaxW, scale.valuePx, 16, "bold");
    const valueW = Math.min(ctx.measureText(value).width, valueMaxW);
    const labelMaxW = Math.max(80, w - 24 - valueW - 20);
    const labelPx = setFittedFont(ctx, label, labelMaxW, scale.labelPx, scale.labelMinPx);
    let lines = [label];
    if (ctx.measureText(label).width > labelMaxW) {
      const wrapped = wrapText(ctx, label, labelMaxW);
      lines = wrapped.length > 1 ? [wrapped[0], wrapped.slice(1).join(" ")] : wrapped;
    }
    // A second line that is still too long steps down further (never squeezed).
    const secondPx = lines.length > 1
      ? setFittedFont(ctx, lines[1], labelMaxW, labelPx, 14)
      : labelPx;
    ctx.restore();
    return { valuePx, labelPx, secondPx, lines, rowH: lines.length > 1 ? WRAP_ROW_H : ROW_H };
  }

  return {
    rowH: ROW_H,
    title(x, y, label, accentColor) {
      ctx.save();
      ctx.fillStyle = accentColor;
      ctx.textBaseline = "middle";
      ctx.textAlign = "left";
      setFittedFont(ctx, label.toUpperCase(), colW - 32, 22, 16, "bold");
      ctx.fillText(label.toUpperCase(), x + 16, y + (TITLE_H - 2) / 2);
      ctx.strokeStyle = "rgba(255,255,255,0.07)";
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(x + 4, y + TITLE_H - 2);
      ctx.lineTo(x + colW, y + TITLE_H - 2);
      ctx.stroke();
      ctx.restore();
      return y + TITLE_H;
    },
    statRow(x, cy, w, label, value, valueColor, isAlt) {
      const L = rowLayout(w, label, value);
      if (isAlt) {
        ctx.fillStyle = "rgba(255,255,255,0.025)";
        ctx.fillRect(x + 4, cy, w - 4, L.rowH);
      }
      const mid = cy + L.rowH / 2;
      ctx.fillStyle = SECONDARY;
      ctx.textBaseline = "middle";
      ctx.textAlign = "left";
      if (L.lines.length === 1) {
        ctx.font = `${L.labelPx}px sans-serif`;
        ctx.fillText(label, x + 14, mid);
      } else {
        ctx.font = `${L.labelPx}px sans-serif`;
        ctx.fillText(L.lines[0], x + 14, mid - halfLine);
        ctx.font = `${L.secondPx}px sans-serif`;
        ctx.fillText(L.lines[1], x + 14, mid + halfLine);
      }
      ctx.fillStyle = valueColor;
      ctx.font = `bold ${L.valuePx}px sans-serif`;
      ctx.textAlign = "right";
      ctx.fillText(value, x + w - 12, mid);
      return cy + L.rowH;
    },
    subHeader(x, cy, w, label, accentColor) {
      ctx.save();
      ctx.fillStyle = "rgba(255,255,255,0.04)";
      ctx.fillRect(x + 4, cy, w - 4, SUB_H);
      ctx.fillStyle = accentColor;
      ctx.textBaseline = "middle";
      ctx.textAlign = "left";
      setFittedFont(ctx, label, w - 32, scale.subPx, 15, "bold");
      ctx.fillText(label, x + 14, cy + SUB_H / 2);
      ctx.restore();
      return cy + SUB_H;
    },
    footnote(x, cy, w, text) {
      ctx.save();
      ctx.fillStyle = SECONDARY;
      ctx.font = "italic 17px sans-serif";
      ctx.textBaseline = "middle";
      ctx.textAlign = "left";
      const n = drawWrappedLines(ctx, text, x + 14, cy + 11, w - 28, 22);
      ctx.restore();
      return cy + n * 22;
    },
    emptyText(text, cx, cy) {
      ctx.save();
      ctx.fillStyle = SECONDARY;
      ctx.font = "22px sans-serif";
      ctx.textBaseline = "middle";
      ctx.textAlign = "center";
      ctx.fillText(text, cx, cy);
      ctx.restore();
    },
  };
}

// ─── Pitch rendering ──────────────────────────────────────────────────────────

type PitchArea = { x: number; y: number; w: number; h: number };
type InnerPitch = { x: number; y: number; w: number; h: number };

/** Snapshot only: red ✕ with brighter red, thin dark outline for contrast on the brighter pitch. */
const SNAPSHOT_RED_X = "#ff2d3d";
function drawSnapshotRedX(ctx: CanvasRenderingContext2D, cx: number, cy: number, arm: number, lineWidth: number): void {
  const strokeX = (): void => {
    ctx.beginPath(); ctx.moveTo(cx - arm, cy - arm); ctx.lineTo(cx + arm, cy + arm); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(cx + arm, cy - arm); ctx.lineTo(cx - arm, cy + arm); ctx.stroke();
  };
  ctx.save();
  ctx.lineCap = "round";
  ctx.strokeStyle = "#0b1428";
  ctx.lineWidth = lineWidth + 3;
  strokeX();
  ctx.strokeStyle = SNAPSHOT_RED_X;
  ctx.lineWidth = lineWidth;
  strokeX();
  ctx.restore();
}

/** Snapshot only: same geometry, brighter white lines (alpha lifted) and slightly crisper strokes. */
function sharpenMarking(mark: PitchMarking): PitchMarking {
  const lift = (c: string): string =>
    c.replace(/^rgba\(\s*255\s*,\s*255\s*,\s*255\s*,\s*([\d.]+)\s*\)$/, (_m, a) =>
      `rgba(255,255,255,${Math.min(1, parseFloat(a) + 0.45)})`);
  const m = { ...mark } as Record<string, unknown>;
  if (typeof m.stroke === "string") m.stroke = lift(m.stroke);
  if (typeof m.strokeWidth === "number") m.strokeWidth = m.strokeWidth * 1.2;
  if (m.kind !== "circle" && typeof m.opacity === "number") m.opacity = 1;
  return m as PitchMarking;
}

/**
 * Renders a single PitchMarking onto a 2D canvas using the same coordinate
 * data as the PixiJS renderer, so the markings are visually identical.
 */
function renderMarking(
  ctx: CanvasRenderingContext2D,
  mark: PitchMarking,
  toX: (wx: number) => number,
  toY: (wy: number) => number,
  toW: (ww: number) => number,
  toH: (wh: number) => number,
  scaleMin: number,
): void {
  ctx.save();
  ctx.setLineDash([]);
  ctx.globalAlpha = 1;
  ctx.lineCap = "butt";

  switch (mark.kind) {
    case "line": {
      ctx.strokeStyle = mark.stroke;
      ctx.lineWidth = Math.max(0.5, mark.strokeWidth * scaleMin);
      if (mark.strokeDasharray) {
        ctx.setLineDash(
          mark.strokeDasharray.split(/\s+/).map((v) => parseFloat(v) * scaleMin),
        );
      }
      ctx.beginPath();
      ctx.moveTo(toX(mark.x1), toY(mark.y1));
      ctx.lineTo(toX(mark.x2), toY(mark.y2));
      ctx.stroke();
      break;
    }
    case "rect": {
      if (mark.fill) {
        ctx.fillStyle = mark.fill;
        ctx.fillRect(toX(mark.x), toY(mark.y), toW(mark.w), toH(mark.h));
      }
      ctx.strokeStyle = mark.stroke;
      ctx.lineWidth = Math.max(0.5, mark.strokeWidth * scaleMin);
      ctx.strokeRect(toX(mark.x), toY(mark.y), toW(mark.w), toH(mark.h));
      break;
    }
    case "circle": {
      const r = Math.max(1, mark.r * scaleMin);
      ctx.beginPath();
      ctx.arc(toX(mark.cx), toY(mark.cy), r, 0, Math.PI * 2);
      if (mark.fill) {
        ctx.fillStyle = mark.fill;
        ctx.fill();
      }
      if (mark.stroke && (mark.strokeWidth ?? 0) > 0) {
        ctx.strokeStyle = mark.stroke;
        ctx.lineWidth = Math.max(0.5, (mark.strokeWidth ?? 0.5) * scaleMin);
        ctx.stroke();
      }
      break;
    }
    case "ellipse": {
      ctx.strokeStyle = mark.stroke;
      ctx.lineWidth = Math.max(0.5, mark.strokeWidth * scaleMin);
      ctx.beginPath();
      ctx.ellipse(
        toX(mark.cx), toY(mark.cy),
        Math.abs(toW(mark.rx)), Math.abs(toH(mark.ry)),
        0, 0, Math.PI * 2,
      );
      ctx.stroke();
      break;
    }
    case "ellipseArc": {
      ctx.strokeStyle = mark.stroke;
      ctx.lineWidth = Math.max(0.5, mark.strokeWidth * scaleMin);
      if (mark.strokeLinecap) ctx.lineCap = mark.strokeLinecap;
      if (mark.opacity != null) ctx.globalAlpha = mark.opacity;
      ctx.beginPath();
      ctx.ellipse(
        toX(mark.cx), toY(mark.cy),
        Math.abs(toW(mark.rx)), Math.abs(toH(mark.ry)),
        0,
        mark.startAngle,
        mark.endAngle,
        mark.anticlockwise ?? false,
      );
      ctx.stroke();
      break;
    }
    case "path": {
      // Transform SVG path coords from world space to canvas space.
      // The paths in pitchConfig use only M and A commands.
      const transformed = mark.d
        .replace(
          /M\s*([\d.eE+\-]+)\s+([\d.eE+\-]+)/g,
          (_m, x, y) => `M ${toX(parseFloat(x))} ${toY(parseFloat(y))}`,
        )
        .replace(
          /A\s*([\d.eE+\-]+)\s+([\d.eE+\-]+)\s+([\d.eE+\-]+)\s+([01])\s+([01])\s+([\d.eE+\-]+)\s+([\d.eE+\-]+)/g,
          (_m, rx, ry, rot, f1, f2, x, y) =>
            `A ${Math.abs(toW(parseFloat(rx)))} ${Math.abs(toH(parseFloat(ry)))} ${rot} ${f1} ${f2} ${toX(parseFloat(x))} ${toY(parseFloat(y))}`,
        );
      ctx.strokeStyle = mark.stroke;
      ctx.lineWidth = Math.max(0.5, mark.strokeWidth * scaleMin);
      if (mark.strokeLinecap) ctx.lineCap = mark.strokeLinecap;
      if (mark.opacity != null) ctx.globalAlpha = mark.opacity;
      if (mark.strokeDasharray) {
        ctx.setLineDash(
          mark.strokeDasharray.split(/\s+/).map((v) => parseFloat(v) * scaleMin),
        );
      }
      try {
        ctx.stroke(new Path2D(transformed));
      } catch {
        // Ignore path parse failures (shouldn't happen with pitchConfig data)
      }
      break;
    }
    // "text" markings are not present in pitchConfig — skip silently.
  }

  ctx.restore();
}

/**
 * Renders the full GAA/hurling pitch (turf + all markings) into `area`.
 * Returns the inner pitch bounds in canvas pixel coordinates, which are used
 * to map normalised event positions (nx, ny) to pixel positions.
 */
function renderPitch(
  ctx: CanvasRenderingContext2D,
  sport: PitchSport,
  area: PitchArea,
): InnerPitch {
  const config = pitchConfig[sport];
  // Viewbox from BOARD_PITCH_VIEWBOX: 160 × 100
  const VBW = 160;
  const VBH = 100;
  const sx = area.w / VBW;
  const sy = area.h / VBH;
  const scaleMin = Math.min(sx, sy);

  const toX = (wx: number): number => area.x + wx * sx;
  const toY = (wy: number): number => area.y + wy * sy;
  const toW = (ww: number): number => ww * sx;
  const toH = (wh: number): number => wh * sy;

  // Turf background gradient (matches PITCH_STYLE_TOKENS.turf); Snapshot PDFs use the brighter Match Analysis turf.
  const grad = ctx.createLinearGradient(area.x, area.y, area.x, area.y + area.h);
  if (snapshotVisualStyle) {
    grad.addColorStop(0, "#2f8f4e");
    grad.addColorStop(1, "#25773f");
  } else {
    grad.addColorStop(0, "#0d3b2a");
    grad.addColorStop(0.48, "#1c5238");
    grad.addColorStop(1, "#0a2f22");
  }
  ctx.fillStyle = grad;
  ctx.fillRect(area.x, area.y, area.w, area.h);

  // Vertical turf stripes (matches create-pitch-root.ts band pattern)
  const nStripes = 14;
  const sw = area.w / nStripes;
  for (let i = 0; i < nStripes; i++) {
    ctx.fillStyle = snapshotVisualStyle
      ? (i % 2 === 0 ? "rgba(255,255,255,0.07)" : "rgba(0,0,0,0.12)")
      : (i % 2 === 0 ? "rgba(255,255,255,0.026)" : "rgba(0,0,0,0.18)");
    ctx.fillRect(area.x + i * sw, area.y, sw, area.h);
  }

  // All pitch markings sourced directly from pitchConfig
  for (const mark of config.markings) {
    renderMarking(ctx, snapshotVisualStyle ? sharpenMarking(mark) : mark, toX, toY, toW, toH, scaleMin);
  }

  const inner = config.inner;
  return {
    x: toX(inner.x),
    y: toY(inner.y),
    w: toW(inner.w),
    h: toH(inner.h),
  };
}

/**
 * Draws coloured event markers onto the pitch.
 * Positions are mapped from normalised (nx, ny) → canvas pixels using the
 * inner pitch bounds returned by renderPitch().
 */
function renderEventMarkers(
  ctx: CanvasRenderingContext2D,
  events: readonly PdfExportEvent[],
  inner: InnerPitch,
): void {
  const r = Math.max(7, inner.w * 0.006);
  for (const event of events) {
    const ex = typeof event.x === "number" ? event.x : event.nx;
    const ey = typeof event.y === "number" ? event.y : event.ny;
    // Skip rendering if coordinates are invalid
    if (ex == null || ey == null || !isFinite(ex) || !isFinite(ey)) {
      continue;
    }
    drawEventMarkerDot(ctx, inner.x + ex * inner.w, inner.y + ey * inner.h, r, EVENT_COLORS[event.kind] ?? "#ffffff");
  }
}

/** One event marker: the same filled circle and thin dark outline on every map. */
function drawEventMarkerDot(ctx: CanvasRenderingContext2D, cx: number, cy: number, r: number, colour: string): void {
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.fillStyle = colour;
  ctx.fill();
  ctx.strokeStyle = "rgba(0,0,0,0.65)";
  ctx.lineWidth = 1.5;
  ctx.stroke();
}


// ─── Page builders ────────────────────────────────────────────────────────────


/**
 * Draws two mirrored full-breakdown team stat blocks.
 *
 * Five sections per block: SCORING / SHOT DETAIL / KICKOUTS / TURNOVERS / FREES.
 * All tracked sub-type tags are represented — nothing is omitted.
 *
 * Row counts: SCORING=7, SHOT DETAIL=4, KICKOUTS=11, TURNOVERS=8, FREES=6 → 36 data rows.
 * Geometry: two 408px sub-columns per team, rowH=36, secH=28 → block height 796px.
 * With default blockY=244: bottom y=1040 — clear of the footer text at y=1060.
 */
/** Match Summary rows per team (Scoring, Shot Detail, Kickouts/Puckouts, Turnovers,
 *  Frees). Extracted unchanged from drawSummaryStatsTable so the A4 Match Overview
 *  and the original page share one definition of what is shown. */
export type SummarySection = { label: string; accent: string; bg: string; rows: { label: string; value: string; vColor?: string }[] };
export function buildSummarySections(
  st: ReturnType<typeof buildTeamSummaryBlock<PdfExportEvent>>,
  sport: PitchSport = "gaelic",
): SummarySection[] {
  const showTwoPointers = !isPuck(sport);

  const netStr   = st.netTo >= 0 ? `+${st.netTo}` : String(st.netTo);
  const netColor = st.netTo > 0  ? "#4ade80" : st.netTo < 0 ? "#fb7185" : "#94a3b8";
  return [
    {
      label: "SCORING", accent: "#7dd3fc", bg: "rgba(125,211,252,0.08)",
      rows: [
        { label: "Goals",          value: String(st.goals) },
        { label: "Points",         value: String(st.points) },
        ...(showTwoPointers ? [{ label: "2-Pointers", value: String(st.twoPointers) }] : []),
        // Camogie's only two-point score is the direct sideline puck (Part 2
        // Rule 15.4) — always shown, at zero too (finding CF-2).
        ...(sport === "camogie" ? [{ label: "Sideline 2-pointers", value: String(st.twoPointers) }] : []),
        { label: "Total Score",    value: String(st.scoreTotal) },
        { label: "Shots",          value: String(st.shots) },
        { label: "Wides",          value: String(st.wides) },
        { label: "Conversion",     value: st.conv },
      ],
    },
    {
      label: "SHOT DETAIL", accent: "#fbbf24", bg: "rgba(251,191,36,0.06)",
      rows: [
        { label: "Short",          value: String(st.shotShort) },
        { label: "Post",           value: String(st.shotPost) },
        { label: fortyFiveLabel(sport), value: String(st.shot45) },
        { label: "Block / Save",   value: String(st.shotBlock) },
      ],
    },
    {
      label: koLabelPluralUC(sport), accent: "#22d3ee", bg: "rgba(34,211,238,0.06)",
      rows: [
        { label: "Restart Share Won",      value: String(st.restartShareWon) },
        { label: "Restart Share Conceded", value: String(st.restartShareConceded) },
        { label: "Restart Share", value: st.koPct },
        // Method rows count ALL restarts this team won / lost (the Restart
        // Share population), so they are named as such: the own-kickout
        // panels (Restart Analysis, Restart Chain) use "Clean Won" etc. for
        // own kickouts retained / conceded only.
        { label: "Restart Share — Clean Won",     value: String(st.koCleanWon) },
        { label: "Restart Share — Break Won",     value: String(st.koBreakWon) },
        { label: "Restart Share — Foul Won",      value: String(st.koFoulWon) },
        { label: "Dead Ball Won",  value: String(st.koDeadWon) },
        { label: "Restart Share — Clean Lost",    value: String(st.koCleanLost) },
        { label: "Restart Share — Break Lost",    value: String(st.koBreakLost) },
        { label: "Restart Share — Foul Conceded", value: String(st.koFoulCon) },
        { label: restartDeadLabel(sport), value: String(st.koKickedDead) },
      ],
    },
    {
      label: "TURNOVERS", accent: "#a78bfa", bg: "rgba(167,139,250,0.08)",
      rows: [
        { label: "T/O Won",        value: String(st.toWon) },
        { label: "T/O Lost",       value: String(st.toLost) },
        { label: "Net T/O",        value: netStr, vColor: netColor },
        { label: "Tackle / Press", value: String(st.toTacklePress) },
        { label: "Swarm / Int.",   value: String(st.toSwarmInt) },
        { label: "Unforced",       value: String(st.toUnforced) },
        { label: "Slack KP / HP",  value: String(st.toSlackKpHp) },
        { label: "OC / Stripped",  value: String(st.toOcStripped) },
      ],
    },
    {
      label: "FREES", accent: "#34d399", bg: "rgba(52,211,153,0.08)",
      rows: [
        { label: "Frees Won",      value: String(st.freesWon) },
        { label: "Frees Conceded", value: String(st.freesCon) },
        { label: "Placed Attempts", value: String(st.placedAttempts) },
        { label: "Placed Scores",   value: String(st.placedScores) },
        { label: "Placed Points",   value: String(st.placedPoints) },
        { label: "Placed Misses",   value: String(st.placedMisses) },
      ],
    },
  ];
}

function drawSummaryStatsTable(
  ctx: CanvasRenderingContext2D,
  report: MatchReport<PdfExportEvent>,
  homeTeam: string,
  awayTeam: string,
  blockY = 244,
  sport: PitchSport = "gaelic",
): void {
  type BlockStats = ReturnType<typeof buildTeamSummaryBlock<PdfExportEvent>>;

  const forStats = buildTeamSummaryBlock(report, "FOR");
  const oppStats = buildTeamSummaryBlock(report, "OPP");

  // ── Block geometry (phone readability layout) ────────────────────────────────
  // Rows: SCORING=7, SHOT DETAIL=4, KICKOUTS=11, TURNOVERS=8, FREES=6 → 36 data rows.
  // Each team block is split into two sub-columns so rows can be twice as tall:
  //   left  — SCORING · SHOT DETAIL · FREES   (shooting & placed balls, 17 rows)
  //   right — KICKOUTS · TURNOVERS            (possession, 19 rows)
  // Right column height = 2×secH(56) + 19×rowH(684) + 1×gap(8) = 748px.
  // BLOCK_H = hdrH(34)+hdrGap(6) + 748 + bottom pad(8) = 796 → bottom y=1040
  // with blockY=244 (footer text sits at y=1060, right-aligned past x=1848).
  // Values sit at the right edge of a 408px sub-column, so a label and its
  // value are ≤ ~390px apart (was ~820px).
  const blockW  = 848;
  const blockX1 = 72;
  const blockX2 = 1000;
  const rowH    = 36;
  const secH    = 28;
  const hdrH    = 34;
  const hdrGap  = 6;
  const gap     = 8;
  const subGap  = 16;
  const subW    = Math.floor((blockW - 10 - 6 - subGap) / 2); // 408
  const LABEL_PX = 22;
  const LABEL_MIN_PX = 17;
  const VALUE_PX = 24;
  // Hurling / camogie have no two-point score: buildSummarySections() leaves the
  // 2-Pointers row out there (the left sub-column is one row shorter; the block
  // is sized by the taller right sub-column either way).

  type SRow = { label: string; value: string; vColor?: string };
  type Section = { label: string; accent: string; bg: string; rows: SRow[] };

  function makeSections(st: BlockStats): Section[] {
    return buildSummarySections(st, sport);
  }

  function sectionsHeight(secs: readonly Section[]): number {
    const rows = secs.reduce((n, s) => n + s.rows.length, 0);
    return secs.length * secH + rows * rowH + Math.max(0, secs.length - 1) * gap;
  }

  function drawSubColumn(sx: number, top: number, secs: readonly Section[]): void {
    let cy = top;
    secs.forEach((sec, si) => {
      // Section header bar
      ctx.fillStyle = sec.bg;
      ctx.fillRect(sx, cy, subW, secH);
      ctx.fillStyle = sec.accent;
      ctx.fillRect(sx, cy, 3, secH);
      ctx.font = "bold 20px sans-serif";
      ctx.textBaseline = "middle";
      ctx.textAlign = "left";
      ctx.fillText(sec.label, sx + 12, cy + secH / 2);
      cy += secH;

      sec.rows.forEach(({ label, value, vColor }, ri) => {
        if (ri % 2 === 0) {
          ctx.fillStyle = "rgba(255,255,255,0.025)";
          ctx.fillRect(sx, cy, subW, rowH);
        }
        const midY = cy + rowH / 2;
        // Measure the value first so the label can be fitted to the space
        // left of it; draw label then value (reading order).
        ctx.font = `bold ${VALUE_PX}px sans-serif`;
        const valueW = ctx.measureText(value).width;
        ctx.fillStyle = "#94a3b8";
        ctx.textBaseline = "middle";
        ctx.textAlign = "left";
        setFittedFont(ctx, label, subW - 10 - valueW - 16, LABEL_PX, LABEL_MIN_PX);
        ctx.fillText(label, sx + 10, midY);
        ctx.fillStyle = vColor ?? "#f1f5f9";
        ctx.font = `bold ${VALUE_PX}px sans-serif`;
        ctx.textAlign = "right";
        ctx.fillText(value, sx + subW - 8, midY);
        cy += rowH;
      });

      if (si < secs.length - 1) cy += gap;
    });
  }

  function drawBlock(bx: number, teamName: string, st: BlockStats, accent: string): void {
    const sections = makeSections(st);
    // Shooting & placed balls on the left, possession on the right.
    const leftSecs  = [sections[0], sections[1], sections[4]];
    const rightSecs = [sections[2], sections[3]];
    const bodyH   = Math.max(sectionsHeight(leftSecs), sectionsHeight(rightSecs));
    const blockH  = hdrH + hdrGap + bodyH + 8;
    ctx.save();

    // Card background + left accent bar
    ctx.fillStyle = "rgba(255,255,255,0.022)";
    ctx.fillRect(bx, blockY, blockW, blockH);
    ctx.fillStyle = accent;
    ctx.fillRect(bx, blockY, 4, blockH);

    const cy = blockY;

    // Team-name header
    ctx.fillStyle = accent;
    ctx.font = "bold 24px sans-serif";
    ctx.textBaseline = "middle";
    ctx.textAlign = "left";
    ctx.fillText(teamName, bx + 16, cy + hdrH / 2);
    ctx.strokeStyle = "rgba(255,255,255,0.1)";
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(bx + 4, cy + hdrH);
    ctx.lineTo(bx + blockW, cy + hdrH);
    ctx.stroke();

    const bodyTop = cy + hdrH + hdrGap;
    const subX1 = bx + 10;
    const subX2 = subX1 + subW + subGap;
    drawSubColumn(subX1, bodyTop, leftSecs);
    drawSubColumn(subX2, bodyTop, rightSecs);

    // Hairline between the two sub-columns
    ctx.fillStyle = "rgba(255,255,255,0.06)";
    ctx.fillRect(subX2 - subGap / 2, bodyTop, 1, bodyH);

    ctx.restore();
  }

  drawBlock(blockX1, homeTeam, forStats, "#7dd3fc");
  drawBlock(blockX2, awayTeam, oppStats, "#fb7185");

  // "v" label centred in the gap between the two blocks
  ctx.save();
  ctx.fillStyle = "#94a3b8";
  ctx.font = "bold 24px sans-serif";
  ctx.textBaseline = "middle";
  ctx.textAlign = "center";
  ctx.fillText("v", 960, blockY + hdrH / 2);
  ctx.restore();
}

/** Builds the Match Summary canvas (page 1). */
export function makeSummaryPage(
  events: readonly PdfExportEvent[],
  report: MatchReport<PdfExportEvent>,
  homeTeam: string,
  awayTeam: string,
  venueName: string | undefined,
  totalPages: number,
  sport: PitchSport = "gaelic",
  scoreCrests?: PdfScoreCrests,
): HTMLCanvasElement {
  const canvas = document.createElement("canvas");
  canvas.width = CANVAS_W;
  canvas.height = CANVAS_H;
  const ctx = canvas.getContext("2d");
  if (!ctx) return canvas;

  fillDarkBg(ctx);
  drawTopAccentBar(ctx);

  const validEvts = events.filter((e) => !e.id.includes("-instant-score-"));
  const forEvts  = validEvts.filter((e) => e.teamSide === "FOR");
  const oppEvts  = validEvts.filter((e) => e.teamSide === "OPP");
  const forScore = scoreFromEvents(forEvts);
  const oppScore = scoreFromEvents(oppEvts);

  ctx.save();
  ctx.textBaseline = "middle";

  // ── Page header ───────────────────────────────────────────────────────────────
  ctx.fillStyle = "#f8fafc";
  ctx.font = "bold 33px sans-serif";
  ctx.textAlign = "left";
  ctx.fillText("Match Summary", 24, 38);

  const venueStr = venueName ? `  ·  ${venueName}` : "";
  ctx.fillStyle = "#64748b";
  ctx.font = "20px sans-serif";
  ctx.fillText(`PáircVision Report${venueStr}`, 24, 62);

  ctx.fillStyle = "#64748b";
  ctx.font = "19px sans-serif";
  ctx.textAlign = "right";
  ctx.fillText(`1 / ${totalPages}`, CANVAS_W - 24, 38);
  ctx.textAlign = "left";

  ctx.strokeStyle = "rgba(255,255,255,0.07)";
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(0, 74);
  ctx.lineTo(CANVAS_W, 74);
  ctx.stroke();

  // ── Scoreline zone: y=80–240 ──────────────────────────────────────────────────
  // Centres align with the FOR and OPP stat blocks below
  //   FOR block: x=72, w=848  → centre x=496
  //   OPP block: x=1000, w=848 → centre x=1424
  const forCX = 72 + 424;    // 496
  const oppCX = 1000 + 424;  // 1424

  // Team names — large, colour-coded to match their block accent
  ctx.font = "bold 44px sans-serif";
  ctx.textAlign = "center";
  ctx.fillStyle = "#7dd3fc";
  ctx.fillText(truncTeam(homeTeam, 22), forCX, 118);
  ctx.fillStyle = "#fb7185";
  ctx.fillText(truncTeam(awayTeam, 22), oppCX, 118);

  // Scores — large, boldly coloured
  ctx.font = "bold 64px sans-serif";
  ctx.fillStyle = "#4ade80";
  ctx.fillText(fmtScore(forScore), forCX, 198);
  ctx.fillStyle = "#fb7185";
  ctx.fillText(fmtScore(oppScore), oppCX, 198);

  // "v" centred between the two team columns
  ctx.font = "bold 38px sans-serif";
  ctx.fillStyle = "#64748b";
  ctx.fillText("v", Math.round(CANVAS_W / 2), 158);

  // Gradient accent divider that separates the scoreline from the stat blocks
  const dg = ctx.createLinearGradient(72, 0, CANVAS_W - 72, 0);
  dg.addColorStop(0,   "rgba(125,211,252,0.45)");
  dg.addColorStop(0.5, "rgba(255,255,255,0.08)");
  dg.addColorStop(1,   "rgba(251,113,133,0.45)");
  ctx.strokeStyle = dg;
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(72, 240);
  ctx.lineTo(CANVAS_W - 72, 240);
  ctx.stroke();

  ctx.restore();

  // Club crests beside the scoreline (optional; never throws; draws nothing without a usable crest).
  drawPdfScoreCrests(ctx, scoreCrests, {
    homeCX: forCX,
    awayCX: oppCX,
    home: [{ text: truncTeam(homeTeam, 22), font: "bold 44px sans-serif" }, { text: fmtScore(forScore), font: "bold 64px sans-serif" }],
    away: [{ text: truncTeam(awayTeam, 22), font: "bold 44px sans-serif" }, { text: fmtScore(oppScore), font: "bold 64px sans-serif" }],
  });

  // ── Two-block stats table (starts at y=244) ───────────────────────────────────
  drawSummaryStatsTable(ctx, report, homeTeam, awayTeam, 244, sport);

  // ── Footer ────────────────────────────────────────────────────────────────────
  ctx.save();
  ctx.fillStyle = "#64748b";
  ctx.font = "17px sans-serif";
  ctx.textBaseline = "middle";
  ctx.textAlign = "right";
  ctx.fillText(`${validEvts.length} total events`, CANVAS_W - 24, CANVAS_H - 20);
  ctx.restore();

  return canvas;
}

/** Builds the Game Segments Breakdown canvas (page 2). */
function makeSegmentsPage(
  events: readonly PdfExportEvent[],
  homeTeam: string,
  awayTeam: string,
  pageNum: number,
  totalPages: number,
  sport: PitchSport = "gaelic",
): HTMLCanvasElement {
  const canvas = document.createElement("canvas");
  canvas.width = CANVAS_W;
  canvas.height = CANVAS_H;
  const ctx2d = canvas.getContext("2d");
  if (!ctx2d) return canvas;
  const ctx: CanvasRenderingContext2D = ctx2d;

  fillDarkBg(ctx);
  drawTopAccentBar(ctx);

  ctx.save();
  ctx.textBaseline = "middle";
  ctx.textAlign = "left";

  // ── Page header ───────────────────────────────────────────────────────────────
  ctx.fillStyle = "#f8fafc";
  ctx.font = "bold 33px sans-serif";
  ctx.fillText("Game Segments Breakdown", 24, 38);
  ctx.fillStyle = "#94a3b8";
  ctx.font = "22px sans-serif";
  ctx.fillText(`${homeTeam} v ${awayTeam}`, 24, 62);
  ctx.fillStyle = "#94a3b8";
  ctx.font = "19px sans-serif";
  ctx.textAlign = "right";
  ctx.fillText(`${pageNum} / ${totalPages}`, CANVAS_W - 24, 38);
  ctx.textAlign = "left";

  ctx.strokeStyle = "rgba(255,255,255,0.07)";
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(0, 74);
  ctx.lineTo(CANVAS_W, 74);
  ctx.stroke();

  const validEvts = events.filter((e) => !e.id.includes("-instant-score-"));

  type SegDef = { seg: MatchEventSegment; label: string; period: MatchEventPeriod };

  // ── Table geometry ─────────────────────────────────────────────────────────────
  // Centered: tableLeft=280, tableW=1360, right edge=1640, right margin=280
  // Columns: seg(160) | FOR: Score(170)+Shots(110)+K/O(120)+NetTO(80)+Frees(120)=600
  //                   | OPP: same 600
  // Phone readability layout: table widened to 1800px (tableLeft=60),
  // columns ×1.3, rows 54→70px, values 18–20→26–30px.
  // Columns: seg(220) | FOR: Score(220)+Shots(145)+K/O(160)+NetTO(105)+Frees(160)=790
  const tL    = 60;    // tableLeft
  const segW  = 220;
  // column starts within each team block:
  const cScore = 0;   const wScore = 220;
  const cShots = 220; const wShots = 145;
  const cKO    = 365; const wKO    = 160;
  const cTO    = 525; const wTO    = 105;
  const cFree  = 630; const wFree  = 160;
  const teamW  = wScore + wShots + wKO + wTO + wFree; // 790
  const tableW = segW + teamW * 2;                     // 1800

  const titleH = 40;   // coloured section title bar
  const hdr1H  = 36;   // team-name banner row
  const hdr2H  = 32;   // stat-label sub-header row
  const dataH  = 70;   // per-segment data row
  const totH   = 70;   // total row
  // Per-half block height: titleH + hdr1H + hdr2H + 3×dataH + totH
  const blockH = titleH + hdr1H + hdr2H + 3 * dataH + totH; // 40+36+32+210+70 = 388
  const secGap = 40;
  const h1Top  = 84;
  const h2Top  = h1Top + blockH + secGap;  // 84+388+40 = 512 → bottom y=900

  type HalfSpec = {
    title: string; accent: string; accentBg: string;
    period: MatchEventPeriod; segs: SegDef[]; top: number;
  };
  const halves: HalfSpec[] = [
    {
      title: "FIRST HALF", accent: "#7dd3fc", accentBg: "rgba(125,211,252,0.1)",
      period: "1H", top: h1Top,
      segs: [
        { seg: 1, label: "Early (0–10)",  period: "1H" },
        { seg: 2, label: "Mid  (11–20)",  period: "1H" },
        { seg: 3, label: "Late (21–30+)", period: "1H" },
      ],
    },
    {
      title: "SECOND HALF", accent: "#a78bfa", accentBg: "rgba(167,139,250,0.1)",
      period: "2H", top: h2Top,
      segs: [
        { seg: 4, label: "Early (0–10)",  period: "2H" },
        { seg: 5, label: "Mid  (11–20)",  period: "2H" },
        { seg: 6, label: "Late (21–30+)", period: "2H" },
      ],
    },
  ];

  // Helper: build per-segment stats for one side — with tactical mirroring
  function segStats(evts: readonly PdfExportEvent[], period: MatchEventPeriod, seg: MatchEventSegment, side: "FOR" | "OPP") {
    const other = side === "FOR" ? "OPP" : "FOR";
    const own = evts.filter((ev) => ev.period === period && ev.segment === seg && ev.teamSide === side);
    const opp = evts.filter((ev) => ev.period === period && ev.segment === seg && ev.teamSide === other);
    const score  = scoreFromEvents(own);
    const shots  = countKinds(own, "SHOT", "GOAL", "POINT", "WIDE", "TWO_POINTER", "FORTY_FIVE_TWO_POINT", "FREE_MISSED", "FREE_SCORED");
    const wides  = countKinds(own, "WIDE");
    // Tactical mirroring: K/O Won = own retained + other conceded; K/O Lost = own conceded + other retained
    const koWon  = countKinds(own, "KICKOUT_WON")    + countKinds(opp, "KICKOUT_CONCEDED");
    const koCon  = countKinds(own, "KICKOUT_CONCEDED") + countKinds(opp, "KICKOUT_WON");
    const koTot  = koWon + koCon;
    const toWon  = countKinds(own, "TURNOVER_WON")  + countKinds(opp, "TURNOVER_LOST");
    const toLost = countKinds(own, "TURNOVER_LOST") + countKinds(opp, "TURNOVER_WON");
    const fWon   = countKinds(own, "FREE_WON")      + countKinds(opp, "FREE_CONCEDED");
    const fCon   = countKinds(own, "FREE_CONCEDED") + countKinds(opp, "FREE_WON");
    return { score, shots, wides, koWon, koCon, koTot, toWon, toLost, netTo: toWon - toLost, fWon, fCon };
  }

  halves.forEach(({ title, accent, accentBg, period, segs, top }) => {
    const forX = tL + segW;           // FOR columns start
    const oppX = tL + segW + teamW;   // OPP columns start

    // ── Section title bar ────────────────────────────────────────────────────────
    ctx.fillStyle = accentBg;
    ctx.fillRect(tL, top, tableW, titleH);
    ctx.fillStyle = accent;
    ctx.fillRect(tL, top, 4, titleH);
    ctx.font = "bold 24px sans-serif";
    ctx.textBaseline = "middle";
    ctx.textAlign = "left";
    ctx.fillText(title, tL + 18, top + titleH / 2);

    // ── Team-name banner ─────────────────────────────────────────────────────────
    const hdr1Y = top + titleH;
    ctx.fillStyle = "rgba(125,211,252,0.07)";
    ctx.fillRect(forX, hdr1Y, teamW, hdr1H);
    ctx.fillStyle = "rgba(251,113,133,0.07)";
    ctx.fillRect(oppX, hdr1Y, teamW, hdr1H);

    ctx.textBaseline = "middle";
    ctx.textAlign = "center";
    ctx.fillStyle = "#7dd3fc";
    setFittedFont(ctx, homeTeam, teamW - 24, 24, 16, "bold");
    ctx.fillText(homeTeam, forX + teamW / 2, hdr1Y + hdr1H / 2);
    ctx.fillStyle = "#fb7185";
    setFittedFont(ctx, awayTeam, teamW - 24, 24, 16, "bold");
    ctx.fillText(awayTeam, oppX + teamW / 2, hdr1Y + hdr1H / 2);

    // Segment column label
    ctx.fillStyle = "#94a3b8";
    ctx.font = "bold 18px sans-serif";
    ctx.textAlign = "left";
    ctx.fillText("SEGMENT", tL + 10, hdr1Y + hdr1H / 2);

    // ── Stat-label sub-header row ─────────────────────────────────────────────────
    const hdr2Y = hdr1Y + hdr1H;
    ctx.fillStyle = "rgba(255,255,255,0.04)";
    ctx.fillRect(tL, hdr2Y, tableW, hdr2H);
    ctx.fillStyle = accent;
    ctx.fillRect(tL, hdr2Y, 4, hdr2H);

    const subLabels = ["Score", "Shots/W", `${koLabel(sport)} W-L`, "Net T/O", "Frees W/C"];
    const subOffsets = [cScore + wScore / 2, cShots + wShots / 2, cKO + wKO / 2, cTO + wTO / 2, cFree + wFree / 2];

    ctx.fillStyle = "#94a3b8";
    ctx.font = "bold 18px sans-serif";
    ctx.textBaseline = "middle";
    ctx.textAlign = "center";
    [forX, oppX].forEach((teamStart) => {
      subLabels.forEach((lbl, i) => {
        ctx.fillText(lbl, teamStart + subOffsets[i], hdr2Y + hdr2H / 2);
      });
    });

    // ── Data rows ─────────────────────────────────────────────────────────────────
    let totFor = { score: { goals: 0, points: 0, total: 0 } as ScoreResult, shots: 0, wides: 0, koWon: 0, koCon: 0, koTot: 0, toWon: 0, toLost: 0, netTo: 0, fWon: 0, fCon: 0 };
    let totOpp = { ...totFor };

    segs.forEach(({ seg, label }, si) => {
      const fs = segStats(validEvts, period, seg, "FOR");
      const os = segStats(validEvts, period, seg, "OPP");

      // Accumulate totals
      totFor = { score: { goals: totFor.score.goals + fs.score.goals, points: totFor.score.points + fs.score.points, total: totFor.score.total + fs.score.total }, shots: totFor.shots + fs.shots, wides: totFor.wides + fs.wides, koWon: totFor.koWon + fs.koWon, koCon: totFor.koCon + fs.koCon, koTot: totFor.koTot + fs.koTot, toWon: totFor.toWon + fs.toWon, toLost: totFor.toLost + fs.toLost, netTo: totFor.netTo + fs.netTo, fWon: totFor.fWon + fs.fWon, fCon: totFor.fCon + fs.fCon };
      totOpp = { score: { goals: totOpp.score.goals + os.score.goals, points: totOpp.score.points + os.score.points, total: totOpp.score.total + os.score.total }, shots: totOpp.shots + os.shots, wides: totOpp.wides + os.wides, koWon: totOpp.koWon + os.koWon, koCon: totOpp.koCon + os.koCon, koTot: totOpp.koTot + os.koTot, toWon: totOpp.toWon + os.toWon, toLost: totOpp.toLost + os.toLost, netTo: totOpp.netTo + os.netTo, fWon: totOpp.fWon + os.fWon, fCon: totOpp.fCon + os.fCon };

      const rowY = hdr2Y + hdr2H + si * dataH;
      const midY = rowY + dataH / 2;

      // Row tint
      if (si % 2 === 0) {
        ctx.fillStyle = "rgba(255,255,255,0.022)";
        ctx.fillRect(tL, rowY, tableW, dataH);
      }
      // Row separator
      ctx.strokeStyle = "rgba(255,255,255,0.055)";
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(tL, rowY + dataH);
      ctx.lineTo(tL + tableW, rowY + dataH);
      ctx.stroke();

      // Segment label
      ctx.fillStyle = "#94a3b8";
      ctx.font = "24px sans-serif";
      ctx.textBaseline = "middle";
      ctx.textAlign = "left";
      ctx.fillText(label, tL + 10, midY);

      // Helper: draw one team's values at teamStart offset
      function drawTeamCells(teamStart: number, st: typeof fs, isFor: boolean): void {
        ctx.textAlign = "center";
        const netCol = st.netTo >= 0 ? "#4ade80" : "#fb7185";
        const koStr  = `${st.koWon}-${st.koCon}`;
        const fStr   = `${st.fWon} / ${st.fCon}`;
        const shoStr = `${st.shots} / ${st.wides}`;
        const netStr = st.netTo >= 0 ? `+${st.netTo}` : String(st.netTo);

        ctx.fillStyle = isFor ? "#4ade80" : "#fb7185";
        ctx.font = "bold 28px sans-serif";
        ctx.fillText(fmtScore(st.score), teamStart + cScore + wScore / 2, midY);

        ctx.fillStyle = "#e2e8f0";
        ctx.font = "26px sans-serif";
        ctx.fillText(shoStr, teamStart + cShots + wShots / 2, midY);
        ctx.fillText(koStr,  teamStart + cKO    + wKO    / 2, midY);
        ctx.fillStyle = netCol;
        ctx.font = "bold 28px sans-serif";
        ctx.fillText(netStr, teamStart + cTO    + wTO    / 2, midY);
        ctx.fillStyle = "#e2e8f0";
        ctx.font = "26px sans-serif";
        ctx.fillText(fStr,   teamStart + cFree  + wFree  / 2, midY);
      }

      drawTeamCells(forX, fs, true);
      drawTeamCells(oppX, os, false);
    });

    // ── TOTAL row ─────────────────────────────────────────────────────────────────
    const totalY = hdr2Y + hdr2H + segs.length * dataH;
    const totMidY = totalY + totH / 2;

    ctx.strokeStyle = accent;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(tL, totalY);
    ctx.lineTo(tL + tableW, totalY);
    ctx.stroke();

    ctx.fillStyle = accentBg;
    ctx.fillRect(tL, totalY, tableW, totH);
    ctx.fillStyle = accent;
    ctx.fillRect(tL, totalY, 4, totH);

    ctx.fillStyle = accent;
    ctx.font = "bold 24px sans-serif";
    ctx.textBaseline = "middle";
    ctx.textAlign = "left";
    ctx.fillText("TOTAL", tL + 10, totMidY);

    function drawTotalCells(teamStart: number, tot: typeof totFor, isFor: boolean): void {
      ctx.textAlign = "center";
      const netCol = tot.netTo >= 0 ? "#4ade80" : "#fb7185";
      const netStr = tot.netTo >= 0 ? `+${tot.netTo}` : String(tot.netTo);

      ctx.fillStyle = isFor ? "#4ade80" : "#fb7185";
      ctx.font = "bold 30px sans-serif";
      ctx.fillText(fmtScore(tot.score), teamStart + cScore + wScore / 2, totMidY);

      ctx.fillStyle = "#e2e8f0";
      ctx.font = "bold 28px sans-serif";
      ctx.fillText(`${tot.shots} / ${tot.wides}`, teamStart + cShots + wShots / 2, totMidY);
      ctx.fillText(`${tot.koWon}-${tot.koCon}`,   teamStart + cKO    + wKO    / 2, totMidY);
      ctx.fillStyle = netCol;
      ctx.font = "bold 30px sans-serif";
      ctx.fillText(netStr, teamStart + cTO + wTO / 2, totMidY);
      ctx.fillStyle = "#e2e8f0";
      ctx.font = "bold 28px sans-serif";
      ctx.fillText(`${tot.fWon} / ${tot.fCon}`, teamStart + cFree + wFree / 2, totMidY);
    }

    drawTotalCells(forX, totFor, true);
    drawTotalCells(oppX, totOpp, false);

    // ── Column dividers ────────────────────────────────────────────────────────────
    const divTop  = hdr2Y;
    const divBot  = totalY + totH;
    ctx.strokeStyle = "rgba(255,255,255,0.08)";
    ctx.lineWidth = 1;
    // Major divider: seg / FOR, FOR / OPP
    [tL + segW, tL + segW + teamW].forEach((x) => {
      ctx.beginPath(); ctx.moveTo(x, divTop); ctx.lineTo(x, divBot); ctx.stroke();
    });
    // Minor stat dividers within each team block
    [cShots, cKO, cTO, cFree].forEach((offset) => {
      [forX + offset, oppX + offset].forEach((x) => {
        ctx.strokeStyle = "rgba(255,255,255,0.04)";
        ctx.beginPath(); ctx.moveTo(x, divTop); ctx.lineTo(x, divBot); ctx.stroke();
      });
    });
  });

  ctx.restore();
  return canvas;
}

// ─── Segment detail page ─────────────────────────────────────────────────────


// ─── Player Breakdown pages ───────────────────────────────────────────────────

/**
 * Shared player stats type used by collectPlayerStats, calcPlayerPageCount,
 * and makePlayerPages.
 */
export type PlayerStatsFull = {
  id: string;
  number: number | null;
  name: string | null;
  teamSide: "FOR" | "OPP";
  actions: number;
  goals: number; scorePoints: number; scoreTotal: number;
  shots: number; wides: number;
  toWon: number; toLost: number;
  koWon: number; koCon: number;
  freesWon: number; freesCon: number;
};

/** Collects and sorts all player-tagged stats from events.
 *  Exported for regression testing of player identity resolution (a player
 *  tagged sometimes by playerId, sometimes by number-only, must collapse to
 *  one row) — not intended as a general public API of this module. */
export function collectPlayerStats(
  events: readonly PdfExportEvent[],
  homeSquad?: readonly PdfSquadPlayer[],
  awaySquad?: readonly PdfSquadPlayer[],
): PlayerStatsFull[] {
  const playerMap = new Map<string, PlayerStatsFull>();

  // Pre-seed from squad so zero-event players still appear.
  // Each player is stored under their UUID key AND a team-scoped number key so
  // that events tagged by number-only (no playerId) accumulate into the same row.
  function seedSquad(squad: readonly PdfSquadPlayer[], teamSide: "FOR" | "OPP"): void {
    for (const p of squad) {
      if (playerMap.has(p.id)) continue;
      const entry: PlayerStatsFull = {
        id:       p.id,
        number:   p.number,
        name:     p.name.trim() || null,
        teamSide,
        actions: 0,
        goals: 0, scorePoints: 0, scoreTotal: 0,
        shots: 0, wides: 0,
        toWon: 0, toLost: 0,
        koWon: 0, koCon: 0,
        freesWon: 0, freesCon: 0,
      };
      playerMap.set(p.id, entry);
      // Alias: events tagged by number only resolve to this same entry
      playerMap.set(`__num_${teamSide}_${p.number}`, entry);
    }
  }

  if (homeSquad) seedSquad(homeSquad, "FOR");
  if (awaySquad) seedSquad(awaySquad, "OPP");

  const validEvts = events.filter((e) => !e.id.includes("-instant-score-"));

  // Identity merge: a player tagged by playerId on some events and by
  // number-only on others must land on the same row — see resolvePlayerIdentityKey.
  const numberAliasMap = buildPlayerNumberAliasMap(validEvts);

  for (const e of validEvts) {
    if (e.playerId == null && e.playerNumber == null) continue;
    const identityKey = resolvePlayerIdentityKey(e, numberAliasMap);
    const rawNumKey = `__num_${e.teamSide}_${e.playerNumber ?? "?"}`;
    // Prefer whichever key the map already knows (squad pre-seed or an
    // earlier event for this player), falling back to the resolved identity.
    const key =
      identityKey && playerMap.has(identityKey) ? identityKey
      : playerMap.has(rawNumKey)                ? rawNumKey
      : identityKey ?? rawNumKey;
    if (!playerMap.has(key)) {
      playerMap.set(key, {
        id:         e.playerId ?? key,
        number:     typeof e.playerNumber === "number" ? e.playerNumber : null,
        name:       typeof e.playerName === "string" && e.playerName.trim() ? e.playerName.trim() : null,
        teamSide:   e.teamSide,
        actions: 0,
        goals: 0, scorePoints: 0, scoreTotal: 0,
        shots: 0, wides: 0,
        toWon: 0, toLost: 0,
        koWon: 0, koCon: 0,
        freesWon: 0, freesCon: 0,
      });
    }
    const ps = playerMap.get(key)!;
    // Backfill whichever identity field this entry is missing — covers both
    // a squad-seeded row with a blank name and an event-created row whose
    // first-seen tag didn't carry every field.
    if (ps.name == null && typeof e.playerName === "string" && e.playerName.trim()) {
      ps.name = e.playerName.trim();
    }
    if (ps.number == null && typeof e.playerNumber === "number") {
      ps.number = e.playerNumber;
    }
    ps.actions++;
    if (e.kind === "GOAL")                                                    { ps.goals++;         ps.scoreTotal += 3; }
    else if (e.kind === "TWO_POINTER" || e.kind === "FORTY_FIVE_TWO_POINT")  { ps.scorePoints += 2; ps.scoreTotal += 2; }
    else if (e.kind === "POINT")                                               { ps.scorePoints += 1; ps.scoreTotal += 1; }
    if (PDF_KIND_SETS.SHOTS.has(e.kind)) ps.shots++;
    if (e.kind === "WIDE")               ps.wides++;
    // Turnover/kickout teamSide is possession ownership, not the player's
    // team — credit relative to the row's team (squad membership).
    const credit = resolvePlayerPossessionCredit(e.kind, e.teamSide, ps.teamSide);
    if (credit === "TURNOVER_WON")       ps.toWon++;
    if (credit === "TURNOVER_LOST")      ps.toLost++;
    if (credit === "KICKOUT_WON")        ps.koWon++;
    if (credit === "KICKOUT_LOST")       ps.koCon++;
    if (e.kind === "FREE_WON")           ps.freesWon++;
    if (e.kind === "FREE_CONCEDED")      ps.freesCon++;
  }

  // Deduplicate: each PlayerStatsFull object may be stored under two keys (UUID + number alias)
  const seen = new Set<PlayerStatsFull>();
  for (const ps of playerMap.values()) seen.add(ps);

  // Trim all-blank rows: only players with ≥1 logged event or a name appear.
  // Unnamed, event-less squad slots (e.g. auto-seeded #17–#30) are dropped —
  // this shortens the pack without hiding anyone who featured.
  return Array.from(seen).filter((ps) => ps.actions > 0 || ps.name != null).sort((a, b) => {
    if (a.teamSide !== b.teamSide) return a.teamSide === "FOR" ? -1 : 1;
    if (a.number != null && b.number != null) return a.number - b.number;
    if (a.number != null) return -1;
    if (b.number != null) return 1;
    return (a.name ?? "").localeCompare(b.name ?? "");
  });
}

// ─── Frees Conceded by Player ranking ────────────────────────────────────────

export type FreesConcededSplit = { h1: number; h2: number; total: number };

export type FreesConcededPlayerRow = FreesConcededSplit & {
  id: string;
  number: number | null;
  name: string | null;
};

export type FreesConcededRanking = {
  teamSide: "FOR" | "OPP";
  /** Up to `limit` players, most frees conceded first. */
  top: FreesConcededPlayerRow[];
  /** Every other player of this team with at least one free conceded. */
  otherPlayers: FreesConcededSplit;
  /** Team frees conceded with no player attached — "No player" tags, and
   *  the other team's FREE_WON (whose fouler is never recorded). */
  unattributed: FreesConcededSplit;
  /** Equals Free Kick Analysis' possession frees won by the other team. */
  teamTotal: FreesConcededSplit;
};

/**
 * Frees conceded per player for one team, split by half and ranked by
 * full-match total, then second-half count, then jersey number. Player
 * counts come from collectPlayerStats (the Player Breakdown aggregation),
 * run on the whole match and on each half; the team total uses Free Kick
 * Analysis' own formula. top + otherPlayers + unattributed = teamTotal in
 * every column.
 */
export function rankFreesConcededByPlayer(
  events: readonly PdfExportEvent[],
  teamSide: "FOR" | "OPP",
  homeSquad?: readonly PdfSquadPlayer[],
  awaySquad?: readonly PdfSquadPlayer[],
  limit = 5,
): FreesConcededRanking {
  const otherSide = teamSide === "FOR" ? "OPP" : "FOR";
  const valid = events.filter((e) => !e.id.includes("-instant-score-"));
  const halfEvents = {
    h1: valid.filter((e) => e.period === "1H"),
    h2: valid.filter((e) => e.period === "2H"),
    total: valid,
  };

  // Same formula as Free Kick Analysis: frees conceded by this team = its
  // FREE_CONCEDED + the other team's FREE_WON.
  const teamTotalOf = (evts: readonly PdfExportEvent[]) =>
    countKinds(evts.filter((e) => e.teamSide === teamSide), "FREE_CONCEDED")
    + countKinds(evts.filter((e) => e.teamSide === otherSide), "FREE_WON");

  const fullRows = collectPlayerStats(halfEvents.total, homeSquad, awaySquad)
    .filter((p) => p.teamSide === teamSide && p.freesCon > 0);
  const rows: FreesConcededPlayerRow[] = fullRows.map((p) => ({
    id: p.id, number: p.number, name: p.name, h1: 0, h2: 0, total: p.freesCon,
  }));

  // Half counts from the same aggregation on each half's events. A half
  // row is matched to its full-match row by id, falling back to jersey
  // number (a number-only tag can resolve to a different key when a half
  // holds fewer of that player's events).
  for (const half of ["h1", "h2"] as const) {
    for (const p of collectPlayerStats(halfEvents[half], homeSquad, awaySquad)) {
      if (p.teamSide !== teamSide || p.freesCon === 0) continue;
      const row = rows.find((r) => r.id === p.id)
        ?? rows.find((r) => r.number != null && r.number === p.number);
      if (row) row[half] += p.freesCon;
    }
  }

  rows.sort((a, b) =>
    b.total - a.total
    || b.h2 - a.h2
    || (a.number ?? Number.MAX_SAFE_INTEGER) - (b.number ?? Number.MAX_SAFE_INTEGER)
    || (a.name ?? "").localeCompare(b.name ?? ""),
  );

  const sum = (list: readonly FreesConcededPlayerRow[], key: keyof FreesConcededSplit) =>
    list.reduce((n, r) => n + r[key], 0);
  const top = rows.slice(0, limit);
  const rest = rows.slice(limit);
  const teamTotal: FreesConcededSplit = {
    h1: teamTotalOf(halfEvents.h1),
    h2: teamTotalOf(halfEvents.h2),
    total: teamTotalOf(halfEvents.total),
  };
  const otherPlayers: FreesConcededSplit = { h1: sum(rest, "h1"), h2: sum(rest, "h2"), total: sum(rest, "total") };
  const unattributed: FreesConcededSplit = {
    h1: teamTotal.h1 - sum(rows, "h1"),
    h2: teamTotal.h2 - sum(rows, "h2"),
    total: teamTotal.total - sum(rows, "total"),
  };
  return { teamSide, top, otherPlayers, unattributed, teamTotal };
}

/**
 * Pre-computes how many player breakdown pages will be needed.
 * Mirrors the exact page-break logic in makePlayerPages — must stay in sync.
 */
/** Pre-Phase-3 (16:9) layout — no longer used by the Full Review; kept for comparison until owner sign-off. */
export function calcPlayerPageCount(
  events: readonly PdfExportEvent[],
  homeSquad?: readonly PdfSquadPlayer[],
  awaySquad?: readonly PdfSquadPlayer[],
): number {
  const players = collectPlayerStats(events, homeSquad, awaySquad);
  if (players.length === 0) return 1; // "no data" page

  const HDR_H = 54;   // table column header
  // Standing "identified receivers only" note (always on) + the conditional
  // "selected player" attribution note — must match startNewCanvas() exactly,
  // or the page-count pre-calculation drifts from what's actually rendered.
  const NOTE_H = 22 + (hasIncompletePlayerAttribution(events) ? 22 : 0);
  const SEC_H = 36;   // team section banner
  const ROW_H = 58;   // player data row
  const BREAK_LIMIT = CANVAS_H - 28; // 1052

  let pages = 1;
  let ry = 82 + NOTE_H + HDR_H; // start below page header + optional note + table header
  let currentSide: "FOR" | "OPP" | null = null;

  for (const p of players) {
    // Section banner for new team?
    if (p.teamSide !== currentSide) {
      currentSide = p.teamSide;
      if (ry + SEC_H > BREAK_LIMIT) {
        pages++;
        ry = 82 + NOTE_H + HDR_H;
      }
      ry += SEC_H;
    }
    // Player row
    if (ry + ROW_H > BREAK_LIMIT) {
      pages++;
      // On continuation pages we always redraw the section banner for context
      ry = 82 + NOTE_H + HDR_H + SEC_H;
    }
    ry += ROW_H;
  }

  return pages;
}

function hasIncompletePlayerAttribution(events: readonly PdfExportEvent[]): boolean {
  const validEvts = events.filter((e) => !e.id.includes("-instant-score-"));
  if (validEvts.length === 0) return false;
  return validEvts.some((e) => e.playerId == null && e.playerNumber == null);
}

/**
 * Builds the Player Breakdown canvas(es).
 * Returns an array — one canvas per page. No players are ever silently dropped.
 * Grouped by team (FOR first, then OPP), sorted by playerNumber within group.
 */
/** Pre-Phase-3 (16:9) layout — no longer used by the Full Review; kept for comparison until owner sign-off. */
export function makePlayerPages(
  events: readonly PdfExportEvent[],
  homeTeam: string,
  awayTeam: string,
  startPageNum: number,
  totalPages: number,
  homeSquad?: readonly PdfSquadPlayer[],
  awaySquad?: readonly PdfSquadPlayer[],
  sport: PitchSport = "gaelic",
): HTMLCanvasElement[] {
  const players = collectPlayerStats(events, homeSquad, awaySquad);
  const showAttributionNote = hasIncompletePlayerAttribution(events);

  // ── Table geometry — 13 columns; Net T/O added; centered on 1920px canvas ────
  // #(65) Name(230) Score(150) Shots(100) Wides(75) T/O Won(100) T/O Lost(100)
  // Net T/O(80) K/O Won(100) K/O Lost(100) Frees Won(90) Frees Con(90) Actions(100)
  const colWs   = [65, 230, 150, 100, 75, 100, 100, 80, 100, 100, 90, 90, 100];
  const colHdrs = ["#", "Name", "Score", "Shots", "Wides",
                   "T/O Won", "T/O Lost", "Net T/O",
                   `${koLabel(sport)} Won`, `${koLabel(sport)} Lost`, "Frees Won", "Frees Con", "Actions"];
  const tableW  = colWs.reduce((a, b) => a + b, 0); // 1380
  const tL      = Math.round((CANVAS_W - tableW) / 2); // centered

  const HDR_H       = 54;
  const SEC_H       = 36;
  const ROW_H       = 58;
  const BREAK_LIMIT = CANVAS_H - 28; // 1052

  const colX: number[] = [];
  let cxStart = tL;
  for (const w of colWs) { colX.push(cxStart); cxStart += w; }

  const results: HTMLCanvasElement[] = [];
  let pageIdx = 0;
  let activeCanvas = document.createElement("canvas");
  let activeCtx    = activeCanvas.getContext("2d")!;
  let ry           = 0;

  function startNewCanvas(): void {
    activeCanvas        = document.createElement("canvas");
    activeCanvas.width  = CANVAS_W;
    activeCanvas.height = CANVAS_H;
    activeCtx           = activeCanvas.getContext("2d")!;
    fillDarkBg(activeCtx);
    drawTopAccentBar(activeCtx);
    drawPageHeader(activeCtx, "Player Breakdown",
      `${homeTeam} v ${awayTeam}`, startPageNum + pageIdx, totalPages);

    ry = 82;
    activeCtx.fillStyle    = "#64748b";
    activeCtx.font         = "13px sans-serif";
    activeCtx.textBaseline = "middle";
    activeCtx.textAlign    = "left";
    activeCtx.fillText(
      "Player totals include only identified receivers.",
      tL,
      ry + 11,
    );
    ry += 22;
    if (showAttributionNote) {
      activeCtx.fillStyle    = "#fbbf24";
      activeCtx.font         = "13px sans-serif";
      activeCtx.textBaseline = "middle";
      activeCtx.textAlign    = "left";
      activeCtx.fillText(
        "Player stats show only events logged with a selected player.",
        tL,
        ry + 11,
      );
      ry += 22;
    }

    // Table column header row
    activeCtx.fillStyle = "rgba(255,255,255,0.07)";
    activeCtx.fillRect(tL, ry, tableW, HDR_H);
    activeCtx.fillStyle = "#7dd3fc";
    activeCtx.fillRect(tL, ry, 4, HDR_H);
    const midHdr = ry + HDR_H / 2;
    colHdrs.forEach((hdr, i) => {
      activeCtx.fillStyle    = "#94a3b8";
      activeCtx.font         = "bold 15px sans-serif";
      activeCtx.textBaseline = "middle";
      activeCtx.textAlign    = i <= 1 ? "left" : "center";
      activeCtx.fillText(hdr, i <= 1 ? colX[i] + 8 : colX[i] + colWs[i] / 2, midHdr);
    });
    // Bottom separator
    activeCtx.strokeStyle = "rgba(255,255,255,0.08)";
    activeCtx.lineWidth   = 1;
    activeCtx.beginPath();
    activeCtx.moveTo(tL + 4, ry + HDR_H);
    activeCtx.lineTo(tL + tableW, ry + HDR_H);
    activeCtx.stroke();
    ry += HDR_H;
  }

  function drawSecBanner(teamSide: "FOR" | "OPP"): void {
    const sAccent = teamSide === "FOR" ? "#7dd3fc" : "#fb7185";
    const sBg     = teamSide === "FOR" ? "rgba(125,211,252,0.10)" : "rgba(251,113,133,0.10)";
    const sLabel  = teamSide === "FOR" ? homeTeam : awayTeam;
    activeCtx.fillStyle = sBg;
    activeCtx.fillRect(tL, ry, tableW, SEC_H);
    activeCtx.fillStyle = sAccent;
    activeCtx.fillRect(tL, ry, 4, SEC_H);
    activeCtx.font         = "bold 16px sans-serif";
    activeCtx.fillStyle    = "#f1f5f9";
    activeCtx.textBaseline = "middle";
    activeCtx.textAlign    = "left";
    activeCtx.fillText(sLabel, tL + 12, ry + SEC_H / 2);
    // Bottom separator
    activeCtx.strokeStyle = "rgba(255,255,255,0.06)";
    activeCtx.lineWidth   = 1;
    activeCtx.beginPath();
    activeCtx.moveTo(tL + 4, ry + SEC_H);
    activeCtx.lineTo(tL + tableW, ry + SEC_H);
    activeCtx.stroke();
    ry += SEC_H;
  }

  // ── Handle empty state ────────────────────────────────────────────────────────
  if (players.length === 0) {
    startNewCanvas();
    activeCtx.fillStyle    = "#64748b";
    activeCtx.font         = "24px sans-serif";
    activeCtx.textBaseline = "middle";
    activeCtx.textAlign    = "center";
    activeCtx.fillText("No player-tagged events recorded.", CANVAS_W / 2, CANVAS_H / 2);
    if (showAttributionNote) {
      activeCtx.font = "18px sans-serif";
      activeCtx.fillText(
        "Team totals still include all logged events.",
        CANVAS_W / 2,
        CANVAS_H / 2 + 34,
      );
    }
    results.push(activeCanvas);
    return results;
  }

  // ── Paginated player rows ─────────────────────────────────────────────────────
  startNewCanvas();
  let currentSide: "FOR" | "OPP" | null = null;
  let rowIdx = 0;

  for (const ps of players) {
    // Section banner for new team
    if (ps.teamSide !== currentSide) {
      if (ry + SEC_H > BREAK_LIMIT) {
        results.push(activeCanvas);
        pageIdx++;
        startNewCanvas();
        currentSide = null;
        rowIdx = 0;
      }
      currentSide = ps.teamSide;
      drawSecBanner(ps.teamSide);
    }

    // Player row — page break if needed
    if (ry + ROW_H > BREAK_LIMIT) {
      results.push(activeCanvas);
      pageIdx++;
      startNewCanvas();
      rowIdx = 0;
      drawSecBanner(ps.teamSide);
    }

    // Row tint
    if (rowIdx % 2 === 0) {
      activeCtx.fillStyle = "rgba(255,255,255,0.025)";
      activeCtx.fillRect(tL, ry, tableW, ROW_H);
    }
    // Row separator
    activeCtx.strokeStyle = "rgba(255,255,255,0.05)";
    activeCtx.lineWidth   = 1;
    activeCtx.beginPath();
    activeCtx.moveTo(tL, ry + ROW_H);
    activeCtx.lineTo(tL + tableW, ry + ROW_H);
    activeCtx.stroke();

    const noEvents = ps.actions === 0;
    const numStr   = ps.number != null ? `#${ps.number}` : "—";
    const nameStr  = resolvePlayerDisplayName(ps.name, ps.number);
    const scoreStr = noEvents ? "—" : `${ps.goals}-${String(ps.scorePoints).padStart(2, "0")} (${ps.scoreTotal})`;
    const accent   = ps.teamSide === "FOR" ? "#7dd3fc" : "#fb7185";
    const dimmed   = noEvents ? 0.38 : 1.0;
    const midRow   = ry + ROW_H / 2;
    const netTo    = ps.toWon - ps.toLost;
    const netToStr = noEvents ? "—" : (netTo >= 0 ? `+${netTo}` : String(netTo));
    const netColor = noEvents ? "#475569" : (netTo > 0 ? "#4ade80" : netTo < 0 ? "#fb7185" : "#94a3b8");

    const vals      = [numStr, nameStr, scoreStr,
                       noEvents ? "—" : String(ps.shots), noEvents ? "—" : String(ps.wides),
                       noEvents ? "—" : String(ps.toWon), noEvents ? "—" : String(ps.toLost), netToStr,
                       noEvents ? "—" : String(ps.koWon), noEvents ? "—" : String(ps.koCon),
                       noEvents ? "—" : String(ps.freesWon), noEvents ? "—" : String(ps.freesCon),
                       noEvents ? "—" : String(ps.actions)];
    const valColors = vals.map((_, i) =>
      i === 0 ? accent : i === 1 ? "#f1f5f9" : i === 7 ? netColor : "#e2e8f0",
    );
    activeCtx.globalAlpha = dimmed;

    vals.forEach((val, i) => {
      const cx = i <= 1 ? colX[i] + 8 : colX[i] + colWs[i] / 2;

      activeCtx.fillStyle    = valColors[i];
      activeCtx.font         = i === 1 ? "18px sans-serif" : "bold 18px sans-serif";
      activeCtx.textBaseline = "middle";
      activeCtx.textAlign    = i <= 1 ? "left" : "center";
      activeCtx.fillText(val, cx, midRow, colWs[i] - 6);
    });
    activeCtx.globalAlpha = 1.0;

    ry += ROW_H;
    rowIdx++;
  }

  results.push(activeCanvas);
  return results;
}

// ─── Player Contributions page (Part 1 — Match Facts) ─────────────────────────

/**
 * Player Contributions — factual per-player counts, Part 1 (Match Facts).
 *
 * PROVENANCE: match-fact only. Reuses buildInfluenceAnalysis() (the same
 * calculation Player Chain Involvement draws on, Part 3) but reads only its
 * direct-count fields: score, scoring share, shot conversion, turnovers,
 * kickouts, frees, net ball impact. Never reads chainInvolvementCount/
 * chainInvolvementPct/assistsProxy/influenceIndex, and never prints the
 * "Worth reviewing…" insight lines (those are interpretive, Part 3 territory,
 * and two of the three insight types are chain-derived). Ranked by score
 * value, not by Influence Index — the index is a chain-tainted composite.
 */
const PLAYER_CONTRIBUTIONS_FACT_LABELS = [
  "Score", "Scoring Share", "Shot Conversion",
  "Turnovers Won/Lost", "Kickouts Won/Lost", "Frees Won/Conceded", "Net Ball Impact",
] as const;

export function buildPlayerContributionsRows(): ProvenanceRow[] {
  return PLAYER_CONTRIBUTIONS_FACT_LABELS.map((label) => ({ label, provenance: "match-fact" as const }));
}

export function makePlayerContributionsPage(
  events: readonly PdfExportEvent[],
  report: MatchReport<PdfExportEvent>,
  homeTeam: string,
  awayTeam: string,
  pageNum: number,
  totalPages: number,
  homeSquadPlayers?: readonly PdfSquadPlayer[],
  awaySquadPlayers?: readonly PdfSquadPlayer[],
  sport: PitchSport = "gaelic",
): HTMLCanvasElement {
  const analysis = report.chain;
  const canvas = document.createElement("canvas");
  canvas.width  = CANVAS_W;
  canvas.height = CANVAS_H;
  const ctx2d = canvas.getContext("2d");
  if (!ctx2d) return canvas;
  const ctx: CanvasRenderingContext2D = ctx2d;

  fillDarkBg(ctx);
  drawTopAccentBar(ctx);
  drawPageHeader(ctx, "Player Contributions", `${homeTeam} v ${awayTeam}`, pageNum, totalPages);
  ctx.save();
  ctx.fillStyle = "#64748b";
  ctx.font = "italic 14px sans-serif";
  ctx.textBaseline = "middle";
  ctx.textAlign = "left";
  ctx.fillText("Raw per-player counts — scoring, shooting, restarts, turnovers and frees. Ranked by score value.", 24, 86);
  ctx.restore();
  drawEventCountFooter(ctx, events.filter((e) => !e.id.includes("-instant-score-")).length);

  const influence = buildInfluenceAnalysis(events, analysis, homeTeam, awayTeam, homeSquadPlayers, awaySquadPlayers);

  const CONTENT_TOP = 106;
  const L_COL_X = 24;
  const R_COL_X = 968;
  const COL_W   = 928;

  function drawTeamColumn(colX: number, team: TeamInfluence, accent: string): void {
    let cy = CONTENT_TOP;

    ctx.fillStyle = "rgba(255,255,255,0.04)";
    ctx.fillRect(colX, cy, COL_W, 36);
    ctx.fillStyle = accent;
    ctx.fillRect(colX, cy, 3, 36);
    ctx.font = "bold 15px sans-serif";
    ctx.fillStyle = accent;
    ctx.textAlign = "left";
    ctx.textBaseline = "middle";
    ctx.fillText(team.teamName.toUpperCase(), colX + 14, cy + 18);
    cy += 44;

    if (team.players.length === 0) {
      ctx.fillStyle = "#64748b";
      ctx.font = "18px sans-serif";
      ctx.fillText("No player-tagged events recorded", colX + 14, cy + 20);
      return;
    }

    const ranked = [...team.players].sort(
      (a, b) => b.scoreValue - a.scoreValue || b.netBallImpact - a.netBallImpact,
    );

    const cols: Array<[string, number]> = [
      ["PLAYER", 0], ["SCORE", 300], ["SHARE", 400], ["SHOTS", 500],
      ["T/O W-L", 620], [isPuck(sport) ? "PO W-L" : "KO W-L", 740], ["NET BALL", 860],
    ];
    ctx.fillStyle = "rgba(255,255,255,0.06)";
    ctx.fillRect(colX, cy, COL_W, 26);
    ctx.font = "bold 12px sans-serif";
    ctx.fillStyle = "#64748b";
    for (const [label, off] of cols) {
      ctx.textAlign = off === 0 ? "left" : "center";
      ctx.fillText(label, colX + 14 + off, cy + 13);
    }
    cy += 26;

    for (const p of ranked.slice(0, 12)) {
      const mid = cy + 15;
      ctx.font = "16px sans-serif";
      ctx.fillStyle = "#e2e8f0";
      ctx.textAlign = "left";
      let nm = p.displayName;
      while (nm.length > 0 && ctx.measureText(nm).width > 270) nm = nm.slice(0, -1);
      ctx.fillText(nm, colX + 14, mid);
      ctx.textAlign = "center";
      ctx.fillText(p.scoreValue > 0 ? fmtPlayerScore(p) : "—", colX + 14 + 300, mid);
      ctx.fillText(p.scoreValue > 0 ? `${p.scoringSharePct}%` : "—", colX + 14 + 400, mid);
      ctx.fillText(p.shots > 0 ? `${p.scores}/${p.shots}` : "—", colX + 14 + 500, mid);
      ctx.fillText(`${p.toWon}-${p.toLost}`, colX + 14 + 620, mid);
      ctx.fillText(`${p.koWon}-${p.koLost}`, colX + 14 + 740, mid);
      ctx.fillStyle = p.netBallImpact > 0 ? "#4ade80" : p.netBallImpact < 0 ? "#fb7185" : "#94a3b8";
      ctx.font = "bold 16px sans-serif";
      ctx.fillText(p.netBallImpact > 0 ? `+${p.netBallImpact}` : String(p.netBallImpact), colX + 14 + 860, mid);
      cy += 30;
    }
  }

  // Frees Conceded by Player — below the table, at a fixed position: the
  // table above shows at most 12 rows and ends by y≈536.
  const FREES_TOP = 560;

  function drawFreesConceded(colX: number, teamName: string, ranking: FreesConcededRanking, accent: string): void {
    let cy = FREES_TOP;
    ctx.fillStyle = "rgba(255,255,255,0.04)";
    ctx.fillRect(colX, cy, COL_W, 36);
    ctx.fillStyle = accent;
    ctx.fillRect(colX, cy, 3, 36);
    ctx.font = "bold 15px sans-serif";
    ctx.fillStyle = accent;
    ctx.textAlign = "left";
    ctx.textBaseline = "middle";
    ctx.fillText("FREES CONCEDED BY PLAYER", colX + 14, cy + 18);
    cy += 44;

    const cols: Array<[string, number]> = [["PLAYER", 0], ["1H", 620], ["2H", 740], ["TOTAL", 860]];
    ctx.fillStyle = "rgba(255,255,255,0.06)";
    ctx.fillRect(colX, cy, COL_W, 26);
    ctx.font = "bold 12px sans-serif";
    ctx.fillStyle = "#64748b";
    for (const [label, off] of cols) {
      ctx.textAlign = off === 0 ? "left" : "center";
      ctx.fillText(label, colX + 14 + off, cy + 13);
    }
    cy += 26;

    const drawRow = (label: string, split: FreesConcededSplit, colour: string, bold: boolean): void => {
      const mid = cy + 15;
      ctx.font = `${bold ? "bold " : ""}16px sans-serif`;
      ctx.fillStyle = colour;
      ctx.textAlign = "left";
      let text = label;
      if (ctx.measureText(text).width > 560) {
        while (text.length > 1 && ctx.measureText(`${text}…`).width > 560) text = text.slice(0, -1);
        text = `${text.trimEnd()}…`;
      }
      ctx.fillText(text, colX + 14, mid);
      ctx.textAlign = "center";
      ctx.fillText(String(split.h1), colX + 14 + 620, mid);
      ctx.fillText(String(split.h2), colX + 14 + 740, mid);
      ctx.fillText(String(split.total), colX + 14 + 860, mid);
      cy += 30;
    };

    if (ranking.top.length === 0) {
      ctx.font = "16px sans-serif";
      ctx.fillStyle = "#64748b";
      ctx.textAlign = "left";
      ctx.fillText(`No frees conceded attributed to a ${teamName} player`, colX + 14, cy + 15);
      cy += 30;
    }
    for (const p of ranking.top) {
      const label = p.number != null
        ? (p.name ? `#${p.number} ${p.name}` : `#${p.number}`)
        : (p.name ?? "Unnamed player");
      drawRow(label, p, "#e2e8f0", false);
    }
    if (ranking.otherPlayers.total > 0) drawRow("Other players", ranking.otherPlayers, "#94a3b8", false);
    drawRow("Not attributed to a player", ranking.unattributed, "#94a3b8", false);

    ctx.fillStyle = "rgba(255,255,255,0.12)";
    ctx.fillRect(colX, cy + 2, COL_W, 1);
    cy += 4;
    drawRow(`${teamName} total`, ranking.teamTotal, accent, true);
  }

  drawTeamColumn(L_COL_X, influence.home, "#7dd3fc");
  drawTeamColumn(R_COL_X, influence.away, "#fb7185");
  drawFreesConceded(L_COL_X, homeTeam, rankFreesConcededByPlayer(events, "FOR", homeSquadPlayers, awaySquadPlayers), "#7dd3fc");
  drawFreesConceded(R_COL_X, awayTeam, rankFreesConcededByPlayer(events, "OPP", homeSquadPlayers, awaySquadPlayers), "#fb7185");

  ctx.fillStyle = "rgba(255,255,255,0.07)";
  ctx.fillRect(R_COL_X - 20, CONTENT_TOP, 1, CANVAS_H - 60 - CONTENT_TOP);

  ctx.fillStyle = "#475569";
  ctx.font = "italic 14px sans-serif";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(
    "Direct event counts only. Chain involvement and net influence ranking appear in Game Origin Analysis (Part 3).",
    CANVAS_W / 2, CANVAS_H - 40,
  );

  return canvas;
}

// ─── Player Chain Involvement page (Part 3 — Game Origin / Chain Analysis) ────

/**
 * Player Chain Involvement — factual per-player chain-involvement counts for
 * both teams, derived entirely from existing player-attributed events (see
 * players/influence.ts). No composite score: players are ranked by scoring-
 * chain involvement count, a single named factual field — never a weighted
 * index, rating, or ranking coefficient.
 *
 * PROVENANCE: Part 3 (Game Origin / Chain Analysis). Chain Involvement and
 * Assists Proxy both incorporate chain membership (analysis.allChains) —
 * chain-origin, not match-fact — so this page lives in Part 3, not Part 1.
 * The pure-factual per-player counts (score, shots, turnovers, kickouts,
 * frees, net ball impact) live on their own page, Player Contributions
 * (Part 1) — see makePlayerContributionsPage above.
 *
 * LEFT column = home team · RIGHT column = away team. Each column shows the
 * players with the most scoring-chain involvements, a compact factual metric
 * table, and recorded-pattern observations (scoring concentration / shot
 * volume / non-scoring involvement) — every observation states a fact only;
 * none recommends a coaching response.
 *
 * Players with zero logged events never appear here.
 */
const PLAYER_CHAIN_INVOLVEMENT_LABELS = [
  "Chain Involvement", "Assists Proxy",
] as const;

export function buildPlayerChainInvolvementRows(): ProvenanceRow[] {
  return PLAYER_CHAIN_INVOLVEMENT_LABELS.map((label) => ({ label, provenance: "chain-origin" as const }));
}

export function makePlayerInfluencePage(
  events: readonly PdfExportEvent[],
  report: MatchReport<PdfExportEvent>,
  homeTeam: string,
  awayTeam: string,
  pageNum: number,
  totalPages: number,
  homeSquadPlayers?: readonly PdfSquadPlayer[],
  awaySquadPlayers?: readonly PdfSquadPlayer[],
): HTMLCanvasElement {
  const analysis = report.chain;
  const canvas = document.createElement("canvas");
  canvas.width  = CANVAS_W;
  canvas.height = CANVAS_H;
  const ctx2d = canvas.getContext("2d");
  if (!ctx2d) return canvas;
  const ctx: CanvasRenderingContext2D = ctx2d;

  fillDarkBg(ctx);
  drawTopAccentBar(ctx);
  drawPageHeader(ctx, "Player Chain Involvement", `${homeTeam} v ${awayTeam}`, pageNum, totalPages);
  ctx.save();
  ctx.fillStyle = "#94a3b8";
  ctx.font = "italic 18px sans-serif";
  ctx.textBaseline = "middle";
  ctx.textAlign = "left";
  ctx.fillText(
    "Scoring-chain involvement and recorded ball actions, ranked by most scoring-chain involvements.",
    24, 88,
  );
  ctx.restore();
  drawEventCountFooter(ctx, events.filter((e) => !e.id.includes("-instant-score-")).length);

  const influence = buildInfluenceAnalysis(events, analysis, homeTeam, awayTeam, homeSquadPlayers, awaySquadPlayers);

  const CONTENT_TOP = 106;
  const L_COL_X = 24;
  const R_COL_X = 968;
  const COL_W   = 928;

  function drawTeamColumn(colX: number, team: TeamInfluence, accent: string): void {
    let cy = CONTENT_TOP;

    // Column header
    ctx.fillStyle = "rgba(255,255,255,0.04)";
    // Phone readability (minor): header 15→20px, table 16→19px on 33px rows,
    // headings 14→18px, secondary labels #64748b→#94a3b8. Worst case (9 rows +
    // 4 two-line patterns) still ends by y≈975.
    ctx.fillRect(colX, cy, COL_W, 40);
    ctx.fillStyle = accent;
    ctx.fillRect(colX, cy, 3, 40);
    ctx.fillStyle = accent;
    ctx.textAlign = "left";
    ctx.textBaseline = "middle";
    setFittedFont(ctx, team.teamName.toUpperCase(), COL_W - 28, 20, 15, "bold");
    ctx.fillText(team.teamName.toUpperCase(), colX + 14, cy + 20);
    cy += 48;

    if (team.players.length === 0) {
      ctx.fillStyle = "#94a3b8";
      ctx.font = "20px sans-serif";
      ctx.fillText("No player-tagged events recorded", colX + 14, cy + 20);
      return;
    }

    // ── Most scoring-chain involvements ─────────────────────────────────────
    ctx.fillStyle = "#fbbf24";
    ctx.font = "bold 18px sans-serif";
    ctx.fillText("MOST SCORING-CHAIN INVOLVEMENTS", colX + 14, cy + 8);
    cy += 26;
    team.top3.forEach((p, i) => {
      ctx.fillStyle = accent;
      ctx.font = "bold 22px sans-serif";
      ctx.fillText(`${i + 1}. ${p.displayName}`, colX + 14, cy + 12);
      ctx.fillStyle = "#94a3b8";
      ctx.font = "bold 18px sans-serif";
      ctx.textAlign = "right";
      ctx.fillText(
        `${p.chainInvolvementCount} of ${team.teamScores} chains`,
        colX + COL_W - 14, cy + 12,
      );
      ctx.textAlign = "left";
      cy += 30;
      ctx.fillStyle = "#cbd5e1";
      let evidence = influenceEvidenceLine(p, team);
      // 16→18px, stepped down to 14px before any cut; a cut is marked "…".
      setFittedFont(ctx, evidence, COL_W - 40, 18, 14);
      if (ctx.measureText(evidence).width > COL_W - 40) {
        while (evidence.length > 0 && ctx.measureText(evidence + "…").width > COL_W - 40) {
          evidence = evidence.slice(0, -1);
        }
        evidence += "…";
      }
      ctx.fillText(evidence, colX + 26, cy + 8);
      cy += 30;
    });
    cy += 8;

    // ── Metric table (top 9 by scoring-chain involvement count) ─────────────
    const cols: Array<[string, number]> = [
      ["PLAYER", 0], ["SCORE", 340], ["SHARE", 460], ["SHOTS", 580],
      ["CHAIN INV", 720], ["NET BALL", 860],
    ];
    ctx.fillStyle = "rgba(255,255,255,0.06)";
    ctx.fillRect(colX, cy, COL_W, 30);
    ctx.font = "bold 16px sans-serif";
    ctx.fillStyle = "#94a3b8";
    for (const [label, off] of cols) {
      ctx.textAlign = off === 0 ? "left" : "center";
      ctx.fillText(label, colX + 14 + off, cy + 15);
    }
    cy += 30;

    const ROW_H = 33;
    for (const p of team.players.slice(0, 9)) {
      const mid = cy + ROW_H / 2;
      ctx.fillStyle = "#e2e8f0";
      ctx.textAlign = "left";
      let nm = p.displayName;
      // Name 16→19px, stepped down to 15px before any cut; a cut is marked "…".
      setFittedFont(ctx, nm, 310, 19, 15);
      if (ctx.measureText(nm).width > 310) {
        while (nm.length > 0 && ctx.measureText(nm + "…").width > 310) nm = nm.slice(0, -1);
        nm += "…";
      }
      ctx.fillText(nm, colX + 14, mid);
      ctx.font = "19px sans-serif";
      ctx.textAlign = "center";
      ctx.fillText(p.scoreValue > 0 ? fmtPlayerScore(p) : "—", colX + 14 + 340, mid);
      ctx.fillText(p.scoreValue > 0 ? `${p.scoringSharePct}%` : "—", colX + 14 + 460, mid);
      ctx.fillText(p.shots > 0 ? `${p.scores}/${p.shots}` : "—", colX + 14 + 580, mid);
      ctx.fillStyle = accent;
      ctx.font = "bold 19px sans-serif";
      ctx.fillText(
        p.chainInvolvementCount > 0 ? `${p.chainInvolvementCount}/${team.teamScores}` : "—",
        colX + 14 + 720, mid,
      );
      ctx.font = "19px sans-serif";
      ctx.fillStyle = p.netBallImpact > 0 ? "#4ade80" : p.netBallImpact < 0 ? "#fb7185" : "#94a3b8";
      ctx.fillText(p.netBallImpact > 0 ? `+${p.netBallImpact}` : String(p.netBallImpact), colX + 14 + 860, mid);
      cy += ROW_H;
    }
    cy += 14;

    // ── Recorded patterns ────────────────────────────────────────────────────
    // Every line below states a recorded fact only — no recommendation, no
    // judgement of quality. Thresholds decide which facts are surfaced, not
    // what a coach should do about them (see players/influence.ts header).
    ctx.textAlign = "left";
    ctx.fillStyle = "#fbbf24";
    ctx.font = "bold 18px sans-serif";
    ctx.fillText("RECORDED PATTERNS", colX + 14, cy + 8);
    cy += 28;

    const patterns: Array<{ text: string; colour: string }> = [];
    if (team.dependencyInsight) {
      patterns.push({
        text: team.dependencyInsight.text,
        colour: team.dependencyPlayer ? "#fb7185" : "#4ade80",
      });
    }
    for (const flag of team.efficiencyWatch.slice(0, 2)) {
      patterns.push({ text: flag.text, colour: "#fbbf24" });
    }
    if (team.quietInfluence) {
      patterns.push({ text: team.quietInfluence.text, colour: "#7dd3fc" });
    }
    if (patterns.length === 0) {
      patterns.push({ text: "No additional patterns met the minimum sample.", colour: "#94a3b8" });
    }

    ctx.font = "17px sans-serif";
    for (const pattern of patterns.slice(0, 4)) {
      ctx.fillStyle = pattern.colour;
      ctx.fillRect(colX + 14, cy, 3, 24);
      ctx.fillStyle = "#cbd5e1";
      const lines = wrapText(ctx, pattern.text, COL_W - 60);
      for (const line of lines.slice(0, 2)) {
        ctx.fillText(line, colX + 26, cy + 10);
        cy += 24;
      }
      cy += 10;
    }
  }

  drawTeamColumn(L_COL_X, influence.home, "#7dd3fc");
  drawTeamColumn(R_COL_X, influence.away, "#fb7185");

  // Centre divider
  ctx.fillStyle = "rgba(255,255,255,0.07)";
  ctx.fillRect(R_COL_X - 20, CONTENT_TOP, 1, CANVAS_H - 60 - CONTENT_TOP);

  return canvas;
}

// ─── Chain Summary page ───────────────────────────────────────────────────────

/**
 * Renders the Tactical Chain Analysis summary page.
 *
 * Layout (1920×1080):
 *   Left panel  (x 24–630)  : Chain Pattern table — rule × FOR/OPP counts
 *   Mid panel   (x 654–1260): Kickout chains  (top) + Turnover chains (bottom)
 *   Right panel (x 1284–1896): Scoring runs + momentum summary
 *
 * This builder consumes a pre-computed ChainAnalysis so the engine runs
 * exactly once per export regardless of how many chain pages are added later.
 *
 * Future chain pages (kickout analysis, turnover punishment, momentum) will
 * each be separate builder functions that consume the same ChainAnalysis arg.
 */
export function makeChainSummaryPage(
  report: MatchReport<PdfExportEvent>,
  homeTeam: string,
  awayTeam: string,
  pageNum: number,
  totalPages: number,
  sport: PitchSport = "gaelic",
): HTMLCanvasElement {
  const analysis = report.chain;
  const canvas = document.createElement("canvas");
  canvas.width  = CANVAS_W;
  canvas.height = CANVAS_H;
  const ctx2d = canvas.getContext("2d");
  if (!ctx2d) return canvas;
  const ctx: CanvasRenderingContext2D = ctx2d;

  fillDarkBg(ctx);
  drawTopAccentBar(ctx);
  drawPageHeader(ctx, "Chain Intelligence", `${homeTeam} v ${awayTeam}`, pageNum, totalPages);
  drawEventCountFooter(ctx, analysis.totalEventsAnalysed);

  const CONTENT_TOP  = 86;
  const CONTENT_BOT  = CANVAS_H - 36;
  const CONTENT_H    = CONTENT_BOT - CONTENT_TOP;
  const COL_W        = 606;
  const COL_GAP      = 24;
  const COL1_X       = 24;
  const COL2_X       = COL1_X + COL_W + COL_GAP;
  const COL3_X       = COL2_X + COL_W + COL_GAP;

  // ── Helper: draw a labelled panel card ──────────────────────────────────────
  function drawPanelBg(
    x: number, y: number, w: number, h: number,
    accentColor: string,
  ): void {
    ctx.save();
    // Use fillRect (not roundRect) — consistent with the existing PDF engine
    // and avoids a dependency on ctx.roundRect which is absent in Safari < 15.4.
    ctx.fillStyle = "rgba(255,255,255,0.022)";
    ctx.fillRect(x, y, w, h);
    ctx.fillStyle = accentColor;
    ctx.fillRect(x, y, 3, h);
    ctx.restore();
  }

  // ── Phone readability type scale (this page only) ───────────────────────────
  // Body labels 22px (fitted down to 18px, then wrapped — never squeezed),
  // values 24px bold, secondary labels 18px, footnotes 17px italic in #94a3b8.
  const ROW_H        = 40;
  const WRAP_ROW_H   = 56;   // a label that needs two lines at the minimum size
  const SUB_HDR_H    = 30;
  const TITLE_H      = 40;
  const LABEL_PX     = 22;
  const LABEL_MIN_PX = 18;
  const VALUE_PX     = 24;
  const SECONDARY    = "#94a3b8";
  // FOR / OPP value columns of the Chain Patterns table: values sit close to
  // the right edge instead of at 58% of the panel, leaving room for labels.
  const forValX = (x: number, w: number): number => x + w - 120;
  const oppValX = (x: number, w: number): number => x + w - 12;

  function drawPanelTitle(
    x: number, y: number, label: string, accentColor: string,
  ): number {
    ctx.save();
    ctx.fillStyle = accentColor;
    ctx.font = "bold 22px sans-serif";
    ctx.textBaseline = "middle";
    ctx.textAlign = "left";
    ctx.fillText(label.toUpperCase(), x + 16, y + 19);
    ctx.strokeStyle = "rgba(255,255,255,0.07)";
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(x + 4, y + TITLE_H - 2);
    ctx.lineTo(x + COL_W, y + TITLE_H - 2);
    ctx.stroke();
    ctx.restore();
    return y + TITLE_H; // returns y after title area
  }

  /**
   * Draws a row label fitted into maxW. Steps the font down to LABEL_MIN_PX;
   * if it still does not fit, wraps onto two lines. Returns the row height.
   */
  function drawRowLabel(label: string, x: number, cy: number, maxW: number): number {
    ctx.fillStyle = SECONDARY;
    ctx.textBaseline = "middle";
    ctx.textAlign = "left";
    setFittedFont(ctx, label, maxW, LABEL_PX, LABEL_MIN_PX);
    if (ctx.measureText(label).width <= maxW) {
      ctx.fillText(label, x, cy + ROW_H / 2);
      return ROW_H;
    }
    const lines = wrapText(ctx, label, maxW);
    if (lines.length <= 1) {
      ctx.fillText(label, x, cy + ROW_H / 2);
      return ROW_H;
    }
    // Two lines: first line, then the rest joined (labels here are short).
    ctx.fillText(lines[0], x, cy + WRAP_ROW_H / 2 - 11);
    ctx.fillText(lines.slice(1).join(" "), x, cy + WRAP_ROW_H / 2 + 11);
    return WRAP_ROW_H;
  }

  function drawDataRow(
    x: number, cy: number, w: number,
    label: string, valFor: string, valOpp: string,
    isAlt: boolean,
    forColor = "#7dd3fc",
    oppColor = "#fb7185",
  ): number {
    const labelMaxW = forValX(x, w) - 56 - (x + 14);
    // Measure the row height first so the stripe covers a wrapped label.
    ctx.save();
    setFittedFont(ctx, label, labelMaxW, LABEL_PX, LABEL_MIN_PX);
    const needsWrap = ctx.measureText(label).width > labelMaxW
      && wrapText(ctx, label, labelMaxW).length > 1;
    ctx.restore();
    const rowH = needsWrap ? WRAP_ROW_H : ROW_H;
    if (isAlt) {
      ctx.fillStyle = "rgba(255,255,255,0.025)";
      ctx.fillRect(x + 4, cy, w - 4, rowH);
    }
    drawRowLabel(label, x + 14, cy, labelMaxW);
    const mid = cy + rowH / 2;
    ctx.fillStyle = forColor;
    ctx.font = `bold ${VALUE_PX}px sans-serif`;
    ctx.textAlign = "right";
    ctx.fillText(valFor, forValX(x, w), mid);
    ctx.fillStyle = oppColor;
    ctx.textAlign = "right";
    ctx.fillText(valOpp, oppValX(x, w), mid);
    return cy + rowH;
  }

  function drawColumnHeader(
    x: number, cy: number, w: number,
    forLabel: string, oppLabel: string,
  ): number {
    const H = SUB_HDR_H;
    ctx.fillStyle = "rgba(255,255,255,0.04)";
    ctx.fillRect(x + 4, cy, w - 4, H);
    const mid = cy + H / 2;
    ctx.textBaseline = "middle";
    // Both team headers share one size that fits the 108px between the
    // FOR and OPP value columns (long names would otherwise collide).
    const hdrMaxW = oppValX(x, w) - forValX(x, w) - 12;
    const hdrPx = Math.min(
      setFittedFont(ctx, forLabel, hdrMaxW, 20, 13, "bold"),
      setFittedFont(ctx, oppLabel, hdrMaxW, 20, 13, "bold"),
    );
    ctx.font = `bold ${hdrPx}px sans-serif`;
    ctx.fillStyle = "#7dd3fc";
    ctx.textAlign = "right";
    ctx.fillText(forLabel, forValX(x, w), mid);
    ctx.fillStyle = "#fb7185";
    ctx.textAlign = "right";
    ctx.fillText(oppLabel, oppValX(x, w), mid);
    ctx.font = "bold 20px sans-serif";
    ctx.fillStyle = SECONDARY;
    ctx.textAlign = "left";
    ctx.fillText("PATTERN", x + 14, mid);
    return cy + H;
  }

  function drawStatRow(
    x: number, cy: number, w: number,
    label: string, value: string, valueColor: string,
    isAlt: boolean,
  ): number {
    ctx.save();
    ctx.font = `bold ${VALUE_PX}px sans-serif`;
    const valueW = ctx.measureText(value).width;
    ctx.restore();
    const labelMaxW = w - 24 - valueW - 20;
    ctx.save();
    setFittedFont(ctx, label, labelMaxW, LABEL_PX, LABEL_MIN_PX);
    const needsWrap = ctx.measureText(label).width > labelMaxW
      && wrapText(ctx, label, labelMaxW).length > 1;
    ctx.restore();
    const rowH = needsWrap ? WRAP_ROW_H : ROW_H;
    if (isAlt) {
      ctx.fillStyle = "rgba(255,255,255,0.025)";
      ctx.fillRect(x + 4, cy, w - 4, rowH);
    }
    drawRowLabel(label, x + 14, cy, labelMaxW);
    ctx.fillStyle = valueColor;
    ctx.font = `bold ${VALUE_PX}px sans-serif`;
    ctx.textBaseline = "middle";
    ctx.textAlign = "right";
    ctx.fillText(value, x + w - 12, cy + rowH / 2);
    return cy + rowH;
  }

  /** Shaded sub-section header bar (e.g. "SCORING RUNS", "<Team> — Best Run"). */
  function drawSubHeader(x: number, cy: number, label: string, color: string): number {
    ctx.save();
    ctx.fillStyle = "rgba(255,255,255,0.04)";
    ctx.fillRect(x + 4, cy, COL_W - 4, SUB_HDR_H);
    ctx.fillStyle = color;
    ctx.textBaseline = "middle";
    ctx.textAlign = "left";
    setFittedFont(ctx, label, COL_W - 32, 20, 15, "bold");
    ctx.fillText(label, x + 14, cy + SUB_HDR_H / 2);
    ctx.restore();
    return cy + SUB_HDR_H;
  }

  function val(n: number): string {
    return String(n);
  }

  // ── COL 1: Chain Patterns Table ─────────────────────────────────────────────
  {
    const PANEL_H = CONTENT_H;
    drawPanelBg(COL1_X, CONTENT_TOP, COL_W, PANEL_H, "#a78bfa");
    let cy = drawPanelTitle(COL1_X, CONTENT_TOP, "Chain Patterns", "#a78bfa");
    cy = drawColumnHeader(COL1_X, cy, COL_W, truncTeam(homeTeam, 12), truncTeam(awayTeam, 12));

    const { byRule } = analysis;

    const chainRows: { label: string; ruleId: import("./chains/chain-types").ChainRuleId }[] = [
      { label: `${koLabel(sport)} Won → Score (rule match)`,       ruleId: "KICKOUT_TO_SCORE"              },
      // Column = the team that scored after the OTHER team lost a kickout.
      { label: `Other team lost ${koLabelLC(sport)} → Score (rule match)`, ruleId: "KICKOUT_LOST_TO_SCORE_AGAINST" },
      { label: "Turnover Won → Score (rule match)",       ruleId: "TURNOVER_TO_SCORE"              },
      { label: "Turnover Won → Shot",        ruleId: "TURNOVER_TO_SHOT"               },
      { label: "Free Won → Goal",            ruleId: "FREE_WON_TO_GOAL"               },
    ];

    // A side's turnover / free rule counts are shown as "—" when some of
    // its wins were logged as the other team's loss or concession — the
    // rules cannot see those, so a count would understate (usually as 0).
    const measurable = (ruleId: ChainRuleId, side: "FOR" | "OPP"): boolean =>
      ruleId === "TURNOVER_TO_SCORE" || ruleId === "TURNOVER_TO_SHOT"
        ? turnoverRulesMeasurable(analysis, side)
        : ruleId === "FREE_WON_TO_GOAL"
          ? freeRulesMeasurable(report.events, side)
          : true;
    const forAllMeasurable = chainRows.every(({ ruleId }) => measurable(ruleId, "FOR"));
    const oppAllMeasurable = chainRows.every(({ ruleId }) => measurable(ruleId, "OPP"));

    chainRows.forEach(({ label, ruleId }, i) => {
      const ruleChains = byRule[ruleId] ?? [];
      const forCount   = ruleChains.filter((c) => c.teamSide === "FOR").length;
      const oppCount   = ruleChains.filter((c) => c.teamSide === "OPP").length;
      const forText = measurable(ruleId, "FOR") ? val(forCount) : "—";
      const oppText = measurable(ruleId, "OPP") ? val(oppCount) : "—";
      cy = drawDataRow(COL1_X, cy, COL_W, label, forText, oppText, i % 2 === 0);
    });

    // Divider
    cy += 10;
    ctx.save();
    ctx.strokeStyle = "rgba(255,255,255,0.06)";
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(COL1_X + 4, cy);
    ctx.lineTo(COL1_X + COL_W, cy);
    ctx.stroke();
    ctx.restore();
    cy += 10;

    // Summary totals
    const { summary } = analysis;
    const totalFor = summary.forChains;
    const totalOpp = summary.oppChains;
    ctx.save();
    ctx.fillStyle = SECONDARY;
    ctx.font = "bold 18px sans-serif";
    ctx.textBaseline = "middle";
    ctx.textAlign = "left";
    ctx.fillText("TOTAL RULE MATCHES", COL1_X + 14, cy + 22);
    ctx.fillStyle = "#7dd3fc";
    ctx.font = "bold 32px sans-serif";
    ctx.textAlign = "right";
    ctx.fillText(forAllMeasurable ? val(totalFor) : "—", forValX(COL1_X, COL_W), cy + 22);
    ctx.fillStyle = "#fb7185";
    ctx.fillText(oppAllMeasurable ? val(totalOpp) : "—", oppValX(COL1_X, COL_W), cy + 22);
    ctx.restore();
    cy += 48;

    // (rule match) vs origin — the two kickout panels on this page are
    // different metrics by design; say so where both are visible (see
    // restartMetrics.ts). Never call a rule-match count "direct" — it is
    // still chain-origin attribution, just a narrower window than the
    // origin panels' full-possession forward scan.
    // Wrapped (not horizontally compressed) at 17px in #94a3b8.
    ctx.save();
    ctx.fillStyle = SECONDARY;
    ctx.font = "italic 17px sans-serif";
    ctx.textBaseline = "middle";
    ctx.textAlign = "left";
    const FOOT_LINE_H = 22;
    let footLines = drawWrappedLines(
      ctx,
      "(rule match) counts exact rule matches. The origin panels follow the full possession.",
      COL1_X + 14, cy + 11, COL_W - 28, FOOT_LINE_H,
    );
    if (!forAllMeasurable || !oppAllMeasurable) {
      footLines += drawWrappedLines(
        ctx,
        "— not measurable: those wins were logged as the other team's loss or concession.",
        COL1_X + 14, cy + 11 + footLines * FOOT_LINE_H, COL_W - 28, FOOT_LINE_H,
      );
    }
    ctx.restore();
    cy += footLines * FOOT_LINE_H;

    // Momentum summary teaser
    cy += 16;
    cy = drawSubHeader(COL1_X, cy, "SCORING RUNS (≥2 consecutive)", "#fbbf24");

    const { scoringRuns } = analysis;
    cy = drawStatRow(COL1_X, cy, COL_W, "Longest run (For)", fmtScoreCount(scoringRuns.maxConsecutiveFor), "#7dd3fc", false);
    cy = drawStatRow(COL1_X, cy, COL_W, "Longest run (Opp)", fmtScoreCount(scoringRuns.maxConsecutiveOpp), "#fb7185", true);
    cy = drawStatRow(COL1_X, cy, COL_W, "Total runs detected", val(scoringRuns.runs.length), "#e2e8f0", false);
  }

  // ── COL 2: Kickout Chains (top half) + Turnover Chains (bottom half) ────────
  {
    const HALF_H  = Math.floor(CONTENT_H / 2) - 8;
    const PANEL_Y1 = CONTENT_TOP;
    const PANEL_Y2 = CONTENT_TOP + HALF_H + 16;

    // Restart chain panel
    drawPanelBg(COL2_X, PANEL_Y1, COL_W, HALF_H, "#22d3ee");
    let cy = drawPanelTitle(COL2_X, PANEL_Y1, `${koLabel(sport)} Chains`, "#22d3ee");

    const ko = analysis.kickouts;
    const restartToScore = viewRestartWinsToScore(report);
    const restartLossPunish = viewRestartLossPunishment(report);
    cy = drawStatRow(COL2_X, cy, COL_W, `Total ${koLabelPluralLC(sport)}`, val(ko.total), "#e2e8f0", false);
    cy = drawStatRow(COL2_X, cy, COL_W, "Won",                val(ko.won),   "#7dd3fc", true);
    cy = drawStatRow(COL2_X, cy, COL_W, "Lost / Conceded",    val(ko.lost),  "#fb7185", false);
    cy += 6;
    cy = drawStatRow(COL2_X, cy, COL_W, "Won → Origin score",        `${val(restartToScore.num)} (${pctLabel(restartToScore)})`,           "#4ade80", true);
    cy = drawStatRow(COL2_X, cy, COL_W, "Lost → Origin score against", `${val(restartLossPunish.num)} (${pctLabel(restartLossPunish)})`, "#f97316", false);

    // Kickout possession efficiency bar
    cy += 10;
    if (ko.won + ko.lost > 0) {
      const barW = COL_W - 24;
      const barH = 16;
      const barX = COL2_X + 12;
      const barY = cy;
      const restartShare = viewRestartShare(report);
      const wonFrac = shareBarFraction(restartShare);
      ctx.save();
      ctx.fillStyle = "rgba(255,255,255,0.06)";
      ctx.fillRect(barX, barY, barW, barH);
      ctx.fillStyle = "#22d3ee";
      ctx.fillRect(barX, barY, Math.max(4, barW * wonFrac), barH);
      ctx.fillStyle = SECONDARY;
      ctx.font = "18px sans-serif";
      ctx.textBaseline = "middle";
      ctx.textAlign = "center";
      ctx.fillText(`Possession rate: ${restartShare.pct}%`, barX + barW / 2, barY + barH + 16);
      ctx.restore();
    }

    // Attribution footnote — origin vs direct, with the computed bridge count
    // so this panel and the ledger reconcile with the same number (Bug 2).
    // Wrapped at 17px and anchored so its last line sits at the panel bottom.
    ctx.save();
    ctx.fillStyle = SECONDARY;
    ctx.font = "italic 17px sans-serif";
    ctx.textBaseline = "middle";
    ctx.textAlign = "left";
    {
      const note = xRestartStr(
        restartOriginBridgeNote(countPlacedRestartOriginScores(ko.outcomes), homeTeam, awayTeam),
        sport,
      );
      const NOTE_LINE_H = 22;
      const noteLines = wrapText(ctx, note, COL_W - 28);
      const firstY = PANEL_Y1 + HALF_H - 16 - (noteLines.length - 1) * NOTE_LINE_H;
      noteLines.forEach((line, i) => ctx.fillText(line, COL2_X + 14, firstY + i * NOTE_LINE_H));
    }
    ctx.restore();

    // Turnover panel
    drawPanelBg(COL2_X, PANEL_Y2, COL_W, HALF_H, "#a78bfa");
    cy = drawPanelTitle(COL2_X, PANEL_Y2, "Turnover Chains", "#a78bfa");

    const to = analysis.turnovers;
    const turnoverToScore = viewTurnoverWinsToScore(report);
    const turnoverToShot = viewTurnoverWonToShotOnly(report);
    cy = drawStatRow(COL2_X, cy, COL_W, "Total turnovers",    val(to.total), "#e2e8f0", false);
    cy = drawStatRow(COL2_X, cy, COL_W, "Won",                val(to.won),   "#7dd3fc", true);
    cy = drawStatRow(COL2_X, cy, COL_W, "Lost",               val(to.lost),  "#fb7185", false);
    cy += 6;
    cy = drawStatRow(COL2_X, cy, COL_W, "Won → Origin score",        `${val(turnoverToScore.num)} (${pctLabel(turnoverToScore)})`,  "#4ade80", true);
    // turnoverWonToShotOnly: turnovers won that led to a shot WITHOUT a score.
    cy = drawStatRow(COL2_X, cy, COL_W, "Won → Shot, no score", `${val(turnoverToShot.num)} (${pctLabel(turnoverToShot)})`,    "#a78bfa", false);
    cy = drawStatRow(COL2_X, cy, COL_W, "Lost → Origin score against", val(to.lostAllowedScore),                                "#f97316", true);
  }

  // ── COL 3: Scoring Runs detail ──────────────────────────────────────────────
  {
    drawPanelBg(COL3_X, CONTENT_TOP, COL_W, CONTENT_H, "#fbbf24");
    let cy = drawPanelTitle(COL3_X, CONTENT_TOP, "Scoring Momentum", "#fbbf24");

    const { scoringRuns } = analysis;

    // Best runs for each side
    const { longestRunFor: lrf, longestRunOpp: lro } = scoringRuns;

    cy = drawSubHeader(COL3_X, cy, `${truncTeam(homeTeam, 16)} — Best Run`, "#7dd3fc");

    if (lrf) {
      const seg = lrf.period === "1H"
        ? `1H · Seg ${lrf.events[0].segment}`
        : `2H · Seg ${lrf.events[0].segment}`;
      cy = drawStatRow(COL3_X, cy, COL_W, "Consecutive scores",  val(lrf.count), "#4ade80", false);
      cy = drawStatRow(COL3_X, cy, COL_W, "Period / Segment",    seg,            "#e2e8f0", true);
    } else {
      cy = drawStatRow(COL3_X, cy, COL_W, "No scoring runs (2+ scores)",   "—",            SECONDARY, false);
      cy++;
    }

    cy += 8;
    cy = drawSubHeader(COL3_X, cy, `${truncTeam(awayTeam, 16)} — Best Run`, "#fb7185");

    if (lro) {
      const seg = lro.period === "1H"
        ? `1H · Seg ${lro.events[0].segment}`
        : `2H · Seg ${lro.events[0].segment}`;
      cy = drawStatRow(COL3_X, cy, COL_W, "Consecutive scores",  val(lro.count), "#4ade80", false);
      cy = drawStatRow(COL3_X, cy, COL_W, "Period / Segment",    seg,            "#e2e8f0", true);
    } else {
      cy = drawStatRow(COL3_X, cy, COL_W, "No scoring runs (2+ scores)",   "—",            SECONDARY, false);
      cy++;
    }

    // All runs list (up to 12, most recent first)
    cy += 12;
    cy = drawSubHeader(COL3_X, cy, `ALL SCORING RUNS (${scoringRuns.runs.length} total)`, "#fbbf24");

    const runsToShow = [...scoringRuns.runs]
      .sort((a, b) => b.startClockSeconds - a.startClockSeconds)
      .slice(0, 12);

    if (runsToShow.length === 0) {
      cy = drawStatRow(COL3_X, cy, COL_W, "No scoring runs detected", "—", SECONDARY, false);
    } else {
      runsToShow.forEach((run, i) => {
        const sideLabel = run.teamSide === "FOR" ? truncTeam(homeTeam, 10) : truncTeam(awayTeam, 10);
        const timeLabel = run.period === "1H" ? `1H S${run.events[0].segment}` : `2H S${run.events[0].segment}`;
        const color     = run.teamSide === "FOR" ? "#7dd3fc" : "#fb7185";
        cy = drawStatRow(
          COL3_X, cy, COL_W,
          `${sideLabel}  ×${run.count}  ${timeLabel}`,
          fmtScoreCount(run.count),
          color,
          i % 2 === 0,
        );
      });
    }
  }

  return canvas;
}

// ─── Kickout Chain Analysis page ─────────────────────────────────────────────

/**
 * Builds the Kickout Chain Analysis canvas (second-to-last page).
 *
 * Three columns:
 *   COL 1 — Overall possession overview with half split
 *   COL 2 — Kickout type breakdown (CLEAN/BREAK/FOUL) for each team
 *   COL 3 — Chain rule outcomes and possession efficiency
 *
 * Layout mirrors makeChainSummaryPage (3 × 606 px columns, 24 px gaps).
 * All ctx.fillRect() — ctx.roundRect() is intentionally absent (Safari < 15.4).
 */
export function kickoutChainModel(
  report: MatchReport<PdfExportEvent>,
  homeTeam: string,
  awayTeam: string,
  sport: PitchSport = "gaelic",
): ChainPageModel {
  const analysis = report.chain;
  const ko       = analysis.kickouts;
  const outcomes = ko.outcomes;

  /** Caption pair exactly as the production possession bar drew it. */
  function possessionCaptions(forCount: number, oppCount: number, forLabel: string, oppLabel: string): [string, string] {
    const [forPct, oppPct] = splitPercentages([forCount, oppCount]) ?? [0, 0];
    return [`${forLabel} ${forPct}%`, `${oppPct}% ${oppLabel}`];
  }
  const share = (n: number, d: number): number | null => (d > 0 ? n / d : null);

  // ── Derived data ─────────────────────────────────────────────────────────────

  // Per-period possession split
  const h1Out     = outcomes.filter((o) => o.kickoutEvent.period === "1H");
  const h2Out     = outcomes.filter((o) => o.kickoutEvent.period === "2H");
  const h1Won     = h1Out.filter((o) => o.winningSide === "FOR").length;
  const h1Lost    = h1Out.filter((o) => o.winningSide === "OPP").length;
  const h2Won     = h2Out.filter((o) => o.winningSide === "FOR").length;
  const h2Lost    = h2Out.filter((o) => o.winningSide === "OPP").length;
  const h1WonToScore = h1Out.filter((o) => o.winningSide === "FOR" && o.nextScore !== null).length;
  const h2WonToScore = h2Out.filter((o) => o.winningSide === "FOR" && o.nextScore !== null).length;

  // Tag counting helper (operates on a filtered sub-slice)
  function countOutcomeTag(
    sub: readonly typeof outcomes[number][],
    ...tags: string[]
  ): number {
    return sub.filter((o) => tags.some((t) => o.kickoutEvent.tags?.includes(t))).length;
  }

  // FOR own kickout sub-slices — owner from the canonical resolver, so a
  // restart whose taker was not recorded is never presented as "own".
  const forKoWonOut  = outcomes.filter((o) => isOwnRestartRetained(o.kickoutEvent, "FOR"));
  const forKoConOut  = outcomes.filter((o) => resolveRestartOwner(o.kickoutEvent) === "FOR" && o.winningSide === "OPP");
  const forCleanWon  = countOutcomeTag(forKoWonOut,  "CLEAN");
  const forBreakWon  = countOutcomeTag(forKoWonOut,  "BREAK");
  const forFoulWon   = countOutcomeTag(forKoWonOut,  "FOUL_WON");
  const forCleanLost = countOutcomeTag(forKoConOut,  "CLEAN");
  const forBreakLost = countOutcomeTag(forKoConOut,  "BREAK");
  const forFoulCon   = countOutcomeTag(forKoConOut,  "FOUL_CONCEDED");
  const forKickedDead = countOutcomeTag(
    outcomes.filter((o) => resolveRestartOwner(o.kickoutEvent) === "FOR"),
    "KICKED_DEAD",
  );

  // Restarts whose taker was not recorded (legacy Event Stats) — an empty
  // own-kickout panel then means "unknown", not "none".
  const unknownOwnerOutcomes = outcomes.filter((o) => resolveRestartOwner(o.kickoutEvent) === null).length;
  const noOwnKickoutsLine = unknownOwnerOutcomes > 0
    ? "Restart taker not recorded"
    : `No ${koLabelPluralLC(sport)} recorded`;

  // OPP own kickout sub-slices
  const oppKoWonOut  = outcomes.filter((o) => isOwnRestartRetained(o.kickoutEvent, "OPP"));
  const oppKoConOut  = outcomes.filter((o) => resolveRestartOwner(o.kickoutEvent) === "OPP" && o.winningSide === "FOR");
  const oppCleanWon  = countOutcomeTag(oppKoWonOut,  "CLEAN");
  const oppBreakWon  = countOutcomeTag(oppKoWonOut,  "BREAK");
  const oppFoulWon   = countOutcomeTag(oppKoWonOut,  "FOUL_WON");
  const oppCleanLost = countOutcomeTag(oppKoConOut,  "CLEAN");
  const oppBreakLost = countOutcomeTag(oppKoConOut,  "BREAK");
  const oppFoulCon   = countOutcomeTag(oppKoConOut,  "FOUL_CONCEDED");
  const oppKickedDead = countOutcomeTag(
    outcomes.filter((o) => resolveRestartOwner(o.kickoutEvent) === "OPP"),
    "KICKED_DEAD",
  );

  // Possession outcome counts (FOR won possession)
  const forWonTotal    = outcomes.filter((o) => o.winningSide === "FOR").length;
  const forScoredFromKo = outcomes.filter((o) => o.winningSide === "FOR" && o.nextScore      !== null).length;
  const forShotFromKo  = outcomes.filter((o) => o.winningSide === "FOR" && o.nextShotOrScore !== null).length;
  const forRestartOriginFmt = fmtRestartOriginScoredFor(analysis, sport);
  const oppRestartOriginFmt = fmtRestartOriginScoredOpp(analysis, sport);

  // Average seconds to score — restarts the home team won only
  // (restartMetrics.avgSecondsToScore, one definition for every page).
  const avgSecsToScore = report.restarts.avgSecondsToScore.FOR;

  // Chain rule matches
  const koToScoreChains   = analysis.byRule["KICKOUT_TO_SCORE"]               ?? [];
  const koLostScoreChains = analysis.byRule["KICKOUT_LOST_TO_SCORE_AGAINST"]  ?? [];

  const blocks: ChainBlock[] = [];

  // ── Panel 1: Restart Possession Overview ────────────────────────────────────
  {
    const title = `${koLabel(sport)} Possession Overview`;
    if (ko.total === 0) {
      blocks.push({ title, accent: "#22d3ee", rows: [], empty: `No ${koLabelLC(sport)} events recorded` });
    } else {
      const [capA, capB] = possessionCaptions(ko.won, ko.lost, truncTeam(homeTeam, 12), truncTeam(awayTeam, 12));
      const restartToScore = viewRestartWinsToScore(report);
      const restartLossPunish = viewRestartLossPunishment(report);
      const wonPctStr  = restartToScore.den > 0 ? `${restartToScore.num} (${restartToScore.pct}%)` : "0 (—)";
      const lostPctStr = restartLossPunish.den > 0 ? `${restartLossPunish.num} (${restartLossPunish.pct}%)` : "0 (—)";
      const h1WonPct = pctLabel(viewRestartShareHalf(report, "1H"));
      const h2WonPct = pctLabel(viewRestartShareHalf(report, "2H"));
      const avgStr = avgSecsToScore !== null ? `${avgSecsToScore}s` : "—";
      blocks.push({ title, accent: "#22d3ee", rows: [
        { split: { a: ko.won, b: ko.lost, colourA: "#22d3ee", colourB: "#fb7185", captionA: capA, captionB: capB, empty: `No ${koLabelLC(sport)} data` } },
        { label: `Total ${koLabelLC(sport)} events`, value: String(ko.total), colour: "#e2e8f0" },
        { label: `${truncTeam(homeTeam, 16)} won`, value: String(ko.won), colour: "#22d3ee" },
        { label: `${truncTeam(awayTeam, 16)} won`, value: String(ko.lost), colour: "#fb7185" },
        { label: "Won → Score (origin)", value: wonPctStr, colour: "#4ade80", frac: share(restartToScore.num, restartToScore.den) },
        { label: "Lost → Score Against (origin)", value: lostPctStr, colour: "#f97316", frac: share(restartLossPunish.num, restartLossPunish.den) },
        { heading: "BY HALF", colour: "#22d3ee" },
        { label: "1H — Won / Lost",    value: `${h1Won} / ${h1Lost}`, colour: "#e2e8f0" },
        { label: "1H — Restart Share", value: h1WonPct, colour: "#22d3ee" },
        { label: "1H — Won → Score (origin)", value: String(h1WonToScore), colour: "#4ade80" },
        { label: "2H — Won / Lost",    value: `${h2Won} / ${h2Lost}`, colour: "#e2e8f0" },
        { label: "2H — Restart Share", value: h2WonPct, colour: "#22d3ee" },
        { label: "2H — Won → Score (origin)", value: String(h2WonToScore), colour: "#4ade80" },
        { label: `Avg secs to score (won ${koLabel(sport)})`, value: avgStr, colour: "#fbbf24" },
      ], notes: [xRestartStr(restartOriginBridgeNote(countPlacedRestartOriginScores(ko.outcomes), homeTeam, awayTeam), sport)] });
    }
  }

  // ── Panels 2–3: each team's own restarts ─────────────────────────────────────
  const typeRows = (
    retained: string, conceded: string,
    cleanWon: number, breakWon: number, foulWon: number, cleanLost: number, breakLost: number, foulCon: number, dead: number,
  ): ChainBlock["rows"] => {
    const mx = Math.max(1, cleanWon, breakWon, foulWon, cleanLost, breakLost, foulCon, dead);
    return [
      { heading: `OWN ${koLabelUC(sport)}S RETAINED`, colour: retained },
      { label: "Clean Won",     value: String(cleanWon),  colour: "#4ade80", frac: cleanWon / mx },
      { label: "Break Won",     value: String(breakWon),  colour: "#22d3ee", frac: breakWon / mx },
      { label: "Foul Won",      value: String(foulWon),   colour: "#fbbf24", frac: foulWon / mx },
      { heading: `OWN ${koLabelUC(sport)}S CONCEDED`, colour: conceded },
      { label: "Clean Lost",    value: String(cleanLost), colour: "#fb7185", frac: cleanLost / mx },
      { label: "Break Lost",    value: String(breakLost), colour: "#fb7185", frac: breakLost / mx },
      { label: "Foul Conceded", value: String(foulCon),   colour: "#f97316", frac: foulCon / mx },
      { label: restartDeadLabel(sport), value: String(dead), colour: "#94a3b8", frac: dead / mx },
    ];
  };
  {
    const title = `${truncTeam(homeTeam, 18)} — ${koLabel(sport)} Types`;
    blocks.push(forKoWonOut.length + forKoConOut.length === 0
      ? { title, accent: "#7dd3fc", rows: [], empty: noOwnKickoutsLine }
      : { title, accent: "#7dd3fc", rows: typeRows("#7dd3fc", "#fb7185", forCleanWon, forBreakWon, forFoulWon, forCleanLost, forBreakLost, forFoulCon, forKickedDead) });
  }
  {
    const title = `${truncTeam(awayTeam, 18)} — ${koLabel(sport)} Types`;
    blocks.push(oppKoWonOut.length + oppKoConOut.length === 0
      ? { title, accent: "#fb7185", rows: [], empty: noOwnKickoutsLine }
      : { title, accent: "#fb7185", rows: typeRows("#fb7185", "#22d3ee", oppCleanWon, oppBreakWon, oppFoulWon, oppCleanLost, oppBreakLost, oppFoulCon, oppKickedDead) });
  }

  // ── Panel 4: Chain Outcomes ──────────────────────────────────────────────────
  {
    const koToScoreFor = koToScoreChains.filter((c) => c.teamSide === "FOR").length;
    const koToScoreOpp = koToScoreChains.filter((c) => c.teamSide === "OPP").length;
    const koLostFor    = koLostScoreChains.filter((c) => c.teamSide === "FOR").length;
    const koLostOpp    = koLostScoreChains.filter((c) => c.teamSide === "OPP").length;
    const forNoShot    = Math.max(0, forWonTotal - forShotFromKo);
    const forShotPct   = forWonTotal > 0 ? `${Math.round((forShotFromKo   / forWonTotal) * 100)}%` : "—";
    const forScorePct  = forWonTotal > 0 ? `${Math.round((forScoredFromKo / forWonTotal) * 100)}%` : "—";
    const avgStr = avgSecsToScore !== null ? `${avgSecsToScore}s avg` : "—";
    blocks.push({ title: `${koLabel(sport)} Chain Outcomes`, accent: "#fbbf24", rows: [
      { heading: "CHAIN RULE MATCHES", colour: "#fbbf24" },
      { label: `Won → Score (rule match) — ${truncTeam(homeTeam, 10)}`, value: String(koToScoreFor), colour: "#7dd3fc" },
      { label: `Won → Score (rule match) — ${truncTeam(awayTeam, 10)}`, value: String(koToScoreOpp), colour: "#fb7185" },
      // Named team = the team that scored after the OTHER team lost a kickout.
      { label: `Other team lost → Score (rule match) — ${truncTeam(homeTeam, 8)}`, value: String(koLostFor), colour: "#f97316" },
      { label: `Other team lost → Score (rule match) — ${truncTeam(awayTeam, 8)}`, value: String(koLostOpp), colour: "#f97316" },
      { heading: RESTART_ORIGIN_HEADING.toUpperCase(), colour: "#4ade80" },
      { note: restartOriginExplanation(sport) },
      { label: `${truncTeam(homeTeam, 16)} — Restart Origin`, value: forRestartOriginFmt, colour: "#4ade80" },
      { label: `${truncTeam(homeTeam, 16)} — Shots from ${koLabel(sport)}`, value: String(forShotFromKo), colour: "#7dd3fc" },
      { label: `${truncTeam(awayTeam, 16)} — Restart Origin`, value: oppRestartOriginFmt, colour: "#fb7185" },
      { heading: `${truncTeam(homeTeam, 16)} POSSESSION OUTCOMES`, colour: "#22d3ee" },
      { label: `Won ${koLabelPluralLC(sport)} total`, value: String(forWonTotal), colour: "#e2e8f0" },
      { label: "→ Generated a shot", value: `${forShotFromKo} (${forShotPct})`, colour: "#22d3ee", frac: share(forShotFromKo, forWonTotal) },
      { label: "→ Restart Origin", value: `${forRestartOriginFmt} (${forScorePct} of wins)`, colour: "#4ade80", frac: share(forScoredFromKo, forWonTotal) },
      { label: "→ No shot attempt", value: String(forNoShot), colour: "#f97316", frac: share(forNoShot, forWonTotal) },
      { label: `Avg time to score (${koLabel(sport)})`, value: avgStr, colour: "#fbbf24" },
    ] });
  }

  return {
    title: "Restart Chain Analysis", subtitle: `${homeTeam} v ${awayTeam}`, layer: "CHAIN",
    footer: "",
    footerRight: `${analysis.totalEventsAnalysed} event${analysis.totalEventsAnalysed !== 1 ? "s" : ""}`,
    blocks,
  };
}

/** First page of the Restart Chain Analysis (the export draws every page with `chainPagesA4`). */
export function makeKickoutChainPage(
  report: MatchReport<PdfExportEvent>,
  homeTeam: string,
  awayTeam: string,
  pageNum: number,
  totalPages: number,
  sport: PitchSport = "gaelic",
): HTMLCanvasElement {
  return chainPagesA4(kickoutChainModel(report, homeTeam, awayTeam, sport), pageNum, totalPages)[0];
}

// ─── Turnover Punishment Analysis page ───────────────────────────────────────

/**
 * Builds the Turnover Punishment Analysis canvas (second-to-last chain page).
 *
 * Three columns:
 *   COL 1 — homeTeam attacking from turnovers (won TOs → consequences)
 *   COL 2 — awayTeam attacking from turnovers (won TOs → consequences)
 *   COL 3 — Comparative efficiency, chain rule matches, damage conceded
 *
 * Layout mirrors makeKickoutChainPage (3 × 606 px columns, 24 px gaps).
 * All ctx.fillRect() — ctx.roundRect() is intentionally absent (Safari < 15.4).
 *
 * Important: wonToShot in the dataset INCLUDES scores. "Shot but no score"
 * must be computed as wonToShot - wonToScore, never as raw wonToShot.
 */
export function turnoverChainModel(
  report: MatchReport<PdfExportEvent>,
  homeTeam: string,
  awayTeam: string,
  sport: PitchSport = "gaelic",
): ChainPageModel {
  const analysis = report.chain;
  const to       = analysis.turnovers;
  const outcomes = to.outcomes;
  const share = (n: number, d: number): number | null => (d > 0 ? n / d : null);

  // ── Derive acting side — who gained possession from this turnover event ───────
  // Engine logic: TURNOVER_WON → recording side gained ball;
  //               TURNOVER_LOST → opposite side gained ball.
  // Not stored in TurnoverOutcome; derived here.
  function actingSide(o: typeof outcomes[number]): "FOR" | "OPP" {
    if (o.direction === "WON") return o.turnoverEvent.teamSide;
    return o.turnoverEvent.teamSide === "FOR" ? "OPP" : "FOR";
  }

  // ── Per-team attacking outcome slices ─────────────────────────────────────────
  // "FOR attacking" = FOR gained possession (TURNOVER_WON by FOR, or TURNOVER_LOST by OPP)
  // "OPP attacking" = OPP gained possession (TURNOVER_WON by OPP, or TURNOVER_LOST by FOR)
  const forAttacking = outcomes.filter((o) => actingSide(o) === "FOR");
  const oppAttacking = outcomes.filter((o) => actingSide(o) === "OPP");

  // FOR attacking consequences
  const forWonTotal       = forAttacking.length;
  const forWonToScore     = forAttacking.filter((o) => o.resultedInScore).length;
  // wonToShot includes scores — "shot but no score" = wonToShot minus wonToScore
  const forWonToShotAny   = forAttacking.filter((o) => o.resultedInShot).length;
  const forWonToShotOnly  = forWonToShotAny - forWonToScore;
  const forWonNoShot      = forWonTotal - forWonToShotAny;
  // Transition breakdown: next event immediately turned over again
  const forBrokenAttacks  = forAttacking.filter((o) =>
    o.nextEvent !== null &&
    (o.nextEvent.kind === "TURNOVER_WON" || o.nextEvent.kind === "TURNOVER_LOST")
  ).length;
  // Average time to outcome (when available)
  const forWithTime = forAttacking.filter((o) => o.secondsToOutcome !== null);
  const forAvgSecs  = forWithTime.length > 0
    ? Math.round(forWithTime.reduce((s, o) => s + (o.secondsToOutcome ?? 0), 0) / forWithTime.length)
    : null;

  // OPP attacking consequences (mirrors above)
  const oppWonTotal       = oppAttacking.length;
  const oppWonToScore     = oppAttacking.filter((o) => o.resultedInScore).length;
  const oppWonToShotAny   = oppAttacking.filter((o) => o.resultedInShot).length;
  const oppWonToShotOnly  = oppWonToShotAny - oppWonToScore;
  const oppWonNoShot      = oppWonTotal - oppWonToShotAny;
  const oppBrokenAttacks  = oppAttacking.filter((o) =>
    o.nextEvent !== null &&
    (o.nextEvent.kind === "TURNOVER_WON" || o.nextEvent.kind === "TURNOVER_LOST")
  ).length;
  const oppWithTime = oppAttacking.filter((o) => o.secondsToOutcome !== null);
  const oppAvgSecs  = oppWithTime.length > 0
    ? Math.round(oppWithTime.reduce((s, o) => s + (o.secondsToOutcome ?? 0), 0) / oppWithTime.length)
    : null;

  // ── Per-half slices (from FOR attacking perspective) ─────────────────────────
  const forH1 = forAttacking.filter((o) => o.turnoverEvent.period === "1H");
  const forH2 = forAttacking.filter((o) => o.turnoverEvent.period === "2H");
  const oppH1 = oppAttacking.filter((o) => o.turnoverEvent.period === "1H");
  const oppH2 = oppAttacking.filter((o) => o.turnoverEvent.period === "2H");

  // ── Tag breakdown on turnover-won events (FOR) ────────────────────────────────
  // Tags come from the turnoverEvent itself; count across all FOR-attacking outcomes
  function countTag(slice: typeof outcomes, ...tags: string[]): number {
    return slice.filter((o) => tags.some((t) => o.turnoverEvent.tags?.includes(t))).length;
  }
  const forTagTacklePress = countTag(forAttacking, "TACKLE", "PRESS");
  const forTagSwarmInt    = countTag(forAttacking, "SWARM", "INTERCEPT");
  const forTagUnforced    = countTag(forAttacking, "UNFORCED");
  const forTagSlack       = countTag(forAttacking, "SLACK_KICK_PASS", "SLACK_HAND_PASS");

  // ── Tag breakdown for OPP ─────────────────────────────────────────────────────
  const oppTagTacklePress = countTag(oppAttacking, "TACKLE", "PRESS");
  const oppTagSwarmInt    = countTag(oppAttacking, "SWARM", "INTERCEPT");
  const oppTagUnforced    = countTag(oppAttacking, "UNFORCED");
  const oppTagSlack       = countTag(oppAttacking, "SLACK_KICK_PASS", "SLACK_HAND_PASS");

  // ── Chain rule matches ─────────────────────────────────────────────────────────
  const toToScoreChains = analysis.byRule["TURNOVER_TO_SCORE"] ?? [];
  const toToShotChains  = analysis.byRule["TURNOVER_TO_SHOT"]  ?? [];
  const toToScoreFor    = toToScoreChains.filter((c) => c.teamSide === "FOR").length;
  const toToScoreOpp    = toToScoreChains.filter((c) => c.teamSide === "OPP").length;
  const toToShotFor     = toToShotChains.filter((c) => c.teamSide === "FOR").length;
  const toToShotOpp     = toToShotChains.filter((c) => c.teamSide === "OPP").length;

  // ── Formatting helpers ────────────────────────────────────────────────────────
  function pctStr(num: number, den: number): string {
    return den > 0 ? `${Math.round((num / den) * 100)}%` : "—";
  }
  function withPct(num: number, den: number): string {
    return den > 0 ? `${num} (${pctStr(num, den)})` : String(num);
  }

  const blocks: ChainBlock[] = [];

  // ── Panels 1–2: each team attacking from turnovers ───────────────────────────
  const attackBlocks = (team: string, accent: string, s: {
    total: number; toScore: number; shotOnly: number; noShot: number; broken: number; avgSecs: number | null;
    h1: typeof outcomes; h2: typeof outcomes; tacklePress: number; swarmInt: number; unforced: number; slack: number;
  }): ChainBlock[] => {
    const title = `${truncTeam(team, 18)} — Turnover Attack`;
    if (s.total === 0) return [{ title, accent, rows: [], empty: "No attacking turnovers recorded" }];
    const avgStr = s.avgSecs !== null ? `${s.avgSecs}s` : "—";
    const tagMax = Math.max(1, s.tacklePress, s.swarmInt, s.unforced, s.slack);
    return [{ title, accent, rows: [
      { label: "Turnovers won / gained",    value: String(s.total), colour: "#e2e8f0" },
      { label: "→ Origin score",            value: withPct(s.toScore, s.total),  colour: "#4ade80", frac: share(s.toScore, s.total) },
      { label: "→ Shot / wide, no score",   value: withPct(s.shotOnly, s.total), colour: "#fbbf24", frac: share(s.shotOnly, s.total) },
      { label: "→ No shot attempt",         value: withPct(s.noShot, s.total),   colour: "#f97316", frac: share(s.noShot, s.total) },
      { label: "→ Attack immediately lost", value: withPct(s.broken, s.total),   colour: "#94a3b8", frac: share(s.broken, s.total) },
      { label: "Avg time to outcome",       value: avgStr, colour: "#e2e8f0" },
      { heading: "BY HALF", colour: accent },
      { label: "1H — Turnovers won", value: String(s.h1.length), colour: "#e2e8f0" },
      { label: "1H — Scored",        value: withPct(s.h1.filter((o) => o.resultedInScore).length, s.h1.length), colour: "#4ade80" },
      { label: "2H — Turnovers won", value: String(s.h2.length), colour: "#e2e8f0" },
      { label: "2H — Scored",        value: withPct(s.h2.filter((o) => o.resultedInScore).length, s.h2.length), colour: "#4ade80" },
      { heading: "HOW TURNOVERS WERE WON / GAINED", colour: accent },
      { label: "Tackle / Press",            value: String(s.tacklePress), colour: "#a78bfa", frac: s.tacklePress / tagMax },
      { label: "Swarm / Intercept",         value: String(s.swarmInt),    colour: "#a78bfa", frac: s.swarmInt / tagMax },
      { label: "Opposition unforced error", value: String(s.unforced),    colour: "#fbbf24", frac: s.unforced / tagMax },
      { label: "Opposition slack pass",     value: String(s.slack),       colour: "#fbbf24", frac: s.slack / tagMax },
    ] }];
  };
  blocks.push(...attackBlocks(homeTeam, "#a78bfa", {
    total: forWonTotal, toScore: forWonToScore, shotOnly: forWonToShotOnly, noShot: forWonNoShot, broken: forBrokenAttacks, avgSecs: forAvgSecs,
    h1: forH1, h2: forH2, tacklePress: forTagTacklePress, swarmInt: forTagSwarmInt, unforced: forTagUnforced, slack: forTagSlack,
  }));
  blocks.push(...attackBlocks(awayTeam, "#fb7185", {
    total: oppWonTotal, toScore: oppWonToScore, shotOnly: oppWonToShotOnly, noShot: oppWonNoShot, broken: oppBrokenAttacks, avgSecs: oppAvgSecs,
    h1: oppH1, h2: oppH2, tacklePress: oppTagTacklePress, swarmInt: oppTagSwarmInt, unforced: oppTagUnforced, slack: oppTagSlack,
  }));

  // ── Panel 3: Turnover Punishment Summary ─────────────────────────────────────
  {
    const [forPct, oppPct] = splitPercentages([forWonToScore, oppWonToScore]) ?? [0, 0];
    const summary: ChainBlock["rows"] = [
      { heading: "ORIGIN SCORES FROM WON TURNOVERS", colour: "#fbbf24" },
      { split: {
        a: forWonToScore, b: oppWonToScore, colourA: "#a78bfa", colourB: "#fb7185",
        captionA: `${truncTeam(homeTeam, 10)} ${forPct}%`, captionB: `${oppPct}% ${truncTeam(awayTeam, 10)}`,
        empty: "No turnover data",
      } },
      { label: `${truncTeam(homeTeam, 16)} — Won → Origin score %`, value: pctStr(forWonToScore, forWonTotal),  colour: "#a78bfa", frac: share(forWonToScore, forWonTotal) },
      { label: `${truncTeam(awayTeam, 16)} — Won → Origin score %`, value: pctStr(oppWonToScore, oppWonTotal),  colour: "#fb7185", frac: share(oppWonToScore, oppWonTotal) },
      { label: `${truncTeam(homeTeam, 16)} — Won → Shot %`,  value: pctStr(forWonToShotAny, forWonTotal), colour: "#a78bfa", frac: share(forWonToShotAny, forWonTotal) },
      { label: `${truncTeam(awayTeam, 16)} — Won → Shot %`,  value: pctStr(oppWonToShotAny, oppWonTotal), colour: "#fb7185", frac: share(oppWonToShotAny, oppWonTotal) },
    ];

    // Chain rule matches — "—" when a side's turnover wins were logged as the
    // other team's loss (the rules cannot see them; a count would read 0).
    const forTvMeasurable = turnoverRulesMeasurable(analysis, "FOR");
    const oppTvMeasurable = turnoverRulesMeasurable(analysis, "OPP");
    summary.push({ heading: "CHAIN RULE MATCHES", colour: "#fbbf24" },
      { label: `T/O Won → Score (rule match) — ${truncTeam(homeTeam, 10)}`, value: forTvMeasurable ? String(toToScoreFor) : "—", colour: "#a78bfa" },
      { label: `T/O Won → Score (rule match) — ${truncTeam(awayTeam, 10)}`, value: oppTvMeasurable ? String(toToScoreOpp) : "—", colour: "#fb7185" },
      { label: `T/O Won → Shot   (${truncTeam(homeTeam, 10)})`, value: forTvMeasurable ? String(toToShotFor) : "—", colour: "#a78bfa" },
      { label: `T/O Won → Shot   (${truncTeam(awayTeam, 10)})`, value: oppTvMeasurable ? String(toToShotOpp) : "—", colour: "#fb7185" },
    );

    // Damage conceded
    // FOR lost TOs → OPP scored / shot (= oppAttacking outcomes where source was a FOR-lost TO)
    const forLostToOppScore = oppAttacking.filter((o) => o.turnoverEvent.teamSide === "FOR" && o.resultedInScore).length;
    const forLostToOppShot  = oppAttacking.filter((o) => o.turnoverEvent.teamSide === "FOR" && o.resultedInShot).length;
    const forLostTotal      = outcomes.filter((o) => o.turnoverEvent.kind === "TURNOVER_LOST" && o.turnoverEvent.teamSide === "FOR").length;
    // OPP lost TOs → FOR scored / shot
    const oppLostToForScore = forAttacking.filter((o) => o.turnoverEvent.teamSide === "OPP" && o.resultedInScore).length;
    const oppLostToForShot  = forAttacking.filter((o) => o.turnoverEvent.teamSide === "OPP" && o.resultedInShot).length;
    const oppLostTotal      = outcomes.filter((o) => o.turnoverEvent.kind === "TURNOVER_LOST" && o.turnoverEvent.teamSide === "OPP").length;
    // These rows count only turnovers logged as that team's own loss. When a
    // team lost turnovers that were all logged as the other team's win, the
    // row has no events to count and shows "—" rather than a false 0.
    const forLossesUnlogged = forLostTotal === 0 && oppWonTotal > 0;
    const oppLossesUnlogged = oppLostTotal === 0 && forWonTotal > 0;
    summary.push({ heading: "DAMAGE CONCEDED FROM TURNOVERS LOST", colour: "#f97316" },
      { label: `${truncTeam(homeTeam, 14)} lost → OPP scored`, value: forLossesUnlogged ? "—" : withPct(forLostToOppScore, forLostTotal), colour: "#f97316", frac: forLossesUnlogged ? null : share(forLostToOppScore, forLostTotal) },
      { label: `${truncTeam(homeTeam, 14)} lost → OPP shot`,   value: forLossesUnlogged ? "—" : withPct(forLostToOppShot,  forLostTotal), colour: "#fbbf24", frac: forLossesUnlogged ? null : share(forLostToOppShot, forLostTotal) },
      { label: `${truncTeam(awayTeam, 14)} lost → FOR scored`, value: oppLossesUnlogged ? "—" : withPct(oppLostToForScore, oppLostTotal), colour: "#f97316", frac: oppLossesUnlogged ? null : share(oppLostToForScore, oppLostTotal) },
      { label: `${truncTeam(awayTeam, 14)} lost → FOR shot`,   value: oppLossesUnlogged ? "—" : withPct(oppLostToForShot,  oppLostTotal), colour: "#fbbf24", frac: oppLossesUnlogged ? null : share(oppLostToForShot, oppLostTotal) },
    );

    // Net turnover pressure
    const netScore = forWonToScore - oppWonToScore;
    const netStr   = netScore > 0 ? `+${netScore} ${truncTeam(homeTeam, 10)}` :
                     netScore < 0 ? `${netScore} ${truncTeam(awayTeam, 10)}` : "Level";
    const netColor = netScore > 0 ? "#4ade80" : netScore < 0 ? "#fb7185" : "#94a3b8";
    const netShot = forWonToShotAny - oppWonToShotAny;
    const netShotStr = netShot > 0 ? `+${netShot} ${truncTeam(homeTeam, 10)}` :
                       netShot < 0 ? `${netShot} ${truncTeam(awayTeam, 10)}` : "Level";
    const netShotColor = netShot > 0 ? "#4ade80" : netShot < 0 ? "#fb7185" : "#94a3b8";
    summary.push({ heading: "NET TURNOVER PRESSURE", colour: "#4ade80" },
      { label: "Score differential from T/Os", value: netStr, colour: netColor },
      { label: "Shot differential from T/Os",  value: netShotStr, colour: netShotColor },
    );

    // Turnover outcomes summary
    const bothTotal       = forWonTotal + oppWonTotal;
    const bothScored      = forWonToScore + oppWonToScore;
    const bothShotOnly    = forWonToShotOnly + oppWonToShotOnly;
    const bothBroken      = forBrokenAttacks + oppBrokenAttacks;
    const bothNoShot      = forWonNoShot + oppWonNoShot;
    summary.push({ heading: "TURNOVER OUTCOMES (BOTH TEAMS)", colour: "#94a3b8" },
      { label: "Total turnovers gained",  value: String(bothTotal), colour: "#e2e8f0" },
      { label: "Led to score",            value: withPct(bothScored, bothTotal),   colour: "#4ade80", frac: share(bothScored, bothTotal) },
      { label: "Led to shot (no score)",  value: withPct(bothShotOnly, bothTotal), colour: "#fbbf24", frac: share(bothShotOnly, bothTotal) },
      { label: "Attack immediately lost", value: withPct(bothBroken, bothTotal),   colour: "#94a3b8", frac: share(bothBroken, bothTotal) },
      { label: "No shot generated",       value: withPct(bothNoShot, bothTotal),   colour: "#f97316", frac: share(bothNoShot, bothTotal) },
    );
    blocks.push({ title: "Turnover Punishment Summary", accent: "#fbbf24", rows: summary });

    // Possession Chain V1 observations — renders nothing below threshold. Every
    // observation is shown in full (the page continues rather than dropping lines).
    const chainObs = derivePossessionChainObservations(report, sport);
    if (chainObs.length > 0) {
      blocks.push({ title: "Possession chain insights", accent: "#60a5fa", rows: [], notes: chainObs.map((ob) => `• ${ob}`) });
    }
  }

  return {
    title: "Turnover Chain Analysis", subtitle: `${homeTeam} v ${awayTeam}`, layer: "CHAIN",
    footer: "",
    footerRight: `${analysis.totalEventsAnalysed} event${analysis.totalEventsAnalysed !== 1 ? "s" : ""}`,
    blocks,
  };
}

/** First page of the Turnover Chain Analysis (the export draws every page with `chainPagesA4`). */
export function makeTurnoverPunishmentPage(
  report: MatchReport<PdfExportEvent>,
  homeTeam: string,
  awayTeam: string,
  pageNum: number,
  totalPages: number,
  sport: PitchSport = "gaelic",
): HTMLCanvasElement {
  return chainPagesA4(turnoverChainModel(report, homeTeam, awayTeam, sport), pageNum, totalPages)[0];
}

// ─── Momentum & Scoring Runs page ────────────────────────────────────────────

/**
 * Builds the Momentum & Scoring Runs Analysis canvas (second-to-last chain page).
 *
 * Three columns:
 *   COL 1 — Chronological run timeline (all unanswered runs ≥ 2, capped at 14 rows)
 *   COL 2 — Half-by-half momentum breakdown (1H top panel, 2H bottom panel)
 *   COL 3 — Run quality, response timing, and segment control
 *
 * Layout mirrors existing chain pages (3 × 606 px columns, 24 px gaps).
 * All ctx.fillRect() — ctx.roundRect() intentionally absent (Safari < 15.4).
 *
 * Clock note: ScoringRun.startClockSeconds / endClockSeconds include
 * SECOND_HALF_OFFSET = 3600 for 2H events. All time formatting subtracts
 * 3600 before converting to minutes when period === "2H".
 *
 * "Unanswered runs" framing: the engine only records runs of length ≥ 2,
 * so every entry in scoringRuns.runs is already an unanswered burst.
 * Single isolated scores between bursts are absent by design.
 */
export function makeMomentumRunsPage(
  report: MatchReport<PdfExportEvent>,
  homeTeam: string,
  awayTeam: string,
  pageNum: number,
  totalPages: number,
): HTMLCanvasElement {
  const analysis = report.chain;
  const canvas = document.createElement("canvas");
  canvas.width  = CANVAS_W;
  canvas.height = CANVAS_H;
  const ctx2d = canvas.getContext("2d");
  if (!ctx2d) return canvas;
  const ctx: CanvasRenderingContext2D = ctx2d;

  fillDarkBg(ctx);
  drawTopAccentBar(ctx);
  drawPageHeader(ctx, "Scoring Momentum", `${homeTeam} v ${awayTeam}`, pageNum, totalPages);
  drawEventCountFooter(ctx, analysis.totalEventsAnalysed);

  const CONTENT_TOP = 86;
  const CONTENT_BOT = CANVAS_H - 36;
  const CONTENT_H   = CONTENT_BOT - CONTENT_TOP;
  const COL_W       = 606;
  const COL_GAP     = 24;
  const COL1_X      = 24;
  const COL2_X      = COL1_X + COL_W + COL_GAP;
  const COL3_X      = COL2_X + COL_W + COL_GAP;

  const { runs, longestRunFor: lrf, longestRunOpp: lro } = analysis.scoringRuns;

  // ── Local helpers ─────────────────────────────────────────────────────────────

  function drawPanelBg(x: number, y: number, w: number, h: number, accentColor: string): void {
    ctx.save();
    ctx.fillStyle = "rgba(255,255,255,0.022)";
    ctx.fillRect(x, y, w, h);
    ctx.fillStyle = accentColor;
    ctx.fillRect(x, y, 3, h);
    ctx.restore();
  }

  // Phone readability: shared readable chain-panel type scale (see makeReadablePanelKit).
  const kit = makeReadablePanelKit(ctx, COL_W);
  function drawPanelTitle(x: number, y: number, label: string, accentColor: string): number {
    return kit.title(x, y, label, accentColor);
  }

  function drawStatRow(
    x: number, cy: number, w: number,
    label: string, value: string, valueColor: string,
    isAlt: boolean,
  ): number {
    return kit.statRow(x, cy, w, label, value, valueColor, isAlt);
  }

  function drawSubHeader(x: number, cy: number, w: number, label: string, accentColor: string): number {
    return kit.subHeader(x, cy, w, label, accentColor);
  }



  // ── Clock formatting ──────────────────────────────────────────────────────────
  // Each end of a run is labelled in its own half, so a run that continues
  // past half-time reads "1H 33'–2H 0'" rather than "1H 33'–60'".
  function runTimeLabel(run: typeof runs[number]): string {
    return formatRunWindow(run);
  }

  function runTeamLabel(run: typeof runs[number]): string {
    return run.teamSide === "FOR" ? truncTeam(homeTeam, 14) : truncTeam(awayTeam, 14);
  }

  function runColor(run: typeof runs[number]): string {
    return run.teamSide === "FOR" ? "#22d3ee" : "#fb7185";
  }

  // ── Derived data ──────────────────────────────────────────────────────────────

  // Per-half run slices
  const h1Runs = runs.filter((r) => r.period === "1H");
  const h2Runs = runs.filter((r) => r.period === "2H");
  const h1For  = h1Runs.filter((r) => r.teamSide === "FOR");
  const h1Opp  = h1Runs.filter((r) => r.teamSide === "OPP");
  const h2For  = h2Runs.filter((r) => r.teamSide === "FOR");
  const h2Opp  = h2Runs.filter((r) => r.teamSide === "OPP");

  // Total run-scores (sum of count) per side per half
  const h1ForScore = h1For.reduce((s, r) => s + r.count, 0);
  const h1OppScore = h1Opp.reduce((s, r) => s + r.count, 0);
  const h2ForScore = h2For.reduce((s, r) => s + r.count, 0);
  const h2OppScore = h2Opp.reduce((s, r) => s + r.count, 0);

  // Longest run in each half
  function longestInSet(set: typeof runs): typeof runs[number] | null {
    if (set.length === 0) return null;
    return set.reduce((best, r) => (r.count > best.count ? r : best));
  }
  const h1Longest = longestInSet(h1Runs);
  const h2Longest = longestInSet(h2Runs);

  // Late-game runs: segment 3 (1H late) and segment 6 (2H late)
  const h1LateRuns = h1Runs.filter((r) => r.events[0].segment === 3);
  const h2LateRuns = h2Runs.filter((r) => r.events[0].segment === 6);

  // Response timing — alternating-side consecutive pairs only
  type ResponsePair = { runnerSide: "FOR" | "OPP"; gapSeconds: number };
  const responsePairs: ResponsePair[] = [];
  for (let i = 0; i < runs.length - 1; i++) {
    const curr = runs[i];
    const next = runs[i + 1];
    // Only meaningful when sides alternate (opposition responded)
    if (curr.teamSide === next.teamSide) continue;
    const gap = Math.max(0, next.startClockSeconds - curr.endClockSeconds);
    responsePairs.push({ runnerSide: curr.teamSide, gapSeconds: gap });
  }

  // Split response pairs by who had to respond (next.teamSide responds)
  // If curr = FOR run, next = OPP run → OPP responded to FOR
  // So gapSeconds is OPP's response time; runnerSide = FOR means OPP responded
  const forRanPairs  = responsePairs.filter((p) => p.runnerSide === "FOR");  // OPP responded after FOR run
  const oppRanPairs  = responsePairs.filter((p) => p.runnerSide === "OPP"); // FOR responded after OPP run

  function avgGap(pairs: ResponsePair[]): number | null {
    if (pairs.length === 0) return null;
    return Math.round(pairs.reduce((s, p) => s + p.gapSeconds, 0) / pairs.length);
  }
  function minGap(pairs: ResponsePair[]): number | null {
    if (pairs.length === 0) return null;
    return Math.min(...pairs.map((p) => p.gapSeconds));
  }
  const forResponseAvg = avgGap(oppRanPairs);  // FOR's avg response after OPP ran
  const oppResponseAvg = avgGap(forRanPairs);  // OPP's avg response after FOR ran
  const forResponseMin = minGap(oppRanPairs);
  const oppResponseMin = minGap(forRanPairs);

  function formatGap(secs: number | null): string {
    if (secs === null) return "—";
    if (secs < 60) return `${secs}s`;
    return `${Math.floor(secs / 60)}m ${secs % 60}s`;
  }

  // Segment control: for each segment 1–6, sum run counts by side
  const SEG_LABELS: Record<number, string> = {
    1: "1H Early (0–10)",
    2: "1H Mid   (11–20)",
    3: "1H Late  (21–30+)",
    4: "2H Early (0–10)",
    5: "2H Mid   (11–20)",
    6: "2H Late  (21–30+)",
  };
  type SegControl = { forScore: number; oppScore: number };
  const segControl: Record<number, SegControl> = {
    1: { forScore: 0, oppScore: 0 },
    2: { forScore: 0, oppScore: 0 },
    3: { forScore: 0, oppScore: 0 },
    4: { forScore: 0, oppScore: 0 },
    5: { forScore: 0, oppScore: 0 },
    6: { forScore: 0, oppScore: 0 },
  };
  for (const run of runs) {
    const seg = run.events[0].segment as number;
    if (seg >= 1 && seg <= 6) {
      if (run.teamSide === "FOR") segControl[seg].forScore += run.count;
      else                        segControl[seg].oppScore += run.count;
    }
  }

  // Overall run totals
  const forRuns       = runs.filter((r) => r.teamSide === "FOR");
  const oppRuns       = runs.filter((r) => r.teamSide === "OPP");
  const forRunTotal   = forRuns.length;
  const oppRunTotal   = oppRuns.length;
  const forRunScores  = forRuns.reduce((s, r) => s + r.count, 0);
  const oppRunScores  = oppRuns.reduce((s, r) => s + r.count, 0);
  const netRunScores  = forRunScores - oppRunScores;

  // ── COL 1: Scoring Run Timeline ───────────────────────────────────────────────
  {
    drawPanelBg(COL1_X, CONTENT_TOP, COL_W, CONTENT_H, "#fbbf24");
    let cy = drawPanelTitle(COL1_X, CONTENT_TOP, "Unanswered Scoring Runs (≥2 consecutive)", "#fbbf24");

    if (runs.length === 0) {
      kit.emptyText("No unanswered scoring runs detected", COL1_X + COL_W / 2, CONTENT_TOP + CONTENT_H / 2);
    } else {
      // Column labels
      cy = drawSubHeader(COL1_X, cy, COL_W, "TEAM  ×SCORES  WHEN  SCORE VALUE", "#fbbf24");

      const MAX_VISIBLE = 14;
      const visible = runs.slice(0, MAX_VISIBLE);

      visible.forEach((run, i) => {
        const ROW_H   = kit.rowH;
        const isAlt   = i % 2 === 0;
        const team    = runTeamLabel(run);
        const color   = runColor(run);
        const time    = runTimeLabel(run);
        const score   = fmtScore(scoreFromEvents(run.events));
        const runStr  = `×${run.count}`;

        if (isAlt) {
          ctx.fillStyle = "rgba(255,255,255,0.025)";
          ctx.fillRect(COL1_X + 4, cy, COL_W - 4, ROW_H);
        }

        const mid = cy + ROW_H / 2;
        ctx.save();
        ctx.textBaseline = "middle";

        // Team name (fitted 22→16px into its 220px slot)
        ctx.fillStyle = color;
        ctx.textAlign = "left";
        setFittedFont(ctx, team, 220, 22, 16, "bold");
        ctx.fillText(team, COL1_X + 14, mid);

        // Run count — centre-ish
        ctx.fillStyle = "#f8fafc";
        ctx.font = "bold 24px sans-serif";
        ctx.textAlign = "left";
        ctx.fillText(runStr, COL1_X + 250, mid);

        // Time
        ctx.fillStyle = "#94a3b8";
        ctx.font = "22px sans-serif";
        ctx.textAlign = "left";
        ctx.fillText(time, COL1_X + 330, mid);

        // Score value
        ctx.fillStyle = color;
        ctx.font = "bold 22px sans-serif";
        ctx.textAlign = "right";
        ctx.fillText(score, COL1_X + COL_W - 10, mid);

        ctx.restore();
        cy += ROW_H;
      });

      if (runs.length > MAX_VISIBLE) {
        cy += 4;
        ctx.save();
        ctx.fillStyle = "#94a3b8";
        ctx.font = "italic 18px sans-serif";
        ctx.textBaseline = "middle";
        ctx.textAlign = "left";
        ctx.fillText(
          `... and ${runs.length - MAX_VISIBLE} more run${runs.length - MAX_VISIBLE !== 1 ? "s" : ""}`,
          COL1_X + 14,
          cy + 10,
        );
        ctx.restore();
      }
    }
  }

  // ── COL 2: Half-by-Half Momentum ──────────────────────────────────────────────
  {
    const HALF_H   = Math.floor(CONTENT_H / 2) - 8;
    const PANEL_Y1 = CONTENT_TOP;
    const PANEL_Y2 = CONTENT_TOP + HALF_H + 16;

    // ── 1H panel ─────────────────────────────────────────────────────────────────
    drawPanelBg(COL2_X, PANEL_Y1, COL_W, HALF_H, "#7dd3fc");
    let cy = drawPanelTitle(COL2_X, PANEL_Y1, "First Half — Scoring Runs", "#7dd3fc");

    if (h1Runs.length === 0) {
      kit.emptyText("No unanswered runs in 1H", COL2_X + COL_W / 2, PANEL_Y1 + HALF_H / 2);
    } else {
      cy = drawStatRow(COL2_X, cy, COL_W, `${truncTeam(homeTeam, 16)} runs (≥2)`,   String(h1For.length),   "#22d3ee", false);
      cy = drawStatRow(COL2_X, cy, COL_W, `${truncTeam(homeTeam, 16)} run-scores`,  String(h1ForScore),     "#22d3ee", true);
      cy = drawStatRow(COL2_X, cy, COL_W, `${truncTeam(awayTeam, 16)} runs (≥2)`,   String(h1Opp.length),   "#fb7185", false);
      cy = drawStatRow(COL2_X, cy, COL_W, `${truncTeam(awayTeam, 16)} run-scores`,  String(h1OppScore),     "#fb7185", true);
      cy += 6;
      if (h1Longest) {
        const best = `${runTeamLabel(h1Longest)} ×${h1Longest.count}  ${runTimeLabel(h1Longest)}`;
        cy = drawStatRow(COL2_X, cy, COL_W, "Longest 1H run", best, runColor(h1Longest), false);
      }
      const h1ControlColor = h1ForScore > h1OppScore ? "#22d3ee" : h1OppScore > h1ForScore ? "#fb7185" : "#94a3b8";
      const h1Control = h1ForScore > h1OppScore
        ? truncTeam(homeTeam, 14)
        : h1OppScore > h1ForScore ? truncTeam(awayTeam, 14)
        : "Level";
      cy = drawStatRow(COL2_X, cy, COL_W, "1H momentum edge", h1Control, h1ControlColor, true);
      cy += 6;
      // Late 1H
      const h1LateFor = h1LateRuns.filter((r) => r.teamSide === "FOR").reduce((s, r) => s + r.count, 0);
      const h1LateOpp = h1LateRuns.filter((r) => r.teamSide === "OPP").reduce((s, r) => s + r.count, 0);
      const h1LateStr = h1LateRuns.length === 0
        ? "No burst in 1H closing phase"
        : `${truncTeam(homeTeam, 10)}: ${fmtScoreCount(h1LateFor)}  ${truncTeam(awayTeam, 10)}: ${fmtScoreCount(h1LateOpp)}`;
      const h1LateCol = h1LateRuns.length === 0 ? "#94a3b8" : "#fbbf24";
      drawStatRow(COL2_X, cy, COL_W, "1H late burst (seg 3)", h1LateStr, h1LateCol, false);
    }

    // ── 2H panel ─────────────────────────────────────────────────────────────────
    drawPanelBg(COL2_X, PANEL_Y2, COL_W, HALF_H, "#a78bfa");
    cy = drawPanelTitle(COL2_X, PANEL_Y2, "Second Half — Scoring Runs", "#a78bfa");

    if (h2Runs.length === 0) {
      kit.emptyText("No unanswered runs in 2H", COL2_X + COL_W / 2, PANEL_Y2 + HALF_H / 2);
    } else {
      cy = drawStatRow(COL2_X, cy, COL_W, `${truncTeam(homeTeam, 16)} runs (≥2)`,   String(h2For.length),   "#22d3ee", false);
      cy = drawStatRow(COL2_X, cy, COL_W, `${truncTeam(homeTeam, 16)} run-scores`,  String(h2ForScore),     "#22d3ee", true);
      cy = drawStatRow(COL2_X, cy, COL_W, `${truncTeam(awayTeam, 16)} runs (≥2)`,   String(h2Opp.length),   "#fb7185", false);
      cy = drawStatRow(COL2_X, cy, COL_W, `${truncTeam(awayTeam, 16)} run-scores`,  String(h2OppScore),     "#fb7185", true);
      cy += 6;
      if (h2Longest) {
        const best = `${runTeamLabel(h2Longest)} ×${h2Longest.count}  ${runTimeLabel(h2Longest)}`;
        cy = drawStatRow(COL2_X, cy, COL_W, "Longest 2H run", best, runColor(h2Longest), false);
      }
      const h2ControlColor = h2ForScore > h2OppScore ? "#22d3ee" : h2OppScore > h2ForScore ? "#fb7185" : "#94a3b8";
      const h2Control = h2ForScore > h2OppScore
        ? truncTeam(homeTeam, 14)
        : h2OppScore > h2ForScore ? truncTeam(awayTeam, 14)
        : "Level";
      cy = drawStatRow(COL2_X, cy, COL_W, "2H momentum edge", h2Control, h2ControlColor, true);
      cy += 6;
      // Late 2H
      const h2LateFor = h2LateRuns.filter((r) => r.teamSide === "FOR").reduce((s, r) => s + r.count, 0);
      const h2LateOpp = h2LateRuns.filter((r) => r.teamSide === "OPP").reduce((s, r) => s + r.count, 0);
      const h2LateStr = h2LateRuns.length === 0
        ? "No burst in 2H closing phase"
        : `${truncTeam(homeTeam, 10)}: ${fmtScoreCount(h2LateFor)}  ${truncTeam(awayTeam, 10)}: ${fmtScoreCount(h2LateOpp)}`;
      const h2LateCol = h2LateRuns.length === 0 ? "#94a3b8" : "#fbbf24";
      drawStatRow(COL2_X, cy, COL_W, "2H late burst (seg 6)", h2LateStr, h2LateCol, false);
    }
  }

  // ── COL 3: Run Quality, Response Timing, Segment Control ─────────────────────
  {
    drawPanelBg(COL3_X, CONTENT_TOP, COL_W, CONTENT_H, "#a78bfa");
    let cy = drawPanelTitle(COL3_X, CONTENT_TOP, "Run Quality & Segment Detail", "#a78bfa");

    // ── Best runs ─────────────────────────────────────────────────────────────────
    cy = drawSubHeader(COL3_X, cy, COL_W, "BEST SCORING RUNS", "#fbbf24");

    if (lrf) {
      cy = drawStatRow(COL3_X, cy, COL_W,
        `${truncTeam(homeTeam, 16)} longest`,
        `×${lrf.count}  ${runTimeLabel(lrf)}  ${fmtScore(scoreFromEvents(lrf.events))}`,
        "#22d3ee", false,
      );
    } else {
      cy = drawStatRow(COL3_X, cy, COL_W, `${truncTeam(homeTeam, 16)} longest`, "No run ≥2", "#94a3b8", false);
    }
    if (lro) {
      cy = drawStatRow(COL3_X, cy, COL_W,
        `${truncTeam(awayTeam, 16)} longest`,
        `×${lro.count}  ${runTimeLabel(lro)}  ${fmtScore(scoreFromEvents(lro.events))}`,
        "#fb7185", true,
      );
    } else {
      cy = drawStatRow(COL3_X, cy, COL_W, `${truncTeam(awayTeam, 16)} longest`, "No run ≥2", "#94a3b8", true);
    }

    cy = drawStatRow(COL3_X, cy, COL_W, `${truncTeam(homeTeam, 16)} total runs`,        String(forRunTotal),  "#22d3ee", false);
    cy = drawStatRow(COL3_X, cy, COL_W, `${truncTeam(awayTeam, 16)} total runs`,        String(oppRunTotal),  "#fb7185", true);
    cy = drawStatRow(COL3_X, cy, COL_W, `${truncTeam(homeTeam, 16)} total run-scores`,  String(forRunScores), "#22d3ee", false);
    cy = drawStatRow(COL3_X, cy, COL_W, `${truncTeam(awayTeam, 16)} total run-scores`,  String(oppRunScores), "#fb7185", true);

    const netColor  = netRunScores > 0 ? "#4ade80" : netRunScores < 0 ? "#fb7185" : "#94a3b8";
    const netStr    = netRunScores > 0 ? `+${netRunScores} ${truncTeam(homeTeam, 10)}`
                    : netRunScores < 0 ? `${netRunScores} ${truncTeam(awayTeam, 10)}`
                    : "Level";
    cy = drawStatRow(COL3_X, cy, COL_W, "Net run-score advantage", netStr, netColor, false);
    cy += 10;

    // ── Response timing ───────────────────────────────────────────────────────────
    cy = drawSubHeader(COL3_X, cy, COL_W, "RESPONSE AFTER OPPOSITION RUN", "#f97316");

    if (responsePairs.length < 2) {
      cy = drawStatRow(COL3_X, cy, COL_W, "Insufficient alternating runs", "—", "#94a3b8", false);
      cy++;
    } else {
      // A single qualifying response is not an average — printing it as one
      // ("50m 49s") reads as a bug. Show "single instance" and the value.
      const forAvgStr = oppRanPairs.length === 1
        ? `${formatGap(forResponseMin)} — single instance`
        : formatGap(forResponseAvg);
      const oppAvgStr = forRanPairs.length === 1
        ? `${formatGap(oppResponseMin)} — single instance`
        : formatGap(oppResponseAvg);
      cy = drawStatRow(COL3_X, cy, COL_W,
        `${truncTeam(homeTeam, 16)} avg response`,
        forAvgStr, "#22d3ee", false,
      );
      if (oppRanPairs.length !== 1) {
        cy = drawStatRow(COL3_X, cy, COL_W,
          `${truncTeam(homeTeam, 16)} fastest response`,
          formatGap(forResponseMin), "#22d3ee", true,
        );
      }
      cy = drawStatRow(COL3_X, cy, COL_W,
        `${truncTeam(awayTeam, 16)} avg response`,
        oppAvgStr, "#fb7185", false,
      );
      if (forRanPairs.length !== 1) {
        cy = drawStatRow(COL3_X, cy, COL_W,
          `${truncTeam(awayTeam, 16)} fastest response`,
          formatGap(oppResponseMin), "#fb7185", true,
        );
      }
    }
    cy += 10;

    // ── Segment control ───────────────────────────────────────────────────────────
    cy = drawSubHeader(COL3_X, cy, COL_W, "RUN-SCORES BY SEGMENT", "#22d3ee");

    ([1, 2, 3, 4, 5, 6] as const).forEach((seg, i) => {
      const { forScore, oppScore } = segControl[seg];
      const total = forScore + oppScore;
      let controlStr: string;
      let controlColor: string;
      if (total === 0) {
        controlStr  = "No runs";
        controlColor = "#94a3b8";
      } else if (forScore > oppScore) {
        controlStr  = `${truncTeam(homeTeam, 10)} +${forScore - oppScore}`;
        controlColor = "#22d3ee";
      } else if (oppScore > forScore) {
        controlStr  = `${truncTeam(awayTeam, 10)} +${oppScore - forScore}`;
        controlColor = "#fb7185";
      } else {
        controlStr  = "Level";
        controlColor = "#94a3b8";
      }
      cy = drawStatRow(COL3_X, cy, COL_W, SEG_LABELS[seg], controlStr, controlColor, i % 2 === 0);
    });
  }

  return canvas;
}

// ─── Tactical Intelligence Summary page ───────────────────────────────────────

/**
 * Renders the Tactical Intelligence Summary — the closing briefing page.
 *
 * Synthesises kickout, turnover, momentum and chain-efficiency data into a
 * premium two-column layout with large insight cards and coach-readable
 * statements. All conclusions are deterministic arithmetic — no heuristics,
 * no invented prose. Every sentence is filled from the actual match numbers.
 *
 * Layout (1920×1080, 2 wide columns):
 *   Left  (x 24–951):  Kickout Platform · Turnover Battle · Match Intelligence
 *   Right (x 968–1895): Momentum Control · Chain Efficiency   · Performance Summary
 *
 * Division guards: every percentage computation checks denominator > 0.
 * Empty state: renders "No match data recorded" when totalEventsAnalysed === 0.
 * No ctx.roundRect() — uses ctx.fillRect() throughout (Safari < 15.4 safe).
 */
export function makeTacticalIntelligencePage(
  report: MatchReport<PdfExportEvent>,
  homeTeam: string,
  awayTeam: string,
  pageNum: number,
  totalPages: number,
  sport: PitchSport = "gaelic",
  ladiesDiscipline?: { model?: DisciplineModel },
): HTMLCanvasElement {
  const analysis = report.chain;
  const canvas = document.createElement("canvas");
  canvas.width  = CANVAS_W;
  canvas.height = CANVAS_H;
  const ctx2d = canvas.getContext("2d");
  if (!ctx2d) return canvas;
  const ctx: CanvasRenderingContext2D = ctx2d;

  fillDarkBg(ctx);
  drawTopAccentBar(ctx);
  drawPageHeader(ctx, "Intelligence Summary", `${homeTeam} v ${awayTeam}`, pageNum, totalPages);
  drawEventCountFooter(ctx, analysis.totalEventsAnalysed);

  // ── Layout constants ───────────────────────────────────────────────────────
  const CONTENT_TOP = 86;
  const CONTENT_BOT = CANVAS_H - 36;
  const L_COL_X     = 24;
  const L_COL_W     = 928;
  const R_COL_X     = 968;
  const R_COL_W     = 928;  // 968 + 928 = 1896  (24 px right gutter)
  const CARD_GAP    = 20;   // vertical gap between cards within a column

  // ── Derived data ───────────────────────────────────────────────────────────

  // Kickout — canonical Restart Share from MatchReport
  const ko       = analysis.kickouts;
  const koTotal  = ko.total;
  const koWon    = ko.won;
  const koWinPct = viewRestartShare(report).pct;
  const koConvPct = report.restarts.restartToScore.pct;
  const koExpPct  = report.restarts.restartLossPunishment.pct;
  const koNetAdv  = koConvPct - koExpPct;  // positive = net kickout advantage

  // Turnover — canonical metrics from MatchReport
  const tv        = analysis.turnovers;
  const tvTotal   = tv.total;
  const tvWon     = tv.won;
  const tvWinPct  = viewTurnoverShare(report).pct;
  const tvConvPct = viewTurnoverWinsToScore(report).pct;
  const tvShotOnly = viewTurnoverWonToShotOnly(report).pct;
  const tvDefExp   = viewTurnoverLossPunishment(report).pct;

  // Scoring runs
  const sr         = analysis.scoringRuns;
  const allRuns    = sr.runs;
  const runsFor    = allRuns.filter((r) => r.teamSide === "FOR").length;
  const runsOpp    = allRuns.filter((r) => r.teamSide === "OPP").length;
  const longestFor = sr.longestRunFor?.count  ?? 0;
  const longestOpp = sr.longestRunOpp?.count  ?? 0;
  const maxConsFor = sr.maxConsecutiveFor;
  const maxConsOpp = sr.maxConsecutiveOpp;

  // Chain rule matches — home side only. Rule counts are not compared with
  // the opposition's (the rules cannot see every opposition win under
  // home-perspective logging) and are never presented as possessions.
  const homeRuleCount = (ruleId: ChainRuleId): number =>
    (analysis.byRule[ruleId] ?? []).filter((c) => c.teamSide === "FOR").length;
  // "—" wherever the rules cannot see every home win (logged as the
  // opposition's loss / concession) — a count would understate.
  const homeTvMeasurable   = turnoverRulesMeasurable(analysis, "FOR");
  const homeFreeMeasurable = freeRulesMeasurable(report.events, "FOR");
  const forRuleMatches = homeTvMeasurable && homeFreeMeasurable ? `${analysis.byTeamSide.for.length}` : "—";
  const koToScore   = `${homeRuleCount("KICKOUT_TO_SCORE")}`;
  const tvToScore   = homeTvMeasurable ? `${homeRuleCount("TURNOVER_TO_SCORE")}` : "—";
  const freeToGoal  = homeFreeMeasurable ? `${homeRuleCount("FREE_WON_TO_GOAL")}` : "—";

  // Discipline — factual per-team counts only (no interpretation). Captured
  // live (pro-tagger-discipline.ts) but previously absent from every PDF
  // page; report.events is the same scoped event list every other metric on
  // this page is derived from.
  const forDiscipline = computeDisciplineCounts(report.events, "FOR", ladiesDiscipline);
  const oppDiscipline = computeDisciplineCounts(report.events, "OPP", ladiesDiscipline);

  // ── Local helpers ──────────────────────────────────────────────────────────

  function drawCardBg(x: number, y: number, w: number, h: number, accentColor: string): void {
    ctx.save();
    ctx.fillStyle = "rgba(255,255,255,0.022)";
    ctx.fillRect(x, y, w, h);
    ctx.fillStyle = accentColor;
    ctx.fillRect(x, y, 3, h);
    ctx.restore();
  }

  // ── Phone readability type scale (this page only) ──────────────────────────
  // Card heights are fixed (280 / 280 / 358), so rows grow 30→38px (36 in the
  // Team Comparison table) and type 14–15→20–22px within that budget.
  const TITLE_H    = 36;
  const HERO_H     = 84;
  const ROW_H_MET  = 38;
  const VALUE_RAIL = 660;   // value right edge ≤ 660px from card left

  function drawCardTitle(x: number, y: number, w: number, label: string, accentColor: string): number {
    ctx.save();
    ctx.fillStyle = accentColor;
    ctx.font = "bold 20px sans-serif";
    ctx.textBaseline = "middle";
    ctx.textAlign = "left";
    ctx.fillText(label.toUpperCase(), x + 16, y + (TITLE_H - 2) / 2);
    ctx.strokeStyle = "rgba(255,255,255,0.07)";
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(x + 4, y + TITLE_H - 2);
    ctx.lineTo(x + w, y + TITLE_H - 2);
    ctx.stroke();
    ctx.restore();
    return y + TITLE_H;
  }

  /** Large hero metric — primary value (50 px bold) + descriptor below.
   *  Returns cy after the block (HERO_H px consumed). */
  function drawHeroMetric(
    x: number, cy: number, value: string, label: string, valueColor: string,
  ): number {
    ctx.save();
    ctx.textBaseline = "alphabetic";
    ctx.textAlign = "left";
    ctx.fillStyle = valueColor;
    ctx.font = "bold 50px sans-serif";
    ctx.fillText(value, x + 20, cy + 50);
    ctx.fillStyle = "#94a3b8";
    setFittedFont(ctx, label.toUpperCase(), L_COL_W - 40, 17, 14);
    ctx.fillText(label.toUpperCase(), x + 20, cy + 74);
    ctx.restore();
    return cy + HERO_H;
  }

  /** Metric row — label left, value near the label (VALUE_RAIL). Returns cy after the row. */
  function drawMetricRow(
    x: number, cy: number, w: number,
    label: string, value: string, valueColor: string, isAlt: boolean,
  ): number {
    const ROW_H = ROW_H_MET;
    if (isAlt) {
      ctx.fillStyle = "rgba(255,255,255,0.025)";
      ctx.fillRect(x + 4, cy, w - 4, ROW_H);
    }
    const mid = cy + ROW_H / 2;
    const valueRight = x + Math.min(w, VALUE_RAIL) - 14;
    ctx.font = "bold 22px sans-serif";
    const valueW = ctx.measureText(value).width;
    ctx.fillStyle = "#94a3b8";
    ctx.textBaseline = "middle";
    ctx.textAlign = "left";
    setFittedFont(ctx, label, valueRight - valueW - 24 - (x + 16), 20, 16);
    ctx.fillText(label, x + 16, mid);
    ctx.fillStyle = valueColor;
    ctx.font = "bold 22px sans-serif";
    ctx.textAlign = "right";
    ctx.fillText(value, valueRight, mid);
    return cy + ROW_H;
  }

  /** Insight sentence, word-wrapped (up to 3 lines at 19px; previously one
   *  line truncated with an ellipsis). Returns cy after the last line. */
  function drawInsightLine(
    x: number, cy: number, w: number, text: string, textColor: string,
  ): number {
    ctx.save();
    ctx.fillStyle = textColor;
    ctx.font = "italic 19px sans-serif";
    ctx.textBaseline = "top";
    ctx.textAlign = "left";
    const maxW = w - 32;  // 16 px margin each side
    const LINE_H = 24;
    const lines = wrapText(ctx, text, maxW);
    if (lines.length > 3) {
      // Safety net only: keep the card within its height.
      lines.length = 3;
      let last = lines[2];
      while (last.length > 0 && ctx.measureText(last + "…").width > maxW) last = last.slice(0, -1);
      lines[2] = last + "…";
    }
    lines.forEach((line, li) => ctx.fillText(line, x + 16, cy + li * LINE_H));
    ctx.restore();
    return cy + lines.length * LINE_H;
  }

  /** Flag chip — filled rect + bold label. Returns x after the chip + gap (8 px). */
  function drawFlagChip(
    x: number, cy: number,
    label: string, bgColor: string, textColor: string,
  ): number {
    ctx.save();
    ctx.font = "bold 16px sans-serif";
    const tw    = ctx.measureText(label).width;
    const chipW = tw + 20;
    const chipH = 30;
    ctx.fillStyle = bgColor;
    ctx.fillRect(x, cy, chipW, chipH);
    ctx.fillStyle = textColor;
    ctx.textBaseline = "middle";
    ctx.textAlign = "left";
    ctx.fillText(label, x + 10, cy + chipH / 2);
    ctx.restore();
    return x + chipW + 8;
  }

  // ── Empty state ────────────────────────────────────────────────────────────
  if (analysis.totalEventsAnalysed === 0) {
    ctx.fillStyle = "#94a3b8";
    ctx.font = "22px sans-serif";
    ctx.textBaseline = "middle";
    ctx.textAlign = "center";
    ctx.fillText("No match data recorded", CANVAS_W / 2, CANVAS_H / 2);
    return canvas;
  }

  // ── Card geometry ──────────────────────────────────────────────────────────
  // Each column: top card 280 px, mid card 280 px, bottom card fills remainder.
  const CARD_H_TOP = 280;
  const CARD_H_MID = 280;
  const CARD_H_BOT = CONTENT_BOT - CONTENT_TOP
    - CARD_H_TOP - CARD_GAP
    - CARD_H_MID - CARD_GAP;  // = 958 − 280 − 20 − 280 − 20 = 358

  const card1Y = CONTENT_TOP;
  const card2Y = card1Y + CARD_H_TOP + CARD_GAP;
  const card3Y = card2Y + CARD_H_MID + CARD_GAP;

  // ── LEFT — CARD 1: RESTART PLATFORM ──────────────────────────────────────
  drawCardBg(L_COL_X, card1Y, L_COL_W, CARD_H_TOP, "#22d3ee");
  let cy = drawCardTitle(L_COL_X, card1Y, L_COL_W, `${koLabel(sport)} Platform`, "#22d3ee");
  cy = drawHeroMetric(
    L_COL_X, cy,
    koTotal > 0 ? `${koWinPct}%` : "—",
    `${restartMetricLabel("restartShare", sport)}  (${koWon} won of ${koTotal} total)`,
    "#22d3ee",
  );
  cy = drawMetricRow(L_COL_X, cy, L_COL_W, `${koLabel(sport)} wins → origin score`,             `${koConvPct}%`, "#34d399", false);
  cy = drawMetricRow(L_COL_X, cy, L_COL_W, `${koLabel(sport)} losses → origin score against`,   `${koExpPct}%`, "#fb7185", true);
  {
    const netColor = koNetAdv > 0 ? "#34d399" : koNetAdv < 0 ? "#fb7185" : "#94a3b8";
    const netStr   = koNetAdv === 0 ? "0 %pt" : (koNetAdv > 0 ? `+${koNetAdv} %pt` : `${koNetAdv} %pt`);
    drawMetricRow(L_COL_X, cy, L_COL_W, `Net ${koLabelLC(sport)} advantage (%pt)`, netStr, netColor, false);
  }

  // ── LEFT — CARD 2: TURNOVER BATTLE ────────────────────────────────────────
  drawCardBg(L_COL_X, card2Y, L_COL_W, CARD_H_MID, "#a78bfa");
  cy = drawCardTitle(L_COL_X, card2Y, L_COL_W, "Turnover Battle", "#a78bfa");
  cy = drawHeroMetric(
    L_COL_X, cy,
    tvTotal > 0 ? `${tvWinPct}%` : "—",
    `Turnover Share  (${tvWon} won of ${tvTotal} total)`,
    "#a78bfa",
  );
  cy = drawMetricRow(L_COL_X, cy, L_COL_W, "Turnover wins → origin score",             `${tvConvPct}%`, "#34d399", false);
  cy = drawMetricRow(L_COL_X, cy, L_COL_W, "Turnover wins → shot, no score",   `${tvShotOnly}%`, "#fbbf24", true);
  drawMetricRow(L_COL_X, cy, L_COL_W, "Turnover losses → origin score against", `${tvDefExp}%`, "#fb7185", false);

  // ── LEFT — CARD 3: MATCH INTELLIGENCE ─────────────────────────────────────
  drawCardBg(L_COL_X, card3Y, L_COL_W, CARD_H_BOT, "#f59e0b");
  cy = drawCardTitle(L_COL_X, card3Y, L_COL_W, "Match Intelligence", "#f59e0b");
  cy += 10;

  // Deterministic insight sentences — each filled from match numbers only.
  const insights: Array<{ text: string }> = [];

  if (koTotal > 0) {
    if (koWinPct >= 55) {
      insights.push({ text: `${truncTeam(homeTeam, 16)} held ${koWinPct}% Restart Share (${koWon} of ${koTotal}) — ${koConvPct}% produced restart-origin point value (${fmtRestartOriginScoredFor(analysis, sport)}).` });
    } else if (koWinPct < 45) {
      insights.push({ text: `${truncTeam(homeTeam, 16)} held only ${koWinPct}% Restart Share (${koWon} of ${koTotal}); ${koExpPct}% of ${truncTeam(awayTeam, 16)}'s wins produced restart-origin point value (${fmtRestartOriginScoredOpp(analysis, sport)}).` });
    } else {
      insights.push({ text: `Balanced ${koLabelLC(sport)} contest — ${truncTeam(homeTeam, 16)} held ${koWinPct}% Restart Share; ${koConvPct}% of wins produced restart-origin point value (${fmtRestartOriginScoredFor(analysis, sport)}).` });
    }
  }

  if (tvTotal > 0) {
    if (tvConvPct >= 35) {
      insights.push({ text: `${tvConvPct}% of ${truncTeam(homeTeam, 16)}'s won turnovers produced turnover-origin point value (${turnoverOriginDetail(analysis, "SCORED", sport)}).` });
    } else if (tvConvPct < 20 && tvWon > 0) {
      insights.push({ text: `${truncTeam(homeTeam, 16)} won ${tvWon}/${tvTotal} turnovers but only ${tvConvPct}% produced turnover-origin point value (${turnoverOriginDetail(analysis, "SCORED", sport)}).` });
    } else {
      insights.push({ text: `${truncTeam(homeTeam, 16)} won ${tvWinPct}% of turnovers (${tvConvPct}% origin point value); ${tvDefExp}% of ${truncTeam(awayTeam, 16)}'s wins produced turnover-origin point value (${turnoverOriginDetail(analysis, "CONCEDED", sport)}).` });
    }
  }

  const maxCons = Math.max(maxConsFor, maxConsOpp);
  if (maxCons >= 2) {
    const text = maxConsFor === maxConsOpp
      ? `${truncTeam(homeTeam, 16)} and ${truncTeam(awayTeam, 16)} each recorded a ${maxCons}-score unanswered run.`
      : `${maxConsFor > maxConsOpp ? truncTeam(homeTeam, 16) : truncTeam(awayTeam, 16)} recorded a ${maxCons}-score unanswered run.`;
    insights.push({ text });
  }

  const MAX_INSIGHTS = 4;
  for (let i = 0; i < Math.min(insights.length, MAX_INSIGHTS); i++) {
    cy = drawInsightLine(L_COL_X, cy, L_COL_W, insights[i].text, "#e2e8f0");
    cy += 10;
  }

  // Threshold chips — each names the recorded metric and threshold it marks,
  // anchored near the bottom of the card. No evaluative labels (no "Risk",
  // "Strength", "Clinical", "Control" — see the professional-language guard).
  // Chips flow onto a second row rather than running past the card edge.
  const chips: Array<[string, string, string]> = [];
  if (koWinPct >= 55)    chips.push([`${koLabel(sport)} Share ≥55%`, "rgba(34,211,238,0.15)",  "#22d3ee"]);
  if (koNetAdv < -10)    chips.push([`${koLabel(sport)} Net <−10%pt`, "rgba(251,113,133,0.15)", "#fb7185"]);
  if (tvConvPct >= 35)   chips.push(["Turnover Conversion ≥35%", "rgba(52,211,153,0.15)",  "#34d399"]);
  if (tvDefExp > 40)     chips.push(["Turnover Concession >40%", "rgba(251,113,133,0.15)", "#fb7185"]);
  if (maxConsFor >= 4)   chips.push([`${truncTeam(homeTeam, 12)} Run ≥4`, "rgba(34,211,238,0.15)",  "#22d3ee"]);
  if (maxConsOpp >= 4)   chips.push([`${truncTeam(awayTeam, 12)} Run ≥4`, "rgba(251,113,133,0.15)", "#fb7185"]);
  ctx.save();
  ctx.font = "bold 16px sans-serif";
  const chipRowRight = L_COL_X + L_COL_W - 16;
  const chipRows: Array<Array<[string, string, string]>> = [[]];
  {
    let rx = L_COL_X + 16;
    for (const chip of chips) {
      const cw = ctx.measureText(chip[0]).width + 20;
      if (rx + cw > chipRowRight && chipRows[chipRows.length - 1].length > 0) {
        chipRows.push([]);
        rx = L_COL_X + 16;
      }
      chipRows[chipRows.length - 1].push(chip);
      rx += cw + 8;
    }
  }
  ctx.restore();
  const CHIP_ROW_H = 36;
  const flagsY = Math.max(cy + 8, card3Y + CARD_H_BOT - 14 - chipRows.length * CHIP_ROW_H);
  chipRows.forEach((row, ri) => {
    let fx = L_COL_X + 16;
    for (const [label, bg, fg] of row) fx = drawFlagChip(fx, flagsY + ri * CHIP_ROW_H, label, bg, fg);
  });

  // ── RIGHT — CARD 1: SCORING RUNS ──────────────────────────────────────────
  drawCardBg(R_COL_X, card1Y, R_COL_W, CARD_H_TOP, "#22d3ee");
  let rcy = drawCardTitle(R_COL_X, card1Y, R_COL_W, "Scoring Runs", "#22d3ee");
  {
    const runAdvColor = runsFor > runsOpp ? "#22d3ee"
      : runsFor < runsOpp ? "#fb7185"
      : "#94a3b8";
    rcy = drawHeroMetric(
      R_COL_X, rcy,
      allRuns.length > 0 ? `${runsFor} / ${runsOpp}` : "—",
      `Scoring Runs  (runs of ≥2 consecutive scores)`,
      runAdvColor,
    );
  }
  rcy = drawMetricRow(R_COL_X, rcy, R_COL_W,
    `${truncTeam(homeTeam, 22)} longest burst`,
    longestFor > 0 ? `${longestFor} scores` : "—", "#22d3ee", false);
  rcy = drawMetricRow(R_COL_X, rcy, R_COL_W,
    `${truncTeam(awayTeam, 22)} longest burst`,
    longestOpp > 0 ? `${longestOpp} scores` : "—", "#fb7185", true);
  rcy = drawMetricRow(R_COL_X, rcy, R_COL_W,
    `${truncTeam(homeTeam, 22)} max consecutive`, `${maxConsFor}`, "#22d3ee", false);
  drawMetricRow(R_COL_X, rcy, R_COL_W,
    `${truncTeam(awayTeam, 22)} max consecutive`, `${maxConsOpp}`, "#fb7185", true);

  // ── RIGHT — CARD 2: CHAIN EFFICIENCY ──────────────────────────────────────
  drawCardBg(R_COL_X, card2Y, R_COL_W, CARD_H_MID, "#a78bfa");
  rcy = drawCardTitle(R_COL_X, card2Y, R_COL_W, "Chain Sequences", "#a78bfa");
  rcy = drawHeroMetric(
    R_COL_X, rcy,
    forRuleMatches,
    `${truncTeam(homeTeam, 22)} chain rule matches  (overlapping — not unique possessions)`,
    "#94a3b8",
  );
  rcy = drawMetricRow(R_COL_X, rcy, R_COL_W, `${koLabel(sport)} → score chains (rule match)`, `${koToScore}`, "#22d3ee", false);
  rcy = drawMetricRow(R_COL_X, rcy, R_COL_W, "Turnover → score chains (rule match)",   `${tvToScore}`,  "#a78bfa", true);
  drawMetricRow(R_COL_X, rcy, R_COL_W, "Placed ball → goal chains (rule match)",       `${freeToGoal}`, "#fbbf24", false);

  // ── RIGHT — CARD 3: TEAM COMPARISON ───────────────────────────────────────
  drawCardBg(R_COL_X, card3Y, R_COL_W, CARD_H_BOT, "#34d399");
  rcy = drawCardTitle(R_COL_X, card3Y, R_COL_W, "Team Comparison", "#34d399");
  rcy += 12;

  // Two value columns: FOR (home) and OPP (away)
  // Value columns brought nearer the labels (were at 70% / 88% of the card).
  const FOR_X = R_COL_X + Math.round(R_COL_W * 0.48);  // centre of FOR value
  const OPP_X = R_COL_X + Math.round(R_COL_W * 0.68);  // centre of OPP value
  const CMP_HDR_H = 30;

  // Column header strip
  ctx.fillStyle = "rgba(255,255,255,0.06)";
  ctx.fillRect(R_COL_X + 4, rcy, R_COL_W - 4, CMP_HDR_H);
  ctx.fillStyle = "#94a3b8";
  ctx.font = "bold 17px sans-serif";
  ctx.textBaseline = "middle";
  ctx.textAlign = "left";
  ctx.fillText("METRIC", R_COL_X + 16, rcy + CMP_HDR_H / 2);
  ctx.textAlign = "center";
  ctx.fillText(truncTeam(homeTeam, 10), FOR_X, rcy + CMP_HDR_H / 2);
  ctx.fillText(truncTeam(awayTeam, 10), OPP_X, rcy + CMP_HDR_H / 2);
  rcy += CMP_HDR_H;

  const summaryRows: Array<{
    label: string;
    forVal: string;
    oppVal: string;
    forColor: string;
    oppColor: string;
  }> = [
    {
      label:    restartMetricLabel("restartShare", sport),
      forVal:   `${koWinPct}%`,
      oppVal:   koTotal > 0 ? `${100 - koWinPct}%` : "—",
      forColor: koWinPct >= 50 ? "#22d3ee" : "#94a3b8",
      oppColor: koTotal > 0 && koWinPct < 50 ? "#fb7185" : "#94a3b8",
    },
    {
      label:    "Turnover conversion rate",
      forVal:   `${tvConvPct}%`,
      oppVal:   `${tvDefExp}%`,
      forColor: tvConvPct >= 30 ? "#34d399" : "#94a3b8",
      oppColor: tvDefExp > 35 ? "#fb7185" : "#94a3b8",
    },
    {
      label:    "Longest scoring run",
      forVal:   `${longestFor}`,
      oppVal:   `${longestOpp}`,
      forColor: longestFor >= longestOpp ? "#22d3ee" : "#94a3b8",
      oppColor: longestOpp > longestFor  ? "#fb7185" : "#94a3b8",
    },
    // Home-side rule matches only. The opposition figure is not shown: the
    // rules cannot see every opposition win, so it is not a fair comparison.
    {
      label:    "Chain rule matches",
      forVal:   forRuleMatches,
      oppVal:   "—",
      forColor: "#94a3b8",
      oppColor: "#94a3b8",
    },
    // Discipline — plain fact, not a comparison: both columns share the same
    // sanction colour rather than the "win/lose" cyan/pink used above.
    {
      label:    "Yellow cards",
      forVal:   `${forDiscipline.yellowCards}`,
      oppVal:   `${oppDiscipline.yellowCards}`,
      forColor: "#facc15",
      oppColor: "#facc15",
    },
    // No sin-bin row for a sport without the sanction — unless sin bins were recorded (kept, never hidden).
    ...(sportHasSinBin(sport) || forDiscipline.sinBins > 0 || oppDiscipline.sinBins > 0 ? [{
      label:    "Sin bins",
      forVal:   `${forDiscipline.sinBins}`,
      oppVal:   `${oppDiscipline.sinBins}`,
      forColor: "#fb923c",
      oppColor: "#fb923c",
    }] : []),
    {
      label:    "Red cards",
      forVal:   `${forDiscipline.redCards}`,
      oppVal:   `${oppDiscipline.redCards}`,
      forColor: "#dc2626",
      oppColor: "#dc2626",
    },
  ];

  summaryRows.forEach((row, i) => {
    const ROW_H = 36;
    if (i % 2 === 1) {
      ctx.fillStyle = "rgba(255,255,255,0.025)";
      ctx.fillRect(R_COL_X + 4, rcy, R_COL_W - 4, ROW_H);
    }
    const mid = rcy + ROW_H / 2;
    ctx.fillStyle = "#94a3b8";
    ctx.textBaseline = "middle";
    ctx.textAlign = "left";
    setFittedFont(ctx, row.label, FOR_X - 60 - (R_COL_X + 16), 20, 16);
    ctx.fillText(row.label, R_COL_X + 16, mid);
    ctx.font = "bold 22px sans-serif";
    ctx.textAlign = "center";
    ctx.fillStyle = row.forColor;
    ctx.fillText(row.forVal, FOR_X, mid);
    ctx.fillStyle = row.oppColor;
    ctx.fillText(row.oppVal, OPP_X, mid);
    rcy += ROW_H;
  });
  // rcy holds final y after last row; no further content in this card

  return canvas;
}

// ─── Match Markers page ───────────────────────────────────────────────

/**
 * Match Markers — a list of deterministic, factual, threshold-triggered
 * observations about the match (renamed from "Tactical Review Guide": the
 * old name implied a coaching-review checklist, which this page is not).
 *
 * Calls deriveReviewPrompts() to obtain up to 10 deterministic, threshold-based
 * observations, then renders them as a vertical list of full-width strips.
 *
 * Layout (1920×1080):
 *   Row 1 (y 86–122):  Category summary chips (count per category)
 *   Rows 2–11:         One marker strip per observation (h=64, gap=10)
 *
 * Each strip:
 *   [4 px category-colour accent bar] [category chip] [marker text]
 *
 * All observations from deriveReviewPrompts() are guaranteed to be:
 *   - A bare fact the recorded events and chain calculations can prove
 *   - Traceable to a specific metric via evidenceTag
 *   - Free of recommendations, coaching advice, or judgement of quality
 *
 * No ctx.roundRect() — uses ctx.fillRect() throughout (Safari < 15.4 safe).
 * Empty state: "No recorded patterns met the minimum sample."
 */
export function makeTacticalReviewGuidePage(
  report: MatchReport<PdfExportEvent>,
  homeTeam: string,
  awayTeam: string,
  pageNum: number,
  totalPages: number,
  sport: PitchSport = "gaelic",
  halfCoverage: HalfCoverage | null = null,
): HTMLCanvasElement {
  const analysis = report.chain;
  const canvas = document.createElement("canvas");
  canvas.width  = CANVAS_W;
  canvas.height = CANVAS_H;
  const ctx2d = canvas.getContext("2d");
  if (!ctx2d) return canvas;
  const ctx: CanvasRenderingContext2D = ctx2d;

  fillDarkBg(ctx);
  drawTopAccentBar(ctx);
  drawPageHeader(ctx, "Match Markers", `${homeTeam} v ${awayTeam}`, pageNum, totalPages);
  drawEventCountFooter(ctx, analysis.totalEventsAnalysed);

  const prompts = deriveReviewPrompts(analysis, homeTeam, awayTeam, sport, halfCoverage);

  // ── Empty state ────────────────────────────────────────────────────────────
  if (prompts.length === 0) {
    ctx.fillStyle = "#94a3b8";
    ctx.font = "22px sans-serif";
    ctx.textBaseline = "middle";
    ctx.textAlign = "center";
    ctx.fillText(
      "No recorded patterns met the minimum sample.",
      CANVAS_W / 2, CANVAS_H / 2,
    );
    return canvas;
  }

  // ── Layout constants ───────────────────────────────────────────────────────
  const CONTENT_TOP  = 86;
  const STRIP_X      = 24;
  const STRIP_W      = CANVAS_W - 48;   // 1872 px  (24 px margin each side)
  // Phone readability: strips 64→80px so prompts can run to 24px (or wrap
  // onto two lines at ≥20px). MAX_PROMPTS = 10 → last strip ends at y≈1042.
  const STRIP_H      = 80;
  const STRIP_GAP    = 10;
  const SUMMARY_H    = 40;
  const SUMMARY_GAP  = 16;

  // ── Category helpers ───────────────────────────────────────────────────────

  function categoryColor(cat: ReviewPromptCategory): string {
    switch (cat) {
      case "KICKOUT":  return "#22d3ee";
      case "TURNOVER": return "#a78bfa";
      case "MOMENTUM": return "#fbbf24";
      case "CHAIN":    return "#34d399";
      case "GENERAL":  return "#94a3b8";
    }
  }

  function categoryBgColor(cat: ReviewPromptCategory): string {
    switch (cat) {
      case "KICKOUT":  return "rgba(34,211,238,0.15)";
      case "TURNOVER": return "rgba(167,139,250,0.15)";
      case "MOMENTUM": return "rgba(251,191,36,0.15)";
      case "CHAIN":    return "rgba(52,211,153,0.15)";
      case "GENERAL":  return "rgba(148,163,184,0.15)";
    }
  }

  // ── Summary chip row ───────────────────────────────────────────────────────
  // Shows count per category before the prompt list.

  const ORDERED_CATS: readonly ReviewPromptCategory[] = [
    "KICKOUT", "TURNOVER", "MOMENTUM", "CHAIN", "GENERAL",
  ];
  const countByCategory = new Map<ReviewPromptCategory, number>();
  for (const p of prompts) {
    countByCategory.set(p.category, (countByCategory.get(p.category) ?? 0) + 1);
  }

  let cx = STRIP_X;
  const summaryY = CONTENT_TOP;
  ctx.font = "bold 18px sans-serif";
  for (const cat of ORDERED_CATS) {
    const count = countByCategory.get(cat) ?? 0;
    if (count === 0) continue;
    const label  = `${cat === "KICKOUT" ? koLabelUC(sport) : cat}  ${count}`;
    const tw     = ctx.measureText(label).width;
    const chipW  = tw + 22;
    ctx.fillStyle = categoryBgColor(cat);
    ctx.fillRect(cx, summaryY, chipW, SUMMARY_H);
    ctx.fillStyle = categoryColor(cat);
    ctx.textBaseline = "middle";
    ctx.textAlign = "left";
    ctx.fillText(label, cx + 11, summaryY + SUMMARY_H / 2);
    cx += chipW + 12;
  }

  // ── Prompt strip renderer ──────────────────────────────────────────────────

  function drawPromptStrip(p: ReviewPrompt, stripY: number): void {
    const catColor = categoryColor(p.category);
    const catBg    = categoryBgColor(p.category);

    // Background panel
    ctx.fillStyle = "rgba(255,255,255,0.022)";
    ctx.fillRect(STRIP_X + 4, stripY, STRIP_W - 4, STRIP_H);

    // Left category accent bar
    ctx.fillStyle = catColor;
    ctx.fillRect(STRIP_X, stripY, 4, STRIP_H);

    // Vertical centre of the strip
    const ROW1_Y = stripY + STRIP_H / 2;

    // Category chip (left, vertically centred)
    ctx.font = "bold 17px sans-serif";
    const chipLabel = p.category === "KICKOUT" ? koLabelUC(sport) : p.category;
    const chipTW    = ctx.measureText(chipLabel).width;
    const chipW     = chipTW + 22;
    const CHIP_X    = STRIP_X + 14;
    const CHIP_H    = 30;
    const CHIP_TOP  = ROW1_Y - CHIP_H / 2;
    ctx.fillStyle = catBg;
    ctx.fillRect(CHIP_X, CHIP_TOP, chipW, CHIP_H);
    ctx.fillStyle = catColor;
    ctx.textBaseline = "middle";
    ctx.textAlign = "left";
    ctx.fillText(chipLabel, CHIP_X + 11, ROW1_Y);

    // Prompt text (row 1, after chip)
    const TEXT_X    = CHIP_X + chipW + 14;
    const MAX_TW    = STRIP_X + STRIP_W - TEXT_X - 14;  // right margin
    ctx.fillStyle = "#e2e8f0";
    ctx.textBaseline = "middle";
    ctx.textAlign = "left";
    // One line at up to 24px; otherwise two wrapped lines at 20px. Only a
    // third line's worth of overflow (not expected) is truncated with "…".
    setFittedFont(ctx, p.text, MAX_TW, 24, 20);
    if (ctx.measureText(p.text).width <= MAX_TW) {
      ctx.fillText(p.text, TEXT_X, ROW1_Y);
    } else {
      const lines = wrapText(ctx, p.text, MAX_TW);
      let second = lines.slice(1).join(" ");
      if (ctx.measureText(second).width > MAX_TW) {
        while (second.length > 0 && ctx.measureText(second + "…").width > MAX_TW) second = second.slice(0, -1);
        second += "…";
      }
      ctx.fillText(lines[0], TEXT_X, ROW1_Y - 13);
      ctx.fillText(second, TEXT_X, ROW1_Y + 13);
    }

  }

  // ── Render all strips ──────────────────────────────────────────────────────

  const stripStartY = CONTENT_TOP + SUMMARY_H + SUMMARY_GAP;
  prompts.forEach((p, i) => {
    const stripY = stripStartY + i * (STRIP_H + STRIP_GAP);
    drawPromptStrip(p, stripY);
  });

  return canvas;
}

// ─── Shared card-drawing helpers (Opposition Facts / Opposition Origin) ───────

function oppDrawCardBg(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, accentColor: string): void {
  ctx.save();
  ctx.fillStyle = "rgba(255,255,255,0.022)";
  ctx.fillRect(x, y, w, h);
  ctx.fillStyle = accentColor;
  ctx.fillRect(x, y, 3, h);
  ctx.restore();
}

/**
 * Type scale for the shared opposition card helpers. COMPACT is the original
 * geometry (Opposition Origin & Chain Analysis still uses it); READABLE is the
 * phone-readability scale used by the Opposition Facts page.
 */
type OppTypeScale = {
  titlePx: number; titleH: number;
  heroPx: number; heroLabelPx: number; heroLabelColor: string; heroH: number;
  rowH: number; labelPx: number; valuePx: number;
  /** Max distance from card left to the value's right edge (keeps values near labels). */
  valueRailW: number | null;
};
const OPP_TYPE_COMPACT: OppTypeScale = {
  titlePx: 15, titleH: 30,
  heroPx: 42, heroLabelPx: 13, heroLabelColor: "#64748b", heroH: 76,
  rowH: 30, labelPx: 14, valuePx: 15, valueRailW: null,
};
const OPP_TYPE_READABLE: OppTypeScale = {
  titlePx: 22, titleH: 44,
  heroPx: 64, heroLabelPx: 18, heroLabelColor: "#94a3b8", heroH: 112,
  rowH: 52, labelPx: 24, valuePx: 26, valueRailW: 680,
};

function oppDrawCardTitle(
  ctx: CanvasRenderingContext2D, x: number, y: number, w: number, label: string, accentColor: string,
  t: OppTypeScale = OPP_TYPE_COMPACT,
): number {
  ctx.save();
  ctx.fillStyle = accentColor;
  ctx.font = `bold ${t.titlePx}px sans-serif`;
  ctx.textBaseline = "middle";
  ctx.textAlign = "left";
  ctx.fillText(label.toUpperCase(), x + 16, y + (t.titleH - 2) / 2);
  ctx.strokeStyle = "rgba(255,255,255,0.07)";
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(x + 4, y + t.titleH - 2);
  ctx.lineTo(x + w, y + t.titleH - 2);
  ctx.stroke();
  ctx.restore();
  return y + t.titleH;
}

/** Large hero value + small descriptor below. Returns cy + heroH (76 compact). */
function oppDrawHeroStat(
  ctx: CanvasRenderingContext2D, x: number, cy: number, value: string, label: string, valueColor: string,
  t: OppTypeScale = OPP_TYPE_COMPACT,
): number {
  const k = t.heroH / 76;
  ctx.save();
  ctx.textBaseline = "alphabetic";
  ctx.textAlign = "left";
  ctx.fillStyle = valueColor;
  ctx.font = `bold ${t.heroPx}px sans-serif`;
  ctx.fillText(value, x + 20, cy + Math.round(46 * k));
  ctx.fillStyle = t.heroLabelColor;
  ctx.font = `${t.heroLabelPx}px sans-serif`;
  ctx.fillText(label.toUpperCase(), x + 20, cy + Math.round(63 * k) + (t.heroLabelPx - 13));
  ctx.restore();
  return cy + t.heroH;
}

/** Label/value row. Returns cy + rowH (30 compact). */
function oppDrawMetricRow(
  ctx: CanvasRenderingContext2D, x: number, cy: number, w: number,
  label: string, value: string, valueColor: string, isAlt: boolean,
  t: OppTypeScale = OPP_TYPE_COMPACT,
): number {
  const ROW_H = t.rowH;
  if (isAlt) {
    ctx.fillStyle = "rgba(255,255,255,0.025)";
    ctx.fillRect(x + 4, cy, w - 4, ROW_H);
  }
  const mid = cy + ROW_H / 2;
  const valueRight = x + (t.valueRailW !== null ? Math.min(w, t.valueRailW) : w) - 14;
  ctx.font = `bold ${t.valuePx}px sans-serif`;
  const valueW = ctx.measureText(value).width;
  ctx.fillStyle = "#94a3b8";
  ctx.textBaseline = "middle";
  ctx.textAlign = "left";
  if (t.valueRailW !== null) {
    setFittedFont(ctx, label, valueRight - valueW - 24 - (x + 16), t.labelPx, Math.min(t.labelPx, 18));
  } else {
    ctx.font = `${t.labelPx}px sans-serif`;
  }
  ctx.fillText(label, x + 16, mid);
  ctx.fillStyle = valueColor;
  ctx.font = `bold ${t.valuePx}px sans-serif`;
  ctx.textAlign = "right";
  ctx.fillText(value, valueRight, mid);
  return cy + ROW_H;
}

// ─── Opposition Facts page (Part 1/2 — Match Facts / Possession Facts) ────────

/**
 * Opposition Facts — the opposition's scoring profile, restart share, and
 * turnover count. PROVENANCE: match-fact + possession-fact only.
 *
 * Everything the old Opposition Snapshot's Restart/Turnover Threat cards
 * derived from analysis.byRule (KICKOUT_TO_SCORE, TURNOVER_TO_SCORE, etc.) or
 * tv.lostAllowedScore is chain-origin and lives on Opposition Origin & Chain
 * Threat (Part 3) instead — see makeOppositionOriginPage below. Restart
 * Share itself stays here: it's the immediate outcome of the kickout event,
 * a possession-fact, not a forward chain result.
 */
const OPPOSITION_FACTS_LABELS = [
  "Score", "1st/2nd Half", "Goals", "Points", "Score Conversion", "Score Zone",
  "Restart Share", "Turnovers Gifted",
] as const;

/**
 * "Score zone (avg position)" on Opposition Facts — the channel the
 * opposition's scores came from, read from THEIR attacking direction.
 *
 * Channels run across the pitch width (ny), not its length (nx). Each score
 * is first rotated into the opposition's own attacking frame for its half
 * (toTeamRelativeZoneEvent, "OPP" perspective), so the ends swapping at
 * half-time never mixes their left with their right. In that frame high ny
 * is the attacker's Right channel — the same convention ZONE_MAP_V1_NINE_GRID
 * uses. "—" when no opposition score has a recorded position.
 */
export function deriveOppositionScoreChannel(
  events: readonly PdfExportEvent[],
  homeAttackingDirection: AttackingDirection = "RIGHT",
): "Left Channel" | "Right Channel" | "Central" | "—" {
  const oppScoreEvts = events.filter(
    (e) => e.teamSide === "OPP" && PDF_KIND_SETS.SCORES.has(e.kind) && isFinite(e.ny),
  );
  if (oppScoreEvts.length === 0) return "—";
  const avgNy = oppScoreEvts.reduce(
    (sum, e) => sum + toTeamRelativeZoneEvent(e, homeAttackingDirection, "OPP").ny,
    0,
  ) / oppScoreEvts.length;
  return avgNy < 0.35 ? "Left Channel" : avgNy > 0.65 ? "Right Channel" : "Central";
}

export function buildOppositionFactsRows(): ProvenanceRow[] {
  return [
    ...OPPOSITION_FACTS_LABELS.filter((l) => l !== "Restart Share").map((label) => ({ label, provenance: "match-fact" as const })),
    { label: "Restart Share", provenance: "possession-fact" as const },
  ];
}

/** Opposition Facts content as display strings — the same values and labels the page
 *  has always printed, gathered once so the A4 page and the original page share them. */
export type OppositionFactsContent = {
  eventsAnalysed: number;
  scoring: { title: string; empty: boolean; hero: string; heroLabel: string; rows: { label: string; value: string; muted?: boolean }[] };
  restart: { title: string; empty: boolean; emptyText: string; hero: string; heroLabel: string; row: { label: string; value: string } };
  turnovers: { title: string; empty: boolean; hero: string; heroLabel: string };
};
export function buildOppositionFactsContent(
  events: readonly PdfExportEvent[],
  report: MatchReport<PdfExportEvent>,
  awayTeam: string,
  sport: PitchSport = "gaelic",
  homeAttackingDirection: AttackingDirection = "RIGHT",
): OppositionFactsContent {
  const analysis = report.chain;
  const oppScore   = scoreFromEvents(events.filter((e) => e.teamSide === "OPP"));
  const oppScore1H = scoreFromEvents(events.filter((e) => e.teamSide === "OPP" && e.period === "1H"));
  const oppScore2H = scoreFromEvents(events.filter((e) => e.teamSide === "OPP" && e.period === "2H"));
  const oppShotsAll = events.filter((e) => e.teamSide === "OPP" && PDF_KIND_SETS.SHOTS.has(e.kind)).length;
  const oppScoreConversion = viewShootingConversionPct(report, "OPP");
  const scoreZoneLabel = deriveOppositionScoreChannel(events, homeAttackingDirection);
  const ko = analysis.kickouts;
  const oppRestartShare = viewRestartShareOpposition(report);
  const tvLost = analysis.turnovers.lost;
  return {
    eventsAnalysed: analysis.totalEventsAnalysed,
    scoring: {
      title: `${truncTeam(awayTeam, 20)} — Scoring Profile`, empty: oppScore.total === 0,
      hero: fmtScore(oppScore), heroLabel: "Full match score line",
      rows: [
        { label: "1st Half", value: fmtScore(oppScore1H) },
        { label: "2nd Half", value: fmtScore(oppScore2H) },
        { label: "Goals", value: String(oppScore.goals) },
        { label: sport === "camogie" ? "Points (incl. frees & sideline 2-pointers)" : isPuck(sport) ? "Points (incl. frees)" : "Points (incl. frees & 2-pointers)", value: String(oppScore.points) },
        { label: "Score Conversion", value: oppShotsAll > 0 ? `${oppScoreConversion}%` : "—" },
        { label: "Score zone (avg position)", value: scoreZoneLabel, muted: true },
      ],
    },
    restart: {
      title: `${koLabelPlural(sport)} — Restart Share`, empty: ko.total === 0, emptyText: `No ${koLabelLC(sport)} data recorded`,
      hero: `${oppRestartShare.pct}%`, heroLabel: "OPP restart share",
      row: { label: `${restartMetricLabel("restartShare", sport)} won by OPP`, value: `${oppRestartShare.num} of ${ko.total}` },
    },
    turnovers: { title: "Turnovers Gifted", empty: tvLost === 0, hero: String(tvLost), heroLabel: "Turnovers gifted to opposition" },
  };
}

export function makeOppositionFactsPage(
  events: readonly PdfExportEvent[],
  report: MatchReport<PdfExportEvent>,
  homeTeam: string,
  awayTeam: string,
  pageNum: number,
  totalPages: number,
  sport: PitchSport = "gaelic",
  homeAttackingDirection: AttackingDirection = "RIGHT",
): HTMLCanvasElement {
  const analysis = report.chain;
  const canvas = document.createElement("canvas");
  canvas.width  = CANVAS_W;
  canvas.height = CANVAS_H;
  const ctx2d = canvas.getContext("2d");
  if (!ctx2d) return canvas;
  const ctx: CanvasRenderingContext2D = ctx2d;

  fillDarkBg(ctx);
  drawTopAccentBar(ctx);
  drawPageHeader(ctx, "Opposition Facts", `${homeTeam} v ${awayTeam}`, pageNum, totalPages);
  drawEventCountFooter(ctx, analysis.totalEventsAnalysed);

  const CONTENT_TOP = 86;
  const CONTENT_BOT = CANVAS_H - 36;
  const L_COL_X     = 24;
  const L_COL_W     = 928;
  const R_COL_X     = 968;
  const R_COL_W     = 928;
  const CARD_GAP    = 20;
  const OPP_ACCENT  = "#f87171";
  const CONTENT_H   = CONTENT_BOT - CONTENT_TOP;

  const oppScore   = scoreFromEvents(events.filter((e) => e.teamSide === "OPP"));
  const oppScore1H = scoreFromEvents(events.filter((e) => e.teamSide === "OPP" && e.period === "1H"));
  const oppScore2H = scoreFromEvents(events.filter((e) => e.teamSide === "OPP" && e.period === "2H"));
  const oppShotsAll = events.filter((e) => e.teamSide === "OPP" && PDF_KIND_SETS.SHOTS.has(e.kind)).length;
  const oppScoreConversion = viewShootingConversionPct(report, "OPP");

  const scoreZoneLabel = deriveOppositionScoreChannel(events, homeAttackingDirection);

  const ko = analysis.kickouts;
  const oppRestartShare = viewRestartShareOpposition(report);
  const koOppWon = oppRestartShare.num;
  const koOppWinPct = oppRestartShare.pct;

  const tv = analysis.turnovers;
  const tvLost = tv.lost;

  if (analysis.totalEventsAnalysed === 0) {
    ctx.fillStyle = "#94a3b8";
    ctx.font = "22px sans-serif";
    ctx.textBaseline = "middle";
    ctx.textAlign = "center";
    ctx.fillText("No match data recorded", CANVAS_W / 2, CANVAS_H / 2);
    return canvas;
  }

  // ── LEFT: Scoring Profile (full column height) ─────────────────────────────
  oppDrawCardBg(ctx, L_COL_X, CONTENT_TOP, L_COL_W, CONTENT_H, OPP_ACCENT);
  let cy = oppDrawCardTitle(ctx, L_COL_X, CONTENT_TOP, L_COL_W, `${truncTeam(awayTeam, 20)} — Scoring Profile`, OPP_ACCENT, OPP_TYPE_READABLE);
  if (oppScore.total === 0) {
    ctx.fillStyle = "#94a3b8";
    ctx.font = "22px sans-serif";
    ctx.textBaseline = "middle";
    ctx.textAlign = "center";
    ctx.fillText("No opposition scores recorded", L_COL_X + L_COL_W / 2, CONTENT_TOP + CONTENT_H / 2);
  } else {
    cy = oppDrawHeroStat(ctx, L_COL_X, cy, fmtScore(oppScore), "Full match score line", OPP_ACCENT, OPP_TYPE_READABLE);
    cy = oppDrawMetricRow(ctx, L_COL_X, cy, L_COL_W, "1st Half", fmtScore(oppScore1H), "#f8fafc", false, OPP_TYPE_READABLE);
    cy = oppDrawMetricRow(ctx, L_COL_X, cy, L_COL_W, "2nd Half", fmtScore(oppScore2H), "#f8fafc", true, OPP_TYPE_READABLE);
    cy = oppDrawMetricRow(ctx, L_COL_X, cy, L_COL_W, "Goals", String(oppScore.goals), "#f8fafc", false, OPP_TYPE_READABLE);
    cy = oppDrawMetricRow(ctx, L_COL_X, cy, L_COL_W, sport === "camogie" ? "Points (incl. frees & sideline 2-pointers)" : isPuck(sport) ? "Points (incl. frees)" : "Points (incl. frees & 2-pointers)", String(oppScore.points), "#f8fafc", true, OPP_TYPE_READABLE);
    cy = oppDrawMetricRow(ctx, L_COL_X, cy, L_COL_W, "Score Conversion", oppShotsAll > 0 ? `${oppScoreConversion}%` : "—", "#f8fafc", false, OPP_TYPE_READABLE);
    oppDrawMetricRow(ctx, L_COL_X, cy, L_COL_W, "Score zone (avg position)", scoreZoneLabel, "#94a3b8", true, OPP_TYPE_READABLE);
  }

  // ── RIGHT CARD 1: Restart Share (possession-fact) ───────────────────────────
  const R_CARD_H_1 = Math.round((CONTENT_H - CARD_GAP) * 0.46);
  const R_CARD_H_2 = CONTENT_H - CARD_GAP - R_CARD_H_1;
  const rCard1Y = CONTENT_TOP;
  const rCard2Y = rCard1Y + R_CARD_H_1 + CARD_GAP;

  oppDrawCardBg(ctx, R_COL_X, rCard1Y, R_COL_W, R_CARD_H_1, "#fbbf24");
  cy = oppDrawCardTitle(ctx, R_COL_X, rCard1Y, R_COL_W, `${koLabelPlural(sport)} — Restart Share`, "#fbbf24", OPP_TYPE_READABLE);
  if (ko.total === 0) {
    ctx.fillStyle = "#94a3b8";
    ctx.font = "22px sans-serif";
    ctx.textBaseline = "middle";
    ctx.textAlign = "center";
    ctx.fillText(`No ${koLabelLC(sport)} data recorded`, R_COL_X + R_COL_W / 2, rCard1Y + R_CARD_H_1 / 2);
  } else {
    cy = oppDrawHeroStat(ctx, R_COL_X, cy, `${koOppWinPct}%`, "OPP restart share", "#fbbf24", OPP_TYPE_READABLE);
    oppDrawMetricRow(ctx, R_COL_X, cy, R_COL_W, `${restartMetricLabel("restartShare", sport)} won by OPP`, `${koOppWon} of ${ko.total}`, "#f8fafc", false, OPP_TYPE_READABLE);
  }

  // ── RIGHT CARD 2: Turnovers Gifted (match-fact) ─────────────────────────────
  oppDrawCardBg(ctx, R_COL_X, rCard2Y, R_COL_W, R_CARD_H_2, "#a78bfa");
  cy = oppDrawCardTitle(ctx, R_COL_X, rCard2Y, R_COL_W, "Turnovers Gifted", "#a78bfa", OPP_TYPE_READABLE);
  if (tvLost === 0) {
    ctx.fillStyle = "#94a3b8";
    ctx.font = "22px sans-serif";
    ctx.textBaseline = "middle";
    ctx.textAlign = "center";
    ctx.fillText("No turnover data recorded", R_COL_X + R_COL_W / 2, rCard2Y + R_CARD_H_2 / 2);
  } else {
    oppDrawHeroStat(ctx, R_COL_X, cy, String(tvLost), "Turnovers gifted to opposition", "#a78bfa", OPP_TYPE_READABLE);
  }

  return canvas;
}

// ─── Opposition Origin & Chain Analysis page (Part 3 — Game Origin / Chain) ─────

/**
 * Opposition Origin & Chain Analysis — chain/origin-derived opposition
 * intelligence: restart-origin scoring, turnover-origin scoring, momentum
 * spells, chain share, and Opposition Markers. PROVENANCE: chain-origin.
 * Every row states a recorded fact — no rematch or matchup recommendation.
 * Row labels never use "Direct" — the old page's "Direct kickout-win
 * scores" / "Direct turnover-win scores" language claimed direct
 * attribution for chain-origin figures (analysis.byRule matches); renamed
 * to "…-origin scores" here.
 */
/** Opposition Origin headline row for opposition restart-origin scores. */
export const OPP_RESTART_ORIGIN_HEADLINE = "Opposition scores from restart-origin attacks";

const OPPOSITION_ORIGIN_LABELS = [
  OPP_RESTART_ORIGIN_HEADLINE, "Of which: from our kickout losses", "Turnover-origin scores",
  "Turnover-origin scores conceded", "Momentum Spell", "Chain Rate", "Opposition Markers",
] as const;

export function buildOppositionOriginRows(): ProvenanceRow[] {
  return OPPOSITION_ORIGIN_LABELS.map((label) => ({ label, provenance: "chain-origin" as const }));
}

export function makeOppositionOriginPage(
  events: readonly PdfExportEvent[],
  report: MatchReport<PdfExportEvent>,
  homeTeam: string,
  awayTeam: string,
  pageNum: number,
  totalPages: number,
  sport: PitchSport = "gaelic",
  homeSquadPlayers?: readonly PdfSquadPlayer[],
  awaySquadPlayers?: readonly PdfSquadPlayer[],
): HTMLCanvasElement {
  const analysis = report.chain;
  const canvas = document.createElement("canvas");
  canvas.width  = CANVAS_W;
  canvas.height = CANVAS_H;
  const ctx2d = canvas.getContext("2d");
  if (!ctx2d) return canvas;
  const ctx: CanvasRenderingContext2D = ctx2d;

  fillDarkBg(ctx);
  drawTopAccentBar(ctx);
  drawPageHeader(ctx, "Opposition Origin & Chain Analysis", `${homeTeam} v ${awayTeam}`, pageNum, totalPages);
  drawEventCountFooter(ctx, analysis.totalEventsAnalysed);

  const CONTENT_TOP = 86;
  const CONTENT_BOT = CANVAS_H - 36;
  const L_COL_X     = 24;
  const L_COL_W     = 928;
  const R_COL_X     = 968;
  const R_COL_W     = 928;
  const CARD_GAP    = 20;
  const OPP_ACCENT  = "#f87171";
  const CONTENT_H   = CONTENT_BOT - CONTENT_TOP;

  const ko = analysis.kickouts;
  // De-duplicated origin dataset (same source as the Scoring Possession
  // Origins page and the Opposition Markers card below), not the chain-rules
  // pattern detector — matches what "Restart-origin ..." / "Turnover-origin
  // ..." labels elsewhere in the report actually mean. Hoisted above its
  // other use (oppInfluence/oppTop) so both card blocks share one call.
  const oppOrigins = viewScoringPossessionOrigins(report, "OPP");
  const koOppOriginBreakdown = oppOrigins.restartOrigin;
  const koOppOriginTotal = scoringBreakdownTotal(koOppOriginBreakdown);
  // Narrower than koOppOriginBreakdown: specifically restarts FOR physically
  // took and lost (restartOwner = FOR, winner = OPP), not every OPP
  // restart-origin score — see viewOwnKickoutLossOriginConcededFor's docs.
  const koFromLostBreakdown = viewOwnKickoutLossOriginConcededFor(analysis);
  const koFromLostTotal = scoringBreakdownTotal(koFromLostBreakdown);
  const koLostScore    = viewRestartLossPunishment(report).num;
  const koLostScoreDen = viewRestartLossPunishment(report).den;
  const koLostScorePct = viewRestartLossPunishment(report).pct;

  const tv           = analysis.turnovers;
  const tvOppOriginBreakdown = oppOrigins.turnoverOrigin;
  const tvOppOriginTotal = scoringBreakdownTotal(tvOppOriginBreakdown);
  // Opposition turnover wins that led to a shot, by acting side — the same
  // figure Turnover Analysis prints as "Lost → Shot against". (The
  // TURNOVER_TO_SHOT rule cannot see opposition wins logged as our loss.)
  const tvOppToShot  = tv.outcomes.filter(
    (o) => (o.direction === "WON") === (o.turnoverEvent.teamSide === "OPP") && o.resultedInShot,
  ).length;
  const tvLostScore  = tv.lostAllowedScore;
  const tvPunishPct  = viewTurnoverLossPunishment(report).pct;
  const tvLost       = tv.lost;

  const sr         = analysis.scoringRuns;
  const oppRuns    = sr.runs.filter((r) => r.teamSide === "OPP");
  const longestOpp = sr.longestRunOpp;
  const maxConsOpp = sr.maxConsecutiveOpp;

  function clockToMin(clockSecs: number, period: "1H" | "2H"): number {
    const adjusted = period === "2H" ? clockSecs - 3600 : clockSecs;
    return Math.floor(Math.max(0, adjusted) / 60);
  }
  const longestOppTimeLabel = longestOpp != null
    ? `${longestOpp.period === "1H" ? "1H" : "2H"} ~${clockToMin(longestOpp.startClockSeconds, longestOpp.period)}'`
    : "—";

  const chainTotal = analysis.summary.totalChains;
  // OPP rule counts are incomplete when any OPP turnover/free win was logged
  // as our loss/concession; they are then shown as "—".
  const oppRulesMeasurable =
    turnoverRulesMeasurable(analysis, "OPP") && freeRulesMeasurable(report.events, "OPP");
  const opp1HChains = (analysis.byPeriod["1H"] ?? []).filter((c) => c.teamSide === "OPP").length;
  const opp2HChains = (analysis.byPeriod["2H"] ?? []).filter((c) => c.teamSide === "OPP").length;

  const SEG_LABELS: Record<number, string> = {
    1: "Seg 1 (1H Early)", 2: "Seg 2 (1H Mid)", 3: "Seg 3 (1H Late)",
    4: "Seg 4 (2H Early)", 5: "Seg 5 (2H Mid)", 6: "Seg 6 (2H Late)",
  };
  let strongestSeg = 0;
  let strongestCount = 0;
  for (let seg = 1; seg <= 6; seg++) {
    const key = seg as MatchEventSegment;
    const count = (analysis.bySegment[key] ?? []).filter((c) => c.teamSide === "OPP").length;
    if (count > strongestCount) { strongestCount = count; strongestSeg = seg; }
  }
  const strongestSegLabel = strongestSeg > 0 ? (SEG_LABELS[strongestSeg] ?? "—") : "—";

  // Opposition Markers — recorded facts only, no rematch/matchup advice.
  // Top scorer is named because it is a directly recorded fact (who scored
  // what); everything else is a plain metric already computed above.
  const oppInfluence = buildInfluenceAnalysis(events, analysis, homeTeam, awayTeam, homeSquadPlayers, awaySquadPlayers).away;
  const oppTop = oppInfluence.top3.find((p) => p.scoreValue > 0) ?? null;

  if (analysis.totalEventsAnalysed === 0) {
    ctx.fillStyle = "#64748b";
    ctx.font = "18px sans-serif";
    ctx.textBaseline = "middle";
    ctx.textAlign = "center";
    ctx.fillText("No match data recorded", CANVAS_W / 2, CANVAS_H / 2);
    return canvas;
  }

  // ── Card geometry: Left = Restart Origin (460) + Turnover Origin (478) ─────
  const L_CARD_H_1 = 460;
  const L_CARD_H_2 = CONTENT_H - CARD_GAP - L_CARD_H_1;
  const lCard1Y = CONTENT_TOP;
  const lCard2Y = lCard1Y + L_CARD_H_1 + CARD_GAP;

  const R_CARD_H_1 = 240;
  const R_CARD_H_2 = 240;
  const R_CARD_H_3 = CONTENT_H - R_CARD_H_1 - CARD_GAP - R_CARD_H_2 - CARD_GAP;
  const rCard1Y = CONTENT_TOP;
  const rCard2Y = rCard1Y + R_CARD_H_1 + CARD_GAP;
  const rCard3Y = rCard2Y + R_CARD_H_2 + CARD_GAP;

  // ── LEFT CARD 1: Restart Origin ─────────────────────────────────────────────
  oppDrawCardBg(ctx, L_COL_X, lCard1Y, L_COL_W, L_CARD_H_1, "#fbbf24");
  let cy = oppDrawCardTitle(ctx, L_COL_X, lCard1Y, L_COL_W, `Restart Origin (${koLabelPlural(sport)})`, "#fbbf24");
  if (ko.total === 0) {
    ctx.fillStyle = "#64748b";
    ctx.font = "16px sans-serif";
    ctx.textBaseline = "middle";
    ctx.textAlign = "center";
    ctx.fillText(`No ${koLabelLC(sport)} data recorded`, L_COL_X + L_COL_W / 2, lCard1Y + L_CARD_H_1 / 2);
  } else {
    // One headline for opposition restart-origin scores (the former "for OPP"
    // and "conceded" rows were the same statistic) with the restart-loss %
    // and its denominator named underneath, then the own-kickout-loss subset.
    const koLostPctText = koLostScoreDen > 0 ? `  (${koLostScorePct}%)` : "";
    cy = oppDrawMetricRow(ctx, L_COL_X, cy, L_COL_W, OPP_RESTART_ORIGIN_HEADLINE, `${formatScoringBreakdownOrDash(koOppOriginBreakdown, sport)}${koLostPctText}`, koOppOriginTotal >= 2 ? OPP_ACCENT : "#f8fafc", false);
    if (koLostScoreDen > 0) {
      ctx.fillStyle = "#64748b";
      ctx.font = "12px sans-serif";
      ctx.textBaseline = "middle";
      ctx.textAlign = "left";
      ctx.fillText(
        `% = ${truncTeam(homeTeam, 24)} restarts lost that led to a ${truncTeam(awayTeam, 24)} score (${koLostScore} of ${koLostScoreDen})`,
        L_COL_X + 16, cy + 11,
      );
      cy += 22;
    }
    oppDrawMetricRow(ctx, L_COL_X, cy, L_COL_W, `Of which: from our ${koLabelLC(sport)} losses`, formatScoringBreakdownOrDash(koFromLostBreakdown, sport), koFromLostTotal >= 2 ? OPP_ACCENT : "#f8fafc", true);
  }

  // ── LEFT CARD 2: Turnover Origin ─────────────────────────────────────────────
  oppDrawCardBg(ctx, L_COL_X, lCard2Y, L_COL_W, L_CARD_H_2, "#a78bfa");
  cy = oppDrawCardTitle(ctx, L_COL_X, lCard2Y, L_COL_W, "Turnover Origin", "#a78bfa");
  if (tvLost === 0 && tvOppOriginTotal === 0) {
    ctx.fillStyle = "#64748b";
    ctx.font = "16px sans-serif";
    ctx.textBaseline = "middle";
    ctx.textAlign = "center";
    ctx.fillText("No turnover data recorded", L_COL_X + L_COL_W / 2, lCard2Y + L_CARD_H_2 / 2);
  } else {
    cy = oppDrawMetricRow(ctx, L_COL_X, cy, L_COL_W, "Turnover-origin scores for OPP", formatScoringBreakdownOrDash(tvOppOriginBreakdown, sport), tvOppOriginTotal >= 2 ? OPP_ACCENT : "#f8fafc", false);
    cy = oppDrawMetricRow(ctx, L_COL_X, cy, L_COL_W, "Turnover-origin scores conceded", String(tvLostScore), tvLostScore >= 2 ? OPP_ACCENT : "#f8fafc", true);
    cy = oppDrawMetricRow(ctx, L_COL_X, cy, L_COL_W, "Turnover-origin punishment rate", tvLost > 0 ? `${tvPunishPct}%` : "—", tvPunishPct >= 40 ? OPP_ACCENT : "#f8fafc", false);
    oppDrawMetricRow(ctx, L_COL_X, cy, L_COL_W, "Turnover wins → shot", String(tvOppToShot), "#f8fafc", true);
  }

  // ── RIGHT CARD 1: Momentum Spell ────────────────────────────────────────────
  oppDrawCardBg(ctx, R_COL_X, rCard1Y, R_COL_W, R_CARD_H_1, "#fbbf24");
  cy = oppDrawCardTitle(ctx, R_COL_X, rCard1Y, R_COL_W, "Momentum Spell", "#fbbf24");
  if (longestOpp == null || maxConsOpp < 2) {
    cy = oppDrawHeroStat(ctx, R_COL_X, cy, "None", "No OPP unanswered run of 2+ detected", "#64748b");
    oppDrawMetricRow(ctx, R_COL_X, cy, R_COL_W, "Scoring runs ≥ 2", "0", "#f8fafc", false);
  } else {
    cy = oppDrawHeroStat(ctx, R_COL_X, cy, String(maxConsOpp), `Longest unanswered run — ${longestOppTimeLabel}`, OPP_ACCENT);
    cy = oppDrawMetricRow(ctx, R_COL_X, cy, R_COL_W, "Total OPP runs ≥ 2", String(oppRuns.length), oppRuns.length >= 3 ? OPP_ACCENT : "#f8fafc", false);
    oppDrawMetricRow(ctx, R_COL_X, cy, R_COL_W, "Half of peak run", longestOpp.period, "#f8fafc", true);
  }

  // ── RIGHT CARD 2: Chain Rate ─────────────────────────────────────────────────
  oppDrawCardBg(ctx, R_COL_X, rCard2Y, R_COL_W, R_CARD_H_2, "#22d3ee");
  cy = oppDrawCardTitle(ctx, R_COL_X, rCard2Y, R_COL_W, "Chain Rate", "#22d3ee");
  if (chainTotal === 0) {
    ctx.fillStyle = "#64748b";
    ctx.font = "16px sans-serif";
    ctx.textBaseline = "middle";
    ctx.textAlign = "center";
    ctx.fillText("No chain data recorded", R_COL_X + R_COL_W / 2, rCard2Y + R_CARD_H_2 / 2);
  } else {
    // No chain share: rule matches overlap and are not a fair team
    // comparison. OPP rule counts show "—" when the rules cannot see every
    // opposition win (see oppRulesMeasurable).
    cy = oppDrawHeroStat(ctx, R_COL_X, cy, "—", "Chain share not shown — rule matches are not unique possessions", "#94a3b8");
    cy = oppDrawMetricRow(ctx, R_COL_X, cy, R_COL_W, "OPP rule matches — 1st Half", oppRulesMeasurable ? String(opp1HChains) : "—", "#f8fafc", false);
    cy = oppDrawMetricRow(ctx, R_COL_X, cy, R_COL_W, "OPP rule matches — 2nd Half", oppRulesMeasurable ? String(opp2HChains) : "—", "#f8fafc", true);
    oppDrawMetricRow(ctx, R_COL_X, cy, R_COL_W, "Busiest OPP segment", oppRulesMeasurable ? strongestSegLabel : "—", "#94a3b8", false);
  }

  // ── RIGHT CARD 3: Opposition Markers (recorded facts only) ──────────────────
  oppDrawCardBg(ctx, R_COL_X, rCard3Y, R_COL_W, R_CARD_H_3, OPP_ACCENT);
  cy = oppDrawCardTitle(ctx, R_COL_X, rCard3Y, R_COL_W, "Opposition Markers", OPP_ACCENT);

  if (oppTop) {
    cy = oppDrawHeroStat(
      ctx, R_COL_X, cy,
      `${oppTop.displayName}  ${fmtPlayerScore(oppTop)}`,
      `${oppTop.scoringSharePct}% of ${truncTeam(awayTeam, 14)} score · ${oppTop.scores}/${oppTop.shots || oppTop.scores} shooting`,
      OPP_ACCENT,
    );
  } else {
    cy = oppDrawHeroStat(ctx, R_COL_X, cy, "—", "No opposition scores recorded", "#64748b");
  }
  cy = oppDrawMetricRow(ctx, R_COL_X, cy, R_COL_W, "Longest unanswered run", maxConsOpp > 0 ? `${maxConsOpp} scores` : "—", "#f8fafc", false);
  cy = oppDrawMetricRow(ctx, R_COL_X, cy, R_COL_W, "Restart-origin scoring", formatScoringBreakdownOrDash(oppOrigins.restartOrigin, sport), "#f8fafc", true);
  cy = oppDrawMetricRow(ctx, R_COL_X, cy, R_COL_W, "Turnover-origin scoring", formatScoringBreakdownOrDash(oppOrigins.turnoverOrigin, sport), "#f8fafc", false);
  oppDrawMetricRow(ctx, R_COL_X, cy, R_COL_W, "Chain share", "—", "#f8fafc", true);

  return canvas;
}

// ─── Zone Analysis page ───────────────────────────────────────────────────────

/**
 * Zone Analysis — dual-pitch spatial overview page.
 *
 * LEFT pitch:   FOR team combined zone activity (scores + turnovers won).
 *               Semi-transparent green overlays; opacity ∝ event count.
 * RIGHT pitch:  OPP team combined zone activity (scores against + opposition gains).
 *               Semi-transparent red overlays; opacity ∝ event count.
 * Bottom strip: Zone Summary | Key Zones | Zone Intelligence.
 *
 * Data calculations: team-relative zone counts/hotspots — see zone-orientation.ts.
 * Intelligence bullets: unchanged deterministic text from original Zone Notes strip.
 * Safari < 15.4 safe — no ctx.roundRect.
 */
export function makeZoneAnalysisPage(
  events: readonly PdfExportEvent[],
  sport: PitchSport,
  homeTeam: string,
  awayTeam: string,
  pageNum: number,
  totalPages: number,
  homeAttackingDirection: AttackingDirection = "RIGHT",
): HTMLCanvasElement {
  const canvas = document.createElement("canvas");
  canvas.width  = CANVAS_W;
  canvas.height = CANVAS_H;
  const ctx2d = canvas.getContext("2d");
  if (!ctx2d) return canvas;
  const ctx: CanvasRenderingContext2D = ctx2d;

  fillDarkBg(ctx);
  drawTopAccentBar(ctx);
  drawPageHeader(ctx, "Zone Analysis", `${homeTeam} v ${awayTeam}`, pageNum, totalPages);

  // ── Event subsets (unchanged logic) ────────────────────────────────────────
  const forScoreEvts = events.filter(
    (e) => e.teamSide === "FOR" && PDF_KIND_SETS.SCORES.has(e.kind),
  );
  const forTvWonEvts = events.filter(
    (e) => e.teamSide === "FOR" && e.kind === "TURNOVER_WON",
  );
  const oppScoreEvts = events.filter(
    (e) => e.teamSide === "OPP" && PDF_KIND_SETS.SCORES.has(e.kind),
  );
  // OPP Gains: TURNOVER_LOST events (FOR team's side) record where OPP won possession
  const oppGainEvts = events.filter(
    (e) => e.teamSide === "FOR" && e.kind === "TURNOVER_LOST",
  );

  // ── Zone counts (9 entries each, stable order, zero-filled) ──────────────
  const forScoreCounts = getTeamRelativeZoneCounts(forScoreEvts, homeAttackingDirection);
  const forTvWonCounts = getTeamRelativeZoneCounts(forTvWonEvts, homeAttackingDirection);
  const oppScoreCounts = getTeamRelativeZoneCounts(oppScoreEvts, homeAttackingDirection);
  const oppGainCounts  = getTeamRelativeZoneCounts(oppGainEvts, homeAttackingDirection);

  // ── Hotspots ──────────────────────────────────────────────────────────────
  const forScoreHots = getTeamRelativeZoneHotspots(forScoreEvts, homeAttackingDirection);
  const forTvWonHots = getTeamRelativeZoneHotspots(forTvWonEvts, homeAttackingDirection);
  const oppScoreHots = getTeamRelativeZoneHotspots(oppScoreEvts, homeAttackingDirection);
  const oppGainHots  = getTeamRelativeZoneHotspots(oppGainEvts, homeAttackingDirection);

  // ── Merged activity counts for unified pitch overlays ─────────────────────
  function mergeZoneCounts(a: readonly ZoneCount[], b: readonly ZoneCount[]): ZoneCount[] {
    const map = new Map<string, ZoneCount>();
    for (const z of [...a, ...b]) {
      const ex = map.get(z.id);
      if (ex) { ex.count += z.count; } else { map.set(z.id, { ...z }); }
    }
    return Array.from(map.values());
  }
  const forActivityCounts = mergeZoneCounts(forScoreCounts, forTvWonCounts);
  const oppActivityCounts = mergeZoneCounts(oppScoreCounts, oppGainCounts);

  // ── Zone overlay renderer ──────────────────────────────────────────────────
  function renderZoneOverlay(
    counts: readonly ZoneCount[],
    inner: InnerPitch,
    baseColor: string,
  ): void {
    const maxCount = counts.reduce((m, c) => Math.max(m, c.count), 0);
    ctx.save();
    for (const zone of counts) {
      const zx = inner.x + (zone.bounds.xMin / 100) * inner.w;
      const zy = inner.y + (zone.bounds.yMin / 100) * inner.h;
      const zw = (zone.bounds.xMax - zone.bounds.xMin) / 100 * inner.w;
      const zh = (zone.bounds.yMax - zone.bounds.yMin) / 100 * inner.h;
      const isHot = zone.count > 0 && zone.count === maxCount;

      // Zone fill — opacity reflects activity density
      const alpha = zone.count > 0 ? 0.14 + (zone.count / maxCount) * 0.40 : 0.04;
      ctx.globalAlpha = alpha;
      ctx.fillStyle   = baseColor;
      ctx.fillRect(zx + 1, zy + 1, zw - 2, zh - 2);
      ctx.globalAlpha = 1;

      // Hottest zone: accent border + count + label
      if (isHot) {
        ctx.globalAlpha  = 0.55;
        ctx.strokeStyle  = baseColor;
        ctx.lineWidth    = 2;
        ctx.strokeRect(zx + 1, zy + 1, zw - 2, zh - 2);
        ctx.globalAlpha  = 1;

        ctx.fillStyle    = baseColor;
        ctx.globalAlpha  = 0.95;
        ctx.font         = "bold 24px sans-serif";
        ctx.textAlign    = "center";
        ctx.textBaseline = "middle";
        ctx.fillText(String(zone.count), zx + zw / 2, zy + zh / 2 - 10);
        ctx.globalAlpha  = 1;

        ctx.fillStyle    = "#ffffff";
        ctx.globalAlpha  = 0.72;
        ctx.font         = "12px sans-serif";
        ctx.fillText(zone.label, zx + zw / 2, zy + zh / 2 + 10);
        ctx.globalAlpha  = 1;
      }
    }
    ctx.restore();
  }

  // ── Intelligence bullets (unchanged text from original Zone Notes) ─────────
  const bullets: string[] = [];
  if (forScoreHots.length > 0) {
    const t = forScoreHots[0];
    bullets.push(`Most scores for: ${t.label} (${t.count})`);
  }
  if (forTvWonHots.length > 0) {
    const t = forTvWonHots[0];
    bullets.push(`Most turnovers won: ${t.label} (${t.count})`);
  }
  if (oppScoreHots.length > 0) {
    const t = oppScoreHots[0];
    bullets.push(`Most opposition scores: ${t.label} (${t.count})`);
  }
  if (oppGainHots.length > 0) {
    const t = oppGainHots[0];
    bullets.push(`Highest concentration of opposition gains: ${t.label} (${t.count})`);
  }
  if (
    bullets.length < 5 &&
    forScoreHots.length > 0 &&
    oppScoreHots.length > 0 &&
    forScoreHots[0].zoneId === oppScoreHots[0].zoneId
  ) {
    bullets.push(`${forScoreHots[0].label} zone: highest-activity scoring zone for both teams`);
  }
  if (bullets.length === 0) bullets.push("No zone data recorded for this match");

  // ── Empty state ────────────────────────────────────────────────────────────
  if (events.length === 0) {
    ctx.fillStyle    = "#94a3b8";
    ctx.font         = "22px sans-serif";
    ctx.textBaseline = "middle";
    ctx.textAlign    = "center";
    ctx.fillText("No match data recorded", CANVAS_W / 2, CANVAS_H / 2);
    return canvas;
  }

  // ── Pitches ───────────────────────────────────────────────────────────────
  const forTotal  = forActivityCounts.reduce((s, z) => s + z.count, 0);
  const oppTotal  = oppActivityCounts.reduce((s, z) => s + z.count, 0);
  const CALLOUT_H = 120;
  const INNER_H   = DP_PITCH_H - CALLOUT_H;

  dpPitchTitle(ctx, DP_LEFT_X,  DP_PITCH_Y, DP_PITCH_W, `${homeTeam} Attacking Activity — Scores + Turnovers Won`, forTotal, "#34d399");
  dpPitchCallout(ctx, DP_LEFT_X, DP_PITCH_Y + DP_TITLE_H, DP_PITCH_W, CALLOUT_H - DP_TITLE_H,
    `Most scoring: ${forScoreHots[0]?.label ?? "No data"}`,
    `Turnovers won: ${forTvWonHots[0]?.label ?? "No data"}`,
    `${forScoreEvts.length} scoring event${forScoreEvts.length !== 1 ? "s" : ""} recorded`,
    "#34d399",
  );
  const leftInner  = renderPitch(ctx, sport, { x: DP_LEFT_X,  y: DP_PITCH_Y + CALLOUT_H, w: DP_PITCH_W, h: INNER_H });
  renderZoneOverlay(forActivityCounts, leftInner, "#34d399");

  dpPitchTitle(ctx, DP_RIGHT_X, DP_PITCH_Y, DP_PITCH_W, `${awayTeam} Attacking Activity — Scores + Turnovers Won`, oppTotal, "#f87171");
  dpPitchCallout(ctx, DP_RIGHT_X, DP_PITCH_Y + DP_TITLE_H, DP_PITCH_W, CALLOUT_H - DP_TITLE_H,
    `Opposition scoring: ${oppScoreHots[0]?.label ?? "No data"}`,
    `Opposition gains: ${oppGainHots[0]?.label ?? "No data"}`,
    `${oppScoreEvts.length} opposition scoring event${oppScoreEvts.length !== 1 ? "s" : ""}`,
    "#f87171",
  );
  const rightInner = renderPitch(ctx, sport, { x: DP_RIGHT_X, y: DP_PITCH_Y + CALLOUT_H, w: DP_PITCH_W, h: INNER_H });
  renderZoneOverlay(oppActivityCounts, rightInner, "#f87171");

  // ── Panel 1: Zone Summary ─────────────────────────────────────────────────
  {
    let cy = dpPanelStart(ctx, DP_P1_X, DP_STRIP_Y, DP_PANEL_W, DP_STRIP_H, "Zone Summary", "#34d399");
    cy += 2;
    cy = dpPossessionBar(ctx, DP_P1_X, cy, DP_PANEL_W,
      forTotal, oppTotal,
      truncTeam(homeTeam, 10), truncTeam(awayTeam, 10),
      "#34d399", "#f87171",
    );
    cy += 2;
    const allMax = Math.max(forScoreEvts.length, forTvWonEvts.length, oppScoreEvts.length, oppGainEvts.length) || 1;
    cy = dpSubHeader(ctx, DP_P1_X, cy, DP_PANEL_W, `${truncTeam(homeTeam, 14)} ACTIVITY`, "#34d399");
    cy = dpMiniBarRow(ctx, DP_P1_X, cy, DP_PANEL_W, "Scores",        String(forScoreEvts.length), forScoreEvts.length / allMax, "#4ade80", "#4ade80", false);
    cy = dpMiniBarRow(ctx, DP_P1_X, cy, DP_PANEL_W, "Turnovers Won", String(forTvWonEvts.length), forTvWonEvts.length / allMax, "#34d399", "#34d399", true);
    cy += 2;
    cy = dpSubHeader(ctx, DP_P1_X, cy, DP_PANEL_W, `${truncTeam(awayTeam, 14)} ACTIVITY`, "#f87171");
    cy = dpMiniBarRow(ctx, DP_P1_X, cy, DP_PANEL_W, "Scores Against",    String(oppScoreEvts.length), oppScoreEvts.length / allMax, "#f87171", "#f87171", false);
        dpMiniBarRow(ctx, DP_P1_X, cy, DP_PANEL_W, "Opposition Gains",   String(oppGainEvts.length),  oppGainEvts.length  / allMax, "#f97316", "#f97316", true);
  }

  // ── Panel 2: Key Zones ────────────────────────────────────────────────────
  {
    let cy = dpPanelStart(ctx, DP_P2_X, DP_STRIP_Y, DP_PANEL_W, DP_STRIP_H, "Key Zones", "#fbbf24");
    cy += 2;
    const maxScoringHot = Math.max(forScoreHots[0]?.count ?? 0, oppScoreHots[0]?.count ?? 0) || 1;
    const maxTvHot      = Math.max(forTvWonHots[0]?.count ?? 0, oppGainHots[0]?.count ?? 0)  || 1;

    cy = dpSubHeader(ctx, DP_P2_X, cy, DP_PANEL_W, "TOP SCORING ZONES — SCORES ONLY", "#4ade80");
    cy = dpMiniBarRow(ctx, DP_P2_X, cy, DP_PANEL_W,
      `${truncTeam(homeTeam, 14)} hotspot`,
      forScoreHots[0] ? `${forScoreHots[0].label} (${forScoreHots[0].count})` : "—",
      forScoreHots[0] ? forScoreHots[0].count / maxScoringHot : 0,
      "#4ade80", "#4ade80", false,
    );
    cy = dpMiniBarRow(ctx, DP_P2_X, cy, DP_PANEL_W,
      `${truncTeam(awayTeam, 14)} hotspot`,
      oppScoreHots[0] ? `${oppScoreHots[0].label} (${oppScoreHots[0].count})` : "—",
      oppScoreHots[0] ? oppScoreHots[0].count / maxScoringHot : 0,
      "#f87171", "#f87171", true,
    );
    cy += 2;
    cy = dpSubHeader(ctx, DP_P2_X, cy, DP_PANEL_W, "TURNOVER ZONES", "#fbbf24");
    cy = dpMiniBarRow(ctx, DP_P2_X, cy, DP_PANEL_W,
      `${truncTeam(homeTeam, 14)} won in`,
      forTvWonHots[0] ? `${forTvWonHots[0].label} (${forTvWonHots[0].count})` : "—",
      forTvWonHots[0] ? forTvWonHots[0].count / maxTvHot : 0,
      "#a78bfa", "#a78bfa", false,
    );
    dpMiniBarRow(ctx, DP_P2_X, cy, DP_PANEL_W,
      "Opposition gained in",
      oppGainHots[0] ? `${oppGainHots[0].label} (${oppGainHots[0].count})` : "—",
      oppGainHots[0] ? oppGainHots[0].count / maxTvHot : 0,
      "#f97316", "#f97316", true,
    );
  }

  // ── Panel 3: Zone Intelligence ────────────────────────────────────────────
  {
    const panelY  = dpPanelStart(ctx, DP_P3_X, DP_STRIP_Y, DP_P3_W, DP_STRIP_H, "Zone Intelligence", "#34d399");
    const maxY    = DP_STRIP_Y + DP_STRIP_H - 8;
    const ITEM_H  = 52;
    const LINE_H  = 16;
    const MAX_TW  = DP_P3_W - 22;
    let   cy      = panelY + 6;

    // Phone readability: the largest size (16px down to 13px) at which every
    // bullet fits in full (wrapped, no "…") is used; otherwise the original
    // 14px two-line layout below is kept unchanged.
    const shown = bullets.slice(0, 5);
    let drawnInFull = false;
    ctx.save();
    for (let px = 16; px >= 13 && !drawnInFull; px--) {
      ctx.font = `${px}px sans-serif`;
      const lineH = px + 4;
      const wrapped = shown.map((b) => wrapText(ctx, b, MAX_TW));
      const total = wrapped.reduce((h, lines) => h + lines.length * lineH + 12, 6);
      if (panelY + total > maxY - 4) continue;
      wrapped.forEach((lines) => {
        const itemH = lines.length * lineH + 8;
        ctx.fillStyle = "#34d399cc";
        ctx.fillRect(DP_P3_X + 7, cy + 4, 3, itemH - 4);
        ctx.textBaseline = "top";
        ctx.textAlign = "left";
        lines.forEach((line, li) => {
          ctx.fillStyle = li === 0 ? "#e2e8f0" : "#cbd5e1";
          ctx.fillText(line, DP_P3_X + 15, cy + 4 + li * lineH);
        });
        cy += itemH + 4;
      });
      drawnInFull = true;
    }
    ctx.restore();

    ctx.save();
    for (const bullet of drawnInFull ? [] : shown) {
      if (cy + ITEM_H > maxY - 4) break;

      ctx.fillStyle = "#34d399cc";
      ctx.fillRect(DP_P3_X + 7, cy + 4, 3, ITEM_H - 12);

      ctx.font = "14px sans-serif";
      let line1 = "";
      let line2 = "";
      for (const word of bullet.split(" ")) {
        const test1 = line1 ? `${line1} ${word}` : word;
        if (!line2 && ctx.measureText(test1).width <= MAX_TW) {
          line1 = test1;
        } else {
          const test2 = line2 ? `${line2} ${word}` : word;
          if (ctx.measureText(test2).width <= MAX_TW) {
            line2 = test2;
          } else {
            let t = test2;
            let i = 0;
            while (t.length > 0 && ctx.measureText(`${t}…`).width > MAX_TW && i < 500) {
              t = t.slice(0, -1);
              i++;
            }
            line2 = `${t}…`;
            break;
          }
        }
      }

      ctx.fillStyle    = "#e2e8f0";
      ctx.textBaseline = "top";
      ctx.textAlign    = "left";
      ctx.fillText(line1, DP_P3_X + 15, cy + 4);
      if (line2) {
        ctx.fillStyle = "#cbd5e1";
        ctx.font = "13px sans-serif";
        ctx.fillText(line2, DP_P3_X + 15, cy + 4 + LINE_H);
      }

      cy += ITEM_H + 4;
    }
    ctx.restore();
  }

  drawEventCountFooter(ctx, events.length);
  return canvas;
}

// ─── Page: Match Swing Timeline ──────────────────────────────────────────────

/**
 * Chronological factual summary of momentum and tactical shifts during the match.
 * Two-column layout: LEFT = First Half, RIGHT = Second Half.
 *
 * Five swing event types derived from existing ChainAnalysis data:
 *   SCORE_RUN        — unanswered scoring burst of ≥2 (from scoringRuns.runs)
 *   KICKOUT_CLUSTER  — kickout(s) won that converted directly to score
 *   TURNOVER_CLUSTER — turnover(s) that resulted in a score
 *   LEAD_CHANGE      — one team takes the lead for the first time / retakes it
 *   SCORE_EQUALISED  — scores drawn after previously behind
 *
 * Clock note: ScoringRun.startClockSeconds already includes SECOND_HALF_OFFSET (3600) for 2H
 * events (resolved by chain-engine). Raw PdfExportEvent.matchClockSeconds is the logged
 * value within the half; resolveRawClock() adds SECOND_HALF_OFFSET for 2H and falls back to
 * segment midpoint when matchClockSeconds is absent.
 */
type SwingKind =
  | "SCORE_RUN"
  | "KICKOUT_CLUSTER"
  | "TURNOVER_CLUSTER"
  | "LEAD_CHANGE"
  | "SCORE_EQUALISED";

type SwingEvent = {
  kind:       SwingKind;
  teamSide:   "FOR" | "OPP" | null;
  clockOrder: number;    // sort key; 2H = raw + 3600 (SECOND_HALF_OFFSET)
  period:     "1H" | "2H";
  label:      string;    // primary description line
  sublabel:   string;    // clock / time range — shown left of dot
  count:      number;    // run length / cluster size — drives priority cap
};

/** Match Swing Timeline items, both halves, each capped at 13 by priority and
 *  kept in chronological order. Extracted unchanged from makeMatchSwingTimelinePage
 *  so the A4 page and the original page share one derivation. */
export type MatchSwingItem = SwingEvent;
export function deriveMatchSwingColumns(
  events: readonly PdfExportEvent[],
  report: MatchReport<PdfExportEvent>,
  homeTeam: string,
  awayTeam: string,
  sport: PitchSport = "gaelic",
): { col1Items: SwingEvent[]; col2Items: SwingEvent[] } {
  const analysis = report.chain;
  const MAX_ITEMS = 13;

  // ── Clock helpers ─────────────────────────────────────────────────────────────
  function clockToMin(clockSecs: number, period: "1H" | "2H"): number {
    const adjusted = period === "2H" ? clockSecs - 3600 : clockSecs;
    return Math.floor(Math.max(0, adjusted) / 60);
  }

  // Segment midpoint in half-relative seconds (no SECOND_HALF_OFFSET applied here).
  // Segment 1→4 (early), 2→5 (mid), 3→6 (late) collapse to 0,1,2 via mod-3.
  function segMidRaw(segment: MatchEventSegment): number {
    const halfSeg = (Number(segment) - 1) % 3;   // 0, 1, or 2 within the half
    return halfSeg * 600 + 300;                    // 300, 900, 1500
  }

  // Resolve a sort-order clock for a raw PdfExportEvent.
  // SECOND_HALF_OFFSET (3600) is added for 2H so all events remain sortable together.
  function resolveRawClock(e: PdfExportEvent): number {
    const base = e.period === "2H" ? 3600 : 0;
    const mc   = e.matchClockSeconds;
    if (typeof mc === "number" && Number.isFinite(mc) && mc > 0) return base + mc;
    return base + segMidRaw(e.segment);
  }

  // Format a clockOrder + period into a display string: "1H 12'" or "2H ~8'".
  function fmtClock(clockOrder: number, period: "1H" | "2H", approx: boolean): string {
    return `${period} ${approx ? "~" : ""}${clockToMin(clockOrder, period)}'`;
  }

  function teamLabel(side: "FOR" | "OPP"): string {
    return side === "FOR" ? homeTeam : awayTeam;
  }

  // ── Swing event derivation ────────────────────────────────────────────────────
  const swings: SwingEvent[] = [];

  // 1. Score runs — already ≥2 unanswered, already clock-sorted by chain-engine.
  for (const run of analysis.scoringRuns.runs) {
    const p: "1H" | "2H" = run.period === "2H" ? "2H" : "1H";
    // Each end in its own half: "1H 33'–2H 0'", never "1H 33'–60'".
    const timeStr         = formatRunWindow(run);
    swings.push({
      kind:       "SCORE_RUN",
      teamSide:   run.teamSide,
      clockOrder: run.startClockSeconds,
      period:     p,
      label:      `${teamLabel(run.teamSide)} scored ${run.count} unanswered`,
      sublabel:   timeStr,
      count:      run.count,
    });
  }

  // 2. Lead changes and equalisations — built from chronological raw score events.
  {
    const scoreEvts = events
      .filter((e) => PDF_KIND_SETS.SCORES.has(e.kind))
      .slice()
      .sort((a, b) => resolveRawClock(a) - resolveRawClock(b));

    let forG = 0;
    let forP = 0;
    let oppG = 0;
    let oppP = 0;
    let prevLeader: "FOR" | "OPP" | "LEVEL" = "LEVEL";

    for (const e of scoreEvts) {
      const isFor    = e.teamSide === "FOR";
      const isGoal   = e.kind === "GOAL";
      const isTwoPtr = e.kind === "TWO_POINTER" || e.kind === "FORTY_FIVE_TWO_POINT";

      if      (isFor && isGoal)         { forG++; }
      else if (isFor && isTwoPtr)       { forP += 2; }
      else if (isFor)                   { forP++; }
      else if (!isFor && isGoal)        { oppG++; }
      else if (!isFor && isTwoPtr)      { oppP += 2; }
      else                              { oppP++; }

      const forTotal  = forG * 3 + forP;
      const oppTotal  = oppG * 3 + oppP;
      const newLeader: "FOR" | "OPP" | "LEVEL" =
        forTotal > oppTotal ? "FOR" :
        oppTotal > forTotal ? "OPP" : "LEVEL";

      const clockOrd  = resolveRawClock(e);
      const p: "1H" | "2H" = e.period === "2H" ? "2H" : "1H";
      const mc        = e.matchClockSeconds;
      const hasReal   = typeof mc === "number" && Number.isFinite(mc) && mc > 0;
      const scoreStr  = `${forG}-${String(forP).padStart(2, "0")} v ${oppG}-${String(oppP).padStart(2, "0")}`;
      const clkStr    = fmtClock(clockOrd, p, !hasReal);

      if (newLeader === "LEVEL" && prevLeader !== "LEVEL") {
        swings.push({
          kind:       "SCORE_EQUALISED",
          teamSide:   null,
          clockOrder: clockOrd,
          period:     p,
          label:      `Scores level — ${scoreStr}`,
          sublabel:   clkStr,
          count:      0,
        });
      } else if (newLeader !== "LEVEL" && newLeader !== prevLeader) {
        swings.push({
          kind:       "LEAD_CHANGE",
          teamSide:   newLeader,
          clockOrder: clockOrd,
          period:     p,
          label:      `${teamLabel(newLeader)} took the lead — ${scoreStr}`,
          sublabel:   clkStr,
          count:      0,
        });
      }
      prevLeader = newLeader;
    }
  }

  // 3. Kickout clusters — kickout outcomes where the winning side converted to a score.
  //    Consecutive outcomes for the same side within 300s are merged into one entry.
  {
    const koScored = analysis.kickouts.outcomes
      .filter((o) => o.nextScore !== null)
      .slice()
      .sort((a, b) => resolveRawClock(a.kickoutEvent) - resolveRawClock(b.kickoutEvent));

    if (koScored.length > 0) {
      let cStart    = koScored[0]!;
      let cSide     = koScored[0]!.winningSide;
      let cCount    = 1;
      let cMinClock = resolveRawClock(koScored[0]!.kickoutEvent);

      for (let i = 1; i <= koScored.length; i++) {
        const cur  = koScored[i];
        const prev = koScored[i - 1]!;
        const merge = cur != null &&
          cur.winningSide === cSide &&
          cur.kickoutEvent.period === cStart.kickoutEvent.period &&
          Math.abs(resolveRawClock(cur.kickoutEvent) - resolveRawClock(prev.kickoutEvent)) <= 300;

        if (!merge) {
          const p: "1H" | "2H" = cStart.kickoutEvent.period === "2H" ? "2H" : "1H";
          const ckMc            = cStart.kickoutEvent.matchClockSeconds;
          const hasReal         = typeof ckMc === "number" && Number.isFinite(ckMc) && ckMc > 0;
          const n               = cCount;
          swings.push({
            kind:       "KICKOUT_CLUSTER",
            teamSide:   cSide,
            clockOrder: cMinClock,
            period:     p,
            label:      `${teamLabel(cSide)} converted ${n} ${koLabelLC(sport)}${n !== 1 ? "s" : ""} into score${n !== 1 ? "s" : ""}`,
            sublabel:   fmtClock(cMinClock, p, !hasReal),
            count:      n,
          });
          if (cur != null) {
            cStart    = cur;
            cSide     = cur.winningSide;
            cCount    = 1;
            cMinClock = resolveRawClock(cur.kickoutEvent);
          }
        } else {
          cCount++;
        }
      }
    }
  }

  // 4. Turnover punishment clusters — turnover outcomes that resulted in a score.
  //    Acting side: who benefited (team that won the ball and scored).
  {
    function actingSide(o: (typeof analysis.turnovers.outcomes)[number]): "FOR" | "OPP" {
      if (o.direction === "WON") return o.turnoverEvent.teamSide;
      return o.turnoverEvent.teamSide === "FOR" ? "OPP" : "FOR";
    }

    const tvScored = analysis.turnovers.outcomes
      .filter((o) => o.resultedInScore)
      .slice()
      .sort((a, b) => resolveRawClock(a.turnoverEvent) - resolveRawClock(b.turnoverEvent));

    if (tvScored.length > 0) {
      let cStart    = tvScored[0]!;
      let cSide     = actingSide(tvScored[0]!);
      let cCount    = 1;
      let cMinClock = resolveRawClock(tvScored[0]!.turnoverEvent);

      for (let i = 1; i <= tvScored.length; i++) {
        const cur  = tvScored[i];
        const prev = tvScored[i - 1]!;
        const merge = cur != null &&
          actingSide(cur) === cSide &&
          cur.turnoverEvent.period === cStart.turnoverEvent.period &&
          Math.abs(resolveRawClock(cur.turnoverEvent) - resolveRawClock(prev.turnoverEvent)) <= 300;

        if (!merge) {
          const p: "1H" | "2H" = cStart.turnoverEvent.period === "2H" ? "2H" : "1H";
          const tvMc            = cStart.turnoverEvent.matchClockSeconds;
          const hasReal         = typeof tvMc === "number" && Number.isFinite(tvMc) && tvMc > 0;
          const n               = cCount;
          swings.push({
            kind:       "TURNOVER_CLUSTER",
            teamSide:   cSide,
            clockOrder: cMinClock,
            period:     p,
            label:      `${teamLabel(cSide)} turnover${n !== 1 ? "s" : ""} led to score${n !== 1 ? "s" : ""}`,
            sublabel:   fmtClock(cMinClock, p, !hasReal),
            count:      n,
          });
          if (cur != null) {
            cStart    = cur;
            cSide     = actingSide(cur);
            cCount    = 1;
            cMinClock = resolveRawClock(cur.turnoverEvent);
          }
        } else {
          cCount++;
        }
      }
    }
  }

  // Sort all swing events chronologically by resolved clock.
  swings.sort((a, b) => a.clockOrder - b.clockOrder);

  // Split by period.
  const h1Raw = swings.filter((s) => s.period === "1H");
  const h2Raw = swings.filter((s) => s.period === "2H");

  // Priority score for cap selection: structural events are always preserved first.
  function priorityScore(s: SwingEvent): number {
    if (s.kind === "LEAD_CHANGE" || s.kind === "SCORE_EQUALISED") return 10000;
    return s.count;
  }

  // Cap at MAX_ITEMS by priority; restore chronological order among kept items.
  function capItems(arr: SwingEvent[]): SwingEvent[] {
    if (arr.length <= MAX_ITEMS) return arr;
    const ranked  = [...arr].sort((a, b) => priorityScore(b) - priorityScore(a));
    const keepIdx = new Set<number>(ranked.slice(0, MAX_ITEMS).map((item) => arr.indexOf(item)));
    return arr.filter((_, i) => keepIdx.has(i));
  }

  const col1Items = capItems(h1Raw);
  const col2Items = capItems(h2Raw);
  return { col1Items, col2Items };
}

/** Pre-Phase-3 (16:9) layout — no longer used by the Full Review; kept for comparison until owner sign-off. */
export function makeMatchSwingTimelinePage(
  events: readonly PdfExportEvent[],
  report: MatchReport<PdfExportEvent>,
  homeTeam: string,
  awayTeam: string,
  pageNum: number,
  totalPages: number,
  sport: PitchSport = "gaelic",
): HTMLCanvasElement {
  const analysis = report.chain;
  const canvas = document.createElement("canvas");
  canvas.width  = CANVAS_W;
  canvas.height = CANVAS_H;
  const ctx2d = canvas.getContext("2d");
  if (!ctx2d) return canvas;
  const ctx: CanvasRenderingContext2D = ctx2d;

  fillDarkBg(ctx);
  drawTopAccentBar(ctx);
  drawPageHeader(ctx, "Match Swing Timeline", `${homeTeam} v ${awayTeam}`, pageNum, totalPages);
  drawEventCountFooter(ctx, analysis.totalEventsAnalysed);

  // ── Layout constants ──────────────────────────────────────────────────────────
  const CONTENT_TOP  = 86;
  const CONTENT_BOT  = CANVAS_H - 36;     // 1044
  const L_COL_X      = 24;
  const L_COL_W      = 928;
  const R_COL_X      = 968;
  const COL_HDR_H    = 40;
  const ITEMS_TOP    = CONTENT_TOP + COL_HDR_H;    // 126
  const ITEM_H       = 65;
  // Phone readability: wider clock gutter so 18px clock labels fit.
  const DOT_OFFSET_X = 140;   // px from column left to dot centre
  const CLOCK_MAX_X  = DOT_OFFSET_X - 14;   // 126 — right edge of clock label area (col-relative)
  const DESC_OFFSET  = DOT_OFFSET_X + 18;   // 158 — left edge of description text (col-relative)
  const DOT_HALF     = 4;                   // half-size of filled-square dot → 8×8 px
  const RING_HALF    = DOT_HALF + 5;        // 9 — strokeRect halo half-size
  // Description text available width (same for both columns since L_COL_W === R_COL_W)
  const DESC_MAX_W   = L_COL_W - DESC_OFFSET - 16;   // 804

  // Team accent colours
  const FOR_COLOR    = "#4ade80";
  const OPP_COLOR    = "#f87171";
  const STRUCT_COLOR = "#fbbf24";

  // ── Internal swing event type ─────────────────────────────────────────────────
  const { col1Items, col2Items } = deriveMatchSwingColumns(events, report, homeTeam, awayTeam, sport);

  // ── Rendering ─────────────────────────────────────────────────────────────────

  function swingColor(s: SwingEvent): string {
    if (s.teamSide === "FOR") return FOR_COLOR;
    if (s.teamSide === "OPP") return OPP_COLOR;
    return STRUCT_COLOR;
  }

  function drawColHeader(colX: number, label: string): void {
    ctx.fillStyle    = "rgba(255,255,255,0.04)";
    ctx.fillRect(colX, CONTENT_TOP, L_COL_W, COL_HDR_H);
    ctx.fillStyle    = "#94a3b8";
    ctx.font         = "bold 20px sans-serif";
    ctx.textAlign    = "left";
    ctx.textBaseline = "middle";
    ctx.fillText(label.toUpperCase(), colX + 16, CONTENT_TOP + COL_HDR_H / 2);
  }

  function drawTimeline(colX: number, items: SwingEvent[], emptyText: string): void {
    const dotX  = colX + DOT_OFFSET_X;
    const descX = colX + DESC_OFFSET;

    if (items.length === 0) {
      ctx.fillStyle    = "#94a3b8";
      ctx.font         = "20px sans-serif";
      ctx.textAlign    = "left";
      ctx.textBaseline = "middle";
      ctx.fillText(emptyText, colX + 16, ITEMS_TOP + 32);
      return;
    }

    for (let i = 0; i < items.length; i++) {
      const s     = items[i]!;
      const itemY = ITEMS_TOP + i * ITEM_H;
      const midY  = itemY + ITEM_H / 2;
      const color = swingColor(s);

      // Connector: thin 1px-wide rectangle from bottom of previous dot to top of this one.
      if (i > 0) {
        const connY = itemY - ITEM_H / 2 + DOT_HALF + 2;
        const connH = ITEM_H - (DOT_HALF + 2) * 2;
        ctx.fillStyle = "rgba(255,255,255,0.10)";
        ctx.fillRect(dotX, connY, 1, connH);
      }

      // Dot — filled square in team colour.
      ctx.fillStyle = color;
      ctx.fillRect(dotX - DOT_HALF, midY - DOT_HALF, DOT_HALF * 2, DOT_HALF * 2);

      // Dot halo — strokeRect at low opacity.
      ctx.strokeStyle = color;
      ctx.lineWidth   = 1;
      ctx.globalAlpha = 0.28;
      ctx.strokeRect(dotX - RING_HALF, midY - RING_HALF, RING_HALF * 2, RING_HALF * 2);
      ctx.globalAlpha = 1;

      // Clock / time label — right-aligned, left of the dot.
      ctx.fillStyle    = "#94a3b8";
      ctx.textAlign    = "right";
      ctx.textBaseline = "middle";
      setFittedFont(ctx, s.sublabel, CLOCK_MAX_X - 8, 18, 14);
      ctx.fillText(s.sublabel, colX + CLOCK_MAX_X, midY);

      // Primary description — coloured, slightly above centre. Fitted down
      // to 16px (original was 15px); only truncated (…) if still too long.
      ctx.fillStyle    = color;
      ctx.textAlign    = "left";
      ctx.textBaseline = "middle";
      setFittedFont(ctx, s.label, DESC_MAX_W, 24, 16, "bold");
      let primary = s.label;
      if (ctx.measureText(primary).width > DESC_MAX_W) {
        let iterations = 0;
        const maxIterations = 1000;
        while (primary.length > 0 && ctx.measureText(primary + "…").width > DESC_MAX_W && iterations < maxIterations) {
          primary = primary.slice(0, -1);
          iterations++;
        }
        primary += "…";
      }
      ctx.fillText(primary, descX, midY - 11);

      // Kind badge — muted label below primary.
      const badge =
        s.kind === "SCORE_RUN"        ? "scoring run"
        : s.kind === "KICKOUT_CLUSTER"  ? koLabelLC(sport)
        : s.kind === "TURNOVER_CLUSTER" ? "turnover"
        : s.kind === "LEAD_CHANGE"      ? "lead change"
        :                                 "equalised";
      ctx.fillStyle    = "#94a3b8";
      ctx.font         = "17px sans-serif";
      ctx.textAlign    = "left";
      ctx.textBaseline = "middle";
      ctx.fillText(badge.toUpperCase(), descX, midY + 16);
    }
  }

  // Full-page empty-state guard.
  if (col1Items.length === 0 && col2Items.length === 0) {
    ctx.fillStyle    = "#94a3b8";
    ctx.font         = "22px sans-serif";
    ctx.textAlign    = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(
      "Insufficient match data to derive swing events — clock or score data may be absent.",
      CANVAS_W / 2,
      (CONTENT_TOP + CONTENT_BOT) / 2,
    );
    return canvas;
  }

  // Column headers.
  drawColHeader(L_COL_X, "First Half");
  drawColHeader(R_COL_X, "Second Half");

  // Centre divider — 1px fillRect.
  ctx.fillStyle = "rgba(255,255,255,0.07)";
  ctx.fillRect(R_COL_X - 20, CONTENT_TOP, 1, CONTENT_BOT - CONTENT_TOP);

  // Render both halves.
  drawTimeline(L_COL_X, col1Items, "No significant swings detected in the first half");
  drawTimeline(R_COL_X, col2Items, "No significant swings detected in the second half");

  return canvas;
}

// ─── Page: Shot & Scoring Efficiency ─────────────────────────────────────────

/**
 * Overall shot conversion, source breakdown (Play/Free/Mark/45/Penalty/Unclassified),
 * 2-point profile, and free conversion for FOR and OPP sides.
 *
 * Two-column layout: LEFT = FOR (homeTeam), RIGHT = OPP (awayTeam).
 *
 * Source classification:
 *   FREE_SCORED / FREE_MISSED → "Free"       (kind-implicit, no SOURCE_ tag needed)
 *   FORTY_FIVE_TWO_POINT      → "45"         (kind-implicit)
 *   SHOT                      → "Unclassified" (no SOURCE_ tag assigned on this kind)
 *   GOAL/POINT/TWO_POINTER/WIDE with SOURCE_* tag → classified accordingly
 *   Any attempt with no SOURCE_ tag           → "Unclassified"
 *
 * Attempt kinds: SHOT, GOAL, POINT, WIDE, TWO_POINTER, FORTY_FIVE_TWO_POINT,
 *                FREE_MISSED, FREE_SCORED  (= PDF_KIND_SETS.SHOTS)
 * Score kinds:   GOAL, POINT, TWO_POINTER, FORTY_FIVE_TWO_POINT, FREE_SCORED
 *                (= PDF_KIND_SETS.SCORES)
 *
 * All division guarded. No ctx.roundRect() — fillRect/strokeRect only.
 */
export function makeShotEfficiencyPage(
  events: readonly PdfExportEvent[],
  report: MatchReport<PdfExportEvent>,
  homeTeam: string,
  awayTeam: string,
  pageNum: number,
  totalPages: number,
  sport: PitchSport = "gaelic",
  /**
   * "readable" — phone-readability layout used by the Full Review PDF.
   * "compact"  — the original layout, kept for the FT Snapshot PDF (which is
   *              out of scope for the readability work and must not change).
   */
  layout: "readable" | "compact" = "readable",
): HTMLCanvasElement {
  const READABLE = layout === "readable";
  const canvas = document.createElement("canvas");
  canvas.width  = CANVAS_W;
  canvas.height = CANVAS_H;
  const ctx2d = canvas.getContext("2d");
  if (!ctx2d) return canvas;
  const ctx: CanvasRenderingContext2D = ctx2d;

  const validEvts = events.filter((e) => !e.id.includes("-instant-score-"));

  fillDarkBg(ctx);
  drawTopAccentBar(ctx);
  drawPageHeader(ctx, "Shot & Scoring Efficiency", `${homeTeam} v ${awayTeam}`, pageNum, totalPages);
  drawEventCountFooter(ctx, validEvts.length);

  // ── Layout constants ──────────────────────────────────────────────────────────
  const CONTENT_TOP = 86;
  const CONTENT_BOT = CANVAS_H - 36;    // 1044
  const L_COL_X     = 24;
  const L_COL_W     = 928;
  const R_COL_X     = 968;
  // Phone readability layout: larger rows/type; Attempts · Scores · Conversion
  // are drawn as headline figures (HEADLINE_H band) instead of three rows.
  // Worst case (football, all 6 source rows + unclassified note) ends at y≈1014.
  // (compact = original values)
  const COL_HDR_H   = READABLE ? 44 : 36;
  const SEC_HDR_H   = READABLE ? 32 : 26;
  const ROW_H       = READABLE ? 36 : 32;
  const SEC_GAP     = READABLE ? 14 : 20;
  const SRC_HDR_H   = READABLE ? 28 : 22;
  const HEADLINE_H  = 112;
  const LABEL_PX    = READABLE ? 22 : 14;
  const VALUE_PX    = READABLE ? 24 : 15;
  const SRC_VALUE_PX = READABLE ? 24 : 14;
  // Source breakdown sub-column right-edge positions (relative to column left).
  // Phone readability: values sit on a rail 500px from the column edge (was
  // 916px) so a label and its value stay together when zoomed in.
  const VALUE_RAIL  = READABLE ? 500 : L_COL_W - 12;
  const SRC_ATT_X   = READABLE ? 250 : 520;
  const SRC_SC_X    = READABLE ? 335 : 640;
  const SRC_MISS_X  = READABLE ? 420 : 756;
  const SRC_CONV_X  = VALUE_RAIL;
  const ROW_STRIPE_W = READABLE ? VALUE_RAIL + 14 : L_COL_W;  // row stripes end just past the values

  const FOR_COLOR = "#4ade80";
  const OPP_COLOR = "#f87171";
  const NEUTRAL   = "#f8fafc";
  const MUTED     = "#94a3b8";

  // ── Data derivation ───────────────────────────────────────────────────────────
  type SrcKey = ScoreSource;
  type SrcRow = { label: string; att: number; sc: number; miss: number; conv: string };
  type ShootingStats = {
    totalAtt:     number;
    totalSc:      number;
    convPct:      number;
    wides:        number;
    blocked:      number;
    srcRows:      SrcRow[];
    twoPointerSc:   number;
    fortyFiveTwoSc: number;
    freeScored:   number;
    freeMissed:   number;
    freeConvPct:  number;
  };

  // The sideline puck is a scoring source in camogie only (finding CF-2).
  const SRC_KEYS: readonly SrcKey[] = sport === "camogie"
    ? ["PLAY", "FREE", "MARK", "45", "PENALTY", "SIDELINE", "UNKNOWN"]
    : ["PLAY", "FREE", "MARK", "45", "PENALTY", "UNKNOWN"];
  const SRC_LABELS: Record<SrcKey, string> = {
    PLAY:    "Open Play",
    FREE:    "Free",
    MARK:    "Mark",
    "45":    fortyFiveLabel(sport),
    PENALTY: "Penalty",
    SIDELINE: "Sideline",
    UNKNOWN: "Unclassified",
  };

  function buildStats(evts: readonly PdfExportEvent[]): ShootingStats {
    const attempts  = evts.filter((e) => PDF_KIND_SETS.SHOTS.has(e.kind));
    const scores    = evts.filter((e) => PDF_KIND_SETS.SCORES.has(e.kind));
    const totalAtt  = attempts.length;
    const totalSc   = scores.length;
    const convPct   = totalAtt > 0 ? Math.round((totalSc  / totalAtt) * 100) : 0;
    const wides     = evts.filter((e) => e.kind === "WIDE").length;
    const blocked   = evts.filter(isBlockedOrSavedAttempt).length;

    // "Unclassified" appears only when it has attempts — sources default to
    // "Open Play" at tag time, so it now only shows for legacy matches or
    // events logged outside the tagging keyboards.
    const srcRows: SrcRow[] = SRC_KEYS.map((src) => {
      const srcAtt  = attempts.filter((e) => eventSource(e) === src).length;
      const srcSc   = scores.filter((e)   => eventSource(e) === src).length;
      const srcMiss = srcAtt - srcSc;
      const srcConv = srcAtt > 0 ? `${Math.round((srcSc / srcAtt) * 100)}%` : "—";
      return { label: SRC_LABELS[src], att: srcAtt, sc: srcSc, miss: srcMiss, conv: srcConv };
    }).filter((row) => row.label !== SRC_LABELS.UNKNOWN || row.att > 0);

    const twoPointerSc   = evts.filter((e) => e.kind === "TWO_POINTER").length;
    const fortyFiveTwoSc = evts.filter((e) => e.kind === "FORTY_FIVE_TWO_POINT").length;
    const freeScored     = evts.filter((e) => isFreeScore(e)).length;
    const freeMissed     = evts.filter((e) => isFreeMiss(e)).length;
    const freeTotal      = freeScored + freeMissed;
    const freeConvPct    = freeTotal  > 0 ? Math.round((freeScored / freeTotal) * 100) : 0;

    return {
      totalAtt, totalSc, convPct, wides, blocked, srcRows,
      twoPointerSc, fortyFiveTwoSc, freeScored, freeMissed, freeConvPct,
    };
  }

  const forEvts  = validEvts.filter((e) => e.teamSide === "FOR");
  const oppEvts  = validEvts.filter((e) => e.teamSide === "OPP");
  const forStats = buildStats(forEvts);
  const oppStats = buildStats(oppEvts);

  const forPlaced = report.placedBalls.for;
  const oppPlaced = report.placedBalls.opp;
  forStats.freeScored = forPlaced.scores;
  forStats.freeMissed = forPlaced.misses;
  forStats.freeConvPct = forPlaced.attempts > 0
    ? Math.round((forPlaced.scores / forPlaced.attempts) * 100)
    : 0;
  oppStats.freeScored = oppPlaced.scores;
  oppStats.freeMissed = oppPlaced.misses;
  oppStats.freeConvPct = oppPlaced.attempts > 0
    ? Math.round((oppPlaced.scores / oppPlaced.attempts) * 100)
    : 0;

  // ── Rendering helpers ─────────────────────────────────────────────────────────

  function drawColHeader(colX: number, label: string, accentColor: string): void {
    ctx.fillStyle = "rgba(255,255,255,0.04)";
    ctx.fillRect(colX, CONTENT_TOP, L_COL_W, COL_HDR_H);
    ctx.fillStyle = accentColor;
    ctx.fillRect(colX, CONTENT_TOP, 3, COL_HDR_H);
    ctx.fillStyle    = accentColor;
    ctx.textAlign    = "left";
    ctx.textBaseline = "middle";
    if (READABLE) setFittedFont(ctx, label.toUpperCase(), L_COL_W - 28, 22, 16, "bold");
    else ctx.font = "bold 14px sans-serif";
    ctx.fillText(label.toUpperCase(), colX + 14, CONTENT_TOP + COL_HDR_H / 2);
  }

  function drawSecHeader(colX: number, cy: number, label: string, accentColor: string): number {
    ctx.fillStyle = "rgba(255,255,255,0.035)";
    ctx.fillRect(colX, cy, L_COL_W, SEC_HDR_H);
    ctx.fillStyle = accentColor;
    ctx.fillRect(colX, cy, 3, SEC_HDR_H);
    ctx.fillStyle    = accentColor;
    ctx.font         = READABLE ? "bold 20px sans-serif" : "bold 13px sans-serif";
    ctx.textAlign    = "left";
    ctx.textBaseline = "middle";
    ctx.fillText(label.toUpperCase(), colX + 14, cy + SEC_HDR_H / 2);
    return cy + SEC_HDR_H;
  }

  function drawRow(
    colX: number, cy: number,
    label: string, value: string,
    valueColor: string, isAlt: boolean,
  ): number {
    if (isAlt) {
      ctx.fillStyle = "rgba(255,255,255,0.022)";
      ctx.fillRect(colX + 3, cy, ROW_STRIPE_W - 3, ROW_H);
    }
    const mid = cy + ROW_H / 2;
    ctx.fillStyle    = MUTED;
    ctx.font         = `${LABEL_PX}px sans-serif`;
    ctx.textAlign    = "left";
    ctx.textBaseline = "middle";
    ctx.fillText(label, colX + 14, mid);
    ctx.fillStyle    = valueColor;
    ctx.font         = `bold ${VALUE_PX}px sans-serif`;
    ctx.textAlign    = "right";
    ctx.fillText(value, colX + VALUE_RAIL, mid);
    return cy + ROW_H;
  }

  /**
   * Headline figures band — the existing large-number styling (caption above a
   * big bold figure) used for Attempts · Scores · Conversion. Same strings and
   * colours as the rows they replace; nothing new is computed here.
   */
  function drawHeadlineFigures(
    colX: number, cy: number,
    figures: ReadonlyArray<{ label: string; value: string; color: string }>,
  ): number {
    const tileW = Math.floor((L_COL_W - 3) / figures.length);
    figures.forEach(({ label, value, color }, i) => {
      const tx = colX + 3 + i * tileW;
      if (i > 0) {
        ctx.fillStyle = "rgba(255,255,255,0.06)";
        ctx.fillRect(tx, cy + 14, 1, HEADLINE_H - 28);
      }
      ctx.textAlign    = "left";
      ctx.textBaseline = "middle";
      ctx.fillStyle    = MUTED;
      ctx.font         = "bold 18px sans-serif";
      ctx.fillText(label, tx + 14, cy + 24);
      ctx.fillStyle    = color;
      ctx.font         = "bold 56px sans-serif";
      ctx.fillText(value, tx + 14, cy + 74);
    });
    return cy + HEADLINE_H;
  }

  function drawSrcHeader(colX: number, cy: number): number {
    ctx.fillStyle = "rgba(255,255,255,0.04)";
    ctx.fillRect(colX + 3, cy, ROW_STRIPE_W - 3, SRC_HDR_H);
    const mid = cy + SRC_HDR_H / 2;
    ctx.fillStyle    = MUTED;
    ctx.font         = READABLE ? "bold 16px sans-serif" : "bold 11px sans-serif";
    ctx.textBaseline = "middle";
    const colDefs: Array<[number, string]> = [
      [SRC_ATT_X,  "ATT"],
      [SRC_SC_X,   "SC"],
      [SRC_MISS_X, "MISS"],
      [SRC_CONV_X, "CONV%"],
    ];
    for (const [rx, lbl] of colDefs) {
      ctx.textAlign = "right";
      ctx.fillText(lbl, colX + rx, mid);
    }
    ctx.textAlign = "left";
    ctx.fillText("SOURCE", colX + 14, mid);
    return cy + SRC_HDR_H;
  }

  function drawSrcRow(
    colX: number, cy: number,
    row: SrcRow, accentColor: string, isAlt: boolean,
  ): number {
    if (isAlt) {
      ctx.fillStyle = "rgba(255,255,255,0.022)";
      ctx.fillRect(colX + 3, cy, ROW_STRIPE_W - 3, ROW_H);
    }
    const mid      = cy + ROW_H / 2;
    const hasData  = row.att > 0;
    ctx.fillStyle    = hasData ? NEUTRAL : MUTED;
    ctx.font         = `${LABEL_PX}px sans-serif`;
    ctx.textAlign    = "left";
    ctx.textBaseline = "middle";
    ctx.fillText(row.label, colX + 14, mid);
    const vc = hasData ? accentColor : MUTED;
    const vals: Array<[number, string]> = [
      [SRC_ATT_X,  row.att > 0 ? String(row.att)  : "—"],
      [SRC_SC_X,   row.sc  > 0 ? String(row.sc)   : "—"],
      [SRC_MISS_X, row.att > 0 ? String(row.miss) : "—"],
      [SRC_CONV_X, row.conv],
    ];
    ctx.font      = `bold ${SRC_VALUE_PX}px sans-serif`;
    ctx.textAlign = "right";
    for (const [rx, val] of vals) {
      ctx.fillStyle = vc;
      ctx.fillText(val, colX + rx, mid);
    }
    return cy + ROW_H;
  }

  function drawColumn(colX: number, stats: ShootingStats, accentColor: string): void {
    let cy = CONTENT_TOP + COL_HDR_H + 8;

    // ── Section 1: Overall Conversion ─────────────────────────────────────────
    cy = drawSecHeader(colX, cy, "Overall Conversion", accentColor);
    if (READABLE) {
      cy = drawHeadlineFigures(colX, cy, [
        { label: "Attempts",   value: String(stats.totalAtt), color: NEUTRAL },
        { label: "Scores",     value: String(stats.totalSc),
          color: stats.totalAtt > 0 ? accentColor : MUTED },
        { label: "Conversion", value: stats.totalAtt > 0 ? `${stats.convPct}%` : "—",
          color: stats.totalAtt > 0 ? accentColor : MUTED },
      ]);
    } else {
      cy = drawRow(colX, cy, "Attempts",        String(stats.totalAtt),
        NEUTRAL, false);
      cy = drawRow(colX, cy, "Scores",          String(stats.totalSc),
        stats.totalAtt > 0 ? accentColor : MUTED, true);
      cy = drawRow(colX, cy, "Conversion",      stats.totalAtt > 0 ? `${stats.convPct}%` : "—",
        stats.totalAtt > 0 ? accentColor : MUTED, false);
    }
    cy = drawRow(colX, cy, "Wides",           String(stats.wides),
      NEUTRAL, true);
    cy = drawRow(colX, cy, "Blocked / Saved", String(stats.blocked),
      NEUTRAL, false);
    cy += SEC_GAP;

    // ── Section 2: Source Breakdown ───────────────────────────────────────────
    cy = drawSecHeader(colX, cy, "Source Breakdown", accentColor);
    cy = drawSrcHeader(colX, cy);
    stats.srcRows.forEach((row, i) => {
      cy = drawSrcRow(colX, cy, row, accentColor, i % 2 === 1);
    });
    const unclassifiedAtt = stats.srcRows.find((r) => r.label === SRC_LABELS.UNKNOWN)?.att ?? 0;
    if (unclassifiedAtt > 0) {
      ctx.fillStyle    = "#fbbf24";
      ctx.font         = READABLE ? "italic 18px sans-serif" : "italic 13px sans-serif";
      ctx.textAlign    = "left";
      ctx.textBaseline = "middle";
      ctx.fillText(
        `${unclassifiedAtt} shot${unclassifiedAtt !== 1 ? "s" : ""} logged without a source`,
        colX + 14, cy + (READABLE ? 13 : 11),
      );
      cy += READABLE ? 26 : 22;
    }
    cy += SEC_GAP;

    // ── Section 3: 2-Point Profile (football only — hurling / camogie have no two-point score) ──
    if (!isPuck(sport)) {
      cy = drawSecHeader(colX, cy, "2-Point Profile", accentColor);
      cy = drawRow(colX, cy, "Two-point scores", String(stats.twoPointerSc),
        stats.twoPointerSc   > 0 ? accentColor : MUTED, false);
      cy = drawRow(colX, cy, "45+2 Scores",        String(stats.fortyFiveTwoSc),
        stats.fortyFiveTwoSc > 0 ? accentColor : MUTED, true);
      const totalTwoSc = stats.twoPointerSc + stats.fortyFiveTwoSc;
      cy = drawRow(colX, cy, "Total 2PT Scores",   String(totalTwoSc),
        totalTwoSc > 0 ? accentColor : MUTED, false);
      cy = drawRow(colX, cy, "Total 2PT Pts Value", String(totalTwoSc * 2),
        totalTwoSc > 0 ? NEUTRAL    : MUTED, true);
      cy += SEC_GAP;
    }

    // ── Section 4: Free Conversion ────────────────────────────────────────────
    cy = drawSecHeader(colX, cy, "Free Conversion", accentColor);
    const freeTotal = stats.freeScored + stats.freeMissed;
    cy = drawRow(colX, cy, "Placed Scored", String(stats.freeScored),
      stats.freeScored > 0 ? accentColor : MUTED, false);
    cy = drawRow(colX, cy, "Placed Missed", String(stats.freeMissed),
      stats.freeMissed > 0 ? NEUTRAL    : MUTED, true);
    cy = drawRow(colX, cy, "Placed Conv %", freeTotal > 0 ? `${stats.freeConvPct}%` : "—",
      freeTotal        > 0 ? accentColor : MUTED, false);
  }

  // Centre divider
  ctx.fillStyle = "rgba(255,255,255,0.07)";
  ctx.fillRect(R_COL_X - 20, CONTENT_TOP, 1, CONTENT_BOT - CONTENT_TOP);

  // Column headers
  drawColHeader(L_COL_X, `FOR — ${homeTeam}`, FOR_COLOR);
  drawColHeader(R_COL_X, `OPP — ${awayTeam}`, OPP_COLOR);

  // Render both sides
  drawColumn(L_COL_X, forStats, FOR_COLOR);
  drawColumn(R_COL_X, oppStats, OPP_COLOR);

  // 2-point silence insight — football only (no arc in hurling/camogie)
  const total2ptBothSides =
    forStats.twoPointerSc + forStats.fortyFiveTwoSc +
    oppStats.twoPointerSc + oppStats.fortyFiveTwoSc;
  if (!isPuck(sport) && validEvts.length > 0 && total2ptBothSides === 0) {
    ctx.fillStyle    = "#fbbf24";
    ctx.font         = "italic 17px sans-serif";
    ctx.textAlign    = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(
      "No 2-point attempts recorded by either side.",
      CANVAS_W / 2, CONTENT_BOT + 14,
    );
  }

  return canvas;
}

// ─── Chapter label stamper ───────────────────────────────────────────────────

/**
 * Post-renders a small chapter label chip onto an already-built canvas.
 * Called from exportReviewPdf on the first page of each chapter so that
 * the label appears in the top-right area without modifying any page builder.
 */
function stampChapterLabel(
  canvas: HTMLCanvasElement,
  label: string,
  accentColor: string,
): void {
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  ctx.save();
  ctx.font = "bold 15px sans-serif";
  ctx.textBaseline = "middle";
  ctx.textAlign = "left";
  const text = label.toUpperCase();
  const tw = ctx.measureText(text).width;
  const chipW = tw + 20;
  const chipH = 20;
  const chipX = CANVAS_W - 24 - chipW;
  const chipY = 14;
  ctx.fillStyle = accentColor + "33";
  ctx.fillRect(chipX, chipY, chipW, chipH);
  ctx.fillStyle = accentColor;
  ctx.fillText(text, chipX + 10, chipY + chipH / 2);
  ctx.restore();
}

// ─── Layer badge ─────────────────────────────────────────────────────────────
// Stamps a small engine-ownership badge onto an already-rendered canvas page.
// Positioned at top-right, below the page number, above the header divider.
// Matches the same chip style as stampChapterLabel for visual consistency.

type LayerKind = "STATISTICS" | "POSSESSION" | "CHAIN" | "MIXED";

const LAYER_COLOURS: Record<LayerKind, string> = {
  STATISTICS: "#60a5fa",   // steel blue
  POSSESSION: "#34d399",   // emerald
  CHAIN:      "#818cf8",   // violet
  MIXED:      "#94a3b8",   // slate  (dual-engine pages)
};

const LAYER_LABELS: Record<LayerKind, string[]> = {
  STATISTICS: ["STATISTICS"],
  POSSESSION: ["POSSESSION"],
  CHAIN:      ["CHAIN"],
  MIXED:      ["POSSESSION", "CHAIN"],   // two stacked chips for dual-engine pages
};

function stampLayerBadge(
  canvas: HTMLCanvasElement,
  layer: LayerKind,
  placement: "stacked" | "inline" = "stacked",
): void {
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  ctx.save();
  ctx.font = "bold 13px sans-serif";
  ctx.textBaseline = "middle";
  ctx.textAlign = "left";

  const chips = LAYER_LABELS[layer];

  if (placement === "inline") {
    // Full Review header: chips sit side by side on the wordmark row (y=62),
    // ending just left of the "PáircVision" wordmark, so they no longer
    // overlap the wordmark or the page number (stacked placement did).
    ctx.save();
    ctx.font = "italic 18px sans-serif";
    const wordmarkW = ctx.measureText("PáircVision").width;
    ctx.restore();
    const chipH = 18;
    const chipGap = 6;
    const chipY = 62 - chipH / 2;
    let right = CANVAS_W - 24 - wordmarkW - 14;
    for (let i = chips.length - 1; i >= 0; i--) {
      const label = chips[i];
      const colour = chips.length === 1 ? LAYER_COLOURS[layer] : (i === 0 ? LAYER_COLOURS.POSSESSION : LAYER_COLOURS.CHAIN);
      const chipW = ctx.measureText(label).width + 16;
      const chipX = right - chipW;
      ctx.fillStyle = colour + "33";
      ctx.fillRect(chipX, chipY, chipW, chipH);
      ctx.fillStyle = colour;
      ctx.fillText(label, chipX + 8, chipY + chipH / 2);
      right = chipX - chipGap;
    }
    ctx.restore();
    return;
  }
  const chipH = 16;
  const chipGap = 4;
  const startY = 51 - ((chips.length - 1) * (chipH + chipGap)) / 2;

  chips.forEach((label, i) => {
    const colour = chips.length === 1 ? LAYER_COLOURS[layer] : (i === 0 ? LAYER_COLOURS.POSSESSION : LAYER_COLOURS.CHAIN);
    const tw = ctx.measureText(label).width;
    const chipW = tw + 16;
    const chipX = CANVAS_W - 24 - chipW;
    const chipY = startY + i * (chipH + chipGap);
    ctx.fillStyle = colour + "33";
    ctx.fillRect(chipX, chipY, chipW, chipH);
    ctx.fillStyle = colour;
    ctx.fillText(label, chipX + 8, chipY + chipH / 2);
  });

  ctx.restore();
}

// ─── How To Read This Report page ────────────────────────────────────────────

/** "Understanding PáircVision Analytics" content (three report parts and the restart footnotes).
 *  Extracted unchanged from makeHowToReadPage so the A4 page shows identical copy. */
export type HowToReadLayer = { colour: string; title: string; subtitle: string; question: string; body: string; surfaces: string[] };
export function buildHowToReadContent(sport: PitchSport = "gaelic"): { layers: HowToReadLayer[]; footnotes: string[] } {
  const layers: HowToReadLayer[] = [
    {
      colour:   "#60a5fa",
      title:    "PART 1 — MATCH FACTS",
      subtitle: PART_QUESTIONS.MATCH_FACTS,
      question: "Raw match events, exactly as they were recorded.",
      body:     `Scores, shots, ${koLabelPluralLC(sport)}, turnovers and frees — the numbers you would record on a clipboard.`,
      surfaces: ["Scoring Breakdown", "Match Event Timeline", "Game Segments", "Player Breakdown", "Shot Pitch Maps", "Shot Efficiency", "Zone Analysis", "Pitch Overviews"],
    },
    {
      colour:   "#34d399",
      title:    "PART 2 — POSSESSION FACTS",
      subtitle: PART_QUESTIONS.POSSESSION_FACTS,
      question: "Every restart, turnover and free is followed to its immediate outcome.",
      body:     "Each possession is tracked from its start to its immediate result — a score, a wide, or possession lost. This is the official source of truth for what we won or lost, and where.",
      surfaces: ["Opposition Facts", "Restart Analysis", "Turnover Analysis", freeAnalysisTitle(sport)],
    },
    {
      colour:   "#818cf8",
      title:    "PART 3 — GAME ORIGIN / CHAIN ANALYSIS",
      subtitle: PART_QUESTIONS.GAME_ORIGIN,
      question: "Where did the possessions that eventually produced scores begin?",
      body:     "A chain traces a full attack, even when it spans multiple possessions. A turnover → free won → score is one chain. This layer shows where scoring possessions began — it does not establish tactical causation. If a restart isn't logged live, the next score attributes to From General Play — origin chains only know what was captured.",
      surfaces: ["Scoring Possession Origins", "Player Chain Involvement", "Opposition Origin & Chain Analysis", "Intelligence Summary", "Match Markers", "Chain Intelligence", "Restart Chain Analysis", "Turnover Chain Analysis", "Scoring Momentum"],
    },
  ];
  return { layers, footnotes: [restartAttributionFootnote(sport), restartExplainerLine(sport)] };
}

/** Pre-light-theme layout — no longer used by the Full Review; kept for comparison until owner sign-off. */
export function makeHowToReadPage(
  homeTeam: string,
  awayTeam: string,
  pageNum: number,
  totalPages: number,
  sport: PitchSport = "gaelic",
): HTMLCanvasElement {
  const canvas = document.createElement("canvas");
  canvas.width = CANVAS_W;
  canvas.height = CANVAS_H;
  const ctx = canvas.getContext("2d");
  if (!ctx) return canvas;

  fillDarkBg(ctx);
  drawTopAccentBar(ctx);
  drawPageHeader(ctx, "Understanding PáircVision Analytics", `${homeTeam} v ${awayTeam}`, pageNum, totalPages);

  ctx.save();
  ctx.textBaseline = "top";

  // ── Three-layer explanation ───────────────────────────────────────────────
  const COL = 90;
  const COL2 = 680;
  const COL3 = 1270;
  const TOP = 120;
  const CARD_W = 520;
  const CARD_H = 780;

  const { layers } = buildHowToReadContent(sport);

  [COL, COL2, COL3].forEach((cx, i) => {
    const layer = layers[i];
    const { colour } = layer;

    // Card background
    ctx.fillStyle = "rgba(255,255,255,0.03)";
    ctx.fillRect(cx, TOP, CARD_W, CARD_H);

    // Left accent bar
    ctx.fillStyle = colour;
    ctx.fillRect(cx, TOP, 4, CARD_H);

    let y = TOP + 32;

    // Layer title
    ctx.fillStyle = colour;
    ctx.font = "bold 20px sans-serif";
    ctx.textAlign = "left";
    ctx.fillText(layer.title, cx + 22, y);
    y += 36;

    // Subtitle
    ctx.fillStyle = "#f8fafc";
    ctx.font = "bold 24px sans-serif";
    const subtitleLines = wrapText(ctx, layer.subtitle, CARD_W - 44);
    subtitleLines.forEach((line) => { ctx.fillText(line, cx + 22, y); y += 28; });
    y += 8;

    // Divider
    ctx.strokeStyle = colour + "44";
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(cx + 22, y); ctx.lineTo(cx + CARD_W - 22, y); ctx.stroke();
    y += 20;

    // Question
    ctx.fillStyle = "#94a3b8";
    ctx.font = "italic 19px sans-serif";
    const qLines = wrapText(ctx, `"${layer.question}"`, CARD_W - 44);
    qLines.forEach((line) => { ctx.fillText(line, cx + 22, y); y += 24; });
    y += 14;

    // Body
    ctx.fillStyle = "#cbd5e1";
    ctx.font = "18px sans-serif";
    const bodyLines = wrapText(ctx, layer.body, CARD_W - 44);
    bodyLines.forEach((line) => { ctx.fillText(line, cx + 22, y); y += 22; });
    y += 20;

    // Divider
    ctx.strokeStyle = "rgba(255,255,255,0.07)";
    ctx.beginPath();
    ctx.moveTo(cx + 22, y); ctx.lineTo(cx + CARD_W - 22, y); ctx.stroke();
    y += 20;

    // "Found in this report:" label
    ctx.fillStyle = "#64748b";
    ctx.font = "bold 15px sans-serif";
    ctx.fillText("FOUND IN THIS REPORT", cx + 22, y);
    y += 24;

    // Surface list
    ctx.fillStyle = "#94a3b8";
    ctx.font = "17px sans-serif";
    layer.surfaces.forEach((s) => {
      ctx.fillText(`· ${s}`, cx + 22, y);
      y += 22;
    });
  });

  // ── Footer disclaimers — canonical restart vocabulary ─────────────────────
  ctx.fillStyle = "#475569";
  ctx.font = "italic 16px sans-serif";
  ctx.textAlign = "center";
  ctx.fillText(restartAttributionFootnote(sport), CANVAS_W / 2, CANVAS_H - 58);
  ctx.fillText(restartExplainerLine(sport), CANVAS_W / 2, CANVAS_H - 36);

  ctx.restore();
  return canvas;
}

// ─── Chapter divider page ─────────────────────────────────────────────────────

/** Pre-Phase-3 (16:9) layout — no longer used by the Full Review; kept for comparison until owner sign-off. */
export function makeChapterDividerPage(
  chapterNum: number,
  title: string,
  layerName: string,
  description: string,
  coachQuestion: string,
  contents: readonly string[],
  accentColour: string,
  pageNum: number,
  totalPages: number,
): HTMLCanvasElement {
  const canvas = document.createElement("canvas");
  canvas.width = CANVAS_W;
  canvas.height = CANVAS_H;
  const ctx = canvas.getContext("2d");
  if (!ctx) return canvas;

  fillDarkBg(ctx);

  // ── Left accent bar ───────────────────────────────────────────────────────
  ctx.fillStyle = accentColour;
  ctx.fillRect(0, 0, 12, CANVAS_H);

  // ── Top accent gradient bar ───────────────────────────────────────────────
  const g = ctx.createLinearGradient(12, 0, CANVAS_W, 0);
  g.addColorStop(0, accentColour + "22");
  g.addColorStop(1, "transparent");
  ctx.fillStyle = g;
  ctx.fillRect(12, 0, CANVAS_W - 12, 6);

  // ── Page number (top-right, consistent with all other pages) ──────────────
  ctx.save();
  ctx.fillStyle = "#94a3b8";
  ctx.font = "19px sans-serif";
  ctx.textBaseline = "middle";
  ctx.textAlign = "right";
  ctx.fillText(`${pageNum} / ${totalPages}`, CANVAS_W - 24, 38);
  ctx.restore();

  // ── Content ───────────────────────────────────────────────────────────────
  const LEFT = 80;
  let y = 180;
  ctx.save();
  ctx.textBaseline = "top";

  // Chapter label
  ctx.fillStyle = accentColour;
  ctx.font = `bold 22px sans-serif`;
  ctx.textAlign = "left";
  ctx.fillText(`CHAPTER ${chapterNum}`, LEFT, y);
  y += 50;

  // Main title — large
  ctx.fillStyle = "#f8fafc";
  ctx.font = `bold 72px sans-serif`;
  const titleLines = wrapText(ctx, title, CANVAS_W - LEFT - 80);
  titleLines.forEach((line) => { ctx.fillText(line, LEFT, y); y += 84; });
  y += 4;

  // Layer name
  ctx.fillStyle = accentColour;
  ctx.font = `bold 33px sans-serif`;
  ctx.fillText(layerName, LEFT, y);
  y += 52;

  // Accent divider
  ctx.strokeStyle = accentColour + "55";
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(LEFT, y); ctx.lineTo(LEFT + 560, y); ctx.stroke();
  y += 28;

  // Description
  ctx.fillStyle = "#94a3b8";
  ctx.font = `italic 24px sans-serif`;
  ctx.fillText(`"${description}"`, LEFT, y);
  y += 50;

  // Coach question
  ctx.fillStyle = "#64748b";
  ctx.font = `22px sans-serif`;
  ctx.fillText(`Coach question answered: "${coachQuestion}"`, LEFT, y);
  y += 60;

  // Contents header
  ctx.fillStyle = "#64748b";
  ctx.font = `bold 17px sans-serif`;
  ctx.fillText("THIS CHAPTER CONTAINS", LEFT, y);
  y += 28;

  // Contents list
  ctx.fillStyle = "#94a3b8";
  ctx.font = `20px sans-serif`;
  contents.forEach((item) => {
    ctx.fillText(`· ${item}`, LEFT, y);
    y += 28;
  });

  ctx.restore();

  // ── Brand footer ──────────────────────────────────────────────────────────
  ctx.save();
  ctx.fillStyle = accentColour + "66";
  ctx.font = "bold 15px sans-serif";
  ctx.textBaseline = "middle";
  ctx.textAlign = "right";
  ctx.fillText("PÁIRCVISION", CANVAS_W - 24, CANVAS_H - 24);
  ctx.restore();

  return canvas;
}

// ─── Text wrap helper (used by How To Read page) ─────────────────────────────

function wrapText(ctx: CanvasRenderingContext2D, text: string, maxWidth: number): string[] {
  const words = text.split(" ");
  const lines: string[] = [];
  let current = "";
  for (const word of words) {
    const test = current ? `${current} ${word}` : word;
    if (ctx.measureText(test).width <= maxWidth) {
      current = test;
    } else {
      if (current) lines.push(current);
      current = word;
    }
  }
  if (current) lines.push(current);
  return lines;
}


// ─── Half-by-half pitch maps (Restart, Turnover, Free Kick Analysis) ────────
//
// Each column: title, callout, colour legend, then a FIRST HALF and a SECOND
// HALF pitch. Every event is turned to the home team's view (home attacks
// left → right on both halves) by halfMaps.ts, which also counts any event
// that cannot be plotted (no half recorded / no location) so the page can say so.
// The column uses the bottom of the A4 canvas that legacy pages leave empty;
// the strip panels below are moved down by the same amount (halfMapShift).

type HalfMapLegend = { colour: string; label: string };

/** Extra height the A4 frame adds below the 1080 px legacy layout (0 outside the A4 pipeline). */
function halfMapShift(canvas: HTMLCanvasElement): number {
  const h = canvas?.height;
  return typeof h === "number" && h > CANVAS_H ? h - CANVAS_H : 0;
}

function drawHalfMapColumn<E extends PdfExportEvent>(
  ctx: CanvasRenderingContext2D, sport: PitchSport,
  x: number, y: number, w: number, h: number,
  opts: {
    title: string; accent: string; count: number;
    headline: string; bullets: [string, string];
    legend: HalfMapLegend[];
    model: HalfMapModel<E>;
    summary: (block: HalfMapBlock<E>) => string;
    homeTeam: string; awayTeam: string;
  },
): void {
  const { model } = opts;
  dpPitchTitle(ctx, x, y, w, opts.title, opts.count, opts.accent);
  dpPitchCallout(ctx, x, y + DP_TITLE_H, w, 106 - DP_TITLE_H, opts.headline, opts.bullets[0], opts.bullets[1], opts.accent);
  // Legend row.
  let ly = y + 106 + 4;
  ctx.save();
  ctx.fillStyle = "rgba(0,0,0,0.30)"; ctx.fillRect(x, ly, w, 34);
  ctx.textBaseline = "middle"; ctx.textAlign = "left";
  const legendText = opts.legend.reduce((sum, l) => sum + 48 + (ctx.font = "17px sans-serif", ctx.measureText(l.label).width), 0);
  const legendPx = legendText > w - 20 ? Math.max(13, Math.floor(17 * (w - 20) / legendText)) : 17;
  ctx.font = `${legendPx}px sans-serif`;
  let lx = x + 14;
  for (const l of opts.legend) {
    // Legend swatch: a square key, so it is never mistaken for (or counted as) a plotted marker.
    ctx.fillStyle = l.colour; ctx.fillRect(lx + 1, ly + 10, 14, 14);
    ctx.strokeStyle = "rgba(0,0,0,0.65)"; ctx.lineWidth = 1.5; ctx.strokeRect(lx + 1, ly + 10, 14, 14);
    ctx.fillStyle = "#e2e8f0"; ctx.fillText(l.label, lx + 22, ly + 17);
    lx += 22 + ctx.measureText(l.label).width + 26;
  }
  ctx.restore();
  ly += 34 + 6;
  const note = notPlottedNote(model);
  const NOTE_H = note ? 30 : 0;
  const blockH = (y + h - ly - NOTE_H) / model.halves.length;
  const homeGoal = truncTeam(opts.homeTeam, 12), awayGoal = truncTeam(opts.awayTeam, 12);
  model.halves.forEach((b, i) => {
    const by = ly + i * blockH;
    const BAND = 34;
    // Band: half label · this half's counts · attacking direction.
    ctx.save();
    ctx.fillStyle = opts.accent + "26"; ctx.fillRect(x, by, w, BAND);
    ctx.textBaseline = "middle";
    ctx.font = "bold 19px sans-serif"; ctx.fillStyle = "#f1f5f9"; ctx.textAlign = "left";
    ctx.fillText(b.label, x + 12, by + BAND / 2);
    const lw = ctx.measureText(b.label).width;
    const arrow = `${truncTeam(opts.homeTeam, 16)} attack →`;
    ctx.font = "bold 18px sans-serif";
    const aw = ctx.measureText(arrow).width;
    const summary = opts.summary(b);
    setFittedFont(ctx, summary, w - 12 - lw - 18 - aw - 24, 18, 14);
    ctx.fillStyle = "#cbd5e1";
    ctx.fillText(summary, x + 12 + lw + 18, by + BAND / 2);
    ctx.textAlign = "right"; ctx.font = "bold 18px sans-serif"; ctx.fillStyle = "#4ade80";
    ctx.fillText(arrow, x + w - 12, by + BAND / 2);
    ctx.restore();
    // Pitch in the existing drawn proportions (938 × 538), centred, goal labels beside each end.
    const avail = blockH - BAND - 10;
    const pw = Math.min(w - 2 * 112, avail * (938 / 538));
    const ph = pw / (938 / 538);
    const px = x + (w - pw) / 2, py = by + BAND + 4 + (avail - ph) / 2;
    const inner = renderPitch(ctx, sport, { x: px, y: py, w: pw, h: ph });
    // Thirds (the zone map's length thirds), from the home team's view.
    ctx.save();
    ctx.strokeStyle = "rgba(255,255,255,0.55)"; ctx.lineWidth = 2; ctx.setLineDash([10, 8]);
    for (const f of [1 / 3, 2 / 3]) { ctx.beginPath(); ctx.moveTo(inner.x + inner.w * f, inner.y); ctx.lineTo(inner.x + inner.w * f, inner.y + inner.h); ctx.stroke(); }
    ctx.setLineDash([]);
    ctx.font = "bold 15px sans-serif"; ctx.fillStyle = "rgba(255,255,255,0.85)"; ctx.textAlign = "center"; ctx.textBaseline = "top";
    ["DEFENSIVE THIRD", "MIDDLE THIRD", "ATTACKING THIRD"].forEach((t, k) => ctx.fillText(t, inner.x + inner.w * (k + 0.5) / 3, inner.y + 6));
    ctx.restore();
    ctx.save();
    ctx.textBaseline = "middle"; ctx.font = "bold 17px sans-serif"; ctx.fillStyle = "#e2e8f0";
    const mid = py + ph / 2;
    ctx.textAlign = "right";
    ctx.fillText(homeGoal, px - 10, mid - 12); ctx.fillText("goal ◀", px - 10, mid + 12);
    ctx.textAlign = "left";
    ctx.fillText(awayGoal, px + pw + 10, mid - 12); ctx.fillText("▶ goal", px + pw + 10, mid + 12);
    ctx.restore();
    const r = Math.max(7, inner.w * 0.006);   // renderEventMarkers' radius
    for (const pt of b.points) drawEventMarkerDot(ctx, inner.x + pt.px * inner.w, inner.y + pt.py * inner.h, r, pt.colour);
  });
  if (note) {
    ctx.save();
    ctx.font = "italic 17px sans-serif"; ctx.fillStyle = "#fbbf24"; ctx.textBaseline = "middle"; ctx.textAlign = "left";
    ctx.fillText(note, x + 12, y + h - NOTE_H / 2, w - 24);
    ctx.restore();
  }
}

// Placed-ball attempts on the free maps keep the canonical shot-outcome colours.
const PLACED_LEGEND: readonly { colour: string; label: string }[] = [
  { colour: EVENT_COLORS.GOAL, label: "Placed goal" },
  { colour: EVENT_COLORS.FREE_SCORED, label: "Placed Scored" },
  { colour: EVENT_COLORS.TWO_POINTER, label: "Placed two-pointer" },
  { colour: EVENT_COLORS.FREE_MISSED, label: "Placed Missed" },
  { colour: EVENT_COLORS.SHOT, label: "Placed blocked / saved" },
];

// ─── Dual-pitch visual analysis pages ────────────────────────────────────────
//
// Three page builders — Restart, Turnover, Free — each showing two pitches
// side-by-side (FOR left / OPP right) plus a 3-panel stats strip at the bottom.
// These replace the 2×2 quad map pages for their chapters; the companion
// chain/punishment detail pages remain unchanged.

// Shared geometry (all three builders use the same canvas layout).
const DP_LEFT_X  = 16;
const DP_PITCH_W = 938;
const DP_RIGHT_X = DP_LEFT_X + DP_PITCH_W + 12;   // 966
const DP_PITCH_Y = 82;
const DP_TITLE_H = 26;
const DP_PITCH_H = 660;
const DP_STRIP_Y = DP_PITCH_Y + DP_PITCH_H + 10;  // 752
const DP_PANEL_W = Math.floor((CANVAS_W - 32 - 24) / 3); // 621
const DP_P1_X    = 16;
const DP_P2_X    = DP_P1_X + DP_PANEL_W + 12;     // 649
const DP_P3_X    = DP_P2_X + DP_PANEL_W + 12;     // 1282
const DP_P3_W    = CANVAS_W - DP_P3_X - 16;       // 622
const DP_STRIP_H = CANVAS_H - DP_STRIP_Y - 14;    // 314

// Mini-bar layout constants.
const DP_BAR_OFFSET = 230;  // px from panel left edge where bar column starts
const DP_BAR_MAX_W  = 110;  // max bar fill width in px
const DP_BAR_H      =   8;  // bar height in px

/** Builds a pill-shaped path without filling. Safari < 15.4 — no ctx.roundRect. */
function dpRoundedRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number): void {
  const r = Math.min(h / 2, w / 2);
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + w - r, y);
  ctx.arc(x + w - r, y + r, r, -Math.PI / 2, Math.PI / 2);
  ctx.lineTo(x + r, y + h);
  ctx.arc(x + r, y + r, r, Math.PI / 2, -Math.PI / 2);
  ctx.closePath();
}

function dpPitchTitle(
  ctx: CanvasRenderingContext2D,
  x: number, y: number, w: number,
  label: string, count: number, accent: string,
): void {
  ctx.save();
  ctx.fillStyle = accent + "1e";  // ~12% tint
  ctx.fillRect(x, y, w, DP_TITLE_H);
  ctx.fillStyle = accent;
  ctx.fillRect(x, y, 3, DP_TITLE_H);
  ctx.font = "bold 15px sans-serif";
  ctx.textBaseline = "middle";
  ctx.textAlign = "left";
  ctx.fillText(label.toUpperCase(), x + 12, y + DP_TITLE_H / 2);
  ctx.fillStyle = "#64748b";
  ctx.font = "14px sans-serif";
  ctx.textAlign = "right";
  ctx.fillText(`${count} events`, x + w - 10, y + DP_TITLE_H / 2);
  ctx.restore();
}

/**
 * Draws a headline + 2-bullet callout band between the pitch title bar and inner pitch.
 * headline — large bold summary (21px), displayed first.
 * bullet1/bullet2 — supporting detail (14px), displayed below with accent dot.
 * y/h describe the callout area (DP_PITCH_Y + DP_TITLE_H → DP_PITCH_Y + CALLOUT_H).
 */
function dpPitchCallout(
  ctx: CanvasRenderingContext2D,
  x: number, y: number, w: number, h: number,
  headline: string,
  bullet1: string, bullet2: string,
  accentColor: string,
): void {
  ctx.save();
  ctx.fillStyle = "rgba(0,0,0,0.30)";
  ctx.fillRect(x, y, w, h);
  ctx.fillStyle = accentColor;
  ctx.fillRect(x, y, 3, h);

  ctx.fillStyle = "#f1f5f9";
  ctx.font = "bold 23px sans-serif";
  ctx.textBaseline = "middle";
  ctx.textAlign = "left";
  ctx.fillText(headline, x + 26, y + 20, w - 34);

  [bullet1, bullet2].forEach((text, i) => {
    const cy = y + 48 + i * 22;
    ctx.fillStyle = accentColor + "cc";
    ctx.beginPath();
    ctx.arc(x + 14, cy, 3, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = "#94a3b8";
    ctx.font = "16px sans-serif";
    ctx.textBaseline = "middle";
    ctx.textAlign = "left";
    ctx.fillText(text, x + 26, cy, w - 34);
  });

  ctx.restore();
}

/**
 * Draws a panel card background with subtle border, left accent bar, and title.
 * Returns the y coordinate where content should start.
 */
function dpPanelStart(
  ctx: CanvasRenderingContext2D,
  x: number, y: number, w: number, h: number,
  title: string, accent: string,
): number {
  ctx.save();

  // Card background
  ctx.fillStyle = "rgba(255,255,255,0.022)";
  ctx.fillRect(x, y, w, h);

  // Subtle perimeter border
  ctx.strokeStyle = "rgba(255,255,255,0.07)";
  ctx.lineWidth = 1;
  ctx.strokeRect(x + 0.5, y + 0.5, w - 1, h - 1);

  // Left accent bar
  ctx.fillStyle = accent;
  ctx.fillRect(x, y, 3, h);

  // Panel title — brighter than stat labels to anchor the eye
  // (phone readability: 15→18px).
  ctx.fillStyle = "#f1f5f9";
  setFittedFont(ctx, title.toUpperCase(), w - 28, 18, 14, "bold");
  ctx.textBaseline = "middle";
  ctx.textAlign = "left";
  ctx.fillText(title.toUpperCase(), x + 14, y + 16);

  // Title separator
  ctx.strokeStyle = "rgba(255,255,255,0.08)";
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(x + 3, y + 30);
  ctx.lineTo(x + w, y + 30);
  ctx.stroke();

  ctx.restore();
  return y + 34;
}

/**
 * Standard key-value stat row (ROW_H = 26 — unchanged so every strip keeps
 * its height). Phone readability: label 13→17px and value 15→19px, each
 * stepped down only as far as needed to fit (never below the original size,
 * never squeezed).
 */
function dpStatRow(
  ctx: CanvasRenderingContext2D,
  x: number, cy: number, w: number,
  label: string, value: string, valueColor: string, isAlt: boolean,
): number {
  const ROW_H = 26;
  if (isAlt) {
    ctx.fillStyle = "rgba(255,255,255,0.025)";
    ctx.fillRect(x + 3, cy, w - 3, ROW_H);
  }
  const mid = cy + ROW_H / 2;
  const valuePx = setFittedFont(ctx, value, Math.round((w - 18) * 0.55), 19, 15, "bold");
  const valueW = ctx.measureText(value).width;
  ctx.fillStyle = "#94a3b8";
  ctx.textBaseline = "middle";
  ctx.textAlign = "left";
  setFittedFont(ctx, label, w - 18 - valueW - 16, 17, 13);
  ctx.fillText(label, x + 10, mid);
  ctx.fillStyle = valueColor;
  ctx.font = `bold ${valuePx}px sans-serif`;
  ctx.textAlign = "right";
  ctx.fillText(value, x + w - 8, mid);
  return cy + ROW_H;
}

/**
 * Mini-bar row: label | rounded bar indicator | bold value.
 *
 * fraction ∈ [0,1] — controls how much of DP_BAR_MAX_W is filled.
 * Numbers remain visible right-aligned; the bar is a visual indicator only.
 * Minimum fill = one rounded cap (DP_BAR_H px) when fraction > 0.
 */
function dpMiniBarRow(
  ctx: CanvasRenderingContext2D,
  x: number, cy: number, w: number,
  label: string, value: string,
  fraction: number,
  barColor: string, valueColor: string,
  isAlt: boolean,
): number {
  const ROW_H = 26;
  if (isAlt) {
    ctx.fillStyle = "rgba(255,255,255,0.025)";
    ctx.fillRect(x + 3, cy, w - 3, ROW_H);
  }
  const mid  = cy + ROW_H / 2;
  const barX = x + DP_BAR_OFFSET;
  const barY = mid - DP_BAR_H / 2;
  const clampedFrac = Math.min(Math.max(fraction, 0), 1);
  const fillW = clampedFrac > 0
    ? Math.max(DP_BAR_H, Math.floor(clampedFrac * DP_BAR_MAX_W))
    : 0;

  ctx.save();

  // Label — 13→17px, fitted to the space before the bar column.
  ctx.fillStyle = "#94a3b8";
  ctx.textBaseline = "middle";
  ctx.textAlign = "left";
  setFittedFont(ctx, label, DP_BAR_OFFSET - 10 - 12, 17, 13);
  ctx.fillText(label, x + 10, mid);

  // Bar track
  ctx.fillStyle = "rgba(255,255,255,0.06)";
  dpRoundedRect(ctx, barX, barY, DP_BAR_MAX_W, DP_BAR_H);
  ctx.fill();

  // Bar fill
  if (fillW >= DP_BAR_H) {
    ctx.fillStyle = barColor + "99";  // ~60% opacity
    dpRoundedRect(ctx, barX, barY, fillW, DP_BAR_H);
    ctx.fill();
  }

  // Value — right-aligned, bold (15→19px, fitted to the space after the bar)
  ctx.fillStyle = valueColor;
  setFittedFont(ctx, value, w - 8 - (DP_BAR_OFFSET + DP_BAR_MAX_W) - 16, 19, 15, "bold");
  ctx.textAlign = "right";
  ctx.fillText(value, x + w - 8, mid);

  ctx.restore();
  return cy + ROW_H;
}

/** Sub-section header row (height = 20). */
function dpSubHeader(
  ctx: CanvasRenderingContext2D,
  x: number, cy: number, w: number,
  label: string, accent: string,
): number {
  ctx.save();
  ctx.fillStyle = "rgba(255,255,255,0.04)";
  ctx.fillRect(x + 3, cy, w - 3, 20);
  ctx.fillStyle = accent;
  ctx.fillRect(x + 3, cy, 2, 20);
  ctx.fillStyle = accent + "cc";
  setFittedFont(ctx, label, w - 24, 15, 12, "bold");   // 12→15px
  ctx.textBaseline = "middle";
  ctx.textAlign = "left";
  ctx.fillText(label, x + 12, cy + 10);
  ctx.restore();
  return cy + 20;
}

/**
 * Full-width two-team possession bar with rounded caps and percentage labels.
 * Returns the next y coordinate.
 */
function dpPossessionBar(
  ctx: CanvasRenderingContext2D,
  x: number, cy: number, w: number,
  forCount: number, oppCount: number,
  forLabel: string, oppLabel: string,
  forAccent: string, oppAccent: string,
): number {
  const BAR_H   = 14;
  const barX    = x + 12;
  const barW    = w - 24;
  const total   = forCount + oppCount;
  const forFrac = total > 0 ? forCount / total : 0.5;

  ctx.save();

  // Track — full bar width, rounded
  ctx.fillStyle = "rgba(255,255,255,0.06)";
  dpRoundedRect(ctx, barX, cy, barW, BAR_H);
  ctx.fill();

  if (total > 0) {
    const forW = Math.max(BAR_H, Math.floor(barW * forFrac));
    const oppW = Math.max(BAR_H, barW - forW);

    // FOR segment (left, rounded pill)
    ctx.fillStyle = forAccent;
    dpRoundedRect(ctx, barX, cy, forW, BAR_H);
    ctx.fill();

    // OPP segment (right, rounded pill)
    if (forFrac < 1) {
      ctx.fillStyle = oppAccent;
      dpRoundedRect(ctx, barX + barW - oppW, cy, oppW, BAR_H);
      ctx.fill();
    }

    const labelY = cy + BAR_H + 12;
    ctx.font = "bold 16px sans-serif";   // 12→16px
    ctx.textBaseline = "middle";
    ctx.fillStyle = forAccent;
    ctx.textAlign = "left";
    const [forPct, oppPct] = splitPercentages([forCount, oppCount]) ?? [0, 0];
    ctx.fillText(`${forLabel}  ${forPct}%`, barX, labelY);
    ctx.fillStyle = oppAccent;
    ctx.textAlign = "right";
    ctx.fillText(`${oppPct}%  ${oppLabel}`, barX + barW, labelY);
  } else {
    ctx.fillStyle = "#94a3b8";
    ctx.font = "16px sans-serif";
    ctx.textBaseline = "middle";
    ctx.textAlign = "center";
    ctx.fillText("No data", barX + barW / 2, cy + BAR_H / 2);
  }

  ctx.restore();
  return cy + BAR_H + 24;
}

/**
 * Renders coaching prompts (filtered by category) as a compact intelligence list.
 * Each item: 3px accent bar | wrapped text (2 lines max).
 */
function dpIntelligencePanel(
  ctx: CanvasRenderingContext2D,
  prompts: readonly ReviewPrompt[],
  category: ReviewPromptCategory,
  x: number, startY: number, w: number, maxY: number,
  accent: string,
): void {
  const filtered = prompts.filter((p) => p.category === category);

  if (filtered.length === 0) {
    ctx.save();
    ctx.fillStyle = "#94a3b8";
    ctx.font = "16px sans-serif";
    ctx.textBaseline = "middle";
    ctx.textAlign = "center";
    ctx.fillText("No observation met the reporting threshold.", x + w / 2, startY + (maxY - startY) / 2);
    ctx.restore();
    return;
  }

  const MAX_W = w - 22;

  // Phone readability: the largest size (16px down to 13px) at which EVERY
  // prompt fits in full (wrapped, no "…") within the panel is used. If none
  // fits, fall back to the original 14px two-line layout below.
  ctx.save();
  for (let px = 16; px >= 13; px--) {
    ctx.font = `${px}px sans-serif`;
    const lineH = px + 4;
    const wrapped = filtered.map((p) => wrapText(ctx, p.text, MAX_W));
    const total = wrapped.reduce((h, lines) => h + lines.length * lineH + 12, 6);
    if (startY + total <= maxY - 4) {
      let cy = startY + 6;
      wrapped.forEach((lines) => {
        const itemH = lines.length * lineH + 8;
        ctx.fillStyle = accent + "cc";
        ctx.fillRect(x + 7, cy + 4, 3, itemH - 4);
        ctx.textBaseline = "top";
        ctx.textAlign = "left";
        lines.forEach((line, li) => {
          ctx.fillStyle = li === 0 ? "#e2e8f0" : "#cbd5e1";
          ctx.fillText(line, x + 15, cy + 4 + li * lineH);
        });
        cy += itemH + 4;
      });
      ctx.restore();
      return;
    }
  }
  ctx.restore();

  let cy      = startY + 6;
  const LINE_H = 16;
  const ITEM_H = 52;

  ctx.save();

  for (const prompt of filtered) {
    if (cy + ITEM_H > maxY - 4) break;

    // Left accent bar
    ctx.fillStyle = accent + "cc";
    ctx.fillRect(x + 7, cy + 4, 3, ITEM_H - 12);

    // Word-wrap up to 2 lines
    ctx.font = "14px sans-serif";
    let line1 = "";
    let line2 = "";
    for (const word of prompt.text.split(" ")) {
      const test1 = line1 ? `${line1} ${word}` : word;
      if (!line2 && ctx.measureText(test1).width <= MAX_W) {
        line1 = test1;
      } else {
        const test2 = line2 ? `${line2} ${word}` : word;
        if (ctx.measureText(test2).width <= MAX_W) {
          line2 = test2;
        } else {
          let t = test2;
          while (t.length > 0 && ctx.measureText(`${t}…`).width > MAX_W) {
            t = t.slice(0, -1);
          }
          line2 = `${t}…`;
          break;
        }
      }
    }

    ctx.fillStyle = "#e2e8f0";
    ctx.textBaseline = "top";
    ctx.textAlign = "left";
    ctx.fillText(line1, x + 15, cy + 4);

    if (line2) {
      ctx.fillStyle = "#94a3b8";
      ctx.font = "13px sans-serif";
      ctx.fillText(line2, x + 15, cy + 4 + LINE_H);
    }

    cy += ITEM_H + 4;
  }

  ctx.restore();
}

// ─────────────────────────────────────────────────────────────────────────────

/**
 * Restart Visual Analysis — replaces the 2×2 kickout quad map page (p.5).
 *
 * LEFT pitch:   Kickouts won by FOR (our retained + their conceded to us).
 * RIGHT pitch:  Kickouts won by OPP (their retained + ours conceded to them).
 * Bottom strip: Summary | Chain Outcomes | Restart Intelligence.
 *
 * The Kickout Chain Analysis detail page (p.6) is retained as a companion.
 */
export function makeRestartVisualPage(
  events: readonly PdfExportEvent[],
  sport: PitchSport,
  report: MatchReport<PdfExportEvent>,
  homeTeam: string,
  awayTeam: string,
  pageNum: number,
  totalPages: number,
  halfCoverage: HalfCoverage | null = null,
  homeDir: AttackingDirection = "RIGHT",
): HTMLCanvasElement {
  const analysis = report.chain;
  const canvas = document.createElement("canvas");
  canvas.width  = CANVAS_W;
  canvas.height = CANVAS_H;
  const ctx = canvas.getContext("2d");
  if (!ctx) return canvas;

  fillDarkBg(ctx);
  drawTopAccentBar(ctx);
  drawPageHeader(ctx, "Restart Analysis", `${homeTeam} v ${awayTeam}`, pageNum, totalPages);

  // ── Ownership (canonical resolver: explicit owner, legacy teamSide, or unknown) ─
  const getOwner = resolveRestartOwner;

  // ── Event subsets — ownership-based (who physically took the restart) ────
  const forOwnedEvts = events.filter(
    (e) => PDF_KIND_SETS.KICKOUTS.has(e.kind) && getOwner(e) === "FOR",
  );
  const oppOwnedEvts = events.filter(
    (e) => PDF_KIND_SETS.KICKOUTS.has(e.kind) && getOwner(e) === "OPP",
  );

  // ── Chain data (hoisted before pitches for callout bullets) ─────────────
  // Chain analysis uses the involvement layer (unchanged) — do not modify.
  const ko            = analysis.kickouts;
  const outcomes      = ko.outcomes;
  const totalKO       = ko.won + ko.lost;
  const forWonTotal     = outcomes.filter((o) => o.winningSide === "FOR").length;
  const oppWonTotal     = outcomes.filter((o) => o.winningSide === "OPP").length;
  const forScoredFromKo = outcomes.filter((o) => o.winningSide === "FOR" && o.nextScore      !== null).length;
  const forShotFromKo   = outcomes.filter((o) => o.winningSide === "FOR" && o.nextShotOrScore !== null).length;
  const oppScoredFromKo = outcomes.filter((o) => o.winningSide === "OPP" && o.nextScore      !== null).length;
  const forRestartOriginFmt = fmtRestartOriginScoredFor(analysis, sport);
  const oppRestartOriginFmt = fmtRestartOriginScoredOpp(analysis, sport);
  // Restarts the home team won only (restartMetrics.avgSecondsToScore).
  const avgSecsToScore = report.restarts.avgSecondsToScore.FOR;
  const h1Out = outcomes.filter((o) => o.kickoutEvent.period === "1H");
  const h2Out = outcomes.filter((o) => o.kickoutEvent.period === "2H");
  const h1For = h1Out.filter((o) => o.winningSide === "FOR").length;
  const h1Opp = h1Out.length - h1For;
  const h2For = h2Out.filter((o) => o.winningSide === "FOR").length;
  const h2Opp = h2Out.length - h2For;
  // "HOW WON" = how we RETAINED our own restarts: own restarts we kept,
  // split by method (Clean / Break / Foul won). Own restarts we lost are
  // excluded — they are counted as losses, never as "won".
  const forKoEvts = forOwnedEvts.filter((e) => isOwnRestartRetained(e, "FOR"));
  function countKoTag(tag: string): number {
    return forKoEvts.filter((e) => e.tags?.includes(tag)).length;
  }
  function withPct(num: number, den: number): string {
    return den > 0 ? `${num} (${fractionPctLabel(num, den)})` : String(num);
  }
  const restartShare = viewRestartShare(report);
  const prompts = deriveReviewPrompts(analysis, homeTeam, awayTeam, sport, halfCoverage);

  // ── Pitches ───────────────────────────────────────────────────────────────
  // Each column holds the restarts one team TOOK, split by half. Cyan = the
  // taking team kept possession, pink = the other team won it (restartWinningSide).
  const shift = halfMapShift(canvas);
  const home14 = truncTeam(homeTeam, 14), away14 = truncTeam(awayTeam, 14);
  const restartModel = (evts: readonly PdfExportEvent[], taker: "FOR" | "OPP") =>
    buildHalfMapModel(evts, homeDir, (e) => (restartWinningSide(e) === taker ? EVENT_COLORS.KICKOUT_WON : EVENT_COLORS.KICKOUT_CONCEDED));
  const restartSummary = (taker: "FOR" | "OPP", takerName: string, otherName: string) => (b: HalfMapBlock<PdfExportEvent>) => {
    const kept = b.points.filter((pt) => restartWinningSide(pt.source) === taker).length;
    return `${takerName} took ${b.points.length} · retained ${kept} · ${b.points.length - kept} won by ${otherName}`;
  };
  drawHalfMapColumn(ctx, sport, DP_LEFT_X, DP_PITCH_Y, DP_PITCH_W, DP_PITCH_H + shift, {
    title: `Restarts taken — ${homeTeam}`, accent: "#22d3ee", count: forOwnedEvts.length,
    headline: `${homeTeam} won ${ko.won} of ${totalKO} restart${totalKO !== 1 ? "s" : ""}`,
    bullets: [`${homeTeam}: ${forRestartOriginFmt}`, `H1: ${h1For}–${h1Opp} / H2: ${h2For}–${h2Opp}`],
    legend: [{ colour: EVENT_COLORS.KICKOUT_WON, label: `Retained by ${home14} (taking team)` }, { colour: EVENT_COLORS.KICKOUT_CONCEDED, label: `Won by ${away14} (opposition)` }],
    model: restartModel(forOwnedEvts, "FOR"), summary: restartSummary("FOR", home14, away14), homeTeam, awayTeam,
  });
  drawHalfMapColumn(ctx, sport, DP_RIGHT_X, DP_PITCH_Y, DP_PITCH_W, DP_PITCH_H + shift, {
    title: `Restarts taken — ${awayTeam}`, accent: "#fb7185", count: oppOwnedEvts.length,
    headline: `${awayTeam} won ${ko.lost} of ${totalKO} restart${totalKO !== 1 ? "s" : ""}`,
    bullets: [`${awayTeam}: ${oppRestartOriginFmt}`, `H1: ${h1Opp}–${h1For} / H2: ${h2Opp}–${h2For}`],
    legend: [{ colour: EVENT_COLORS.KICKOUT_WON, label: `Retained by ${away14} (taking team)` }, { colour: EVENT_COLORS.KICKOUT_CONCEDED, label: `Won by ${home14} (opposition)` }],
    model: restartModel(oppOwnedEvts, "OPP"), summary: restartSummary("OPP", away14, home14), homeTeam, awayTeam,
  });
  ctx.save(); if (shift) ctx.translate(0, shift);

  // ── Panel 1: Restart Summary ──────────────────────────────────────────────
  {
    let cy = dpPanelStart(ctx, DP_P1_X, DP_STRIP_Y, DP_PANEL_W, DP_STRIP_H, "Restart Summary", "#22d3ee");
    cy += 2;
    cy = dpPossessionBar(ctx, DP_P1_X, cy, DP_PANEL_W,
      ko.won, ko.lost,
      truncTeam(homeTeam, 10), truncTeam(awayTeam, 10),
      "#22d3ee", "#fb7185",
    );
    // Same partition as the bar above, so the same whole-number split.
    const shareSplit = splitPercentages([ko.won, ko.lost]);
    const wonLabel = (n: number, pct: number | undefined) => (shareSplit ? `${n} (${pct}%)` : `${n} (—)`);
    cy = dpMiniBarRow(ctx, DP_P1_X, cy, DP_PANEL_W, `${truncTeam(homeTeam, 14)} Won`, wonLabel(ko.won, shareSplit?.[0]),  shareBarFromCounts(ko.won, totalKO), "#22d3ee", "#22d3ee", false);
    cy = dpMiniBarRow(ctx, DP_P1_X, cy, DP_PANEL_W, `${truncTeam(awayTeam, 14)} Won`, wonLabel(ko.lost, shareSplit?.[1]), shareBarFromCounts(ko.lost, totalKO), "#fb7185", "#fb7185", true);
    cy += 2;
    cy = dpSubHeader(ctx, DP_P1_X, cy, DP_PANEL_W, "BY HALF", "#22d3ee");
    cy = dpStatRow(ctx, DP_P1_X, cy, DP_PANEL_W, "H1 — Won / Lost", `${h1For} / ${h1Opp}`, "#e2e8f0", false);
    cy = dpStatRow(ctx, DP_P1_X, cy, DP_PANEL_W, "H2 — Won / Lost", `${h2For} / ${h2Opp}`, "#e2e8f0", true);
    cy += 2;
    cy = dpSubHeader(ctx, DP_P1_X, cy, DP_PANEL_W, `HOW WON — OWN ${koLabelPlural(sport).toUpperCase()} RETAINED (${forKoEvts.length})`, "#22d3ee");
    cy = dpMiniBarRow(ctx, DP_P1_X, cy, DP_PANEL_W, "Clean Won", String(countKoTag("CLEAN")),    shareBarFromCounts(countKoTag("CLEAN"), forKoEvts.length), "#4ade80", "#4ade80", false);
    cy = dpMiniBarRow(ctx, DP_P1_X, cy, DP_PANEL_W, "Break Won", String(countKoTag("BREAK")),    shareBarFromCounts(countKoTag("BREAK"), forKoEvts.length), "#e2e8f0", "#e2e8f0", true);
    cy = dpMiniBarRow(ctx, DP_P1_X, cy, DP_PANEL_W, "Foul Won",  String(countKoTag("FOUL_WON")), shareBarFromCounts(countKoTag("FOUL_WON"), forKoEvts.length), "#fbbf24", "#fbbf24", false);
    // Dead-ball wins aren't split out in this own-restart type mix — they're
    // already inside the Won total above (Restart Summary / Match Summary).
    // Footnote, not a fabricated row, since this panel's tag mix isn't scoped
    // the same way as the mirrored Won total (see final report).
    ctx.save();
    ctx.fillStyle = "#94a3b8";            // phone readability: 10px #64748b → 13px #94a3b8
    ctx.font = "italic 13px sans-serif";  // (only 12px of panel remain below the rows)
    ctx.textBaseline = "middle";
    ctx.textAlign = "left";
    ctx.fillText("Excludes dead-ball restarts, already counted in Won above.", DP_P1_X + 10, cy + 6);
    ctx.restore();
  }

  // ── Panel 2: Chain Outcomes ───────────────────────────────────────────────
  {
    let cy = dpPanelStart(ctx, DP_P2_X, DP_STRIP_Y, DP_PANEL_W, DP_STRIP_H, "Chain Outcomes", "#fbbf24");
    cy += 2;
    cy = dpSubHeader(ctx, DP_P2_X, cy, DP_PANEL_W, `${truncTeam(homeTeam, 14)} WON POSSESSION`, "#22d3ee");
    cy = dpMiniBarRow(ctx, DP_P2_X, cy, DP_PANEL_W, "Won → Score (origin)",        withPct(forScoredFromKo, forWonTotal), forWonTotal > 0 ? forScoredFromKo / forWonTotal : 0, "#4ade80", "#4ade80", false);
    cy = dpMiniBarRow(ctx, DP_P2_X, cy, DP_PANEL_W, "Won → Shot attempt", withPct(forShotFromKo,   forWonTotal), forWonTotal > 0 ? forShotFromKo   / forWonTotal : 0, "#7dd3fc", "#7dd3fc", true);
    cy = dpMiniBarRow(ctx, DP_P2_X, cy, DP_PANEL_W, "Won → No shot",      String(Math.max(0, forWonTotal - forShotFromKo)), forWonTotal > 0 ? Math.max(0, forWonTotal - forShotFromKo) / forWonTotal : 0, "#f97316", "#f97316", false);
    cy += 2;
    cy = dpSubHeader(ctx, DP_P2_X, cy, DP_PANEL_W, `${truncTeam(awayTeam, 14)} WON POSSESSION`, "#fb7185");
    cy = dpMiniBarRow(ctx, DP_P2_X, cy, DP_PANEL_W, "Lost → Score against (origin)", withPct(oppScoredFromKo, oppWonTotal), oppWonTotal > 0 ? oppScoredFromKo / oppWonTotal : 0, "#f97316", "#f97316", false);
    cy = dpMiniBarRow(ctx, DP_P2_X, cy, DP_PANEL_W, "Lost → No score",      String(Math.max(0, oppWonTotal - oppScoredFromKo)), oppWonTotal > 0 ? Math.max(0, oppWonTotal - oppScoredFromKo) / oppWonTotal : 0, "#94a3b8", "#94a3b8", true);
    cy += 2;
    cy = dpSubHeader(ctx, DP_P2_X, cy, DP_PANEL_W, "OVERALL", "#fbbf24");
    // Canonical restart vocabulary — two labelled rows, never interchangeable.
    const rm = report.restarts;
    cy = dpStatRow(ctx, DP_P2_X, cy, DP_PANEL_W,
      restartMetricLabel("restartShare", sport),
      `${pctLabel(restartShare)} (${fmtFractionCounts(rm.restartShare.full)})`, "#22d3ee", false);
    cy = dpStatRow(ctx, DP_P2_X, cy, DP_PANEL_W,
      restartMetricLabel("ownKickoutRetention", sport),
      rm.ownKickoutRetention.full.den > 0
        ? `${rm.ownKickoutRetention.full.pct}% (${fmtFractionCounts(rm.ownKickoutRetention.full)})`
        : "—",
      "#4ade80", true);
    if (avgSecsToScore !== null) {
      dpStatRow(ctx, DP_P2_X, cy, DP_PANEL_W, "Avg secs to score (won)", `${avgSecsToScore}s`, "#fbbf24", false);
    }
  }

  // ── Panel 3: Restart Intelligence ─────────────────────────────────────────
  {
    const panelY = dpPanelStart(ctx, DP_P3_X, DP_STRIP_Y, DP_P3_W, DP_STRIP_H, "Restart Intelligence", "#14b8a6");
    // Attribution footnote — origin vs direct, with the computed bridge count
    // so this page and the ledger reconcile with the same number (Bug 2).
    // Wrapped inside the panel (it was compressed to ~60% width and ran into
    // the page footer); the intelligence text stops above it.
    ctx.save();
    ctx.fillStyle = "#94a3b8";
    ctx.font = "italic 15px sans-serif";
    ctx.textBaseline = "middle";
    ctx.textAlign = "left";
    const bridgeLines = wrapText(
      ctx,
      xRestartStr(restartOriginBridgeNote(countPlacedRestartOriginScores(outcomes), homeTeam, awayTeam), sport),
      DP_P3_W - 24,
    );
    const BRIDGE_LINE_H = 19;
    const bridgeTop = DP_STRIP_Y + DP_STRIP_H - 26 - bridgeLines.length * BRIDGE_LINE_H;  // clear of the page footer
    bridgeLines.forEach((line, i) =>
      ctx.fillText(line, DP_P3_X + 12, bridgeTop + i * BRIDGE_LINE_H + BRIDGE_LINE_H / 2));
    ctx.restore();
    dpIntelligencePanel(ctx, prompts, "KICKOUT", DP_P3_X, panelY, DP_P3_W, bridgeTop - 8, "#22d3ee");
  }

  drawEventCountFooter(ctx, forOwnedEvts.length + oppOwnedEvts.length);
  ctx.restore();
  return canvas;
}

// ─────────────────────────────────────────────────────────────────────────────

/**
 * Turnover Visual Analysis — replaces the 2×2 turnover quad map page (p.7).
 *
 * LEFT pitch:   Turnovers gained by FOR (we won or they lost).
 * RIGHT pitch:  Turnovers lost by FOR (we lost or they won).
 * Bottom strip: Summary | Consequences | Turnover Intelligence.
 *
 * The Turnover Punishment Analysis detail page (p.8) is retained as a companion.
 */
export function makeTurnoverVisualPage(
  events: readonly PdfExportEvent[],
  sport: PitchSport,
  report: MatchReport<PdfExportEvent>,
  homeTeam: string,
  awayTeam: string,
  pageNum: number,
  totalPages: number,
  halfCoverage: HalfCoverage | null = null,
  homeDir: AttackingDirection = "RIGHT",
): HTMLCanvasElement {
  const analysis = report.chain;
  const canvas = document.createElement("canvas");
  canvas.width  = CANVAS_W;
  canvas.height = CANVAS_H;
  const ctx = canvas.getContext("2d");
  if (!ctx) return canvas;

  fillDarkBg(ctx);
  drawTopAccentBar(ctx);
  drawPageHeader(ctx, "Turnover Analysis", `${homeTeam} v ${awayTeam}`, pageNum, totalPages);

  // ── Event subsets ─────────────────────────────────────────────────────────
  const wonEvts  = events.filter(
    (e) => (e.kind === "TURNOVER_WON"  && e.teamSide === "FOR") ||
           (e.kind === "TURNOVER_LOST" && e.teamSide === "OPP"),
  );
  const lostEvts = events.filter(
    (e) => (e.kind === "TURNOVER_LOST" && e.teamSide === "FOR") ||
           (e.kind === "TURNOVER_WON"  && e.teamSide === "OPP"),
  );

  // ── Chain data (hoisted before pitches for callout bullets) ─────────────
  const outcomes = analysis.turnovers.outcomes;

  function actingSideTo(o: typeof outcomes[number]): "FOR" | "OPP" {
    if (o.direction === "WON") return o.turnoverEvent.teamSide;
    return o.turnoverEvent.teamSide === "FOR" ? "OPP" : "FOR";
  }

  const forAttacking  = outcomes.filter((o) => actingSideTo(o) === "FOR");
  const oppAttacking  = outcomes.filter((o) => actingSideTo(o) === "OPP");
  const forWonTotal   = forAttacking.length;
  const oppWonTotal   = oppAttacking.length;
  const forWonToScore = forAttacking.filter((o) => o.resultedInScore).length;
  const forWonToShot  = forAttacking.filter((o) => o.resultedInShot).length;
  const oppWonToScore = oppAttacking.filter((o) => o.resultedInScore).length;
  const oppWonToShot  = oppAttacking.filter((o) => o.resultedInShot).length;

  const netTO    = forWonTotal - oppWonTotal;
  const netColor = netTO > 0 ? "#4ade80" : netTO < 0 ? "#fb7185" : "#94a3b8";
  const netStr   = netTO > 0 ? `+${netTO}` : String(netTO);

  function pct(num: number, den: number): string {
    return den > 0 ? `${Math.round((num / den) * 100)}%` : "—";
  }
  function withPct(num: number, den: number): string {
    return den > 0 ? `${num} (${pct(num, den)})` : String(num);
  }

  // HOW WON (PDF-D1): every turnover won in exactly one method row, so the rows add up to forWonTotal.
  const howWon = countTurnoverHowWon(forAttacking.map((o) => o.turnoverEvent.tags));

  const forLostTotal      = outcomes.filter((o) => o.turnoverEvent.kind === "TURNOVER_LOST" && o.turnoverEvent.teamSide === "FOR").length;
  const forLostToOppScore = oppAttacking.filter((o) => o.turnoverEvent.teamSide === "FOR" && o.resultedInScore).length;
  const forLostToOppShot  = oppAttacking.filter((o) => o.turnoverEvent.teamSide === "FOR" && o.resultedInShot).length;

  const prompts = deriveReviewPrompts(analysis, homeTeam, awayTeam, sport, halfCoverage);

  // ── Pitches ───────────────────────────────────────────────────────────────
  // Colour follows the map, not the stored kind: a legacy opposition
  // TURNOVER_LOST is a turnover the home team WON, so it is purple here.
  const shift = halfMapShift(canvas);
  // The full HOW WON breakdown (8 rows) needs 3 more rows than the strip holds:
  // the maps give up that height on this page.
  const howWonExtra = shift >= 78 ? 78 : 0;
  const homeT = truncTeam(homeTeam, 14);
  drawHalfMapColumn(ctx, sport, DP_LEFT_X, DP_PITCH_Y, DP_PITCH_W, DP_PITCH_H + shift - howWonExtra, {
    title: `Turnovers Won — ${homeTeam}`, accent: "#a78bfa", count: wonEvts.length,
    headline: `Won ${forWonTotal} turnover${forWonTotal !== 1 ? "s" : ""}`,
    bullets: [`${forWonToScore} led to score${forWonToScore !== 1 ? "s" : ""}`, `${forWonToShot} led to shots`],
    legend: [{ colour: EVENT_COLORS.TURNOVER_WON, label: `${homeT} won possession (turnover won)` }],
    model: buildHalfMapModel(wonEvts, homeDir, () => EVENT_COLORS.TURNOVER_WON),
    summary: (b) => `${homeT} won ${b.points.length}`, homeTeam, awayTeam,
  });
  drawHalfMapColumn(ctx, sport, DP_RIGHT_X, DP_PITCH_Y, DP_PITCH_W, DP_PITCH_H + shift - howWonExtra, {
    title: `Turnovers Lost — ${homeTeam}`, accent: "#f97316", count: lostEvts.length,
    headline: `Opposition won ${oppWonTotal} turnover${oppWonTotal !== 1 ? "s" : ""}`,
    bullets: [`${oppWonToScore} score${oppWonToScore !== 1 ? "s" : ""} conceded`, `${oppWonToShot} shot${oppWonToShot !== 1 ? "s" : ""} against`],
    legend: [{ colour: EVENT_COLORS.TURNOVER_LOST, label: `${homeT} lost possession (turnover lost)` }],
    model: buildHalfMapModel(lostEvts, homeDir, () => EVENT_COLORS.TURNOVER_LOST),
    summary: (b) => `${homeT} lost ${b.points.length}`, homeTeam, awayTeam,
  });
  ctx.save(); if (shift) ctx.translate(0, shift - howWonExtra);

  // ── Panel 1: Turnover Summary ─────────────────────────────────────────────
  {
    let cy = dpPanelStart(ctx, DP_P1_X, DP_STRIP_Y, DP_PANEL_W, DP_STRIP_H + howWonExtra, "Turnover Summary", "#a78bfa");
    cy += 2;
    cy = dpPossessionBar(ctx, DP_P1_X, cy, DP_PANEL_W,
      forWonTotal, oppWonTotal,
      truncTeam(homeTeam, 10), truncTeam(awayTeam, 10),
      "#a78bfa", "#fb7185",
    );
    const totalTO = forWonTotal + oppWonTotal;
    cy = dpMiniBarRow(ctx, DP_P1_X, cy, DP_PANEL_W, `${truncTeam(homeTeam, 14)} Won`, String(forWonTotal), totalTO > 0 ? forWonTotal / totalTO : 0, "#a78bfa", "#a78bfa", false);
    cy = dpMiniBarRow(ctx, DP_P1_X, cy, DP_PANEL_W, `${truncTeam(awayTeam, 14)} Won`, String(oppWonTotal), totalTO > 0 ? oppWonTotal / totalTO : 0, "#fb7185", "#fb7185", true);
    cy = dpStatRow(ctx, DP_P1_X, cy, DP_PANEL_W, "Net Turnover", netStr, netColor, false);
    cy += 2;
    cy = dpSubHeader(ctx, DP_P1_X, cy, DP_PANEL_W, `HOW WON — ${truncTeam(homeTeam, 14).toUpperCase()} (${forWonTotal})`, "#a78bfa");
    const HOW_WON_COLOUR: Record<TurnoverHowWonKey, string> = {
      TACKLE_PRESS: "#22d3ee", SWARM_INTERCEPT: "#22d3ee", UNFORCED: "#fbbf24", SLACK: "#fbbf24",
      OVERCARRIED_STRIPPED: "#fbbf24", OPP_ERROR: "#fbbf24", FORCED: "#22d3ee", NOT_SPECIFIED: "#94a3b8",
    };
    TURNOVER_HOW_WON_ROWS.forEach((row, k) => {
      const n = howWon[row.key];
      cy = dpMiniBarRow(ctx, DP_P1_X, cy, DP_PANEL_W, row.label, String(n), forWonTotal > 0 ? n / forWonTotal : 0, HOW_WON_COLOUR[row.key], HOW_WON_COLOUR[row.key], k % 2 === 1);
    });
  }

  // ── Panel 2: Consequences ─────────────────────────────────────────────────
  {
    let cy = dpPanelStart(ctx, DP_P2_X, DP_STRIP_Y, DP_PANEL_W, DP_STRIP_H + howWonExtra, "Consequences", "#fbbf24");
    cy += 2;
    cy = dpSubHeader(ctx, DP_P2_X, cy, DP_PANEL_W, `${truncTeam(homeTeam, 14)} ATTACKED`, "#a78bfa");
    cy = dpMiniBarRow(ctx, DP_P2_X, cy, DP_PANEL_W, "Won → Score (origin)",        withPct(forWonToScore, forWonTotal), forWonTotal > 0 ? forWonToScore / forWonTotal : 0, "#4ade80", "#4ade80", false);
    cy = dpMiniBarRow(ctx, DP_P2_X, cy, DP_PANEL_W, "Won → Shot attempt", withPct(forWonToShot,  forWonTotal), forWonTotal > 0 ? forWonToShot  / forWonTotal : 0, "#7dd3fc", "#7dd3fc", true);
    cy = dpMiniBarRow(ctx, DP_P2_X, cy, DP_PANEL_W, "Won → No shot",      String(Math.max(0, forWonTotal - forWonToShot)), forWonTotal > 0 ? Math.max(0, forWonTotal - forWonToShot) / forWonTotal : 0, "#f97316", "#f97316", false);
    cy += 2;
    cy = dpSubHeader(ctx, DP_P2_X, cy, DP_PANEL_W, "DAMAGE CONCEDED", "#f97316");
    cy = dpMiniBarRow(ctx, DP_P2_X, cy, DP_PANEL_W, "Lost → Score against (origin)", withPct(forLostToOppScore, forLostTotal), forLostTotal > 0 ? forLostToOppScore / forLostTotal : 0, "#f97316", "#f97316", false);
    cy = dpMiniBarRow(ctx, DP_P2_X, cy, DP_PANEL_W, "Lost → Shot against",  withPct(forLostToOppShot,  forLostTotal), forLostTotal > 0 ? forLostToOppShot  / forLostTotal : 0, "#fbbf24", "#fbbf24", true);
    cy += 2;
    cy = dpSubHeader(ctx, DP_P2_X, cy, DP_PANEL_W, `${truncTeam(awayTeam, 14)} ATTACKED`, "#fb7185");
    cy = dpMiniBarRow(ctx, DP_P2_X, cy, DP_PANEL_W, "Won → Score (origin)",        withPct(oppWonToScore, oppWonTotal), oppWonTotal > 0 ? oppWonToScore / oppWonTotal : 0, "#fb7185", "#fb7185", false);
        dpMiniBarRow(ctx, DP_P2_X, cy, DP_PANEL_W, "Won → Shot attempt", withPct(oppWonToShot,  oppWonTotal), oppWonTotal > 0 ? oppWonToShot  / oppWonTotal : 0, "#fbbf24", "#fbbf24", true);
  }

  // ── Panel 3: Turnover Intelligence ───────────────────────────────────────
  {
    const panelY = dpPanelStart(ctx, DP_P3_X, DP_STRIP_Y, DP_P3_W, DP_STRIP_H + howWonExtra, "Turnover Intelligence", "#a78bfa");
    dpIntelligencePanel(ctx, prompts, "TURNOVER", DP_P3_X, panelY, DP_P3_W, DP_STRIP_Y + DP_STRIP_H + howWonExtra - 8, "#a78bfa");
  }

  ctx.restore();
  ctx.save(); if (shift) ctx.translate(0, shift);   // footer stays at the page bottom
  drawEventCountFooter(ctx, wonEvts.length + lostEvts.length);
  ctx.restore();
  return canvas;
}

// ─────────────────────────────────────────────────────────────────────────────

/**
 * Free Kick Analysis — replaces the 2×2 free kick quad map page (p.17+N).
 *
 * LEFT pitch:   Free kick events benefiting FOR (all periods).
 * RIGHT pitch:  Free kick events benefiting OPP (all periods).
 * Bottom strip: Free Summary | Free Outcomes | Free Intelligence.
 *
 * No new data is calculated — all values use existing event filters.
 *
 * Three genuinely different populations appear in the pitch callouts — kept
 * distinct in wording so they are never read as one figure narrowing into
 * the next:
 *   "Won N possession frees"            — FREE_WON/FREE_CONCEDED events
 *                                          (every free awarded, however taken).
 *   "N free-won → goal chain(s)"        — FREE_WON_TO_GOAL rule matches: a
 *                                          free won immediately followed by a
 *                                          GOAL (not any score) within 30s.
 *                                          Can be 0 even with many frees won,
 *                                          since most conversions are points
 *                                          and/or land outside the 30s window.
 *   "Direct placed-ball scoring: X/Y"   — report.placedBalls, the ledger's
 *                                          direct classification of placed-
 *                                          ball attempts, independent of
 *                                          whether a FREE_WON event preceded
 *                                          the attempt within any window.
 */
export function makeFreeAnalysisPage(
  events: readonly PdfExportEvent[],
  sport: PitchSport,
  report: MatchReport<PdfExportEvent>,
  homeTeam: string,
  awayTeam: string,
  pageNum: number,
  totalPages: number,
  halfCoverage: HalfCoverage | null = null,
  homeDir: AttackingDirection = "RIGHT",
): HTMLCanvasElement {
  const analysis = report.chain;
  const canvas = document.createElement("canvas");
  canvas.width  = CANVAS_W;
  canvas.height = CANVAS_H;
  const ctx = canvas.getContext("2d");
  if (!ctx) return canvas;

  fillDarkBg(ctx);
  drawTopAccentBar(ctx);
  drawPageHeader(ctx, freeAnalysisTitle(sport), `${homeTeam} v ${awayTeam}`, pageNum, totalPages);

  // ── Event subsets ─────────────────────────────────────────────────────────
  // Frees won / conceded (by who benefited) plus every placed-ball ATTEMPT by
  // the team taking it — frees, 45s/65s, penalties, marks — the same set the
  // "Placed Scored / Placed Missed" totals on this page count (score ledger).
  // 45/65 awards are not attempts and are not plotted here.
  const isPlacedAttempt = (e: PdfExportEvent) => !e.id.includes("-instant-score-") && (isPlacedScore(e) || isPlacedMiss(e));
  const forFreeEvts = events.filter(
    (e) => (isFreeRelatedPdfEvent(e) && tacticalSide(e) === "FOR" && !isPlacedAttempt(e)) || (isPlacedAttempt(e) && e.teamSide === "FOR"),
  );
  const oppFreeEvts = events.filter(
    (e) => (isFreeRelatedPdfEvent(e) && tacticalSide(e) === "OPP" && !isPlacedAttempt(e)) || (isPlacedAttempt(e) && e.teamSide === "OPP"),
  );

  // ── Derived stats (hoisted before pitches for callout bullets) ───────────
  const forEvts = events.filter((e) => e.teamSide === "FOR" && !e.id.includes("-instant-score-"));
  const oppEvts = events.filter((e) => e.teamSide === "OPP" && !e.id.includes("-instant-score-"));

  const forFreesWon     = countKinds(forEvts, "FREE_WON")      + countKinds(oppEvts, "FREE_CONCEDED");
  const oppFreesWon     = countKinds(oppEvts, "FREE_WON")      + countKinds(forEvts, "FREE_CONCEDED");
  const forPlaced = report.placedBalls.for;
  const oppPlaced = report.placedBalls.opp;
  const forFreeScored   = forPlaced.scores;
  const forFreeMissed   = forPlaced.misses;
  const oppFreeScored   = oppPlaced.scores;
  const oppFreeMissed   = oppPlaced.misses;

  const forFreeAttempts = forPlaced.attempts;
  const oppFreeAttempts = oppPlaced.attempts;
  const totalScored     = forFreeScored + oppFreeScored;
  const totalAttempts   = forFreeAttempts + oppFreeAttempts;

  const netFrees = forFreesWon - oppFreesWon;
  const netColor = netFrees > 0 ? "#4ade80" : netFrees < 0 ? "#fb7185" : "#94a3b8";
  const netStr   = netFrees > 0 ? `+${netFrees}` : String(netFrees);

  function pct(num: number, den: number): string {
    return den > 0 ? `${Math.round((num / den) * 100)}%` : "—";
  }

  const forConv = pct(forFreeScored, forFreeAttempts);
  const oppConv = pct(oppFreeScored, oppFreeAttempts);

  // Free Intelligence shows free-related observations only (the free-won →
  // goal rule match). Other CHAIN observations belong to other pages.
  const freePrompts = deriveReviewPrompts(analysis, homeTeam, awayTeam, sport, halfCoverage)
    .filter((p) => p.evidenceTag.startsWith("chain:freeToGoal"));

  // Scoring chains from free wins — FREE_WON_TO_GOAL chains already in ChainAnalysis
  const forFreeScoringChains = (analysis.byRule["FREE_WON_TO_GOAL"] ?? []).filter((c) => c.teamSide === "FOR").length;
  const oppFreeScoringChains = (analysis.byRule["FREE_WON_TO_GOAL"] ?? []).filter((c) => c.teamSide === "OPP").length;
  // "—" when the rule cannot see a side's frees (logged as the other team's
  // FREE_CONCEDED) — never a structural 0.
  const freeChainLine = (n: number, side: "FOR" | "OPP") =>
    freeRulesMeasurable(report.events, side)
      ? `${n} free-won → goal chain${n !== 1 ? "s" : ""} (rule match)`
      : "Free-won → goal chains (rule match): —";

  // ── Pitches ───────────────────────────────────────────────────────────────
  // Free awards take the column team's colour (a free won by that team,
  // whether logged as its FREE_WON or the other side's FREE_CONCEDED).
  // Placed-ball attempts keep the canonical shot-outcome colours.
  const shift = halfMapShift(canvas);
  const freeColour = (award: string) => (e: PdfExportEvent) => (isPlacedAttempt(e) ? (EVENT_COLORS[e.kind] ?? "#ffffff") : award);
  const freeLegend = (model: HalfMapModel<PdfExportEvent>, award: string, awardLabel: string): HalfMapLegend[] => {
    const colours = new Set(model.halves.flatMap((b) => b.points.map((pt) => pt.colour)));
    return [{ colour: award, label: awardLabel }, ...PLACED_LEGEND.filter((l) => colours.has(l.colour))];
  };
  const forFreeModel = buildHalfMapModel(forFreeEvts, homeDir, freeColour(EVENT_COLORS.FREE_WON));
  const oppFreeModel = buildHalfMapModel(oppFreeEvts, homeDir, freeColour(EVENT_COLORS.FREE_CONCEDED));
  const freeSummary = (team: string) => (b: HalfMapBlock<PdfExportEvent>) => {
    const placed = b.points.filter((pt) => isPlacedAttempt(pt.source)).length;
    const won = b.points.length - placed;
    return `${truncTeam(team, 14)} won ${won} free${won !== 1 ? "s" : ""} · ${placed} placed ball${placed !== 1 ? "s" : ""}`;
  };
  drawHalfMapColumn(ctx, sport, DP_LEFT_X, DP_PITCH_Y, DP_PITCH_W, DP_PITCH_H + shift, {
    title: `Our Frees — ${homeTeam}`, accent: "#818cf8", count: forFreeEvts.length,
    headline: `Won ${forFreesWon} possession free${forFreesWon !== 1 ? "s" : ""}`,
    bullets: [freeChainLine(forFreeScoringChains, "FOR"), forFreeAttempts > 0 ? `Direct placed-ball scoring: ${forFreeScored}/${forFreeAttempts} scored` : "No placed balls attempted"],
    legend: freeLegend(forFreeModel, EVENT_COLORS.FREE_WON, `Free won by ${truncTeam(homeTeam, 14)}`),
    model: forFreeModel, summary: freeSummary(homeTeam), homeTeam, awayTeam,
  });
  drawHalfMapColumn(ctx, sport, DP_RIGHT_X, DP_PITCH_Y, DP_PITCH_W, DP_PITCH_H + shift, {
    title: `Opposition Frees — ${awayTeam}`, accent: "#f472b6", count: oppFreeEvts.length,
    headline: `Opposition won ${oppFreesWon} possession free${oppFreesWon !== 1 ? "s" : ""}`,
    bullets: [freeChainLine(oppFreeScoringChains, "OPP"), oppFreeAttempts > 0 ? `Direct placed-ball scoring: ${oppFreeScored}/${oppFreeAttempts} scored` : "No placed balls attempted"],
    legend: freeLegend(oppFreeModel, EVENT_COLORS.FREE_CONCEDED, `Free won by ${truncTeam(awayTeam, 14)}`),
    model: oppFreeModel, summary: freeSummary(awayTeam), homeTeam, awayTeam,
  });
  ctx.save(); if (shift) ctx.translate(0, shift);

  // ── Panel 1: Free Summary ─────────────────────────────────────────────────
  {
    let cy = dpPanelStart(ctx, DP_P1_X, DP_STRIP_Y, DP_PANEL_W, DP_STRIP_H, "Free Summary", "#818cf8");
    cy += 2;
    cy = dpPossessionBar(ctx, DP_P1_X, cy, DP_PANEL_W,
      forFreesWon, oppFreesWon,
      truncTeam(homeTeam, 10), truncTeam(awayTeam, 10),
      "#818cf8", "#f472b6",
    );
    const totalFreesWon = forFreesWon + oppFreesWon;
    cy = dpMiniBarRow(ctx, DP_P1_X, cy, DP_PANEL_W, `${truncTeam(homeTeam, 14)} Frees Won`, String(forFreesWon), totalFreesWon > 0 ? forFreesWon / totalFreesWon : 0, "#818cf8", "#818cf8", false);
    cy = dpMiniBarRow(ctx, DP_P1_X, cy, DP_PANEL_W, `${truncTeam(awayTeam, 14)} Frees Won`, String(oppFreesWon), totalFreesWon > 0 ? oppFreesWon / totalFreesWon : 0, "#f472b6", "#f472b6", true);
    cy = dpStatRow(ctx, DP_P1_X, cy, DP_PANEL_W, "Advantage", netStr, netColor, false);
    cy += 2;
    cy = dpSubHeader(ctx, DP_P1_X, cy, DP_PANEL_W, `${truncTeam(homeTeam, 14)} PLACED BALLS`, "#818cf8");
    cy = dpMiniBarRow(ctx, DP_P1_X, cy, DP_PANEL_W, "Placed Scored", String(forFreeScored), forFreeAttempts > 0 ? forFreeScored / forFreeAttempts : 0, "#7dd3fc", "#7dd3fc", false);
    cy = dpMiniBarRow(ctx, DP_P1_X, cy, DP_PANEL_W, "Placed Missed", String(forFreeMissed), forFreeAttempts > 0 ? forFreeMissed / forFreeAttempts : 0, "#ef4444", "#ef4444", true);
        dpStatRow(ctx, DP_P1_X, cy, DP_PANEL_W, "Conversion",   forConv, "#818cf8", false);
  }

  // ── Panel 2: Free Outcomes ────────────────────────────────────────────────
  {
    let cy = dpPanelStart(ctx, DP_P2_X, DP_STRIP_Y, DP_PANEL_W, DP_STRIP_H, "Free Outcomes", "#fbbf24");
    cy += 2;
    cy = dpSubHeader(ctx, DP_P2_X, cy, DP_PANEL_W, "CONVERSION COMPARISON", "#fbbf24");
    cy = dpMiniBarRow(ctx, DP_P2_X, cy, DP_PANEL_W, `${truncTeam(homeTeam, 14)} Conversion`, forConv, forFreeAttempts > 0 ? forFreeScored / forFreeAttempts : 0, "#818cf8", "#818cf8", false);
    cy = dpMiniBarRow(ctx, DP_P2_X, cy, DP_PANEL_W, `${truncTeam(awayTeam, 14)} Conversion`, oppConv, oppFreeAttempts > 0 ? oppFreeScored / oppFreeAttempts : 0, "#f472b6", "#f472b6", true);
    cy += 2;
    cy = dpSubHeader(ctx, DP_P2_X, cy, DP_PANEL_W, `${truncTeam(awayTeam, 14)} PLACED BALLS`, "#f472b6");
    cy = dpMiniBarRow(ctx, DP_P2_X, cy, DP_PANEL_W, "Placed Scored", String(oppFreeScored), oppFreeAttempts > 0 ? oppFreeScored / oppFreeAttempts : 0, "#f472b6", "#f472b6", false);
    cy = dpMiniBarRow(ctx, DP_P2_X, cy, DP_PANEL_W, "Placed Missed", String(oppFreeMissed), oppFreeAttempts > 0 ? oppFreeMissed / oppFreeAttempts : 0, "#ef4444", "#ef4444", true);
    cy = dpStatRow(ctx, DP_P2_X, cy, DP_PANEL_W, "Conversion",  oppConv, "#f472b6", false);
    cy += 2;
    cy = dpSubHeader(ctx, DP_P2_X, cy, DP_PANEL_W, "ALL FREES COMBINED", "#94a3b8");
    cy = dpMiniBarRow(ctx, DP_P2_X, cy, DP_PANEL_W, "Total scored", String(totalScored),                 totalAttempts > 0 ? totalScored                 / totalAttempts : 0, "#4ade80", "#4ade80", false);
    cy = dpMiniBarRow(ctx, DP_P2_X, cy, DP_PANEL_W, "Total missed", String(totalAttempts - totalScored), totalAttempts > 0 ? (totalAttempts - totalScored) / totalAttempts : 0, "#94a3b8", "#94a3b8", true);
        dpStatRow(ctx, DP_P2_X, cy, DP_PANEL_W, "Overall conv.", pct(totalScored, totalAttempts), "#e2e8f0", false);
  }

  // ── Panel 3: Free Intelligence ────────────────────────────────────────────
  {
    const panelY = dpPanelStart(ctx, DP_P3_X, DP_STRIP_Y, DP_P3_W, DP_STRIP_H, "Free Intelligence", "#818cf8");
    dpIntelligencePanel(ctx, freePrompts, "CHAIN", DP_P3_X, panelY, DP_P3_W, DP_STRIP_Y + DP_STRIP_H - 8, "#818cf8");
  }

  drawEventCountFooter(ctx, forFreeEvts.length + oppFreeEvts.length);
  ctx.restore();
  return canvas;
}

// ─── Quad pitch map page ─────────────────────────────────────────────────────

type QuadPanel = {
  title: string;
  events: readonly PdfExportEvent[];
  accentColor?: string;
};

/**
 * Renders four mini pitch maps in a 2×2 grid on a single canvas.
 * Each panel shows its own pitch rendering and event markers.
 * Used in the Analyst Review to consolidate 20 single-page raw maps into
 * 5 chapter-level comparison pages.
 */
function makeQuadPitchMapPage(
  sport: PitchSport,
  quads: readonly [QuadPanel, QuadPanel, QuadPanel, QuadPanel],
  pageTitle: string,
  homeTeam: string,
  awayTeam: string,
  pageNum: number,
  totalPages: number,
  footerEventCount?: number,
): HTMLCanvasElement {
  const canvas = document.createElement("canvas");
  canvas.width  = CANVAS_W;
  canvas.height = CANVAS_H;
  const ctx = canvas.getContext("2d");
  if (!ctx) return canvas;

  fillDarkBg(ctx);
  drawTopAccentBar(ctx);
  drawPageHeader(ctx, pageTitle, `${homeTeam} v ${awayTeam}`, pageNum, totalPages);

  const HEADER_H = 80;
  const FOOTER_H = 38;
  const GUTTER   = 14;
  const TITLE_H  = 28;

  const gridTop = HEADER_H + 2;
  const gridH   = CANVAS_H - gridTop - FOOTER_H;
  const panelW  = Math.floor((CANVAS_W - GUTTER * 3) / 2);
  const panelH  = Math.floor((gridH - GUTTER * 3) / 2);

  const positions: ReadonlyArray<{ col: 0 | 1; row: 0 | 1 }> = [
    { col: 0, row: 0 }, { col: 1, row: 0 },
    { col: 0, row: 1 }, { col: 1, row: 1 },
  ];

  let totalEvents = 0;

  quads.forEach((quad, i) => {
    const { col, row } = positions[i];
    const px = GUTTER + col * (panelW + GUTTER);
    const py = gridTop + GUTTER + row * (panelH + GUTTER);
    const accent = quad.accentColor ?? "#94a3b8";

    totalEvents += quad.events.length;

    // Panel background
    ctx.fillStyle = "rgba(255,255,255,0.025)";
    ctx.fillRect(px, py, panelW, panelH);

    // Title strip
    ctx.fillStyle = accent + "22";
    ctx.fillRect(px, py, panelW, TITLE_H);

    ctx.save();
    ctx.textBaseline = "middle";
    ctx.font = "bold 16px sans-serif";
    ctx.textAlign = "left";
    ctx.fillStyle = accent;
    ctx.fillText(quad.title.toUpperCase(), px + 10, py + TITLE_H / 2);
    ctx.fillStyle = "#64748b";
    ctx.font = "15px sans-serif";
    ctx.textAlign = "right";
    ctx.fillText(`${quad.events.length}`, px + panelW - 8, py + TITLE_H / 2);
    ctx.restore();

    // Pitch area below the title strip
    const pitchArea: PitchArea = {
      x: px,
      y: py + TITLE_H,
      w: panelW,
      h: panelH - TITLE_H,
    };

    const inner = renderPitch(ctx, sport, pitchArea);
    renderEventMarkers(ctx, quad.events, inner);
  });

  drawEventCountFooter(ctx, footerEventCount ?? totalEvents);
  return canvas;
}


// Retained PDF page builders/helpers referenced here so TypeScript does not prune
// dormant report sections while preserving current export page order and behaviour.
void stampChapterLabel;
void makeHtPressureDamageMapPage;
void makeHtKickoutVisionPage;
void makeHtAttackShotVisionPage;
void makeHtGameFlowPage;
void makeHtGameFlowFactorsPage;
void makeOurRestartPlatformPage;
void makeOppRestartPlatformPage;

// ─── Main export entry point ──────────────────────────────────────────────────

/**
 * Generates the PáircVision Visual Review PDF and triggers a browser download.
 *
 * Page order:
 *   1.       Match Summary (full 5-section breakdown, all tracked rows)
 *   2.       Segment Overview (compact score + key stats table per segment)
 *   3–8.     Segment Detail pages — 1H Early/Mid/Late, 2H Early/Mid/Late
 *            Each shows the full 5-section breakdown filtered to that segment.
 *   9+.      Player Breakdown — one or more pages, no truncation
 *   (9+N)+.  20 tactical pitch map pages (N = player page count)
 *   Last−9.  Kickout Chain Analysis page
 *   Last−8.  Turnover Punishment Analysis page
 *   Last−7.  Momentum & Scoring Runs page
 *   Last−6.  Tactical Chain Analysis summary page
 *   Last−5.  Tactical Intelligence Summary page
 *   Last−4.  Match Markers page
 *   Last−3.  Opposition Snapshot page
 *   Last−2.  Zone Analysis page
 *   Last−1.  Match Swing Timeline page
 *   Last.    Shot & Scoring Efficiency page
 *
 * Total pages = 36 + N  (N ≥ 1 → minimum 37 pages).
 */
export async function exportReviewPdf(input: ReviewPdfExportInput): Promise<void> {
  // Pages below read events directly as well as through `report`, so the
  // canonical report tags are applied once here (eventTagClassification.ts).
  const events = normalizeEventsForReporting(input.events);
  const {
    homeTeamName,
    awayTeamName,
    venueName,
    sport = "gaelic",
    homeSquadPlayers,
    awaySquadPlayers,
    targets,
    homeAttackingDirection = "RIGHT",
    halfDurationMinutes,
    ladiesDiscipline,
  } = input;

  const hasTargets = hasEnabledTargets(targets);

  // 27 fixed pages + player pages, grouped into three provenance-separated
  // parts (see reporting/reportProvenance.ts and reporting/fullReviewCopy.ts):
  //   PART 1 — MATCH FACTS            (match-fact only)
  //   PART 2 — POSSESSION FACTS       (match-fact + possession-fact)
  //   PART 3 — GAME ORIGIN / CHAIN    (chain-origin + interpretive)
  // Fixed pages (excluding player pages):
  //   p.1  Match Summary (cover)
  //   p.2  Understanding PáircVision Analytics (intro)
  //   p.3  Part 1 divider — Match Facts
  //   p.4  Scoring Breakdown
  //   p.5…4+T  Match Event Timeline (T = timeline pages; later pages shift by T − 1)
  //   p.6  Segment Control
  //   p.7…6+N  Player Breakdown (N = playerPageCount)
  //   p.7+N  Player Contributions
  //   p.8+N  Shot Pitch Maps
  //   p.9+N  Shot & Scoring Efficiency
  //   p.10+N  Zone Analysis
  //   p.11+N  1H Pitch Overview
  //   p.12+N  2H Pitch Overview
  //   p.13+N  Part 2 divider — Possession Facts
  //   p.14+N  Opposition Facts
  //   p.15+N  Restart Analysis
  //   p.16+N  Turnover Analysis
  //   p.17+N  Free Kick Analysis
  //   p.18+N  Part 3 divider — Game Origin / Chain Analysis
  //   p.19+N  Scoring Possession Origins
  //   p.20+N  Player Chain Involvement
  //   p.21+N  Opposition Origin & Chain Analysis
  //   p.22+N  Intelligence Summary
  //   p.23+N  Match Markers
  //   p.24+N  Chain Intelligence
  //   p.25+N  Restart Chain Analysis
  //   p.26+N  Turnover Chain Analysis
  //   p.27+N  Scoring Momentum
  //   p.28+N  Performance Against Targets (optional — only when targets are set)
  //   Total fixed: 27 + N (+ 1 when targets set)
  // Phase 3 (owner-approved): bundled Inter, A4-proportioned pages, Option C colours.
  await ensurePdfFonts();   // bundled Inter for the redesigned pages (offline, never throws)
  const sectionPlayers = collectPlayerStats(events, homeSquadPlayers, awaySquadPlayers);
  const playerCtx = {
    players: sectionPlayers, home: homeTeamName, away: awayTeamName, ko: koLabel(sport),
    attributionNote: hasIncompletePlayerAttribution(events),
  };
  const playerSection = playerSectionPageCount(playerCtx);
  // Player section = one Player Contributions Dashboard per team + the Player Breakdown table pages.
  const playerPageCount = playerSection.dashboards + playerSection.table;

  // Chain analysis — computed once via canonical MatchReport; shared by all page builders.
  const report = buildMatchReport({
    events,
    homeTeam: homeTeamName,
    awayTeam: awayTeamName,
  });

  // Match Event Timeline (p.5…4+T): every counted event once, with the production
  // Match Swing items interleaved. T varies with the number of events.
  const timelineCtx = (() => {
    const { col1Items, col2Items } = deriveMatchSwingColumns(events, report, homeTeamName, awayTeamName, sport);
    const rows = buildTimelineRows({
      events, players: sectionPlayers, swing: [...col1Items, ...col2Items], home: homeTeamName, away: awayTeamName,
      ko: koLabel(sport), placed: fortyFiveLabel(sport), dead: restartDeadLabel(sport),
    });
    return { rows, home: homeTeamName, away: awayTeamName, eventCount: events.filter(isTimelineEvent).length };
  })();
  const timelinePages = timelinePageCount(timelineCtx);
  // Pages after the timeline shift by (timelinePages − 1) from the fixed layout below.
  const TL = timelinePages - 1;
  // Restart and Turnover Chain Analysis: one page each unless their panels need a continuation page.
  const restartChainModel  = kickoutChainModel(report, homeTeamName, awayTeamName, sport);
  const turnoverChainModel_ = turnoverChainModel(report, homeTeamName, awayTeamName, sport);
  const RC = chainPageCount(restartChainModel) - 1;
  const TC = chainPageCount(turnoverChainModel_) - 1;
  const TOTAL_PAGES = 27 + TL + playerPageCount + RC + TC + (hasTargets ? 1 : 0);
  // Read-only logging-coverage measurement for the half-comparison gate.
  const halfCoverage = measureHalfCoverage(report.events, halfDurationMinutes);

  const pdf = new jsPDF({ orientation: "landscape", unit: "mm", format: "a4" });
  const PW = 297;
  const PH = 210;

  function addCanvasPage(canvas: HTMLCanvasElement, addPageFirst: boolean, pageName?: string): void {
    if (addPageFirst) pdf.addPage("a4", "landscape");
    try {
      const imgData = canvas.toDataURL("image/jpeg", 0.88);
      pdf.addImage(imgData, "JPEG", 0, 0, PW, PH);
    } catch (err) {
      console.error(`PDF export failed for page${pageName ? ` "${pageName}"` : ""}`, err);
      pdf.setFillColor(13, 17, 23);
      pdf.rect(0, 0, PW, PH, "F");
      pdf.setTextColor(100, 116, 139);
      pdf.setFontSize(12);
      pdf.text("This review page could not be rendered.", PW / 2, PH / 2, { align: "center" });
    }
  }

  function fallbackCanvas(label: string): HTMLCanvasElement {
    const c = document.createElement("canvas");
    c.width = A4_W; c.height = A4_H;
    const ctx = c.getContext("2d");
    if (ctx) {
      ctx.fillStyle = "#f8fafc"; ctx.fillRect(0, 0, A4_W, A4_H);
      ctx.fillStyle = "#334155"; ctx.font = pdfFont(30);
      ctx.textAlign = "center"; ctx.textBaseline = "middle";
      ctx.fillText(`${label} — could not be rendered`, A4_W / 2, A4_H / 2);
    }
    return c;
  }

  /**
   * A page not yet redesigned at A4: Option C colours, placed 1:1 on an A4 page.
   * It keeps the device sans-serif its layout was fitted to: with Inter its own
   * fitting and wrapping produced different line breaks and up to 26% wider strings
   * (Phase 3 measurement), so the bundled font is applied page by page as each is
   * redesigned rather than swapped in underneath a fixed layout.
   */
  const legacy = (tone: "dark" | "light", build: () => HTMLCanvasElement): HTMLCanvasElement =>
    renderLegacyPageA4(tone, build, false);

  function chapterA4(
    chapterNum: number, title: string, layerName: string, description: string, coachQuestion: string,
    contents: readonly string[], accent: string, pageNum: number, totalPages: number,
  ): HTMLCanvasElement {
    return chapterPageA4({ chapterNum, title, layerName, description, coachQuestion, contents, accent, pageNum, totalPages });
  }

  // ── p.1 — Match Summary (cover) ─────────────────────────────────────────────

  {
    const validEvts = events.filter((e) => !e.id.includes("-instant-score-"));
    const homeScore = fmtScore(scoreFromEvents(validEvts.filter((e) => e.teamSide === "FOR")));
    const awayScore = fmtScore(scoreFromEvents(validEvts.filter((e) => e.teamSide === "OPP")));
    const p1 = coverPageA4({
      homeTeam: homeTeamName, awayTeam: awayTeamName, venueName, totalPages: TOTAL_PAGES,
      homeHeader: truncTeam(homeTeamName, 22), awayHeader: truncTeam(awayTeamName, 22),
      homeScore, awayScore,
      homeSections: buildSummarySections(buildTeamSummaryBlock(report, "FOR"), sport),
      awaySections: buildSummarySections(buildTeamSummaryBlock(report, "OPP"), sport),
      validEventCount: validEvts.length,
      drawCrests: (ctx, homeCX, awayCX) => {
        // Crest positions are defined for the score header; the A4 header sits 82 px lower.
        if (typeof ctx.translate !== "function") return;
        ctx.save();
        ctx.translate(0, 82);
        drawPdfScoreCrests(ctx, input.scoreCrests, {
          homeCX, awayCX,
          home: [{ text: truncTeam(homeTeamName, 22), font: pdfFont(50, 700) }, { text: homeScore, font: pdfFont(92, 700) }],
          away: [{ text: truncTeam(awayTeamName, 22), font: pdfFont(50, 700) }, { text: awayScore, font: pdfFont(92, 700) }],
        });
        ctx.restore();
      },
    });
    addCanvasPage(p1, false, "Match Summary");
  }

  // ── p.2 — Understanding PáircVision Analytics ────────────────────────────────

  addCanvasPage(
    howToReadPageA4({ home: homeTeamName, away: awayTeamName, ...buildHowToReadContent(sport), pageNum: 2, totalPages: TOTAL_PAGES }),
    true, "How to Read This Report",
  );

  // ════════════════════════════════════════════════════════════════════════════
  // PART 1 — MATCH FACTS   (blue #60a5fa)
  // ════════════════════════════════════════════════════════════════════════════

  addCanvasPage(
    chapterA4(
      1, "PART 1 — MATCH FACTS", PART_QUESTIONS.MATCH_FACTS,
      "Raw match events and direct event-source classification exactly as they were recorded.",
      PART_QUESTIONS.MATCH_FACTS,
      ["Scoring Breakdown", "Match Event Timeline", "Game Segments", "Player Breakdown",
       "Player Contributions", "Shot Pitch Maps", "Shot & Scoring Efficiency",
       "Zone Analysis", "1H & 2H Pitch Overviews"],
      "#60a5fa", 3, TOTAL_PAGES,
    ),
    true, "Part 1 — Match Facts",
  );

  // p.4 — Scoring Breakdown
  try {
    addCanvasPage(scoringBreakdownPageA4(events, homeTeamName, awayTeamName, 4, TOTAL_PAGES), true, "Scoring Breakdown");
  } catch (err) {
    console.error("Scoring Breakdown page generation failed", err);
    addCanvasPage(fallbackCanvas("Scoring Breakdown"), true, "Scoring Breakdown");
  }

  // p.5…4+T — Match Event Timeline
  try {
    for (const c of timelinePagesA4(timelineCtx, 5, TOTAL_PAGES)) addCanvasPage(c, true, "Match Event Timeline");
  } catch (err) {
    console.error("Match Event Timeline page generation failed", err);
    for (let k = 0; k < timelinePages; k++) addCanvasPage(fallbackCanvas("Match Event Timeline"), true, "Match Event Timeline");
  }

  // p.6 — Segment Control
  const p_seg = legacy("light", () => {
    const c0 = makeSegmentsPage(events, homeTeamName, awayTeamName, 6 + TL, TOTAL_PAGES, sport);
    stampLayerBadge(c0, "STATISTICS", "inline");
    return c0;
  });
  addCanvasPage(p_seg, true, "Segment Control");

  // p.7…6+N — Player Breakdown
  // Each page is added as soon as it is drawn (one A4 canvas alive at a time).
  for (const c of playerSectionPagesA4(playerCtx, 7 + TL, TOTAL_PAGES)) addCanvasPage(c, true);

  // p.7+N — Player Contributions (Part 1 — Match Facts; factual only)
  try {
    const c = legacy("light", () => {
      const c0 = makePlayerContributionsPage(events, report, homeTeamName, awayTeamName, 7 + TL + playerPageCount, TOTAL_PAGES, homeSquadPlayers, awaySquadPlayers, sport);
      stampLayerBadge(c0, "STATISTICS", "inline");
      return c0;
    });
    addCanvasPage(c, true, "Player Contributions");
  } catch (err) {
    console.error("Player Contributions page generation failed", err);
    addCanvasPage(fallbackCanvas("Player Contributions"), true, "Player Contributions");
  }

  // p.8+N — Shot Pitch Maps
  const p_shotBase = 8 + TL + playerPageCount;
  try {
    const c = legacy("light", () => {
      const c0 = makeQuadPitchMapPage(
      sport,
      [
        { title: `1H — ${homeTeamName} Shots`, events: selectPdfEvents(events, "H1", "FOR", "SHOTS"), accentColor: "#34d399" },
        { title: `1H — ${awayTeamName} Shots`, events: selectPdfEvents(events, "H1", "OPP", "SHOTS"), accentColor: "#fb923c" },
        { title: `2H — ${homeTeamName} Shots`, events: selectPdfEvents(events, "H2", "FOR", "SHOTS"), accentColor: "#34d399" },
        { title: `2H — ${awayTeamName} Shots`, events: selectPdfEvents(events, "H2", "OPP", "SHOTS"), accentColor: "#fb923c" },
      ],
      "Shot Pitch Maps",
      homeTeamName, awayTeamName, p_shotBase, TOTAL_PAGES,
    );
      stampLayerBadge(c0, "STATISTICS", "inline");
      return c0;
    });
    addCanvasPage(c, true, "Shot Pitch Maps");
  } catch (err) {
    console.error("Shot Pitch Maps page generation failed", err);
    addCanvasPage(fallbackCanvas("Shot Pitch Maps"), true, "Shot Pitch Maps");
  }

  // p.7+N — Shot & Scoring Efficiency
  try {
    const c = legacy("light", () => {
      const c0 = makeShotEfficiencyPage(events, report, homeTeamName, awayTeamName, p_shotBase + 1, TOTAL_PAGES, sport);
      stampLayerBadge(c0, "STATISTICS", "inline");
      return c0;
    });
    addCanvasPage(c, true, "Shot & Scoring Efficiency");
  } catch (err) {
    console.error("Shot & Scoring Efficiency page generation failed", err);
    addCanvasPage(fallbackCanvas("Shot & Scoring Efficiency"), true, "Shot & Scoring Efficiency");
  }

  // p.8+N — Zone Analysis
  try {
    const c = legacy("light", () => {
      const c0 = makeZoneAnalysisPage(events, sport, homeTeamName, awayTeamName, p_shotBase + 2, TOTAL_PAGES, homeAttackingDirection);
      stampLayerBadge(c0, "STATISTICS", "inline");
      return c0;
    });
    addCanvasPage(c, true, "Zone Analysis");
  } catch (err) {
    console.error("Zone Analysis page generation failed", err);
    addCanvasPage(fallbackCanvas("Zone Analysis"), true, "Zone Analysis");
  }

  // p.9+N — 1H Pitch Overview
  const p_arch = p_shotBase + 3;
  try {
    const h1AllEvents = selectPdfEvents(events, "H1", "ALL", "ALL");
    const c = legacy("light", () => {
      const c0 = makeQuadPitchMapPage(
      sport,
      [
        { title: "1H — All Events",            events: h1AllEvents,                                    accentColor: "#94a3b8" },
        { title: "1H — Scores",                events: selectPdfEvents(events, "H1", "ALL", "SCORES"), accentColor: "#4ade80" },
        { title: `1H — ${homeTeamName} Shots`, events: selectPdfEvents(events, "H1", "FOR", "SHOTS"), accentColor: "#7dd3fc" },
        { title: `1H — ${awayTeamName} Shots`, events: selectPdfEvents(events, "H1", "OPP", "SHOTS"), accentColor: "#fb7185" },
      ],
      "1H Pitch Overview",
      homeTeamName, awayTeamName, p_arch, TOTAL_PAGES,
      h1AllEvents.length,
    );
      stampLayerBadge(c0, "STATISTICS", "inline");
      return c0;
    });
    addCanvasPage(c, true, "1H Pitch Overview");
  } catch (err) {
    console.error("1H Pitch Overview page generation failed", err);
    addCanvasPage(fallbackCanvas("1H Pitch Overview"), true, "1H Pitch Overview");
  }

  // p.10+N — 2H Pitch Overview
  try {
    const h2AllEvents = selectPdfEvents(events, "H2", "ALL", "ALL");
    const c = legacy("light", () => {
      const c0 = makeQuadPitchMapPage(
      sport,
      [
        { title: "2H — All Events",            events: h2AllEvents,                                    accentColor: "#94a3b8" },
        { title: "2H — Scores",                events: selectPdfEvents(events, "H2", "ALL", "SCORES"), accentColor: "#4ade80" },
        { title: `2H — ${homeTeamName} Shots`, events: selectPdfEvents(events, "H2", "FOR", "SHOTS"), accentColor: "#7dd3fc" },
        { title: `2H — ${awayTeamName} Shots`, events: selectPdfEvents(events, "H2", "OPP", "SHOTS"), accentColor: "#fb7185" },
      ],
      "2H Pitch Overview",
      homeTeamName, awayTeamName, p_arch + 1, TOTAL_PAGES,
      h2AllEvents.length,
    );
      stampLayerBadge(c0, "STATISTICS", "inline");
      return c0;
    });
    addCanvasPage(c, true, "2H Pitch Overview");
  } catch (err) {
    console.error("2H Pitch Overview page generation failed", err);
    addCanvasPage(fallbackCanvas("2H Pitch Overview"), true, "2H Pitch Overview");
  }

  // ════════════════════════════════════════════════════════════════════════════
  // PART 2 — POSSESSION FACTS   (emerald #34d399)
  // ════════════════════════════════════════════════════════════════════════════

  const p_ch2div = p_arch + 2;  // p.13+N
  addCanvasPage(
    chapterA4(
      2, "PART 2 — POSSESSION FACTS", PART_QUESTIONS.POSSESSION_FACTS,
      "Every restart, turnover and free is followed to its immediate outcome — what we won or lost, and where.",
      PART_QUESTIONS.POSSESSION_FACTS,
      ["Opposition Facts", "Restart Analysis", "Turnover Analysis", freeAnalysisTitle(sport)],
      "#34d399", p_ch2div, TOTAL_PAGES,
    ),
    true, "Part 2 — Possession Facts",
  );

  // p.14+N — Opposition Facts (match-fact + possession-fact only)
  try {
    const c = oppositionFactsPageA4({
      home: homeTeamName, away: awayTeamName, pageNum: p_ch2div + 1, totalPages: TOTAL_PAGES,
      ...buildOppositionFactsContent(events, report, awayTeamName, sport, homeAttackingDirection),
    });
    addCanvasPage(c, true, "Opposition Facts");
  } catch (err) {
    console.error("Opposition Facts page generation failed", err);
    addCanvasPage(fallbackCanvas("Opposition Facts"), true, "Opposition Facts");
  }

  // p.15+N — Restart Analysis
  try {
    const c = legacy("light", () => {
      const c0 = makeRestartVisualPage(events, sport, report, homeTeamName, awayTeamName, p_ch2div + 2, TOTAL_PAGES, halfCoverage, homeAttackingDirection);
      stampLayerBadge(c0, "POSSESSION", "inline");
      return c0;
    });
    addCanvasPage(c, true, "Restart Analysis");
  } catch (err) {
    console.error("Restart Analysis page generation failed", err);
    addCanvasPage(fallbackCanvas("Restart Analysis"), true, "Restart Analysis");
  }

  // p.16+N — Turnover Analysis
  try {
    const c = legacy("light", () => {
      const c0 = makeTurnoverVisualPage(events, sport, report, homeTeamName, awayTeamName, p_ch2div + 3, TOTAL_PAGES, halfCoverage, homeAttackingDirection);
      stampLayerBadge(c0, "POSSESSION", "inline");
      return c0;
    });
    addCanvasPage(c, true, "Turnover Analysis");
  } catch (err) {
    console.error("Turnover Analysis page generation failed", err);
    addCanvasPage(fallbackCanvas("Turnover Analysis"), true, "Turnover Analysis");
  }

  // p.17+N — Free Kick Analysis
  try {
    const c = legacy("light", () => {
      const c0 = makeFreeAnalysisPage(events, sport, report, homeTeamName, awayTeamName, p_ch2div + 4, TOTAL_PAGES, halfCoverage, homeAttackingDirection);
      stampLayerBadge(c0, "POSSESSION", "inline");
      return c0;
    });
    addCanvasPage(c, true, freeAnalysisTitle(sport));
  } catch (err) {
    console.error(`${freeAnalysisTitle(sport)} page generation failed`, err);
    addCanvasPage(fallbackCanvas(freeAnalysisTitle(sport)), true, freeAnalysisTitle(sport));
  }

  // ════════════════════════════════════════════════════════════════════════════
  // PART 3 — GAME ORIGIN / CHAIN ANALYSIS   (violet #818cf8)
  // ════════════════════════════════════════════════════════════════════════════
  // Chain/origin data traces where a scoring possession began — it does not
  // establish tactical causation. This chapter answers "what happened after
  // those possessions began," not "why" a score happened (see
  // GAME_ORIGIN_EXPLANATION, printed on Scoring Possession Origins below).

  const p_ch3div = p_ch2div + 5;  // p.18+N
  addCanvasPage(
    chapterA4(
      3, "PART 3 — GAME ORIGIN / CHAIN ANALYSIS", PART_QUESTIONS.GAME_ORIGIN,
      "Traces the possession beyond the initial event — where scoring possessions began, followed forward.",
      PART_QUESTIONS.GAME_ORIGIN,
      ["Scoring Possession Origins", "Player Chain Involvement", "Opposition Origin & Chain Analysis",
       "Intelligence Summary", "Match Markers", "Chain Intelligence",
       "Restart Chain Analysis", "Turnover Chain Analysis", "Scoring Momentum"],
      "#818cf8", p_ch3div, TOTAL_PAGES,
    ),
    true, "Part 3 — Game Origin / Chain Analysis",
  );

  // p.19+N — Chain Intelligence
  // p.19+N — Scoring Possession Origins (prints GAME_ORIGIN_EXPLANATION first)
  try {
    const c = legacy("light", () => {
      const c0 = makeScoringPossessionOriginsPage(report, homeTeamName, awayTeamName, p_ch3div + 1, TOTAL_PAGES, sport);
      stampLayerBadge(c0, "CHAIN", "inline");
      return c0;
    });
    addCanvasPage(c, true, "Scoring Possession Origins");
  } catch (err) {
    console.error("Scoring Possession Origins page generation failed", err);
    addCanvasPage(fallbackCanvas("Scoring Possession Origins"), true, "Scoring Possession Origins");
  }

  // p.20+N — Player Chain Involvement
  try {
    const c = legacy("light", () => {
      const c0 = makePlayerInfluencePage(events, report, homeTeamName, awayTeamName, p_ch3div + 2, TOTAL_PAGES, homeSquadPlayers, awaySquadPlayers);
      stampLayerBadge(c0, "CHAIN", "inline");
      return c0;
    });
    addCanvasPage(c, true, "Top Players by Net Influence");
  } catch (err) {
    console.error("Player Chain Involvement page generation failed", err);
    addCanvasPage(fallbackCanvas("Top Players by Net Influence"), true, "Top Players by Net Influence");
  }

  // p.21+N — Opposition Origin & Chain Analysis
  try {
    const c = legacy("light", () => {
      const c0 = makeOppositionOriginPage(events, report, homeTeamName, awayTeamName, p_ch3div + 3, TOTAL_PAGES, sport, homeSquadPlayers, awaySquadPlayers);
      stampLayerBadge(c0, "CHAIN", "inline");
      return c0;
    });
    addCanvasPage(c, true, "Opposition Origin & Chain Analysis");
  } catch (err) {
    console.error("Opposition Origin & Chain Analysis page generation failed", err);
    addCanvasPage(fallbackCanvas("Opposition Origin & Chain Analysis"), true, "Opposition Origin & Chain Analysis");
  }

  // p.22+N — Intelligence Summary
  try {
    const c = legacy("light", () => {
      const c0 = makeTacticalIntelligencePage(report, homeTeamName, awayTeamName, p_ch3div + 4, TOTAL_PAGES, sport, ladiesDiscipline);
      stampLayerBadge(c0, "CHAIN", "inline");
      return c0;
    });
    addCanvasPage(c, true, "Intelligence Summary");
  } catch (err) {
    console.error("Intelligence Summary page generation failed", err);
    addCanvasPage(fallbackCanvas("Intelligence Summary"), true, "Intelligence Summary");
  }

  // p.23+N — Match Markers
  try {
    const c = legacy("light", () => {
      const c0 = makeTacticalReviewGuidePage(report, homeTeamName, awayTeamName, p_ch3div + 5, TOTAL_PAGES, sport, halfCoverage);
      stampLayerBadge(c0, "CHAIN", "inline");
      return c0;
    });
    addCanvasPage(c, true, "Match Markers");
  } catch (err) {
    console.error("Match Markers page generation failed", err);
    addCanvasPage(fallbackCanvas("Match Markers"), true, "Match Markers");
  }

  // p.24+N — Chain Intelligence
  try {
    const c = legacy("light", () => {
      const c0 = makeChainSummaryPage(report, homeTeamName, awayTeamName, p_ch3div + 6, TOTAL_PAGES, sport);
      stampLayerBadge(c0, "CHAIN", "inline");
      return c0;
    });
    addCanvasPage(c, true, "Chain Intelligence");
  } catch (err) {
    console.error("Chain Intelligence page generation failed", err);
    addCanvasPage(fallbackCanvas("Chain Intelligence"), true, "Chain Intelligence");
  }

  // p.25+N — Restart Chain Analysis (1 + RC pages)
  try {
    for (const c of chainPagesA4(restartChainModel, p_ch3div + 7, TOTAL_PAGES)) addCanvasPage(c, true, "Restart Chain Analysis");
  } catch (err) {
    console.error("Restart Chain Analysis page generation failed", err);
    for (let k = 0; k <= RC; k++) addCanvasPage(fallbackCanvas("Restart Chain Analysis"), true, "Restart Chain Analysis");
  }

  // p.26+N+RC — Turnover Chain Analysis (1 + TC pages)
  try {
    for (const c of chainPagesA4(turnoverChainModel_, p_ch3div + 8 + RC, TOTAL_PAGES)) addCanvasPage(c, true, "Turnover Chain Analysis");
  } catch (err) {
    console.error("Turnover Chain Analysis page generation failed", err);
    for (let k = 0; k <= TC; k++) addCanvasPage(fallbackCanvas("Turnover Chain Analysis"), true, "Turnover Chain Analysis");
  }

  // p.27+N — Scoring Momentum
  try {
    const c = legacy("light", () => {
      const c0 = makeMomentumRunsPage(report, homeTeamName, awayTeamName, p_ch3div + 9 + RC + TC, TOTAL_PAGES);
      stampLayerBadge(c0, "CHAIN", "inline");
      return c0;
    });
    addCanvasPage(c, true, "Scoring Momentum");
  } catch (err) {
    console.error("Scoring Momentum page generation failed", err);
    addCanvasPage(fallbackCanvas("Scoring Momentum"), true, "Scoring Momentum");
  }

  // p.28+N — Performance Against Targets (only when targets are set)
  if (hasTargets && targets) {
    const targetResults = computeTargetResults(targets, events, "FULL", sport);
    if (targetResults.length > 0) {
      const targetsPageNum = TOTAL_PAGES;
      const tc = legacy("light", () => buildMatchTargetsCard(targetResults, homeTeamName, "REVIEW", targetsPageNum, TOTAL_PAGES));
      addCanvasPage(tc, true, "Performance Against Targets");
    }
  }

  // Download
  const safeName = (s: string) => s.replace(/\s+/g, "_").replace(/[^a-zA-Z0-9_\-]/g, "");
  const filename  = `${safeName(homeTeamName)}_v_${safeName(awayTeamName)}_review.pdf`;
  pdf.save(filename);
}

// ─── HT Vision Page Builders ──────────────────────────────────────────────────
//
// Four canvas builders for the 5-page VISION FIRST halftime snapshot.
// Events are pre-filtered to period "1H" by exportSnapshotPdf before any
// builder is called — no individual builder changes are required.
//
// Shared pitch geometry (callout strip + footer band reserved at the bottom):
//   HT_PITCH_AREA = { x: 24, y: 80, w: 1728, h: 810 }
//   HT_STRIP_TOP  = 900    HT_STRIP_H = 170
//
// Zone fill rendering order for pitch pages:
//   1. fillDarkBg
//   2. renderPitch(ctx, sport, HT_PITCH_AREA) → inner
//   3. ctx.fillRect(zone pixel bounds)    — semi-transparent colour overlays
//   4. renderEventMarkers(ctx, events, inner) — event dots on top
//   5. zone badge pills                   — count labels at zone centres
//   6. bottom callout strip               — 2–3 tactical facts

const HT_PITCH_AREA: PitchArea = {
  x: 24,
  y: 80,
  w: CANVAS_W - 24 - 168,       // 1728 — right 168 px reserved for legend
  h: CANVAS_H - 80 - 38 - 152,  // 810  — 152 px reserved for bottom callout strip
};
const HT_STRIP_TOP = HT_PITCH_AREA.y + HT_PITCH_AREA.h + 10; // 900
const HT_STRIP_H   = CANVAS_H - HT_STRIP_TOP - 10;            // 170
/** Reserved below callout panels so event-count footer does not overlap strip text. */
const HT_STRIP_FOOTER_RESERVE = 28;

// Team-relative zone helpers — every PDF zone label must flow through
// zones/zone-orientation.ts (never call zone-engine directly from renderers).
function pdfZoneCounts(
  evts: readonly PdfExportEvent[],
  homeAttackingDirection: AttackingDirection = "RIGHT",
  perspective: ZoneLabelPerspective = "REPORT",
) {
  return getTeamRelativeZoneCounts(
    evts as unknown as Parameters<typeof getTeamRelativeZoneCounts>[0],
    homeAttackingDirection,
    undefined,
    perspective,
  );
}
function pdfZoneHotspots(
  evts: readonly PdfExportEvent[],
  homeAttackingDirection: AttackingDirection = "RIGHT",
  perspective: ZoneLabelPerspective = "REPORT",
) {
  return getTeamRelativeZoneHotspots(
    evts as unknown as Parameters<typeof getTeamRelativeZoneHotspots>[0],
    homeAttackingDirection,
    undefined,
    perspective,
  );
}

/**
 * Maps a zone's normalised bounds (0–100 domain) to canvas pixel coordinates
 * within `inner` (the inner pitch rectangle returned by renderPitch).
 */
function zonePixelRect(
  bounds: { xMin: number; xMax: number; yMin: number; yMax: number },
  inner: InnerPitch,
): { x: number; y: number; w: number; h: number } {
  return {
    x: inner.x + (bounds.xMin / 100) * inner.w,
    y: inner.y + (bounds.yMin / 100) * inner.h,
    w: ((bounds.xMax - bounds.xMin) / 100) * inner.w,
    h: ((bounds.yMax - bounds.yMin) / 100) * inner.h,
  };
}

/** High-contrast event marker colours for HT Vision pages. Sideline-optimised palette. */
const HT_MARKER_COLORS: Partial<Record<MatchEventKind, string>> = {
  GOAL:                 "#16a34a",   // dark green circle — largest marker (×1.38)
  POINT:                "#4ade80",   // light green circle
  TWO_POINTER:          "#fbbf24",   // gold circle
  FORTY_FIVE_TWO_POINT: "#fbbf24",   // gold circle (same as 2pt)
  FREE_SCORED:          "#4ade80",   // light green (score = point)
  // WIDE / FREE_MISSED / KICKOUT_CONCEDED → drawn as ✕, handled separately
  KICKOUT_WON:          "#22d3ee",   // cyan
  TURNOVER_WON:         "#a78bfa",   // purple
  TURNOVER_LOST:        "#f97316",   // orange
  FREE_WON:             "#818cf8",   // indigo
  FREE_CONCEDED:        "#f472b6",   // pink
};

/**
 * High-contrast, symbol-rich event marker renderer for HT Vision pages only.
 * Replaces generic renderEventMarkers() — never called by the full-report path.
 *
 * Visual language (coach reads at arm's length in 3 seconds, outdoors):
 *   SCORE (GOAL, POINT, FREE_SCORED…) — filled coloured circle; GOAL is 38% larger
 *   WIDE / FREE_MISSED                — red ✕              (possession wasted)
 *   KICKOUT_CONCEDED                  — pink ✕             (restart territory lost)
 *   SHOT blocked / saved              — grey hollow ring    (isBlockedOrSavedAttempt)
 *   SHOT + SHORT tag                  — grey ↓             (possession ceded short)
 *   SHOT (other)                      — grey filled circle  (neutral / blocked attempt)
 *   KICKOUT_WON / TURNOVER… / etc.   — filled coloured circle
 *
 * Every marker has a dark halo drawn first for pitch-line separation.
 * Marker radius: max(9, inner.w × 0.007) — slightly larger than generic (0.006).
 */
function renderHtMarkers(
  ctx: CanvasRenderingContext2D,
  events: readonly PdfExportEvent[],
  inner: InnerPitch,
): void {
  const r = Math.max(9, inner.w * 0.007);

  for (const event of events) {
    const ex = typeof event.x === "number" ? event.x : event.nx;
    const ey = typeof event.y === "number" ? event.y : event.ny;
    if (ex == null || ey == null || !isFinite(ex) || !isFinite(ey)) continue;

    const cx   = inner.x + ex * inner.w;
    const cy   = inner.y + ey * inner.h;
    const kind = event.kind;
    const tags = event.tags ?? [];

    ctx.save();

    if (kind === "WIDE" || kind === "FREE_MISSED" || kind === "KICKOUT_CONCEDED") {
      // ✕ marker: red for WIDE/FREE_MISSED (miss = waste), pink for KICKOUT_CONCEDED (restart lost)
      const color = kind === "KICKOUT_CONCEDED" ? "#fb7185" : "#ef4444";
      const sz = r * 0.90;

      // Dark halo first (separates X from pitch lines)
      ctx.save();
      ctx.globalAlpha = 0.32;
      ctx.strokeStyle = "#000000";
      ctx.lineWidth   = Math.max(6.5, r * 0.75);
      ctx.lineCap     = "round";
      ctx.beginPath(); ctx.moveTo(cx - sz, cy - sz); ctx.lineTo(cx + sz, cy + sz); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(cx + sz, cy - sz); ctx.lineTo(cx - sz, cy + sz); ctx.stroke();
      ctx.restore();

      // Coloured ✕ on top
      if (snapshotVisualStyle && kind !== "KICKOUT_CONCEDED") {
        drawSnapshotRedX(ctx, cx, cy, sz * 1.15, Math.max(3.0, r * 0.38) * 1.25);
      } else {
      ctx.strokeStyle = color;
      ctx.lineWidth   = Math.max(3.0, r * 0.38);
      ctx.lineCap     = "round";
      ctx.beginPath(); ctx.moveTo(cx - sz, cy - sz); ctx.lineTo(cx + sz, cy + sz); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(cx + sz, cy - sz); ctx.lineTo(cx - sz, cy + sz); ctx.stroke();
      }

    } else if (kind === "SHOT" && isBlockedOrSavedAttempt(event)) {
      // Grey hollow ring — blocked / saved (one shared definition)
      ctx.save();
      ctx.globalAlpha = 0.22;
      ctx.beginPath(); ctx.arc(cx, cy, r + 5, 0, Math.PI * 2);
      ctx.fillStyle = "#94a3b8"; ctx.fill();
      ctx.restore();
      ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2);
      ctx.strokeStyle = "#64748b";
      ctx.lineWidth   = Math.max(2.5, r * 0.28);
      ctx.stroke();
      ctx.beginPath(); ctx.arc(cx, cy, r * 0.33, 0, Math.PI * 2);
      ctx.fillStyle = "#e2e8f0"; ctx.fill();

    } else if (kind === "SHOT" && tags.includes("SHORT")) {
      // ↓ grey symbol — possession ceded short of target
      const fontSize = Math.round(r * 2.4);
      ctx.font         = `bold ${fontSize}px sans-serif`;
      ctx.textAlign    = "center";
      ctx.textBaseline = "middle";
      ctx.save();
      ctx.globalAlpha = 0.32;
      ctx.fillStyle   = "#000000";
      ctx.fillText("↓", cx + 1.5, cy + 1.5);
      ctx.restore();
      ctx.fillStyle = "#94a3b8";
      ctx.fillText("↓", cx, cy);

    } else {
      // Filled coloured circle: GOAL (larger), POINT, SHOT/other, KICKOUT_WON, TURNOVER, etc.
      const fill    = HT_MARKER_COLORS[kind] ?? (kind === "SHOT" ? "#94a3b8" : "#ffffff");
      const markerR = kind === "GOAL" ? r * 1.38 : r;
      ctx.beginPath(); ctx.arc(cx, cy, markerR, 0, Math.PI * 2);
      ctx.fillStyle = fill; ctx.fill();
      ctx.strokeStyle = "rgba(0,0,0,0.70)";
      ctx.lineWidth   = kind === "GOAL" ? 2.2 : 1.8;
      ctx.stroke();
    }

    ctx.restore();
  }
}

/** Shot-marker types on the Snapshot Shot Profile pages, in legend order. */
type ShotMarkerType = "GOAL" | "POINT" | "TWO_POINT" | "WIDE" | "BLOCKED" | "SHORT" | "OTHER";

/** Which renderHtMarkers() symbol a shot event is drawn with (null = not plotted: no location). */
function shotMarkerType(event: PdfExportEvent): ShotMarkerType | null {
  const ex = typeof event.x === "number" ? event.x : event.nx;
  const ey = typeof event.y === "number" ? event.y : event.ny;
  if (ex == null || ey == null || !isFinite(ex) || !isFinite(ey)) return null;
  switch (event.kind) {
    case "GOAL": return "GOAL";
    case "POINT": case "FREE_SCORED": return "POINT";
    case "TWO_POINTER": case "FORTY_FIVE_TWO_POINT": return "TWO_POINT";
    case "WIDE": case "FREE_MISSED": return "WIDE";
    case "SHOT":
      if (isBlockedOrSavedAttempt(event)) return "BLOCKED";
      if ((event.tags ?? []).includes("SHORT")) return "SHORT";
      return "OTHER";
    default: return null;
  }
}

/**
 * Legend row for the Snapshot Shot Profile pages, drawn in one horizontal line
 * between the headline and the pitch. Lists only the marker types actually
 * drawn on that page, each with the same symbol and colour renderHtMarkers()
 * uses for it. Labels are 22 px bold; the font steps down (to 18 px) only if a
 * crowded row would not otherwise fit the row width.
 */
function drawShotProfileLegend(
  ctx: CanvasRenderingContext2D,
  shotEvts: readonly PdfExportEvent[],
  row: { x: number; y: number; w: number; h: number },
): void {
  const present = new Set(shotEvts.map(shotMarkerType).filter((t): t is ShotMarkerType => t !== null));
  const items: { type: ShotMarkerType; label: string }[] = [
    { type: "GOAL",      label: "Goal" },
    { type: "POINT",     label: "Point" },
    { type: "TWO_POINT", label: "Two-pointer" },
    { type: "WIDE",      label: "Wide / missed" },
    { type: "BLOCKED",   label: "Blocked / saved" },
    { type: "SHORT",     label: "Dropped short" },
    { type: "OTHER",     label: "Post / other" },
  ];
  const shown = items.filter((item) => present.has(item.type));
  if (shown.length === 0) return;

  const SWATCH = 16;          // marker symbol size (px)
  const LABEL_GAP = 10;       // symbol → label
  const ITEM_GAP = 36;        // label → next symbol
  const startX = row.x + 30;  // aligned with the headline text
  const maxW = row.x + row.w - 12 - startX;
  const cy = row.y + row.h / 2;

  ctx.save();
  ctx.textBaseline = "middle";
  ctx.textAlign    = "left";
  let fontPx = 22;
  const rowWidth = (): number => shown.reduce(
    (w, { label }) => w + SWATCH + LABEL_GAP + ctx.measureText(label).width, 0,
  ) + ITEM_GAP * (shown.length - 1);
  ctx.font = `bold ${fontPx}px sans-serif`;
  while (fontPx > 18 && rowWidth() > maxW) {
    fontPx -= 1;
    ctx.font = `bold ${fontPx}px sans-serif`;
  }

  let x = startX;
  for (const { type, label } of shown) {
    const sx = x + SWATCH / 2;
    const half = SWATCH / 2;
    ctx.save();
    if (type === "WIDE") {
      if (snapshotVisualStyle) {
        drawSnapshotRedX(ctx, sx, cy, (half - 1) * 1.15, 3.5 * 1.25);
      } else {
      ctx.strokeStyle = "#ef4444"; ctx.lineWidth = 3.5; ctx.lineCap = "round";
      ctx.beginPath(); ctx.moveTo(sx - half + 1, cy - half + 1); ctx.lineTo(sx + half - 1, cy + half - 1); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(sx + half - 1, cy - half + 1); ctx.lineTo(sx - half + 1, cy + half - 1); ctx.stroke();
      }
    } else if (type === "BLOCKED") {
      ctx.beginPath(); ctx.arc(sx, cy, half - 1, 0, Math.PI * 2);
      ctx.strokeStyle = "#64748b"; ctx.lineWidth = 3; ctx.stroke();
      ctx.beginPath(); ctx.arc(sx, cy, 2.6, 0, Math.PI * 2);
      ctx.fillStyle = "#e2e8f0"; ctx.fill();
    } else if (type === "SHORT") {
      ctx.font = "bold 24px sans-serif"; ctx.textAlign = "center";
      ctx.fillStyle = "#94a3b8"; ctx.fillText("↓", sx, cy);
    } else {
      const fill = type === "GOAL" ? "#16a34a" : type === "POINT" ? "#4ade80" : type === "TWO_POINT" ? "#fbbf24" : "#94a3b8";
      ctx.beginPath(); ctx.arc(sx, cy, half, 0, Math.PI * 2);
      ctx.fillStyle = fill; ctx.fill();
      ctx.strokeStyle = "rgba(0,0,0,0.70)"; ctx.lineWidth = 1.5; ctx.stroke();
    }
    ctx.restore();
    const labelX = x + SWATCH + LABEL_GAP;
    const labelW = ctx.measureText(label).width;
    ctx.fillStyle = "#e2e8f0";
    ctx.fillText(label, labelX, cy, Math.max(0, startX + maxW - labelX));
    x = labelX + labelW + ITEM_GAP;
  }
  ctx.restore();
}

/**
 * Renders the bottom tactical callout strip — shared across all HT vision pages.
 * Each fact gets its own panel with a coloured accent block at the left edge.
 *
 * Designed for outdoor, arm's-length readability:
 *   - 24 px bold white text on dark panel backgrounds
 *   - 8 px coloured accent block at each panel's left edge
 *   - 2 px separator line between pitch and strip (dark, not translucent)
 *   - Footer band reserved below panels (HT_STRIP_FOOTER_RESERVE)
 *
 * @param facts   Up to 3 tactical fact strings (longer strings are truncated with …).
 * @param colors  Accent block colour per fact (index-matched; fallback: slate).
 */
function drawHtCalloutStrip(
  ctx: CanvasRenderingContext2D,
  facts: readonly string[],
  colors: readonly string[],
): void {
  const factsToShow = facts.slice(0, 3);
  ctx.save();

  // Separator line — dark solid, clearly legible
  ctx.strokeStyle = "#1e293b";
  ctx.lineWidth   = 2;
  ctx.beginPath();
  ctx.moveTo(24, HT_STRIP_TOP);
  ctx.lineTo(CANVAS_W - 24, HT_STRIP_TOP);
  ctx.stroke();

  if (factsToShow.length === 0) { ctx.restore(); return; }

  const STRIP_X    = 24;
  const STRIP_USEW = CANVAS_W - 48;                                               // 1872 px
  const GAP        = factsToShow.length > 1 ? 20 : 0;
  const panelW     = Math.floor((STRIP_USEW - GAP * (factsToShow.length - 1)) / factsToShow.length);
  const panelY     = HT_STRIP_TOP + 10;
  const panelH     = HT_STRIP_H - 18 - HT_STRIP_FOOTER_RESERVE;
  const ACCENT_W   = 8;
  const TEXT_X_OFF = ACCENT_W + 14;

  factsToShow.forEach((fact, i) => {
    const px    = STRIP_X + i * (panelW + GAP);
    const color = colors[i] ?? "#94a3b8";

    // Panel background
    ctx.fillStyle = "rgba(255,255,255,0.045)";
    ctx.fillRect(px, panelY, panelW, panelH);

    // Left accent colour block
    ctx.fillStyle = color;
    ctx.fillRect(px, panelY, ACCENT_W, panelH);

    // Fact text — bold 24 px, full white, vertically centred
    ctx.font         = "bold 24px sans-serif";
    ctx.fillStyle    = "#ffffff";
    ctx.textBaseline = "middle";
    ctx.textAlign    = "left";
    const MAX_TW = panelW - TEXT_X_OFF - 12;
    let display  = fact;
    if (ctx.measureText(display).width > MAX_TW) {
      while (display.length > 0 && ctx.measureText(display + "…").width > MAX_TW) {
        display = display.slice(0, -1);
      }
      display += "…";
    }
    ctx.fillText(display, px + TEXT_X_OFF, panelY + panelH / 2);
  });

  ctx.restore();
}

// ─── Tactical Threat Engine — Phase 1 helpers ─────────────────────────────────
//
// Four shared drawing primitives used by all five pitch-map builders.
// All functions take an explicit `ctx` parameter — no closures — so the
// TypeScript build-time analyser sees a non-null CanvasRenderingContext2D.
//
// Threat formula (per zone):
//   score = (3 × primary) + (2 × secondary) − mitigating
//   CRITICAL ≥ 8  / HIGH ≥ 5  / ELEVATED ≥ 3  / NONE < 3
//
// Product voice: SHOW the threat. LABEL the pattern. STOP.
// No prescriptive coaching advice. Observational truth only.

/**
 * Compute a raw threat score for a pitch zone.
 *   primary    — highest-weight danger signal (3×): OPP scores, OPP kickout wins
 *   secondary  — medium-weight danger signal  (2×): FOR losses, FOR wides
 *   mitigating — FOR success in same zone    (1×): reduces raw score
 */
function computeZoneThreatScore(
  primary: number,
  secondary: number,
  mitigating: number,
): number {
  return Math.max(0, 3 * primary + 2 * secondary - mitigating);
}

type ThreatLevel = "CRITICAL" | "HIGH" | "ELEVATED" | "NONE";

function getThreatLevel(score: number): ThreatLevel {
  if (score >= 8) return "CRITICAL";
  if (score >= 5) return "HIGH";
  if (score >= 3) return "ELEVATED";
  return "NONE";
}

/**
 * Draw concentric dashed danger rings centred on a zone.
 *   CRITICAL → 3 rings (red)
 *   HIGH     → 2 rings (orange)
 *   ELEVATED → 1 ring  (yellow)
 * Semi-transparent (α=0.55) so existing fills and markers remain visible.
 */
function drawThreatRings(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  level: ThreatLevel,
): void {
  if (level === "NONE") return;
  const radii = level === "CRITICAL" ? [30, 48, 66] : level === "HIGH" ? [30, 48] : [30];
  const rgb   = level === "CRITICAL" ? "239,68,68" : level === "HIGH" ? "249,115,22" : "250,204,21";
  ctx.save();
  ctx.setLineDash([8, 6]);
  ctx.lineWidth = 2.5;
  for (const r of radii) {
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.strokeStyle = `rgba(${rgb},0.55)`;
    ctx.stroke();
  }
  ctx.setLineDash([]);
  ctx.restore();
}

/**
 * Draw a threat badge (pill chip) centred at (cx, cy).
 * Position cy ~50 px above zone centre so badge floats inside the zone.
 * label: short UPPER CASE, max ~16 chars for sideline legibility.
 */
function drawThreatBadge(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  label: string,
  level: ThreatLevel,
): void {
  if (level === "NONE") return;
  ctx.save();
  ctx.font         = "bold 20px sans-serif";
  ctx.textBaseline = "middle";
  ctx.textAlign    = "center";
  const tw = ctx.measureText(label).width;
  const pw = tw + 24;
  const ph = 30;
  const px = cx - pw / 2;
  const py = cy - ph / 2;
  const r  = 8;
  const rgb       = level === "CRITICAL" ? "239,68,68" : level === "HIGH" ? "249,115,22" : "250,204,21";
  const textColor = level === "ELEVATED" ? "#0d1117" : "#ffffff";
  // Rounded-rect pill
  ctx.fillStyle = `rgba(${rgb},0.88)`;
  ctx.beginPath();
  ctx.moveTo(px + r, py);
  ctx.lineTo(px + pw - r, py);
  ctx.quadraticCurveTo(px + pw, py, px + pw, py + r);
  ctx.lineTo(px + pw, py + ph - r);
  ctx.quadraticCurveTo(px + pw, py + ph, px + pw - r, py + ph);
  ctx.lineTo(px + r, py + ph);
  ctx.quadraticCurveTo(px, py + ph, px, py + ph - r);
  ctx.lineTo(px, py + r);
  ctx.quadraticCurveTo(px, py, px + r, py);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = textColor;
  ctx.fillText(label, cx, cy);
  ctx.restore();
}

/**
 * Draw a pattern arrow from zone centre (x1,y1) to zone centre (x2,y2).
 * Called ONLY with explicit chain-analysis evidence (≥2 occurrences).
 * Quadratic curve prevents visual overlap with existing fills.
 *   TRAP        — red   — OPP won kickout here → OPP scored there
 *   ENTRY_SCORE — green — FOR entered here → FOR scored there
 *   ENTRY_FAIL  — amber — FOR entered here → FOR failed there
 */
function drawPatternArrow(
  ctx: CanvasRenderingContext2D,
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  kind: "TRAP" | "ENTRY_SCORE" | "ENTRY_FAIL",
): void {
  const color = kind === "TRAP" ? "#ef4444" : kind === "ENTRY_SCORE" ? "#22c55e" : "#f59e0b";
  const dx    = x2 - x1;
  const dy    = y2 - y1;
  const len   = Math.sqrt(dx * dx + dy * dy) || 1;
  const mx    = (x1 + x2) / 2;
  const my    = (y1 + y2) / 2;
  // Perpendicular control-point offset → curved arc, not a straight overlay
  const cpx = mx - (dy / len) * 60;
  const cpy = my + (dx / len) * 60;
  ctx.save();
  ctx.globalAlpha = 0.82;
  ctx.strokeStyle = color;
  ctx.lineWidth   = 4;
  ctx.setLineDash([]);
  ctx.beginPath();
  ctx.moveTo(x1, y1);
  ctx.quadraticCurveTo(cpx, cpy, x2, y2);
  ctx.stroke();
  // Arrowhead: tangent direction at destination
  const tx = x2 - cpx;
  const ty = y2 - cpy;
  const tl = Math.sqrt(tx * tx + ty * ty) || 1;
  const ax = (tx / tl) * 14;
  const ay = (ty / tl) * 14;
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.moveTo(x2, y2);
  ctx.lineTo(x2 - ax - ay * 0.4, y2 - ay + ax * 0.4);
  ctx.lineTo(x2 - ax + ay * 0.4, y2 - ay - ax * 0.4);
  ctx.closePath();
  ctx.fill();
  ctx.globalAlpha = 1.0;
  ctx.restore();
}

/**
 * Draw an atmospheric directional pressure sweep inside a hot zone.
 *
 * These are NOT route arrows, NOT ball trajectories, NOT coaching lines.
 * They are TERRITORIAL PRESSURE CURRENTS — the repeated arrival direction
 * of tactical stress. A coach reads: "it keeps coming from here."
 *
 * Visual feel: tactical chalk-flow on dark board
 * NOT: cinematic fog / VFX glow / telestrator route
 *
 * 3-pass rendering — calibrated for phone/PDF/WhatsApp/outdoor readability:
 *   Pass 1 — soft edge  (α×0.30, w=7,   shadowBlur=4):  chalk-edge softening
 *   Pass 2 — core       (α×1.00, w=6,   shadowBlur=2):  clean chalk stroke
 *   Pass 3 — tip fade   (α×0.45, w=3,   shadowBlur=0):  directional terminus
 *
 * intensity: 0–1 (drives alpha 0.42–0.70 and edge strength)
 * kind:
 *   PRESSURE_INWARD   — red   (248,113,113) — OPP danger entering zone
 *   PRESSURE_EXIT     — teal  (52,211,153)  — FOR successful attacking release
 *   PRESSURE_COLLAPSE — amber (251,191,36)  — FOR attacks converging / dying in zone
 *
 * Colors match the existing zone fill palette for visual coherence.
 * Constraint: only called when zone threat level ≥ HIGH or pattern count ≥ 2.
 * Max 3 sweeps per page. Never across the full field — localised pressure only.
 */
function drawDirectionalPressureSweep(
  ctx: CanvasRenderingContext2D,
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  intensity: number,
  kind: "PRESSURE_INWARD" | "PRESSURE_EXIT" | "PRESSURE_COLLAPSE",
): void {
  // Chalk-flow alpha: 0.42 (min visible at 30% brightness) – 0.70 (readable, below arrow 0.82)
  const baseAlpha = 0.42 + Math.min(intensity, 1) * 0.28;  // 0.42 – 0.70

  // Colors match existing fill palette — sweeps read as directional extensions of zone fills
  const rgb =
    kind === "PRESSURE_EXIT"     ? "52,211,153"   :   // matches FOR score fill
    kind === "PRESSURE_COLLAPSE" ? "251,191,36"   :   // matches FOR loss fill
                                   "248,113,113"; // matches OPP score fill

  const dx  = x2 - x1;
  const dy  = y2 - y1;
  const len = Math.sqrt(dx * dx + dy * dy) || 1;

  // Gentle arc — 16% perpendicular (reduced from 18% for clearer directional read)
  const cpx = (x1 + x2) / 2 - (dy / len) * (len * 0.16);
  const cpy = (y1 + y2) / 2 + (dx / len) * (len * 0.16);

  ctx.save();
  ctx.lineCap  = "round";
  ctx.lineJoin = "round";
  ctx.setLineDash([]);

  // ── Pass 1: Soft chalk edge ─────────────────────────────────────────────────
  // Low blur (4px) gives a clean soft edge, not cinematic fog. Survives PDF/JPEG.
  ctx.globalAlpha = baseAlpha * 0.30;
  ctx.lineWidth   = 7;
  ctx.strokeStyle = `rgba(${rgb},1)`;
  ctx.shadowColor = `rgba(${rgb},0.40)`;
  ctx.shadowBlur  = 4;
  ctx.beginPath();
  ctx.moveTo(x1, y1);
  ctx.quadraticCurveTo(cpx, cpy, x2, y2);
  ctx.stroke();

  // ── Pass 2: Core chalk stroke ───────────────────────────────────────────────
  // 6px at full baseAlpha: clearly readable at phone scale without dominating.
  // shadowBlur=2 keeps edge crisp (no fog), just removes pixel aliasing.
  ctx.globalAlpha = baseAlpha;
  ctx.lineWidth   = 6;
  ctx.shadowColor = `rgba(${rgb},0.20)`;
  ctx.shadowBlur  = 2;
  ctx.beginPath();
  ctx.moveTo(x1, y1);
  ctx.quadraticCurveTo(cpx, cpy, x2, y2);
  ctx.stroke();

  // ── Pass 3: Directional tip terminus ───────────────────────────────────────
  // Slightly more visible (×0.45 vs old ×0.28) to clearly indicate direction.
  // Zero blur — clean terminus, reads as "direction ends here", not arrowhead.
  const tipLen = Math.min(len * 0.20, 38);
  const tx     = x2 - cpx;
  const ty     = y2 - cpy;
  const tl     = Math.sqrt(tx * tx + ty * ty) || 1;
  const tipX   = x2 - (tx / tl) * tipLen;
  const tipY   = y2 - (ty / tl) * tipLen;

  ctx.globalAlpha = baseAlpha * 0.45;
  ctx.lineWidth   = 3;
  ctx.shadowBlur  = 0;
  ctx.beginPath();
  ctx.moveTo(tipX, tipY);
  ctx.lineTo(x2, y2);
  ctx.stroke();

  // ── Cleanup ────────────────────────────────────────────────────────────────
  ctx.globalAlpha = 1.0;
  ctx.shadowBlur  = 0;
  ctx.shadowColor = "transparent";
  ctx.restore();
}

// ─── Possession Chain Lite V1 helpers ─────────────────────────────────────────
//
// Read-only consumers of the pre-computed ChainAnalysis object.
// No new chain computation — all data flows from buildMatchReport(events).
//
// Product voice: observational only. No tactical advice. No false certainty.
// Low-event matches (ko.total < 3 AND to.total < 3) degrade cleanly to [].

/**
 * Derives 0–3 possession chain observation strings from existing ChainAnalysis.
 * Returns an empty array when neither kickouts nor turnovers meet the threshold
 * so pages with insufficient data render without spurious insights.
 */
/**
 * The turnover scored/conceded breakdowns only see turnovers logged by the
 * home side, while the turnover percentages use every turnover by acting
 * side. Returns the formatted breakdown only when it covers the same number
 * of scores as the percentage beside it, otherwise "N scores" — never a
 * breakdown that disagrees with its own percentage.
 */
function turnoverOriginDetail(
  analysis: ChainAnalysis<PdfExportEvent>,
  which: "SCORED" | "CONCEDED",
  sport?: PitchSport,
): string {
  const tv = analysis.turnovers;
  const count = which === "SCORED" ? tv.wonToScore : tv.lostAllowedScore;
  const b = which === "SCORED" ? viewTurnoverOriginScoredFor(analysis) : viewTurnoverOriginConcededFor(analysis);
  if (b.goals + b.points + b.twoPointers === count) {
    return which === "SCORED" ? fmtTurnoverOriginScoredFor(analysis, sport) : fmtTurnoverOriginConcededFor(analysis, sport);
  }
  return `${count} score${count !== 1 ? "s" : ""}`;
}

function derivePossessionChainObservations(
  report: MatchReport<PdfExportEvent>,
  sport?: PitchSport,
): string[] {
  const ko  = report.chain.kickouts;
  const to  = report.chain.turnovers;
  const restartToScore = viewRestartWinsToScore(report);
  const restartLossPunish = viewRestartLossPunishment(report);
  const turnoverToScore = viewTurnoverWinsToScore(report);
  const obs: string[] = [];

  const restartOriginFmt = fmtRestartOriginScoredFor(report.chain, sport);
  const restartConcededFmt = fmtRestartOriginConcededFor(report.chain, sport);
  const turnoverOriginFmt = turnoverOriginDetail(report.chain, "SCORED", sport);

  if (ko.total >= 3) {
    if (restartToScore.num > 0) {
      obs.push(
        `Restarts Won → Scores: ${restartToScore.num} of ${ko.won} won restart${ko.won !== 1 ? "s" : ""} produced restart-origin point value (${restartOriginFmt}, ${restartToScore.pct}%)`,
      );
    }
    if (restartLossPunish.num > 0) {
      obs.push(
        `Conceded restarts produced restart-origin point value for the opposition (${restartConcededFmt}) in ${restartLossPunish.pct}% of cases (${restartLossPunish.num} of ${ko.lost})`,
      );
    }
  }

  if (to.total >= 3 && turnoverToScore.num > 0) {
    obs.push(
      `Turnover wins produced turnover-origin point value (${turnoverOriginFmt}, ${turnoverToScore.pct}% conversion)`,
    );
  }

  return obs.slice(0, 3);
}

// ─── HT Page 1: Pressure & Damage Map ────────────────────────────────────────

/**
 * Pressure & Damage Map — territorial scoring danger and possession loss zones.
 *
 * Zone fills:
 *   RED   — zones where the opposition scored FROM (scoring danger territory)
 *   AMBER — zones where the FOR team lost possession (pressure loss zones)
 * Fill intensity scales with zone count so the hottest zones are most visible.
 * Event dots are overlaid on top for spatial precision.
 * Bottom strip surfaces 2–3 territorial facts.
 *
 * Data: OPP SCORES events + FOR TURNOVER_LOST events (H1 only, pre-filtered).
 */
function makeHtPressureDamageMapPage(
  events: readonly PdfExportEvent[],
  sport: PitchSport,
  homeTeam: string,
  awayTeam: string,
  pageNum: number,
  totalPages: number,
  homeAttackingDirection: AttackingDirection = "RIGHT",
): HTMLCanvasElement {
  const canvas = document.createElement("canvas");
  canvas.width  = CANVAS_W;
  canvas.height = CANVAS_H;
  const ctx = canvas.getContext("2d");
  if (!ctx) return canvas;

  fillDarkBg(ctx);
  drawTopAccentBar(ctx);
  drawPageHeader(ctx, "Pressure & Damage", `${homeTeam} v ${awayTeam}`, pageNum, totalPages);

  // ── Event subsets ─────────────────────────────────────────────────────────
  const oppScoreEvts = events.filter(
    (e) => e.teamSide === "OPP" && PDF_KIND_SETS.SCORES.has(e.kind),
  );
  const forLossEvts = events.filter(
    (e) => e.teamSide === "FOR" && e.kind === "TURNOVER_LOST",
  );
  const mapEvts = [...oppScoreEvts, ...forLossEvts];

  // ── Pitch + zone colour overlays ──────────────────────────────────────────
  const inner = renderPitch(ctx, sport, HT_PITCH_AREA);

  const oppScoreCounts = pdfZoneCounts(oppScoreEvts, homeAttackingDirection);
  const forLossCounts  = pdfZoneCounts(forLossEvts, homeAttackingDirection);
  const maxOpp = oppScoreCounts.reduce((m, z) => Math.max(m, z.count), 0);
  const maxFor = forLossCounts.reduce((m, z) => Math.max(m, z.count), 0);

  // OPP scoring zone fills (red — increased opacity for sideline visibility)
  for (const zone of oppScoreCounts) {
    if (zone.count === 0) continue;
    const alpha = 0.20 + (maxOpp > 0 ? (zone.count / maxOpp) * 0.42 : 0);
    const rect  = zonePixelRect(zone.bounds, inner);
    ctx.fillStyle = `rgba(248,113,113,${alpha.toFixed(2)})`;
    ctx.fillRect(rect.x, rect.y, rect.w, rect.h);
  }

  // FOR possession-loss zone fills (amber — increased opacity)
  for (const zone of forLossCounts) {
    if (zone.count === 0) continue;
    const alpha = 0.18 + (maxFor > 0 ? (zone.count / maxFor) * 0.37 : 0);
    const rect  = zonePixelRect(zone.bounds, inner);
    ctx.fillStyle = `rgba(251,191,36,${alpha.toFixed(2)})`;
    ctx.fillRect(rect.x, rect.y, rect.w, rect.h);
  }

  // ── Event markers (vision-first: symbol-rich, high contrast) ──────────────
  renderHtMarkers(ctx, mapEvts, inner);

  // ── Zone badge pills ──────────────────────────────────────────────────────
  ctx.save();
  ctx.textBaseline = "middle";
  ctx.textAlign    = "center";
  ctx.font         = "bold 15px sans-serif";

  // OPP score badges (red pill, top-third of zone)
  for (const zone of oppScoreCounts) {
    if (zone.count === 0) continue;
    const rect  = zonePixelRect(zone.bounds, inner);
    const midX  = rect.x + rect.w / 2;
    const midY  = rect.y + rect.h * 0.30;
    const label = `▾${zone.count}`;
    const tw    = ctx.measureText(label).width + 14;
    ctx.fillStyle = "rgba(248,113,113,0.88)";
    ctx.fillRect(midX - tw / 2, midY - 12, tw, 24);
    ctx.fillStyle = "#ffffff";
    ctx.fillText(label, midX, midY);
  }

  // FOR loss badges (amber pill, bottom-third of zone)
  for (const zone of forLossCounts) {
    if (zone.count === 0) continue;
    const rect  = zonePixelRect(zone.bounds, inner);
    const midX  = rect.x + rect.w / 2;
    const midY  = rect.y + rect.h * 0.70;
    const label = `✕${zone.count}`;
    const tw    = ctx.measureText(label).width + 14;
    ctx.fillStyle = "rgba(251,191,36,0.88)";
    ctx.fillRect(midX - tw / 2, midY - 12, tw, 24);
    ctx.fillStyle = "#0d1117";
    ctx.fillText(label, midX, midY);
  }
  ctx.restore();

  // ── Tactical Threat Overlays ──────────────────────────────────────────────
  // Rings + badges: primary=OPP scores (3×), secondary=FOR losses (2×)
  // Observational labels only — no prescriptions.
  for (let i = 0; i < oppScoreCounts.length; i++) {
    const oZone = oppScoreCounts[i];
    const fZone = forLossCounts[i];
    const score = computeZoneThreatScore(oZone.count, fZone.count, 0);
    const level = getThreatLevel(score);
    if (level === "NONE") continue;
    const rect = zonePixelRect(oZone.bounds, inner);
    const cx   = rect.x + rect.w / 2;
    const cy   = rect.y + rect.h / 2;
    drawThreatRings(ctx, cx, cy, level);
    const lbl =
      level === "CRITICAL" ? "DANGER ZONE" :
      level === "HIGH"     ? "SCORING THREAT" :
                             "WATCH";
    drawThreatBadge(ctx, cx, cy - 50, lbl, level);
  }

  // ── Directional Pressure Sweeps ───────────────────────────────────────────
  // Sweeps convey WHERE pressure is repeatedly arriving from — not event paths.
  // "They keep coming through here" — atmospheric directional language.
  // Max 3 sweeps total. Only renders on zones with threat level ≥ HIGH.
  {
    // Find hottest combined OPP threat zone (OPP scores + FOR losses combined)
    let bestOppIdx = -1, bestOppScore = 0;
    for (let i = 0; i < oppScoreCounts.length; i++) {
      const s = computeZoneThreatScore(oppScoreCounts[i].count, forLossCounts[i].count, 0);
      if (s > bestOppScore) { bestOppScore = s; bestOppIdx = i; }
    }
    // Find hottest standalone FOR loss zone (separate from OPP hotspot)
    let bestForIdx = -1, bestForScore = 0;
    for (let i = 0; i < forLossCounts.length; i++) {
      if (i === bestOppIdx) continue;
      const s = computeZoneThreatScore(0, forLossCounts[i].count, 0);
      if (s > bestForScore) { bestForScore = s; bestForIdx = i; }
    }

    let sweepsDrawn = 0;

    if (bestOppIdx >= 0 && getThreatLevel(bestOppScore) !== "NONE") {
      const rect      = zonePixelRect(oppScoreCounts[bestOppIdx].bounds, inner);
      const cx        = rect.x + rect.w / 2;
      const cy        = rect.y + rect.h / 2;
      const intensity = Math.min(bestOppScore / 10, 1.0);
      // OPP scoring pressure arrives from the midfield side (right = high nx in pixel space)
      drawDirectionalPressureSweep(ctx, cx + rect.w * 0.40, cy - rect.h * 0.22, cx - rect.w * 0.08, cy, intensity, "PRESSURE_INWARD");
      sweepsDrawn++;
      if (getThreatLevel(bestOppScore) === "CRITICAL" && sweepsDrawn < 3) {
        drawDirectionalPressureSweep(ctx, cx + rect.w * 0.40, cy + rect.h * 0.22, cx - rect.w * 0.08, cy, intensity * 0.70, "PRESSURE_INWARD");
        sweepsDrawn++;
      }
    }
    if (bestForIdx >= 0 && getThreatLevel(bestForScore) !== "NONE" && sweepsDrawn < 3) {
      const rect      = zonePixelRect(forLossCounts[bestForIdx].bounds, inner);
      const cx        = rect.x + rect.w / 2;
      const cy        = rect.y + rect.h / 2;
      const intensity = Math.min(bestForScore / 6, 1.0);
      // FOR possession lost — pressure converging from entry direction
      drawDirectionalPressureSweep(ctx, cx - rect.w * 0.40, cy - rect.h * 0.22, cx, cy, intensity, "PRESSURE_COLLAPSE");
    }
  }

  // ── Right-side legend ─────────────────────────────────────────────────────
  const lx = CANVAS_W - 158;
  let ly = 90;
  ctx.save();
  ctx.textBaseline = "middle";
  ctx.textAlign    = "left";
  ctx.font         = "15px sans-serif";
  ctx.fillStyle = "#64748b";
  ctx.fillText("LEGEND", lx, ly); ly += 26;
  ctx.fillStyle = "rgba(248,113,113,0.88)";
  ctx.fillRect(lx, ly - 8, 16, 16);
  ctx.fillStyle = "#cbd5e1";
  ctx.fillText("OPP Score", lx + 22, ly); ly += 26;
  ctx.fillStyle = "rgba(251,191,36,0.88)";
  ctx.fillRect(lx, ly - 8, 16, 16);
  ctx.fillStyle = "#cbd5e1";
  ctx.fillText("Possession Lost", lx + 22, ly);
  ctx.restore();

  // ── Bottom callout strip ──────────────────────────────────────────────────
  const totalOppScores = oppScoreEvts.length;
  const totalForLosses = forLossEvts.length;
  const oppScoreHot    = pdfZoneHotspots(oppScoreEvts, homeAttackingDirection)[0];
  const forLossHot     = pdfZoneHotspots(forLossEvts, homeAttackingDirection)[0];

  const facts: string[] = [];
  if (totalOppScores > 0) facts.push(`${truncTeam(awayTeam, 14)} scored ${totalOppScores} time${totalOppScores !== 1 ? "s" : ""}`);
  if (oppScoreHot)        facts.push(`${truncTeam(awayTeam, 14)} scoring danger: ${oppScoreHot.label} (${oppScoreHot.count})`);
  if (totalForLosses > 0) facts.push(`${truncTeam(homeTeam, 14)} lost possession ${totalForLosses} time${totalForLosses !== 1 ? "s" : ""}`);
  if (forLossHot && facts.length < 3) facts.push(`${truncTeam(homeTeam, 14)} loss zone: ${forLossHot.label} (${forLossHot.count})`);
  if (facts.length === 0) facts.push("No scoring threats or possession losses recorded.");

  drawHtCalloutStrip(ctx, facts, ["#ef4444", "#fbbf24", "#94a3b8"]);

  drawEventCountFooter(ctx, mapEvts.length);
  return canvas;
}

// ─── HT Page 3: Kickout Vision ────────────────────────────────────────────────

/**
 * Kickout Vision — territorial kickout dominance map.
 *
 * Zone fills per-zone kickout outcome:
 *   TEAL  — FOR team won majority in this zone (territorial dominance)
 *   RED   — OPP team won majority (concession territory)
 *   AMBER — contested zone (within 1 possession)
 * Fill intensity scales with zone kickout volume.
 * "X W / Y L" badge pills at zone centres for instant read.
 * Bottom strip: total won/lost ratio, dominant zone, main concession zone.
 *
 * Data: KICKOUT_WON + KICKOUT_CONCEDED events (H1 only, pre-filtered).
 */
function makeHtKickoutVisionPage(
  events: readonly PdfExportEvent[],
  sport: PitchSport,
  homeTeam: string,
  awayTeam: string,
  pageNum: number,
  totalPages: number,
  homeAttackingDirection: AttackingDirection = "RIGHT",
): HTMLCanvasElement {
  const canvas = document.createElement("canvas");
  canvas.width  = CANVAS_W;
  canvas.height = CANVAS_H;
  const ctx = canvas.getContext("2d");
  if (!ctx) return canvas;

  fillDarkBg(ctx);
  drawTopAccentBar(ctx);
  drawPageHeader(ctx, isPuck(sport) ? "Puckout Vision" : "Kickout Vision", `${homeTeam} v ${awayTeam}`, pageNum, totalPages);

  // ── Event subsets ─────────────────────────────────────────────────────────
  // FOR won = KICKOUT_WON recorded by FOR, OR KICKOUT_CONCEDED recorded by OPP
  const forWonEvts = events.filter(
    (e) => (e.kind === "KICKOUT_WON"      && e.teamSide === "FOR") ||
           (e.kind === "KICKOUT_CONCEDED" && e.teamSide === "OPP"),
  );
  // OPP won = KICKOUT_CONCEDED recorded by FOR, OR KICKOUT_WON recorded by OPP
  const oppWonEvts = events.filter(
    (e) => (e.kind === "KICKOUT_CONCEDED" && e.teamSide === "FOR") ||
           (e.kind === "KICKOUT_WON"      && e.teamSide === "OPP"),
  );
  const allKickoutEvts = events.filter((e) => PDF_KIND_SETS.KICKOUTS.has(e.kind));

  // ── Pitch + zone colour overlays ──────────────────────────────────────────
  const inner = renderPitch(ctx, sport, HT_PITCH_AREA);

  const forWonCounts = pdfZoneCounts(forWonEvts, homeAttackingDirection);
  const oppWonCounts = pdfZoneCounts(oppWonEvts, homeAttackingDirection);

  for (let i = 0; i < forWonCounts.length; i++) {
    const forZone = forWonCounts[i];
    const oppZone = oppWonCounts[i];
    const total   = forZone.count + oppZone.count;
    if (total === 0) continue;

    const rect      = zonePixelRect(forZone.bounds, inner);
    const diff      = forZone.count - oppZone.count;
    const intensity = Math.min(total / 4, 1); // saturates at 4 events per zone

    if (diff > 1) {
      ctx.fillStyle = `rgba(20,184,166,${(0.20 + intensity * 0.38).toFixed(2)})`;
    } else if (diff < -1) {
      ctx.fillStyle = `rgba(248,113,113,${(0.20 + intensity * 0.38).toFixed(2)})`;
    } else {
      ctx.fillStyle = "rgba(251,191,36,0.28)";
    }
    ctx.fillRect(rect.x, rect.y, rect.w, rect.h);
  }

  // ── Event markers (vision-first: symbol-rich, high contrast) ──────────────
  renderHtMarkers(ctx, allKickoutEvts, inner);

  // ── Zone badge pills ──────────────────────────────────────────────────────
  ctx.save();
  ctx.textBaseline = "middle";
  ctx.textAlign    = "center";
  ctx.font         = "bold 14px sans-serif";

  for (let i = 0; i < forWonCounts.length; i++) {
    const forZone = forWonCounts[i];
    const oppZone = oppWonCounts[i];
    const total   = forZone.count + oppZone.count;
    if (total === 0) continue;

    const rect   = zonePixelRect(forZone.bounds, inner);
    const midX   = rect.x + rect.w / 2;
    const midY   = rect.y + rect.h / 2;
    const label  = `${forZone.count}W / ${oppZone.count}L`;
    const tw     = ctx.measureText(label).width + 16;
    const isTeal = forZone.count > oppZone.count;
    const isRed  = oppZone.count > forZone.count;
    ctx.fillStyle = isTeal ? "rgba(20,184,166,0.88)"
                 : isRed  ? "rgba(248,113,113,0.88)"
                 :           "rgba(251,191,36,0.88)";
    ctx.fillRect(midX - tw / 2, midY - 12, tw, 24);
    ctx.fillStyle = (isTeal || isRed) ? "#ffffff" : "#0d1117";
    ctx.fillText(label, midX, midY);
  }
  ctx.restore();

  // ── Tactical Threat Overlays ──────────────────────────────────────────────
  // primary=OPP kickout wins (3×), mitigating=FOR kickout wins (1×)
  // OPP-dominant zones surface as danger; FOR dominance reduces the signal.
  for (let i = 0; i < oppWonCounts.length; i++) {
    const oZone = oppWonCounts[i];
    const fZone = forWonCounts[i];
    const score = computeZoneThreatScore(oZone.count, 0, fZone.count);
    const level = getThreatLevel(score);
    if (level === "NONE") continue;
    const rect = zonePixelRect(oZone.bounds, inner);
    const cx   = rect.x + rect.w / 2;
    const cy   = rect.y + rect.h / 2;
    drawThreatRings(ctx, cx, cy, level);
    const lbl =
      level === "CRITICAL" ? "KICKOUT TRAP" :
      level === "HIGH"     ? "CONCESSION ZONE" :
                             "WATCH";
    drawThreatBadge(ctx, cx, cy - 50, lbl, level);
  }

  // ── Directional Pressure Sweeps ───────────────────────────────────────────
  // "OPP keeps winning possession HERE" — OPP players flooding the landing zone.
  // Sweep direction: pressure inward from field toward contested zone.
  {
    let bestIdx = -1, bestScore = 0;
    for (let i = 0; i < oppWonCounts.length; i++) {
      const s = computeZoneThreatScore(oppWonCounts[i].count, 0, forWonCounts[i].count);
      if (s > bestScore) { bestScore = s; bestIdx = i; }
    }
    if (bestIdx >= 0 && getThreatLevel(bestScore) !== "NONE") {
      const rect      = zonePixelRect(oppWonCounts[bestIdx].bounds, inner);
      const cx        = rect.x + rect.w / 2;
      const cy        = rect.y + rect.h / 2;
      const intensity = Math.min(bestScore / 10, 1.0);
      // OPP flooding kickout zone from midfield direction (right = high nx)
      drawDirectionalPressureSweep(ctx, cx + rect.w * 0.40, cy - rect.h * 0.24, cx - rect.w * 0.08, cy, intensity, "PRESSURE_INWARD");
      if (getThreatLevel(bestScore) === "CRITICAL") {
        // Critical trap: second converging sweep from opposite lateral edge
        drawDirectionalPressureSweep(ctx, cx - rect.w * 0.36, cy + rect.h * 0.24, cx, cy, intensity * 0.65, "PRESSURE_COLLAPSE");
      }
    }
  }

  // ── Right-side legend ─────────────────────────────────────────────────────
  const lx = CANVAS_W - 158;
  let ly = 90;
  ctx.save();
  ctx.textBaseline = "middle";
  ctx.textAlign    = "left";
  ctx.font         = "15px sans-serif";
  ctx.fillStyle = "#64748b";
  ctx.fillText("LEGEND", lx, ly); ly += 26;
  ctx.fillStyle = "rgba(20,184,166,0.88)";
  ctx.fillRect(lx, ly - 8, 16, 16);
  ctx.fillStyle = "#cbd5e1";
  ctx.fillText("Our possession", lx + 22, ly); ly += 26;
  ctx.fillStyle = "rgba(248,113,113,0.88)";
  ctx.fillRect(lx, ly - 8, 16, 16);
  ctx.fillStyle = "#cbd5e1";
  ctx.fillText("Their possession", lx + 22, ly); ly += 26;
  ctx.fillStyle = "rgba(251,191,36,0.88)";
  ctx.fillRect(lx, ly - 8, 16, 16);
  ctx.fillStyle = "#cbd5e1";
  ctx.fillText("Contested", lx + 22, ly);
  ctx.restore();

  // ── Bottom callout strip ──────────────────────────────────────────────────
  const totalFor = forWonEvts.length;
  const totalOpp = oppWonEvts.length;
  const totalKO  = totalFor + totalOpp;
  const forPct   = totalKO > 0 ? Math.round((totalFor / totalKO) * 100) : 0;
  const forHot   = pdfZoneHotspots(forWonEvts, homeAttackingDirection)[0];
  const oppHot   = pdfZoneHotspots(oppWonEvts, homeAttackingDirection)[0];
  // Sport-aware terminology: kickouts (GAA football) / puckouts (hurling)
  const restartTerm = isPuck(sport) ? "puckouts" : "kickouts";

  const facts: string[] = [];
  if (totalKO > 0) facts.push(`${truncTeam(homeTeam, 14)} ${restartTerm}: ${totalFor}W · ${totalOpp}L (${forPct}% won)`);
  if (forHot)      facts.push(`${truncTeam(homeTeam, 14)} best zone: ${forHot.label}`);
  if (oppHot)      facts.push(`${truncTeam(homeTeam, 14)} conceded most: ${oppHot.label}`);
  if (facts.length === 0) facts.push(`No ${restartTerm} data recorded.`);

  drawHtCalloutStrip(ctx, facts, ["#14b8a6", "#14b8a6", "#ef4444"]);

  drawEventCountFooter(ctx, allKickoutEvts.length);
  return canvas;
}

// ─── HT Page 4: Attack Shape & Shot Vision ────────────────────────────────────

/**
 * Attack Shape & Shot Vision — scoring origin heat map.
 *
 * Zone fills:
 *   GREEN — zones where FOR team scored FROM (scoring corridors)
 *   RED   — zones where FOR team had wides / missed frees (danger/waste zones)
 * Fill intensity scales with event count per zone (red drawn first, green on top).
 * All FOR shot events overlaid as vision-first markers for spatial precision.
 * Bottom strip: shot efficiency, wide count, hottest scoring zone.
 *
 * Data: FOR SHOTS events (H1 only, pre-filtered).
 */
function makeHtAttackShotVisionPage(
  events: readonly PdfExportEvent[],
  sport: PitchSport,
  homeTeam: string,
  awayTeam: string,
  pageNum: number,
  totalPages: number,
  homeAttackingDirection: AttackingDirection = "RIGHT",
): HTMLCanvasElement {
  const canvas = document.createElement("canvas");
  canvas.width  = CANVAS_W;
  canvas.height = CANVAS_H;
  const ctx = canvas.getContext("2d");
  if (!ctx) return canvas;

  fillDarkBg(ctx);
  drawTopAccentBar(ctx);
  drawPageHeader(ctx, "Attack Shape", `${homeTeam} v ${awayTeam}`, pageNum, totalPages);

  // ── Event subsets ─────────────────────────────────────────────────────────
  const forScoreEvts = events.filter(
    (e) => e.teamSide === "FOR" && PDF_KIND_SETS.SCORES.has(e.kind),
  );
  const forWideEvts = events.filter(
    (e) => e.teamSide === "FOR" && (e.kind === "WIDE" || isFreeMiss(e)),
  );

  const forShotEvts = events.filter(
    (e) => e.teamSide === "FOR" && PDF_KIND_SETS.SHOTS.has(e.kind),
  );
  // OPP shots — for callout comparison only; OPP zone fills/badges not drawn
  // (page remains FOR-side visual to avoid clutter)
  const oppScoreEvts = events.filter(
    (e) => e.teamSide === "OPP" && PDF_KIND_SETS.SCORES.has(e.kind),
  );
  const oppWideEvts = events.filter(
    (e) => e.teamSide === "OPP" && (e.kind === "WIDE" || isFreeMiss(e)),
  );

  const oppShotEvts = events.filter(
    (e) => e.teamSide === "OPP" && PDF_KIND_SETS.SHOTS.has(e.kind),
  );
  // Frees won/conceded — spatial markers only (small dots, already colour-coded
  // in HT_MARKER_COLORS: FREE_WON=indigo, FREE_CONCEDED=pink).
  // Only included when at least one free event is logged.
  const freeEvts = events.filter(
    (e) => e.kind === "FREE_WON" || e.kind === "FREE_CONCEDED",
  );

  // ── Pitch + zone colour overlays ──────────────────────────────────────────
  const inner = renderPitch(ctx, sport, HT_PITCH_AREA);

  const scoreCounts = pdfZoneCounts(forScoreEvts, homeAttackingDirection);
  const wideCounts  = pdfZoneCounts(forWideEvts, homeAttackingDirection);
  const maxScore    = scoreCounts.reduce((m, z) => Math.max(m, z.count), 0);
  const maxWide     = wideCounts.reduce((m, z) => Math.max(m, z.count), 0);

  // Red wide zone fills (drawn first, behind score fills) — aggressive danger signal
  for (const zone of wideCounts) {
    if (zone.count === 0) continue;
    const alpha = 0.18 + (maxWide > 0 ? (zone.count / maxWide) * 0.32 : 0);
    const rect  = zonePixelRect(zone.bounds, inner);
    ctx.fillStyle = `rgba(239,68,68,${alpha.toFixed(2)})`;
    ctx.fillRect(rect.x, rect.y, rect.w, rect.h);
  }

  // Green score zone fills (drawn on top of red — success overrides waste)
  for (const zone of scoreCounts) {
    if (zone.count === 0) continue;
    const alpha = 0.20 + (maxScore > 0 ? (zone.count / maxScore) * 0.45 : 0);
    const rect  = zonePixelRect(zone.bounds, inner);
    ctx.fillStyle = `rgba(52,211,153,${alpha.toFixed(2)})`;
    ctx.fillRect(rect.x, rect.y, rect.w, rect.h);
  }

  // ── Event markers (vision-first: symbol-rich, high contrast) ──────────────
  // FOR shots + any logged frees (spatial context — indigo=won, pink=conceded)
  // freeEvts is empty when no frees are logged so this degrades cleanly.
  renderHtMarkers(ctx, [...forShotEvts, ...freeEvts], inner);

  // ── Zone badge pills ──────────────────────────────────────────────────────
  ctx.save();
  ctx.textBaseline = "middle";
  ctx.textAlign    = "center";
  ctx.font         = "bold 15px sans-serif";

  // Score badges (green, top-third of zone)
  for (const zone of scoreCounts) {
    if (zone.count === 0) continue;
    const rect  = zonePixelRect(zone.bounds, inner);
    const midX  = rect.x + rect.w / 2;
    const midY  = rect.y + rect.h * 0.30;
    const label = `⚡${zone.count}`;
    const tw    = ctx.measureText(label).width + 14;
    ctx.fillStyle = "rgba(52,211,153,0.88)";
    ctx.fillRect(midX - tw / 2, midY - 12, tw, 24);
    ctx.fillStyle = "#0d1117";
    ctx.fillText(label, midX, midY);
  }

  // Wide badges (red — aggressive miss indicator, bottom-third of zone)
  for (const zone of wideCounts) {
    if (zone.count === 0) continue;
    const rect  = zonePixelRect(zone.bounds, inner);
    const midX  = rect.x + rect.w / 2;
    const midY  = rect.y + rect.h * 0.72;
    const label = `✕${zone.count}`;
    const tw    = ctx.measureText(label).width + 14;
    ctx.fillStyle = "rgba(239,68,68,0.88)";
    ctx.fillRect(midX - tw / 2, midY - 12, tw, 24);
    ctx.fillStyle = "#ffffff";
    ctx.fillText(label, midX, midY);
  }
  ctx.restore();

  // ── Tactical Threat Overlays (wasted attack zones) ───────────────────────
  // primary=wides (3×), mitigating=scores in same zone (1×)
  // Zones where FOR keeps missing while scoring nothing are the highest threat.
  for (let i = 0; i < wideCounts.length; i++) {
    const wZone = wideCounts[i];
    const sZone = scoreCounts[i];
    const score = computeZoneThreatScore(wZone.count, 0, sZone.count);
    const level = getThreatLevel(score);
    if (level === "NONE") continue;
    const rect = zonePixelRect(wZone.bounds, inner);
    const cx   = rect.x + rect.w / 2;
    const cy   = rect.y + rect.h / 2;
    drawThreatRings(ctx, cx, cy, level);
    const lbl =
      level === "CRITICAL" ? "WIDES ALERT" :
      level === "HIGH"     ? "WASTAGE ZONE" :
                             "WATCH";
    drawThreatBadge(ctx, cx, cy - 50, lbl, level);
  }

  // ── Directional Pressure Sweeps ───────────────────────────────────────────
  // Wide zones: attacks entering and dying — COLLAPSE sweeps converging inward.
  // Score zones: successful attacking release — EXIT sweep outward.
  {
    // Hottest waste zone (for COLLAPSE sweeps)
    let bestWideIdx = -1, bestWideScore = 0;
    for (let i = 0; i < wideCounts.length; i++) {
      const s = computeZoneThreatScore(wideCounts[i].count, 0, scoreCounts[i].count);
      if (s > bestWideScore) { bestWideScore = s; bestWideIdx = i; }
    }
    // Hottest scoring zone (for EXIT sweep) — must differ from waste zone
    let bestScoreIdx = -1, bestScoreCount = 0;
    for (let i = 0; i < scoreCounts.length; i++) {
      if (i === bestWideIdx) continue;
      if (scoreCounts[i].count > bestScoreCount) { bestScoreCount = scoreCounts[i].count; bestScoreIdx = i; }
    }

    let sweepsDrawn = 0;

    if (bestWideIdx >= 0 && getThreatLevel(bestWideScore) !== "NONE") {
      const rect      = zonePixelRect(wideCounts[bestWideIdx].bounds, inner);
      const cx        = rect.x + rect.w / 2;
      const cy        = rect.y + rect.h / 2;
      const intensity = Math.min(bestWideScore / 8, 1.0);
      // Wasted attacks converging — enter from left (FOR attacks left→right in pixel space)
      drawDirectionalPressureSweep(ctx, cx - rect.w * 0.40, cy - rect.h * 0.22, cx, cy, intensity, "PRESSURE_COLLAPSE");
      sweepsDrawn++;
      if (getThreatLevel(bestWideScore) === "CRITICAL" && sweepsDrawn < 3) {
        drawDirectionalPressureSweep(ctx, cx + rect.w * 0.38, cy + rect.h * 0.22, cx, cy, intensity * 0.65, "PRESSURE_COLLAPSE");
        sweepsDrawn++;
      }
    }
    if (bestScoreIdx >= 0 && bestScoreCount >= 2 && sweepsDrawn < 3) {
      const rect      = zonePixelRect(scoreCounts[bestScoreIdx].bounds, inner);
      const cx        = rect.x + rect.w / 2;
      const cy        = rect.y + rect.h / 2;
      const intensity = Math.min(bestScoreCount / 5, 1.0);
      // Successful exit direction — FOR scoring corridor opening outward
      drawDirectionalPressureSweep(ctx, cx - rect.w * 0.20, cy + rect.h * 0.10, cx + rect.w * 0.40, cy - rect.h * 0.22, intensity, "PRESSURE_EXIT");
    }
  }

  // ── Right-side legend ─────────────────────────────────────────────────────
  const lx = CANVAS_W - 158;
  let ly = 90;
  ctx.save();
  ctx.textBaseline = "middle";
  ctx.textAlign    = "left";
  ctx.font         = "15px sans-serif";
  ctx.fillStyle = "#64748b";
  ctx.fillText("LEGEND", lx, ly); ly += 26;
  ctx.fillStyle = "rgba(52,211,153,0.88)";
  ctx.fillRect(lx, ly - 8, 16, 16);
  ctx.fillStyle = "#cbd5e1";
  ctx.fillText("Our scores", lx + 22, ly); ly += 26;
  ctx.fillStyle = "rgba(239,68,68,0.88)";
  ctx.fillRect(lx, ly - 8, 16, 16);
  ctx.fillStyle = "#cbd5e1";
  ctx.fillText("Our wides", lx + 22, ly); ly += 26;
  // Free markers — only shown when frees are logged; colours match HT_MARKER_COLORS
  if (freeEvts.length > 0) {
    ctx.fillStyle = "#818cf8";
    ctx.fillRect(lx, ly - 8, 16, 16);
    ctx.fillStyle = "#cbd5e1";
    ctx.fillText("Free won", lx + 22, ly); ly += 26;
    ctx.fillStyle = "#f472b6";
    ctx.fillRect(lx, ly - 8, 16, 16);
    ctx.fillStyle = "#cbd5e1";
    ctx.fillText("Free conceded", lx + 22, ly);
  }
  ctx.restore();

  // ── Bottom callout strip ──────────────────────────────────────────────────
  const totalShots    = forShotEvts.length;
  const totalScores   = forScoreEvts.length;
  const totalWides    = forWideEvts.length;
  const shotEff       = totalShots > 0 ? Math.round((totalScores / totalShots) * 100) : 0;
  const totalOppShots  = oppShotEvts.length;
  const totalOppScores = oppScoreEvts.length;
  const totalOppWides  = oppWideEvts.length;
  const oppShotEff     = totalOppShots > 0 ? Math.round((totalOppScores / totalOppShots) * 100) : 0;
  const scoreHot      = pdfZoneHotspots(forScoreEvts, homeAttackingDirection)[0];

  const facts: string[]  = [];
  const colors: string[] = [];
  if (totalShots > 0) {
    facts.push(`${truncTeam(homeTeam, 12)} shots: ${totalScores} scored · ${totalWides} wide (${shotEff}%)`);
    colors.push("#34d399");
  }
  if (totalOppShots > 0) {
    facts.push(`${truncTeam(awayTeam, 12)} shots: ${totalOppScores} scored · ${totalOppWides} wide (${oppShotEff}%)`);
    colors.push("#ef4444");
  }
  if (scoreHot && facts.length < 3) {
    facts.push(`${truncTeam(homeTeam, 12)} top zone: ${scoreHot.label} (${scoreHot.count})`);
    colors.push("#34d399");
  }
  if (facts.length === 0) facts.push("No shot data recorded.");

  drawHtCalloutStrip(ctx, facts, colors.length > 0 ? colors : ["#34d399", "#ef4444", "#34d399"]);

  drawEventCountFooter(ctx, forShotEvts.length + freeEvts.length);
  return canvas;
}

// ─── HT Page 2: Game Flow ─────────────────────────────────────────────────────

/**
 * Game Flow — segment-by-segment control dominance.
 *
 * Large horizontal flow bar divided into match segments (3 per first half, ~10 min each).
 * Each segment block is coloured:
 *   GREEN  — FOR team controlled (positive score + kickout differential)
 *   RED    — OPP team controlled
 *   AMBER  — contested (close differential)
 *
 * Under each block: segment time label + up to 3 short tactical bullet causes.
 * Answers: "When did we lose/gain control, and why?"
 *
 * Data: pre-filtered H1 events (scores, kickouts, turnovers per segment).
 */
function makeHtGameFlowPage(
  events: readonly PdfExportEvent[],
  _analysis: ChainAnalysis<PdfExportEvent>,
  homeTeam: string,
  awayTeam: string,
  pageNum: number,
  totalPages: number,
): HTMLCanvasElement {
  const canvas = document.createElement("canvas");
  canvas.width  = CANVAS_W;
  canvas.height = CANVAS_H;
  const ctx = canvas.getContext("2d");
  if (!ctx) return canvas;

  fillDarkBg(ctx);
  drawTopAccentBar(ctx);
  drawPageHeader(ctx, "Game Flow", `${homeTeam} v ${awayTeam}`, pageNum, totalPages);

  // ── Gather unique segments present in events ──────────────────────────────
  const segNums = Array.from(
    new Set(
      events
        .map((e) => e.segment)
        .filter((s): s is MatchEventSegment => s != null),
    ),
  ).sort((a, b) => a - b);

  // Fallback: no segment data
  if (segNums.length === 0) {
    ctx.fillStyle    = "#64748b";
    ctx.font         = "22px sans-serif";
    ctx.textBaseline = "middle";
    ctx.textAlign    = "center";
    ctx.fillText("No segment data available for this half.", CANVAS_W / 2, CANVAS_H / 2);
    drawEventCountFooter(ctx, _analysis.totalEventsAnalysed);
    return canvas;
  }

  // ── Segment time label helper (~10 min bands, H1 uses segments 1–3) ───────
  function segLabel(s: MatchEventSegment): string {
    const start = (s - 1) * 10;
    const end   = s * 10;
    return `${start}–${end}'`;
  }

  // ── Per-segment data computation ──────────────────────────────────────────
  type SegControl = "FOR" | "OPP" | "CONTESTED";
  type SegData = {
    seg: MatchEventSegment;
    label: string;
    forScore: number;
    oppScore: number;
    kickoutBalance: number;
    turnoverBalance: number;
    controlScore: number;
    status: SegControl;
    bullets: string[];
  };

  const segDataList: SegData[] = segNums.map((seg) => {
    const segEvts    = events.filter((e) => e.segment === seg);
    const forSEvts   = segEvts.filter((e) => e.teamSide === "FOR" && PDF_KIND_SETS.SCORES.has(e.kind));
    const oppSEvts   = segEvts.filter((e) => e.teamSide === "OPP" && PDF_KIND_SETS.SCORES.has(e.kind));
    const forScore   = scoreFromEvents(forSEvts).total;
    const oppScore   = scoreFromEvents(oppSEvts).total;
    const koWon      = segEvts.filter((e) => e.kind === "KICKOUT_WON").length;
    const koConceded = segEvts.filter((e) => e.kind === "KICKOUT_CONCEDED").length;
    const toWon      = segEvts.filter((e) => e.kind === "TURNOVER_WON").length;
    const toLost     = segEvts.filter((e) => e.kind === "TURNOVER_LOST").length;

    const kickoutBalance  = koWon - koConceded;
    const turnoverBalance = toWon - toLost;

    // Composite control score: scoring weighted 2×, kickout balance 1×, turnover 0.5×
    const controlScore =
      (forScore - oppScore) * 2 + kickoutBalance + Math.round(turnoverBalance * 0.5);

    const status: SegControl =
      controlScore >= 2 ? "FOR" : controlScore <= -2 ? "OPP" : "CONTESTED";

    // Tactical bullet causes (up to 3, highest impact first)
    const bullets: string[] = [];
    const scoreDiff = forScore - oppScore;
    if (scoreDiff > 0)           bullets.push(`• Scored ${forScore}${oppScore === 0 ? ", nil conceded" : ` — opp ${oppScore}`}`);
    else if (scoreDiff < 0)      bullets.push(`• Conceded ${oppScore}${forScore === 0 ? ", scored nil" : ` — scored ${forScore}`}`);
    if (kickoutBalance > 0)      bullets.push(`• Kickout dominance (+${kickoutBalance})`);
    else if (kickoutBalance < 0) bullets.push(`• Kickout losses (${kickoutBalance})`);
    if (turnoverBalance > 1)     bullets.push(`• Won possession (+${turnoverBalance} turnovers)`);
    else if (turnoverBalance < -1) bullets.push(`• Turnover vulnerability (${turnoverBalance})`);
    if (bullets.length === 0)    bullets.push("• Even — no clear advantage");

    return {
      seg, label: segLabel(seg),
      forScore, oppScore,
      kickoutBalance, turnoverBalance,
      controlScore, status,
      bullets: bullets.slice(0, 3),
    };
  });

  // ── Layout constants ──────────────────────────────────────────────────────
  const FLOW_X  = 80;
  const FLOW_Y  = 130;
  const FLOW_W  = CANVAS_W - 160;  // 1760
  const FLOW_H  = 230;
  const N       = segDataList.length;
  const SEG_GAP = 8;
  const segW    = Math.floor((FLOW_W - SEG_GAP * (N - 1)) / N);

  // Sub-title context line
  ctx.fillStyle    = "#64748b";
  ctx.font         = "18px sans-serif";
  ctx.textBaseline = "alphabetic";
  ctx.textAlign    = "left";
  ctx.fillText("SEGMENT CONTROL FLOW  ·  Who controlled each phase and why?", FLOW_X, FLOW_Y - 12);

  // ── Draw dominance flow bar ───────────────────────────────────────────────
  segDataList.forEach((sd, i) => {
    const bx = FLOW_X + i * (segW + SEG_GAP);
    const by = FLOW_Y;

    const barColor =
      sd.status === "FOR"  ? "#22c55e" :
      sd.status === "OPP"  ? "#ef4444" :
                             "#f59e0b";

    ctx.globalAlpha = 0.88;
    ctx.fillStyle   = barColor;
    ctx.fillRect(bx, by, segW, FLOW_H);
    ctx.globalAlpha = 1.0;

    // Subtle inner border
    ctx.strokeStyle = "rgba(255,255,255,0.18)";
    ctx.lineWidth   = 1;
    ctx.strokeRect(bx, by, segW, FLOW_H);

    // Status label (top of bar, subtle dark overlay)
    ctx.font         = "bold 18px sans-serif";
    ctx.fillStyle    = "rgba(0,0,0,0.50)";
    ctx.textBaseline = "top";
    ctx.textAlign    = "center";
    ctx.fillText(sd.status, bx + segW / 2, by + 10);

    // Score differential — large, centred
    const diff      = sd.forScore - sd.oppScore;
    const diffLabel = diff > 0 ? `+${diff}` : String(diff);
    ctx.font         = "bold 56px sans-serif";
    ctx.fillStyle    = "rgba(255,255,255,0.92)";
    ctx.textBaseline = "middle";
    ctx.fillText(diffLabel, bx + segW / 2, by + FLOW_H / 2 + 6);

    // Time label bottom of bar
    ctx.font      = "bold 17px sans-serif";
    ctx.fillStyle = "rgba(255,255,255,0.68)";
    ctx.fillText(sd.label, bx + segW / 2, by + FLOW_H - 14);
  });

  // ── Bullet analysis blocks below flow bar ─────────────────────────────────
  const BULLET_TOP = FLOW_Y + FLOW_H + 38;

  segDataList.forEach((sd, i) => {
    const bx = FLOW_X + i * (segW + SEG_GAP);

    // Segment chip header
    ctx.fillStyle    = "rgba(255,255,255,0.06)";
    ctx.fillRect(bx, BULLET_TOP - 6, segW, 36);
    ctx.fillStyle    = "#94a3b8";
    ctx.font         = "bold 18px sans-serif";
    ctx.textBaseline = "middle";
    ctx.textAlign    = "center";
    ctx.fillText(sd.label, bx + segW / 2, BULLET_TOP + 12);

    // Bullet items
    sd.bullets.forEach((bullet, bi) => {
      const by = BULLET_TOP + 50 + bi * 38;
      ctx.font         = "20px sans-serif";
      ctx.fillStyle    = "#e2e8f0";
      ctx.textBaseline = "middle";
      ctx.textAlign    = "left";
      const MAX_TW = segW - 20;
      let display  = bullet;
      if (ctx.measureText(display).width > MAX_TW) {
        while (display.length > 0 && ctx.measureText(display + "…").width > MAX_TW) {
          display = display.slice(0, -1);
        }
        display += "…";
      }
      ctx.fillText(display, bx + 10, by);
    });
  });

  // ── Colour legend ─────────────────────────────────────────────────────────
  const LEG_Y = BULLET_TOP + 50 + 3 * 38 + 30;
  ctx.save();
  const legendItems: [string, string][] = [
    ["#22c55e", "FOR control"],
    ["#ef4444", "OPP control"],
    ["#f59e0b", "Contested"],
  ];
  let lx = FLOW_X;
  ctx.textBaseline = "middle";
  ctx.textAlign    = "left";
  for (const [color, label] of legendItems) {
    ctx.globalAlpha = 0.88;
    ctx.fillStyle   = color;
    ctx.fillRect(lx, LEG_Y - 9, 18, 18);
    ctx.globalAlpha = 1.0;
    ctx.fillStyle = "#64748b";
    ctx.font      = "16px sans-serif";
    ctx.fillText(label, lx + 26, LEG_Y);
    lx += 140;
  }
  ctx.restore();

  // ── Bottom callout strip ──────────────────────────────────────────────────
  const forCtrl      = segDataList.filter((s) => s.status === "FOR").length;
  const oppCtrl      = segDataList.filter((s) => s.status === "OPP").length;
  const contestedCt  = segDataList.filter((s) => s.status === "CONTESTED").length;
  const facts: string[] = [];
  if (forCtrl > 0)     facts.push(`${truncTeam(homeTeam, 14)} controlled ${forCtrl} segment${forCtrl !== 1 ? "s" : ""}`);
  if (oppCtrl > 0)     facts.push(`${truncTeam(awayTeam, 14)} controlled ${oppCtrl} segment${oppCtrl !== 1 ? "s" : ""}`);
  if (contestedCt > 0) facts.push(`${contestedCt} contested segment${contestedCt !== 1 ? "s" : ""}`);
  if (facts.length === 0) facts.push("No segment data available.");

  drawHtCalloutStrip(ctx, facts, ["#22c55e", "#ef4444", "#f59e0b"]);
  drawEventCountFooter(ctx, _analysis.totalEventsAnalysed);
  return canvas;
}

// ─── HT Page 5: Game Flow Factors ─────────────────────────────────────────────

/**
 * Game Flow Factors — two-column "Working For Us / Working Against Us" debrief.
 *
 * Left column (green header): up to 3 positive tactical facts.
 * Right column (red header): up to 3 negative tactical facts.
 *
 * Card layout (per card):
 *   6 px left accent bar (green or red)
 *   Bold 22 px headline — the fact
 *   16 px evidence subline — supporting data
 *
 * Fact priority order:
 *   FOR: kickout control → shot efficiency → turnovers→scores → score lead → scoring run
 *   AGAINST: trailing → kickout deficit → turnovers allowed → wides → OPP scoring run
 *
 * No AI language. No prescriptions. Facts only.
 */
function makeHtGameFlowFactorsPage(
  events: readonly PdfExportEvent[],
  report: MatchReport<PdfExportEvent>,
  homeTeam: string,
  awayTeam: string,
  pageNum: number,
  totalPages: number,
): HTMLCanvasElement {
  const analysis = report.chain;
  const canvas = document.createElement("canvas");
  canvas.width  = CANVAS_W;
  canvas.height = CANVAS_H;
  const ctx = canvas.getContext("2d");
  if (!ctx) return canvas;

  fillDarkBg(ctx);
  drawTopAccentBar(ctx);
  drawPageHeader(ctx, "Game Flow Factors", `${homeTeam} v ${awayTeam}`, pageNum, totalPages);

  // ── Derive raw data ────────────────────────────────────────────────────────
  const forShotEvts  = events.filter((e) => e.teamSide === "FOR" && PDF_KIND_SETS.SHOTS.has(e.kind));
  const forScoreEvts = events.filter((e) => e.teamSide === "FOR" && PDF_KIND_SETS.SCORES.has(e.kind));
  const forWideEvts  = events.filter((e) => e.teamSide === "FOR" && (e.kind === "WIDE" || isFreeMiss(e)));
  const oppScoreEvts = events.filter((e) => e.teamSide === "OPP" && PDF_KIND_SETS.SCORES.has(e.kind));

  const forScoreTotal = scoreFromEvents(forScoreEvts).total;
  const oppScoreTotal = scoreFromEvents(oppScoreEvts).total;
  const scoreDiff     = forScoreTotal - oppScoreTotal;
  const shotTotal     = forShotEvts.length;
  const shotEff       = shotTotal > 0 ? Math.round((forScoreEvts.length / shotTotal) * 100) : 0;
  const wideCount     = forWideEvts.length;

  const ko   = analysis.kickouts;
  const tos  = analysis.turnovers;
  const runs = analysis.scoringRuns;

  // ── Build FOR factors (what is working for us) ─────────────────────────────
  type FactCard = { headline: string; evidence: string };

  const forFacts: FactCard[] = [];
  if (ko.won > ko.lost)
    forFacts.push({
      headline: `Kickout control: ${ko.won} of ${ko.total} won`,
      evidence: `${ko.won}W / ${ko.lost}L — dominant on restarts`,
    });
  if (shotEff >= 50 && shotTotal >= 3)
    forFacts.push({
      headline: `Shot efficiency: ${forScoreEvts.length} / ${shotTotal} (${shotEff}%)`,
      evidence: `${shotTotal - forScoreEvts.length} miss${(shotTotal - forScoreEvts.length) !== 1 ? "es" : ""} in the half`,
    });
  if (tos.wonToScore > 0)
    forFacts.push({
      headline: `${tos.wonToScore} turnover→score conversion${tos.wonToScore !== 1 ? "s" : ""}`,
      evidence: `from ${tos.won} possession${tos.won !== 1 ? "s" : ""} won`,
    });
  if (scoreDiff > 0)
    forFacts.push({
      headline: `Leading by ${scoreDiff} point${scoreDiff !== 1 ? "s" : ""}`,
      evidence: `${fmtScore(scoreFromEvents(forScoreEvts))} vs ${fmtScore(scoreFromEvents(oppScoreEvts))}`,
    });
  if ((runs.maxConsecutiveFor ?? 0) >= 3)
    forFacts.push({
      headline: `${runs.maxConsecutiveFor}-score run (best FOR run)`,
      evidence: "best scoring sequence this half",
    });

  // ── Build AGAINST factors (what is working against us) ────────────────────
  const againstFacts: FactCard[] = [];
  if (scoreDiff < 0)
    againstFacts.push({
      headline: `Trailing by ${Math.abs(scoreDiff)} point${Math.abs(scoreDiff) !== 1 ? "s" : ""}`,
      evidence: `${fmtScore(scoreFromEvents(forScoreEvts))} vs ${fmtScore(scoreFromEvents(oppScoreEvts))}`,
    });
  if (ko.lost > ko.won)
    againstFacts.push({
      headline: `Kickout deficit: ${ko.lost} of ${ko.total} lost`,
      evidence: `${ko.won}W / ${ko.lost}L — restarts conceded`,
    });
  if (tos.lostAllowedScore > 0)
    againstFacts.push({
      headline: `${tos.lostAllowedScore} turnover→score against`,
      evidence: `from ${tos.lost} possession${tos.lost !== 1 ? "s" : ""} lost`,
    });
  if (wideCount >= 2)
    againstFacts.push({
      headline: `${wideCount} wide${wideCount !== 1 ? "s" : ""} / miss${wideCount !== 1 ? "es" : ""} in the half`,
      evidence: `${wideCount} scoring chance${wideCount !== 1 ? "s" : ""} wasted`,
    });
  if ((runs.maxConsecutiveOpp ?? 0) >= 3)
    againstFacts.push({
      headline: `OPP ${runs.maxConsecutiveOpp}-score run this half`,
      evidence: "opposition best scoring sequence",
    });

  // ── Layout ─────────────────────────────────────────────────────────────────
  const COL_W    = (CANVAS_W - 144) / 2;  // ~888 px each
  const COL_L_X  = 48;
  const COL_R_X  = COL_L_X + COL_W + 48;
  const HDR_Y    = 100;
  const CARD_TOP = 160;
  const CARD_H   = 185;
  const CARD_GAP = 18;
  const ACCENT_W = 6;

  // ── Column headers ─────────────────────────────────────────────────────────
  // "Working For Us" — green
  ctx.fillStyle    = "rgba(34,197,94,0.12)";
  ctx.fillRect(COL_L_X, HDR_Y - 10, COL_W, 52);
  ctx.fillStyle    = "#22c55e";
  ctx.fillRect(COL_L_X, HDR_Y - 10, ACCENT_W, 52);
  ctx.font         = "bold 27px sans-serif";
  ctx.fillStyle    = "#22c55e";
  ctx.textBaseline = "middle";
  ctx.textAlign    = "left";
  ctx.fillText("Working For Us ▲", COL_L_X + 18, HDR_Y + 16);

  // Separator line
  ctx.strokeStyle = "#1e293b";
  ctx.lineWidth   = 2;
  ctx.beginPath();
  ctx.moveTo(COL_L_X + COL_W + 24, HDR_Y - 10);
  ctx.lineTo(COL_L_X + COL_W + 24, CARD_TOP + 3 * (CARD_H + CARD_GAP) + 10);
  ctx.stroke();

  // "Working Against Us" — red
  ctx.fillStyle    = "rgba(239,68,68,0.12)";
  ctx.fillRect(COL_R_X, HDR_Y - 10, COL_W, 52);
  ctx.fillStyle    = "#ef4444";
  ctx.fillRect(COL_R_X, HDR_Y - 10, ACCENT_W, 52);
  ctx.font         = "bold 27px sans-serif";
  ctx.fillStyle    = "#ef4444";
  ctx.textBaseline = "middle";
  ctx.textAlign    = "left";
  ctx.fillText("Working Against Us ▼", COL_R_X + 18, HDR_Y + 16);

  // ── Render fact cards helper ───────────────────────────────────────────────
  // ctx passed explicitly so the build-time type-checker sees it as non-null.
  function renderFactCards(
    c: CanvasRenderingContext2D,
    facts: FactCard[],
    colX: number,
    accentColor: string,
  ): void {
    const toRender = facts.slice(0, 3);
    if (toRender.length === 0) {
      c.fillStyle    = "#64748b";
      c.font         = "18px sans-serif";
      c.textBaseline = "middle";
      c.textAlign    = "left";
      c.fillText("No significant patterns recorded.", colX + 18, CARD_TOP + CARD_H / 2);
      return;
    }
    toRender.forEach((fact, i) => {
      const cardY = CARD_TOP + i * (CARD_H + CARD_GAP);

      // Card background
      c.fillStyle = "rgba(255,255,255,0.04)";
      c.fillRect(colX + ACCENT_W, cardY, COL_W - ACCENT_W, CARD_H);

      // Accent bar
      c.fillStyle = accentColor;
      c.fillRect(colX, cardY, ACCENT_W, CARD_H);

      // Headline — 22px bold, word-wrap to 2 lines
      const HEADLINE_X  = colX + ACCENT_W + 18;
      const HEADLINE_Y  = cardY + 60;
      const MAX_TW      = COL_W - ACCENT_W - 36;
      c.font          = "bold 22px sans-serif";
      c.fillStyle     = "#f1f5f9";
      c.textBaseline  = "alphabetic";
      c.textAlign     = "left";
      const hl          = fact.headline;
      if (c.measureText(hl).width <= MAX_TW) {
        c.fillText(hl, HEADLINE_X, HEADLINE_Y);
      } else {
        const words = hl.split(" ");
        let line1 = "";
        let line2 = hl;
        for (let w = 1; w <= words.length; w++) {
          const candidate = words.slice(0, w).join(" ");
          if (c.measureText(candidate).width > MAX_TW * 0.55) {
            line1 = words.slice(0, w - 1).join(" ");
            line2 = words.slice(w - 1).join(" ");
            break;
          }
          if (w === words.length) { line1 = candidate; line2 = ""; }
        }
        c.fillText(line1 || hl, HEADLINE_X, HEADLINE_Y - 13);
        if (line2) c.fillText(line2, HEADLINE_X, HEADLINE_Y + 13);
      }

      // Evidence subline — 16px, dimmed
      c.font         = "16px sans-serif";
      c.fillStyle    = "#64748b";
      c.textBaseline = "alphabetic";
      c.fillText(fact.evidence, HEADLINE_X, cardY + CARD_H - 22);
    });
  }

  renderFactCards(ctx, forFacts,     COL_L_X, "#22c55e");
  renderFactCards(ctx, againstFacts, COL_R_X, "#ef4444");

  // ── Bottom callout strip ───────────────────────────────────────────────────
  const facts: string[] = [];
  if (forFacts.length > 0)     facts.push(`${truncTeam(homeTeam, 14)}: ${forFacts.length} positive factor${forFacts.length !== 1 ? "s" : ""} identified`);
  if (againstFacts.length > 0) facts.push(`${truncTeam(homeTeam, 14)}: ${againstFacts.length} challenge${againstFacts.length !== 1 ? "s" : ""} flagged`);
  if (facts.length === 0)      facts.push("Not enough data to identify clear patterns.");

  // ── Possession Chain V1: kickout win-to-score efficiency (threshold ≥ 3) ──
  if (ko.total >= 3 && viewRestartWinsToScore(report).num > 0 && facts.length < 3) {
    const restartToScore = viewRestartWinsToScore(report);
    facts.push(`${truncTeam(homeTeam, 14)} kickout→score: ${restartToScore.num} of ${ko.won} won converted (${restartToScore.pct}%)`);
  }

  drawHtCalloutStrip(ctx, facts, ["#22c55e", "#ef4444", "#94a3b8"]);
  drawEventCountFooter(ctx, analysis.totalEventsAnalysed);
  return canvas;
}

// ─── FT Page 9: Attack Corridors ─────────────────────────────────────────────

/**
 * Attack Corridors — where FOR attacks form and where they die, by lateral channel.
 *
 * The pitch is divided into three lateral channels (LEFT / CENTRE / RIGHT)
 * via ny < 0.33 / 0.33–0.67 / > 0.67. Subtle dashed lines mark the channel
 * boundaries on the pitch.
 *
 * Zone fills:
 *   GREEN — zones where FOR scored (score corridor, scaled by count)
 *   RED   — zones where FOR had wides, missed frees, or lost possession
 * Fills are layered: red first, green on top so success overrides waste.
 *
 * Show layer: territorial zone fills across the three channels.
 * Tell layer: callout strip — which channel is the scoring corridor and
 *             which channel is the main wastage zone.
 *
 * Data: FOR SHOTS events (full match, all periods).
 */
export function makeFtAttackCorridorsPage(
  events: readonly PdfExportEvent[],
  sport: PitchSport,
  homeTeam: string,
  awayTeam: string,
  pageNum: number,
  totalPages: number,
  homeAttackingDirection: AttackingDirection = "RIGHT",
): HTMLCanvasElement {
  const canvas = document.createElement("canvas");
  canvas.width  = CANVAS_W;
  canvas.height = CANVAS_H;
  const ctx = canvas.getContext("2d");
  if (!ctx) return canvas;

  fillDarkBg(ctx);
  drawTopAccentBar(ctx);
  drawPageHeader(ctx, "Attack Corridors", `${homeTeam} v ${awayTeam}`, pageNum, totalPages);

  // ── Event subsets ─────────────────────────────────────────────────────────
  const forScoreEvts = events.filter(
    (e) => e.teamSide === "FOR" && PDF_KIND_SETS.SCORES.has(e.kind),
  );

  const forWideEvts = events.filter(
    (e) => e.teamSide === "FOR" && (e.kind === "WIDE" || isFreeMiss(e)),
  );
  const forLossEvts = events.filter(
    (e) => e.teamSide === "FOR" && e.kind === "TURNOVER_LOST",
  );
  const forFailEvts = [...forWideEvts, ...forLossEvts];
  const forShotEvts = events.filter(
    (e) => e.teamSide === "FOR" && PDF_KIND_SETS.SHOTS.has(e.kind),
  );

  // ── Pitch + zone colour overlays ──────────────────────────────────────────
  const inner = renderPitch(ctx, sport, HT_PITCH_AREA);

  const scoreCounts = pdfZoneCounts(forScoreEvts, homeAttackingDirection);
  const failCounts  = pdfZoneCounts(forFailEvts, homeAttackingDirection);
  const maxScore    = scoreCounts.reduce((m, z) => Math.max(m, z.count), 0);
  const maxFail     = failCounts.reduce((m, z) => Math.max(m, z.count), 0);

  // Red failure zone fills (drawn first, behind score fills)
  for (const zone of failCounts) {
    if (zone.count === 0) continue;
    const alpha = 0.16 + (maxFail > 0 ? (zone.count / maxFail) * 0.34 : 0);
    const rect  = zonePixelRect(zone.bounds, inner);
    ctx.fillStyle = `rgba(239,68,68,${alpha.toFixed(2)})`;
    ctx.fillRect(rect.x, rect.y, rect.w, rect.h);
  }

  // Green score zone fills (on top — success overrides waste visually)
  for (const zone of scoreCounts) {
    if (zone.count === 0) continue;
    const alpha = 0.20 + (maxScore > 0 ? (zone.count / maxScore) * 0.42 : 0);
    const rect  = zonePixelRect(zone.bounds, inner);
    ctx.fillStyle = `rgba(52,211,153,${alpha.toFixed(2)})`;
    ctx.fillRect(rect.x, rect.y, rect.w, rect.h);
  }

  // ── Channel lane dividers (horizontal dashed lines at ny = 0.33 and 0.67) ─
  const yAt33 = inner.y + inner.h * 0.33;
  const yAt67 = inner.y + inner.h * 0.67;
  ctx.save();
  ctx.setLineDash([8, 8]);
  ctx.strokeStyle = "rgba(255,255,255,0.22)";
  ctx.lineWidth   = 1.5;
  ctx.beginPath(); ctx.moveTo(inner.x, yAt33); ctx.lineTo(inner.x + inner.w, yAt33); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(inner.x, yAt67); ctx.lineTo(inner.x + inner.w, yAt67); ctx.stroke();
  ctx.setLineDash([]);
  ctx.restore();

  // Channel labels (left of pitch)
  const LBL_X = HT_PITCH_AREA.x - 6;
  const channelMids = [
    { name: "LEFT",   yMid: inner.y + inner.h * 0.165 },
    { name: "CENTRE", yMid: inner.y + inner.h * 0.500 },
    { name: "RIGHT",  yMid: inner.y + inner.h * 0.835 },
  ];
  ctx.save();
  ctx.font         = "bold 14px sans-serif";
  ctx.fillStyle    = "#64748b";
  ctx.textBaseline = "middle";
  ctx.textAlign    = "right";
  for (const ch of channelMids) ctx.fillText(ch.name, LBL_X, ch.yMid);
  ctx.restore();

  // ── Event markers ─────────────────────────────────────────────────────────
  renderHtMarkers(ctx, forShotEvts, inner);

  // ── Zone score / fail count badges ────────────────────────────────────────
  ctx.save();
  ctx.textBaseline = "middle";
  ctx.textAlign    = "center";
  ctx.font         = "bold 15px sans-serif";

  for (const zone of scoreCounts) {
    if (zone.count === 0) continue;
    const rect  = zonePixelRect(zone.bounds, inner);
    const midX  = rect.x + rect.w / 2;
    const midY  = rect.y + rect.h * 0.30;
    const label = `⚡${zone.count}`;
    const tw    = ctx.measureText(label).width + 14;
    ctx.fillStyle = "rgba(52,211,153,0.88)";
    ctx.fillRect(midX - tw / 2, midY - 12, tw, 24);
    ctx.fillStyle = "#0d1117";
    ctx.fillText(label, midX, midY);
  }

  for (const zone of failCounts) {
    if (zone.count === 0) continue;
    const rect  = zonePixelRect(zone.bounds, inner);
    const midX  = rect.x + rect.w / 2;
    const midY  = rect.y + rect.h * 0.72;
    const label = `✕${zone.count}`;
    const tw    = ctx.measureText(label).width + 14;
    ctx.fillStyle = "rgba(239,68,68,0.88)";
    ctx.fillRect(midX - tw / 2, midY - 12, tw, 24);
    ctx.fillStyle = "#ffffff";
    ctx.fillText(label, midX, midY);
  }
  ctx.restore();

  // ── Tactical Threat Overlays (attack failure zones) ──────────────────────
  // primary=failures/wides/losses (3×), mitigating=scores in same zone (1×)
  // Zones where attacks consistently die but never convert = highest threat.
  for (let i = 0; i < failCounts.length; i++) {
    const fZone = failCounts[i];
    const sZone = scoreCounts[i];
    const score = computeZoneThreatScore(fZone.count, 0, sZone.count);
    const level = getThreatLevel(score);
    if (level === "NONE") continue;
    const rect = zonePixelRect(fZone.bounds, inner);
    const cx   = rect.x + rect.w / 2;
    const cy   = rect.y + rect.h / 2;
    drawThreatRings(ctx, cx, cy, level);
    const lbl =
      level === "CRITICAL" ? "ATTACK STALLING" :
      level === "HIGH"     ? "FAILURE ZONE" :
                             "WATCH";
    drawThreatBadge(ctx, cx, cy - 50, lbl, level);
  }

  // ── Directional Pressure Sweeps ───────────────────────────────────────────
  // Failure zones: attacks entering and collapsing — COLLAPSE sweep.
  // Scoring zones: successful corridor opening — EXIT sweep.
  {
    // Hottest failure zone
    let bestFailIdx = -1, bestFailScore = 0;
    for (let i = 0; i < failCounts.length; i++) {
      const s = computeZoneThreatScore(failCounts[i].count, 0, scoreCounts[i].count);
      if (s > bestFailScore) { bestFailScore = s; bestFailIdx = i; }
    }
    // Hottest scoring zone (distinct from failure zone)
    let bestScoIdx = -1, bestScoCount = 0;
    for (let i = 0; i < scoreCounts.length; i++) {
      if (i === bestFailIdx) continue;
      if (scoreCounts[i].count > bestScoCount) { bestScoCount = scoreCounts[i].count; bestScoIdx = i; }
    }

    let sweepsDrawn = 0;

    if (bestFailIdx >= 0 && getThreatLevel(bestFailScore) !== "NONE") {
      const rect      = zonePixelRect(failCounts[bestFailIdx].bounds, inner);
      const cx        = rect.x + rect.w / 2;
      const cy        = rect.y + rect.h / 2;
      const intensity = Math.min(bestFailScore / 8, 1.0);
      // FOR attack entering from left (defensive side), dying in zone
      drawDirectionalPressureSweep(ctx, cx - rect.w * 0.40, cy - rect.h * 0.22, cx, cy, intensity, "PRESSURE_COLLAPSE");
      sweepsDrawn++;
      if (getThreatLevel(bestFailScore) === "CRITICAL" && sweepsDrawn < 3) {
        drawDirectionalPressureSweep(ctx, cx + rect.w * 0.38, cy + rect.h * 0.22, cx, cy, intensity * 0.65, "PRESSURE_COLLAPSE");
        sweepsDrawn++;
      }
    }
    if (bestScoIdx >= 0 && bestScoCount >= 2 && sweepsDrawn < 3) {
      const rect      = zonePixelRect(scoreCounts[bestScoIdx].bounds, inner);
      const cx        = rect.x + rect.w / 2;
      const cy        = rect.y + rect.h / 2;
      const intensity = Math.min(bestScoCount / 5, 1.0);
      // Successful corridor: FOR scoring release direction
      drawDirectionalPressureSweep(ctx, cx - rect.w * 0.20, cy + rect.h * 0.10, cx + rect.w * 0.40, cy - rect.h * 0.22, intensity, "PRESSURE_EXIT");
    }
  }

  // ── Right-side legend ─────────────────────────────────────────────────────
  const lx = CANVAS_W - 158;
  let ly = 90;
  ctx.save();
  ctx.textBaseline = "middle";
  ctx.textAlign    = "left";
  ctx.font         = "15px sans-serif";
  ctx.fillStyle = "#64748b";
  ctx.fillText("LEGEND", lx, ly); ly += 26;
  ctx.fillStyle = "rgba(52,211,153,0.88)";
  ctx.fillRect(lx, ly - 8, 16, 16);
  ctx.fillStyle = "#cbd5e1";
  ctx.fillText("Scores", lx + 22, ly); ly += 26;
  ctx.fillStyle = "rgba(239,68,68,0.88)";
  ctx.fillRect(lx, ly - 8, 16, 16);
  ctx.fillStyle = "#cbd5e1";
  ctx.fillText("Wides / Losses", lx + 22, ly); ly += 36;
  ctx.fillStyle = "#64748b";
  ctx.fillText("CHANNELS", lx, ly); ly += 20;
  ctx.save();
  ctx.setLineDash([6, 6]);
  ctx.strokeStyle = "rgba(255,255,255,0.22)";
  ctx.lineWidth = 1.5;
  ctx.beginPath(); ctx.moveTo(lx, ly); ctx.lineTo(lx + 130, ly); ctx.stroke();
  ctx.setLineDash([]);
  ctx.restore();
  ctx.fillStyle = "#64748b";
  ctx.font = "14px sans-serif";
  ctx.fillText("Left / Centre / Right", lx, ly + 14);
  ctx.restore();

  // ── Channel corridor analysis ─────────────────────────────────────────────
  type ChannelKey = "LEFT" | "CENTRE" | "RIGHT";
  function channelOf(e: PdfExportEvent): ChannelKey {
    return e.ny < 0.33 ? "LEFT" : e.ny < 0.67 ? "CENTRE" : "RIGHT";
  }
  const chScores: Record<ChannelKey, number> = { LEFT: 0, CENTRE: 0, RIGHT: 0 };
  const chFails:  Record<ChannelKey, number> = { LEFT: 0, CENTRE: 0, RIGHT: 0 };
  for (const e of forScoreEvts) chScores[channelOf(e)]++;
  for (const e of forFailEvts)  chFails[channelOf(e)]++;

  const allCh: ChannelKey[] = ["LEFT", "CENTRE", "RIGHT"];
  const bestScoreCh   = allCh.reduce((a, b) => chScores[a] >= chScores[b] ? a : b);
  const mostWastedCh  = allCh.reduce((a, b) => chFails[a]  >= chFails[b]  ? a : b);
  const totalShots    = forShotEvts.length;
  const totalScores   = forScoreEvts.length;
  const shotEff       = totalShots > 0 ? Math.round((totalScores / totalShots) * 100) : 0;

  const facts: string[] = [];
  if (chScores[bestScoreCh] > 0)
    facts.push(`${truncTeam(homeTeam, 14)} scoring: ${bestScoreCh.toLowerCase()} channel (${chScores[bestScoreCh]} score${chScores[bestScoreCh] !== 1 ? "s" : ""})`);
  if (chFails[mostWastedCh] > 0 && mostWastedCh !== bestScoreCh)
    facts.push(`${truncTeam(homeTeam, 14)} wastage: ${mostWastedCh.toLowerCase()} channel (${chFails[mostWastedCh]} miss${chFails[mostWastedCh] !== 1 ? "es" : ""})`);
  if (totalShots > 0)
    facts.push(`${totalScores} / ${totalShots} shots converted (${shotEff}%)`);
  if (facts.length === 0) facts.push("No FOR attack data recorded.");

  drawHtCalloutStrip(ctx, facts, ["#34d399", "#ef4444", "#94a3b8"]);
  drawEventCountFooter(ctx, forShotEvts.length);
  return canvas;
}

// ─── FT Page 10: Restart Escape Routes ───────────────────────────────────────

/**
 * Restart Escape Routes — kickout destination zones coloured by outcome.
 *
 * Each of the 9 pitch zones shows the FOR win/loss ratio for kickouts
 * landing in that zone, derived from analysis.kickouts.outcomes[].
 *
 * Zone fill colour:
 *   TEAL  — FOR won majority of kickouts in this zone (reliable escape route)
 *   RED   — OPP won majority (territorial trap)
 *   AMBER — Contested (within 1)
 * Fill intensity scales with kickout volume in the zone.
 *
 * Right-side panel: "Best escape route" and "Main trap zone" with W/L breakdown.
 * Bottom strip: overall kickout rate + conversion highlights.
 *
 * Data: analysis.kickouts.outcomes[] (kickoutEvent.nx/ny for zone placement).
 */
export function makeFtRestartEscapeRoutesPage(
  events: readonly PdfExportEvent[],
  sport: PitchSport,
  report: MatchReport<PdfExportEvent>,
  homeTeam: string,
  awayTeam: string,
  pageNum: number,
  totalPages: number,
  homeAttackingDirection: AttackingDirection = "RIGHT",
): HTMLCanvasElement {
  const analysis = report.chain;
  const canvas = document.createElement("canvas");
  canvas.width  = CANVAS_W;
  canvas.height = CANVAS_H;
  const ctx = canvas.getContext("2d");
  if (!ctx) return canvas;

  fillDarkBg(ctx);
  drawTopAccentBar(ctx);
  drawPageHeader(ctx, "Restart Escape Routes", `${homeTeam} v ${awayTeam}`, pageNum, totalPages);

  // ── Pitch ─────────────────────────────────────────────────────────────────
  const inner = renderPitch(ctx, sport, HT_PITCH_AREA);

  // ── Zone grid from kickout outcomes ──────────────────────────────────────
  // 3×3 grid: col = nx depth (DEFENSIVE/MIDDLE/ATTACKING), row = ny lateral (LEFT/CENTRE/RIGHT)
  type ZoneStats = { forWon: number; oppWon: number; forToScore: number; total: number };
  const COL_BOUNDS = [
    { xMin: 0,     xMax: 33.33 },
    { xMin: 33.33, xMax: 66.67 },
    { xMin: 66.67, xMax: 100   },
  ];
  const ROW_BOUNDS = [
    { yMin: 0,     yMax: 33.33 },
    { yMin: 33.33, yMax: 66.67 },
    { yMin: 66.67, yMax: 100   },
  ];
  const COL_NAMES = ["Defensive", "Middle", "Attacking"];
  const ROW_NAMES = ["Left", "Centre", "Right"];

  const grid: ZoneStats[][] = Array.from({ length: 3 }, () =>
    Array.from({ length: 3 }, () => ({ forWon: 0, oppWon: 0, forToScore: 0, total: 0 })),
  );

  for (const outcome of analysis.kickouts.outcomes) {
    const { nx, ny } = toTeamRelativeZoneEvent(outcome.kickoutEvent, homeAttackingDirection);
    const col = nx < 0.333 ? 0 : nx < 0.667 ? 1 : 2;
    const row = ny < 0.333 ? 0 : ny < 0.667 ? 1 : 2;
    const cell = grid[col][row];
    cell.total++;
    if (outcome.winningSide === "FOR") {
      cell.forWon++;
      if (outcome.nextScore !== null) cell.forToScore++;
    } else {
      cell.oppWon++;
    }
  }

  // ── Zone fills ────────────────────────────────────────────────────────────
  const maxTotal = grid.flat().reduce((m, z) => Math.max(m, z.total), 0);
  for (let col = 0; col < 3; col++) {
    for (let row = 0; row < 3; row++) {
      const cell = grid[col][row];
      if (cell.total === 0) continue;
      const bounds = {
        xMin: COL_BOUNDS[col].xMin, xMax: COL_BOUNDS[col].xMax,
        yMin: ROW_BOUNDS[row].yMin, yMax: ROW_BOUNDS[row].yMax,
      };
      const rect      = zonePixelRect(bounds, inner);
      const volFactor = maxTotal > 0 ? cell.total / maxTotal : 0;
      let fillStyle: string;
      if (cell.forWon > cell.oppWon && cell.forWon >= 2) {
        // Teal — FOR escape route
        const alpha = 0.18 + volFactor * 0.40;
        fillStyle = `rgba(20,184,166,${alpha.toFixed(2)})`;
      } else if (cell.oppWon > cell.forWon) {
        // Red — OPP trap zone
        const alpha = 0.18 + volFactor * 0.40;
        fillStyle = `rgba(239,68,68,${alpha.toFixed(2)})`;
      } else {
        // Amber — contested
        fillStyle = `rgba(245,158,11,0.22)`;
      }
      ctx.fillStyle = fillStyle;
      ctx.fillRect(rect.x, rect.y, rect.w, rect.h);
    }
  }

  // ── Kickout event markers (spatial precision overlay) ─────────────────────
  const kickoutEvts = events.filter(
    (e) => e.kind === "KICKOUT_WON" || e.kind === "KICKOUT_CONCEDED",
  );
  renderHtMarkers(ctx, kickoutEvts, inner);

  // ── Zone W/L badges ───────────────────────────────────────────────────────
  ctx.save();
  ctx.textBaseline = "middle";
  ctx.textAlign    = "center";
  ctx.font         = "bold 14px sans-serif";
  for (let col = 0; col < 3; col++) {
    for (let row = 0; row < 3; row++) {
      const cell = grid[col][row];
      if (cell.total === 0) continue;
      const bounds = {
        xMin: COL_BOUNDS[col].xMin, xMax: COL_BOUNDS[col].xMax,
        yMin: ROW_BOUNDS[row].yMin, yMax: ROW_BOUNDS[row].yMax,
      };
      const rect    = zonePixelRect(bounds, inner);
      const midX    = rect.x + rect.w / 2;
      const midY    = rect.y + rect.h / 2;
      const label   = `${cell.forWon}W/${cell.oppWon}L`;
      const tw      = ctx.measureText(label).width + 14;
      const isEsc   = cell.forWon > cell.oppWon && cell.forWon >= 2;
      ctx.fillStyle = isEsc ? "rgba(20,184,166,0.88)" : "rgba(239,68,68,0.88)";
      ctx.fillRect(midX - tw / 2, midY - 12, tw, 24);
      ctx.fillStyle = "#ffffff";
      ctx.fillText(label, midX, midY);
    }
  }
  ctx.restore();

  // ── Tactical Threat Overlays + Pattern Arrows ─────────────────────────────
  // Threat rings/badges on OPP-dominant zones.
  // primary=OPP kickout wins (3×), mitigating=FOR kickout wins (1×)
  for (let col = 0; col < 3; col++) {
    for (let row = 0; row < 3; row++) {
      const cell  = grid[col][row];
      const score = computeZoneThreatScore(cell.oppWon, 0, cell.forWon);
      const level = getThreatLevel(score);
      if (level === "NONE") continue;
      const bounds = {
        xMin: COL_BOUNDS[col].xMin, xMax: COL_BOUNDS[col].xMax,
        yMin: ROW_BOUNDS[row].yMin, yMax: ROW_BOUNDS[row].yMax,
      };
      const rect = zonePixelRect(bounds, inner);
      const cx   = rect.x + rect.w / 2;
      const cy   = rect.y + rect.h / 2;
      drawThreatRings(ctx, cx, cy, level);
      const lbl =
        level === "CRITICAL" ? "KICKOUT TRAP" :
        level === "HIGH"     ? "DANGER RESTART" :
                               "WATCH";
      drawThreatBadge(ctx, cx, cy - 50, lbl, level);
    }
  }

  // ── Directional Pressure Sweeps ───────────────────────────────────────────
  // Drawn BEFORE pattern arrows so arrows render on top (higher precision).
  // Sweeps: "OPP repeatedly dominating HERE" — territorial pressure current.
  // Max 1–2 sweeps (page already has TRAP arrows; keep total density low).
  {
    let bestCol = -1, bestRow = -1, bestScore = 0;
    for (let col = 0; col < 3; col++) {
      for (let row = 0; row < 3; row++) {
        const s = computeZoneThreatScore(grid[col][row].oppWon, 0, grid[col][row].forWon);
        if (s > bestScore) { bestScore = s; bestCol = col; bestRow = row; }
      }
    }
    if (bestCol >= 0 && getThreatLevel(bestScore) !== "NONE") {
      const rect = zonePixelRect({
        xMin: COL_BOUNDS[bestCol].xMin, xMax: COL_BOUNDS[bestCol].xMax,
        yMin: ROW_BOUNDS[bestRow].yMin, yMax: ROW_BOUNDS[bestRow].yMax,
      }, inner);
      const cx        = rect.x + rect.w / 2;
      const cy        = rect.y + rect.h / 2;
      const intensity = Math.min(bestScore / 10, 1.0);
      // OPP flooding this kickout landing zone from midfield direction
      drawDirectionalPressureSweep(ctx, cx + rect.w * 0.40, cy - rect.h * 0.24, cx - rect.w * 0.08, cy, intensity, "PRESSURE_INWARD");
      if (getThreatLevel(bestScore) === "CRITICAL") {
        // Critical trap: converging second sweep from lateral edge
        drawDirectionalPressureSweep(ctx, cx - rect.w * 0.36, cy + rect.h * 0.24, cx, cy, intensity * 0.60, "PRESSURE_COLLAPSE");
      }
    }
  }

  // Pattern arrows: TRAP (OPP wins kickout → OPP scores next).
  // Source = kickout landing zone; destination = OPP's next score zone.
  // Uses explicit KickoutOutcome chain data — no spatial inference.
  // Threshold: ≥2 occurrences per zone pair; max 3 arrows.
  {
    const trapCounts = new Map<string, {
      srcCol: number; srcRow: number; dstCol: number; dstRow: number; count: number;
    }>();

    for (const outcome of analysis.kickouts.outcomes) {
      if (outcome.winningSide !== "OPP") continue;
      if (outcome.nextScore === null) continue;
      const kNx    = outcome.kickoutEvent.nx;
      const kNy    = outcome.kickoutEvent.ny;
      const sNx    = outcome.nextScore.nx;
      const sNy    = outcome.nextScore.ny;
      const srcCol = kNx < 0.333 ? 0 : kNx < 0.667 ? 1 : 2;
      const srcRow = kNy < 0.333 ? 0 : kNy < 0.667 ? 1 : 2;
      const dstCol = sNx < 0.333 ? 0 : sNx < 0.667 ? 1 : 2;
      const dstRow = sNy < 0.333 ? 0 : sNy < 0.667 ? 1 : 2;
      if (srcCol === dstCol && srcRow === dstRow) continue;   // same zone — no arrow
      const key = `${srcCol},${srcRow}→${dstCol},${dstRow}`;
      const existing = trapCounts.get(key);
      if (existing) {
        existing.count++;
      } else {
        trapCounts.set(key, { srcCol, srcRow, dstCol, dstRow, count: 1 });
      }
    }

    const arrowList = [...trapCounts.values()]
      .filter((a) => a.count >= 2)
      .sort((a, b) => b.count - a.count)
      .slice(0, 3);

    for (const arrow of arrowList) {
      const srcRect = zonePixelRect({
        xMin: COL_BOUNDS[arrow.srcCol].xMin, xMax: COL_BOUNDS[arrow.srcCol].xMax,
        yMin: ROW_BOUNDS[arrow.srcRow].yMin, yMax: ROW_BOUNDS[arrow.srcRow].yMax,
      }, inner);
      const dstRect = zonePixelRect({
        xMin: COL_BOUNDS[arrow.dstCol].xMin, xMax: COL_BOUNDS[arrow.dstCol].xMax,
        yMin: ROW_BOUNDS[arrow.dstRow].yMin, yMax: ROW_BOUNDS[arrow.dstRow].yMax,
      }, inner);
      drawPatternArrow(
        ctx,
        srcRect.x + srcRect.w / 2, srcRect.y + srcRect.h / 2,
        dstRect.x + dstRect.w / 2, dstRect.y + dstRect.h / 2,
        "TRAP",
      );
    }
  }

  // ── Right-side analysis panel ─────────────────────────────────────────────
  const lx = CANVAS_W - 158;
  let ly = 90;
  ctx.save();
  ctx.textBaseline = "middle";
  ctx.textAlign    = "left";
  ctx.font         = "15px sans-serif";

  // Legend
  ctx.fillStyle = "#64748b";
  ctx.fillText("LEGEND", lx, ly); ly += 26;
  ctx.fillStyle = "rgba(20,184,166,0.88)";
  ctx.fillRect(lx, ly - 8, 16, 16);
  ctx.fillStyle = "#cbd5e1";
  ctx.fillText("FOR wins", lx + 22, ly); ly += 26;
  ctx.fillStyle = "rgba(239,68,68,0.88)";
  ctx.fillRect(lx, ly - 8, 16, 16);
  ctx.fillStyle = "#cbd5e1";
  ctx.fillText("OPP wins", lx + 22, ly); ly += 26;
  ctx.fillStyle = "rgba(245,158,11,0.88)";
  ctx.fillRect(lx, ly - 8, 16, 16);
  ctx.fillStyle = "#cbd5e1";
  ctx.fillText("Contested", lx + 22, ly); ly += 36;

  // Find best escape route (highest FOR win rate, min 2 kicks)
  let bestEscCol = -1, bestEscRow = -1, bestEscRate = 0;
  let worstTrapCol = -1, worstTrapRow = -1, worstTrapRate = 0;
  for (let col = 0; col < 3; col++) {
    for (let row = 0; row < 3; row++) {
      const cell = grid[col][row];
      if (cell.total < 2) continue;
      const winRate  = cell.forWon  / cell.total;
      const lossRate = cell.oppWon / cell.total;
      if (winRate > bestEscRate)   { bestEscRate  = winRate;  bestEscCol  = col; bestEscRow  = row; }
      if (lossRate > worstTrapRate) { worstTrapRate = lossRate; worstTrapCol = col; worstTrapRow = row; }
    }
  }

  if (bestEscCol >= 0) {
    const esc = grid[bestEscCol][bestEscRow];
    ctx.fillStyle = "#14b8a6";
    ctx.font      = "bold 14px sans-serif";
    ctx.fillText("ESCAPE ROUTE", lx, ly); ly += 20;
    ctx.fillStyle = "#f1f5f9";
    ctx.font      = "16px sans-serif";
    ctx.fillText(`${COL_NAMES[bestEscCol]}`, lx, ly); ly += 18;
    ctx.fillText(`${ROW_NAMES[bestEscRow]} channel`, lx, ly); ly += 18;
    ctx.fillStyle = "#64748b";
    ctx.fillText(`${esc.forWon}W / ${esc.oppWon}L`, lx, ly);
    if (esc.forToScore > 0) {
      ly += 16;
      ctx.fillText(`${esc.forToScore} led to score`, lx, ly);
    }
    ly += 28;
  }

  if (worstTrapCol >= 0 && !(worstTrapCol === bestEscCol && worstTrapRow === bestEscRow)) {
    const trap = grid[worstTrapCol][worstTrapRow];
    ctx.fillStyle = "#ef4444";
    ctx.font      = "bold 14px sans-serif";
    ctx.fillText("TRAP ZONE", lx, ly); ly += 20;
    ctx.fillStyle = "#f1f5f9";
    ctx.font      = "16px sans-serif";
    ctx.fillText(`${COL_NAMES[worstTrapCol]}`, lx, ly); ly += 18;
    ctx.fillText(`${ROW_NAMES[worstTrapRow]} channel`, lx, ly); ly += 18;
    ctx.fillStyle = "#64748b";
    ctx.fillText(`${trap.forWon}W / ${trap.oppWon}L`, lx, ly);
  }
  ctx.restore();

  // ── Bottom callout strip ──────────────────────────────────────────────────
  const ko          = analysis.kickouts;
  const restartShare = viewRestartShare(report);
  const koRate      = restartShare.pct;
  const restartToScore = viewRestartWinsToScore(report);
  const restartLossPunish = viewRestartLossPunishment(report);
  const ftRestartTerm = isPuck(sport) ? "puckouts" : "kickouts";
  const facts: string[] = [];
  if (ko.total > 0)
    facts.push(`${truncTeam(homeTeam, 14)} ${ftRestartTerm}: ${ko.won}W · ${ko.total - ko.won}L (${koRate}% won)`);
  if (restartToScore.num > 0) {
    facts.push(`${truncTeam(homeTeam, 14)} Restart Origin: ${fmtRestartOriginScoredFor(analysis, sport)} from ${ko.won} wins (${restartToScore.pct}%)`);
  }
  if (restartLossPunish.num > 0) {
    facts.push(`${truncTeam(awayTeam, 14)} Restart Origin: ${fmtRestartOriginConcededFor(analysis, sport)} off ${truncTeam(homeTeam, 14)}'s losses (${restartLossPunish.pct}%)`);
  }
  if (bestEscCol >= 0 && facts.length < 3) {
    const esc = grid[bestEscCol][bestEscRow];
    facts.push(`Best escape: ${COL_NAMES[bestEscCol].toLowerCase()} ${ROW_NAMES[bestEscRow].toLowerCase()} (${esc.forWon}W/${esc.oppWon}L)`);
  }
  if (facts.length === 0) facts.push(`No ${ftRestartTerm} data recorded.`);

  drawHtCalloutStrip(ctx, facts, ["#14b8a6", "#14b8a6", "#ef4444"]);
  drawEventCountFooter(ctx, kickoutEvts.length);
  return canvas;
}

// ─── FT Page 12: Tactical Match Story ────────────────────────────────────────

/**
 * Tactical Match Story — full-time factual summary page.
 *
 * Two-column layout of verified metrics from existing report views:
 * Scoring Momentum, Restart/Turnover Chain Analysis, Shot Efficiency,
 * Where the Points Went ledger rows, and Chain Intelligence patterns.
 *
 * Presentation only — no local calculations or inferred narrative.
 */
type TacticalStorySection = {
  heading: string;
  accent: string;
  lines: string[];
};

/** Assembles factual story lines from canonical MatchReport views only. */
function buildTacticalMatchStorySections(
  report: MatchReport<PdfExportEvent>,
  homeTeam: string,
  awayTeam: string,
  sport: PitchSport,
): TacticalStorySection[] {
  const sections: TacticalStorySection[] = [];
  const analysis = report.chain;
  const sr = analysis.scoringRuns;
  const home = truncTeam(homeTeam, 18);
  const away = truncTeam(awayTeam, 18);

  function runPhaseLabel(run: NonNullable<typeof sr.longestRunFor>): string {
    return run.period === "1H"
      ? `1H · Seg ${run.events[0].segment}`
      : `2H · Seg ${run.events[0].segment}`;
  }

  // ── Scoring Momentum ───────────────────────────────────────────────────────
  const momentumLines: string[] = [];
  if (sr.longestRunFor) {
    const lrf = sr.longestRunFor;
    momentumLines.push(
      `${home} longest unanswered scoring run: ${lrf.count} consecutive scores (${runPhaseLabel(lrf)}).`,
    );
  }
  if (sr.longestRunOpp) {
    const lro = sr.longestRunOpp;
    momentumLines.push(
      `${away} longest unanswered scoring run: ${lro.count} consecutive scores (${runPhaseLabel(lro)}).`,
    );
  }
  if (momentumLines.length > 0) {
    sections.push({ heading: "Scoring Momentum", accent: "#fbbf24", lines: momentumLines });
  }

  // ── Restart Chain Analysis ─────────────────────────────────────────────────
  const restartLines: string[] = [];
  const restartShare = viewRestartShare(report);
  if (restartShare.den > 0) {
    restartLines.push(
      `${home} restart platform — Restart Share: ${pctLabel(restartShare)} (${fmtFractionCounts(restartShare)}).`,
    );
  }
  const restartToScore = viewRestartWinsToScore(report);
  if (restartToScore.num > 0) {
    restartLines.push(
      `${home} won restarts → origin score: ${countPctLabel(restartToScore.num, restartToScore)} (${fmtRestartOriginScoredFor(analysis, sport)}).`,
    );
  }
  const restartLoss = viewRestartLossPunishment(report);
  if (restartLoss.num > 0) {
    restartLines.push(
      `${away} restart threat — ${home} lost restarts → origin score against: ${countPctLabel(restartLoss.num, restartLoss)} (${fmtRestartOriginConcededFor(analysis, sport)}).`,
    );
  }
  if (restartLines.length > 0) {
    sections.push({ heading: "Restart Chain Analysis", accent: "#22d3ee", lines: restartLines });
  }

  // ── Turnover Chain Analysis ────────────────────────────────────────────────
  const turnoverLines: string[] = [];
  const turnoverShare = viewTurnoverShare(report);
  if (turnoverShare.den > 0) {
    turnoverLines.push(
      `${home} turnover platform — Turnover Share: ${pctLabel(turnoverShare)} (${fmtFractionCounts(turnoverShare)}).`,
    );
  }
  const turnoverToScore = viewTurnoverWinsToScore(report);
  if (turnoverToScore.num > 0) {
    turnoverLines.push(
      `${home} won turnovers → origin score: ${countPctLabel(turnoverToScore.num, turnoverToScore)} (${fmtTurnoverOriginScoredFor(analysis, sport)}).`,
    );
  }
  const turnoverLoss = viewTurnoverLossPunishment(report);
  if (turnoverLoss.num > 0) {
    turnoverLines.push(
      `${away} turnover punishment — ${home} lost turnovers → origin score against: ${countPctLabel(turnoverLoss.num, turnoverLoss)} (${fmtTurnoverOriginConcededFor(analysis, sport)}).`,
    );
  }
  if (turnoverLines.length > 0) {
    sections.push({ heading: "Turnover Chain Analysis", accent: "#a78bfa", lines: turnoverLines });
  }

  // ── Shot & Scoring Efficiency ──────────────────────────────────────────────
  const shootingLines: string[] = [];
  const forConv = viewShootingConversion(report, "FOR");
  if (forConv.den > 0) {
    shootingLines.push(
      `${home} score conversion: ${forConv.num} of ${forConv.den} attempts (${pctLabel(forConv)}).`,
    );
  }
  const oppConv = viewShootingConversion(report, "OPP");
  if (oppConv.den > 0) {
    shootingLines.push(
      `${away} score conversion: ${oppConv.num} of ${oppConv.den} attempts (${pctLabel(oppConv)}).`,
    );
  }
  if (shootingLines.length > 0) {
    sections.push({ heading: "Shot & Scoring Efficiency", accent: "#4ade80", lines: shootingLines });
  }

  // ── Where the Points Went ──────────────────────────────────────────────────
  const ledgerLines: string[] = [];
  const { ledger } = report;
  for (const row of ledger.rows) {
    if (row.us.value === 0 && row.them.value === 0) continue;
    ledgerLines.push(
      `${row.label}: ${home} ${fmtLedgerSide(row, row.us)}, ${away} ${fmtLedgerSide(row, row.them)} (net ${fmtNet(row.net)}).`,
    );
  }
  if (ledgerLines.length > 0) {
    sections.push({ heading: "Where the Points Went", accent: "#7dd3fc", lines: ledgerLines });
  }

  // ── Chain Intelligence ─────────────────────────────────────────────────────
  const chainLines: string[] = [];
  const patterns = rankChainPatterns(analysis, "FT", homeTeam, awayTeam, report.restartTeams, sport);
  const weaponPattern = patterns.find((p) => p.kind === "CHAIN_WEAPON");
  if (weaponPattern) {
    chainLines.push(xRestartStr(weaponPattern.observation, sport));
  }
  if (chainLines.length > 0) {
    sections.push({ heading: "Chain Intelligence", accent: "#818cf8", lines: chainLines });
  }

  return sections;
}

export function makeFtTacticalMatchStoryPage(
  _events: readonly PdfExportEvent[],
  report: MatchReport<PdfExportEvent>,
  homeTeam: string,
  awayTeam: string,
  pageNum: number,
  totalPages: number,
  sport: PitchSport = "gaelic",
): HTMLCanvasElement {
  const analysis = report.chain;
  const canvas = document.createElement("canvas");
  canvas.width  = CANVAS_W;
  canvas.height = CANVAS_H;
  const ctx = canvas.getContext("2d");
  if (!ctx) return canvas;

  fillDarkBg(ctx);
  drawTopAccentBar(ctx);
  drawPageHeader(ctx, "Tactical Match Story", `${homeTeam} v ${awayTeam}`, pageNum, totalPages);

  const CONTENT_X   = 48;
  const CONTENT_W   = CANVAS_W - 96;
  const CONTENT_TOP = 118;
  const CONTENT_BOT = HT_STRIP_TOP - 16;
  const COL_GAP     = 32;
  const COL_W       = Math.floor((CONTENT_W - COL_GAP) / 2);
  const COL1_X      = CONTENT_X;
  const COL2_X      = CONTENT_X + COL_W + COL_GAP;

  ctx.fillStyle    = "#64748b";
  ctx.font         = "17px sans-serif";
  ctx.textBaseline = "alphabetic";
  ctx.textAlign    = "left";
  ctx.fillText(
    "MATCH FACTS  ·  Verified metrics from existing report pages",
    CONTENT_X, CONTENT_TOP - 14,
  );

  const sections = buildTacticalMatchStorySections(report, homeTeam, awayTeam, sport);
  let clipped = false;

  function drawSection(
    ctx: CanvasRenderingContext2D,
    x: number, startY: number, w: number,
    section: TacticalStorySection,
  ): number {
    let y = startY;
    ctx.fillStyle = section.accent;
    ctx.fillRect(x, y, 4, 22);
    ctx.fillStyle = section.accent;
    ctx.font = "bold 14px sans-serif";
    ctx.textBaseline = "alphabetic";
    ctx.textAlign = "left";
    ctx.fillText(section.heading.toUpperCase(), x + 14, y + 16);
    y += 30;

    ctx.font = "20px sans-serif";
    ctx.fillStyle = "#e2e8f0";
    for (const line of section.lines) {
      const wrapped = wrapText(ctx, line, w - 8);
      for (const wl of wrapped) {
        if (y > CONTENT_BOT - 8) {
          clipped = true;
          return y;
        }
        ctx.fillText(wl, x + 8, y);
        y += 28;
      }
      y += 6;
    }
    return y + 10;
  }

  if (sections.length === 0) {
    ctx.fillStyle = "#64748b";
    ctx.font = "22px sans-serif";
    ctx.textBaseline = "middle";
    ctx.textAlign = "center";
    ctx.fillText("No canonical match facts available for this period.", CANVAS_W / 2, (CONTENT_TOP + CONTENT_BOT) / 2);
  } else {
    let leftY  = CONTENT_TOP;
    let rightY = CONTENT_TOP;
    for (const section of sections) {
      const targetLeft = leftY <= rightY;
      if (targetLeft) {
        leftY = drawSection(ctx, COL1_X, leftY, COL_W, section);
      } else {
        rightY = drawSection(ctx, COL2_X, rightY, COL_W, section);
      }
    }
    if (clipped) {
      ctx.fillStyle = "#64748b";
      ctx.font = "italic 15px sans-serif";
      ctx.textAlign = "right";
      ctx.fillText("Additional facts in source pages", CONTENT_X + CONTENT_W, CONTENT_BOT + 4);
    }
  }

  // ── Bottom callout strip — score + share metrics (no body duplication) ─────
  const facts: string[] = [];
  const { ledger } = report;
  facts.push(
    `${truncTeam(homeTeam, 14)} ${fmtScoreLine(ledger.forScore)} v ${truncTeam(awayTeam, 14)} ${fmtScoreLine(ledger.oppScore)} — ${fmtMarginLabel(ledger.margin, homeTeam, awayTeam)}`,
  );
  const restartShare = viewRestartShare(report);
  if (restartShare.den > 0) {
    facts.push(`${truncTeam(homeTeam, 14)} Restart Share ${pctLabel(restartShare)} (${fmtFractionCounts(restartShare)})`);
  }
  const turnoverShare = viewTurnoverShare(report);
  if (turnoverShare.den > 0) {
    facts.push(`${truncTeam(homeTeam, 14)} Turnover Share ${pctLabel(turnoverShare)} (${fmtFractionCounts(turnoverShare)})`);
  }

  drawHtCalloutStrip(ctx, facts, ["#f8fafc", "#22d3ee", "#a78bfa"]);
  drawEventCountFooter(ctx, analysis.totalEventsAnalysed);
  return canvas;
}

// ─── Chain Pressure — FT Page 6 ──────────────────────────────────────────────
// rankChainPatterns, ChainPressurePattern, cpCol, cpRow, cpQualifies imported
// from ./chains/chain-patterns — shared with HT Notes / FT Summary intelligence.

/**
 * CHAIN PRESSURE — FT Page 6
 *
 * Split-field layout:
 *   LEFT  (55%): pitch with overlays for rank #1 and #2 patterns only
 *   RIGHT (42%): three ranked insight cards, largest at top
 *
 * Builder signature follows existing FT page convention (events + sport + analysis).
 */
export function makeChainPressurePage(
  events: readonly PdfExportEvent[],
  sport: PitchSport,
  report: MatchReport<PdfExportEvent>,
  homeTeam: string,
  awayTeam: string,
  pageNum: number,
  totalPages: number,
  mode: "FT" | "HT" = "FT",
): HTMLCanvasElement {
  const analysis = report.chain;
  const canvas = document.createElement("canvas");
  canvas.width  = CANVAS_W;
  canvas.height = CANVAS_H;
  const ctx = canvas.getContext("2d");
  if (!ctx) return canvas;

  fillDarkBg(ctx);
  drawTopAccentBar(ctx);
  drawPageHeader(ctx, "Chain Patterns", `${homeTeam} v ${awayTeam}`, pageNum, totalPages);

  // ── Rank patterns ──────────────────────────────────────────────────────────
  const patterns = rankChainPatterns(analysis, mode, homeTeam, awayTeam, report.restartTeams, sport);

  // ── Colour helpers (all based on kind — no new palette colours) ───────────
  // headline is threaded through so "Turnover Loss → Score" (a DANGER_CHAIN
  // whose root cause is a turnover, not a kickout error) renders amber instead
  // of red — amber = possession-loss patterns across pitch AND cards.
  function cpRgb(kind: ChainPressureKind, headline?: string): string {
    if (kind === "DANGER_CHAIN") {
      // Turnover Loss → Score: amber — possession loss. Kickout Loss → Score: red — scoring danger.
      return headline === "Turnover Loss → Score" ? "245,158,11" : "239,68,68";
    }
    if (kind === "CHAIN_WEAPON")     return "34,197,94";
    if (kind === "PRESSURE_PATTERN") return "245,158,11";
    return "129,140,248";
  }
  function cpHex(kind: ChainPressureKind, headline?: string): string {
    if (kind === "DANGER_CHAIN") {
      return headline === "Turnover Loss → Score" ? "#f59e0b" : "#ef4444";
    }
    if (kind === "CHAIN_WEAPON")     return "#22c55e";
    if (kind === "PRESSURE_PATTERN") return "#f59e0b";
    return "#818cf8";
  }
  function cpSeverity(score: number): "CRITICAL" | "HIGH" | "ELEVATED" | "WATCH" {
    if (score >= 15) return "CRITICAL";
    if (score >= 10) return "HIGH";
    if (score >= 6)  return "ELEVATED";
    return "WATCH";
  }
  function cpThreatLevel(score: number): ThreatLevel {
    if (score >= 15) return "CRITICAL";
    if (score >= 10) return "HIGH";
    if (score >= 6)  return "ELEVATED";
    return "NONE";
  }

  // ── Pitch (narrower than full-width — panel reserved on right) ─────────────
  // w=1044: same math as HT_PITCH_AREA but stopping before the right panel gap.
  const CP_PITCH = { x: 24, y: 80, w: 1044, h: 810 };
  const inner    = renderPitch(ctx, sport, CP_PITCH);

  const CP_COL_BOUNDS = [
    { xMin: 0,     xMax: 33.33 },
    { xMin: 33.33, xMax: 66.67 },
    { xMin: 66.67, xMax: 100   },
  ] as const;
  const CP_ROW_BOUNDS = [
    { yMin: 0,     yMax: 33.33 },
    { yMin: 33.33, yMax: 66.67 },
    { yMin: 66.67, yMax: 100   },
  ] as const;

  // ── Pitch event markers ────────────────────────────────────────────────────
  // Show kickout + turnover events so the pitch has spatial reference.
  const pitchEvts = events.filter(
    (e) => e.kind === "KICKOUT_WON"    ||
           e.kind === "KICKOUT_CONCEDED" ||
           e.kind === "TURNOVER_WON"   ||
           e.kind === "TURNOVER_LOST",
  );
  renderHtMarkers(ctx, pitchEvts, inner);

  // ── Soft amber ground-tone: PRESSURE_PATTERN / turnover-pressure zones ───
  // Drawn first so stronger rank-based fills render on top.
  // Covers all ranked patterns of the pressure/turnover type — including rank #3
  // which the main overlay loop intentionally skips for labels/rings/arrows.
  // Green = success platform · Amber = pressure building · Red = active damage.
  // No rings, no badges, no arrows — ambient fill only.
  for (const pattern of patterns) {
    const isTurnoverConceded = pattern.headline === "Turnover Loss → Score";
    if (pattern.kind !== "PRESSURE_PATTERN" && !isTurnoverConceded) continue;
    if (pattern.zoneCol === null || pattern.zoneRow === null) continue;

    const col    = pattern.zoneCol;
    const row    = pattern.zoneRow;
    const bounds = {
      xMin: CP_COL_BOUNDS[col].xMin, xMax: CP_COL_BOUNDS[col].xMax,
      yMin: CP_ROW_BOUNDS[row].yMin, yMax: CP_ROW_BOUNDS[row].yMax,
    };
    const rect = zonePixelRect(bounds, inner);
    // rank #1 → 0.22; rank #2 → 0.18; rank #3 → 0.14 (lightest — no other decoration)
    const alpha = pattern.rank === 1 ? 0.22 : pattern.rank === 2 ? 0.18 : 0.14;
    ctx.fillStyle = `rgba(245,158,11,${alpha})`;
    ctx.fillRect(rect.x, rect.y, rect.w, rect.h);
  }

  // ── Pitch overlays: rank #1 and rank #2 ONLY ─────────────────────────────
  const seenZones = new Set<string>();

  for (const pattern of patterns) {
    if (pattern.rank === 3) continue;                          // anti-clutter law
    if (pattern.zoneCol === null || pattern.zoneRow === null) continue;

    const col  = pattern.zoneCol;
    const row  = pattern.zoneRow;
    const zKey = `${col},${row}`;

    // If rank #2 wants the same zone as rank #1, skip its overlay — card still renders
    if (seenZones.has(zKey)) continue;
    seenZones.add(zKey);

    const bounds = {
      xMin: CP_COL_BOUNDS[col].xMin, xMax: CP_COL_BOUNDS[col].xMax,
      yMin: CP_ROW_BOUNDS[row].yMin, yMax: CP_ROW_BOUNDS[row].yMax,
    };
    const rect      = zonePixelRect(bounds, inner);
    const cx        = rect.x + rect.w / 2;
    const cy        = rect.y + rect.h / 2;
    const rgb       = cpRgb(pattern.kind, pattern.headline);
    const hex       = cpHex(pattern.kind, pattern.headline);
    const fillAlpha = pattern.rank === 1 ? 0.26 : 0.16;

    // Zone fill
    ctx.fillStyle = `rgba(${rgb},${fillAlpha})`;
    ctx.fillRect(rect.x, rect.y, rect.w, rect.h);

    // Threat rings
    const ringLevel = cpThreatLevel(pattern.priorityScore);
    const isTurnoverConceded = pattern.headline === "Turnover Loss → Score";
    if (isTurnoverConceded && ringLevel !== "NONE") {
      // Amber dashed ring — signals possession-loss origin, not scoring danger.
      // Mirrors drawThreatRings ring count logic but locks colour to amber so
      // the pitch reads: amber zone + amber ring = turnover pressure.
      ctx.save();
      ctx.setLineDash([8, 6]);
      ctx.lineWidth = 2.5;
      const amberRgb = "245,158,11";
      const tcRadii = ringLevel === "CRITICAL" ? [30, 48, 66]
                    : ringLevel === "HIGH"      ? [30, 48]
                    :                            [30];
      for (const r of tcRadii) {
        ctx.beginPath();
        ctx.arc(cx, cy, r, 0, Math.PI * 2);
        ctx.strokeStyle = `rgba(${amberRgb},0.55)`;
        ctx.stroke();
      }
      ctx.setLineDash([]);
      ctx.restore();
    } else if (ringLevel !== "NONE") {
      drawThreatRings(ctx, cx, cy, ringLevel);
    }

    // Threat badge — rank #1 only (keeps rank #2 visually quieter)
    if (pattern.rank === 1) {
      // "Turnover Loss → Score" gets a distinct label; badge colour is still
      // threat-level driven (communicates urgency separately from pattern type).
      // CHAIN_WEAPON covers both "Kickout Platform" and "Turnovers Won" — the
      // headline (not just kind) decides which win-side badge text to show.
      const isTurnoverWon = pattern.headline === "Turnovers Won";
      const badgeLbl =
        isTurnoverConceded                   ? "TURNOVER RISK"                     :
        pattern.kind === "DANGER_CHAIN"      ? `${koLabelUC(sport)} RISK`           :
        isTurnoverWon                        ? "TURNOVER WIN"                      :
        pattern.kind === "CHAIN_WEAPON"      ? `${koLabelUC(sport)} WIN`            :
        pattern.kind === "PRESSURE_PATTERN"  ? `${koLabelUC(sport)} CONTEST`        :
                                               "MISSED CHANCES";
      drawThreatBadge(ctx, cx, cy - 52, badgeLbl, ringLevel !== "NONE" ? ringLevel : "ELEVATED");
    }

    // Directional pressure sweep
    {
      const intensity =
        pattern.rank === 1
          ? Math.min(pattern.priorityScore / 20, 1.0)
          : Math.min(pattern.priorityScore / 32, 0.65);
      // Turnover Loss → Score uses PRESSURE_COLLAPSE (amber sweep) — possession
      // lost in zone, not an active scoring threat entering from outside.
      const sweepKind =
        pattern.kind === "CHAIN_WEAPON"                                            ? "PRESSURE_EXIT"    :
        isTurnoverConceded                                                         ? "PRESSURE_COLLAPSE" :
        pattern.kind === "DANGER_CHAIN"                                            ? "PRESSURE_INWARD"  :
        pattern.kind === "PRESSURE_PATTERN"                                        ? "PRESSURE_INWARD"  :
                                                                                     "PRESSURE_COLLAPSE";
      drawDirectionalPressureSweep(
        ctx,
        cx + rect.w * 0.36, cy - rect.h * 0.22,
        cx,                  cy,
        intensity, sweepKind,
      );
    }

    // Pattern arrow — rank #1 only, requires explicit chain evidence (≥2 occurrences)
    if (pattern.rank === 1 && pattern.arrowKind !== null) {
      if (pattern.arrowKind === "TRAP" && pattern.headline === "Kickout Loss → Score") {
        // TRAP: OPP won kickout here → OPP scored there
        // Zone-pair deduplication + ≥2 threshold (identical guard as RestartEscapeRoutes)
        const trapMap = new Map<string, {
          sc: number; sr: number; dc: number; dr: number; n: number;
        }>();
        for (const o of analysis.kickouts.outcomes) {
          if (o.winningSide !== "OPP" || o.nextScore === null) continue;
          const sc = cpCol(o.kickoutEvent.nx); const sr = cpRow(o.kickoutEvent.ny);
          const dc = cpCol(o.nextScore.nx);    const dr = cpRow(o.nextScore.ny);
          if (sc === dc && sr === dr) continue;
          const k = `${sc},${sr}→${dc},${dr}`;
          const v = trapMap.get(k);
          if (v) v.n++; else trapMap.set(k, { sc, sr, dc, dr, n: 1 });
        }
        const topTrap = [...trapMap.values()]
          .filter((a) => a.n >= 2)
          .sort((a, b) => b.n - a.n)
          .slice(0, 1);
        for (const a of topTrap) {
          const sr = zonePixelRect({ xMin: CP_COL_BOUNDS[a.sc].xMin, xMax: CP_COL_BOUNDS[a.sc].xMax, yMin: CP_ROW_BOUNDS[a.sr].yMin, yMax: CP_ROW_BOUNDS[a.sr].yMax }, inner);
          const dr = zonePixelRect({ xMin: CP_COL_BOUNDS[a.dc].xMin, xMax: CP_COL_BOUNDS[a.dc].xMax, yMin: CP_ROW_BOUNDS[a.dr].yMin, yMax: CP_ROW_BOUNDS[a.dr].yMax }, inner);
          drawPatternArrow(ctx, sr.x + sr.w / 2, sr.y + sr.h / 2, dr.x + dr.w / 2, dr.y + dr.h / 2, "TRAP");
        }

      } else if (pattern.arrowKind === "ENTRY_SCORE") {
        // ENTRY_SCORE: FOR won possession here → FOR scored there
        const entryMap = new Map<string, {
          sc: number; sr: number; dc: number; dr: number; n: number;
        }>();
        // Source outcomes: kickout wins or turnover wins that led to FOR score
        const entryOutcomes: Array<{ srcNx: number; srcNy: number; dstNx: number; dstNy: number }> = [];
        if (pattern.headline === "Kickout Platform") {
          for (const o of analysis.kickouts.outcomes) {
            if (o.winningSide !== "FOR" || o.nextScore === null) continue;
            entryOutcomes.push({ srcNx: o.kickoutEvent.nx, srcNy: o.kickoutEvent.ny, dstNx: o.nextScore.nx, dstNy: o.nextScore.ny });
          }
        } else {
          for (const o of analysis.turnovers.outcomes) {
            if (o.direction !== "WON" || o.turnoverEvent.teamSide !== "FOR" || !o.resultedInScore) continue;
            const dst = o.nextEvent;
            if (!dst) continue;
            entryOutcomes.push({ srcNx: o.turnoverEvent.nx, srcNy: o.turnoverEvent.ny, dstNx: dst.nx, dstNy: dst.ny });
          }
        }
        for (const { srcNx, srcNy, dstNx, dstNy } of entryOutcomes) {
          const sc = cpCol(srcNx); const sr = cpRow(srcNy);
          const dc = cpCol(dstNx); const dr = cpRow(dstNy);
          if (sc === dc && sr === dr) continue;
          const k = `${sc},${sr}→${dc},${dr}`;
          const v = entryMap.get(k);
          if (v) v.n++; else entryMap.set(k, { sc, sr, dc, dr, n: 1 });
        }
        const topEntry = [...entryMap.values()]
          .filter((a) => a.n >= 2)
          .sort((a, b) => b.n - a.n)
          .slice(0, 1);
        for (const a of topEntry) {
          const sr = zonePixelRect({ xMin: CP_COL_BOUNDS[a.sc].xMin, xMax: CP_COL_BOUNDS[a.sc].xMax, yMin: CP_ROW_BOUNDS[a.sr].yMin, yMax: CP_ROW_BOUNDS[a.sr].yMax }, inner);
          const dr = zonePixelRect({ xMin: CP_COL_BOUNDS[a.dc].xMin, xMax: CP_COL_BOUNDS[a.dc].xMax, yMin: CP_ROW_BOUNDS[a.dr].yMin, yMax: CP_ROW_BOUNDS[a.dr].yMax }, inner);
          drawPatternArrow(ctx, sr.x + sr.w / 2, sr.y + sr.h / 2, dr.x + dr.w / 2, dr.y + dr.h / 2, "ENTRY_SCORE");
        }
      }
    }

    // Rank indicator — filled circle with numeral, topmost layer on pitch
    {
      const IR  = 14;   // indicator radius
      const IX  = rect.x + 10 + IR;
      const IY  = rect.y + 10 + IR;
      ctx.save();
      ctx.fillStyle   = hex;
      ctx.globalAlpha = pattern.rank === 1 ? 0.95 : 0.78;
      ctx.beginPath();
      ctx.arc(IX, IY, IR, 0, Math.PI * 2);
      ctx.fill();
      ctx.globalAlpha = 1.0;
      ctx.fillStyle    = "#ffffff";
      ctx.font         = `bold 16px sans-serif`;
      ctx.textBaseline = "middle";
      ctx.textAlign    = "center";
      ctx.fillText(String(pattern.rank), IX, IY);
      ctx.restore();
    }
  }

  // ── Right-side ranked card panel ───────────────────────────────────────────
  const PANEL_X   = 1080;
  const PANEL_W   = CANVAS_W - PANEL_X - 20;    // 820px; 20px right gutter
  const PANEL_TOP = 80;
  const PANEL_BOT = HT_STRIP_TOP - 10;           // 890
  const PANEL_H   = PANEL_BOT - PANEL_TOP;       // 810

  if (patterns.length === 0) {
    // Empty state — degrade cleanly
    ctx.save();
    ctx.fillStyle    = "#64748b";
    ctx.font         = "20px sans-serif";
    ctx.textBaseline = "middle";
    ctx.textAlign    = "center";
    const EX = PANEL_X + PANEL_W / 2;
    const EY = PANEL_TOP + PANEL_H / 2;
    ctx.fillText("Not enough possession data to rank patterns.", EX, EY - 14);
    ctx.font = "17px sans-serif";
    ctx.fillStyle = "#94a3b8";
    ctx.fillText("Tag at least 6 events to generate possession patterns.", EX, EY + 14);
    ctx.restore();
  } else {
    // ── Card height proportions: [40%, 33%, 27%] — rank-3 bumped from 24% ───
    // 24% gave rank-3 only 184px (too cramped). 27% = 207px allows readable
    // text stack with proper breathing room around the metric number.
    const CARD_GAP  = 20;
    const totalGaps = (patterns.length - 1) * CARD_GAP;
    const usableH   = PANEL_H - totalGaps;

    const WEIGHT_TABLE: number[][] = [[1.0], [0.55, 0.45], [0.40, 0.33, 0.27]];
    const weights    = WEIGHT_TABLE[patterns.length - 1];
    const cardHeights = weights.map((w) => Math.floor(usableH * w));

    // Give rounding remainder to rank #1 card
    const sumH = cardHeights.reduce((s, h) => s + h, 0);
    if (cardHeights.length > 0) cardHeights[0] += usableH - sumH;

    let cardY = PANEL_TOP;

    for (let i = 0; i < patterns.length; i++) {
      const p     = patterns[i];
      const cardH = cardHeights[i];
      const rgb   = cpRgb(p.kind, p.headline);
      const hex   = cpHex(p.kind, p.headline);

      // Accent bar width: 8 / 6 / 4 px by rank
      const AW    = p.rank === 1 ? 8 : p.rank === 2 ? 6 : 4;
      const IX    = PANEL_X + AW + 18;  // inner content X
      const IW    = PANEL_W - AW - 28;  // inner content width

      // Card background
      const bgA = p.rank === 1 ? 0.062 : p.rank === 2 ? 0.040 : 0.026;
      ctx.fillStyle = `rgba(255,255,255,${bgA})`;
      ctx.fillRect(PANEL_X, cardY, PANEL_W, cardH);

      // Accent bar (rank #1 has subtle glow)
      ctx.save();
      if (p.rank === 1) {
        ctx.shadowColor = hex;
        ctx.shadowBlur  = 6;
      }
      ctx.fillStyle = hex;
      ctx.fillRect(PANEL_X, cardY, AW, cardH);
      ctx.restore();

      // ── HEADER: rank circle + badge chip ────────────────────────────────
      const HDR_MID = cardY + 24;

      // Rank circle
      {
        const R = 13;
        const CX = PANEL_X + AW + 10 + R;
        const CY = HDR_MID;
        ctx.save();
        ctx.fillStyle   = hex;
        ctx.globalAlpha = p.rank === 1 ? 1.0 : 0.82;
        ctx.beginPath();
        ctx.arc(CX, CY, R, 0, Math.PI * 2);
        ctx.fill();
        ctx.globalAlpha  = 1.0;
        ctx.fillStyle    = "#ffffff";
        ctx.font         = `bold ${p.rank === 1 ? 16 : 15}px sans-serif`;
        ctx.textBaseline = "middle";
        ctx.textAlign    = "center";
        ctx.fillText(String(p.rank), CX, CY);
        ctx.restore();
      }

      // Badge chip
      {
        const BX   = PANEL_X + AW + 36;
        const CHIP_H = 26;   // was 24; larger chip accommodates 13px bold text
        const BY   = HDR_MID - CHIP_H / 2;
        ctx.save();
        ctx.font = "bold 15px sans-serif";  // was 10px — 4.4pt on PDF, unreadable
        const displayBadge = xRestartStr(p.badge, sport);
        const chipTW = ctx.measureText(displayBadge).width;
        const CHIP_W = chipTW + 18;
        ctx.fillStyle    = `rgba(${rgb},0.20)`;
        ctx.fillRect(BX, BY, CHIP_W, CHIP_H);
        ctx.fillStyle    = hex;
        ctx.textBaseline = "middle";
        ctx.textAlign    = "left";
        ctx.fillText(displayBadge, BX + 9, HDR_MID);
        ctx.restore();
      }

      // ── HEADLINE ────────────────────────────────────────────────────────
      const HL_SZ = p.rank === 1 ? 26 : p.rank === 2 ? 22 : 20;  // R3: 19→20px
      const HL_Y  = cardY + 56;
      ctx.save();
      ctx.font         = `bold ${HL_SZ}px sans-serif`;
      ctx.fillStyle    = "#f1f5f9";
      ctx.textBaseline = "alphabetic";
      ctx.textAlign    = "left";
      ctx.fillText(xRestartStr(p.headline, sport), IX, HL_Y);
      ctx.restore();

      // ── OBSERVATION ─────────────────────────────────────────────────────
      const OBS_SZ = p.rank === 1 ? 16 : p.rank === 2 ? 15 : 15;  // R3: 14→15px
      const OBS_Y  = HL_Y + HL_SZ + 9;
      ctx.save();
      ctx.font         = `${OBS_SZ}px sans-serif`;
      ctx.fillStyle    = "#94a3b8";   // was #64748b — 4.07:1, below AA
      ctx.textBaseline = "alphabetic";
      ctx.textAlign    = "left";
      let obsText = xRestartStr(p.observation, sport);
      if (ctx.measureText(obsText).width > IW) {
        while (obsText.length > 0 && ctx.measureText(obsText + "…").width > IW) {
          obsText = obsText.slice(0, -1);
        }
        obsText += "…";
      }
      ctx.fillText(obsText, IX, OBS_Y);
      ctx.restore();

      // ── PRIMARY METRIC ───────────────────────────────────────────────────
      // Hero number — largest element in the card, immediately readable.
      // MET_GAPA is set per rank so the metric cap-top clears the observation
      // text descenders with ≥6px breathing room (previously 1–13px overlap).
      //   Rank-1 (68px): cap-top ≈ MET_Y−48; needs MET_Y ≥ OBS descenders+54
      //   Rank-2 (52px): cap-top ≈ MET_Y−36; needs MET_Y ≥ OBS descenders+42
      //   Rank-3 (40px): cap-top ≈ MET_Y−28; needs MET_Y ≥ OBS descenders+34
      const MET_SZ   = p.rank === 1 ? 68 : p.rank === 2 ? 52 : 40;
      const MET_GAPA = p.rank === 1 ? 40 : p.rank === 2 ? 28 : 22;
      const MET_Y    = OBS_Y + OBS_SZ + MET_GAPA;
      ctx.save();
      ctx.font         = `bold ${MET_SZ}px sans-serif`;
      ctx.fillStyle    = hex;
      ctx.globalAlpha  = p.rank === 1 ? 1.0 : 0.85;
      ctx.textBaseline = "alphabetic";
      ctx.textAlign    = "left";
      ctx.fillText(String(p.primaryMetric), IX, MET_Y);
      ctx.globalAlpha  = 1.0;
      // Metric label — right of the number
      const numW = ctx.measureText(String(p.primaryMetric)).width;
      ctx.font      = "16px sans-serif";
      ctx.fillStyle = "#94a3b8";
      ctx.textBaseline = "alphabetic";
      ctx.fillText(xRestartStr(p.metricLabel, sport), IX + numW + 12, MET_Y - 10);
      ctx.restore();

      // ── META STRIP ───────────────────────────────────────────────────────
      // Occurrences count + severity chip — anchored to card bottom
      const META_BOT  = p.rank === 1 ? 26 : 22;
      const META_ABS  = cardY + cardH - META_BOT;
      const severity  = cpSeverity(p.priorityScore);
      // ELEVATED chip inherits the pattern's accent colour — amber for
      // possession-loss patterns (Turnover Loss → Score, PRESSURE_PATTERN),
      // red for scoring-danger patterns (Kickout Loss → Score). This ends the
      // yellow-chip-on-red-card confusion.
      // CRITICAL and HIGH keep universal urgency colours (red / orange).
      const sevBg =
        severity === "CRITICAL" ? "#ef4444" :
        severity === "HIGH"     ? "#f97316" :
        severity === "ELEVATED" ? hex        :
                                  "#64748b";
      // Contrast: amber (#f59e0b) and green (#22c55e) are light-valued —
      // use dark text. All other chip backgrounds use white.
      const sevTextDark =
        severity === "ELEVATED" && (hex === "#f59e0b" || hex === "#22c55e");
      ctx.save();
      ctx.font         = "16px sans-serif";
      ctx.fillStyle    = "#94a3b8";
      ctx.textBaseline = "middle";
      ctx.textAlign    = "left";
      const occStr  = `${p.occurrences} time${p.occurrences !== 1 ? "s" : ""}`;
      ctx.fillText(occStr, IX, META_ABS);
      const occW    = ctx.measureText(occStr).width;
      // Severity chip — SEV_H 22 (was 20) to accommodate 12px bold text
      const SEV_H   = 22;
      const SEV_W   = ctx.measureText(severity).width + 16;
      ctx.font = "bold 14px sans-serif";   // was 10px — 4.4pt on PDF, unreadable
      ctx.fillStyle = sevBg;
      ctx.fillRect(IX + occW + 12, META_ABS - SEV_H / 2, SEV_W, SEV_H);
      ctx.fillStyle    = sevTextDark ? "#0d1117" : "#ffffff";
      ctx.textBaseline = "middle";
      ctx.fillText(severity, IX + occW + 12 + 8, META_ABS);
      ctx.restore();

      cardY += cardH + CARD_GAP;
    }
  }

  // ── Bottom callout strip ───────────────────────────────────────────────────
  const cpFacts: string[] = [];
  const cpColors: string[] = [];

  const eventsLabel = mode === "HT"
    ? "First-half possession sequences reviewed"
    : `${analysis.totalEventsAnalysed} events analysed`;

  if (patterns.length === 0) {
    cpFacts.push(
      mode === "HT"
        ? "Not enough first-half data to rank possession patterns."
        : "Not enough match data to rank possession patterns.",
    );
    cpFacts.push(eventsLabel);
    cpColors.push("#64748b", "#64748b");
  } else {
    cpFacts.push("Top 3 possession patterns");
    cpFacts.push(eventsLabel);
    cpFacts.push("Patterns ranked by match impact");
    cpColors.push(cpHex(patterns[0].kind, patterns[0].headline), "#94a3b8", "#64748b");
  }

  drawHtCalloutStrip(ctx, cpFacts, cpColors);
  drawEventCountFooter(ctx, analysis.totalEventsAnalysed);
  return canvas;
}

// ─── Phase 6 coaching page builders ──────────────────────────────────────────
//
// Five new builders that form the permanent HT/FT coaching review structure.
// Inserted here (after makeChainPressurePage, before exportSnapshotPdf) so
// they share the same scope as all supporting helpers without touching anything
// above this line.
//
// Pages: Our Shot Profile · Opp Shot Profile · Our Restart Platform ·
//        Opp Restart Platform · Tactical Match Summary
//
// Free-event integration rules:
//   FREE_SCORED / FREE_MISSED are already in PDF_KIND_SETS.SHOTS → render as
//   regular shot markers and zone fills with no extra code.
//   FREE_WON  (Our Shots) — spatial marker dots when events exist.
//   FREE_CONCEDED (Opp Shots) — spatial marker dots when events exist.
//   Callout language (placed-ball counts) only from event.kind directly.
//   No schema changes. No fake inference.

// ─── p.1 Our Shot Profile ─────────────────────────────────────────────────────
/**
 * Our Shot Profile — "Where are we getting joy?"
 * FOR shots only (green = scores, red = wides). STRICT: no OPP shots.
 * FREE_SCORED / FREE_MISSED already in SHOTS → zone fills render naturally.
 * FREE_WON spatial markers added when logged (indigo dots).
 * Callout: placed-ball scores/wides + frees won count when non-zero.
 */
export function makeOurShotProfilePage(
  events: readonly PdfExportEvent[],
  report: MatchReport<PdfExportEvent>,
  sport: PitchSport,
  homeTeam: string,
  awayTeam: string,
  pageNum: number,
  totalPages: number,
  homeAttackingDirection: AttackingDirection = "RIGHT",
): HTMLCanvasElement {
  const canvas = document.createElement("canvas");
  canvas.width  = CANVAS_W;
  canvas.height = CANVAS_H;
  const ctx = canvas.getContext("2d");
  if (!ctx) return canvas;

  fillDarkBg(ctx);
  drawTopAccentBar(ctx);
  drawPageHeader(ctx, "Our Shot Profile", `${homeTeam} v ${awayTeam}`, pageNum, totalPages);

  // ── Event subsets — synthetic "-instant-score-" markers excluded, same as
  // the canonical MatchReport ledger, so headline numbers agree with the PDF
  // Match Summary Table / Shot Efficiency page and no phantom dot is plotted
  // for a marker event with no real shot location. ──────────────────────────
  const forScoreEvts = events.filter(
    (e) => e.teamSide === "FOR" && PDF_KIND_SETS.SCORES.has(e.kind) && !e.id.includes("-instant-score-"),
  );

  const forShotEvts = events.filter(
    (e) => e.teamSide === "FOR" && PDF_KIND_SETS.SHOTS.has(e.kind) && !e.id.includes("-instant-score-"),
  );
  // Placed-ball counts — canonical ledger classification (free + 45/65 +
  // penalty + mark), the same figure the Snapshot Dashboard reports.
  const forFreeScored = report.placedBalls.for.scores;
  const forFreeMissed = report.placedBalls.for.misses;

  // ── Zone counts (for headline + hotspot highlight) ────────────────────────
  const scoreCounts = pdfZoneCounts(forScoreEvts, homeAttackingDirection);
  // ── Headline band — canonical shooting conversion (same figure as the
  // Shot Efficiency page and Match Summary Table) ───────────────────────────
  const SHOT_HEADLINE_H = 90;   // headline band + legend row; the pitch starts below it (unchanged)
  const SHOT_HEADLINE_TEXT_H = 50; // headline text band; the legend row fills the remaining 40 px
  const topScoreZone = scoreCounts.reduce(
    (top, z) => z.count > (top?.count ?? 0) ? z : top,
    null as typeof scoreCounts[0] | null,
  );
  const forConv     = viewShootingConversion(report, "FOR");
  const totalShots  = forConv.den;
  const totalScores = forConv.num;
  const shotEff     = forConv.pct;
  const headlineText = totalShots > 0
    ? `${totalScores} score${totalScores !== 1 ? "s" : ""} from ${totalShots} shot${totalShots !== 1 ? "s" : ""} · ${shotEff}% efficiency${topScoreZone && topScoreZone.count > 0 ? ` · Best zone: ${topScoreZone.label}` : ""}`
    : "No shot data recorded for this match";
  ctx.save();
  ctx.fillStyle = "rgba(52,211,153,0.12)";
  ctx.fillRect(24, HT_PITCH_AREA.y, HT_PITCH_AREA.w, SHOT_HEADLINE_TEXT_H);
  ctx.fillStyle = "#34d399";
  ctx.fillRect(24, HT_PITCH_AREA.y, 3, SHOT_HEADLINE_TEXT_H);
  ctx.fillStyle = "#f1f5f9";
  ctx.font = "bold 24px sans-serif";
  ctx.textBaseline = "middle";
  ctx.textAlign = "left";
  ctx.fillText(headlineText, 54, HT_PITCH_AREA.y + SHOT_HEADLINE_TEXT_H / 2, HT_PITCH_AREA.w - 60);
  ctx.restore();

  // ── Pitch ─────────────────────────────────────────────────────────────────
  const pitchArea = { x: HT_PITCH_AREA.x, y: HT_PITCH_AREA.y + SHOT_HEADLINE_H, w: HT_PITCH_AREA.w, h: HT_PITCH_AREA.h - SHOT_HEADLINE_H };
  const inner = renderPitch(ctx, sport, pitchArea);

  // Subtle border on the hottest scoring zone — bounds reflected to physical space
  if (topScoreZone && topScoreZone.count >= 2) {
    const displayBounds = getTeamRelativeZoneDisplayBounds(
      forScoreEvts, topScoreZone.id, topScoreZone.bounds, homeAttackingDirection,
    );
    const rect = zonePixelRect(displayBounds, inner);
    ctx.fillStyle = "rgba(52,211,153,0.10)";
    ctx.fillRect(rect.x, rect.y, rect.w, rect.h);
    ctx.strokeStyle = "rgba(52,211,153,0.42)";
    ctx.lineWidth = 2;
    ctx.strokeRect(rect.x + 1, rect.y + 1, rect.w - 2, rect.h - 2);
  }

  // ── Shot markers — genuine shot attempts only (placed-ball attempts
  // included). Free awards are not shots and are not drawn here.
  renderHtMarkers(ctx, forShotEvts, inner);

  // ── Legend row between headline and pitch — only the marker types drawn ──
  drawShotProfileLegend(ctx, forShotEvts, { x: 24, y: HT_PITCH_AREA.y + SHOT_HEADLINE_TEXT_H, w: HT_PITCH_AREA.w, h: SHOT_HEADLINE_H - SHOT_HEADLINE_TEXT_H });

  // ── Bottom callout strip ──────────────────────────────────────────────────
  const scoreHot    = pdfZoneHotspots(forScoreEvts, homeAttackingDirection)[0];

  const facts: string[]  = [];
  const colors: string[] = [];

  // Shots / conversion are in the headline above, so the strip carries only
  // the facts the headline does not: placed balls and the best zone count.
  if (forFreeScored > 0 || forFreeMissed > 0) {
    const parts: string[] = [];
    if (forFreeScored > 0) parts.push(`${forFreeScored} placed-ball score${forFreeScored !== 1 ? "s" : ""}`);
    if (forFreeMissed > 0) parts.push(`${forFreeMissed} placed-ball wide${forFreeMissed !== 1 ? "s" : ""}`);
    facts.push(`${truncTeam(homeTeam, 12)}: ${parts.join(" · ")}`);
    colors.push("#818cf8");
  }
  // Camogie: direct sideline two-pointers (Part 2 Rule 15.4), when any (finding CF-2).
  const forSideline2 = sport === "camogie" ? forScoreEvts.filter((e) => e.kind === "TWO_POINTER").length : 0;
  if (forSideline2 > 0) {
    facts.push(`${truncTeam(homeTeam, 12)}: ${forSideline2} sideline 2-pointer${forSideline2 !== 1 ? "s" : ""}`);
    colors.push("#fbbf24");
  }
  // The strip splits its width equally: with the camogie sideline fact the best-zone fact gives way,
  // so the placed-ball fact is never truncated. Other sports never have a third fact here.
  if (scoreHot && facts.length < (forSideline2 > 0 ? 2 : 3)) {
    facts.push(`${truncTeam(homeTeam, 12)} best zone: ${scoreHot.label} (${scoreHot.count})`);
    colors.push("#34d399");
  }

  drawHtCalloutStrip(ctx, facts, colors.length > 0 ? colors : ["#34d399", "#818cf8", "#34d399"]);
  drawShotAttemptFooter(ctx, totalShots);
  return canvas;
}

// ─── p.2 Opposition Shot Profile ─────────────────────────────────────────────
/**
 * Opposition Shot Profile — "Where are they hurting us?"
 * OPP shots only (red = scores, amber = wides). STRICT: no FOR shots.
 * Genuine OPP shot attempts only — free awards are not drawn.
 * Callout: OPP placed-ball scores/wides when non-zero.
 */
export function makeOppShotProfilePage(
  events: readonly PdfExportEvent[],
  report: MatchReport<PdfExportEvent>,
  sport: PitchSport,
  homeTeam: string,
  awayTeam: string,
  pageNum: number,
  totalPages: number,
  homeAttackingDirection: AttackingDirection = "RIGHT",
): HTMLCanvasElement {
  const canvas = document.createElement("canvas");
  canvas.width  = CANVAS_W;
  canvas.height = CANVAS_H;
  const ctx = canvas.getContext("2d");
  if (!ctx) return canvas;

  fillDarkBg(ctx);
  drawTopAccentBar(ctx);
  drawPageHeader(ctx, "Opposition Shot Profile", `${homeTeam} v ${awayTeam}`, pageNum, totalPages);

  // ── Event subsets — synthetic "-instant-score-" markers excluded, same as
  // the canonical MatchReport ledger. ───────────────────────────────────────
  const oppScoreEvts = events.filter(
    (e) => e.teamSide === "OPP" && PDF_KIND_SETS.SCORES.has(e.kind) && !e.id.includes("-instant-score-"),
  );

  const oppShotEvts = events.filter(
    (e) => e.teamSide === "OPP" && PDF_KIND_SETS.SHOTS.has(e.kind) && !e.id.includes("-instant-score-"),
  );
  // OPP placed-ball counts — canonical ledger classification (free + 45/65 +
  // penalty + mark), the same figure the Snapshot Dashboard reports.
  const oppFreeScored = report.placedBalls.opp.scores;
  const oppFreeMissed = report.placedBalls.opp.misses;

  // ── Zone counts (for headline + hotspot highlight) ────────────────────────
  const scoreCounts = pdfZoneCounts(oppScoreEvts, homeAttackingDirection, "OPP");

  // ── Headline band — canonical shooting conversion (same figure as the
  // Shot Efficiency page and Match Summary Table) ───────────────────────────
  const SHOT_HEADLINE_H = 90;   // headline band + legend row; the pitch starts below it (unchanged)
  const SHOT_HEADLINE_TEXT_H = 50; // headline text band; the legend row fills the remaining 40 px
  const topScoreZone = scoreCounts.reduce(
    (top, z) => z.count > (top?.count ?? 0) ? z : top,
    null as typeof scoreCounts[0] | null,
  );
  const oppConv        = viewShootingConversion(report, "OPP");
  const totalOppShots  = oppConv.den;
  const totalOppScores = oppConv.num;
  const oppShotEff     = oppConv.pct;
  const headlineText = totalOppShots > 0
    ? `${totalOppScores} score${totalOppScores !== 1 ? "s" : ""} from ${totalOppShots} shot${totalOppShots !== 1 ? "s" : ""} · ${oppShotEff}% efficiency${topScoreZone && topScoreZone.count > 0 ? ` · Most scoring zone: ${topScoreZone.label}` : ""}`
    : "No opposition shot data recorded for this match";
  ctx.save();
  ctx.fillStyle = "rgba(239,68,68,0.12)";
  ctx.fillRect(24, HT_PITCH_AREA.y, HT_PITCH_AREA.w, SHOT_HEADLINE_TEXT_H);
  ctx.fillStyle = "#ef4444";
  ctx.fillRect(24, HT_PITCH_AREA.y, 3, SHOT_HEADLINE_TEXT_H);
  ctx.fillStyle = "#f1f5f9";
  ctx.font = "bold 24px sans-serif";
  ctx.textBaseline = "middle";
  ctx.textAlign = "left";
  ctx.fillText(headlineText, 54, HT_PITCH_AREA.y + SHOT_HEADLINE_TEXT_H / 2, HT_PITCH_AREA.w - 60);
  ctx.restore();

  // ── Pitch ─────────────────────────────────────────────────────────────────
  const pitchArea = { x: HT_PITCH_AREA.x, y: HT_PITCH_AREA.y + SHOT_HEADLINE_H, w: HT_PITCH_AREA.w, h: HT_PITCH_AREA.h - SHOT_HEADLINE_H };
  const inner = renderPitch(ctx, sport, pitchArea);

  // Subtle border on the hottest OPP scoring zone — bounds reflected to physical space
  if (topScoreZone && topScoreZone.count >= 2) {
    const displayBounds = getTeamRelativeZoneDisplayBounds(
      oppScoreEvts, topScoreZone.id, topScoreZone.bounds, homeAttackingDirection, undefined, "OPP",
    );
    const rect = zonePixelRect(displayBounds, inner);
    ctx.fillStyle = "rgba(239,68,68,0.10)";
    ctx.fillRect(rect.x, rect.y, rect.w, rect.h);
    ctx.strokeStyle = "rgba(239,68,68,0.42)";
    ctx.lineWidth = 2;
    ctx.strokeRect(rect.x + 1, rect.y + 1, rect.w - 2, rect.h - 2);
  }

  // ── Shot markers — genuine shot attempts only (placed-ball attempts
  // included). Free awards are not shots and are not drawn here.
  renderHtMarkers(ctx, oppShotEvts, inner);

  // ── Legend row between headline and pitch — only the marker types drawn ──
  drawShotProfileLegend(ctx, oppShotEvts, { x: 24, y: HT_PITCH_AREA.y + SHOT_HEADLINE_TEXT_H, w: HT_PITCH_AREA.w, h: SHOT_HEADLINE_H - SHOT_HEADLINE_TEXT_H });

  // ── Bottom callout strip ──────────────────────────────────────────────────
  const oppScoreHot    = pdfZoneHotspots(oppScoreEvts, homeAttackingDirection, "OPP")[0];

  const facts: string[]  = [];
  const colors: string[] = [];

  // Shots / conversion are in the headline above, so the strip carries only
  // the facts the headline does not: placed balls and the best zone count.
  if (oppFreeScored > 0 || oppFreeMissed > 0) {
    const parts: string[] = [];
    if (oppFreeScored > 0) parts.push(`${oppFreeScored} placed-ball score${oppFreeScored !== 1 ? "s" : ""}`);
    if (oppFreeMissed > 0) parts.push(`${oppFreeMissed} placed-ball wide${oppFreeMissed !== 1 ? "s" : ""}`);
    facts.push(`${truncTeam(awayTeam, 12)}: ${parts.join(" · ")}`);
    colors.push("#f472b6");
  }
  // Camogie: direct sideline two-pointers (Part 2 Rule 15.4), when any (finding CF-2).
  const oppSideline2 = sport === "camogie" ? oppScoreEvts.filter((e) => e.kind === "TWO_POINTER").length : 0;
  if (oppSideline2 > 0) {
    facts.push(`${truncTeam(awayTeam, 12)}: ${oppSideline2} sideline 2-pointer${oppSideline2 !== 1 ? "s" : ""}`);
    colors.push("#fbbf24");
  }
  // As on Our Shot Profile: with the camogie sideline fact the best-zone fact gives way.
  if (oppScoreHot && facts.length < (oppSideline2 > 0 ? 2 : 3)) {
    facts.push(`${truncTeam(awayTeam, 12)} best scoring zone: ${oppScoreHot.label} (${oppScoreHot.count})`);
    colors.push("#ef4444");
  }

  drawHtCalloutStrip(ctx, facts, colors.length > 0 ? colors : ["#ef4444", "#f472b6", "#ef4444"]);
  drawShotAttemptFooter(ctx, totalOppShots);
  return canvas;
}

// ─── p.3 Our Restart Platform ─────────────────────────────────────────────────
/**
 * Our Restart Platform — "How are our kickouts/puckouts functioning?"
 * Teal = zones we won; red = zones we lost (OPP won).
 * Threat overlays surface OPP-dominant zones as danger.
 */
function makeOurRestartPlatformPage(
  events: readonly PdfExportEvent[],
  sport: PitchSport,
  homeTeam: string,
  awayTeam: string,
  pageNum: number,
  totalPages: number,
  homeAttackingDirection: AttackingDirection = "RIGHT",
): HTMLCanvasElement {
  const canvas = document.createElement("canvas");
  canvas.width  = CANVAS_W;
  canvas.height = CANVAS_H;
  const ctx = canvas.getContext("2d");
  if (!ctx) return canvas;

  const restartTitle = isPuck(sport) ? "Our Puckout Platform" : "Our Kickout Platform";
  const restartTermLC = isPuck(sport) ? "puckouts" : "kickouts";
  fillDarkBg(ctx);
  drawTopAccentBar(ctx);
  drawPageHeader(ctx, restartTitle, `${homeTeam} v ${awayTeam}`, pageNum, totalPages);

  // ── Ownership helpers (V1.2+ explicit; legacy fallback = teamSide) ─────────
  const getOwnerOur = resolveRestartOwner;
  const getWinnerOur = (e: PdfExportEvent): "FOR" | "OPP" =>
    e.kind === "KICKOUT_WON"
      ? e.teamSide as "FOR" | "OPP"
      : e.teamSide === "FOR" ? "OPP" : "FOR";

  // ── Event subsets — FOR-owned restarts only ───────────────────────────────
  const forOwnedEvts    = events.filter(
    (e) => PDF_KIND_SETS.KICKOUTS.has(e.kind) && getOwnerOur(e) === "FOR",
  );
  const forRetainedEvts = forOwnedEvts.filter((e) => getWinnerOur(e) === "FOR");
  const forLostEvts     = forOwnedEvts.filter((e) => getWinnerOur(e) !== "FOR");

  // ── Pitch + zone colour overlays ──────────────────────────────────────────
  const inner = renderPitch(ctx, sport, HT_PITCH_AREA);

  const forRetainedCounts = pdfZoneCounts(forRetainedEvts, homeAttackingDirection);
  const forLostCounts     = pdfZoneCounts(forLostEvts, homeAttackingDirection);

  for (let i = 0; i < forRetainedCounts.length; i++) {
    const retZone  = forRetainedCounts[i];
    const lostZone = forLostCounts[i];
    const total    = retZone.count + lostZone.count;
    if (total === 0) continue;
    const rect      = zonePixelRect(retZone.bounds, inner);
    const diff      = retZone.count - lostZone.count;
    const intensity = Math.min(total / 4, 1);
    if (diff > 1) {
      ctx.fillStyle = `rgba(20,184,166,${(0.20 + intensity * 0.38).toFixed(2)})`;
    } else if (diff < -1) {
      ctx.fillStyle = `rgba(248,113,113,${(0.20 + intensity * 0.38).toFixed(2)})`;
    } else {
      ctx.fillStyle = "rgba(251,191,36,0.28)";
    }
    ctx.fillRect(rect.x, rect.y, rect.w, rect.h);
  }

  // ── Event markers — our restarts only ────────────────────────────────────
  renderHtMarkers(ctx, forOwnedEvts, inner);

  // ── Zone badge pills ──────────────────────────────────────────────────────
  ctx.save();
  ctx.textBaseline = "middle";
  ctx.textAlign    = "center";
  ctx.font         = "bold 14px sans-serif";

  for (let i = 0; i < forRetainedCounts.length; i++) {
    const retZone  = forRetainedCounts[i];
    const lostZone = forLostCounts[i];
    const total    = retZone.count + lostZone.count;
    if (total === 0) continue;
    const rect   = zonePixelRect(retZone.bounds, inner);
    const midX   = rect.x + rect.w / 2;
    const midY   = rect.y + rect.h / 2;
    const label  = `${retZone.count}W / ${lostZone.count}L`;
    const tw     = ctx.measureText(label).width + 16;
    const isTeal = retZone.count > lostZone.count;
    const isRed  = lostZone.count > retZone.count;
    ctx.fillStyle = isTeal ? "rgba(20,184,166,0.88)"
                 : isRed  ? "rgba(248,113,113,0.88)"
                 :           "rgba(251,191,36,0.88)";
    ctx.fillRect(midX - tw / 2, midY - 12, tw, 24);
    ctx.fillStyle = (isTeal || isRed) ? "#ffffff" : "#0d1117";
    ctx.fillText(label, midX, midY);
  }
  ctx.restore();

  // ── Tactical Threat Overlays ──────────────────────────────────────────────
  // Loss-dominant zones = zones where our own restarts are being turned over
  for (let i = 0; i < forLostCounts.length; i++) {
    const lostZone = forLostCounts[i];
    const retZone  = forRetainedCounts[i];
    const score = computeZoneThreatScore(lostZone.count, 0, retZone.count);
    const level = getThreatLevel(score);
    if (level === "NONE") continue;
    const rect = zonePixelRect(lostZone.bounds, inner);
    const cx   = rect.x + rect.w / 2;
    const cy   = rect.y + rect.h / 2;
    drawThreatRings(ctx, cx, cy, level);
    const lbl =
      level === "CRITICAL" ? "KICKOUT TRAP" :
      level === "HIGH"     ? "CONCESSION ZONE" :
                             "WATCH";
    drawThreatBadge(ctx, cx, cy - 50, lbl, level);
  }

  // ── Directional Pressure Sweeps ───────────────────────────────────────────
  {
    let bestIdx = -1, bestScore = 0;
    for (let i = 0; i < forLostCounts.length; i++) {
      const s = computeZoneThreatScore(forLostCounts[i].count, 0, forRetainedCounts[i].count);
      if (s > bestScore) { bestScore = s; bestIdx = i; }
    }
    if (bestIdx >= 0 && getThreatLevel(bestScore) !== "NONE") {
      const rect      = zonePixelRect(forLostCounts[bestIdx].bounds, inner);
      const cx        = rect.x + rect.w / 2;
      const cy        = rect.y + rect.h / 2;
      const intensity = Math.min(bestScore / 10, 1.0);
      drawDirectionalPressureSweep(ctx, cx + rect.w * 0.40, cy - rect.h * 0.24, cx - rect.w * 0.08, cy, intensity, "PRESSURE_INWARD");
      if (getThreatLevel(bestScore) === "CRITICAL") {
        drawDirectionalPressureSweep(ctx, cx - rect.w * 0.36, cy + rect.h * 0.24, cx, cy, intensity * 0.65, "PRESSURE_COLLAPSE");
      }
    }
  }

  // ── Right-side legend ─────────────────────────────────────────────────────
  const lx = CANVAS_W - 158;
  let ly = 90;
  ctx.save();
  ctx.textBaseline = "middle";
  ctx.textAlign    = "left";
  ctx.font         = "15px sans-serif";
  ctx.fillStyle = "#64748b";
  ctx.fillText("LEGEND", lx, ly); ly += 26;
  ctx.fillStyle = "rgba(20,184,166,0.88)";
  ctx.fillRect(lx, ly - 8, 16, 16);
  ctx.fillStyle = "#cbd5e1";
  ctx.fillText("We won", lx + 22, ly); ly += 26;
  ctx.fillStyle = "rgba(248,113,113,0.88)";
  ctx.fillRect(lx, ly - 8, 16, 16);
  ctx.fillStyle = "#cbd5e1";
  ctx.fillText("They won", lx + 22, ly); ly += 26;
  ctx.fillStyle = "rgba(251,191,36,0.88)";
  ctx.fillRect(lx, ly - 8, 16, 16);
  ctx.fillStyle = "#cbd5e1";
  ctx.fillText("Contested", lx + 22, ly);
  ctx.restore();

  // ── Bottom callout strip ──────────────────────────────────────────────────
  const totalRetained = forRetainedEvts.length;
  const totalLost     = forLostEvts.length;
  const totalKO       = forOwnedEvts.length;
  const retainedPct   = totalKO > 0 ? Math.round((totalRetained / totalKO) * 100) : 0;
  const retainedHot   = pdfZoneHotspots(forRetainedEvts, homeAttackingDirection)[0];
  const lostHot       = pdfZoneHotspots(forLostEvts, homeAttackingDirection)[0];

  const facts: string[] = [];
  if (totalKO > 0) facts.push(`${truncTeam(homeTeam, 14)} ${restartTermLC}: ${totalRetained}W · ${totalLost}L (${retainedPct}% retained)`);
  if (retainedHot) facts.push(`Best zone: ${retainedHot.label}`);
  if (lostHot)     facts.push(`Conceded most: ${lostHot.label}`);
  if (facts.length === 0) facts.push(`No ${restartTermLC} data recorded.`);

  drawHtCalloutStrip(ctx, facts, ["#14b8a6", "#14b8a6", "#ef4444"]);
  drawEventCountFooter(ctx, forOwnedEvts.length);
  return canvas;
}

// ─── p.4 Opposition Restart Platform ─────────────────────────────────────────
/**
 * Opposition Restart Platform — "What are they trying to do on restarts?"
 * Amber = zones they won; teal = zones we won (our pressure on their kickouts).
 * Badge: `${oppCount}W / ${forCount}L` (THEIR wins / THEIR losses = OUR wins on their ball).
 * Threat: OPP-dominant zones = their kickout weapon.
 */
function makeOppRestartPlatformPage(
  events: readonly PdfExportEvent[],
  sport: PitchSport,
  homeTeam: string,
  awayTeam: string,
  pageNum: number,
  totalPages: number,
  homeAttackingDirection: AttackingDirection = "RIGHT",
): HTMLCanvasElement {
  const canvas = document.createElement("canvas");
  canvas.width  = CANVAS_W;
  canvas.height = CANVAS_H;
  const ctx = canvas.getContext("2d");
  if (!ctx) return canvas;

  const restartTitle = isPuck(sport) ? "Opposition Puckout Platform" : "Opposition Kickout Platform";
  const restartTermLC = isPuck(sport) ? "puckouts" : "kickouts";
  fillDarkBg(ctx);
  drawTopAccentBar(ctx);
  drawPageHeader(ctx, restartTitle, `${homeTeam} v ${awayTeam}`, pageNum, totalPages);

  // ── Ownership helpers (V1.2+ explicit; legacy fallback = teamSide) ─────────
  const getOwnerOpp = resolveRestartOwner;
  const getWinnerOpp = (e: PdfExportEvent): "FOR" | "OPP" =>
    e.kind === "KICKOUT_WON"
      ? e.teamSide as "FOR" | "OPP"
      : e.teamSide === "FOR" ? "OPP" : "FOR";

  // ── Event subsets — OPP-owned restarts only ───────────────────────────────
  const oppOwnedEvts    = events.filter(
    (e) => PDF_KIND_SETS.KICKOUTS.has(e.kind) && getOwnerOpp(e) === "OPP",
  );
  const oppRetainedEvts = oppOwnedEvts.filter((e) => getWinnerOpp(e) === "OPP");
  const oppLostEvts     = oppOwnedEvts.filter((e) => getWinnerOpp(e) !== "OPP");

  // ── Pitch + zone colour overlays ──────────────────────────────────────────
  const inner = renderPitch(ctx, sport, HT_PITCH_AREA);

  const oppRetainedCounts = pdfZoneCounts(oppRetainedEvts, homeAttackingDirection);
  const oppLostCounts     = pdfZoneCounts(oppLostEvts, homeAttackingDirection);

  for (let i = 0; i < oppRetainedCounts.length; i++) {
    const retZone  = oppRetainedCounts[i];
    const lostZone = oppLostCounts[i];
    const total    = retZone.count + lostZone.count;
    if (total === 0) continue;
    const rect      = zonePixelRect(retZone.bounds, inner);
    const diff      = retZone.count - lostZone.count;
    const intensity = Math.min(total / 4, 1);
    if (diff > 1) {
      // They dominate — amber danger
      ctx.fillStyle = `rgba(245,158,11,${(0.20 + intensity * 0.38).toFixed(2)})`;
    } else if (diff < -1) {
      // We win here — teal (our pressure working)
      ctx.fillStyle = `rgba(20,184,166,${(0.20 + intensity * 0.38).toFixed(2)})`;
    } else {
      ctx.fillStyle = "rgba(251,191,36,0.22)";
    }
    ctx.fillRect(rect.x, rect.y, rect.w, rect.h);
  }

  // ── Event markers — opp restarts only ────────────────────────────────────
  renderHtMarkers(ctx, oppOwnedEvts, inner);

  // ── Zone badge pills ──────────────────────────────────────────────────────
  ctx.save();
  ctx.textBaseline = "middle";
  ctx.textAlign    = "center";
  ctx.font         = "bold 14px sans-serif";

  for (let i = 0; i < oppRetainedCounts.length; i++) {
    const retZone  = oppRetainedCounts[i];
    const lostZone = oppLostCounts[i];
    const total    = retZone.count + lostZone.count;
    if (total === 0) continue;
    const rect    = zonePixelRect(retZone.bounds, inner);
    const midX    = rect.x + rect.w / 2;
    const midY    = rect.y + rect.h / 2;
    // THEIR wins / THEIR losses (= our wins on their ball)
    const label   = `${retZone.count}W / ${lostZone.count}L`;
    const tw      = ctx.measureText(label).width + 16;
    const isAmber = retZone.count > lostZone.count;
    const isTeal  = lostZone.count > retZone.count;
    ctx.fillStyle = isAmber ? "rgba(245,158,11,0.88)"
                 : isTeal  ? "rgba(20,184,166,0.88)"
                 :            "rgba(251,191,36,0.88)";
    ctx.fillRect(midX - tw / 2, midY - 12, tw, 24);
    ctx.fillStyle = isAmber ? "#0d1117" : "#ffffff";
    ctx.fillText(label, midX, midY);
  }
  ctx.restore();

  // ── Tactical Threat Overlays ──────────────────────────────────────────────
  // OPP-retention-dominant zones = their kickout weapon
  for (let i = 0; i < oppRetainedCounts.length; i++) {
    const retZone  = oppRetainedCounts[i];
    const lostZone = oppLostCounts[i];
    const score = computeZoneThreatScore(retZone.count, 0, lostZone.count);
    const level = getThreatLevel(score);
    if (level === "NONE") continue;
    const rect = zonePixelRect(retZone.bounds, inner);
    const cx   = rect.x + rect.w / 2;
    const cy   = rect.y + rect.h / 2;
    drawThreatRings(ctx, cx, cy, level);
    const lbl =
      level === "CRITICAL" ? "THEIR ZONE" :
      level === "HIGH"     ? "DANGER RESTART" :
                             "WATCH";
    drawThreatBadge(ctx, cx, cy - 50, lbl, level);
  }

  // ── Directional Pressure Sweeps ───────────────────────────────────────────
  {
    let bestIdx = -1, bestScore = 0;
    for (let i = 0; i < oppRetainedCounts.length; i++) {
      const s = computeZoneThreatScore(oppRetainedCounts[i].count, 0, oppLostCounts[i].count);
      if (s > bestScore) { bestScore = s; bestIdx = i; }
    }
    if (bestIdx >= 0 && getThreatLevel(bestScore) !== "NONE") {
      const rect      = zonePixelRect(oppRetainedCounts[bestIdx].bounds, inner);
      const cx        = rect.x + rect.w / 2;
      const cy        = rect.y + rect.h / 2;
      const intensity = Math.min(bestScore / 10, 1.0);
      // OPP sweeping possession in this zone
      drawDirectionalPressureSweep(ctx, cx + rect.w * 0.40, cy - rect.h * 0.24, cx - rect.w * 0.08, cy, intensity, "PRESSURE_INWARD");
      if (getThreatLevel(bestScore) === "CRITICAL") {
        drawDirectionalPressureSweep(ctx, cx - rect.w * 0.36, cy + rect.h * 0.24, cx, cy, intensity * 0.65, "PRESSURE_COLLAPSE");
      }
    }
  }

  // ── Right-side legend ─────────────────────────────────────────────────────
  const lx = CANVAS_W - 158;
  let ly = 90;
  ctx.save();
  ctx.textBaseline = "middle";
  ctx.textAlign    = "left";
  ctx.font         = "15px sans-serif";
  ctx.fillStyle = "#64748b";
  ctx.fillText("LEGEND", lx, ly); ly += 26;
  ctx.fillStyle = "rgba(245,158,11,0.88)";
  ctx.fillRect(lx, ly - 8, 16, 16);
  ctx.fillStyle = "#cbd5e1";
  ctx.fillText("They won", lx + 22, ly); ly += 26;
  ctx.fillStyle = "rgba(20,184,166,0.88)";
  ctx.fillRect(lx, ly - 8, 16, 16);
  ctx.fillStyle = "#cbd5e1";
  ctx.fillText("We won", lx + 22, ly); ly += 26;
  ctx.fillStyle = "rgba(251,191,36,0.88)";
  ctx.fillRect(lx, ly - 8, 16, 16);
  ctx.fillStyle = "#cbd5e1";
  ctx.fillText("Contested", lx + 22, ly);
  ctx.restore();

  // ── Bottom callout strip ──────────────────────────────────────────────────
  const totalOppRetained = oppRetainedEvts.length;
  const totalOppLost     = oppLostEvts.length;
  const totalKO          = oppOwnedEvts.length;
  const oppPct           = totalKO > 0 ? Math.round((totalOppRetained / totalKO) * 100) : 0;
  const oppHot           = pdfZoneHotspots(oppRetainedEvts, homeAttackingDirection)[0];
  const pressureHot      = pdfZoneHotspots(oppLostEvts, homeAttackingDirection)[0];

  const facts: string[] = [];
  if (totalKO > 0) facts.push(`${truncTeam(awayTeam, 14)} ${restartTermLC}: ${totalOppRetained}W · ${totalOppLost}L (${oppPct}% retained)`);
  if (oppHot)      facts.push(`${truncTeam(awayTeam, 14)} best zone: ${oppHot.label}`);
  if (pressureHot) facts.push(`${truncTeam(homeTeam, 14)} pressure zone: ${pressureHot.label}`);
  if (facts.length === 0) facts.push(`No ${restartTermLC} data recorded.`);

  drawHtCalloutStrip(ctx, facts, ["#ef4444", "#ef4444", "#14b8a6"]);
  drawEventCountFooter(ctx, oppOwnedEvts.length);
  return canvas;
}

// ─── Comparison callout strip ─────────────────────────────────────────────────
/**
 * Two-panel callout strip for pages that compare two sides directly.
 * Each panel renders a heading (accent-coloured) followed by up to 3 detail lines.
 * Drop-in companion to drawHtCalloutStrip; shares the same strip geometry.
 */
function drawTwoColumnHtStrip(
  ctx: CanvasRenderingContext2D,
  left: { heading: string; lines: readonly string[]; color: string },
  right: { heading: string; lines: readonly string[]; color: string },
): void {
  ctx.save();

  // Separator line — matches drawHtCalloutStrip
  ctx.strokeStyle = "#1e293b";
  ctx.lineWidth   = 2;
  ctx.beginPath();
  ctx.moveTo(24, HT_STRIP_TOP);
  ctx.lineTo(CANVAS_W - 24, HT_STRIP_TOP);
  ctx.stroke();

  const STRIP_X  = 24;
  const STRIP_W  = CANVAS_W - 48;          // 1872 px
  const GAP      = 20;
  const panelW   = Math.floor((STRIP_W - GAP) / 2);
  const panelY   = HT_STRIP_TOP + 10;
  const panelH   = HT_STRIP_H - 18 - HT_STRIP_FOOTER_RESERVE;
  const ACCENT_W = 8;
  const TEXT_X   = ACCENT_W + 14;

  [left, right].forEach((panel, i) => {
    const px = STRIP_X + i * (panelW + GAP);

    // Panel background
    ctx.fillStyle = "rgba(255,255,255,0.045)";
    ctx.fillRect(px, panelY, panelW, panelH);

    // Left accent block
    ctx.fillStyle = panel.color;
    ctx.fillRect(px, panelY, ACCENT_W, panelH);

    let ty = panelY + 18;

    // Heading (accent colour)
    ctx.font         = "bold 22px sans-serif";
    ctx.fillStyle    = panel.color;
    ctx.textBaseline = "top";
    ctx.textAlign    = "left";
    ctx.fillText(panel.heading, px + TEXT_X, ty);
    ty += 28;

    // Detail lines
    ctx.font      = "24px sans-serif";
    ctx.fillStyle = "#ffffff";
    const MAX_TW  = panelW - TEXT_X - 12;
    for (const line of panel.lines.slice(0, 3)) {
      let display = line;
      if (ctx.measureText(display).width > MAX_TW) {
        while (display.length > 0 && ctx.measureText(display + "…").width > MAX_TW) {
          display = display.slice(0, -1);
        }
        display += "…";
      }
      ctx.fillText(display, px + TEXT_X, ty);
      ty += 28;
    }
  });

  ctx.restore();
}

// ─── p.3 / p.4 Restart Battle ────────────────────────────────────────────────
/**
 * Restart Battle — two side-by-side mini pitches for one half of play.
 * Caller pre-filters events to the desired half before calling.
 *
 * half "1H": "Restart Battle – First Half", attacking direction as-is.
 * half "2H": "Restart Battle – Second Half", direction reversed (teams swap ends).
 *
 * Left pitch = homeTeam restarts · Right pitch = awayTeam restarts.
 * Green circle = retained. Red X = lost. No zone or hotspot interpretation.
 */
function makeRestartBattlePage(
  events: readonly PdfExportEvent[],
  sport: PitchSport,
  homeTeam: string,
  awayTeam: string,
  pageNum: number,
  totalPages: number,
  half: "1H" | "2H",
  homeAttackingDirection: "LEFT" | "RIGHT" = "RIGHT",
): HTMLCanvasElement {
  const canvas = document.createElement("canvas");
  canvas.width  = CANVAS_W;
  canvas.height = CANVAS_H;
  const ctx = canvas.getContext("2d");
  if (!ctx) return canvas;

  const restartTerm   = isPuck(sport) ? "Puckout" : "Kickout";
  const restartTermLC = isPuck(sport) ? "puckouts" : "kickouts";

  fillDarkBg(ctx);
  drawTopAccentBar(ctx);
  const pageTitle = half === "1H" ? "Restart Battle – First Half" : "Restart Battle – Second Half";
  drawPageHeader(ctx, pageTitle, `${homeTeam} v ${awayTeam}`, pageNum, totalPages);

  // ── Ownership & possession helpers ───────────────────────────────────────
  // V1.2+ events carry restartOwner explicitly. Legacy derivation (pre-V1.2):
  //   KICKOUT_CONCEDED → owner = teamSide (they conceded their own restart)
  // Concept 1: who KICKED OUT (took the restart).
  // Legacy single-perspective logging: both KICKOUT_WON and KICKOUT_CONCEDED are
  // logged by the team that kicked out, so teamSide always identifies the kicker.
  // V1.2+ events carry an explicit restartOwner field that takes priority.
  // resolveRestartOwner returns null for "UNKNOWN" owners, which then
  // belong to neither team's restart pitch.
  const getOwner = resolveRestartOwner;

  // Concept 2: who WON POSSESSION from the restart.
  // KICKOUT_WON → the logging team retained/won the ball.
  // KICKOUT_CONCEDED → the OTHER team won the ball.
  const getWinner = (e: PdfExportEvent): "FOR" | "OPP" =>
    e.kind === "KICKOUT_WON"
      ? e.teamSide
      : e.teamSide === "FOR" ? "OPP" : "FOR";

  const homeRestarts = events.filter((e) => PDF_KIND_SETS.KICKOUTS.has(e.kind) && getOwner(e) === "FOR");
  const awayRestarts = events.filter((e) => PDF_KIND_SETS.KICKOUTS.has(e.kind) && getOwner(e) === "OPP");
  const unknownOwnerRestarts = events.filter((e) => PDF_KIND_SETS.KICKOUTS.has(e.kind) && getOwner(e) === null).length;
  const noOwnRestartsLine = unknownOwnerRestarts > 0 ? "Restart taker not recorded" : `No ${restartTermLC} logged`;
  const homeRetained = homeRestarts.filter((e) => getWinner(e) === "FOR");
  const homeLost     = homeRestarts.filter((e) => getWinner(e) !== "FOR");
  const awayRetained = awayRestarts.filter((e) => getWinner(e) === "OPP");
  const awayLost     = awayRestarts.filter((e) => getWinner(e) !== "OPP");

  // ── Layout: two equal mini-pitches ────────────────────────────────────────
  const BAND_H    = 72;
  const BAND_Y    = 80;
  const PITCH_TOP = BAND_Y + BAND_H + 4;
  const PITCH_H   = HT_STRIP_TOP - PITCH_TOP - 8;
  const GAP_H     = 24;
  const HALF_W    = (CANVAS_W - 3 * GAP_H) / 2; // 924
  const leftArea  = { x: GAP_H,               y: PITCH_TOP, w: HALF_W, h: PITCH_H };
  const rightArea = { x: GAP_H + HALF_W + GAP_H, y: PITCH_TOP, w: HALF_W, h: PITCH_H };

  // Teams swap ends at half-time — reverse direction for second half
  const effHomeDir   = half === "2H"
    ? (homeAttackingDirection === "LEFT" ? "RIGHT" : "LEFT")
    : homeAttackingDirection;
  const homeDirArrow = effHomeDir === "RIGHT" ? "Attacking →" : "← Attacking";
  const awayDirArrow = effHomeDir === "RIGHT" ? "← Attacking" : "Attacking →";
  const halfLabel    = half === "1H" ? "1st Half" : "2nd Half";

  ctx.save();
  ctx.textAlign    = "center";
  ctx.textBaseline = "middle";

  ctx.fillStyle   = "rgba(34,197,94,0.12)";
  ctx.fillRect(leftArea.x, BAND_Y, leftArea.w, BAND_H);
  ctx.strokeStyle = "rgba(34,197,94,0.45)";
  ctx.lineWidth   = 1.5;
  ctx.strokeRect(leftArea.x + 0.75, BAND_Y + 0.75, leftArea.w - 1.5, BAND_H - 1.5);
  const leftCX = leftArea.x + leftArea.w / 2;
  ctx.font = "13px sans-serif"; ctx.fillStyle = "#64748b";
  ctx.fillText(halfLabel, leftCX, BAND_Y + 15);
  ctx.font = "bold 18px sans-serif"; ctx.fillStyle = "#4ade80";
  ctx.fillText(`${truncTeam(homeTeam, 20)} ${restartTerm}s`, leftCX, BAND_Y + 38);
  ctx.font = "13px sans-serif"; ctx.fillStyle = "#94a3b8";
  ctx.fillText(homeDirArrow, leftCX, BAND_Y + 59);

  ctx.fillStyle   = "rgba(239,68,68,0.12)";
  ctx.fillRect(rightArea.x, BAND_Y, rightArea.w, BAND_H);
  ctx.strokeStyle = "rgba(239,68,68,0.45)";
  ctx.strokeRect(rightArea.x + 0.75, BAND_Y + 0.75, rightArea.w - 1.5, BAND_H - 1.5);
  const rightCX = rightArea.x + rightArea.w / 2;
  ctx.font = "13px sans-serif"; ctx.fillStyle = "#64748b";
  ctx.fillText(halfLabel, rightCX, BAND_Y + 15);
  ctx.font = "bold 18px sans-serif"; ctx.fillStyle = "#f87171";
  ctx.fillText(`${truncTeam(awayTeam, 20)} ${restartTerm}s`, rightCX, BAND_Y + 38);
  ctx.font = "13px sans-serif"; ctx.fillStyle = "#94a3b8";
  ctx.fillText(awayDirArrow, rightCX, BAND_Y + 59);

  ctx.restore();

  const leftInner  = renderPitch(ctx, sport, leftArea);
  const rightInner = renderPitch(ctx, sport, rightArea);

  // ── Marker: green circle = retained ──────────────────────────────────────
  const drawRetained = (inner: InnerPitch, evts: readonly PdfExportEvent[]) => {
    const r = Math.max(9, inner.w * 0.012);
    ctx.save();
    for (const e of evts) {
      const ex = typeof e.x === "number" ? e.x : e.nx;
      const ey = typeof e.y === "number" ? e.y : e.ny;
      const cx = inner.x + ex * inner.w;
      const cy = inner.y + ey * inner.h;
      ctx.globalAlpha = 0.28;
      ctx.fillStyle = "#000";
      ctx.beginPath(); ctx.arc(cx + 1, cy + 1, r + 1, 0, Math.PI * 2); ctx.fill();
      ctx.globalAlpha = 1;
      ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2);
      ctx.fillStyle = "#22c55e"; ctx.fill();
      ctx.strokeStyle = "#15803d"; ctx.lineWidth = Math.max(1.5, r * 0.18); ctx.stroke();
      ctx.beginPath(); ctx.arc(cx, cy, r * 0.28, 0, Math.PI * 2);
      ctx.fillStyle = "rgba(240,253,244,0.85)"; ctx.fill();
    }
    ctx.restore();
  };

  // ── Marker: red X = lost ──────────────────────────────────────────────────
  const drawLost = (inner: InnerPitch, evts: readonly PdfExportEvent[]) => {
    const r = Math.max(9, inner.w * 0.012);
    ctx.save();
    ctx.lineCap = "round";
    for (const e of evts) {
      const ex = typeof e.x === "number" ? e.x : e.nx;
      const ey = typeof e.y === "number" ? e.y : e.ny;
      const cx = inner.x + ex * inner.w;
      const cy = inner.y + ey * inner.h;
      ctx.globalAlpha = 0.22;
      ctx.fillStyle = "#ef4444";
      ctx.beginPath(); ctx.arc(cx, cy, r + 3, 0, Math.PI * 2); ctx.fill();
      ctx.globalAlpha = 1;
      if (snapshotVisualStyle) {
        drawSnapshotRedX(ctx, cx, cy, r * 0.82 * 1.15, Math.max(2.5, r * 0.35) * 1.25);
        continue;
      }
      ctx.strokeStyle = "#ef4444";
      ctx.lineWidth = Math.max(2.5, r * 0.35);
      const arm = r * 0.82;
      ctx.beginPath(); ctx.moveTo(cx - arm, cy - arm); ctx.lineTo(cx + arm, cy + arm); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(cx + arm, cy - arm); ctx.lineTo(cx - arm, cy + arm); ctx.stroke();
    }
    ctx.restore();
  };

  drawRetained(leftInner, homeRetained);
  drawLost(leftInner, homeLost);
  drawRetained(rightInner, awayRetained);
  drawLost(rightInner, awayLost);

  const homeTotal    = homeRestarts.length;
  const awayTotal    = awayRestarts.length;
  const homeRetCount = homeRetained.length;
  const awayRetCount = awayRetained.length;
  const homePct = homeTotal > 0 ? Math.round((homeRetCount / homeTotal) * 100) : 0;
  const awayPct = awayTotal > 0 ? Math.round((awayRetCount / awayTotal) * 100) : 0;

  drawTwoColumnHtStrip(ctx,
    {
      heading: `${truncTeam(homeTeam, 16)} ${restartTerm}s`,
      lines: [
        homeTotal > 0
          ? `${truncTeam(homeTeam, 14)} retained ${homeRetCount}/${homeTotal} (${homePct}%)`
          : noOwnRestartsLine,
      ],
      color: "#22c55e",
    },
    {
      heading: `${truncTeam(awayTeam, 16)} ${restartTerm}s`,
      lines: [
        awayTotal > 0
          ? `${truncTeam(awayTeam, 14)} retained ${awayRetCount}/${awayTotal} (${awayPct}%)`
          : noOwnRestartsLine,
      ],
      color: "#ef4444",
    },
  );

  drawEventCountFooter(ctx, homeTotal + awayTotal);
  return canvas;
}

// ─── p.4 Turnover & Territory ─────────────────────────────────────────────────
/**
 * Turnover & Territory — pure territorial possession pressure map.
 * Shows WHERE we win and lose the ball, not chain outcomes or scoring outcomes.
 *
 * Event semantics:
 *   wonEvts  = TURNOVER_WON by FOR  → we won possession
 *   lostEvts = TURNOVER_LOST by FOR OR TURNOVER_WON by OPP → they won possession
 *
 * Zone colour:
 *   Teal  = we dominate (wonCount > lostCount + 1)
 *   Red   = they dominate (lostCount > wonCount + 1)
 *   Amber = contested (both sides active ≥ 2)
 *
 * Callouts: "Most Turnovers Won" / "Most Turnovers Lost" name the zone with
 * the most recorded events of that kind — a location fact, not a claim that
 * those turnovers were press-generated (that would require explicit press
 * tagging, which this page does not read).
 */
const TURNOVER_TERRITORY_WON_COLOR  = "#a78bfa";
const TURNOVER_TERRITORY_LOST_COLOR = "#f97316";

/**
 * Defensive / Middle / Attacking thirds for the Turnover & Territory pitch.
 * Bounds come straight from ZONE_MAP_V1_NINE_GRID (the zone engine's own
 * map, via each third's centre-channel zone) so the drawn thirds and the
 * hotspot callouts can never disagree. Listed in home-attacking-RIGHT
 * order; renderTurnoverTerritoryThirds() reflects them for a page on which
 * the home team attacks LEFT.
 */
const TURNOVER_TERRITORY_THIRDS = (["DEFENSIVE", "MIDDLE", "ATTACKING"] as const).map((third) => {
  const zone = ZONE_MAP_V1_NINE_GRID.zones.find((z) => z.id === `${third}_CENTRE`)!;
  return { label: `${third} THIRD`, xMin: zone.bounds.xMin, xMax: zone.bounds.xMax };
});
export const TURNOVER_TERRITORY_THIRD_BOUNDARY_COLOR = "rgba(226,232,240,0.30)";
const TURNOVER_TERRITORY_THIRD_LABEL_COLOR = "rgba(226,232,240,0.50)";

/**
 * Subtle three-third overlay — faint middle-third band, dashed boundaries and
 * small uppercase labels along the top touchline. Drawn before the markers
 * so it never covers them; not a heatmap (no count-driven colour).
 *
 * `pageDir` is the home team's physical attacking direction on this page:
 * RIGHT → DEFENSIVE | MIDDLE | ATTACKING, LEFT → ATTACKING | MIDDLE | DEFENSIVE
 * (each third's bounds reflected), matching the raw physical markers.
 */
function renderTurnoverTerritoryThirds(
  ctx: CanvasRenderingContext2D,
  inner: InnerPitch,
  pageDir: AttackingDirection,
): void {
  const thirds = pageDir === "RIGHT"
    ? TURNOVER_TERRITORY_THIRDS
    : [...TURNOVER_TERRITORY_THIRDS].reverse().map((t) => ({ ...t, xMin: 100 - t.xMax, xMax: 100 - t.xMin }));
  ctx.save();
  thirds.forEach((third, i) => {
    const rect = zonePixelRect({ xMin: third.xMin, xMax: third.xMax, yMin: 0, yMax: 100 }, inner);
    if (i === 1) {
      ctx.fillStyle = "rgba(255,255,255,0.025)";
      ctx.fillRect(rect.x, rect.y, rect.w, rect.h);
    }
    if (i > 0) {
      ctx.strokeStyle = TURNOVER_TERRITORY_THIRD_BOUNDARY_COLOR;
      ctx.lineWidth = 2;
      ctx.setLineDash([10, 8]);
      ctx.beginPath();
      ctx.moveTo(rect.x, rect.y);
      ctx.lineTo(rect.x, rect.y + rect.h);
      ctx.stroke();
    }
    ctx.font = "bold 14px sans-serif";
    ctx.fillStyle = TURNOVER_TERRITORY_THIRD_LABEL_COLOR;
    ctx.textAlign = "center";
    ctx.textBaseline = "top";
    ctx.fillText(third.label, rect.x + rect.w / 2, rect.y + 10);
  });
  ctx.setLineDash([]);
  ctx.restore();
}

/**
 * Turnover & Territory markers — outcome colours, not raw event kind.
 * wonEvts / lostEvts match the Territory Balance card; opposition gains logged
 * as TURNOVER_WON/OPP must render orange, not purple.
 */
function renderTurnoverTerritoryMarkers(
  ctx: CanvasRenderingContext2D,
  wonEvts: readonly PdfExportEvent[],
  lostEvts: readonly PdfExportEvent[],
  inner: InnerPitch,
): void {
  const r = Math.max(9, inner.w * 0.007);

  const drawCircle = (event: PdfExportEvent, fill: string): void => {
    const ex = typeof event.x === "number" ? event.x : event.nx;
    const ey = typeof event.y === "number" ? event.y : event.ny;
    if (ex == null || ey == null || !isFinite(ex) || !isFinite(ey)) return;

    const cx = inner.x + ex * inner.w;
    const cy = inner.y + ey * inner.h;
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.fillStyle = fill;
    ctx.fill();
    ctx.strokeStyle = "rgba(0,0,0,0.70)";
    ctx.lineWidth = 1.8;
    ctx.stroke();
  };

  for (const event of wonEvts) drawCircle(event, TURNOVER_TERRITORY_WON_COLOR);
  for (const event of lostEvts) drawCircle(event, TURNOVER_TERRITORY_LOST_COLOR);
}

/**
 * Turnover & Territory — factual STATISTICS-layer page.
 *
 * Shows only direct turnover-event counts and their recorded locations.
 * Deliberately takes raw `events`, not a MatchReport — there is nothing for
 * a chain/origin figure to attach to. The former "Consequence" panel (which
 * showed chain-origin wonToScore/lostAllowedScore) has been removed; that
 * question belongs to Game Origin Analysis / Full Review, not Snapshot.
 *
 * Markers are plotted at their raw stored physical coordinates. The page's
 * attacking direction — resolveForAttackingDirection(half ?? "1H",
 * homeAttackingDirection) — orients the three-third overlay and the
 * subtitle's attacking-direction arrow. Hotspot callouts stay team-relative
 * (classified per event period by the same resolver), so a dot inside the
 * third labelled ATTACKING is classified Attacking.
 *
 * `half` (FT only) labels the page "First Half" / "Second Half"; the caller
 * pre-filters events to that half. Omitted at HT, which means a first-half
 * page.
 */
export function makeTurnoverTerritoryPage(
  events: readonly PdfExportEvent[],
  sport: PitchSport,
  homeTeam: string,
  awayTeam: string,
  pageNum: number,
  totalPages: number,
  homeAttackingDirection: AttackingDirection = "RIGHT",
  half?: "1H" | "2H",
): HTMLCanvasElement {
  const canvas = document.createElement("canvas");
  canvas.width  = CANVAS_W;
  canvas.height = CANVAS_H;
  const ctx = canvas.getContext("2d");
  if (!ctx) return canvas;

  const pageDir = resolveForAttackingDirection(half ?? "1H", homeAttackingDirection);
  const home = truncTeam(homeTeam, 18);
  const arrow = pageDir === "RIGHT" ? `${home} attacking →` : `← ${home} attacking`;

  fillDarkBg(ctx);
  drawTopAccentBar(ctx);
  const pageTitle = half === "1H"
    ? "Turnover & Territory – First Half"
    : half === "2H"
      ? "Turnover & Territory – Second Half"
      : "Turnover & Territory";
  drawPageHeader(
    ctx,
    pageTitle,
    `${homeTeam} v ${awayTeam} · ${arrow}`,
    pageNum,
    totalPages,
  );

  // ── Event subsets ─────────────────────────────────────────────────────────
  const wonEvts = events.filter(
    (e) => e.kind === "TURNOVER_WON" && e.teamSide === "FOR",
  );
  const lostEvts = events.filter(
    (e) => (e.kind === "TURNOVER_LOST" && e.teamSide === "FOR") ||
           (e.kind === "TURNOVER_WON"  && e.teamSide === "OPP"),
  );

  // ── Pitch ─────────────────────────────────────────────────────────────────
  const inner = renderPitch(ctx, sport, HT_PITCH_AREA);
  renderTurnoverTerritoryThirds(ctx, inner, pageDir);

  // ── Event markers — outcome colours (won = purple · lost = orange) ────────
  // Raw stored physical coordinates.
  renderTurnoverTerritoryMarkers(ctx, wonEvts, lostEvts, inner);

  // ── Right-side legend ─────────────────────────────────────────────────────
  const lx = CANVAS_W - 158;
  let ly = 90;
  ctx.save();
  ctx.textBaseline = "middle";
  ctx.textAlign    = "left";
  ctx.font         = "15px sans-serif";
  ctx.fillStyle    = "#64748b";
  ctx.fillText("LEGEND", lx, ly); ly += 26;
  ctx.fillStyle = "#a78bfa";
  ctx.fillRect(lx, ly - 8, 16, 16);
  ctx.fillStyle = "#cbd5e1";
  ctx.fillText("Turnover Won", lx + 22, ly); ly += 26;
  ctx.fillStyle = "#f97316";
  ctx.fillRect(lx, ly - 8, 16, 16);
  ctx.fillStyle = "#cbd5e1";
  ctx.fillText("Turnover Lost", lx + 22, ly);
  ctx.restore();

  // ── Bottom callout strip — 3 factual panels ──────────────────────────────
  // "Best Press Zone" / "Danger Zone" renamed to plain turnover-location
  // wording: the underlying data is only WHERE a turnover was won or lost,
  // not proof of a press (that requires explicit press tagging, which this
  // page does not read). "Consequence" (chain-origin wonToScore /
  // lostAllowedScore) has been removed — see Game Origin Analysis instead.
  const totalWon  = wonEvts.length;
  const totalLost = lostEvts.length;
  const totalTO   = totalWon + totalLost;
  const wonPct    = totalTO > 0 ? Math.round((totalWon / totalTO) * 100) : 0;
  const wonHot    = pdfZoneHotspots(wonEvts, homeAttackingDirection)[0];
  const lostHot   = pdfZoneHotspots(lostEvts, homeAttackingDirection)[0];

  type StripPanel = { label: string; text: string; accent: string; highlight: boolean };
  const panels: StripPanel[] = [
    {
      label: "Territory Balance",
      text: totalTO > 0 ? `Won ${totalWon} · Lost ${totalLost} (${wonPct}% won)` : "No turnovers recorded",
      accent: totalWon >= totalLost ? "#22c55e" : "#ef4444",
      highlight: false,
    },
    {
      label: "Most Turnovers Won",
      text: wonHot ? wonHot.label : "—",
      accent: "#a78bfa",
      highlight: false,
    },
    {
      label: "Most Turnovers Lost",
      text: lostHot ? lostHot.label : "—",
      accent: "#f97316",
      highlight: false,
    },
  ];

  ctx.save();
  ctx.strokeStyle = "#1e293b";
  ctx.lineWidth   = 2;
  ctx.beginPath();
  ctx.moveTo(24, HT_STRIP_TOP);
  ctx.lineTo(CANVAS_W - 24, HT_STRIP_TOP);
  ctx.stroke();

  const STRIP_X  = 24;
  const STRIP_W  = CANVAS_W - 48;
  const GAP_PX   = 20;
  const panelW   = Math.floor((STRIP_W - GAP_PX * 2) / 3);
  const panelY   = HT_STRIP_TOP + 10;
  const panelH   = HT_STRIP_H - 18 - HT_STRIP_FOOTER_RESERVE;
  const contentH = 15 + 10 + 24;
  const contentY = panelY + Math.floor((panelH - contentH) / 2);

  for (let i = 0; i < panels.length; i++) {
    const pd    = panels[i];
    const px    = STRIP_X + i * (panelW + GAP_PX);
    const bgA   = pd.highlight ? 0.09 : 0.045;
    const acW   = pd.highlight ? 10   : 8;
    const TEXT_X = acW + 14;
    const MAX_TW = panelW - TEXT_X - 12;

    ctx.fillStyle = `rgba(255,255,255,${bgA})`;
    ctx.fillRect(px, panelY, panelW, panelH);

    ctx.fillStyle = pd.accent;
    ctx.fillRect(px, panelY, acW, panelH);

    ctx.font         = "bold 17px sans-serif";
    ctx.fillStyle    = pd.accent;
    ctx.textBaseline = "top";
    ctx.textAlign    = "left";
    ctx.fillText(pd.label, px + TEXT_X, contentY);

    ctx.font      = "bold 27px sans-serif";
    ctx.fillStyle = "#ffffff";
    let display   = pd.text;
    if (ctx.measureText(display).width > MAX_TW) {
      while (display.length > 0 && ctx.measureText(display + "…").width > MAX_TW) {
        display = display.slice(0, -1);
      }
      display += "…";
    }
    ctx.fillText(display, px + TEXT_X, contentY + 15 + 10);
  }
  ctx.restore();
  drawEventCountFooter(ctx, wonEvts.length + lostEvts.length);
  return canvas;
}

// ─── p.6 Tactical Match Summary ───────────────────────────────────────────────
/**
 * Tactical Match Summary — "What are the actual coaching messages?"
 * 2×2 panel layout, no pitch canvas. Content derived from chain analysis.
 *
 * Panels:
 *   Working (green)      — our best tactical platform this period
 *   Danger  (red)        — their most dangerous threat pattern
 *   Match Swing (amber)  — scoring run / period of control context
 *   Watch   (blue)       — the repeating pattern that needs addressing
 *
 * All text is observational — metric-driven, no prescriptive coaching advice.
 */
export function makeHtTacticalSummaryPage(
  events: readonly PdfExportEvent[],
  sport: PitchSport,
  report: MatchReport<PdfExportEvent>,
  homeTeam: string,
  awayTeam: string,
  pageNum: number,
  totalPages: number,
  mode: "FT" | "HT" = "HT",
): HTMLCanvasElement {
  const analysis = report.chain;
  const canvas = document.createElement("canvas");
  canvas.width  = CANVAS_W;
  canvas.height = CANVAS_H;
  const ctx = canvas.getContext("2d");
  if (!ctx) return canvas;

  fillDarkBg(ctx);
  drawTopAccentBar(ctx);
  drawPageHeader(ctx, "Tactical Match Summary", `${homeTeam} v ${awayTeam}`, pageNum, totalPages);

  // ── Layout constants ──────────────────────────────────────────────────────
  const GAP   = 16;
  const P_TOP = 88;
  const P_BOT = HT_STRIP_TOP - 10;             // 890
  const COL_W = Math.floor((CANVAS_W - GAP) / 2);   // 952
  const ROW_H = Math.floor((P_BOT - P_TOP - GAP) / 2); // 393

  // ── Derive panel content from chain analysis ──────────────────────────────
  const patterns = rankChainPatterns(analysis, mode, homeTeam, awayTeam, report.restartTeams, sport);
  const to = analysis.turnovers;
  const sr = analysis.scoringRuns;

  const forScoreEvts = events.filter(
    (e) => e.teamSide === "FOR" && PDF_KIND_SETS.SCORES.has(e.kind),
  );
  const oppScoreEvts = events.filter(
    (e) => e.teamSide === "OPP" && PDF_KIND_SETS.SCORES.has(e.kind),
  );
  const forShotEvts = events.filter(
    (e) => e.teamSide === "FOR" && PDF_KIND_SETS.SHOTS.has(e.kind),
  );
  const oppShotEvts = events.filter(
    (e) => e.teamSide === "OPP" && PDF_KIND_SETS.SHOTS.has(e.kind),
  );
  const restartShare = viewRestartShare(report);
  const totalForKO   = restartShare.num;
  const totalAllKO   = restartShare.den;
  const koWinPct     = restartShare.pct;
  const forShotEff   = viewShootingConversionPct(report, "FOR");
  const oppShotEff   = viewShootingConversionPct(report, "OPP");
  const turnoverToShot = viewTurnoverWonToShotOnly(report);
  const restartToScore = viewRestartWinsToScore(report);
  const restartLossPunish = viewRestartLossPunishment(report);
  const turnoverToScore = viewTurnoverWinsToScore(report);
  const turnoverLossPunish = viewTurnoverLossPunishment(report);

  // Inline colour helper (mirrors cpHex inside makeChainPressurePage)
  function summaryPatternHex(kind: ChainPressureKind, headline?: string): string {
    if (kind === "DANGER_CHAIN")     return headline === "Turnover Loss → Score" ? "#f59e0b" : "#ef4444";
    if (kind === "CHAIN_WEAPON")     return "#22c55e";
    if (kind === "PRESSURE_PATTERN") return "#f59e0b";
    return "#818cf8";
  }

  // ── Build panel bullet items ──────────────────────────────────────────────
  const workingItems: string[] = [];
  const dangerItems:  string[] = [];
  const swingItems:   string[] = [];
  const watchItems:   string[] = [];

  const restartOriginWorking = fmtRestartOriginScoredFor(report.chain, sport);
  const restartOriginDanger = fmtRestartOriginConcededFor(report.chain, sport);
  const turnoverOriginWorking = fmtTurnoverOriginScoredFor(report.chain, sport);
  const turnoverOriginDanger = fmtTurnoverOriginConcededFor(report.chain, sport);
  const home = truncTeam(homeTeam, 18);
  const away = truncTeam(awayTeam, 18);

  // Working — verified platforms from restart / turnover / shooting pages
  if (restartToScore.num > 0) {
    workingItems.push(`${home} Restart Origin: ${restartOriginWorking}`);
  }
  if (totalAllKO > 0) {
    workingItems.push(`${home} Restart Share: ${koWinPct}% (${totalForKO} of ${totalAllKO})`);
  }
  if (forShotEvts.length >= 3) {
    workingItems.push(`${home} score conversion: ${forShotEff}%`);
  }
  if (turnoverToScore.num > 0) {
    workingItems.push(`${home} Turnover Origin: ${turnoverOriginWorking}`);
  }
  const weaponPattern = patterns.find((p) => p.kind === "CHAIN_WEAPON");
  if (weaponPattern && workingItems.length < 4) {
    workingItems.push(xRestartStr(weaponPattern.observation, sport));
  }
  if (workingItems.length === 0) {
    if (forScoreEvts.length > 0) {
      workingItems.push(`${home}: ${forScoreEvts.length} score${forScoreEvts.length !== 1 ? "s" : ""} logged`);
    } else {
      workingItems.push(`${home}: no scored events logged`);
    }
  }

  // Danger — verified opposition threat metrics
  const dangerPattern = patterns.find((p) => p.kind === "DANGER_CHAIN");
  if (dangerPattern) {
    dangerItems.push(xRestartStr(dangerPattern.observation, sport));
  }
  if (restartLossPunish.num > 0) {
    dangerItems.push(`${away} Restart Origin conceded: ${restartOriginDanger}`);
  }
  if (oppShotEvts.length >= 3 && dangerItems.length < 3) {
    dangerItems.push(`${away} score conversion: ${oppShotEff}%`);
  }
  if (turnoverLossPunish.num > 0 && dangerItems.length < 4) {
    dangerItems.push(`${away} Turnover Origin conceded: ${turnoverOriginDanger}`);
  }
  if (dangerItems.length === 0) {
    if (oppScoreEvts.length > 0) {
      dangerItems.push(`${away}: ${oppScoreEvts.length} score${oppScoreEvts.length !== 1 ? "s" : ""} logged`);
    } else {
      dangerItems.push(`${away}: no scored events logged`);
    }
  }

  // Match Swing — scoring run metrics from Scoring Momentum page
  if (sr.maxConsecutiveFor >= 2) {
    swingItems.push(`${home} longest unanswered run: ${sr.maxConsecutiveFor} consecutive scores`);
  }
  if (sr.maxConsecutiveOpp >= 2) {
    swingItems.push(`${away} longest unanswered run: ${sr.maxConsecutiveOpp} consecutive scores`);
  }
  if (swingItems.length === 0) {
    const forTotal = forScoreEvts.length;
    const oppTotal = oppScoreEvts.length;
    if (forTotal > 0 || oppTotal > 0) {
      swingItems.push(`${home}: ${forTotal} score${forTotal !== 1 ? "s" : ""} · ${away}: ${oppTotal} score${oppTotal !== 1 ? "s" : ""}`);
    } else {
      swingItems.push("No scoring runs of 2+ consecutive scores");
    }
  }

  // Watch — ranked pressure patterns and share metrics
  const pressurePattern = patterns.find(
    (p) => p.kind === "PRESSURE_PATTERN" || p.kind === "WASTED_CHAIN",
  );
  if (pressurePattern) {
    watchItems.push(xRestartStr(pressurePattern.observation, sport));
  }
  if (totalAllKO > 0 && koWinPct < 50 && watchItems.length < 2) {
    watchItems.push(`${home} Restart Share: ${koWinPct}% (${totalForKO} of ${totalAllKO})`);
  }
  if (to.won >= 3 && watchItems.length < 3) {
    // Matches the sibling metric's exact wording (Turnover Chain Analysis's
    // "Turnover wins → shot, no score" row) — turnoverToShot is the missed-
    // shot population, not "any shot"; the label must say so precisely.
    watchItems.push(`${home} turnover wins → shot, no score: ${pctLabel(turnoverToShot)} (${turnoverToShot.num} of ${turnoverToShot.den})`);
  }
  if (watchItems.length === 0) {
    if (patterns.length > 0) {
      watchItems.push(`${patterns.length} possession pattern${patterns.length !== 1 ? "s" : ""} ranked`);
    } else {
      watchItems.push("No possession patterns ranked");
    }
  }

  // ── Panel definitions ─────────────────────────────────────────────────────
  type SummaryPanel = {
    title: string;
    color: string;
    rgb: string;
    items: string[];
    x: number;
    y: number;
  };

  const panels: SummaryPanel[] = [
    {
      title: "WORKING",
      color: "#22c55e",
      rgb:   "34,197,94",
      items: workingItems,
      x: 0,
      y: P_TOP,
    },
    {
      title: "DANGER",
      color: "#ef4444",
      rgb:   "239,68,68",
      items: dangerItems,
      x: COL_W + GAP,
      y: P_TOP,
    },
    {
      title: "MATCH SWING",
      color: "#f59e0b",
      rgb:   "245,158,11",
      items: swingItems,
      x: 0,
      y: P_TOP + ROW_H + GAP,
    },
    {
      title: "WATCH",
      color: "#60a5fa",
      rgb:   "96,165,250",
      items: watchItems,
      x: COL_W + GAP,
      y: P_TOP + ROW_H + GAP,
    },
  ];

  // ── Draw panels ───────────────────────────────────────────────────────────
  ctx.save();
  for (const panel of panels) {
    const px = panel.x;
    const py = panel.y;

    // Panel background
    ctx.fillStyle = `rgba(${panel.rgb},0.07)`;
    ctx.fillRect(px, py, COL_W, ROW_H);

    // 8px left accent bar
    ctx.fillStyle = panel.color;
    ctx.fillRect(px, py, 8, ROW_H);

    // Section title
    ctx.font         = "bold 24px sans-serif";
    ctx.fillStyle    = panel.color;
    ctx.textBaseline = "top";
    ctx.textAlign    = "left";
    ctx.fillText(panel.title, px + 24, py + 14);

    // Separator line under title
    ctx.strokeStyle = `rgba(${panel.rgb},0.30)`;
    ctx.lineWidth   = 1;
    ctx.beginPath();
    ctx.moveTo(px + 24, py + 46);
    ctx.lineTo(px + COL_W - 16, py + 46);
    ctx.stroke();

    // Bullet items — up to 4, wrapped to two lines when needed
    ctx.font         = "20px sans-serif";
    ctx.fillStyle    = "#cbd5e1";
    ctx.textBaseline = "top";
    const MAX_ITEM_W  = COL_W - 50;
    const itemsToShow = panel.items.slice(0, 4);
    let itemY = py + 66;
    itemsToShow.forEach((item) => {
      // Bullet dot
      ctx.fillStyle = `rgba(${panel.rgb},0.60)`;
      ctx.beginPath();
      ctx.arc(px + 32, itemY + 10, 4, 0, Math.PI * 2);
      ctx.fill();
      // Item text — wrap to two lines, ellipsis on overflow
      ctx.fillStyle = "#cbd5e1";
      let lines = wrapText(ctx, item, MAX_ITEM_W);
      if (lines.length > 2) {
        lines = lines.slice(0, 2);
        let last = lines[1];
        while (last.length > 0 && ctx.measureText(last + "…").width > MAX_ITEM_W) {
          last = last.slice(0, -1);
        }
        lines[1] = last + "…";
      }
      lines.forEach((line, li) => {
        ctx.fillText(line, px + 44, itemY + li * 24);
      });
      itemY += Math.max(56, lines.length * 24 + 16);
    });
  }
  ctx.restore();

  // ── Bottom callout strip ──────────────────────────────────────────────────
  const summaryFacts: string[]  = [];
  const summaryColors: string[] = [];

  const forFinal  = scoreFromEvents(forScoreEvts);
  const oppFinal  = scoreFromEvents(oppScoreEvts);
  const scoreDiff = forFinal.total - oppFinal.total;

  summaryFacts.push(
    `${home} ${fmtScore(forFinal)} v ${away} ${fmtScore(oppFinal)} — ${
      scoreDiff > 0 ? `${home} won by ${scoreDiff}`
      : scoreDiff < 0 ? `${away} won by ${Math.abs(scoreDiff)}`
      : "draw"
    }`,
  );
  summaryColors.push("#94a3b8");

  if (patterns.length > 0) {
    summaryFacts.push(`${patterns.length} chain pattern${patterns.length !== 1 ? "s" : ""} ranked`);
    summaryColors.push(summaryPatternHex(patterns[0].kind, patterns[0].headline));
  }

  if (totalAllKO > 0) {
    summaryFacts.push(`${home} Restart Share: ${koWinPct}% (${totalForKO} of ${totalAllKO})`);
    summaryColors.push(koWinPct >= 50 ? "#22d3ee" : "#f59e0b");
  }

  drawHtCalloutStrip(ctx, summaryFacts, summaryColors);
  drawEventCountFooter(ctx, analysis.totalEventsAnalysed);
  return canvas;
}

// ─── Scoring Breakdown page (Part 1 — Match Facts) ────────────────────────────
/**
 * Scoring Breakdown — "How was the score recorded?"
 *
 * PROVENANCE: match-fact only. Every row comes from
 * buildDirectScoringBreakdown(), which classifies each score using only its
 * own event-source tag (isPlacedScore/eventSource) — never chain/origin
 * attribution. Row nets sum to the final margin; every score appears in
 * exactly one row. This replaces the old mixed "Where the Points Went" page,
 * which reclassified some From Play scores as restart/turnover "wins" using
 * chain-origin clocks — that reclassification now lives on its own page,
 * Scoring Possession Origins (Part 3), and is never mixed back in here.
 */
export function buildScoringBreakdownRows(
  breakdown: DirectScoringBreakdown,
): ProvenanceRow[] {
  return breakdown.rows.map((row) => ({ label: row.label, provenance: "match-fact" as const }));
}

/** Pre-Phase-3 (16:9) layout — no longer used by the Full Review; kept for comparison until owner sign-off. */
export function makeScoringBreakdownPage(
  events: readonly PdfExportEvent[],
  homeTeam: string,
  awayTeam: string,
  pageNum: number,
  totalPages: number,
): HTMLCanvasElement {
  const canvas = document.createElement("canvas");
  canvas.width  = CANVAS_W;
  canvas.height = CANVAS_H;
  const ctx = canvas.getContext("2d");
  if (!ctx) return canvas;

  const breakdown = buildDirectScoringBreakdown(events);

  fillDarkBg(ctx);
  drawTopAccentBar(ctx);
  drawPageHeader(ctx, "Scoring Breakdown", `${homeTeam} v ${awayTeam}`, pageNum, totalPages);
  ctx.save();
  ctx.fillStyle = "#94a3b8";
  ctx.font = "italic 20px sans-serif";
  ctx.textBaseline = "middle";
  ctx.textAlign = "left";
  ctx.fillText("How was the score recorded? Direct event classification only — no restart or turnover attribution.", 24, 96);
  ctx.restore();

  // ── The Margin ─────────────────────────────────────────────────────────────
  ctx.textAlign    = "center";
  ctx.textBaseline = "middle";
  ctx.fillStyle    = "#f8fafc";
  {
    const scoreLine =
      `${truncTeam(homeTeam, 20)}  ${fmtScoreLine(breakdown.forScore)}   v   ${fmtScoreLine(breakdown.oppScore)}  ${truncTeam(awayTeam, 20)}`;
    setFittedFont(ctx, scoreLine, CANVAS_W - 96, 52, 40, "bold");
    ctx.fillText(scoreLine, CANVAS_W / 2, 168);
  }
  ctx.fillStyle = breakdown.margin > 0 ? "#4ade80" : breakdown.margin < 0 ? "#f87171" : "#94a3b8";
  ctx.font      = "bold 36px sans-serif";
  ctx.fillText(fmtMarginLabel(breakdown.margin, homeTeam, awayTeam), CANVAS_W / 2, 230);

  // ── The Table ──────────────────────────────────────────────────────────────
  // Phone readability: rows 62→96px, text 22→32px, header 19→22px.
  const TBL_W    = 1500;
  const TBL_X    = Math.round((CANVAS_W - TBL_W) / 2);
  const COL_SRC  = TBL_X + 24;
  const COL_US   = TBL_X + Math.round(TBL_W * 0.46);
  const COL_THEM = TBL_X + Math.round(TBL_W * 0.70);
  const COL_NET  = TBL_X + Math.round(TBL_W * 0.91);
  const HDR_H    = 54;
  const ROW_H    = 96;   // ≤5 rows → table ends by y≈824
  let ty = 290;

  ctx.fillStyle = "rgba(255,255,255,0.07)";
  ctx.fillRect(TBL_X, ty, TBL_W, HDR_H);
  ctx.fillStyle = "#7dd3fc";
  ctx.fillRect(TBL_X, ty, 4, HDR_H);
  ctx.font         = "bold 22px sans-serif";
  ctx.fillStyle    = "#94a3b8";
  ctx.textBaseline = "middle";
  ctx.textAlign    = "left";
  ctx.fillText("SOURCE", COL_SRC, ty + HDR_H / 2);
  ctx.textAlign = "center";
  ctx.fillText(truncTeam(homeTeam, 16).toUpperCase(), COL_US,   ty + HDR_H / 2);
  ctx.fillText(truncTeam(awayTeam, 16).toUpperCase(), COL_THEM, ty + HDR_H / 2);
  ctx.fillText("NET", COL_NET, ty + HDR_H / 2);
  ty += HDR_H;

  breakdown.rows.forEach((row, i) => {
    if (i % 2 === 0) {
      ctx.fillStyle = "rgba(255,255,255,0.025)";
      ctx.fillRect(TBL_X, ty, TBL_W, ROW_H);
    }
    ctx.strokeStyle = "rgba(255,255,255,0.05)";
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(TBL_X, ty + ROW_H);
    ctx.lineTo(TBL_X + TBL_W, ty + ROW_H);
    ctx.stroke();

    const mid = ty + ROW_H / 2;
    ctx.textBaseline = "middle";
    ctx.fillStyle = row.id === "UNATTRIBUTED" ? "#fbbf24" : "#e2e8f0";
    ctx.textAlign = "left";
    setFittedFont(ctx, row.label, COL_US - 190 - COL_SRC, 32, 22, "bold");
    ctx.fillText(row.label, COL_SRC, mid);

    ctx.font      = "32px sans-serif";
    ctx.textAlign = "center";
    ctx.fillStyle = "#e2e8f0";
    ctx.fillText(fmtLedgerSide(row, row.us),   COL_US,   mid);
    ctx.fillText(fmtLedgerSide(row, row.them), COL_THEM, mid);

    ctx.font      = "bold 36px sans-serif";
    ctx.fillStyle = row.net > 0 ? "#4ade80" : row.net < 0 ? "#f87171" : "#94a3b8";
    ctx.fillText(fmtNet(row.net), COL_NET, mid);
    ty += ROW_H;
  });

  // Sum line — the honesty check, printed on the page.
  ty += 24;
  ctx.textAlign = "right";
  ctx.textBaseline = "middle";
  ctx.font = "italic 20px sans-serif";
  ctx.fillStyle = "#94a3b8";
  const rowNetSum = breakdown.rows.reduce((s, r) => s + r.net, 0);
  ctx.fillText(`Source nets sum to the final margin: ${fmtNet(rowNetSum)}`, TBL_X + TBL_W, ty + 12);
  ctx.fillText(
    "Where a scoring possession began is a different question — see Game Origin Analysis (Part 3).",
    TBL_X + TBL_W, ty + 40,
  );

  drawEventCountFooter(ctx, events.filter((e) => !e.id.includes("-instant-score-")).length);
  return canvas;
}

// ─── Scoring Possession Origins page (Part 3 — Game Origin / Chain Analysis) ──
/**
 * Scoring Possession Origins — "Where did the possessions that eventually
 * produced scores begin?"
 *
 * PROVENANCE: chain-origin. Every row comes from
 * viewScoringPossessionOrigins(), which reads only report.chain's kickout
 * and turnover outcome datasets. Not required to reconcile 1:1 with the
 * Scoring Breakdown page (Part 1) — a placed free scored during a
 * restart-origin possession legitimately appears once on each page,
 * answering two different questions. See the Game Origin explanation
 * printed at the top of this page.
 */
function makeScoringPossessionOriginsPage(
  report: MatchReport<PdfExportEvent>,
  homeTeam: string,
  awayTeam: string,
  pageNum: number,
  totalPages: number,
  sport: PitchSport = "gaelic",
): HTMLCanvasElement {
  const canvas = document.createElement("canvas");
  canvas.width  = CANVAS_W;
  canvas.height = CANVAS_H;
  const ctx = canvas.getContext("2d");
  if (!ctx) return canvas;

  fillDarkBg(ctx);
  drawTopAccentBar(ctx);
  drawPageHeader(ctx, "Scoring Possession Origins", `${homeTeam} v ${awayTeam}`, pageNum, totalPages);

  // ── Game Origin explanation — must appear before any origin table ─────────
  ctx.save();
  ctx.fillStyle = "#94a3b8";
  ctx.font = "24px sans-serif";
  ctx.textBaseline = "top";
  ctx.textAlign = "left";
  const explainerLines = wrapText(ctx, xRestartStr(GAME_ORIGIN_EXPLANATION, sport), CANVAS_W - 48);
  let ey = 92;
  explainerLines.forEach((line) => { ctx.fillText(line, 24, ey); ey += 33; });
  ctx.restore();

  const usOrigins   = viewScoringPossessionOrigins(report, "FOR");
  const themOrigins = viewScoringPossessionOrigins(report, "OPP");

  const TBL_W    = 1500;
  const TBL_X    = Math.round((CANVAS_W - TBL_W) / 2);
  const COL_SRC  = TBL_X + 24;
  // Phone readability: team columns spread (were 46% / 70%) so the two long
  // origin breakdowns read as separate cells.
  const COL_US   = TBL_X + Math.round(TBL_W * 0.42);
  const COL_THEM = TBL_X + Math.round(TBL_W * 0.75);
  // Phone readability: rows 68→96px, text 22→28px, header 19→22px.
  const HDR_H    = 54;
  const ROW_H    = 96;
  let ty = ey + 36;

  ctx.fillStyle = "rgba(255,255,255,0.07)";
  ctx.fillRect(TBL_X, ty, TBL_W, HDR_H);
  ctx.fillStyle = "#818cf8";
  ctx.fillRect(TBL_X, ty, 4, HDR_H);
  ctx.font         = "bold 22px sans-serif";
  ctx.fillStyle    = "#94a3b8";
  ctx.textBaseline = "middle";
  ctx.textAlign    = "left";
  ctx.fillText("POSSESSION ORIGIN", COL_SRC, ty + HDR_H / 2);
  ctx.textAlign = "center";
  ctx.fillText(truncTeam(homeTeam, 16).toUpperCase(), COL_US,   ty + HDR_H / 2);
  ctx.fillText(truncTeam(awayTeam, 16).toUpperCase(), COL_THEM, ty + HDR_H / 2);
  ty += HDR_H;

  const rows: Array<{ label: string; us: ScoringBreakdown; them: ScoringBreakdown }> = [
    { label: "Restart-origin scores", us: usOrigins.restartOrigin, them: themOrigins.restartOrigin },
    { label: "Turnover-origin scores", us: usOrigins.turnoverOrigin, them: themOrigins.turnoverOrigin },
  ];

  rows.forEach((row, i) => {
    if (i % 2 === 0) {
      ctx.fillStyle = "rgba(255,255,255,0.025)";
      ctx.fillRect(TBL_X, ty, TBL_W, ROW_H);
    }
    ctx.strokeStyle = "rgba(255,255,255,0.05)";
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(TBL_X, ty + ROW_H);
    ctx.lineTo(TBL_X + TBL_W, ty + ROW_H);
    ctx.stroke();

    const mid = ty + ROW_H / 2;
    ctx.textBaseline = "middle";
    ctx.fillStyle = "#e2e8f0";
    ctx.textAlign = "left";
    setFittedFont(ctx, row.label, COL_US - 200 - COL_SRC, 28, 22, "bold");
    ctx.fillText(row.label, COL_SRC, mid);
    const labelRight = COL_SRC + ctx.measureText(row.label).width;

    ctx.textAlign = "center";
    ctx.fillStyle = "#e2e8f0";
    {
      const usTxt = formatScoringBreakdownOrDash(row.us, sport);
      const themTxt = formatScoringBreakdownOrDash(row.them, sport);
      // Both origin cells share one size so the comparison reads evenly:
      // the largest size (32px down to 18px) at which the two centred cells
      // keep a 48px gap, stay clear of the row label and inside the table.
      let cellPx = 32;
      for (; cellPx > 18; cellPx--) {
        ctx.font = `${cellPx}px sans-serif`;
        const wUs = ctx.measureText(usTxt).width;
        const wThem = ctx.measureText(themTxt).width;
        const clearOfEachOther = wUs / 2 + wThem / 2 + 48 <= COL_THEM - COL_US;
        const insideTable = COL_THEM + wThem / 2 <= TBL_X + TBL_W - 12;
        const clearOfLabel = COL_US - wUs / 2 >= labelRight + 32;
        if (clearOfEachOther && insideTable && clearOfLabel) break;
      }
      ctx.font = `${cellPx}px sans-serif`;
      ctx.fillText(usTxt, COL_US, mid);
      ctx.fillText(themTxt, COL_THEM, mid);
    }
    ty += ROW_H;
  });

  // Bridge footnote — explains, never "reconciles away", the overlap with Part 1.
  ty += 30;
  ctx.textAlign = "left";
  ctx.fillStyle = "#94a3b8";
  ctx.font = "italic 22px sans-serif";
  const bridgeLines = wrapText(
    ctx,
    xRestartStr(
      restartOriginBridgeNote(
        countPlacedRestartOriginScores(report.chain.kickouts.outcomes),
        homeTeam, awayTeam,
      ),
      sport,
    ),
    TBL_W,
  );
  bridgeLines.forEach((line) => { ctx.fillText(line, TBL_X, ty); ty += 30; });
  ty += 12;
  ctx.fillText(
    "Only restart and turnover origins are currently tracked — a score with neither origin has no row here.",
    TBL_X, ty,
  );

  drawEventCountFooter(ctx, report.chain.totalEventsAnalysed);
  return canvas;
}

// ─── p.1 Snapshot Dashboard ────────────────────────────────────────────────────
/**
 * Snapshot Dashboard — "What happened?", readable in seconds.
 *
 * PROVENANCE: every figure comes from SnapshotDashboardModel
 * (src/stats/reporting/snapshotDashboardModel.ts), itself built exclusively
 * from buildTeamSummaryBlock()/viewShootingConversion() — direct event
 * counts, never chain/origin attribution (no report.chain.byRule, no
 * report.ledger row attribution, no report.possessions). This function only
 * ever reads the model, never `report` or `analysis` directly, so there is
 * no way for an origin/chain figure to reach this page without a visible
 * model/type change first.
 *
 * "Our kickouts" / "Their kickouts" are OWN-kickout retention, never
 * Restart Share (see snapshotDashboardModel.ts header comment).
 *
 * No verdict, no tactical language — states what happened, not why.
 */
function fmtDashboardScore(s: { goals: number; points: number; total: number }): string {
  return `${s.goals}-${String(s.points).padStart(2, "0")} (${s.total})`;
}

/** Shared panel chrome (background + accent bar + heading) for the 4 KPI blocks. Returns the y to start content at. */
function dashboardPanelChrome(
  ctx: CanvasRenderingContext2D,
  x: number, y: number, w: number, h: number,
  accent: string, heading: string,
): number {
  ctx.save();
  ctx.fillStyle = "rgba(255,255,255,0.045)";
  ctx.fillRect(x, y, w, h);
  ctx.fillStyle = accent;
  ctx.fillRect(x, y, 6, h);
  ctx.font = "bold 18px sans-serif";
  ctx.fillStyle = "#94a3b8";
  ctx.textAlign = "left";
  ctx.textBaseline = "top";
  ctx.fillText(heading, x + 22, y + 20);
  ctx.restore();
  return y + 58;
}

function drawDashboardShootingPanel(
  ctx: CanvasRenderingContext2D,
  x: number, y: number, w: number, h: number,
  homeTeam: string, awayTeam: string,
  us: SnapshotDashboardTeam["shooting"], them: SnapshotDashboardTeam["shooting"],
): void {
  const contentY = dashboardPanelChrome(ctx, x, y, w, h, "#7dd3fc", "SHOOTING");
  ctx.save();
  ctx.textAlign = "left";
  ctx.textBaseline = "alphabetic";

  ctx.font = "600 19px sans-serif";
  ctx.fillStyle = "#4ade80";
  ctx.fillText(truncTeam(homeTeam, 16), x + 22, contentY + 20);
  ctx.font = "bold 34px sans-serif";
  ctx.fillStyle = "#f8fafc";
  ctx.fillText(us.den > 0 ? `${us.num}/${us.den}` : "0/0", x + 22, contentY + 62);
  ctx.font = "600 22px sans-serif";
  ctx.fillStyle = "#94a3b8";
  ctx.fillText(us.den > 0 ? `${us.pct}%` : "—", x + 22, contentY + 98);

  const row2 = contentY + 160;
  ctx.font = "600 19px sans-serif";
  ctx.fillStyle = "#f87171";
  ctx.fillText(truncTeam(awayTeam, 16), x + 22, row2 + 20);
  ctx.font = "bold 34px sans-serif";
  ctx.fillStyle = "#f8fafc";
  ctx.fillText(them.den > 0 ? `${them.num}/${them.den}` : "0/0", x + 22, row2 + 62);
  ctx.font = "600 22px sans-serif";
  ctx.fillStyle = "#94a3b8";
  ctx.fillText(them.den > 0 ? `${them.pct}%` : "—", x + 22, row2 + 98);
  ctx.restore();
}

function drawDashboardKickoutPanel(
  ctx: CanvasRenderingContext2D,
  x: number, y: number, w: number, h: number,
  heading: string, accent: string,
  kickouts: SnapshotDashboardTeam["ownKickouts"],
  restartOwnerUnknown: number,
): void {
  const contentY = dashboardPanelChrome(ctx, x, y, w, h, accent, heading);
  ctx.save();
  ctx.textAlign = "left";
  ctx.textBaseline = "alphabetic";
  // Restart taker not recorded (historical data): unavailable, not 0/0.
  const unavailable = kickouts.total === 0 && restartOwnerUnknown > 0;
  ctx.font = "bold 44px sans-serif";
  ctx.fillStyle = "#f8fafc";
  ctx.fillText(kickouts.total > 0 ? `${kickouts.retained}/${kickouts.total}` : unavailable ? "—" : "0/0", x + 22, contentY + 40);
  ctx.font = "600 26px sans-serif";
  ctx.fillStyle = accent;
  ctx.fillText(kickouts.total > 0 ? `${kickouts.pct}%` : "—", x + 22, contentY + 92);
  ctx.font = "20px sans-serif";
  ctx.fillStyle = "#94a3b8";
  ctx.fillText(unavailable ? "Restart taker not recorded" : `Lost ${kickouts.lost}/${kickouts.total}`, x + 22, contentY + 136);
  ctx.restore();
}

function drawDashboardTurnoverPanel(
  ctx: CanvasRenderingContext2D,
  x: number, y: number, w: number, h: number,
  turnovers: SnapshotDashboardTeam["turnovers"],
): void {
  const contentY = dashboardPanelChrome(ctx, x, y, w, h, "#a78bfa", "TURNOVERS");
  ctx.save();
  ctx.textAlign = "left";
  ctx.textBaseline = "alphabetic";
  ctx.font = "20px sans-serif";
  ctx.fillStyle = "#94a3b8";
  ctx.fillText("Won", x + 22, contentY + 4);
  ctx.font = "bold 44px sans-serif";
  ctx.fillStyle = "#4ade80";
  ctx.fillText(`${turnovers.won}`, x + 22, contentY + 48);

  ctx.font = "20px sans-serif";
  ctx.fillStyle = "#94a3b8";
  ctx.fillText("Lost", x + 22, contentY + 116);
  ctx.font = "bold 44px sans-serif";
  ctx.fillStyle = "#f87171";
  ctx.fillText(`${turnovers.lost}`, x + 22, contentY + 160);
  ctx.restore();
}

function makeSnapshotDashboardPage(
  model: SnapshotDashboardModel,
  pageNum: number,
  totalPages: number,
  scoreCrests?: PdfScoreCrests,
  sport: PitchSport = "gaelic",
): HTMLCanvasElement {
  const canvas = document.createElement("canvas");
  canvas.width  = CANVAS_W;
  canvas.height = CANVAS_H;
  const ctx = canvas.getContext("2d");
  if (!ctx) return canvas;

  const { homeTeam, awayTeam, us, them } = model;
  const title = model.period === "HT" ? "Half-Time Dashboard" : "Full-Time Dashboard";

  fillDarkBg(ctx);
  drawTopAccentBar(ctx);
  drawPageHeader(ctx, title, `${homeTeam} v ${awayTeam}`, pageNum, totalPages);

  // ── Score block ────────────────────────────────────────────────────────────
  const forCX = 72 + 424;   // 496 — matches makeSummaryPage's column centres
  const oppCX = 1000 + 424; // 1424
  ctx.save();
  ctx.textBaseline = "middle";
  ctx.textAlign = "center";

  ctx.font = "bold 40px sans-serif";
  ctx.fillStyle = "#4ade80";
  ctx.fillText(truncTeam(homeTeam, 22), forCX, 118);
  ctx.fillStyle = "#f87171";
  ctx.fillText(truncTeam(awayTeam, 22), oppCX, 118);

  ctx.font = "bold 60px sans-serif";
  ctx.fillStyle = "#f8fafc";
  ctx.fillText(fmtDashboardScore(us.score), forCX, 190);
  ctx.fillText(fmtDashboardScore(them.score), oppCX, 190);

  ctx.font = "bold 34px sans-serif";
  ctx.fillStyle = "#64748b";
  ctx.fillText("v", Math.round(CANVAS_W / 2), 150);

  ctx.font = "600 24px sans-serif";
  ctx.fillStyle = "#e2e8f0";
  ctx.fillText(snapshotMarginLabel(model), Math.round(CANVAS_W / 2), 244);
  ctx.restore();

  // Club crests beside the scoreline (optional; never throws; draws nothing without a usable crest).
  drawPdfScoreCrests(ctx, scoreCrests, {
    homeCX: forCX,
    awayCX: oppCX,
    home: [{ text: truncTeam(homeTeam, 22), font: "bold 40px sans-serif" }, { text: fmtDashboardScore(us.score), font: "bold 60px sans-serif" }],
    away: [{ text: truncTeam(awayTeam, 22), font: "bold 40px sans-serif" }, { text: fmtDashboardScore(them.score), font: "bold 60px sans-serif" }],
  });

  ctx.save();
  ctx.strokeStyle = "rgba(255,255,255,0.08)";
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(72, 266);
  ctx.lineTo(CANVAS_W - 72, 266);
  ctx.stroke();
  ctx.restore();

  // ── 4 KPI panels — Shooting · Our Kickouts · Their Kickouts · Turnovers ────
  const PAD_X  = 64;
  const GAP    = 24;
  const panelY = 296;
  const panelH = 420;
  const panelW = Math.floor((CANVAS_W - PAD_X * 2 - GAP * 3) / 4);

  drawDashboardShootingPanel(ctx, PAD_X + 0 * (panelW + GAP), panelY, panelW, panelH, homeTeam, awayTeam, us.shooting, them.shooting);
  drawDashboardKickoutPanel(ctx, PAD_X + 1 * (panelW + GAP), panelY, panelW, panelH, `OUR ${koLabelPluralUC(sport)}`, "#4ade80", us.ownKickouts, us.restartOwnerUnknown);
  drawDashboardKickoutPanel(ctx, PAD_X + 2 * (panelW + GAP), panelY, panelW, panelH, `THEIR ${koLabelPluralUC(sport)}`, "#f87171", them.ownKickouts, them.restartOwnerUnknown);
  drawDashboardTurnoverPanel(ctx, PAD_X + 3 * (panelW + GAP), panelY, panelW, panelH, us.turnovers);

  // ── Placed balls — reuses the two-column strip used on Restart Battle ─────
  drawTwoColumnHtStrip(ctx,
    {
      heading: `${truncTeam(homeTeam, 18)} placed balls`,
      lines: [us.placed.attempts > 0 || us.placed.scores > 0 ? `${us.placed.scores}/${us.placed.attempts} scored` : "No placed balls"],
      color: "#4ade80",
    },
    {
      heading: `${truncTeam(awayTeam, 18)} placed balls`,
      lines: [them.placed.attempts > 0 || them.placed.scores > 0 ? `${them.placed.scores}/${them.placed.attempts} scored` : "No placed balls"],
      color: "#f87171",
    },
  );

  drawEventCountFooter(ctx, model.eventCount);
  return canvas;
}

// ─── Snapshot PDF export ──────────────────────────────────────────────────────
//
// Factual coach-facing reports: "what happened" + "where it happened" only.
// No chain/origin attribution (restart-origin score, turnover-origin score,
// chain rate/share, punishment rate) may appear here — those live in Game
// Origin Analysis / Full Review. See snapshotDashboardModel.ts for the
// provenance boundary enforced on page 1.
//
// HT Snapshot (5 pages) — events pre-filtered to period "1H":
//   1. Dashboard              4. Restart Battle – First Half
//   2. Our Shot Profile       5. Turnover & Territory
//   3. Opposition Shot Profile
//
// FT Snapshot (8 pages) — full-match events:
//   1. Dashboard                     5. Restart Battle – Second Half
//   2. Our Shot Profile              6. Turnover & Territory – First Half
//   3. Opposition Shot Profile       7. Turnover & Territory – Second Half
//   4. Restart Battle – First Half   8. Shot & Scoring Efficiency
//
// Chain Patterns, Tactical Match Summary, Where the Points Went / The Ledger
// So Far, Turnover Punishment, Attack Corridors, Restart Escape Routes,
// Opposition Snapshot, and Tactical Match Story are intentionally NOT part
// of Snapshot composition (chain/origin content, or pending ledger-language
// reconciliation). Their builder functions are untouched and still power
// exportReviewPdf (Full Review) where applicable — nothing was deleted.

export async function exportSnapshotPdf(input: SnapshotPdfExportInput): Promise<void> {
  snapshotVisualStyle = true;
  try {
    await exportSnapshotPdfPages(input);
  } finally {
    snapshotVisualStyle = false;
  }
}

async function exportSnapshotPdfPages(input: SnapshotPdfExportInput): Promise<void> {
  const allEvents = normalizeEventsForReporting(input.events);
  const {
    homeTeamName,
    awayTeamName,
    sport = "gaelic",
    snapshotMode,
    targets,
    homeAttackingDirection = "RIGHT",
  } = input;
  // Player-squad data (homeSquadPlayers/awaySquadPlayers) is no longer read
  // here — it was only used by the excluded Ledger/"So Far" page (see the
  // composition comment above). Still present on SnapshotPdfExportInput for
  // other callers; simply unused by this function now.

  const isHT = snapshotMode === "HALF_TIME_SNAPSHOT";
  const hasTargets = hasEnabledTargets(targets);

  // HT: restrict every page to first-half data by pre-filtering events.
  // MatchEventPeriod values are "1H" and "2H".
  const events: readonly PdfExportEvent[] = isHT
    ? allEvents.filter((e) => e.period === "1H")
    : allEvents;

  const home = homeTeamName;
  const away = awayTeamName;

  // Chain analysis scoped to the same event set — H1-only for HT, full for FT.
  // (Restart Battle / Turnover & Territory still consume `report` for their
  // pitch-map layer; the Dashboard consumes only the factual model below.)
  const report = buildMatchReport({
    events,
    homeTeam: home,
    awayTeam: away,
    scope: isHT ? "1H" : "FULL",
  });

  // Factual dashboard model — STATISTICS layer only. See
  // snapshotDashboardModel.ts for the provenance boundary.
  const dashboardModel = buildSnapshotDashboardModel(report, isHT ? "HT" : "FT");

  const TOTAL_PAGES = (isHT ? 5 : 8) + (hasTargets ? 1 : 0);

  const pdf = new jsPDF({ orientation: "landscape", unit: "mm", format: "a4" });
  const PW = 297; // A4 landscape mm
  const PH = 210;

  function addPage(canvas: HTMLCanvasElement, addPageFirst: boolean, pageName?: string, layer?: LayerKind): void {
    if (addPageFirst) pdf.addPage("a4", "landscape");
    // Universal engine-ownership badge — same chips as the full review PDF.
    // Inline placement (as in the Full Review): the chip sits left of the wordmark, never over it.
    if (layer) stampLayerBadge(canvas, layer, "inline");
    try {
      const imgData = canvas.toDataURL("image/jpeg", 0.88);
      pdf.addImage(imgData, "JPEG", 0, 0, PW, PH);
    } catch (err) {
      console.error(
        `Snapshot PDF export failed for page${pageName ? ` "${pageName}"` : ""}`,
        err,
      );
      pdf.setFillColor(13, 17, 23);
      pdf.rect(0, 0, PW, PH, "F");
      pdf.setTextColor(100, 116, 139);
      pdf.setFontSize(12);
      pdf.text("This review page could not be rendered.", PW / 2, PH / 2, { align: "center" });
    }
  }

  if (isHT) {
    // ── HT Snapshot ── 5 pages, factual, first-half events only ───────────────
    //
    // Approved composition: Dashboard → Our Shots → Their Shots →
    // Restart Battle (1H) → Turnover & Territory. No chain/origin content.

    // 1. Dashboard — "What happened in the first half?"
    addPage(
      makeSnapshotDashboardPage(dashboardModel, 1, TOTAL_PAGES, input.scoreCrests, sport),
      false,
      "Dashboard",
      "STATISTICS",
    );

    // 2. Our Shot Profile
    addPage(
      makeOurShotProfilePage(events, report, sport, home, away, 2, TOTAL_PAGES, homeAttackingDirection),
      true,
      "Our Shots",
      "STATISTICS",
    );

    // 3. Opposition Shot Profile
    addPage(
      makeOppShotProfilePage(events, report, sport, home, away, 3, TOTAL_PAGES, homeAttackingDirection),
      true,
      "Their Shots",
      "STATISTICS",
    );

    // 4. Restart Battle – First Half
    addPage(
      makeRestartBattlePage(events, sport, home, away, 4, TOTAL_PAGES, "1H", homeAttackingDirection),
      true,
      "Restart Battle",
      "STATISTICS",
    );

    // 5. Turnover & Territory
    addPage(
      makeTurnoverTerritoryPage(events, sport, home, away, 5, TOTAL_PAGES, homeAttackingDirection),
      true,
      "Turnover & Territory",
      "STATISTICS",
    );
  } else {
    // ── FT Snapshot ── 8 pages, factual, full-match events ────────────────────
    //
    // Approved composition: Dashboard → Our Shots → Their Shots →
    // Restart Battle (1H) → Restart Battle (2H) → Turnover & Territory (1H) →
    // Turnover & Territory (2H) → Shot & Scoring Efficiency. No chain/origin content.

    // 1. Dashboard — "What happened?"
    addPage(
      makeSnapshotDashboardPage(dashboardModel, 1, TOTAL_PAGES, input.scoreCrests, sport),
      false,
      "Dashboard",
      "STATISTICS",
    );

    // 2. Our Shot Profile
    addPage(
      makeOurShotProfilePage(events, report, sport, home, away, 2, TOTAL_PAGES, homeAttackingDirection),
      true,
      "Our Shots",
      "STATISTICS",
    );

    // 3. Opposition Shot Profile
    addPage(
      makeOppShotProfilePage(events, report, sport, home, away, 3, TOTAL_PAGES, homeAttackingDirection),
      true,
      "Their Shots",
      "STATISTICS",
    );

    // 4. Restart Battle – First Half
    addPage(
      makeRestartBattlePage(
        events.filter((e) => e.period === "1H"),
        sport, home, away, 4, TOTAL_PAGES, "1H", homeAttackingDirection,
      ),
      true,
      "Restart Battle – 1st Half",
      "STATISTICS",
    );

    // 5. Restart Battle – Second Half
    addPage(
      makeRestartBattlePage(
        events.filter((e) => e.period === "2H"),
        sport, home, away, 5, TOTAL_PAGES, "2H", homeAttackingDirection,
      ),
      true,
      "Restart Battle – 2nd Half",
      "STATISTICS",
    );

    // 6. Turnover & Territory – First Half
    addPage(
      makeTurnoverTerritoryPage(
        events.filter((e) => e.period === "1H"),
        sport, home, away, 6, TOTAL_PAGES, homeAttackingDirection, "1H",
      ),
      true,
      "Turnover & Territory – 1st Half",
      "STATISTICS",
    );

    // 7. Turnover & Territory – Second Half
    addPage(
      makeTurnoverTerritoryPage(
        events.filter((e) => e.period === "2H"),
        sport, home, away, 7, TOTAL_PAGES, homeAttackingDirection, "2H",
      ),
      true,
      "Turnover & Territory – 2nd Half",
      "STATISTICS",
    );

    // 8. Shot & Scoring Efficiency
    addPage(
      // Original (compact) layout — Snapshot PDFs are outside the readability work.
      makeShotEfficiencyPage(events, report, home, away, 8, TOTAL_PAGES, sport, "compact"),
      true,
      "Shot Efficiency",
      "STATISTICS",
    );
  }

  // Targets card — appended after all snapshot pages when targets are set
  if (hasTargets && targets) {
    const targetPeriod = isHT ? "1H" : "FULL";
    const targetResults = computeTargetResults(targets, allEvents, targetPeriod, sport);
    if (targetResults.length > 0) {
      const tc = buildMatchTargetsCard(
        targetResults, homeTeamName, isHT ? "HT" : "FT", TOTAL_PAGES, TOTAL_PAGES,
      );
      addPage(tc, true, "Performance Against Targets");
    }
  }

  const safeName = (s: string) => s.replace(/\s+/g, "_").replace(/[^a-zA-Z0-9_\-]/g, "");
  const suffix   = isHT ? "ht_snapshot" : "ft_snapshot";
  const filename  = `${safeName(homeTeamName)}_v_${safeName(awayTeamName)}_${suffix}.pdf`;
  pdf.save(filename);
}
