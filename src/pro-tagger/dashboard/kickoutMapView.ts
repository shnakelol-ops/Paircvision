/**
 * kickoutMapView.ts
 *
 * Display model for the Match Analysis Pack's Kickout Analysis graphics: one
 * half (first OR second, never combined) of one team's OWN kickouts, where each
 * was recorded, and how many were kept — by pitch third.
 *
 * NO NEW DEFINITIONS. Everything comes from existing code:
 *   - Outcomes: the chain engine's kickout dataset (report.chain.kickouts
 *     .outcomes, one per kickout event), exactly what every restart figure
 *     in the app is built from.
 *   - Counts: computeRestartTeamMetrics() (restartTeamMetrics.ts) — own
 *     kickouts taken / retained / lost per team, with the taker resolved by
 *     resolveRestartOwner(). A kickout whose taker is not recorded is never
 *     assigned to either team (unknownOwnerRestarts), as on the dashboard.
 *   - Half: the first half is the report scoped "1H" (buildScopedMapReport,
 *     the HT dashboard's scoping); the second half is the full report's
 *     outcomes whose kickout period is "2H". Every kickout is in exactly one
 *     half, so a half-time graphic can never contain second-half events.
 *   - Positions: plotEvent() — team frame of the TAKING team (so that team
 *     attacks up the page in both halves), then the portrait projection.
 *   - Thirds: pitchThirdOf() — the zone engine's thirds, the same as the
 *     Turnover Map's bands.
 *
 * Perspective: "FOR" is the Home team = "us" (the capture screen's OUR K/O);
 * "OPP" is the Away team. The Home graphic is OUR kickouts; the Away graphic is
 * the OPPOSITION's kickouts, whose headline is the share WON BY US.
 *
 * The recorded position is the spot tapped when the kickout was captured. The
 * schema does not say whether that is where it landed or was first contested,
 * so the graphic never calls it a landing spot and draws no trajectory.
 *
 * A kickout with no valid position still counts in every figure; it just is
 * not drawn (and is counted in `location`). The thirds rows, which come from
 * positions, then cover only the plotted kickouts.
 *
 * Pure and serialisable: no canvas, no DOM, no storage; never mutates input.
 */

import { computeRestartTeamMetrics } from "../../stats/reporting/restartTeamMetrics";
import { resolveRestartOwner } from "../../stats/restarts/restartMetrics";
import { getRestartTerm } from "../pro-tagger-families";
import type { ProTaggerSport } from "../pro-tagger-session";
import { buildMetaLine } from "./htFtDashboardView";
import {
  buildScopedMapReport,
  mapOrientation,
  otherSide,
  pitchThirdOf,
  plotEvent,
  scopedScoreline,
  summariseLocations,
  teamIdentity,
  type MapLocationSummary,
  type MapOrientation,
  type MapPoint,
  type MapScoreline,
  type MapTeamIdentity,
  type MapTeamSide,
  type MatchMapSource,
  type PitchThird,
} from "./matchMapPerspective";

/** One half of the match. Kickout graphics never combine the two. */
export type KickoutHalf = "1H" | "2H";

export const KICKOUT_HALF_LABEL: Record<KickoutHalf, "FIRST HALF" | "SECOND HALF"> = { "1H": "FIRST HALF", "2H": "SECOND HALF" };

/** CLAUDE.md terminology: hurling / camogie say puckout. */
function ko(sport: ProTaggerSport): { word: string; wordUpper: string } {
  const word = getRestartTerm(sport).toLowerCase();
  return { word, wordUpper: word.toUpperCase() };
}

export type KickoutOutcomeForTaker = "RETAINED" | "LOST";

export type KickoutMarker = {
  id: string;
  /** RETAINED = the taking team kept it (cyan); LOST = the other team won it (pink). */
  outcome: KickoutOutcomeForTaker;
  /** null = counted in the statistics but not placed on the map. */
  point: MapPoint | null;
};

/** retained / total for one slice. `percent` is null when `total` is 0 (never shown as 0%). */
export type KickoutFraction = { retained: number; lost: number; total: number; percent: number | null };

