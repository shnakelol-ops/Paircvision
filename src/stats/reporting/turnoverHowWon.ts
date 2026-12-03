// "HOW WON" on Full Review Turnover Analysis (PDF-D1).
//
// Every turnover the home team won goes into exactly ONE method row, so the
// rows always add up to the turnovers-won total. The tags come from either side
// of the mirrored record: a home TURNOVER_WON (Tackle / Intercept / Opposition
// error) or an opposition TURNOVER_LOST (HP / KP error, Overcarried, Tackled =
// STRIPPED). Tags must already be canonical (reportTagsFor / normalizeEventsForReporting).
//
// Before this fix only the first four rows existed, so turnovers tagged
// Overcarried, Stripped, Opposition error or Forced (and untagged ones) were in
// the total but in no row. Opposition error is its own row: it is never folded
// into "Unforced error" (a legacy tag no current capture path produces).
//
// Capture stores one method tag per turnover, so for every current record the
// first four rows count exactly what they counted before. The order below only
// decides legacy records that carry two method tags, so they are not counted twice.

export type TurnoverHowWonKey =
  | "TACKLE_PRESS" | "SWARM_INTERCEPT" | "UNFORCED" | "SLACK"
  | "OVERCARRIED_STRIPPED" | "OPP_ERROR" | "FORCED" | "NOT_SPECIFIED";

export const TURNOVER_HOW_WON_ROWS: readonly { key: TurnoverHowWonKey; label: string; tags: readonly string[] }[] = [
  { key: "TACKLE_PRESS",         label: "Tackle / Press",         tags: ["TACKLE", "PRESS"] },
  { key: "SWARM_INTERCEPT",      label: "Swarm / Intercept",      tags: ["SWARM", "INTERCEPT"] },
  { key: "UNFORCED",             label: "Unforced error",         tags: ["UNFORCED"] },
  { key: "SLACK",                label: "Slack pass",             tags: ["SLACK_KICK_PASS", "SLACK_HAND_PASS"] },
  { key: "OVERCARRIED_STRIPPED", label: "Overcarried / Stripped", tags: ["OVERCARRIED", "STRIPPED"] },
  { key: "OPP_ERROR",            label: "Opposition error",       tags: ["OPP_ERROR"] },
  { key: "FORCED",               label: "Forced error",           tags: ["FORCED"] },
  { key: "NOT_SPECIFIED",        label: "Method not recorded",    tags: [] },
];

export function classifyTurnoverHowWon(tags: readonly string[] | null | undefined): TurnoverHowWonKey {
  for (const row of TURNOVER_HOW_WON_ROWS) {
    if (row.tags.some((t) => tags?.includes(t))) return row.key;
  }
  return "NOT_SPECIFIED";
}

/** Count per row (every row present, zero included). Sum === tagLists.length. */
export function countTurnoverHowWon(tagLists: readonly (readonly string[] | null | undefined)[]): Record<TurnoverHowWonKey, number> {
  const out = Object.fromEntries(TURNOVER_HOW_WON_ROWS.map((r) => [r.key, 0])) as Record<TurnoverHowWonKey, number>;
  for (const tags of tagLists) out[classifyTurnoverHowWon(tags)]++;
  return out;
}
