/**
 * EX-2 (Guardian V1 C4R): the live Share Summary PNG reads its method, restart and discipline rows
 * from the verified report definitions, for both teams, in the sport's own wording. Expected values
 * are hand-counted from the events below (Event Stats stores both teams' turnovers on the home row:
 * TURNOVER_LOST = the away team won the ball).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { LoggedMatchEvent } from "../core/stats/saved-match";
import { buildStatsShareCardPng } from "./statsShareCard";

let seq = 0;
function ev(kind: LoggedMatchEvent["kind"], teamSide: "FOR" | "OPP", tags: string[] = [], extra: Partial<LoggedMatchEvent> = {}): LoggedMatchEvent {
  seq += 1;
  return { id: `x${seq}`, kind, type: kind, teamSide, period: "1H", half: 1, segment: 1, matchClockSeconds: seq * 30, timestamp: seq, createdAt: seq, nx: 0.5, ny: 0.5, x: 0.5, y: 0.5, tags, ...extra } as LoggedMatchEvent;
}

// Home won 2 turnovers (tackle, interception); away won 3 (tackle, interception, home HP error).
// Home: 1 yellow. Away: player p9 two yellows (sin bin + dismissal in Ladies Football).
const events: LoggedMatchEvent[] = [
  ev("TURNOVER_WON", "FOR", ["TACKLE"]),
  ev("TURNOVER_WON", "FOR", ["INTERCEPTION"]),
  ev("TURNOVER_LOST", "FOR", ["TACKLE"]),
  ev("TURNOVER_LOST", "FOR", ["INTERCEPTION"]),
  ev("TURNOVER_LOST", "FOR", ["HP ERROR"]),
  ev("POINT", "FOR", ["PLAY"]),
  ev("YELLOW_CARD", "FOR", ["YELLOW"], { playerId: "p2" }),
  ev("YELLOW_CARD", "OPP", ["YELLOW"], { playerId: "p9" }),
  ev("YELLOW_CARD", "OPP", ["YELLOW"], { playerId: "p9" }),
];

let drawn: string[] = [];
beforeEach(() => {
  drawn = [];
  const ctx = new Proxy({} as Record<string, unknown>, {
    get(t, p: string) {
      if (p === "fillText") return (s: string) => { drawn.push(String(s)); };
      if (p === "measureText") return (s: string) => ({ width: String(s).length * 10 });
      if (p === "createLinearGradient") return () => ({ addColorStop: () => undefined });
      if (p in t) return t[p];
      return () => undefined;
    },
    set(t, p: string, v) { t[p] = v; return true; },
  });
  const canvas = () => ({ width: 0, height: 0, getContext: () => ctx, toBlob: (cb: (b: Blob) => void) => cb(new Blob([new Uint8Array([1])], { type: "image/png" })) });
  vi.stubGlobal("document", { createElement: (tag: string) => { if (tag !== "canvas") throw new Error(tag); return canvas(); } });
});
afterEach(() => vi.unstubAllGlobals());

async function card(sport?: "gaelic" | "ladies_football" | "hurling" | "camogie", stage: "Half Time" | "Full Time" = "Half Time", evts: LoggedMatchEvent[] = events) {
  drawn.length = 0;
  await buildStatsShareCardPng({
    stageLabel: stage, homeTeamName: "Home", awayTeamName: "Away", venueLabel: "V", clockLabel: "30:00",
    homeScore: { goals: 0, points: 1, total: 1 }, awayScore: { goals: 0, points: 0, total: 0 }, eventCount: evts.length, events: evts, sport,
  });
  const row = (label: string) => { const i = drawn.indexOf(label); return i < 0 ? null : [drawn[i + 1], drawn[i + 2]]; };
  return { drawn: [...drawn], row };
}

describe("EX-2 — Share Summary PNG (Event Stats)", () => {
  it("both teams' turnover methods, mirrored (away team no longer 0)", async () => {
    const { row } = await card("gaelic");
    expect(row("Won")).toEqual(["2", "3"]);
    expect(row("Tackle / Press")).toEqual(["1", "1"]);
    expect(row("Swarm / Intercept")).toEqual(["1", "1"]);
    // Home lost one ball through its own hand-pass error; away lost none that way.
    expect(row("Slack KP / HP")).toEqual(["1", "0"]);
  });

  it("current Event Stats method tags are counted (INTERCEPTION, HP ERROR)", async () => {
    const { row } = await card("hurling");
    expect(row("Swarm / Intercept")).toEqual(["1", "1"]);
    expect(row("Slack KP / HP")).toEqual(["1", "0"]);
  });

  it("discipline is shown with the sport's sanctions", async () => {
    expect((await card("gaelic")).row("Yellow / Sin Bin / Red")).toEqual(["1/0/0", "2/0/0"]);
    // Ladies Football (LGFA Rule 327): each first Yellow is a sin bin, a second Yellow a dismissal.
    expect((await card("ladies_football")).row("Yellow / Sin Bin / Red")).toEqual(["1/1/0", "2/1/1"]);
    expect((await card("hurling")).row("Yellow / Red")).toEqual(["1/0", "2/0"]);
    expect((await card("camogie")).row("Yellow / Red")).toEqual(["1/0", "2/0"]);
  });

  it("sport wording: puckouts and 65 in hurling, no 2PT row; camogie's Sideline 2PT; football unchanged", async () => {
    const h = (await card("hurling")).drawn;
    expect(h).toContain("Puckouts");
    expect(h).toContain("Puckout Dead");
    expect(h).toContain("Short/Post/65/Blk");
    expect(h.some((t) => /kick/i.test(t))).toBe(false);
    expect(h).not.toContain("2PT");
    const c = (await card("camogie")).drawn;
    expect(c).toContain("Puckouts");
    expect(c).toContain("Sideline 2PT");
    expect(c).toContain("Short/Post/45/Blk");
    expect(c.some((t) => /kick/i.test(t))).toBe(false);
    for (const sport of ["gaelic", "ladies_football"] as const) {
      const f = (await card(sport)).drawn;
      expect(f).toContain("Kickouts");
      expect(f).toContain("Kicked Dead");
      expect(f).toContain("2PT");
      expect(f.some((t) => /puck/i.test(t))).toBe(false);
    }
  });

  it("the restart method rows name their definition (won clean / from a break)", async () => {
    const { drawn: d } = await card("gaelic");
    expect(d).toContain("Clean / Break Won");
    expect(d).not.toContain("Clean / Break");
  });

  it("full time: the whole match, second half included (Ladies Football second Yellow in 2H)", async () => {
    const ft = [...events.filter((e) => e.kind !== "YELLOW_CARD"),
      ev("YELLOW_CARD", "OPP", ["YELLOW"], { playerId: "p9" }),
      ev("YELLOW_CARD", "OPP", ["YELLOW"], { playerId: "p9", period: "2H", half: 2 }),
      ev("TURNOVER_LOST", "FOR", ["TACKLE"], { period: "2H", half: 2 })];
    const { row, drawn: d } = await card("ladies_football", "Full Time", ft);
    expect(d[0]).toBe("Full Time");
    expect(row("Yellow / Sin Bin / Red")).toEqual(["0/0/0", "2/1/1"]);
    expect(row("Tackle / Press")).toEqual(["1", "2"]);
  });

  it("without a sport (Match Stats) the card is unchanged", async () => {
    const { drawn: d, row } = await card(undefined);
    expect(d).toContain("Clean / Break");
    expect(d).toContain("Kicked Dead");
    expect(row("Tackle / Press")).toEqual(["1/0", "0/0"]);
    // Unchanged (outside EX-2's Event Stats scope): this path never draws a Discipline row.
    expect(d).not.toContain("Discipline");
  });
});
