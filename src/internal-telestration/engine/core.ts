import type { Doc, Pt } from "./types";
// Telestration PoC engine — pure geometry + Canvas 2D drawing. No dependencies, no DOM except the canvas passed in.
// Stored coordinates: screen items = normalised image coords (u,v in 0..1); plane items = pitch-plane coords (PW x PD).
// All drawing for live view, handles and PNG export goes through renderDoc(), so preview == export.

export const PW = 60, PD = 40; // nominal plane rectangle (arbitrary units; NOT metres — no measurement is claimed)
export const RING_RATIO = 0.42; // screen-space ring ellipse aspect

// ---------- homography ----------
function coeffs(src: any, dst: any) {
  const A = [], b = [];
  for (let i = 0; i < 4; i++) {
    const [x, y] = src[i], [u, v] = dst[i];
    A.push([x, y, 1, 0, 0, 0, -u * x, -u * y]); b.push(u);
    A.push([0, 0, 0, x, y, 1, -v * x, -v * y]); b.push(v);
  }
  const n = 8;
  for (let i = 0; i < n; i++) {
    let m = i; for (let r = i + 1; r < n; r++) if (Math.abs(A[r][i]) > Math.abs(A[m][i])) m = r;
    if (Math.abs(A[m][i]) < 1e-12) return null;
    [A[i], A[m]] = [A[m], A[i]]; [b[i], b[m]] = [b[m], b[i]];
    for (let r = i + 1; r < n; r++) { const f = A[r][i] / A[i][i]; for (let c = i; c < n; c++) A[r][c] -= f * A[i][c]; b[r] -= f * b[i]; }
  }
  const x = Array(n).fill(0);
  for (let i = n - 1; i >= 0; i--) { let s = b[i]; for (let c = i + 1; c < n; c++) s -= A[i][c] * x[c]; x[i] = s / A[i][i]; }
  return x;
}
export function makeH(src: any, dst: any) {
  const f = coeffs(src, dst), g = coeffs(dst, src);
  if (!f || !g) return null;
  const cen = (pts: any) => [pts.reduce((a: any, p: any) => a + p[0], 0) / 4, pts.reduce((a: any, p: any) => a + p[1], 0) / 4];
  const den = (h: any, x: any, y: any) => h[6] * x + h[7] * y + 1;
  // The sign of the denominator is arbitrary; "valid" means same sign as at the quad centre (i.e. not across the horizon).
  const sf = Math.sign(den(f, cen(src)[0], cen(src)[1])) || 1, sg = Math.sign(den(g, cen(dst)[0], cen(dst)[1])) || 1;
  const ap = (h: any, s: any, x: any, y: any) => { const d = den(h, x, y); if (d * s < 1e-6) return null; return [(h[0] * x + h[1] * y + h[2]) / d, (h[3] * x + h[4] * y + h[5]) / d]; };
  return { fwd: (x: any, y: any) => ap(f, sf, x, y), inv: (x: any, y: any) => ap(g, sg, x, y) };
}
export const planeRectCorners = [[0, 0], [PW, 0], [PW, PD], [0, PD]];
export function planeH(quad: any) { return makeH(planeRectCorners, quad); }
export const defaultQuad = (): Pt[] => [[0.28, 0.36], [0.72, 0.36], [0.92, 0.86], [0.08, 0.86]]; // far-left, far-right, near-right, near-left

// ---------- curve + ribbon geometry ----------
export const quad = (p0: any, c: any, p1: any, n = 56) => { const o = []; for (let i = 0; i <= n; i++) { const t = i / n, u = 1 - t; o.push([u * u * p0[0] + 2 * u * t * c[0] + t * t * p1[0], u * u * p0[1] + 2 * u * t * c[1] + t * t * p1[1]]); } return o; };
export const midOf = (p0: any, c: any, p1: any) => [0.25 * p0[0] + 0.5 * c[0] + 0.25 * p1[0], 0.25 * p0[1] + 0.5 * c[1] + 0.25 * p1[1]];
export const controlFromMid = (p0: any, m: any, p1: any) => [2 * m[0] - 0.5 * (p0[0] + p1[0]), 2 * m[1] - 0.5 * (p0[1] + p1[1])];
const cum = (c: any) => { const L = [0]; for (let i = 1; i < c.length; i++) L.push(L[i - 1] + Math.hypot(c[i][0] - c[i - 1][0], c[i][1] - c[i - 1][1])); return L; };
const norms = (c: any) => c.map((_p: any, i: any) => { const a = c[Math.max(0, i - 1)], b = c[Math.min(c.length - 1, i + 1)]; const dx = b[0] - a[0], dy = b[1] - a[1], l = Math.hypot(dx, dy) || 1; return [-dy / l, dx / l]; });
function atLen(c: any, L: any, d: any) { let i = 1; while (i < L.length - 1 && L[i] < d) i++; const t = (d - L[i - 1]) / (L[i] - L[i - 1] || 1); return [c[i - 1][0] + (c[i][0] - c[i - 1][0]) * t, c[i - 1][1] + (c[i][1] - c[i - 1][1]) * t]; }

/** Width floor: if a projected cross-section is narrower than minW px, widen it symmetrically in screen space. */
function spread(L: any, R: any, minW: any) {
  const dx = L[0] - R[0], dy = L[1] - R[1], d = Math.hypot(dx, dy);
  if (d >= minW) return [L, R];
  const mx = (L[0] + R[0]) / 2, my = (L[1] + R[1]) / 2;
  const ux = d > 1e-6 ? dx / d : 1, uy = d > 1e-6 ? dy / d : 0;
  return [[mx + ux * minW / 2, my + uy * minW / 2], [mx - ux * minW / 2, my - uy * minW / 2]];
}
/**
 * Filled ribbon with a flared head. Geometry is built in geometry units; if `proj` is given the result is in screen px
 * and every cross-section is kept at least `minW` px wide (so ground arrows pointing away from a low camera stay legible).
 */
interface RibbonOpts { w0: number; w1: number; head: number; headW: number; proj?: (g: any) => any; minW?: number; minHead?: number }
interface DashOpts { dash: number; gap: number; w: number; head: number; headW: number; proj?: (g: any) => any; minW?: number; minHead?: number }
export function ribbonPolygon(centre: any, { w0, w1, head, headW, proj, minW = 0, minHead = 0 }: RibbonOpts) {
  const L = cum(centre), total = L[L.length - 1], nr = norms(centre);
  head = Math.min(head, total * 0.5);
  const hs = total - head;
  const P = proj || ((p: any) => p);
  const left = [], right = [];
  let idx = centre.length - 1;
  for (let i = 0; i < centre.length; i++) { if (L[i] >= hs) { idx = i; break; } }
  for (let i = 0; i <= idx; i++) {
    const w = w0 + (w1 - w0) * Math.min(1, L[i] / Math.max(hs, 1e-9));
    let l = P([centre[i][0] + nr[i][0] * w / 2, centre[i][1] + nr[i][1] * w / 2]), r = P([centre[i][0] - nr[i][0] * w / 2, centre[i][1] - nr[i][1] * w / 2]);
    if (!l || !r) return null;
    if (proj && minW) [l, r] = spread(l, r, minW * (0.6 + 0.4 * Math.min(1, L[i] / Math.max(hs, 1e-9))));
    left.push(l); right.push(r);
  }
  let hl = P([centre[idx][0] + nr[idx][0] * headW / 2, centre[idx][1] + nr[idx][1] * headW / 2]), hr = P([centre[idx][0] - nr[idx][0] * headW / 2, centre[idx][1] - nr[idx][1] * headW / 2]);
  const tip = P(centre[centre.length - 1]);
  if (!hl || !hr || !tip) return null;
  if (proj && minHead) [hl, hr] = spread(hl, hr, minHead);
  return [...left, hl, tip, hr, ...right.reverse()];
}
export function dashPolygons(centre: any, { dash, gap, w, head, headW, proj, minW = 0, minHead = 0 }: DashOpts) {
  const L = cum(centre), total = L[L.length - 1];
  head = Math.min(head, total * 0.5);
  const P = proj || ((p: any) => p);
  const end = total - head * 0.85, out = [];
  for (let d = 0; d < end; d += dash + gap) {
    const e = Math.min(d + dash, end), seg = [];
    for (let k = 0; k <= 4; k++) seg.push(atLen(centre, L, d + (e - d) * k / 4));
    const nr = norms(seg), l = [], r = [];
    for (let i = 0; i < seg.length; i++) {
      let a = P([seg[i][0] + nr[i][0] * w / 2, seg[i][1] + nr[i][1] * w / 2]), b = P([seg[i][0] - nr[i][0] * w / 2, seg[i][1] - nr[i][1] * w / 2]);
      if (!a || !b) return null;
      if (proj && minW) [a, b] = spread(a, b, minW);
      l.push(a); r.push(b);
    }
    out.push([...l, ...r.reverse()]);
  }
  const bs = atLen(centre, L, total - head), a0 = atLen(centre, L, Math.max(0, total - head - 0.5));
  const dx = bs[0] - a0[0], dy = bs[1] - a0[1], l = Math.hypot(dx, dy) || 1, n = [-dy / l, dx / l];
  let h1 = P([bs[0] + n[0] * headW / 2, bs[1] + n[1] * headW / 2]), h2 = P([bs[0] - n[0] * headW / 2, bs[1] - n[1] * headW / 2]); const tip = P(centre[centre.length - 1]);
  if (!h1 || !h2 || !tip) return null;
  if (proj && minHead) [h1, h2] = spread(h1, h2, minHead);
  out.push([h1, tip, h2]);
  return out;
}

