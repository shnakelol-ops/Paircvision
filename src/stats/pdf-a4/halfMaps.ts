// Half-by-half pitch maps (Restart, Turnover and Free Kick Analysis).
//
// Reporting-only model behind the four mini pitches on each analysis page:
// which events go on the first-half and second-half pitches, where each marker
// is drawn and in what colour, and which events cannot be drawn, with the reason.
//
// Orientation: every event is passed through the existing, validated
// toTeamRelativeZoneEvent(…, "REPORT") turn, so the home team attacks
// towards nx = 1 (left to right) on both halves. That turn returns a rotated
// COPY. Stored coordinates are never changed, and each event is turned once.
//
// Accounting: an event whose period is not "1H" / "2H" (the only periods the
// match event model records) is not given a guessed direction. It goes into
// `notPlotted` with reason NO_HALF, so the page can say how many were left off.
// An event without usable coordinates is NO_LOCATION. The invariant is
//   halves[0].events + halves[1].events + notPlotted === every input event.

import { toTeamRelativeZoneEvent, type AttackingDirection } from "../zones/zone-orientation";
import type { MatchEventKind, MatchEventPeriod } from "../../core/stats/stats-event-model";

export type HalfMapEvent = {
  id: string;
  kind: MatchEventKind;
  teamSide: "FOR" | "OPP";
  /** Typed "1H" | "2H"; anything else found at runtime (older or malformed records) is NO_HALF. */
  period?: MatchEventPeriod | null;
  nx: number;
  ny: number;
  x?: number | null;
  y?: number | null;
};

export type HalfKey = "1H" | "2H";
export type NotPlottedReason = "NO_HALF" | "NO_LOCATION";

export type HalfMapPoint<E> = {
  /** The source event, unchanged. */
  source: E;
  /** The display copy, turned to the home team's view. Used only for drawing. */
  display: E;
  /** Plotted position in 0..1 pitch space (the same x-then-nx choice renderEventMarkers makes). */
  px: number;
  py: number;
  colour: string;
};

export type HalfMapBlock<E> = { key: HalfKey; label: string; points: HalfMapPoint<E>[] };

export type HalfMapModel<E> = {
  halves: [HalfMapBlock<E>, HalfMapBlock<E>];
  notPlotted: { source: E; reason: NotPlottedReason }[];
  total: number;
};

const HALVES: readonly { key: HalfKey; label: string }[] = [
  { key: "1H", label: "FIRST HALF" },
  { key: "2H", label: "SECOND HALF" },
];

function plottedXY(e: { x?: number | null; y?: number | null; nx: number; ny: number }): [number, number] | null {
  const x = typeof e.x === "number" ? e.x : e.nx;
  const y = typeof e.y === "number" ? e.y : e.ny;
  if (x == null || y == null || !Number.isFinite(x) || !Number.isFinite(y)) return null;
  return [x, y];
}

/**
 * Splits `events` into first-half and second-half pitches from the home
 * team's view. `colourOf` gives each marker's colour from the source event
 * (the page decides the meaning, e.g. retained vs lost for restarts).
 */
export function buildHalfMapModel<E extends HalfMapEvent>(
  events: readonly E[],
  homeFirstHalfDirection: AttackingDirection,
  colourOf: (source: E) => string,
): HalfMapModel<E> {
  const halves = HALVES.map((h) => ({ key: h.key, label: h.label, points: [] as HalfMapPoint<E>[] })) as [HalfMapBlock<E>, HalfMapBlock<E>];
  const notPlotted: HalfMapModel<E>["notPlotted"] = [];
  for (const source of events) {
    const block = halves.find((h) => h.key === (source.period as unknown));
    if (!block) { notPlotted.push({ source, reason: "NO_HALF" }); continue; }
    if (!plottedXY(source)) { notPlotted.push({ source, reason: "NO_LOCATION" }); continue; }
    const display = toTeamRelativeZoneEvent(source, homeFirstHalfDirection, "REPORT");
    const [px, py] = plottedXY(display)!;
    block.points.push({ source, display, px, py, colour: colourOf(source) });
  }
  return { halves, notPlotted, total: events.length };
}

/** "2 not plotted: 1 with no half recorded, 1 with no location", or null when every event is plotted. */
export function notPlottedNote(model: HalfMapModel<unknown>): string | null {
  const n = model.notPlotted.length;
  if (n === 0) return null;
  const noHalf = model.notPlotted.filter((p) => p.reason === "NO_HALF").length;
  const noLoc = n - noHalf;
  const parts = [
    noHalf > 0 ? `${noHalf} with no half recorded` : null,
    noLoc > 0 ? `${noLoc} with no location` : null,
  ].filter(Boolean);
  return `${n} event${n !== 1 ? "s" : ""} not plotted: ${parts.join(", ")}`;
}
