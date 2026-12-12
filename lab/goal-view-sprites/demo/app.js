// Goal View Player Mode — isolated device-evidence spike (A0.3). NOT production. Reuses production camera maths unmodified.
import { Application, Container, Graphics, PerspectiveMesh, Sprite, Text, Texture, Rectangle, Mesh, Geometry, Buffer, BufferUsage, Shader } from 'pixi.js';
import { createGoalViewProjection, DEFAULT_GOAL_VIEW_CAMERA, clampOrbit } from '../../../src/experimental/goal-view/goalViewCamera.ts';
import { orbitGestureDown, orbitGestureMove, orbitGestureUp, IDLE_ORBIT_GESTURE } from '../../../src/experimental/goal-view/goalViewOrbitGesture.ts';
import { buildGoalGeometry } from '../../../src/experimental/goal-view/goalViewGoalGeometry.ts';

const $ = (s) => document.querySelector(s);
const T_NAV0 = 0; // performance.now() is relative to navigation start
const log = { ctxLost: 0, ctxRestored: 0, vis: [], errors: [] };
window.addEventListener('error', (e) => log.errors.push(String(e.message)));
window.addEventListener('unhandledrejection', (e) => log.errors.push('rej ' + String(e.reason)));
document.addEventListener('visibilitychange', () => log.vis.push([document.visibilityState, Math.round(performance.now())]));

// ---------------------------------------------------------------- constants
const U_ACROSS = 96 / 88, U_ALONG = 156 / 145, U_PER_M = (U_ACROSS + U_ALONG) / 2;
const bx = (x) => 50 + x * U_ACROSS, bz = (z) => 80 + z * U_ALONG;
const manifest = await (await fetch('data/manifest.json')).json();
const F = manifest.frame, PPM = manifest.ppm, AX = manifest.ax, AY = manifest.ay, ELEVS = manifest.elevs;
const Q = new URLSearchParams(location.search);

// ---------------------------------------------------------------- state
const DEF_KITS = () => ({
  A: { name: 'Shamrocks', pattern: 'band', primary: '#f4f6f4', secondary: '#15803d', shorts: '#166534', socks: '#166534', gloves: '#f97316', num: '#14532d' },
  AG: { name: 'Shamrocks GK', pattern: 'plain', primary: '#f97316', secondary: '#111827', shorts: '#111827', socks: '#111827', gloves: '#fde047', num: '#111827' },
  B: { name: 'Carraturk', pattern: 'plain', primary: '#1d4ed8', secondary: '#facc15', shorts: '#1e3a8a', socks: '#1d4ed8', gloves: '#a3e635', num: '#facc15' },
  BG: { name: 'Carraturk GK', pattern: 'plain', primary: '#111827', secondary: '#a3e635', shorts: '#111827', socks: '#111827', gloves: '#f97316', num: '#a3e635' },
});
const S = {
  kits: DEF_KITS(), scale: 2.0, labels: 'auto', labelStyle: 'badge', mode: 'player', preset: Q.get('view') || 'diag',
  yaw: 0, elev: null, baseZoom: 1, uz: 1, dprCap: +(Q.get('dpr') || 3), autoRelease: true, releaseMs: 15000, sync: false, ui: true, kitCheck: false, kc: { yaw: 180, el: 25, num: 7 },
};
if (Q.get('scale')) S.scale = +Q.get('scale'); if (Q.get('labels')) S.labels = Q.get('labels'); if (Q.get('mode')) S.mode = Q.get('mode');
const hexRgb = (h) => { const n = parseInt(h.slice(1), 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255]; };
const lum = (h) => { const [r, g, b] = hexRgb(h); return (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255; };
const SKINS = ['#f1c9a5', '#e0ac86', '#c98f67', '#a86f4c', '#7d4f35'].map(hexRgb), HAIRS = ['#2b1d12', '#4a3020', '#6b4a2a', '#1a1a1a', '#9a6b3a', '#8a8a86'].map(hexRgb);

// ---------------------------------------------------------------- roster (30 players, static; positions in the production board frame)
const BALL = { x: 6, z: -14 };
const S_POS = [null, [0, 70.4], [-20, 55], [0, 58], [20, 55], [-30, 36], [0, 38], [30, 36], [-10, 16], [12, 12], [-28, -4], [-2, -8], [26, -2], [-22, -24], [4, -30], [24, -22]];
const roster = [];
for (let n = 1; n <= 15; n++) roster.push({ team: n === 1 ? 'AG' : 'A', n, x: S_POS[n][0], z: S_POS[n][1], gk: n === 1, attack: -1 });
roster.push({ team: 'BG', n: 1, x: 0, z: -70.4, gk: true, attack: +1 });
for (let k = 2; k <= 15; k++) { const o = S_POS[17 - k]; let dx = (k % 2 ? 1.8 : -1.8), dz = k <= 7 ? -2.6 : k >= 10 ? 2.6 : 0; if (k === 8 || k === 9) dx = k === 8 ? 2.4 : -2.4; roster.push({ team: 'B', n: k, x: o[0] + dx, z: o[1] + dz, gk: false, attack: +1 }); }
roster.forEach((p, i) => { p.skin = SKINS[(p.n * 7 + (p.team[0] === 'B' ? 3 : 0)) % SKINS.length]; p.hair = HAIRS[(p.n * 5 + i) % HAIRS.length]; p.a = bx(p.x); p.b = bz(p.z);
  // FACING: no heading exists on production tokens (they stay upright; see report) → default towards the attacking goal, GKs face into play. Never derived from the camera.
  p.fa = 0; p.fb = p.attack; });

// ---------------------------------------------------------------- presets (production camera params + orbit)
const PRESETS = {
  full: { label: 'Full pitch', camera: DEFAULT_GOAL_VIEW_CAMERA, yaw: 0, elev: null, zoom: 1, focus: () => true },
  half: { label: 'Half pitch', camera: { heightUnits: 90, distanceBehindUnits: 70, lookAtUnits: 118, nearCropUnits: 30 }, yaw: 0, elev: null, zoom: 1.9, focus: (p) => p.z >= -16 },
  behind: { label: 'Behind goals', camera: { heightUnits: 22, distanceBehindUnits: 40, lookAtUnits: 30, nearCropUnits: 30 }, yaw: 0, elev: null, zoom: 1, focus: () => true, anchorY: 0.7 },
  diag: { label: 'Elevated diagonal', camera: DEFAULT_GOAL_VIEW_CAMERA, yaw: -34, elev: 26, zoom: 1, focus: (p) => p.z >= -34 },
};

// ---------------------------------------------------------------- Pixi app
const stageEl = $('#stage');
const app = new Application();
const dprNow = () => Math.min(window.devicePixelRatio || 1, S.dprCap);
await app.init({ width: stageEl.clientWidth, height: stageEl.clientHeight, resolution: dprNow(), autoDensity: true, background: 0x0b1712, antialias: true, preference: 'webgl', autoStart: false, sharedTicker: false, powerPreference: 'high-performance' });
app.ticker.stop(); stageEl.appendChild(app.canvas);
const gl = app.renderer.gl;
if (!gl) { $('#spl').textContent = 'WebGL is not available in this browser/view. Open the link in Chrome or Samsung Internet (not an embedded preview).'; throw new Error('no webgl'); }
app.canvas.addEventListener('webglcontextlost', () => { log.ctxLost++; refreshDiag(); });
app.canvas.addEventListener('webglcontextrestored', () => { log.ctxRestored++; setTimeout(() => rebuildTextObjects(), 300); refreshDiag(); });
const dbg = gl.getExtension('WEBGL_debug_renderer_info');
const GLINFO = { renderer: dbg ? gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER), vendor: dbg ? gl.getParameter(dbg.UNMASKED_VENDOR_WEBGL) : gl.getParameter(gl.VENDOR), maxTex: gl.getParameter(gl.MAX_TEXTURE_SIZE), version: gl.getParameter(gl.VERSION) };

