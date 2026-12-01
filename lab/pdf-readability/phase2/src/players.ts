// players.ts — four trial Player Breakdown layouts (EXPERIMENT, not production).
//
// Data: production collectPlayerStats() — no new calculation. Display strings
// for each statistic use production's own formats (see prodValues). The only
// arithmetic here is layout (sizes, positions, pagination, bar lengths).

import type { PlayerStatsFull } from "../../../../src/stats/reviewPdfExport";
import { resolvePlayerDisplayName } from "../../../../src/stats/player-display";
import { C, Page, type FontSpec } from "./kit";

export type Side = "FOR" | "OPP";
export type Ctx = {
  players: PlayerStatsFull[]; home: string; away: string; ko: string;     // "Kickout" | "Puckout"
  attributionNote: boolean; font: FontSpec;
};
export const STAT_KEYS = ["score", "shots", "wides", "toWon", "toLost", "netTo", "koWon", "koLost", "freesWon", "freesCon", "actions"] as const;
export type StatKey = typeof STAT_KEYS[number];

// Production strings (makePlayerPages) — verbatim.
export const NOTE_RECEIVERS = "Player totals include only identified receivers.";
export const NOTE_ATTRIBUTION = "Player stats show only events logged with a selected player.";

export function prodValues(ps: PlayerStatsFull): Record<StatKey, string> {
  const net = ps.toWon - ps.toLost;
  return {
    score: `${ps.goals}-${String(ps.scorePoints).padStart(2, "0")} (${ps.scoreTotal})`,
    shots: String(ps.shots), wides: String(ps.wides),
    toWon: String(ps.toWon), toLost: String(ps.toLost), netTo: net >= 0 ? `+${net}` : String(net),
    koWon: String(ps.koWon), koLost: String(ps.koCon), freesWon: String(ps.freesWon), freesCon: String(ps.freesCon),
    actions: String(ps.actions),
  };
}
const numStr = (ps: PlayerStatsFull) => (ps.number != null ? `#${ps.number}` : "—");
const nameStr = (ps: PlayerStatsFull) => resolvePlayerDisplayName(ps.name, ps.number);
const teamOf = (c: Ctx, s: Side) => (s === "FOR" ? c.home : c.away);
const accentOf = (s: Side) => (s === "FOR" ? C.home : C.away);
const netColour = (ps: PlayerStatsFull) => { const n = ps.toWon - ps.toLost; return n > 0 ? C.pos : n < 0 ? C.neg : C.ink3; };

function recIdentity(pg: Page, ps: PlayerStatsFull) { pg.cov(ps.id, "number", numStr(ps)); pg.cov(ps.id, "name", nameStr(ps)); }
function recNoActions(pg: Page, ps: PlayerStatsFull) { recIdentity(pg, ps); for (const k of STAT_KEYS) pg.cov(ps.id, k, "NO_ACTIONS"); }

function notes(pg: Page, c: Ctx, y: number, x = 40): number {
  pg.text(NOTE_RECEIVERS, x, y, { px: 22, color: C.ink2 });
  if (c.attributionNote) { pg.text(NOTE_ATTRIBUTION, x + pg.measure(NOTE_RECEIVERS, 22) + 28, y, { px: 22, color: C.warn, w: "medium" }); }
  return y + 40;
}

function teamHeader(pg: Page, c: Ctx, side: Side, title: string, idx: string): number {
  return pg.header(title, `${teamOf(c, side)}  ·  ${c.home} v ${c.away}`, idx, accentOf(side));
}