// ---------- point / hit helpers ----------
export function inPoly(p: any, poly: any) { let c = false; for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) { const [xi, yi] = poly[i], [xj, yj] = poly[j]; if ((yi > p[1]) !== (yj > p[1]) && p[0] < (xj - xi) * (p[1] - yi) / (yj - yi) + xi) c = !c; } return c; }
export function distSeg(p: any, a: any, b: any) { const dx = b[0] - a[0], dy = b[1] - a[1], l2 = dx * dx + dy * dy; let t = l2 ? ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / l2 : 0; t = Math.max(0, Math.min(1, t)); return Math.hypot(p[0] - (a[0] + t * dx), p[1] - (a[1] + t * dy)); }
export function distPoly(p: any, pts: any, closed: any) { let m = Infinity; for (let i = 0; i < pts.length - (closed ? 0 : 1); i++) m = Math.min(m, distSeg(p, pts[i], pts[(i + 1) % pts.length])); return m; }

// ---------- per-item coordinate frame ----------
export function frameOf(item: any, V: any) {
  if (item.space === "plane") {
    return {
      u: 0.3, toG: (p: any) => p, fromG: (g: any) => g,
      toPx: (g: any) => { const q = V.pl && V.pl.fwd(g[0], g[1]); return q && [q[0] * V.W, q[1] * V.H]; },
      pxToG: (x: any, y: any) => V.pl && V.pl.inv(x / V.W, y / V.H),
    };
  }
  return { u: V.W / 200, toG: (p: any) => [p[0] * V.W, p[1] * V.H], fromG: (g: any) => [g[0] / V.W, g[1] / V.H], toPx: (g: any) => g, pxToG: (x: any, y: any) => [x, y] };
}
const projAll = (fr: any, gs: any) => { const o = []; for (const g of gs) { const q = fr.toPx(g); if (!q) return null; o.push(q); } return o; };

// ---------- drawing primitives ----------
function poly(ctx: any, pts: any) { ctx.beginPath(); pts.forEach((p: any, i: any) => (i ? ctx.lineTo(p[0], p[1]) : ctx.moveTo(p[0], p[1]))); ctx.closePath(); }
function line(ctx: any, pts: any) { ctx.beginPath(); pts.forEach((p: any, i: any) => (i ? ctx.lineTo(p[0], p[1]) : ctx.moveTo(p[0], p[1]))); }
const rgba = (hex: any, a: any) => { const n = parseInt(hex.slice(1), 16); return `rgba(${n >> 16},${(n >> 8) & 255},${n & 255},${a})`; };
function lighten(hex: any, k: any) { const n = parseInt(hex.slice(1), 16); const f = (c: any) => Math.round(c + (255 - c) * k); return `rgb(${f(n >> 16)},${f((n >> 8) & 255)},${f(n & 255)})`; }

export function pillLabel(ctx: any, x: any, y: any, text: any, color: any, S: any) {
  ctx.save(); ctx.font = `600 ${Math.round(18 * S)}px Inter,system-ui,sans-serif`;
  const w = ctx.measureText(text).width + 28 * S, h = 32 * S;
  ctx.fillStyle = "rgba(6,21,15,.86)"; ctx.strokeStyle = color; ctx.lineWidth = 1.6 * S;
  ctx.beginPath(); ctx.roundRect(x - w / 2, y - h / 2, w, h, h / 2); ctx.fill(); ctx.stroke();
  ctx.fillStyle = "#fff"; ctx.textAlign = "center"; ctx.textBaseline = "middle"; ctx.fillText(text, x, y + 0.5 * S); ctx.restore();
}

// ---------- item renderers: each returns hit geometry {polys, lines, anchor} ----------
function drawArrow(ctx: any, it: any, V: any) {
  const fr = frameOf(it, V), g = it.pts.map(fr.toG), u = fr.u * (it.width ?? 1);
  const centre = quad(g[0], g[1], g[2], 64);
  let px;
  const style = it.style || "tapered", plane = it.space === "plane";
  const pj: { proj?: (g: any) => any; minW?: number; minHead?: number } = plane ? { proj: fr.toPx, minW: V.W * 0.011 * (it.width ?? 1), minHead: V.W * 0.026 * (it.width ?? 1) } : {};
  let polys;
  if (style === "dashed") polys = dashPolygons(centre, { dash: 5 * u, gap: 3.4 * u, w: 1.5 * u, head: 8 * u, headW: 5.4 * u, ...pj });
  else if (style === "solid") polys = [ribbonPolygon(centre, { w0: 1.7 * u, w1: 1.7 * u, head: 8.5 * u, headW: 5.6 * u, ...pj })];
  else polys = [ribbonPolygon(centre, { w0: 0.9 * u, w1: 2.5 * u, head: 9 * u, headW: 6 * u, ...pj })];
  if (!polys || polys.some((p) => !p)) return null;
  px = plane ? polys : (() => { const o = []; for (const p of polys) { const q = projAll(fr, p); if (!q) return null; o.push(q); } return o; })();
  if (!px) return null;
  const a = fr.toPx(centre[0]), b = fr.toPx(centre[centre.length - 1]);
  if (!a || !b) return null;
  const col = it.color, alpha = it.opacity ?? 0.96;
  ctx.save(); ctx.globalAlpha = alpha;
  if (style === "tapered") {
    const gr = ctx.createLinearGradient(a[0], a[1], b[0], b[1]);
    gr.addColorStop(0, rgba(col, 0.3)); gr.addColorStop(0.5, rgba(col, 0.96)); gr.addColorStop(1, lighten(col, 0.18));
    ctx.shadowColor = "rgba(0,0,0,.55)"; ctx.shadowBlur = 9 * V.S; ctx.shadowOffsetY = 3 * V.S;
    ctx.fillStyle = gr; poly(ctx, px[0]); ctx.fill();
    ctx.shadowColor = "transparent"; ctx.strokeStyle = "rgba(255,255,255,.9)"; ctx.lineWidth = 1.6 * V.S; ctx.lineJoin = "round"; ctx.stroke();
  } else {
    ctx.shadowColor = "rgba(0,0,0,.6)"; ctx.shadowBlur = 6 * V.S; ctx.shadowOffsetY = 2 * V.S;
    ctx.fillStyle = style === "dashed" ? "#ffffff" : col;
    if (style === "dashed" && col) ctx.fillStyle = lighten(col, 0.82);
    for (const p of px) { poly(ctx, p); ctx.fill(); }
    if (style === "solid") { ctx.shadowColor = "transparent"; ctx.strokeStyle = "rgba(255,255,255,.85)"; ctx.lineWidth = 1.4 * V.S; poly(ctx, px[0]); ctx.stroke(); }
  }
  ctx.restore();
  const mid = fr.toPx(midOf(g[0], g[1], g[2]));
  return { polys: px, lines: [], anchor: mid };
}

