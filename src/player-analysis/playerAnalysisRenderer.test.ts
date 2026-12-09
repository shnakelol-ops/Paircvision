import { describe, expect, it } from "vitest";
import type { LoggedMatchEvent } from "../core/stats/saved-match";
import { mapSourceFromSavedMatch } from "../pro-tagger/dashboard/matchMapPerspective";
import { ev, ftFixtureMatch, savedMatch } from "../pro-tagger/dashboard/matchMapTestFixtures";
import type { ProTaggerSquad } from "../pro-tagger/pro-tagger-session";
import { PLAYER_GROUP_IDS, buildPlayerAnalysisView } from "./playerAnalysisModel";
import { accuracySegments, drawPlayerAnalysis, playerAnalysisHeight } from "./playerAnalysisRenderer";

type Call = [string, ...unknown[]];
function recorder() {
  const calls: Call[] = [];
  const styles: { font: string; fill: string }[] = [];
  const state: Record<string, unknown> = { font: "10px sans-serif" };
  const size = () => Number(/(\d+(?:\.\d+)?)px/.exec(String(state.font))?.[1] ?? 10);
  const ctx = new Proxy(state, {
    get(t, p: string) {
      if (p in t) return t[p];
      if (p === "measureText") return (s: string) => ({ width: [...String(s)].length * size() * 0.55 });
      if (p === "createLinearGradient" || p === "createRadialGradient") return () => ({ addColorStop() {} });
      if (p === "getTransform") return () => ({ a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 });
      return (...a: unknown[]) => { calls.push([p, ...a]); if (p === "fillText") styles.push({ font: String(t.font), fill: String(t.fillStyle) }); };
    },
    set(t, p: string, v) { t[p] = v; return true; },
  }) as unknown as CanvasRenderingContext2D;
  const texts = () => calls.filter((c) => c[0] === "fillText").map((c) => String(c[1]));
  /** Every fillText as { text, x, y, size, fill } in draw order. */
  const drawn = () => calls.filter((c) => c[0] === "fillText").map((c, i) => ({ text: String(c[1]), x: Number(c[2]), y: Number(c[3]), size: Number(/(\d+(?:\.\d+)?)px/.exec(styles[i].font)?.[1]), fill: styles[i].fill, align: "" }));
  return { ctx, calls, texts, drawn };
}

