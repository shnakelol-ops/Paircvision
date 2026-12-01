import { describe, expect, it } from "vitest";
import { DASHBOARD_HEIGHT, DASHBOARD_WIDTH } from "../pro-tagger/dashboard/htFtDashboardRenderer";
import { newScoreKeeperMatch, type ScoreKeeperEvent, type ScoreKeeperKind, type ScoreKeeperMatch } from "./score-keeper-storage";
import { buildScoreKeeperGraphic, drawScoreKeeperGraphic, renderScoreKeeperPng, scoreKeeperFilename } from "./scoreKeeperGraphic";

// Node has no canvas: record fillText calls (same approach as htFtDashboardRenderer.test.ts).
function recordingContext() {
  const texts: string[] = [];
  const state: Record<string, unknown> = { font: "10px sans-serif" };
  const methods: Record<string, (...args: never[]) => unknown> = {
    measureText: (t: string) => ({ width: [...t].length * 10 }),
    fillText: (t: string) => { texts.push(t); },
    createLinearGradient: () => ({ addColorStop: () => undefined }),
  };
  const ctx = new Proxy(state, {
    get: (target, prop: string) => (prop in methods ? methods[prop] : prop in target ? target[prop] : () => undefined),
    set: (target, prop: string, value) => { target[prop] = value; return true; },
  }) as unknown as CanvasRenderingContext2D;
  return { ctx, texts };
}

let n = 0;
const ev = (kind: ScoreKeeperKind, teamSide: "FOR" | "OPP", half: 1 | 2 = 1): ScoreKeeperEvent =>
  ({ id: `e${++n}`, kind, teamSide, half, matchClockSeconds: n, createdAt: n });

function match(overrides: Partial<ScoreKeeperMatch> = {}): ScoreKeeperMatch {
  return {
    ...newScoreKeeperMatch({
      sport: "gaelic", venue: "Kilfinane", matchType: "league", halfDurationMinutes: 30,
      home: { name: "Ballylanders", primaryColour: "#7f1d1d", secondaryColour: "#ffffff" },
      away: { name: "Galbally", primaryColour: "#1d4ed8", secondaryColour: "#fde68a" },
    }, Date.UTC(2026, 11, 1, 12)),
    matchState: "FULL_TIME",
    events: [
      ev("GOAL", "FOR"), ev("POINT", "FOR"), ev("POINT", "FOR"), ev("POINT", "FOR"), ev("TWO_POINTER", "FOR"),
      ev("WIDE", "FOR"), ev("WIDE", "FOR"), ev("SHOT", "FOR"),
      ev("POINT", "OPP"), ev("WIDE", "OPP"), ev("POINT", "OPP", 2), ev("SHOT", "OPP", 2),
    ],
    ...overrides,
  };
}

function drawn(m: ScoreKeeperMatch, period: "HT" | "FT"): string[] {
  const { ctx, texts } = recordingContext();
  drawScoreKeeperGraphic(ctx, buildScoreKeeperGraphic(m, period), true);
  return texts;
}

const UNRELATED = /kickout|puckout|turnover|free|retain|player|event stats/i;

describe("Score Keeper share graphic", () => {
  it("with shooting confirmed: score, result, accuracy, total shots and wides", () => {
    const t = drawn(match({ shootingComplete: { FT: true } }), "FT");
    for (const s of ["FULL-TIME", "Ballylanders", "Galbally", "1-05", "(8)", "0-02", "(2)", "Ballylanders won by 6",
      "SHOOTING ACCURACY", "63%", "5 of 8 shots scored", "50%", "TOTAL SHOTS", "8", "5 scored · 3 missed", "WIDES",
      "plus 1 other missed shot", "Score Keeper"]) {
      expect(t, s).toContain(s);
    }
    expect(t.some((x) => UNRELATED.test(x))).toBe(false);
  });

  it("without confirmation it is score-only: no shooting figures at all", () => {
    for (const shootingComplete of [{}, { FT: false }, { HT: true }]) {
      const t = drawn(match({ shootingComplete }), "FT");
      expect(t).toContain("1-05");
      expect(t).toContain("SCORES");
      expect(t).toContain("1 goal · 3 points · 1 2-pointer");
      expect(t.join(" ")).not.toMatch(/SHOOTING|TOTAL SHOTS|WIDES|%/);
      expect(t.some((x) => UNRELATED.test(x))).toBe(false);
    }
  });

  it("half-time uses first-half events only and says who leads", () => {
    const t = drawn(match({ matchState: "HALF_TIME", shootingComplete: { HT: true } }), "HT");
    expect(t).toContain("HALF-TIME");
    expect(t).toContain("0-01");
    expect(t).toContain("Ballylanders lead by 7");
    expect(t).toContain("1 of 2 shots scored");
  });

  it("a team with no shots shows 'No shots', never 0%", () => {
    const t = drawn(match({ events: [ev("POINT", "FOR")], shootingComplete: { FT: true } }), "FT");
    expect(t).toContain("No shots");
    expect(t).not.toContain("0%");
  });

  it("shows venue, match type and date when the match has them", () => {
    expect(drawn(match(), "FT")).toContain("Kilfinane · League · 1 Dec 2026");
  });

  it("omits the 2-pointer count for hurling unless one was recorded", () => {
    const { ctx, texts } = recordingContext();
    const m = match({ sport: "hurling", events: [ev("GOAL", "FOR"), ev("POINT", "FOR")] });
    drawScoreKeeperGraphic(ctx, buildScoreKeeperGraphic(m, "FT"), false);
    expect(texts).toContain("1 goal · 1 point");
  });

  it("names the file after the teams and period", () => {
    expect(scoreKeeperFilename(buildScoreKeeperGraphic(match(), "HT"))).toBe("ballylanders-v-galbally-ht-score.png");
  });

  it("renders a 1080 × 1350 PNG", async () => {
    let size: number[] = [];
    const { ctx } = recordingContext();
    const canvas = {
      width: 0, height: 0,
      getContext: () => { size = [canvas.width, canvas.height]; return ctx; },
      toBlob: (cb: (b: Blob) => void) => cb(new Blob([new Uint8Array([1, 2, 3])], { type: "image/png" })),
    };
    const doc = { createElement: () => canvas } as unknown as Document;
    const file = await renderScoreKeeperPng(buildScoreKeeperGraphic(match(), "FT"), true, undefined, doc);
    expect(size).toEqual([DASHBOARD_WIDTH, DASHBOARD_HEIGHT]);
    expect(file.type).toBe("image/png");
  });
});

