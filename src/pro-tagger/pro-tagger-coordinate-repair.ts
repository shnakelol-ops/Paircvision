// One-match repair for events tagged through the Pro Tagger portrait pitch
// view (ProTaggerPitchView.tsx) before its coordinate mirror fix.
//
// The audit proved the bug flips only the touchline axis:
//   correctedNy = 1 - storedNy   (ny/y)
//   nx/x is unchanged
//
// Nothing here runs automatically. The dates below identify matches that MAY be
// mirrored; they do not prove it, so the coach chooses one match at a time.
//
// Safety rules, enforced by the storage operations below (not only by the UI):
//   - only a match captured entirely while the bug existed can be repaired;
//   - nothing is changed until a copy of the match has been written and read back;
//   - an earlier safety copy is never evicted or overwritten;
//   - a repair is undone only from that copy, never by guessing coordinates.
import type { LoggedMatchEvent } from "../core/stats/saved-match";
import {
  readProTaggerMatches,
  saveProTaggerMatchFullResult,
  type ProTaggerSaveFailure,
  type ProTaggerSavedMatch,
} from "./pro-tagger-storage";

export const COORDINATE_REPAIR_VERSION = 1;

/** The portrait pitch that mirrored taps was written (commit d15f80ba). */
export const COORDINATE_BUG_FROM = Date.UTC(2026, 4, 30, 23, 22, 15);
/** The fix reached main (PR #243). */
export const COORDINATE_BUG_UNTIL = Date.UTC(2026, 6, 13, 5, 54, 25);
/** Stamped on every new match: captured with the corrected pitch, never repairable. */
export const CAPTURE_GEOMETRY_VERSION = 2;

export type CoordinateCaptureDates = "in-range" | "outside-range" | "mixed" | "unknown";

/** Where the match and every one of its events fall against the bug's date range. */
export function coordinateCaptureDates(match: ProTaggerSavedMatch): CoordinateCaptureDates {
  const times = [match.createdAt, ...match.events.map((e) => e?.createdAt)];
  if (!times.every((t) => typeof t === "number" && Number.isFinite(t))) return "unknown";
  const inside = times.filter((t) => t >= COORDINATE_BUG_FROM && t < COORDINATE_BUG_UNTIL).length;
  if (inside === times.length) return "in-range";
  return inside === 0 ? "outside-range" : "mixed";
}

export type RepairEligibility =
  | "eligible"
  | "already-repaired"
  | "current-capture"
  | "outside-range"
  | "mixed"
  | "unknown";

export function repairEligibility(match: ProTaggerSavedMatch): RepairEligibility {
  if (isCoordinateRepairApplied(match)) return "already-repaired";
  if (match.captureGeometry != null) return "current-capture";
  const dates = coordinateCaptureDates(match);
  return dates === "in-range" ? "eligible" : dates;
}

export type CoordinateRepairMeta = NonNullable<ProTaggerSavedMatch["coordinateRepair"]>;

export const PRO_TAGGER_COORDINATE_BACKUP_STORAGE_KEY =
  "pitchflow_pro_tagger_matches_backup_v1";
export type ProTaggerCoordinateBackupEntry = {
  matchId: string;
  backedUpAt: number;
  match: ProTaggerSavedMatch;
};

function safeWrite(key: string, value: string): boolean {
  try {
    window.localStorage.setItem(key, value);
    return true;
  } catch {
    return false;
  }
}

export function isCoordinateRepairApplied(match: ProTaggerSavedMatch): boolean {
  return match.coordinateRepair != null;
}

/** Flips only the touchline axis (y / ny); the length axis (x / nx) is untouched. */
export function flipEventTouchlineAxis(event: LoggedMatchEvent): LoggedMatchEvent {
  const flipped: LoggedMatchEvent = { ...event, y: 1 - event.y };
  if (typeof (event as { ny?: unknown }).ny === "number") {
    (flipped as { ny: number }).ny = 1 - (event as unknown as { ny: number }).ny;
  }
  return flipped;
}

export type RepairMatchResult =
  | { ok: true; match: ProTaggerSavedMatch }
  | { ok: false; reason: "already-repaired" };

/**
 * Pure — does not touch storage. Returns a new match object with every
 * event's touchline axis corrected and a coordinateRepair marker set.
 * Returns { ok: false } unchanged if the marker is already present, so
 * calling this twice on the same (or an already-repaired, re-imported)
 * match can never double-flip it.
 */
export function repairMirroredEventLocations(match: ProTaggerSavedMatch): RepairMatchResult {
  if (isCoordinateRepairApplied(match)) {
    return { ok: false, reason: "already-repaired" };
  }
  return {
    ok: true,
    match: {
      ...match,
      events: match.events.map(flipEventTouchlineAxis),
      coordinateRepair: {
        version: COORDINATE_REPAIR_VERSION,
        appliedAt: Date.now(),
      },
    },
  };
}

/** null = a value is stored but cannot be read; it must not be overwritten. */
function readBackups(): ProTaggerCoordinateBackupEntry[] | null {
  let raw: string | null;
  try {
    raw = window.localStorage.getItem(PRO_TAGGER_COORDINATE_BACKUP_STORAGE_KEY);
  } catch {
    return null;
  }
  if (raw === null) return [];
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as ProTaggerCoordinateBackupEntry[]) : null;
  } catch {
    return null;
  }
}

/** Exposed for verification/recovery tooling — not used by the repair flow itself. */
export function readProTaggerCoordinateRepairBackups(): ProTaggerCoordinateBackupEntry[] {
  return readBackups() ?? [];
}

/**
 * Writes a copy of the match, then reads it back and compares it. Returns an
 * undo for that write (used when the change it protects is then not saved), or
 * null when no verified copy exists — in which case nothing may be changed.
 */
