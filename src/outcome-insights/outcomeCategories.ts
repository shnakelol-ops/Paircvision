/**
 * outcomeCategories.ts
 *
 * Factual, mutually exclusive categories for the IMMEDIATE outcome of every
 * recorded kickout / puckout, turnover and possession free.
 *
 * This is a pure selector over the existing possession-outcomes engine. It
 * adds no analytical rule: it only reads each PossessionResult (including the
 * additive stop metadata) and files it under exactly one category. It is NOT
 * a possession-chain analysis: the categories describe what was recorded
 * straight after the origin event, inside the engine's agreed windows
 * (kickout 90 s, turnover 60 s, free 45 s).
 *
 * Category rule, first match wins:
 *   1. The engine resolved an outcome:
 *        goal / point / two-pointer / 45 / placed ball scored  -> SCORED
 *        a wide                                                 -> WIDE
 *        a missed placed ball or a recorded non-scoring shot    -> OTHER_SHOT
 *        the team lost the ball again                           -> POSSESSION_LOST
 *   2. Otherwise the scan ended on a free:
 *        awarded to the team that had the ball                  -> FREE_WON
 *        awarded to the other team                              -> FREE_CONCEDED
 *   3. Otherwise it ended on another recorded event (a restart, a change of
 *      possession) or the other team made a recorded attempt    -> OTHER_RECORDED
 *   4. Otherwise                                                -> NO_FURTHER_RECORDED
 *
 * "NO_FURTHER_RECORDED" means exactly that: nothing further was recorded in
 * the window. It does not mean nothing happened.
 */

import type {
  ChainableEvent,
  PossessionOutcomeFamily,
  PossessionOutcomeSummary,
  PossessionResult,
} from "../stats/chains/chain-types";
import { scoreValue } from "../stats/ledger/scoreLedger";

export type OutcomeCategory =
  | "SCORED"
  | "WIDE"
  | "OTHER_SHOT"
  | "POSSESSION_LOST"
  | "FREE_WON"
  | "FREE_CONCEDED"
  | "OTHER_RECORDED"
  | "NO_FURTHER_RECORDED";

/** Fixed display order. Every origin falls in exactly one of these. */
export const OUTCOME_CATEGORIES: readonly OutcomeCategory[] = [
  "SCORED", "WIDE", "OTHER_SHOT", "POSSESSION_LOST",
  "FREE_WON", "FREE_CONCEDED", "OTHER_RECORDED", "NO_FURTHER_RECORDED",
];

export type CategorisedPossession = {
  category: OutcomeCategory;
  /** The other team made a recorded attempt before the scan ended (annotation only; never changes the category). */
  oppositionAttempt: boolean;
  /** False when the origin has no real match clock, so the time window could not be applied. */
  clockKnown: boolean;
  /** Scores by the team with the ball: 1 for a scored possession, else 0. */
  scoringEvents: number;
  goals: number;
  /** Real points value of a non-goal score (point 1, two-pointer 2). */
  pointsValue: number;
};

export function categorisePossession<TEvent extends ChainableEvent>(r: PossessionResult<TEvent>): CategorisedPossession {
  const clockKnown = r.originClockKnown !== false;
  const oppositionAttempt = r.sawOppositionAttempt === true;
  const base = { oppositionAttempt, clockKnown, scoringEvents: 0, goals: 0, pointsValue: 0 };

  if (r.outcome === "GOAL" || r.outcome === "POINT") {
    const value = r.outcomingEvent ? scoreValue(r.outcomingEvent.kind) : r.goals * 3 + r.points;
    return { ...base, category: "SCORED", scoringEvents: 1, goals: r.goals > 0 ? 1 : 0, pointsValue: r.goals > 0 ? 0 : value };
  }
  if (r.outcome === "WIDE") {
    // Only a recorded Wide is a wide. A missed placed ball is a different kind of miss.
    return { ...base, category: r.outcomingEvent?.kind === "WIDE" ? "WIDE" : "OTHER_SHOT" };
  }
  if (r.outcome === "SHOT") return { ...base, category: "OTHER_SHOT" };
  if (r.outcome === "TURNOVER") return { ...base, category: "POSSESSION_LOST" };

  // RECYCLED — nothing definitive for the team with the ball.
  if (r.stopReason === "FREE" && r.stopEvent) {
    const k = r.stopEvent.kind;
    const other = (s: "FOR" | "OPP") => (s === "FOR" ? "OPP" : "FOR");
    const awardedTo = k === "FREE_WON" ? r.stopEvent.teamSide : other(r.stopEvent.teamSide);
    return { ...base, category: awardedTo === r.actingSide ? "FREE_WON" : "FREE_CONCEDED" };
  }
  if (r.stopReason === "RESTART" || r.stopReason === "POSSESSION_CHANGE" || oppositionAttempt) {
    return { ...base, category: "OTHER_RECORDED" };
  }
  return { ...base, category: "NO_FURTHER_RECORDED" };
}

export type CategoryCounts = Record<OutcomeCategory, number>;

