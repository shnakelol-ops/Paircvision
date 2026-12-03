// Full Review PDF — Player Breakdown as player cards (Checkpoint 1, owner-approved).
//
// Four cards per A4 landscape page, team by team (home first), players in the
// order collectPlayerStats returns them. Players with no recorded actions are
// listed together in an explained "No recorded actions" panel on the team's last
// page (or on a page of their own when it does not fit), never as empty cards.
//
// Every figure is the production Player Breakdown display string from
// playerValues() — unchanged formats. The score is shown as its "G-PP" part with
// the production total underneath as "(N pts)" (owner-approved notation).
// No statistic is derived here.

import type { PlayerStatsFull } from "../reviewPdfExport";
import { resolvePlayerDisplayName } from "../player-display";
import { A4_H, A4_W, A4Page } from "./kit";
import { DATA, LIGHT } from "./palette";
import { NAVY, deepColour, footerLines, panel, readableFooter, readableHeader, readableHeaderTop, wrapLines } from "./readable";

type Side = "FOR" | "OPP";

export const STAT_KEYS = ["score", "shots", "wides", "toWon", "toLost", "netTo", "koWon", "koLost", "freesWon", "freesCon", "actions"] as const;
export type StatKey = typeof STAT_KEYS[number];

/** Production Player Breakdown display strings (unchanged formats). */
export function playerValues(ps: PlayerStatsFull): Record<StatKey, string> {
  const net = ps.toWon - ps.toLost;
  return {
    score: `${ps.goals}-${String(ps.scorePoints).padStart(2, "0")} (${ps.scoreTotal})`,
    shots: String(ps.shots), wides: String(ps.wides), toWon: String(ps.toWon), toLost: String(ps.toLost),
    netTo: net >= 0 ? `+${net}` : String(net), koWon: String(ps.koWon), koLost: String(ps.koCon),
    freesWon: String(ps.freesWon), freesCon: String(ps.freesCon), actions: String(ps.actions),
  };
}
export const playerNumberText = (ps: PlayerStatsFull): string => (ps.number != null ? `#${ps.number}` : "—");
export const playerNameText = (ps: PlayerStatsFull): string => resolvePlayerDisplayName(ps.name, ps.number);

/** "2-03 (9)" → { main: "2-03", pts: "(9 pts)" }; "(1 pt)" for a single point. */
export function splitScore(score: string): { main: string; pts: string } {
  const m = /^(.*?)\s*\((\d+)\)$/.exec(score);
  if (!m) return { main: score, pts: "" };
  return { main: m[1], pts: `(${m[2]} ${m[2] === "1" ? "pt" : "pts"})` };
}

export type CardCtx = { players: readonly PlayerStatsFull[]; home: string; away: string; ko: string; footer: string };

const PER_PAGE = 4, COLS = 2, GAP = 28;
const IDLE_NOTE = "No events were logged with these players selected. This does not mean they were not involved. Every figure for them is “—”.";

type IdleSpot = { x: number; y: number; w: number; h: number } | null;
type CardPagePlan = { side: Side; cards: PlayerStatsFull[]; idle: PlayerStatsFull[]; idleSpot: IdleSpot; idleOwnPage: boolean };

/** Card geometry for a page whose content starts at `top` (shared by planning and drawing). */
function grid(top: number, footLines: number) {
  const bottom = A4_H - 34 - (footLines - 1) * 34 - 44;
  const cw = (A4_W - 88 - GAP * (COLS - 1)) / COLS, ch = (bottom - top - GAP) / 2;
  return { cw, ch, at: (k: number) => ({ x: 44 + (k % COLS) * (cw + GAP), y: top + Math.floor(k / COLS) * (ch + GAP) }) };
}

function idleLabel(ps: PlayerStatsFull): string {
  const num = playerNumberText(ps), name = playerNameText(ps);
  return name === num ? num : `${num} ${name}`;
}
/** Lays out (and optionally draws) the chips; returns the y below the last row. */
function idleChips(pg: A4Page, idle: readonly PlayerStatsFull[], x: number, w: number, y0: number, draw: boolean): number {
  let cx = x + 28, cy = y0;
  for (const ps of idle) {
    const label = idleLabel(ps);
    const lw = pg.measure(label, 30, 500) + 44;
    if (cx + lw > x + w - 28 && cx > x + 28) { cx = x + 28; cy += 54; }
    if (draw) { pg.rect(cx, cy - 22, lw - 12, 44, pg.p.band2); pg.text(label, cx + 16, cy, { px: 30, weight: 500, colour: pg.p.ink2, maxW: w - 72 }); }
    cx += lw;
  }
  return cy + 22;
}
/** Height the panel needs to show its heading, note and every chip (nothing is ever cut). */
function idleHeight(pg: A4Page, idle: readonly PlayerStatsFull[], w: number): number {
  const noteLines = wrapLines(pg, IDLE_NOTE, 28, w - 56).length;
  return idleChips(pg, idle, 0, w, 100 + noteLines * 38 + 34, false) + 28;
}
function drawIdle(pg: A4Page, idle: readonly PlayerStatsFull[], x: number, y: number, w: number, h: number, accent: string): void {
  panel(pg, x, y, w, h, accent);
  pg.text("No recorded actions", x + 28, y + 52, { px: 34, weight: 700, colour: NAVY });
  const noteLines = wrapLines(pg, IDLE_NOTE, 28, w - 56);
  noteLines.forEach((l, k) => pg.text(l, x + 28, y + 100 + k * 38, { px: 28, colour: pg.p.ink2 }));
  idleChips(pg, idle, x, w, y + 100 + noteLines.length * 38 + 34, true);
}

