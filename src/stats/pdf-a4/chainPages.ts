// Full Review PDF — Kickout/Puckout Chain and Turnover Chain pages at readable
// sizes (Checkpoint 1, owner-approved).
//
// Presentation only. The page builders in reviewPdfExport.ts compute every value
// exactly as before and hand this module an ordered list of blocks: each block is
// a production panel (its title, its label/value rows in production order, its
// notes), or a production two-team split bar with its production captions.
// Nothing here calculates a statistic; bar lengths come from the counts the
// production code already passed to its own bars, or from the row's own number.
//
// Layout: blocks flow down three columns in production order; a panel that does
// not fit continues in the next column under "(continued)", and a further page
// titled "<title> (continued)" is added only when the three columns are full.
// Each label is drawn immediately before its value (the order the page tests and
// the Guardian readers rely on). Minimum text size 28 px; text wraps, never narrows.

import { A4_H, A4_W, A4Page } from "./kit";
import { NAVY, deepColour, footerLines, readableFooter, readableHeader, readableHeaderTop, wrapLines } from "./readable";

export type ChainRow = {
  label: string;
  value: string;
  /** Production value colour (dark-theme hex); shown in its deep variant. */
  colour: string;
  /** Optional proportion (0–1) drawn as a thin bar along the bottom of the row. */
  frac?: number | null;
};

/** A production sub-heading inside a panel, drawn verbatim (e.g. "BY HALF"). */
export type ChainHeading = { heading: string; colour: string };

/** A production two-team split bar, with its captions drawn verbatim (e.g. "Ballyboden 13%" / "87% Na Fianna"). */
export type ChainSplit = { a: number; b: number; colourA: string; colourB: string; captionA: string; captionB: string; empty: string };

/** One production panel: its title, its rows, sub-headings and split bars in production order, its notes. */
export type ChainBlock = {
  title: string;
  accent: string;
  rows: (ChainRow | ChainHeading | { split: ChainSplit } | { note: string })[];
  /** When set, the panel shows only this line (the production empty state). */
  empty?: string;
  notes?: string[];
};

export type ChainPageModel = {
  title: string;
  subtitle: string;
  layer: string;
  footer: string;
  footerRight?: string;
  blocks: ChainBlock[];
};

const COLS = 3;
const GAP = 28;
const COL_W = (A4_W - 88 - GAP * (COLS - 1)) / COLS;
const PAD = 22;
const TITLE_PX = 30, LABEL_PX = 28, VALUE_PX = 32, NOTE_PX = 28;
const LINE = 34;
const BLOCK_GAP = 18;

/** Dark-theme panel colours that have no deep variant in readable.ts. */
const EXTRA_DEEP: Record<string, string> = {
  "#e2e8f0": NAVY, "#7dd3fc": "#0369a1", "#60a5fa": "#1d4ed8", "#34d399": "#047857",
};
const ink = (c: string): string => EXTRA_DEEP[c.toLowerCase()] ?? deepColour(c);
/** Fill for bars: the production colour itself (canonical event colours), grey for text-only colours. */
const fill = (c: string): string => (c.toLowerCase() === "#e2e8f0" ? "#94a3b8" : c);

// ── Measuring ────────────────────────────────────────────────────────────────

type RowLayout = { row: ChainRow; label: string[]; value: string[]; own: boolean; h: number };
type Piece =
  | { kind: "title"; text: string; lines: string[]; accent: string; h: number }
  | { kind: "row"; r: RowLayout; alt: boolean; h: number }
  | { kind: "heading"; text: string; lines: string[]; colour: string; h: number }
  | { kind: "empty"; text: string[]; h: number }
  | { kind: "note"; text: string[]; h: number }
  | { kind: "split"; s: ChainSplit; h: number }
  | { kind: "end"; h: number };

const INNER = COL_W - 2 * PAD - 8;
type Item = ChainBlock["rows"][number];
const isHeading = (r: Item): r is ChainHeading => "heading" in r;
const isSplit = (r: Item): r is { split: ChainSplit } => "split" in r;
const isNote = (r: Item): r is { note: string } => "note" in r;

