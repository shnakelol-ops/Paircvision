import * as C from "./core.js";
import * as P from "./pipe.js";
import { Composer } from "./compose.js";

const $ = (s, r = document) => r.querySelector(s);
const state = {
  tool: "select", arrowStyle: "tapered", zoneShape: "rect", ringStyle: "double", spotMode: "premium", brushMode: "protect", brushSize: 22,
  space: "plane", color: "#22d3ee", width: 1, opacity: null, family: "broadcast", doc: C.newDoc(), sel: null, undo: [], redo: [],
  work: null, comp: new Composer(), maskOn: true, maskTint: false, qa: false, qaItems: [], boxes: [], view: null, drag: null, gesture: null, polyDraft: null, linkId: null,
  maxEdge: 1600, modelKey: "kaggle-int8", correction: { running: false, t0: 0, strokes: 0, total: [] },
};
window.__tb = { state, C, P };
const cv = $("#cv"), ctx = cv.getContext("2d");
// UI overlay lives on its own canvas: handles, QA boxes, warnings, mask tint. It is never read by the exporter.
const ov = document.createElement("canvas"); ov.id = "ov"; ov.style.cssText = "position:absolute;left:0;top:0;pointer-events:none;z-index:1"; $("#stage").insertBefore(ov, $("#top")); const octx = ov.getContext("2d");
let dpr = 1, cssW = 0, cssH = 0;
const lat = []; // touch latency samples (ms): event timestamp -> next frame
const perf = { interactive: [], full: [] };

function layout() {
  const b = $("#stage").getBoundingClientRect(); dpr = Math.min(window.devicePixelRatio || 1, 2); cssW = b.width; cssH = b.height;
  for (const c of [cv, ov]) { c.width = Math.round(cssW * dpr); c.height = Math.round(cssH * dpr); c.style.width = cssW + "px"; c.style.height = cssH + "px"; }
  schedule();
}
function fit() { if (!state.work) return { W: cssW, H: cssH, ox: 0, oy: 0 }; const iw = state.work.width, ih = state.work.height, k = Math.min((cssW - 64) / iw, (cssH - 96) / ih); return { W: iw * k, H: ih * k, ox: 64 + (cssW - 64 - iw * k) / 2, oy: 48 + (cssH - 96 - ih * k) / 2 }; }
const dummy = document.createElement("canvas").getContext("2d");
function makeV(extra = {}) { const f = fit(); return { ...f, S: f.W / 1000, U: 1, pl: C.planeH(state.doc.plane), frontFade: true, look: "v3", family: state.family, noLabels: true, ...extra }; }
function hitLayout() { const V = makeV({ layoutOnly: true }); dummy.canvas.width = 2; C.renderDoc(dummy, state.doc, V); return V; }

// ---------- rendering ----------
let raf = 0, fullT = 0;
function schedule(full = false) { if (!raf) raf = requestAnimationFrame(frame); clearTimeout(fullT); fullT = setTimeout(() => { state.wantFull = true; schedule(); }, 180); if (full) state.wantFull = true; }
function frame() {
  raf = 0; const full = state.wantFull; state.wantFull = false; const V = makeV(); state.view = V;
  ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.fillStyle = "#000"; ctx.fillRect(0, 0, cv.width, cv.height);
  if (state.work) {
    const r = state.comp.compose(state.doc, { family: state.family, scale: full ? 1 : 0.5, useMask: state.maskOn });
    (full ? perf.full : perf.interactive).push(r.ms.total); if (perf.full.length > 200) perf.full.shift(); if (perf.interactive.length > 200) perf.interactive.shift();
    P.rec(full ? "compose FULL" : "compose interactive(0.5)", r.ms.total, { ...Object.fromEntries(Object.entries(r.ms).map(([k, v]) => [k, Math.round(v)])), W: r.W });
    ctx.setTransform(dpr, 0, 0, dpr, V.ox * dpr, V.oy * dpr); ctx.imageSmoothingQuality = "high"; ctx.drawImage(r.canvas, 0, 0, V.W, V.H);
  } else { ctx.fillStyle = "#9fb3a6"; ctx.font = "600 16px system-ui"; ctx.textAlign = "center"; ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.fillText("Open a still image or a video frame to begin", cv.width / 2, cv.height / 2); }
  drawOverlay(V); syncUI();
  if (lat.pending != null) { lat.push(performance.now() - lat.pending); lat.pending = null; if (lat.length > 400) lat.shift(); }
}
function drawOverlay(V) {
  octx.setTransform(1, 0, 0, 1, 0, 0); octx.clearRect(0, 0, ov.width, ov.height); if (!state.work) return;
  octx.setTransform(dpr, 0, 0, dpr, V.ox * dpr, V.oy * dpr);
  const kx = V.W / state.work.width;
  if (state.maskTint) { const m = state.comp.maskC; octx.globalAlpha = 0.42; const t = tint(m); octx.drawImage(t, 0, 0, V.W, V.H); octx.globalAlpha = 1; }
  if (state.qa) { octx.lineWidth = 2; octx.font = "700 12px system-ui"; for (const b of state.boxes) { octx.strokeStyle = "rgba(255,255,255,.55)"; octx.setLineDash([4, 3]); octx.strokeRect(b.x * kx, b.y * kx, b.w * kx, b.h * kx); }
    octx.setLineDash([]); for (const it of state.qaItems) { if (it.verdict === "ok") continue; const b = it.box; octx.strokeStyle = "#fbbf24"; octx.lineWidth = 3; octx.strokeRect(b.x * kx, b.y * kx, b.w * kx, b.h * kx); octx.fillStyle = "#fbbf24"; octx.fillText("CHECK MASK: " + it.verdict, b.x * kx, Math.max(12, b.y * kx - 4)); } }
  if (state.tool === "brush" && state.brushAt) { const r = state.brushSize * kx; octx.beginPath(); octx.arc(state.brushAt[0], state.brushAt[1], r, 0, 7); octx.strokeStyle = state.brushMode === "protect" ? "#7CFF72" : "#fb7185"; octx.lineWidth = 2; octx.stroke(); }
  const hv = hitLayout();
  if (state.tool === "plane") { C.drawPlaneGrid(octx, state.doc, V); C.drawHandles(octx, C.planeHandles(state.doc, V), V, true); }
  const sel = selected(); if (sel && state.tool === "select") C.drawHandles(octx, C.handlesOf(sel, hv, new Map(state.doc.items.map((i) => [i.id, i]))), V);
  if (state.gesture) { octx.strokeStyle = "rgba(255,255,255,.85)"; octx.setLineDash([6, 5]); octx.lineWidth = 2; octx.beginPath(); state.gesture.samples.forEach((p, i) => (i ? octx.lineTo(p[0], p[1]) : octx.moveTo(p[0], p[1]))); octx.stroke(); octx.setLineDash([]); }
  if (state.polyDraft) { const d = state.polyDraft, fr = C.frameOf({ space: d.space }, V), px = d.pts.map((p) => fr.toPx(fr.toG(p))); octx.strokeStyle = state.color; octx.lineWidth = 2.5; octx.beginPath(); px.forEach((p, i) => (i ? octx.lineTo(p[0], p[1]) : octx.moveTo(p[0], p[1]))); octx.stroke(); px.forEach((p, i) => { octx.beginPath(); octx.arc(p[0], p[1], i ? 6 : 11, 0, 7); octx.fillStyle = i ? "#fff" : "#7CFF72"; octx.fill(); }); }
}
let tintC = null, tintVer = -1;
function tint(m) { if (!tintC || tintC.width !== m.width) { tintC = document.createElement("canvas"); tintC.width = m.width; tintC.height = m.height; tintVer = -1; } if (tintVer !== state.comp.maskVer) { const x = tintC.getContext("2d"); x.globalCompositeOperation = "source-over"; x.clearRect(0, 0, m.width, m.height); x.fillStyle = "#ff2bd6"; x.fillRect(0, 0, m.width, m.height); x.globalCompositeOperation = "destination-in"; x.drawImage(m, 0, 0); tintVer = state.comp.maskVer; } return tintC; }