/** Header content top for a card page (the subtitle may wrap); measured on a scratch page. */
function contentTop(pg: A4Page, c: CardCtx, side: Side): number {
  const team = side === "FOR" ? c.home : c.away;
  return readableHeaderTop(pg, `${team}  ·  ${c.home} v ${c.away}`, { accent: "x", layer: "STATISTICS" });
}

/**
 * The card pages, planned without drawing (so the export can number pages first).
 * The same plan drives drawing, so the count and the pages always agree.
 */
export function planPlayerCards(c: CardCtx, measurePage: A4Page): CardPagePlan[] {
  const plans: CardPagePlan[] = [];
  for (const side of ["FOR", "OPP"] as Side[]) {
    const list = c.players.filter((p) => p.teamSide === side);
    if (!list.length) continue;
    const team = side === "FOR" ? c.home : c.away;
    const footR = footerLines(measurePage, c.footer, team);
    const active = list.filter((p) => p.actions > 0), idle = list.filter((p) => p.actions === 0);
    const g = grid(contentTop(measurePage, c, side), footR);
    if (!active.length) { plans.push({ side, cards: [], idle, idleSpot: null, idleOwnPage: true }); continue; }
    for (let i = 0; i < active.length; i += PER_PAGE) {
      const cards = active.slice(i, i + PER_PAGE);
      const last = i + PER_PAGE >= active.length;
      let idleSpot: IdleSpot = null;
      if (last && idle.length && cards.length < PER_PAGE) {
        // The panel takes the free slots of the second row (the whole row when it is empty).
        const k0 = cards.length <= COLS ? 0 : cards.length - COLS;
        const at = g.at(COLS + k0), w = (COLS - k0) * (g.cw + GAP) - GAP;
        if (idleHeight(measurePage, idle, w) <= g.ch) idleSpot = { x: at.x, y: at.y, w, h: g.ch };
      }
      plans.push({ side, cards, idle: idleSpot ? idle : [], idleSpot, idleOwnPage: false });
      if (last && idle.length && !idleSpot) plans.push({ side, cards: [], idle, idleSpot: null, idleOwnPage: true });
    }
  }
  return plans;
}

export function playerCardPageCount(c: CardCtx): number {
  return planPlayerCards(c, new A4Page("light", "Player Breakdown")).length;
}

/** Draws the planned card pages, numbered from `startPage`. */
export function playerCardPagesA4(c: CardCtx, startPage: number, totalPages: number): HTMLCanvasElement[] {
  const plans = planPlayerCards(c, new A4Page("light", "Player Breakdown"));
  return plans.map((plan, i) => {
    const pg = new A4Page("light", "Player Breakdown");
    const team = plan.side === "FOR" ? c.home : c.away;
    const accent = plan.side === "FOR" ? LIGHT.home : LIGHT.away;
    const top = readableHeader(pg, "Player Breakdown", `${team}  ·  ${c.home} v ${c.away}`, startPage + i, totalPages, { accent, layer: "STATISTICS" });
    const g = grid(top, footerLines(pg, c.footer, team));
    plan.cards.forEach((ps, k) => { const at = g.at(k); drawPlayerCard(pg, ps, at.x, at.y, g.cw, g.ch, accent, c.ko); });
    if (plan.idleSpot) drawIdle(pg, plan.idle, plan.idleSpot.x, plan.idleSpot.y, plan.idleSpot.w, plan.idleSpot.h, accent);
    if (plan.idleOwnPage) drawIdle(pg, plan.idle, 44, top, A4_W - 88, Math.max(idleHeight(pg, plan.idle, A4_W - 88), g.ch), accent);
    readableFooter(pg, c.footer, team);
    return pg.canvas;
  });
}