export type KickoutThirdRow = {
  third: PitchThird;
  label: string;
  fraction: KickoutFraction;
  /** The count this graphic features: kept by the taker (our graphic) or won by us (opposition graphic). */
  shown: number;
  /** shown ÷ total, half-up; null when the third has no kickouts. */
  shownPercent: number | null;
};

export type KickoutMapView = {
  half: KickoutHalf;
  halfLabel: "FIRST HALF" | "SECOND HALF";
  /** HALF-TIME for the first half, FULL-TIME for the second (only reachable at full time). */
  scopeLabel: "HALF-TIME" | "FULL-TIME";
  /** The header pill's period value. */
  period: "HT" | "FT";
  metaLine: string | null;
  sport: ProTaggerSport;
  /** "OUR" (Home's own kickouts) or "OPPOSITION" (Away's own kickouts, seen from our side). */
  perspective: "OUR" | "OPPOSITION";
  /** "KICKOUTS" / "PUCKOUTS" — the tile label. */
  termPlural: string;
  /** "FIRST HALF · OUR KICKOUT ANALYSIS" */
  title: string;
  /** The team taking these kickouts. */
  team: MapTeamIdentity;
  opponent: MapTeamIdentity;
  /** Score as at the end of this half (first half: the half-time score; second half: full time). */
  scoreline: MapScoreline;
  /** Headline: our graphic = retained ÷ taken; opposition graphic = won by us ÷ taken. */
  headline: { label: string; fraction: KickoutFraction; detail: string };
  /** Taker's own kickouts in this half. `retained` = kept by the taker, `lost` = won by the other team. */
  totals: KickoutFraction;
  /** Legend / count rows, cyan then pink, worded for the perspective. */
  outcomeRows: { outcome: KickoutOutcomeForTaker; label: string; sub: string | null; count: number }[];
  thirdsTitle: string;
  /** Defensive, Middle, Attacking — from the taker's point of view. null when no attack direction is recorded. */
  thirds: KickoutThirdRow[] | null;
  /** Counts of plotted kickouts per third ARE the thirds rows; this is their sum. */
  thirdsTotal: number;
  markers: KickoutMarker[];
  location: MapLocationSummary;
  orientation: MapOrientation;
  /** Kickouts in this half whose taker is not recorded — excluded from every figure above. */
  unknownTaker: number;
  unknownTakerNote: string | null;
  /** The caption under the pitch. */
  caption: string;
};

/** Half-up integer percent, as every other restart figure (restartMetrics.fraction). */
function percentOf(num: number, den: number): number | null {
  return den > 0 ? Math.round((num / den) * 100) : null;
}

function fractionOf(retained: number, total: number): KickoutFraction {
  return { retained, lost: total - retained, total, percent: percentOf(retained, total) };
}

export const THIRD_ROW_LABELS: Record<PitchThird, string> = {
  DEFENSIVE: "Defensive",
  MIDDLE: "Middle",
  ATTACKING: "Attacking",
};
const THIRD_ORDER: readonly PitchThird[] = ["DEFENSIVE", "MIDDLE", "ATTACKING"];

export const KICKOUT_AS_CAPTURED_CAPTION = "Attack direction not recorded — positions shown as captured; thirds not shown";