// Ring / hexagon / spot footprint = an UPRIGHT ellipse (never rotated) centred on the feet.
// Width comes from the pitch plane when "plane" space is on (so rings shrink with distance) but the aspect ratio is clamped to a
// sensible ground-disc range, so an unaligned or skewed grid can no longer tilt or balloon a marker (root cause RC3).
export const RING_MIN = 0.28, RING_MAX = 0.52;
export function ringEllipse(it: any, V: any) {
  const fr = frameOf(it, V), c = fr.toG(it.p), R = (it.r ?? 5) * fr.u, cp = fr.toPx(c); if (!cp || !isFinite(cp[0]) || !isFinite(cp[1])) return null;
  const dk = it.dk ?? 1;   // independent depth (front-to-back) scale, set by the coach
  if (it.space !== "plane") return { c: cp, rx: R, ry: R * RING_RATIO * dk };
  let x0 = Infinity, x1 = -Infinity;
  for (let i = 0; i < 24; i++) { const a = (i / 24) * Math.PI * 2, q = fr.toPx([c[0] + R * Math.cos(a), c[1] + R * Math.sin(a)]); if (!q || !isFinite(q[0])) return null; x0 = Math.min(x0, q[0]); x1 = Math.max(x1, q[0]); }
  const rx = (x1 - x0) / 2; if (!(rx > 0.5) || rx > V.W) return null; return { c: cp, rx, ry: rx * RING_RATIO * dk };
}
function ringSamples(it: any, V: any, scale = 1, n = 64) {
  const e = ringEllipse(it, V); if (!e) return null; const out = [];
  for (let i = 0; i < n; i++) { const a = (i / n) * Math.PI * 2; out.push([e.c[0] + e.rx * scale * Math.cos(a), e.c[1] + e.ry * scale * Math.sin(a)]); }
  return out;
}
function drawRing(ctx: any, it: any, V: any) {
  const outer = ringSamples(it, V, 1), inner = ringSamples(it, V, 0.66);
  if (!outer) return null;
  const col = it.color, alpha = it.opacity ?? 1, sw = Math.max(2 * (V.fl ?? 1), V.W * 0.0026 * (it.width ?? 1));
  ctx.save(); ctx.globalAlpha = alpha;
  // glow + faint fill
  ctx.shadowColor = rgba(col, 0.9); ctx.shadowBlur = 16 * V.S; ctx.fillStyle = rgba(col, 0.16); poly(ctx, outer); ctx.fill();
  ctx.shadowColor = "rgba(0,0,0,.5)"; ctx.shadowBlur = 4 * V.S; ctx.shadowOffsetY = 2 * V.S;
  // back half full strength, front half faded so the ring reads as passing *behind* the player's legs
  const n = outer.length, fade = V.frontFade ? 0.5 : 1;
  const arc = (pts: any, from: any, to: any, a: any, w: any, c: any) => { ctx.globalAlpha = alpha * a; ctx.strokeStyle = c; ctx.lineWidth = w; ctx.beginPath(); for (let i = from; i <= to; i++) { const p = pts[i % n]; i === from ? ctx.moveTo(p[0], p[1]) : ctx.lineTo(p[0], p[1]); } ctx.stroke(); };
  ctx.lineCap = "round";
  arc(outer, n / 2, n, 1, sw, col);       // angles pi..2pi => smaller y => far side
  arc(outer, 0, n / 2, fade, sw, col);    // near side
  ctx.shadowColor = "transparent";
  if (it.style !== "single") { arc(inner, n / 2, n, 0.95, sw * 0.6, "#fff"); arc(inner, 0, n / 2, 0.95 * fade, sw * 0.6, "#fff"); }
  ctx.restore();
  const fr = frameOf(it, V), c = fr.toPx(fr.toG(it.p));
  const ee = ringEllipse(it, V), top = ee && [ee.c[0], ee.c[1] - ee.ry * 1.9];
  return { polys: [outer], lines: [], anchor: top, centre: c };
}

function zoneGeometry(it: any, V: any) {
  const fr = frameOf(it, V), g = it.pts.map(fr.toG);
  let pts;
  if (it.shape === "ellipse") {
    const x0 = Math.min(g[0][0], g[1][0]), x1 = Math.max(g[0][0], g[1][0]), y0 = Math.min(g[0][1], g[1][1]), y1 = Math.max(g[0][1], g[1][1]);
    const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2, rx = (x1 - x0) / 2, ry = (y1 - y0) / 2;
    pts = []; for (let i = 0; i < 56; i++) { const a = (i / 56) * Math.PI * 2; pts.push([cx + rx * Math.cos(a), cy + ry * Math.sin(a)]); }
  } else {
    pts = []; for (let i = 0; i < g.length; i++) { const a = g[i], b = g[(i + 1) % g.length]; for (let s = 0; s < 10; s++) pts.push([a[0] + (b[0] - a[0]) * s / 10, a[1] + (b[1] - a[1]) * s / 10]); }
  }
  return projAll(fr, pts);
}
function drawZone(ctx: any, it: any, V: any) {
  const px = zoneGeometry(it, V); if (!px) return null;
  const col = it.color, op = it.opacity ?? 0.34, bw = Math.max(2 * (V.fl ?? 1), V.W * 0.0022 * (it.width ?? 1));
  ctx.save();
  ctx.shadowColor = rgba(col, 0.85); ctx.shadowBlur = 18 * V.S; ctx.fillStyle = rgba(col, op * 0.7); poly(ctx, px); ctx.fill();
  ctx.shadowColor = "transparent"; ctx.fillStyle = rgba(col, op * 0.75); poly(ctx, px); ctx.fill();
  if (it.hatch) { ctx.save(); poly(ctx, px); ctx.clip(); ctx.strokeStyle = rgba(col, 0.4); ctx.lineWidth = 2 * V.S; for (let k = -V.H; k < V.W + V.H; k += 14 * V.S) { ctx.beginPath(); ctx.moveTo(k, 0); ctx.lineTo(k + V.H, V.H); ctx.stroke(); } ctx.restore(); }
  ctx.shadowColor = "rgba(0,0,0,.5)"; ctx.shadowBlur = 4 * V.S; ctx.shadowOffsetY = 1.5 * V.S;
  ctx.strokeStyle = col; ctx.lineWidth = bw; ctx.lineJoin = "round"; poly(ctx, px); ctx.stroke();
  ctx.restore();
  const c = px.reduce((a, p) => [a[0] + p[0] / px.length, a[1] + p[1] / px.length], [0, 0]);
  return { polys: [px], lines: [], anchor: c };
}

