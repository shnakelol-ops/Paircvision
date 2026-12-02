// proto.ts — Checkpoint 0 presentation prototypes (EXPERIMENT, lab only; not imported by the app).
//
// Every figure drawn here is either a production display string (Player Breakdown `values()`
// format, copied unchanged), a captured event field, an item from the production
// deriveMatchSwingColumns(), or a label/value pair that the production page drew (read from its
// export ledger). No statistic is calculated here; bar lengths are proportions of those figures.
import { A4Page, A4_H, A4_W } from "../../../../src/stats/pdf-a4/kit";
import { DATA, LIGHT } from "../../../../src/stats/pdf-a4/palette";
import type { PlayerStatsFull } from "../../../../src/stats/reviewPdfExport";
import { resolvePlayerDisplayName } from "../../../../src/stats/player-display";

// ── Type scale (canvas px on the 1920 px-wide A4 landscape page) ─────────────
// Phone held sideways, PDF fitted to width (≈ 844–915 CSS px): × 0.44–0.48.
export const T = { title: 56, subtitle: 30, section: 34, hero: 120, heroLabel: 28, label: 30, value: 42, anno: 28, legend: 28, note: 28, min: 28 };

export type Rec = { t: string; x: number; y: number; px: number; font: string; align: string; base: string; w: number; narrowed: boolean };

/** Portrait A4 at 1.43×: 28 px layout text lands at 40 px on the 1358 px-wide portrait page, i.e. the same
 *  on-screen size upright (× 0.287) as 28 px landscape text sideways (× 0.44). */
export const PORTRAIT_K = 1358 / 950;
export class PPage extends A4Page {
  rec: Rec[] = [];
  meta: Record<string, unknown>[] = [];
  W: number; H: number;
  /** Drawing scale: 1, or PORTRAIT_K for "portraitXL" (portrait A4 canvas; layout units on a 950 × 1343 page). */
  k = 1;
  constructor(name: string, orient: "landscape" | "portrait" | "portraitXL" = "landscape") {
    super("light", name);
    const port = orient !== "landscape";
    this.W = port ? A4_H : A4_W; this.H = port ? A4_W : A4_H;
    if (port) { this.canvas.width = this.W; this.canvas.height = this.H; this.rect(0, 0, this.W, this.H, this.p.bg); }
    if (orient === "portraitXL") { this.k = PORTRAIT_K; this.ctx.setTransform(this.k, 0, 0, this.k, 0, 0); this.W = A4_H / this.k; this.H = A4_W / this.k; }
    const c = this.ctx; const orig = c.fillText.bind(c);
    c.fillText = (t: string, x: number, y: number, mw?: number) => {
      const px = +(/(\d+(?:\.\d+)?)px/.exec(c.font)?.[1] ?? 0);
      const nat = c.measureText(t).width; const k = this.k;
      // Recorded in canvas pixels (what the PDF page holds), whatever the drawing scale.
      this.rec.push({ t, x: x * k, y: y * k, px: px * k, font: c.font, align: c.textAlign, base: c.textBaseline, w: Math.min(nat, mw ?? Infinity) * k, narrowed: mw !== undefined && nat > mw + 0.5 });
      mw === undefined ? orig(t, x, y) : orig(t, x, y, mw);
    };
  }
  head(title: string, subtitle: string, pageNum: number, total: number, o: { accent?: string; layer?: string } = {}): number {
    const g = this.ctx.createLinearGradient(0, 0, this.W, 0);
    g.addColorStop(0, "#7dd3fc"); g.addColorStop(1, "#a78bfa");
    this.ctx.fillStyle = g; this.ctx.fillRect(0, 0, this.W, 10);
    const tx = o.accent ? 70 : 44;
    if (o.accent) this.rect(44, 24, 10, 96, o.accent);
    // Title and subtitle wrap rather than narrow; the header grows when they need more lines.
    const layerTxt = o.layer ? `${o.layer}  ·  PáircVision` : "PáircVision";
    const rw = this.measure(layerTxt, 28, 600) + 40;
    const wrapAt = (t: string, px: number, w: number, wt: 400 | 700) => { const out: string[] = []; let line = ""; for (const wd of t.split(" ")) { const c = line ? `${line} ${wd}` : wd; if (line && this.measure(c, px, wt) > w) { out.push(line); line = wd; } else line = c; } if (line) out.push(line); return out; };
    const tl = wrapAt(title, T.title, this.W - 44 - 200 - tx, 700);
    tl.forEach((l, i) => this.text(l, tx, 52 + i * 64, { px: T.title, weight: 700 }));
    let sy = 104 + (tl.length - 1) * 64;
    const sl = wrapAt(subtitle, T.subtitle, sy > 104 ? this.W - 44 - tx : this.W - 44 - rw - tx, 400);
    sl.forEach((l, i) => this.text(l, tx, sy + i * 38, { px: T.subtitle, colour: this.p.ink2 }));
    sy += (sl.length - 1) * 38;
    this.text(`${pageNum} / ${total}`, this.W - 44, 52, { px: 30, weight: 600, colour: this.p.ink2, align: "right" });
    this.text(layerTxt, this.W - 44, 104, { px: 28, weight: 600, colour: this.p.ink3, align: "right" });
    if (o.accent && sy > 104) this.rect(44, 24, 10, sy - 8, o.accent);
    this.hline(44, this.W - 44, sy + 36, this.p.rule, 2);
    return sy + 60;
  }
  foot(left: string, right?: string): void {
    // A long left note takes two lines rather than being narrowed.
    if (left) {
      const lw = this.W - 88 - (right ? this.measure(right, T.note) + 40 : 0);
      const lines = (() => { const out: string[] = []; let line = ""; for (const w of left.split(" ")) { const t = line ? `${line} ${w}` : w; if (line && this.measure(t, T.note) > lw) { out.push(line); line = w; } else line = t; } if (line) out.push(line); return out; })();
      lines.forEach((l, i) => this.text(l, 44, this.H - 34 - (lines.length - 1 - i) * 34, { px: T.note, colour: this.p.ink3 }));
    }
    if (right) this.text(right, this.W - 44, this.H - 34, { px: T.note, colour: this.p.ink3, align: "right" });
  }
  card(x: number, y: number, w: number, h: number, accent?: string): void {
    this.rect(x, y, w, h, this.p.panel); this.outline(x, y, w, h, this.p.rule, 2);
    if (accent) this.rect(x, y, w, 8, accent);
  }
}