// ─── V1: existing table, improved typography & spacing ───────────────────────
export function v1Table(c: Ctx, name = "v1-table"): Page[] {
  const pages: Page[] = [];
  const cols = [
    { k: "num", h: "#", w: 86, g: "" }, { k: "name", h: "Player", w: 400, g: "" },
    { k: "score", h: "Score", w: 170, g: "SCORING" },
    { k: "shots", h: "Shots", w: 110, g: "SHOOTING" }, { k: "wides", h: "Wides", w: 110, g: "SHOOTING" },
    { k: "toWon", h: "Won", w: 110, g: "TURNOVERS" }, { k: "toLost", h: "Lost", w: 110, g: "TURNOVERS" }, { k: "netTo", h: "Net", w: 110, g: "TURNOVERS" },
    { k: "koWon", h: "Won", w: 120, g: `${c.ko.toUpperCase()}S` }, { k: "koLost", h: "Lost", w: 120, g: `${c.ko.toUpperCase()}S` },
    { k: "freesWon", h: "Won", w: 120, g: "FREES" }, { k: "freesCon", h: "Conceded", w: 134, g: "FREES" },
    { k: "actions", h: "Actions", w: 150, g: "" },
  ];
  const X0 = Math.round((1920 - cols.reduce((a, c2) => a + c2.w, 0)) / 2); const xs: number[] = []; let x = X0; for (const col of cols) { xs.push(x); x += col.w; }
  const X1 = x;
  const ROW_H = 46;
  for (const side of ["FOR", "OPP"] as Side[]) {
    const list = c.players.filter((p) => p.teamSide === side);
    let i = 0;
    while (i < list.length || i === 0) {
      const pg = new Page(c.font, name);
      let y = teamHeader(pg, c, side, "Player Breakdown", "");
      y = notes(pg, c, y + 8);
      // Group header band.
      const gy = y; let gi = 2;
      while (gi < cols.length) {
        const g = cols[gi].g; let gx1 = xs[gi]; let gj = gi;
        while (gj < cols.length && cols[gj].g === g) { gx1 = xs[gj] + cols[gj].w; gj++; }
        if (!g) { gi = gj; continue; }
        pg.rect(xs[gi] + 6, gy, gx1 - xs[gi] - 12, 34, (gi % 2 ? C.band : C.band2));
        pg.text(g, (xs[gi] + gx1) / 2, gy + 17, { px: 19, w: "bold", color: C.ink2, align: "center" });
        gi = gj;
      }
      y = gy + 50;
      cols.forEach((col, ci) => {
        const right = ci >= 2;
        pg.text(col.h, right ? xs[ci] + col.w - 18 : xs[ci] + 10, y, { px: 22, w: "medium", color: C.ink2, align: right ? "right" : "left" });
      });
      y += 26; pg.hline(X0, X1, y, C.ink3, 2); y += 4;
      const maxRows = Math.floor((pg.H - 70 - y) / ROW_H);
      const slice = list.slice(i, i + maxRows);
      slice.forEach((ps, ri) => {
        const top = y + ri * ROW_H; const mid = top + ROW_H / 2;
        if (ri % 2 === 1) pg.rect(X0, top, X1 - X0, ROW_H, C.band);
        recIdentity(pg, ps);
        pg.text(numStr(ps), xs[0] + 10, mid, { px: 24, w: "bold", color: accentOf(side) });
        const none = ps.actions === 0;
        if (!none) for (let ci = 2; ci < cols.length; ci++) if (cols[ci].g !== cols[ci - 1].g) pg.rect(xs[ci], top, 2, ROW_H, C.rule);
        pg.text(nameStr(ps), xs[1] + 10, mid, { px: 26, w: none ? "regular" : "medium", color: none ? C.ink3 : C.ink, maxW: cols[1].w - 20, fitMin: 20 });
        if (none) {
          recNoActions(pg, ps);
          pg.text("No recorded actions", xs[2] + 16, mid, { px: 23, italic: true, color: C.ink3 });
          return;
        }
        const v = prodValues(ps);
        cols.slice(2).forEach((col, k) => {
          const key = col.k as StatKey; const ci = k + 2;
          const colour = key === "netTo" ? netColour(ps) : key === "score" ? (ps.scoreTotal > 0 ? C.ink : C.ink3) : (v[key] === "0" ? C.ink3 : C.ink);
          pg.text(v[key], xs[ci] + col.w - 18, mid, { px: 27, w: key === "score" || key === "netTo" ? "bold" : "medium", color: colour, align: "right" });
          pg.cov(ps.id, key, v[key]);
        });
      });
      pg.hline(X0, X1, y + slice.length * ROW_H, C.rule, 2);
      pg.footer("0 = none recorded for a player with other actions   ·   No recorded actions = the player has no logged events");
      pages.push(pg);
      i += Math.max(1, slice.length);
      if (i >= list.length) break;
    }
  }
  pages.forEach((p, k) => p.text(`Players ${k + 1} / ${pages.length}`, p.W - 40, 52, { px: 24, color: C.ink2, align: "right" }));
  return pages;
}

