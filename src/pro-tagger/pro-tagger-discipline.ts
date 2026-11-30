/**
 * pro-tagger-discipline.ts
 *
 * Sport mode decides which sanctions exist. Event history decides each
 * player's current state. PáircVision records the sanction the analyst
 * selected — it does not adjudicate whether the referee was correct to
 * issue it (foul location, goal-scoring opportunity, dissent, age grade,
 * competition rule, etc. are all deliberately out of scope).
 */
import type { LoggedMatchEvent } from "../core/stats/saved-match";
import type { MatchEventPeriod } from "../core/stats/stats-event-model";
import type { ProTaggerSport } from "./pro-tagger-session";
import {
  deriveDisciplineModel,
  ladiesDisciplineIncidents,
  ladiesSinBinSeconds,
  resolveFirstHalfEnd,
  type DisciplineModel,
} from "../stats/discipline/disciplineInterpretation";

/**
 * The Discipline sanction kinds this file cares about. Values match the
 * corresponding MATCH_EVENT_KINDS entries exactly (see stats-event-model.ts)
 * so callers can compare event.kind against them directly.
 */
export type ProTaggerDisciplineCardKind = "YELLOW_CARD" | "SIN_BIN" | "RED_CARD";

/**
 * Sin Bin duration in match-clock seconds (10 minutes) — the current GAA
 * Black Card / Sin Bin sanction length. Only meaningful for sports whose
 * getDisciplineOptions() includes "SIN_BIN".
 */
export const SIN_BIN_DURATION_SECONDS = 600;

/**
 * Which Discipline sanctions exist for a given sport. The UI must render
 * only what this returns — a sanction not listed here simply doesn't exist
 * in the Discipline menu, disabled or otherwise.
 *
 * Camogie does not automatically inherit Sin Bin merely because Football
 * has one. Hurling currently ships Yellow/Red only — no confirmed product
 * ruleset for Sin Bin/Black Card in Hurling exists yet; flip this one entry
 * on when that's established, no other change needed.
 */
export function getDisciplineOptions(sport: ProTaggerSport): readonly ProTaggerDisciplineCardKind[] {
  if (sport === "gaelic") {
    return ["YELLOW_CARD", "SIN_BIN", "RED_CARD"];
  }
  // Ladies Football (LGFA Official Guide 2026 Rule 327): a first Yellow Card IS the sin bin and a
  // second Yellow is a dismissal, so there is no separate Sin Bin card to record (finding LF-2).
  return ["YELLOW_CARD", "RED_CARD"];
}

/** Sports whose rules have a temporary dismissal (sin bin) — recorded as a card (Gaelic Football)
 *  or derived from the first Yellow Card (Ladies Football). */
export function sportHasSinBin(sport: ProTaggerSport): boolean {
  return sport === "gaelic" || sport === "ladies_football";
}

/**
 * Whether a Sin Bins count row belongs on a screen for this sport: always where the sport has the
 * sanction; otherwise only if sin bins were somehow recorded (e.g. imported data), so recorded
 * discipline data is never hidden.
 */
export function showSinBinRow(sport: ProTaggerSport, forCount: number, oppCount: number): boolean {
  return sportHasSinBin(sport) || forCount > 0 || oppCount > 0;
}

// The shared interpretation lives in the stats layer (src/stats/discipline), used by the PDFs as well.
export {
  deriveDisciplineModel,
  ladiesDisciplineIncidents,
  ladiesSinBinSeconds,
  resolveDisciplineModel,
  resolveFirstHalfEnd,
  summariseDiscipline,
  type DisciplineIncident,
  type DisciplineModel,
  type DisciplineSummary,
} from "../stats/discipline/disciplineInterpretation";

/**
 * Ladies Football live-status context (LGFA Rule 327), passed only for Ladies Football — every
 * other sport keeps buildDisciplineStatusMap's existing behaviour.
 *
 * `firstHalfEndSeconds` is the first half's recorded end (the playing clock when Half Time was
 * pressed). For a match saved before this was recorded, resolveFirstHalfEnd estimates it. The
 * estimate only places a sin bin that spans half-time; the status is never shown with a time.
 */
export type LadiesStatusContext = {
  halfDurationMinutes: number;
  firstHalfEndSeconds?: number | null;
  model?: DisciplineModel;
};

export type DisciplinePlayerStatus = "RED" | "SIN_BIN";

/**
 * Derives each player's current Discipline status purely from logged
 * events — no independent mutable state, so Undo, active-match reload, and
 * restored match state all just work by re-deriving from the same array.
 *
 * Keyed by playerId (globally unique across both squads), so Home #12 and
 * Away #12 never collide even though buildDisciplineStatusMap scans both
 * teams' events in one pass.
 *
 * Red always takes precedence over an active Sin Bin — "Yellow → Red" and
 * "Sin Bin → Red" both resolve to RED, with no Sin Bin status surviving
 * alongside it.
 *
 * Sin Bin expiry is only ever computed by real elapsed time within the SAME
 * period the sanction was issued in (matchClockSeconds resets to 0 at
 * second-half start, so it is not safely comparable across periods, and
 * halfDurationMinutes is scheduled length, not actual elapsed-with-stoppage
 * time, so it is not a safe bridge either).
 *
 * Once the match moves to a different period than the sanction's, this
 * function keeps that player marked SIN_BIN indefinitely rather than
 * attempt to auto-clear it — deliberately erring toward over-showing a
 * sanction rather than silently and possibly wrongly clearing a real one
 * the moment the period changes. This mirrors the real rule (a served
 * sanction doesn't reset just because the teams change ends) but is a
 * documented approximation: a sin bin that had already unambiguously
 * expired earlier within its own period, before the period ended, will
 * still show as active after the period changes, because this function has
 * no reliable way to know exactly when that period ended. Cleared only by
 * a Red Card for that player or by Undo removing the event — never by time
 * alone once the period boundary has been crossed.
 *
 * Ladies Football (pass `ladies`): the LGFA Rule 327 reading instead — see
 * buildLadiesDisciplineStatusMap. Every other sport keeps the behaviour above.
 */
