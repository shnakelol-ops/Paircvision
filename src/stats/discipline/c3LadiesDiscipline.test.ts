/**
 * C3 — Ladies Football discipline (LGFA Official Guide 2026, Rule 327): findings LF-2 (card
 * interpretation) and LF-2T (sin-bin timing across half-time). Expected values are worked by hand
 * from the rule, never read back from the code under test.
 */
import { describe, expect, it } from "vitest";
import type { LoggedMatchEvent } from "../../core/stats/saved-match";
import {
  deriveDisciplineModel,
  ladiesDisciplineIncidents,
  ladiesSinBinSeconds,
  resolveDisciplineModel,
  resolveFirstHalfEnd,
  summariseDiscipline,
} from "./disciplineInterpretation";
import { buildDisciplineStatusMap, redCardRecordablePlayers } from "../../pro-tagger/pro-tagger-discipline";
import { applyReviewKindEdit, editableKindsFor } from "../../pro-tagger/pro-tagger-review-edit";
import { isValidProMatch, type ProTaggerSavedMatch } from "../../pro-tagger/pro-tagger-storage";
import { buildLivePdfInput, proTaggerMatchToPdfInput, proTaggerMatchToSnapshotInput } from "../../pro-tagger/pro-tagger-review-adapter";
import { computeDisciplineCounts, type PdfExportEvent } from "../reviewPdfExport";
import type { ProTaggerSession } from "../../pro-tagger/pro-tagger-session";

let seq = 0;
function ev(o: Partial<LoggedMatchEvent>): LoggedMatchEvent {
  const kind = o.kind ?? "YELLOW_CARD";
  seq += 1;
  return {
    id: `c3-${seq}`, kind, type: kind, nx: 0.5, ny: 0.5, half: o.period === "2H" ? 2 : 1, timestamp: seq,
    teamSide: "FOR", x: 0.5, y: 0.5, period: "1H", segment: 1, matchClockSeconds: 0, createdAt: seq, ...o,
  };
}
const Y = (player: string, period: "1H" | "2H", clock: number, teamSide: "FOR" | "OPP" = "FOR") =>
  ev({ kind: "YELLOW_CARD", playerId: player, period, matchClockSeconds: clock, teamSide });
const R = (player: string, period: "1H" | "2H", clock: number, teamSide: "FOR" | "OPP" = "FOR") =>
  ev({ kind: "RED_CARD", playerId: player, period, matchClockSeconds: clock, teamSide });
const SB = (player: string, period: "1H" | "2H", clock: number, teamSide: "FOR" | "OPP" = "FOR") =>
  ev({ kind: "SIN_BIN", playerId: player, period, matchClockSeconds: clock, teamSide });

const ladies = (half: number, firstHalfEndSeconds?: number | null, model?: "LGFA_2026" | "LEGACY_SIN_BIN") =>
  ({ halfDurationMinutes: half, firstHalfEndSeconds, model });
const status = (events: LoggedMatchEvent[], period: "1H" | "2H", clock: number, ctx = ladies(30, 1800)) =>
  buildDisciplineStatusMap(events, period, clock, ctx).get("p1");
const mmss = (m: number, s = 0) => m * 60 + s;

