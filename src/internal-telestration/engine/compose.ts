// Compositor: annotations + light transfer + additive spotlight light + foreground mask + label placement.
// Output is ALWAYS clean (no QA boxes, handles or warnings): those are drawn by the UI on a separate overlay canvas.
import * as C from "./core";
const mk = (w: number, h: number): HTMLCanvasElement => { const c = document.createElement("canvas"); c.width = w; c.height = h; return c; };
export class Composer {
  work!: HTMLCanvasElement; maskC!: HTMLCanvasElement; maskVer = 0; cache = new Map<number, any>(); snaps: ImageData[] = [];
  constructor() { this.maskVer = 0; this.cache = new Map(); this.snaps = []; }
  setImage(work: any) { this.work = work; this.cache.clear(); this.maskC = mk(work.width, work.height); this.maskVer++; this.snaps = []; }
  setMaskArray(arr: any) { const { width: W, height: H } = this.work, id = this.maskC.getContext("2d")!.createImageData(W, H); for (let i = 0; i < arr.length; i++) { id.data[i * 4] = id.data[i * 4 + 1] = id.data[i * 4 + 2] = 255; id.data[i * 4 + 3] = arr[i]; } this.maskC.getContext("2d")!.putImageData(id, 0, 0); this.maskVer++; this.snaps = []; }
  snapshot() { const c = this.maskC, id = c.getContext("2d")!.getImageData(0, 0, c.width, c.height); this.snaps.push(id); if (this.snaps.length > 8) this.snaps.shift(); }
  undoMask() { const s = this.snaps.pop(); if (!s) return false; this.maskC.getContext("2d")!.putImageData(s, 0, 0); this.maskVer++; return true; }
  /** brush in WORK pixel coords; mode "protect" (adds foreground) | "erase" */
  stroke(a: any, b: any, r: any, mode: any) { const x = this.maskC.getContext("2d")!; x.save(); x.globalCompositeOperation = mode === "erase" ? "destination-out" : "source-over"; x.strokeStyle = x.fillStyle = "#fff"; x.lineWidth = 2 * r; x.lineCap = "round"; x.beginPath(); x.moveTo(a[0], a[1]); x.lineTo(b[0], b[1]); x.stroke(); x.restore(); this.maskVer++; }
  /** Free every canvas and pixel buffer now (phones keep them alive until GC otherwise, which starves later captures). */
  release() {
    for (const c of this.cache.values()) { for (const k of ["layer", "light", "out"]) { if (c[k]) { c[k].width = 0; c[k].height = 0; } } c.bd = c.bl = c.md = null; }
    this.cache.clear(); this.snaps = [];
    if (this.maskC) { this.maskC.width = 0; this.maskC.height = 0; }
    if (this.work) { this.work.width = 0; this.work.height = 0; }
  }
  prep(scale: any) {
    const W = Math.round(this.work.width * scale), H = Math.round(this.work.height * scale); let c = this.cache.get(scale);
    if (!c || c.W !== W) { const base = mk(W, H); base.getContext("2d")!.drawImage(this.work, 0, 0, W, H); const bd = base.getContext("2d")!.getImageData(0, 0, W, H);
      const lc = mk(W, H), l = lc.getContext("2d")!; l.filter = `grayscale(1) blur(${0.013 * W}px)`; l.drawImage(base, 0, 0); const bl = l.getImageData(0, 0, W, H).data; base.width = 0; lc.width = 0;
      c = { W, H, bd, bl, layer: mk(W, H), light: mk(W, H), mver: -1, md: null, out: mk(W, H) }; this.cache.set(scale, c); }
    if (c.mver !== this.maskVer) { const M = mk(c.W, c.H), mx = M.getContext("2d")!; mx.filter = `blur(${0.0007 * c.W}px)`; mx.drawImage(this.maskC, 0, 0, c.W, c.H); c.md = mx.getImageData(0, 0, c.W, c.H).data; M.width = 0; c.mver = this.maskVer; }
    return c;
  }
  /** Rendering-failure check: inside the protected (mask>=250) area the output must be identical to the source frame. Returns offending pixel stats. */
  renderCheck(doc: any, opts = {}) {
    this.compose(doc, { ...opts, scale: 1 }); const c = this.prep(1), o = c.out.getContext("2d")!.getImageData(0, 0, c.W, c.H).data, bd = c.bd.data, md = c.md; let prot = 0, bad = 0, worst = 0;
    for (let i = 0; i < o.length; i += 4) { if (md[i + 3] < 250) continue; prot++; const d = Math.max(Math.abs(o[i] - bd[i]), Math.abs(o[i + 1] - bd[i + 1]), Math.abs(o[i + 2] - bd[i + 2])); if (d > 3) { bad++; if (d > worst) worst = d; } }
    return { protectedPx: prot, alteredPx: bad, worstDelta: worst, pass: bad <= prot * 0.002 };
  }
  /** returns { canvas, labels, ms, layerAlpha:Uint8ClampedArray } */
  compose(doc: any, { family = "broadcast", scale = 1, useMask = true, withAlpha = false } = {}) {
    const T0 = performance.now(), c = this.prep(scale), { W, H } = c, T1 = performance.now();
    const lx = c.layer.getContext("2d")!; lx.clearRect(0, 0, W, H); const lcx = c.light.getContext("2d")!; lcx.fillStyle = "#000"; lcx.fillRect(0, 0, W, H);
    const V: any = { W, H, S: W / 1000, pl: C.planeH(doc.plane), frontFade: true, labelK: 0.8, look: "v3", family, noLabels: true, light: lcx, fl: W / this.work.width };   // fl: hairline floors scale with the render size so a 0.5x preview matches the export
    C.renderDoc(lx, doc, V); const T2 = performance.now();
    const ld = lx.getImageData(0, 0, W, H).data, li = lcx.getImageData(0, 0, W, H).data, bd = c.bd.data, bl = c.bl, md = useMask ? c.md : null, res = new ImageData(new Uint8ClampedArray(bd), W, H), rd = res.data;
    for (let i = 0; i < ld.length; i += 4) {
      const f = md ? 1 - md[i + 3] / 255 : 1;
      let a = ld[i + 3] / 255 * f;
      if (a > 0) { const lb = 0.299 * bd[i] + 0.587 * bd[i + 1] + 0.114 * bd[i + 2], lm = bl[i] || 1, r = Math.pow(Math.min(1.6, Math.max(0.55, lb / lm)), 0.8);
        for (let k = 0; k < 3; k++) rd[i + k] = bd[i + k] * (1 - a) + Math.min(255, ld[i + k] * r) * a; }
      const lr = li[i], lg = li[i + 1], lb2 = li[i + 2];
      if (lr | lg | lb2) { rd[i] = 255 - (255 - rd[i]) * (1 - f * lr / 255); rd[i + 1] = 255 - (255 - rd[i + 1]) * (1 - f * lg / 255); rd[i + 2] = 255 - (255 - rd[i + 2]) * (1 - f * lb2 / 255); }
    }
    const ox = c.out.getContext("2d")!; ox.putImageData(res, 0, 0); const T3 = performance.now();
    const S = V.S * V.labelK, placed = [], labels = [];
    for (const [a, t, col] of V.labelList || []) { if (!a) continue;
      ox.save(); ox.font = `600 ${Math.round(18 * S)}px Inter,system-ui,sans-serif`; const w = ox.measureText(t).width + 28 * S, h = 32 * S; ox.restore(); let best: any = null;
      for (const dy of [0, -1, 1, -2, 2, -3, 3]) for (const dx of [0, -1, 1, -2, 2]) { const x = a[0] + dx * w * 0.55, y = a[1] + dy * h * 1.15; let sc = (Math.abs(dy) * 0.6 + Math.abs(dx) * 0.4) * 0.02 * w * h / 100;
        if (x - w / 2 < 4 || x + w / 2 > W - 4 || y - h / 2 < 4 || y + h / 2 > H - 4) sc += 1e6; for (const p of placed) if (Math.abs(p[0] - x) < (p[2] + w) / 2 + 4 && Math.abs(p[1] - y) < (p[3] + h) / 2 + 4) sc += 1e5;
        const x0 = Math.max(0, Math.round(x - w / 2)), x1 = Math.min(W, Math.round(x + w / 2)), y0 = Math.max(0, Math.round(y - h / 2)), y1 = Math.min(H, Math.round(y + h / 2)); let m = 0, g = 0;
        for (let yy = y0; yy < y1; yy += 3) for (let xx = x0; xx < x1; xx += 3) { const q = (yy * W + xx) * 4; if (md) m += md[q + 3]; if (ld[q + 3] > 150) g++; } sc += (m / 255) * 9 + g * 6; if (!best || sc < best.sc) best = { x, y, sc }; }
      if (Math.hypot(best.x - a[0], best.y - a[1]) > h * 0.9) { ox.save(); ox.strokeStyle = col; ox.globalAlpha = 0.8; ox.lineWidth = Math.max(1.2, 1.2 * S); ox.beginPath(); ox.moveTo(a[0], a[1]); ox.lineTo(best.x, best.y); ox.stroke(); ox.restore(); }
      placed.push([best.x, best.y, w, h]); C.pillLabel(ox, best.x, best.y, t, col, S); labels.push(t); }
    const T4 = performance.now(); const ms = { prep: T1 - T0, layer: T2 - T1, blend: T3 - T2, labels: T4 - T3, total: T4 - T0 };
    return { canvas: c.out, ms, labels, layerAlpha: withAlpha ? ld : null, W, H };
  }
}
