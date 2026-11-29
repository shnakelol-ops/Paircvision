/**
 * disciplineInterpretation.ts
 *
 * The one interpretation of recorded cards, shared by the Event Stats live screen (player status,
 * live counts, Quick Review) and the reports (PDFs). Pure functions over events; no UI, no
 * storage. Sport-neutral by default: every sport except Ladies Football counts the recorded
 * cards exactly as recorded.
 */
import type { LoggedMatchEvent } from "../../core/stats/saved-match";
import type { MatchEventPeriod } from "../../core/stats/stats-event-model";

// ── Ladies Football discipline (LGFA Official Guide 2026, Rule 327) ─────────
//
// One interpretation shared by the live player status, the Quick Review / live counts and the
// PDFs. A Ladies Football match is read under one of two models, decided once per match:
//
//   LGFA_2026       — a first Yellow Card is the sin bin (10 / 5 / 3 minutes of playing time by
//                     half length); a second Yellow is a dismissal; a Red Card after a second
//                     Yellow is that same dismissal (counted once); a direct Red is a dismissal.
//   LEGACY_SIN_BIN  — a match recorded with the former separate Sin Bin card. Its records are
//                     read as they always were: each SIN_BIN event is a sin bin, each RED_CARD a
//                     dismissal, a Yellow is a yellow only. Where a Yellow and a Sin Bin may
//                     describe one incident, this reading counts the recorded Sin Bin once and
//                     never adds the Yellow. Only its sin-bin timing gains the playing-time rules.
//
// The model is stored on the match (ProTaggerSavedMatch.disciplineModel) the first time this
// version writes the match — never on a read-only view — so editing or deleting a match's only
// SIN_BIN event later cannot switch it to the other reading. A match without a stored model is
// read with deriveDisciplineModel. No event is ever rewritten.

export type DisciplineModel = "LGFA_2026" | "LEGACY_SIN_BIN";

/** The reading for a Ladies Football match with no stored model: legacy if any SIN_BIN event was recorded. */
export function deriveDisciplineModel(events: readonly Pick<LoggedMatchEvent, "kind">[]): DisciplineModel {
  return events.some((e) => e.kind === "SIN_BIN") ? "LEGACY_SIN_BIN" : "LGFA_2026";
}

/** The match's discipline model: the stored one, else derived. Ladies Football only (others: undefined). */
export function resolveDisciplineModel(
  sport: string,
  stored: DisciplineModel | undefined,
  events: readonly Pick<LoggedMatchEvent, "kind">[],
): DisciplineModel | undefined {
  if (sport !== "ladies_football") return undefined;
  return stored ?? deriveDisciplineModel(events);
}

/** Rule 327 sin-bin length in playing-time seconds: 10 min in games of one hour (halves of 30 min
 *  or more), 5 min where a half is under 30 min, 3 min where a half is 15 min or less. */
export function ladiesSinBinSeconds(halfDurationMinutes: number): number {
  if (halfDurationMinutes <= 15) return 180;
  if (halfDurationMinutes < 30) return 300;
  return 600;
}

type DisciplineEvent = {
  kind: LoggedMatchEvent["kind"];
  teamSide: LoggedMatchEvent["teamSide"];
  period: MatchEventPeriod;
  matchClockSeconds?: number | null;
  playerId?: string | null;
  playerNumber?: number | null;
};

export type DisciplineIncident = {
  kind: "SIN_BIN" | "DISMISSAL";
  teamSide: "FOR" | "OPP";
  player: string | null;
  period: MatchEventPeriod;
  clock: number;
};

const playerKeyOf = (e: DisciplineEvent): string | null =>
  e.playerId ? e.playerId : e.playerNumber != null ? `${e.teamSide}#${e.playerNumber}` : null;

/**
 * Ladies Football sanction incidents from the recorded cards, in recorded order.
 * LGFA_2026: first Yellow → sin bin; second Yellow → dismissal; a Red after the player's second
 * Yellow → that same dismissal; a direct Red → dismissal; a SIN_BIN event (no longer offered;
 * imported data) right after the same player's first Yellow in the same half → that same sin
 * bin, otherwise its own. A card with no player cannot be linked to another card and is read on
 * its own. LEGACY_SIN_BIN: each SIN_BIN is a sin bin, each RED_CARD a dismissal, Yellows are
 * yellows only.
 */
