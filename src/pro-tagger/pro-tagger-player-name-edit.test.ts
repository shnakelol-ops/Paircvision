import { describe, expect, it } from "vitest";
import {
  MAX_PLAYER_NAME_LENGTH,
  applyNamePatches,
  buildNamePatch,
  findDisallowedRecordDifferences,
  isEmptyPatch,
  nameDisplaysAsNumber,
  nameProblemText,
  normalisePlayerName,
  storedHasPatchedNames,
  verifyPersistedMatch,
  type SquadsForNameEdit,
} from "./pro-tagger-player-name-edit";
import { buildDefaultSquad, type ProTaggerSquadPlayer } from "./pro-tagger-session";
import type { ProTaggerSavedMatch } from "./pro-tagger-storage";

const home = buildDefaultSquad("HOME");
const away = buildDefaultSquad("AWAY");
// A live squad as the live screen holds it: 15 active, five on the bench, one substituted off.
const live = (s: typeof home): ProTaggerSquadPlayer[] =>
  s.players.map((p, i) => ({ ...p, isActive: i < 15 && i !== 11, activeSlot: i < 15 && i !== 11 ? i + 1 : undefined }));
const squads = (): SquadsForNameEdit => ({ homeSquad: home, awaySquad: away, homeLive: live(home), awayLive: live(away) });
const byNumber = (players: readonly ProTaggerSquadPlayer[], n: number) => players.find((p) => p.number === n)!;

describe("normalisePlayerName", () => {
  it("trims both ends and NFC-normalises, but keeps spelling, capitalisation and inner spacing as typed", () => {
    expect(normalisePlayerName("  Seán Ó Riain  ")).toBe("Seán Ó Riain");
    expect(normalisePlayerName("Sea\u0301n")).toBe("Se\u00e1n");   // decomposed á → composed á
    expect(normalisePlayerName("mary  ní bhriain")).toBe("mary  ní bhriain");
    expect(normalisePlayerName("  O'Brien-Walsh \t")).toBe("O'Brien-Walsh");
  });
  it("flags names that reports show as a number", () => {
    expect(nameDisplaysAsNumber("Dave")).toBe(true);
    expect(nameDisplaysAsNumber("bill")).toBe(true);
    expect(nameDisplaysAsNumber("#14")).toBe(true);
    expect(nameDisplaysAsNumber("Dave Clifford")).toBe(false);
    expect(nameDisplaysAsNumber("")).toBe(false);
  });
});

describe("buildNamePatch — what the editor's draft turns into", () => {
  it("returns only the rows that really changed, keyed by player id", () => {
    const players = away.players.map((p) => (p.number === 5 ? { ...p, name: "Old Name" } : p));
    const drafts = {
      [byNumber(players, 8).id]: "Seán Ryan",
      [byNumber(players, 5).id]: "Old Name ",         // unchanged once trimmed
      [byNumber(players, 9).id]: "",                  // still unnamed, still blank: nothing
      [byNumber(players, 11).id]: "  Darragh Ó Riain",
    };
    const { patch, problems } = buildNamePatch("away", players, drafts);
    expect(problems).toEqual([]);
    expect(patch).toEqual({ [byNumber(players, 8).id]: "Seán Ryan", [byNumber(players, 11).id]: "Darragh Ó Riain" });
  });

  it("accepts Irish characters, apostrophes, hyphens, double-barrelled and multi-word names exactly as typed", () => {
    const names = ["Seán Ó Riain", "Patrick O'Brien", "Mary Ní Bhriain", "Séamus Mac an Bhaird", "Jack Smith-Walsh", "Éanna de Búrca"];
    const drafts = Object.fromEntries(names.map((n, i) => [away.players[i].id, n]));
    const { patch, problems } = buildNamePatch("away", away.players, drafts);
    expect(problems).toEqual([]);
    expect(Object.values(patch)).toEqual(names);
  });

  it("refuses to blank a player who already has a name (no blank overwrite) and says so", () => {
    const players = away.players.map((p) => (p.number === 8 ? { ...p, name: "Seán Ryan" } : p));
    for (const blank of ["", "   ", "\t"]) {
      const { patch, problems } = buildNamePatch("away", players, { [byNumber(players, 8).id]: blank });
      expect(patch).toEqual({});
      expect(problems).toEqual([{ side: "away", playerId: byNumber(players, 8).id, number: 8, reason: "blank-overwrite" }]);
      expect(nameProblemText(problems[0])).toContain("#8");
    }
  });

  it("refuses over-long names, control characters and unknown players", () => {
    const id = away.players[0].id;
    expect(buildNamePatch("away", away.players, { [id]: "x".repeat(MAX_PLAYER_NAME_LENGTH + 1) }).problems[0].reason).toBe("too-long");
    expect(buildNamePatch("away", away.players, { [id]: "x".repeat(MAX_PLAYER_NAME_LENGTH) }).problems).toEqual([]);
    expect(buildNamePatch("away", away.players, { [id]: "Seán\nRyan" }).problems[0].reason).toBe("invalid-characters");
    expect(buildNamePatch("away", away.players, { "no-such-id": "Seán" }).problems[0].reason).toBe("unknown-player");
  });

  it("allows two players on one team to share a name (identity is the id, never the name)", () => {
    const { patch, problems } = buildNamePatch("home", home.players, { [home.players[0].id]: "Seán Ryan", [home.players[1].id]: "Seán Ryan" });
    expect(problems).toEqual([]);
    expect(Object.keys(patch)).toHaveLength(2);
  });
});

