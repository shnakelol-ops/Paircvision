/**
 * IP-1 (Guardian V1 final release): the Intelligence Pack names restarts in the sport's own term —
 * Kickouts for Gaelic and Ladies Football, Puckouts for hurling and camogie — and the sport changes
 * nothing but that word. Figures are hand-counted from the Ballylanders v Galbally half-time export
 * (see reporting/ballylandersGalbally2026-11-07.acceptance.test.ts): Ballylanders won 5 of the 11
 * restarts (4 own kept + 1 of Galbally's), Galbally won 6 (5 own kept + 1 of Ballylanders').
 */
import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { buildIntelligencePack } from "./intelligencePack";
import type { ChainableEvent } from "./chains/chain-types";

type Fixture = { homeTeamName: string; awayTeamName: string; events: ChainableEvent[] };
const fx = JSON.parse(
  readFileSync(new URL("./reporting/fixtures/ballylanders-galbally-2026-11-07-ht.json", import.meta.url), "utf8"),
) as Fixture;
const HOME = fx.homeTeamName, AWAY = fx.awayTeamName;

// Records the text drawn on each canvas, in order, one entry per exported card.
let cards: string[][] = [];
beforeEach(() => {
  cards = [];
  vi.stubGlobal("document", {
    createElement: (tag: string) => {
      if (tag !== "canvas") throw new Error(tag);
      const texts: string[] = [];
      const ctx = new Proxy({} as Record<string, unknown>, {
        get(t, p: string) {
          if (p === "fillText") return (s: string) => { texts.push(String(s)); };
          if (p === "measureText") return (s: string) => ({ width: String(s).length * 10 });
          if (p === "createLinearGradient" || p === "createRadialGradient") return () => ({ addColorStop: () => undefined });
          if (p in t) return t[p];
          return () => undefined;
        },
        set(t, p: string, v) { t[p] = v; return true; },
      });
      return {
        width: 0, height: 0, getContext: () => ctx,
        toBlob: (cb: (b: Blob) => void) => { cards.push(texts); cb(new Blob([new Uint8Array([1])], { type: "image/png" })); },
      };
    },
  });
});
afterEach(() => vi.unstubAllGlobals());

type Sport = "gaelic" | "ladies_football" | "hurling" | "camogie" | undefined;
async function pack(sport: Sport, events: ChainableEvent[] = fx.events) {
  cards = [];
  await buildIntelligencePack({
    stageLabel: "Half Time", homeTeamName: HOME, awayTeamName: AWAY, venueLabel: "", clockLabel: "Half Time",
    homeScore: { goals: 0, points: 6, total: 6 }, awayScore: { goals: 0, points: 5, total: 5 }, events, sport,
  });
  // Promise.all order is not the draw order: identify each card by its title.
  const byTitle = (title: string) => cards.find((c) => c.includes(title)) ?? [];
  return { restart: byTitle("Restart Outcomes"), turnover: byTitle("Turnover & Free Outcomes"), impact: byTitle("Match Impact"), all: cards.flat() };
}

const EXPECT: [Sport, "Kickout" | "Puckout"][] = [
  ["gaelic", "Kickout"], ["ladies_football", "Kickout"], [undefined, "Kickout"],
  ["hurling", "Puckout"], ["camogie", "Puckout"],
];

describe("IP-1 — Intelligence Pack restart terminology", () => {
  for (const [sport, word] of EXPECT) {
    const WORD = word.toUpperCase(), other = word === "Kickout" ? /puck-?out/i : /kick-?out/i;
    it(`${sport ?? "no sport (default)"}: says ${word}s, never the other sport's term`, async () => {
      const p = await pack(sport);
      expect(p.restart.filter((t) => t === `${HOME.toUpperCase()} ${WORD}S`)).toHaveLength(2);
      expect(p.restart.filter((t) => t === `${AWAY.toUpperCase()} ${WORD}S`)).toHaveLength(2);
      expect(p.impact).toContain(`${WORD}S`);
      expect(p.impact).toContain(`${word} wins`);
      // Hand-counted: Ballylanders won 5 of 11 restarts, Galbally 6 of 11.
      expect(p.impact[p.impact.indexOf(`${word} wins`) + 1]).toBe(`${HOME}: 5/11  ·  ${AWAY}: 6/11`);
      expect(p.all.filter((t) => other.test(t))).toEqual([]);
    });
  }

  it("combined restarts (taker not established) use the sport's term too", async () => {
    const legacy = fx.events.map((e) => (/^KICKOUT_/.test(e.kind) ? ({ ...e, restartOwner: "UNKNOWN" } as ChainableEvent) : e));
    expect((await pack("camogie", legacy)).restart).toEqual(expect.arrayContaining(["PUCKOUTS — ALL RESTARTS COMBINED", "Net Puckouts: -3 pts"]));
    expect((await pack("gaelic", legacy)).restart).toEqual(expect.arrayContaining(["KICKOUTS — ALL RESTARTS COMBINED", "Net Kickouts: -3 pts"]));
    expect((await pack("hurling", legacy)).all.filter((t) => /kick-?out/i.test(t))).toEqual([]);
  });

  it("the sport changes only the restart word — every figure and every other text is identical", async () => {
    const norm = (p: Awaited<ReturnType<typeof pack>>) =>
      [p.restart, p.turnover, p.impact].map((c) => c.map((t) => t.replace(/PUCKOUT/g, "KICKOUT").replace(/Puckout/g, "Kickout")));
    const base = norm(await pack(undefined));
    expect(base.flat().length).toBeGreaterThan(50);
    for (const sport of ["gaelic", "ladies_football", "hurling", "camogie"] as const) expect(norm(await pack(sport))).toEqual(base);
  });
});