const DEEP: Record<string, string> = { "#22d3ee": "#0e7490", "#fb7185": "#be123c", "#a78bfa": "#6d28d9", "#f97316": "#c2410c", "#4ade80": "#15803d", "#16a34a": "#166534", "#fbbf24": "#92400e", "#ef4444": "#b91c1c", "#94a3b8": "#475569" };
export const deep = (c: string) => DEEP[c] ?? c;
export const NAVY = "#0F172A";

// ═══════════════════════════════════════════════════════════════════════════
// 1. Player Cards (4 or 6 per landscape page)
// ═══════════════════════════════════════════════════════════════════════════
const STAT_KEYS = ["score", "shots", "wides", "toWon", "toLost", "netTo", "koWon", "koLost", "freesWon", "freesCon", "actions"] as const;
type StatKey = typeof STAT_KEYS[number];
/** Copied unchanged from src/stats/pdf-a4/pages.ts values() — the production Player Breakdown strings. */
export function values(ps: PlayerStatsFull): Record<StatKey, string> {
  const net = ps.toWon - ps.toLost;
  return {
    score: `${ps.goals}-${String(ps.scorePoints).padStart(2, "0")} (${ps.scoreTotal})`,
    shots: String(ps.shots), wides: String(ps.wides), toWon: String(ps.toWon), toLost: String(ps.toLost),
    netTo: net >= 0 ? `+${net}` : String(net), koWon: String(ps.koWon), koLost: String(ps.koCon),
    freesWon: String(ps.freesWon), freesCon: String(ps.freesCon), actions: String(ps.actions),
  };
}
export type CardCtx = { players: PlayerStatsFull[]; home: string; away: string; ko: string; attributionNote: boolean };

export function playerCards(c: CardCtx, perPage: 2 | 4 | 6, compactNoAction: boolean): PPage[] {
  const pages: PPage[] = [];
  const total = () => 0;
  for (const side of ["FOR", "OPP"] as const) {
    const list = c.players.filter((p) => p.teamSide === side);
    if (!list.length) continue;
    const team = side === "FOR" ? c.home : c.away;
    const accent = side === "FOR" ? LIGHT.home : LIGHT.away;
    const active = compactNoAction ? list.filter((p) => p.actions > 0) : list;
    const idle = compactNoAction ? list.filter((p) => p.actions === 0) : [];
    const cols = perPage === 2 ? 1 : perPage === 4 ? 2 : 3, rows = 2, gap = 28;
    const orient = perPage === 2 ? "portraitXL" as const : "landscape" as const;
    let i = 0;
    while (i < active.length || (i === 0 && idle.length)) {
      const pg = new PPage(`Player Cards ${perPage}`, orient);
      const top = pg.head("Player Cards", `${team}  ·  ${c.home} v ${c.away}`, 0, 0, { accent, layer: "STATISTICS" });
      const slice = active.slice(i, i + perPage);
      const lastPage = i + perPage >= active.length;
      // Compact no-action panel takes the free slots on the team's last page (or its own page).
      const slots = slice.length;
      const cw = (pg.W - 88 - gap * (cols - 1)) / cols, ch = (pg.H - top - 96 - gap) / rows;
      slice.forEach((ps, k) => {
        const x = 44 + (k % cols) * (cw + gap), y = top + Math.floor(k / cols) * (ch + gap);
        drawCard(pg, ps, x, y, cw, ch, accent, c.ko, perPage === 6 ? 6 : 4);
      });
      // Compact panel: the empty slots of the last row on the team's last page, if every chip fits; otherwise its own page.
      let idleDone = false;
      if (lastPage && idle.length && slots < cols * rows) {
        const r = slots <= cols ? 1 : 1, k0 = slots <= cols ? 0 : slots - cols;
        const ix = 44 + k0 * (cw + gap), iy = top + (cols === 1 ? slots : r) * (ch + gap), iw = (cols - k0) * (cw + gap) - gap;
        if (idleHeight(pg, idle, iw) <= ch) { drawIdle(pg, idle, ix, iy, iw, ch, accent); idleDone = true; }
      }
      pg.foot(c.attributionNote ? "Player figures include only events logged with a selected player  ·  team totals include every event" : "Player figures include only events logged with a selected player", `${team}`);
      pages.push(pg);
      i += perPage;
      if (i >= active.length && lastPage && idle.length && !idleDone) {
        const pg2 = new PPage(`Player Cards ${perPage}`, orient);
        const t2 = pg2.head("Player Cards", `${team}  ·  ${c.home} v ${c.away}`, 0, 0, { accent, layer: "STATISTICS" });
        drawIdle(pg2, idle, 44, t2, pg2.W - 88, Math.max(idleHeight(pg2, idle, pg2.W - 88), ch), accent);
        pg2.foot("Player figures include only events logged with a selected player", team);
        pages.push(pg2);
      }
      if (!active.length) break;
    }
  }
  void total;
  return pages;
}

