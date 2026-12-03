// Full Review PDF — shared helpers for the pages redesigned for phone reading
// (Checkpoint 1: Player Breakdown cards, Match Event Timeline, Kickout/Puckout
// and Turnover Chain pages).
//
// Minimum text size on these pages is 28 px on the 1920 px-wide A4 landscape
// canvas: about 12 CSS px when a phone held sideways fits the page to its width
// (× 0.44). Presentation only — nothing here calculates a statistic.

import { A4_H, A4_W, type A4Page } from "./kit";

/** Type scale (canvas px). Nothing on a redesigned page is drawn below `min`. */
export const RT = { title: 52, subtitle: 30, section: 34, hero: 120, label: 30, value: 42, note: 28, min: 28 } as const;

export const NAVY = "#0F172A";

/** Deep variants of the pale data colours, for text on the off-white page. */
const DEEP: Record<string, string> = {
  "#22d3ee": "#0e7490", "#fb7185": "#be123c", "#a78bfa": "#6d28d9", "#f97316": "#c2410c", "#4ade80": "#15803d",
  "#16a34a": "#166534", "#fbbf24": "#92400e", "#ef4444": "#b91c1c", "#94a3b8": "#475569",
};
export const deepColour = (c: string): string => DEEP[c.toLowerCase()] ?? c;

/** Greedy word wrap at the given size and weight. */
export function wrapLines(pg: A4Page, s: string, px: number, maxW: number, weight: 400 | 500 | 600 | 700 = 400): string[] {
  const out: string[] = []; let line = "";
  for (const w of s.split(/\s+/).filter(Boolean)) {
    const t = line ? `${line} ${w}` : w;
    if (line && pg.measure(t, px, weight) > maxW) { out.push(line); line = w; } else line = t;
  }
  if (line) out.push(line);
  return out;
}

function headerLayout(pg: A4Page, subtitle: string, o: { accent?: string; layer?: string }) {
  const tx = o.accent ? 70 : 44;
  const right = o.layer ? `${o.layer}  ·  PáircVision` : "PáircVision";
  const rw = pg.measure(right, 28, 600) + 40;
  return { tx, right, lines: wrapLines(pg, subtitle, RT.subtitle, A4_W - 44 - rw - tx) };
}

/** Content top that `readableHeader` will return, measured without drawing anything. */
export function readableHeaderTop(pg: A4Page, subtitle: string, o: { accent?: string; layer?: string } = {}): number {
  return 150 + (headerLayout(pg, subtitle, o).lines.length - 1) * 38;
}

/**
 * Page header at readable sizes. Returns the content top.
 * The title stays at y = 38, x < 100: the position the Guardian browser laboratory
 * (lab/event-stats/scripts/compare.mjs) uses to identify a page by its title.
 * The subtitle wraps (never narrows); the header grows when it needs a second line.
 */
export function readableHeader(pg: A4Page, title: string, subtitle: string, pageNum: number, totalPages: number, o: { accent?: string; layer?: string } = {}): number {
  const g = pg.ctx.createLinearGradient(0, 0, A4_W, 0);
  g.addColorStop(0, "#7dd3fc"); g.addColorStop(1, "#a78bfa");
  pg.ctx.fillStyle = g; pg.ctx.fillRect(0, 0, A4_W, 8);
  const { tx, right, lines } = headerLayout(pg, subtitle, o);
  pg.text(title, tx, 38, { px: RT.title, weight: 700, maxW: A4_W - tx - 260, fitMin: 40 });
  pg.text(`${pageNum} / ${totalPages}`, A4_W - 44, 38, { px: 30, weight: 600, colour: pg.p.ink2, align: "right" });
  pg.text(right, A4_W - 44, 92, { px: 28, weight: 600, colour: pg.p.ink3, align: "right" });
  lines.forEach((l, i) => pg.text(l, tx, 92 + i * 38, { px: RT.subtitle, colour: pg.p.ink2 }));
  const extra = (lines.length - 1) * 38;
  if (o.accent) pg.rect(44, 18, 10, 96 + extra, o.accent);
  pg.hline(44, A4_W - 44, 128 + extra, pg.p.rule, 2);
  return 150 + extra;
}

/** Footer note at the readable minimum; a long note takes extra lines upward rather than narrowing. */
export function readableFooter(pg: A4Page, left: string, right?: string): void {
  if (left) {
    const lw = A4_W - 88 - (right ? pg.measure(right, RT.note) + 40 : 0);
    const lines = wrapLines(pg, left, RT.note, lw);
    lines.forEach((l, i) => pg.text(l, 44, A4_H - 34 - (lines.length - 1 - i) * 34, { px: RT.note, colour: pg.p.ink3 }));
  }
  if (right) pg.text(right, A4_W - 44, A4_H - 34, { px: RT.note, colour: pg.p.ink3, align: "right" });
}

/** Lines a footer note will take (so content can stop above it). */
export function footerLines(pg: A4Page, left: string, right?: string): number {
  if (!left) return 1;
  const lw = A4_W - 88 - (right ? pg.measure(right, RT.note) + 40 : 0);
  return wrapLines(pg, left, RT.note, lw).length;
}

/** White panel with a thin rule and an optional accent strip along its top. */
export function panel(pg: A4Page, x: number, y: number, w: number, h: number, accent?: string): void {
  pg.rect(x, y, w, h, pg.p.panel); pg.outline(x, y, w, h, pg.p.rule, 2);
  if (accent) pg.rect(x, y, w, 8, accent);
}