function ringGround(it: any, V: any) { const fr = frameOf(it, V); return fr.toPx(fr.toG(it.p)); }
function drawLink(ctx: any, it: any, V: any, byId: any) {
  const pts = it.ids.map((id: any) => byId.get(id)).filter(Boolean).map((r: any) => ringGround(r, V)).filter(Boolean);
  if (pts.length < 2) return null;
  const col = it.color, S = V.S;
  ctx.save(); ctx.globalAlpha = it.opacity ?? 1;
  if (it.closed && pts.length >= 3) { ctx.fillStyle = rgba(col, 0.2); poly(ctx, pts); ctx.fill(); }
  const stroke = (w: any, c: any, blur: any) => { ctx.lineWidth = w; ctx.strokeStyle = c; ctx.lineCap = "round"; ctx.lineJoin = "round"; ctx.shadowColor = blur ? c : "transparent"; ctx.shadowBlur = blur || 0; it.closed && pts.length >= 3 ? poly(ctx, pts) : line(ctx, pts); ctx.stroke(); };
  const w = Math.max(2 * (V.fl ?? 1), V.W * 0.0019 * (it.width ?? 1));
  stroke(w * 4, rgba(col, 0.45), 14 * S); ctx.shadowColor = "rgba(0,0,0,.5)"; ctx.shadowBlur = 4 * S; stroke(w * 2.1, "#fff", 0); ctx.shadowColor = "transparent"; stroke(w, col, 0);
  ctx.restore();
  const mid = pts.reduce((a: any, p: any) => [a[0] + p[0] / pts.length, a[1] + p[1] / pts.length], [0, 0]);
  return { polys: it.closed && pts.length >= 3 ? [pts] : [], lines: [pts], closed: !!it.closed, anchor: mid };
}


// ================= "v2" look: flat, ground-lying, matte (benchmark-driven) =================
function drawBeam(ctx: any, it: any, V: any) {
  const outer = ringSamples(it, V, 1); if (!outer) return null; const col = it.color, hpx = (it.beamH ?? 0.30) * V.H;
  let l = outer[0], r = outer[0]; for (const p of outer) { if (p[0] < l[0]) l = p; if (p[0] > r[0]) r = p; }
  const gr = ctx.createLinearGradient(0, l[1], 0, l[1] - hpx); gr.addColorStop(0, rgba(col, 0.55)); gr.addColorStop(0.6, rgba(col, 0.18)); gr.addColorStop(1, rgba(col, 0));
  ctx.save(); ctx.fillStyle = gr; ctx.beginPath(); ctx.moveTo(l[0], l[1]); ctx.lineTo(l[0], l[1] - hpx); ctx.lineTo(r[0], r[1] - hpx); ctx.lineTo(r[0], r[1]); ctx.closePath(); ctx.fill();
  poly(ctx, outer); ctx.fillStyle = rgba(col, 0.5); ctx.fill(); ctx.strokeStyle = rgba(col, 0.95); ctx.lineWidth = Math.max(1.5 * (V.fl ?? 1), V.W * 0.0014); ctx.stroke(); ctx.restore();
  const fr = frameOf(it, V), c = fr.toPx(fr.toG(it.p)); return { polys: [outer], lines: [], anchor: [c[0], c[1] - hpx], centre: c };
}
function drawRing2(ctx: any, it: any, V: any) {
  const hex = it.style === "hex", N = hex ? 6 : 64;
  const outer = ringSamples(it, V, 1, N), inner = ringSamples(it, V, it.style === "single" ? 0.80 : hex ? 0.70 : 0.83, N);
  if (!outer) return null;
  const col = it.color, S = V.S, alpha = it.opacity ?? 0.9;
  ctx.save(); ctx.globalAlpha = alpha;
  if (it.style === "single") { // thin crisp single ring
    ctx.beginPath(); outer.forEach((p, i) => (i ? ctx.lineTo(p[0], p[1]) : ctx.moveTo(p[0], p[1]))); ctx.closePath();
    ctx.shadowColor = "rgba(0,0,0,.35)"; ctx.shadowBlur = 3 * S; ctx.lineWidth = Math.max(1.6 * (V.fl ?? 1), V.W * 0.0016 * (it.width ?? 1)); ctx.strokeStyle = col; ctx.stroke();
  } else { // flat band (even-odd annulus): reads as paint on the turf
    ctx.beginPath(); outer.forEach((p, i) => (i ? ctx.lineTo(p[0], p[1]) : ctx.moveTo(p[0], p[1]))); ctx.closePath();
    inner!.forEach((p: any, i: any) => (i ? ctx.lineTo(p[0], p[1]) : ctx.moveTo(p[0], p[1]))); ctx.closePath();
    ctx.fillStyle = col; ctx.shadowColor = "rgba(0,0,0,.30)"; ctx.shadowBlur = 2.5 * S; ctx.fill("evenodd");
  }
  ctx.restore();
  const fr = frameOf(it, V), c = fr.toPx(fr.toG(it.p));
  const ee = ringEllipse(it, V), top = ee && [ee.c[0], ee.c[1] - ee.ry * 1.9];
  return { polys: [outer], lines: [], anchor: top, centre: c };
}
function arrowPolys(it: any, V: any) {
  const fr = frameOf(it, V), g = it.pts.map(fr.toG), u = fr.u * (it.width ?? 1), centre = quad(g[0], g[1], g[2], 64);
  const plane = it.space === "plane", style = it.style || "tapered";
  const pj: { proj?: (g: any) => any; minW?: number; minHead?: number } = plane ? { proj: fr.toPx, minW: V.W * 0.009 * (it.width ?? 1), minHead: V.W * 0.022 * (it.width ?? 1) } : {};
  let polys;
  if (style === "dashed") polys = dashPolygons(centre, { dash: 4.4 * u, gap: 3.6 * u, w: 0.95 * u, head: 6.6 * u, headW: 4.4 * u, ...pj });
  else if (style === "solid") polys = [ribbonPolygon(centre, { w0: 1.3 * u, w1: 1.3 * u, head: 7.5 * u, headW: 5 * u, ...pj })];
  else polys = [ribbonPolygon(centre, { w0: 0.8 * u, w1: 2.2 * u, head: 8 * u, headW: 5.4 * u, ...pj })];
  if (!polys || polys.some((p) => !p)) return null;
  const px = plane ? polys : polys.map((p) => projAll(fr, p));
  if (px.some((p) => !p)) return null;
  return { fr, g, px, centre, style };
}
function drawArrow2(ctx: any, it: any, V: any) {
  const A = arrowPolys(it, V); if (!A) return null; const { fr, g, px, style } = A, S = V.S, col = it.color, alpha = it.opacity ?? 0.9;
  const look = it.look || "flat"; // "flat" painted | "slab" extruded broadcast style
  const fill = (ps: any, c: any) => { for (const p of ps) { poly(ctx, p); ctx.fillStyle = c; ctx.fill(); } };
  ctx.save();
  if (look === "slab") {
    const t = Math.max(2.2 * S, V.W * 0.0042 * (it.width ?? 1)), off = (ps: any, dy: any) => ps.map((p: any) => p.map(([x, y]: number[]) => [x, y + dy]));
    ctx.globalAlpha = 0.34; ctx.filter = `blur(${3.5 * S}px)`; fill(off(px, t * 1.9), "#000"); ctx.filter = "none";    // soft contact shadow
    ctx.globalAlpha = 1; for (let k = t; k >= 1; k -= 1) fill(off(px, k), "#0d2a5a");                              // extruded side face
    ctx.globalAlpha = alpha; fill(px, col);                                                                         // lit top face
  } else {
    ctx.globalAlpha = alpha; ctx.shadowColor = "rgba(0,0,0,.22)"; ctx.shadowBlur = 2 * S; ctx.shadowOffsetY = 1 * S; fill(px, style === "dashed" ? col : col);
  }
  ctx.restore();
  return { polys: px, lines: [], anchor: fr.toPx(midOf(g[0], g[1], g[2])) };
}
function drawLink2(ctx: any, it: any, V: any, byId: any) {
  const pts = it.ids.map((id: any) => byId.get(id)).filter(Boolean).map((r: any) => ringGround(r, V)).filter(Boolean);
  if (pts.length < 2) return null; const col = it.color, S = V.S; ctx.save(); ctx.globalAlpha = it.opacity ?? 0.95;
  const closed = it.closed && pts.length >= 3;
  if (closed) { ctx.fillStyle = rgba(col, it.fill ?? 0.22); poly(ctx, pts); ctx.fill(); }
  const w = Math.max(1.5 * (V.fl ?? 1), V.W * 0.0011 * (it.width ?? 1));
  ctx.lineCap = "round"; ctx.lineJoin = "round"; ctx.shadowColor = "rgba(0,0,0,.35)"; ctx.shadowBlur = 2.5 * S; ctx.strokeStyle = col; ctx.lineWidth = w; closed ? poly(ctx, pts) : line(ctx, pts); ctx.stroke();
  ctx.restore();
  const mid = pts.reduce((a: any, p: any) => [a[0] + p[0] / pts.length, a[1] + p[1] / pts.length], [0, 0]);
  return { polys: closed ? [pts] : [], lines: [pts], closed: !!closed, anchor: mid };
}
function drawZone2(ctx: any, it: any, V: any) {
  const px = zoneGeometry(it, V); if (!px) return null; const col = it.color, op = it.opacity ?? 0.26, S = V.S, bw = Math.max(1.5 * (V.fl ?? 1), V.W * 0.0014 * (it.width ?? 1));
  ctx.save(); ctx.fillStyle = rgba(col, op); poly(ctx, px); ctx.fill();
  if (it.hatch) { ctx.save(); poly(ctx, px); ctx.clip(); ctx.strokeStyle = rgba(col, 0.38); ctx.lineWidth = 1.6 * S; for (let k = -V.H; k < V.W + V.H; k += 12 * S) { ctx.beginPath(); ctx.moveTo(k, 0); ctx.lineTo(k + V.H, V.H); ctx.stroke(); } ctx.restore(); }
  ctx.shadowColor = "rgba(0,0,0,.3)"; ctx.shadowBlur = 2 * S; ctx.strokeStyle = rgba(col, 0.95); ctx.lineWidth = bw; ctx.lineJoin = "round"; poly(ctx, px); ctx.stroke(); ctx.restore();
  const c = px.reduce((a, p) => [a[0] + p[0] / px.length, a[1] + p[1] / px.length], [0, 0]);
  return { polys: [px], lines: [], anchor: c };
}

