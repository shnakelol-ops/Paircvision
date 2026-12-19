// Detection + masking pipeline (original code; MediaPipe tasks-vision is Apache-2.0). Runs entirely on-device.
import { FilesetResolver, ObjectDetector } from "./vendor/mediapipe/vision_bundle.mjs";
export const LOG = [];
export const rec = (name, ms, extra = {}) => { const e = { t: Math.round(performance.now()), name, ms: ms == null ? null : Math.round(ms * 10) / 10, heapMB: heapMB(), ...extra }; LOG.push(e); window.dispatchEvent(new CustomEvent("tb-log", { detail: e })); return e; };
export const heapMB = () => (performance.memory ? +(performance.memory.usedJSHeapSize / 1e6).toFixed(1) : null);
export const MODELS = {
  "kaggle-int8": { label: "TensorFlow/Kaggle EfficientDet-Lite0 int8 (bundled; Apache-2.0 per publisher)", url: "models/kaggle_efficientdet_lite0_int8.tflite" },
  "mediapipe-fp16": { label: "MediaPipe-hosted EfficientDet-Lite0 float16 (fetched from Google at runtime)", url: "https://storage.googleapis.com/mediapipe-models/object_detector/efficientdet_lite0/float16/1/efficientdet_lite0.tflite" },
};
let vision = null, det = null, curKey = null;
async function cachedFetch(url) {
  const c = await caches.open("tb-models"); let r = await c.match(url); const hit = !!r; const t = performance.now();
  if (!r) { const net = await fetch(url, { mode: "cors" }); if (!net.ok) throw new Error("download failed " + net.status); await c.put(url, net.clone()); r = await c.match(url); }
  const buf = new Uint8Array(await r.arrayBuffer()); return { buf, hit, ms: performance.now() - t, bytes: buf.length };
}
export async function loadDetector(key) {
  const m = MODELS[key]; const t0 = performance.now();
  const f = await cachedFetch(m.url); rec(`model ${f.hit ? "WARM(cache)" : "COLD(download)"} fetch ${key}`, f.ms, { bytes: f.bytes });
  if (det) { det.close(); det = null; }
  const t1 = performance.now();
  if (!vision) { vision = await FilesetResolver.forVisionTasks("./vendor/mediapipe/wasm"); rec("wasm fileset resolve", performance.now() - t1); }
  const t2 = performance.now();
  det = await ObjectDetector.createFromOptions(vision, { baseOptions: { modelAssetBuffer: f.buf, delegate: "CPU" }, scoreThreshold: 0.12, maxResults: 60, categoryAllowlist: ["person"], runningMode: "IMAGE" });
  rec(`detector init ${key}`, performance.now() - t2); rec(`TOTAL load ${key} (${f.hit ? "warm" : "cold"})`, performance.now() - t0);
  curKey = key; return { hit: f.hit, total: performance.now() - t0 };
}
// Tiled detection: the model sees a 320x320 input, so a whole frame squashes distant players to a few pixels (root cause RC5a).
// Overlapping tiles are detected separately and merged with a containment-aware NMS.
const iou = (a, b) => { const x0 = Math.max(a.x, b.x), y0 = Math.max(a.y, b.y), x1 = Math.min(a.x + a.w, b.x + b.w), y1 = Math.min(a.y + a.h, b.y + b.h), i = Math.max(0, x1 - x0) * Math.max(0, y1 - y0); return { iou: i / (a.w * a.h + b.w * b.h - i), cont: i / Math.min(a.w * a.h, b.w * b.h) }; };
export function detectTiled(canvas, { tile = 360, overlap = 0.22, withFull = true } = {}) {
  const t = performance.now(), W = canvas.width, H = canvas.height, step = tile * (1 - overlap), cols = Math.max(1, Math.ceil((W - tile * overlap) / step)), rows = Math.max(1, Math.ceil((H - tile * overlap) / step));
  const tw = Math.min(W, Math.ceil(W / cols * (1 + overlap) + 1)), th = Math.min(H, Math.ceil(H / rows * (1 + overlap) + 1)); const tc = document.createElement("canvas"); tc.width = tw; tc.height = th; const x = tc.getContext("2d"); let all = [];
  if (withFull) all = rawDetect(canvas, 0, 0);
  for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) { const ox = Math.round(cols === 1 ? 0 : c * (W - tw) / (cols - 1)), oy = Math.round(rows === 1 ? 0 : r * (H - th) / (rows - 1)); x.clearRect(0, 0, tw, th); x.drawImage(canvas, ox, oy, tw, th, 0, 0, tw, th); all.push(...rawDetect(tc, ox, oy)); }
  all.sort((a, b) => b.s - a.s); const keep = []; for (const b of all) { if (keep.some((k) => { const m = iou(k, b); return m.iou > 0.4 || m.cont > 0.8; })) continue; keep.push(b); }
  rec(`detect TILED ${cols}x${rows}`, performance.now() - t, { boxes: keep.length, tiles: cols * rows }); return keep;
}
function rawDetect(c, ox, oy) { return det.detect(c).detections.map((d) => ({ x: d.boundingBox.originX + ox, y: d.boundingBox.originY + oy, w: d.boundingBox.width, h: d.boundingBox.height, s: d.categories[0].score })); }
export const isLoaded = () => !!det; export const currentModel = () => curKey;
export function detect(canvas) { const t = performance.now(); const r = det.detect(canvas); const boxes = r.detections.map((d) => ({ x: d.boundingBox.originX, y: d.boundingBox.originY, w: d.boundingBox.width, h: d.boundingBox.height, s: d.categories[0].score })); rec("detect", performance.now() - t, { boxes: boxes.length }); return boxes; }