// ─── V2: categorised tables ───────────────────────────────────────────────────
type Cat = { id: string; title: string; cols: { k: StatKey; h: string }[]; include: (p: PlayerStatsFull) => boolean; sort: (p: PlayerStatsFull) => number };
export function categories(c: Ctx): Cat[] {
  return [
    { id: "scoring", title: "Scoring", cols: [{ k: "score", h: "Score" }], include: (p) => p.scoreTotal > 0, sort: (p) => p.scoreTotal },
    { id: "shooting", title: "Shooting", cols: [{ k: "shots", h: "Shots" }, { k: "wides", h: "Wides" }], include: (p) => p.shots > 0 || p.wides > 0, sort: (p) => p.shots },
    { id: "turnovers", title: "Turnovers", cols: [{ k: "toWon", h: "Won" }, { k: "toLost", h: "Lost" }, { k: "netTo", h: "Net" }], include: (p) => p.toWon > 0 || p.toLost > 0, sort: (p) => p.toWon + p.toLost },
    { id: "kickouts", title: `${c.ko}s`, cols: [{ k: "koWon", h: "Won" }, { k: "koLost", h: "Lost" }], include: (p) => p.koWon > 0 || p.koCon > 0, sort: (p) => p.koWon + p.koCon },
    { id: "frees", title: "Frees", cols: [{ k: "freesWon", h: "Won" }, { k: "freesCon", h: "Conceded" }], include: (p) => p.freesWon > 0 || p.freesCon > 0, sort: (p) => p.freesWon + p.freesCon },
    { id: "involvement", title: "Involvement", cols: [{ k: "actions", h: "Actions" }], include: (p) => p.actions > 0, sort: (p) => p.actions },
  ];
}

function noActionsBlock(pg: Page, c: Ctx, list: PlayerStatsFull[], x: number, y: number, w: number): number {
  const none = list.filter((p) => p.actions === 0);
  if (!none.length) return y;
  pg.text("No recorded actions", x, y, { px: 24, w: "bold", color: C.ink2 });
  y += 36;
  const items = none.map((p) => `${numStr(p)} ${nameStr(p)}`);
  let lx = x;
  for (const [k, s] of items.entries()) {
    const sw = pg.measure(s, 22) + 40;
    if (lx + sw > x + w) { lx = x; y += 32; }
    pg.text(s, lx, y, { px: 22, color: C.ink3 });
    recNoActions(pg, none[k]);
    lx += sw;
  }
  return y + 36;
}

