import * as C from "../engine/core";
import { Composer } from "../engine/compose";
import { estimatePitch } from "../engine/scene";
import type { Doc } from "../engine/types";
import css from "./telestration.css?inline";
import { SKELETON } from "./skeleton";

export interface EditorOptions {
  /** Longest edge of the working frame. Frames larger than this are scaled down once (reported by loadFrame). Default 3840. */
  maxEdge?: number;
  /** File name offered by Save PNG / Share. */
  fileName?: string;
  /** The coach tapped the close (✕) button. The host decides whether to confirm. */
  onRequestClose?: () => void;
  /** Fires when unsaved annotation state changes. */
  onDirtyChange?: (dirty: boolean) => void;
  /** Expose the geometry/test API on window.__tb (internal regression only). */
  exposeTestApi?: boolean;
}
export interface FrameInfo { width: number; height: number; scaled: boolean; sourceWidth: number; sourceHeight: number }
export interface TelestrationEditor {
  /** Load the captured frame; optionally restore an annotation document. */
  loadFrame(frame: HTMLCanvasElement, initialDoc?: Doc | null): FrameInfo;
  /** Deep copy of the annotation document (plain JSON). */
  getDoc(): Doc;
  isDirty(): boolean;
  /** Mark the current document as saved/exported (clears the dirty flag). */
  markSaved(): void;
  /** Open the export preview (Save PNG / Share). */
  requestExport(): void;
  /** Clean annotated PNG at the working-frame resolution (no handles, toolbars or overlays). */
  exportBlob(): Promise<Blob>;
  destroy(): void;
}

let cssInjected = false;
function injectCss() { if (cssInjected) return; const s = document.createElement("style"); s.dataset.telestration = "1"; s.textContent = css; document.head.appendChild(s); cssInjected = true; }

export function mountTelestrationEditor(host: HTMLElement, opts: EditorOptions = {}): TelestrationEditor {
  injectCss();
  const root = document.createElement("div"); root.className = "tele-root"; root.innerHTML = SKELETON; host.appendChild(root);
  const ac = new AbortController(); let destroyed = false;
  const P = { rec: (_name: string, _ms: number | null, _extra?: object) => undefined as undefined };   // benchmark logging hook (no-op in the product)
  const $ = (s: string, r: ParentNode = root): any => r.querySelector(s);
const state: any = {
  tool: "select", arrowStyle: "tapered", zoneShape: "rect", ringStyle: "double", spotMode: "premium", brushMode: "protect", brushSize: 14,
  space: "plane", color: "#22d3ee", width: 1, opacity: null, family: "broadcast", doc: C.newDoc(), sel: null, undo: [], redo: [],
  work: null, comp: new Composer(), maskOn: true, maskTint: false, qa: false, gate: null, boxes: [], horizon: null, view: null, drag: null, gesture: null, polyDraft: null, linkId: null,
  maxEdge: opts.maxEdge ?? 3840, modelKey: "kaggle-int8", detMode: "tiled", tile: 360, correction: { running: false, t0: 0, strokes: 0, total: [] },
  snap: true, spotPreset: "standard", advOpen: false, menuOpen: false, immersive: false, ctxTop: false, chrome: { L: 0, R: 0, T: 44, B: 56 }, vz: 1, pan: [0, 0], diag: null,
};
const api: any = { state, C };
const cv = $("#cv"), ctx = cv.getContext("2d")!;
const ov = document.createElement("canvas"); ov.id = "ov"; ov.style.cssText = "position:absolute;left:0;top:0;pointer-events:none;z-index:1"; $("#stage").insertBefore(ov, $("#strip")); const octx = ov.getContext("2d")!;
let dpr = 1, cssW = 0, cssH = 0;
const lat: any = []; const perf: any = { interactive: [], full: [] };
const clamp = (v: any, a: any, b: any) => Math.max(a, Math.min(b, v));

// ---------- view geometry (fit + pinch zoom + pan) ----------
function layout() {
  if (destroyed) return;
  const b = $("#stage").getBoundingClientRect(); dpr = Math.min(window.devicePixelRatio || 1, 2.5); cssW = b.width; cssH = b.height;
  for (const c of [cv, ov]) { c.width = Math.round(cssW * dpr); c.height = Math.round(cssH * dpr); c.style.width = cssW + "px"; c.style.height = cssH + "px"; }
  measureChrome(); schedule(true);
}
const isLand = () => matchMedia("(orientation:landscape) and (max-height:520px)").matches;
/** Toolbars are fixed chrome measured once per layout. Selecting or editing never changes them, so the footage never moves or resizes. */
function measureChrome() {
  const imm = state.immersive; root.classList.toggle("imm", imm); const S = imm ? { width: 0, height: 0 } : $("#strip").getBoundingClientRect(), R = imm ? { width: 0, height: 0 } : $("#rail").getBoundingClientRect(), land = isLand();
  state.chrome = land ? { L: R.width, R: S.width, T: 0, B: 0 } : { L: 0, R: 0, T: S.height, B: R.height };
  const rs = root.style; rs.setProperty("--rb", state.chrome.B + "px"); rs.setProperty("--st", state.chrome.T + "px"); rs.setProperty("--rl", state.chrome.L + "px"); rs.setProperty("--sr", state.chrome.R + "px");
}
function baseFit() { const c = state.chrome, L = c.L + 2, T = c.T + 2, R = c.R + 2, B = c.B + 2, aw = cssW - L - R, ah = cssH - T - B; if (!state.work) return { W: aw, H: ah, ox: L, oy: T }; const iw = state.work.width, ih = state.work.height, k = Math.min(aw / iw, ah / ih); return { W: iw * k, H: ih * k, ox: L + (aw - iw * k) / 2, oy: T + (ah - ih * k) / 2 }; }
function fit() { const b = baseFit(), z = state.vz, W = b.W * z, H = b.H * z; return { W, H, ox: b.ox + (b.W - W) / 2 + state.pan[0], oy: b.oy + (b.H - H) / 2 + state.pan[1] }; }
function setRect(ox: any, oy: any, z: any) { const b = baseFit(); state.vz = clamp(z, 1, 12); const W = b.W * state.vz, H = b.H * state.vz; let px = ox - (b.ox + (b.W - W) / 2), py = oy - (b.oy + (b.H - H) / 2);
  const keep = 90; px = clamp(px, -(W / 2 + b.W / 2 - keep), W / 2 + b.W / 2 - keep); py = clamp(py, -(H / 2 + b.H / 2 - keep), H / 2 + b.H / 2 - keep); if (state.vz === 1) { px = 0; py = 0; } state.pan = [px, py]; }
function zoomAt(mx: any, my: any, k: any) { const R = fit(), z0 = state.vz, z1 = clamp(z0 * k, 1, 12), f = z1 / z0; setRect(mx - (mx - R.ox) * f, my - (my - R.oy) * f, z1); schedule(); }
function resetView() { state.vz = 1; state.pan = [0, 0]; schedule(true); }
function makeV(extra = {}) { const f = fit(); return { ...f, S: f.W / 1000, U: 1, pl: C.planeH(state.doc.plane), frontFade: true, look: "v3", family: state.family, noLabels: true, ...extra }; }
const dummy = document.createElement("canvas").getContext("2d")!; dummy.canvas.width = 2;
function hitLayout(): any { const V = makeV({ layoutOnly: true }); C.renderDoc(dummy, state.doc, V); return V; }

// ---------- rendering ----------
let raf = 0, fullT: any = 0;
function schedule(full = false) { if (destroyed) return; if (!raf) raf = requestAnimationFrame(frame); clearTimeout(fullT); fullT = setTimeout(() => { state.wantFull = true; schedule(); }, 180); if (full) state.wantFull = true; }
function frame() {
  raf = 0; if (destroyed) return; const full = state.wantFull; state.wantFull = false; const V = makeV(); state.view = V;
  ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.fillStyle = "#000"; ctx.fillRect(0, 0, cv.width, cv.height);
  if (state.work) {
    const r = state.comp.compose(state.doc, { family: state.family, scale: full ? 1 : 0.5, useMask: state.maskOn });
    (full ? perf.full : perf.interactive).push(r.ms.total); if (perf.full.length > 200) perf.full.shift(); if (perf.interactive.length > 200) perf.interactive.shift();
    P.rec(full ? "compose FULL" : "compose interactive(0.5)", r.ms.total, { ...Object.fromEntries(Object.entries(r.ms).map(([k, v]) => [k, Math.round(v as number)])), W: r.W });
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0); ctx.save(); ctx.beginPath(); ctx.rect(V.ox, V.oy, V.W, V.H); ctx.clip(); ctx.imageSmoothingQuality = "high"; ctx.drawImage(r.canvas, V.ox, V.oy, V.W, V.H); ctx.restore();
  } else { ctx.fillStyle = "#9fb3a6"; ctx.font = "600 16px system-ui"; ctx.textAlign = "center"; ctx.fillText("Tap Open to import a still image or video frame", cssW / 2 * dpr, cssH / 2 * dpr); }
  drawOverlay(V); syncUI();
  if (lat.pending != null) { lat.push(performance.now() - lat.pending); lat.pending = null; if (lat.length > 400) lat.shift(); }
}
function drawOverlay(V: any) {
  octx.setTransform(1, 0, 0, 1, 0, 0); octx.clearRect(0, 0, ov.width, ov.height); if (!state.work) return;
  octx.setTransform(dpr, 0, 0, dpr, V.ox * dpr, V.oy * dpr); const kx = V.W / state.work.width;
  octx.save(); octx.beginPath(); octx.rect(0, 0, V.W, V.H); octx.clip();   // QA/mask overlays are clipped to the footage and live ONLY on this UI canvas
  if (state.maskTint) { octx.globalAlpha = 0.42; octx.drawImage(tint(state.comp.maskC), 0, 0, V.W, V.H); octx.globalAlpha = 1; }
  if (state.qa && state.gate) {
    octx.lineWidth = 1.5; octx.font = "700 11px system-ui";
    for (const d of state.gate.dropped) { if (d.reason === "above horizon" || d.box.s < 0.12) continue; const b = d.box; octx.strokeStyle = "rgba(255,120,120,.85)"; octx.setLineDash([3, 3]); octx.strokeRect(b.x * kx, b.y * kx, b.w * kx, b.h * kx); const pitch = state.horizon != null && b.y + b.h > state.horizon + 0.5 * b.h && b.s >= 0.2; if (pitch) { octx.fillStyle = "#ff8a8a"; octx.fillText("DETECTION MISS " + Math.round(b.s * 100) + "%", b.x * kx, Math.max(11, b.y * kx - 3)); } }
    octx.setLineDash([]); for (const it of state.gate.items) { const b = it.box; const bad = it.verdict !== "ok" || it.partial; octx.strokeStyle = bad ? "#fbbf24" : "rgba(255,255,255,.55)"; octx.lineWidth = bad ? 3 : 1.5; octx.strokeRect(b.x * kx, b.y * kx, b.w * kx, b.h * kx); if (bad) { octx.fillStyle = "#fbbf24"; octx.fillText("SEGMENTATION: " + (it.verdict !== "ok" ? it.verdict : "legs missing"), b.x * kx, Math.max(11, b.y * kx - 3)); } }
  }
  octx.restore();
  if (state.tool === "brush" && state.brushAt) { const r = state.brushSize * kx; octx.beginPath(); octx.arc(state.brushAt[0], state.brushAt[1], r, 0, 7); octx.strokeStyle = state.brushMode === "protect" ? "#7CFF72" : "#fb7185"; octx.lineWidth = 2; octx.stroke(); }
  const hv = hitLayout();
  if (state.tool === "plane") { octx.save(); octx.beginPath(); octx.rect(0, 0, V.W, V.H); octx.clip(); C.drawPlaneGrid(octx, state.doc, V); octx.restore(); C.drawHandles(octx, C.planeHandles(state.doc, V), V, true); }
  const sel = selected();
  if (sel && (state.tool === "select" || markerEdit())) {
    if (isMarker(sel)) { octx.save(); octx.beginPath(); octx.rect(0, 0, V.W, V.H); octx.clip(); const e = C.ringEllipse(sel, hv); if (e) { octx.setLineDash([6, 5]); octx.lineWidth = 2; octx.strokeStyle = "rgba(255,255,255,.9)"; octx.beginPath(); octx.ellipse(e.c[0], e.c[1], e.rx * 1.08, e.ry * 1.08, 0, 0, 7); octx.stroke(); if (sel.type === "spot") { const M = C.spotMetrics(sel, hv); if (M && M.P.beam) { octx.beginPath(); octx.moveTo(e.c[0], e.c[1]); octx.lineTo(e.c[0], e.c[1] - M.hpx); octx.moveTo(e.c[0] - M.bw, e.c[1]); octx.lineTo(e.c[0] - M.bw, e.c[1] - M.hpx * 0.8); octx.moveTo(e.c[0] + M.bw, e.c[1]); octx.lineTo(e.c[0] + M.bw, e.c[1] - M.hpx * 0.8); octx.stroke(); } } octx.setLineDash([]); } octx.restore(); }
    C.drawHandles(octx, C.handlesOf(sel, hv, new Map(state.doc.items.map((i: any) => [i.id, i]))), V);
  }
  if (state.gesture) { octx.strokeStyle = "rgba(255,255,255,.85)"; octx.setLineDash([6, 5]); octx.lineWidth = 2; octx.beginPath(); state.gesture.samples.forEach((p: any, i: any) => (i ? octx.lineTo(p[0], p[1]) : octx.moveTo(p[0], p[1]))); octx.stroke(); octx.setLineDash([]); }
  if (state.zbox) { const d = state.zbox; octx.strokeStyle = "#fff"; octx.setLineDash([6, 5]); octx.lineWidth = 2; if (state.zoneShape === "ellipse") { octx.beginPath(); octx.ellipse((d.a[0] + d.b[0]) / 2, (d.a[1] + d.b[1]) / 2, Math.abs(d.b[0] - d.a[0]) / 2, Math.abs(d.b[1] - d.a[1]) / 2, 0, 0, 7); octx.stroke(); } else octx.strokeRect(d.a[0], d.a[1], d.b[0] - d.a[0], d.b[1] - d.a[1]); octx.setLineDash([]); }
  if (state.polyDraft) { const d = state.polyDraft, fr = C.frameOf({ space: d.space }, V), px = d.pts.map((p: any) => fr.toPx(fr.toG(p))); octx.strokeStyle = state.color; octx.lineWidth = 2.5; octx.beginPath(); px.forEach((p: any, i: any) => (i ? octx.lineTo(p[0], p[1]) : octx.moveTo(p[0], p[1]))); octx.stroke(); px.forEach((p: any, i: any) => { octx.beginPath(); octx.arc(p[0], p[1], i ? 5 : 8, 0, 7); octx.fillStyle = i ? "#fff" : "#7CFF72"; octx.fill(); octx.strokeStyle = "#06150F"; octx.lineWidth = 1.5; octx.stroke(); }); }
}
let tintC: any = null, tintVer = -1;
function tint(m: any) { if (!tintC || tintC.width !== m.width) { tintC = document.createElement("canvas"); tintC.width = m.width; tintC.height = m.height; tintVer = -1; } if (tintVer !== state.comp.maskVer) { const x = tintC.getContext("2d"); x.globalCompositeOperation = "source-over"; x.clearRect(0, 0, m.width, m.height); x.fillStyle = "#ff2bd6"; x.fillRect(0, 0, m.width, m.height); x.globalCompositeOperation = "destination-in"; x.drawImage(m, 0, 0); tintVer = state.comp.maskVer; } return tintC; }

