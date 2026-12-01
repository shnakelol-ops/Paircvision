/**
 * score-keeper-timeline.ts
 *
 * The Match Timeline's display model, built from the stored events only:
 *  - order: the stored event order (the order taps were recorded; Undo
 *    removes from the end, so the list always matches what is stored);
 *  - time: each event's stored match clock (seconds into its half) —
 *    the same clock and mm:ss format the capture screen shows;
 *  - running score: computeScoreSide (pro-tagger-score.ts) over every event
 *    up to and including this one — the validated score calculation.
 * Nothing is inferred, re-timed or added.
 */

import { computeScoreSide, fmtGP, type SideScore } from "../pro-tagger/pro-tagger-score";
import { SCORE_KINDS } from "../stats/ledger/scoreLedger";
import type { ScoreKeeperEvent, ScoreKeeperKind, ScoreKeeperMatch } from "./score-keeper-storage";

export type TimelineFilter = "ALL" | "SCORES";

export const OUTCOME_LABEL: Record<ScoreKeeperKind, string> = {
  GOAL: "Goal", POINT: "Point", TWO_POINTER: "2-Pointer", SHOT: "Shot Missed", WIDE: "Wide",
};

export type TimelineRow = {
  id: string;
  time: string;
  teamSide: "FOR" | "OPP";
  outcome: string;
  isScore: boolean;
  /** Score after this event, e.g. "1-05 – 0-01". */
  runningScore: string;
};

export type TimelineSummary = { label: string; home: SideScore; away: SideScore; text: string };

export type TimelineHalf = {
  half: 1 | 2;
  title: string;
  rows: TimelineRow[];
  /** "Half-time" / "Full-time" once that period has ended; otherwise "Score so far" while it is being played; null if not reached. */
  summary: TimelineSummary | null;
};

export type MatchTimeline = { halves: TimelineHalf[]; current: TimelineSummary };

export function fmtMatchClock(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds));
  return `${String(Math.floor(s / 60)).padStart(2, "0")}:${String(s % 60).padStart(2, "0")}`;
}

function scoreText(home: SideScore, away: SideScore): string {
  return `${fmtGP(home.goals, home.points)} – ${fmtGP(away.goals, away.points)}`;
}

function summary(label: string, events: readonly ScoreKeeperEvent[]): TimelineSummary {
  const home = computeScoreSide(events, "FOR");
  const away = computeScoreSide(events, "OPP");
  return { label, home, away, text: scoreText(home, away) };
}

export function buildMatchTimeline(match: Pick<ScoreKeeperMatch, "events" | "matchState">, filter: TimelineFilter): MatchTimeline {
  const { events, matchState } = match;
  const rowsByHalf: Record<1 | 2, TimelineRow[]> = { 1: [], 2: [] };
  events.forEach((e, i) => {
    const isScore = SCORE_KINDS.has(e.kind);
    if (filter === "SCORES" && !isScore) return;
    const upTo = events.slice(0, i + 1);
    rowsByHalf[e.half].push({
      id: e.id,
      time: fmtMatchClock(e.matchClockSeconds),
      teamSide: e.teamSide,
      outcome: OUTCOME_LABEL[e.kind],
      isScore,
      runningScore: scoreText(computeScoreSide(upTo, "FOR"), computeScoreSide(upTo, "OPP")),
    });
  });

  const firstHalfOver = matchState === "HALF_TIME" || matchState === "SECOND_HALF" || matchState === "FULL_TIME";
  const secondHalfStarted = matchState === "SECOND_HALF" || matchState === "FULL_TIME";
  const firstHalfEvents = events.filter((e) => e.half === 1);

  const halves: TimelineHalf[] = [
    {
      half: 1,
      title: "First half",
      rows: rowsByHalf[1],
      summary: firstHalfOver ? summary("Half-time", firstHalfEvents) : matchState === "FIRST_HALF" ? summary("Score so far", events) : null,
    },
  ];
  if (secondHalfStarted || rowsByHalf[2].length > 0) {
    halves.push({
      half: 2,
      title: "Second half",
      rows: rowsByHalf[2],
      summary: matchState === "FULL_TIME" ? summary("Full-time", events) : summary("Score so far", events),
    });
  }
  return { halves, current: summary(matchState === "FULL_TIME" ? "Full-time" : "Score", events) };
}
