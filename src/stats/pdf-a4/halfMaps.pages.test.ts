// Page-level check of the half-by-half maps on the real Ballylanders v Galbally
// match, rendered at the production A4 canvas size (1920 × 1358).
//
// Every marker the Restart, Turnover and Free Kick pages draw is captured as
// drawn (position, colour), mapped back to pitch space, and matched to its
// source event: one marker per event (overlapping markers included), in the
// right column and half, with the right colour, at the source position turned
// once to the home team's view. The same match stored the other way round
// (first-half direction LEFT, every coordinate turned 180°) must draw the
// same markers in the same places.
import { beforeEach, describe, expect, it } from "vitest";
import {
  makeFreeAnalysisPage,
  makeRestartVisualPage,
  makeTurnoverVisualPage,
  type PdfExportEvent,
} from "../reviewPdfExport";
import { buildMatchReport } from "../reporting/matchReport";
import { loadBallylandersGalballyFixture } from "../reporting/ballylanders-galbally-real-fixture";
import { resolveRestartOwner, restartWinningSide } from "../restarts/restartMetrics";
import type { AttackingDirection } from "../zones/zone-orientation";

const C = {
  restartKept: "#22d3ee", restartLost: "#fb7185", toWon: "#a78bfa", toLost: "#f97316",
  freeFor: "#818cf8", freeOpp: "#f472b6",
};
const MARKER_COLOURS = new Set([...Object.values(C), "#16a34a", "#4ade80", "#fbbf24", "#ef4444", "#94a3b8"]);

type Marker = { x: number; y: number; colour: string };
type Text = { t: string; x: number; y: number };

class Ctx {
  fillStyle = ""; strokeStyle = ""; font = ""; lineWidth = 1; textBaseline = ""; textAlign = ""; globalAlpha = 1;
  markers: Marker[] = []; texts: Text[] = [];
  private off = { x: 0, y: 0 }; private stack: { x: number; y: number }[] = []; private arcAt: { x: number; y: number; r: number } | null = null;
  save() { this.stack.push({ ...this.off }); }
  restore() { this.off = this.stack.pop() ?? { x: 0, y: 0 }; }
  translate(x: number, y: number) { this.off = { x: this.off.x + x, y: this.off.y + y }; }
  beginPath() { this.arcAt = null; }
  arc(x: number, y: number, r: number) { this.arcAt = { x: x + this.off.x, y: y + this.off.y, r }; }
  fill() {
    if (this.arcAt && this.arcAt.r >= 7 && MARKER_COLOURS.has(String(this.fillStyle))) this.markers.push({ x: this.arcAt.x, y: this.arcAt.y, colour: String(this.fillStyle) });
  }
  fillText(t: string, x: number, y: number) { this.texts.push({ t, x: x + this.off.x, y: y + this.off.y }); }
  measureText(t: string) { return { width: t.length * 9 }; }
  createLinearGradient() { return { addColorStop() {} }; }
  createRadialGradient() { return { addColorStop() {} }; }
}
for (const m of ["fillRect", "strokeRect", "stroke", "moveTo", "lineTo", "ellipse", "quadraticCurveTo", "bezierCurveTo", "closePath", "setLineDash", "clip", "rect", "roundRect", "drawImage", "rotate", "scale", "setTransform"]) {
  (Ctx.prototype as unknown as Record<string, () => void>)[m] = () => {};
}
/** Mirrors legacyFrame.ts: a 1920 × 1080 page canvas becomes 1920 × 1358 when its context is taken. */
class Canvas {
  width = 1920; height = 1080; ctx = new Ctx();
  getContext() { if (this.height === 1080) this.height = 1358; return this.ctx as unknown as CanvasRenderingContext2D; }
}

const fixture = loadBallylandersGalballyFixture();

/** The same match stored the other way round: first-half direction flipped, every coordinate turned 180°. */
function flipped(events: readonly PdfExportEvent[]): PdfExportEvent[] {
  return events.map((e) => ({
    ...e, nx: 1 - e.nx, ny: 1 - e.ny,
    ...(typeof e.x === "number" ? { x: 1 - e.x } : {}), ...(typeof e.y === "number" ? { y: 1 - e.y } : {}),
  }));
}