// ================= "v3" look: two families — V.family = "flat" (Professional Flat) | "broadcast" =================
function shade(hex: any, k: any) { const n = parseInt(hex.slice(1), 16); const f = (c: any) => Math.round(c * (1 - k)); return `rgb(${f(n >> 16)},${f((n >> 8) & 255)},${f(n & 255)})`; }
function offCanvas(ctx: any) { const c = ctx.canvas.ownerDocument.createElement("canvas"); c.width = ctx.canvas.width; c.height = ctx.canvas.height; return c; }
const isBc = (V: any) => V.family === "broadcast";
function drawRing3(ctx: any, it: any, V: any) {
  const bc = isBc(V), style = (!it.style || it.style === "double") ? (bc ? "hex" : "band") : it.style, hex = style === "hex", N = hex ? 6 : 72;
  const outer = ringSamples(it, V, 1, N); if (!outer) return null;
  const inner = ringSamples(it, V, style === "single" ? 0.86 : hex ? 0.72 : 0.64, N), col = it.color, alpha = it.opacity ?? 0.95;
  const path = (...as: any[]) => { ctx.beginPath(); for (const a of as) { a.forEach((p: any, i: any) => (i ? ctx.lineTo(p[0], p[1]) : ctx.moveTo(p[0], p[1]))); ctx.closePath(); } };
  ctx.save();
  if (hex) { // broadcast hex marker: faint ground disc, solid hex band, fine white outer keyline
    const rim = ringSamples(it, V, 1.16, 6);
    ctx.globalAlpha = alpha * 0.22; path(inner); ctx.fillStyle = col; ctx.fill();
    ctx.globalAlpha = alpha; path(outer, inner); ctx.fillStyle = col; ctx.fill("evenodd");
    ctx.globalAlpha = alpha * 0.9; path(rim); ctx.strokeStyle = "#fff"; ctx.lineWidth = Math.max(1.3 * (V.fl ?? 1), V.W * 0.0013); ctx.lineJoin = "miter"; ctx.stroke();
  } else if (style === "single") {
    ctx.globalAlpha = alpha; path(outer); ctx.strokeStyle = col; ctx.lineWidth = Math.max(2 * (V.fl ?? 1), V.W * 0.002 * (it.width ?? 1)); ctx.stroke();
  } else { // flat paint band — thick, matte, no glow
    ctx.globalAlpha = alpha; path(outer, inner); ctx.fillStyle = col; ctx.fill("evenodd");
  }
  ctx.restore();
  const fr = frameOf(it, V), c = fr.toPx(fr.toG(it.p)), g = fr.toG(it.p);
  const top = fr.toPx([g[0], g[1] - (it.r ?? 5) * fr.u * 1.9]);
  return { polys: [outer], lines: [], anchor: top, centre: c };
}
function arrowPolys3(it: any, V: any) {
  const fr = frameOf(it, V), g = it.pts.map(fr.toG), u = fr.u * (it.width ?? 1), centre = quad(g[0], g[1], g[2], 64);
  const style = it.style || "tapered", bc = isBc(V), k = bc ? 1.12 : 1;
  const dsh = style === "dashed", pj = { proj: fr.toPx, minW: V.W * (dsh ? 0.0042 : 0.0095) * (it.width ?? 1), minHead: V.W * 0.026 * (it.width ?? 1) };
  let polys;   // head ≈ 2.9× shaft width, head length ≈ 1.35× head width; solid ribbon keeps a constant shaft
  if (style === "dashed") polys = dashPolygons(centre, { dash: 3.0 * u, gap: 2.0 * u, w: 0.8 * u * k, head: 5.6 * u * k, headW: 4.2 * u * k, ...pj });
  else if (style === "solid") polys = [ribbonPolygon(centre, { w0: 1.45 * u * k, w1: 1.45 * u * k, head: 5.8 * u * k, headW: 4.3 * u * k, ...pj })];
  else polys = [ribbonPolygon(centre, { w0: 1.0 * u * k, w1: 1.7 * u * k, head: 6.0 * u * k, headW: 4.6 * u * k, ...pj })];
  if (!polys || polys.some((p) => !p)) return null;
  return { fr, g, px: polys, centre, style };
}
function drawArrow3(ctx: any, it: any, V: any) {
  const A = arrowPolys3(it, V); if (!A) return null; const { fr, g, px } = A, S = V.S, col = it.color, alpha = it.opacity ?? 0.95;
  const fill = (ps: any, c: any) => { for (const p of ps) { poly(ctx, p); ctx.fillStyle = c; ctx.fill(); } };
  const off = (ps: any, dx: any, dy: any) => ps.map((p: any) => p.map(([x, y]: number[]) => [x + dx, y + dy]));
  ctx.save();
  if (isBc(V)) {
    const t = Math.max(2.4 * S, V.W * 0.0042 * (it.width ?? 1));
    const tmp = offCanvas(ctx), tc = tmp.getContext("2d");   // soft cast shadow (light from upper-left) + tight contact shadow
    const f2 = (ps: any, c: any) => { for (const p of ps) { tc.beginPath(); p.forEach((q: any, i: any) => (i ? tc.lineTo(q[0], q[1]) : tc.moveTo(q[0], q[1]))); tc.closePath(); tc.fillStyle = c; tc.fill(); } };
    f2(off(px, t * 1.5, t * 2.3), "#000"); ctx.globalAlpha = 0.36; ctx.filter = `blur(${5 * S}px)`; ctx.drawImage(tmp, 0, 0); ctx.filter = "none";
    tc.clearRect(0, 0, tmp.width, tmp.height); f2(off(px, t * 0.5, t * 1.0), "#000"); ctx.globalAlpha = 0.5; ctx.filter = `blur(${1.6 * S}px)`; ctx.drawImage(tmp, 0, 0); ctx.filter = "none";
    ctx.globalAlpha = 1; const side = shade(col, 0.62); for (let k = t; k >= 1; k -= 1) fill(off(px, 0, k), side);   // extruded side face
    ctx.globalAlpha = alpha; fill(px, col);
    ctx.globalAlpha = 0.55; ctx.lineWidth = Math.max(1, 1.1 * S); ctx.strokeStyle = lighten(col, 0.65); ctx.lineJoin = "round"; for (const p of px) { poly(ctx, p); ctx.stroke(); }   // lit top edge
  } else {
    ctx.globalAlpha = 0.34; ctx.lineJoin = "round"; ctx.lineWidth = 2.6 * S; ctx.strokeStyle = "#000"; for (const p of px) { poly(ctx, p); ctx.stroke(); }  // thin matte casing keeps edge legible on blur
    ctx.globalAlpha = alpha; fill(px, col);
  }
  ctx.restore();
  return { polys: px, lines: [], anchor: fr.toPx(midOf(g[0], g[1], g[2])) };
}
function drawLink3(ctx: any, it: any, V: any, byId: any) {
  const pts = it.ids.map((id: any) => byId.get(id)).filter(Boolean).map((r: any) => ringGround(r, V)).filter(Boolean);
  if (pts.length < 2) return null; const col = it.color, S = V.S, bc = isBc(V); ctx.save();
  const closed = it.closed && pts.length >= 3, w = Math.max(2.2 * (V.fl ?? 1), V.W * (bc ? 0.0019 : 0.0026) * (it.width ?? 1));
  const path = () => (closed ? poly(ctx, pts) : line(ctx, pts));
  ctx.lineCap = "round"; ctx.lineJoin = "round";
  if (closed) { ctx.globalAlpha = it.fill ?? (bc ? 0.26 : 0.2); ctx.fillStyle = col; poly(ctx, pts); ctx.fill(); }
  ctx.globalAlpha = 0.38; ctx.strokeStyle = "#000"; ctx.lineWidth = w + 2.4 * S; path(); ctx.stroke();   // matte dark casing
  ctx.globalAlpha = it.opacity ?? 1; ctx.strokeStyle = col; ctx.lineWidth = w; path(); ctx.stroke();
  ctx.restore();
  const mid = pts.reduce((a: any, p: any) => [a[0] + p[0] / pts.length, a[1] + p[1] / pts.length], [0, 0]);
  return { polys: closed ? [pts] : [], lines: [pts], closed: !!closed, anchor: mid };
}
function drawZone3(ctx: any, it: any, V: any) {
  const px = zoneGeometry(it, V); if (!px) return null; const col = it.color, bc = isBc(V), S = V.S, op = it.opacity ?? (bc ? 0.3 : 0.26);
  const bw = Math.max(2.2 * (V.fl ?? 1), V.W * 0.0024 * (it.width ?? 1));
  ctx.save(); ctx.lineJoin = "round";
  ctx.fillStyle = rgba(col, op); poly(ctx, px); ctx.fill();
  if (bc) { // premium: soft inner rim light + crisp white-edged border
    ctx.save(); poly(ctx, px); ctx.clip(); ctx.filter = `blur(${7 * S}px)`; ctx.strokeStyle = rgba(col, 0.55); ctx.lineWidth = 22 * S; poly(ctx, px); ctx.stroke(); ctx.restore(); ctx.filter = "none";
    ctx.strokeStyle = "rgba(255,255,255,.95)"; ctx.lineWidth = bw + 1.6 * S; poly(ctx, px); ctx.stroke(); ctx.strokeStyle = col; ctx.lineWidth = bw; poly(ctx, px); ctx.stroke();
  } else {
    if (it.hatch) { ctx.save(); poly(ctx, px); ctx.clip(); ctx.strokeStyle = rgba(col, 0.34); ctx.lineWidth = 1.6 * S; for (let k = -V.H; k < V.W + V.H; k += 13 * S) { ctx.beginPath(); ctx.moveTo(k, 0); ctx.lineTo(k + V.H, V.H); ctx.stroke(); } ctx.restore(); }
    ctx.globalAlpha = 0.3; ctx.strokeStyle = "#000"; ctx.lineWidth = bw + 2.2 * S; poly(ctx, px); ctx.stroke(); ctx.globalAlpha = 0.98; ctx.strokeStyle = col; ctx.lineWidth = bw; poly(ctx, px); ctx.stroke();
  }
  ctx.restore();
  const c = px.reduce((a, p) => [a[0] + p[0] / px.length, a[1] + p[1] / px.length], [0, 0]);
  return { polys: [px], lines: [], anchor: c };
}
function drawBeam3(ctx: any, it: any, V: any) { // soft spotlight: radial ground pool + tapered column with feathered sides and fade-out top
  const outer = ringSamples(it, V, 1, 48); if (!outer) return null; const col = it.color, S = V.S, hpx = (it.beamH ?? 0.30) * V.H;
  let l = outer[0], r = outer[0], t = outer[0], b = outer[0]; for (const p of outer) { if (p[0] < l[0]) l = p; if (p[0] > r[0]) r = p; if (p[1] < t[1]) t = p; if (p[1] > b[1]) b = p; }
  const cx = (l[0] + r[0]) / 2, cy = (t[1] + b[1]) / 2, rx = (r[0] - l[0]) / 2, ry = Math.max(2, (b[1] - t[1]) / 2);
  const tmp = offCanvas(ctx), tc = tmp.getContext("2d");
  // column (drawn behind the pool): width ≈ 0.8 of ring, narrowing to 0.5 at the top
  const g = tc.createLinearGradient(0, cy, 0, cy - hpx); g.addColorStop(0, rgba(col, 0.62)); g.addColorStop(0.5, rgba(col, 0.28)); g.addColorStop(1, rgba(col, 0));
  tc.fillStyle = g; tc.beginPath(); tc.moveTo(cx - rx * 1.25, cy); tc.lineTo(cx - rx * 0.8, cy - hpx); tc.lineTo(cx + rx * 0.8, cy - hpx); tc.lineTo(cx + rx * 1.25, cy); tc.closePath(); tc.fill();
  tc.globalCompositeOperation = "destination-in"; const h = tc.createLinearGradient(cx - rx * 1.25, 0, cx + rx * 1.25, 0);   // feather the sides so no hard rectangle edge
  h.addColorStop(0, "rgba(0,0,0,0)"); h.addColorStop(0.28, "rgba(0,0,0,.85)"); h.addColorStop(0.5, "rgba(0,0,0,1)"); h.addColorStop(0.72, "rgba(0,0,0,.85)"); h.addColorStop(1, "rgba(0,0,0,0)");
  tc.fillStyle = h; tc.fillRect(0, 0, tmp.width, tmp.height);
  ctx.save(); ctx.filter = `blur(${2.5 * S}px)`; ctx.drawImage(tmp, 0, 0); ctx.filter = "none";
  const rg = ctx.createRadialGradient(0, 0, 0, 0, 0, 1); rg.addColorStop(0, rgba(col, 0.5)); rg.addColorStop(0.7, rgba(col, 0.3)); rg.addColorStop(1, rgba(col, 0));
  ctx.translate(cx, cy); ctx.scale(rx * 1.08, ry * 1.08); ctx.fillStyle = rg; ctx.beginPath(); ctx.arc(0, 0, 1, 0, Math.PI * 2); ctx.fill(); ctx.restore();
  ctx.save(); ctx.globalAlpha = 0.85; ctx.strokeStyle = col; ctx.lineWidth = Math.max(1.4 * (V.fl ?? 1), V.W * 0.0014); ctx.beginPath(); outer.forEach((p, i) => (i ? ctx.lineTo(p[0], p[1]) : ctx.moveTo(p[0], p[1]))); ctx.closePath(); ctx.stroke(); ctx.restore();
  return { polys: [outer], lines: [], anchor: [cx, cy - hpx], centre: [cx, cy] };
}