export function buildDisciplineStatusMap(
  events: readonly LoggedMatchEvent[],
  currentPeriod: MatchEventPeriod,
  currentClockSeconds: number,
  ladies?: LadiesStatusContext,
): Map<string, DisciplinePlayerStatus> {
  if (ladies) return buildLadiesDisciplineStatusMap(events, currentPeriod, currentClockSeconds, ladies);
  const status = new Map<string, DisciplinePlayerStatus>();

  for (const event of events) {
    if (!event.playerId) continue;
    if (event.kind === "RED_CARD") {
      status.set(event.playerId, "RED");
      continue;
    }
    if (event.kind === "SIN_BIN") {
      if (status.get(event.playerId) === "RED") continue; // Red already wins for this player
      const withinIssuingPeriod = event.period === currentPeriod;
      const elapsed = currentClockSeconds - (event.matchClockSeconds ?? 0);
      const active = withinIssuingPeriod && elapsed >= 0 && elapsed < SIN_BIN_DURATION_SECONDS;
      // Once the match has moved past the sanction's own period, treat it
      // as still active indefinitely (safe fallback — never auto-expire
      // across an ambiguous period boundary).
      const stillActive = active || !withinIssuingPeriod;
      if (stillActive) status.set(event.playerId, "SIN_BIN");
      else status.delete(event.playerId);
    }
  }

  return status;
}

/**
 * Ladies Football live status (LGFA Rule 327): RED once a player is dismissed (second Yellow, or a
 * Red); SIN_BIN while a sin bin's playing time is still running. A sin bin lasts
 * ladiesSinBinSeconds(halfDurationMinutes) of playing time; what was not served before the first
 * half ended is served from the start of the second half (the clock restarts at 0 then).
 */
function buildLadiesDisciplineStatusMap(
  events: readonly LoggedMatchEvent[],
  currentPeriod: MatchEventPeriod,
  currentClockSeconds: number,
  ctx: LadiesStatusContext,
): Map<string, DisciplinePlayerStatus> {
  const model = ctx.model ?? deriveDisciplineModel(events);
  const duration = ladiesSinBinSeconds(ctx.halfDurationMinutes);
  const halfEnd = resolveFirstHalfEnd(events, ctx.halfDurationMinutes, ctx.firstHalfEndSeconds).seconds;
  const status = new Map<string, DisciplinePlayerStatus>();
  const sinBinFrom = new Map<string, { period: MatchEventPeriod; clock: number }>();
  for (const i of ladiesDisciplineIncidents(events, model)) {
    if (!i.player) continue;
    if (i.kind === "DISMISSAL") { status.set(i.player, "RED"); sinBinFrom.delete(i.player); continue; }
    if (status.get(i.player) === "RED") continue;
    sinBinFrom.set(i.player, { period: i.period, clock: i.clock });
  }
  // A Red that follows a second Yellow is the same dismissal (no new incident) — the player is
  // already RED. Any Red Card dismisses its player.
  for (const e of events) {
    if (e.kind === "RED_CARD" && e.playerId) { status.set(e.playerId, "RED"); sinBinFrom.delete(e.playerId); }
  }
  for (const [player, from] of sinBinFrom) {
    let active = false;
    if (from.period === currentPeriod) {
      const elapsed = currentClockSeconds - from.clock;
      active = elapsed >= 0 && elapsed < duration;
    } else if (from.period === "1H" && currentPeriod === "2H") {
      const remaining = duration - Math.max(0, halfEnd - from.clock);
      active = remaining > 0 && currentClockSeconds < remaining;
    }
    if (active) status.set(player, "SIN_BIN");
  }
  return status;
}

/**
 * Ladies Football: the players a Discipline → Red tap may still record although they are RED — those
 * dismissed by a second Yellow whose Red card has not been recorded yet. The referee shows the Red
 * for a second Yellow; recording it is the same dismissal (counted once, LGFA Rule 327). Every other
 * tap, sport and player keeps RED unselectable. The live screen leaves these players out of the
 * status map it gives the picker for that one tap (so no RED label shows on it).
 */
export function redCardRecordablePlayers(
  events: readonly LoggedMatchEvent[],
  status: ReadonlyMap<string, DisciplinePlayerStatus>,
  tap: { sport: ProTaggerSport; familyId: string; tileLabel: string } | null,
): ReadonlySet<string> {
  const out = new Set<string>();
  if (!tap || tap.sport !== "ladies_football" || tap.familyId !== "DISCIPLINE" || tap.tileLabel !== "Red") return out;
  for (const [player, s] of status) {
    if (s !== "RED") continue;
    const own = events.filter((e) => e.playerId === player);
    const yellows = own.filter((e) => e.kind === "YELLOW_CARD").length;
    if (yellows >= 2 && !own.some((e) => e.kind === "RED_CARD")) out.add(player);
  }
  return out;
}
