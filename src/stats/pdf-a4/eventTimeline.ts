// Full Review PDF — Match Event Timeline (Checkpoint 1, owner-approved).
//
// Replaces the Match Swing Timeline. A video-review reference: every captured
// event exactly once, in a deterministic order (half, then match clock, then
// capture order), as time · event · subtype · team · player in plain English.
// The production Match Swing items (deriveMatchSwingColumns, unchanged) are
// interleaved at their clock as amber "SWING" rows; they are observations, not
// events, and are never counted as events.
//
// Times are the logged match clock in each half, shown at the precision they
// were recorded. They are not video times.
//
// Presentation only: wording, ordering and layout. No statistic is derived here.

import type { MatchSwingItem, PdfExportEvent, PlayerStatsFull } from "../reviewPdfExport";
import { resolvePlayerDisplayName } from "../player-display";
import { A4_H, A4_W, A4Page } from "./kit";
import { LIGHT } from "./palette";
import { NAVY, deepColour, footerLines, readableFooter, readableHeader, readableHeaderTop } from "./readable";

export type TimelineEventRow = {
  k: "event"; id: string; period: "1H" | "2H"; clock: string | null; side: "FOR" | "OPP"; team: string;
  type: string; colour: string; player: string; detail: string;
};
export type TimelineSwingRow = { k: "swing"; period: "1H" | "2H"; clock: string; text: string; tag: string; side: "FOR" | "OPP" | null };
export type TimelineRow = TimelineEventRow | TimelineSwingRow;

export type TimelineInput = {
  events: readonly PdfExportEvent[];
  players: readonly PlayerStatsFull[];
  swing: readonly MatchSwingItem[];
  home: string; away: string;
  /** "Kickout" or "Puckout". */
  ko: string;
  /** The end-line placed ball: "65" (hurling) or "45" (football, camogie). Production fortyFiveLabel(). */
  placed: string;
  /** A restart that went dead, in the sport's wording. Production restartDeadLabel(). */
  dead: string;
};

/** An event the report counts (synthetic instant-score rows are excluded, as everywhere in the report). */
export const isTimelineEvent = (e: PdfExportEvent): boolean => !e.id.includes("-instant-score-");

// ── Wording (CLAUDE.md terminology; mirrors the Review screen) ─────────────────
const TYPE: Record<string, (i: TimelineInput) => string> = {
  GOAL: () => "Goal", POINT: () => "Point", TWO_POINTER: () => "Two Pointer", FORTY_FIVE_TWO_POINT: () => "Two Pointer",
  FREE_SCORED: () => "Placed Scored", FREE_MISSED: () => "Placed Missed", WIDE: () => "Wide", SHOT: () => "Shot",
  KICKOUT_WON: (i) => `${i.ko} Won`, KICKOUT_CONCEDED: (i) => `${i.ko} Lost`,
  TURNOVER_WON: () => "Turnover Won", TURNOVER_LOST: () => "Turnover Lost",
  FREE_WON: () => "Free Won", FREE_CONCEDED: () => "Free Conceded",
  POSSESSION_WON: () => "Possession Won", POSSESSION_LOST: () => "Possession Lost",
  FORTY_FIVE_WON: (i) => `${i.placed} Won`, FORTY_FIVE_CONCEDED: (i) => `${i.placed} Lost`,
  SIDELINE_WON: () => "Sideline Won", SIDELINE_CONCEDED: () => "Sideline Lost",
  YELLOW_CARD: () => "Yellow Card", RED_CARD: () => "Red Card", SIN_BIN: () => "Sin Bin",
};
/** Canonical event-family colours (CLAUDE.md); anything else is neutral grey. */
const COLOUR: Record<string, string> = {
  GOAL: "#16a34a", POINT: "#4ade80", TWO_POINTER: "#fbbf24", FORTY_FIVE_TWO_POINT: "#fbbf24", FREE_SCORED: "#4ade80",
  FREE_MISSED: "#ef4444", WIDE: "#ef4444", SHOT: "#94a3b8",
  KICKOUT_WON: "#22d3ee", KICKOUT_CONCEDED: "#fb7185", TURNOVER_WON: "#a78bfa", TURNOVER_LOST: "#f97316",
};
/**
 * Stored tags and their canonical report aliases map to the same words, so each is shown once.
 * Turnover errors use the app's own capture labels ("HP Error", "KP Error"), which every sport shows;
 * sport-specific words come from the input (production labels), never a fixed football word.
 */
