/**
 * Outcome categories: analytical correctness and reconciliation (PR 1).
 *
 * Synthetic sequences pin each rule, the real fixtures prove the categories
 * reconcile to the engine's own recorded origins, and an independent
 * scan written here (not the engine's code) checks every turnover and free
 * origin of three real matches.
 */
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import type { MatchEventKind } from "../core/stats/stats-event-model";
import type { ChainableEvent } from "../stats/chains/chain-types";
import { buildPossessionOutcomeSummary } from "../stats/chains/possession-outcomes-engine";
import {
  OUTCOME_CATEGORIES,
  categorisePossession,
  categoryTotal,
  reconcileWithEngine,
  selectOutcomeInsights,
  summariseCategories,
  type OutcomeCategory,
} from "./outcomeCategories";

const here = dirname(fileURLToPath(import.meta.url));
const load = (rel: string) => JSON.parse(readFileSync(resolve(here, rel), "utf8")) as { events: ChainableEvent[] };

let n = 0;
function ev(kind: MatchEventKind, teamSide: "FOR" | "OPP", t: number | null, extra: Partial<ChainableEvent> = {}): ChainableEvent {
  n += 1;
  return {
    id: `s${n}`, kind, teamSide, period: "1H", segment: 1, nx: 0.5, ny: 0.5,
    matchClockSeconds: t, ...extra,
  } as ChainableEvent;
}
/** Categories of the turnover/free/kickout origins (first result of the family) for a hand-built sequence. */
function first(family: "kickouts" | "turnovers" | "frees", events: ChainableEvent[]) {
  const s = buildPossessionOutcomeSummary(events);
  return categorisePossession(s[family].results[0]);
}
const cat = (family: "kickouts" | "turnovers" | "frees", events: ChainableEvent[]): OutcomeCategory => first(family, events).category;