// ---------- grass key + box-gated mask ----------
const hsv = (r, g, b) => { r /= 255; g /= 255; b /= 255; const mx = Math.max(r, g, b), mn = Math.min(r, g, b), dl = mx - mn; let h = 0; if (dl) { if (mx === r) h = ((g - b) / dl) % 6; else if (mx === g) h = (b - r) / dl + 2; else h = (r - g) / dl + 4; h *= 60; if (h < 0) h += 360; } return [h, mx ? dl / mx : 0, mx]; };
const med = (a) => a.slice().sort((p, q) => p - q)[a.length >> 1];
function pitchModel(d, W, H) { // learn the grass colour from genuinely green-ish, non-black pixels of the lower 70% (letterbox bars / UI chrome no longer poison the model)
  const hs = [], ss = [], vs = [];
  for (let y = (H * 0.3) | 0; y < H; y += 3) for (let x = 0; x < W; x += 3) { const i = (y * W + x) * 4, [h, s, v] = hsv(d[i], d[i + 1], d[i + 2]); if (v > 0.12 && s > 0.2 && h > 60 && h < 170) { hs.push(h); ss.push(s); vs.push(v); } }
  if (hs.length > 200) return { mh: med(hs), ms: med(ss), mv: med(vs), n: hs.length };
  hs.length = ss.length = vs.length = 0; for (let y = (H * 0.8) | 0; y < H; y += 3) for (let x = 0; x < W; x += 3) { const i = (y * W + x) * 4, [h, s, v] = hsv(d[i], d[i + 1], d[i + 2]); hs.push(h); ss.push(s); vs.push(v); }
  return { mh: med(hs), ms: med(ss), mv: med(vs), n: 0, fallback: true };
}
export const TUNE = { sHi: 99, vHi: 1.6, vLo: 0.45, legs: true };   // tighter grass ranges were tested and REJECTED: they produced rectangular 'bleed' masks   // experiment switches (benchmark only)
const isGrass = (d, i, P) => { const [h, s, v] = hsv(d[i], d[i + 1], d[i + 2]); const dh = Math.min(Math.abs(h - P.mh), 360 - Math.abs(h - P.mh)); return dh < 22 && s > P.ms * 0.55 && s < P.ms * TUNE.sHi && v > P.mv * TUNE.vLo && v < P.mv * TUNE.vHi; };
function horizon(d, W, H, P) { const run = []; for (let y = 0; y < H; y += 2) { let g = 0, n = 0; for (let x = 0; x < W; x += 6) { if (isGrass(d, (y * W + x) * 4, P)) g++; n++; } run.push(g / n > 0.5); } for (let i = 0; i < run.length - 6; i++) if (run.slice(i, i + 6).every(Boolean)) return i * 2; return (H * 0.3) | 0; }
function dil(a, w, h, rad) { const t = new Uint8Array(w * h), o = new Uint8Array(w * h);
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) { let v = 0; for (let k = Math.max(0, i - rad); k <= Math.min(w - 1, i + rad) && !v; k++) v = a[j * w + k]; t[j * w + i] = v; }
  for (let i = 0; i < w; i++) for (let j = 0; j < h; j++) { let v = 0; for (let k = Math.max(0, j - rad); k <= Math.min(h - 1, j + rad) && !v; k++) v = t[k * w + i]; o[j * w + i] = v; } return o; }
