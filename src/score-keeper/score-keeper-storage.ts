/**
 * score-keeper-storage.ts
 *
 * Score Keeper's own saved-match store. Deliberately separate from Event
 * Stats (pitchflow_pro_tagger_matches_v1) and Match Stats
 * (pitchflow_matches_v1): a Score Keeper match records only scores and
 * shots, so it must never appear where a fully captured match is expected.
 *
 * Same write rules as the Event Stats store (pro-tagger-storage.ts), using its
 * readStoredArray / safeWriteResult primitives:
 *  - every write succeeds or leaves storage exactly as it was;
 *  - an unreadable store is never overwritten;
 *  - records that fail validation are kept in place, never dropped;
 *  - no saved match is ever removed by a save; no rolling cap.
 *
 * A stored event holds only what the user tapped: team, outcome, half and
 * match clock. No pitch location, player or scoring method is recorded.
 */

import type { LiveMatchState } from "../pro-tagger/pro-tagger-live-persistence";
import type { ProTaggerMatchType, ProTaggerSport } from "../pro-tagger/pro-tagger-session";
import {
  readStoredArray,
  safeWriteResult,
  type ProTaggerDeleteResult,
  type ProTaggerSaveResult,
} from "../pro-tagger/pro-tagger-storage";

export const SCORE_KEEPER_MATCHES_STORAGE_KEY = "paircvision_score_keeper_matches_v1";

/** The five Score Keeper buttons, stored as the existing canonical event kinds. "SHOT" = Shot Missed. */
export type ScoreKeeperKind = "GOAL" | "POINT" | "TWO_POINTER" | "SHOT" | "WIDE";
export const SCORE_KEEPER_KINDS: readonly ScoreKeeperKind[] = ["GOAL", "POINT", "TWO_POINTER", "SHOT", "WIDE"];

export type ScoreKeeperEvent = {
  id: string;
  kind: ScoreKeeperKind;
  /** FOR = Home, OPP = Away — the same convention as Event Stats. */
  teamSide: "FOR" | "OPP";
  half: 1 | 2;
  /** Match clock (seconds into the half) when the button was tapped. */
  matchClockSeconds: number;
  createdAt: number;
};

export type ScoreKeeperTeam = {
  name: string;
  primaryColour?: string;
  secondaryColour?: string;
  /** Saved Team id, used only to look up the club crest. */
  savedTeamId?: string;
};

/**
 * The user's answer to "Were all shots recorded?". Absent = not answered yet,
 * which is treated exactly like "No": score-only graphic.
 */
export type ShootingCompleteness = { HT?: boolean; FT?: boolean };

export type ScoreKeeperMatch = {
  format: "score-keeper";
  id: string;
  createdAt: number;
  updatedAt?: number;
  sport: ProTaggerSport;
  venue: string;
  matchType: ProTaggerMatchType;
  halfDurationMinutes: number;
  home: ScoreKeeperTeam;
  away: ScoreKeeperTeam;
  events: ScoreKeeperEvent[];
  matchState: LiveMatchState;
  half: 1 | 2;
  clockSeconds: number;
  shootingComplete: ShootingCompleteness;
};

function isTeam(v: unknown): v is ScoreKeeperTeam {
  return typeof v === "object" && v !== null && typeof (v as Record<string, unknown>)["name"] === "string";
}

const KIND_SET = new Set<string>(SCORE_KEEPER_KINDS);
const STATES = new Set<string>(["PRE_MATCH", "FIRST_HALF", "HALF_TIME", "SECOND_HALF", "FULL_TIME"]);

function isEvent(v: unknown): v is ScoreKeeperEvent {
  if (typeof v !== "object" || v === null) return false;
  const e = v as Record<string, unknown>;
  return (
    typeof e["id"] === "string" &&
    KIND_SET.has(e["kind"] as string) &&
    (e["teamSide"] === "FOR" || e["teamSide"] === "OPP") &&
    (e["half"] === 1 || e["half"] === 2) &&
    typeof e["matchClockSeconds"] === "number"
  );
}

