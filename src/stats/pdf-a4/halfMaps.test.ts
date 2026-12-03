import { describe, expect, it } from "vitest";
import { buildHalfMapModel, notPlottedNote, type HalfMapEvent } from "./halfMaps";
import { restartWinningSide } from "../restarts/restartMetrics";

type Ev = HalfMapEvent & { tags?: string[] };
const ev = (id: string, kind: Ev["kind"], teamSide: "FOR" | "OPP", period: Ev["period"], nx: number, ny: number, extra: Partial<Ev> = {}): Ev =>
  ({ id, kind, teamSide, period, nx, ny, ...extra });

// Asymmetric positions so a mirror on one axis only would be caught.
const H1 = ev("a", "TURNOVER_WON", "FOR", "1H", 0.8, 0.2);
const H2 = ev("b", "TURNOVER_WON", "FOR", "2H", 0.2, 0.7);

describe("half-by-half maps — orientation (home team always attacks left → right)", () => {
  it("home attacking RIGHT in the first half: 1H as stored, 2H turned 180° (both axes)", () => {
    const m = buildHalfMapModel([H1, H2], "RIGHT", () => "#fff");
    expect(m.halves[0].points.map((p) => [p.px, p.py])).toEqual([[0.8, 0.2]]);
    const [x, y] = [m.halves[1].points[0].px, m.halves[1].points[0].py];
    expect(x).toBeCloseTo(0.8); expect(y).toBeCloseTo(0.3);
  });

  it("home attacking LEFT in the first half: 1H turned, 2H as stored", () => {
    const m = buildHalfMapModel([H1, H2], "LEFT", () => "#fff");
    expect(m.halves[0].points[0].px).toBeCloseTo(0.2);
    expect(m.halves[0].points[0].py).toBeCloseTo(0.8);
    expect(m.halves[1].points.map((p) => [p.px, p.py])).toEqual([[0.2, 0.7]]);
  });

  it("the same physical spot in an attacking position reads attacking in both halves (ends swap at half-time)", () => {
    // Home attacks RIGHT in 1H (attacking end nx≈1), LEFT in 2H (attacking end nx≈0).
    const m = buildHalfMapModel([ev("p", "POINT", "FOR", "1H", 0.9, 0.5), ev("q", "POINT", "FOR", "2H", 0.1, 0.5)], "RIGHT", () => "#fff");
    expect(m.halves[0].points[0].px).toBeGreaterThan(2 / 3);
    expect(m.halves[1].points[0].px).toBeGreaterThan(2 / 3);
  });

  it("orientation is the same for both teams' events (one report orientation, no per-team mirror)", () => {
    const forE = ev("f", "KICKOUT_WON", "FOR", "2H", 0.1, 0.4);
    const oppE = ev("o", "KICKOUT_WON", "OPP", "2H", 0.1, 0.4);
    const m = buildHalfMapModel([forE, oppE], "RIGHT", () => "#fff");
    expect(m.halves[1].points[0].px).toBeCloseTo(m.halves[1].points[1].px);
    expect(m.halves[1].points[0].py).toBeCloseTo(m.halves[1].points[1].py);
  });

  it("uses x/y when present (as renderEventMarkers does) and turns them once", () => {
    const e = ev("x", "FREE_WON", "FOR", "2H", 0.5, 0.5, { x: 0.25, y: 0.1 });
    const m = buildHalfMapModel([e], "RIGHT", () => "#fff");
    expect(m.halves[1].points[0].px).toBeCloseTo(0.75);
    expect(m.halves[1].points[0].py).toBeCloseTo(0.9);
    expect(m.halves[1].points[0].display.nx).toBeCloseTo(0.5);
  });

  it("never changes stored coordinates (source objects untouched, display is a copy)", () => {
    const src = ev("s", "TURNOVER_LOST", "FOR", "2H", 0.3, 0.6, { x: 0.3, y: 0.6 });
    const before = JSON.stringify(src);
    const m = buildHalfMapModel([src], "RIGHT", () => "#fff");
    expect(JSON.stringify(src)).toBe(before);
    expect(m.halves[1].points[0].source).toBe(src);
    expect(m.halves[1].points[0].display).not.toBe(src);
  });

  it("does not double-normalise: building twice from the same sources gives the same positions", () => {
    const evts = [H1, H2];
    const a = buildHalfMapModel(evts, "LEFT", () => "#fff");
    const b = buildHalfMapModel(evts, "LEFT", () => "#fff");
    expect(b.halves.map((h) => h.points.map((p) => [p.px, p.py]))).toEqual(a.halves.map((h) => h.points.map((p) => [p.px, p.py])));
  });
});

