import { describe, expect, it } from "vitest";
import type { LoggedMatchEvent } from "../core/stats/saved-match";
import { buildMatchReport } from "../stats/reporting/matchReport";
import { viewShootingConversion } from "../stats/reporting/teamStatsViews";
import { eventsForPeriod, marginText, scoreKeeperTeamStats } from "./score-keeper-stats";
import type { ScoreKeeperEvent, ScoreKeeperKind } from "./score-keeper-storage";

let n = 0;
function ev(kind: ScoreKeeperKind, teamSide: "FOR" | "OPP", half: 1 | 2 = 1): ScoreKeeperEvent {
  n += 1;
  return { id: `e${n}`, kind, teamSide, half, matchClockSeconds: n * 30, createdAt: n };
}

// The approved example: 1 goal, 3 points, 1 two-pointer, 2 wides, 1 shot missed.
const HOME = [
  ev("GOAL", "FOR"), ev("POINT", "FOR"), ev("POINT", "FOR"), ev("POINT", "FOR"),
  ev("TWO_POINTER", "FOR"), ev("WIDE", "FOR"), ev("WIDE", "FOR"), ev("SHOT", "FOR"),
];
const AWAY = [ev("POINT", "OPP"), ev("WIDE", "OPP"), ev("POINT", "OPP", 2), ev("SHOT", "OPP", 2)];
const EVENTS = [...HOME, ...AWAY];

describe("Score Keeper team stats (canonical definitions)", () => {
  it("scores the approved example as 1-05 (8), 5 of 8 shots, 63%", () => {
    const s = scoreKeeperTeamStats(EVENTS, "FOR");
    expect(s.score).toEqual({ goals: 1, points: 5, total: 8 });
    expect(s.goals).toBe(1);
    expect(s.points).toBe(3);
    expect(s.twoPointers).toBe(1);
    expect(s.scores).toBe(5);
    expect(s.shots).toBe(8);
    expect(s.wides).toBe(2);
    expect(s.missed).toBe(1);
    // 62.5% — the shared fraction() rounding shows 63.
    expect(s.accuracy).toEqual({ num: 5, den: 8, pct: 63 });
  });

  it("counts each tap once: a score is one successful shot, never a second shot", () => {
    const s = scoreKeeperTeamStats([ev("GOAL", "FOR"), ev("TWO_POINTER", "FOR")], "FOR");
    expect(s.shots).toBe(2);
    expect(s.scores).toBe(2);
    expect(s.score.total).toBe(5);
  });

  it("attributes every event to its own team only", () => {
    const a = scoreKeeperTeamStats(EVENTS, "OPP");
    expect(a.score).toEqual({ goals: 0, points: 2, total: 2 });
    expect(a.shots).toBe(4);
    expect(a.wides).toBe(1);
    expect(a.missed).toBe(1);
    expect(a.accuracy.pct).toBe(50);
  });

  it("zero shots is an empty fraction, never a percentage", () => {
    const s = scoreKeeperTeamStats([], "FOR");
    expect(s.accuracy).toEqual({ num: 0, den: 0, pct: 0 });
    expect(s.shots).toBe(0);
    expect(s.score).toEqual({ goals: 0, points: 0, total: 0 });
  });

  it("matches Event Stats' viewShootingConversion for the same outcomes", () => {
    // Test-only bridge into the report engine: Score Keeper itself never stores or
    // builds pitch coordinates; the report type requires them, so they are filled here.
    const asLogged = EVENTS.map((e) => ({
      ...e, type: e.kind, period: e.half === 1 ? "1H" : "2H", segment: 1, nx: 0.5, ny: 0.5, x: 0.5, y: 0.5,
      timestamp: e.matchClockSeconds,
    })) as unknown as LoggedMatchEvent[];
    const report = buildMatchReport({ events: asLogged, homeTeam: "H", awayTeam: "A" });
    for (const side of ["FOR", "OPP"] as const) {
      expect(scoreKeeperTeamStats(EVENTS, side).accuracy).toEqual(viewShootingConversion(report, side));
    }
  });

  it("HT uses first-half events only; FT uses the whole match", () => {
    expect(scoreKeeperTeamStats(eventsForPeriod(EVENTS, "HT"), "OPP").score.total).toBe(1);
    expect(scoreKeeperTeamStats(eventsForPeriod(EVENTS, "FT"), "OPP").score.total).toBe(2);
  });
});

describe("margin wording names the team (CLAUDE.md attribution rule)", () => {
  it("live / half-time", () => {
    expect(marginText("Ballylanders", "Galbally", 8, 2, false)).toBe("Ballylanders lead by 6");
    expect(marginText("Ballylanders", "Galbally", 2, 5, false)).toBe("Galbally lead by 3");
    expect(marginText("Ballylanders", "Galbally", 4, 4, false)).toBe("Level");
  });
  it("full-time", () => {
    expect(marginText("Ballylanders", "Galbally", 17, 12, true)).toBe("Ballylanders won by 5");
    expect(marginText("Ballylanders", "Galbally", 9, 9, true)).toBe("Draw");
  });
});