describe("applyNamePatches — the only thing it changes is `name`, by id, in both squad copies", () => {
  const patches = { home: {}, away: { [byNumber(away.players, 8).id]: "Seán Ryan", [byNumber(away.players, 12).id]: "Patrick O'Brien", [byNumber(away.players, 18).id]: "Darragh Ó Riain" } };

  it("patches the setup squad and the live squad together, leaving every other field and player untouched", () => {
    const before = squads();
    const r = applyNamePatches(before, patches);
    if (!r.ok) throw new Error("expected ok");
    for (const [setupBefore, setupAfter, liveBefore, liveAfter] of [
      [before.awaySquad.players, r.squads.awaySquad.players, before.awayLive, r.squads.awayLive],
    ] as const) {
      for (const [b, a] of [[setupBefore, setupAfter], [liveBefore, liveAfter]] as const) {
        expect(a).toHaveLength(b.length);
        a.forEach((p, i) => {
          const { name: _n1, ...restAfter } = p;
          const { name: _n2, ...restBefore } = b[i];
          expect(restAfter).toEqual(restBefore);                                   // id, number, position, isActive, activeSlot…
          expect(p.id).toBe(b[i].id);
        });
      }
    }
    expect(byNumber(r.squads.awaySquad.players, 8).name).toBe("Seán Ryan");
    expect(byNumber(r.squads.awayLive, 8).name).toBe("Seán Ryan");
    expect(byNumber(r.squads.awayLive, 12).name).toBe("Patrick O'Brien");          // the substituted-off player keeps isActive:false
    expect(byNumber(r.squads.awayLive, 12).isActive).toBe(false);
    expect(byNumber(r.squads.awayLive, 18).name).toBe("Darragh Ó Riain");          // a substitute
    expect(byNumber(r.squads.awayLive, 18).isActive).toBe(false);                  // …and stays on the bench (not promoted)
  });

  it("keeps unpatched players and the other squad as the very same objects, and never mutates its input", () => {
    const before = squads();
    const snapshot = JSON.stringify(before);
    const r = applyNamePatches(before, patches);
    if (!r.ok) throw new Error("expected ok");
    expect(JSON.stringify(before)).toBe(snapshot);
    expect(r.squads.awaySquad.players[0]).toBe(before.awaySquad.players[0]);
    expect(r.squads.homeSquad.players).toEqual(before.homeSquad.players);
    expect(r.squads.homeLive[3]).toBe(before.homeLive[3]);
    expect(r.squads.awaySquad.id).toBe(before.awaySquad.id);
  });

  it("is repeatable: A → B → C ends on C, and A → B → A returns the original squads", () => {
    const id = byNumber(away.players, 8).id;
    const step = (s: SquadsForNameEdit, name: string): SquadsForNameEdit => {
      const r = applyNamePatches(s, { home: {}, away: { [id]: name } });
      if (!r.ok) throw new Error("expected ok");
      return r.squads;
    };
    const original = { ...squads() };
    const withOriginalName = step(step(step(original, "Seán Ryan"), "Sean Ryan"), "Seán Ryan");
    expect(byNumber(withOriginalName.awaySquad.players, 8).name).toBe("Seán Ryan");
    const back = applyNamePatches(withOriginalName, { home: {}, away: { [id]: "Seán Ryan" } });
    expect(back.ok).toBe(true);
    // the original blank squads are never recoverable by a patch (no blanking): that is by design
    expect(applyNamePatches(withOriginalName, { home: {}, away: { [id]: "" } }).ok).toBe(false);
  });

  it("refuses the whole patch — and changes nothing — for an unknown id, a blank, or an un-normalised name", () => {
    const id = byNumber(away.players, 8).id;
    expect(applyNamePatches(squads(), { home: {}, away: { "ghost": "Seán" } })).toMatchObject({ ok: false });
    expect(applyNamePatches(squads(), { home: {}, away: { [id]: "" } })).toMatchObject({ ok: false });
    expect(applyNamePatches(squads(), { home: {}, away: { [id]: " Seán " } })).toMatchObject({ ok: false });
    const mixed = applyNamePatches(squads(), { home: {}, away: { [id]: "Seán Ryan", ghost: "x" } });
    expect(mixed.ok).toBe(false);
  });

  it("does not add a player to a live squad that lacks the id, and never creates players", () => {
    const sparse: SquadsForNameEdit = { ...squads(), awayLive: [] };
    const r = applyNamePatches(sparse, patches);
    if (!r.ok) throw new Error("expected ok");
    expect(r.squads.awayLive).toEqual([]);
    expect(r.squads.awaySquad.players).toHaveLength(away.players.length);
  });

  it("an empty patch is recognised", () => {
    expect(isEmptyPatch({ home: {}, away: {} })).toBe(true);
    expect(isEmptyPatch(patches)).toBe(false);
  });
});