function matchOf(opts: { sport?: "gaelic" | "hurling"; subs?: number; homeName?: string; awayName?: string; named?: boolean; names?: Record<number, string> } = {}) {
  const named = opts.named !== false;
  const players = [
    ...Array.from({ length: 15 }, (_, i) => ({ id: `H${i + 1}`, number: i + 1, name: opts.names?.[i + 1] ?? (named ? `Player Number ${i + 1}` : "") })),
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

const view = (src: ReturnType<typeof matchOf>, g: (typeof PLAYER_GROUP_IDS)[number], index = 0, scope: "HT" | "FT" = "FT") => buildPlayerAnalysisView(src, "FOR", scope, g, index);
const allViews = (src: ReturnType<typeof matchOf>, scope: "HT" | "FT") =>
  PLAYER_GROUP_IDS.flatMap((g) => Array.from({ length: view(src, g, 0, scope).pageCount }, (_, i) => view(src, g, i, scope)));

describe("drawPlayerAnalysis: one card per player", () => {
  it("draws every player of every group at HT and FT, in both sport vocabularies, without throwing", () => {
    for (const sport of ["gaelic", "hurling"] as const) {
      const src = matchOf({ sport, subs: 3 });
      for (const scope of ["HT", "FT"] as const) for (const v of allViews(src, scope)) {
        const { ctx, texts } = recorder();
        expect(() => drawPlayerAnalysis(ctx, v)).not.toThrow();
        expect(texts().length).toBeGreaterThan(5);
      }
    }
  });

  it("a card is for one player: one name, one number, one score", () => {
    const { ctx, texts } = recorder();
    drawPlayerAnalysis(ctx, view(matchOf(), "defenders", 1));
    const t = texts();
    expect(t.filter((x) => /^Player Number \d+$/.test(x))).toEqual(["Player Number 3"]);
    expect(t.filter((x) => x === "Shots")).toHaveLength(1);
    expect(t).toContain("Defender");
  });

  it("never draws Net Turnovers, ratings, rankings or verdict wording", () => {
    const src = matchOf({ subs: 2 });
    for (const v of allViews(src, "FT")) {
      const { ctx, texts } = recorder();
      drawPlayerAnalysis(ctx, v);
      for (const t of texts()) expect(t).not.toMatch(/\bnet\b|rating|rank|best|worst|man of the match|saves?\b|conceded goals?|minutes/i);
    }
  });

  it("outfield card: every approved statistic, nothing else (headline, supporting figures, three event rows)", () => {
    const { ctx, texts } = recorder();
    drawPlayerAnalysis(ctx, view(matchOf(), "forwards", 0));
    const t = texts();
    for (const w of ["Total score", "Shots", "Wides", "Recorded actions", "Turnovers", "Kickouts", "Frees", "Won", "Lost", "Conceded"]) expect(t).toContain(w);
    expect(t.some((x) => /^\d+-\d\d$/.test(x))).toBe(true);
    expect(t.some((x) => /^\d+ points?$/.test(x))).toBe(true);
    expect(t.filter((x) => x === "Won")).toHaveLength(3); // turnovers, kickouts, frees
    expect(t.filter((x) => x === "Lost")).toHaveLength(2);
    expect(t.filter((x) => x === "Conceded")).toHaveLength(1);
  });

  it("Won / Lost / Conceded labels sit UNDER their large numbers, in the locked colours", () => {
    const { ctx, drawn } = recorder();
    drawPlayerAnalysis(ctx, view(matchOf(), "forwards", 0));
    const d = drawn();
    const rows: [string, string][] = [["Won", "#a78bfa"], ["Lost", "#f97316"], ["Won", "#22d3ee"], ["Lost", "#fb7185"], ["Won", "#f8fafc"], ["Conceded", "#f8fafc"]];
    const labels = d.filter((x) => x.text === "Won" || x.text === "Lost" || x.text === "Conceded");
    expect(labels).toHaveLength(6);
    labels.forEach((lab, i) => {
      const number = d[d.indexOf(lab) - 1];
      expect(number.text).toMatch(/^\d+$/);
      expect(number.x).toBe(lab.x);
      expect(lab.y).toBeGreaterThan(number.y);
      expect(number.size).toBeGreaterThanOrEqual(56);
      expect(lab.text).toBe(rows[i][0]);
      expect(number.fill.toLowerCase()).toBe(rows[i][1]);
    });
  });

  it("shooting accuracy bar: large percentage above, \"N of M shots scored\" underneath, from the verified accuracy", () => {
    const v = view(matchOf(), "forwards", 0);
    expect(v.rows[0].accuracy).toEqual({ scored: 1, shots: 1 });
    const { ctx, drawn, calls } = recorder();
    drawPlayerAnalysis(ctx, v);
    const d = drawn();
    const pct = d.find((x) => x.text === "100%")!, cap = d.find((x) => x.text === "1 of 1 shot scored")!;
    expect(pct.size).toBeGreaterThanOrEqual(80);
    expect(cap.y).toBeGreaterThan(pct.y + 60); // the caption sits under the bar, the percentage above it
    expect(calls.filter((c) => c[0] === "arc" && Number(c[3]) === 88)).toHaveLength(0); // no disc any more
    expect(d.some((x) => /^\d+\/\d+ shots$/.test(x.text))).toBe(false);
  });

  it("segments: one equal segment per shot, scoring shots grouped first, 100% all green, 0% all pink", () => {
    const g = accuracySegments(3, 5, 400);
    expect(g.mode).toBe("segments");
    expect(g.segments.map((s) => s.scored)).toEqual([true, true, true, false, false]);
    expect(new Set(g.segments.map((s) => s.w.toFixed(4))).size).toBe(1);
    const gaps = g.segments.slice(1).map((s, i) => s.x - (g.segments[i].x + g.segments[i].w));
    expect(gaps.every((x) => Math.abs(x - gaps[0]) < 1e-9)).toBe(true);
    const last = g.segments[4];
    expect(last.x + last.w).toBeCloseTo(400, 6);
    expect(accuracySegments(4, 4, 400).segments.every((s) => s.scored)).toBe(true);
    expect(accuracySegments(0, 4, 400).segments.every((s) => !s.scored)).toBe(true);
  });

  it("unusually high shot counts use a continuous proportional bar", () => {
    const g = accuracySegments(15, 30, 400);
    expect(g.mode).toBe("continuous");
    expect(g.segments).toEqual([{ x: 0, w: 200, scored: true }, { x: 200, w: 200, scored: false }]);
    expect(accuracySegments(30, 30, 400).segments).toEqual([{ x: 0, w: 400, scored: true }]);
    expect(accuracySegments(0, 30, 400).segments).toEqual([{ x: 0, w: 400, scored: false }]);
  });

  it("no accuracy bar when it cannot be verified", () => {
    const src = matchOf();
    const v = { ...view(src, "forwards", 0) };
    v.rows = [{ ...v.rows[0], accuracy: null }];
    const { ctx, texts } = recorder();
    drawPlayerAnalysis(ctx, v);
    expect(texts()).not.toContain("Shooting accuracy");
    expect(texts().some((t) => /shots? scored$/.test(t))).toBe(false);
    expect(texts()).toContain("Shots"); // every other statistic is still there
  });

  it("no recorded shots: a slim score strip, larger supporting figures, every statistic retained", () => {
    const base = ftFixtureMatch();
    const players = Array.from({ length: 15 }, (_, i) => ({ id: `H${i + 1}`, number: i + 1, name: `Named ${i + 1}` }));
    const src = mapSourceFromSavedMatch(savedMatch({ events: base.events.filter((e) => !e.playerId), homeSquad: { id: "hs", teamSide: "HOME", players } as ProTaggerSquad, restoreContext: base.restoreContext }));
    const quiet = recorder();
    drawPlayerAnalysis(quiet.ctx, view(src, "midfielders", 0));
    const q = quiet.drawn();
    const busy = recorder();
    drawPlayerAnalysis(busy.ctx, view(matchOf(), "forwards", 0));
    const b = busy.drawn();
    const score = (d: typeof q) => d.find((x) => /^\d+-\d\d$/.test(x.text))!;
    expect(score(q).text).toBe("0-00");
    expect(score(q).size).toBeLessThan(score(b).size / 1.5); // the zero score no longer dominates
    expect(quiet.texts()).toContain("No shots recorded");
    expect(quiet.texts()).not.toContain("Shooting accuracy");
    const fig = (d: typeof q) => d.find((x) => x.text === "Recorded actions")!;
    expect(fig(q).size).toBeGreaterThan(fig(b).size); // other statistics are larger
    for (const w of ["Shots", "Wides", "Recorded actions", "Turnovers", "Kickouts", "Frees", "Won", "Lost", "Conceded", "Total score"].filter((x) => x !== "Total score")) expect(quiet.texts()).toContain(w);
    expect(quiet.texts()).not.toContain("—"); // zeros, never dashes
  });

  it("unnamed players show the jersey number only — never 'Name not recorded'", () => {
    const { ctx, texts, drawn } = recorder();
    drawPlayerAnalysis(ctx, view(matchOf({ named: false }), "forwards", 0));
    expect(texts()).not.toContain("Name not recorded");
    const n = drawn().find((x) => x.text === "#10")!;
    expect(n.size).toBeGreaterThanOrEqual(80);
  });

  it("long names and Irish characters are fitted inside the card; nothing is drawn outside the canvas", () => {
    const names: Record<number, string> = { 10: "Seán Ó Súilleabháin-Mac Giolla Phádraig na Sráide", 11: "Oisín Ó hÓgáin", 12: "Pádraig Ó Fátharta", 13: "Aoife Ní Mhaoláin", 14: "Ciarán Ó Dálaigh", 15: "Tadhg" };
    const src = matchOf({ subs: 2, names, homeName: "Extraordinarily Long Club Name Gaelic Athletic Association", awayName: "Another Remarkably Lengthy Hurling And Camogie Club" });
    for (const v of allViews(src, "FT")) {
      const { ctx, drawn } = recorder();
      drawPlayerAnalysis(ctx, v);
      const height = playerAnalysisHeight(v);
      for (const t of drawn()) {
        expect(t.y).toBeGreaterThan(0);
        expect(t.y).toBeLessThanOrEqual(height);
        expect(t.x).toBeGreaterThanOrEqual(-1);
        expect(t.x).toBeLessThanOrEqual(1081);
      }
      const name = drawn().find((x) => x.text.startsWith("Seán Ó") || x.text.startsWith("Sea"));
      if (name) expect(name.x + [...name.text].length * name.size * 0.55).toBeLessThanOrEqual(1080 - 48 + 1);
    }
    const { ctx, texts } = recorder();
    drawPlayerAnalysis(ctx, view(src, "forwards", 1));
    expect(texts()).toContain("Oisín Ó hÓgáin");
  });

  it("the recorded-events disclaimer is drawn in a readable colour, between the last panel and the footer", () => {
    const { ctx, drawn } = recorder();
    drawPlayerAnalysis(ctx, view(matchOf(), "defenders", 0));
    const d = drawn();
    const note = d.find((x) => x.text === "Statistics reflect recorded player events only.")!;
    expect(note.fill.toLowerCase()).toBe("#cbd5e1");
    expect(note.size).toBeGreaterThanOrEqual(22);
    const lastRow = d.filter((x) => x.text === "Conceded")[0];
    const footer = d.filter((x) => x.text === "Vision").at(-1)!;
    expect(note.y - lastRow.y).toBeGreaterThan(36);
    expect(footer.y - note.y).toBeGreaterThan(40);
  });

  it("substitutes show their own note", () => {
    const { ctx, texts } = recorder();
    drawPlayerAnalysis(ctx, view(matchOf({ subs: 2 }), "substitutes", 0));
    expect(texts().some((t) => /recorded actions/i.test(t))).toBe(true);
    expect(texts().some((t) => /substitution times are not captured/i.test(t))).toBe(true);
  });

  it("an empty group says so plainly", () => {
    const base = ftFixtureMatch();
    const src = mapSourceFromSavedMatch(savedMatch({ events: base.events.filter((e) => !e.playerId), restoreContext: base.restoreContext }));
    const { ctx, texts } = recorder();
    drawPlayerAnalysis(ctx, view(src, "substitutes", 0));
    expect(texts()).toContain("No substitutes recorded");
  });
});

describe("drawPlayerAnalysis: goalkeeper card", () => {
  it("team kickout outcomes are a separate section after the goalkeeper's own statistics", () => {
    const { ctx, texts } = recorder();
    drawPlayerAnalysis(ctx, view(matchOf(), "goalkeeper"));
    const t = texts();
    expect(t).toContain("TEAM KICKOUT OUTCOMES");
    expect(t.join("|")).not.toMatch(/PERFORMANCE|not the goalkeeper's own/);
    for (const w of ["Taken", "Retained", "Lost", "Retention"]) expect(t).toContain(w);
    expect(t).toContain("INDIVIDUAL GOALKEEPER STATISTICS");
    for (const w of ["Score", "Shots", "Wides", "Actions", "Turnovers", "Frees"]) expect(t).toContain(w);
    expect(t.indexOf("INDIVIDUAL GOALKEEPER STATISTICS")).toBeLessThan(t.indexOf("TEAM KICKOUT OUTCOMES"));
    expect(t).not.toContain("Kickouts"); // the goalkeeper's own panel carries no kickout figures
  });

  it("is 1080 × 1920; every other card is 1080 × 1350", () => {
    const src = matchOf({ subs: 2 });
    expect(playerAnalysisHeight(view(src, "goalkeeper"))).toBe(1920);
    for (const v of allViews(src, "FT").filter((x) => x.group !== "goalkeeper")) expect(playerAnalysisHeight(v)).toBe(1350);
  });

  it("shows the concise location note only when some kickout locations are missing", () => {
    const src = matchOf();
    const plain = view(src, "goalkeeper");
    const withNote = { ...plain, kickoutLocationNote: "5 of 10 kickout locations recorded" };
    const a = recorder(), b = recorder();
    drawPlayerAnalysis(a.ctx, plain);
    drawPlayerAnalysis(b.ctx, withNote);
    expect(a.texts()).not.toContain("5 of 10 kickout locations recorded");
    expect(b.texts()).toContain("5 of 10 kickout locations recorded");
  });

  it("hurling says Puckout throughout", () => {
    const src = matchOf({ sport: "hurling" });
    const gk = recorder();
    drawPlayerAnalysis(gk.ctx, view(src, "goalkeeper"));
    expect(gk.texts()).toContain("TEAM PUCKOUT OUTCOMES");
    expect(gk.texts().join("|")).not.toMatch(/kickout/i);
    const d = recorder();
    drawPlayerAnalysis(d.ctx, view(src, "defenders"));
    expect(d.texts()).toContain("Puckouts");
    expect(d.texts().join("|")).not.toMatch(/kickout/i);
  });

  it("no goalkeeper recorded says so, and the team section still draws", () => {
    const base = ftFixtureMatch();
    const players = Array.from({ length: 15 }, (_, i) => ({ id: `H${i + 1}`, number: i + 1, name: i === 0 ? "" : `Named ${i + 1}` }));
    const src = mapSourceFromSavedMatch(savedMatch({ events: base.events.filter((e) => !e.playerId), homeSquad: { id: "hs", teamSide: "HOME", players } as ProTaggerSquad, restoreContext: base.restoreContext }));
    const { ctx, texts } = recorder();
    drawPlayerAnalysis(ctx, view(src, "goalkeeper"));
    expect(texts()).toContain("No goalkeeper recorded");
    expect(texts()).toContain("TEAM KICKOUT OUTCOMES");
  });
});

describe("drawPlayerAnalysis: identity and branding", () => {
  it("club crest when linked, otherwise the two-colour flag — never a circular monogram", () => {
    const src = matchOf();
    for (const g of ["defenders", "goalkeeper"] as const) {
      const run = (crest?: ReturnType<typeof img> | null) => {
        const { ctx, calls } = recorder();
        drawPlayerAnalysis(ctx, view(src, g), crest);
        return { images: calls.filter((c) => c[0] === "drawImage").length, flags: calls.filter((c) => c[0] === "strokeRect").length };
      };
      // the flag is the one extra strokeRect (the goalkeeper card's pitch draws its own line markings with strokeRect too)
      const flag = run(null), crest = run(img("h"));
      expect([flag.images, crest.images, flag.flags - crest.flags]).toEqual([0, 1, 1]);
    }
    const { ctx, texts } = recorder();
    drawPlayerAnalysis(ctx, view(src, "defenders"), null);
    expect(texts().filter((t) => t === "B" || t === "BA")).toEqual([]);
  });

  it("carries the HT / FT indicator and Match Analysis branding", () => {
    const src = matchOf();
    for (const [scope, label] of [["HT", "HALF-TIME"], ["FT", "FULL-TIME"]] as const) {
      const { ctx, texts } = recorder();
      drawPlayerAnalysis(ctx, view(src, "forwards", 0, scope));
      expect(texts().some((t) => t.includes(label))).toBe(true);
      expect(texts()).toContain("Páirc");
      expect(texts().some((t) => /Player Analysis/.test(t))).toBe(true);
    }
  });

  it("goalkeeper map caption: \"Kickouts: 1st Half ↑\" / \"Kickouts: 1st & 2nd Half Combined ↑\" (Puckouts for hurling and camogie), either team, fits", () => {
    for (const [sport, word] of [["gaelic", "Kickouts"], ["hurling", "Puckouts"]] as const) {
      for (const scope of ["HT", "FT"] as const) {
        for (const side of ["FOR", "OPP"] as const) {
          const v = buildPlayerAnalysisView(matchOf({ sport }), side, scope, "goalkeeper", 0);
          const { ctx, texts, drawn } = recorder();
          drawPlayerAnalysis(ctx, v);
          expect(v.teamKickouts?.orientation.status).toBe("ATTACKING_UP");
          const line = `${word}: ${scope === "HT" ? "1st Half" : "1st & 2nd Half Combined"} ↑`;
          expect(texts()).toContain(line);
          const d = drawn().find((x) => x.text === line)!;
          expect(d.size).toBeGreaterThanOrEqual(22); // comfortably fitted, not shrunk to the minimum
          expect(line.length * d.size * 0.55).toBeLessThan(500); // within the 500 px caption column beside the map
          expect(texts().some((t) => /attacking ↑/.test(t))).toBe(false);
        }
      }
    }
  });

});