export function buildKickoutMapView(source: MatchMapSource, side: MapTeamSide, half: KickoutHalf): KickoutMapView {
  // First half = the HT report (first-half events only); second half = the
  // full report's second-half kickouts.
  const report = buildScopedMapReport(source, half === "1H" ? "HT" : "FT");
  const inHalf = report.chain.kickouts.outcomes.filter((o) => o.kickoutEvent.period === half);
  const own = inHalf.filter((o) => resolveRestartOwner(o.kickoutEvent) === side);
  const unknownTaker = inHalf.filter((o) => resolveRestartOwner(o.kickoutEvent) === null).length;

  // Canonical own-kickout counts for the taking team.
  const metrics = computeRestartTeamMetrics(inHalf);
  const counts = side === "FOR" ? metrics.for : metrics.opp;
  const totals = fractionOf(counts.ownRestartsRetained, counts.ownRestartsTaken);

  const orientation = mapOrientation(source, side, half === "1H" ? "HT" : "FT");
  const dir = orientation.homeFirstHalfDirection;

  const markers: KickoutMarker[] = [];
  const reasons: ReturnType<typeof plotEvent>["reason"][] = [];
  const perThird = new Map<PitchThird, { retained: number; total: number }>();
  for (const o of own) {
    const retained = o.winningSide === side;
    const plotted = plotEvent(o.kickoutEvent, side, dir);
    reasons.push(plotted.reason);
    markers.push({ id: o.kickoutEvent.id, outcome: retained ? "RETAINED" : "LOST", point: plotted.point });
    if (plotted.point && dir != null) {
      const third = pitchThirdOf(plotted.point);
      const t = perThird.get(third) ?? { retained: 0, total: 0 };
      t.total += 1;
      if (retained) t.retained += 1;
      perThird.set(third, t);
    }
  }

  const thirds: KickoutThirdRow[] | null =
    dir == null
      ? null
      : THIRD_ORDER.map((third) => {
          const t = perThird.get(third) ?? { retained: 0, total: 0 };
          const fraction = fractionOf(t.retained, t.total);
          const shown = side === "FOR" ? fraction.retained : fraction.lost;
          return { third, label: THIRD_ROW_LABELS[third], fraction, shown, shownPercent: percentOf(shown, fraction.total) };
        });

  const our = side === "FOR";
  const { word, wordUpper } = ko(source.sport);
  const wonByUs = totals.lost; // the opposition's kickouts won by the other team = us
  // Our graphic: the headline is retention. Opposition graphic: won by us ÷ taken.
  const headlineFraction = our ? totals : fractionOf(wonByUs, totals.total);
  const headline = our
    ? {
        label: "RETENTION",
        fraction: headlineFraction,
        detail: totals.total > 0 ? `${totals.retained} of ${totals.total} retained` : `No ${word}s recorded`,
      }
    : {
        label: "WON BY US",
        fraction: headlineFraction,
        detail: totals.total > 0 ? `${wonByUs} of ${totals.total} ${word}s` : `No ${word}s recorded`,
      };

  const outcomeRows: KickoutMapView["outcomeRows"] = our
    ? [
        { outcome: "RETAINED", label: "Retained", sub: null, count: totals.retained },
        { outcome: "LOST", label: "Lost", sub: null, count: totals.lost },
      ]
    : [
        { outcome: "RETAINED", label: "Retained", sub: "by opposition", count: totals.retained },
        { outcome: "LOST", label: "Won by us", sub: null, count: totals.lost },
      ];

  const sideWord = our ? "OUR" : "OPPOSITION";
  const location = summariseLocations(reasons);
  const halfWord = half === "1H" ? "First half" : "Second half";

  return {
    half,
    halfLabel: KICKOUT_HALF_LABEL[half],
    scopeLabel: half === "1H" ? "HALF-TIME" : "FULL-TIME",
    period: half === "1H" ? "HT" : "FT",
    metaLine: buildMetaLine(source),
    sport: source.sport,
    perspective: our ? "OUR" : "OPPOSITION",
    termPlural: `${wordUpper}S`,
    title: `${KICKOUT_HALF_LABEL[half]} · ${sideWord} ${wordUpper} ANALYSIS`,
    team: teamIdentity(source, side),
    opponent: teamIdentity(source, otherSide(side)),
    scoreline: scopedScoreline(report, source),
    headline,
    totals,
    outcomeRows,
    thirdsTitle: our ? `${wordUpper} RETENTION BY PITCH THIRD` : `${wordUpper}S WON BY US BY PITCH THIRD`,
    thirds,
    thirdsTotal: thirds ? thirds.reduce((n, r) => n + r.fraction.total, 0) : 0,
    markers,
    location,
    orientation,
    unknownTaker,
    unknownTakerNote:
      unknownTaker > 0
        ? `${unknownTaker} ${unknownTaker === 1 ? word : `${word}s`} with no recorded taker — not included`
        : null,
    caption: dir == null ? KICKOUT_AS_CAPTURED_CAPTION : `${word[0].toUpperCase()}${word.slice(1)} direction ↑ · ${halfWord}`,
  };
}