// ---- "spot": physically-motivated spotlight, evaluated per pixel into an ADDITIVE light layer (V.light) ----
// mode: "volumetric" (column, small pool) | "ground" (pool + diffusion, no column) | "premium" (pool + rim + subtle column)
const sstep = (a: any, b: any, x: any) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const SPOT = {   // bw = column half-width multiplier, disc/rim/halo = ground pool, beam = column strength
  volumetric: { disc: 0.30, rim: 0.00, halo: 0.14, beam: 1.00, bw: 1.15 },
  ground:     { disc: 0.52, rim: 0.20, halo: 0.30, beam: 0.00, bw: 1.00 },
  premium:    { disc: 0.46, rim: 0.30, halo: 0.22, beam: 1.00, bw: 1.00 },
};
/** Intensity presets (coach can still fine-tune with the slider). */
export const SPOT_PRESETS: Record<string, { label: string; intensity: number }> = { subtle: { label: "Subtle", intensity: 0.75 }, standard: { label: "Standard", intensity: 1.25 }, strong: { label: "Strong", intensity: 2.1 } };
const hashN = (x: any, y: any) => { let h = Math.imul((x * 7919) | 0, 374761393) ^ Math.imul((y * 104729) | 0, 668265263); h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; };   // deterministic dither: identical exports
/** Spot geometry in px: ground ellipse, column height and half-width (shared by drawing, hit testing and handles). */
export function spotMetrics(it: any, V: any) {
  const P = (SPOT as Record<string, typeof SPOT.premium>)[it.mode || "premium"] || SPOT.premium, e = ringEllipse(it, V); if (!e) return null;
  const hpx = (it.beamR ?? 5.6) * e.rx, bw = (it.beamW ?? 2.2) * P.bw * e.rx * 0.78;   // beam height in ring radii (~player height / 3.3), width in ring radii: never image heights
  return { P, c: e.c, rx: e.rx, ry: e.ry, hpx, bw };
}
function drawSpot(ctx: any, it: any, V: any) {
  const M = spotMetrics(it, V); if (!M) return null; const { P, c, rx, hpx, bw } = M, I = it.intensity ?? 1;
  const ring = ringSamples(it, V, 1, 48); if (!ring) return null;
  const col_poly = [[c[0] - bw * 0.55, c[1]], [c[0] + bw * 0.55, c[1]], [c[0] + bw * 0.55, c[1] - hpx * 0.8], [c[0] - bw * 0.55, c[1] - hpx * 0.8]];   // selectable column (hit test only)
  if (V.layoutOnly) return { polys: P.beam ? [ring, col_poly] : [ring], lines: [], anchor: [c[0], c[1] - (P.beam ? hpx : rx * 2)], centre: c };
  const halo = ringSamples(it, V, 3.1, 48) || ring; let x0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const p of halo) { x0 = Math.min(x0, p[0]); x1 = Math.max(x1, p[0]); y1 = Math.max(y1, p[1]); }
  if (P.beam) { x0 = Math.min(x0, c[0] - bw * 1.45); x1 = Math.max(x1, c[0] + bw * 1.45); }
  x0 = Math.max(0, Math.floor(x0)); x1 = Math.min(V.W, Math.ceil(x1)); y1 = Math.min(V.H, Math.ceil(y1));
  let ryp = 0; for (const p of ring) ryp = Math.max(ryp, Math.abs(p[1] - c[1])); ryp = Math.max(2, ryp);
  const y0 = Math.max(0, Math.floor(P.beam ? c[1] - hpx : c[1] - 3 * ryp)), w = x1 - x0, h = y1 - y0; if (w < 2 || h < 2) return null;   // sprite never leaves the footage
  const col = parseInt((it.color || "#ffffff").slice(1), 16), cr = col >> 16, cg = (col >> 8) & 255, cb = col & 255;
  const pb = it.pb ? [it.pb[0] * V.W, it.pb[1] * V.H, it.pb[2] * V.W, it.pb[3] * V.H] : null;
  const img = ctx.createImageData(w, h), d = img.data;
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
    const x = x0 + i + 0.5, y = y0 + j + 0.5; let L = 0, core = 0;
    const dd = Math.hypot((x - c[0]) / rx, (y - c[1]) / ryp);   // perspective-correct radial distance on the pitch plane
    if (dd < 3.0) {
      const disc = sstep(1.25, 0.30, dd) * (0.45 + 0.55 * (1 - Math.min(1, dd)) ** 1.2);          // soft-edged illuminated pool, brighter in the middle
      const rim = P.rim * Math.exp(-(((dd - 0.97) / 0.075) ** 2));                                    // fine luminous edge
      const hal = P.halo * Math.exp(-((dd / 1.5) ** 2)) * sstep(3.0, 1.4, dd);                        // diffusion onto surrounding grass
      L += I * (P.disc * disc + rim + hal); core += disc;
    }
    if (P.beam) {
      const t = (c[1] - y) / hpx; if (t < 1) {
        const wt = bw * (0.85 + 0.55 * Math.max(0, t)), u = Math.abs(x - c[0]) / wt;
        const hz = u >= 1 ? 0 : sstep(1.0, 0.05, u);                                                  // flat-topped column with feathered sides; exactly 0 before the sprite edge
        const vt = t >= 0 ? (1 - t) ** 1.15 : sstep(1, 0, -t * hpx / (ryp * 1.1));                      // brightest at the pool, fades to nothing at the top (no top edge)
        let b = I * P.beam * 0.78 * hz * vt; if (pb) b *= 1 - 0.9 * sstep(1.3, 0.75, Math.hypot((x - pb[0]) / pb[2], (y - pb[1]) / pb[3])); L += b; core += b * hz;
      }
    }
    if (L <= 0.002) continue;
    const wht = Math.min(0.55, 0.20 + 0.35 * Math.min(1, core)), n = (hashN(x, y) - 0.5) * (1.2 / 255);    // hot core drifts to white; dither avoids banding
    const k = 0.86 * (1 - Math.exp(-1.15 * L)) + n, p = (j * w + i) * 4;
    d[p] = Math.min(255, (cr + (255 - cr) * wht) * k); d[p + 1] = Math.min(255, (cg + (255 - cg) * wht) * k); d[p + 2] = Math.min(255, (cb + (255 - cb) * wht) * k); d[p + 3] = 255;
  }
  const tmp = ctx.canvas.ownerDocument.createElement("canvas"); tmp.width = w; tmp.height = h; tmp.getContext("2d").putImageData(img, 0, 0);
  const tgt = V.light || ctx; tgt.save(); tgt.globalCompositeOperation = V.light ? "lighter" : "screen"; tgt.drawImage(tmp, x0, y0); tgt.restore();
  return { polys: P.beam ? [ring, col_poly] : [ring], lines: [], anchor: [c[0], c[1] - (P.beam ? hpx : rx * 2)], centre: c };
}