export function drawCard(pg: PPage, ps: PlayerStatsFull, x: number, y: number, w: number, h: number, accent: string, ko: string, per: 4 | 6): void {
  const v = values(ps); const none = ps.actions === 0;
  pg.card(x, y, w, h, accent);
  const S = per === 4 ? { num: 52, name: 38, tileLab: 28, val: 46, sub: 28, hero: 68 } : { num: 46, name: 32, tileLab: 28, val: 40, sub: 28, hero: 60 };
  const num = ps.number != null ? `#${ps.number}` : "—";
  const name = resolvePlayerDisplayName(ps.name, ps.number);
  let hx = x + 28;
  hx += pg.text(num, hx, y + 58, { px: S.num, weight: 700, colour: accent }) + 20;
  if (name === num) pg.text("Name not recorded", hx, y + 60, { px: Math.max(28, S.name - 6), italic: true, colour: pg.p.ink3, maxW: w - (hx - x) - 28 });
  else pg.text(name, hx, y + 60, { px: S.name, weight: 700, colour: NAVY, maxW: w - (hx - x) - 28, fitMin: S.name });
  pg.hline(x + 24, x + w - 24, y + 104, pg.p.rule, 2);
  if (none) {
    pg.text("No recorded actions", x + w / 2, y + h / 2, { px: 34, weight: 600, colour: pg.p.ink2, align: "center" });
    pg.para("No events were logged with this player selected. This does not mean the player was not involved.", x + 40, y + h / 2 + 56, w - 80, 38, { px: 28, colour: pg.p.ink3 });
    return;
  }
  // Tiles: group title, then mini-columns (label above value).
  type Mini = { lab: string; val: string; colour?: string };
  const tile = (tx: number, ty: number, tw: number, th: number, title: string, colour: string, minis: Mini[]) => {
    pg.rect(tx, ty, tw, th, pg.p.band);
    pg.rect(tx, ty, 6, th, colour);
    pg.text(title, tx + 20, ty + (per === 4 ? 30 : 26), { px: S.tileLab, weight: 700, colour: deep(colour), maxW: tw - 30 });
    // Mini-columns sized to their content, spare width shared out (labels never shrink).
    const need = minis.map((m) => Math.max(pg.measure(m.lab, S.sub), pg.measure(m.val, S.val, 700)) + 22);
    const spare = Math.max(0, tw - 20 - need.reduce((q, r) => q + r, 0)) / minis.length;
    let mx = tx + 20;
    const vy = per === 4 ? ty + 30 + S.val * 0.5 + 34 : ty + 68, ly = ty + th - (per === 4 ? 26 : 18);
    minis.forEach((m, k) => {
      const mw = need[k] + spare;
      pg.text(m.val, mx, vy, { px: S.val, weight: 700, colour: m.colour ?? (m.val === "0" ? pg.p.ink3 : NAVY) });
      pg.text(m.lab, mx, ly, { px: S.sub, colour: pg.p.ink2, maxW: mw - 6 });
      mx += mw;
    });
  };
  const net = ps.toWon - ps.toLost;
  const netColour = net > 0 ? pg.p.pos : net < 0 ? pg.p.neg : pg.p.ink3;
  const inner = x + 24, iw = w - 48, gy = 16;
  // Score "G-PP (T)" from production values(): the G-PP part is the hero; "(T)" is drawn smaller, never squeezed.
  const scoreHero = (sx: number, sy: number, maxW: number, paren: "below" | "right") => {
    const m = /^(.*?)\s*(\(.*\))$/.exec(v.score); const main = m ? m[1] : v.score, tot = m ? m[2] : "";
    const col = ps.scoreTotal > 0 ? NAVY : pg.p.ink3;
    pg.text(main, sx, sy, { px: S.hero, weight: 700, colour: col, maxW });
    if (!tot) return;
    // Approved notation: "2-03 (9 pts)" — the production total, with its unit.
    const n = tot.slice(1, -1); const pts = `(${n} ${n === "1" ? "pt" : "pts"})`;
    if (paren === "below") pg.text(pts, sx, sy + 62, { px: 32, weight: 600, colour: pg.p.ink2, maxW });
    else { pg.ctx.font = `700 ${S.hero}px "PV Inter"`; const mw = pg.ctx.measureText(main).width; pg.text(pts, sx + mw + 14, sy + 6, { px: 32, weight: 600, colour: pg.p.ink2, maxW: maxW - mw - 14 }); }
  };
  const top = y + 122, th = (h - 122 - 24 - gy) / 2;
  if (per === 4) {
    // Row 1: Score (hero) | Shooting | Recorded Actions
    const w1 = iw * 0.40, w2 = iw * 0.32, w3 = iw - w1 - w2 - 2 * gy;
    pg.rect(inner, top, w1, th, pg.p.band); pg.rect(inner, top, 6, th, DATA.score[0]);
    pg.text("SCORE", inner + 20, top + 30, { px: S.tileLab, weight: 700, colour: deep(DATA.score[0]) });
    scoreHero(inner + 20, top + 96, w1 - 36, "below");   // anchored under the SCORE label
    tile(inner + w1 + gy, top, w2, th, "SHOOTING", DATA.neutral[1], [{ lab: "Shots", val: v.shots }, { lab: "Wides", val: v.wides }]);
    tile(inner + w1 + w2 + 2 * gy, top, w3, th, "RECORDED", DATA.neutral[1], [{ lab: "Actions", val: v.actions }]);
    // Row 2: Turnovers | Kickouts | Frees
    const r2 = top + th + gy, u = (iw - 2 * gy) / 7;
    tile(inner, r2, u * 2.7, th, "TURNOVERS", DATA.toWon[0], [{ lab: "Won", val: v.toWon }, { lab: "Lost", val: v.toLost }, { lab: "Net", val: v.netTo, colour: netColour }]);
    tile(inner + u * 2.7 + gy, r2, u * 2, th, `${ko.toUpperCase()}S`, DATA.koWon[0], [{ lab: "Won", val: v.koWon }, { lab: "Lost", val: v.koLost }]);
    tile(inner + u * 4.7 + 2 * gy, r2, u * 2.3, th, "FREES", DATA.neutral[1], [{ lab: "Won", val: v.freesWon }, { lab: "Conceded", val: v.freesCon }]);
  } else {
    const th3 = (h - 122 - 24 - 2 * gy) / 3, hw = (iw - gy) / 2;
    pg.rect(inner, top, hw, th3, pg.p.band); pg.rect(inner, top, 6, th3, DATA.score[0]);
    pg.text("SCORE", inner + 20, top + 28, { px: S.tileLab, weight: 700, colour: deep(DATA.score[0]) });
    scoreHero(inner + 20, top + th3 - 40, hw - 36, "right");
    tile(inner + hw + gy, top, hw, th3, "RECORDED", DATA.neutral[1], [{ lab: "Actions", val: v.actions }]);
    const r2 = top + th3 + gy, r3 = r2 + th3 + gy, wa = iw * 0.54, wb = iw - wa - gy;
    tile(inner, r2, hw, th3, "SHOOTING", DATA.neutral[1], [{ lab: "Shots", val: v.shots }, { lab: "Wides", val: v.wides }]);
    tile(inner + hw + gy, r2, hw, th3, `${ko.toUpperCase()}S`, DATA.koWon[0], [{ lab: "Won", val: v.koWon }, { lab: "Lost", val: v.koLost }]);
    tile(inner, r3, wa, th3, "TURNOVERS", DATA.toWon[0], [{ lab: "Won", val: v.toWon }, { lab: "Lost", val: v.toLost }, { lab: "Net", val: v.netTo, colour: netColour }]);
    tile(inner + wa + gy, r3, wb, th3, "FREES", DATA.neutral[1], [{ lab: "Won", val: v.freesWon }, { lab: "Conceded", val: v.freesCon }]);
  }
}