const TAG: Record<string, string | ((i: TimelineInput) => string)> = {
  TACKLE: "Tackle", INTERCEPTION: "Interception", INTERCEPT: "Interception",
  "HP ERROR": "HP Error", SLACK_HAND_PASS: "HP Error", "KP ERROR": "KP Error", SLACK_KICK_PASS: "KP Error",
  OVERCARRIED: "Overcarried", STRIPPED: "Tackled", OPP_ERROR: "Opposition error", UNFORCED: "Unforced error",
  FORCED: "Forced", PRESS: "Press", SWARM: "Swarm",
  CLEAN: "Clean", BREAK: "Break", FOUL: "Foul", FOUL_WON: "Foul", FOUL_CONCEDED: "Foul", KICKED_DEAD: (i) => i.dead,
  PLAY: "From play", SOURCE_PLAY: "From play", FREE: "Free", SOURCE_FREE: "Free", MARK: "Mark", SOURCE_MARK: "Mark",
  "45": (i) => i.placed, "65": (i) => i.placed, FORTY_FIVE: (i) => i.placed, SOURCE_45: (i) => i.placed, PENALTY: "Penalty", SOURCE_PENALTY: "Penalty",
  "BLOCK/SAVE": "Blocked / saved", BLOCK_SAVE: "Blocked / saved", BLOCKED: "Blocked / saved",
  POST: "Hit the post", SHORT: "Dropped short",
};
/** Tags that only repeat the event type (e.g. WON on a Kickout Won). */
const QUIET = new Set(["WON", "CONCEDED", "YELLOW", "RED", "SIN BIN"]);
/** Plain-English fallback for an event kind without a wording (never an internal identifier). */
const plain = (k: string) => k.toLowerCase().split("_").map((w) => (w ? w[0].toUpperCase() + w.slice(1) : w)).join(" ");

/** mm:ss at the recorded precision (whole seconds as mm:ss; fractional seconds keep up to 3 decimals). */
export function formatTimelineClock(seconds: number): string {
  const s = Math.max(0, seconds);
  const mm = String(Math.floor(s / 60)).padStart(2, "0");
  const rest = s - Math.floor(s / 60) * 60;
  if (Number.isInteger(s)) return `${mm}:${String(rest).padStart(2, "0")}`;
  const dec = Math.min(3, (String(seconds).split(".")[1] ?? "").length);
  const txt = rest.toFixed(dec);
  return `${mm}:${rest < 10 ? "0" : ""}${txt}`;
}

/** Sort key matching the chain engine: half offset + match clock; segment midpoint when no clock was logged. */
const MID: Record<number, number> = { 1: 300, 2: 900, 3: 1500, 4: 300, 5: 900, 6: 1500 };
function orderClock(e: PdfExportEvent): { order: number; real: boolean } {
  const base = e.period === "2H" ? 3600 : 0;
  const raw = e.matchClockSeconds;
  if (typeof raw === "number" && Number.isFinite(raw) && raw >= 0) return { order: base + raw, real: true };
  return { order: base + (MID[Number(e.segment)] ?? 300), real: false };
}

