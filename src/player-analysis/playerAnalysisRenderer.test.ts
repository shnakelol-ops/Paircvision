import { describe, expect, it } from "vitest";
import type { LoggedMatchEvent } from "../core/stats/saved-match";
import { mapSourceFromSavedMatch } from "../pro-tagger/dashboard/matchMapPerspective";
import { ev, ftFixtureMatch, savedMatch } from "../pro-tagger/dashboard/matchMapTestFixtures";
import type { ProTaggerSquad } from "../pro-tagger/pro-tagger-session";
import { PLAYER_GROUP_IDS, buildPlayerAnalysisView } from "./playerAnalysisModel";
import { drawPlayerAnalysis, playerAnalysisHeight } from "./playerAnalysisRenderer";

type Call = [string, ...unknown[]];
function recorder() {
  const calls: Call[] = [];
  const state: Record<string, unknown> = { font: "10px sans-serif" };
  const size = () => Number(/(\d+(?:\.\d+)?)px/.exec(String(state.font))?.[1] ?? 10);
  const ctx = new Proxy(state, {
    get(t, p: string) {
      if (p in t) return t[p];
      if (p === "measureText") return (s: string) => ({ width: [...String(s)].length * size() * 0.55 });
      if (p === "createLinearGradient" || p === "createRadialGradient") return () => ({ addColorStop() {} });
      if (p === "getTransform") return () => ({ a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 });
      return (...a: unknown[]) => { calls.push([p, ...a]); };
    },
    set(t, p: string, v) { t[p] = v; return true; },
  }) as unknown as CanvasRenderingContext2D;
  return { ctx, calls, texts: () => calls.filter((c) => c[0] === "fillText").map((c) => String(c[1])) };
}

function matchOf(opts: { sport?: "gaelic" | "hurling"; subs?: number; homeName?: string; awayName?: string; named?: boolean } = {}) {
  const named = opts.named !== false;
  const players = [
    ...Array.from({ length: 15 }, (_, i) => ({ id: `H${i + 1}`, number: i + 1, name: named ? `Player Number ${i + 1}` : "" })),
    ...Array.from({ length: opts.subs ?? 0 }, (_, i) => ({ id: `H${16 + i}`, number: 16 + i, name: `Sub ${16 + i}`, position: "SUB" })),
  ];
  const base = ftFixtureMatch();
  const events = [
    ...base.events,
    ...players.map((p) => ev("POINT", "FOR", { teamSide: "FOR", squadId: "hs", playerId: p.id, playerNumber: p.number, playerName: p.name } as Partial<LoggedMatchEvent>)),
  ];
  return mapSourceFromSavedMatch(savedMatch({
    events,
    sport: opts.sport ?? "gaelic",
    ...(opts.homeName ? { homeTeamName: opts.homeName } : {}),
    ...(opts.awayName ? { awayTeamName: opts.awayName } : {}),
    homeSquad: { id: "hs", teamSide: "HOME", players } as ProTaggerSquad,
    restoreContext: base.restoreContext,
  }));
}

const img = (t: string) => ({ image: { tag: t, width: 300, height: 300 } as unknown as CanvasImageSource, width: 300, height: 300, needsBacking: false, key: `${t}:1` });