const IDLE_NOTE = "No events were logged with these players selected. This does not mean they were not involved. Every figure for them is “—”.";
function idleChips(pg: PPage, idle: PlayerStatsFull[], x: number, w: number, y0: number, draw: boolean): number {
  let cx = x + 28, cy = y0;
  for (const ps of idle) {
    const num = ps.number != null ? `#${ps.number}` : "—";
    const name = resolvePlayerDisplayName(ps.name, ps.number);
    const label = name === num ? num : `${num} ${name}`;
    const lw = pg.measure(label, 30, 500) + 44;
    if (cx + lw > x + w - 28 && cx > x + 28) { cx = x + 28; cy += 54; }
    if (draw) { pg.rect(cx, cy - 22, lw - 12, 44, pg.p.band2); pg.text(label, cx + 16, cy, { px: 30, weight: 500, colour: pg.p.ink2 }); }
    cx += lw;
  }
  return cy + 22;
}
/** Height the panel needs: heading, wrapped note, every chip (nothing is ever cut). */
export function idleHeight(pg: PPage, idle: PlayerStatsFull[], w: number): number {
  const noteLines = wrap(pg, IDLE_NOTE, 28, w - 56).length;
  return idleChips(pg, idle, 0, w, 100 + noteLines * 38 + 34, false) + 28;
}
export function drawIdle(pg: PPage, idle: PlayerStatsFull[], x: number, y: number, w: number, h: number, accent: string): void {
  pg.card(x, y, w, h, accent);
  pg.text("No recorded actions", x + 28, y + 52, { px: 34, weight: 700, colour: NAVY });
  const noteLines = wrap(pg, IDLE_NOTE, 28, w - 56);
  noteLines.forEach((l, k) => pg.text(l, x + 28, y + 100 + k * 38, { px: 28, colour: pg.p.ink2 }));
  idleChips(pg, idle, x, w, y + 100 + noteLines.length * 38 + 34, true);
}

// ═══════════════════════════════════════════════════════════════════════════
// 2. Match Event Timeline
// ═══════════════════════════════════════════════════════════════════════════
export type TLRow =
  | { k: "event"; period: "1H" | "2H"; clock: string | null; team: string; side: "FOR" | "OPP"; type: string; colour: string; player: string; detail: string; id: string }
  | { k: "swing"; period: "1H" | "2H"; clock: string; text: string; tag: string; side: "FOR" | "OPP" | null };

export function timeline(rows: TLRow[], o: { home: string; away: string; orient: "landscape" | "portrait" | "portraitXL"; footer: string }): PPage[] {
  const pages: PPage[] = [];
  const portrait = o.orient !== "landscape";
  const ROW = o.orient === "portrait" ? 92 : 80;
  const cols = portrait ? 1 : 2;
  let pg: PPage | null = null; let col = 0; let y = 0; let top = 0; let curPeriod = ""; let colX = 0; let colW = 0;
  const newPage = () => {
    pg = new PPage("Match Event Timeline", o.orient);
    top = pg.head("Match Event Timeline", `${o.home} v ${o.away}`, 0, 0, { layer: "REFERENCE" });
    pages.push(pg); col = 0; startCol();
  };
  const startCol = () => {
    colW = ((pg as PPage).W - 88 - 40 * (cols - 1)) / cols; colX = 44 + col * (colW + 40); y = top;
  };
  const periodHead = (p: string, cont: boolean) => {
    const P = pg as PPage;
    P.rect(colX, y, colW, 50, NAVY);
    P.text(`${p === "1H" ? "FIRST HALF" : "SECOND HALF"}${cont ? " (continued)" : ""}`, colX + 18, y + 25, { px: 28, weight: 700, colour: "#FFFFFF" });
    y += 62;
  };
  const room = () => (pg as PPage).H - (o.orient === "landscape" ? 80 : 120) - y;
  for (const r of rows) {
    if (!pg) newPage();
    const needHead = r.period !== curPeriod;
    if (room() < ROW + (needHead ? 62 : 0)) {
      col++; if (col >= cols) newPage(); else startCol();
      periodHead(r.period, !needHead);
    } else if (y === top) periodHead(r.period, !needHead && curPeriod !== "");
    if (needHead && y !== top + 62) periodHead(r.period, false);
    curPeriod = r.period;
    const P = pg as unknown as PPage;
    if (r.k === "swing") {
      const c = r.side === "FOR" ? LIGHT.home : r.side === "OPP" ? LIGHT.away : "#B45309";
      P.meta.push({ swing: r.text, tag: r.tag, period: r.period, clock: r.clock });
      P.rect(colX, y + 4, colW, ROW - 8, "#FFFBEB"); P.rect(colX, y + 4, 8, ROW - 8, c);
      P.text(r.clock, colX + 22, y + 26, { px: 28, weight: 700, colour: "#92400E" });
      P.text(r.tag, colX + colW - 16, y + 26, { px: 28, weight: 700, colour: "#92400E", align: "right" });
      P.text(r.text, colX + 22, y + ROW - 22, { px: 28, weight: 600, colour: NAVY, maxW: colW - 40 });
    } else {
      P.meta.push({ id: r.id, period: r.period, clock: r.clock });
      P.rect(colX, y + 6, 8, ROW - 12, r.colour);
      const tw = P.text(r.clock ?? "--:--", colX + 22, y + 26, { px: 32, weight: 700, colour: r.clock ? NAVY : P.p.ink3 });
      const ty = P.text(r.type, colX + 22 + Math.max(tw, 96) + 18, y + 26, { px: 32, weight: 700, colour: deep(r.colour) });
      if (r.detail) P.text(r.detail, colX + 22 + Math.max(tw, 96) + 18 + ty + 16, y + 28, { px: 28, colour: P.p.ink2, maxW: colW - (Math.max(tw, 96) + ty + 90) });
      const tc = r.side === "FOR" ? LIGHT.home : LIGHT.away;
      const nw = P.text(r.team, colX + 22, y + ROW - 20, { px: 28, weight: 700, colour: tc });
      if (r.player) P.text(r.player, colX + 22 + nw + 18, y + ROW - 20, { px: 28, colour: P.p.ink, maxW: colW - nw - 60 });
      if (!r.clock) P.text("time not recorded", colX + colW - 16, y + ROW - 20, { px: 28, italic: true, colour: P.p.ink3, align: "right" });
    }
    P.hline(colX, colX + colW, y + ROW, P.p.rule, 1);
    y += ROW;
  }
  pages.forEach((p) => p.foot(o.footer));
  return pages;
}