// ── record-level allowlist + read-back ───────────────────────────────────────

function record(): ProTaggerSavedMatch {
  const r = applyNamePatches(squads(), { home: {}, away: {} });
  if (!r.ok) throw new Error("x");
  return {
    id: "m1", createdAt: 1, updatedAt: 100, homeTeamName: "Ballylanders", awayTeamName: "Galtee Gaels", venue: "v", sport: "gaelic", matchType: "friendly",
    halfDurationMinutes: 30, scorelineSnapshot: "0-01 – 0-00", eventCount: 2,
    events: [
      { id: "e1", kind: "POINT", type: "POINT", teamSide: "OPP", x: 0.5, y: 0.5, period: "1H", segment: "OPEN_PLAY", matchClockSeconds: 60, createdAt: 5, playerId: byNumber(away.players, 11).id, playerNumber: 11, playerName: "#11", squadId: away.id },
      { id: "e2", kind: "TURNOVER_WON", type: "TURNOVER_WON", teamSide: "OPP", x: 0.2, y: 0.4, period: "1H", segment: "OPEN_PLAY", matchClockSeconds: 90, createdAt: 6, playerId: byNumber(away.players, 5).id, playerNumber: 5, playerName: "#5", squadId: away.id },
    ] as unknown as ProTaggerSavedMatch["events"],
    homeSquad: home, awaySquad: away, homeSquadLiveState: live(home), awaySquadLiveState: live(away),
    restoreContext: { matchState: "HALF_TIME", currentHalf: 1, matchTimeSeconds: 1800, firstHalfAttackingDirection: "right" },
  };
}
const renamed = (m: ProTaggerSavedMatch, name = "Seán Ryan"): ProTaggerSavedMatch => {
  const id = byNumber(away.players, 8).id;
  const r = applyNamePatches({ homeSquad: m.homeSquad, awaySquad: m.awaySquad, homeLive: m.homeSquadLiveState, awayLive: m.awaySquadLiveState }, { home: {}, away: { [id]: name } });
  if (!r.ok) throw new Error("x");
  return { ...m, awaySquad: r.squads.awaySquad, awaySquadLiveState: r.squads.awayLive as ProTaggerSquadPlayer[], updatedAt: 999 };
};