describe("category rule (one origin, hand-built sequences)", () => {
  it("a score by the team with the ball is SCORED, with the real value", () => {
    expect(first("turnovers", [ev("TURNOVER_WON", "FOR", 10), ev("POINT", "FOR", 20)])).toMatchObject({ category: "SCORED", scoringEvents: 1, goals: 0, pointsValue: 1 });
    expect(first("turnovers", [ev("TURNOVER_WON", "FOR", 10), ev("GOAL", "FOR", 20)])).toMatchObject({ category: "SCORED", goals: 1, pointsValue: 0 });
    expect(first("turnovers", [ev("TURNOVER_WON", "FOR", 10), ev("TWO_POINTER", "FOR", 20)])).toMatchObject({ category: "SCORED", pointsValue: 2 });
  });

  it("a wide is WIDE; a missed placed ball and a non-scoring shot are OTHER_SHOT, never WIDE", () => {
    expect(cat("turnovers", [ev("TURNOVER_WON", "FOR", 10), ev("WIDE", "FOR", 20)])).toBe("WIDE");
    expect(cat("frees", [ev("FREE_WON", "FOR", 10), ev("FREE_MISSED", "FOR", 20)])).toBe("OTHER_SHOT");
    expect(cat("turnovers", [ev("TURNOVER_WON", "FOR", 10), ev("SHOT", "FOR", 20)])).toBe("OTHER_SHOT");
  });

  it("losing the ball again is POSSESSION_LOST (recorded either way round)", () => {
    expect(cat("turnovers", [ev("TURNOVER_WON", "FOR", 10), ev("TURNOVER_LOST", "FOR", 20)])).toBe("POSSESSION_LOST");
    expect(cat("turnovers", [ev("TURNOVER_WON", "FOR", 10), ev("TURNOVER_WON", "OPP", 20)])).toBe("POSSESSION_LOST");
  });

  it("a stopping free is FREE_WON or FREE_CONCEDED relative to the team with the ball", () => {
    const won = first("turnovers", [ev("TURNOVER_WON", "FOR", 10), ev("FREE_WON", "FOR", 20)]);
    expect(won.category).toBe("FREE_WON");
    expect(cat("turnovers", [ev("TURNOVER_WON", "FOR", 10), ev("FREE_CONCEDED", "OPP", 20)])).toBe("FREE_WON");
    expect(cat("turnovers", [ev("TURNOVER_WON", "FOR", 10), ev("FREE_CONCEDED", "FOR", 20)])).toBe("FREE_CONCEDED");
    expect(cat("turnovers", [ev("TURNOVER_WON", "FOR", 10), ev("FREE_WON", "OPP", 20)])).toBe("FREE_CONCEDED");
    // The team with the ball is OPP when the turnover was won by OPP.
    expect(cat("turnovers", [ev("TURNOVER_WON", "OPP", 10), ev("FREE_WON", "OPP", 20)])).toBe("FREE_WON");
    expect(cat("turnovers", [ev("TURNOVER_WON", "OPP", 10), ev("FREE_WON", "FOR", 20)])).toBe("FREE_CONCEDED");
  });

  it("a later restart is OTHER_RECORDED", () => {
    expect(cat("turnovers", [ev("TURNOVER_WON", "FOR", 10), ev("KICKOUT_CONCEDED", "OPP", 20)])).toBe("OTHER_RECORDED");
  });

  it("an opposition attempt is annotated, and never beats a resolved outcome or a stopping free", () => {
    const afterAttempt = first("turnovers", [ev("TURNOVER_WON", "FOR", 10), ev("WIDE", "OPP", 15), ev("FREE_WON", "FOR", 20)]);
    expect(afterAttempt).toMatchObject({ category: "FREE_WON", oppositionAttempt: true });
    const scored = first("turnovers", [ev("TURNOVER_WON", "FOR", 10), ev("POINT", "OPP", 15), ev("POINT", "FOR", 25)]);
    expect(scored).toMatchObject({ category: "SCORED", oppositionAttempt: true });
  });

  it("an opposition attempt with nothing else recorded is OTHER_RECORDED, annotated", () => {
    expect(first("turnovers", [ev("TURNOVER_WON", "FOR", 10), ev("POINT", "OPP", 20)])).toMatchObject({ category: "OTHER_RECORDED", oppositionAttempt: true });
  });

  it("nothing recorded afterwards is NO_FURTHER_RECORDED, at the end of the data or when the window passes", () => {
    expect(first("turnovers", [ev("TURNOVER_WON", "FOR", 10)])).toMatchObject({ category: "NO_FURTHER_RECORDED", oppositionAttempt: false });
    expect(cat("turnovers", [ev("TURNOVER_WON", "FOR", 10), ev("POINT", "FOR", 200)])).toBe("NO_FURTHER_RECORDED"); // 60 s window
    expect(cat("frees", [ev("FREE_WON", "FOR", 10), ev("POINT", "FOR", 100)])).toBe("NO_FURTHER_RECORDED");        // 45 s window
    expect(cat("kickouts", [ev("KICKOUT_CONCEDED", "OPP", 10), ev("POINT", "FOR", 200)])).toBe("NO_FURTHER_RECORDED"); // 90 s window
  });

  it("kickouts: the shared possession-change rule maps to the same categories", () => {
    // OPP concedes a kickout, so FOR has the ball.
    const ko = (...rest: ChainableEvent[]) => cat("kickouts", [ev("KICKOUT_CONCEDED", "OPP", 10), ...rest]);
    expect(ko(ev("POINT", "FOR", 20))).toBe("SCORED");
    expect(ko(ev("WIDE", "FOR", 20))).toBe("WIDE");
    expect(ko(ev("TURNOVER_LOST", "FOR", 20))).toBe("POSSESSION_LOST");
    expect(ko(ev("FREE_WON", "FOR", 20))).toBe("FREE_WON");           // free kept by the team with the ball
    expect(ko(ev("FREE_WON", "OPP", 20))).toBe("FREE_CONCEDED");      // free awarded to the other team
    expect(ko(ev("SIDELINE_WON", "OPP", 20))).toBe("OTHER_RECORDED"); // restart awarded to the other team
    expect(ko(ev("KICKOUT_WON", "FOR", 20))).toBe("OTHER_RECORDED");  // next kickout
    expect(first("kickouts", [ev("KICKOUT_CONCEDED", "OPP", 10), ev("WIDE", "OPP", 20)])).toMatchObject({ category: "OTHER_RECORDED", oppositionAttempt: true });
  });

  it("missing clocks are reported as unknown, never as zero, and the window is not applied", () => {
    const events = [ev("TURNOVER_WON", "FOR", null), ev("POINT", "FOR", null)];
    expect(first("turnovers", events)).toMatchObject({ category: "SCORED", clockKnown: false });
    const s = summariseCategories(buildPossessionOutcomeSummary(events).turnovers.results);
    expect(s.unknownClockOrigins).toBe(1);
    expect(s.counts.SCORED).toBe(1);
  });
});

