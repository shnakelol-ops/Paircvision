/**
 * playerAnalysisModel.ts — display model for the Player Analysis graphics (Goalkeeper, Defenders, Midfielders,
 * Forwards, Substitutes Used) for one team at Half-Time or Full-Time.
 *
 * NO NEW STATISTICS. Every figure is the existing Player Breakdown row from collectPlayerStats() (the Full
 * Match Report's calculation, called unchanged) formatted by playerValues(). This module only
 *   • scopes the events exactly as the HT / FT dashboard does (HT = first-half events, FT = all events),
 *   • decides which rows belong to which graphic, and
 *   • for the Goalkeeper graphic, merges the existing per-half team Kickout/Puckout views.
 * Net Turnovers are never read.
 *
 * Grouping (jersey number, as approved): 1 Goalkeeper · 2–7 Defenders · 8–9 Midfielders · 10–15 Forwards.
 * A starter whose number is outside 1–15 falls back to the starting slot it occupies, and a note says so.
 * A player explicitly marked as a substitute (a bench entry, or position "SUB") appears ONLY under Substitutes
 * Used, never also as a starter.
 *
 * Participation (no substitution times are recorded):
 *   starters — shown when collectPlayerStats lists them (a named starter with no actions shows zeros; an unnamed
 *              starter with no actions is not invented);
 *   substitutes — HT: recorded first-half actions only; FT: recorded actions, or confirmed on the pitch at the end.
 *
 * Identity: rows are keyed by player id. Two players who share a jersey number stay two rows; a note says so.
 *
 * Pure and serialisable: no canvas, no DOM, no storage; never mutates its input.
 */

import { collectPlayerStats, type PlayerStatsFull } from "../stats/reviewPdfExport";
import { playerNameText, playerNumberText, playerValues, splitScore, type StatKey } from "../stats/pdf-a4/playerCards";
import { toEventStatsReportEvents } from "../pro-tagger/pro-tagger-review-adapter";
import { getRestartTerm } from "../pro-tagger/pro-tagger-families";
import type { ProTaggerSport } from "../pro-tagger/pro-tagger-session";
import { buildMetaLine, fileSlug, type DashboardPeriod } from "../pro-tagger/dashboard/htFtDashboardView";
import { buildKickoutMapView, type KickoutFraction, type KickoutMarker } from "../pro-tagger/dashboard/kickoutMapView";
import {
  buildScopedMapReport,
  mapOrientation,
  scopedScoreline,
  summariseLocations,
  teamIdentity,
  type MapLocationSummary,
  type MapOrientation,
  type MapScoreline,
  type MapTeamIdentity,
  type MapTeamSide,
  type MatchMapSource,
  type UnplottableReason,
} from "../pro-tagger/dashboard/matchMapPerspective";
import type { RosterPlayer } from "./playerRoster";

export type PlayerGroupId = "goalkeeper" | "defenders" | "midfielders" | "forwards" | "substitutes";

export const PLAYER_GROUP_IDS: readonly PlayerGroupId[] = ["goalkeeper", "defenders", "midfielders", "forwards", "substitutes"];

/** Substitutes shown per graphic; more continue on further pages. */
export const SUBS_PER_PAGE = 6;

const GROUP_TITLE: Record<PlayerGroupId, string> = {
  goalkeeper: "GOALKEEPER ANALYSIS",
  defenders: "DEFENDERS · NOS. 2–7",
  midfielders: "MIDFIELDERS · NOS. 8–9",
  forwards: "FORWARDS · NOS. 10–15",
  substitutes: "SUBSTITUTES USED",
};

/** Short labels for the viewer's group selector. */
export const PLAYER_GROUP_LABEL: Record<PlayerGroupId, string> = {
  goalkeeper: "GK",
  defenders: "Defenders",
  midfielders: "Midfield",
  forwards: "Forwards",
  substitutes: "Subs",
};

const GROUP_SLUG: Record<PlayerGroupId, string> = {
  goalkeeper: "goalkeeper",
  defenders: "defenders",
  midfielders: "midfielders",
  forwards: "forwards",
  substitutes: "substitutes",
};