export function ladiesDisciplineIncidents(events: readonly DisciplineEvent[], model: DisciplineModel): DisciplineIncident[] {
  const out: DisciplineIncident[] = [];
  const yellows = new Map<string, number>();
  const dismissed = new Set<string>();
  const lastCard = new Map<string, { kind: string; period: MatchEventPeriod; incident: DisciplineIncident | null }>();
  for (const e of events) {
    if (e.kind !== "YELLOW_CARD" && e.kind !== "SIN_BIN" && e.kind !== "RED_CARD") continue;
    const key = playerKeyOf(e);
    const at = { teamSide: e.teamSide as "FOR" | "OPP", player: key, period: e.period, clock: e.matchClockSeconds ?? 0 };
    let incident: DisciplineIncident | null = null;
    if (model === "LEGACY_SIN_BIN") {
      if (e.kind === "SIN_BIN") incident = { kind: "SIN_BIN", ...at };
      if (e.kind === "RED_CARD") incident = { kind: "DISMISSAL", ...at };
    } else if (e.kind === "YELLOW_CARD") {
      const n = key ? (yellows.get(key) ?? 0) + 1 : 1;
      if (key) yellows.set(key, n);
      if (n === 1) incident = { kind: "SIN_BIN", ...at };
      else if (n === 2 && !(key && dismissed.has(key))) {
        incident = { kind: "DISMISSAL", ...at };
        if (key) dismissed.add(key);
      }
    } else if (e.kind === "RED_CARD") {
      if (!(key && dismissed.has(key))) incident = { kind: "DISMISSAL", ...at };
      if (key) dismissed.add(key);
    } else {
      const prev = key ? lastCard.get(key) : undefined;
      const sameIncident = prev?.kind === "YELLOW_CARD" && prev.period === e.period && prev.incident?.kind === "SIN_BIN";
      if (!sameIncident) incident = { kind: "SIN_BIN", ...at };
    }
    if (incident) out.push(incident);
    if (key) lastCard.set(key, { kind: e.kind, period: e.period, incident });
  }
  return out;
}

export type DisciplineSummary = { yellowCards: number; sinBins: number; redCards: number };

/**
 * One team's discipline counts — the single source for the live counts, Quick Review and the
 * PDFs. `events` are the whole match's events (so a second Yellow is recognised as one);
 * `period` restricts the count to one half. Ladies Football reads incidents
 * (ladiesDisciplineIncidents): sinBins = sin bins, redCards = dismissals. Every other sport, and
 * a call without a sport, counts the recorded cards exactly as before.
 */
export function summariseDiscipline(
  events: readonly DisciplineEvent[],
  teamSide: "FOR" | "OPP",
  opts: { sport?: string; model?: DisciplineModel; period?: MatchEventPeriod } = {},
): DisciplineSummary {
  const inScope = (e: { period: MatchEventPeriod }) => !opts.period || e.period === opts.period;
  const own = events.filter((e) => e.teamSide === teamSide && inScope(e));
  const yellowCards = own.filter((e) => e.kind === "YELLOW_CARD").length;
  if (opts.sport !== "ladies_football") {
    return {
      yellowCards,
      sinBins: own.filter((e) => e.kind === "SIN_BIN").length,
      redCards: own.filter((e) => e.kind === "RED_CARD").length,
    };
  }
  const model = opts.model ?? deriveDisciplineModel(events);
  const incidents = ladiesDisciplineIncidents(events, model).filter((i) => i.teamSide === teamSide && inScope(i));
  return {
    yellowCards,
    sinBins: incidents.filter((i) => i.kind === "SIN_BIN").length,
    redCards: incidents.filter((i) => i.kind === "DISMISSAL").length,
  };
}

/** The first half's end in playing-clock seconds, and whether it is an estimate. Priority:
 *  1. the recorded end; 2. otherwise an explicitly estimated end: the configured half length,
 *  raised to the last first-half event's clock when that is later (a recorded event proves the
 *  half lasted at least that long — stoppage time). */
export function resolveFirstHalfEnd(
  events: readonly Pick<LoggedMatchEvent, "period" | "matchClockSeconds">[],
  halfDurationMinutes: number,
  recorded?: number | null,
): { seconds: number; estimated: boolean } {
  if (recorded != null && Number.isFinite(recorded) && recorded >= 0) return { seconds: recorded, estimated: false };
  const lastFirstHalf = events.filter((e) => e.period === "1H").reduce((m, e) => Math.max(m, e.matchClockSeconds ?? 0), 0);
  return { seconds: Math.max(halfDurationMinutes * 60, lastFirstHalf), estimated: true };
}