const FIXTURES_FOR_METADATA: Array<[string, ChainableEvent[]]> = [
  ["Ballylanders v Galbally, first half", load("../stats/reporting/fixtures/ballylanders-galbally-2026-11-07-ht.json").events],
  ["Ballylanders v Galbally, full match", load("../stats/reporting/fixtures/ballylanders-galbally-2026-09-29.json").events],
  ["events-only full-time match", load("./fixtures/events-only-fulltime.json").events],
];

describe("engine metadata is additive", () => {
  it.each(FIXTURES_FOR_METADATA)("every result carries complete metadata: %s", (_name, events) => {
    const s = buildPossessionOutcomeSummary(events);
    for (const fam of [s.kickouts, s.turnovers, s.frees]) for (const r of fam.results) {
      expect(r.stopReason).toBeDefined();
      expect(typeof r.sawOppositionAttempt).toBe("boolean");
      expect(typeof r.originClockKnown).toBe("boolean");
      if (r.outcome === "GOAL" || r.outcome === "POINT" || r.outcome === "WIDE" || r.outcome === "TURNOVER") {
        expect(r.stopReason).toBe("OUTCOME");
        expect(r.stopEvent).toBeNull();
      }
      if (r.stopReason === "FREE") expect(["FREE_WON", "FREE_CONCEDED"]).toContain(r.stopEvent?.kind);
      if (r.stopReason === "WINDOW" || r.stopReason === "END_OF_DATA") expect(r.stopEvent).toBeNull();
    }
  });

  it("records why each scan ended, and only for the right outcomes", () => {
    const s = buildPossessionOutcomeSummary([
      ev("TURNOVER_WON", "FOR", 10), ev("POINT", "FOR", 20),         // OUTCOME
      ev("TURNOVER_WON", "FOR", 100), ev("FREE_WON", "FOR", 110),    // FREE
      ev("TURNOVER_WON", "FOR", 300),                                // END_OF_DATA ... then a window case next
    ]);
    const r = s.turnovers.results;
    expect(r.map((x) => x.stopReason)).toEqual(["OUTCOME", "FREE", "END_OF_DATA"]);
    expect(r[0].stopEvent).toBeNull();
    expect(r[1].stopEvent?.kind).toBe("FREE_WON");
    expect(r.every((x) => typeof x.sawOppositionAttempt === "boolean")).toBe(true);
  });
});

const FIXTURES: Array<[string, ChainableEvent[]]> = [
  ["Ballylanders v Galbally, first half (real, anonymised)", load("../stats/reporting/fixtures/ballylanders-galbally-2026-11-07-ht.json").events],
  ["Ballylanders v Galbally, full match (real, anonymised)", load("../stats/reporting/fixtures/ballylanders-galbally-2026-09-29.json").events],
  ["events-only full-time match (real)", load("./fixtures/events-only-fulltime.json").events],
];
const flip = (events: ChainableEvent[]): ChainableEvent[] =>
  events.map((e) => ({
    ...e,
    teamSide: e.teamSide === "FOR" ? "OPP" : "FOR",
    restartOwner: e.restartOwner === "FOR" ? "OPP" : e.restartOwner === "OPP" ? "FOR" : e.restartOwner,
  }));

