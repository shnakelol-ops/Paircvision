import { describe, expect, it } from "vitest";
import type { LoggedMatchEvent } from "../core/stats/saved-match";
import { buildKickoutMapView } from "../pro-tagger/dashboard/kickoutMapView";
import { buildPlayerPackPlan } from "../pro-tagger/dashboard/matchAnalysisPack";
import { mapSourceFromSavedMatch } from "../pro-tagger/dashboard/matchMapPerspective";
import { deepFreeze, ev, ftFixtureMatch, savedMatch } from "../pro-tagger/dashboard/matchMapTestFixtures";
import { toEventStatsReportEvents } from "../pro-tagger/pro-tagger-review-adapter";
import type { ProTaggerSquad, ProTaggerSquadPlayer } from "../pro-tagger/pro-tagger-session";
import { collectPlayerStats } from "../stats/reviewPdfExport";
import {
  PLAYER_GROUP_IDS,
  PLAYER_EVENTS_NOTE,
  SUBSTITUTE_NOTE,
  SUBS_PER_PAGE,
  buildPlayerAnalysisView,
  buildTeamKickoutSummary,
  groupForNumber,
  groupPlayers,
  playerPackGraphics,
} from "./playerAnalysisModel";
import { STARTING_SLOTS, buildRoster } from "./playerRoster";

// ─── Fixtures ────────────────────────────────────────────────────────────────

type Spec = { number: number; name?: string; position?: string; id?: string };

function squad(side: "HOME" | "AWAY", specs: Spec[]): ProTaggerSquad {
  return {
    id: `${side}-squad`,
    teamSide: side,
    players: specs.map((s, i) => ({ id: s.id ?? `${side}-${i + 1}`, number: s.number, name: s.name ?? "", ...(s.position ? { position: s.position } : {}) })),
  } as ProTaggerSquad;
}

/** 15 starters numbered 1–15 (named when `named`) plus `subs` bench players numbered 16… */
function fullSquad(_side: "HOME" | "AWAY", opts: { named?: boolean; subs?: number } = {}): Spec[] {
  const out: Spec[] = [];
  for (let n = 1; n <= STARTING_SLOTS; n++) out.push({ number: n, name: opts.named === false ? "" : `P${n}` });
  for (let i = 0; i < (opts.subs ?? 5); i++) out.push({ number: STARTING_SLOTS + 1 + i, name: opts.named === false ? "" : `S${STARTING_SLOTS + 1 + i}`, position: "SUB" });
  return out;
}

function by(side: "FOR" | "OPP", squadId: string, playerId: string, playerNumber: number, playerName = "") {
  return { teamSide: side, squadId, playerId, playerNumber, playerName } as Partial<LoggedMatchEvent>;
}

function match(opts: {
  events: LoggedMatchEvent[];
  home?: Spec[];
  away?: Spec[];
  homeLive?: ProTaggerSquadPlayer[];
  state?: "HALF_TIME" | "FULL_TIME";
  sport?: "gaelic" | "hurling";
}) {
  const state = opts.state ?? "FULL_TIME";
  return savedMatch({
    events: opts.events,
    sport: opts.sport ?? "gaelic",
    homeSquad: squad("HOME", opts.home ?? fullSquad("HOME")),
    awaySquad: squad("AWAY", opts.away ?? fullSquad("AWAY")),
    homeSquadLiveState: opts.homeLive ?? [],
    awaySquadLiveState: [],
    restoreContext: { matchState: state, currentHalf: state === "FULL_TIME" ? 2 : 1, matchTimeSeconds: 1800, firstHalfAttackingDirection: "right" },
  });
}

const FOR = (kind: LoggedMatchEvent["kind"], id: string, n: number, extra: Partial<LoggedMatchEvent> = {}) =>
  ev(kind, "FOR", { ...by("FOR", "HOME-squad", id, n, `P${n}`), ...extra });

const ids = (rows: { id: string }[]) => rows.map((r) => r.id);

// ─── Roster ──────────────────────────────────────────────────────────────────