const RANK = { zone: 0, spot: 0.4, beam: 0.5, arrow: 1, link: 2, ring: 3 };
const RANK_OF = (t: string): number => (RANK as Record<string, number>)[t];

/** Draw everything. V = {W,H,S (css-ish scale), pl (plane homography or null), frontFade, hits:Map}. */
export function renderDoc(ctx: any, doc: any, V: any) {
  const byId = new Map(doc.items.map((i: any) => [i.id, i]));
  const order = doc.items.map((it: any, i: any) => [it, i]).sort((a: any, b: any) => RANK_OF(a[0].type) - RANK_OF(b[0].type) || a[1] - b[1]).map((x: any) => x[0]);
  const labels = [];
  V.hits = new Map();
  for (const it of order) {
    let h = null;
    if (V.look === "v3") { h = it.type === "zone" ? drawZone3(ctx, it, V) : it.type === "arrow" ? drawArrow3(ctx, it, V) : it.type === "ring" ? drawRing3(ctx, it, V) : it.type === "beam" ? drawBeam3(ctx, it, V) : it.type === "spot" ? drawSpot(ctx, it, V) : it.type === "link" ? drawLink3(ctx, it, V, byId) : null; }
    else if (it.type === "zone") h = V.look === "v2" ? drawZone2(ctx, it, V) : drawZone(ctx, it, V);
    else if (it.type === "arrow") h = V.look === "v2" ? drawArrow2(ctx, it, V) : drawArrow(ctx, it, V);
    else if (it.type === "ring") h = V.look === "v2" ? drawRing2(ctx, it, V) : drawRing(ctx, it, V);
    else if (it.type === "beam") h = drawBeam(ctx, it, V);
    else if (it.type === "link") h = V.look === "v2" ? drawLink2(ctx, it, V, byId) : drawLink(ctx, it, V, byId);
    if (h) { V.hits.set(it.id, h); if (it.label) labels.push([h.anchor && [h.anchor[0], h.anchor[1] + (it.labelDy || 0) * V.S], it.label, it.color]); }
  }
  V.labelList = labels;
  if (!V.noLabels) for (const [a, t, c] of labels) if (a) pillLabel(ctx, a[0], a[1], t, c, V.S * (V.labelK || 1));
}