/** The group a starting jersey number belongs to, or null when it is not 1–15. */
export function groupForNumber(n: number | null | undefined): Exclude<PlayerGroupId, "substitutes"> | null {
  if (typeof n !== "number" || !Number.isInteger(n)) return null;
  if (n === 1) return "goalkeeper";
  if (n >= 2 && n <= 7) return "defenders";
  if (n >= 8 && n <= 9) return "midfielders";
  if (n >= 10 && n <= 15) return "forwards";
  return null;
}

export type PlayerRow = {
  id: string;
  number: number | null;
  /** "#7" or "—". */
  numberText: string;
  /** The recorded name, else the jersey number ("#7"). */
  nameText: string;
  hasName: boolean;
  /** Production Player Breakdown display strings, unchanged formats ("0-01 (1)", "3", …). */
  values: Record<StatKey, string>;
  /** "0-01" and "(1 pt)" — the production score split for display. */
  score: { main: string; pts: string };
  /** The raw row, for tests and audits. */
  stats: PlayerStatsFull;
};

export type PlayerAnalysisScope = DashboardPeriod;

/** Team Kickout / Puckout performance for the selected scope: the existing per-half views, merged. */
export type TeamKickoutSummary = {
  totals: KickoutFraction;
  markers: KickoutMarker[];
  orientation: MapOrientation;
  location: MapLocationSummary;
  unknownTaker: number;
};

export type PlayerAnalysisView = {
  group: PlayerGroupId;
  scope: PlayerAnalysisScope;
  period: "HT" | "FT";
  scopeLabel: "HALF-TIME" | "FULL-TIME";
  sport: ProTaggerSport;
  /** "Kickout" / "Puckout". */
  term: "Kickout" | "Puckout";
  metaLine: string | null;
  team: MapTeamIdentity;
  scoreline: MapScoreline;
  /** Banner title, e.g. "DEFENDERS · NOS. 2–7" or "SUBSTITUTES USED · 1 OF 2". */
  title: string;
  /** Rows on THIS page (substitutes paginate; every other group is one page). */
  rows: PlayerRow[];
  /** Rows in the group across all pages. */
  totalRows: number;
  pageIndex: number;
  pageCount: number;
  /** Goalkeeper graphic only. */
  teamKickouts: TeamKickoutSummary | null;
  /** Honest limitation lines drawn under the cards. */
  notes: string[];
  filename: string;
};

// ─── Team kickout summary (Goalkeeper graphic) ───────────────────────────────

function fraction(retained: number, total: number): KickoutFraction {
  return { retained, lost: total - retained, total, percent: total > 0 ? Math.round((retained / total) * 100) : null };
}

/**
 * HT = the first-half Kickout view. FT = the first-half and second-half views summed — counts from the existing
 * computeRestartTeamMetrics via buildKickoutMapView, never recomputed. Every marker was already put in the
 * selected team's attacking frame per event (plotEvent → toTeamRelativeZoneEvent uses each event's own half),
 * so first- and second-half markers share one orientation with the team attacking up the page.
 */
export function buildTeamKickoutSummary(source: MatchMapSource, side: MapTeamSide, scope: PlayerAnalysisScope): TeamKickoutSummary {
  const first = buildKickoutMapView(source, side, "1H");
  if (scope === "HT") {
    return { totals: first.totals, markers: first.markers, orientation: mapOrientation(source, side, "HT"), location: first.location, unknownTaker: first.unknownTaker };
  }
  const second = buildKickoutMapView(source, side, "2H");
  const reasons: (UnplottableReason | null)[] = [];
  for (const loc of [first.location, second.location]) {
    for (let i = 0; i < loc.noCoordinates; i++) reasons.push("NO_COORDINATES");
    for (let i = 0; i < loc.halfNotRecorded; i++) reasons.push("HALF_NOT_RECORDED");
    for (let i = 0; i < loc.plotted; i++) reasons.push(null);
  }
  return {
    totals: fraction(first.totals.retained + second.totals.retained, first.totals.total + second.totals.total),
    markers: [...first.markers, ...second.markers],
    orientation: mapOrientation(source, side, "FT"),
    location: summariseLocations(reasons),
    unknownTaker: first.unknownTaker + second.unknownTaker,
  };
}

// ─── Rows ────────────────────────────────────────────────────────────────────