describe("roster: starters and substitutes", () => {
  it("the first 15 entries start; later entries and any position 'SUB' are substitutes", () => {
    const r = buildRoster(squad("HOME", fullSquad("HOME")).players);
    expect(r.slice(0, 15).every((p) => !p.isSub)).toBe(true);
    expect(r.slice(15).every((p) => p.isSub)).toBe(true);
    expect(r[0].slot).toBe(1);
    const odd = buildRoster(squad("HOME", [{ number: 4, position: "SUB" }, { number: 5 }]).players);
    expect(odd.map((p) => p.isSub)).toEqual([true, false]);
  });

  it("activeAtEnd is read from the recorded live state, null when none was recorded", () => {
    const setup = squad("HOME", fullSquad("HOME")).players;
    expect(buildRoster(setup)[16].activeAtEnd).toBeNull();
    expect(buildRoster(setup, [])[16].activeAtEnd).toBeNull();
    const live = setup.map((p, i) => ({ ...p, isActive: i === 16 || i < 3 }));
    const r = buildRoster(setup, live);
    expect(r[16].activeAtEnd).toBe(true);
    expect(r[17].activeAtEnd).toBe(false);
    expect(r[0].activeAtEnd).toBe(true);
    expect(r[5].activeAtEnd).toBe(false);
  });

  it("tolerates a missing squad and does not change its input", () => {
    expect(buildRoster(undefined)).toEqual([]);
    const setup = deepFreeze(squad("HOME", fullSquad("HOME")).players);
    expect(() => buildRoster(setup, deepFreeze(setup.map((p) => ({ ...p, isActive: false }))))).not.toThrow();
  });
});

describe("jersey-number grouping", () => {
  it.each([
    [1, "goalkeeper"], [2, "defenders"], [7, "defenders"], [8, "midfielders"], [9, "midfielders"],
    [10, "forwards"], [15, "forwards"], [16, null], [0, null], [-3, null], [7.5, null],
  ] as const)("number %s → %s", (n, group) => expect(groupForNumber(n)).toBe(group));
  it("null / undefined are not placed", () => {
    expect(groupForNumber(null)).toBeNull();
    expect(groupForNumber(undefined)).toBeNull();
  });
});

// ─── Rows are the Player Breakdown rows ──────────────────────────────────────

describe("rows equal the Full Match Report's Player Breakdown", () => {
  const events = [
    FOR("POINT", "HOME-14", 14), FOR("GOAL", "HOME-14", 14), FOR("WIDE", "HOME-14", 14), FOR("TURNOVER_WON", "HOME-5", 5),
    FOR("TURNOVER_LOST", "HOME-5", 5), FOR("FREE_WON", "HOME-9", 9), FOR("FREE_CONCEDED", "HOME-9", 9), FOR("KICKOUT_WON", "HOME-1", 1),
    FOR("TWO_POINTER", "HOME-11", 11), FOR("SHOT", "HOME-11", 11, { period: "2H" }),
  ];
  const src = mapSourceFromSavedMatch(match({ events }));

  it.each(["HT", "FT"] as const)("every figure is collectPlayerStats unchanged (%s)", (scope) => {
    const scoped = scope === "HT" ? src.events.filter((e) => e.period === "1H") : src.events;
    const direct = collectPlayerStats(
      toEventStatsReportEvents(scoped),
      src.homeRoster!.map((p) => ({ id: p.id, number: p.number, name: p.name })),
      src.awayRoster!.map((p) => ({ id: p.id, number: p.number, name: p.name })),
    ).filter((p) => p.teamSide === "FOR");
    const grouped = groupPlayers(src, "FOR", scope).groups;
    const rows = [...grouped.goalkeeper, ...grouped.defenders, ...grouped.midfielders, ...grouped.forwards];
    for (const r of rows) expect(r.stats).toEqual(direct.find((d) => d.id === r.id));
    // every starter collectPlayerStats lists appears exactly once
    expect(ids(rows).sort()).toEqual(direct.filter((d) => (d.number ?? 0) <= 15).map((d) => d.id).sort());
  });

  it("formats with the production display strings and never exposes Net Turnovers", () => {
    const f = buildPlayerAnalysisView(src, "FOR", "FT", "forwards");
    const p14 = f.rows.find((r) => r.id === "HOME-14")!;
    expect(p14.values.score).toBe("1-01 (4)");
    expect(p14.score).toEqual({ main: "1-01", pts: "(4 pts)" });
    expect(p14.values.wides).toBe("1");
    expect(p14.stats.shots).toBeGreaterThanOrEqual(2);
    const m = buildPlayerAnalysisView(src, "FOR", "FT", "midfielders").rows.find((r) => r.id === "HOME-9")!;
    expect(m.values.freesWon).toBe("1");
    expect(m.values.freesCon).toBe("1");
  });

  it("HT uses first-half events only; FT includes both halves", () => {
    const ht = groupPlayers(src, "FOR", "HT").groups.forwards.find((r) => r.id === "HOME-11")!;
    const ft = groupPlayers(src, "FOR", "FT").groups.forwards.find((r) => r.id === "HOME-11")!;
    expect(ht.stats.actions).toBe(1);
    expect(ft.stats.actions).toBe(2);
  });

  it("does not mutate the source", () => {
    const frozen = deepFreeze(mapSourceFromSavedMatch(match({ events: structuredClone(events) })));
    const before = JSON.stringify(frozen);
    for (const g of PLAYER_GROUP_IDS) for (const sc of ["HT", "FT"] as const) buildPlayerAnalysisView(frozen, "FOR", sc, g);
    expect(JSON.stringify(frozen)).toBe(before);
  });
});