// ---------- doc helpers ----------
const selected = () => state.doc.items.find((i) => i.id === state.sel) || null;
function commit() { state.undo.push(C.snapshot(state.doc)); if (state.undo.length > 100) state.undo.shift(); state.redo = []; }
function add(item) { item.id = "i" + state.doc.nextId++; item.space = item.space || state.space; item.color = item.color || state.color; item.width = item.width ?? state.width; if (item.opacity === undefined && state.opacity != null && item.type !== "spot") item.opacity = state.opacity; state.doc.items.push(item); state.sel = item.id; return item; }
function doUndo() { if (!state.undo.length) return; state.redo.push(C.snapshot(state.doc)); C.restore(state.doc, state.undo.pop()); if (!selected()) state.sel = null; schedule(true); }
function doRedo() { if (!state.redo.length) return; state.undo.push(C.snapshot(state.doc)); C.restore(state.doc, state.redo.pop()); if (!selected()) state.sel = null; schedule(true); }
function del() { const s = selected(); if (!s) return; commit(); state.doc.items = state.doc.items.filter((i) => i.id !== s.id); if (s.type === "ring") state.doc.items.forEach((i) => { if (i.type === "link") i.ids = i.ids.filter((x) => x !== s.id); }); state.doc.items = state.doc.items.filter((i) => !(i.type === "link" && i.ids.length < 2)); state.sel = null; schedule(true); }

