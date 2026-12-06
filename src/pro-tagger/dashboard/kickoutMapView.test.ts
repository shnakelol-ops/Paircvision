import { describe, expect, it } from "vitest";
import type { LoggedMatchEvent } from "../../core/stats/saved-match";
import { computeRestartMetrics } from "../../stats/restarts/restartMetrics";
import { buildKickoutMapView } from "./kickoutMapView";
import { buildScopedMapReport, mapSourceFromSavedMatch, type MapTeamSide } from "./matchMapPerspective";
import { deepFreeze, ev, savedMatch } from "./matchMapTestFixtures";

// Home ("us", FOR) attacks RIGHT in the first half and LEFT in the second;
// Away attacks the other way. A taker's DEFENSIVE third is its own goal end:
//   Home 1H nx 0–⅓ · Home 2H nx ⅔–1 · Away 1H nx ⅔–1 · Away 2H nx 0–⅓.
// Expected values below are worked out by hand from these stored positions.

type Taker = "FOR" | "OPP";
/** One kickout taken by `owner` and won by `winner`, tapped at nx / ny, in `period`. */
function ko(owner: Taker, winner: Taker, nx: number, period: "1H" | "2H" = "1H", extra: Partial<LoggedMatchEvent> = {}): LoggedMatchEvent {
  return ev("KICKOUT_WON", winner, { restartOwner: owner, nx, ny: 0.4, x: nx, y: 0.4, period, ...extra });
}

function view(events: readonly LoggedMatchEvent[], side: MapTeamSide, half: "1H" | "2H", over: Parameters<typeof savedMatch>[0]["restoreContext"] | undefined = undefined) {
  const m = savedMatch({ events, ...(over ? { restoreContext: over } : {}) });
  return buildKickoutMapView(mapSourceFromSavedMatch(m), side, half);
}

const thirds = (v: ReturnType<typeof view>) => Object.fromEntries((v.thirds ?? []).map((t) => [t.third, `${t.shown}/${t.fraction.total}:${t.shownPercent}`]));

describe("Our kickouts — first half", () => {
  // Home's own kickouts, first half (Home attacks right):
  //   DEFENSIVE (nx<⅓): 0.10 kept, 0.20 kept, 0.25 lost
  //   MIDDLE:           0.50 kept, 0.45 lost
  //   ATTACKING (nx>⅔): 0.80 kept
  // Noise that must not appear: an Away kickout, and second-half Home kickouts.
  const events = [
    ko("FOR", "FOR", 0.10), ko("FOR", "FOR", 0.20), ko("FOR", "OPP", 0.25),
    ko("FOR", "FOR", 0.50), ko("FOR", "OPP", 0.45), ko("FOR", "FOR", 0.80),
    ko("OPP", "OPP", 0.90), ko("OPP", "FOR", 0.85),
    ko("FOR", "FOR", 0.90, "2H"), ko("FOR", "OPP", 0.70, "2H"), ko("OPP", "OPP", 0.10, "2H"),
  ];
  const v = view(deepFreeze(events), "FOR", "1H");

  it("headline and counts: 4 of 6 retained = 67%", () => {
    expect(v.perspective).toBe("OUR");
    expect(v.title).toBe("FIRST HALF · OUR KICKOUT ANALYSIS");
    expect(v.headline).toMatchObject({ label: "RETENTION", detail: "4 of 6 retained" });
    expect(v.headline.fraction).toEqual({ retained: 4, lost: 2, total: 6, percent: 67 });
    expect(v.outcomeRows.map((r) => [r.label, r.count])).toEqual([["Retained", 4], ["Lost", 2]]);
    expect(v.totals.total).toBe(v.totals.retained + v.totals.lost);
  });

  it("pitch thirds, defensive at the bottom of the taker's frame", () => {
    expect(thirds(v)).toEqual({ DEFENSIVE: "2/3:67", MIDDLE: "1/2:50", ATTACKING: "1/1:100" });
    expect(v.thirds!.map((t) => t.label)).toEqual(["Defensive", "Middle", "Attacking"]);
    expect(v.thirdsTotal).toBe(6);
  });

  it("markers: only this half's own kickouts, cyan outcomes right, positions in the Home frame (attack up)", () => {
    expect(v.markers).toHaveLength(6);
    expect(v.markers.filter((m) => m.outcome === "RETAINED")).toHaveLength(4);
    // Home attacking right: portrait py = 1 − nx, px = ny.
    const first = v.markers[0].point!;
    expect(first.py).toBeCloseTo(0.9, 9);
    expect(first.px).toBeCloseTo(0.4, 9);
  });

  it("the header score is the half-time score (no second-half events)", () => {
    expect(v.scopeLabel).toBe("HALF-TIME");
    expect(v.period).toBe("HT");
    expect(v.caption).toBe("Kickout direction ↑ · First half");
  });

  it("a half-time graphic is identical whether or not second-half events exist", () => {
    const firstHalfOnly = events.filter((e) => e.period === "1H");
    expect(view(firstHalfOnly, "FOR", "1H")).toEqual(v);
  });
});

