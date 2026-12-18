import { describe, expect, it } from "vitest";
import { lookupRosterName, resolveEventPlayerLabel } from "./pro-tagger-event-player-label";
import { buildDefaultSquad } from "./pro-tagger-session";

const home = buildDefaultSquad("HOME");
const away = buildDefaultSquad("AWAY");
const named = (squad: typeof away, n: number, name: string) => ({ ...squad, players: squad.players.map((p) => (p.number === n ? { ...p, name } : p)) });
const match = (awaySquad = away) => ({ homeSquad: home, awaySquad });
const idOf = (squad: typeof away, n: number) => squad.players.find((p) => p.number === n)!.id;

describe("resolveEventPlayerLabel — Event Map marker sheet (display only, roster-first)", () => {
  it("shows the roster's CURRENT name, not the stale copy stored on the event", () => {
    const m = match(named(away, 11, "Seán Ryan"));
    expect(resolveEventPlayerLabel(m, { playerId: idOf(away, 11), playerNumber: 11, playerName: "#11", squadId: away.id })).toBe("#11 Seán Ryan");
    expect(resolveEventPlayerLabel(m, { playerId: idOf(away, 11), playerNumber: 11, playerName: "Sean Ryn", squadId: away.id })).toBe("#11 Seán Ryan");
  });

  it("an unnamed player's '#N' placeholder reads as the jersey number — not '#8 #8'", () => {
    expect(resolveEventPlayerLabel(match(), { playerId: idOf(away, 8), playerNumber: 8, playerName: "#8", squadId: away.id })).toBe("#8");
  });

  it("legacy events keep the name copy they carry when the roster cannot say", () => {
    expect(resolveEventPlayerLabel(match(), { playerId: "gone", playerNumber: 4, playerName: "Mick Walsh" })).toBe("#4 Mick Walsh");
    expect(resolveEventPlayerLabel(match(), { playerNumber: undefined, playerName: "Mick Walsh" })).toBe("Mick Walsh");
    expect(resolveEventPlayerLabel(match(), { playerNumber: undefined, playerName: "#7" })).toBe("#7");
  });

  it("an event with no player at all, or a number but no name and nothing the roster can say, stays 'No player'", () => {
    expect(resolveEventPlayerLabel(match(), {})).toBe("No player");
    expect(resolveEventPlayerLabel(match(), { playerNumber: 9 })).toBe("No player");
    expect(resolveEventPlayerLabel(match(named(away, 9, "Mary Ní Bhriain")), { playerNumber: 9 })).toBe("No player");   // no squadId → never guessed from teamSide
  });

  it("a number-only event resolves through the squad it names (squadId) and nothing else", () => {
    const m = match(named(away, 9, "Mary Ní Bhriain"));
    expect(resolveEventPlayerLabel(m, { playerNumber: 9, squadId: away.id })).toBe("#9 Mary Ní Bhriain");
    expect(resolveEventPlayerLabel(m, { playerNumber: 9, squadId: home.id })).toBe("No player");        // home #9 is unnamed
    const twoNines = { ...away, players: [...away.players, { id: "dup", number: 9, name: "Other" }] };
    expect(lookupRosterName(match(twoNines), { playerNumber: 9, squadId: away.id })).toBeUndefined();     // ambiguous: not guessed
  });

  it("the same jersey number on the opposing team resolves to the right team's player, by id", () => {
    const m = { homeSquad: named(home, 8, "Home Eight"), awaySquad: named(away, 8, "Away Eight") };
    expect(resolveEventPlayerLabel(m, { playerId: idOf(home, 8), playerNumber: 8, playerName: "#8", squadId: home.id })).toBe("#8 Home Eight");
    expect(resolveEventPlayerLabel(m, { playerId: idOf(away, 8), playerNumber: 8, playerName: "#8", squadId: away.id })).toBe("#8 Away Eight");
  });

  it("shows the number alone for the demo names the reports also treat as unnamed", () => {
    expect(resolveEventPlayerLabel(match(named(away, 3, "Dave")), { playerId: idOf(away, 3), playerNumber: 3, playerName: "#3" })).toBe("#3");
  });
});