// ─── Participation ───────────────────────────────────────────────────────────

describe("participation", () => {
  it("a named starter with no recorded actions shows zeros, not dashes", () => {
    const src = mapSourceFromSavedMatch(match({ events: [FOR("POINT", "HOME-10", 10)] }));
    const gk = buildPlayerAnalysisView(src, "FOR", "FT", "goalkeeper");
    expect(gk.rows).toHaveLength(1);
    expect(gk.rows[0].values).toMatchObject({ score: "0-00 (0)", shots: "0", wides: "0", toWon: "0", toLost: "0", koWon: "0", koLost: "0", freesWon: "0", freesCon: "0", actions: "0" });
    expect(gk.rows[0].score.main).toBe("0-00");
  });

  it("an unnamed starter with no actions is not invented; with an action it appears by number", () => {
    const src = mapSourceFromSavedMatch(match({ home: fullSquad("HOME", { named: false }), events: [FOR("POINT", "HOME-12", 12, { playerName: "" })] }));
    const d = buildPlayerAnalysisView(src, "FOR", "FT", "defenders");
    expect(d.rows).toHaveLength(0);
    const f = buildPlayerAnalysisView(src, "FOR", "FT", "forwards");
    expect(f.rows.map((r) => r.numberText)).toEqual(["#12"]);
    expect(f.rows[0].hasName).toBe(false);
    expect(f.rows[0].nameText).toBe("#12");
  });

  it("starters are grouped 1 / 2–7 / 8–9 / 10–15, in jersey order", () => {
    const src = mapSourceFromSavedMatch(match({ events: [] }));
    const g = groupPlayers(src, "FOR", "FT").groups;
    expect(g.goalkeeper.map((r) => r.number)).toEqual([1]);
    expect(g.defenders.map((r) => r.number)).toEqual([2, 3, 4, 5, 6, 7]);
    expect(g.midfielders.map((r) => r.number)).toEqual([8, 9]);
    expect(g.forwards.map((r) => r.number)).toEqual([10, 11, 12, 13, 14, 15]);
    expect(g.substitutes).toEqual([]);
  });

  it("the other team's players never appear", () => {
    const src = mapSourceFromSavedMatch(match({ events: [FOR("POINT", "HOME-14", 14), ev("POINT", "OPP", by("OPP", "AWAY-squad", "AWAY-10", 10, "A10"))] }));
    const home = groupPlayers(src, "FOR", "FT").groups;
    const away = groupPlayers(src, "OPP", "FT").groups;
    expect([...home.forwards, ...away.forwards].every((r) => r.stats.teamSide === (home.forwards.includes(r) ? "FOR" : "OPP"))).toBe(true);
    expect(home.forwards.find((r) => r.id === "AWAY-10")).toBeUndefined();
    expect(away.forwards.find((r) => r.id === "HOME-14")).toBeUndefined();
  });
});