export function v2Categorised(c: Ctx, name = "v2-categorised"): Page[] {
  const pages: Page[] = [];
  const COLS = 3, GAP = 36, X0 = 40, W = (1920 - 80 - GAP * (COLS - 1)) / COLS;
  const ROW_H = 38;
  for (const side of ["FOR", "OPP"] as Side[]) {
    const list = c.players.filter((p) => p.teamSide === side);
    const active = list.filter((p) => p.actions > 0);
    let pg = new Page(c.font, name); let top = notes(pg, c, teamHeader(pg, c, side, "Player Breakdown — by category", "") + 8) + 6;
    let col = 0; let y = top;
    const bottom = () => pg.H - 200;
    const nextCol = () => {
      col++; y = top;
      if (col >= COLS) {
        pg.footer("Each table lists the players with a recorded value in that category, highest first  ·  0 = none recorded");
        pages.push(pg); pg = new Page(c.font, name);
        top = notes(pg, c, teamHeader(pg, c, side, "Player Breakdown — by category (continued)", "") + 8) + 6; col = 0; y = top;
      }
    };
    for (const cat of categories(c)) {
      const rows = active.filter(cat.include).sort((a, b) => cat.sort(b) - cat.sort(a) || (a.number ?? 999) - (b.number ?? 999));
      const others = active.filter((p) => !cat.include(p));
      let start = 0;
      do {
        let room = Math.floor((bottom() - y - 150) / ROW_H);
        const left = Math.max(1, rows.length - start);
        const fresh = Math.floor((bottom() - top - 150) / ROW_H);
        if ((left > room && left <= fresh && y !== top) || room < Math.min(left, 3)) { nextCol(); room = Math.floor((bottom() - y - 150) / ROW_H); }
        const chunk = rows.slice(start, start + room);
        const x = X0 + col * (W + GAP);
        const valW = cat.cols.length >= 3 ? 84 : 112; const nameW = W - valW * cat.cols.length - 16;
        pg.rect(x, y, W, 52, C.band2);
        pg.rect(x, y, 6, 52, accentOf(side));
        pg.text(cat.title + (start > 0 ? " (cont.)" : ""), x + 20, y + 26, { px: 28, w: "bold" });
        cat.cols.forEach((cc, k) => pg.text(cc.h, x + nameW + valW * (k + 1), y + 76, { px: 21, w: "medium", color: C.ink2, align: "right" }));
        let ry = y + 96;
        for (const ps of chunk) {
          const mid = ry + ROW_H / 2; const v = prodValues(ps);
          recIdentity(pg, ps);
          pg.text(numStr(ps), x + 8, mid, { px: 22, w: "bold", color: accentOf(side) });
          pg.text(nameStr(ps), x + 72, mid, { px: 24, w: "medium", maxW: nameW - 70, fitMin: 20 });
          cat.cols.forEach((cc, k) => {
            const colour = cc.k === "netTo" ? netColour(ps) : v[cc.k] === "0" ? C.ink3 : C.ink;
            pg.text(v[cc.k], x + nameW + valW * (k + 1), mid, { px: 27, w: "bold", color: colour, align: "right" });
            pg.cov(ps.id, cc.k, v[cc.k]);
          });
          pg.hline(x, x + W, ry + ROW_H, C.rule);
          ry += ROW_H;
        }
        start += chunk.length;
        if (start >= rows.length) {
          if (!rows.length) { pg.text("None recorded", x + 8, ry + 20, { px: 22, italic: true, color: C.ink3 }); ry += 44; }
          if (others.length) {
            pg.text("All other players with recorded actions: 0", x + 8, ry + 22, { px: 21, italic: true, color: C.ink3 });
            for (const ps of others) for (const cc of cat.cols) pg.cov(ps.id, cc.k, "=0");
            ry += 44;
          }
        }
        y = ry + 28;
      } while (start < rows.length);
    }
    // Players with no recorded actions, once per team, at the foot of the last page.
    noActionsBlock(pg, c, list, X0, pg.H - 170, 1840);
    pg.footer("Each table lists the players with a recorded value in that category, highest first  ·  0 = none recorded");
    pages.push(pg);
  }
  pages.forEach((p, k) => p.text(`Players ${k + 1} / ${pages.length}`, p.W - 40, 52, { px: 24, color: C.ink2, align: "right" }));
  return pages;
}