// ---------------------------------------------------------------- counters + texture manager (lazy load, LRU-ish release)
const C = { created: 0, disposed: 0, loads: 0, loadMs: [], bytesLoaded: 0 };
const tex = new Map(); // key -> {texture, w, h, mip, last, kind}
const pending = new Map();
let dirty = true, loadingCount = 0;
const estBytes = (t) => t.w * t.h * 4 * (t.mip ? 4 / 3 : 1);
function atlasFile(kind, e, role, pat) { return role === 'beauty' ? `data/${kind}_e${e}_beauty.webp` : `data/${kind}_e${e}_mask_${pat}.png`; }
function getTex(kind, e, role, pat, now) {
  const key = role === 'beauty' ? `${kind}|${e}|beauty` : `${kind}|${e}|mask|${pat}`, t = tex.get(key);
  if (t) { t.last = now; return t; }
  if (!pending.has(key)) {
    loadingCount++; const t0 = performance.now(); const img = new Image(); img.decoding = 'async';
    const pr = new Promise((res, rej) => { img.onload = res; img.onerror = () => rej(new Error('load ' + key)); }).then(async () => {
      try { await img.decode(); } catch (e) {}
      const texture = Texture.from(img), mip = role === 'beauty';
      if (mip) { texture.source.autoGenerateMipmaps = true; texture.source.style.mipmapFilter = 'linear'; texture.source.style.scaleMode = 'linear'; } else { texture.source.style.scaleMode = 'nearest'; texture.source.autoGenerateMipmaps = false; }
      tex.set(key, { texture, w: img.naturalWidth, h: img.naturalHeight, mip, last: performance.now(), kind: 'atlas' }); C.created++; C.loads++; C.loadMs.push(performance.now() - t0);
    }).catch((e) => log.errors.push(String(e))).finally(() => { pending.delete(key); loadingCount--; dirty = true; });
    pending.set(key, pr); img.src = atlasFile(kind, e, role, pat);
  }
  return null;
}
const shaders = new Map(); // key -> {shader, deps:Set<texKey>}
function disposeTexKey(key) {
  const t = tex.get(key); if (!t) return; for (const [sk, s] of shaders) if (s.deps.has(key)) { s.shader.destroy(); shaders.delete(sk); }
  t.texture.destroy(true); tex.delete(key); C.disposed++;
}
function releaseUnused(maxAgeMs) { const now = performance.now(); let n = 0; for (const [k, t] of [...tex]) if (t.kind === 'atlas' && now - t.last > maxAgeMs) { disposeTexKey(k); n++; } if (n) refreshDiag(); return n; }
setInterval(() => { if (S.autoRelease) { lastUsedKeep(); releaseUnused(S.releaseMs); } }, 2000);

// ---------------------------------------------------------------- number atlases (per team, canvas → texture)
const numTex = {};
const FONT = '"Barlow Condensed","Arial Narrow",Impact,Arial,sans-serif';
function makeNumberAtlas(k) {
  const cw = 128, ch = Math.round(cw * 1.256), c = document.createElement('canvas'); c.width = cw * 4; c.height = ch * 4; const g = c.getContext('2d'); g.textAlign = 'center'; g.textBaseline = 'middle';
  const outline = lum(k.num) > 0.55 ? '#0b1428' : '#ffffff';
  for (let n = 1; n <= 16; n++) { const col = (n - 1) % 4, row = Math.floor((n - 1) / 4), cx = col * cw + cw / 2, cy = row * ch + ch / 2, label = String(n); let fs = ch * 0.78; g.font = `900 ${fs}px ${FONT}`; const w = g.measureText(label).width, wm = cw * 0.92; if (w > wm) { fs *= wm / w; g.font = `900 ${fs}px ${FONT}`; }
    g.lineJoin = 'round'; g.lineWidth = Math.max(2, cw * 0.035); g.strokeStyle = outline; g.strokeText(label, cx, cy + fs * 0.03); g.fillStyle = k.num; g.fillText(label, cx, cy + fs * 0.03); }
  return { c, cw, ch };
}
function rebuildNumberAtlas(team) {
  if (numTex[team]) { for (const [sk, s] of [...shaders]) if (sk.startsWith(team + '|')) { s.shader.destroy(); shaders.delete(sk); } numTex[team].texture.destroy(true); C.disposed++; }
  const a = makeNumberAtlas(S.kits[team]), texture = Texture.from(a.c); texture.source.autoGenerateMipmaps = false; texture.source.style.scaleMode = 'linear';
  numTex[team] = { texture, cw: a.cw, ch: a.ch, w: a.c.width, h: a.c.height }; C.created++; tex.set('num|' + team, { texture, w: a.c.width, h: a.c.height, mip: false, last: Infinity, kind: 'num' }); dirty = true;
}

// ---------------------------------------------------------------- GPU tint shader (shared per team/sheet/elevation/pattern); per-vertex skin/hair/number cell
const VERT = `in vec2 aPosition; in vec2 aUV; in vec3 aSkin; in vec3 aHair; in vec4 aCell; out vec2 vUV; out vec3 vSkin; out vec3 vHair; out vec4 vCell;
uniform mat3 uProjectionMatrix; uniform mat3 uWorldTransformMatrix; uniform mat3 uTransformMatrix;
void main(){ mat3 m = uProjectionMatrix * uWorldTransformMatrix * uTransformMatrix; gl_Position = vec4((m * vec3(aPosition, 1.0)).xy, 0.0, 1.0); vUV = aUV; vSkin = aSkin; vHair = aHair; vCell = aCell; }`;
const FRAG = `in vec2 vUV; in vec3 vSkin; in vec3 vHair; in vec4 vCell; out vec4 finalColor; uniform sampler2D uBeauty; uniform sampler2D uMask; uniform sampler2D uAtlas;
uniform vec3 uP; uniform vec3 uS; uniform vec3 uSh; uniform vec3 uSo; uniform vec3 uG;
void main(){ vec4 b = texture(uBeauty, vUV); if (b.a < 0.003) { finalColor = vec4(0.0); return; }
  vec3 base = b.rgb / b.a; vec3 c = base; vec4 m = texture(uMask, vUV); float id = floor(m.r * 255.0 + 0.5); vec3 t = vec3(-1.0);
  if (id == 1.0 || id == 6.0) t = uP; else if (id == 2.0) t = uS; else if (id == 3.0) t = uSh; else if (id == 4.0) t = uSo; else if (id == 5.0) t = uG; else if (id == 7.0) t = vSkin; else if (id == 8.0) t = vHair;
  if (t.x >= 0.0) c = min(base * t / 0.86, vec3(1.0));
  if (id == 6.0) { vec4 a = texture(uAtlas, vCell.xy + vec2(m.g, 1.0 - m.b) * vCell.zw); float shade = min(1.1, dot(base, vec3(0.3, 0.59, 0.11)) / 0.86); c = mix(c, a.rgb / max(a.a, 0.001) * shade, a.a); }
  finalColor = vec4(c * b.a, b.a); }`;
const v3 = (hx) => hexRgb(hx).map((x) => x / 255);
function getShader(team, kind, e, pat) {
  const sk = `${team}|${kind}|${e}|${pat}`, h = shaders.get(sk); if (h) return h.shader;
  const bk = `${kind}|${e}|beauty`, mk = `${kind}|${e}|mask|${pat}`, B = tex.get(bk), M = tex.get(mk), N = numTex[team]; if (!B || !M || !N) return null;
  const k = S.kits[team], u = (hx) => ({ value: v3(hx), type: 'vec3<f32>' });
  const shader = Shader.from({ gl: { vertex: VERT, fragment: FRAG }, resources: { uBeauty: B.texture.source, uMask: M.texture.source, uAtlas: N.texture.source, tint: { uP: u(k.primary), uS: u(k.secondary), uSh: u(k.shorts), uSo: u(k.socks), uG: u(k.gloves) } } });
  shaders.set(sk, { shader, deps: new Set([bk, mk]) }); return shader;
}
function invalidateTeamShaders(team) { for (const [sk, s] of [...shaders]) if (sk.startsWith(team + '|')) { s.shader.destroy(); shaders.delete(sk); } }