function render(events: readonly PdfExportEvent[], dir: AttackingDirection) {
  const report = buildMatchReport({ events, homeTeam: fixture.homeTeam, awayTeam: fixture.awayTeam });
  const ev = report.events as readonly PdfExportEvent[];
  const args = [ev, "gaelic", report, fixture.homeTeam, fixture.awayTeam, 1, 1, null, dir] as const;
  // Map markers only: drop round shapes in the panel strip below the maps (possession-bar caps).
  const page = (c: HTMLCanvasElement) => {
    const ctx = (c as unknown as Canvas).ctx;
    const stripTop = Math.min(...ctx.texts.filter((t) => / SUMMARY$/.test(t.t)).map((t) => t.y)) - 20;
    ctx.markers = ctx.markers.filter((m) => m.y < stripTop);
    return ctx;
  };
  return {
    ev,
    restart: page(makeRestartVisualPage(...args)),
    turnover: page(makeTurnoverVisualPage(...args)),
    free: page(makeFreeAnalysisPage(...args)),
  };
}

type Block = { col: 0 | 1; half: "1H" | "2H" };
/** Column by x, half by the column's "SECOND HALF" band. */
function blockOf(ctx: Ctx, m: Marker): Block {
  const col = m.x < 960 ? 0 : 1;
  const band = ctx.texts.filter((t) => t.t === "SECOND HALF" && (t.x < 960 ? 0 : 1) === col)[0];
  return { col, half: m.y > band.y ? "2H" : "1H" };
}
const storedXY = (e: PdfExportEvent): [number, number] => [typeof e.x === "number" ? e.x : e.nx, typeof e.y === "number" ? e.y : e.ny];
/** Home team's view: turned 180° in the half the home team attacked left. */
function viewXY(e: PdfExportEvent, dir: AttackingDirection): [number, number] {
  const [x, y] = storedXY(e);
  const homeLeft = (e.period === "2H") !== (dir === "LEFT");
  return homeLeft ? [1 - x, 1 - y] : [x, y];
}

/**
 * Pairs markers with expected events (same block, draw order) and checks one
 * shared scale fits every marker exactly: pixel = blockOrigin + scale × view position.
 * Returns the fitted scale so other pages with the same layout can be inverted.
 */
function checkPairs(ctx: Ctx, expected: { e: PdfExportEvent; col: 0 | 1; colour: string }[], dir: AttackingDirection) {
  const groups = new Map<string, { m: Marker; v: [number, number] }[]>();
  const byBlock = new Map<string, Marker[]>();
  for (const m of ctx.markers) { const b = blockOf(ctx, m); const k = `${b.col}${b.half}`; byBlock.set(k, [...(byBlock.get(k) ?? []), m]); }
  const want = new Map<string, typeof expected>();
  for (const x of expected) { const k = `${x.col}${x.e.period}`; want.set(k, [...(want.get(k) ?? []), x]); }
  expect([...byBlock.keys()].sort()).toEqual([...want.keys()].sort());
  for (const [k, ms] of byBlock) {
    const ws = want.get(k)!;
    expect(ms.length, `markers in block ${k}`).toBe(ws.length);
    ms.forEach((m, i) => { expect(m.colour, `${ws[i].e.id} colour`).toBe(ws[i].colour); });
    groups.set(k, ms.map((m, i) => ({ m, v: viewXY(ws[i].e, dir) })));
  }
  const solveScale = (axis: 0 | 1) => {
    let num = 0, den = 0;
    for (const g of groups.values()) {
      const mp = g.reduce((s, p) => s + (axis ? p.m.y : p.m.x), 0) / g.length, mv = g.reduce((s, p) => s + p.v[axis], 0) / g.length;
      for (const p of g) { num += (p.v[axis] - mv) * ((axis ? p.m.y : p.m.x) - mp); den += (p.v[axis] - mv) ** 2; }
    }
    const scale = num / den;
    for (const g of groups.values()) {
      const mp = g.reduce((s, p) => s + (axis ? p.m.y : p.m.x), 0) / g.length, mv = g.reduce((s, p) => s + p.v[axis], 0) / g.length;
      for (const p of g) expect(Math.abs((axis ? p.m.y : p.m.x) - (mp + scale * (p.v[axis] - mv)))).toBeLessThan(1e-6);
    }
    return scale;
  };
  const sx = solveScale(0), sy = solveScale(1);
  expect(sx).toBeGreaterThan(300);   // home attacks left → right: x grows with the view position
  expect(sy).toBeGreaterThan(150);   // no single-axis mirror
  return { sx, sy, groups };
}

beforeEach(() => {
  (globalThis as { document?: unknown }).document = { createElement: (t: string) => (t === "canvas" ? new Canvas() : {}) };
});