// ═══════════════════════════════════════════════════════════════════════════
// 3. Chain / intelligence pages from production label–value pairs
// ═══════════════════════════════════════════════════════════════════════════
export type Pair = { col: number; y: number; label: string; value: string | null; x?: number };
export type Section = { title: string; rows: Pair[] };
export class Pairs {
  used = new Set<Pair>();
  constructor(public list: Pair[]) {}
  /** Unused figures grouped under the production section header above them (same column). */
  sections(): Section[] {
    const heads = this.list.filter((p) => p.value == null && p.label === p.label.toUpperCase() && /[A-Z]/.test(p.label));
    const out: Section[] = [];
    const byKey = new Map<Pair | null, Section>();
    for (const p of this.rest().sort((a, b) => a.col - b.col || a.y - b.y)) {
      const h = heads.filter((q) => q.col === p.col && q.y < p.y).sort((a, b) => b.y - a.y)[0] ?? null;
      let s = byKey.get(h);
      if (!s) { s = { title: h ? h.label : "Other figures", rows: [] }; byKey.set(h, s); out.push(s); }
      s.rows.push(p); this.used.add(p);
    }
    return out;
  }
  /** value for an exact label in a column (first match); marks it used. */
  get(label: string, col?: number): string {
    const p = this.list.find((q) => q.label === label && (col == null || q.col === col) && !this.used.has(q));
    if (!p) return "—";
    this.used.add(p); return p.value ?? "—";
  }
  peek(label: string, col?: number): string { return this.list.find((q) => q.label === label && (col == null || q.col === col))?.value ?? "—"; }
  rest(): Pair[] { return this.list.filter((p) => !this.used.has(p) && p.value != null); }
}
export const leadNum = (s: string) => { const m = /^-?\d+/.exec(s); return m ? +m[0] : 0; };
export const pctIn = (s: string) => { const m = /\((\d+)%\)/.exec(s); return m ? m[1] + "%" : ""; };

export function hbar(pg: PPage, x: number, y: number, w: number, label: string, value: string, frac: number, colour: string, labW = 360): void {
  pg.text(label, x, y, { px: T.label, colour: pg.p.ink, maxW: labW - 16 });
  const bx = x + labW, bw = w - labW - 190;
  pg.rect(bx, y - 16, bw, 32, pg.p.band2);
  if (frac > 0) pg.bar(bx, y - 16, Math.max(6, bw * Math.min(1, frac)), 32, colour, deep(colour));
  pg.text(value, x + w, y, { px: 36, weight: 700, colour: NAVY, align: "right" });
}

export function stacked(pg: PPage, x: number, y: number, w: number, parts: { n: number; pct: string; label: string; colour: string }[], total: number): number {
  let bx = x; const H = 56;
  parts.forEach((p) => {
    const pw = total > 0 ? (w * p.n) / total : 0;
    if (pw > 0) { pg.rect(bx, y, pw, H, p.colour); pg.outline(bx, y, pw, H, "#FFFFFF", 3); }
    bx += pw;
  });
  let ly = y + H + 44;
  parts.forEach((p) => {
    pg.rect(x, ly - 14, 28, 28, p.colour);
    pg.text(p.label, x + 44, ly, { px: T.label, colour: pg.p.ink, maxW: w - 300 });
    pg.text(`${p.n} of ${total}${p.pct ? `  ·  ${p.pct}` : ""}`, x + w, ly, { px: 32, weight: 700, colour: NAVY, align: "right" });
    ly += 48;
  });
  return ly;
}

function observation(pg: PPage, x: number, y: number, w: number, text: string, accent: string): number {
  const h = 92;
  pg.rect(x, y, w, h, "#F5F3FF"); pg.rect(x, y, 10, h, accent);
  pg.text("KEY FACT", x + 30, y + 26, { px: 28, weight: 700, colour: deep(accent) });
  pg.text(text, x + 30, y + 64, { px: 32, weight: 700, colour: NAVY, maxW: w - 60 });
  return y + h;
}

/** Wrapped label lines at px within w (never narrowed). */
export function wrap(pg: PPage, s: string, px: number, w: number, weight: 400 | 500 | 600 | 700 = 400): string[] {
  const out: string[] = []; let line = "";
  for (const word of s.split(/\s+/)) {
    const t = line ? `${line} ${word}` : word;
    if (line && pg.measure(t, px, weight) > w) { out.push(line); line = word; } else line = t;
  }
  if (line) out.push(line);
  return out;
}

