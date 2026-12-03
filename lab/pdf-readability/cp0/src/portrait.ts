// portrait.ts — Checkpoint 0B portrait A4 prototypes (EXPERIMENT, lab only; not imported by the app).
//
// Portrait pages are drawn on a 950 × 1343 layout page at PORTRAIT_K (1.43×) onto the 1358 × 1920
// portrait canvas, so the landscape components (28 px minimum) land at 40 px: upright on a 390 px
// phone that is 11.5 CSS px, the same as 28 px landscape seen sideways (12.3 CSS px).
// Figures: production strings only (ledger pairs, values(), captured event fields, production
// pitch pixels). Nothing is calculated here.
import { DATA, LIGHT } from "../../../../src/stats/pdf-a4/palette";
import { NAVY, PPage, Pairs, T, deep, leadNum, restartTeamCard, sectionCards, turnoverTeamPanel, wrap, type Section } from "./proto";

const XL = "portraitXL" as const;
const BOTTOM = 96;

/** Section cards one column wide, paginated: a card never splits; a new page continues the set. */
function flowSections(pages: PPage[], cur: { pg: PPage; y: number }, secs: Section[], newPage: () => { pg: PPage; y: number }, home: string, away: string, accent: string): { pg: PPage; y: number } {
  for (const s of secs) {
    const probe = new PPage("probe", XL);
    const h = sectionCards(probe, [s], 44, 0, probe.W - 88, 1, home, away, accent);
    if (cur.y + h > cur.pg.H - BOTTOM) { cur = newPage(); pages.push(cur.pg); }
    cur.y = sectionCards(cur.pg, [s], 44, cur.y, cur.pg.W - 88, 1, home, away, accent);
  }
  return cur;
}

function bullets(pages: PPage[], cur: { pg: PPage; y: number }, items: string[], heading: string, newPage: () => { pg: PPage; y: number }, px = T.label): { pg: PPage; y: number } {
  const W = cur.pg.W - 88;
  if (cur.y + 140 > cur.pg.H - BOTTOM) { cur = newPage(); pages.push(cur.pg); }
  cur.pg.text(heading, 44, cur.y + 18, { px: T.section, weight: 700, colour: NAVY }); cur.y += 66;
  for (const s of items) {
    const lines = wrap(cur.pg, s.replace(/^•\s*/, ""), px, W - 40);
    if (cur.y + lines.length * 40 > cur.pg.H - BOTTOM) { cur = newPage(); pages.push(cur.pg); }
    cur.pg.rect(52, cur.y - 6, 10, 10, NAVY);
    lines.forEach((l, k) => cur.pg.text(l, 80, cur.y + k * 40, { px, colour: cur.pg.p.ink }));
    cur.y += lines.length * 40 + 12;
  }
  return cur;
}

// ── Match Summary ──────────────────────────────────────────────────────────
export type SummaryIn = { home: string; away: string; homeHeader: string; awayHeader: string; homeScore: string; awayScore: string; subtitle: string; eventsNote: string;
  sections: { label: string; rows: { label: string; a: string; b: string }[] }[] };
const SEC_ACCENT: Record<string, string> = { SCORING: "#4ade80", "SHOT DETAIL": "#94a3b8", FREES: "#fbbf24", KICKOUTS: "#22d3ee", PUCKOUTS: "#22d3ee", TURNOVERS: "#a78bfa" };
const pts = (s: string) => { const m = /^(.*?)\s*\((\d+)\)$/.exec(s); return m ? { main: m[1], tot: `(${m[2]} ${m[2] === "1" ? "pt" : "pts"})` } : { main: s, tot: "" }; };