describe("Half-by-half maps on the real match — every marker against its source event", () => {
  const dir = fixture.homeAttackingDirection;

  it("Restart Analysis: one marker per restart taken, in the taker's column and its half, cyan = kept / pink = won by the other team", () => {
    const { ev, restart } = render(fixture.events as readonly PdfExportEvent[], dir);
    const expected = ev
      .filter((e) => (e.kind === "KICKOUT_WON" || e.kind === "KICKOUT_CONCEDED") && resolveRestartOwner(e) !== null)
      .map((e) => {
        const taker = resolveRestartOwner(e)!;
        return { e, col: (taker === "FOR" ? 0 : 1) as 0 | 1, colour: restartWinningSide(e) === taker ? C.restartKept : C.restartLost };
      });
    expect(expected).toHaveLength(24);
    checkPairs(restart, expected, dir);
  });

  it("Turnover Analysis: home turnovers won (purple) left, lost (orange) right", () => {
    const { ev, turnover } = render(fixture.events as readonly PdfExportEvent[], dir);
    const won = (e: PdfExportEvent) => (e.kind === "TURNOVER_WON" && e.teamSide === "FOR") || (e.kind === "TURNOVER_LOST" && e.teamSide === "OPP");
    const lost = (e: PdfExportEvent) => (e.kind === "TURNOVER_LOST" && e.teamSide === "FOR") || (e.kind === "TURNOVER_WON" && e.teamSide === "OPP");
    const expected = ev.filter((e) => won(e) || lost(e)).map((e) => ({ e, col: (won(e) ? 0 : 1) as 0 | 1, colour: won(e) ? C.toWon : C.toLost }));
    expect(expected).toHaveLength(20);
    const { groups } = checkPairs(turnover, expected, dir);
    // Two first-half turnovers won overlap on the pitch; both are drawn.
    const h1 = groups.get("01H")!;
    expect(h1.length).toBe(3);
  });

  it("Free Kick Analysis: every marker maps back to a distinct stored free / placed-ball event of that half", () => {
    const { ev, restart, free } = render(fixture.events as readonly PdfExportEvent[], dir);
    // Same column / pitch layout as Restart Analysis: reuse its fitted scale and block origins.
    const restartExpected = ev.filter((e) => (e.kind === "KICKOUT_WON" || e.kind === "KICKOUT_CONCEDED") && resolveRestartOwner(e) !== null)
      .map((e) => { const t = resolveRestartOwner(e)!; return { e, col: (t === "FOR" ? 0 : 1) as 0 | 1, colour: restartWinningSide(e) === t ? C.restartKept : C.restartLost }; });
    const { sx, sy, groups } = checkPairs(restart, restartExpected, dir);
    const origin = (k: string) => { const g = groups.get(k)!; const p = g[0]; return { ox: p.m.x - sx * p.v[0], oy: p.m.y - sy * p.v[1] }; };
    const counts = free.texts.filter((t) => /^\d+ events$/.test(t.t) && t.y < 120).map((t) => Number(t.t.split(" ")[0]));
    expect(free.markers.length).toBe(counts.reduce((a, b) => a + b, 0));   // 18 + 15: nothing dropped
    const used = new Set<string>();
    for (const m of free.markers) {
      const b = blockOf(free, m);
      const { ox, oy } = origin(`${b.col}${b.half}`);
      const v: [number, number] = [(m.x - ox) / sx, (m.y - oy) / sy];
      const match = ev.find((e) => !used.has(e.id) && e.period === b.half && Math.hypot(viewXY(e, dir)[0] - v[0], viewXY(e, dir)[1] - v[1]) < 1e-6
        && (m.colour === (b.col === 0 ? C.freeFor : C.freeOpp) ? e.kind.startsWith("FREE_") || e.kind.startsWith("FORTY") : true));
      expect(match, `free marker at ${m.x.toFixed(1)},${m.y.toFixed(1)}`).toBeDefined();
      used.add(match!.id);
    }
  });

  it("the same match stored the other way round draws identical markers on all three pages", () => {
    const a = render(fixture.events as readonly PdfExportEvent[], dir);
    const b = render(flipped(fixture.events as readonly PdfExportEvent[]), dir === "LEFT" ? "RIGHT" : "LEFT");
    for (const page of ["restart", "turnover", "free"] as const) {
      expect(b[page].markers.length).toBe(a[page].markers.length);
      b[page].markers.forEach((m, i) => {
        expect(m.colour).toBe(a[page].markers[i].colour);
        expect(m.x).toBeCloseTo(a[page].markers[i].x, 6);
        expect(m.y).toBeCloseTo(a[page].markers[i].y, 6);
      });
    }
  });
});