function rowLayout(pg: A4Page, row: ChainRow): RowLayout {
  const vw = pg.measure(row.value, VALUE_PX, 700);
  // A long value takes its own line(s) under the label rather than squeezing it.
  const own = vw > INNER * 0.45;
  const value = own ? wrapLines(pg, row.value, VALUE_PX, INNER, 700) : [row.value];
  const avail = own ? INNER : INNER - vw - 20;
  // A label that fits is drawn exactly as production wrote it (wrapping would collapse its spacing).
  const label = pg.measure(row.label || "—", LABEL_PX) <= avail ? [row.label || "—"] : wrapLines(pg, row.label, LABEL_PX, avail);
  const lines = label.length + (own ? value.length : 0);
  return { row, label, value, own, h: Math.max(1, lines) * LINE + 6 + (row.frac != null ? 8 : 0) };
}

/** A panel title, wrapped to the column; its height follows its own line count. */
function titlePiece(pg: A4Page, text: string, accent: string): Extract<Piece, { kind: "title" }> {
  const lines = wrapLines(pg, text, TITLE_PX, INNER, 700);
  return { kind: "title", text, lines, accent, h: 16 + lines.length * 38 + 4 };
}

function pieces(pg: A4Page, b: ChainBlock): Piece[] {
  const out: Piece[] = [];
  out.push(titlePiece(pg, b.title.toUpperCase(), b.accent));
  if (b.empty !== undefined) {
    const t = wrapLines(pg, b.empty, LABEL_PX, INNER);
    out.push({ kind: "empty", text: t, h: t.length * LINE + 24 });
  } else {
    let i = 0;
    for (const r of b.rows) {
      if (isSplit(r)) { out.push({ kind: "split", s: r.split, h: r.split.a + r.split.b > 0 ? 112 : 56 }); continue; }
      if (isHeading(r)) {
        // A heading that does not fit the column wraps (it is never drawn past the column edge).
        const lines = pg.measure(r.heading, 28, 700) <= INNER ? [r.heading] : wrapLines(pg, r.heading, 28, INNER, 700);
        out.push({ kind: "heading", text: r.heading, lines, colour: r.colour, h: 40 + (lines.length - 1) * LINE });
        i = 0; continue;
      }
      if (isNote(r)) { const t = wrapLines(pg, r.note, NOTE_PX, INNER); out.push({ kind: "note", text: t, h: t.length * LINE + 12 }); continue; }
      const l = rowLayout(pg, r);
      out.push({ kind: "row", r: l, alt: i++ % 2 === 1, h: l.h });
    }
  }
  for (const n of b.notes ?? []) {
    const t = wrapLines(pg, n, NOTE_PX, INNER);
    out.push({ kind: "note", text: t, h: t.length * LINE + 12 });
  }
  out.push({ kind: "end", h: 10 });
  return out;
}

// ── Planning (pure; drives both the page count and the drawing) ──────────────

type Placed = { piece: Piece; col: number; y: number; cont: boolean };
type PagePlan = { placed: Placed[]; cards: { col: number; y0: number; y1: number; accent: string }[] };

function geometry(pg: A4Page, m: ChainPageModel) {
  const top = readableHeaderTop(pg, m.subtitle, { layer: m.layer });
  const bottom = A4_H - 34 - (footerLines(pg, m.footer, m.footerRight) - 1) * 34 - 40;
  return { top, bottom };
}

export function planChainPages(pg: A4Page, m: ChainPageModel): PagePlan[] {
  const { top, bottom } = geometry(pg, m);
  const pages: PagePlan[] = [];
  let page: PagePlan = { placed: [], cards: [] };
  let col = 0, y = top;
  const newColumn = () => {
    col++; y = top;
    if (col === COLS) { pages.push(page); page = { placed: [], cards: [] }; col = 0; }
  };
  for (const b of m.blocks) {
    const ps = pieces(pg, b);
    const title = ps[0] as Extract<Piece, { kind: "title" }>;
    // Keep a title with at least its first piece.
    if (y + title.h + ps[1].h > bottom && y > top) newColumn();
    let cardStart = y;
    for (let i = 0; i < ps.length; i++) {
      const p = ps[i];
      // The closing padding never starts a new column on its own (it holds nothing to read).
      if (i > 0 && p.kind !== "end" && y + p.h > bottom && y > top) {
        page.cards.push({ col, y0: cardStart, y1: y, accent: b.accent });
        newColumn();
        cardStart = y;
        // The continued title is measured on its own: the added word can wrap it onto another line.
        const cont = titlePiece(pg, `${title.text} (CONTINUED)`, title.accent);
        page.placed.push({ piece: cont, col, y, cont: true });
        y += cont.h;
      }
      page.placed.push({ piece: p, col, y, cont: false });
      y += p.h;
    }
    page.cards.push({ col, y0: cardStart, y1: y, accent: b.accent });
    y += BLOCK_GAP;
  }
  if (page.placed.length || !pages.length) pages.push(page);
  return pages;
}