// ---------- doc helpers ----------
const selected = () => state.doc.items.find((i: any) => i.id === state.sel) || null;
function commit() { state.undo.push(C.snapshot(state.doc)); if (state.undo.length > 100) state.undo.shift(); state.redo = []; }
function add(item: any) { item.id = "i" + state.doc.nextId++; item.space = item.space || state.space; item.color = item.color || state.color; item.width = item.width ?? state.width; if (item.opacity === undefined && state.opacity != null && item.type !== "spot") item.opacity = state.opacity; state.doc.items.push(item); state.sel = item.id; return item; }
function doUndo() { if (!state.undo.length) return; state.redo.push(C.snapshot(state.doc)); C.restore(state.doc, state.undo.pop()); if (!selected()) state.sel = null; schedule(true); }
function doRedo() { if (!state.redo.length) return; state.undo.push(C.snapshot(state.doc)); C.restore(state.doc, state.redo.pop()); if (!selected()) state.sel = null; schedule(true); }
function del() { const s = selected(); if (!s) return; commit(); state.doc.items = state.doc.items.filter((i: any) => i.id !== s.id); if (s.type === "ring") state.doc.items.forEach((i: any) => { if (i.type === "link") i.ids = i.ids.filter((x: any) => x !== s.id); }); state.doc.items = state.doc.items.filter((i: any) => !(i.type === "link" && i.ids.length < 2)); state.sel = null; schedule(true); }