export function matchSummaryPortrait(o: SummaryIn): PPage[] {
  const pages: PPage[] = [];
  const W0 = 950 - 88;
  const VA = 44 + W0 - 24, VH = VA - 190;         // value columns (right edges): home, away
  const newPage = (cont: boolean) => {
    const pg = new PPage("Match Summary", XL);
    const y = pg.head(cont ? "Match Summary (continued)" : "Match Summary", o.subtitle, 0, 0, {});
    return { pg, y };
  };
  let cur = newPage(false); pages.push(cur.pg);
  // Navy scoreboard banner, both teams side by side.
  const pg = cur.pg, bt = cur.y, bh = 270;
  pg.rect(44, bt, W0, bh, NAVY);
  [[o.home, o.homeScore, "#67E8F9", 44 + W0 / 4], [o.away, o.awayScore, "#FB7185", 44 + (3 * W0) / 4]].forEach(([n, sc, col, cx]) => {
    const ls = wrap(pg, n as string, 34, W0 / 2 - 40, 700);
    ls.forEach((l, k) => pg.text(l, cx as number, bt + 48 + k * 40, { px: 34, weight: 700, colour: col as string, align: "center" }));
    const p = pts(sc as string);
    pg.text(p.main, cx as number, bt + 168, { px: 76, weight: 700, colour: "#F8FAFC", align: "center" });
    if (p.tot) pg.text(p.tot, cx as number, bt + 232, { px: 30, weight: 600, colour: "#CBD5E1", align: "center" });
  });
  pg.text("v", 44 + W0 / 2, bt + 150, { px: 34, weight: 600, colour: "#94A3B8", align: "center" });
  cur.y = bt + bh + 24;
  // Column heads
  const colHead = (c: { pg: PPage; y: number }) => {
    [[o.home, VH, LIGHT.home], [o.away, VA, LIGHT.away]].forEach(([n, x, col]) => {
      const ls = wrap(c.pg, n as string, 28, 170, 700);
      ls.forEach((l, k) => c.pg.text(l, x as number, c.y + 18 + (k - ls.length + 1) * 32 + 16, { px: 28, weight: 700, colour: col as string, align: "right" }));
    });
    c.y += 56; c.pg.hline(44, 44 + W0, c.y - 8, c.pg.p.rule, 2);
  };
  colHead(cur);
  const ROW = 46;
  for (const s of o.sections) {
    if (cur.y + 52 + ROW * Math.min(3, s.rows.length) > cur.pg.H - BOTTOM) { cur = newPage(true); pages.push(cur.pg); colHead(cur); }
    const acc = SEC_ACCENT[s.label] ?? "#94a3b8";
    cur.pg.rect(44, cur.y, W0, 44, cur.pg.p.band2); cur.pg.rect(44, cur.y, 6, 44, acc);
    cur.pg.text(s.label, 64, cur.y + 22, { px: 28, weight: 700, colour: deep(acc) });
    cur.y += 52;
    s.rows.forEach((r, i) => {
      if (cur.y + ROW > cur.pg.H - BOTTOM) {
        cur = newPage(true); pages.push(cur.pg); colHead(cur);
        cur.pg.text(`${s.label} (continued)`, 64, cur.y + 22, { px: 28, weight: 700, colour: deep(acc) }); cur.y += 52;
      }
      if (i % 2 === 1) cur.pg.rect(44, cur.y, W0, ROW, cur.pg.p.band);
      const lines = wrap(cur.pg, r.label, 28, VH - 150 - 64);
      cur.pg.text(lines.join(" "), 60, cur.y + ROW / 2, { px: 28, colour: cur.pg.p.ink2 });
      cur.pg.text(r.a, VH, cur.y + ROW / 2, { px: 32, weight: 700, colour: NAVY, align: "right" });
      cur.pg.text(r.b, VA, cur.y + ROW / 2, { px: 32, weight: 700, colour: NAVY, align: "right" });
      cur.y += ROW;
    });
    cur.y += 14;
  }
  pages.forEach((p) => p.foot("", o.eventsNote));
  return pages;
}

// ── Turnover Chain ─────────────────────────────────────────────────────────
export function turnoverChainPortrait(P: Pairs, home: string, away: string, insights: string[]): PPage[] {
  const pages: PPage[] = [];
  [[home, LIGHT.home], [away, LIGHT.away]].forEach(([team, accent], col) => {
    const pg = new PPage("Turnover Chain Analysis", XL);
    const top = pg.head("Turnover Chain Analysis", `${home} v ${away}`, 0, 0, { layer: "CHAIN" });
    // Key fact first (names the team), then the team panel.
    const won = P.peek("Turnovers won / gained", col), noShot = P.peek("→ No shot attempt", col);
    const fl = wrap(pg, `${team} won ${won} turnovers; ${leadNum(noShot)} did not lead to a shot.`, 32, pg.W - 88, 700);
    fl.forEach((l, k) => pg.text(l, 44, top + 16 + k * 40, { px: 32, weight: 700, colour: NAVY }));
    const pt = top + 16 + fl.length * 40 + 8;
    // No footer on the team pages: the panel uses the full height (the overlap note is on the following pages).
    turnoverTeamPanel(pg, P, col, team, 44, pt, pg.W - 88, pg.H - pt - 24, accent, true);
    pages.push(pg);
  });
  const newPage = () => { const pg = new PPage("Turnover Chain Analysis", XL); return { pg, y: pg.head("Turnover Chain Analysis — both teams", `${home} v ${away}`, 0, 0, { layer: "CHAIN" }) }; };
  let cur = newPage(); pages.push(cur.pg);
  cur = flowSections(pages, cur, P.sections(), newPage, home, away, "#7c3aed");
  bullets(pages, cur, insights, "Possession chain insights", newPage);
  pages.slice(2).forEach((p) => p.foot("Counts can overlap  ·  not unique possessions"));
  return pages;
}