// ---------------------------------------------------------------- scene graph
const world = new Container(), pitchLayer = new Container(), goalG = new Graphics(), playersLayer = new Container(), classicLayer = new Container(), classicG = new Graphics(), labelLayer = new Container(), badgeG = new Graphics(), kcLayer = new Container(), splitG = new Graphics();
app.stage.addChild(world); playersLayer.sortableChildren = true; classicLayer.addChild(classicG);
const sky = (() => { const c = document.createElement('canvas'); c.width = 4; c.height = 256; const g = c.getContext('2d'), gr = g.createLinearGradient(0, 0, 0, 256); gr.addColorStop(0, '#0b1712'); gr.addColorStop(1, '#25392e'); g.fillStyle = gr; g.fillRect(0, 0, 4, 256); return new Sprite(Texture.from(c)); })();
world.addChild(sky, pitchLayer, goalG, classicLayer, playersLayer, kcLayer, labelLayer, splitG);
labelLayer.addChild(badgeG);
const A0 = -110, A1 = 210, B0 = -170, B1 = 190, PPU = 4;
function pitchCanvas() {
  const c = document.createElement('canvas'); c.width = (A1 - A0) * PPU; c.height = (B1 - B0) * PPU; const g = c.getContext('2d'), X = (a) => (a - A0) * PPU, Y = (b) => (b - B0) * PPU;
  for (let i = -12; i < 14; i++) { g.fillStyle = (i & 1) ? '#637e46' : '#6e894e'; g.fillRect(0, Y(i * 16), c.width, 16 * PPU + 1); }
  const F2 = 34 * PPU, fade = (x0, y0, x1, y1, r) => { const gr = g.createLinearGradient(x0, y0, x1, y1); gr.addColorStop(0, 'rgba(19,34,29,1)'); gr.addColorStop(1, 'rgba(19,34,29,0)'); g.fillStyle = gr; g.fillRect(...r); };
  fade(0, 0, 0, F2 * 1.6, [0, 0, c.width, F2 * 1.6]); fade(0, 0, F2, 0, [0, 0, F2, c.height]); fade(c.width, 0, c.width - F2, 0, [c.width - F2, 0, F2, c.height]);
  g.strokeStyle = 'rgba(244,247,244,0.9)'; g.lineWidth = 0.65 * PPU; const Ln = (a0, b0, a1, b1) => { g.beginPath(); g.moveTo(X(a0), Y(b0)); g.lineTo(X(a1), Y(b1)); g.stroke(); };
  g.strokeRect(X(2), Y(2), 96 * PPU, 156 * PPU); for (const d of [13, 20, 45, 65]) for (const s of [-1, 1]) { const b = 80 + s * (78 - d * U_ALONG); Ln(2, b, 98, b); } Ln(2, 80, 98, 80);
  for (const s of [-1, 1]) { const bE = 80 + s * 78, dir = -s; const rect = (wM, dM) => { const w = wM * U_ACROSS, d = dM * U_ALONG; g.strokeRect(X(50 - w / 2), Y(dir < 0 ? bE - d : bE), w * PPU, d * PPU); }; rect(14, 4.5); rect(19, 13);
    g.beginPath(); const cb = 80 + s * (78 - 20 * U_ALONG), a0 = s > 0 ? Math.PI : 0; g.save(); g.translate(X(50), Y(cb)); g.scale(U_ACROSS, U_ALONG); g.arc(0, 0, 13 * PPU, a0, a0 + Math.PI); g.restore(); g.stroke(); }
  return c;
}
const pitchSrc = Texture.from(pitchCanvas()); tex.set('pitch', { texture: pitchSrc, w: pitchSrc.source.width, h: pitchSrc.source.height, mip: false, last: Infinity, kind: 'pitch' });
const MARG = [1, 0.8, 0.6, 0.45, 0.3, 0.15], pitchTexByM = MARG.map((m) => { const a0 = -m * (0 - A0), a1 = 100 + m * (A1 - 100), b0 = -m * (0 - B0), b1 = 160 + m * (B1 - 160); const sx = (A1 - A0), sy = (B1 - B0), W = pitchSrc.source.width, H = pitchSrc.source.height;
  return { m, a0, a1, b0, b1, texture: new Texture({ source: pitchSrc.source, frame: new Rectangle((a0 - A0) / sx * W, (b0 - B0) / sy * H, (a1 - a0) / sx * W, (b1 - b0) / sy * H) }) }; });
const pitchMesh = new PerspectiveMesh({ texture: pitchTexByM[0].texture, verticesX: 24, verticesY: 24 }); pitchLayer.addChild(pitchMesh);

// number-label pool
const lblPool = [];
function lblFor(i, kind) { const k = i * 2 + (kind === 'float' ? 0 : 1); if (!lblPool[k]) { const t = new Text({ text: '0', style: kind === 'float' ? { fill: 0xffffff, fontSize: 28, fontWeight: '800', fontFamily: FONT, stroke: { color: 0x0b1428, width: 7, join: 'round' } } : { fill: 0xffffff, fontSize: 28, fontWeight: '800', fontFamily: FONT } }); t.anchor.set(0.5); t.resolution = Math.max(2, dprNow() * 1.5); labelLayer.addChild(t); lblPool[k] = t; } return lblPool[k]; }
let discT = null, discStr = null;
/** Disclosure line drawn from our own canvas (Pixi Text textures were not recoverable after a context loss in testing). */
function setDisc(str) { if (str === discStr && discT) return; discStr = str; if (discT) { discT.texture.destroy(true); discT.destroy(); discT = null; } if (!str) return;
  const c = document.createElement('canvas'), g = c.getContext('2d'), r = 3; g.font = '600 11px Arial'; const w = Math.ceil(g.measureText(str).width) + 4; c.width = w * r; c.height = 16 * r; const g2 = c.getContext('2d'); g2.scale(r, r); g2.font = '600 11px Arial'; g2.fillStyle = 'rgba(226,232,240,0.75)'; g2.textBaseline = 'middle'; g2.fillText(str, 2, 8);
  discT = new Sprite(Texture.from(c)); discT.width = w; discT.height = 16; discT.anchor.set(1, 1); world.addChild(discT); }
/** Pixi Text textures are drawn from pooled canvases and were NOT recoverable after a WebGL context loss (found in testing): rebuild labels on restore. */
function rebuildTextObjects() { lblPool.forEach((t) => t && t.destroy()); lblPool.length = 0; discStr = null; setDisc(null); dirty = true; }

// ---------------------------------------------------------------- player meshes
function makePlayerMesh() {
  const data = new Float32Array(4 * 14), buffer = new Buffer({ data, usage: BufferUsage.VERTEX | BufferUsage.COPY_DST }), st = 56;
  const geometry = new Geometry({ attributes: { aPosition: { buffer, format: 'float32x2', stride: st, offset: 0 }, aUV: { buffer, format: 'float32x2', stride: st, offset: 8 }, aSkin: { buffer, format: 'float32x3', stride: st, offset: 16 }, aHair: { buffer, format: 'float32x3', stride: st, offset: 28 }, aCell: { buffer, format: 'float32x4', stride: st, offset: 40 } }, indexBuffer: [0, 1, 2, 0, 2, 3] });
  const mesh = new Mesh({ geometry, shader: Shader.from({ gl: { vertex: VERT, fragment: FRAG }, resources: {} }) }); mesh._d = data; mesh._b = buffer; mesh.visible = false; return mesh;
}
roster.forEach((p) => { p.mesh = makePlayerMesh(); playersLayer.addChild(p.mesh); });
// the placeholder shaders above are replaced before first draw; create a harmless one lazily instead
function writeQuad(mesh, left, top, w, h, fr, at, p, cellN) {
  const d = mesh._d, W = at.w, H = at.h, u0 = fr[0] / W, v0 = fr[1] / H, u1 = (fr[0] + fr[2]) / W, v1 = (fr[1] + fr[3]) / H, nt = numTex[p.team], n = cellN - 1;
  const cell = [(n % 4) * nt.cw / nt.w, Math.floor(n / 4) * nt.ch / nt.h, nt.cw / nt.w, nt.ch / nt.h], sk = p.skin, hr = p.hair;
  const P = [[left, top, u0, v0], [left + w, top, u1, v0], [left + w, top + h, u1, v1], [left, top + h, u0, v1]];
  for (let i = 0; i < 4; i++) { const o = i * 14; d[o] = P[i][0]; d[o + 1] = P[i][1]; d[o + 2] = P[i][2]; d[o + 3] = P[i][3]; d[o + 4] = sk[0] / 255; d[o + 5] = sk[1] / 255; d[o + 6] = sk[2] / 255; d[o + 7] = hr[0] / 255; d[o + 8] = hr[1] / 255; d[o + 9] = hr[2] / 255; d[o + 10] = cell[0]; d[o + 11] = cell[1]; d[o + 12] = cell[2]; d[o + 13] = cell[3]; }
  mesh._b.update();
}
/** Choose frame + shader for a player facing (fa,fb) seen with the given yaw/ground-scale ratio, place the quad. Returns {ok, spriteH, elev}. */
function placePlayer(mesh, p, foot, pxPerM, ratio, yawRad, scale, now, usedKeys) {
  const cY = Math.cos(yawRad), sY = Math.sin(yawRad), fr = p.fa * cY + p.fb * sY, ft = -p.fa * sY + p.fb * cY, phi = ((Math.atan2(fr, ft) * 180 / Math.PI) + 360) % 360, yi = Math.round(phi / 22.5) % 16;
  const E = Math.asin(Math.min(1, ratio)) * 180 / Math.PI, order = [...ELEVS.keys()].sort((a, b) => Math.abs(ELEVS[a] - E) - Math.abs(ELEVS[b] - E));
  const kind = p.gk ? 'gk' : 'out', pat = p.gk ? 'plain' : S.kits[p.team].pattern;
  let chosen = -1, shader = null;
  for (let r = 0; r < order.length; r++) { const e = order[r]; const bk = `${kind}|${e}|beauty`, mk = `${kind}|${e}|mask|${pat}`; const b = r === 0 ? getTex(kind, e, 'beauty', null, now) : tex.get(bk), m = r === 0 ? getTex(kind, e, 'mask', pat, now) : tex.get(mk); if (b && m && numTex[p.team]) { if (r) { b.last = m.last = now; } shader = getShader(p.team, kind, e, pat); if (shader) { chosen = e; break; } } }
  if (chosen < 0) { mesh.visible = false; return { ok: false }; }
  const at = manifest.atlases[`${kind}_e${chosen}`], fr_ = at.frames[yi], s = (pxPerM / PPM) * scale;
  const left = foot.x + (fr_[4] - AX * F) * s, top = foot.y + (fr_[5] - AY * F) * s;
  writeQuad(mesh, left, top, fr_[2] * s, fr_[3] * s, fr_, at, p, p.n); mesh.shader = shader; mesh.visible = true;
  usedKeys.add(`${kind}|${chosen}|beauty`); usedKeys.add(`${kind}|${chosen}|mask|${pat}`); return { ok: true, spriteH: 1.8 * PPM * Math.cos(ELEVS[chosen] * Math.PI / 180) * s, elev: ELEVS[chosen], wantElev: ELEVS[order[0]] };
}