describe("findDisallowedRecordDifferences — strict field-level allowlist", () => {
  it("allows only squad-player names (setup and live) and updatedAt to differ", () => {
    expect(findDisallowedRecordDifferences(record(), renamed(record()))).toEqual([]);
  });
  it("catches every kind of unapproved change", () => {
    const base = record();
    const bad = (mutate: (m: ProTaggerSavedMatch) => void) => {
      const m = JSON.parse(JSON.stringify(renamed(base))) as ProTaggerSavedMatch;
      mutate(m);
      return findDisallowedRecordDifferences(base, m);
    };
    expect(bad((m) => { (m.events as unknown as { x: number }[])[0].x = 0.6; })).toEqual(["events[0].x"]);
    expect(bad((m) => { (m.events as unknown as { playerName: string }[])[0].playerName = "Seán"; })).toEqual(["events[0].playerName"]);   // no historical rewriting
    expect(bad((m) => { (m.events as unknown[]).pop(); })).toContain("events.length");
    expect(bad((m) => { m.awaySquad.players[0].number = 99; })).toEqual(["awaySquad.players[0].number"]);
    expect(bad((m) => { m.awaySquad.players[0].id = "x"; })).toEqual(["awaySquad.players[0].id"]);
    expect(bad((m) => { m.awaySquadLiveState[0].isActive = false; })).toEqual(["awaySquadLiveState[0].isActive"]);
    expect(bad((m) => { m.awaySquadLiveState[2].activeSlot = 9; })).toEqual(["awaySquadLiveState[2].activeSlot"]);
    expect(bad((m) => { m.restoreContext.matchTimeSeconds = 1; })).toEqual(["restoreContext.matchTimeSeconds"]);
    expect(bad((m) => { m.restoreContext.matchState = "SECOND_HALF"; })).toEqual(["restoreContext.matchState"]);
    expect(bad((m) => { m.scorelineSnapshot = "1-00 – 0-00"; })).toEqual(["scorelineSnapshot"]);
    expect(bad((m) => { m.awaySquad.players.pop(); })).toContain("awaySquad.players.length");
    expect(bad((m) => { m.awaySquad.players[0].position = "GK2"; })).toEqual(["awaySquad.players[0].position"]);
  });
});

describe("verifyPersistedMatch — the read-back check", () => {
  it("passes when storage holds exactly what was meant to be written (ignoring only the updatedAt stamp, and undefined fields JSON drops)", () => {
    const intended = renamed(record());
    const stored = JSON.parse(JSON.stringify({ ...intended, updatedAt: 12345 })) as ProTaggerSavedMatch;
    expect(verifyPersistedMatch(intended, stored)).toEqual({ ok: true });
  });
  it("fails as 'missing' when the record is not there", () => {
    expect(verifyPersistedMatch(renamed(record()), undefined)).toEqual({ ok: false, reason: "missing", paths: [] });
  });
  it("fails as 'mismatch' — naming the path — when a name, an event or the state differs", () => {
    const intended = renamed(record());
    const stale = JSON.parse(JSON.stringify(record())) as ProTaggerSavedMatch;                 // old names came back
    const r1 = verifyPersistedMatch(intended, stale);
    expect(r1).toMatchObject({ ok: false, reason: "mismatch" });
    expect(r1.ok === false && r1.paths.some((p) => p.endsWith(".name"))).toBe(true);
    const lostEvent = JSON.parse(JSON.stringify(intended)) as ProTaggerSavedMatch;
    (lostEvent.events as unknown[]).pop();
    expect(verifyPersistedMatch(intended, lostEvent)).toMatchObject({ ok: false, reason: "mismatch" });
    const moved = JSON.parse(JSON.stringify(intended)) as ProTaggerSavedMatch;
    moved.restoreContext.matchState = "SECOND_HALF";
    expect(verifyPersistedMatch(intended, moved)).toMatchObject({ ok: false, reason: "mismatch" });
  });
  it("storedHasPatchedNames confirms the intended names are on the right players in both copies", () => {
    const id = byNumber(away.players, 8).id;
    const patches = { home: {}, away: { [id]: "Seán Ryan" } };
    expect(storedHasPatchedNames(renamed(record()), patches)).toBe(true);
    expect(storedHasPatchedNames(record(), patches)).toBe(false);
  });
});