// ---------- placement rules (bounds, plane validity, snapping, sizing) ----------
const inside = (p: any, m = 0) => p[0] >= -m && p[1] >= -m && p[0] <= state.view.W + m && p[1] <= state.view.H + m;
const clampP = (p: any) => [clamp(p[0], 0, state.view.W), clamp(p[1], 0, state.view.H)];
const planeOK = (g: any) => g && isFinite(g[0]) && isFinite(g[1]) && g[0] > -0.3 * C.PW && g[0] < 1.3 * C.PW && g[1] > -0.15 * C.PD && g[1] < 1.2 * C.PD;
/** Ground mode only when EVERY point lies on the pitch grid; otherwise the graphic is stored in screen space (no warping). */
function spaceFor(pxs: any) { if (state.space !== "plane") return "screen"; const fr = C.frameOf({ space: "plane" }, state.view); return pxs.every((q: any) => planeOK(fr.pxToG(q[0], q[1]))) ? "plane" : "screen"; }
const toWork = (p: any) => [p[0] * state.work.width / state.view.W, p[1] * state.work.height / state.view.H];
function snapPlayer(wp: any) {
  const cands = (state.gate ? state.gate.items.map((i: any) => i.box) : []).concat(state.boxes.filter((b: any) => b.s >= 0.3)); let best = null, bd = 1e9;
  for (const b of cands) { if (wp[0] < b.x - 0.35 * b.w || wp[0] > b.x + 1.35 * b.w || wp[1] < b.y + 0.45 * b.h || wp[1] > b.y + 1.2 * b.h) continue; const d = Math.hypot(wp[0] - (b.x + b.w / 2), wp[1] - (b.y + b.h)); if (d < bd) { bd = d; best = b; } }
  return best;
}
function defaultRx(yWork: any) { const W = state.work.width, H = state.work.height, y0 = state.horizon ?? 0.3 * H, t = clamp((yWork - y0) / (H - y0), 0, 1); return (0.012 + 0.03 * t) * W; }
/** Create a ring/hexagon/spot: snaps to a detected player when the tap is near one (centre at the feet, size from the box). */
function placeMarker(type: any, p: any) {
  const V = state.view, wp = toWork(p), box = state.snap ? snapPlayer(wp) : null; let feet = p, rxWork;   // auto-snap is optional (Snap toggle) and never applied when off
  if (box) { feet = [(box.x + box.w / 2) * V.W / state.work.width, (box.y + box.h * 0.97) * V.H / state.work.height]; rxWork = Math.max(0.3 * box.h, 0.55 * box.w); } else rxWork = defaultRx(wp[1]);
  const sp = spaceFor([feet]), fr = C.frameOf({ space: sp }, V), g = fr.pxToG(feet[0], feet[1]); if (!g) return null;
  const preset = C.SPOT_PRESETS[state.spotPreset] || C.SPOT_PRESETS.standard, playerH = box ? box.h : 3.3 * rxWork;
  const item: any = type === "spot" ? { type: "spot", mode: state.spotMode, preset: state.spotPreset, p: fr.fromG(g), r: 1, space: sp, intensity: preset.intensity, beamR: (2.1 * playerH) / rxWork, beamW: 2.2, color: state.color === "#22d3ee" ? "#ffffff" : state.color } : { type: "ring", style: state.ringStyle, p: fr.fromG(g), r: 1, space: sp };
  const e = C.ringEllipse(item, V); item.r = e ? clamp(rxWork * V.W / state.work.width / e.rx * 1, 0.5, 80) : 5; item.snapped = !!box;
  if (type === "spot") { const gi = box && state.gate ? state.gate.items.find((i: any) => i.box === box) : null; item.pb = protectBox(box, rxWork, wp, gi); }
  return item;
}
/** Protect-box for a spot: a soft clear zone over the player when the mask is weak or missing (never needed when a good mask exists). */
function protectBox(box: any, rxWork: any, wp: any, gi: any) {
  const weak = !box || !gi || gi.verdict !== "ok" || gi.partial; if (!weak) return null; const W0 = state.work.width, H0 = state.work.height;
  const b = box || { x: wp[0] - 0.7 * rxWork, y: wp[1] - 3.3 * rxWork, w: 1.4 * rxWork, h: 3.3 * rxWork };
  return [(b.x + b.w / 2) / W0, (b.y + b.h * 0.5) / H0, 0.58 * Math.max(b.w, 0.42 * b.h) / W0, 0.58 * b.h / H0];
}
/** Re-snap one existing marker to the nearest detected player (explicit, undoable). */
function snapItem(it: any) {
  const V = state.view, fr = C.frameOf(it, V), c = fr.toPx(fr.toG(it.p)); if (!c) return false; const wp = toWork(c);
  const cands = (state.gate ? state.gate.items.map((i: any) => i.box) : []).concat(state.boxes.filter((b: any) => b.s >= 0.3)); let best = null, bd = 1e9;
  for (const b of cands) { const d = Math.hypot(wp[0] - (b.x + b.w / 2), wp[1] - (b.y + b.h)); if (d < bd && d < 1.1 * b.h + 20) { bd = d; best = b; } }
  if (!best) return false; commit();
  const feet = [(best.x + best.w / 2) * V.W / state.work.width, (best.y + best.h * 0.97) * V.H / state.work.height], g = fr.pxToG(feet[0], feet[1]); if (!g) return false; it.p = fr.fromG(g);
  const rxWork = Math.max(0.3 * best.h, 0.55 * best.w), e = C.ringEllipse({ ...it, r: 1, dk: 1 }, V); if (e) it.r = clamp(rxWork * V.W / state.work.width / e.rx, 0.5, 80); it.dk = 1; it.snapped = true;
  if (it.type === "spot") { it.beamR = 2.1 * best.h / rxWork; const gi = state.gate ? state.gate.items.find((i: any) => i.box === best) : null; it.pb = protectBox(best, rxWork, wp, gi); }
  return true;
}
/** Nudge a marker by whole screen pixels (precise placement independent of finger size). */
let nudgeT = 0, setSelC: any = 0, setSelT: any = 0, toastT: any = 0;
function nudge(dx: any, dy: any) { const it = selected(); if (!it || !(it.type === "ring" || it.type === "spot")) return; const V = state.view, fr = C.frameOf(it, V), c = fr.toPx(fr.toG(it.p)); if (!c) return; const q = clampP([c[0] + dx, c[1] + dy]), g = fr.pxToG(q[0], q[1]); if (!g) return; if (!nudgeT || performance.now() - nudgeT > 700) commit(); nudgeT = performance.now(); shiftPb(it, c, q); it.p = fr.fromG(g); it.snapped = false; schedule(true); }
function shiftPb(it: any, c0: any, c1: any) { if (it.pb) { it.pb = [it.pb[0] + (c1[0] - c0[0]) / state.view.W, it.pb[1] + (c1[1] - c0[1]) / state.view.H, it.pb[2], it.pb[3]]; } }
const isMarker = (it: any) => it && (it.type === "ring" || it.type === "spot");
const markerEdit = () => ["select", "ring", "spot"].includes(state.tool) && isMarker(selected());