// ── Kickout / Puckout Chain ────────────────────────────────────────────────
export function restartChainPortrait(P: Pairs, home: string, away: string, ko: string, notes: string[]): PPage[] {
  const pages: PPage[] = [];
  const pg = new PPage("Restart Chain Analysis", XL);
  const top = pg.head(`${ko} Chain Analysis`, `${home} v ${away}`, 0, 0, { layer: "CHAIN" });
  const W = pg.W - 88;
  const total = P.get(`Total ${ko.toLowerCase()} events`, 0), hw = P.get(`${home} won`, 0), aw = P.get(`${away} won`, 0);
  const nT = leadNum(total), nH = leadNum(hw);
  pg.card(44, top, W, 330);
  pg.text(total, 80, top + 118, { px: T.hero, weight: 700, colour: NAVY, base: "alphabetic" });
  pg.text(`${ko.toUpperCase()}S IN THE MATCH`, 80, top + 160, { px: 28, weight: 600, colour: pg.p.ink2 });
  const share = P.list.find((q) => q.col === 0 && q.label.startsWith(home) && (q.value ?? "").endsWith(away));
  if (share) P.used.add(share);
  const hPct = share ? share.label.slice(home.length).trim() : "", aPct = share ? (share.value ?? "").slice(0, -away.length).trim() : "";
  const bx = 80, bw = W - 72, fh = nT ? nH / nT : 0.5;
  pg.text(`${home} won ${hw}`, bx, top + 214, { px: 32, weight: 700, colour: LIGHT.home });
  pg.text(`${away} won ${aw}`, bx + bw, top + 214, { px: 32, weight: 700, colour: LIGHT.away, align: "right" });
  pg.rect(bx, top + 240, bw * fh, 56, DATA.koWon[0]); pg.rect(bx + bw * fh, top + 240, bw * (1 - fh), 56, DATA.koLost[0]);
  pg.text(hPct, bx + 18, top + 268, { px: 32, weight: 700, colour: NAVY });
  pg.text(aPct, bx + bw - 18, top + 268, { px: 32, weight: 700, colour: NAVY, align: "right" });
  let y = top + 366;
  pg.text(`${home} won → origin score: ${P.get("Won → Score (origin)", 0)}`, 44, y, { px: T.label, colour: pg.p.ink }); y += 44;
  pg.text(`${home} lost → origin score against: ${P.get("Lost → Score Against (origin)", 0)}`, 44, y, { px: T.label, colour: pg.p.ink }); y += 40;
  restartTeamCard(pg, P, home, LIGHT.home, 44, y, W, ko);
  pg.foot(`Avg seconds to score after a won ${ko.toLowerCase()}: ${P.peek(`Avg secs to score (won ${ko})`, 0)}`);
  pages.push(pg);
  const pg2 = new PPage("Restart Chain Analysis", XL);
  let y2 = pg2.head(`${ko} Chain Analysis`, `${home} v ${away}`, 0, 0, { layer: "CHAIN" });
  restartTeamCard(pg2, P, away, LIGHT.away, 44, y2, W, ko); y2 += 560;
  pg2.text("By half", 44, y2, { px: T.section, weight: 700, colour: NAVY }); y2 += 52;
  for (const h of ["1H", "2H"]) {
    pg2.text(h === "1H" ? "First half" : "Second half", 44, y2, { px: T.label, weight: 700, colour: NAVY }); y2 += 42;
    for (const [lab, key] of [["Won / lost", "Won / Lost"], ["Restart share", "Restart Share"], ["Won → score", "Won → Score (origin)"]]) {
      pg2.text(lab, 64, y2, { px: T.label, colour: pg2.p.ink2 });
      pg2.text(P.get(`${h} — ${key}`, 0), 44 + W, y2, { px: 32, weight: 700, colour: NAVY, align: "right" }); y2 += 42;
    }
    y2 += 16;
  }
  P.get(`Avg secs to score (won ${ko})`, 0);
  pg2.foot("Rule matches overlap  ·  not unique possessions");
  pages.push(pg2);
  const newPage = () => { const p = new PPage("Restart Chain Analysis", XL); return { pg: p, y: p.head(`${ko} Chain Analysis — chain outcomes`, `${home} v ${away}`, 0, 0, { layer: "CHAIN" }) }; };
  let cur = newPage(); pages.push(cur.pg);
  cur = flowSections(pages, cur, P.sections(), newPage, home, away, DATA.koWon[1]);
  bullets(pages, cur, notes, "Notes", newPage, T.note);
  pages.slice(2).forEach((p) => p.foot("Rule matches overlap  ·  not unique possessions"));
  return pages;
}