export function buildTimelineRows(i: TimelineInput): TimelineRow[] {
  const valid = i.events.filter(isTimelineEvent);
  const who = (e: PdfExportEvent): string => {
    if (e.playerId == null && e.playerNumber == null) return "";
    const ps = i.players.find((p) => p.teamSide === e.teamSide && ((e.playerId != null && p.id === e.playerId) || (e.playerNumber != null && p.number === e.playerNumber)));
    const num = e.playerNumber != null ? `#${e.playerNumber}` : ps?.number != null ? `#${ps.number}` : "";
    const name = ps ? resolvePlayerDisplayName(ps.name, ps.number) : num;
    return name && name !== num ? `${num} ${name}`.trim() : num;
  };
  type Keyed = { row: TimelineRow; order: number; seq: number };
  const evRows: Keyed[] = valid.map((e, seq) => {
    const { order, real } = orderClock(e);
    const tagWord = (t: string): string => { const w = TAG[t]; return typeof w === "function" ? w(i) : w; };
    const words = [...new Set((e.tags ?? []).filter((t) => !QUIET.has(t) && !t.startsWith("_") && TAG[t] !== undefined).map(tagWord))];
    if ((e.kind === "KICKOUT_WON" || e.kind === "KICKOUT_CONCEDED") && (e.restartOwner === "FOR" || e.restartOwner === "OPP")) {
      words.push(`${e.restartOwner === "FOR" ? i.home : i.away} ${i.ko.toLowerCase()}`);
    }
    return {
      order, seq,
      row: {
        k: "event", id: e.id, period: e.period === "2H" ? "2H" : "1H",
        clock: real ? formatTimelineClock(e.matchClockSeconds as number) : null,
        side: e.teamSide, team: e.teamSide === "FOR" ? i.home : i.away,
        type: TYPE[e.kind]?.(i) ?? plain(e.kind), colour: COLOUR[e.kind] ?? "#94a3b8",
        player: who(e) || "No player recorded", detail: words.join(" · "),
      },
    };
  });
  const swTag = (k: string) => `SWING · ${k === "SCORE_RUN" ? "SCORING RUN" : k === "KICKOUT_CLUSTER" ? `${i.ko.toUpperCase()} RUN` : k === "TURNOVER_CLUSTER" ? "TURNOVER RUN" : k === "LEAD_CHANGE" ? "LEAD CHANGE" : "EQUALISED"}`;
  // A swing item sorts just after the events at its clock (it describes them).
  const swRows: Keyed[] = i.swing.map((s, k) => ({
    order: s.clockOrder + 0.5, seq: valid.length + k,
    row: { k: "swing", period: s.period, clock: s.sublabel, text: s.label, tag: swTag(s.kind), side: s.teamSide },
  }));
  return [...evRows, ...swRows].sort((a, b) => a.order - b.order || a.seq - b.seq).map((r) => r.row);
}

// ── Pagination (pure: the same plan numbers the pages and draws them) ──────────
const ROW = 80, HEAD = 62, COL_GAP = 40, COLS = 2;
export type TimelineSlot = { kind: "head"; period: "1H" | "2H"; continued: boolean; col: number; y: number } | { kind: "row"; row: TimelineRow; col: number; y: number };
export type TimelinePagePlan = { slots: TimelineSlot[] };

export function planTimeline(rows: readonly TimelineRow[], top: number, bottom: number): TimelinePagePlan[] {
  const pages: TimelinePagePlan[] = [];
  let page: TimelinePagePlan | null = null; let col = 0; let y = top; let cur: "" | "1H" | "2H" = "";
  const newPage = () => { page = { slots: [] }; pages.push(page); col = 0; y = top; };
  const head = (p: "1H" | "2H", continued: boolean) => { page!.slots.push({ kind: "head", period: p, continued, col, y }); y += HEAD; };
  for (const r of rows) {
    if (!page) newPage();
    const changes = r.period !== cur;
    if (bottom - y < ROW + (changes ? HEAD : 0)) {
      col++; if (col >= COLS) newPage(); else y = top;
    }
    if (changes) head(r.period, false);
    else if (y === top) head(r.period, true);
    cur = r.period;
    page!.slots.push({ kind: "row", row: r, col, y });
    y += ROW;
  }
  if (!pages.length) pages.push({ slots: [] });
  return pages;
}

export type TimelineCtx = { rows: readonly TimelineRow[]; home: string; away: string; eventCount: number };

const TITLE = "Match Event Timeline";
const footerText = (c: TimelineCtx) =>
  `${c.eventCount} recorded events  ·  times are the match clock (mm:ss in each half), not video time  ·  amber rows are swing observations, not extra events`;

