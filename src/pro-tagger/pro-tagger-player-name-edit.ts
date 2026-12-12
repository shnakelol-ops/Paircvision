/**
 * pro-tagger-player-name-edit.ts
 *
 * Edit Players V1 — the pure core. Everything here is framework-free and
 * touches nothing: it never reads or writes storage, never sees an event, and
 * changes exactly one field of a squad player — `name` — found by stable
 * player `id`.
 *
 *   - A patch is `{ playerId → name }` for CHANGED rows only.
 *   - Ids, jersey numbers, positions, `isActive` and `activeSlot` pass through
 *     untouched; unpatched players keep the very same object.
 *   - A player who already has a name can never be blanked (no blank
 *     overwrites); an unknown id is refused; nothing is ever created or removed.
 *   - The same patch is applied to the SETUP squad (what every report reads)
 *     and the LIVE squad (what the player picker reads) so the two copies
 *     cannot disagree — see ProTaggerLiveScreen.playerNameAutosave.test.tsx.
 *
 * It also holds the two checks that guard persistence:
 *   - findDisallowedRecordDifferences: a strict field-level allowlist over two
 *     saved-match records — only the approved name fields (and the
 *     `updatedAt` stamp every save writes) may differ.
 *   - verifyPersistedMatch: the read-back check — what storage now holds must
 *     equal what was meant to be written.
 */
import type { ProTaggerSquad, ProTaggerSquadPlayer } from "./pro-tagger-session";
import type { ProTaggerSavedMatch } from "./pro-tagger-storage";
import { resolvePlayerDisplayName } from "../stats/player-display";

export const MAX_PLAYER_NAME_LENGTH = 60;

/** playerId → new name, changed rows only. */
export type PlayerNamePatch = Readonly<Record<string, string>>;
export type SquadNamePatches = { readonly home: PlayerNamePatch; readonly away: PlayerNamePatch };

export type NameEditProblemReason = "blank-overwrite" | "too-long" | "invalid-characters" | "unknown-player" | "blank-name";
export type NameEditProblem = { side: "home" | "away"; playerId: string; number: number | null; reason: NameEditProblemReason };

export type SquadsForNameEdit = {
  homeSquad: ProTaggerSquad;
  awaySquad: ProTaggerSquad;
  /** The live squad state (substitutions applied) — same ids as the setup squad. */
  homeLive: readonly ProTaggerSquadPlayer[];
  awayLive: readonly ProTaggerSquadPlayer[];
};

export type NameEditResult =
  | { ok: true; squads: SquadsForNameEdit }
  | { ok: false; problems: NameEditProblem[] };

// ── Name rules ────────────────────────────────────────────────────────────────

// C0/C1 controls and line/paragraph separators: a pasted newline or tab must not reach a report.
const CONTROL_CHARS = /[\u0000-\u001F\u007F-\u009F\u2028\u2029]/;

/** NFC-normalised and trimmed at both ends. Internal spelling, spacing and capitalisation are kept as typed. */
export function normalisePlayerName(raw: string): string {
  return raw.normalize("NFC").trim();
}

/**
 * True when reports will show this name as a jersey number instead of the
 * name (the existing display rule: "#N" placeholders and the demo names
 * "dave"/"bill" — stats/player-display.ts). A warning for the coach, not an error.
 */
export function nameDisplaysAsNumber(name: string): boolean {
  const n = normalisePlayerName(name);
  return n !== "" && resolvePlayerDisplayName(n, 1) === "#1";
}

function nameProblemFor(name: string): NameEditProblemReason | null {
  if (name === "") return "blank-name";
  if (CONTROL_CHARS.test(name)) return "invalid-characters";
  if ([...name].length > MAX_PLAYER_NAME_LENGTH) return "too-long";
  return null;
}