describe("substitutes", () => {
  const sub16 = (kind: LoggedMatchEvent["kind"], period: "1H" | "2H") => FOR(kind, "HOME-16", 16, { period });
  const roster = (activeIdx: number[]) =>
    squad("HOME", fullSquad("HOME")).players.map((p, i) => ({ ...p, isActive: i < 15 ? true : activeIdx.includes(i) }));

  it("HT: a substitute qualifies only through first-half recorded actions", () => {
    const src = mapSourceFromSavedMatch(match({ events: [sub16("POINT", "1H"), FOR("POINT", "HOME-17", 17, { period: "2H" })], homeLive: roster([15, 16, 17]), state: "HALF_TIME" }));
    const ht = groupPlayers(src, "FOR", "HT").groups.substitutes;
    expect(ids(ht)).toEqual(["HOME-16"]); // #17 (second half only) and #18 (active at the end, no actions) are NOT inferred at HT
  });

  it("FT: recorded actions OR confirmed active at full time", () => {
    const src = mapSourceFromSavedMatch(match({ events: [sub16("POINT", "1H"), FOR("POINT", "HOME-17", 17, { period: "2H" })], homeLive: roster([15, 16, 17, 18]) }));
    const ft = groupPlayers(src, "FOR", "FT").groups.substitutes;
    expect(ids(ft)).toEqual(["HOME-16", "HOME-17", "HOME-18", "HOME-19"].filter((id) => id !== "HOME-20"));
    const synthetic = ft.find((r) => r.id === "HOME-19")!; // active at the end, no action: zeros
    expect(synthetic.stats.actions).toBe(0);
    expect(synthetic.values.actions).toBe("0");
    expect(synthetic.hasName).toBe(true); // squad name carried through
  });

  it("FT: a bench player with no actions who is not confirmed active is not included; nor is anyone when no live state exists", () => {
    const noLive = mapSourceFromSavedMatch(match({ events: [sub16("POINT", "2H")] }));
    expect(ids(groupPlayers(noLive, "FOR", "FT").groups.substitutes)).toEqual(["HOME-16"]);
    const benched = mapSourceFromSavedMatch(match({ events: [], homeLive: roster([]) }));
    expect(groupPlayers(benched, "FOR", "FT").groups.substitutes).toEqual([]);
  });

  it("a player explicitly marked as a substitute never also appears as a starter", () => {
    // Number 4 (a defender number) sitting in a starting slot but marked SUB; and number 16 on the bench.
    const specs = fullSquad("HOME");
    specs[3] = { number: 4, name: "Marked Sub", position: "SUB" };
    const src = mapSourceFromSavedMatch(match({ home: specs, events: [FOR("TURNOVER_WON", "HOME-4", 4)] }));
    const g = groupPlayers(src, "FOR", "FT").groups;
    expect(ids(g.substitutes)).toContain("HOME-4");
    for (const grp of ["goalkeeper", "defenders", "midfielders", "forwards"] as const) expect(ids(g[grp])).not.toContain("HOME-4");
    // no player is in two groups at all
    const all = PLAYER_GROUP_IDS.flatMap((id) => ids(g[id]));
    expect(new Set(all).size).toBe(all.length);
  });

  it("a substitute who also wears a starter-range number appears once, as a substitute", () => {
    const specs = [...fullSquad("HOME", { subs: 0 }), { number: 9, name: "Bench Nine", position: "SUB" }];
    const src = mapSourceFromSavedMatch(match({ home: specs, events: [FOR("POINT", "HOME-16", 9, { period: "1H" })] }));
    const g = groupPlayers(src, "FOR", "HT").groups;
    expect(ids(g.substitutes)).toEqual(["HOME-16"]);
    expect(ids(g.midfielders)).toEqual(["HOME-8", "HOME-9"]); // the starting nine keeps its own identity; the bench nine is not added
  });

  it("paginates six to a graphic and says so in the title and filename", () => {
    const specs = fullSquad("HOME", { subs: 8 });
    const events = specs.slice(15).map((s, i) => FOR("POINT", `HOME-${16 + i}`, s.number));
    const src = mapSourceFromSavedMatch(match({ home: specs, events }));
    const p1 = buildPlayerAnalysisView(src, "FOR", "FT", "substitutes", 0);
    const p2 = buildPlayerAnalysisView(src, "FOR", "FT", "substitutes", 1);
    expect([p1.rows.length, p2.rows.length, p1.pageCount, p1.totalRows]).toEqual([SUBS_PER_PAGE, 2, 2, 8]);
    expect(p1.title).toBe("SUBSTITUTES USED · 1 OF 2");
    expect(p2.title).toBe("SUBSTITUTES USED · 2 OF 2");
    expect(p1.filename).not.toBe(p2.filename);
    expect(p1.filename).toMatch(/-substitutes-1-/);
    expect(buildPlayerAnalysisView(src, "FOR", "FT", "substitutes", 99).pageIndex).toBe(1); // clamped
    expect(p1.notes).toContain(SUBSTITUTE_NOTE);
  });

  it("with no qualifying substitute the group is empty and is left out of the bundle", () => {
    const src = mapSourceFromSavedMatch(match({ events: [FOR("POINT", "HOME-3", 3)] }));
    expect(buildPlayerAnalysisView(src, "FOR", "FT", "substitutes").rows).toEqual([]);
    expect(playerPackGraphics(src, "FOR", "FT").some((g) => g.group === "substitutes")).toBe(false);
  });
});