describe("Our kickouts — second half", () => {
  it("second-half events only, frame rotated so Home still attacks up", () => {
    // Home attacks LEFT in the second half: its own goal end is nx high.
    //   0.90 kept (DEFENSIVE), 0.80 lost (DEFENSIVE), 0.50 kept (MIDDLE), 0.10 kept (ATTACKING)
    const v = view([ko("FOR", "FOR", 0.10), ko("FOR", "FOR", 0.9, "2H"), ko("FOR", "OPP", 0.8, "2H"), ko("FOR", "FOR", 0.5, "2H"), ko("FOR", "FOR", 0.1, "2H")], "FOR", "2H");
    expect(v.title).toBe("SECOND HALF · OUR KICKOUT ANALYSIS");
    expect(v.scopeLabel).toBe("FULL-TIME");
    expect(v.headline.fraction).toEqual({ retained: 3, lost: 1, total: 4, percent: 75 });
    expect(thirds(v)).toEqual({ DEFENSIVE: "1/2:50", MIDDLE: "1/1:100", ATTACKING: "1/1:100" });
    expect(v.markers.map((m) => Number(m.point!.py.toFixed(3)))).toEqual([0.9, 0.8, 0.5, 0.1]);
    expect(v.caption).toBe("Kickout direction ↑ · Second half");
  });

  it("halves are independent and together cover every own kickout exactly once", () => {
    const evs = [ko("FOR", "FOR", 0.1), ko("FOR", "OPP", 0.3), ko("FOR", "FOR", 0.9, "2H"), ko("FOR", "FOR", 0.6, "2H"), ko("FOR", "OPP", 0.7, "2H")];
    const a = view(evs, "FOR", "1H"), b = view(evs, "FOR", "2H");
    expect([a.totals.total, b.totals.total]).toEqual([2, 3]);
    expect(a.totals.total + b.totals.total).toBe(5);
    expect(new Set([...a.markers, ...b.markers].map((m) => m.id)).size).toBe(5);
  });
});