// ---------------------------------------------------------------- camera / projection wrapper
let fit = null, proj = null;
const screenWH = () => [app.screen.width, app.screen.height];
const orbitObj = () => ({ yawDeg: S.yaw, elevationDeg: S.elev, zoom: S.baseZoom });
function baseProj() { const [W, H] = screenWH(); return createGoalViewProjection(PRESETS[S.preset].camera, { width: W, height: H }, { orbit: orbitObj() }); }
function applyPreset(name) {
  S.preset = name; const P = PRESETS[name]; S.yaw = P.yaw; S.elev = P.elev; S.baseZoom = P.zoom; S.uz = 1;
  const [W, H] = screenWH(), base = baseProj(), land = W > H, pad = land ? [24, 40, 76, 24] : [20, 50, 84, 20];
  let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9, ca = 0, cb = 0, cn = 0;
  for (const p of roster) { if (!P.focus(p)) continue; const f = base.project(p.a, p.b, 0), h = base.project(p.a, p.b, 1.85 * U_PER_M * 2), hw = 0.42 * base.cameraGroundScale(p.a, p.b).across * U_ACROSS * 2; if (!f || !h) continue;
    x0 = Math.min(x0, f.x - hw, h.x - hw); x1 = Math.max(x1, f.x + hw, h.x + hw); y0 = Math.min(y0, f.y, h.y); y1 = Math.max(y1, f.y, h.y); ca += p.a; cb += p.b; cn++; }
  const k = Math.min(4, (W - pad[0] - pad[3]) / (x1 - x0), (H - pad[1] - pad[2]) / (y1 - y0)), tx = (W - (x1 - x0) * k) / 2 - x0 * k, ty = pad[1] + ((H - pad[1] - pad[2]) - (y1 - y0) * k) * (P.anchorY ?? 0.5) - y0 * k;
  const C0 = { a: ca / cn, b: cb / cn }, p0 = base.project(C0.a, C0.b, 0); fit = { k, C0, S0: { x: p0.x * k + tx, y: p0.y * k + ty } }; dirty = true;
}
function makeProj() {
  const base = baseProj(), p0 = base.project(fit.C0.a, fit.C0.b, 0), K = fit.k * S.uz;
  const M = (p) => (p ? { ...p, x: fit.S0.x + (p.x - p0.x) * K, y: fit.S0.y + (p.y - p0.y) * K } : p), gsw = (fn) => (a, b) => { const g = fn(a, b); return { ...g, across: g.across * K, along: g.along * K }; };
  return { project: (a, b, h = 0) => M(base.project(a, b, h)), groundScale: gsw(base.groundScale), cameraGroundScale: gsw(base.cameraGroundScale), depthOf: base.depthOf, yawRad: base.yawRad };
}

