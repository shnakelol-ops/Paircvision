// Encoders: one physical match, stored the way each Event Stats period stored it.
import { adaptProTaggerAction } from "../../src/pro-tagger/pro-tagger-adapter";
import { getFamiliesForSport, getFamilyTiles, getTileLabel, getCaptureTagLabel, resolveTileRestartOwner } from "../../src/pro-tagger/pro-tagger-families";
import type { LoggedMatchEvent } from "../../src/core/stats/saved-match";
import type { MatchMapSource } from "../../src/pro-tagger/dashboard/matchMapPerspective";
import { validateFixture, type Fixture } from "./generator";

/**
 * current            f0a868ff (2026-08-24) onwards: production adapter, unmodified.
 * legacy-v2          4aca9564 (2026-06-11) to f0a868ff: a turnover is always
 *                    TURNOVER_WON with teamSide = winner; a restart is always
 *                    KICKOUT_WON with teamSide = winner, plus restartOwner.
 * legacy-v2-noowner  8b4a865d (2026-05-31) to 4aca9564: the same, no restartOwner.
 * e1-may2026         dfb70270 (2026-05-29) to d4784a10 (2026-05-31): the minus row stored
 *                    TURNOVER_LOST / KICKOUT_CONCEDED with teamSide OPP and meant "OPP won".
 *                    Today's reports read the same rows the other way round. Used by one
 *                    regression scenario only, pending the founder's decision.
 * hypothetical       Stage 1's alternate shape (every turnover flipped onto OPP).
 *                    Event Stats never wrote it with this meaning; robustness only.
 */
export const representations = ["current", "legacy-v2", "legacy-v2-noowner", "hypothetical", "e1-may2026"] as const;
export type Representation = typeof representations[number];
export const isLegacyEra = (r: Representation) => r === "legacy-v2" || r === "legacy-v2-noowner";

/** What that period's capture screen could record: no 45, Sideline, Discipline or Interception. */
export function eraFixture(f: Fixture, representation: Representation): Fixture {
  if (!isLegacyEra(representation)) return f;
  return {
    ...f,
    steps: f.steps
      .filter(({ ev }) => ev.family !== "FORTY_FIVE" && ev.family !== "SIDELINE" && ev.family !== "DISCIPLINE")
      .map(({ ev }) => ({
        op: "tag" as const,
        ev: ev.family === "TURNOVER" ? { ...ev, tile: ev.tile === "Interception" ? "Tackle" : ev.tile, player: null } : ev,
      })),
  };
}

export function capture(f: Fixture, representation: Representation = "current"): LoggedMatchEvent[] {
  validateFixture(f);
  return eraFixture(f, representation).steps.map(({ ev: e }) => {
    const fam = getFamiliesForSport("gaelic").find(x => x.id === e.family);
    const tile = fam && getFamilyTiles(fam, "gaelic").find(x => getTileLabel(x, "gaelic") === e.tile);
    if (!fam || !tile) throw Error(`Unavailable capture tile ${e.family}/${e.tile}`);
    const captured = adaptProTaggerAction({
      familyId: fam.id, tileLabel: getCaptureTagLabel(getTileLabel(tile, "gaelic"), "gaelic"),
      teamSide: e.row, restartOwner: resolveTileRestartOwner(fam, e.row, e.owner ?? e.row), half: e.half,
      matchClockSeconds: e.clock, nx: e.nx, ny: e.ny,
      ...(e.player ? {
        playerId: `${e.player.team}-${e.player.number}`, playerNumber: e.player.number,
        playerName: f.squads[e.player.team][e.player.number - 1].name, squadId: `squad-${e.player.team}`,
      } : {}),
    });
    const event: LoggedMatchEvent = { ...captured, id: e.id, createdAt: 1700000000000 + e.half * 1800000 + e.clock * 1000 };
    const set = (kind: LoggedMatchEvent["kind"], teamSide: "FOR" | "OPP") =>
      ({ ...event, kind, type: kind, teamSide, team: teamSide === "FOR" ? "HOME" : "AWAY" }) as LoggedMatchEvent;
    if (isLegacyEra(representation) && e.family === "TURNOVER") return set("TURNOVER_WON", e.row);
    if (isLegacyEra(representation) && e.family === "RESTART") {
      const { restartOwner, ...rest } = set("KICKOUT_WON", e.row);
      return (representation === "legacy-v2" ? { ...rest, restartOwner: e.owner } : rest) as LoggedMatchEvent;
    }
    if (representation === "e1-may2026" && (e.family === "TURNOVER" || e.family === "RESTART")) {
      const { restartOwner: _unused, ...rest } = set(
        e.family === "TURNOVER" ? (e.row === "FOR" ? "TURNOVER_WON" : "TURNOVER_LOST") : (e.row === "FOR" ? "KICKOUT_WON" : "KICKOUT_CONCEDED"), e.row);
      return rest as LoggedMatchEvent;
    }
    if (representation === "hypothetical" && e.family === "TURNOVER")
      return set(event.kind === "TURNOVER_WON" ? "TURNOVER_LOST" : "TURNOVER_WON", "OPP");
    return event;
  });
}

export function savedMatch(f: Fixture, events: readonly LoggedMatchEvent[]) {
  const squad = (side: "FOR" | "OPP") => ({
    id: `squad-${side}`, teamSide: side === "FOR" ? "HOME" : "AWAY",
    players: f.squads[side].map(p => ({ id: `${side}-${p.number}`, number: p.number, name: p.name })),
  });
  return {
    id: "pro-tagger-synthetic", createdAt: 1700000000000, label: f.title, homeTeamName: f.homeTeam, awayTeamName: f.awayTeam,
    venue: "", sport: "gaelic", events: [...events], eventCount: events.length, homeSquad: squad("FOR"), awaySquad: squad("OPP"),
    restoreContext: { matchState: "FULL_TIME", currentHalf: 2, matchTimeSeconds: 1800, firstHalfAttackingDirection: f.attackDirection },
  };
}

export function source(f: Fixture, events: readonly LoggedMatchEvent[]): MatchMapSource {
  return {
    events, matchState: "FULL_TIME", sport: "gaelic", homeTeamName: f.homeTeam, awayTeamName: f.awayTeam,
    homeColours: {}, awayColours: {}, homeFirstHalfAttackingDirection: f.attackDirection,
  };
}