export function isValidScoreKeeperMatch(obj: unknown): obj is ScoreKeeperMatch {
  if (typeof obj !== "object" || obj === null) return false;
  const r = obj as Record<string, unknown>;
  return (
    r["format"] === "score-keeper" &&
    typeof r["id"] === "string" &&
    typeof r["createdAt"] === "number" &&
    isTeam(r["home"]) &&
    isTeam(r["away"]) &&
    Array.isArray(r["events"]) &&
    (r["events"] as unknown[]).every(isEvent) &&
    STATES.has(r["matchState"] as string) &&
    (r["half"] === 1 || r["half"] === 2) &&
    typeof r["clockSeconds"] === "number"
  );
}

/** Valid Score Keeper matches, most recently touched first. */
export function readScoreKeeperMatches(): ScoreKeeperMatch[] {
  const read = readStoredArray(SCORE_KEEPER_MATCHES_STORAGE_KEY);
  const records = read.status === "ok" ? read.records : [];
  return records
    .filter(isValidScoreKeeperMatch)
    .sort((a, b) => lastTouched(b) - lastTouched(a));
}

export function readScoreKeeperStoreStatus(): "empty" | "ok" | "unreadable" {
  return readStoredArray(SCORE_KEEPER_MATCHES_STORAGE_KEY).status;
}

function lastTouched(m: ScoreKeeperMatch): number {
  return typeof m.updatedAt === "number" && Number.isFinite(m.updatedAt) ? m.updatedAt : m.createdAt;
}

/** Upsert by id, stamping updatedAt. Same guarantees as saveProTaggerMatchFullResult. */
export function saveScoreKeeperMatch(record: ScoreKeeperMatch): ProTaggerSaveResult {
  const existing = readStoredArray(SCORE_KEEPER_MATCHES_STORAGE_KEY);
  if (existing.status === "unreadable") return { ok: false, reason: "unreadable" };
  const records = existing.status === "ok" ? existing.records : [];
  const stamped: ScoreKeeperMatch = { ...record, updatedAt: Date.now() };
  const idx = records.findIndex((m) => isValidScoreKeeperMatch(m) && m.id === record.id);
  const next = idx !== -1 ? records.map((m, i) => (i === idx ? stamped : m)) : [stamped, ...records];
  return safeWriteResult(SCORE_KEEPER_MATCHES_STORAGE_KEY, JSON.stringify(next));
}

/** Removes exactly this match; every other record (malformed ones included) is kept. */
export function deleteScoreKeeperMatch(id: string): ProTaggerDeleteResult {
  const existing = readStoredArray(SCORE_KEEPER_MATCHES_STORAGE_KEY);
  if (existing.status === "unreadable") return { ok: false, reason: "unreadable" };
  const records = existing.status === "ok" ? existing.records : [];
  const next = records.filter((m) => !(isValidScoreKeeperMatch(m) && m.id === id));
  if (next.length === records.length) return { ok: false, reason: "not-found" };
  return safeWriteResult(SCORE_KEEPER_MATCHES_STORAGE_KEY, JSON.stringify(next));
}

/** The most recently touched match that has not reached Full Time. */
export function selectInProgressScoreKeeperMatch(matches: readonly ScoreKeeperMatch[]): ScoreKeeperMatch | null {
  const open = matches.filter((m) => m.matchState !== "FULL_TIME");
  if (open.length === 0) return null;
  return open.reduce((best, m) => (lastTouched(m) > lastTouched(best) ? m : best));
}

function newMatchId(): string {
  const c = globalThis.crypto;
  if (c && typeof c.randomUUID === "function") return c.randomUUID();
  return `score-keeper-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

/** A new, not-yet-started match from the simplified setup screen. Not stored until it starts. */
export function newScoreKeeperMatch(
  setup: Pick<ScoreKeeperMatch, "sport" | "venue" | "matchType" | "halfDurationMinutes" | "home" | "away">,
  now: number = Date.now(),
): ScoreKeeperMatch {
  return {
    format: "score-keeper",
    id: newMatchId(),
    createdAt: now,
    ...setup,
    events: [],
    matchState: "PRE_MATCH",
    half: 1,
    clockSeconds: 0,
    shootingComplete: {},
  };
}
