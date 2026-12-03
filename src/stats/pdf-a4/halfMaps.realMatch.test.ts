// Half-by-half maps on the real Ballylanders v Galbally fixture: the per-half
// counts the pages print must add up to the full-match figures already on the
// same pages, every map event must be plotted, and each marker must sit where
// its source event says once turned to the home team's view.
import { describe, expect, it } from "vitest";
import { buildHalfMapModel } from "./halfMaps";
import { buildMatchReport } from "../reporting/matchReport";
import { loadBallylandersGalballyFixture } from "../reporting/ballylanders-galbally-real-fixture";
import { resolveRestartOwner, restartWinningSide } from "../restarts/restartMetrics";

const fixture = loadBallylandersGalballyFixture();
const report = buildMatchReport({ events: fixture.events, homeTeam: fixture.homeTeam, awayTeam: fixture.awayTeam });
const events = report.events;
const dir = fixture.homeAttackingDirection;
const isRestart = (k: string) => k === "KICKOUT_WON" || k === "KICKOUT_CONCEDED";

// Same subsets as makeRestartVisualPage / makeTurnoverVisualPage.
const forTaken = events.filter((e) => isRestart(e.kind) && resolveRestartOwner(e) === "FOR");
const oppTaken = events.filter((e) => isRestart(e.kind) && resolveRestartOwner(e) === "OPP");
const toWon = events.filter((e) => (e.kind === "TURNOVER_WON" && e.teamSide === "FOR") || (e.kind === "TURNOVER_LOST" && e.teamSide === "OPP"));
const toLost = events.filter((e) => (e.kind === "TURNOVER_LOST" && e.teamSide === "FOR") || (e.kind === "TURNOVER_WON" && e.teamSide === "OPP"));

const sizes = (m: ReturnType<typeof buildHalfMapModel>) => m.halves.map((h) => h.points.length);

describe("Ballylanders v Galbally — half-by-half map reconciliation", () => {
  const forM = buildHalfMapModel(forTaken, dir, () => "");
  const oppM = buildHalfMapModel(oppTaken, dir, () => "");

  it("restarts taken: first half + second half = each team's full-match total, nothing left off", () => {
    expect(sizes(forM)).toEqual([4, 8]);
    expect(sizes(oppM)).toEqual([6, 6]);
    expect(forM.notPlotted).toEqual([]);
    expect(oppM.notPlotted).toEqual([]);
  });

  it("restart possession per half matches the page's H1 / H2 figures and the 14–10 total", () => {
    const won = (m: typeof forM, half: 0 | 1, side: "FOR" | "OPP") => m.halves[half].points.filter((p) => restartWinningSide(p.source) === side).length;
    const outcomes = report.chain.kickouts.outcomes;
    for (const [half, key] of [[0, "1H"], [1, "2H"]] as const) {
      const pageFor = outcomes.filter((o) => o.kickoutEvent.period === key && o.winningSide === "FOR").length;
      const pageOpp = outcomes.filter((o) => o.kickoutEvent.period === key && o.winningSide === "OPP").length;
      expect(won(forM, half, "FOR") + won(oppM, half, "FOR")).toBe(pageFor);
      expect(won(forM, half, "OPP") + won(oppM, half, "OPP")).toBe(pageOpp);
    }
    expect([report.chain.kickouts.won, report.chain.kickouts.lost]).toEqual([14, 10]);
    // Retained by the taking team, per half (cyan markers).
    expect([won(forM, 0, "FOR"), won(forM, 1, "FOR")]).toEqual([4, 6]);
    expect([won(oppM, 0, "OPP"), won(oppM, 1, "OPP")]).toEqual([5, 3]);
  });

  it("turnovers: per-half markers add up to the page's won / lost totals", () => {
    const w = buildHalfMapModel(toWon, dir, () => ""), l = buildHalfMapModel(toLost, dir, () => "");
    expect(sizes(w)).toEqual([3, 7]);
    expect(sizes(l)).toEqual([2, 8]);
    expect(w.notPlotted.length + l.notPlotted.length).toBe(0);
    expect([report.chain.turnovers.won, report.chain.turnovers.lost]).toEqual([3 + 7, 2 + 8]);
  });

  it("every plotted marker is its source event's position, turned 180° only in the half the home team attacked left", () => {
    for (const m of [forM, oppM, buildHalfMapModel(toWon, dir, () => ""), buildHalfMapModel(toLost, dir, () => "")]) {
      for (const h of m.halves) for (const p of h.points) {
        const sx = typeof p.source.x === "number" ? p.source.x : p.source.nx;
        const sy = typeof p.source.y === "number" ? p.source.y : p.source.ny;
        const homeLeft = (h.key === "1H") === (dir === "LEFT");
        expect(p.px).toBeCloseTo(homeLeft ? 1 - sx : sx, 9);
        expect(p.py).toBeCloseTo(homeLeft ? 1 - sy : sy, 9);
      }
    }
  });

  it("after the turn, each team's restarts sit at its own end in both halves", () => {
    const meanX = (m: typeof forM, half: 0 | 1) => m.halves[half].points.reduce((s, p) => s + p.px, 0) / m.halves[half].points.length;
    expect(meanX(forM, 0)).toBeLessThan(0.5);
    expect(meanX(forM, 1)).toBeLessThan(0.5);
    expect(meanX(oppM, 0)).toBeGreaterThan(0.5);
    expect(meanX(oppM, 1)).toBeGreaterThan(0.5);
  });
});
