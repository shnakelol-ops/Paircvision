/**
 * outcomeInsightsModel.ts
 *
 * Display model for the four Match Analysis "Outcomes" graphics: Source of
 * Scores, Kickout / Puckout Outcomes, Turnover Outcomes and Possession Free
 * Outcomes.
 *
 * STATISTICS: this module adds no analytical rule. Every figure comes from
 * the same scoped report the HT / FT Dashboard is built from
 * (toEventStatsReportEvents -> buildMatchReport; HT = first-half events and
 * scope "1H", FT = every event and scope "FULL"):
 *   - Source of Scores   : the scoring ledger (every score in exactly one row)
 *   - own kickout figures: restartTeams (the Dashboard's own-kickout metrics)
 *   - outcome categories : the possession-outcomes engine, filed by the
 *                          PR 1 category selector (immediate outcomes only)
 *
 * Pure: no canvas, no DOM, no React. A missing value is "—", never a zero.
 */

import { buildHtFtDashboardView, fileSlug, type DashboardPeriod, type DashboardTeamView, type HtFtDashboardSource, type HtFtDashboardView } from "../pro-tagger/dashboard/htFtDashboardView";
import { getRestartTerm } from "../pro-tagger/pro-tagger-families";
import { toEventStatsReportEvents } from "../pro-tagger/pro-tagger-review-adapter";
import { fmtGP } from "../pro-tagger/pro-tagger-score";
import type { ProTaggerSport } from "../pro-tagger/pro-tagger-session";
import { buildMatchReport } from "../stats/reporting/matchReport";
import type { LedgerRowId } from "../stats/ledger/scoreLedger";
import { categorisePossession, categoryTotal, selectOutcomeInsights, type CategoryCounts, type FamilyOutcomeCategories, type OutcomeCategory, type OutcomeCategorySummary } from "./outcomeCategories";
import type { PossessionOutcomeSummary } from "../stats/chains/chain-types";

export type OutcomeGraphicId = "scores" | "kickouts" | "turnovers" | "frees";

export const OUTCOME_GRAPHIC_IDS: readonly OutcomeGraphicId[] = ["scores", "kickouts", "turnovers", "frees"];

/** Short selector labels in the viewer. Kickouts/Puckouts follows the sport. */
export function outcomeGraphicLabel(id: OutcomeGraphicId, sport: ProTaggerSport): string {
  if (id === "scores") return "Scores";
  if (id === "turnovers") return "Turnovers";
  if (id === "frees") return "Frees";
  return `${getRestartTerm(sport)}s`;
}

/** The window each immediate outcome is counted in (the engine's agreed windows). */
export const OUTCOME_WINDOW_SECONDS = { kickouts: 90, turnovers: 60, frees: 45 } as const;

export type OutcomeTeam = Pick<DashboardTeamView, "name" | "monogram" | "primary" | "secondary" | "monogramText" | "needsOutline" | "scoreText" | "totalText">;

/** One side of a bar: `share` null draws no bar (value unknown or not applicable). */
export type BarCell = { value: string; share: number | null; detail: string };

export type OutcomeRow = {
  label: string;
  /** null = unknown ("—"), never drawn as a zero. */
  home: number | null;
  away: number | null;
  homeDetail?: string;
  awayDetail?: string;
  /** Muted note under the home / away figure (opposition-attempt annotation). */
  homeNote?: string;
  awayNote?: string;
  strong?: boolean;
};

export type OutcomePanel =
  | { kind: "stat"; title: string; home: BarCell; away: BarCell }
  | { kind: "rows"; rows: readonly OutcomeRow[]; dividerBefore?: number }
  | { kind: "placed"; title: string; home: string; away: string; note: string }
  | { kind: "outcomes"; title: string; returns: { home: string; away: string }; rows: readonly OutcomeRow[]; note: string };

export type OutcomeGraphicView = {
  graphic: OutcomeGraphicId;
  period: DashboardPeriod;
  stageLabel: "HALF-TIME" | "FULL-TIME";
  /** Footer page name and share title, e.g. "Kickout Outcomes". */
  pageName: string;
  filename: string;
  home: OutcomeTeam;
  away: OutcomeTeam;
  /** The Dashboard's own view for this match and scope: header, stage pill and team colours are drawn from it. */
  dash: HtFtDashboardView;
  panels: readonly OutcomePanel[];
  /** Set instead of panels when nothing of this kind was recorded. */
  empty: string | null;
};

// ─── Shared report ────────────────────────────────────────────────────────────