// ---------------------------------------------------------------- update (rebuilds everything that depends on camera/kit/size/mode)
let lastUsed = new Set(), lastStats = {};
const hidden = (v) => { v.visible = false; };
function update() {
  const [W, H] = screenWH(), now = performance.now(); proj = makeProj(); sky.width = W; sky.height = H;
  // pitch (shrink margins until every corner is in front of the camera)
  let ok = false; for (const pm of pitchTexByM) { const Pp = (a, b) => proj.project(a, b, 0), tl = Pp(pm.a0, pm.b0), tr = Pp(pm.a1, pm.b0), br = Pp(pm.a1, pm.b1), bl = Pp(pm.a0, pm.b1); if (tl && tr && br && bl) { pitchMesh.texture = pm.texture; pitchMesh.setCorners(tl.x, tl.y, tr.x, tr.y, br.x, br.y, bl.x, bl.y); ok = true; break; } } pitchMesh.visible = ok;
  // goals
  goalG.clear(); const toS = (p) => proj.project(p[0], p[1], p[2]);
  for (const end of ['far', 'near']) { const G = buildGoalGeometry(end);
    for (const panel of G.netPanels) { const pts = panel.map(toS); if (pts.some((p) => !p)) continue; goalG.poly(pts.flatMap((p) => [p.x, p.y])).fill({ color: 0xffffff, alpha: 0.07 }); }
    for (const s of G.netLines) { const a = toS(s.from), b = toS(s.to); if (a && b) goalG.moveTo(a.x, a.y).lineTo(b.x, b.y).stroke({ color: 0xffffff, width: 0.7, alpha: 0.25 }); }
    const gs = proj.groundScale(50, end === 'near' ? 158 : 2), k = Math.max(1.5, gs.across * 0.35);
    for (const s of [...G.uprights, G.crossbar]) { const a = toS(s.from), b = toS(s.to); if (a && b) goalG.moveTo(a.x, a.y).lineTo(b.x, b.y).stroke({ color: 0xf5f7f5, width: k, alpha: 1 }); } }
  const usedKeys = new Set(), list = []; let heightSum = 0, drawn = 0, wantMiss = 0;
  const showP = S.mode !== 'classic' && !S.kitCheck, showC = S.mode !== 'player' && !S.kitCheck;
  for (const p of roster) {
    const foot = proj.project(p.a, p.b, 0); if (!foot) { hidden(p.mesh); continue; }
    const gs = proj.cameraGroundScale(p.a, p.b), pxPerM = gs.across * U_ACROSS, depth = proj.depthOf(p.a, p.b); let spriteH = 1.8 * pxPerM * S.scale;
    if (showP) { const r = placePlayer(p.mesh, p, foot, pxPerM, gs.along / gs.across, proj.yawRad, S.scale, now, usedKeys); if (r.ok) { spriteH = r.spriteH; drawn++; heightSum += r.spriteH; if (r.elev !== r.wantElev) wantMiss++; p.mesh.zIndex = depth; } } else p.mesh.visible = false;
    list.push({ p, foot, spriteH, w: 0.62 * pxPerM * S.scale, depth, stretch: Math.min(3, Math.max(1, gs.across / Math.max(1e-6, gs.along))), pxPerM });
  }
  lastUsed = usedKeys; lastStats = { drawn, medianH: drawn ? +(heightSum / drawn).toFixed(1) : 0, fallbackElev: wantMiss };
  // classic approximation (flat upright tokens — NOT the production renderer)
  classicG.clear(); classicLayer.visible = showC; const classicLbl = [];
  if (showC) for (const e of [...list].sort((a, b) => a.depth - b.depth)) { const k = S.kits[e.p.team], r = e.pxPerM * 1.05, ry = r * Math.min(2.2, e.stretch * 0.9), cx = e.foot.x, cy = e.foot.y - ry;
    classicG.ellipse(cx, cy, r, ry).fill({ color: parseInt(k.primary.slice(1), 16) }).stroke({ color: parseInt(k.secondary.slice(1), 16), width: Math.max(1.2, r * 0.18) }); classicLbl.push({ e, cx, cy, r }); }
  // labels
  drawLabels(list, showP ? S.labels : 'off', classicLbl);
  // split divider
  splitG.clear(); const split = S.mode === 'split' && !S.kitCheck;
  if (split) { classicLayer.mask = null; const m1 = new Graphics().rect(0, 0, W / 2, H).fill(0xffffff), m2 = new Graphics().rect(W / 2, 0, W / 2, H).fill(0xffffff); if (classicLayer._m) classicLayer._m.destroy(); if (playersLayer._m) playersLayer._m.destroy(); classicLayer._m = m1; playersLayer._m = m2; world.addChild(m1, m2); classicLayer.mask = m1; playersLayer.mask = m2; splitG.moveTo(W / 2, 0).lineTo(W / 2, H).stroke({ color: 0xffffff, width: 2, alpha: 0.8 }); }
  else { classicLayer.mask = null; playersLayer.mask = null; if (classicLayer._m) { classicLayer._m.destroy(); classicLayer._m = null; } if (playersLayer._m) { playersLayer._m.destroy(); playersLayer._m = null; } }
  setDisc(showP ? `Players enlarged ×${S.scale.toFixed(1)} for clarity` : (showC ? 'Classic = flat-token APPROXIMATION (demo only)' : '')); if (discT) discT.position.set(W - 8, H - 70);
  if (S.kitCheck) lastUsed = drawKitCheck(W, H, now);
  const loading = pending.size; $('#st').textContent = loading ? `loading ${loading} atlas…` : `${PRESETS[S.preset].label} · ${S.mode} · ×${S.scale.toFixed(1)}`;
  return { loading };
}
function drawLabels(list, mode, classicLbl) {
  badgeG.clear(); lblPool.forEach((t) => t && (t.visible = false)); stats.labels = { shown: 0, hiddenSize: 0, hiddenCollision: 0, moved: 0 };
  if (S.mode === 'classic' || S.mode === 'split') for (const c of classicLbl) { if (S.mode === 'split' && c.cx >= screenWH()[0] / 2) continue; const t = lblFor(roster.indexOf(c.e.p), 'float'); t.text = String(c.e.p.n); t.style.fill = parseInt(S.kits[c.e.p.team].num.slice(1), 16); t.scale.set(Math.max(0.28, c.r * 1.1 / 28)); t.position.set(c.cx, c.cy); t.visible = true; }
  if (mode === 'off') return;
  const [W] = screenWH(), placed = [], hit = (a, b) => a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y, bodies = list.map((e) => ({ x: e.foot.x - e.w / 2, y: e.foot.y - e.spriteH, w: e.w, h: e.spriteH, e }));
  for (const e of [...list].sort((a, b) => b.depth - a.depth)) {
    if (S.mode === 'split' && e.foot.x < W / 2) continue; const h = e.spriteH; let kind, fs; if (mode === 'on') { kind = S.labelStyle === 'float' ? 'float' : 'badge'; fs = kind === 'badge' ? 9 : 12; } else { if (h < 13) { stats.labels.hiddenSize++; continue; } if (h < 34) { kind = 'badge'; fs = Math.max(7.5, Math.min(9, h * 0.3)); } else if (h < 62) { kind = 'float'; fs = Math.max(9, Math.min(11.5, h * 0.24)); } else { stats.labels.hiddenSize++; continue; } }
    const str = String(e.p.n), isB = kind === 'badge', lh = isB ? fs + 4 : fs + 2, lw = isB ? Math.max(lh, str.length * fs * 0.62 + 6) : str.length * fs * 0.6 + 2, top = e.foot.y - e.spriteH; let spot = null;
    for (const dy of [0, lh + 1]) { for (const dx of [0, -(lw * 0.85 + e.w * 0.25), lw * 0.85 + e.w * 0.25]) { const r = { x: e.foot.x + dx - lw / 2, y: top - 2 - lh - dy, w: lw, h: lh }; if (r.x < 2 || r.y < 2 || r.x + r.w > W - 2) continue; if (placed.some((o) => hit(r, o))) continue; if (bodies.some((b) => b.e !== e && hit(r, { x: b.x + b.w * 0.15, y: b.y + b.h * 0.1, w: b.w * 0.7, h: b.h * 0.9 }))) continue; spot = { r, dx, dy }; break; } if (spot) break; }
    if (!spot) { stats.labels.hiddenCollision++; continue; } placed.push(spot.r); stats.labels.shown++; if (spot.dx || spot.dy) stats.labels.moved++;
    const k = S.kits[e.p.team], pill = lum(k.primary) > 0.75 ? (lum(k.secondary) < 0.75 ? k.secondary : '#334155') : k.primary, i = roster.indexOf(e.p), cx = spot.r.x + lw / 2, cy = spot.r.y + lh / 2;
    if (isB) { badgeG.roundRect(spot.r.x, spot.r.y, lw, lh, lh / 2.4).fill({ color: parseInt(pill.slice(1), 16), alpha: 0.92 }).stroke({ color: 0xffffff, width: 0.9, alpha: 0.85 }); }
    const t = lblFor(i, kind); t.text = str; t.scale.set(fs / 28); t.position.set(cx, cy + (isB ? 0.3 : 0)); t.visible = true;
  }
}
// kit check overlay: four big players side by side so colours/numbers can be judged against the swatches
const kcMeshes = [];
function drawKitCheck(W, H, now) {
  const order = ['A', 'AG', 'B', 'BG'], dummy = { 3: 0 }; kcLayer.removeChildren(); const used = new Set(); const elIdx = ELEVS.indexOf(+S.kc.el), tH = Math.min(H * 0.62, W / 4.4 * 2.2), el = ELEVS[elIdx], s = tH / (1.8 * PPM * Math.cos(el * Math.PI / 180));
  const kc = $('#kc'); kc.hidden = false; kc.innerHTML = '';
  order.forEach((tk, i) => { if (!kcMeshes[i]) kcMeshes[i] = makePlayerMesh(); const mesh = kcMeshes[i], k = S.kits[tk], gk = tk.endsWith('G'), p = { team: tk, gk, n: +S.kc.num, skin: SKINS[1], hair: HAIRS[1], fa: 0, fb: 0 };
    const cx = W * (i + 0.5) / 4, foot = { x: cx, y: H * 0.14 + tH + 8 }; const kind = gk ? 'gk' : 'out', pat = gk ? 'plain' : k.pattern, yi = Math.round(S.kc.yaw / 22.5) % 16; let sh = null; const b = getTex(kind, elIdx, 'beauty', null, now), m = getTex(kind, elIdx, 'mask', pat, now);
    if (b && m && numTex[tk]) sh = getShader(tk, kind, elIdx, pat);
    if (sh) { const at = manifest.atlases[`${kind}_e${elIdx}`], fr = at.frames[yi]; const left = foot.x + (fr[4] - AX * F) * s, top = foot.y + (fr[5] - AY * F) * s; writeQuad(mesh, left, top, fr[2] * s, fr[3] * s, fr, at, p, p.n); mesh.shader = sh; mesh.visible = true; kcLayer.addChild(mesh); used.add(`${kind}|${elIdx}|beauty`); used.add(`${kind}|${elIdx}|mask|${pat}`); }
    const sw = (h) => `<i style="background:${h}" title="${h}"></i>`; const d = document.createElement('div'); d.innerHTML = `<b>${k.name}</b><br>${k.pattern !== 'plain' && !gk ? k.pattern + ' · ' : ''}${sw(k.primary)}${sw(k.secondary)}${sw(k.shorts)}${sw(k.socks)}${sw(k.gloves)}<br><span style="color:#93a89b">${k.primary} · ${k.secondary}</span>`; kc.appendChild(d); });
  return used;
}

// ---------------------------------------------------------------- render loop + timing
const stats = { labels: {}, frames: [], render: [], renderSync: [], rafDts: [], interactiveTs: [], exportMs: [], exportBytes: 0, lastExportPx: null };
let lastRaf = performance.now(), rafCount = 0, fpsT0 = performance.now(), fps = 0, lastRenderT = 0;
function renderNow(syncMeasure) {
  const t0 = performance.now(); update(); app.renderer.render(app.stage); const t1 = performance.now(); stats.render.push(t1 - t0); if (stats.render.length > 240) stats.render.shift();
  if (S.sync || syncMeasure) { gl.finish(); const t2 = performance.now(); stats.renderSync.push(t2 - t0); if (stats.renderSync.length > 240) stats.renderSync.shift(); }
  if (lastRenderT) { stats.interactiveTs.push(t0 - lastRenderT); if (stats.interactiveTs.length > 240) stats.interactiveTs.shift(); } lastRenderT = t0;
}
let firstFrameMs = null, firstCompleteMs = null, stressOn = false, stressHook = null;
function loop(t) {
  requestAnimationFrame(loop); rafCount++; const dt = t - lastRaf; lastRaf = t; stats.rafDts.push(dt); if (stats.rafDts.length > 240) stats.rafDts.shift(); if (t - fpsT0 >= 1000) { fps = rafCount * 1000 / (t - fpsT0); rafCount = 0; fpsT0 = t; if (!$('#diag').hidden) refreshDiag(); }
  if (stressHook) stressHook(t);
  if (dirty) { dirty = false; renderNow(); if (firstFrameMs == null) firstFrameMs = performance.now(); if (firstCompleteMs == null && !pending.size && lastStats.drawn >= 28) { firstCompleteMs = performance.now(); $('#splash').hidden = true; } else if (firstCompleteMs == null && performance.now() > 20000) $('#splash').hidden = true; }
  if (!dirty && pending.size === 0 && stats.render.length === 0) dirty = true;
}
const markDirty = () => { dirty = true; };