describe("identity", () => {
  it("two starters sharing a jersey number stay two rows with their own figures", () => {
    const specs = fullSquad("HOME");
    specs[11] = { number: 7, name: "Second Seven" }; // slot 12 also wears 7
    const events = [FOR("POINT", "HOME-7", 7), FOR("POINT", "HOME-7", 7), FOR("GOAL", "HOME-12", 7, { playerName: "Second Seven" })];
    const src = mapSourceFromSavedMatch(match({ home: specs, events }));
    const d = buildPlayerAnalysisView(src, "FOR", "FT", "defenders");
    const sevens = d.rows.filter((r) => r.number === 7);
    expect(sevens).toHaveLength(2);
    expect(sevens.map((r) => r.id).sort()).toEqual(["HOME-12", "HOME-7"]);
    expect(sevens.find((r) => r.id === "HOME-7")!.values.score).toBe("0-02 (2)");
    expect(sevens.find((r) => r.id === "HOME-12")!.values.score).toBe("1-00 (3)");
    expect(d.notes.some((n) => /share jersey number 7/.test(n))).toBe(true);
  });

  it("a starter whose number is outside 1–15 is placed by starting slot, with a note — never dropped or doubled", () => {
    const specs = fullSquad("HOME");
    specs[2] = { number: 21, name: "Twenty One" }; // slot 3 → defenders
    const src = mapSourceFromSavedMatch(match({ home: specs, events: [] }));
    const g = groupPlayers(src, "FOR", "FT").groups;
    expect(ids(g.defenders)).toContain("HOME-3");
    expect(ids(g.substitutes)).not.toContain("HOME-3");
    expect(buildPlayerAnalysisView(src, "FOR", "FT", "defenders").notes.some((n) => /outside 1–15/.test(n))).toBe(true);
  });

  it("players tagged by number only collapse onto the squad row, as in the Player Breakdown", () => {
    const events = [FOR("POINT", "HOME-14", 14), ev("POINT", "FOR", { teamSide: "FOR", playerNumber: 14 } as Partial<LoggedMatchEvent>)];
    const src = mapSourceFromSavedMatch(match({ events }));
    const row = groupPlayers(src, "FOR", "FT").groups.forwards.find((r) => r.number === 14)!;
    expect(row.stats.actions).toBe(2);
    expect(groupPlayers(src, "FOR", "FT").groups.forwards.filter((r) => r.number === 14)).toHaveLength(1);
  });
});

// ─── Goalkeeper: team kickout summary ────────────────────────────────────────