describe("drawPlayerAnalysis", () => {
  it("draws every group at HT and FT, in both sport vocabularies, without throwing", () => {
    for (const sport of ["gaelic", "hurling"] as const) {
      const src = matchOf({ sport, subs: 3 });
      for (const scope of ["HT", "FT"] as const) for (const g of PLAYER_GROUP_IDS) {
        const { ctx, texts } = recorder();
        expect(() => drawPlayerAnalysis(ctx, buildPlayerAnalysisView(src, "FOR", scope, g))).not.toThrow();
        expect(texts().length).toBeGreaterThan(5);
      }
    }
  });

  it("never draws Net Turnovers, ratings, rankings or verdict wording", () => {
    const src = matchOf({ subs: 2 });
    for (const g of PLAYER_GROUP_IDS) {
      const { ctx, texts } = recorder();
      drawPlayerAnalysis(ctx, buildPlayerAnalysisView(src, "FOR", "FT", g));
      for (const t of texts()) expect(t).not.toMatch(/\bnet\b|rating|rank|best|worst|man of the match|saves?\b|conceded goals?/i);
    }
  });

  it("Goalkeeper graphic: team kickout panel is labelled TEAM, separate from the goalkeeper's own statistics", () => {
    const { ctx, texts } = recorder();
    drawPlayerAnalysis(ctx, buildPlayerAnalysisView(matchOf(), "FOR", "FT", "goalkeeper"));
    const t = texts();
    expect(t).toContain("TEAM KICKOUT PERFORMANCE");
    for (const w of ["Taken", "Retained", "Lost", "Retention"]) expect(t).toContain(w);
    expect(t).toContain("INDIVIDUAL PLAYER STATISTICS");
    for (const w of ["Turnovers", "Frees", "Shooting", "Contribution"]) expect(t).toContain(w);
    expect(t.some((x) => /team outcomes, not the goalkeeper's own/.test(x))).toBe(true);
    expect(t.indexOf("TEAM KICKOUT PERFORMANCE")).toBeLessThan(t.indexOf("INDIVIDUAL PLAYER STATISTICS"));
  });

  it("hurling says Puckout throughout", () => {
    const src = matchOf({ sport: "hurling" });
    const gk = recorder();
    drawPlayerAnalysis(gk.ctx, buildPlayerAnalysisView(src, "FOR", "FT", "goalkeeper"));
    expect(gk.texts()).toContain("TEAM PUCKOUT PERFORMANCE");
    expect(gk.texts().join("|")).not.toMatch(/kickout/i);
    const d = recorder();
    drawPlayerAnalysis(d.ctx, buildPlayerAnalysisView(src, "FOR", "FT", "defenders"));
    expect(d.texts()).toContain("PUCKOUTS");
    expect(d.texts().join("|")).not.toMatch(/kickout/i);
  });

  it("outfield cards show the approved statistics and nothing else", () => {
    const { ctx, texts } = recorder();
    drawPlayerAnalysis(ctx, buildPlayerAnalysisView(matchOf(), "FOR", "FT", "defenders"));
    const t = texts();
    for (const w of ["SHOTS", "WIDES", "RECORDED ACTIONS", "TURNOVERS", "KICKOUTS", "FREES"]) expect(t).toContain(w);
    expect(t.filter((x) => x === "SHOTS")).toHaveLength(6); // six defenders, one card each
    expect(t.some((x) => /^\d+ won$/.test(x))).toBe(true);
    expect(t.some((x) => /^\d+ conceded$/.test(x))).toBe(true);
    expect(t.some((x) => /^Score \(\d+ pts?\)$/.test(x))).toBe(true);
  });

  it("zero-action starters show zeros, never dashes", () => {
    const base = ftFixtureMatch();
    const players = Array.from({ length: 15 }, (_, i) => ({ id: `H${i + 1}`, number: i + 1, name: `Named ${i + 1}` }));
    const src = mapSourceFromSavedMatch(savedMatch({ events: base.events.filter((e) => !e.playerId), homeSquad: { id: "hs", teamSide: "HOME", players } as ProTaggerSquad, restoreContext: base.restoreContext }));
    const { ctx, texts } = recorder();
    drawPlayerAnalysis(ctx, buildPlayerAnalysisView(src, "FOR", "FT", "midfielders"));
    const t = texts();
    expect(t).toContain("0-00");
    expect(t.filter((x) => x === "0").length).toBeGreaterThanOrEqual(6);
    expect(t).not.toContain("—");
  });

  it("unnamed players are shown by jersey number with a plain note, never an invented name", () => {
    const { ctx, texts } = recorder();
    drawPlayerAnalysis(ctx, buildPlayerAnalysisView(matchOf({ named: false }), "FOR", "FT", "forwards"));
    expect(texts()).toContain("Name not recorded");
    expect(texts()).toContain("10");
  });

  it("page height fits its content: larger cards for up to three players, six fit one page, 2040 for the goalkeeper", () => {
    const src = matchOf({ subs: 8 });
    const h = (g: (typeof PLAYER_GROUP_IDS)[number], page = 0) => playerAnalysisHeight(buildPlayerAnalysisView(src, "FOR", "FT", g, page));
    expect(h("goalkeeper")).toBe(2040);
    expect(h("midfielders")).toBeGreaterThanOrEqual(1200);
    expect(h("midfielders")).toBeLessThan(h("defenders"));
    expect(h("defenders")).toBeLessThanOrEqual(2100);
    expect(h("forwards")).toBe(h("defenders"));
    expect(h("substitutes", 1)).toBe(h("midfielders")); // two cards each
  });

  it("everything is drawn inside the canvas for every group, including very long club names", () => {
    const src = matchOf({ subs: 8, homeName: "Extraordinarily Long Club Name Gaelic Athletic Association", awayName: "Another Remarkably Lengthy Hurling And Camogie Club" });
    for (const g of PLAYER_GROUP_IDS) for (const page of g === "substitutes" ? [0, 1] : [0]) {
      const view = buildPlayerAnalysisView(src, "FOR", "FT", g, page);
      const { ctx, calls } = recorder();
      drawPlayerAnalysis(ctx, view);
      const height = playerAnalysisHeight(view);
      for (const c of calls.filter((x) => x[0] === "fillText")) {
        expect(Number(c[3])).toBeGreaterThan(0);
        expect(Number(c[3])).toBeLessThanOrEqual(height);
        expect(Number(c[2])).toBeGreaterThanOrEqual(-1);
        expect(Number(c[2])).toBeLessThanOrEqual(1081);
      }
    }
  });

  it("identity: crest when linked, otherwise the two-colour flag — never a circular monogram", () => {
    const src = matchOf();
    const run = (crest?: ReturnType<typeof img> | null) => {
      const { ctx, calls } = recorder();
      drawPlayerAnalysis(ctx, buildPlayerAnalysisView(src, "FOR", "FT", "defenders"), crest);
      return { images: calls.filter((c) => c[0] === "drawImage").length, flags: calls.filter((c) => c[0] === "strokeRect").length };
    };
    expect(run(null)).toEqual({ images: 0, flags: 1 });
    expect(run(img("h"))).toEqual({ images: 1, flags: 0 });
    // and no team-initial letter badge is drawn in the banner
    const { ctx, texts } = recorder();
    drawPlayerAnalysis(ctx, buildPlayerAnalysisView(src, "FOR", "FT", "defenders"), null);
    expect(texts().filter((t) => t === "B" || t === "BA")).toEqual([]);
  });

  it("carries the HT / FT indicator and Match Analysis branding", () => {
    const src = matchOf();
    for (const [scope, label] of [["HT", "HALF-TIME"], ["FT", "FULL-TIME"]] as const) {
      const { ctx, texts } = recorder();
      drawPlayerAnalysis(ctx, buildPlayerAnalysisView(src, "FOR", scope, "forwards"));
      expect(texts().some((t) => t.includes(label))).toBe(true);
      expect(texts()).toContain("Páirc");
      expect(texts().some((t) => /Player Analysis/.test(t))).toBe(true);
    }
  });
});
