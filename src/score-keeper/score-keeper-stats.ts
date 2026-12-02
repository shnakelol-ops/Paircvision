/**
 * score-keeper-stats.ts
 *
 * Score Keeper's figures, counted with PáircVision's existing canonical
 * definitions — no new statistical rules:
 *  - score:    computeScoreSide (pro-tagger-score.ts → scoreLedger SCORE_KINDS / scoreValue)
 *  - shots:    SHOT_KINDS (teamStatsViews.ts — "the one canonical shot-attempt definition")
 *  - scores:   SCORE_KINDS (scoreLedger.ts)
 *  - accuracy: fraction() (report-types.ts — the shared rounding)
 *
 * score-keeper-stats.test.ts proves the accuracy equals viewShootingConversion
 * for the same events.
 */

import { computeScoreSide, type SideScore } from "../pro-tagger/pro-tagger-score";
import { SCORE_KINDS } from "../stats/ledger/scoreLedger";
import { SHOT_KINDS } from "../stats/reporting/teamStatsViews";
import { fraction, type MetricFraction } from "../stats/reporting/report-types";
import type { ScoreKeeperEvent } from "./score-keeper-storage";

export type ScoreKeeperTeamStats = {
  score: SideScore;
  goals: number;
  /** One-point scores. */
  points: number;
  twoPointers: number;
  /** Successful shots (every score is one successful shot). */
  scores: number;
  shots: number;
  wides: number;
  /** "Shot Missed" — saved, blocked, short or off the post. */
  missed: number;
  accuracy: MetricFraction;
};

export function scoreKeeperTeamStats(events: readonly ScoreKeeperEvent[], side: "FOR" | "OPP"): ScoreKeeperTeamStats {
  const own = events.filter((e) => e.teamSide === side);
  const count = (kind: ScoreKeeperEvent["kind"]) => own.filter((e) => e.kind === kind).length;
  const shots = own.filter((e) => SHOT_KINDS.includes(e.kind)).length;
  const scores = own.filter((e) => SCORE_KINDS.has(e.kind)).length;
  return {
    score: computeScoreSide(events, side),
    goals: count("GOAL"),
    points: count("POINT"),
    twoPointers: count("TWO_POINTER"),
    scores,
    shots,
    wides: count("WIDE"),
    missed: count("SHOT"),
    accuracy: fraction(scores, shots),
  };
}

/** Events in a graphic's scope: HT = first half only; FT = the whole match. */
export function eventsForPeriod(events: readonly ScoreKeeperEvent[], period: "HT" | "FT"): ScoreKeeperEvent[] {
  return period === "HT" ? events.filter((e) => e.half === 1) : [...events];
}

/** "Ballylanders lead by 3" / "Level" (HT, live) or "Ballylanders won by 3" / "Draw" (FT). Always names the team. */
export function marginText(home: string, away: string, homeTotal: number, awayTotal: number, final: boolean): string {
  const diff = homeTotal - awayTotal;
  if (diff === 0) return final ? "Draw" : "Level";
  const leader = diff > 0 ? home : away;
  return `${leader} ${final ? "won" : "lead"} by ${Math.abs(diff)}`;
}