describe("LF-2 — Rule 327 card interpretation", () => {
  it("sin-bin length follows the half length: 10 / 5 / 3 minutes", () => {
    expect(ladiesSinBinSeconds(30)).toBe(600);
    expect(ladiesSinBinSeconds(35)).toBe(600);
    expect(ladiesSinBinSeconds(29)).toBe(300);
    expect(ladiesSinBinSeconds(25)).toBe(300);
    expect(ladiesSinBinSeconds(20)).toBe(300);
    expect(ladiesSinBinSeconds(16)).toBe(300);
    expect(ladiesSinBinSeconds(15)).toBe(180);
    expect(ladiesSinBinSeconds(10)).toBe(180);
  });

  it("a first Yellow is one sin bin, not a dismissal", () => {
    const events = [Y("p1", "1H", 600)];
    expect(summariseDiscipline(events, "FOR", { sport: "ladies_football" })).toEqual({ yellowCards: 1, sinBins: 1, redCards: 0 });
  });

  it("a second Yellow is a dismissal — before or after the first sin bin expired", () => {
    const before = [Y("p1", "1H", 600), Y("p1", "1H", 700)];   // 100 s into a 600 s sin bin
    const after = [Y("p1", "1H", 600), Y("p1", "1H", 1500)];   // 900 s later — expired
    for (const events of [before, after]) {
      expect(summariseDiscipline(events, "FOR", { sport: "ladies_football" })).toEqual({ yellowCards: 2, sinBins: 1, redCards: 1 });
      expect(status(events, "1H", 1600)).toBe("RED");
    }
  });

  it("a Red recorded after the second Yellow is the same dismissal — counted once", () => {
    const events = [Y("p1", "1H", 600), Y("p1", "2H", 300), R("p1", "2H", 300)];
    expect(summariseDiscipline(events, "FOR", { sport: "ladies_football" })).toEqual({ yellowCards: 2, sinBins: 1, redCards: 1 });
    expect(ladiesDisciplineIncidents(events, "LGFA_2026").map((i) => i.kind)).toEqual(["SIN_BIN", "DISMISSAL"]);
  });

  it("a direct Red is reported as a dismissal, with no sin bin", () => {
    const events = [R("p1", "1H", 900)];
    expect(summariseDiscipline(events, "FOR", { sport: "ladies_football" })).toEqual({ yellowCards: 0, sinBins: 0, redCards: 1 });
    expect(status(events, "2H", 100)).toBe("RED");
  });

  it("a Yellow after a direct Red adds no second dismissal", () => {
    const events = [R("p1", "1H", 900), Y("p1", "1H", 950), Y("p1", "1H", 960)];
    expect(summariseDiscipline(events, "FOR", { sport: "ladies_football" }).redCards).toBe(1);
  });

  it("cards are per player and per team — two players' first Yellows are two sin bins", () => {
    const events = [Y("p1", "1H", 600), Y("p2", "1H", 700), Y("o1", "1H", 800, "OPP")];
    expect(summariseDiscipline(events, "FOR", { sport: "ladies_football" })).toEqual({ yellowCards: 2, sinBins: 2, redCards: 0 });
    expect(summariseDiscipline(events, "OPP", { sport: "ladies_football" })).toEqual({ yellowCards: 1, sinBins: 1, redCards: 0 });
  });

  it("a per-half count reads the whole match: a second-half second Yellow is a second-half dismissal", () => {
    const events = [Y("p1", "1H", 600), Y("p1", "2H", 300)];
    expect(summariseDiscipline(events, "FOR", { sport: "ladies_football", period: "1H" })).toEqual({ yellowCards: 1, sinBins: 1, redCards: 0 });
    expect(summariseDiscipline(events, "FOR", { sport: "ladies_football", period: "2H" })).toEqual({ yellowCards: 1, sinBins: 0, redCards: 1 });
  });

  it("a card without a player is read on its own (never linked to another card)", () => {
    const events = [ev({ kind: "YELLOW_CARD", period: "1H", matchClockSeconds: 100 }), ev({ kind: "YELLOW_CARD", period: "1H", matchClockSeconds: 200 })];
    expect(summariseDiscipline(events, "FOR", { sport: "ladies_football" })).toEqual({ yellowCards: 2, sinBins: 2, redCards: 0 });
  });

  it("a player number links cards when no playerId was recorded", () => {
    const events = [
      ev({ kind: "YELLOW_CARD", playerNumber: 7, period: "1H", matchClockSeconds: 100 }),
      ev({ kind: "YELLOW_CARD", playerNumber: 7, period: "1H", matchClockSeconds: 900 }),
    ];
    expect(summariseDiscipline(events, "FOR", { sport: "ladies_football" })).toEqual({ yellowCards: 2, sinBins: 1, redCards: 1 });
  });
});