// ── Shot Pitch Maps (production pitch pixels, cropped; locations, orientation and markers unchanged) ──
export type PitchPanel = { title: string; count: string; src: { x: number; y: number; w: number; h: number }; accent: string };
// Legend matches what the production pitch draws (EVENT_COLORS, filled circles). Note: CLAUDE.md's
// canonical Wide marker is a red X; production pitch pages draw a red circle (reported, not changed).
const LEGEND: [string, string][] = [["Goal", "#16a34a"], ["Point / Placed Scored", "#4ade80"], ["Two Pointer", "#fbbf24"], ["Wide / Placed Missed", "#ef4444"], ["Blocked / saved", "#94a3b8"]];
function legend(pg: PPage, x: number, y: number, w: number, r: number, px: number): number {
  let cx = x, cy = y;
  for (const [lab, col] of LEGEND) {
    const lw = 2 * r + 12 + pg.measure(lab, px) + 36;
    if (cx + lw > x + w) { cx = x; cy += px + 22; }
    pg.ctx.beginPath(); pg.ctx.arc(cx + r, cy, r, 0, Math.PI * 2); pg.ctx.fillStyle = col; pg.ctx.fill();
    pg.ctx.lineWidth = 2; pg.ctx.strokeStyle = "#0b1428"; pg.ctx.stroke();
    pg.text(lab, cx + 2 * r + 12, cy, { px, colour: pg.p.ink });
    cx += lw;
  }
  return cy + px;
}
function pitchBlock(pg: PPage, img: HTMLImageElement, p: PitchPanel, x: number, y: number, w: number, titlePx: number): number {
  const h = (w * p.src.h) / p.src.w;
  pg.rect(x, y, w, titlePx + 24, pg.p.band2); pg.rect(x, y, 8, titlePx + 24, p.accent);
  pg.text(p.title, x + 22, y + (titlePx + 24) / 2, { px: titlePx, weight: 700, colour: deep(p.accent) });
  pg.text(`${p.count} shots`, x + w - 16, y + (titlePx + 24) / 2, { px: titlePx, weight: 600, colour: pg.p.ink2, align: "right" });
  const ty = y + titlePx + 24;
  pg.ctx.imageSmoothingQuality = "high";
  pg.ctx.drawImage(img, p.src.x, p.src.y, p.src.w, p.src.h, x, ty, w, h);
  return ty + h;
}
export function pitchPortrait(img: HTMLImageElement, panels: PitchPanel[], home: string, away: string, eventsNote: string): PPage[] {
  const pages: PPage[] = [];
  for (const half of [0, 1]) {
    const pg = new PPage("Shot Pitch Maps", XL);
    let y = pg.head("Shot Pitch Maps", `${home} v ${away}  ·  ${half === 0 ? "First half" : "Second half"}`, 0, 0, { layer: "STATISTICS" });
    for (const p of panels.slice(half * 2, half * 2 + 2)) y = pitchBlock(pg, img, p, 44, y, pg.W - 88, 30) + 30;
    legend(pg, 44, y + 20, pg.W - 88, 12, 28);
    pg.foot(`Each half is shown on its own page  ·  marker positions as recorded`, eventsNote);
    pages.push(pg);
  }
  return pages;
}
/** Landscape proposal: the same four production pitches with readable titles and a legend. */
export function pitchLandscape(img: HTMLImageElement, panels: PitchPanel[], home: string, away: string, eventsNote: string): PPage[] {
  const pg = new PPage("Shot Pitch Maps");
  const top = pg.head("Shot Pitch Maps", `${home} v ${away}`, 0, 0, { layer: "STATISTICS" });
  const gap = 28, w = (pg.W - 88 - gap) / 2;
  let yb = top;
  panels.forEach((p, i) => {
    const x = 44 + (i % 2) * (w + gap);
    const y = top + Math.floor(i / 2) * (((w * p.src.h) / p.src.w) + 28 + 24 + 24);
    yb = Math.max(yb, pitchBlock(pg, img, p, x, y, w, 28));
  });
  legend(pg, 44, yb + 40, pg.W - 88, 12, 28);
  pg.foot("Marker positions as recorded", eventsNote);
  return [pg];
}