describe("goalkeeper graphic: team Kickout / Puckout performance", () => {
  const src = mapSourceFromSavedMatch(ftFixtureMatch());

  it("HT is the first-half Kickout view, unchanged", () => {
    for (const side of ["FOR", "OPP"] as const) {
      const first = buildKickoutMapView(src, side, "1H");
      const s = buildTeamKickoutSummary(src, side, "HT");
      expect(s.totals).toEqual(first.totals);
      expect(s.markers).toEqual(first.markers);
    }
  });

  it("FT sums both halves' existing figures and concatenates their markers", () => {
    for (const side of ["FOR", "OPP"] as const) {
      const first = buildKickoutMapView(src, side, "1H");
      const second = buildKickoutMapView(src, side, "2H");
      const s = buildTeamKickoutSummary(src, side, "FT");
      expect(s.totals.total).toBe(first.totals.total + second.totals.total);
      expect(s.totals.retained).toBe(first.totals.retained + second.totals.retained);
      expect(s.totals.lost).toBe(first.totals.lost + second.totals.lost);
      expect(s.totals.percent).toBe(s.totals.total > 0 ? Math.round((s.totals.retained / s.totals.total) * 100) : null);
      expect(s.markers).toHaveLength(first.markers.length + second.markers.length);
      expect(s.totals.total).toBeGreaterThan(0);
    }
  });

  it("FT normalises both halves into the same team-relative orientation", () => {
    // The fixture's second half is the first half turned 180° (teams change ends), so each second-half kickout
    // sits at the same spot RELATIVE TO THE TAKING TEAM's attack as its first-half original — they must plot
    // at identical points in the team-attacking-up frame, not mirrored.
    for (const side of ["FOR", "OPP"] as const) {
      const first = buildKickoutMapView(src, side, "1H");
      const second = buildKickoutMapView(src, side, "2H");
      expect(second.markers).toHaveLength(first.markers.length);
      first.markers.forEach((m, i) => {
        const n = second.markers[i];
        expect(n.outcome).toBe(m.outcome);
        expect(n.point == null).toBe(m.point == null);
        if (m.point && n.point) {
          expect(n.point.px).toBeCloseTo(m.point.px, 9);
          expect(n.point.py).toBeCloseTo(m.point.py, 9);
        }
      });
      const s = buildTeamKickoutSummary(src, side, "FT");
      expect(s.orientation.status).toBe("ATTACKING_UP");
      expect(s.orientation.caption).toMatch(/both halves/);
      // combined markers = first half then second half, all in that one frame
      expect(s.markers.slice(0, first.markers.length)).toEqual(first.markers);
    }
  });

  it("no attack direction: positions stay as captured, nothing is guessed", () => {
    const noDir = { ...src, homeFirstHalfAttackingDirection: undefined };
    const s = buildTeamKickoutSummary(noDir, "FOR", "FT");
    expect(s.orientation.status).toBe("AS_CAPTURED");
    expect(s.totals.total).toBe(buildTeamKickoutSummary(src, "FOR", "FT").totals.total);
  });

  it("the Goalkeeper view carries the team figures; no other group does", () => {
    const gk = buildPlayerAnalysisView(src, "FOR", "FT", "goalkeeper");
    expect(gk.teamKickouts).not.toBeNull();
    expect(gk.term).toBe("Kickout");
    for (const g of PLAYER_GROUP_IDS.filter((x) => x !== "goalkeeper")) expect(buildPlayerAnalysisView(src, "FOR", "FT", g).teamKickouts).toBeNull();
    const hurling = mapSourceFromSavedMatch(match({ events: [...ftFixtureMatch().events], sport: "hurling" }));
    expect(buildPlayerAnalysisView(hurling, "FOR", "FT", "goalkeeper").term).toBe("Puckout");
  });

  it("goalkeeper kickouts are never credited to No. 1: the team total is independent of the goalkeeper row", () => {
    const withGk = mapSourceFromSavedMatch(match({ events: [...ftFixtureMatch().events, FOR("KICKOUT_WON", "HOME-1", 1)] }));
    const gk = buildPlayerAnalysisView(withGk, "FOR", "FT", "goalkeeper");
    expect(gk.teamKickouts!.totals).toEqual(buildTeamKickoutSummary(withGk, "FOR", "FT").totals);
  });
});

// ─── Bundle ──────────────────────────────────────────────────────────────────

describe("Player Analysis bundle", () => {
  it("counts the graphics actually generated: Goalkeeper, non-empty groups, one per substitutes page", () => {
    const full = mapSourceFromSavedMatch(match({ events: [], home: fullSquad("HOME", { subs: 8 }), homeLive: squad("HOME", fullSquad("HOME", { subs: 8 })).players.map((p) => ({ ...p, isActive: true })) }));
    const plan = buildPlayerPackPlan(full, "FT", "FOR");
    expect(plan.map((i) => i.group)).toEqual(["goalkeeper", "defenders", "midfielders", "forwards", "substitutes", "substitutes"]);
    expect(plan).toHaveLength(6);
    expect(plan.every((i) => i.page === "players" && i.side === "FOR")).toBe(true);
    expect(plan[5].label).toMatch(/Substitutes Used \(2 of 2\)/);
    expect(new Set(plan.map((i) => i.id)).size).toBe(plan.length);

    const none = mapSourceFromSavedMatch(match({ events: [] }));
    expect(buildPlayerPackPlan(none, "FT", "FOR").map((i) => i.group)).toEqual(["goalkeeper", "defenders", "midfielders", "forwards"]);
    // a half-time bundle never counts substitutes with no first-half action
    expect(buildPlayerPackPlan(full, "HT", "FOR")).toHaveLength(4);
  });

  it("is for the selected team only", () => {
    const src = mapSourceFromSavedMatch(match({ events: [] }));
    const away = buildPlayerPackPlan(src, "FT", "OPP");
    expect(away.every((i) => i.side === "OPP" && i.label.includes(src.awayTeamName))).toBe(true);
  });

  it("labels the always-present note on every non-substitute graphic", () => {
    const src = mapSourceFromSavedMatch(match({ events: [] }));
    expect(buildPlayerAnalysisView(src, "FOR", "FT", "defenders").notes).toContain(PLAYER_EVENTS_NOTE);
  });
});