describe("LF-2 — Yellow and Sin Bin for one incident count once", () => {
  it("LGFA model: a SIN_BIN straight after the same player's first Yellow in the same half is that same sin bin", () => {
    const events = [Y("p1", "1H", 600), SB("p1", "1H", 600)];
    expect(ladiesDisciplineIncidents(events, "LGFA_2026").map((i) => i.kind)).toEqual(["SIN_BIN"]);
  });

  it("LGFA model: a SIN_BIN in the other half, or for another player, is its own sin bin", () => {
    expect(ladiesDisciplineIncidents([Y("p1", "1H", 600), SB("p1", "2H", 100)], "LGFA_2026")).toHaveLength(2);
    expect(ladiesDisciplineIncidents([Y("p1", "1H", 600), SB("p2", "1H", 600)], "LGFA_2026")).toHaveLength(2);
  });

  it("LGFA model: another player's card in between does not break the link; a later Red is a dismissal", () => {
    const events = [Y("p1", "1H", 600), R("p2", "1H", 610), SB("p1", "1H", 620), R("p1", "1H", 1000)];
    // p1's last card before the SIN_BIN was still the Yellow → same incident; the Red is a dismissal.
    expect(ladiesDisciplineIncidents(events, "LGFA_2026").filter((i) => i.player === "p1").map((i) => i.kind)).toEqual(["SIN_BIN", "DISMISSAL"]);
  });

  it("legacy model: a recorded Yellow + Sin Bin is one sin bin; the Yellow stays a yellow only", () => {
    const events = [Y("p1", "1H", 600), SB("p1", "1H", 600)];
    expect(summariseDiscipline(events, "FOR", { sport: "ladies_football" })).toEqual({ yellowCards: 1, sinBins: 1, redCards: 0 });
  });

  it("legacy model counts exactly as the cards were recorded (the earlier reading is preserved)", () => {
    const events = [Y("p1", "1H", 100), Y("p1", "1H", 200), SB("p2", "1H", 300), R("p3", "2H", 100)];
    expect(deriveDisciplineModel(events)).toBe("LEGACY_SIN_BIN");
    expect(summariseDiscipline(events, "FOR", { sport: "ladies_football" })).toEqual(
      summariseDiscipline(events, "FOR", { sport: "gaelic" }),
    );
  });

  it("no event is rewritten or removed by the interpretation", () => {
    const events = [Y("p1", "1H", 600), SB("p1", "1H", 600), Y("p1", "2H", 100), R("p1", "2H", 100)];
    const before = JSON.stringify(events);
    summariseDiscipline(events, "FOR", { sport: "ladies_football" });
    buildDisciplineStatusMap(events, "2H", 200, ladies(30, 1800));
    expect(JSON.stringify(events)).toBe(before);
  });
});

describe("LF-2 — the model is stable after edits and deletes", () => {
  it("deleting a legacy match's only SIN_BIN keeps the stored legacy reading", () => {
    const events = [Y("p1", "1H", 100), Y("p1", "1H", 200)];  // after the SIN_BIN was deleted
    expect(deriveDisciplineModel(events)).toBe("LGFA_2026");   // what an unpinned match would flip to
    const model = resolveDisciplineModel("ladies_football", "LEGACY_SIN_BIN", events);
    expect(model).toBe("LEGACY_SIN_BIN");
    expect(summariseDiscipline(events, "FOR", { sport: "ladies_football", model })).toEqual({ yellowCards: 2, sinBins: 0, redCards: 0 });
  });

  it("a stored LGFA match stays LGFA if a SIN_BIN arrives later (imported data)", () => {
    const events = [Y("p1", "1H", 100), SB("p2", "1H", 300)];
    expect(resolveDisciplineModel("ladies_football", "LGFA_2026", events)).toBe("LGFA_2026");
  });

  it("only Ladies Football has a model", () => {
    for (const sport of ["gaelic", "hurling", "camogie"]) expect(resolveDisciplineModel(sport, undefined, [SB("p1", "1H", 1)])).toBeUndefined();
  });

  it("undo / delete of a second Yellow returns the player to the running sin bin", () => {
    const first = Y("p1", "1H", 600);
    const withSecond = [first, Y("p1", "1H", 700)];
    expect(status(withSecond, "1H", 800)).toBe("RED");
    expect(status([first], "1H", 800)).toBe("SIN_BIN");   // 200 s into 600 s
    expect(status([], "1H", 800)).toBeUndefined();         // first Yellow also undone
  });
});