// ---------- pointer ----------
const local = (e) => { const r = cv.getBoundingClientRect(), V = state.view; return [e.clientX - r.left - V.ox, e.clientY - r.top - V.oy]; };
const toWork = (p) => [p[0] * state.work.width / state.view.W, p[1] * state.work.height / state.view.H];
const HIT = 26;
function handleAt(p) {
  const V = state.view; let hs, it = null;
  if (state.tool === "plane") hs = C.planeHandles(state.doc, V); else { it = state.tool === "select" ? selected() : null; hs = it ? C.handlesOf(it, hitLayout(), new Map(state.doc.items.map((i) => [i.id, i]))) : []; }
  let best = null, bd = HIT; for (const h of hs) { const d = Math.hypot(h.x - p[0], h.y - p[1]); if (d < bd) { bd = d; best = h; } } return best && { h: best, item: it };
}
cv.addEventListener("pointerdown", (e) => {
  if (!state.work) return; cv.setPointerCapture(e.pointerId); const p = local(e); lat.pending = e.timeStamp;
  if (state.tool === "brush") { state.comp.snapshot(); state.drag = { type: "brush", last: toWork(p) }; if (!state.correction.running) { state.correction.running = true; state.correction.t0 = performance.now(); state.correction.strokes = 0; } state.correction.strokes++; brushTo(state.drag.last, state.drag.last); return; }
  const hh = handleAt(p); if (hh) { state.drag = { type: "handle", h: hh.h, item: hh.item, moved: false, before: C.snapshot(state.doc) }; return; }
  const t = state.tool;
  if (t === "select") { const hit = C.hitItem(state.doc, hitLayout(), p[0], p[1], 18); state.sel = hit ? hit.id : null; if (hit) { const fr = C.frameOf(hit, state.view); state.drag = { type: "move", item: hit, start: fr.pxToG(p[0], p[1]), orig: JSON.parse(JSON.stringify(hit)), moved: false, before: C.snapshot(state.doc) }; } schedule(); return; }
  if (t === "arrow") { state.gesture = { samples: [p] }; state.sel = null; schedule(); return; }
  if (t === "zone" && state.zoneShape !== "poly") { state.drag = { type: "zonebox", a: p, b: p }; state.sel = null; return; }
  state.drag = { type: "tap", p, moved: false };
});
function brushTo(a, b) { state.comp.stroke(a, b, state.brushSize, state.brushMode); schedule(); }
cv.addEventListener("pointermove", (e) => {
  if (!state.work) return; const p = local(e), d = state.drag, V = state.view; lat.pending = e.timeStamp;
  if (state.tool === "brush") { state.brushAt = p; if (d && d.type === "brush") { const w = toWork(p); brushTo(d.last, w); d.last = w; } else schedule(); return; }
  if (state.gesture) { state.gesture.samples.push(p); schedule(); return; }
  if (!d) return;
  if (d.type === "handle") { d.moved = true;
    if (d.h.k === "plane") { state.doc.plane[d.h.i] = [Math.max(-0.2, Math.min(1.2, p[0] / V.W)), Math.max(-0.2, Math.min(1.2, p[1] / V.H))]; }
    else { const it = d.item, fr = C.frameOf(it, V), g = fr.pxToG(p[0], p[1]); if (!g) return;
      if (d.h.k === "pt") it.pts[d.h.i] = fr.fromG(g); else if (d.h.k === "mid") { const g0 = fr.toG(it.pts[0]), g2 = fr.toG(it.pts[2]); it.pts[1] = fr.fromG(C.controlFromMid(g0, g, g2)); }
      else if (d.h.k === "radius") { const c = fr.toG(it.p); const rr = it.space === "plane" ? Math.hypot(g[0] - c[0], g[1] - c[1]) : Math.abs(g[0] - c[0]); it.r = Math.max(2, rr / fr.u); } }
    schedule(); return; }
  if (d.type === "move") { const it = d.item, fr = C.frameOf(it, V), g = fr.pxToG(p[0], p[1]); if (!g) return; d.moved = true; const dx = g[0] - d.start[0], dy = g[1] - d.start[1], o = d.orig, mv = (pt) => fr.fromG([fr.toG(pt)[0] + dx, fr.toG(pt)[1] + dy]); if (it.type === "ring" || it.type === "spot") it.p = mv(o.p); else if (it.pts) it.pts = o.pts.map(mv); schedule(); return; }
  if (d.type === "zonebox") { d.b = p; schedule(); setTimeout(() => { octx.save(); octx.setTransform(dpr, 0, 0, dpr, V.ox * dpr, V.oy * dpr); octx.strokeStyle = "#fff"; octx.setLineDash([6, 5]); octx.lineWidth = 2; if (state.zoneShape === "ellipse") { octx.beginPath(); octx.ellipse((d.a[0] + d.b[0]) / 2, (d.a[1] + d.b[1]) / 2, Math.abs(d.b[0] - d.a[0]) / 2, Math.abs(d.b[1] - d.a[1]) / 2, 0, 0, 7); octx.stroke(); } else octx.strokeRect(d.a[0], d.a[1], d.b[0] - d.a[0], d.b[1] - d.a[1]); octx.restore(); }, 0); return; }
  if (d.type === "tap" && Math.hypot(p[0] - d.p[0], p[1] - d.p[1]) > 8) d.moved = true;
});
cv.addEventListener("pointerup", (e) => {
  if (!state.work) return; const p = local(e), d = state.drag, V = state.view; state.drag = null;
  if (state.gesture) { state.gesture.samples.push(p); finishArrow(); return; }
  if (!d) return; if (d.type === "brush") { schedule(true); return; }
  if (d.type === "handle" || d.type === "move") { if (d.moved) { state.undo.push(d.before); state.redo = []; } schedule(true); return; }
  if (d.type === "zonebox") { if (Math.hypot(p[0] - d.a[0], p[1] - d.a[1]) < V.W * 0.02) { schedule(); return; } const fr = C.frameOf({ space: state.space }, V), ga = fr.pxToG(d.a[0], d.a[1]), gb = fr.pxToG(p[0], p[1]); if (!ga || !gb) { schedule(); return; } commit();
    if (state.zoneShape === "ellipse") add({ type: "zone", shape: "ellipse", pts: [fr.fromG(ga), fr.fromG(gb)] }); else add({ type: "zone", shape: "poly", pts: [[ga[0], ga[1]], [gb[0], ga[1]], [gb[0], gb[1]], [ga[0], gb[1]]].map(fr.fromG) }); state.tool = "select"; schedule(true); return; }
  if (d.type === "tap" && !d.moved) tap(p);
});
cv.addEventListener("pointerleave", () => { state.brushAt = null; if (state.tool === "brush") schedule(); });
cv.addEventListener("pointercancel", () => { state.drag = null; state.gesture = null; schedule(); });
function finishArrow() {
  const g = state.gesture; state.gesture = null; if (!g) return; const V = state.view, s = g.samples, a = s[0], b = s[s.length - 1];
  if (Math.hypot(b[0] - a[0], b[1] - a[1]) < V.W * 0.03) { schedule(); return; }
  const fr = C.frameOf({ space: state.space }, V), gs = s.map((q) => fr.pxToG(q[0], q[1])); if (gs.some((q) => !q)) { schedule(); return; }
  commit(); const c = C.curveFromGesture(gs); add({ type: "arrow", style: state.arrowStyle, pts: [fr.fromG(gs[0]), fr.fromG(c), fr.fromG(gs[gs.length - 1])] }); state.tool = "select"; schedule(true);
}
function finishPoly() { const d = state.polyDraft; state.polyDraft = null; if (!d || d.pts.length < 3) { schedule(); return; } commit(); add({ type: "zone", shape: "poly", space: d.space, pts: d.pts }); state.tool = "select"; schedule(true); }
function tap(p) {
  const V = state.view, t = state.tool, fr = C.frameOf({ space: state.space }, V);
  if (t === "ring") { const g = fr.pxToG(p[0], p[1]); if (!g) return; commit(); add({ type: "ring", style: state.ringStyle, p: fr.fromG(g), r: 5 }); schedule(true); return; }
  if (t === "spot") { const g = fr.pxToG(p[0], p[1]); if (!g) return; commit(); add({ type: "spot", mode: state.spotMode, p: fr.fromG(g), r: 5, intensity: 1, beamH: state.spotMode === "premium" ? 0.52 : 0.6, beamW: 1, color: state.color === "#22d3ee" ? "#ffffff" : state.color }); schedule(true); return; }
  if (t === "zone" && state.zoneShape === "poly") { const g = fr.pxToG(p[0], p[1]); if (!g) return; if (!state.polyDraft) state.polyDraft = { space: state.space, pts: [] }; const d = state.polyDraft, f2 = C.frameOf({ space: d.space }, V);
    if (d.pts.length >= 3) { const f = f2.toPx(f2.toG(d.pts[0])); if (f && Math.hypot(f[0] - p[0], f[1] - p[1]) < 16) { finishPoly(); return; } } d.pts.push(f2.fromG(f2.pxToG(p[0], p[1]))); schedule(); return; }
  if (t === "link") { const hit = C.hitItem(state.doc, hitLayout(), p[0], p[1], 20), ring = hit && hit.type === "ring" ? hit : null; if (!ring) return; let link = state.doc.items.find((i) => i.id === state.linkId);
    if (!link) { commit(); link = add({ type: "link", ids: [ring.id], closed: false }); state.linkId = link.id; } else if (link.ids[link.ids.length - 1] !== ring.id) { commit(); link.ids.push(ring.id); } state.sel = link.id; schedule(true); }
}