function writeVerifiedSafetyCopy(match: ProTaggerSavedMatch): (() => void) | null {
  const existing = readBackups();
  if (existing === null) return null;
  const key = PRO_TAGGER_COORDINATE_BACKUP_STORAGE_KEY;
  const next = [{ matchId: match.id, backedUpAt: Date.now(), match }, ...existing];
  if (!safeWrite(key, JSON.stringify(next))) return null;
  const stored = readBackups();
  if (stored === null || stored.length !== next.length) return null;
  if (JSON.stringify(stored[0]?.match) !== JSON.stringify(match)) return null;
  return () => {
    safeWrite(key, JSON.stringify(existing));
  };
}

export type RepairMatchByIdResult =
  | { ok: true; match: ProTaggerSavedMatch }
  | { ok: false; reason: "not-found" | "already-repaired" | "no-safety-copy" }
  | { ok: false; reason: "not-eligible"; eligibility: RepairEligibility }
  | { ok: false; reason: "save-failed"; saveFailure: ProTaggerSaveFailure | null };

/**
 * The only way a repair reaches storage: find the match, check it is eligible,
 * write and verify the safety copy, then persist through the normal
 * upsert-by-id save path so Review, Event Map and the PDFs all see it.
 */
export function repairProTaggerMatchById(id: string): RepairMatchByIdResult {
  const match = readProTaggerMatches().find((m) => m.id === id);
  if (!match) return { ok: false, reason: "not-found" };
  const eligibility = repairEligibility(match);
  if (eligibility === "already-repaired") return { ok: false, reason: "already-repaired" };
  if (eligibility !== "eligible") return { ok: false, reason: "not-eligible", eligibility };

  const result = repairMirroredEventLocations(match);
  if (!result.ok) return result;

  const undoCopy = writeVerifiedSafetyCopy(match);
  if (!undoCopy) return { ok: false, reason: "no-safety-copy" };

  const saved = saveProTaggerMatchFullResult(result.match);
  if (!saved.ok) {
    undoCopy();
    return { ok: false, reason: "save-failed", saveFailure: saved.reason };
  }
  return { ok: true, match: result.match };
}

/** The copy taken before this match's repair, or null when this device has none. */
export function findPreRepairCopy(match: ProTaggerSavedMatch): ProTaggerSavedMatch | null {
  const appliedAt = match.coordinateRepair?.appliedAt;
  if (appliedAt == null) return null;
  const copies = (readBackups() ?? []).filter(
    (b) => b?.matchId === match.id && b.backedUpAt <= appliedAt && b.match && b.match.coordinateRepair == null,
  );
  copies.sort((a, b) => b.backedUpAt - a.backedUpAt);
  return copies[0]?.match ?? null;
}

const POSITION_KEYS = ["x", "y", "nx", "ny"] as const;
type Positions = Partial<Record<(typeof POSITION_KEYS)[number], number>>;

function samePosition(a: LoggedMatchEvent, b: LoggedMatchEvent): boolean {
  return POSITION_KEYS.every((k) => {
    const p = (a as Positions)[k];
    const q = (b as Positions)[k];
    return p === q || (p != null && q != null && Math.abs(p - q) < 1e-9);
  });
}

export type RestoreMatchByIdResult =
  | { ok: true; match: ProTaggerSavedMatch }
  | { ok: false; reason: "not-found" | "not-repaired" | "no-original-copy" | "ambiguous" | "no-safety-copy" }
  | { ok: false; reason: "save-failed"; saveFailure: ProTaggerSaveFailure | null };

/**
 * Undoes a repair from the copy taken before it. Positions are put back by event
 * id; events logged after the repair keep theirs. If any event cannot be
 * accounted for, nothing is changed.
 */
export function restoreProTaggerMatchById(id: string): RestoreMatchByIdResult {
  const match = readProTaggerMatches().find((m) => m.id === id);
  if (!match) return { ok: false, reason: "not-found" };
  const appliedAt = match.coordinateRepair?.appliedAt;
  if (appliedAt == null) return { ok: false, reason: "not-repaired" };
  const original = findPreRepairCopy(match);
  if (!original) return { ok: false, reason: "no-original-copy" };

  const before = new Map(original.events.map((e) => [e.id, e]));
  const unique = (events: readonly LoggedMatchEvent[]) => new Set(events.map((e) => e.id)).size === events.length;
  if (!unique(original.events) || !unique(match.events)) return { ok: false, reason: "ambiguous" };

  const events: LoggedMatchEvent[] = [];
  for (const event of match.events) {
    const was = before.get(event.id);
    if (!was) {
      if (!(event.createdAt >= appliedAt)) return { ok: false, reason: "ambiguous" };
      events.push(event);
      continue;
    }
    if (!samePosition(event, flipEventTouchlineAxis(was))) return { ok: false, reason: "ambiguous" };
    const restored: LoggedMatchEvent = { ...event };
    for (const k of POSITION_KEYS) {
      const value = (was as Positions)[k];
      if (value != null) (restored as Positions)[k] = value;
    }
    events.push(restored);
  }

  const { coordinateRepair: _removed, ...rest } = match;
  const restoredMatch: ProTaggerSavedMatch = { ...rest, events };

  const undoCopy = writeVerifiedSafetyCopy(match);
  if (!undoCopy) return { ok: false, reason: "no-safety-copy" };
  const saved = saveProTaggerMatchFullResult(restoredMatch);
  if (!saved.ok) {
    undoCopy();
    return { ok: false, reason: "save-failed", saveFailure: saved.reason };
  }
  return { ok: true, match: restoredMatch };
}