describe("LF-2T — sin-bin timing across half-time (playing time)", () => {
  it("Yellow at 27:00 of a 30-minute half: 3 min served, 7 min carried into the second half", () => {
    const events = [Y("p1", "1H", mmss(27))];
    expect(status(events, "1H", mmss(29, 59))).toBe("SIN_BIN");
    expect(status(events, "2H", 0)).toBe("SIN_BIN");
    expect(status(events, "2H", mmss(6, 59))).toBe("SIN_BIN");
    expect(status(events, "2H", mmss(7))).toBeUndefined();   // expiry after 7 minutes of second-half play
    expect(status(events, "2H", mmss(20))).toBeUndefined();
  });

  it("first-half stoppage time is served: half ended at 32:00 → 5 min served, 5 min carried", () => {
    const events = [Y("p1", "1H", mmss(27))];
    const ctx = ladies(30, mmss(32));
    expect(status(events, "2H", mmss(4, 59), ctx)).toBe("SIN_BIN");
    expect(status(events, "2H", mmss(5), ctx)).toBeUndefined();
  });

  it("a sin bin fully served in stoppage time does not carry over", () => {
    const events = [Y("p1", "1H", mmss(25))];
    expect(status(events, "1H", mmss(35), ladies(30, mmss(36)))).toBeUndefined();
    expect(status(events, "2H", 0, ladies(30, mmss(36)))).toBeUndefined();
  });

  it("a paused clock does not run the sin bin down — only playing-clock seconds count", () => {
    const events = [Y("p1", "1H", mmss(10))];
    // Clock paused at 15:00 for any length of time: the status is the same on every reading.
    for (let i = 0; i < 3; i++) expect(status(events, "1H", mmss(15))).toBe("SIN_BIN");
    expect(status(events, "1H", mmss(19, 59))).toBe("SIN_BIN");
    expect(status(events, "1H", mmss(20))).toBeUndefined();
  });

  it("within one half a sin bin expires after its length", () => {
    expect(status([Y("p1", "2H", mmss(5))], "2H", mmss(14, 59))).toBe("SIN_BIN");
    expect(status([Y("p1", "2H", mmss(5))], "2H", mmss(15))).toBeUndefined();
  });

  it("shorter durations: 25-minute half (5-minute sin bin) — Yellow at 24:00, half ended 25:00", () => {
    const events = [Y("p1", "1H", mmss(24))];
    const ctx = ladies(25, mmss(25));
    expect(status(events, "2H", mmss(3, 59), ctx)).toBe("SIN_BIN");
    expect(status(events, "2H", mmss(4), ctx)).toBeUndefined();
  });

  it("shorter durations: 15-minute half (3-minute sin bin) — Yellow at 14:00, half ended 15:00", () => {
    const events = [Y("p1", "1H", mmss(14))];
    const ctx = ladies(15, mmss(15));
    expect(status(events, "2H", mmss(1, 59), ctx)).toBe("SIN_BIN");
    expect(status(events, "2H", mmss(2), ctx)).toBeUndefined();
  });

  it("a second Yellow in the second half while the carried sin bin runs → RED", () => {
    const events = [Y("p1", "1H", mmss(27)), Y("p1", "2H", mmss(3))];
    expect(status(events, "2H", mmss(3))).toBe("RED");
    expect(status(events, "2H", mmss(25))).toBe("RED");
  });

  it("a second Yellow after the carried sin bin expired → RED", () => {
    const events = [Y("p1", "1H", mmss(27)), Y("p1", "2H", mmss(12))];
    expect(status(events.slice(0, 1), "2H", mmss(10))).toBeUndefined();
    expect(status(events, "2H", mmss(12))).toBe("RED");
  });

  it("legacy SIN_BIN cards gain the same playing-time timing", () => {
    const events = [SB("p1", "1H", mmss(27))];
    const ctx = ladies(30, mmss(30), "LEGACY_SIN_BIN");
    expect(status(events, "2H", mmss(6, 59), ctx)).toBe("SIN_BIN");
    expect(status(events, "2H", mmss(7), ctx)).toBeUndefined();
  });
});