export type OutcomeCategorySummary = {
  /** Recorded origins in this group. Always equals the sum of `counts`. */
  origins: number;
  counts: CategoryCounts;
  /** Scoring events (one per scored possession). Not the same as the points value. */
  scoringEvents: number;
  /** Goals-points return: goals scored, and the real points value of every non-goal score. */
  goals: number;
  pointsValue: number;
  /** Origins where the other team made a recorded attempt (annotation, overlaps the categories). */
  oppositionAttempts: number;
  /** Origins with no real match clock, so the window was not applied. Unknown, not zero. */
  unknownClockOrigins: number;
};

const zeroCounts = (): CategoryCounts => ({
  SCORED: 0, WIDE: 0, OTHER_SHOT: 0, POSSESSION_LOST: 0,
  FREE_WON: 0, FREE_CONCEDED: 0, OTHER_RECORDED: 0, NO_FURTHER_RECORDED: 0,
});

export function summariseCategories<TEvent extends ChainableEvent>(
  results: readonly PossessionResult<TEvent>[],
): OutcomeCategorySummary {
  const counts = zeroCounts();
  let scoringEvents = 0, goals = 0, pointsValue = 0, oppositionAttempts = 0, unknownClockOrigins = 0;
  for (const r of results) {
    const c = categorisePossession(r);
    counts[c.category] += 1;
    scoringEvents += c.scoringEvents;
    goals += c.goals;
    pointsValue += c.pointsValue;
    if (c.oppositionAttempt) oppositionAttempts += 1;
    if (!c.clockKnown) unknownClockOrigins += 1;
  }
  return { origins: results.length, counts, scoringEvents, goals, pointsValue, oppositionAttempts, unknownClockOrigins };
}

/** Sum of every category. Equals `origins` unless something is miscounted. */
export function categoryTotal(s: Pick<OutcomeCategorySummary, "counts">): number {
  return OUTCOME_CATEGORIES.reduce((n, k) => n + s.counts[k], 0);
}

export type FamilyOutcomeCategories = {
  /** Every origin of the family, both teams. */
  all: OutcomeCategorySummary;
  /** Possessions where the Home team (FOR) had the ball after the origin. */
  homeBall: OutcomeCategorySummary;
  /** Possessions where the Away team (OPP) had the ball after the origin. */
  awayBall: OutcomeCategorySummary;
};

export type OutcomeInsights = {
  kickouts: FamilyOutcomeCategories & {
    /** Kickouts taken by the Home team / Away team (restartOwner); null when no owner data. */
    takenByHome: OutcomeCategorySummary | null;
    takenByAway: OutcomeCategorySummary | null;
  };
  turnovers: FamilyOutcomeCategories;
  frees: FamilyOutcomeCategories;
};

function family<TEvent extends ChainableEvent>(f: PossessionOutcomeFamily<TEvent>): FamilyOutcomeCategories {
  return {
    all: summariseCategories(f.results),
    homeBall: summariseCategories(f.results.filter((r) => r.actingSide === "FOR")),
    awayBall: summariseCategories(f.results.filter((r) => r.actingSide === "OPP")),
  };
}

/** Pure: reads an existing engine summary and files every origin under one category. */
export function selectOutcomeInsights<TEvent extends ChainableEvent>(
  summary: PossessionOutcomeSummary<TEvent>,
): OutcomeInsights {
  return {
    kickouts: {
      ...family(summary.kickouts),
      takenByHome: summary.ourKickouts ? summariseCategories(summary.ourKickouts.results) : null,
      takenByAway: summary.theirKickouts ? summariseCategories(summary.theirKickouts.results) : null,
    },
    turnovers: family(summary.turnovers),
    frees: family(summary.frees),
  };
}

/**
 * Cross-checks a category summary against the engine's own family figures.
 * Returns the list of problems; empty means every figure reconciles.
 */
export function reconcileWithEngine<TEvent extends ChainableEvent>(
  fam: PossessionOutcomeFamily<TEvent>,
  cats: FamilyOutcomeCategories,
): string[] {
  const problems: string[] = [];
  const check = (label: string, got: number, want: number) => { if (got !== want) problems.push(`${label}: ${got} != ${want}`); };
  const sides: Array<[string, OutcomeCategorySummary, PossessionOutcomeFamily<TEvent>["retained"], number]> = [
    ["homeBall", cats.homeBall, fam.retained, fam.retainedCount],
    ["awayBall", cats.awayBall, fam.conceded, fam.concededCount],
  ];
  for (const [label, s, f, n] of sides) {
    check(`${label} origins`, s.origins, n);
    check(`${label} category total`, categoryTotal(s), s.origins);
    check(`${label} scored`, s.counts.SCORED, f.goals + f.points);
    check(`${label} wides+other shots`, s.counts.WIDE + s.counts.OTHER_SHOT, f.wides);
    check(`${label} possession lost`, s.counts.POSSESSION_LOST, f.turnovers);
    check(`${label} unresolved`, s.origins - s.counts.SCORED - s.counts.WIDE - s.counts.OTHER_SHOT - s.counts.POSSESSION_LOST, f.recycled);
    check(`${label} goals`, s.goals, f.goals);
    check(`${label} score value`, s.goals * 3 + s.pointsValue, f.scoreValue);
  }
  check("all origins", cats.all.origins, fam.total);
  check("all category total", categoryTotal(cats.all), fam.total);
  return problems;
}