function toRow(ps: PlayerStatsFull): PlayerRow {
  const values = playerValues(ps);
  return {
    id: ps.id,
    number: ps.number,
    numberText: playerNumberText(ps),
    nameText: playerNameText(ps),
    hasName: playerNameText(ps) !== playerNumberText(ps),
    values,
    score: splitScore(values.score),
    stats: ps,
  };
}

function zeroRow(p: RosterPlayer, teamSide: MapTeamSide): PlayerStatsFull {
  return {
    id: p.id, number: p.number, name: p.name || null, teamSide,
    actions: 0, goals: 0, scorePoints: 0, scoreTotal: 0, shots: 0, wides: 0,
    toWon: 0, toLost: 0, koWon: 0, koCon: 0, freesWon: 0, freesCon: 0,
  };
}

export type GroupedPlayers = {
  groups: Record<PlayerGroupId, PlayerRow[]>;
  notes: { duplicateNumbers: number[]; slotFallback: number[]; unplaced: number };
};

/**
 * The selected team's Player Breakdown rows for the scope, split into the five groups. Pure; exported so the
 * independent audit and the tests can compare it with collectPlayerStats directly.
 */
export function groupPlayers(source: MatchMapSource, side: MapTeamSide, scope: PlayerAnalysisScope): GroupedPlayers {
  const scoped = scope === "HT" ? source.events.filter((e) => e.period === "1H") : source.events;
  const homeRoster = source.homeRoster ?? [];
  const awayRoster = source.awayRoster ?? [];
  const toSquad = (r: readonly RosterPlayer[]) => r.map((p) => ({ id: p.id, number: p.number, name: p.name }));
  const stats = collectPlayerStats(toEventStatsReportEvents(scoped), toSquad(homeRoster), toSquad(awayRoster)).filter((p) => p.teamSide === side);
  const roster = side === "FOR" ? homeRoster : awayRoster;
  const rosterById = new Map(roster.map((p) => [p.id, p]));

  const groups: Record<PlayerGroupId, PlayerRow[]> = { goalkeeper: [], defenders: [], midfielders: [], forwards: [], substitutes: [] };
  const slotFallback: number[] = [];
  let unplaced = 0;
  const seen = new Set<string>();

  for (const ps of stats) {
    seen.add(ps.id);
    const entry = rosterById.get(ps.id);
    // Not in the setup squad (a number-only tag for an unlisted player): a number above 15 is a substitute.
    const isSub = entry ? entry.isSub : typeof ps.number === "number" && ps.number > 15;
    if (isSub) {
      // HT: recorded first-half actions only. FT: recorded actions, or confirmed on the pitch at the end.
      // (collectPlayerStats also lists a NAMED bench player with no actions; that alone is not participation.)
      const confirmedOn = scope === "FT" && entry?.activeAtEnd === true;
      if (ps.actions === 0 && !confirmedOn) continue;
      groups.substitutes.push(toRow(ps));
      continue;
    }
    let group = groupForNumber(ps.number);
    if (group == null && entry) {
      group = groupForNumber(entry.slot);
      if (group != null) slotFallback.push(ps.number ?? entry.slot);
    }
    if (group == null) {
      unplaced += 1;
      continue;
    }
    groups[group].push(toRow(ps));
  }

  // FT: a substitute confirmed on the pitch at the end qualifies even with no recorded action (and no name).
  if (scope === "FT") {
    for (const p of roster) {
      if (p.isSub && p.activeAtEnd === true && !seen.has(p.id)) groups.substitutes.push(toRow(zeroRow(p, side)));
    }
  }

  const byNumber = (a: PlayerRow, b: PlayerRow) => (a.number ?? 999) - (b.number ?? 999) || a.id.localeCompare(b.id);
  for (const id of PLAYER_GROUP_IDS) groups[id].sort(byNumber);

  const counts = new Map<number, number>();
  for (const id of PLAYER_GROUP_IDS) for (const r of groups[id]) if (r.number != null) counts.set(r.number, (counts.get(r.number) ?? 0) + 1);
  const duplicateNumbers = [...counts].filter(([, n]) => n > 1).map(([n]) => n).sort((a, b) => a - b);

  return { groups, notes: { duplicateNumbers, slotFallback, unplaced } };
}