// ─── V3: player cards (perPage = 4 or 6) ──────────────────────────────────────
export function v3Cards(c: Ctx, perPage: 4 | 6, name = `v3-cards-${perPage}`): Page[] {
  const pages: Page[] = [];
  const cols = perPage === 4 ? 2 : 3; const rows = 2;
  const big = perPage === 4;
  for (const side of ["FOR", "OPP"] as Side[]) {
    const list = c.players.filter((p) => p.teamSide === side);
    const active = list.filter((p) => p.actions > 0);
    const chunks: PlayerStatsFull[][] = [];
    for (let i = 0; i < active.length; i += perPage) chunks.push(active.slice(i, i + perPage));
    if (!chunks.length) chunks.push([]);
    chunks.forEach((chunk, ci) => {
      const pg = new Page(c.font, name);
      const top = notes(pg, c, teamHeader(pg, c, side, "Player Breakdown — player cards", "") + 8) + 4;
      const lastOfTeam = ci === chunks.length - 1;
      const noneCount = list.filter((p) => p.actions === 0).length;
      const reserve = lastOfTeam && noneCount ? 120 : 0;
      const GAP = 28; const X0 = 40;
      const cw = (1840 - GAP * (cols - 1)) / cols;
      const ch = (pg.H - top - 60 - reserve - GAP * (rows - 1)) / rows;
      chunk.forEach((ps, k) => {
        const x = X0 + (k % cols) * (cw + GAP); const y = top + Math.floor(k / cols) * (ch + GAP);
        card(pg, c, ps, side, x, y, cw, ch, big);
      });
      if (lastOfTeam && noneCount) noActionsBlock(pg, c, list, X0, pg.H - 50 - reserve + 20, 1840);
      pg.footer("0 = none recorded for a player with other actions");
      pages.push(pg);
    });
  }
  pages.forEach((p, k) => p.text(`Players ${k + 1} / ${pages.length}`, p.W - 40, 52, { px: 24, color: C.ink2, align: "right" }));
  return pages;
}

function card(pg: Page, c: Ctx, ps: PlayerStatsFull, side: Side, x: number, y: number, w: number, h: number, big: boolean) {
  const v = prodValues(ps);
  pg.rect(x, y, w, h, C.panel);
  pg.ctx.strokeStyle = C.rule; pg.ctx.lineWidth = 2; pg.ctx.strokeRect(x + 1, y + 1, w - 2, h - 2);
  pg.rect(x, y, w, 8, accentOf(side));
  recIdentity(pg, ps);
  const pad = big ? 32 : 24;
  const s = big ? 1.12 : 1;
  pg.text(numStr(ps), x + pad, y + 50 * s, { px: Math.round(30 * s), w: "bold", color: accentOf(side) });
  const nx = x + pad + pg.measure(numStr(ps), Math.round(30 * s), "bold") + 14;
  pg.text(nameStr(ps), nx, y + 50 * s, { px: Math.round(30 * s), w: "bold", maxW: x + w - pad - nx - 150, fitMin: 22 });
  pg.text(`${v.actions} action${ps.actions === 1 ? "" : "s"}`, x + w - pad, y + 50 * s, { px: Math.round(22 * s), w: "medium", color: C.ink2, align: "right" });
  pg.cov(ps.id, "actions", v.actions);
  // Score — the headline figure.
  pg.text("SCORE", x + pad, y + 98 * s, { px: Math.round(19 * s), w: "bold", color: C.ink3 });
  pg.text(v.score, x + pad, y + 146 * s, { px: Math.round(48 * s), w: "bold", color: ps.scoreTotal > 0 ? C.ink : C.ink3 });
  pg.cov(ps.id, "score", v.score);
  const groups: { t: string; items: [string, StatKey][] }[] = [
    { t: "SHOOTING", items: [["Shots", "shots"], ["Wides", "wides"]] },
    { t: "TURNOVERS", items: [["Won", "toWon"], ["Lost", "toLost"], ["Net", "netTo"]] },
    { t: `${c.ko.toUpperCase()}S`, items: [["Won", "koWon"], ["Lost", "koLost"]] },
    { t: "FREES", items: [["Won", "freesWon"], ["Conceded", "freesCon"]] },
  ];
  // Two-by-two grid of category blocks under the score.
  const gx = x + pad, gy = y + 184 * s, gw = (w - pad * 2) / 2;
  const gh = (y + h - pad / 2 - gy) / 2;
  groups.forEach((g, k) => {
    const bx = gx + (k % 2) * gw; const by = gy + Math.floor(k / 2) * gh;
    pg.hline(bx, bx + gw - 16, by, C.rule, 2);
    pg.text(g.t, bx, by + 24 * s, { px: Math.round(19 * s), w: "bold", color: C.ink3 });
    const iw = (gw - 16) / 3;
    if (g.items.every(([, key]) => v[key] === "0" || v[key] === "+0")) {
      pg.text("None recorded", bx, by + 66 * s, { px: Math.round(24 * s), italic: true, color: C.ink3 });
      for (const [, key] of g.items) pg.cov(ps.id, key, "=0");
      return;
    }
    g.items.forEach(([label, key], j) => {
      const ix = bx + j * iw;
      pg.text(label, ix, by + 56 * s, { px: Math.round(20 * s), color: C.ink2 });
      const colour = key === "netTo" ? netColour(ps) : v[key] === "0" ? C.ink3 : C.ink;
      pg.text(v[key], ix, by + 94 * s, { px: Math.round(34 * s), w: "bold", color: colour });
      pg.cov(ps.id, key, v[key]);
    });
  });
}