describe("half-by-half maps — accounting", () => {
  it("every event is in exactly one place: first half, second half, or not plotted with a reason", () => {
    const evts = [
      H1, H2,
      ev("nohalf", "TURNOVER_WON", "FOR", null, 0.5, 0.5),
      ev("et", "TURNOVER_WON", "FOR", "ET1" as never, 0.5, 0.5),   // an unsupported period from an older record
      ev("noloc", "TURNOVER_WON", "FOR", "1H", Number.NaN, Number.NaN),
    ];
    const m = buildHalfMapModel(evts, "RIGHT", () => "#fff");
    const ids = [...m.halves.flatMap((h) => h.points.map((p) => p.source.id)), ...m.notPlotted.map((n) => n.source.id)];
    expect(ids.sort()).toEqual(evts.map((e) => e.id).sort());
    expect(m.total).toBe(5);
    expect(m.notPlotted.map((n) => [n.source.id, n.reason])).toEqual([["nohalf", "NO_HALF"], ["et", "NO_HALF"], ["noloc", "NO_LOCATION"]]);
    expect(notPlottedNote(m)).toBe("3 events not plotted: 2 with no half recorded, 1 with no location");
  });

  it("no note when every event is plotted", () => {
    expect(notPlottedNote(buildHalfMapModel([H1, H2], "RIGHT", () => "#fff"))).toBeNull();
  });

  it("overlapping markers are all kept (one point per source event)", () => {
    const same = [ev("1", "TURNOVER_WON", "FOR", "1H", 0.4, 0.4), ev("2", "TURNOVER_WON", "FOR", "1H", 0.4, 0.4), ev("3", "TURNOVER_WON", "FOR", "1H", 0.4, 0.4)];
    const m = buildHalfMapModel(same, "RIGHT", () => "#fff");
    expect(m.halves[0].points.map((p) => p.source.id)).toEqual(["1", "2", "3"]);
  });
});

describe("half-by-half maps — marker meaning", () => {
  it("restart colour = retained by the taking team (cyan) / won by the opposition (pink), from restartWinningSide", () => {
    const evts = [
      ev("k1", "KICKOUT_WON", "OPP", "1H", 0.1, 0.5),       // OPP took, OPP kept
      ev("k2", "KICKOUT_CONCEDED", "OPP", "2H", 0.9, 0.5),  // OPP took, FOR won it
    ];
    const m = buildHalfMapModel(evts, "RIGHT", (e) => (restartWinningSide(e) === "OPP" ? "cyan" : "pink"));
    expect(m.halves[0].points[0].colour).toBe("cyan");
    expect(m.halves[1].points[0].colour).toBe("pink");
  });

  it("a historical opposition TURNOVER_LOST on the home 'won' map keeps its source record and takes the map's colour", () => {
    const legacy = ev("legacy", "TURNOVER_LOST", "OPP", "1H", 0.6, 0.3);
    const m = buildHalfMapModel([legacy], "RIGHT", () => "#a78bfa");
    expect(m.halves[0].points[0].colour).toBe("#a78bfa");
    expect(m.halves[0].points[0].source.kind).toBe("TURNOVER_LOST");
    expect(m.halves[0].points[0].source.teamSide).toBe("OPP");
  });
});