export const SUBSTITUTE_NOTE = "Shown from recorded actions and final squad status. Substitution times are not captured.";
export const PLAYER_EVENTS_NOTE = "Statistics reflect recorded player events only.";

/** Number of graphics (pages) the Substitutes Used group needs. 0 when no substitute qualifies. */
export function substitutePageCount(rows: number): number {
  return rows === 0 ? 0 : Math.ceil(rows / SUBS_PER_PAGE);
}

/** The Player Analysis graphic for one group (and one page of substitutes). */
export function buildPlayerAnalysisView(
  source: MatchMapSource,
  side: MapTeamSide,
  scope: PlayerAnalysisScope,
  group: PlayerGroupId,
  pageIndex = 0,
): PlayerAnalysisView {
  const grouped = groupPlayers(source, side, scope);
  const all = grouped.groups[group];
  const pageCount = group === "substitutes" ? Math.max(1, substitutePageCount(all.length)) : 1;
  const page = Math.min(Math.max(0, Math.floor(pageIndex) || 0), pageCount - 1);
  const rows = group === "substitutes" ? all.slice(page * SUBS_PER_PAGE, (page + 1) * SUBS_PER_PAGE) : all;

  const report = buildScopedMapReport(source, scope);
  const team = teamIdentity(source, side);
  const scoreline = scopedScoreline(report, source);
  const term = getRestartTerm(source.sport);

  const notes: string[] = [];
  if (group === "substitutes") notes.push(SUBSTITUTE_NOTE);
  else notes.push(PLAYER_EVENTS_NOTE);
  if (group === "goalkeeper" && all.length > 1) notes.push(`${all.length} players are numbered 1; all are listed.`);
  const dup = grouped.notes.duplicateNumbers.filter((n) => all.some((r) => r.number === n));
  if (dup.length) notes.push(`Two players share jersey number ${dup.join(", ")}; they are shown separately.`);
  if (group !== "substitutes" && grouped.notes.slotFallback.length) {
    const used = all.filter((r) => grouped.notes.slotFallback.includes(r.number ?? -1));
    if (used.length) notes.push("A jersey number outside 1–15 is placed by starting position.");
  }
  if (grouped.notes.unplaced > 0 && group === "substitutes") notes.push(`${grouped.notes.unplaced} recorded player${grouped.notes.unplaced === 1 ? "" : "s"} with no usable jersey number not shown.`);

  const home = fileSlug(scoreline.homeName) || "home";
  const away = fileSlug(scoreline.awayName) || "away";
  const teamSlug = fileSlug(team.name) || (team.role === "HOME" ? "home" : "away");
  const filename = `${home}-v-${away}-${scope.toLowerCase()}-player-analysis-${GROUP_SLUG[group]}${pageCount > 1 ? `-${page + 1}` : ""}-${teamSlug}.png`;

  return {
    group,
    scope,
    period: scope,
    scopeLabel: scope === "HT" ? "HALF-TIME" : "FULL-TIME",
    sport: source.sport,
    term,
    metaLine: buildMetaLine(source),
    team,
    scoreline,
    title: pageCount > 1 ? `${GROUP_TITLE[group]} · ${page + 1} OF ${pageCount}` : GROUP_TITLE[group],
    rows,
    totalRows: all.length,
    pageIndex: page,
    pageCount,
    teamKickouts: group === "goalkeeper" ? buildTeamKickoutSummary(source, side, scope) : null,
    notes,
    filename,
  };
}

/** The graphics the Player Analysis bundle contains for a team and scope — the actual number generated. */
export function playerPackGraphics(source: MatchMapSource, side: MapTeamSide, scope: PlayerAnalysisScope): { group: PlayerGroupId; pageIndex: number }[] {
  const g = groupPlayers(source, side, scope).groups;
  const out: { group: PlayerGroupId; pageIndex: number }[] = [{ group: "goalkeeper", pageIndex: 0 }];
  for (const group of ["defenders", "midfielders", "forwards"] as const) if (g[group].length > 0) out.push({ group, pageIndex: 0 });
  for (let i = 0; i < substitutePageCount(g.substitutes.length); i++) out.push({ group: "substitutes", pageIndex: i });
  return out;
}