/** Production sections as cards in balanced columns; every row shown, labels wrap instead of shrinking. */
export function sectionCards(pg: PPage, secs: Section[], x: number, y0: number, w: number, nCols: number, home: string, away: string, accent: string): number {
  const gap = 28, cw = (w - gap * (nCols - 1)) / nCols;
  const colY = Array(nCols).fill(y0);
  const VW = 230;
  for (const s of secs) {
    // measure
    const rows = s.rows.map((r) => {
      const share = r.label.startsWith(home) && (r.value ?? "").endsWith(away);
      const vw = pg.measure(r.value ?? "", 32, 700) + 16;
      const own = vw > VW && vw > (cw - 60) / 2;          // long value: its own right-aligned line(s) under the label
      const vlines = own ? wrap(pg, r.value ?? "", 32, cw - 60, 700) : [r.value ?? ""];
      const lines = share ? [] : wrap(pg, r.label || "(unlabelled figure)", T.anno, cw - 60 - (own ? 0 : Math.max(VW, vw)));
      return { r, share, own, vlines, lines: own ? [...lines, ...vlines.map(() => "")] : lines };
    });
    const tl = wrap(pg, s.title, 28, cw - 60, 700), th = 72 + (tl.length - 1) * 34;
    const h = th + rows.reduce((n, q) => n + (q.share ? 92 : Math.max(1, q.lines.length) * 36 + 16), 0) + 12;
    const c = colY.indexOf(Math.min(...colY)); const cx = x + c * (cw + gap); let cy = colY[c];
    pg.card(cx, cy, cw, h); pg.rect(cx, cy, 8, h, accent);
    tl.forEach((l, k) => pg.text(l, cx + 30, cy + 40 + k * 34, { px: 28, weight: 700, colour: deep(accent) }));
    cy += th;
    rows.forEach((q, i) => {
      if (q.share) {
        const lp = q.r.label.slice(home.length).trim(), rp = (q.r.value ?? "").slice(0, -away.length).trim();
        const f = Math.max(0, Math.min(1, leadNum(lp) / Math.max(1, leadNum(lp) + leadNum(rp))));
        const bw = cw - 60;
        pg.text(`${home} ${lp}`, cx + 30, cy + 16, { px: 28, weight: 700, colour: LIGHT.home });
        pg.text(`${rp} ${away}`, cx + 30 + bw, cy + 16, { px: 28, weight: 700, colour: LIGHT.away, align: "right" });
        pg.rect(cx + 30, cy + 40, bw * f, 28, DATA.toWon[0]); pg.rect(cx + 30 + bw * f, cy + 40, bw * (1 - f), 28, DATA.toLost[0]);
        cy += 92; return;
      }
      const rh = Math.max(1, q.lines.length) * 36 + 16;
      if (i % 2 === 1) pg.rect(cx + 18, cy, cw - 36, rh, pg.p.band);
      q.lines.forEach((l, k) => pg.text(l, cx + 30, cy + 26 + k * 36, { px: T.anno, colour: pg.p.ink }));
      const v0 = q.own ? q.lines.length - q.vlines.length : 0;
      q.vlines.forEach((vl, k) => pg.text(vl, cx + cw - 30, cy + 26 + (v0 + k) * 36, { px: 32, weight: 700, colour: NAVY, align: "right" }));
      cy += rh;
    });
    colY[c] = cy + 12 + gap;
  }
  return Math.max(...colY);
}

const tags = ["Tackle / Press", "Swarm / Intercept", "Opposition slack pass", "Opposition unforced error"];
export function turnoverTeamPanel(pg: PPage, P: Pairs, col: number, team: string, x: number, top: number, W: number, H: number, accent: string, tight = false): { won: string; noShot: string } {
  const won = P.get("Turnovers won / gained", col), score = P.get("→ Origin score", col), shotNo = P.get("→ Shot / wide, no score", col),
    noShot = P.get("→ No shot attempt", col), lost = P.get("→ Attack immediately lost", col), avg = P.get("Avg time to outcome", col);
  const nWon = leadNum(won);
  pg.card(x, top, W, H, accent);
  pg.text(`${team.toUpperCase()} — TURNOVERS WON`, x + 32, top + 46, { px: T.section, weight: 700, colour: accent, maxW: W - 64 });
  // Hero row: won | led to score | no shot
  const hy = top + (tight ? 132 : 150), hw = (W - 64) / 3;
  let lab = 1;
  [[won, "turnovers won"], [pctIn(score) || score, "led to a score"], [pctIn(noShot) || noShot, "no shot generated"]].forEach(([v, l], k) => {
    pg.text(v, x + 32 + k * hw, hy, { px: tight ? 84 : 100, weight: 700, colour: k === 0 ? NAVY : k === 1 ? "#15803d" : pg.p.ink2, base: "alphabetic" });
    const ls = wrap(pg, l.toUpperCase(), 28, hw - 12, 600); lab = Math.max(lab, ls.length);
    ls.forEach((ln, j) => pg.text(ln, x + 32 + k * hw, hy + 44 + j * 32, { px: 28, weight: 600, colour: pg.p.ink2 }));
  });
  // Section starts below the tallest (possibly wrapped) hero label.
  let y = hy + Math.max(100, 44 + lab * 32 + 16);
  pg.text("What happened next", x + 32, y, { px: T.label, weight: 700, colour: NAVY }); y += 32;
  y = stacked(pg, x + 32, y, W - 64, [
    { n: leadNum(score), pct: pctIn(score), label: "Led to a score", colour: DATA.score[0] },
    { n: leadNum(shotNo), pct: pctIn(shotNo), label: "Shot without scoring", colour: "#fbbf24" },
    { n: leadNum(noShot), pct: pctIn(noShot), label: "No shot generated", colour: DATA.neutral[0] },
  ], nWon);
  pg.text(`Attack immediately lost: ${lost}`, x + 32, y + 4, { px: T.anno, colour: pg.p.ink2 }); y += 36;
  pg.text(`(overlaps "No shot generated")`, x + 32, y + 4, { px: T.anno, colour: pg.p.ink3 }); y += 44;
  pg.text(`Average time to outcome: ${avg}`, x + 32, y + 4, { px: T.anno, colour: pg.p.ink2 }); y += tight ? 48 : 56;
  pg.text("How possession was won", x + 32, y, { px: T.label, weight: 700, colour: NAVY }); y += 46;
  const tv = tags.map((t) => P.get(t, col));
  const tmax = Math.max(1, ...tv.map(leadNum));
  tags.forEach((t, k) => { hbar(pg, x + 32, y, W - 64, t, tv[k], leadNum(tv[k]) / tmax, DATA.toWon[0], 400); y += tight ? 40 : 44; });
  y += 12;
  pg.text("By half", x + 32, y, { px: T.label, weight: 700, colour: NAVY }); y += 42;
  for (const h of ["1H", "2H"]) {
    const w = P.get(`${h} — Turnovers won`, col), s = P.get(`${h} — Scored`, col);
    pg.text(`${h === "1H" ? "First half" : "Second half"}: ${w} won  ·  ${s} led to a score`, x + 32, y, { px: T.label, colour: pg.p.ink }); y += 40;
  }
  return { won, noShot };
}