// ---------------------------------------------------------------- export
let exportUrl = null, exportBlob = null;
async function doExport(opts = {}) {
  const t0 = performance.now(); const [W, H] = screenWH(); renderNow(); app.stage.boundsArea = new Rectangle(0, 0, W, H);
  const cv = app.renderer.extract.canvas({ target: app.stage, frame: new Rectangle(0, 0, W, H), resolution: dprNow() }); const blob = await new Promise((r) => cv.toBlob(r, 'image/png')); const ms = performance.now() - t0;
  stats.exportMs.push(ms); stats.exportBytes = blob.size; stats.lastExportPx = [cv.width, cv.height]; if (exportUrl) URL.revokeObjectURL(exportUrl); exportUrl = URL.createObjectURL(blob); exportBlob = blob;
  if (!opts.silent) { $('#mimg').src = exportUrl; $('#mtxt').textContent = `${cv.width}×${cv.height}px · ${(blob.size / 1024).toFixed(0)} KB · ${ms.toFixed(0)} ms. Long-press the image → Save image / Download image.`; $('#modal').hidden = false; }
  refreshDiag(); return { ms, w: cv.width, h: cv.height, bytes: blob.size };
}

// ---------------------------------------------------------------- UI
function seg(id, label, opts, get, set) { const g = document.createElement('div'); g.className = 'grp'; g.innerHTML = label ? `<b>${label}</b>` : ''; opts.forEach(([v, txt]) => { const b = document.createElement('button'); b.textContent = txt; b.dataset.v = v; b.onclick = () => { set(v); sync(); markDirty(); }; g.appendChild(b); }); g.sync = () => [...g.querySelectorAll('button')].forEach((b) => b.classList.toggle('on', String(get()) === b.dataset.v)); $('#bar').appendChild(g); syncs.push(g.sync); return g; }
const syncs = []; const sync = () => syncs.forEach((f) => f());
seg('view', 'View', Object.entries(PRESETS).map(([k, v]) => [k, v.label.replace('Elevated diagonal', 'Diagonal').replace(' pitch', '').replace('Behind goals', 'Behind')]), () => S.preset, (v) => applyPreset(v));
{ const g = document.createElement('div'); g.className = 'grp'; g.innerHTML = '<b>Cam</b>'; const act = (t, f) => { const b = document.createElement('button'); b.textContent = t; b.onclick = () => { f(); markDirty(); sync(); }; g.appendChild(b); };
  const elNow = () => S.elev ?? 45; act('⟲', () => { S.yaw -= 15; }); act('⟳', () => { S.yaw += 15; }); act('▲', () => { S.elev = clampOrbit({ yawDeg: 0, elevationDeg: elNow() + 6, zoom: 1 }).elevationDeg; }); act('▼', () => { S.elev = clampOrbit({ yawDeg: 0, elevationDeg: elNow() - 6, zoom: 1 }).elevationDeg; }); act('＋', () => { S.uz = Math.min(3, S.uz * 1.18); }); act('－', () => { S.uz = Math.max(0.4, S.uz / 1.18); }); act('Reset', () => applyPreset(S.preset)); $('#bar').appendChild(g); }
seg('size', 'Size', [[1.5, '×1.5'], [2, '×2.0'], [2.4, '×2.4']], () => S.scale, (v) => { S.scale = +v; });
seg('lab', 'Numbers', [['off', 'Off'], ['on', 'On'], ['auto', 'Auto']], () => S.labels, (v) => { S.labels = v; });
seg('mode', 'Mode', [['player', 'Player'], ['classic', 'Classic*'], ['split', 'Split']], () => S.mode, (v) => { S.mode = v; });
{ const b = document.createElement('button'); b.className = 'solo'; b.textContent = 'Kit check'; b.onclick = () => { S.kitCheck = !S.kitCheck; b.classList.toggle('on', S.kitCheck); $('#kctl').hidden = !S.kitCheck; $('#kc').hidden = !S.kitCheck; if (!S.kitCheck) kcLayer.removeChildren(); markDirty(); }; $('#bar').appendChild(b); }
{ const b = document.createElement('button'); b.className = 'solo'; b.textContent = 'Export PNG'; b.onclick = () => doExport(); $('#bar').appendChild(b); }
$('#bUI').onclick = () => { S.ui = !S.ui; $('#bar').hidden = !S.ui; $('#tag').hidden = !S.ui; $('#bUI').textContent = S.ui ? 'Hide UI' : 'Show UI'; if (!S.ui) { $('#kits').hidden = true; $('#diag').hidden = true; } };
$('#bKit').onclick = () => { $('#kits').hidden = !$('#kits').hidden; if (!$('#kits').hidden) buildKits(); };
$('#bDiag').onclick = () => { $('#diag').hidden = !$('#diag').hidden; if (!$('#diag').hidden) refreshDiag(); };
$('#mclose').onclick = () => { $('#modal').hidden = true; };
$('#mcopy').onclick = async () => { try { await navigator.clipboard.write([new ClipboardItem({ 'image/png': exportBlob })]); $('#mtxt').textContent += ' · copied'; } catch (e) { $('#mtxt').textContent += ' · copy not permitted here (long-press the image instead)'; } };
$('#kcYaw').oninput = (e) => { S.kc.yaw = +e.target.value; markDirty(); }; $('#kcEl').onchange = (e) => { S.kc.el = +e.target.value; markDirty(); }; $('#kcNum').oninput = (e) => { S.kc.num = Math.max(1, Math.min(15, +e.target.value || 7)); markDirty(); };
function buildKits() {
  const el = $('#kits'); el.innerHTML = '<h3>Kits &amp; patterns</h3>'; const keys = [['A', 'Team A outfield'], ['AG', 'Team A goalkeeper'], ['B', 'Team B outfield'], ['BG', 'Team B goalkeeper']];
  keys.forEach(([k, title]) => { const kit = S.kits[k], d = document.createElement('div'); d.className = 'kit'; const gk = k.endsWith('G'); const fields = [['primary', 'Jersey'], ['secondary', 'Trim/band'], ['shorts', 'Shorts'], ['socks', 'Socks'], ['gloves', 'Gloves'], ['num', 'Number']];
    d.innerHTML = `<div style="margin-bottom:6px"><b>${title}</b></div><div class="r">${fields.map(([f, l]) => `<label>${l}<input type="color" data-k="${k}" data-f="${f}" value="${kit[f]}"></label>`).join('')}${gk ? '' : `<label>Pattern<select data-k="${k}" data-f="pattern">${['plain', 'band', 'hoops'].map((p) => `<option ${kit.pattern === p ? 'selected' : ''}>${p}</option>`).join('')}</select></label>`}</div>`; el.appendChild(d); });
  const r = document.createElement('div'); r.className = 'r'; r.style.cssText = 'display:flex;gap:8px;flex-wrap:wrap'; r.innerHTML = '<button class="solo" id="kSwap">Swap A/B</button><button class="solo" id="kReset">Reset kits</button><label style="display:flex;gap:6px;align-items:center">Overlay style (On) <select id="lStyle"><option value="badge">Badge</option><option value="float">Floating</option></select></label>'; el.appendChild(r);
  el.querySelectorAll('input,select').forEach((i) => { if (!i.dataset.k) return; i.oninput = i.onchange = () => { const kit = S.kits[i.dataset.k]; kit[i.dataset.f] = i.value; invalidateTeamShaders(i.dataset.k); if (i.dataset.f === 'num') rebuildNumberAtlas(i.dataset.k); markDirty(); }; });
  $('#kSwap').onclick = () => { const a = S.kits.A, ag = S.kits.AG; S.kits.A = S.kits.B; S.kits.B = a; S.kits.AG = S.kits.BG; S.kits.BG = ag; ['A', 'AG', 'B', 'BG'].forEach((t) => { invalidateTeamShaders(t); rebuildNumberAtlas(t); }); buildKits(); markDirty(); };
  $('#kReset').onclick = () => { S.kits = DEF_KITS(); ['A', 'AG', 'B', 'BG'].forEach((t) => { invalidateTeamShaders(t); rebuildNumberAtlas(t); }); buildKits(); markDirty(); };
  $('#lStyle').value = S.labelStyle; $('#lStyle').onchange = (e) => { S.labelStyle = e.target.value; markDirty(); };
}