// ---------- image import ----------
function setWork(src, w, h) {
  const k = Math.min(1, state.maxEdge / Math.max(w, h)), c = document.createElement("canvas"); c.width = Math.round(w * k); c.height = Math.round(h * k); const x = c.getContext("2d"); x.imageSmoothingQuality = "high"; x.drawImage(src, 0, 0, c.width, c.height);
  state.work = c; state.comp.setImage(c); state.boxes = []; state.qaItems = []; state.doc = C.newDoc(); state.undo = []; state.redo = []; state.sel = null; state.correction = { running: false, t0: 0, strokes: 0, total: [] };
  P.rec(`import ${w}x${h} -> work ${c.width}x${c.height}`, null); layoutBench(); schedule(true);
}
async function loadFile(f) {
  if (f.type.startsWith("video/")) { const v = $("#vid"); v.src = URL.createObjectURL(f); $("#vmodal").classList.add("on"); return; }
  const bmp = await createImageBitmap(f); setWork(bmp, bmp.width, bmp.height); bmp.close?.();
}
$("#usef").addEventListener("click", () => { const v = $("#vid"); setWork(v, v.videoWidth, v.videoHeight); $("#vmodal").classList.remove("on"); v.pause(); });
$("#vclose").addEventListener("click", () => { $("#vmodal").classList.remove("on"); $("#vid").pause(); });
$("#open").addEventListener("change", (e) => { const f = e.target.files[0]; if (f) loadFile(f); e.target.value = ""; });

// ---------- detection + mask ----------
async function runDetectMask(label = "") {
  if (!state.work) { toast("Import an image first"); return null; }
  if (!P.isLoaded()) await loadModel();
  const t0 = performance.now(); const boxes = P.detect(state.work); const g = P.runGate(state.work, boxes);
  state.boxes = boxes; state.qaItems = g.items; state.comp.setMaskArray(g.mask); const total = performance.now() - t0; P.rec("DETECT+MASK total" + label, total, { players: g.items.length });
  state.correction = { running: false, t0: 0, strokes: 0, total: state.correction.total }; schedule(true); return { boxes, g, total };
}
async function loadModel(key = state.modelKey) { state.modelKey = key; toast("Loading model…"); const r = await P.loadDetector(key); toast(`Model ready (${r.hit ? "warm cache" : "cold download"}) ${Math.round(r.total)} ms`); renderBench(); return r; }

