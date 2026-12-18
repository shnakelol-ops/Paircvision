import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { HT_FIXTURE, savedMatch } from "../pro-tagger/dashboard/matchMapTestFixtures";
import { mapSourceFromSavedMatch } from "../pro-tagger/dashboard/matchMapPerspective";
import { OUTCOME_GRAPHIC_IDS, buildOutcomeGraphicView } from "./outcomeInsightsModel";
import { OUTCOME_HEIGHT, OUTCOME_WIDTH, drawOutcomeGraphic } from "./outcomeInsightsRenderer";

const ev = JSON.parse(readFileSync(fileURLToPath(new URL("./fixtures/events-only-fulltime.json", import.meta.url)), "utf8"));

type Call = [string, ...unknown[]];
function recorder() {
  const calls: Call[] = [];
  const state: Record<string, unknown> = {};
  const ctx = new Proxy(state, {
    get(t, p: string) {
      if (p in t) return t[p];
      if (p === "measureText") return (s: string) => ({ width: String(s).length * 14, actualBoundingBoxAscent: 20, actualBoundingBoxDescent: 5 });
      if (p === "createLinearGradient" || p === "createRadialGradient") return () => ({ addColorStop() {} });
      if (p === "getTransform") return () => ({ a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 });
      return (...a: unknown[]) => { calls.push([p, ...a]); };
    },
    set(t, p: string, v) { t[p] = v; return true; },
  }) as unknown as CanvasRenderingContext2D;
  return { ctx, calls };
}

function view(sport: "gaelic" | "hurling", graphic: (typeof OUTCOME_GRAPHIC_IDS)[number], names?: [string, string]) {
  const m = savedMatch({
    events: ev.events, sport,
    ...(names ? { homeTeamName: names[0], awayTeamName: names[1] } : {}),
    restoreContext: { matchState: "FULL_TIME", currentHalf: 2, matchTimeSeconds: 3600, firstHalfAttackingDirection: HT_FIXTURE.firstHalfAttackingDirection } as never,
  });
  return buildOutcomeGraphicView(mapSourceFromSavedMatch(m), graphic, "FT");
}

describe("drawOutcomeGraphic", () => {
  it("draws every graphic without throwing, with no crests (club flags), in both sport vocabularies", () => {
    for (const sport of ["gaelic", "hurling"] as const) for (const g of OUTCOME_GRAPHIC_IDS) {
      const { ctx, calls } = recorder();
      expect(() => drawOutcomeGraphic(ctx, view(sport, g))).not.toThrow();
      expect(calls.some((c) => c[0] === "fillText")).toBe(true);
    }
  });

  it("identity: both crests, neither crest and mixed crest/flag combinations — a flag replaces a missing crest, never a circular monogram", () => {
    const img = (t: string) => ({ image: { tag: t, width: 300, height: 300 } as unknown as CanvasImageSource, width: 300, height: 300, needsBacking: false, key: `${t}:1` });
    const run = (crests?: { home: ReturnType<typeof img> | null; away: ReturnType<typeof img> | null }) => {
      const { ctx, calls } = recorder();
      drawOutcomeGraphic(ctx, view("gaelic", OUTCOME_GRAPHIC_IDS[0]), crests);
      return { images: calls.filter((c) => c[0] === "drawImage").length, flags: calls.filter((c) => c[0] === "strokeRect").length, circles: calls.filter((c) => c[0] === "arc").length };
    };
    const none = run();
    expect([none.images, none.flags]).toEqual([0, 2]);
    expect(run({ home: null, away: null })).toEqual(none);
    const both = run({ home: img("h"), away: img("a") });
    expect([both.images, both.flags]).toEqual([2, 0]);
    expect([run({ home: img("h"), away: null }).images, run({ home: img("h"), away: null }).flags]).toEqual([1, 1]);
    expect([run({ home: null, away: img("a") }).images, run({ home: null, away: img("a") }).flags]).toEqual([1, 1]);
    expect(none.circles).toBe(both.circles); // no circular monogram badge in any combination
  });

  it("long club names are drawn inside the canvas and never as net / verdict wording", () => {
    const names: [string, string] = ["Extraordinarily Long Club Name Gaelic Athletic Association", "Another Remarkably Lengthy Hurling And Camogie Club"];
    for (const g of OUTCOME_GRAPHIC_IDS) {
      const { ctx, calls } = recorder();
      drawOutcomeGraphic(ctx, view("gaelic", g, names));
      const texts = calls.filter((c) => c[0] === "fillText" || c[0] === "strokeText");
      for (const c of texts) {
        expect(String(c[1])).not.toMatch(/\bnet\b|verdict|restart/i);
        expect(Number(c[2])).toBeGreaterThanOrEqual(-1);
        expect(Number(c[2])).toBeLessThanOrEqual(OUTCOME_WIDTH + 1);
        expect(Number(c[3])).toBeLessThanOrEqual(OUTCOME_HEIGHT + 1);
      }
    }
  });

  it("canvas size matches the Dashboard (1080 x 1350)", () => {
    expect([OUTCOME_WIDTH, OUTCOME_HEIGHT]).toEqual([1080, 1350]);
  });
});