/** The dashboard's own scoping: HT = first half only ("1H"), FT = every event ("FULL"). */
function reportFor(source: HtFtDashboardSource, period: DashboardPeriod) {
  const scoped = period === "HT" ? source.events.filter((e) => e.period === "1H") : source.events;
  return buildMatchReport({
    events: toEventStatsReportEvents(scoped),
    homeTeam: source.homeTeamName,
    awayTeam: source.awayTeamName,
    scope: period === "HT" ? "1H" : "FULL",
  });
}

const pct = (n: number, d: number): number => (d > 0 ? Math.round((n / d) * 100) : 0);
const plural = (n: number, one: string, many: string): string => `${n} ${n === 1 ? one : many}`;

/** Goals-points return from goals and the real points value (a goal = 3 on the board). */
function returnText(goals: number, value: number): string {
  return fmtGP(goals, Math.max(0, value - goals * 3));
}

function teamOf(t: DashboardTeamView): OutcomeTeam {
  const { name, monogram, primary, secondary, monogramText, needsOutline, scoreText, totalText } = t;
  return { name, monogram, primary, secondary, monogramText, needsOutline, scoreText, totalText };
}

// ─── Source of Scores ─────────────────────────────────────────────────────────

/** Scoring-ledger rows shown on Source of Scores, in the approved order. */
const SOURCE_ROWS: readonly LedgerRowId[] = ["TURNOVER_WON", "RESTART_WON", "PLACED", "FROM_PLAY", "UNATTRIBUTED"];

function sourceTitle(id: LedgerRowId, term: string): string {
  switch (id) {
    case "TURNOVER_WON": return "From turnovers won";
    case "RESTART_WON": return `From ${term.toLowerCase()}s won`;
    case "PLACED": return "From placed balls";
    case "FROM_PLAY": return "From other play";
    default: return "Source not recorded";
  }
}

function buildScores(source: HtFtDashboardSource, period: DashboardPeriod): { panels: OutcomePanel[]; empty: string | null } {
  const report = reportFor(source, period);
  const term = getRestartTerm(source.sport);
  const { ledger } = report;
  const homeTotal = ledger.forScore.total;
  const awayTotal = ledger.oppScore.total;
  // One shared scale for every bar on the page: the larger scoreboard total.
  const scale = Math.max(homeTotal, awayTotal);
  const share = (v: number): number => (scale > 0 ? v / scale : 0);

  const panels: OutcomePanel[] = [
    {
      kind: "stat",
      title: "Scoreboard points",
      home: { value: String(homeTotal), share: share(homeTotal), detail: fmtGP(ledger.forScore.goals, ledger.forScore.points) },
      away: { value: String(awayTotal), share: share(awayTotal), detail: fmtGP(ledger.oppScore.goals, ledger.oppScore.points) },
    },
  ];
  for (const id of SOURCE_ROWS) {
    const row = ledger.rows.find((r) => r.id === id);
    if (!row) continue;
    const cell = (s: typeof row.us): BarCell => ({
      value: String(s.value),
      share: share(s.value),
      detail: `${plural(s.scores, "score", "scores")} · ${returnText(s.goals, s.value)}`,
    });
    panels.push({ kind: "stat", title: sourceTitle(id, term), home: cell(row.us), away: cell(row.them) });
  }
  return { panels, empty: null };
}

// ─── Outcome categories ───────────────────────────────────────────────────────

const CATEGORY_ORDER: readonly OutcomeCategory[] = [
  "SCORED", "FREE_WON", "POSSESSION_LOST", "FREE_CONCEDED", "WIDE", "OTHER_SHOT", "OTHER_RECORDED", "NO_FURTHER_RECORDED",
];

const CATEGORY_LABEL: Record<OutcomeCategory, string> = {
  SCORED: "Scored",
  FREE_WON: "Free won",
  POSSESSION_LOST: "Possession lost",
  FREE_CONCEDED: "Free conceded",
  WIDE: "Wide",
  OTHER_SHOT: "Other missed shot",
  OTHER_RECORDED: "Other recorded outcome",
  NO_FURTHER_RECORDED: "No further recorded outcome",
};

/** Rows for the two teams' possessions; a category that is zero for both teams is left out. */
function categoryRows(
  home: OutcomeCategorySummary,
  away: OutcomeCategorySummary,
  homeAttempts: number,
  awayAttempts: number,
  labels: Partial<Record<OutcomeCategory, string>> = {},
): OutcomeRow[] {
  const rows: OutcomeRow[] = [];
  for (const k of CATEGORY_ORDER) {
    const h = home.counts[k];
    const a = away.counts[k];
    if (h === 0 && a === 0) continue;
    const row: OutcomeRow = { label: labels[k] ?? CATEGORY_LABEL[k], home: h, away: a, strong: k === "SCORED" };
    if (k === "OTHER_RECORDED") {
      if (homeAttempts > 0) row.homeNote = `incl. ${plural(homeAttempts, "opposition attempt", "opposition attempts")}`;
      if (awayAttempts > 0) row.awayNote = `incl. ${plural(awayAttempts, "opposition attempt", "opposition attempts")}`;
    }
    rows.push(row);
  }
  return rows;
}