// ---------- handles (editing UI only; never drawn in export) ----------
export function handlesOf(it: any, V: any, _byId?: any) {
  const fr = frameOf(it, V), H = [];
  const P = (g: any) => fr.toPx(g);
  if (it.type === "arrow") {
    const g = it.pts.map(fr.toG);
    [0, 2].forEach((i) => { const q = P(g[i]); q && H.push({ k: "pt", i, x: q[0], y: q[1] }); });
    const m = P(midOf(g[0], g[1], g[2])); m && H.push({ k: "mid", x: m[0], y: m[1], gold: true });
  } else if (it.type === "zone") {
    if (it.shape === "ellipse") {
      const g = it.pts.map(fr.toG); [0, 1].forEach((i) => { const q = P(g[i]); q && H.push({ k: "pt", i, x: q[0], y: q[1] }); });
    } else it.pts.forEach((p: any, i: any) => { const q = P(fr.toG(p)); q && H.push({ k: "pt", i, x: q[0], y: q[1] }); });
  } else if (it.type === "ring" || it.type === "spot") {
    const e = ringEllipse(it, V);
    if (e) {   // touch-friendly marker handles; kept >= 38px from the centre so they never stack on a small marker
      const ax = Math.max(e.rx, 30), ay = Math.max(e.ry, 30), dg = Math.max(0.71 * e.rx, 22), dgy = Math.max(0.71 * e.ry, 22);   // handles are small to look at; the touch targets around them are larger (HIT in app.js)
      H.push({ k: "w", side: 1, x: e.c[0] + ax, y: e.c[1], sz: 4.6 }, { k: "w", side: -1, x: e.c[0] - ax, y: e.c[1], sz: 4.6 });
      H.push({ k: "d", side: 1, x: e.c[0], y: e.c[1] + ay, sz: 4.6 }, { k: "d", side: -1, x: e.c[0], y: e.c[1] - ay, sz: 4.6 });
      H.push({ k: "s", x: e.c[0] + dg, y: e.c[1] + dgy, gold: true, sz: 4.6 });
      H.push({ k: "mv", x: e.c[0], y: e.c[1], sz: 3.8, cross: true });
      if (it.type === "spot") { const M = spotMetrics(it, V); if (M && M.P.beam) { H.push({ k: "bh", x: e.c[0], y: e.c[1] - M.hpx, gold: true, sz: 4.6 }, { k: "bwid", x: e.c[0] + M.bw * 1.0, y: e.c[1] - M.hpx * 0.35, sz: 4.6 }); } }
    }
  }
  return H;
}
export function planeHandles(doc: any, V: any) { return doc.plane.map((p: any, i: any) => ({ k: "plane", i, x: p[0] * V.W, y: p[1] * V.H })); }

export function drawHandles(ctx: any, hs: any, V: any, planeStyle?: any) {
  ctx.save();
  for (const h of hs) {
    const k = V.U || 1, rr = (h.sz ?? (planeStyle ? 6 : 4.6)) * k; ctx.beginPath(); ctx.arc(h.x, h.y, rr, 0, 7);
    ctx.fillStyle = planeStyle ? "#7CFF72" : h.gold ? "#fbbf24" : "#fff"; ctx.fill();
    ctx.lineWidth = 1.6 * k; ctx.strokeStyle = "#06150F"; ctx.stroke();
    if (h.cross) { ctx.beginPath(); ctx.moveTo(h.x - rr * 0.5, h.y); ctx.lineTo(h.x + rr * 0.5, h.y); ctx.moveTo(h.x, h.y - rr * 0.5); ctx.lineTo(h.x, h.y + rr * 0.5); ctx.lineWidth = 1.2 * k; ctx.stroke(); }
  }
  ctx.restore();
}
export function drawPlaneGrid(ctx: any, doc: any, V: any) {
  if (!V.pl) return;
  ctx.save(); ctx.strokeStyle = "rgba(124,255,114,.85)"; ctx.lineWidth = 1.6 * V.S; ctx.fillStyle = "rgba(124,255,114,.07)";
  const q = doc.plane.map((p: any) => [p[0] * V.W, p[1] * V.H]);
  poly(ctx, q); ctx.fill(); ctx.stroke();
  ctx.lineWidth = 1 * V.S; ctx.strokeStyle = "rgba(124,255,114,.55)";
  for (let i = 1; i < 6; i++) { const a = V.pl.fwd(PW * i / 6, 0), b = V.pl.fwd(PW * i / 6, PD); line(ctx, [[a[0] * V.W, a[1] * V.H], [b[0] * V.W, b[1] * V.H]]); ctx.stroke(); }
  for (let i = 1; i < 4; i++) { const a = V.pl.fwd(0, PD * i / 4), b = V.pl.fwd(PW, PD * i / 4); line(ctx, [[a[0] * V.W, a[1] * V.H], [b[0] * V.W, b[1] * V.H]]); ctx.stroke(); }
  ctx.restore();
}

// ---------- hit testing ----------
export function hitItem(doc: any, V: any, x: any, y: any, tol: any, only?: any) {
  const items = [...doc.items].filter((i) => !only || only.includes(i.type)).sort((a, b) => RANK_OF(a.type) - RANK_OF(b.type)).reverse();
  for (const it of items) {
    const h = V.hits && V.hits.get(it.id); if (!h) continue;
    if (it.type === "link") { if (h.lines.some((l: any) => distPoly([x, y], l, h.closed) < tol)) return it; continue; }
    if (h.polys.some((p: any) => inPoly([x, y], p) || (it.type !== "zone" && distPoly([x, y], p, true) < tol * 0.6))) return it;
    if (it.type === "zone" && h.polys.some((p: any) => distPoly([x, y], p, true) < tol * 0.6)) return it;
  }
  return null;
}

// ---------- document ops ----------
export const newDoc = (): Doc => ({ plane: defaultQuad(), items: [], nextId: 1 });
export const snapshot = (doc: Doc): string => JSON.stringify({ plane: doc.plane, items: doc.items, nextId: doc.nextId });
export const restore = (doc: Doc, s: string) => { const o = JSON.parse(s); doc.plane = o.plane; doc.items = o.items; doc.nextId = o.nextId; };

/** Arrow control from a freehand gesture: the sample furthest from the chord becomes the point the curve passes through. */
export function curveFromGesture(samples: any) {
  const a = samples[0], b = samples[samples.length - 1], L = Math.hypot(b[0] - a[0], b[1] - a[1]);
  let best = null, bd = 0;
  for (const s of samples) { const d = distSeg(s, a, b); if (d > bd) { bd = d; best = s; } }
  const m = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
  if (!best || bd < L * 0.08) return controlFromMid(a, m, b);
  return controlFromMid(a, best, b);
}

/** Export: native resolution (long edge capped), identical drawing code, no handles. */