describe.each(FIXTURES)("reconciliation: %s", (_name, events) => {
  const summary = buildPossessionOutcomeSummary(events);
  const insights = selectOutcomeInsights(summary);
  const families = [["kickouts", summary.kickouts], ["turnovers", summary.turnovers], ["frees", summary.frees]] as const;

  it.each(families)("%s: categories add up to the recorded origins and to the engine's own counts", (name, fam) => {
    const cats = insights[name];
    expect(cats.all.origins).toBe(fam.total);
    expect(categoryTotal(cats.all)).toBe(fam.total);
    expect(categoryTotal(cats.homeBall) + categoryTotal(cats.awayBall)).toBe(fam.total);
    expect(reconcileWithEngine(fam, cats)).toEqual([]);
  });

  it("origins equal the recorded events (nothing dropped, nothing invented)", () => {
    const count = (...k: MatchEventKind[]) => events.filter((e) => k.includes(e.kind)).length;
    expect(summary.kickouts.total).toBe(count("KICKOUT_WON", "KICKOUT_CONCEDED"));
    expect(summary.turnovers.total).toBe(count("TURNOVER_WON", "TURNOVER_LOST"));
    expect(summary.frees.total).toBe(count("FREE_WON", "FREE_CONCEDED"));
  });

  it("scoring events are not the points value (a goal is one event worth three)", () => {
    for (const [name] of families) {
      const s = insights[name].all;
      expect(s.scoringEvents).toBe(s.counts.SCORED);
      expect(s.goals * 3 + s.pointsValue).toBeGreaterThanOrEqual(s.scoringEvents);
    }
  });

  it("every category key is one of the eight, and no result is uncategorised", () => {
    for (const [, fam] of families) for (const r of fam.results) expect(OUTCOME_CATEGORIES).toContain(categorisePossession(r).category);
  });

  it("team attribution: swapping the teams swaps home-ball and away-ball exactly", () => {
    const flipped = selectOutcomeInsights(buildPossessionOutcomeSummary(flip(events)));
    for (const [name] of families) {
      expect(flipped[name].homeBall.counts).toEqual(insights[name].awayBall.counts);
      expect(flipped[name].awayBall.counts).toEqual(insights[name].homeBall.counts);
    }
  });
});

describe("independent check of every turnover and free origin", () => {
  /** A deliberately separate scan: first definitive event, else the stopping free/restart, else attempt, else none. */
  function independent(events: ChainableEvent[], origin: ChainableEvent, windowSecs: number): OutcomeCategory {
    const sorted = [...events].filter((e) => !e.id.includes("-instant-score-")).sort((a, b) => clock(a) - clock(b));
    const clockOf = (e: ChainableEvent) => clock(e);
    const idx = sorted.indexOf(origin);
    const lost = origin.kind === "TURNOVER_LOST" || origin.kind === "FREE_CONCEDED";
    const ball: "FOR" | "OPP" = lost ? (origin.teamSide === "FOR" ? "OPP" : "FOR") : origin.teamSide;
    let oppAttempt = false;
    for (let j = idx + 1; j < sorted.length; j++) {
      const e = sorted[j];
      if (origin.matchClockSeconds != null && e.matchClockSeconds != null && clockOf(e) - clockOf(origin) > windowSecs) break;
      if (["KICKOUT_WON", "KICKOUT_CONCEDED"].includes(e.kind)) return "OTHER_RECORDED";
      if (e.kind === "FREE_WON" || e.kind === "FREE_CONCEDED") {
        const to = e.kind === "FREE_WON" ? e.teamSide : e.teamSide === "FOR" ? "OPP" : "FOR";
        return to === ball ? "FREE_WON" : "FREE_CONCEDED";
      }
      if (e.teamSide === ball) {
        if (["GOAL", "POINT", "TWO_POINTER", "FORTY_FIVE_TWO_POINT", "FREE_SCORED"].includes(e.kind)) return "SCORED";
        if (e.kind === "WIDE") return "WIDE";
        if (e.kind === "FREE_MISSED") return "OTHER_SHOT";
        if (e.kind === "TURNOVER_LOST") return "POSSESSION_LOST";
      } else {
        if (e.kind === "TURNOVER_WON") return "POSSESSION_LOST";
        if (["GOAL", "POINT", "TWO_POINTER", "FORTY_FIVE_TWO_POINT", "FREE_SCORED", "WIDE", "FREE_MISSED", "SHOT"].includes(e.kind)) oppAttempt = true;
      }
    }
    // An earlier non-scoring SHOT by the team with the ball is "other shot" only if nothing else decided it; checked below.
    return oppAttempt ? "OTHER_RECORDED" : "NO_FURTHER_RECORDED";
  }
  const clock = (e: ChainableEvent) => (e.period === "2H" ? 3600 : 0) + (e.matchClockSeconds ?? 0);

  it.each(FIXTURES)("%s", (_name, events) => {
    const s = buildPossessionOutcomeSummary(events);
    const check = (results: typeof s.turnovers.results, win: number) => {
      for (const r of results) {
        const got = categorisePossession(r).category;
        const want = independent(events, r.originEvent, win);
        // A non-scoring SHOT by the team with the ball, with nothing else recorded, is OTHER_SHOT.
        if (got === "OTHER_SHOT" && (want === "NO_FURTHER_RECORDED" || want === "OTHER_RECORDED" || want === "FREE_WON" || want === "FREE_CONCEDED")) {
          expect(r.outcome).toBe("SHOT");
          continue;
        }
        expect({ id: r.originEvent.id, got }).toEqual({ id: r.originEvent.id, got: want });
      }
    };
    check(s.turnovers.results, 60);
    check(s.frees.results, 45);
  });
});

