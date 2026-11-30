/**
 * EX-1 (Guardian V1 C4R): the Scoring Map's "scores by source" uses the Full Review direct-breakdown
 * definition. A score with no recorded source (e.g. a shot changed to a score in Review Edit, or
 * legacy data) is Unattributed, never From play. Expected values are hand-counted from the events.
 */
import { describe, expect, it } from "vitest";
import type { LoggedMatchEvent } from "../../core/stats/saved-match";
import { buildDirectScoringBreakdown, classifyDirectScoreSource } from "../../stats/ledger/scoreLedger";
import type { ProTaggerSport } from "../pro-tagger-session";
import { mapSourceFromSavedMatch } from "./matchMapPerspective";
import { ev, savedMatch } from "./matchMapTestFixtures";
import { buildScoringMapView } from "./scoringMapView";

const tag = (...tags: string[]) => ({ tags });
// Lab Home: 1 point from play, 1 free (placed), 1 goal with no source, 1 point with no source; 1 wide.
const events: LoggedMatchEvent[] = [
  ev("POINT", "FOR", { ...tag("PLAY"), nx: 0.8, ny: 0.4 }),
  ev("POINT", "FOR", { ...tag("FREE"), nx: 0.82, ny: 0.5 }),
  ev("GOAL", "FOR", { tags: [], nx: 0.9, ny: 0.5 }),
  ev("POINT", "FOR", { tags: [], nx: 0.85, ny: 0.6 }),
  ev("WIDE", "FOR", { ...tag("PLAY"), nx: 0.8, ny: 0.7 }),
  ev("POINT", "OPP", { ...tag("PLAY"), nx: 0.2, ny: 0.5 }),
];
const view = (sport: ProTaggerSport, side: "FOR" | "OPP" = "FOR") =>
  buildScoringMapView(mapSourceFromSavedMatch(savedMatch({ events, sport })), side, "FT");

describe("EX-1 — scores without a recorded source are Unattributed", () => {
  for (const sport of ["gaelic", "ladies_football", "hurling", "camogie"] as ProTaggerSport[]) {
    it(`${sport}: from play / placed / unattributed partition every score`, () => {
      const m = view(sport);
      expect(m.sources.fromPlay).toEqual({ scores: 1, goals: 0, points: 1, total: 1 });
      expect(m.sources.placedBalls).toEqual({ scores: 1, goals: 0, points: 1, total: 1 });
      expect(m.sources.unattributed).toEqual({ scores: 2, goals: 1, points: 1, total: 4 });
      // Totals, scoring events and locations unchanged: 4 scores worth 6, 5 shots, all plotted.
      expect(m.shooting.scoringShots).toBe(4);
      expect(m.scores.totalValue).toBe(6);
      expect(m.markers).toHaveLength(5);
      expect(m.markers.every((k) => k.point != null)).toBe(true);
      expect(m.markers.map((k) => k.scoreSource)).toEqual(["PLAY", "PLACED", "UNATTRIBUTED", "UNATTRIBUTED", null]);
    });
  }

  it("the Scoring Map and the Full Review direct breakdown agree, score by score", () => {
    const direct = buildDirectScoringBreakdown(events);
    const row = (id: string) => direct.rows.find((r) => r.id === id)!.us;
    const m = view("gaelic");
    expect([m.sources.fromPlay.scores, m.sources.placedBalls.scores, m.sources.unattributed.scores]).toEqual([row("FROM_PLAY").scores, row("PLACED").scores, row("UNATTRIBUTED").scores]);
    expect([m.sources.fromPlay.total, m.sources.placedBalls.total, m.sources.unattributed.total]).toEqual([row("FROM_PLAY").value, row("PLACED").value, row("UNATTRIBUTED").value]);
  });

  it("the shared classifier: tagged sources as recorded, no tag → UNATTRIBUTED", () => {
    expect(events.slice(0, 4).map(classifyDirectScoreSource)).toEqual(["FROM_PLAY", "PLACED", "UNATTRIBUTED", "UNATTRIBUTED"]);
  });

  it("a team with no unattributed score shows a zero Unattributed source (the map then draws two columns)", () => {
    expect(view("gaelic", "OPP").sources.unattributed).toEqual({ scores: 0, goals: 0, points: 0, total: 0 });
  });

  it("no event is rewritten", () => {
    const before = JSON.stringify(events);
    view("hurling");
    expect(JSON.stringify(events)).toBe(before);
  });
});