function drawPlayerCard(pg: A4Page, ps: PlayerStatsFull, x: number, y: number, w: number, h: number, accent: string, ko: string): void {
  const v = playerValues(ps);
  panel(pg, x, y, w, h, accent);
  const S = { num: 52, name: 38, tileLab: 28, val: 46, sub: 28, hero: 68 };
  const num = playerNumberText(ps), name = playerNameText(ps);
  let hx = x + 28;
  hx += pg.text(num, hx, y + 58, { px: S.num, weight: 700, colour: deepColour(accent) }) + 20;
  if (name === num) pg.text("Name not recorded", hx, y + 60, { px: 32, italic: true, colour: pg.p.ink3, maxW: w - (hx - x) - 28, fitMin: 28 });
  else pg.text(name, hx, y + 60, { px: S.name, weight: 700, colour: NAVY, maxW: w - (hx - x) - 28, fitMin: 28 });
  pg.hline(x + 24, x + w - 24, y + 104, pg.p.rule, 2);

  type Mini = { lab: string; val: string; colour?: string };
  const tile = (tx: number, ty: number, tw: number, th: number, title: string, colour: string, minis: Mini[]) => {
    pg.rect(tx, ty, tw, th, pg.p.band);
    pg.rect(tx, ty, 6, th, colour);
    pg.text(title, tx + 20, ty + 30, { px: S.tileLab, weight: 700, colour: deepColour(colour), maxW: tw - 30, fitMin: 28 });
    // Mini-columns sized to their content; spare width shared out (labels never shrink).
    const need = minis.map((m) => Math.max(pg.measure(m.lab, S.sub), pg.measure(m.val, S.val, 700)) + 22);
    const spare = Math.max(0, tw - 20 - need.reduce((q, r) => q + r, 0)) / minis.length;
    let mx = tx + 20;
    const vy = ty + 30 + S.val * 0.5 + 34, ly = ty + th - 26;
    minis.forEach((m, k) => {
      const mw = need[k] + spare;
      pg.text(m.val, mx, vy, { px: S.val, weight: 700, colour: m.colour ?? (m.val === "0" ? pg.p.ink3 : NAVY) });
      pg.text(m.lab, mx, ly, { px: S.sub, colour: pg.p.ink2 });
      mx += mw;
    });
  };
  const net = ps.toWon - ps.toLost;
  const netColour = net > 0 ? pg.p.pos : net < 0 ? pg.p.neg : pg.p.ink3;
  const inner = x + 24, iw = w - 48, gy = 16;
  const top = y + 122, th = (h - 122 - 24 - gy) / 2;
  // Row 1: Score (hero) | Shooting | Recorded
  const w1 = iw * 0.40, w2 = iw * 0.32, w3 = iw - w1 - w2 - 2 * gy;
  pg.rect(inner, top, w1, th, pg.p.band); pg.rect(inner, top, 6, th, DATA.score[0]);
  pg.text("SCORE", inner + 20, top + 30, { px: S.tileLab, weight: 700, colour: deepColour(DATA.score[0]) });
  const sc = splitScore(v.score);
  pg.text(sc.main, inner + 20, top + 96, { px: S.hero, weight: 700, colour: ps.scoreTotal > 0 ? NAVY : pg.p.ink3, maxW: w1 - 36, fitMin: 40 });
  if (sc.pts) pg.text(sc.pts, inner + 20, top + 158, { px: 32, weight: 600, colour: pg.p.ink2, maxW: w1 - 36, fitMin: 28 });
  tile(inner + w1 + gy, top, w2, th, "SHOOTING", DATA.neutral[1], [{ lab: "Shots", val: v.shots }, { lab: "Wides", val: v.wides }]);
  tile(inner + w1 + w2 + 2 * gy, top, w3, th, "RECORDED", DATA.neutral[1], [{ lab: "Actions", val: v.actions }]);
  // Row 2: Turnovers | Kickouts/Puckouts | Frees
  const r2 = top + th + gy, u = (iw - 2 * gy) / 7;
  tile(inner, r2, u * 2.7, th, "TURNOVERS", DATA.toWon[0], [{ lab: "Won", val: v.toWon }, { lab: "Lost", val: v.toLost }, { lab: "Net", val: v.netTo, colour: netColour }]);
  tile(inner + u * 2.7 + gy, r2, u * 2, th, `${ko.toUpperCase()}S`, DATA.koWon[0], [{ lab: "Won", val: v.koWon }, { lab: "Lost", val: v.koLost }]);
  tile(inner + u * 4.7 + 2 * gy, r2, u * 2.3, th, "FREES", DATA.neutral[1], [{ lab: "Won", val: v.freesWon }, { lab: "Conceded", val: v.freesCon }]);
}