// ─── V4: visual contribution dashboard + detail table ─────────────────────────
type Chart = { title: string; kind: "single" | "diverging"; a: (p: PlayerStatsFull) => number; b?: (p: PlayerStatsFull) => number;
  aLabel: string; bLabel?: string; fill: [string, string]; fillB?: [string, string]; fmt: (p: PlayerStatsFull) => string };

export function v4Dashboard(c: Ctx, name = "v4-dashboard"): Page[] {
  const dash: Page[] = [];
  const charts: Chart[] = [
    { title: "Scores", kind: "single", a: (p) => p.scoreTotal, aLabel: "points value", fill: [C.score, C.scoreEdge], fmt: (p) => prodValues(p).score },
    { title: "Shots", kind: "single", a: (p) => p.shots, aLabel: "shots", fill: [C.neutral, C.neutralEdge], fmt: (p) => (p.wides > 0 ? `${p.shots} · ${p.wides} wide${p.wides === 1 ? "" : "s"}` : String(p.shots)) },
    { title: "Turnovers", kind: "diverging", a: (p) => p.toWon, b: (p) => p.toLost, aLabel: "won", bLabel: "lost", fill: [C.toWon, C.toWonEdge], fillB: [C.toLost, C.toLostEdge], fmt: (p) => prodValues(p).netTo },
    { title: `${c.ko}s`, kind: "diverging", a: (p) => p.koWon, b: (p) => p.koCon, aLabel: "won", bLabel: "lost", fill: [C.koWon, C.koWonEdge], fillB: [C.koLost, C.koLostEdge], fmt: () => "" },
    { title: "Frees", kind: "diverging", a: (p) => p.freesWon, b: (p) => p.freesCon, aLabel: "won", bLabel: "conceded", fill: [C.neutral, C.neutralEdge], fillB: ["#cbd5e1", C.neutralEdge], fmt: () => "" },
    { title: "Involvement", kind: "single", a: (p) => p.actions, aLabel: "actions", fill: ["#cbd5e1", C.neutralEdge], fmt: (p) => String(p.actions) },
  ];
  for (const side of ["FOR", "OPP"] as Side[]) {
    const list = c.players.filter((p) => p.teamSide === side && p.actions > 0);
    const pg = new Page(c.font, name);
    const top = notes(pg, c, teamHeader(pg, c, side, "Player contributions — at a glance", "") + 8) + 4;
    const COLS = 3, GAP = 36, X0 = 40; const W = (1840 - GAP * (COLS - 1)) / COLS; const H = (pg.H - top - 70 - GAP) / 2;
    charts.forEach((ch, k) => {
      const x = X0 + (k % COLS) * (W + GAP); const y = top + Math.floor(k / COLS) * (H + GAP);
      drawChart(pg, ch, list, side, x, y, W, H);
    });
    pg.footer("Bars show recorded counts; players with none in a chart are not listed in it. Full figures for every player follow in the table.");
    dash.push(pg);
  }
  const table = v1Table(c, name);
  const all = [...dash, ...table];
  all.forEach((p, k) => { p.rect(p.W - 360, 30, 330, 40, C.bg); p.text(`Players ${k + 1} / ${all.length}`, p.W - 40, 52, { px: 24, color: C.ink2, align: "right" }); });
  return all;
}