// ---------- export (always clean) ----------
function exportPNG() { const r = state.comp.compose(state.doc, { family: state.family, scale: 1, useMask: state.maskOn }); const t = document.createElement("canvas"); t.width = r.W; t.height = r.H; t.getContext("2d").drawImage(r.canvas, 0, 0); return t; }
function hash(c) { const d = c.getContext("2d").getImageData(0, 0, c.width, c.height).data; let h = 2166136261 >>> 0; for (let i = 0; i < d.length; i += 7) h = Math.imul(h ^ d[i], 16777619) >>> 0; return h.toString(16); }
function exportCleanCheck() { const q = [state.qa, state.maskTint]; state.qa = true; state.maskTint = true; const a = hash(exportPNG()); state.qa = false; state.maskTint = false; const b = hash(exportPNG()); [state.qa, state.maskTint] = q; return { withQA: a, clean: b, identical: a === b }; }
function openExport() { const t0 = performance.now(); const c = exportPNG(); c.toBlob((bl) => { const url = URL.createObjectURL(bl); $("#out").src = url; $("#dl").href = url; $("#modal").classList.add("on"); P.rec("export PNG", performance.now() - t0, { bytes: bl.size, W: c.width }); }, "image/png"); }
$("#modal").addEventListener("click", (e) => { if (e.target.id === "modal" || e.target.id === "close") $("#modal").classList.remove("on"); });