// ---------------------------------------------------------------- gestures (production one-finger orbit maths + two-finger pinch)
const ptrs = new Map(); let og = IDLE_ORBIT_GESTURE, pinch = null;
stageEl.addEventListener('pointerdown', (e) => { stageEl.setPointerCapture(e.pointerId); ptrs.set(e.pointerId, { x: e.clientX, y: e.clientY }); const cam = PRESETS[S.preset].camera;
  if (ptrs.size === 1) og = orbitGestureDown(IDLE_ORBIT_GESTURE, { id: e.pointerId, x: e.clientX, y: e.clientY }, orbitObj()); else if (ptrs.size === 2) { og = orbitGestureDown(og, { id: e.pointerId, x: e.clientX, y: e.clientY }, orbitObj()); const [a, b] = [...ptrs.values()]; pinch = { d: Math.hypot(a.x - b.x, a.y - b.y), uz: S.uz }; } });
stageEl.addEventListener('pointermove', (e) => { if (!ptrs.has(e.pointerId)) return; ptrs.set(e.pointerId, { x: e.clientX, y: e.clientY });
  if (ptrs.size >= 2 && pinch) { const [a, b] = [...ptrs.values()]; S.uz = Math.max(0.4, Math.min(3, pinch.uz * Math.hypot(a.x - b.x, a.y - b.y) / pinch.d)); markDirty(); return; }
  const r = orbitGestureMove(og, { id: e.pointerId, x: e.clientX, y: e.clientY }, PRESETS[S.preset].camera); og = r.state; if (r.orbit) { S.yaw = r.orbit.yawDeg; S.elev = r.orbit.elevationDeg; markDirty(); } });
const endPtr = (e) => { ptrs.delete(e.pointerId); og = orbitGestureUp(og, { id: e.pointerId }); if (ptrs.size < 2) pinch = null; if (ptrs.size === 0) og = IDLE_ORBIT_GESTURE; };
stageEl.addEventListener('pointerup', endPtr); stageEl.addEventListener('pointercancel', endPtr);
stageEl.addEventListener('wheel', (e) => { e.preventDefault(); S.uz = Math.max(0.4, Math.min(3, S.uz * (e.deltaY < 0 ? 1.1 : 1 / 1.1))); markDirty(); }, { passive: false });
let rz = 0; new ResizeObserver(() => { clearTimeout(rz); rz = setTimeout(() => { app.renderer.resolution = dprNow(); app.renderer.resize(stageEl.clientWidth, stageEl.clientHeight); applyPreset(S.preset); }, 120); }).observe(stageEl);

// ---------------------------------------------------------------- diagnostics
const say = (t) => { const o = $('#dOut'); if (o) o.textContent = t; };
const pct = (a, p) => { if (!a.length) return NaN; const s = [...a].sort((x, y) => x - y); return s[Math.min(s.length - 1, Math.floor(p * s.length))]; };
const avg = (a) => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : NaN), f1 = (v, d = 1) => (Number.isFinite(v) ? v.toFixed(d) : '–');
function collect() {
  const atl = [...tex].filter(([, t]) => t.kind === 'atlas'), all = [...tex].map(([k, t]) => ({ key: k, w: t.w, h: t.h, mip: t.mip, estMB: +(estBytes(t) / 1048576).toFixed(2), kind: t.kind })), estTot = all.reduce((s, t) => s + t.estMB, 0);
  const mem = performance.memory ? { usedMB: +(performance.memory.usedJSHeapSize / 1048576).toFixed(1), totalMB: +(performance.memory.totalJSHeapSize / 1048576).toFixed(1), limitMB: +(performance.memory.jsHeapSizeLimit / 1048576).toFixed(0) } : null;
  return { measured: { fpsRaf: +f1(fps), rafFrameMsAvg: +f1(avg(stats.rafDts)), rafFrameMsP95: +f1(pct(stats.rafDts, 0.95)), rafFrameMsMax: +f1(Math.max(0, ...stats.rafDts)), interactiveFrameIntervalMsAvg: +f1(avg(stats.interactiveTs)), interactiveFrameIntervalMsP95: +f1(pct(stats.interactiveTs, 0.95)), renderCpuMsAvg: +f1(avg(stats.render), 2), renderCpuMsP95: +f1(pct(stats.render, 0.95), 2), renderCpuPlusGpuSyncMsAvg: +f1(avg(stats.renderSync), 2), renderCpuPlusGpuSyncMsP95: +f1(pct(stats.renderSync, 0.95), 2),
    timeToFirstFrameMs: firstFrameMs && Math.round(firstFrameMs), timeToAllPlayersDrawnMs: firstCompleteMs && Math.round(firstCompleteMs), atlasLoads: C.loads, atlasLoadMsAvg: +f1(avg(C.loadMs)), texturesCreated: C.created, texturesDisposed: C.disposed, liveTextures: tex.size, shaders: shaders.size, exportMs: stats.exportMs.map((x) => Math.round(x)), exportPx: stats.lastExportPx, exportBytes: stats.exportBytes, contextLost: log.ctxLost, contextRestored: log.ctxRestored, playersDrawn: lastStats.drawn, medianPlayerHeightPx: lastStats.medianH, labels: stats.labels, jsErrors: log.errors.slice(-5), visibilityEvents: log.vis.slice(-6) },
    estimated: { textureMemoryMB: +estTot.toFixed(1), note: 'width×height×4 B (+1/3 if mipmapped) per live texture; excludes driver padding, compressed formats, the render target, and export canvas', atlases: all },
    jsHeapOnly: mem, env: { dpr: window.devicePixelRatio, rendererDpr: app.renderer.resolution, canvasPx: [app.canvas.width, app.canvas.height], viewport: [innerWidth, innerHeight], orientation: (screen.orientation && screen.orientation.type) || '', ua: navigator.userAgent, cores: navigator.hardwareConcurrency, deviceMemoryGB: navigator.deviceMemory ?? null, gl: GLINFO, secure: isSecureContext } };
}
function refreshDiag() {
  const el = $('#diag'); if (el.hidden) return; const d = collect(), m = d.measured, row = (a, b, c = 'm') => `<tr><td>${a}</td><td class="${c}">${b}</td></tr>`;
  el.innerHTML = `<h3>Diagnostics <span style="color:#93a89b;text-transform:none">(<span class="m">measured</span> · <span class="e">estimate</span> · <span class="n">not available</span>)</span></h3><table>
  ${row('rAF rate (display refresh when idle)', f1(m.fpsRaf) + ' fps')}${row('Interaction frame interval avg / p95', f1(m.interactiveFrameIntervalMsAvg) + ' / ' + f1(m.interactiveFrameIntervalMsP95) + ' ms')}
  ${row('Render CPU time avg / p95', f1(m.renderCpuMsAvg, 2) + ' / ' + f1(m.renderCpuMsP95, 2) + ' ms')}${row('Render + GPU sync avg / p95', Number.isFinite(m.renderCpuPlusGpuSyncMsAvg) ? f1(m.renderCpuPlusGpuSyncMsAvg, 2) + ' / ' + f1(m.renderCpuPlusGpuSyncMsP95, 2) + ' ms' : 'enable “GPU sync” below', Number.isFinite(m.renderCpuPlusGpuSyncMsAvg) ? 'm' : 'n')}
  ${row('Time to first frame / all 30 players', (m.timeToFirstFrameMs ?? '–') + ' / ' + (m.timeToAllPlayersDrawnMs ?? '–') + ' ms (from navigation start)')}${row('Atlas loads (count / avg ms)', m.atlasLoads + ' / ' + f1(m.atlasLoadMsAvg))}
  ${row('Textures created / disposed / live', m.texturesCreated + ' / ' + m.texturesDisposed + ' / ' + m.liveTextures)}${row('Players drawn / median height', m.playersDrawn + ' / ' + m.medianPlayerHeightPx + ' px')}
  ${row('Labels shown/hidden(size)/hidden(collision)', `${m.labels.shown ?? 0}/${m.labels.hiddenSize ?? 0}/${m.labels.hiddenCollision ?? 0}`)}
  ${row('Export durations (ms)', m.exportMs.join(', ') || '–')}${row('Export size', m.exportPx ? m.exportPx.join('×') + ' px · ' + (m.exportBytes / 1024).toFixed(0) + ' KB' : '–')}
  ${row('WebGL context lost / restored', m.contextLost + ' / ' + m.contextRestored)}${row('Est. texture memory (live)', d.estimated.textureMemoryMB + ' MB (ESTIMATE)', 'e')}
  ${row('JS heap (NOT GPU/device memory)', d.jsHeapOnly ? `${d.jsHeapOnly.usedMB} MB used / ${d.jsHeapOnly.limitMB} MB limit` : 'not available in this browser', d.jsHeapOnly ? 'm' : 'n')}${row('Device RAM / GPU memory', 'not measurable from a web page', 'n')}
  ${row('Canvas / DPR', d.env.canvasPx.join('×') + ' px @ ' + d.env.rendererDpr + '×')}${row('GPU', d.env.gl.renderer)}${row('Visibility log', m.visibilityEvents.map((v) => v[0] + '@' + (v[1] / 1000).toFixed(0) + 's').join(' ') || '–')}${row('Errors', m.jsErrors.join(' | ') || 'none', m.jsErrors.length ? 'n' : 'm')}</table>
  <div style="margin:8px 0;display:flex;flex-wrap:wrap;gap:6px"><button class="solo" id="dSync">GPU sync: ${S.sync ? 'on' : 'off'}</button><button class="solo" id="dRel">Release unused now</button><button class="solo" id="dAuto">Auto-release: ${S.autoRelease ? 'on' : 'off'}</button><button class="solo" id="dCtx">Simulate context loss</button><label>DPR cap <select id="dDpr">${[1, 1.5, 2, 3].map((v) => `<option ${S.dprCap === v ? 'selected' : ''}>${v}</option>`).join('')}</select></label></div>
  <div style="margin:8px 0;display:flex;flex-wrap:wrap;gap:6px"><button class="solo" id="dStress">Run 40 s stress test</button><button class="solo" id="dCopy">Copy report (JSON)</button></div><div id="dOut" style="white-space:pre-wrap;color:#cde"></div>
  <details><summary>Live textures (estimates)</summary><table>${d.estimated.atlases.map((t) => `<tr><td>${t.key}</td><td class="e">${t.w}×${t.h} · ${t.estMB} MB</td></tr>`).join('')}</table></details>`;
  $('#dSync').onclick = () => { S.sync = !S.sync; refreshDiag(); }; $('#dRel').onclick = () => { lastUsedKeep(); const n = releaseUnused(50); say(`released ${n} textures not used by the current view`); markDirty(); }; $('#dAuto').onclick = () => { S.autoRelease = !S.autoRelease; refreshDiag(); };
  $('#dCtx').onclick = simulateContextLoss; $('#dDpr').onchange = (e) => { S.dprCap = +e.target.value; app.renderer.resolution = dprNow(); app.renderer.resize(stageEl.clientWidth, stageEl.clientHeight); markDirty(); };
  $('#dStress').onclick = () => runStress(40); $('#dCopy').onclick = async () => { const txt = JSON.stringify({ ...collect(), stress: lastStress }, null, 1); try { await navigator.clipboard.writeText(txt); say('Report copied — paste it into the chat.'); } catch (e) { say(txt); } };
}
function lastUsedKeep() { const now = performance.now(); for (const k of lastUsed) { const t = tex.get(k); if (t) t.last = now; } }
async function simulateContextLoss() {
  const ext = gl.getExtension('WEBGL_lose_context'); if (!ext) { say('WEBGL_lose_context not available'); return; } ext.loseContext(); await new Promise((r) => setTimeout(r, 600)); ext.restoreContext(); await new Promise((r) => setTimeout(r, 1500)); markDirty(); await new Promise((r) => setTimeout(r, 400));
  const ex = await doExport({ silent: true }).catch((e) => ({ err: String(e) })); say(`context lost ${log.ctxLost}, restored ${log.ctxRestored}; render after restore + export: ${ex.err || ex.ms.toFixed(0) + ' ms ' + ex.w + '×' + ex.h} — LOOK at the view: it must not be black/missing players.`);
}

