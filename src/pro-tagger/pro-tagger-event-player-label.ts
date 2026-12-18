/**
 * pro-tagger-event-player-label.ts
 *
 * Edit Players V1 — the Event Map's player label, display only.
 *
 * Every event carries its own copy of the player's name (`event.playerName`),
 * written when it was tagged and never rewritten — so after Edit Players it
 * can be a "#8" placeholder or an old spelling. Every report already reads
 * the squad roster first; this makes the Event Map marker sheet follow the
 * same convention (stats/player-display.ts — `resolvePlayerDisplayName`):
 *
 *   1. The squad roster's current name for the player (by stable `playerId`;
 *      for an event with no `playerId`, by jersey number inside the squad the
 *      event itself names with `squadId` — never guessed from `teamSide`).
 *   2. Otherwise the name copy stored on the event (legacy / number-only events).
 *   3. A "#N" placeholder (or the demo names) reads as the jersey number.
 *   4. No name at all: "No player" — unchanged.
 *
 * Nothing here reads or changes statistics, coordinates or events.
 */
import type { LoggedMatchEvent } from "../core/stats/saved-match";
import type { ProTaggerSquadPlayer } from "./pro-tagger-session";
import type { ProTaggerSavedMatch } from "./pro-tagger-storage";
import { resolvePlayerDisplayName } from "../stats/player-display";

type MatchSquads = Pick<ProTaggerSavedMatch, "homeSquad" | "awaySquad">;
type EventIdentity = Pick<LoggedMatchEvent, "playerId" | "playerName" | "playerNumber" | "squadId">;

const usableName = (p: ProTaggerSquadPlayer | undefined): string | undefined => {
  const n = typeof p?.name === "string" ? p.name.trim() : "";
  return n === "" ? undefined : n;
};

/** The squad roster's name for the event's player, or undefined when the roster cannot say. */
export function lookupRosterName(match: MatchSquads, event: EventIdentity): string | undefined {
  const squads = [match.homeSquad, match.awaySquad];
  if (event.playerId != null) {
    for (const squad of squads) {
      const hit = squad?.players?.find((p) => p.id === event.playerId);
      if (hit) return usableName(hit);
    }
    return undefined;
  }
  if (event.squadId != null && typeof event.playerNumber === "number") {
    const squad = squads.find((s) => s?.id === event.squadId);
    const sameNumber = squad?.players?.filter((p) => p.number === event.playerNumber) ?? [];
    return sameNumber.length === 1 ? usableName(sameNumber[0]) : undefined;   // two players on one number: never guess
  }
  return undefined;
}

/** The Event Map marker sheet's player line: "#8 Seán Ryan", "#8", "Seán Ryan" (no number recorded) or "No player". */
export function resolveEventPlayerLabel(match: MatchSquads, event: EventIdentity): string {
  const raw = (lookupRosterName(match, event) ?? event.playerName ?? "").trim();
  if (raw === "") return "No player";
  const number = typeof event.playerNumber === "number" && event.playerNumber ? event.playerNumber : undefined;
  const display = resolvePlayerDisplayName(raw, number);
  if (display === "—") return raw;                       // a placeholder with no number recorded: shown as stored
  if (number === undefined) return display;
  return display === `#${number}` ? display : `#${number} ${display}`;
}