describe("LF-2T — first-half end priority", () => {
  it("1. the recorded half end is used exactly", () => {
    expect(resolveFirstHalfEnd([], 30, mmss(33))).toEqual({ seconds: mmss(33), estimated: false });
    expect(resolveFirstHalfEnd([ev({ period: "1H", matchClockSeconds: mmss(40) })], 30, mmss(33))).toEqual({ seconds: mmss(33), estimated: false });
  });

  it("2/3. without a recorded end the estimate is the half length, raised by a later first-half event — flagged estimated", () => {
    expect(resolveFirstHalfEnd([], 30, undefined)).toEqual({ seconds: 1800, estimated: true });
    expect(resolveFirstHalfEnd([], 30, null)).toEqual({ seconds: 1800, estimated: true });
    expect(resolveFirstHalfEnd([ev({ period: "1H", matchClockSeconds: mmss(31, 30) })], 30, undefined)).toEqual({ seconds: mmss(31, 30), estimated: true });
    expect(resolveFirstHalfEnd([ev({ period: "2H", matchClockSeconds: mmss(45) })], 30, undefined)).toEqual({ seconds: 1800, estimated: true });
  });

  it("an invalid recorded value is not trusted", () => {
    expect(resolveFirstHalfEnd([], 25, -1).estimated).toBe(true);
    expect(resolveFirstHalfEnd([], 25, Number.NaN).estimated).toBe(true);
  });

  it("a historical match with no recorded half end: Yellow at 27:00 carries 7 minutes on the estimate", () => {
    const events = [Y("p1", "1H", mmss(27))];
    expect(status(events, "2H", mmss(6, 59), ladies(30, undefined))).toBe("SIN_BIN");
    expect(status(events, "2H", mmss(7), ladies(30, undefined))).toBeUndefined();
  });
});

describe("other sports are unchanged", () => {
  it("men's football counts are the raw recorded cards", () => {
    const events = [Y("p1", "1H", 100), Y("p1", "1H", 200), SB("p1", "1H", 200), R("p1", "1H", 300)];
    expect(summariseDiscipline(events, "FOR", { sport: "gaelic" })).toEqual({ yellowCards: 2, sinBins: 1, redCards: 1 });
    expect(summariseDiscipline(events, "FOR")).toEqual({ yellowCards: 2, sinBins: 1, redCards: 1 });
  });

  it("men's football status map is unchanged (OBS-3: a first-half sin bin still shows in the second half)", () => {
    const events = [SB("p1", "1H", mmss(27))];
    expect(buildDisciplineStatusMap(events, "2H", mmss(20)).get("p1")).toBe("SIN_BIN");
    expect(buildDisciplineStatusMap([Y("p1", "1H", 100)], "1H", 200).get("p1")).toBeUndefined();
  });

  it("hurling and camogie counts are the raw recorded cards", () => {
    const events = [Y("p1", "1H", 100), Y("p1", "1H", 200)];
    for (const sport of ["hurling", "camogie"]) {
      expect(summariseDiscipline(events, "FOR", { sport })).toEqual({ yellowCards: 2, sinBins: 0, redCards: 0 });
    }
  });
});

describe("persistence and historical compatibility", () => {
  const base: ProTaggerSavedMatch = {
    id: "m1", createdAt: 1, homeTeamName: "Home", awayTeamName: "Away", events: [Y("p1", "1H", mmss(27))],
    restoreContext: { matchState: "SECOND_HALF", matchTimeSeconds: 120, firstHalfEndSeconds: mmss(31) },
    disciplineModel: "LGFA_2026",
  } as unknown as ProTaggerSavedMatch;

  it("the new optional fields survive a JSON round trip and still validate", () => {
    const back = JSON.parse(JSON.stringify(base)) as ProTaggerSavedMatch;
    expect(isValidProMatch(back)).toBe(true);
    expect(back.disciplineModel).toBe("LGFA_2026");
    expect(back.restoreContext.firstHalfEndSeconds).toBe(mmss(31));
  });

  it("a match saved before C3 (no new fields) still validates and is read by derivation and estimate", () => {
    const { disciplineModel: _m, ...old } = base;
    const oldMatch = { ...old, restoreContext: { matchState: "SECOND_HALF", matchTimeSeconds: 120 } };
    expect(isValidProMatch(oldMatch)).toBe(true);
    expect(resolveDisciplineModel("ladies_football", undefined, oldMatch.events)).toBe("LGFA_2026");
    expect(resolveFirstHalfEnd(oldMatch.events, 30, undefined).estimated).toBe(true);
  });

  it("an older app version ignores the unknown fields (an extra key never fails validation)", () => {
    const withExtras = { ...base, futureField: 1, restoreContext: { ...base.restoreContext, futureCtx: true } };
    expect(isValidProMatch(withExtras)).toBe(true);
  });
});