export function chainPageCount(m: ChainPageModel): number {
  return planChainPages(new A4Page("light", m.title), m).length;
}

// ── Drawing ──────────────────────────────────────────────────────────────────

/** Draws the chain pages, numbered from `startPage`. Pages after the first are titled "(continued)". */
export function chainPagesA4(m: ChainPageModel, startPage: number, totalPages: number): HTMLCanvasElement[] {
  const plans = planChainPages(new A4Page("light", m.title), m);
  return plans.map((plan, pi) => {
    const pg = new A4Page("light", m.title);
    readableHeader(pg, pi === 0 ? m.title : `${m.title} (continued)`, m.subtitle, startPage + pi, totalPages, { layer: m.layer });
    const x0 = (col: number) => 44 + col * (COL_W + GAP);
    for (const c of plan.cards) {
      pg.rect(x0(c.col), c.y0, COL_W, c.y1 - c.y0, pg.p.panel);
      pg.outline(x0(c.col), c.y0, COL_W, c.y1 - c.y0, pg.p.rule, 2);
      pg.rect(x0(c.col), c.y0, 8, c.y1 - c.y0, c.accent);
    }
    for (const { piece: p, col, y } of plan.placed) drawPiece(pg, p, x0(col), y);
    readableFooter(pg, m.footer, m.footerRight);
    return pg.canvas;
  });
}

function drawPiece(pg: A4Page, p: Piece, x: number, y: number): void {
  const L = x + PAD + 8, R = x + COL_W - PAD;
  switch (p.kind) {
    case "title": {
      p.lines.forEach((l, i) => pg.text(l, L, y + 34 + i * 38, { px: TITLE_PX, weight: 700, colour: ink(p.accent) }));
      return;
    }
    case "heading":
      p.lines.forEach((l, i) => pg.text(l, L, y + 25 + i * LINE, { px: 28, weight: 700, colour: ink(p.colour) }));
      pg.hline(L, R, y + p.h - 2, pg.p.rule, 2);
      return;
    case "row": {
      const { r } = p;
      if (p.alt) pg.rect(x + 12, y, COL_W - 16, p.h, pg.p.band);
      r.label.forEach((l, i) => pg.text(l, L, y + 23 + i * LINE, { px: LABEL_PX, colour: pg.p.ink }));
      const v0 = r.own ? r.label.length : 0;
      r.value.forEach((v, i) => pg.text(v, R, y + 23 + (v0 + i) * LINE, { px: VALUE_PX, weight: 700, colour: ink(r.row.colour), align: "right" }));
      if (r.row.frac != null) {
        const by = y + p.h - 12;
        pg.rect(L, by, INNER, 8, pg.p.band2);
        const f = Math.max(0, Math.min(1, r.row.frac));
        if (f > 0) pg.rect(L, by, Math.max(6, INNER * f), 8, fill(r.row.colour));
      }
      return;
    }
    case "empty":
      p.text.forEach((l, i) => pg.text(l, x + COL_W / 2, y + 30 + i * LINE, { px: LABEL_PX, colour: pg.p.ink2, align: "center" }));
      return;
    case "note":
      p.text.forEach((l, i) => pg.text(l, L, y + 22 + i * LINE, { px: NOTE_PX, colour: pg.p.ink2 }));
      return;
    case "split": {
      const s = p.s, total = s.a + s.b;
      if (total === 0) { pg.text(s.empty, x + COL_W / 2, y + 28, { px: LABEL_PX, colour: pg.p.ink2, align: "center" }); return; }
      const wA = s.a > 0 ? Math.max(6, INNER * (s.a / total)) : 0;
      pg.rect(L, y + 6, INNER, 40, pg.p.band2);
      if (s.a > 0) pg.rect(L, y + 6, wA, 40, s.colourA);
      if (s.b > 0) pg.rect(L + wA, y + 6, INNER - wA, 40, s.colourB);
      pg.text(s.captionA, L, y + 76, { px: 30, weight: 700, colour: ink(s.colourA) });
      pg.text(s.captionB, R, y + 76, { px: 30, weight: 700, colour: ink(s.colourB), align: "right" });
      return;
    }
    case "end":
      return;
  }
}

/** Leading whole number of a production display string ("7 (41%)" → 7), for bar lengths only. */
export const leadingCount = (s: string): number | null => {
  const m = /^[+-]?\d+/.exec(s.trim());
  return m ? +m[0] : null;
};