function drawChart(pg: Page, ch: Chart, list: PlayerStatsFull[], side: Side, x: number, y: number, w: number, h: number) {
  pg.text(ch.title, x, y + 22, { px: 30, w: "bold" });
  const legend = ch.kind === "diverging" ? `${ch.bLabel} ◂  ▸ ${ch.aLabel}` : ch.aLabel;
  pg.text(legend, x + w, y + 22, { px: 21, color: C.ink2, align: "right" });
  const rows = list.filter((p) => ch.a(p) > 0 || (ch.b ? ch.b(p) > 0 : false))
    .sort((p, q) => (ch.a(q) + (ch.b ? ch.b(q) : 0)) - (ch.a(p) + (ch.b ? ch.b(p) : 0)) || (p.number ?? 99) - (q.number ?? 99));
  const top = y + 52; const avail = h - 60;
  if (!rows.length) { pg.text("None recorded", x, top + 30, { px: 22, italic: true, color: C.ink3 }); return; }
  // Fixed readable rows; a chart that cannot show everyone says so (the table below has every player).
  const rh = 36, px = 22; const fit = Math.floor(avail / rh);
  const hidden = rows.length > fit ? rows.length - (fit - 1) : 0;
  if (hidden) { rows.splice(fit - 1); pg.text(`+ ${hidden} more players with smaller counts — see the table`, x, top + (fit - 1) * rh + rh / 2, { px: 21, italic: true, color: C.ink2 }); }
  const labelW = 300; const valW = ch.kind === "diverging" ? 0 : 140;
  const max = Math.max(1, ...rows.map((p) => Math.max(ch.a(p), ch.b ? ch.b(p) : 0)));
  rows.forEach((p, i) => {
    const mid = top + i * rh + rh / 2;
    pg.text(`${numStr(p)} ${nameStr(p)}`, x, mid, { px, w: "medium", maxW: labelW - 10, fitMin: 18 });
    const bh = Math.max(10, rh * 0.62);
    if (ch.kind === "single") {
      const span = w - labelW - valW; const len = (ch.a(p) / max) * span;
      pg.bar(x + labelW, mid - bh / 2, len, bh, ch.fill[0], ch.fill[1]);
      pg.text(ch.fmt(p), x + labelW + len + 10, mid, { px, w: "bold" });
    } else {
      const span = (w - labelW - 120) / 2; const cx = x + labelW + 60 + span;
      const la = (ch.a(p) / max) * span; const lb = ((ch.b ? ch.b(p) : 0) / max) * span;
      pg.bar(cx, mid - bh / 2, la, bh, ch.fill[0], ch.fill[1]);
      pg.bar(cx - lb, mid - bh / 2, lb, bh, ch.fillB![0], ch.fillB![1]);
      if (ch.a(p) > 0) pg.text(String(ch.a(p)), cx + la + 8, mid, { px, w: "bold" });
      if (ch.b && ch.b(p) > 0) pg.text(String(ch.b(p)), cx - lb - 8, mid, { px, w: "bold", align: "right" });
      pg.ctx.fillStyle = C.ink3; pg.ctx.fillRect(cx - 1, mid - rh / 2, 2, rh);
    }
  });
}

/** Every production statistic per player, for the completeness check. */
export function playerIndex(c: Ctx) {
  return c.players.map((ps) => ({ id: ps.id, side: ps.teamSide, number: numStr(ps), name: nameStr(ps), actions: ps.actions, values: ps.actions === 0 ? null : prodValues(ps) }));
}