describe("the PDFs read Ladies Football cards with the same interpretation", () => {
  const saved = (sport: string, events: LoggedMatchEvent[], disciplineModel?: string) => ({
    id: "m1", createdAt: 1, homeTeamName: "Home", awayTeamName: "Away", venue: "", sport,
    matchType: "league", halfDurationMinutes: 30, scorelineSnapshot: "", eventCount: events.length, events,
    homeSquad: { id: "h", teamSide: "HOME", players: [] }, awaySquad: { id: "a", teamSide: "AWAY", players: [] },
    homeSquadLiveState: [], awaySquadLiveState: [],
    restoreContext: { matchState: "FULL_TIME", currentHalf: 2, matchTimeSeconds: 1800, firstHalfAttackingDirection: "right" },
    ...(disciplineModel ? { disciplineModel } : {}),
  }) as unknown as ProTaggerSavedMatch;
  const events = [Y("p1", "1H", 600), Y("p1", "2H", 300), R("p1", "2H", 300)];

  it("a saved Ladies Football match passes its model; the counts match the live reading", () => {
    const input = proTaggerMatchToPdfInput(saved("ladies_football", events));
    expect(input.sport).toBe("gaelic");
    expect(input.ladiesDiscipline).toEqual({ model: "LGFA_2026" });
    expect(computeDisciplineCounts(input.events as PdfExportEvent[], "FOR", input.ladiesDiscipline)).toEqual({ yellowCards: 2, sinBins: 1, redCards: 1 });
    expect(proTaggerMatchToSnapshotInput(saved("ladies_football", events), "FULL_TIME_SNAPSHOT").ladiesDiscipline).toEqual({ model: "LGFA_2026" });
  });

  it("a stored legacy model is passed through unchanged", () => {
    expect(proTaggerMatchToPdfInput(saved("ladies_football", events, "LEGACY_SIN_BIN")).ladiesDiscipline).toEqual({ model: "LEGACY_SIN_BIN" });
  });

  it("men's football, hurling and camogie PDFs carry no Ladies reading and count cards as recorded", () => {
    for (const sport of ["gaelic", "hurling", "camogie"]) {
      const input = proTaggerMatchToPdfInput(saved(sport, events));
      expect(input.ladiesDiscipline).toBeUndefined();
      expect(computeDisciplineCounts(input.events as PdfExportEvent[], "FOR", input.ladiesDiscipline)).toEqual({ yellowCards: 2, sinBins: 0, redCards: 1 });
    }
  });

  it("a live PDF uses the session's model", () => {
    const session = { sport: "ladies_football", homeTeamName: "H", awayTeamName: "A", venue: "", homeSquad: { players: [] }, awaySquad: { players: [] },
      attackDirection: "right", halfDurationMinutes: 30, disciplineModel: "LEGACY_SIN_BIN" } as unknown as ProTaggerSession;
    expect(buildLivePdfInput(session, events).ladiesDiscipline).toEqual({ model: "LEGACY_SIN_BIN" });
    expect(buildLivePdfInput({ ...session, sport: "gaelic" } as ProTaggerSession, events).ladiesDiscipline).toBeUndefined();
  });
});

