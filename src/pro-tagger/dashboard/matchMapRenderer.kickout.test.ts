import { describe, expect, it } from "vitest";
import type { LoggedMatchEvent } from "../../core/stats/saved-match";
import { buildKickoutMapView } from "./kickoutMapView";
import {
  KICKOUT_LOST_COLOUR,
  KICKOUT_MAP_HEIGHT,
  KICKOUT_RETAINED_COLOUR,
  MAP_WIDTH,
  drawKickoutMap,
  kickoutFilename,
} from "./matchMapRenderer";
import { mapSourceFromSavedMatch } from "./matchMapPerspective";
import { ev, savedMatch } from "./matchMapTestFixtures";

// Minimal recording context (same idea as matchMapRenderer.test.ts): records
// fill / fillRect ops with the colour in force, and every string drawn.
function recorder() {
  const fills: { op: "fill" | "fillRect"; colour: string; w?: number }[] = [];
  const texts: string[] = [];
  const state: Record<string, unknown> = { font: "10px sans-serif", textAlign: "left", fillStyle: "", strokeStyle: "" };
  const methods: Record<string, (...a: never[]) => unknown> = {
    measureText: (t: string) => ({ width: [...t].length * 5 }),
    fillText: (t: string) => { texts.push(t); },
    fill: () => { fills.push({ op: "fill", colour: String(state.fillStyle) }); },
    fillRect: (_x: number, _y: number, w: number) => { fills.push({ op: "fillRect", colour: String(state.fillStyle), w }); },
    createLinearGradient: () => ({ addColorStop: () => undefined }),
  };
  const ctx = new Proxy(state, {
    get: (t, p: string) => (p in methods ? methods[p] : p in t ? t[p] : () => undefined),
    set: (t, p: string, v) => { t[p] = v; return true; },
  }) as unknown as CanvasRenderingContext2D;
  return { ctx, fills, texts };
}

function ko(owner: "FOR" | "OPP", winner: "FOR" | "OPP", nx: number, period: "1H" | "2H" = "1H"): LoggedMatchEvent {
  return ev("KICKOUT_WON", winner, { restartOwner: owner, nx, ny: 0.4, x: nx, y: 0.4, period });
}

const OUR_1H = [
  ko("FOR", "FOR", 0.10), ko("FOR", "FOR", 0.20), ko("FOR", "OPP", 0.25),
  ko("FOR", "FOR", 0.50), ko("FOR", "OPP", 0.45), ko("FOR", "FOR", 0.80),
];
const draw = (events: readonly LoggedMatchEvent[], side: "FOR" | "OPP", half: "1H" | "2H") =>
  { const r = recorder(); drawKickoutMap(r.ctx, buildKickoutMapView(mapSourceFromSavedMatch(savedMatch({ events })), side, half)); return r; };

describe("Kickout Analysis graphic", () => {
  it("is 1080 × 1920", () => {
    expect([MAP_WIDTH, KICKOUT_MAP_HEIGHT]).toEqual([1080, 1920]);
  });

  it("our first half: every approved element is drawn with the right figures", () => {
    const { texts } = draw(OUR_1H, "FOR", "1H");
    for (const t of [
      "FIRST HALF · OUR KICKOUT ANALYSIS", "RETENTION", "67%", "4 of 6 retained", "KICKOUTS", "6",
      "Retained 4", "Lost 2", "KICKOUT RETENTION BY PITCH THIRD",
      "Defensive", "2/3", "67%", "Middle", "1/2", "50%", "Attacking", "1/1", "100%",
      "ATTACKING", "MIDDLE", "DEFENSIVE", "Kickout direction ↑ · First half", "HALF-TIME", "Kickout Map · Event Stats",
    ]) expect(texts, t).toContain(t);
  });

  it("markers and bars use cyan for retained and pink for lost, in the right numbers", () => {
    const { fills } = draw(OUR_1H, "FOR", "1H");
    // 4 retained / 2 lost markers, plus one legend dot each.
    expect(fills.filter((f) => f.op === "fill" && f.colour === KICKOUT_RETAINED_COLOUR)).toHaveLength(4 + 1);
    expect(fills.filter((f) => f.op === "fill" && f.colour === KICKOUT_LOST_COLOUR)).toHaveLength(2 + 1);
    // Bars (400 wide): defensive 2/3, middle 1/2, attacking 1/1 → cyan 267, 200, 400.
    const cyanBars = fills.filter((f) => f.op === "fillRect" && f.colour === KICKOUT_RETAINED_COLOUR).map((f) => f.w);
    expect(cyanBars).toEqual([267, 200, 400]);
  });

  it("opposition graphic: won-by-us wording, counts and percentages", () => {
    const evs = [ko("OPP", "OPP", 0.9), ko("OPP", "FOR", 0.8), ko("OPP", "FOR", 0.5), ko("OPP", "OPP", 0.5), ko("OPP", "OPP", 0.1)];
    const { texts, fills } = draw(evs, "OPP", "1H");
    for (const t of [
      "FIRST HALF · OPPOSITION KICKOUT ANALYSIS", "WON BY US", "40%", "2 of 5 kickouts",
      "Retained 3", "by opposition", "Won by us 2", "KICKOUTS WON BY US BY PITCH THIRD",
      "1/2", "50%", "0/1", "0%",
    ]) expect(texts, t).toContain(t);
    // Colour meaning is unchanged: cyan = kept by the taker, pink = won by us.
    expect(fills.filter((f) => f.op === "fill" && f.colour === KICKOUT_RETAINED_COLOUR)).toHaveLength(3 + 1);
    expect(fills.filter((f) => f.op === "fill" && f.colour === KICKOUT_LOST_COLOUR)).toHaveLength(2 + 1);
  });

  it("second half is labelled, and shows full time", () => {
    const { texts } = draw([ko("FOR", "FOR", 0.9, "2H"), ko("FOR", "OPP", 0.5, "2H")], "FOR", "2H");
    expect(texts).toContain("SECOND HALF · OUR KICKOUT ANALYSIS");
    expect(texts).toContain("FULL-TIME");
    expect(texts).toContain("Kickout direction ↑ · Second half");
    expect(texts).toContain("50%");
  });

  it("no kickouts: says so, never a 0% performance", () => {
    const { texts } = draw([ev("POINT", "FOR")], "FOR", "1H");
    expect(texts).toContain("No kickouts recorded");
    expect(texts).toContain("—");
    expect(texts).not.toContain("0%");
  });

  it("unplotted and unknown-taker kickouts are disclosed on the page", () => {
    const legacy = ev("KICKOUT_WON", "FOR", { nx: 0.2, ny: 0.4 });
    const noPos = ev("KICKOUT_WON", "FOR", { restartOwner: "FOR", nx: Number.NaN, ny: Number.NaN, x: Number.NaN, y: Number.NaN });
    const { texts } = draw([legacy, noPos, ko("FOR", "FOR", 0.3)], "FOR", "1H");
    expect(texts.some((t) => t.includes("1 of 2 not shown on the map"))).toBe(true);
    expect(texts.some((t) => t.includes("1 kickout with no recorded taker"))).toBe(true);
  });

  it("file names say match, half and team", () => {
    const v = buildKickoutMapView(mapSourceFromSavedMatch(savedMatch({ events: OUR_1H })), "OPP", "2H");
    expect(kickoutFilename(v)).toBe("ballylanders-v-galbally-second-half-kickout-map-galbally.png");
  });
});