describe("Opposition kickouts — won by us", () => {
  // Away's own kickouts, first half (Away attacks LEFT, so its defensive third is nx > ⅔):
  //   DEFENSIVE: 0.90 kept by Away, 0.80 won by us
  //   MIDDLE:    0.50 won by us, 0.50 kept by Away
  //   ATTACKING: 0.10 kept by Away
  const events = [
    ko("OPP", "OPP", 0.9), ko("OPP", "FOR", 0.8), ko("OPP", "FOR", 0.5), ko("OPP", "OPP", 0.5), ko("OPP", "OPP", 0.1),
    ko("FOR", "FOR", 0.1), ko("FOR", "OPP", 0.2),
  ];
  const v = view(events, "OPP", "1H");

  it("headline is won by us ÷ opposition kickouts: 2 of 5 = 40%", () => {
    expect(v.perspective).toBe("OPPOSITION");
    expect(v.title).toBe("FIRST HALF · OPPOSITION KICKOUT ANALYSIS");
    expect(v.team).toMatchObject({ role: "AWAY" });
    expect(v.headline).toMatchObject({ label: "WON BY US", detail: "2 of 5 kickouts" });
    expect(v.headline.fraction.percent).toBe(40);
    expect(v.totals).toMatchObject({ total: 5, retained: 3, lost: 2 });
    expect(v.outcomeRows).toEqual([
      { outcome: "RETAINED", label: "Retained", sub: "by opposition", count: 3 },
      { outcome: "LOST", label: "Won by us", sub: null, count: 2 },
    ]);
    expect(v.thirdsTitle).toBe("KICKOUTS WON BY US BY PITCH THIRD");
  });

  it("thirds count kickouts won by us, in the opposition's own frame", () => {
    expect(thirds(v)).toEqual({ DEFENSIVE: "1/2:50", MIDDLE: "1/2:50", ATTACKING: "0/1:0" });
  });

  it("markers keep the shared colour meaning: retained (cyan) = kept by the taker, lost (pink) = won by us", () => {
    expect(v.markers.map((m) => m.outcome)).toEqual(["RETAINED", "LOST", "LOST", "RETAINED", "RETAINED"]);
  });

  it("agrees with the canonical Won on Their Kickout figure", () => {
    const m2 = mapSourceFromSavedMatch(savedMatch({ events }));
    const canon = computeRestartMetrics(buildScopedMapReport(m2, "HT").chain.kickouts.outcomes).oppKickoutWinRate.h1;
    expect([canon.num, canon.den, canon.pct]).toEqual([2, 5, 40]);
  });
});

describe("Reconciliation with the canonical restart metrics", () => {
  it("own retention per half equals computeRestartMetrics", () => {
    const evs = [ko("FOR", "FOR", 0.2), ko("FOR", "OPP", 0.4), ko("FOR", "FOR", 0.6), ko("FOR", "FOR", 0.9, "2H"), ko("FOR", "OPP", 0.4, "2H"), ko("OPP", "FOR", 0.9, "2H")];
    const src = mapSourceFromSavedMatch(savedMatch({ events: evs }));
    const canon = computeRestartMetrics(buildScopedMapReport(src, "FT").chain.kickouts.outcomes).ownKickoutRetention;
    for (const [half, f] of [["1H", canon.h1], ["2H", canon.h2]] as const) {
      const v = buildKickoutMapView(src, "FOR", half);
      expect([v.totals.retained, v.totals.total, v.totals.percent]).toEqual([f.num, f.den, f.pct]);
    }
  });
});