// ---------- toolbar ----------
function toast(t) { const el = $("#toast"); el.textContent = t; el.classList.add("on"); clearTimeout(toast._t); toast._t = setTimeout(() => el.classList.remove("on"), 2400); }
const I = {
  select: '<path d="M7 4l12 9-5.2 1.1L17 20l-2.6 1.2-3.1-6.2L7 18z" fill="currentColor"/>', arrow: '<path d="M4 18C9 8 14 7 19 5M19 5l-7 .5M19 5l-3 6" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/>',
  zone: '<path d="M3 18l4-11h14l-4 11z" fill="currentColor" fill-opacity=".25" stroke="currentColor" stroke-width="2.2" stroke-linejoin="round"/>', ring: '<ellipse cx="12" cy="14" rx="9" ry="4.6" fill="none" stroke="currentColor" stroke-width="2.4"/><ellipse cx="12" cy="14" rx="5" ry="2.4" fill="none" stroke="currentColor" stroke-width="1.8"/>',
  link: '<circle cx="5" cy="18" r="2.6" fill="currentColor"/><circle cx="19" cy="18" r="2.6" fill="currentColor"/><circle cx="12" cy="5" r="2.6" fill="currentColor"/><path d="M5 18L12 5l7 13z" fill="none" stroke="currentColor" stroke-width="1.8"/>',
  spot: '<path d="M8 3h8l3 12H5z" fill="currentColor" fill-opacity=".3"/><ellipse cx="12" cy="18" rx="8" ry="3" fill="none" stroke="currentColor" stroke-width="2"/>',
  brush: '<path d="M4 20c3 0 4-2 4-4l9-9 3 3-9 9c-2 0-4 1-7 1z" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linejoin="round"/>',
  ground: '<path d="M2 20L8 6h8l6 14z" fill="none" stroke="currentColor" stroke-width="2"/><path d="M5 13h14M3.5 17h17M12 6v14" stroke="currentColor" stroke-width="1.2"/>',
  undo: '<path d="M8 7H3m0 0l4-4M3 7l4 4M5 7h9a5 5 0 010 10H9" fill="none" stroke="currentColor" stroke-width="2.3" stroke-linecap="round" stroke-linejoin="round"/>', redo: '<path d="M16 7h5m0 0l-4-4m4 4l-4 4M19 7h-9a5 5 0 000 10h5" fill="none" stroke="currentColor" stroke-width="2.3" stroke-linecap="round" stroke-linejoin="round"/>',
  trash: '<path d="M5 7h14M9 7V4h6v3M7 7l1 13h8l1-13" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/>',
};
const svg = (k) => `<svg viewBox="0 0 24 24" width="26" height="26">${I[k]}</svg>`;
const FLY = { arrow: [["tapered", "Tapered"], ["solid", "Solid"], ["dashed", "Dashed"]], zone: [["rect", "Rectangle"], ["ellipse", "Ellipse"], ["poly", "Polygon"]], ring: [["double", "Double ring"], ["single", "Single ring"]], spot: [["premium", "Premium broadcast"], ["volumetric", "Volumetric beam"], ["ground", "Ground spotlight"]], brush: [["protect", "Protect (keep player)"], ["erase", "Erase (remove from mask)"]] };
const rail = $("#rail"), btn = (id, icon, label, cls = "") => `<button class="rb ${cls}" data-id="${id}" aria-label="${label}" title="${label}">${svg(icon)}</button>`;
rail.innerHTML = [btn("select", "select", "Select"), btn("arrow", "arrow", "Arrow", "fly"), btn("zone", "zone", "Zone", "fly"), btn("ring", "ring", "Player ring", "fly"), btn("link", "link", "Connect players"), btn("spot", "spot", "Spotlight", "fly"), btn("brush", "brush", "Mask brush", "fly"), btn("ground", "ground", "Ground mode"), '<button class="rb swatch" data-id="style" aria-label="Style"><span id="dot"></span></button>'].join("");
$("#top").innerHTML = `<button class="tb p" id="done" style="display:none">Finish zone</button><button class="tb" data-id="import">Open</button><button class="tb" data-id="undo">${svg("undo")}</button><button class="tb" data-id="redo">${svg("redo")}</button><button class="tb" data-id="del">${svg("trash")}</button>
<button class="tb" data-id="plane" id="align">Align grid</button><button class="tb p" data-id="detect">Detect + mask</button><button class="tb" data-id="fam">Broadcast</button><button class="tb" data-id="maskon">Mask: on</button><button class="tb" data-id="tint">Show mask</button><button class="tb" data-id="qa">QA boxes</button><button class="tb" data-id="mundo">Undo brush</button><button class="tb" data-id="bench">Benchmark</button><button class="tb p" data-id="export">Export PNG</button>`;
const fly = $("#fly");
const cur = (k) => ({ arrow: state.arrowStyle, zone: state.zoneShape, ring: state.ringStyle, spot: state.spotMode, brush: state.brushMode }[k]);
function openFly(kind, anchor) { if (fly.dataset.kind === kind && fly.classList.contains("on")) { fly.classList.remove("on"); return; } fly.dataset.kind = kind; fly.innerHTML = FLY[kind].map(([v, l]) => `<button class="fb ${cur(kind) === v ? "act" : ""}" data-v="${v}">${l}</button>`).join(""); fly.style.top = anchor.getBoundingClientRect().top - $("#stage").getBoundingClientRect().top + "px"; fly.classList.add("on"); }
fly.addEventListener("click", (e) => { const b = e.target.closest(".fb"); if (!b) return; const k = fly.dataset.kind, v = b.dataset.v; if (k === "arrow") state.arrowStyle = v; else if (k === "zone") state.zoneShape = v; else if (k === "ring") state.ringStyle = v; else if (k === "spot") state.spotMode = v; else state.brushMode = v; state.tool = k; fly.classList.remove("on"); state.polyDraft = null; schedule(); });
$("#done").addEventListener("click", finishPoly);
const onBar = (e) => {
  const b = e.target.closest(".rb, .tb[data-id]"); if (!b) return; const id = b.dataset.id; $("#pop").classList.remove("on");
  if (b.classList.contains("fly")) { if (state.tool !== id) { state.tool = id; fly.classList.remove("on"); } openFly(id, b); state.polyDraft = null; state.linkId = null; schedule(); return; }
  fly.classList.remove("on");
  switch (id) {
    case "import": $("#open").click(); return; case "undo": return doUndo(); case "redo": return doRedo(); case "del": return del();
    case "ground": state.space = state.space === "plane" ? "screen" : "plane"; toast(state.space === "plane" ? "Ground mode on: graphics follow the pitch grid" : "Screen mode"); return schedule();
    case "style": $("#pop").classList.toggle("on"); syncPop(); return;
    case "fam": state.family = state.family === "broadcast" ? "flat" : "broadcast"; P.rec("switch style -> " + state.family, null); return schedule(true);
    case "maskon": state.maskOn = !state.maskOn; return schedule(true);
    case "tint": state.maskTint = !state.maskTint; return schedule();
    case "qa": state.qa = !state.qa; return schedule();
    case "mundo": if (state.comp.undoMask()) schedule(true); return;
    case "detect": runDetectMask().catch((er) => toast("Detect failed: " + er.message)); return;
    case "bench": $("#bench").classList.toggle("on"); renderBench(); return;
    case "export": return openExport();
  }
  state.tool = state.tool === id && id === "plane" ? "select" : id; state.polyDraft = null; state.linkId = null; schedule();
};
rail.addEventListener("click", onBar); $("#top").addEventListener("click", onBar);
const SW = ["#22d3ee", "#7CFF72", "#fbbf24", "#fb7185", "#a78bfa", "#ffffff", "#f97316", "#111827"];
$("#pop").innerHTML = `<div class="sws">${SW.map((c) => `<button class="sw" data-c="${c}" style="background:${c}" aria-label="Colour ${c}"></button>`).join("")}<label class="sw custom"><input type="color" id="custom" value="#22d3ee"></label></div>
<label class="row">Thickness <input id="thick" type="range" min="0.5" max="2.5" step="0.1" value="1"></label><label class="row">Opacity <input id="opa" type="range" min="0.1" max="1" step="0.05" value="0.5"></label>
<label class="row">Spot intensity <input id="sint" type="range" min="0.3" max="1.6" step="0.05" value="1"></label><label class="row">Beam height <input id="sbh" type="range" min="0.2" max="0.9" step="0.02" value="0.52"></label><label class="row">Beam width <input id="sbw" type="range" min="0.5" max="2" step="0.05" value="1"></label>
<label class="row">Brush size <input id="bsz" type="range" min="6" max="60" step="1" value="22"></label><label class="row">Label <input id="label" type="text" maxlength="24" placeholder="optional"></label>`;
function syncPop() { const s = selected(); if (s?.type === "spot") { $("#sint").value = s.intensity ?? 1; $("#sbh").value = s.beamH ?? 0.52; $("#sbw").value = s.beamW ?? 1; } }
const setSel = (k, v) => { const s = selected(); if (s) { if (!setSel.c) { commit(); setSel.c = 1; clearTimeout(setSel.t); setSel.t = setTimeout(() => (setSel.c = 0), 400); } s[k] = v; } };
$("#pop").addEventListener("click", (e) => { const b = e.target.closest(".sw[data-c]"); if (b) { state.color = b.dataset.c; const s = selected(); if (s) { commit(); s.color = b.dataset.c; } schedule(true); } });
$("#custom").addEventListener("input", (e) => { state.color = e.target.value; setSel("color", e.target.value); schedule(); });
$("#thick").addEventListener("input", (e) => { state.width = +e.target.value; setSel("width", +e.target.value); schedule(); });
$("#opa").addEventListener("input", (e) => { state.opacity = +e.target.value; setSel("opacity", +e.target.value); schedule(); });
$("#sint").addEventListener("input", (e) => { setSel("intensity", +e.target.value); schedule(); }); $("#sbh").addEventListener("input", (e) => { setSel("beamH", +e.target.value); schedule(); }); $("#sbw").addEventListener("input", (e) => { setSel("beamW", +e.target.value); schedule(); });
$("#bsz").addEventListener("input", (e) => { state.brushSize = +e.target.value; schedule(); });
$("#label").addEventListener("change", (e) => { const s = selected(); if (s) { commit(); s.label = e.target.value || undefined; schedule(true); } });
function syncUI() {
  rail.querySelectorAll(".rb").forEach((b) => { const id = b.dataset.id; b.classList.toggle("act", id === state.tool || (id === "ground" && state.space === "plane")); });
  $("#done").style.display = state.polyDraft && state.polyDraft.pts.length >= 3 ? "" : "none"; $("#align").style.display = state.space === "plane" ? "" : "none"; $("#align").classList.toggle("act", state.tool === "plane");
  const T = (id) => $(`#top [data-id="${id}"]`); T("undo").disabled = !state.undo.length; T("redo").disabled = !state.redo.length; T("del").disabled = !selected();
  T("fam").textContent = state.family === "broadcast" ? "Style: Broadcast" : "Style: Pro Flat"; T("maskon").textContent = "Mask: " + (state.maskOn ? "on" : "off"); T("tint").classList.toggle("act", state.maskTint); T("qa").classList.toggle("act", state.qa);
  T("mundo").disabled = !state.comp.snaps.length; T("detect").disabled = !state.work; $("#dot").style.background = state.color;
  $("#hint").textContent = ({ arrow: "Drag to draw an arrow.", ring: "Tap under a player's feet.", link: "Tap player rings in order.", spot: "Tap under a player to place a spotlight.", brush: "Paint over a player to keep them in front (Protect) or remove wrongly kept pixels (Erase).", plane: "Drag the four green corners onto the pitch.", zone: state.zoneShape === "poly" ? "Tap corners, then Finish zone." : "Drag to size the zone." })[state.tool] || "Tap a graphic to edit it.";
}
window.addEventListener("resize", layout);
window.addEventListener("keydown", (e) => { if ((e.ctrlKey || e.metaKey) && e.key === "z") { e.shiftKey ? doRedo() : doUndo(); e.preventDefault(); } if ((e.key === "Delete" || e.key === "Backspace") && document.activeElement.tagName !== "INPUT") del(); });