// ─── Club flag fallback ───────────────────────────────────────────────────────

/** A fake document whose canvases record fillRect colours and the text drawn on them. */
function recordingDoc() {
  const canvases: { width: number; height: number; rects: { colour: string; x: number; w: number }[]; texts: string[] }[] = [];
  const doc = {
    createElement: () => {
      const rec = { width: 0, height: 0, rects: [] as { colour: string; x: number; w: number }[], texts: [] as string[] };
      canvases.push(rec);
      const state: Record<string, unknown> = { font: "10px sans-serif" };
      const methods: Record<string, (...args: never[]) => unknown> = {
        measureText: (t: string) => ({ width: [...t].length * 10 }),
        fillText: (t: string) => { rec.texts.push(t); },
        fillRect: (x: number, _y: number, w: number) => { rec.rects.push({ colour: String(state.fillStyle), x, w }); },
        createLinearGradient: () => ({ addColorStop: () => undefined }),
      };
      const ctx = new Proxy(state, {
        get: (target, prop: string) => (prop in methods ? methods[prop] : prop in target ? target[prop] : () => undefined),
        set: (target, prop: string, value) => { target[prop] = value; return true; },
      });
      return Object.assign(rec, {
        getContext: () => ctx,
        toBlob: (cb: (b: Blob) => void) => cb(new Blob([new Uint8Array([1])], { type: "image/png" })),
      });
    },
  } as unknown as Document;
  return { doc, canvases };
}

describe("club flag fallback", () => {
  it("draws a rectangular two-colour flag, primary left and secondary right, with no letters", async () => {
    const { clubFlagArtwork, FLAG_WIDTH, FLAG_HEIGHT } = await import("./scoreKeeperGraphic");
    const { doc, canvases } = recordingDoc();
    const flag = clubFlagArtwork("#7f1d1d", "#ffffff", doc)!;
    expect([flag.width, flag.height]).toEqual([FLAG_WIDTH, FLAG_HEIGHT]);
    expect(flag.width).toBeGreaterThan(flag.height);
    expect(canvases[0].rects).toEqual([
      { colour: "#7f1d1d", x: 0, w: FLAG_WIDTH / 2 },
      { colour: "#ffffff", x: FLAG_WIDTH / 2, w: FLAG_WIDTH / 2 },
    ]);
    expect(canvases[0].texts).toEqual([]);
  });

  it("HT and FT graphics use the flags (no initials) when no crest exists", async () => {
    for (const period of ["HT", "FT"] as const) {
      const { doc, canvases } = recordingDoc();
      await renderScoreKeeperPng(buildScoreKeeperGraphic(match({ shootingComplete: { HT: true, FT: true } }), period), true, undefined, doc);
      const graphic = canvases.find((c) => c.texts.length > 0)!;
      const flags = canvases.filter((c) => c.width === 300);
      expect(flags.map((f) => f.rects.map((r) => r.colour))).toEqual([["#7f1d1d", "#ffffff"], ["#1d4ed8", "#fde68a"]]);
      // The monogram badge letters ("B", "G") are never drawn.
      expect(graphic.texts).not.toContain("B");
      expect(graphic.texts).not.toContain("G");
      expect(graphic.texts).toContain("Ballylanders");
    }
  });

  it("keeps a real club crest and uses the flag only for the side without one", async () => {
    const { crestsWithFlagFallback } = await import("./scoreKeeperGraphic");
    const { doc } = recordingDoc();
    const crest = { image: { width: 240, height: 280 } as unknown as CanvasImageSource, width: 240, height: 280, needsBacking: false, key: "c" };
    const result = crestsWithFlagFallback({ home: crest, away: null }, buildScoreKeeperGraphic(match(), "FT"), doc);
    expect(result.home).toBe(crest);
    expect(result.away?.key).toBe("flag:#1d4ed8:#fde68a");
  });

  it("the rest of the graphic is unchanged: the same text with or without flags", async () => {
    const g = buildScoreKeeperGraphic(match({ shootingComplete: { FT: true } }), "FT");
    const { doc, canvases } = recordingDoc();
    await renderScoreKeeperPng(g, true, undefined, doc);
    const withFlags = canvases.find((c) => c.texts.length > 0)!.texts;
    const withoutBadges = drawn(match({ shootingComplete: { FT: true } }), "FT").filter((t) => t !== "B" && t !== "G");
    expect(withFlags).toEqual(withoutBadges);
  });
});