describe("Honest empty and partial data", () => {
  it("no kickouts: no percentage, no zero-performance claim", () => {
    const v = view([ev("POINT", "FOR")], "FOR", "1H");
    expect(v.totals).toEqual({ retained: 0, lost: 0, total: 0, percent: null });
    expect(v.headline.fraction.percent).toBeNull();
    expect(v.headline.detail).toBe("No kickouts recorded");
    expect(v.thirds!.every((t) => t.shownPercent === null)).toBe(true);
    expect(v.markers).toEqual([]);
  });

  it("all retained = 100%, all lost = 0% (a real zero, because kickouts happened)", () => {
    const kept = view([ko("FOR", "FOR", 0.2), ko("FOR", "FOR", 0.5)], "FOR", "1H");
    expect(kept.headline.fraction.percent).toBe(100);
    const lost = view([ko("FOR", "OPP", 0.2), ko("FOR", "OPP", 0.5)], "FOR", "1H");
    expect(lost.headline.fraction.percent).toBe(0);
  });

  it("opposition retains every kickout: 0% won by us; we win every one: 100%", () => {
    expect(view([ko("OPP", "OPP", 0.9), ko("OPP", "OPP", 0.8)], "OPP", "1H").headline.fraction.percent).toBe(0);
    expect(view([ko("OPP", "FOR", 0.9), ko("OPP", "FOR", 0.8)], "OPP", "1H").headline.fraction.percent).toBe(100);
  });

  it("rounding is half-up at exact .5 (1/8 → 13%, 3/8 → 38%)", () => {
    const mk = (kept: number) => [...Array(8)].map((_, i) => ko("FOR", i < kept ? "FOR" : "OPP", 0.5));
    expect(view(mk(1), "FOR", "1H").headline.fraction.percent).toBe(13);
    expect(view(mk(3), "FOR", "1H").headline.fraction.percent).toBe(38);
  });

  it("a kickout without a valid position still counts, is not drawn, and is reported", () => {
    const v = view([ko("FOR", "FOR", 0.2), ko("FOR", "OPP", Number.NaN, "1H", { x: Number.NaN, y: Number.NaN })], "FOR", "1H");
    expect(v.totals).toMatchObject({ total: 2, retained: 1, lost: 1, percent: 50 });
    expect(v.markers.filter((m) => m.point)).toHaveLength(1);
    expect(v.location).toMatchObject({ plotted: 1, notPlotted: 1 });
    expect(v.thirdsTotal).toBe(1);
  });

  it("a kickout with no recorded taker is excluded from both teams and counted in a note", () => {
    const legacy = ev("KICKOUT_WON", "FOR", { nx: 0.2, ny: 0.4 }); // no restartOwner
    const our = view([legacy, ko("FOR", "FOR", 0.3)], "FOR", "1H");
    const opp = view([legacy, ko("OPP", "OPP", 0.8)], "OPP", "1H");
    expect(our.totals.total).toBe(1);
    expect(opp.totals.total).toBe(1);
    expect(our.unknownTaker).toBe(1);
    expect(our.unknownTakerNote).toBe("1 kickout with no recorded taker — not included");
  });

  it("no recorded attack direction: positions as captured, no thirds, never guessed", () => {
    const v = view([ko("FOR", "FOR", 0.2)], "FOR", "1H", { matchState: "FULL_TIME", currentHalf: 2, matchTimeSeconds: 3600 } as never);
    expect(v.orientation.status).toBe("AS_CAPTURED");
    expect(v.thirds).toBeNull();
    expect(v.totals.total).toBe(1);
  });

  it("several kickouts at the same spot are all kept", () => {
    const v = view([ko("FOR", "FOR", 0.3), ko("FOR", "OPP", 0.3), ko("FOR", "FOR", 0.3)], "FOR", "1H");
    expect(v.markers).toHaveLength(3);
    expect(new Set(v.markers.map((m) => `${m.point!.px},${m.point!.py}`)).size).toBe(1);
  });

  it("an undone then re-entered kickout counts once (only stored events exist)", () => {
    // Undo removes the stored event, so the corrected capture is the only record.
    const v = view([ko("FOR", "OPP", 0.3)], "FOR", "1H");
    expect(v.totals).toMatchObject({ total: 1, retained: 0, lost: 1 });
  });

  it("hurling and camogie say puckout", () => {
    const m = savedMatch({ events: [ko("FOR", "FOR", 0.2)], sport: "hurling" });
    const v = buildKickoutMapView(mapSourceFromSavedMatch(m), "FOR", "1H");
    expect(v.title).toBe("FIRST HALF · OUR PUCKOUT ANALYSIS");
    expect(v.termPlural).toBe("PUCKOUTS");
  });

  it("never mutates the stored events", () => {
    const frozen = deepFreeze([ko("FOR", "FOR", 0.2), ko("OPP", "FOR", 0.8, "2H")]);
    expect(() => view(frozen, "FOR", "1H")).not.toThrow();
    expect(() => view(frozen, "OPP", "2H")).not.toThrow();
  });
});
