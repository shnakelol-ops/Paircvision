import type { MatchTargets } from "../stats/matchTargets";
import type { JerseyKit } from "./jersey-kit";
import type { DisciplineModel } from "../stats/discipline/disciplineInterpretation";

export type ProTaggerSport = "gaelic" | "ladies_football" | "hurling" | "camogie";

export type ProTaggerMatchType = "league" | "championship" | "friendly" | "training";

export type ProTaggerAttackDirection = "left" | "right";

export type ProTaggerSquadPlayer = {
  id: string;
  number: number;
  name: string;
  position?: string;  // "GK", "RB", "SUB" etc — optional for backward compat
  isActive?: boolean; // undefined/true = on pitch; false = subbed off
  activeSlot?: number; // 1–15 formation slot while active
};

export type ProTaggerSquad = {
  id: string;
  teamSide: "HOME" | "AWAY";
  players: ProTaggerSquadPlayer[];
  // Future team identity — hooks present, not populated in Phase 1:
  teamName?: string;
  primaryColour?: string;
  secondaryColour?: string;
  /**
   * The Saved Team (pro-tagger-team-storage.ts SavedTeam.id) this squad was
   * loaded from or saved as — the only link used to find the club crest.
   * Absent on squads that were never linked and on every match recorded
   * before Club Crest V1; those always show the monogram. Never derived from
   * the team name. Separate from `id`, which events reference as squadId.
   */
  savedTeamId?: string;
  /**
   * Jersey Designer V2 — where the two colours go on the jersey
   * (jersey-kit.ts). Presentation only; absent on every squad from before
   * it existed, and every read falls back to DEFAULT_JERSEY_KIT.
   */
  kit?: JerseyKit;
};

export interface ProTaggerSession {
  id: string;
  sport: ProTaggerSport;
  homeTeamName: string;
  awayTeamName: string;
  venue: string;
  matchType: ProTaggerMatchType;
  attackDirection: ProTaggerAttackDirection;
  halfDurationMinutes: number;
  createdAt: number;
  homeSquad: ProTaggerSquad;
  awaySquad: ProTaggerSquad;
  targets?: MatchTargets;
  /** Ladies Football: the match's discipline model (resolved when a saved match is reopened). */
  disciplineModel?: DisciplineModel;
  /**
   * The touchline-axis coordinate-repair marker of a reopened saved match
   * (see pro-tagger-coordinate-repair.ts). Carried unchanged so every save
   * writes it back; without it the next autosave dropped the marker and the
   * one-time repair could be applied again. Absent on never-repaired matches.
   */
  coordinateRepair?: { version: number; appliedAt: number };
  /** See ProTaggerSavedMatch.captureGeometry. Set on new matches, carried on resume. */
  captureGeometry?: number;
}

export function newSessionId(): string {
  const c = globalThis.crypto;
  if (c && typeof c.randomUUID === "function") return c.randomUUID();
  return `pro-session-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
}

function newId(): string {
  const c = globalThis.crypto;
  if (c && typeof c.randomUUID === "function") return c.randomUUID();
  return `${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
}

// GAA football/hurling positional defaults — 15 starters + 5 subs = 20 players.
const GAA_POSITIONS: readonly string[] = [
  "GK",
  "RB", "FB", "LB",
  "RHB", "CHB", "LHB",
  "MF", "MF",
  "RHF", "CHF", "LHF",
  "RF", "FF", "LF",
  "SUB", "SUB", "SUB", "SUB", "SUB",
];

export function buildDefaultSquad(side: "HOME" | "AWAY"): ProTaggerSquad {
  const players: ProTaggerSquadPlayer[] = GAA_POSITIONS.map((pos, i) => ({
    id:       newId(),
    number:   i + 1,
    name:     "",
    position: pos,
  }));
  return { id: newId(), teamSide: side, players };
}