const ero = (a, w, h, rad) => { const inv = a.map((v) => 1 - v), d = dil(inv, w, h, rad); return d.map((v) => 1 - v); };
/** Cheap horizon + pitch estimate used to seed the ground grid and default marker sizes. */
export function estimatePitch(work) { const { width: W, height: H } = work, d = work.getContext("2d").getImageData(0, 0, W, H).data, P = pitchModel(d, W, H); return { y0: horizon(d, W, H, P), model: P }; }
/** Returns { mask: Uint8Array (0/255, W*H), items:[{box, verdict, fill, core}], y0, ms } */
export function runGate(work, boxes, opts = {}) {
  const t0 = performance.now(), { width: W, height: H } = work, d = work.getContext("2d").getImageData(0, 0, W, H).data, P = pitchModel(d, W, H), y0 = horizon(d, W, H, P);
  const out = new Uint8Array(W * H), items = [];
  const dropped = [], MINH = opts.minH ?? 0.025;   // MINH: fraction of image height below which a box is not segmented
  const why = (b) => (b.s < 0.3 ? "low score" : b.y + b.h - y0 < 0.35 * b.h ? "above horizon" : b.h <= MINH * H ? "too small" : b.h >= 0.6 * H ? "too big" : b.h / b.w <= 0.9 || b.h / b.w >= 6 ? "bad aspect" : null);
  const ok = boxes.filter((b) => { const w = why(b); if (w) dropped.push({ box: b, reason: w }); return !w; });
  for (const b of ok) {
    const pad = Math.round(0.08 * b.h), x0 = Math.max(0, Math.floor(b.x - pad)), x1 = Math.min(W, Math.ceil(b.x + b.w + pad)), yy0 = Math.max(0, Math.floor(b.y - pad)), yy1 = Math.min(H, Math.ceil(b.y + b.h + pad)), w = x1 - x0, h = yy1 - yy0;
    let m = new Uint8Array(w * h); for (let j = 0; j < h; j++) { if (yy0 + j < y0) continue; for (let i = 0; i < w; i++) m[j * w + i] = isGrass(d, ((yy0 + j) * W + x0 + i) * 4, P) ? 0 : 1; }
    const r = Math.max(2, Math.round(0.07 * Math.min(b.w, b.h))); m = ero(dil(m, w, h, r), w, h, r);
    const bg = new Uint8Array(w * h), st = []; const push = (i, j) => { if (i < 0 || j < 0 || i >= w || j >= h) return; const k = j * w + i; if (m[k] || bg[k]) return; bg[k] = 1; st.push(k); };
    for (let i = 0; i < w; i++) { push(i, 0); push(i, h - 1); } for (let j = 0; j < h; j++) { push(0, j); push(w - 1, j); }
    while (st.length) { const k = st.pop(), i = k % w, j = (k / w) | 0; push(i + 1, j); push(i - 1, j); push(i, j + 1); push(i, j - 1); }
    const lab = new Int32Array(w * h), keep = new Set(); let L = 0; const inside = (k) => m[k] || !bg[k];
    for (let s = 0; s < w * h; s++) { if (lab[s] || !inside(s)) continue; L++; const q = [s]; lab[s] = L; let hit = false;
      while (q.length) { const k = q.pop(), i = k % w, j = (k / w) | 0; if (i >= b.x - x0 + b.w / 3 && i <= b.x - x0 + 2 * b.w / 3 && j >= b.y - yy0 + b.h / (TUNE.legs ? 8 : 4) && j <= b.y - yy0 + (TUNE.legs ? 0.98 : 0.75) * b.h) hit = true;
        for (const [di, dj] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const ni = i + di, nj = j + dj; if (ni < 0 || nj < 0 || ni >= w || nj >= h) continue; const nk = nj * w + ni; if (!lab[nk] && inside(nk)) { lab[nk] = L; q.push(nk); } } }
      if (hit) keep.add(L); }
    for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) { const l = lab[j * w + i]; if (l && keep.has(l)) out[(yy0 + j) * W + x0 + i] = 255; }
    // QA metrics for this player
    const bx0 = Math.max(0, Math.round(b.x)), bx1 = Math.min(W, Math.round(b.x + b.w)), by0 = Math.max(0, Math.round(b.y)), by1 = Math.min(H, Math.round(b.y + b.h)); let on = 0, tot = 0, con = 0, ctot = 0;
    for (let y = by0; y < by1; y++) for (let x = bx0; x < bx1; x++) { const v = out[y * W + x] ? 1 : 0; on += v; tot++; if (x > b.x + 0.35 * b.w && x < b.x + 0.65 * b.w && y > b.y + 0.25 * b.h && y < b.y + 0.75 * b.h) { con += v; ctot++; } }
    const fill = tot ? on / tot : 0, core = ctot ? con / ctot : 0; const verdict = fill < 0.05 ? "empty" : fill > 0.8 ? "bleed" : core < 0.2 && b.s >= 0.5 ? "thin" : "ok";
    items.push({ box: b, fill, core, verdict });
  }
  const ms = performance.now() - t0; rec("mask (grass key + gate)", ms, { players: items.length, horizonY: y0 }); return { mask: out, items, dropped, y0, ms };
}
export async function cacheReport() {
  const out = { caches: {}, storage: null };
  for (const n of await caches.keys()) { const c = await caches.open(n); let tot = 0, cnt = 0; for (const rq of await c.keys()) { const r = await c.match(rq); if (r) { tot += (await r.clone().blob()).size; cnt++; } } out.caches[n] = { files: cnt, MB: +(tot / 1e6).toFixed(2) }; }
  if (navigator.storage?.estimate) { const e = await navigator.storage.estimate(); out.storage = { usageMB: +(e.usage / 1e6).toFixed(1), quotaMB: Math.round(e.quota / 1e6) }; }
  return out;
}
export function deviceInfo() { const n = navigator; return { ua: n.userAgent, cores: n.hardwareConcurrency, deviceMemoryGB: n.deviceMemory ?? null, dpr: devicePixelRatio, screen: `${screen.width}x${screen.height}`, net: n.connection?.effectiveType ?? null, heapLimitMB: performance.memory ? Math.round(performance.memory.jsHeapSizeLimit / 1e6) : null, memoryApi: !!performance.memory }; }