// ---------- benchmark panel ----------
const stats = (a) => { if (!a.length) return "–"; const s = [...a].sort((x, y) => x - y), q = (p) => s[Math.min(s.length - 1, Math.floor(p * s.length))]; return `median ${q(0.5).toFixed(1)} · p95 ${q(0.95).toFixed(1)} · max ${s[s.length - 1].toFixed(1)} ms (n=${a.length})`; };
const lastOf = (re) => { for (let i = P.LOG.length - 1; i >= 0; i--) if (re.test(P.LOG[i].name)) return P.LOG[i]; return null; };
const fmt = (e) => (e ? `${e.ms} ms` : "–");
const stressRes = { rows: [] };
function layoutBench() {}
async function renderBench() {
  const el = $("#bench"); if (!el.classList.contains("on")) return; const cr = await P.cacheReport().catch(() => ({ caches: {}, storage: null })), di = P.deviceInfo();
  const cold = P.LOG.filter((e) => /^TOTAL load .*\(cold\)/.test(e.name)).slice(-1)[0], warm = P.LOG.filter((e) => /^TOTAL load .*\(warm\)/.test(e.name)).slice(-1)[0], det = P.LOG.filter((e) => e.name === "detect").map((e) => e.ms), mk = P.LOG.filter((e) => e.name.startsWith("mask (")).map((e) => e.ms);
  const heap = P.heapMB(), cc = state.correction.total;
  el.innerHTML = `<h2 style="margin:0 0 4px">Telestration benchmark</h2><div style="color:#8FA099">Internal benchmark only. Everything runs on this device; images are never uploaded.</div>
<h3>Model</h3><select id="msel">${Object.entries(P.MODELS).map(([k, m]) => `<option value="${k}" ${k === state.modelKey ? "selected" : ""}>${m.label}</option>`).join("")}</select><br>
<button class="b p" id="bload">Load model</button><button class="b" id="bclr">Clear model cache</button><button class="b" id="boff">Enable offline</button> <span class="pill ${navigator.serviceWorker?.controller ? "" : "off"}">${navigator.serviceWorker?.controller ? "offline shell active" : "offline shell not active"}</span>
<h3>Load / inference</h3><table><tr><td>Cold load (download + init)</td><td>${fmt(cold)}</td></tr><tr><td>Warm load (cache + init)</td><td>${fmt(warm)}</td></tr><tr><td>Detect</td><td>${stats(det)}</td></tr><tr><td>Mask</td><td>${stats(mk)}</td></tr>
<tr><td>Compose interactive (0.5×)</td><td>${stats(perf.interactive)}</td></tr><tr><td>Compose full</td><td>${stats(perf.full)}</td></tr><tr><td>Touch latency (event → frame)</td><td>${stats(lat.slice())}</td></tr></table>
<h3>Mask correction</h3><table><tr><td>Current session</td><td>${state.correction.running ? "timing… " + state.correction.strokes + " strokes" : "idle"}</td></tr><tr><td>Completed corrections</td><td>${cc.length ? cc.map((x) => (x.ms / 1000).toFixed(1) + " s/" + x.strokes + " strokes").join(", ") : "–"}</td></tr></table>
<button class="b" id="cdone">Mask now correct – stop timer</button>
<h3>Repeated use</h3><button class="b p" id="bstress">Run stress (10 cycles)</button> <select id="mxe"><option value="1280">work 1280 px</option><option value="1600">work 1600 px</option><option value="1920">work 1920 px</option></select>
<table>${stressRes.rows.map((r) => `<tr><td>${r[0]}</td><td>${r[1]}</td></tr>`).join("") || "<tr><td colspan=2>not run</td></tr>"}</table>
<h3>Memory / storage</h3><table><tr><td>JS heap now</td><td>${heap == null ? "n/a on this browser" : heap + " MB"}</td></tr><tr><td>Heap limit</td><td>${di.heapLimitMB ?? "n/a"} MB</td></tr><tr><td>Model files (cache)</td><td>${JSON.stringify(cr.caches)}</td></tr><tr><td>Origin storage</td><td>${cr.storage ? cr.storage.usageMB + " MB of " + cr.storage.quotaMB + " MB" : "n/a"}</td></tr></table>
<h3>Clean export</h3><button class="b" id="bclean">Verify export is clean</button> <span id="cleanres"></span>
<h3>Device</h3><table>${Object.entries(di).map(([k, v]) => `<tr><td>${k}</td><td style="white-space:normal;word-break:break-all">${v}</td></tr>`).join("")}</table>
<h3>Results</h3><button class="b p" id="bcopy">Copy results JSON</button><button class="b" id="bclose">Close</button>`;
  $("#msel").onchange = (e) => (state.modelKey = e.target.value); $("#mxe").value = state.maxEdge; $("#mxe").onchange = (e) => (state.maxEdge = +e.target.value);
  $("#bload").onclick = async () => { await loadModel($("#msel").value); };
  $("#bclr").onclick = async () => { await caches.delete("tb-models"); toast("Model cache cleared: next load is COLD"); renderBench(); };
  $("#boff").onclick = async () => { try { const r = await navigator.serviceWorker.register("./sw.js"); await navigator.serviceWorker.ready; toast("Offline shell installed. Reload once, then test airplane mode."); } catch (er) { toast("SW failed: " + er.message); } renderBench(); };
  $("#cdone").onclick = () => { const c = state.correction; if (c.running) { c.total.push({ ms: performance.now() - c.t0, strokes: c.strokes }); c.running = false; P.rec("MASK CORRECTION", c.total.at(-1).ms, { strokes: c.strokes }); } renderBench(); };
  $("#bstress").onclick = () => stress(10);
  $("#bclean").onclick = () => { const r = exportCleanCheck(); $("#cleanres").textContent = r.identical ? "PASS: export identical with QA boxes/mask tint on or off" : "FAIL"; P.rec("clean-export check " + (r.identical ? "PASS" : "FAIL"), null); };
  $("#bcopy").onclick = async () => { const o = results(cr); try { await navigator.clipboard.writeText(JSON.stringify(o, null, 1)); toast("Results copied"); } catch { prompt("Copy:", JSON.stringify(o)); } };
  $("#bclose").onclick = () => el.classList.remove("on");
}
function results(cr) { return { when: new Date().toISOString(), device: P.deviceInfo(), cache: cr, workSize: state.work && [state.work.width, state.work.height], model: state.modelKey, touchLatencyMs: stats(lat.slice()), compose: { interactive: stats(perf.interactive), full: stats(perf.full) }, correction: state.correction.total, stress: stressRes.rows, log: P.LOG.slice(-200) }; }
async function stress(n) {
  if (!state.work) { toast("Import an image first"); return; } const heap0 = P.heapMB(), t = [], hs = []; stressRes.rows = []; toast("Stress running…");
  if (!state.doc.items.length) { const V = makeV(), fr = C.frameOf({ space: "plane" }, V); for (const [x, y] of [[0.35, 0.6], [0.55, 0.7], [0.7, 0.55]]) add({ type: "ring", style: "double", p: fr.pxToG(x * V.W, y * V.H), r: 5, space: "plane" }); add({ type: "spot", mode: "premium", p: fr.pxToG(0.5 * V.W, 0.66 * V.H), r: 5, space: "plane", intensity: 1, beamH: 0.52, beamW: 1, color: "#ffffff" }); }
  for (let i = 0; i < n; i++) { const t0 = performance.now(); await runDetectMask(" (stress)"); state.family = i % 2 ? "flat" : "broadcast"; state.comp.compose(state.doc, { family: state.family, scale: 1, useMask: true }); const c = exportPNG(); await new Promise((r) => c.toBlob(r)); t.push(performance.now() - t0); hs.push(P.heapMB()); await new Promise((r) => setTimeout(r, 30)); }
  stressRes.rows = [["cycles (detect+mask+compose+export)", n], ["cycle time", stats(t)], ["first / last cycle", `${t[0].toFixed(0)} / ${t.at(-1).toFixed(0)} ms`], ["heap start → end", `${heap0} → ${hs.at(-1)} MB (max ${Math.max(...hs.filter((x) => x != null))})`]];
  P.rec("STRESS done", null, { cycles: n, first: Math.round(t[0]), last: Math.round(t.at(-1)) }); toast("Stress complete"); renderBench();
}
window.addEventListener("tb-log", () => { clearTimeout(renderBench._t); renderBench._t = setTimeout(renderBench, 400); });
Object.assign(window.__tb, { setWork, runDetectMask, loadModel, exportPNG, exportCleanCheck, add, commit, schedule, stress, lat, perf, hitLayout, makeV });
layout();