/** Possessions filed under "Other recorded outcome" where the other team made a recorded attempt (annotation only). */
function otherRecordedAttempts(results: PossessionOutcomeSummary["kickouts"]["results"], side: "FOR" | "OPP"): number {
  return results.filter((r) => r.actingSide === side && r.sawOppositionAttempt === true && categorisePossession(r).category === "OTHER_RECORDED").length;
}

function windowNote(seconds: number, origin: string, unknownClock: number): string {
  const base = `First outcome recorded within ${seconds} seconds of each ${origin}. Based on recorded events, not full possession chains.`;
  return unknownClock > 0
    ? `${base} ${plural(unknownClock, "origin has", "origins have")} no recorded time, so no time limit was applied.`
    : base;
}

function outcomesPanel(
  title: string,
  fam: FamilyOutcomeCategories,
  results: PossessionOutcomeSummary["kickouts"]["results"],
  origin: string,
  seconds: number,
  labels: Partial<Record<OutcomeCategory, string>> = {},
): OutcomePanel {
  const ha = otherRecordedAttempts(results, "FOR");
  const aa = otherRecordedAttempts(results, "OPP");
  return {
    kind: "outcomes",
    title,
    returns: {
      home: returnText(fam.homeBall.goals, fam.homeBall.goals * 3 + fam.homeBall.pointsValue),
      away: returnText(fam.awayBall.goals, fam.awayBall.goals * 3 + fam.awayBall.pointsValue),
    },
    rows: categoryRows(fam.homeBall, fam.awayBall, ha, aa, labels),
    note: windowNote(seconds, origin, fam.all.unknownClockOrigins),
  };
}

function heroPanel(title: string, home: number, away: number, total: number, detail: (n: number) => string): OutcomePanel {
  return {
    kind: "stat",
    title,
    home: { value: String(home), share: total > 0 ? home / total : 0, detail: detail(home) },
    away: { value: String(away), share: total > 0 ? away / total : 0, detail: detail(away) },
  };
}

// ─── Per-graphic builders ─────────────────────────────────────────────────────

function buildKickouts(source: HtFtDashboardSource, period: DashboardPeriod): { panels: OutcomePanel[]; empty: string | null } {
  const report = reportFor(source, period);
  const term = getRestartTerm(source.sport);
  const lower = `${term.toLowerCase()}s`;
  const fam = selectOutcomeInsights(report.possessions).kickouts;
  const total = fam.all.origins;
  if (total === 0) return { panels: [], empty: `No ${lower} recorded` };

  const homeWon = fam.homeBall.origins;
  const awayWon = fam.awayBall.origins;
  const panels: OutcomePanel[] = [heroPanel(`${term}s won · of ${total}`, homeWon, awayWon, total, () => "")];

  const rt = report.restartTeams;
  const h = rt.for;
  const a = rt.opp;
  const unknown = h.unknownOwnerRestarts;
  const known = (taken: number) => taken > 0;
  const side = (n: number, taken: number): number | null => (known(taken) ? n : null);
  const ofLine = (n: number, taken: number): string =>
    known(taken) ? `${n} of ${taken} · ${pct(n, taken)}%` : unknown > 0 ? "Taker not recorded" : `No own ${lower}`;
  const ownRows: OutcomeRow[] = [
    { label: `Own ${lower} retained`, home: side(h.ownRestartsRetained, h.ownRestartsTaken), away: side(a.ownRestartsRetained, a.ownRestartsTaken), homeDetail: ofLine(h.ownRestartsRetained, h.ownRestartsTaken), awayDetail: ofLine(a.ownRestartsRetained, a.ownRestartsTaken), strong: true },
    { label: `Own ${lower} lost`, home: side(h.ownRestartsLost, h.ownRestartsTaken), away: side(a.ownRestartsLost, a.ownRestartsTaken) },
    // The other team's own kickouts that this team won.
    { label: `Opposition's ${lower} won`, home: side(a.ownRestartsLost, a.ownRestartsTaken), away: side(h.ownRestartsLost, h.ownRestartsTaken), homeDetail: ofLine(a.ownRestartsLost, a.ownRestartsTaken), awayDetail: ofLine(h.ownRestartsLost, h.ownRestartsTaken), strong: true },
  ];
  panels.push({ kind: "rows", rows: ownRows, dividerBefore: 2 });
  panels.push(outcomesPanel(`What the won ${lower} led to`, fam, report.possessions.kickouts.results, `${lower.slice(0, -1)} won`, OUTCOME_WINDOW_SECONDS.kickouts));
  return { panels, empty: null };
}