/** Coach-facing wording for one problem. */
export function nameProblemText(p: NameEditProblem): string {
  const who = p.number != null ? `#${p.number}` : "Unknown player";
  switch (p.reason) {
    case "blank-overwrite":     return `${who}: enter a name, or restore the original — a saved name can't be cleared.`;
    case "too-long":            return `${who}: names can be up to ${MAX_PLAYER_NAME_LENGTH} characters.`;
    case "invalid-characters":  return `${who}: remove line breaks and other control characters.`;
    case "unknown-player":      return `${who}: this player isn't in the squad.`;
    case "blank-name":          return `${who}: a name can't be empty.`;
  }
}

// ── Building a patch from the editor's draft ─────────────────────────────────

/**
 * Compares the editor's draft names (playerId → text as typed) with the
 * squad and returns the patch of rows that really changed, plus any problem.
 * An unchanged row (after trim + NFC) produces nothing. A blank draft for a
 * player who already has a name is a problem, never a patch; a blank draft
 * for a still-unnamed player is simply "no change".
 */
export function buildNamePatch(
  side: "home" | "away",
  players: readonly ProTaggerSquadPlayer[],
  drafts: Readonly<Record<string, string>>,
): { patch: PlayerNamePatch; problems: NameEditProblem[] } {
  const byId = new Map(players.map((p) => [p.id, p]));
  const patch: Record<string, string> = {};
  const problems: NameEditProblem[] = [];
  for (const [playerId, draft] of Object.entries(drafts)) {
    const player = byId.get(playerId);
    if (!player) { problems.push({ side, playerId, number: null, reason: "unknown-player" }); continue; }
    const next = normalisePlayerName(draft);
    const current = normalisePlayerName(player.name ?? "");
    if (next === current) continue;
    if (next === "") { problems.push({ side, playerId, number: player.number, reason: "blank-overwrite" }); continue; }
    const bad = nameProblemFor(next);
    if (bad) { problems.push({ side, playerId, number: player.number, reason: bad }); continue; }
    patch[playerId] = next;
  }
  return { patch, problems };
}

export function isEmptyPatch(p: SquadNamePatches): boolean {
  return Object.keys(p.home).length === 0 && Object.keys(p.away).length === 0;
}

// ── Applying a patch ──────────────────────────────────────────────────────────

function validatePatchAgainst(
  side: "home" | "away",
  setupPlayers: readonly ProTaggerSquadPlayer[],
  patch: PlayerNamePatch,
  problems: NameEditProblem[],
): void {
  const byId = new Map(setupPlayers.map((p) => [p.id, p]));
  for (const [playerId, name] of Object.entries(patch)) {
    const player = byId.get(playerId);
    if (!player) { problems.push({ side, playerId, number: null, reason: "unknown-player" }); continue; }
    // Defence in depth: the patch must already be normalised, non-blank and within limits.
    const bad = name !== normalisePlayerName(name) ? "invalid-characters" : nameProblemFor(name);
    if (bad) problems.push({ side, playerId, number: player.number, reason: bad });
  }
}

function patchPlayers(players: readonly ProTaggerSquadPlayer[], patch: PlayerNamePatch): ProTaggerSquadPlayer[] {
  return players.map((p) => (Object.prototype.hasOwnProperty.call(patch, p.id) ? { ...p, name: patch[p.id] } : p));
}

/**
 * Applies the patches to the setup squads and the live squads together.
 * Returns new squads (unpatched players are the same objects) or the
 * problems that stopped it — never a partial result. A patched id missing
 * from a live squad is left alone there (the setup squad is authoritative);
 * nothing is ever added to a squad.
 */
export function applyNamePatches(squads: SquadsForNameEdit, patches: SquadNamePatches): NameEditResult {
  const problems: NameEditProblem[] = [];
  validatePatchAgainst("home", squads.homeSquad.players, patches.home, problems);
  validatePatchAgainst("away", squads.awaySquad.players, patches.away, problems);
  if (problems.length > 0) return { ok: false, problems };
  return {
    ok: true,
    squads: {
      homeSquad: { ...squads.homeSquad, players: patchPlayers(squads.homeSquad.players, patches.home) },
      awaySquad: { ...squads.awaySquad, players: patchPlayers(squads.awaySquad.players, patches.away) },
      homeLive: patchPlayers(squads.homeLive, patches.home),
      awayLive: patchPlayers(squads.awayLive, patches.away),
    },
  };
}