function geometry(pg: A4Page, c: TimelineCtx) {
  // The header's subtitle is the same on every page, so one measurement holds for all.
  const top = readableHeaderTop(pg, `${c.home} v ${c.away}`, { layer: "REFERENCE" });
  const bottom = A4_H - 34 - (footerLines(pg, footerText(c)) - 1) * 34 - 46;
  return { top, bottom };
}

export function timelinePageCount(c: TimelineCtx): number {
  const pg = new A4Page("light", TITLE);
  const g = geometry(pg, c);
  return planTimeline(c.rows, g.top, g.bottom).length;
}

/** Draws the timeline pages, numbered from `startPage`. Pages after the first are titled "(continued)". */
export function timelinePagesA4(c: TimelineCtx, startPage: number, totalPages: number): HTMLCanvasElement[] {
  const g = geometry(new A4Page("light", TITLE), c);
  const plans = planTimeline(c.rows, g.top, g.bottom);
  const colW = (A4_W - 88 - COL_GAP * (COLS - 1)) / COLS;
  return plans.map((plan, pi) => {
    const pg = new A4Page("light", TITLE);
    readableHeader(pg, pi === 0 ? TITLE : `${TITLE} (continued)`, `${c.home} v ${c.away}`, startPage + pi, totalPages, { layer: "REFERENCE" });
    if (!c.rows.length) pg.text("No events recorded", A4_W / 2, A4_H / 2, { px: 34, colour: pg.p.ink2, align: "center" });
    for (const s of plan.slots) {
      const x = 44 + s.col * (colW + COL_GAP), y = s.y;
      if (s.kind === "head") {
        pg.rect(x, y, colW, 50, NAVY);
        pg.text(`${s.period === "1H" ? "FIRST HALF" : "SECOND HALF"}${s.continued ? " (continued)" : ""}`, x + 18, y + 25, { px: 28, weight: 700, colour: "#FFFFFF" });
        continue;
      }
      const r = s.row;
      if (r.k === "swing") {
        const accent = r.side === "FOR" ? LIGHT.home : r.side === "OPP" ? LIGHT.away : "#B45309";
        pg.rect(x, y + 4, colW, ROW - 8, "#FFFBEB"); pg.rect(x, y + 4, 8, ROW - 8, accent);
        pg.text(r.clock, x + 22, y + 26, { px: 28, weight: 700, colour: "#92400E" });
        pg.text(r.tag, x + colW - 16, y + 26, { px: 28, weight: 700, colour: "#92400E", align: "right" });
        pg.text(r.text, x + 22, y + ROW - 22, { px: 28, weight: 600, colour: NAVY, maxW: colW - 40, fitMin: 28 });
      } else {
        pg.rect(x, y + 6, 8, ROW - 12, r.colour);
        const tw = pg.text(r.clock ?? "--:--", x + 22, y + 26, { px: 32, weight: 700, colour: r.clock ? NAVY : pg.p.ink3 });
        const tx = x + 22 + Math.max(tw, 96) + 18;
        const ty = pg.text(r.type, tx, y + 26, { px: 32, weight: 700, colour: deepColour(r.colour) });
        if (r.detail) pg.text(r.detail, tx + ty + 16, y + 28, { px: 28, colour: pg.p.ink2, maxW: x + colW - 16 - (tx + ty + 16), fitMin: 28 });
        const tc = r.side === "FOR" ? LIGHT.home : LIGHT.away;
        const nw = pg.text(r.team, x + 22, y + ROW - 20, { px: 28, weight: 700, colour: tc });
        const pw = colW - (nw + 60) - (r.clock ? 0 : pg.measure("time not recorded", 28, 400, true) + 24);
        pg.text(r.player, x + 22 + nw + 18, y + ROW - 20, { px: 28, colour: pg.p.ink, maxW: pw, fitMin: 28 });
        if (!r.clock) pg.text("time not recorded", x + colW - 16, y + ROW - 20, { px: 28, italic: true, colour: pg.p.ink3, align: "right" });
      }
      pg.hline(x, x + colW, y + ROW, pg.p.rule, 1);
    }
    readableFooter(pg, footerText(c));
    return pg.canvas;
  });
}