function buildTurnovers(source: HtFtDashboardSource, period: DashboardPeriod): { panels: OutcomePanel[]; empty: string | null } {
  const report = reportFor(source, period);
  const fam = selectOutcomeInsights(report.possessions).turnovers;
  const total = fam.all.origins;
  if (total === 0) return { panels: [], empty: "No turnovers recorded" };
  const panels: OutcomePanel[] = [
    heroPanel("Turnovers won", fam.homeBall.origins, fam.awayBall.origins, total, (n) => `${pct(n, total)}% of ${total} recorded turnovers`),
    outcomesPanel("What the won turnovers led to", fam, report.possessions.turnovers.results, "turnover won", OUTCOME_WINDOW_SECONDS.turnovers),
  ];
  return { panels, empty: null };
}

function buildFrees(source: HtFtDashboardSource, period: DashboardPeriod): { panels: OutcomePanel[]; empty: string | null } {
  const report = reportFor(source, period);
  const fam = selectOutcomeInsights(report.possessions).frees;
  const total = fam.all.origins;
  if (total === 0) return { panels: [], empty: "No possession frees recorded" };
  const pb = report.placedBalls;
  const panels: OutcomePanel[] = [
    heroPanel("Possession frees won", fam.homeBall.origins, fam.awayBall.origins, total, () => ""),
    {
      kind: "placed",
      title: "Placed Scored",
      home: String(pb.for.scores),
      away: String(pb.opp.scores),
      note: "Counted separately; can also appear in the outcomes below",
    },
    outcomesPanel("What the won frees led to", fam, report.possessions.frees.results, "possession free won", OUTCOME_WINDOW_SECONDS.frees, { FREE_WON: "Another free won" }),
  ];
  return { panels, empty: null };
}

// ─── Public API ───────────────────────────────────────────────────────────────

const PAGE_NAMES: Record<OutcomeGraphicId, (term: string) => string> = {
  scores: () => "Source of Scores",
  kickouts: (term) => `${term} Outcomes`,
  turnovers: () => "Turnover Outcomes",
  frees: () => "Possession Free Outcomes",
};

export function outcomeFilename(view: Pick<OutcomeGraphicView, "period" | "home" | "away" | "pageName">): string {
  const home = fileSlug(view.home.name) || "home";
  const away = fileSlug(view.away.name) || "away";
  return `${home}-v-${away}-${view.period.toLowerCase()}-${fileSlug(view.pageName)}.png`;
}

export function buildOutcomeGraphicView(source: HtFtDashboardSource, graphic: OutcomeGraphicId, period: DashboardPeriod): OutcomeGraphicView {
  const dash = buildHtFtDashboardView(source, period);
  const built =
    graphic === "scores" ? buildScores(source, period)
    : graphic === "kickouts" ? buildKickouts(source, period)
    : graphic === "turnovers" ? buildTurnovers(source, period)
    : buildFrees(source, period);
  const pageName = PAGE_NAMES[graphic](getRestartTerm(source.sport));
  const base = { graphic, period, stageLabel: dash.stageLabel, pageName, home: teamOf(dash.home), away: teamOf(dash.away), dash };
  return { ...base, filename: outcomeFilename(base), panels: built.panels, empty: built.empty };
}

/**
 * "Tracked possession starts: 97 (27 kickouts, 29 turnovers, 41 possession frees).
 *  Based on recorded events, not all match possessions."
 * The three counts are the engine's recorded origins for the selected scope; no new calculation.
 */
export function possessionStartsLine(source: HtFtDashboardSource, period: DashboardPeriod): string {
  const p = reportFor(source, period).possessions;
  const k = p.kickouts.total;
  const t = p.turnovers.total;
  const f = p.frees.total;
  const lower = `${getRestartTerm(source.sport).toLowerCase()}s`;
  return `Tracked possession starts: ${k + t + f} (${k} ${lower}, ${t} turnovers, ${f} possession frees). Based on recorded events, not all match possessions.`;
}

/** Test seam: the category counts behind a graphic, for reconciliation checks. */
export function outcomeFamilyCounts(source: HtFtDashboardSource, period: DashboardPeriod): Record<"kickouts" | "turnovers" | "frees", { origins: number; counts: CategoryCounts; sum: number }> {
  const fam = selectOutcomeInsights(reportFor(source, period).possessions);
  const pick = (f: FamilyOutcomeCategories) => ({ origins: f.all.origins, counts: f.all.counts, sum: categoryTotal(f.all) });
  return { kickouts: pick(fam.kickouts), turnovers: pick(fam.turnovers), frees: pick(fam.frees) };
}