// ---------------------------------------------------------------- stress test (camera moves, size changes, kit changes, exports, preset switches)
let lastStress = null;
async function runStress(sec) {
  if (stressOn) return; stressOn = true; const out = { set textContent(v) { say(v); } }; const heap0 = performance.memory ? performance.memory.usedJSHeapSize : null, c0 = { ...C }, tex0 = tex.size, t0 = performance.now(); let heapMax = heap0 || 0; const dts = [], rs = [], ex = []; const presets = ['diag', 'behind', 'full', 'half'], sizes = [1.5, 2, 2.4], labs = ['auto', 'on', 'off'], pats = ['plain', 'band', 'hoops'];
  const wasSync = S.sync; S.sync = true; let lastT = performance.now(), step = { size: -1, kit: -1, view: -1, lab: -1, exp: -1 }, nKit = 0, nSize = 0, nView = 0;
  await new Promise((resolve) => { stressHook = () => { const now = performance.now(), el = (now - t0) / 1000; dts.push(now - lastT); lastT = now; const r = stats.render.slice(-1)[0], rsy = stats.renderSync.slice(-1)[0]; if (rsy) rs.push(rsy);
      S.yaw += 2.4; S.elev = clampOrbit({ yawDeg: 0, elevationDeg: 42 + 20 * Math.sin(el * 1.1), zoom: 1 }).elevationDeg; S.uz = 1 + 0.45 * Math.sin(el * 0.8);
      const i3 = Math.floor(el / 2.5); if (i3 !== step.size) { step.size = i3; S.scale = sizes[i3 % 3]; nSize++; } const i4 = Math.floor(el / 4); if (i4 !== step.kit) { step.kit = i4; const k = S.kits.A; k.primary = '#' + ((Math.random() * 0xffffff) | 0).toString(16).padStart(6, '0'); k.secondary = '#' + ((Math.random() * 0xffffff) | 0).toString(16).padStart(6, '0'); k.pattern = pats[i4 % 3]; invalidateTeamShaders('A'); nKit++; }
      const i5 = Math.floor(el / 9); if (i5 !== step.view) { step.view = i5; const p = presets[i5 % 4]; const keepUz = S.uz; applyPreset(p); nView++; } const i6 = Math.floor(el / 3.3); if (i6 !== step.lab) { step.lab = i6; S.labels = labs[i6 % 3]; }
      const i7 = Math.floor(el / 10); if (i7 !== step.exp && el > 1) { step.exp = i7; doExport({ silent: true }).then((x) => ex.push(Math.round(x.ms))); }
      dirty = true; heapMax = Math.max(heapMax, performance.memory ? performance.memory.usedJSHeapSize : 0); out.textContent = `stress ${el.toFixed(0)}/${sec}s · frames ${dts.length}`; if (el >= sec) { stressHook = null; resolve(); } }; });
  S.sync = wasSync; await new Promise((r) => setTimeout(r, 300)); stressOn = false; S.kits.A = DEF_KITS().A; invalidateTeamShaders('A'); rebuildNumberAtlas('A'); markDirty();
  const heap1 = performance.memory ? performance.memory.usedJSHeapSize : null, rel = (lastUsedKeep(), releaseUnused(50));
  lastStress = { seconds: sec, frames: dts.length, frameIntervalMs: { avg: +f1(avg(dts)), p95: +f1(pct(dts, 0.95)), p99: +f1(pct(dts, 0.99)), max: +f1(Math.max(...dts)), over33ms: dts.filter((x) => x > 33.4).length, over50ms: dts.filter((x) => x > 50).length }, renderCpuPlusGpuSyncMs: { avg: +f1(avg(rs), 2), p95: +f1(pct(rs, 0.95), 2), max: +f1(Math.max(...rs), 2) }, exportsMs: ex, kitChanges: nKit, sizeChanges: nSize, viewChanges: nView, texturesCreated: C.created - c0.created, texturesDisposed: C.disposed - c0.disposed, liveTexturesBefore: tex0, liveTexturesAfter: tex.size, releasedAtEnd: rel, jsHeapMB: heap0 == null ? null : { start: +(heap0 / 1048576).toFixed(1), peak: +(heapMax / 1048576).toFixed(1), end: +(heap1 / 1048576).toFixed(1), note: 'JS heap only' }, contextLost: log.ctxLost, errors: log.errors.slice(-5) };
  out.textContent = 'STRESS DONE\n' + JSON.stringify(lastStress, null, 1); refreshDiag(); say('STRESS DONE\n' + JSON.stringify(lastStress, null, 1)); return lastStress;
}

// ---------------------------------------------------------------- boot
try { await Promise.race([document.fonts.load('900 40px "Barlow Condensed"'), new Promise((r) => setTimeout(r, 2000))]); } catch (e) {}
['A', 'AG', 'B', 'BG'].forEach(rebuildNumberAtlas); applyPreset(S.preset); sync(); $('#spl').textContent = 'Loading player sprites…';
window.__demo = { S, applyPreset, doExport, runStress, collect, markDirty, releaseUnused, simulateContextLoss, roster, tex, C, stats, update: () => { markDirty(); }, get ready() { return firstCompleteMs != null; } };
requestAnimationFrame(loop);