// ---------- pointer handling (multi-touch aware) ----------
const stagePt = (e: any) => { const r = $("#stage").getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
const local = (e: any) => { const r = cv.getBoundingClientRect(), V = state.view; return [e.clientX - r.left - V.ox, e.clientY - r.top - V.oy]; };
const HIT = 24;   // invisible touch target around each (small) handle
 const pts = new Map(); let pinch: any = null, noDraw = false;
function handleAt(p: any) { const V = state.view; let hs, it = null; if (state.tool === "plane") hs = C.planeHandles(state.doc, V); else { it = (state.tool === "select" || markerEdit()) ? selected() : null; hs = it ? C.handlesOf(it, hitLayout(), new Map(state.doc.items.map((i: any) => [i.id, i]))) : []; } let best = null, bd = HIT; for (const h of hs) { const d = Math.hypot(h.x - p[0], h.y - p[1]); if (d < bd) { bd = d; best = h; } } return best && { h: best, item: it }; }
function cancelInteraction() { const d = state.drag; if (d) { if (d.type === "brush") state.comp.undoMask(); else if ((d.type === "handle" || d.type === "move") && d.moved) C.restore(state.doc, d.before); } state.drag = null; state.gesture = null; state.zbox = null; schedule(); }
function startPinch() { const a = [...pts.values()]; pinch = { d0: Math.hypot(a[0].x - a[1].x, a[0].y - a[1].y) || 1, m0: [(a[0].x + a[1].x) / 2, (a[0].y + a[1].y) / 2], R0: fit(), z0: state.vz }; }
cv.addEventListener("pointerdown", (e: any) => {
  if (!state.work) return; cv.setPointerCapture(e.pointerId); pts.set(e.pointerId, { x: e.clientX, y: e.clientY }); lat.pending = e.timeStamp; $("#fly").classList.remove("on"); $("#pop").classList.remove("on"); $("#top").classList.remove("on"); $("#swrow").classList.remove("on");
  if (pts.size >= 2) { cancelInteraction(); noDraw = true; startPinch(); return; }
  if (noDraw) return; const p = local(e), t = state.tool;
  if (t === "hand") { state.drag = { type: "pan", s: stagePt(e), pan0: [...state.pan] }; return; }
  if (t === "brush") { state.comp.snapshot(); state.drag = { type: "brush", last: toWork(p) }; if (!state.correction.running) { state.correction.running = true; state.correction.t0 = performance.now(); state.correction.strokes = 0; } state.correction.strokes++; brushTo(state.drag.last, state.drag.last); return; }
  const hh = handleAt(p);
  if (hh && hh.h.k === "mv") { const it = hh.item, fr = C.frameOf(it, state.view); state.drag = { type: "move", item: it, start: fr.pxToG(p[0], p[1]), orig: JSON.parse(JSON.stringify(it)), moved: false, before: C.snapshot(state.doc) }; return; }
  if (hh) { const it = hh.item, e0 = it && isMarker(it) ? C.ringEllipse(it, state.view) : null; state.drag = { type: "handle", h: hh.h, item: it, moved: false, before: C.snapshot(state.doc), e0, it0: it && { r: it.r, dk: it.dk ?? 1, beamW: it.beamW, beamR: it.beamR } }; return; }
  if ((t === "ring" || t === "spot") && inside(p, 2)) { const hit = C.hitItem(state.doc, hitLayout(), p[0], p[1], 20, ["ring", "spot"]); if (hit) { state.sel = hit.id; const fr = C.frameOf(hit, state.view); state.drag = { type: "move", item: hit, start: fr.pxToG(p[0], p[1]), orig: JSON.parse(JSON.stringify(hit)), moved: false, before: C.snapshot(state.doc) }; schedule(); return; } }
  if (t === "select") { const hit = C.hitItem(state.doc, hitLayout(), p[0], p[1], 18); state.sel = hit ? hit.id : null; if (hit) { const fr = C.frameOf(hit, state.view); state.drag = { type: "move", item: hit, start: fr.pxToG(p[0], p[1]), orig: JSON.parse(JSON.stringify(hit)), moved: false, before: C.snapshot(state.doc) }; } else if (state.vz > 1) state.drag = { type: "pan", s: stagePt(e), pan0: [...state.pan] }; schedule(); return; }
  if (t === "plane") { state.drag = { type: "tap", p, moved: false }; return; }
  if (!inside(p, 2)) { toast("Tap on the footage"); return; }                       // creation tools never act outside the footage
  if (t === "arrow") { state.gesture = { samples: [clampP(p)] }; state.sel = null; schedule(); return; }
  if (t === "zone" && state.zoneShape !== "poly") { state.drag = { type: "zonebox", a: clampP(p), b: clampP(p) }; state.sel = null; return; }
  state.drag = { type: "tap", p, moved: false };
});
function brushTo(a: any, b: any) { state.comp.stroke(a, b, state.brushSize, state.brushMode); schedule(); }
cv.addEventListener("pointermove", (e: any) => {
  if (!state.work) return; if (pts.has(e.pointerId)) pts.set(e.pointerId, { x: e.clientX, y: e.clientY }); lat.pending = e.timeStamp;
  if (pinch && pts.size >= 2) { const a = [...pts.values()], d = Math.hypot(a[0].x - a[1].x, a[0].y - a[1].y), r = $("#stage").getBoundingClientRect(), m = [(a[0].x + a[1].x) / 2 - r.left, (a[0].y + a[1].y) / 2 - r.top], m0 = [pinch.m0[0] - r.left, pinch.m0[1] - r.top], z1 = clamp(pinch.z0 * d / pinch.d0, 1, 12), f = z1 / pinch.z0; setRect(m[0] - (m0[0] - pinch.R0.ox) * f, m[1] - (m0[1] - pinch.R0.oy) * f, z1); schedule(); return; }
  if (noDraw) return; const p = local(e), d = state.drag, V = state.view;
  if (state.tool === "brush") { state.brushAt = p; if (d && d.type === "brush") { const w = toWork(p); brushTo(d.last, w); d.last = w; } else schedule(); return; }
  if (state.gesture) { state.gesture.samples.push(clampP(p)); schedule(); return; }
  if (!d) return;
  if (d.type === "pan") { const s2 = stagePt(e); state.pan = [d.pan0[0] + s2[0] - d.s[0], d.pan0[1] + s2[1] - d.s[1]]; clampPan(baseFit()); schedule(); return; }
  if (d.type === "handle") { d.moved = true;
    if (d.h.k === "plane") { state.doc.plane[d.h.i] = [clamp(p[0] / V.W, -0.2, 1.2), clamp(p[1] / V.H, -0.2, 1.2)]; }
    else { const it = d.item, fr = C.frameOf(it, V), g = fr.pxToG(clampP(p)[0], clampP(p)[1]); if (!g) return;
      if (d.h.k === "pt") it.pts[d.h.i] = fr.fromG(g); else if (d.h.k === "mid") { const g0 = fr.toG(it.pts[0]), g2 = fr.toG(it.pts[2]); it.pts[1] = fr.fromG(C.controlFromMid(g0, g, g2)); }
      else if (isMarker(it)) { markerHandleDrag(d, it, clampP(p)); } }
    schedule(); return; }
  if (d.type === "move") { const it = d.item, fr = C.frameOf(it, V), q = clampP(p), g = fr.pxToG(q[0], q[1]); if (!g) return; d.moved = true; const dx = g[0] - d.start[0], dy = g[1] - d.start[1], o = d.orig, mv = (pt: any) => fr.fromG([fr.toG(pt)[0] + dx, fr.toG(pt)[1] + dy]); if (it.type === "ring" || it.type === "spot") { const c0 = fr.toPx(fr.toG(it.p)); it.p = mv(o.p); const c1 = fr.toPx(fr.toG(it.p)); if (c0 && c1) shiftPb(it, c0, c1); it.snapped = false; } else if (it.pts) it.pts = o.pts.map(mv); schedule(); return; }
  if (d.type === "zonebox") { d.b = clampP(p); state.zbox = d; schedule(); return; }
  if (d.type === "tap" && Math.hypot(p[0] - d.p[0], p[1] - d.p[1]) > 8) d.moved = true;
});
function markerHandleDrag(d: any, it: any, q: any) {
  // every handle is RELATIVE to where it was grabbed (ratio of distances), so touching a handle never makes the marker jump
  const e0 = d.e0, o = d.it0; if (!e0 || !o) return; const c = e0.c, k = d.h.k; it.snapped = false;
  const rt = (a: any, b: any) => Math.max(Math.abs(a), 1) / Math.max(Math.abs(b), 1);
  if (k === "w") it.r = clamp(o.r * rt(q[0] - c[0], d.h.x - c[0]), 0.3, 120);                         // width only
  else if (k === "d") it.dk = clamp(o.dk * rt(q[1] - c[1], d.h.y - c[1]), 0.3, 4.5);                  // depth only
  else if (k === "s") it.r = clamp(o.r * Math.hypot(q[0] - c[0], q[1] - c[1]) / (Math.hypot(d.h.x - c[0], d.h.y - c[1]) || 1), 0.3, 120);   // uniform size, keeps width:depth ratio
  else if (k === "bh") it.beamR = clamp(o.beamR * rt(c[1] - q[1], c[1] - d.h.y), 0.8, 20);
  else if (k === "bwid") it.beamW = clamp(o.beamW * rt(q[0] - c[0], d.h.x - c[0]), 0.4, 4.5);
}
function clampPan(b: any) { const W = b.W * state.vz, H = b.H * state.vz, keep = 90; state.pan = [clamp(state.pan[0], -(W / 2 + b.W / 2 - keep), W / 2 + b.W / 2 - keep), clamp(state.pan[1], -(H / 2 + b.H / 2 - keep), H / 2 + b.H / 2 - keep)]; if (state.vz === 1) state.pan = [0, 0]; }
function endPointer(e: any) { placeDirty = true; pts.delete(e.pointerId); if (pts.size < 2) pinch = null; if (pts.size === 0) noDraw = false; }
cv.addEventListener("pointerup", (e: any) => {
  const wasNoDraw = noDraw; endPointer(e); if (!state.work || wasNoDraw) { schedule(true); return; }
  const p = local(e), d = state.drag, V = state.view; state.drag = null; state.zbox = null;
  if (state.gesture) { state.gesture.samples.push(clampP(p)); finishArrow(); return; }
  if (!d) return; if (d.type === "brush" || d.type === "pan") { schedule(true); return; }
  if (d.type === "handle" || d.type === "move") { if (d.moved) { state.undo.push(d.before); state.redo = []; } schedule(true); return; }
  if (d.type === "zonebox") { const b = clampP(p); if (Math.hypot(b[0] - d.a[0], b[1] - d.a[1]) < V.W * 0.02) { schedule(); return; } const sp = spaceFor([d.a, b]), fr = C.frameOf({ space: sp }, V), ga = fr.pxToG(d.a[0], d.a[1]), gb = fr.pxToG(b[0], b[1]); if (!ga || !gb) { schedule(); return; } commit();
    if (state.zoneShape === "ellipse") add({ type: "zone", shape: "ellipse", space: sp, pts: [fr.fromG(ga), fr.fromG(gb)] }); else add({ type: "zone", shape: "poly", space: sp, pts: [[ga[0], ga[1]], [gb[0], ga[1]], [gb[0], gb[1]], [ga[0], gb[1]]].map(fr.fromG) }); state.tool = "select"; schedule(true); return; }
  if (d.type === "tap" && !d.moved) tap(p);
});
cv.addEventListener("pointercancel", (e: any) => { endPointer(e); cancelInteraction(); });
cv.addEventListener("pointerleave", () => { state.brushAt = null; if (state.tool === "brush") schedule(); });
cv.addEventListener("wheel", (e: any) => { if (!state.work) return; e.preventDefault(); const r = $("#stage").getBoundingClientRect(); zoomAt(e.clientX - r.left, e.clientY - r.top, Math.exp(-e.deltaY * 0.0016)); }, { passive: false });
function finishArrow() {
  const g = state.gesture; state.gesture = null; if (!g) return; const V = state.view, s = g.samples, a = s[0], b = s[s.length - 1];
  if (Math.hypot(b[0] - a[0], b[1] - a[1]) < V.W * 0.03) { schedule(); return; }
  const sp = spaceFor(s.filter((_: any, i: any) => i % 3 === 0 || i === s.length - 1)), fr = C.frameOf({ space: sp }, V), gs = s.map((q: any) => fr.pxToG(q[0], q[1])); if (gs.some((q: any) => !q)) { schedule(); return; }
  commit(); const c = C.curveFromGesture(gs); add({ type: "arrow", space: sp, style: state.arrowStyle, pts: [fr.fromG(gs[0]), fr.fromG(c), fr.fromG(gs[gs.length - 1])] }); state.tool = "select"; schedule(true);
}
function finishPoly() { const d = state.polyDraft; state.polyDraft = null; if (!d || d.pts.length < 3) { schedule(); return; } commit(); add({ type: "zone", shape: "poly", space: d.space, pts: d.pts }); state.tool = "select"; schedule(true); }
function tap(p: any) {
  const V = state.view, t = state.tool;
  if (t === "plane") return;
  if ((t === "ring" || t === "spot") && state.horizon != null && toWork(p)[1] < state.horizon - 6) { toast("Markers go on the pitch, below the horizon"); return; }
  if (t === "ring" || t === "spot") { const it = placeMarker(t, p); if (!it) { toast("Cannot place here"); return; } commit(); add(it); schedule(true); return; }   // Phase 3 (masking): when no mask is available, prompt here to run it

  if (t === "zone" && state.zoneShape === "poly") { const sp = state.polyDraft ? state.polyDraft.space : spaceFor([p]); const fr = C.frameOf({ space: sp }, V), g = fr.pxToG(p[0], p[1]); if (!g) return; if (!state.polyDraft) state.polyDraft = { space: sp, pts: [] }; const d = state.polyDraft;
    if (d.pts.length >= 3) { const f = fr.toPx(fr.toG(d.pts[0])); if (f && Math.hypot(f[0] - p[0], f[1] - p[1]) < 18) { finishPoly(); return; } }
    if (sp === "plane" && !planeOK(g)) { toast("Outside the pitch grid"); return; } d.pts.push(fr.fromG(g)); schedule(); return; }
  if (t === "link") { const hit = C.hitItem(state.doc, hitLayout(), p[0], p[1], 22), ring = hit && hit.type === "ring" ? hit : null; if (!ring) { toast("Tap a player ring"); return; } let link = state.doc.items.find((i: any) => i.id === state.linkId);
    if (!link) { commit(); link = add({ type: "link", space: ring.space, ids: [ring.id], closed: false }); state.linkId = link.id; } else if (link.ids[link.ids.length - 1] !== ring.id) { commit(); link.ids.push(ring.id); } state.sel = link.id; schedule(true); }
}


/** Replace the footage with a captured frame (native resolution up to opts.maxEdge) and (re)start an annotation document. */
function loadFrame(src: HTMLCanvasElement, initialDoc?: Doc | null) {
  const w = src.width, h = src.height, k = Math.min(1, state.maxEdge / Math.max(w, h)), c = document.createElement("canvas"); c.width = Math.round(w * k); c.height = Math.round(h * k); const x = c.getContext("2d")!; x.imageSmoothingQuality = "high"; x.drawImage(src, 0, 0, c.width, c.height);
  state.work = c; state.comp.setImage(c); state.boxes = []; state.gate = null; state.diag = null; state.doc = C.newDoc(); state.undo = []; state.redo = []; state.sel = null; state.vz = 1; state.pan = [0, 0]; state.correction = { running: false, t0: 0, strokes: 0, total: [] };
  try { const pe = estimatePitch(c); state.horizon = pe.y0; const fy = clamp(pe.y0 / c.height, 0.12, 0.6) + 0.02; state.doc.plane = [[0.2, fy], [0.8, fy], [1.04, 0.98], [-0.04, 0.98]]; } catch { state.horizon = null; }
  if (initialDoc) { state.doc = JSON.parse(JSON.stringify(initialDoc)); }
  savedSnap = contentKey(); lastDirty = false;
  P.rec(`work ${c.width}x${c.height} horizon=${state.horizon}`, null); layout();
  return { width: c.width, height: c.height, scaled: k < 1, sourceWidth: w, sourceHeight: h };
}
let savedSnap = "", lastDirty = false;
/** Dirty = the visible annotations differ from the last saved/loaded state (the id counter alone does not count). */
const contentKey = () => JSON.stringify({ plane: state.doc.plane, items: state.doc.items });
const isDirty = () => contentKey() !== savedSnap;
function markSaved() { savedSnap = contentKey(); notifyDirty(); }
function notifyDirty() { const d = isDirty(); if (d !== lastDirty) { lastDirty = d; opts.onDirtyChange?.(d); } }

let lastBlob: Blob = new Blob(), lastUrl = "";
// ---------- export (always clean) ----------
function exportPNG() { const r = state.comp.compose(state.doc, { family: state.family, scale: 1, useMask: state.maskOn }); const t = document.createElement("canvas"); t.width = r.W; t.height = r.H; t.getContext("2d")!.drawImage(r.canvas, 0, 0); return t; }
function hash(c: any) { const d = c.getContext("2d").getImageData(0, 0, c.width, c.height).data; let h = 2166136261 >>> 0; for (let i = 0; i < d.length; i += 7) h = Math.imul(h ^ d[i], 16777619) >>> 0; return h.toString(16); }
function exportCleanCheck() { const q = [state.qa, state.maskTint]; state.qa = true; state.maskTint = true; const a = hash(exportPNG()); state.qa = false; state.maskTint = false; const b = hash(exportPNG()); [state.qa, state.maskTint] = q; return { withQA: a, clean: b, identical: a === b }; }
function openExport() { const t0 = performance.now(), c = exportPNG(); c.toBlob((bl: any) => { lastBlob = bl; lastUrl = URL.createObjectURL(bl); $("#out").src = lastUrl; $("#dl").href = lastUrl; $("#dl").setAttribute("download", opts.fileName || "telestration.png"); $("#share").style.display = typeof navigator.canShare === "function" ? "" : "none"; $("#modal").classList.add("on"); P.rec("export PNG", performance.now() - t0, { bytes: bl.size, W: c.width }); }, "image/png"); }
$("#modal").addEventListener("click", (e: any) => { if (e.target.id === "modal" || e.target.id === "mclose") { $("#modal").classList.remove("on"); URL.revokeObjectURL(lastUrl); } });
$("#dl").addEventListener("click", () => { markSaved(); });
$("#share").addEventListener("click", async () => { try { const f = new File([lastBlob], opts.fileName || "telestration.png", { type: "image/png" }); if (navigator.canShare?.({ files: [f] })) { await navigator.share({ files: [f], title: "Telestration" }); markSaved(); } else toast("Sharing is not available here. Use Save PNG."); } catch (er: any) { if (er?.name !== "AbortError") toast("Share failed. Use Save PNG."); } });

// ---------- toolbar ----------
function toast(t: any) { const el = $("#toast"); el.textContent = t; el.classList.add("on"); clearTimeout(toastT); toastT = setTimeout(() => el.classList.remove("on"), 2600); }
const I = {
  select: '<path d="M7 4l12 9-5.2 1.1L17 20l-2.6 1.2-3.1-6.2L7 18z" fill="currentColor"/>', hand: '<path d="M8 12V6a1.5 1.5 0 013 0v5m0-1V4.5a1.5 1.5 0 013 0V11m0-1.5a1.5 1.5 0 013 0V14c0 4-2 6-5.5 6S6 18 5 15l-1-3a1.5 1.5 0 013-.5l1 1.5" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/>',
  arrow: '<path d="M4 18C9 8 14 7 19 5M19 5l-7 .5M19 5l-3 6" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/>',
  zone: '<path d="M3 18l4-11h14l-4 11z" fill="currentColor" fill-opacity=".25" stroke="currentColor" stroke-width="2.2" stroke-linejoin="round"/>', ring: '<ellipse cx="12" cy="14" rx="9" ry="4.6" fill="none" stroke="currentColor" stroke-width="2.4"/><ellipse cx="12" cy="14" rx="5" ry="2.4" fill="none" stroke="currentColor" stroke-width="1.8"/>',
  link: '<circle cx="5" cy="18" r="2.6" fill="currentColor"/><circle cx="19" cy="18" r="2.6" fill="currentColor"/><circle cx="12" cy="5" r="2.6" fill="currentColor"/><path d="M5 18L12 5l7 13z" fill="none" stroke="currentColor" stroke-width="1.8"/>',
  spot: '<path d="M8 3h8l3 12H5z" fill="currentColor" fill-opacity=".3"/><ellipse cx="12" cy="18" rx="8" ry="3" fill="none" stroke="currentColor" stroke-width="2"/>',
  brush: '<path d="M4 20c3 0 4-2 4-4l9-9 3 3-9 9c-2 0-4 1-7 1z" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linejoin="round"/>',
  ground: '<path d="M2 20L8 6h8l6 14z" fill="none" stroke="currentColor" stroke-width="2"/><path d="M5 13h14M3.5 17h17M12 6v14" stroke="currentColor" stroke-width="1.2"/>',
  undo: '<path d="M8 7H3m0 0l4-4M3 7l4 4M5 7h9a5 5 0 010 10H9" fill="none" stroke="currentColor" stroke-width="2.3" stroke-linecap="round" stroke-linejoin="round"/>', redo: '<path d="M16 7h5m0 0l-4-4m4 4l-4 4M19 7h-9a5 5 0 000 10h5" fill="none" stroke="currentColor" stroke-width="2.3" stroke-linecap="round" stroke-linejoin="round"/>',
  more: '<circle cx="5" cy="12" r="2.2" fill="currentColor"/><circle cx="12" cy="12" r="2.2" fill="currentColor"/><circle cx="19" cy="12" r="2.2" fill="currentColor"/>',
  trash: '<path d="M5 7h14M9 7V4h6v3M7 7l1 13h8l1-13" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/>',
};
const svg = (k: any) => `<svg viewBox="0 0 24 24" width="26" height="26">${(I as Record<string, string>)[k]}</svg>`;
const FLY = { arrow: [["tapered", "Tapered"], ["solid", "Solid"], ["dashed", "Dashed"]], zone: [["rect", "Rectangle"], ["ellipse", "Ellipse"], ["poly", "Polygon"]], ring: [["double", "Double ring"], ["single", "Single ring"]], spot: [["premium", "Premium broadcast"], ["volumetric", "Volumetric beam"], ["ground", "Ground spotlight"]], brush: [["protect", "Protect (keep player)"], ["erase", "Erase (remove from mask)"]], more: [["link", "Connect players"], ["hand", "Pan / zoom view"], ["ground", "Ground mode"], ["plane", "Align grid"]] };
const rail = $("#rail"), btn = (id: any, icon: any, label: any, cls = "") => `<button class="rb ${cls}" data-id="${id}" aria-label="${label}" title="${label}">${svg(icon)}</button>`;
rail.innerHTML = [btn("select", "select", "Select"), btn("arrow", "arrow", "Arrow", "fly"), btn("zone", "zone", "Zone", "fly"), btn("ring", "ring", "Player marker", "fly"), btn("spot", "spot", "Spotlight", "fly"), '<button class="rb swatch" data-id="style" aria-label="Colour and style"><span id="dot"></span></button>', btn("more", "more", "More tools", "fly")].join("");
$("#strip").innerHTML = `<button class="tb" data-id="close" aria-label="Close telestration">✕</button><button class="tb" data-id="menu" aria-label="Menu">☰</button><button class="tb" data-id="undo" aria-label="Undo">${svg("undo")}</button><button class="tb" data-id="redo" aria-label="Redo">${svg("redo")}</button><span class="sp"></span><button class="tb p" data-id="export">Export</button>`;
$("#top").innerHTML = `<button class="tb" data-id="fam">Broadcast</button><button class="tb" data-id="plane" id="align">Align grid</button><button class="tb" data-id="fitw">Fill width</button><button class="tb" data-id="fs">Fullscreen</button><button class="tb" data-id="hide">Hide toolbars</button>`;
const fly = $("#fly"), cur = (k: any) => (({ arrow: state.arrowStyle, zone: state.zoneShape, ring: state.ringStyle, spot: state.spotMode, brush: state.brushMode }) as Record<string, any>)[k];
function openFly(kind: any, anchor: any) {
  if (fly.dataset.kind === kind && fly.classList.contains("on")) { fly.classList.remove("on"); return; } fly.dataset.kind = kind;
  const lab = (v: any, l: any) => (kind === "more" && v === "ground" ? `Ground mode: ${state.space === "plane" ? "On" : "Off"}` : l);
  fly.innerHTML = (FLY as Record<string, string[][]>)[kind].map(([v, l]: string[]) => `<button class="fb ${cur(kind) === v || (kind === "more" && v === state.tool) ? "act" : ""}" data-v="${v}">${lab(v, l)}</button>`).join("");
  const st = $("#stage").getBoundingClientRect(), ar = anchor.getBoundingClientRect();
  if (isLand()) { fly.style.left = ar.right - st.left + 6 + "px"; fly.style.top = clamp(ar.top - st.top - 4, 4, Math.max(4, cssH - 270)) + "px"; fly.style.bottom = "auto"; }
  else { fly.style.top = "auto"; fly.style.bottom = cssH - (ar.top - st.top) + 6 + "px"; fly.style.left = clamp(ar.left - st.left - 70, 6, cssW - 216) + "px"; }
  fly.classList.add("on");
}
fly.addEventListener("click", (e: any) => { const b = e.target.closest(".fb"); if (!b) return; const k = fly.dataset.kind, v = b.dataset.v; if (k === "arrow") state.arrowStyle = v; else if (k === "zone") state.zoneShape = v; else if (k === "ring") state.ringStyle = v; else if (k === "spot") state.spotMode = v; else if (k === "brush") state.brushMode = v;
  if (k === "more") { fly.classList.remove("on"); state.polyDraft = null; state.linkId = null; if (v === "ground") { state.space = state.space === "plane" ? "screen" : "plane"; toast(state.space === "plane" ? "Ground mode on: graphics on the pitch follow the grid. Use Align grid." : "Ground mode off: graphics are drawn exactly where you place them"); } else { if (v === "plane" && state.space !== "plane") state.space = "plane"; state.tool = v; } schedule(); return; }
  state.tool = k; fly.classList.remove("on"); state.polyDraft = null; schedule(); });
function goFullscreen() {
  const el = document.documentElement, on = !document.fullscreenElement;
  (on ? el.requestFullscreen({ navigationUI: "hide" }) : document.exitFullscreen()).then(async () => { if (on) { try { await (screen.orientation as any).lock("landscape"); P.rec("fullscreen+landscape lock OK", null); } catch (er: any) { P.rec("fullscreen OK, orientation lock failed: " + er.name, null); toast("Fullscreen on. Rotate the phone to landscape (lock not available)."); } } else (screen.orientation as any)?.unlock?.(); }).catch((er) => { P.rec("fullscreen failed: " + er.name, null); toast("Fullscreen not available here: " + er.message); });
}
document.addEventListener("fullscreenchange", () => setTimeout(layout, 120), { signal: ac.signal }); window.addEventListener("orientationchange", () => setTimeout(layout, 200), { signal: ac.signal }); window.visualViewport?.addEventListener("resize", () => layout(), { signal: ac.signal });
$("#unhide").onclick = () => { state.immersive = false; measureChrome(); schedule(true); };
const onBar = (e: any) => {
  const b = e.target.closest(".rb, .tb[data-id]"); if (!b) return; const id = b.dataset.id; $("#pop").classList.remove("on"); $("#swrow").classList.remove("on"); if (id !== "menu") $("#top").classList.remove("on");
  if (id === "more") { openFly("more", b); return; }
  if (b.classList.contains("fly")) { if (state.tool !== id) { state.tool = id; fly.classList.remove("on"); } openFly(id, b); state.polyDraft = null; state.linkId = null; schedule(); return; }
  fly.classList.remove("on");
  switch (id) {
    case "menu": $("#top").classList.toggle("on"); fly.classList.remove("on"); return;
    case "fitw": { const bf = baseFit(), aw = cssW - state.chrome.L - state.chrome.R - 4, k = aw / bf.W; if (state.vz === 1 && k > 1.15) { const R = fit(), cx = bf.ox + bf.W / 2, cy = bf.oy + 0.35 * bf.H; setRect(cx - (cx - R.ox) * k, cy - (cy - R.oy) * k, k); schedule(true); toast("Fill width: two fingers to pan or zoom"); } else resetView(); return; }
    case "fs": return goFullscreen();
    case "hide": state.immersive = true; measureChrome(); toast("Toolbars hidden. Tap ⌄ (top right) to bring them back."); return schedule(true);
    case "close": return opts.onRequestClose?.(); case "undo": return doUndo(); case "redo": return doRedo(); case "del": return del();
    case "ground": state.space = state.space === "plane" ? "screen" : "plane"; toast(state.space === "plane" ? "Ground mode: graphics on the pitch follow the grid. Use Align grid." : "Screen mode: graphics are drawn exactly where you place them"); return schedule();
    case "style": $("#pop").classList.toggle("on"); syncPop(); return;
    case "fam": state.family = state.family === "broadcast" ? "flat" : "broadcast"; P.rec("switch style -> " + state.family, null); return schedule(true);
    case "export": return openExport();
  }
  state.tool = state.tool === id && id === "plane" ? "select" : id; state.polyDraft = null; state.linkId = null; schedule();
};
rail.addEventListener("click", onBar); $("#top").addEventListener("click", onBar); $("#strip").addEventListener("click", onBar);
const SW = ["#22d3ee", "#7CFF72", "#fbbf24", "#fb7185", "#a78bfa", "#ffffff", "#f97316", "#111827"];
$("#pop").innerHTML = `<div class="sws">${SW.map((c) => `<button class="sw" data-c="${c}" style="background:${c}" aria-label="Colour ${c}"></button>`).join("")}<label class="sw custom"><input type="color" id="custom" value="#22d3ee"></label></div>
<label class="row">Thickness <input id="thick" type="range" min="0.5" max="2.5" step="0.1" value="1"></label><label class="row">Opacity <input id="opa" type="range" min="0.1" max="1" step="0.05" value="0.5"></label>
<label class="row">Spot intensity <input id="sint" type="range" min="0.3" max="1.6" step="0.05" value="1"></label><label class="row">Beam height <input id="sbh" type="range" min="2" max="14" step="0.2" value="5.6"></label><label class="row">Beam width <input id="sbw" type="range" min="0.5" max="4" step="0.05" value="2.2"></label>
<label class="row">Brush size <input id="bsz" type="range" min="4" max="50" step="1" value="14"></label><label class="row">Label <input id="label" type="text" maxlength="24" placeholder="optional"></label>`;
function syncPop() { const s = selected(); if (s?.type === "spot") { $("#sint").value = s.intensity ?? 1; $("#sbh").value = s.beamR ?? 5.6; $("#sbw").value = s.beamW ?? 1; } }
const setSel = (k: any, v: any) => { const s = selected(); if (s) { if (!setSelC) { commit(); setSelC = 1; clearTimeout(setSelT); setSelT = setTimeout(() => (setSelC = 0), 400); } s[k] = v; } };
$("#pop").addEventListener("click", (e: any) => { const b = e.target.closest(".sw[data-c]"); if (b) { state.color = b.dataset.c; const s = selected(); if (s) { commit(); s.color = b.dataset.c; } schedule(true); } });
$("#custom").addEventListener("input", (e: any) => { state.color = e.target.value; setSel("color", e.target.value); schedule(); });
$("#thick").addEventListener("input", (e: any) => { state.width = +e.target.value; setSel("width", +e.target.value); schedule(); }); $("#opa").addEventListener("input", (e: any) => { state.opacity = +e.target.value; setSel("opacity", +e.target.value); schedule(); });
$("#sint").addEventListener("input", (e: any) => { setSel("intensity", +e.target.value); schedule(); }); $("#sbh").addEventListener("input", (e: any) => { setSel("beamR", +e.target.value); schedule(); }); $("#sbw").addEventListener("input", (e: any) => { setSel("beamW", +e.target.value); schedule(); });
$("#bsz").addEventListener("input", (e: any) => { state.brushSize = +e.target.value; schedule(); });
$("#label").addEventListener("change", (e: any) => { const s = selected(); if (s) { commit(); s.label = e.target.value || undefined; schedule(true); } });

// ---------- marker editor (rings, hexagons, spotlights): every value stays under the coach's control ----------
const mk = $("#mk"), MKSW = ["#ffffff", "#22d3ee", "#7CFF72", "#fbbf24", "#fb7185", "#a78bfa", "#f97316", "#111827"];
let mkKey = "";
function syncMk() {
  const it = selected(), on = markerEdit() && state.advOpen; mk.classList.toggle("on", !!on);   // advanced sheet floats over the footage: it never changes the footage layout
  if (!on) { mkKey = ""; return; }
  const sp = it.type === "spot", key = [it.id, it.type, state.advOpen, state.mkTab, state.snap, it.color, it.preset, it.mode, it.snapped].join("|");
  if (key !== mkKey) {
    mkKey = key;
    const tabs = [["size", "Size"], ...(sp ? [["light", "Light"]] : []), ["colour", "Colour"], ...(state.gate ? [["snap", "Snap"]] : [])]; if (!tabs.some((t) => t[0] === state.mkTab)) state.mkTab = "size"; const T = state.mkTab;
    const body = T === "size" ? `<div class="two"><div><label class="row"><span>Width</span><input type="range" data-p="w" min="0.8" max="30" step="0.1"></label><label class="row"><span>Depth</span><input type="range" data-p="dk" min="0.3" max="4" step="0.05"></label><div class="note">Drag the marker to move it. White handles: width / depth. Gold: overall size${sp ? " and beam height" : ""}.</div></div>
<div class="nud"><span></span><button data-n="0,-1" aria-label="Nudge up">▲</button><span></span><button data-n="-1,0" aria-label="Nudge left">◀</button><button data-n="0,1" aria-label="Nudge down">▼</button><button data-n="1,0" aria-label="Nudge right">▶</button></div></div>`
      : T === "light" ? `<label class="row"><span>Beam height</span><input type="range" data-p="beamR" min="0.8" max="20" step="0.1"></label><label class="row"><span>Beam width</span><input type="range" data-p="beamW" min="0.4" max="4.5" step="0.05"></label><label class="row"><span>Intensity</span><input type="range" data-p="intensity" min="0.2" max="2.4" step="0.05"></label>
<div class="grp">${Object.entries(C.SPOT_PRESETS).map(([k, v]) => `<button class="mb2 ${it.preset === k ? "on" : ""}" data-pre="${k}">${v.label}</button>`).join("")}</div>`
      : T === "colour" ? `<div class="sws">${MKSW.map((c) => `<button class="sw" data-mc="${c}" style="background:${c};${it.color === c ? "outline:3px solid #7CFF72" : ""}" aria-label="Colour ${c}"></button>`).join("")}<label class="sw custom"><input type="color" data-mcc value="${/^#[0-9a-f]{6}$/i.test(it.color) ? it.color : "#ffffff"}"></label></div>`
      : `<div class="grp"><button class="mb2 ${state.snap ? "on" : ""}" data-m="snap">Auto-snap new markers: ${state.snap ? "On" : "Off"}</button><button class="mb2" data-m="snapthis">Snap this one to nearest player</button></div><div class="note">Snapping is only a starting point. You can always move and resize the marker by hand.</div>`;
    mk.innerHTML = `<div class="mh"><b>${sp ? "Spotlight settings" : "Marker settings"}</b><button class="mb2" data-m="adv" aria-label="Close settings">✕</button></div>
<div class="body"><div class="tabs">${tabs.map(([k, l]) => `<button class="mb2 ${T === k ? "on" : ""}" data-tab="${k}">${l}</button>`).join("")}</div>${body}</div>`;
  }
  const V = state.view, e = C.ringEllipse(it, V), set = (p: any, v: any) => { const i = mk.querySelector(`[data-p="${p}"]`); if (i && document.activeElement !== i) i.value = v; };
  if (e) set("w", (e.rx / V.W * 100).toFixed(2)); set("dk", it.dk ?? 1); if (sp) { set("beamR", it.beamR ?? 5.6); set("beamW", it.beamW ?? 2.2); set("intensity", it.intensity ?? 1); }
}
let mkGest = false;
mk.addEventListener("pointerdown", (e: any) => { if (e.target.matches("input[type=range]") && !mkGest) { commit(); mkGest = true; } });
mk.addEventListener("change", (e: any) => { if (e.target.matches("input[type=range]")) mkGest = false; });
mk.addEventListener("input", (e: any) => {
  const it = selected(), t = e.target; if (!it) return; if (t.matches("[data-mcc]")) { if (!mkGest) { commit(); mkGest = true; } it.color = t.value; schedule(); return; }
  const p = t.dataset.p; if (!p) return; if (!mkGest) { commit(); mkGest = true; } setParam(it, p, +t.value); schedule(); });
function setParam(it: any, p: any, v: any) { const V = state.view; if (isMarker(it)) it.snapped = false; if (p === "w") { const e1 = C.ringEllipse({ ...it, r: 1 }, V); if (e1) it.r = clamp(v / 100 * V.W / e1.rx, 0.3, 120); } else { it[p] = v; if (p === "intensity") it.preset = undefined; } }
mk.addEventListener("click", (e: any) => {
  const it = selected(), b = e.target.closest("button"); if (!b || !it) return;
  if (b.dataset.m === "adv") { state.advOpen = false; schedule(); }
  else if (b.dataset.tab) { state.mkTab = b.dataset.tab; schedule(); }
  else if (b.dataset.m === "del") del(); else if (b.dataset.m === "done") { state.sel = null; schedule(); }
  else if (b.dataset.m === "snap") { state.snap = !state.snap; toast(state.snap ? "New markers snap to detected players (you can still move and resize them)" : "Auto-snap off: markers go exactly where you tap"); schedule(); }
  else if (b.dataset.m === "snapthis") { if (!snapItem(it)) toast("No detected player nearby. Run Detect + mask, or place by hand."); schedule(true); }
  else if (b.dataset.mc) { commit(); it.color = b.dataset.mc; schedule(true); }
  else if (b.dataset.pre) { commit(); it.preset = b.dataset.pre; it.intensity = C.SPOT_PRESETS[b.dataset.pre].intensity; state.spotPreset = b.dataset.pre; schedule(true); }
  else if (b.dataset.n) { const [dx, dy] = b.dataset.n.split(",").map(Number); nudge(dx * 2, dy * 2); } });

// ---------- compact contextual toolbar (one slim row, floats over the footage, never resizes it) ----------
const ctxEl = $("#ctx"), swrow = $("#swrow"), SWC = ["#ffffff", "#22d3ee", "#7CFF72", "#fbbf24", "#fb7185", "#a78bfa", "#f97316", "#111827"];
swrow.innerHTML = SWC.map((c) => `<button class="sw" data-sc="${c}" style="background:${c}" aria-label="Colour ${c}"></button>`).join("") + `<label class="sw custom"><input type="color" data-scc value="#ffffff"></label>`;
let ctxKey = "", ctxPosKey = "", placeDirty = false; const SHORT: Record<string, string> = { subtle: "Sub", standard: "Std", strong: "Str" };
function syncCtx() {
  const it = selected(), edit = !!it && (state.tool === "select" || markerEdit()) && !state.polyDraft;
  ctxEl.classList.toggle("on", edit); if (!edit) { swrow.classList.remove("on"); ctxKey = ""; ctxPosKey = ""; act.style.display = ""; return; } act.style.display = "none";
  const mkr = isMarker(it), sp = it.type === "spot", key = [it.id, it.type, it.color, it.preset, state.advOpen].join("|");
  if (key !== ctxKey) { ctxKey = key;
    const slider = mkr ? `<input type="range" data-p="w" min="0.8" max="30" step="0.1" aria-label="Size">` : it.type === "link" ? `<span style="flex:1"></span>` : `<input type="range" data-p="width" min="0.5" max="2.5" step="0.05" aria-label="Thickness">`;
    ctxEl.innerHTML = `${slider}<button class="cb dot" data-c="col" aria-label="Colour"><i style="background:${it.color}"></i></button>${sp ? `<button class="cb" data-c="cyc" aria-label="Light strength">☀ ${SHORT[it.preset] || "Custom"}</button>` : ""}${mkr ? `<button class="cb ${state.advOpen ? "p" : ""}" data-c="adv" aria-label="More settings">${svg("more")}</button>` : ""}<button class="cb red" data-c="del" aria-label="Delete">${svg("trash")}</button><button class="cb p" data-c="done">Done</button>`;
  }
  const sl = ctxEl.querySelector("input[type=range]"); if (sl && document.activeElement !== sl) { if (sl.dataset.p === "w") { const e = C.ringEllipse(it, state.view); if (e) sl.value = (e.rx / state.view.W * 100).toFixed(2); } else sl.value = it.width ?? 1; }
  placeFloats(it);
}
/** Float the bar and sheets on the side AWAY from the selected graphic so they never hide what is being edited. */
function placeFloats(it: any) {
  const V = state.view, c = state.chrome, hv = hitLayout(), h = hv.hits.get(it.id), pt = h && (h.centre || h.anchor), my = pt ? V.oy + pt[1] : null, mx = pt ? V.ox + pt[0] : null;
  if (ctxPosKey !== it.id || (placeDirty && !state.drag)) { placeDirty = false; ctxPosKey = it.id; const top = 8 + c.T + 26, bot = cssH - c.B - 8 - 26; state.ctxTop = my == null ? false : Math.abs(my - top) > Math.abs(my - bot); }
  ctxEl.classList.toggle("top", state.ctxTop); const land = isLand();
  if (mk.classList.contains("on")) {
    if (land) { const left = mx != null && mx > cssW / 2; mk.classList.toggle("L", left); mk.classList.toggle("R", !left); mk.style.top = mk.style.bottom = ""; ctxEl.style.left = left ? c.L + 10 + 298 + "px" : ""; ctxEl.style.right = left ? "" : c.R + 10 + 298 + "px"; }
    else { ctxEl.style.left = ctxEl.style.right = ""; mk.classList.remove("L", "R"); const hh = Math.min(mk.scrollHeight + 2, Math.round(cssH * 0.4)) + 12, same = (top: any) => (top === state.ctxTop ? 68 : 8), rect = (top: any) => { const off = same(top); return top ? [c.T + off, c.T + off + hh] : [cssH - c.B - off - hh, cssH - c.B - off]; }, hit = (r: any) => my != null && my > r[0] - 56 && my < r[1] + 56;
      mk.style.maxHeight = ""; let top = state.ctxTop; if (hit(rect(top)) && !hit(rect(!top))) top = !top;
      else if (hit(rect(top)) && hit(rect(!top)) && my != null) { const tsp = my - 56 - (c.T + same(true)), bsp = cssH - c.B - same(false) - (my + 56); top = tsp > bsp; mk.style.maxHeight = Math.max(120, Math.floor(top ? tsp : bsp)) + "px"; }   // short screens: the sheet shrinks (and scrolls) instead of covering the marker
      const r = (() => { const hh2 = Math.min(mk.scrollHeight + 2, mk.style.maxHeight ? parseFloat(mk.style.maxHeight) : Math.round(cssH * 0.4)), off = same(top); return top ? [c.T + off, c.T + off + hh2] : [cssH - c.B - off - hh2, cssH - c.B - off]; })(); if (top) { mk.style.top = r[0] + "px"; mk.style.bottom = "auto"; } else { mk.style.bottom = cssH - r[1] + "px"; mk.style.top = "auto"; } }
  } else { ctxEl.style.left = ctxEl.style.right = ""; }
  if (swrow.classList.contains("on")) placeSw();
}
function placeSw() { const r = ctxEl.getBoundingClientRect(), st = $("#stage").getBoundingClientRect(); if (state.ctxTop) { swrow.style.top = r.bottom - st.top + 6 + "px"; swrow.style.bottom = "auto"; } else { swrow.style.bottom = st.bottom - r.top + 6 + "px"; swrow.style.top = "auto"; } }
ctxEl.addEventListener("pointerdown", (e: any) => { if (e.target.matches("input[type=range]") && !mkGest) { commit(); mkGest = true; } });
ctxEl.addEventListener("change", (e: any) => { if (e.target.matches("input[type=range]")) mkGest = false; });
ctxEl.addEventListener("input", (e: any) => { const it = selected(), p = e.target.dataset.p; if (!it || !p) return; if (!mkGest) { commit(); mkGest = true; } setParam(it, p, +e.target.value); schedule(); });
ctxEl.addEventListener("click", (e: any) => {
  const b = e.target.closest("[data-c]"), it = selected(); if (!b || !it) return; const c = b.dataset.c;
  if (c === "col") { swrow.classList.toggle("on"); placeSw(); } else if (c === "adv") { state.advOpen = !state.advOpen; swrow.classList.remove("on"); schedule(); }
  else if (c === "del") { swrow.classList.remove("on"); del(); } else if (c === "done") { state.sel = null; state.advOpen = false; swrow.classList.remove("on"); schedule(); }
  else if (c === "cyc") { const ks = Object.keys(C.SPOT_PRESETS), k = ks[(ks.indexOf(it.preset) + 1) % ks.length]; commit(); it.preset = k; it.intensity = C.SPOT_PRESETS[k].intensity; state.spotPreset = k; schedule(true); } });
swrow.addEventListener("click", (e: any) => { const b = e.target.closest("[data-sc]"), it = selected(); if (!b || !it) return; commit(); it.color = b.dataset.sc; swrow.classList.remove("on"); schedule(true); });
swrow.addEventListener("input", (e: any) => { const it = selected(); if (!it || !e.target.matches("[data-scc]")) return; if (!mkGest) { commit(); mkGest = true; } it.color = e.target.value; schedule(); });
swrow.addEventListener("change", () => { mkGest = false; });
// contextual action bar: tool completion is always one tap away, never hidden in the scrolling toolbar
const act = $("#act");
act.addEventListener("click", (e: any) => { const b = e.target.closest("[data-a]"); if (!b) return; const a = b.dataset.a;
  if (a === "finish") finishPoly(); else if (a === "popt") { state.polyDraft?.pts.pop(); if (state.polyDraft && !state.polyDraft.pts.length) state.polyDraft = null; schedule(); }
  else if (a === "cancel") { state.polyDraft = null; state.linkId = null; state.gesture = null; state.tool = "select"; schedule(); } else if (a === "done") { state.linkId = null; state.tool = "select"; schedule(); }
  else if (a === "munde") { if (state.comp.undoMask()) schedule(true); } else if (a === "mdone") { stopCorrectionTimer(); state.tool = "select"; schedule(); } else if (a === "del") del(); else if (a.startsWith("bm:")) { state.brushMode = a.slice(3); schedule(); } else if (a === "fit") resetView(); else if (a === "snaptog") { state.snap = !state.snap; toast(state.snap ? "Snap on: new markers snap to detected players" : "Snap off: markers go exactly where you tap"); schedule(); } });
function stopCorrectionTimer() { const c = state.correction; if (c.running) { c.total.push({ ms: performance.now() - c.t0, strokes: c.strokes }); c.running = false; P.rec("MASK CORRECTION", c.total.at(-1).ms, { strokes: c.strokes }); } }
const HINT: Record<string, string> = { arrow: "Drag to draw an arrow.", ring: "Tap under a player's feet. Tap a placed marker to edit it.", link: "Tap player markers in order, then Done.", spot: "Tap under a player to place a spotlight. Tap one to edit it.", brush: "Paint over a player to keep them in front (Protect) or remove wrongly kept pixels (Erase).", plane: "Drag the four green corners onto the pitch.", hand: "Drag to move the view. Pinch to zoom.", zone: "" };
function syncUI() {
  notifyDirty(); syncMk();
  rail.querySelectorAll(".rb").forEach((b: any) => { const id = b.dataset.id; b.classList.toggle("act", id === state.tool || (id === "more" && ["link", "brush", "hand", "plane"].includes(state.tool))); });
  const T = (id: any) => $(`#strip [data-id="${id}"], #top [data-id="${id}"]`); $("#align").style.display = state.space === "plane" ? "" : "none"; $("#align").classList.toggle("act", state.tool === "plane");
  T("undo").disabled = !state.undo.length; T("redo").disabled = !state.redo.length; T("fam").textContent = state.family === "broadcast" ? "Style: Broadcast" : "Style: Pro Flat";
  $("#dot").style.background = state.color; 
  const dr = state.polyDraft, hint = state.tool === "zone" ? (state.zoneShape === "poly" ? (dr ? `${dr.pts.length} point${dr.pts.length === 1 ? "" : "s"}. Tap more corners, then Finish.` : "Tap the corners of the zone.") : "Drag to size the zone.") : HINT[state.tool] || (state.sel ? "Drag handles to edit. Tap empty space to deselect." : "Tap a graphic to edit it.");
  let h = markerEdit() ? "" : `<div id="hint">${hint}${state.vz > 1 ? ` · ${state.vz.toFixed(1)}×` : ""}</div><div style="display:flex;gap:8px;pointer-events:none">`;
  if (dr) h += `<button class="tb" data-a="popt">Undo point</button><button class="tb p" data-a="finish" ${dr.pts.length < 3 ? "disabled" : ""}>Finish zone</button><button class="tb" data-a="cancel">Cancel</button>`;
  else if (state.tool === "link") h += `<button class="tb p" data-a="done">${state.linkId ? "Done" : "Cancel"}</button>`;
  else if (state.tool === "brush") h += `<button class="tb ${state.brushMode === "protect" ? "act" : ""}" data-a="bm:protect">Protect</button><button class="tb ${state.brushMode === "erase" ? "act" : ""}" data-a="bm:erase">Erase</button><button class="tb" data-a="munde" ${state.comp.snaps.length ? "" : "disabled"}>Undo stroke</button><button class="tb p" data-a="mdone">Mask OK</button>`;
  else if (["arrow", "zone"].includes(state.tool)) h += `<button class="tb" data-a="cancel">Cancel tool</button>`;
  else if (["ring", "spot"].includes(state.tool)) h += `${state.gate ? `<button class="tb ${state.snap ? "" : "act"}" data-a="snaptog">Snap: ${state.snap ? "On" : "Off"}</button>` : ""}<button class="tb" data-a="cancel">Done placing</button>`;
  if (state.vz > 1) h += `<button class="tb" data-a="fit">Fit</button>`;
  h += "</div>"; if (act.dataset.h !== h) { act.innerHTML = h; act.dataset.h = h; }
  syncCtx();
}
window.addEventListener("resize", layout, { signal: ac.signal });
window.addEventListener("keydown", (e) => { if ((e.ctrlKey || e.metaKey) && e.key === "z") { e.shiftKey ? doRedo() : doUndo(); e.preventDefault(); } if ((e.key === "Delete" || e.key === "Backspace") && (document.activeElement as HTMLElement | null)?.tagName !== "INPUT") del(); }, { signal: ac.signal });

/** Geometry self-check: tap→image conversion round-trip at the current zoom, and preview-vs-export silhouette agreement. */
function geomCheck() {
  const out = [], V = state.view; if (!state.work) return [{ name: "geometry", pass: false, detail: "import an image" }];
  let worst = 0; for (const [fx, fy] of [[0.1, 0.2], [0.5, 0.5], [0.9, 0.8], [0.3, 0.95]]) { const x = V.ox + fx * V.W, y = V.oy + fy * V.H, r = cv.getBoundingClientRect(), e = { clientX: x + r.left, clientY: y + r.top }, p = local(e), wk = toWork(p), back = [wk[0] * state.view.W / state.work.width + V.ox, wk[1] * state.view.H / state.work.height + V.oy]; worst = Math.max(worst, Math.hypot(back[0] - x, back[1] - y)); }
  out.push({ name: "touch→image→screen round-trip", pass: worst < 0.5, detail: `max error ${worst.toFixed(3)} css px at zoom ${state.vz.toFixed(1)}×` });
  if (state.doc.items.length) { const a = state.comp.compose(state.doc, { family: state.family, scale: 0.5, withAlpha: true }), b = state.comp.compose(state.doc, { family: state.family, scale: 1, withAlpha: true }); let inter = 0, uni = 0; const A = a.layerAlpha, B = b.layerAlpha, w = a.W, h = a.H; for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const pa = A[(y * w + x) * 4 + 3] > 40, q = ((y * 2) * b.W + x * 2) * 4 + 3, pb = (B[q] + B[q + 4] + B[q + b.W * 4] + B[q + b.W * 4 + 4]) / 4 > 40; if (pa && pb) inter++; if (pa || pb) uni++; }
    out.push({ name: "preview(0.5×) vs export(1×) graphics silhouette", pass: uni ? inter / uni > 0.9 : true, detail: `IoU ${(uni ? inter / uni : 1).toFixed(3)}` }); }
  return out;
}
Object.assign(api, { isDirty, markSaved, nudge, markerEdit, syncMk, exportPNG, exportCleanCheck, add, commit, schedule, lat, perf, hitLayout, makeV, geomCheck, placeMarker, spaceFor, zoomAt, fit, resetView, local, toWork, snapItem, loadFrame, doUndo, doRedo });
if (opts.exposeTestApi) (window as any).__tb = api;
layout();
return {
  loadFrame,
  getDoc: () => JSON.parse(JSON.stringify(state.doc)),
  isDirty, markSaved, requestExport: openExport,
  exportBlob: () => new Promise<Blob>((res, rej) => exportPNG().toBlob((b: Blob | null) => (b ? res(b) : rej(new Error("PNG export failed"))), "image/png")),
  destroy() { if (destroyed) return; destroyed = true; ac.abort(); cancelAnimationFrame(raf); clearTimeout(fullT); clearTimeout(toastT); if (lastUrl) URL.revokeObjectURL(lastUrl); if ((window as any).__tb === api) delete (window as any).__tb; root.remove(); try { state.comp.release(); } catch { /* */ } if (tintC) { tintC.width = 0; tintC.height = 0; } ov.width = 0; ov.height = 0; },
};
}
