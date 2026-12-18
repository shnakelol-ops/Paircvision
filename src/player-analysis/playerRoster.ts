/**
 * playerRoster.ts — the squad facts Player Analysis needs, read (never changed) from a saved match or a live
 * session: who is in the squad, whether each player started or is a substitute, and whether a substitute was
 * on the pitch when the match ended.
 *
 * Nothing here is a statistic. The starter / substitute split is the one the live screen itself uses
 * (ProTaggerLiveScreen.initSquad): the first 15 squad entries start, every later entry — and any entry
 * explicitly marked "SUB" — is a substitute. Players keep their own jersey number when they swap.
 *
 * Substitution TIMES are not recorded anywhere, so the end-of-match active flag is all that is known.
 */

import type { ProTaggerSquadPlayer } from "../pro-tagger/pro-tagger-session";

/** Matches ProTaggerLiveScreen.initSquad (`i < 15`): the starting side is always the first 15 entries. */
export const STARTING_SLOTS = 15;

export type RosterPlayer = {
  id: string;
  number: number;
  /** "" when no name was recorded. */
  name: string;
  /** 1-based position in the setup squad (the live formation slot for a starter). */
  slot: number;
  /** Explicitly a substitute: a bench entry (slot beyond the starting 15) or position "SUB". */
  isSub: boolean;
  /**
   * On the pitch when the match was last saved: true / false from the recorded live squad state, null when
   * no live state was recorded (older or partial saved matches). Never guessed.
   */
  activeAtEnd: boolean | null;
};

export type SquadRoster = readonly RosterPlayer[];

/** Setup squad + (optional) recorded live squad state → roster. Reads only. */
export function buildRoster(
  setup: readonly ProTaggerSquadPlayer[] | null | undefined,
  live?: readonly ProTaggerSquadPlayer[] | null,
): SquadRoster {
  if (!Array.isArray(setup)) return [];
  const liveById = new Map<string, ProTaggerSquadPlayer>();
  if (Array.isArray(live)) for (const p of live) liveById.set(p.id, p);
  const out: RosterPlayer[] = [];
  setup.forEach((p, i) => {
    const l = liveById.get(p.id);
    out.push({
      id: p.id,
      number: p.number,
      name: typeof p.name === "string" ? p.name.trim() : "",
      slot: i + 1,
      isSub: i >= STARTING_SLOTS || p.position === "SUB",
      activeAtEnd: l ? l.isActive !== false : null,
    });
  });
  return out;
}