export function turnoverChain(P: Pairs, home: string, away: string, insights: string[]): PPage[] {
  const pages: PPage[] = [];
  const pg = new PPage("Turnover Chain Analysis");
  let top = pg.head("Turnover Chain Analysis", `${home} v ${away}`, 0, 0, { layer: "CHAIN" });
  const W = (A4_W - 88 - 40) / 2;
  const a = turnoverTeamPanel(pg, P, 0, home, 44, top, W, A4_H - top - 96, LIGHT.home);
  const b = turnoverTeamPanel(pg, P, 1, away, 44 + W + 40, top, W, A4_H - top - 96, LIGHT.away);
  pg.text(`${home} won ${a.won} turnovers; ${leadNum(a.noShot)} did not lead to a shot.   ${away} won ${b.won}; ${leadNum(b.noShot)} did not lead to a shot.`, 44, A4_H - 40, { px: 32, weight: 700, colour: NAVY, maxW: A4_W - 88 });
  pages.push(pg);
  // Page 2: punishment summary + chain insights (all remaining production figures).
  const pg2 = new PPage("Turnover Chain Analysis");
  top = pg2.head("Turnover Chain Analysis — both teams", `${home} v ${away}`, 0, 0, { layer: "CHAIN" });
  let y = top;
  // Headers already shown on page 1 are not repeated as empty sections.
  y = sectionCards(pg2, P.sections(), 44, y, A4_W - 88, 3, home, away, "#7c3aed");
  let cur = pg2;
  cur.text("Possession chain insights", 44, y + 18, { px: T.section, weight: 700, colour: NAVY }); y += 66;
  for (const s of insights) {
    const txt = s.replace(/^•\s*/, ""), need = wrap(cur, txt, T.label, A4_W - 170).length * 40;
    if (y + need > A4_H - 96) {   // continue on a new page rather than run into the footer
      cur.foot("Rule matches and origin counts can overlap  ·  they are not unique possessions"); pages.push(cur);
      cur = new PPage("Turnover Chain Analysis");
      y = cur.head("Turnover Chain Analysis — both teams (continued)", `${home} v ${away}`, 0, 0, { layer: "CHAIN" });
      cur.text("Possession chain insights (continued)", 44, y + 18, { px: T.section, weight: 700, colour: NAVY }); y += 66;
    }
    cur.rect(52, y - 6, 10, 10, NAVY); y = cur.para(txt, 80, y, A4_W - 170, 40, { px: T.label, colour: cur.p.ink }) + 12;
  }
  cur.foot("Rule matches and origin counts can overlap  ·  they are not unique possessions");
  pages.push(cur);
  return pages;
}

const RESTART_TYPES = [["Clean Won", "Break Won", "Foul Won"], ["Clean Lost", "Break Lost", "Foul Conceded", "Kicked Dead"]];
/** One team's own-kickout card (520 high). Call home first, then away: values are taken in production order. */
export function restartTeamCard(pg: PPage, P: Pairs, team: string, accent: string, x: number, y: number, cw: number, ko: string): void {
  const types = RESTART_TYPES;
  pg.card(x, y, cw, 520, accent);
  pg.text(`${team.toUpperCase()} — OWN ${ko.toUpperCase()}S`, x + 30, y + 44, { px: T.section, weight: 700, colour: accent, maxW: cw - 60 });
  let yy = y + 100;
  const vals = types.flat().map((t) => P.get(t, 1));
  const mx = Math.max(1, ...vals.map(leadNum));
  types.forEach((grp, gi) => {
    pg.text(gi === 0 ? "Retained" : "Conceded", x + 30, yy, { px: 28, weight: 700, colour: gi === 0 ? deep(DATA.koWon[0]) : deep(DATA.koLost[0]) }); yy += 44;
    grp.forEach((t) => { const v = vals[types.flat().indexOf(t)]; hbar(pg, x + 30, yy, cw - 60, t, v, leadNum(v) / mx, gi === 0 ? DATA.koWon[0] : DATA.koLost[0], 300); yy += 46; });
    yy += 10;
  });
}

export function restartChain(P: Pairs, home: string, away: string, ko: string, notes: string[]): PPage[] {
  const pg = new PPage("Restart Chain Analysis");
  const top = pg.head(`${ko} Chain Analysis`, `${home} v ${away}`, 0, 0, { layer: "CHAIN" });
  const total = P.get(`Total ${ko.toLowerCase()} events`, 0), hw = P.get(`${home} won`, 0), aw = P.get(`${away} won`, 0);
  const nT = leadNum(total), nH = leadNum(hw), nA = leadNum(aw);
  const W = A4_W - 88;
  // Hero band
  pg.card(44, top, W, 260);
  pg.text(total, 80, top + 120, { px: T.hero, weight: 700, colour: NAVY, base: "alphabetic" });
  pg.text(`${ko.toUpperCase()}S IN THE MATCH`, 80, top + 166, { px: 28, weight: 600, colour: pg.p.ink2 });
  const bx = 520, bw = W - 520 - 40;
  const fh = nT ? nH / nT : 0.5;
  // Share captions exactly as production drew them ("<home> 58%" / "42% <away>").
  const share = P.list.find((q) => q.col === 0 && q.label.startsWith(home) && (q.value ?? "").endsWith(away));
  if (share) P.used.add(share);
  const hPct = share ? share.label.slice(home.length).trim() : "", aPct = share ? (share.value ?? "").slice(0, -away.length).trim() : "";
  pg.text(`${home} won ${hw}`, bx, top + 60, { px: 36, weight: 700, colour: LIGHT.home });
  pg.text(`${away} won ${aw}`, bx + bw, top + 60, { px: 36, weight: 700, colour: LIGHT.away, align: "right" });
  pg.rect(bx, top + 92, bw * fh, 56, DATA.koWon[0]); pg.rect(bx + bw * fh, top + 92, bw * (1 - fh), 56, DATA.koLost[0]);
  pg.text(hPct, bx + 18, top + 120, { px: 34, weight: 700, colour: NAVY });
  pg.text(aPct, bx + bw - 18, top + 120, { px: 34, weight: 700, colour: NAVY, align: "right" });
  pg.text(`${home} won → origin score: ${P.get("Won → Score (origin)", 0)}`, bx, top + 186, { px: T.label, colour: pg.p.ink });
  pg.text(`${home} lost → origin score against: ${P.get("Lost → Score Against (origin)", 0)}`, bx, top + 228, { px: T.label, colour: pg.p.ink });
  void nA;
  // Kickout types per team
  let y = top + 300;
  const cw = (W - 40) / 2;
  [[home, LIGHT.home], [away, LIGHT.away]].forEach(([team, accent], k) => restartTeamCard(pg, P, team, accent, 44 + k * (cw + 40), y, cw, ko));
  y += 540;
  // By half
  pg.text("By half", 44, y + 10, { px: T.section, weight: 700, colour: NAVY });
  const halves = ["1H", "2H"].map((h) => `${h === "1H" ? "First half" : "Second half"}: won / lost ${P.get(`${h} — Won / Lost`, 0)}  ·  restart share ${P.get(`${h} — Restart Share`, 0)}  ·  won → score ${P.get(`${h} — Won → Score (origin)`, 0)}`);
  pg.text(halves[0], 44, y + 62, { px: T.label, colour: pg.p.ink, maxW: W });
  pg.text(halves[1], 44, y + 106, { px: T.label, colour: pg.p.ink, maxW: W });
  pg.foot(`Avg seconds to score after a won ${ko.toLowerCase()}: ${P.get(`Avg secs to score (won ${ko})`, 0)}`);
  // Page 2: chain outcomes — every remaining production figure.
  const pg2 = new PPage("Restart Chain Analysis");
  const t2 = pg2.head(`${ko} Chain Analysis — chain outcomes`, `${home} v ${away}`, 0, 0, { layer: "CHAIN" });
  let yy = sectionCards(pg2, P.sections(), 44, t2, A4_W - 88, 2, home, away, DATA.koWon[1]);
  for (const n of notes) yy = pg2.para(n, 44, yy + 10, A4_W - 88, 38, { px: T.note, colour: pg2.p.ink2 }) + 6;
  pg2.foot("Rule matches overlap  ·  they are not unique possessions");
  return [pg, pg2];
}