describe("pinned figures for the events-only full-time match", () => {
  // Turnover and free rows are cross-checked origin by origin by the independent scan above.
  const i = selectOutcomeInsights(buildPossessionOutcomeSummary(load("./fixtures/events-only-fulltime.json").events));
  it("29 turnovers: 14 ended by a free, only 3 with nothing further recorded", () => {
    expect(i.turnovers.all.origins).toBe(29);
    expect(i.turnovers.all.counts).toEqual({
      SCORED: 1, WIDE: 2, OTHER_SHOT: 1, POSSESSION_LOST: 6, FREE_WON: 10, FREE_CONCEDED: 4, OTHER_RECORDED: 2, NO_FURTHER_RECORDED: 3,
    });
  });
  it("41 possession-free origins", () => {
    expect(i.frees.all.origins).toBe(41);
    expect(i.frees.all.counts).toEqual({
      SCORED: 6, WIDE: 4, OTHER_SHOT: 2, POSSESSION_LOST: 5, FREE_WON: 4, FREE_CONCEDED: 2, OTHER_RECORDED: 0, NO_FURTHER_RECORDED: 18,
    });
  });
  it("27 kickouts/puckouts", () => {
    expect(i.kickouts.all.origins).toBe(27);
    expect(categoryTotal(i.kickouts.all)).toBe(27);
  });
});