describe("LF-2 — the Red card for a second-Yellow dismissal can still be recorded", () => {
  const two = [Y("p1", "1H", 600), Y("p1", "2H", 300)];
  const tap = (sport: string, tileLabel: string, familyId = "DISCIPLINE") => ({ sport, familyId, tileLabel }) as Parameters<typeof redCardRecordablePlayers>[2];
  const st = (events: LoggedMatchEvent[]) => buildDisciplineStatusMap(events, "2H", 400, ladies(30, 1800));

  it("a Discipline → Red tap may pick a player dismissed by a second Yellow, once", () => {
    expect([...redCardRecordablePlayers(two, st(two), tap("ladies_football", "Red"))]).toEqual(["p1"]);
    const withRed = [...two, R("p1", "2H", 300)];
    expect([...redCardRecordablePlayers(withRed, st(withRed), tap("ladies_football", "Red"))]).toEqual([]);
  });

  it("every other tap keeps the dismissed player unselectable", () => {
    expect(redCardRecordablePlayers(two, st(two), tap("ladies_football", "Yellow")).size).toBe(0);
    expect(redCardRecordablePlayers(two, st(two), tap("ladies_football", "Red", "FREE")).size).toBe(0);
    expect(redCardRecordablePlayers(two, st(two), null).size).toBe(0);
  });

  it("a direct Red, and every other sport, are unchanged", () => {
    const direct = [R("p1", "1H", 600)];
    expect(redCardRecordablePlayers(direct, st(direct), tap("ladies_football", "Red")).size).toBe(0);
    const men = buildDisciplineStatusMap([...two, R("p1", "2H", 300)], "2H", 400);
    expect(redCardRecordablePlayers(two, men, tap("gaelic", "Red")).size).toBe(0);
  });
});

describe("LF-2 — Review Edit and delete re-derive discipline from the edited events", () => {
  const squads = { home: "h", away: "a" };
  const first = Y("p1", "1H", 600), second = Y("p1", "2H", 300);
  const LF = { sport: "ladies_football" } as const;

  it("Ladies Football Review Edit of a Yellow offers Yellow and Red only (no Sin Bin)", () => {
    expect(editableKindsFor(second, "ladies_football")).toEqual(["YELLOW_CARD", "RED_CARD"]);
  });

  it("editing the second Yellow into a Red keeps one sin bin and one dismissal", () => {
    const out = applyReviewKindEdit(second, "RED_CARD", "ladies_football", true, squads);
    expect(out.ok).toBe(true);
    const edited = [first, out.event!];
    expect(summariseDiscipline(edited, "FOR", LF)).toEqual({ yellowCards: 1, sinBins: 1, redCards: 1 });
    expect(buildDisciplineStatusMap(edited, "2H", 400, ladies(30, 1800)).get("p1")).toBe("RED");
  });

  it("editing the first Yellow into a Red: a direct Red, then a Yellow that is the player's first sin bin", () => {
    const out = applyReviewKindEdit(first, "RED_CARD", "ladies_football", true, squads);
    const edited = [out.event!, second];
    expect(summariseDiscipline(edited, "FOR", LF)).toEqual({ yellowCards: 1, sinBins: 1, redCards: 1 });
  });

  it("deleting the second Yellow returns the count and status to one sin bin", () => {
    expect(summariseDiscipline([first], "FOR", LF)).toEqual({ yellowCards: 1, sinBins: 1, redCards: 0 });
    expect(buildDisciplineStatusMap([first], "1H", 700, ladies(30, 1800)).get("p1")).toBe("SIN_BIN");
  });

  it("deleting the Red after a second Yellow leaves the dismissal counted once", () => {
    expect(summariseDiscipline([first, second], "FOR", LF)).toEqual({ yellowCards: 2, sinBins: 1, redCards: 1 });
  });
});

describe("the Red-tap exception is presentation only", () => {
  it("the status map itself still holds RED for the dismissed player", () => {
    const two = [Y("p1", "1H", 600), Y("p1", "2H", 300)];
    const status = buildDisciplineStatusMap(two, "2H", 400, ladies(30, 1800));
    redCardRecordablePlayers(two, status, { sport: "ladies_football", familyId: "DISCIPLINE", tileLabel: "Red" });
    expect(status.get("p1")).toBe("RED");
    expect(summariseDiscipline(two, "FOR", { sport: "ladies_football" }).redCards).toBe(1);
  });
});