export function intelligence(P: Pairs, home: string, away: string, sentences: string[], compare: { metric: string; a: string; b: string }[], legend: string[]): PPage[] {
  const pg = new PPage("Intelligence Summary");
  const top = pg.head("Intelligence Summary", `${home} v ${away}`, 0, 0, { layer: "CHAIN" });
  const heroes = P.list.filter((p) => p.col === -1);
  heroes.forEach((h) => P.used.add(h));
  const heads = P.list.filter((p) => p.value == null && p.col >= 0);
  const accents = [DATA.koWon[0], DATA.toWon[0], DATA.score[0], "#818cf8"];
  const W = A4_W - 88, gap = 22, bw = W, bh = 250;
  const order = [...heroes].sort((a, b) => (a.x ?? 0) - (b.x ?? 0) || a.y - b.y);
  order.forEach((h, i) => {
    const bx = 44, by = top + i * (bh + gap);
    const acc = accents[i % 4];
    const head = heads.filter((q) => q.col === h.x && q.y < h.y).sort((a, b) => b.y - a.y)[0];
    if (head) P.used.add(head);
    const nextY = Math.min(...heroes.filter((q) => q.x === h.x && q.y > h.y).map((q) => q.y), 99999);
    const rows = P.rest().filter((q) => q.col === h.x && q.y > h.y && q.y < nextY && q.y < 690);
    rows.forEach((q) => P.used.add(q));
    pg.card(bx, by, bw, bh); pg.rect(bx, by, 10, bh, acc);
    pg.text(head ? head.label : "", bx + 36, by + 40, { px: 28, weight: 700, colour: deep(acc) });
    pg.text(h.value ?? "", bx + 36, by + 146, { px: 100, weight: 700, colour: NAVY, base: "alphabetic", maxW: 560 });
    wrap(pg, h.label, 28, 660, 600).forEach((l, k) => pg.text(l, bx + 36, by + 180 + k * 32, { px: 28, weight: 600, colour: pg.p.ink2 }));
    const rx = bx + 720, rw = bw - 760;
    rows.forEach((q, k) => {
      const ry = by + 44 + k * 50;
      if (k % 2 === 0) pg.rect(rx - 14, ry - 22, rw + 28, 44, pg.p.band);
      pg.text(q.label, rx, ry, { px: 30, colour: pg.p.ink, maxW: rw - 240 });
      pg.text(q.value ?? "", rx + rw, ry, { px: 34, weight: 700, colour: NAVY, align: "right" });
    });
  });
  pg.foot("", "chain rule matches overlap");
  // Page 2: team comparison + anything else production showed.
  const pg2 = new PPage("Intelligence Summary");
  let t2 = pg2.head("Intelligence Summary — match intelligence", `${home} v ${away}`, 0, 0, { layer: "CHAIN" });
  const mi = heads.find((q) => q.label === "MATCH INTELLIGENCE"); if (mi) P.used.add(mi);
  for (const s of sentences) { pg2.rect(48, t2 + 4, 8, 36, NAVY); t2 = pg2.para(s, 76, t2 + 22, W - 40, 42, { px: 32, weight: 500, colour: NAVY }) + 10; }
  t2 += 30;
  pg2.text("Team comparison", 44 + (W - 1200) / 2, t2, { px: T.section, weight: 700, colour: NAVY }); t2 += 34;
  const tc = heads.find((q) => q.label === "TEAM COMPARISON"); if (tc) P.used.add(tc);
  const cw = 1200, cx = 44 + (W - cw) / 2;
  pg2.card(cx, t2, cw, 140 + compare.length * 64);
  [[home, cx + cw - 300, LIGHT.home], [away, cx + cw - 40, LIGHT.away]].forEach(([n, x, col]) => {
    const ls = wrap(pg2, n as string, 32, 240, 700);
    ls.forEach((l, k) => pg2.text(l, x as number, t2 + 74 - (ls.length - 1 - k) * 38, { px: 32, weight: 700, colour: col as string, align: "right" }));
  });
  let ry = t2 + 130;
  compare.forEach((c, i) => {
    if (i % 2 === 0) pg2.rect(cx + 16, ry - 30, cw - 32, 60, pg2.p.band);
    pg2.text(c.metric, cx + 40, ry, { px: 32, colour: pg2.p.ink });
    pg2.text(c.a, cx + cw - 300, ry, { px: 40, weight: 700, colour: NAVY, align: "right" });
    pg2.text(c.b, cx + cw - 40, ry, { px: 40, weight: 700, colour: NAVY, align: "right" });
    ry += 64;
  });
  let y2 = ry + 30;
  const left = P.sections().filter((s) => s.rows.length);
  if (left.length) y2 = sectionCards(pg2, left, 44, y2, W, 2, home, away, "#818cf8");
  if (legend.length) wrap(pg2, `Threshold markers used on this page in the current report: ${legend.join("  ·  ")}`, T.note, W).forEach((l, k) => pg2.text(l, 44, y2 + 20 + k * 36, { px: T.note, colour: pg2.p.ink2 }));
  pg2.foot("Chain rule matches overlap  ·  they are not unique possessions");
  return [pg, pg2];
}