describe("kickout / puckout categories, worked out by hand", () => {
  // Nine restarts, spaced more than 90 s apart. FOR = Home, OPP = Away. "taken" = restartOwner.
  // Every expected value below was calculated by hand from this table, not from the selector:
  //
  //  #  t(s)  recorded                                                taken  ball  expected
  //  1    0   KICKOUT_WON FOR; POINT FOR @20                           Home   Home  SCORED (1 pt)
  //  2  200   KICKOUT_WON OPP; WIDE OPP @215                           Home   Away  WIDE
  //  3  400   KICKOUT_CONCEDED OPP; FREE_WON FOR @410                  Away   Home  FREE_WON
  //  4  600   KICKOUT_WON OPP; FREE_WON FOR @610 (free to the other)   Away   Away  FREE_CONCEDED
  //  5  800   KICKOUT_WON FOR; WIDE OPP @812                           Home   Home  OTHER_RECORDED + opposition attempt
  //  6 1000   KICKOUT_CONCEDED FOR; GOAL OPP @1008                     Home   Away  SCORED (1 goal)
  //  7 1200   KICKOUT_WON FOR; TURNOVER_LOST FOR @1215                 Home   Home  POSSESSION_LOST
  //  8 1400   KICKOUT_WON FOR (taken by Away); SIDELINE_WON OPP @1420  Away   Home  OTHER_RECORDED
  //  9 1600   KICKOUT_WON OPP; next event POINT OPP @1800 (> 90 s)     Away   Away  NO_FURTHER_RECORDED
  const k = (kind: MatchEventKind, side: "FOR" | "OPP", t: number, owner?: "FOR" | "OPP") =>
    ev(kind, side, t, owner ? { restartOwner: owner } : {});
  const events = [
    k("KICKOUT_WON", "FOR", 0, "FOR"), k("POINT", "FOR", 20),
    k("KICKOUT_WON", "OPP", 200, "FOR"), k("WIDE", "OPP", 215),
    k("KICKOUT_CONCEDED", "OPP", 400, "OPP"), k("FREE_WON", "FOR", 410),
    k("KICKOUT_WON", "OPP", 600, "OPP"), k("FREE_WON", "FOR", 610),
    k("KICKOUT_WON", "FOR", 800, "FOR"), k("WIDE", "OPP", 812),
    k("KICKOUT_CONCEDED", "FOR", 1000, "FOR"), k("GOAL", "OPP", 1008),
    k("KICKOUT_WON", "FOR", 1200, "FOR"), k("TURNOVER_LOST", "FOR", 1215),
    k("KICKOUT_WON", "FOR", 1400, "OPP"), k("SIDELINE_WON", "OPP", 1420),
    k("KICKOUT_WON", "OPP", 1600, "OPP"), k("POINT", "OPP", 1800),
  ];
  const summary = buildPossessionOutcomeSummary(events);
  const cats = selectOutcomeInsights(summary).kickouts;

  it("each restart lands in the hand-calculated category", () => {
    expect(summary.kickouts.results.map((r) => categorisePossession(r).category)).toEqual([
      "SCORED", "WIDE", "FREE_WON", "FREE_CONCEDED", "OTHER_RECORDED",
      "SCORED", "POSSESSION_LOST", "OTHER_RECORDED", "NO_FURTHER_RECORDED",
    ]);
  });

  it("Home has the ball after 5 restarts, Away after 4", () => {
    expect(cats.homeBall.origins).toBe(5);
    expect(cats.homeBall.counts).toEqual({ SCORED: 1, WIDE: 0, OTHER_SHOT: 0, POSSESSION_LOST: 1, FREE_WON: 1, FREE_CONCEDED: 0, OTHER_RECORDED: 2, NO_FURTHER_RECORDED: 0 });
    expect(cats.awayBall.origins).toBe(4);
    expect(cats.awayBall.counts).toEqual({ SCORED: 1, WIDE: 1, OTHER_SHOT: 0, POSSESSION_LOST: 0, FREE_WON: 0, FREE_CONCEDED: 1, OTHER_RECORDED: 0, NO_FURTHER_RECORDED: 1 });
    expect(cats.all.origins).toBe(9);
  });

  it("split by who took the restart: Home took 5, Away took 4", () => {
    expect(cats.takenByHome?.origins).toBe(5);
    expect(cats.takenByHome?.counts).toEqual({ SCORED: 2, WIDE: 1, OTHER_SHOT: 0, POSSESSION_LOST: 1, FREE_WON: 0, FREE_CONCEDED: 0, OTHER_RECORDED: 1, NO_FURTHER_RECORDED: 0 });
    expect(cats.takenByAway?.origins).toBe(4);
    expect(cats.takenByAway?.counts).toEqual({ SCORED: 0, WIDE: 0, OTHER_SHOT: 0, POSSESSION_LOST: 0, FREE_WON: 1, FREE_CONCEDED: 1, OTHER_RECORDED: 1, NO_FURTHER_RECORDED: 1 });
  });

  it("scoring events are counted separately from the score value", () => {
    expect(cats.homeBall).toMatchObject({ scoringEvents: 1, goals: 0, pointsValue: 1 });
    expect(cats.awayBall).toMatchObject({ scoringEvents: 1, goals: 1, pointsValue: 0 }); // one goal = 1 event, worth 3
    expect(cats.all.scoringEvents).toBe(2);
  });

  it("only restart 5 records an attempt by the other team", () => {
    expect(cats.homeBall.oppositionAttempts).toBe(1);
    expect(cats.awayBall.oppositionAttempts).toBe(0);
  });

  it("the engine's own figures are unchanged by the metadata", () => {
    expect([summary.kickouts.retainedCount, summary.kickouts.concededCount]).toEqual([5, 4]);
    expect(summary.kickouts.retained).toMatchObject({ goals: 0, points: 1, wides: 0, turnovers: 1, recycled: 3 });
    expect(summary.kickouts.conceded).toMatchObject({ goals: 1, points: 0, wides: 1, turnovers: 0, recycled: 2 });
    expect(reconcileWithEngine(summary.kickouts, cats)).toEqual([]);
  });
});

describe("summary", () => {
  it("every family has all eight categories, zero when empty", () => {
    const empty = summariseCategories([]);
    expect(empty.origins).toBe(0);
    expect(Object.keys(empty.counts).sort()).toEqual([...OUTCOME_CATEGORIES].sort());
    expect(categoryTotal(empty)).toBe(0);
  });
});