// ── Strict field-level comparison of two saved-match records ─────────────────

const jsonClone = <T>(v: T): unknown => JSON.parse(JSON.stringify(v));
const isObject = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

function collectDifferences(a: unknown, b: unknown, path: string, out: string[], limit: number): void {
  if (out.length >= limit || a === b) return;
  if (Array.isArray(a) && Array.isArray(b)) {
    if (a.length !== b.length) out.push(`${path}.length`);
    for (let i = 0; i < Math.min(a.length, b.length) && out.length < limit; i++) collectDifferences(a[i], b[i], `${path}[${i}]`, out, limit);
    return;
  }
  if (isObject(a) && isObject(b)) {
    for (const k of new Set([...Object.keys(a), ...Object.keys(b)])) {
      if (out.length >= limit) return;
      collectDifferences(a[k], b[k], path ? `${path}.${k}` : k, out, limit);
    }
    return;
  }
  out.push(path);
}

/** Every path at which two values differ (JSON semantics), capped. */
export function differingPaths(a: unknown, b: unknown, limit = 50): string[] {
  const out: string[] = [];
  collectDifferences(jsonClone(a), jsonClone(b), "", out, limit);
  return out;
}

/**
 * The only paths a name edit may change in a saved match: the `name` of a
 * squad player (setup or live, either side) and the `updatedAt` stamp that
 * every save writes. Anything else — an event, a clock, a score, an id, a
 * number, an `isActive` flag — is a violation.
 */
const ALLOWED_DIFFERENCE = [
  /^homeSquad\.players\[\d+\]\.name$/,
  /^awaySquad\.players\[\d+\]\.name$/,
  /^homeSquadLiveState\[\d+\]\.name$/,
  /^awaySquadLiveState\[\d+\]\.name$/,
  /^updatedAt$/,
];

/** Paths at which `after` differs from `before` that the allowlist does not permit. Empty = only approved fields changed. */
export function findDisallowedRecordDifferences(before: ProTaggerSavedMatch, after: ProTaggerSavedMatch): string[] {
  return differingPaths(before, after, 200).filter((p) => !ALLOWED_DIFFERENCE.some((re) => re.test(p)));
}

// ── Read-back verification ───────────────────────────────────────────────────

export type PersistVerification =
  | { ok: true }
  | { ok: false; reason: "missing" | "mismatch"; paths: string[] };

function withoutStamp(m: ProTaggerSavedMatch): unknown {
  const c = jsonClone(m) as Record<string, unknown>;
  delete c["updatedAt"];
  return c;
}

/**
 * What storage holds after a write must be exactly what was meant to be
 * written (events, squads, clock, state — everything), apart from the
 * `updatedAt` stamp the store adds. `stored` is the record read back from storage.
 */
export function verifyPersistedMatch(intended: ProTaggerSavedMatch, stored: ProTaggerSavedMatch | undefined): PersistVerification {
  if (!stored) return { ok: false, reason: "missing", paths: [] };
  const paths: string[] = [];
  collectDifferences(withoutStamp(intended), withoutStamp(stored), "", paths, 50);
  return paths.length === 0 ? { ok: true } : { ok: false, reason: "mismatch", paths };
}

/** True when `stored` carries every patched name on the right player, in both the setup and the live squad. */
export function storedHasPatchedNames(stored: ProTaggerSavedMatch, patches: SquadNamePatches): boolean {
  const has = (players: readonly ProTaggerSquadPlayer[] | undefined, patch: PlayerNamePatch, requireAll: boolean) =>
    Object.entries(patch).every(([id, name]) => {
      const p = players?.find((x) => x.id === id);
      return p ? p.name === name : !requireAll;
    });
  return (
    has(stored.homeSquad?.players, patches.home, true) && has(stored.awaySquad?.players, patches.away, true) &&
    has(stored.homeSquadLiveState, patches.home, false) && has(stored.awaySquadLiveState, patches.away, false)
  );
}
