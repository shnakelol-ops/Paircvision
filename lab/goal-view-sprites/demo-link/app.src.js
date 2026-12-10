// Goal View Player Mode — A0.4 LINKED-MOVEMENT audit prototype. NOT production. One position store, one movement engine, two views.
// Production modules imported UNMODIFIED: camera maths, orbit gesture, goal geometry, playback orchestrator, route sampling, Vision V3 token.
import { Application, Container, Graphics, PerspectiveMesh, Sprite, Text, Texture, Rectangle, Mesh, Geometry, Buffer, BufferUsage, Shader } from 'pixi.js';
import { createGoalViewProjection, DEFAULT_GOAL_VIEW_CAMERA, clampOrbit } from '../../../src/experimental/goal-view/goalViewCamera.ts';
import { orbitGestureDown, orbitGestureMove, orbitGestureUp, IDLE_ORBIT_GESTURE } from '../../../src/experimental/goal-view/goalViewOrbitGesture.ts';
import { buildGoalGeometry } from '../../../src/experimental/goal-view/goalViewGoalGeometry.ts';
import { createPlaybackOrchestrator } from '../../../src/movement-board/playback/playback-orchestrator.ts';
import { sampleRoutePoints } from '../../../src/movement-board/routes/route-sampling.ts';
import { createVisionV3PlayerToken } from '../../../src/engine/pixi/createVisionV3PlayerToken.ts';

const $ = (s) => document.querySelector(s);
const log = { ctxLost: 0, ctxRestored: 0, errors: [] };
window.addEventListener('error', (e) => log.errors.push(String(e.message)));
window.addEventListener('unhandledrejection', (e) => log.errors.push('rej ' + String(e.reason)));
const U_ACROSS = 96 / 88, U_ALONG = 156 / 145, U_PER_M = (U_ACROSS + U_ALONG) / 2;
const bx = (x) => 50 + x * U_ACROSS, bz = (z) => 80 + z * U_ALONG;
const manifest = await (await fetch('data/manifest.json')).json();
const F = manifest.frame, PPM = manifest.ppm, AX = manifest.ax, AY = manifest.ay, ELEVS = manifest.elevs;
const Q = new URLSearchParams(location.search);
const hexRgb = (h) => { const n = parseInt(h.slice(1), 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255]; };
const hexInt = (h) => parseInt(h.slice(1), 16);
const lum = (h) => { const [r, g, b] = hexRgb(h); return (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255; };
const DEF_KITS = () => ({
  A: { name: 'Shamrocks', pattern: 'hoops', primary: '#f4f6f4', secondary: '#15803d', shorts: '#166534', socks: '#166534', gloves: '#f97316', num: '#14532d' },
  AG: { name: 'Shamrocks GK', pattern: 'plain', primary: '#f97316', secondary: '#111827', shorts: '#111827', socks: '#111827', gloves: '#fde047', num: '#111827' },
  B: { name: 'Carraturk', pattern: 'plain', primary: '#1d4ed8', secondary: '#facc15', shorts: '#1e3a8a', socks: '#1d4ed8', gloves: '#a3e635', num: '#facc15' },
  BG: { name: 'Carraturk GK', pattern: 'plain', primary: '#111827', secondary: '#a3e635', shorts: '#111827', socks: '#111827', gloves: '#f97316', num: '#a3e635' },
});
const S = { kits: DEF_KITS(), scale: +(Q.get('scale') || 2.6), numbers: Q.get('numbers') !== 'off', arrows: Q.get('arrows') !== 'off', maxFrac: +(Q.get('maxfrac') || 0.3), layout: Q.get('layout') || 'goal', scaleMode: Q.get('scaling') || 'fixed', hlaw: Q.get('hlaw') || 'smooth', fitMode: 'action', scene: 'default', kUsed: 1, preset: Q.get('view') || 'diag', yaw: 0, elev: null, baseZoom: 1, uz: 1, dprCap: +(Q.get('dpr') || 2), autoRelease: true, releaseMs: 15000,
  facing: Q.get('facing') || 'movement', debug: false, selected: 'A11', hud: !!Q.get('hud') };
const SKINS = ['#f1c9a5', '#e0ac86', '#c98f67', '#a86f4c', '#7d4f35'].map(hexRgb), HAIRS = ['#2b1d12', '#4a3020', '#6b4a2a', '#1a1a1a', '#9a6b3a', '#8a8a86'].map(hexRgb);

// ------------------------------------------------------------ ONE identity table + ONE position store (normalised 0–100, same convention as the movement engine)
const S_POS = [null, [0, 70.4], [-20, 55], [0, 58], [20, 55], [-30, 36], [0, 38], [30, 36], [-10, 16], [12, 12], [-28, -4], [-2, -8], [26, -2], [-22, -24], [4, -30], [24, -22]];
const roster = [], byId = new Map();
const addP = (side, n, gk, x, z, attack) => { const p = { id: side + n, side, n, gk, team: gk ? side + 'G' : side, attack }; p.x0 = Math.max(0, Math.min(100, bx(x))); p.y0 = Math.max(0, Math.min(100, bz(z) / 1.6)); roster.push(p); byId.set(p.id, p); };
for (let n = 1; n <= 15; n++) addP('A', n, n === 1, S_POS[n][0], S_POS[n][1], -1);
addP('B', 1, true, 0, -70.4, +1);
for (let k = 2; k <= 15; k++) { const o = S_POS[17 - k]; let dx = (k % 2 ? 1.8 : -1.8), dz = k <= 7 ? -2.6 : k >= 10 ? 2.6 : 0; if (k === 8 || k === 9) dx = k === 8 ? 2.4 : -2.4; addP('B', k, false, o[0] + dx, o[1] + dz, +1); }
roster.forEach((p, i) => { p.skin = SKINS[(p.n * 7 + (p.side === 'B' ? 3 : 0)) % SKINS.length]; p.hair = HAIRS[(p.n * 5 + i) % HAIRS.length];
  p.hd = { ax: 0, ay: 0, hx: 0, hy: 0, has: false, spd: 0, lastX: 0, lastY: 0 }; });
const store = new Map(); // id -> {x,y}  THE source of tactical coordinates
const startPos = new Map(); // id -> start (the same role as the shell's startPositionByTokenId)
roster.forEach((p) => { store.set(p.id, { x: p.x0, y: p.y0 }); startPos.set(p.id, { x: p.x0, y: p.y0 }); });
let writes = { engine: 0, flat: 0, goal: 0, undo: 0 }; // who wrote (diagnostics only)
function setPos(id, pos, src) { const c = store.get(id); c.x = pos.x; c.y = pos.y; writes[src] = (writes[src] || 0) + 1; dirty = true; }

// ------------------------------------------------------------ routes (normalised, route[0] is the start — exactly the shell's convention)
const ROUTES = { // waypoint OFFSETS from each player's start (normalised units); route[0] is the start itself — the shell's convention
  A11: [[6, -8], [14, -18], [20, -28], [18, -36]], A9: [[10, -6], [22, -14], [30, -26], [24, -38]], A12: [[10, -8], [16, -20], [10, -30]], A10: [[14, 0], [24, -6], [30, -16]], A13: [[-4, 8], [-10, 16]],
  A8: [[4, -10], [-6, -20], [4, -30]], A14: [[-6, -10], [2, -24]], B3: [[6, -8], [10, -18]], B4: [[-8, -4], [-16, -12]], B5: [[14, 0], [20, -8]], B6: [[4, 10], [10, 20]],
};
const META = { A13: { delayMs: 600 }, B6: { delayMs: 300 }, A14: { triggeredBy: 'A12' } };
const routes = new Map(), meta = new Map(), cl = (v) => Math.max(0, Math.min(100, v));
for (const [id, offs] of Object.entries(ROUTES)) { const p = byId.get(id); routes.set(id, [{ x: p.x0, y: p.y0 }, ...offs.map(([dx, dy]) => ({ x: cl(p.x0 + dx), y: cl(p.y0 + dy) }))]); }
for (const [id, m] of Object.entries(META)) meta.set(id, m);
const sampledRoute = new Map([...routes].map(([id, r]) => [id, sampleRoutePoints(r)]));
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


// ------------------------------------------------------------ scene: flat board (left/top) + Goal View (right/bottom), one Pixi app, both read the SAME store
const flatRoot = new Container(), flatPitch = new Graphics(), flatTokens = new Container(), flatDbg = new Graphics();
flatRoot.addChild(flatPitch, flatTokens, flatDbg);
const gvRoot = new Container(), gvMask = new Graphics(), pitchLayer = new Container(), goalG = new Graphics(), routeG = new Graphics(), playersLayer = new Container(), dbgG = new Graphics();
playersLayer.sortableChildren = true;
const sky = (() => { const c = document.createElement('canvas'); c.width = 4; c.height = 256; const g = c.getContext('2d'), gr = g.createLinearGradient(0, 0, 0, 256); gr.addColorStop(0, '#0b1712'); gr.addColorStop(1, '#25392e'); g.fillStyle = gr; g.fillRect(0, 0, 4, 256); return new Sprite(Texture.from(c)); })();
gvRoot.addChild(sky, pitchLayer, goalG, routeG, playersLayer, dbgG, gvMask); gvRoot.mask = gvMask;
app.stage.addChild(flatRoot, gvRoot);
const refreshDiag = () => {};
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
uniform vec3 uP; uniform vec3 uS; uniform vec3 uSh; uniform vec3 uSo; uniform vec3 uG; uniform float uNum;
void main(){ vec4 b = texture(uBeauty, vUV); if (b.a < 0.003) { finalColor = vec4(0.0); return; }
  vec3 base = b.rgb / b.a; vec3 c = base; vec4 m = texture(uMask, vUV); float id = floor(m.r * 255.0 + 0.5); vec3 t = vec3(-1.0);
  if (id == 1.0 || id == 6.0) t = uP; else if (id == 2.0) t = uS; else if (id == 3.0) t = uSh; else if (id == 4.0) t = uSo; else if (id == 5.0) t = uG; else if (id == 7.0) t = vSkin; else if (id == 8.0) t = vHair;
  if (t.x >= 0.0) c = min(base * t / 0.86, vec3(1.0));
  if (id == 6.0) { vec4 a = texture(uAtlas, vCell.xy + vec2(m.g, 1.0 - m.b) * vCell.zw); float shade = min(1.1, dot(base, vec3(0.3, 0.59, 0.11)) / 0.86); c = mix(c, a.rgb / max(a.a, 0.001) * shade, a.a * uNum); }
  finalColor = vec4(c * b.a, b.a); }`;
const v3 = (hx) => hexRgb(hx).map((x) => x / 255);
function getShader(team, kind, e, pat) {
  const sk = `${team}|${kind}|${e}|${pat}`, h = shaders.get(sk); if (h) return h.shader;
  const bk = `${kind}|${e}|beauty`, mk = `${kind}|${e}|mask|${pat}`, B = tex.get(bk), M = tex.get(mk), N = numTex[team]; if (!B || !M || !N) return null;
  const k = S.kits[team], u = (hx) => ({ value: v3(hx), type: 'vec3<f32>' });
  const shader = Shader.from({ gl: { vertex: VERT, fragment: FRAG }, resources: { uBeauty: B.texture.source, uMask: M.texture.source, uAtlas: N.texture.source, tint: { uP: u(k.primary), uS: u(k.secondary), uSh: u(k.shorts), uSo: u(k.socks), uG: u(k.gloves), uNum: { value: S.numbers ? 1 : 0, type: 'f32' } } } });
  shaders.set(sk, { shader, deps: new Set([bk, mk]) }); return shader;
}
function invalidateTeamShaders(team) { for (const [sk, s] of [...shaders]) if (sk.startsWith(team + '|')) { s.shader.destroy(); shaders.delete(sk); } }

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
  const at = manifest.atlases[`${kind}_e${chosen}`], fr_ = at.frames[yi], s = (pxPerM / PPM) * scale * (S.hlaw === "smooth" ? hkOf(kind, fr_[5], E) : 1);
  const left = foot.x + (fr_[4] - AX * F) * s, top = foot.y + (fr_[5] - AY * F) * s;
  writeQuad(mesh, left, top, fr_[2] * s, fr_[3] * s, fr_, at, p, p.n); mesh.shader = shader; mesh.visible = true;
  usedKeys.add(`${kind}|${chosen}|beauty`); usedKeys.add(`${kind}|${chosen}|mask|${pat}`); return { ok: true, yi, topPx: top, left, s, fr4: fr_[4], fr5: fr_[5], spriteH: 1.8 * PPM * Math.cos(ELEVS[chosen] * Math.PI / 180) * s, elev: ELEVS[chosen], wantElev: ELEVS[order[0]] };
}


// ------------------------------------------------------------ layout
let gv = { x: 0, y: 0, w: 100, h: 100 }, flat = { x: 0, y: 0, w: 100, h: 100 }, fp = { x0: 0, y0: 0, s: 1 }; // fp: pitch origin (panel-local) + px per normalised-x unit
function layout() {
  const W = app.screen.width, H = app.screen.height, split = S.layout === 'split';
  flatRoot.visible = split;
  if (!split) { flat = { x: 0, y: 0, w: 0, h: 0 }; gv = { x: 0, y: 0, w: W, h: H }; }
  else if (W > H * 1.05) { const fw = Math.round(W * 0.3); flat = { x: 0, y: 0, w: fw, h: H }; gv = { x: fw, y: 0, w: W - fw, h: H }; }
  else { const fh = Math.round(H * 0.36); flat = { x: 0, y: 0, w: W, h: fh }; gv = { x: 0, y: fh, w: W, h: H - fh }; }
  gvRoot.position.set(gv.x, gv.y); gvMask.clear().rect(0, 0, gv.w, gv.h).fill(0xffffff);
  if (!split) return;
  const land = W > H * 1.05, pad = land ? [10, 40, 70, 10] : [10, 38, 8, 10];
  const s = Math.min((flat.w - pad[0] - pad[3]) / 100, (flat.h - pad[1] - pad[2]) / 160);
  fp = { s, x0: flat.x + (flat.w - 100 * s) / 2, y0: flat.y + pad[1] + (flat.h - pad[1] - pad[2] - 160 * s) / 2 };
  drawFlatPitch(); buildFlatTokens();
}
const flatPx = (x, y) => ({ x: fp.x0 + x * fp.s, y: fp.y0 + y * 1.6 * fp.s });
const flatInv = (px, py) => ({ x: (px - fp.x0) / fp.s, y: (py - fp.y0) / (1.6 * fp.s) });
function drawFlatPitch() {
  const g = flatPitch; g.clear(); g.rect(flat.x, flat.y, flat.w, flat.h).fill(0x0e1b15);
  for (let i = 0; i < 10; i++) g.rect(fp.x0, fp.y0 + i * 16 * fp.s, 100 * fp.s, 16 * fp.s).fill(i & 1 ? 0x5c7743 : 0x66814a);
  const L = (x0, y0, x1, y1) => g.moveTo(fp.x0 + x0 * fp.s, fp.y0 + y0 * fp.s).lineTo(fp.x0 + x1 * fp.s, fp.y0 + y1 * fp.s).stroke({ color: 0xf4f7f4, width: Math.max(1, 0.6 * fp.s), alpha: 0.85 });
  g.rect(fp.x0, fp.y0, 100 * fp.s, 160 * fp.s).stroke({ color: 0xf4f7f4, width: Math.max(1, 0.6 * fp.s), alpha: 0.9 });
  for (const b of [13, 20, 45, 65]) for (const sd of [-1, 1]) { const bb = 80 + sd * (80 - b * U_ALONG); L(0, bb, 100, bb); } L(0, 80, 100, 80);
  for (const e of [0, 160]) { const d = e ? -1 : 1; g.rect(fp.x0 + 36 * fp.s, fp.y0 + (e ? 160 - 13 * 1.07 : 0) * fp.s, 28 * fp.s, 13 * 1.07 * fp.s).stroke({ color: 0xf4f7f4, width: Math.max(1, 0.5 * fp.s), alpha: 0.85 }); }
  const t = flatLabel; if (t) { t.position.set(flat.x + 8, flat.y + 8); }
}
let flatLabel = null;
const flatTok = new Map(); // id -> {token, shadow}
function kitStyleFor(p) { const k = S.kits[p.team]; return { teamColor: p.side === 'A' ? 'green' : 'blue', style: { primaryColor: hexInt(k.primary), secondaryColor: hexInt(k.secondary), textColor: hexInt(k.num), goalkeeper: p.gk }, kitPattern: k.pattern === 'hoops' ? 'hoops' : 'plain', kitPatternColor: hexInt(k.secondary) }; }
function buildFlatTokens() {
  for (const { token, shadow } of flatTok.values()) { token.destroy({ children: true }); shadow.destroy(); } flatTok.clear(); flatTokens.removeChildren();
  const discPx = Math.max(10.5, Math.min(0.026 * 160 * fp.s, 17)), k = discPx / 3.88; flat.discPx = discPx;
  for (const p of roster) { const ks = kitStyleFor(p), r = createVisionV3PlayerToken({ label: String(p.n), ...ks, radius: 3.66, artScale: 4 }); r.token.eventMode = 'none'; r.token.scale.set(k); r.shadow.scale.set(k); r.shadow.alpha = 0.5; flatTokens.addChild(r.shadow, r.token); flatTok.set(p.id, r); }
  if (flatLabel) { flatLabel.destroy(); } flatLabel = new Text({ text: 'Tactical board · Vision V3 tokens', style: { fill: 0xe2e8f0, fontSize: 11, fontWeight: '700', fontFamily: 'Arial' } }); flatLabel.alpha = 0.85; flatRoot.addChild(flatLabel); flatLabel.position.set(flat.x + 8, flat.y + 8);
}
function updateFlat() {
  flatDbg.clear(); if (!flatRoot.visible) return; drawRoutesFlat();
  for (const p of roster) { const t = flatTok.get(p.id); if (!t) continue; const c = store.get(p.id), q = flatPx(c.x, c.y); t.token.position.set(q.x, q.y); t.shadow.position.set(q.x, q.y);
    if (p.id === S.selected) flatDbg.circle(q.x, q.y, flat.discPx + 3.5).stroke({ color: 0xfacc15, width: 2 });
    if (S.debug && p.hd.has) { const r = flat.discPx, a = Math.atan2(p.hd.hy, p.hd.hx), x1 = q.x + Math.cos(a) * r * 2.3, y1 = q.y + Math.sin(a) * r * 2.3; arrow(flatDbg, q.x + Math.cos(a) * r * 1.05, q.y + Math.sin(a) * r * 1.05, x1, y1, 0x38bdf8); } }
}
function arrow(g, x0, y0, x1, y1, col) { const a = Math.atan2(y1 - y0, x1 - x0), h = 5; g.moveTo(x0, y0).lineTo(x1, y1).stroke({ color: col, width: 2, alpha: 0.95 }); g.poly([x1, y1, x1 - Math.cos(a - 0.45) * h * 1.6, y1 - Math.sin(a - 0.45) * h * 1.6, x1 - Math.cos(a + 0.45) * h * 1.6, y1 - Math.sin(a + 0.45) * h * 1.6]).fill({ color: col }); }

// ------------------------------------------------------------ camera wrapper (panel-local; production projection maths unmodified)
const PRESETS = {
  full: { label: 'Full', camera: DEFAULT_GOAL_VIEW_CAMERA, yaw: 0, elev: null, zoom: 1, focus: () => true },
  half: { label: 'Half', camera: { heightUnits: 90, distanceBehindUnits: 70, lookAtUnits: 118, nearCropUnits: 30 }, yaw: 0, elev: null, zoom: 1.9, focus: (p) => zOf(p) >= -16 },
  behind: { label: 'Behind', camera: { heightUnits: 22, distanceBehindUnits: 40, lookAtUnits: 30, nearCropUnits: 30 }, yaw: 0, elev: null, zoom: 1, focus: () => true, anchorY: 0.7 },
  elev: { label: 'Elevated', camera: DEFAULT_GOAL_VIEW_CAMERA, yaw: -34, elev: 48, zoom: 1, focus: (p) => store.get(p.id).y <= 72, portrait: { yaw: -12, elev: 50 } },
  diag: { label: 'Diagonal', camera: DEFAULT_GOAL_VIEW_CAMERA, yaw: -34, elev: 26, zoom: 1, focus: (p) => store.get(p.id).y <= 72 },
};
const zOf = (p) => (store.get(p.id).y * 1.6 - 80) / U_ALONG;
const FIT_REF = 2.4; // framing is computed for a fixed reference player size so changing Size never moves the camera
let fit = null, proj = null, inv = null;
const screenWH = () => [gv.w, gv.h];
const orbitObj = () => ({ yawDeg: S.yaw, elevationDeg: S.elev, zoom: S.baseZoom });
function baseProj() { const [W, H] = screenWH(); return createGoalViewProjection(PRESETS[S.preset].camera, { width: W, height: H }, { orbit: orbitObj() }); }
const portraitNow = () => gv.h > gv.w * 1.05;
const kCapFor = (hsBase, H) => (hsBase.length ? (S.maxFrac * H) / (median(hsBase) * 3.0 / FIT_REF) : 8); // framing never makes Large taller than maxFrac of the viewport (independent of the chosen Size)
function applyPreset(name, ov = {}) {
  S.preset = name; const P = PRESETS[name], pv = portraitNow() && P.portrait ? P.portrait : {};
  const pf = S.fitMode === 'pitch' && portraitNow() ? { yaw: -12, elev: 62 } : {}; // portrait Fit Pitch: steeper, near end-on view so the long pitch fills the tall viewport
  S.yaw = ov.yaw ?? pf.yaw ?? pv.yaw ?? P.yaw; S.elev = ov.elev ?? pf.elev ?? pv.elev ?? P.elev; S.baseZoom = P.zoom; S.uz = 1;
  const [W, H] = screenWH(), base = baseProj(), pad = S.layout === 'goal' ? [14, 12, 66, 14] : [16, 36, 72, 16];
  let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9, ca = 0, cb = 0, cn = 0; const hs = [];
  const grow = (px, py) => { x0 = Math.min(x0, px); x1 = Math.max(x1, px); y0 = Math.min(y0, py); y1 = Math.max(y1, py); };
  if (S.fitMode === 'pitch') { // Fit Pitch: whole pitch (+ goal posts) always inside the frame
    for (let a = 0; a <= 100; a += 10) for (const b of [0, 160]) { const f = base.project(a, b, 0); if (f) grow(f.x, f.y); }
    for (let b = 0; b <= 160; b += 10) for (const a of [0, 100]) { const f = base.project(a, b, 0); if (f) grow(f.x, f.y); }
    for (const end of ['far', 'near']) { const G = buildGoalGeometry(end); for (const sg of [...G.uprights, G.crossbar]) for (const q of [sg.from, sg.to]) { const f = base.project(q[0], q[1], q[2]); if (f) grow(f.x, f.y); } }
    ca = 50; cb = 80; cn = 1;
  } else {
    const sc = SCENES[S.scene], act = S.fitMode === 'action' && sc.action ? new Set(sc.action) : null, inFocus = (p) => (act ? act.has(p.id) : S.scene === 'default' ? P.focus(p) : true);
    for (const p of roster) { if (!inFocus(p)) continue; const c0 = store.get(p.id), a = c0.x, b = c0.y * 1.6, f = base.project(a, b, 0), h = base.project(a, b, 1.85 * U_PER_M * FIT_REF), hw = 0.42 * base.cameraGroundScale(a, b).across * U_ACROSS * FIT_REF; if (!f || !h) continue;
      grow(f.x - hw, f.y); grow(f.x + hw, h.y); grow(h.x - hw, h.y); grow(h.x + hw, f.y); hs.push(Math.abs(f.y - h.y)); ca += a; cb += b; cn++; }
  }
  const kCap = S.fitMode === 'pitch' ? 8 : Math.min(S.fitMode === 'action' ? 6 : 4, kCapFor(hs, H));
  const k = Math.min(kCap, (W - pad[0] - pad[3]) / (x1 - x0), (H - pad[1] - pad[2]) / (y1 - y0)), tx = (W - (x1 - x0) * k) / 2 - x0 * k, ty = pad[1] + ((H - pad[1] - pad[2]) - (y1 - y0) * k) * (P.anchorY ?? 0.5) - y0 * k;
  const C0 = { a: ca / cn, b: cb / cn }, p0 = base.project(C0.a, C0.b, 0); fit = { k, C0, S0: { x: p0.x * k + tx, y: p0.y * k + ty } }; dirty = true;
}
let zoomCapNow = 3;
function zoomCap() { const hs = roster.filter((p) => p.sh > 0 && p.sx != null).map((p) => p.sh / Math.max(0.05, S.uz)); if (hs.length < 3) return 3; return Math.max(1, Math.min(6, (0.5 * gv.h) / median(hs))); } // user zoom: median sprite never above 50% of the viewport height
function makeProj() {
  const base = baseProj(), p0 = base.project(fit.C0.a, fit.C0.b, 0), K = fit.k * S.uz;
  const M = (p) => (p ? { ...p, x: fit.S0.x + (p.x - p0.x) * K, y: fit.S0.y + (p.y - p0.y) * K } : p), gsw = (fn) => (a, b) => { const g = fn(a, b); return { ...g, across: g.across * K, along: g.along * K }; };
  return { project: (a, b, h = 0) => M(base.project(a, b, h)), groundScale: gsw(base.groundScale), cameraGroundScale: gsw(base.cameraGroundScale), depthOf: base.depthOf, yawRad: base.yawRad };
}

// ------------------------------------------------------------ INVERSE ground projection (screen → board a,b): 4-point homography fitted to the live projection
function solve8(A, b) { const n = 8; for (let i = 0; i < n; i++) { let m = i; for (let r = i + 1; r < n; r++) if (Math.abs(A[r][i]) > Math.abs(A[m][i])) m = r; if (Math.abs(A[m][i]) < 1e-12) return null; [A[i], A[m]] = [A[m], A[i]]; [b[i], b[m]] = [b[m], b[i]];
    for (let r = i + 1; r < n; r++) { const f = A[r][i] / A[i][i]; for (let c = i; c < n; c++) A[r][c] -= f * A[i][c]; b[r] -= f * b[i]; } }
  const x = new Array(n); for (let i = n - 1; i >= 0; i--) { let s = b[i]; for (let c = i + 1; c < n; c++) s -= A[i][c] * x[c]; x[i] = s / A[i][i]; } return x; }
const REFS = [[[10, 20], [90, 20], [90, 140], [10, 140]], [[25, 40], [75, 40], [75, 120], [25, 120]], [[40, 60], [60, 60], [60, 100], [40, 100]], [[20, 70], [80, 70], [80, 150], [20, 150]], [[30, 90], [70, 90], [70, 130], [30, 130]], [[35, 100], [65, 100], [65, 125], [35, 125]], [[35, 30], [65, 30], [65, 60], [35, 60]]];
function adaptiveRef(pj) { // fallback: pick 4 well-spread, projectable ground points (screen-space extremes) when the fixed quads fall outside the view frustum
  const pts = []; for (let a = 10; a <= 90; a += 20) for (let b = 10; b <= 150; b += 10) { const s = pj.project(a, b, 0); if (s) pts.push({ a, b, x: s.x, y: s.y }); } if (pts.length < 4) return null;
  const ext = (f) => pts.reduce((m, q) => (f(q) > f(m) ? q : m), pts[0]); const q = [ext((p) => -p.x - p.y), ext((p) => p.x - p.y), ext((p) => p.x + p.y), ext((p) => -p.x + p.y)]; return q.map((p) => [p.a, p.b]);
}
function groundInverse(pj) { // the first reference quad whose fitted homography reproduces independent probe points
  const ad = adaptiveRef(pj); for (const ref of ad ? [...REFS, ad] : REFS) { const sc = ref.map(([a, b]) => pj.project(a, b, 0)); if (sc.some((s) => !s)) continue;
    const A = [], B = []; for (let i = 0; i < 4; i++) { const { x, y } = sc[i], [u, v] = ref[i]; A.push([x, y, 1, 0, 0, 0, -u * x, -u * y]); B.push(u); A.push([0, 0, 0, x, y, 1, -v * x, -v * y]); B.push(v); }
    const h = solve8(A, B); if (!h) continue;
    const cxm = (sc[0].x + sc[2].x) / 2, cym = (sc[0].y + sc[2].y) / 2, sg = Math.sign(h[6] * cxm + h[7] * cym + 1) || 1; // h33=1 normalisation may flip the sign of w
    const fn = (x, y) => { const w = sg * (h[6] * x + h[7] * y + 1); if (!(w > 1e-9)) return null; return { a: sg * (h[0] * x + h[1] * y + h[2]) / w, b: sg * (h[3] * x + h[4] * y + h[5]) / w }; };
    let good = true; for (const [a, b] of [[50, 50], [50, 90], [30, 120], [70, 30]]) { const s = pj.project(a, b, 0); if (!s) continue; const g = fn(s.x, s.y); if (!g || Math.hypot(g.a - a, g.b - b) > 1e-3) { good = false; break; } }
    if (good) return fn; }
  return null;
}

// ------------------------------------------------------------ view-side facing + gait (NO new saved data; derived from consecutive positions of the SAME store)
const GATE = 0.9, TAU = 140; // normalised units of travel before a heading sample is taken; smoothing time-constant (ms)
const GAIT = [['idle', 1.5], ['walk', 7], ['jog', 14], ['run', 1e9]]; // normalised units / s (NOT metres: playback is time-compressed)
const gaitOf = (v) => GAIT.find(([, t]) => v < t)[0];
function track(p, dt, now) {
  const c = store.get(p.id), h = p.hd; if (!h.init) { h.init = true; h.ax = h.lastX = c.x; h.ay = h.lastY = c.y; h.tg = now; }
  if (dt > 0) { const inst = Math.hypot(c.x - h.lastX, c.y - h.lastY) / (dt / 1000), k = 1 - Math.exp(-dt / 180); h.spd += (inst - h.spd) * k; } h.lastX = c.x; h.lastY = c.y;
  const dx = c.x - h.ax, dy = (c.y - h.ay) * 1.6, d = Math.hypot(dx, dy);
  if (d >= GATE) { const ux = dx / d, uy = dy / d; if (!h.has) { h.hx = ux; h.hy = uy; h.has = true; } else { const k = 1 - Math.exp(-(now - h.tg) / TAU); h.hx += (ux - h.hx) * k; h.hy += (uy - h.hy) * k; const m = Math.hypot(h.hx, h.hy) || 1; h.hx /= m; h.hy /= m; } h.ax = c.x; h.ay = c.y; h.tg = now; }
}
function clearHeadings() { for (const p of roster) { const c = store.get(p.id), h = p.hd; h.has = false; h.init = true; h.ax = h.lastX = c.x; h.ay = h.lastY = c.y; h.spd = 0; } }

// ------------------------------------------------------------ Goal View update (sprites read the store; nothing else)
// ------------------------------------------------------------ movement arrows (the routes themselves are untouched; this only draws/hides their picture)
const ARROW_COL = { A: 0xfde047, B: 0x7dd3fc };
const playingFade = () => (playState.isPlaying || playState.isPaused ? 0.5 : 0.92);
function routeGeom(id) { const r = sampledRoute.get(id); if (!r || r.length < 2) return null; const pts = r.map((q) => [q.x, q.y * 1.6]), n = pts.length, [px, py] = pts[n - 1]; let [qx, qy] = pts[n - 2]; for (let i = n - 3; i >= 0 && Math.hypot(px - qx, py - qy) < 1.2; i--) [qx, qy] = pts[i]; const d = Math.hypot(px - qx, py - qy) || 1, ux = (px - qx) / d, uy = (py - qy) / d; return { pts, head: [[px, py], [px - ux * 3.4 - uy * 1.7, py - uy * 3.4 + ux * 1.7], [px - ux * 3.4 + uy * 1.7, py - uy * 3.4 - ux * 1.7]], base: [px - ux * 3.0, py - uy * 3.0] }; }
function drawRoutesGV() {
  routeG.clear(); if (!S.arrows || !proj) return; const alpha = playingFade();
  for (const [id] of sampledRoute) { const g = routeGeom(id); if (!g) continue; const col = ARROW_COL[byId.get(id).side]; const sp = g.pts.map(([a, b]) => proj.project(a, b, 0)); if (sp.some((q) => !q)) continue; const mid = g.pts[g.pts.length >> 1], w = Math.max(1.6, 0.5 * proj.groundScale(mid[0], mid[1]).across);
    const poly = (extra) => { routeG.moveTo(sp[0].x, sp[0].y); for (let i = 1; i < sp.length; i++) routeG.lineTo(sp[i].x, sp[i].y); if (extra) routeG.lineTo(extra.x, extra.y); };
    const hd = g.head.map(([a, b]) => proj.project(a, b, 0)); if (hd.some((q) => !q)) continue;
    poly(); routeG.stroke({ color: 0x0b1428, width: w + 2.2, alpha: alpha * 0.45, cap: 'round', join: 'round' }); poly(); routeG.stroke({ color: col, width: w, alpha, cap: 'round', join: 'round' });
    routeG.poly(hd.flatMap((q) => [q.x, q.y])).fill({ color: col, alpha }).stroke({ color: 0x0b1428, width: 1.2, alpha: alpha * 0.5 }); }
}
function drawRoutesFlat() { if (!S.arrows0 && false) return; const alpha = playingFade(); for (const [id] of sampledRoute) { const g = routeGeom(id); if (!g) continue; const col = ARROW_COL[byId.get(id).side], P = (a, b) => ({ x: fp.x0 + a * fp.s, y: fp.y0 + b * fp.s }), sp = g.pts.map(([a, b]) => P(a, b)), w = Math.max(1.5, 0.55 * fp.s);
    flatDbg.moveTo(sp[0].x, sp[0].y); for (let i = 1; i < sp.length; i++) flatDbg.lineTo(sp[i].x, sp[i].y); flatDbg.stroke({ color: col, width: w, alpha, cap: 'round', join: 'round' });
    const hd = g.head.map(([a, b]) => P(a, b)); flatDbg.poly(hd.flatMap((q) => [q.x, q.y])).fill({ color: col, alpha }); } }

// ------------------------------------------------------------ presentation scaling (all continuous in the camera — no steps)
const hBin = {}; for (const kind of ['out', 'gk']) { hBin[kind] = manifest.ELEV_H || ELEVS.map((_, e) => { const fr = manifest.atlases[`${kind}_e${e}`].frames.map((f) => AY * F - f[5]).sort((a, b) => a - b); return fr[fr.length >> 1]; }); }
const Tlaw = (Edeg) => 0.5 + 0.5 * Math.cos(Edeg * Math.PI / 180); // presentation height law: gentler than the physical cos(E) foreshortening
function hkOf(kind, fr5, Edeg) { const Ec = Math.max(ELEVS[0], Math.min(90, Edeg)); return (hBin[kind][0] * Tlaw(Ec) / Tlaw(ELEVS[0])) / (AY * F - fr5); } // per-FRAME: drawn head-to-foot height follows the continuous law, so neither elevation-bin switches nor yaw-frame switches change a player's size
const median = (a) => { const s = [...a].sort((x, y) => x - y); return s[s.length >> 1]; };
const ADAPT = { target: 56, kmax: 1.6 }; // px
function adaptiveTarget() { if (S.scaleMode !== 'adaptive') return 1; const hs = roster.filter((p) => p.sh0 > 0).map((p) => p.sh0); if (hs.length < 4) return 1; return Math.max(1, Math.min(ADAPT.kmax, ADAPT.target / median(hs))); }
let lastUsed = new Set(), lastStats = {};
function updateGV(now) {
  const [W, H] = screenWH(); proj = makeProj(); inv = groundInverse(proj); sky.width = W; sky.height = H;
  let ok = false; for (const pm of pitchTexByM) { const Pp = (a, b) => proj.project(a, b, 0), tl = Pp(pm.a0, pm.b0), tr = Pp(pm.a1, pm.b0), br = Pp(pm.a1, pm.b1), bl = Pp(pm.a0, pm.b1); if (tl && tr && br && bl) { pitchMesh.texture = pm.texture; pitchMesh.setCorners(tl.x, tl.y, tr.x, tr.y, br.x, br.y, bl.x, bl.y); ok = true; break; } } pitchMesh.visible = ok;
  goalG.clear(); const toS = (q) => proj.project(q[0], q[1], q[2]);
  for (const end of ['far', 'near']) { const G = buildGoalGeometry(end);
    for (const panel of G.netPanels) { const pts = panel.map(toS); if (pts.some((q) => !q)) continue; goalG.poly(pts.flatMap((q) => [q.x, q.y])).fill({ color: 0xffffff, alpha: 0.07 }); }
    for (const s of G.netLines) { const a = toS(s.from), b = toS(s.to); if (a && b) goalG.moveTo(a.x, a.y).lineTo(b.x, b.y).stroke({ color: 0xffffff, width: 0.7, alpha: 0.25 }); }
    const gs = proj.groundScale(50, end === 'near' ? 158 : 2), k = Math.max(1.5, gs.across * 0.35);
    for (const s of [...G.uprights, G.crossbar]) { const a = toS(s.from), b = toS(s.to); if (a && b) goalG.moveTo(a.x, a.y).lineTo(b.x, b.y).stroke({ color: 0xf5f7f5, width: k, alpha: 1 }); } }
  drawRoutesGV(); dbgG.clear(); const usedKeys = new Set(); let drawn = 0; const kT = adaptiveTarget(), dtk = now - (updateGV.t || now); updateGV.t = now; S.kUsed += (kT - S.kUsed) * (S.smoothK === false ? 1 : 1 - Math.exp(-dtk / 140)); if (Math.abs(kT - S.kUsed) > 0.002) dirty = true; const eff = S.scale * S.kUsed;
  for (const p of roster) {
    const c = store.get(p.id); p.a = c.x; p.b = c.y * 1.6; const h = p.hd;
    if (S.facing === 'movement' && h.has) { p.fa = h.hx; p.fb = h.hy; p.fsrc = 'movement'; } else { p.fa = 0; p.fb = p.attack; p.fsrc = 'attack'; }
    const foot = proj.project(p.a, p.b, 0); if (!foot) { p.mesh.visible = false; p.sx = null; continue; }
    const gs = proj.cameraGroundScale(p.a, p.b), pxPerM = gs.across * U_ACROSS, depth = proj.depthOf(p.a, p.b);
    const r = placePlayer(p.mesh, p, foot, pxPerM, gs.along / gs.across, proj.yawRad, eff, now, usedKeys);
    p.sx = foot.x; p.sy = foot.y; p.sw = 0.62 * pxPerM * eff; p.sh = r.ok ? (p.sy - r.topPx) : 1.8 * pxPerM * eff; p.sh0 = p.sh / S.kUsed; p.z = depth; p.pr = r.ok ? r : null; p.yi = r.ok ? r.yi : -1; if (r.ok) { drawn++; p.mesh.zIndex = depth; }
    if (p.id === S.selected) { const rx = gs.across * 1.6, ry = gs.along * 1.6; dbgG.ellipse(foot.x, foot.y, rx, Math.max(2, ry)).stroke({ color: 0xfacc15, width: 2 }); }
    if (S.debug && h.has) { const q = proj.project(p.a + h.hx * 5, p.b + h.hy * 5, 0); if (q) arrow(dbgG, foot.x, foot.y, q.x, q.y, 0x38bdf8); }
  }
  lastUsed = usedKeys; lastStats = { drawn };
}
const lastUsedKeep = () => { const now = performance.now(); for (const k of lastUsed) { const t = tex.get(k); if (t) t.last = now; } };
setInterval(() => { if (S.autoRelease) { lastUsedKeep(); releaseUnused(S.releaseMs); } }, 2000);

// ------------------------------------------------------------ movement engine: the PRODUCTION orchestrator, unmodified, writing into the one store
let playState = { isPlaying: false, isPaused: false };
const orch = createPlaybackOrchestrator('normal', {
  onPlaybackReset: (id, pos) => { setPos(id, pos, 'engine'); const h = byId.get(id).hd; h.has = false; h.init = false; h.spd = 0; },
  onTokenStep: (id, pos) => setPos(id, pos, 'engine'),
  onStateChange: (s) => { playState = s; syncUI(); },
  getTokens: () => roster.map((p) => ({ id: p.id, position: store.get(p.id) })),
  getRoute: (id) => routes.get(id) ?? null, getRouteMeta: (id) => meta.get(id) ?? null, getStartPosition: (id) => startPos.get(id) ?? null,
  getPassEvents: () => [], onPassStart() {}, getShotEvents: () => [], onShotStart() {},
});
function doReset() { orch.stop(); for (const p of roster) { const s = startPos.get(p.id); setPos(p.id, s, 'engine'); } clearHeadings(); hist.length = 0; redo.length = 0; dirty = true; syncUI(); }

// ------------------------------------------------------------ saved-board protection (lab model): edits are session-only until Save; schema never changes
const boardOf = () => ({ version: 1, tokens: roster.map((p) => ({ id: p.id, number: p.n, team: p.side, x: +store.get(p.id).x.toFixed(3), y: +store.get(p.id).y.toFixed(3) })) });
let savedJson = JSON.stringify(boardOf());
const keysOf = (o) => JSON.stringify(Object.keys(o).sort()) + JSON.stringify(Object.keys(o.tokens[0]).sort());
function savedStatus() { const s = JSON.parse(savedJson), w = boardOf(); let n = 0; w.tokens.forEach((t, i) => { if (Math.abs(t.x - s.tokens[i].x) > 0.002 || Math.abs(t.y - s.tokens[i].y) > 0.002) n++; }); return { changed: n, schemaSame: keysOf(s) === keysOf(w) }; }
const hist = [], redo = [];

// ------------------------------------------------------------ hit-testing + pointer routing
const clampN = (v) => Math.max(0, Math.min(100, v));
function pickGV(px, py, strat = 'depth') { // px,py: GV-panel-local. Upright silhouette box, min 48px touch target (production token touch hit = 48px).
  let best = null;
  for (const p of roster) { if (p.sx == null) continue; const hw = Math.max(p.sw / 2, 24), top = p.sy - Math.max(p.sh, 48), bot = p.sy + 6;
    if (px >= p.sx - hw && px <= p.sx + hw && py >= top && py <= bot) { const d = Math.hypot(px - p.sx, py - (p.sy - p.sh * 0.45)); const better = !best || (strat === 'nearest' ? d < best.d : (p.z > best.p.z || (p.z === best.p.z && d < best.d))); if (better) best = { p, d }; } }
  return best && best.p;
}
function pickFlat(px, py) { let best = null; const R = Math.max(24, (flat.discPx || 10) + 4); for (const p of roster) { const c = store.get(p.id), q = flatPx(c.x, c.y), d = Math.hypot(px - q.x, py - q.y); if (d <= R && (!best || d < best.d)) best = { p, d }; } return best && best.p; }
const cv = () => { const r = app.canvas.getBoundingClientRect(); return (e) => ({ x: e.clientX - r.left, y: e.clientY - r.top }); };
const inRect = (q, r) => q.x >= r.x && q.x < r.x + r.w && q.y >= r.y && q.y < r.y + r.h;
let drag = null, lastReject = 0, toastT = 0;
const toast = (t) => { const el = $('#toast'); el.textContent = t; el.hidden = false; clearTimeout(toastT); toastT = setTimeout(() => (el.hidden = true), 1600); };
function commit(id, x, y, src) { setPos(id, { x: clampN(x), y: clampN(y) }, src); }
const ptrs = new Map(); let og = IDLE_ORBIT_GESTURE, pinch = null, gvPtr = null;
const stageEl2 = $('#stage');
stageEl2.addEventListener('pointerdown', (e) => {
  const q = cv()(e); stageEl2.setPointerCapture(e.pointerId); ptrs.set(e.pointerId, q);
  if (inRect(q, flat) && ptrs.size === 1) { const p = pickFlat(q.x, q.y); if (p) { S.selected = p.id; if (orch.isLocked() || playState.isPlaying || playState.isPaused) { toast('Locked while playing or paused (same as Tactical Slate)'); dirty = true; return; } const c = store.get(p.id), f = flatPx(c.x, c.y); drag = { id: p.id, panel: 'flat', ox: f.x - q.x, oy: f.y - q.y, from: { ...c }, moved: false, pid: e.pointerId }; dirty = true; } return; }
  if (inRect(q, gv)) { const l = { x: q.x - gv.x, y: q.y - gv.y }; gvPtr = e.pointerId;
    if (ptrs.size === 1) { const p = pickGV(l.x, l.y); if (p) { S.selected = p.id; dirty = true; if (orch.isLocked() || playState.isPlaying || playState.isPaused) { toast('Locked while playing or paused (same as Tactical Slate)'); return; } const c = store.get(p.id); drag = { id: p.id, panel: 'gv', ox: p.sx - l.x, oy: p.sy - l.y, from: { ...c }, moved: false, pid: e.pointerId }; return; } }
    if (ptrs.size === 1) og = orbitGestureDown(IDLE_ORBIT_GESTURE, { id: e.pointerId, x: e.clientX, y: e.clientY }, orbitObj());
    else if (ptrs.size === 2) { drag = null; og = orbitGestureDown(og, { id: e.pointerId, x: e.clientX, y: e.clientY }, orbitObj()); const [a, b] = [...ptrs.values()]; pinch = { d: Math.hypot(a.x - b.x, a.y - b.y), uz: S.uz }; } } });
stageEl2.addEventListener('pointermove', (e) => {
  if (!ptrs.has(e.pointerId)) return; const q = cv()(e); ptrs.set(e.pointerId, q);
  if (drag && e.pointerId === drag.pid) {
    if (drag.panel === 'flat') { const n = flatInv(q.x + drag.ox, q.y + drag.oy); commit(drag.id, n.x, n.y, 'flat'); }
    else { const l = { x: q.x - gv.x + drag.ox, y: q.y - gv.y + drag.oy }, g = inv && inv(l.x, l.y); if (!g) { lastReject++; return; } commit(drag.id, g.a, g.b / 1.6, 'goal'); }
    drag.moved = true; return; }
  if (ptrs.size >= 2 && pinch) { const [a, b] = [...ptrs.values()]; S.uz = Math.max(0.4, Math.min(zoomCap(), pinch.uz * Math.hypot(a.x - b.x, a.y - b.y) / pinch.d)); dirty = true; return; }
  if (e.pointerId === gvPtr && !drag) { const r = orbitGestureMove(og, { id: e.pointerId, x: e.clientX, y: e.clientY }, PRESETS[S.preset].camera); og = r.state; if (r.orbit) { S.yaw = r.orbit.yawDeg; S.elev = r.orbit.elevationDeg; dirty = true; } } });
const endPtr = (e) => { ptrs.delete(e.pointerId);
  if (drag && e.pointerId === drag.pid) { const to = { ...store.get(drag.id) }; if (drag.moved && (Math.abs(to.x - drag.from.x) + Math.abs(to.y - drag.from.y)) > 0.01) { hist.push({ id: drag.id, from: drag.from, to, src: drag.panel }); redo.length = 0; } drag = null; syncUI(); }
  og = orbitGestureUp(og, { id: e.pointerId }); if (ptrs.size < 2) pinch = null; if (ptrs.size === 0) { og = IDLE_ORBIT_GESTURE; gvPtr = null; } };
stageEl2.addEventListener('pointerup', endPtr); stageEl2.addEventListener('pointercancel', endPtr);
stageEl2.addEventListener('wheel', (e) => { const q = cv()(e); if (!inRect(q, gv)) return; e.preventDefault(); S.uz = Math.max(0.4, Math.min(zoomCap(), S.uz * (e.deltaY < 0 ? 1.1 : 1 / 1.1))); dirty = true; }, { passive: false });
function undo() { const m = hist.pop(); if (!m) return; setPos(m.id, m.from, 'undo'); redo.push(m); syncUI(); }
function redoMove() { const m = redo.pop(); if (!m) return; setPos(m.id, m.to, 'undo'); hist.push(m); syncUI(); }

// ------------------------------------------------------------ render loop
const stats = { render: [] }; let lastT = performance.now(), firstCompleteMs = null, hudT = 0; const spdLog = [];
function renderNow(dt) {
  const now = performance.now(), t0 = now; for (const p of roster) track(p, dt, now);
  updateFlat(); updateGV(now); app.renderer.render(app.stage); stats.render.push(performance.now() - t0); if (stats.render.length > 200) stats.render.shift();
  const sp = byId.get(S.selected); spdLog.push([now, sp.hd.spd]); while (spdLog.length && now - spdLog[0][0] > 8000) spdLog.shift();
  if (now - hudT > 120) { hudT = now; refreshHud(); }
}
function loop(t) {
  requestAnimationFrame(loop); const dt = Math.min(100, t - lastT); lastT = t;
  if (playState.isPlaying) { orch.step(dt); dirty = true; }
  if (dirty) { dirty = false; renderNow(dt); if (firstCompleteMs == null && !pending.size && lastStats.drawn >= 28) { firstCompleteMs = performance.now(); $('#splash').hidden = true; } else if (firstCompleteMs == null && performance.now() > 25000) $('#splash').hidden = true; }
}

// ------------------------------------------------------------ test scenes (lab layouts: positions + optional routes; same store/engine/routes machinery)
const DEFPOS = new Map(roster.map((p) => [p.id, { x: p.x0, y: p.y0 }]));
const off = (id, list) => list; // readability helper
const SCENES = {
  default: { label: 'Default', pos: {}, routes: ROUTES, meta: META, action: null },
  kickout: { label: 'Kickout pod', action: ['A8', 'A9', 'A10', 'A11', 'A12', 'A6', 'A5', 'A7', 'B8', 'B9', 'B10', 'B11', 'B12', 'B6'],
    pos: { A8: [47.5, 60], A9: [53, 59], A10: [44, 56.5], A11: [57, 62.5], A12: [50, 54.5], A6: [50, 66.5], A5: [41, 63], A7: [59, 66.5], B8: [50.5, 61.5], B9: [46, 59.5], B10: [55, 57], B11: [51.5, 64], B12: [42.5, 61], B6: [58, 60] },
    routes: { A8: [[1.5, -1.5]], B8: [[-1.5, -1.5]], A9: [[-2, 0.5]], B10: [[-2.5, 3]], A11: [[-3, -3]], B11: [[-0.5, -4]], A12: [[2, 4]] }, meta: {} },
  man: { label: 'Man-to-man', action: ['A8', 'A9', 'A10', 'A11', 'A12', 'A13', 'A14', 'B8', 'B9', 'B10', 'B11', 'B12', 'B13', 'B14'], pos: Object.fromEntries(Array.from({ length: 14 }, (_, i) => i + 2).map((n) => { const a = DEFPOS.get('A' + n); return ['B' + n, [Math.min(99, a.x + 1.4), Math.max(1, a.y - 2.2)]]; })),
    routes: Object.fromEntries(Object.entries(ROUTES).filter(([k]) => k[0] === 'A').flatMap(([k, v]) => [[k, v], ['B' + k.slice(1), v]])), meta: { ...META, B13: { delayMs: 650 }, B14: { triggeredBy: 'B12' } } },
  press: { label: 'High press', action: ['A6', 'A5', 'A7', 'A4', 'A2', 'A3', 'A8', 'A9', 'B8', 'B9', 'B10', 'B11', 'B12', 'B13', 'B14'],
    pos: { A6: [50, 83], A5: [40, 86], A7: [60, 86], A4: [29, 90], A2: [71, 90], A3: [50, 92], A8: [43, 76.5], A9: [57, 76.5], B8: [50, 76], B9: [43, 72.5], B10: [57, 72.5], B11: [35, 77], B12: [65, 77], B13: [46, 66.5], B14: [54, 66.5] },
    routes: { B8: [[0, 5]], B9: [[3, 6]], B10: [[-3, 6]], B11: [[8, 5]], B12: [[-8, 5]], B13: [[2, 6]], B14: [[-2, 6]], A6: [[-4, 3]], A5: [[3, -2]] }, meta: { B11: { delayMs: 250 }, B12: { delayMs: 250 } } },
  overload: { label: 'Overload', action: ['A8', 'A9', 'A10', 'A11', 'A12', 'A13', 'A14', 'A15', 'B2', 'B3', 'B4', 'B5', 'B6'],
    pos: { A8: [72, 26], A9: [80, 24], A10: [66, 30], A11: [76, 34], A12: [86, 30], A13: [70, 18], A14: [82, 16], A15: [62, 24], B2: [74, 22], B3: [80, 28], B4: [68, 26], B5: [78, 18], B6: [60, 30] },
    routes: { A13: [[4, -8], [-4, -14]], A14: [[-6, -8]], A9: [[-8, -6], [-14, -10]], A11: [[-4, -10]], A12: [[-10, -8]], A15: [[6, -6]], B2: [[-2, -2]], B3: [[-3, 0]], B4: [[3, -2]], B5: [[-2, 3]] }, meta: { A14: { delayMs: 400 } } },
};
function loadScene(name) {
  const sc = SCENES[name]; orch.stop(); S.scene = name; routes.clear(); meta.clear(); sampledRoute.clear();
  for (const p of roster) { const q = sc.pos[p.id], d = DEFPOS.get(p.id), v = q ? { x: q[0], y: q[1] } : { ...d }; startPos.set(p.id, { ...v }); setPos(p.id, v, 'engine'); }
  const R = sc.routes || {}; for (const [id, offs] of Object.entries(R)) { const p = byId.get(id), s0 = startPos.get(id); routes.set(id, [{ ...s0 }, ...offs.map(([dx, dy]) => ({ x: cl(s0.x + dx), y: cl(s0.y + dy) }))]); }
  for (const [id, m] of Object.entries(sc.meta || {})) meta.set(id, m);
  for (const [id, r] of routes) sampledRoute.set(id, sampleRoutePoints(r));
  clearHeadings(); hist.length = 0; redo.length = 0; savedJson = JSON.stringify(boardOf()); S.fitMode = sc.action ? 'action' : 'all'; applyPreset(S.preset); syncUI(); dirty = true;
}
function setLayout(v) { S.layout = v; layout(); applyPreset(S.preset); dirty = true; syncUI(); }

// ------------------------------------------------------------ UI
let UIROOT = $('#bar');
const syncs = []; const syncUI = () => { syncs.forEach((f) => f()); const u = $('#bUndo'), r = $('#bRedo'); if (u) { u.disabled = !hist.length; r.disabled = !redo.length; u.style.opacity = hist.length ? 1 : 0.4; r.style.opacity = redo.length ? 1 : 0.4; } const pb = $('#bPlay'); if (pb) pb.textContent = playState.isPlaying ? '⏸ Pause' : '▶ Play'; };
function seg(label, opts, get, set) { const g = document.createElement('div'); g.className = 'grp'; g.innerHTML = label ? `<b>${label}</b>` : ''; opts.forEach(([v, txt]) => { const b = document.createElement('button'); b.textContent = txt; b.dataset.v = v; b.onclick = () => { set(v); syncUI(); dirty = true; }; g.appendChild(b); }); g.sync = () => [...g.querySelectorAll('button')].forEach((b) => b.classList.toggle('on', String(get()) === b.dataset.v)); UIROOT.appendChild(g); syncs.push(g.sync); return g; }
function solo(id, txt, fn) { const b = document.createElement('button'); b.className = 'solo'; b.id = id; b.textContent = txt; b.onclick = () => { fn(); dirty = true; }; UIROOT.appendChild(b); return b; }
solo('bPlay', '▶ Play', () => { if (playState.isPlaying) orch.pause(); else if (playState.isPaused) orch.resume(); else { clearHeadings(); orch.start(); } });
solo('bReset', '⟲ Reset', doReset);
seg('Size', [[2, 'Small ×2.0'], [2.6, 'Normal ×2.6'], [3, 'Large ×3.0']], () => S.scale, (v) => { S.scale = +v; });
const setNumbers = (on) => { S.numbers = on; for (const t of ['A', 'AG', 'B', 'BG']) invalidateTeamShaders(t); dirty = true; };
seg('Numbers', [['1', 'On'], ['0', 'Off']], () => (S.numbers ? '1' : '0'), (v) => setNumbers(v === '1'));
seg('Arrows', [['1', 'On'], ['0', 'Off']], () => (S.arrows ? '1' : '0'), (v) => { S.arrows = v === '1'; });
seg('Scene', Object.entries(SCENES).map(([k, v]) => [k, v.label]), () => S.scene, (v) => loadScene(v));
seg('View', Object.entries(PRESETS).map(([k, v]) => [k, v.label]), () => S.preset, (v) => applyPreset(v));
seg('Layout', [['goal', 'Goal only'], ['split', 'With board']], () => S.layout, setLayout);
function focusOn(id, uz) { const p = byId.get(id), c = store.get(id); S.uz = uz; const f = makeProj().project(c.x, c.y * 1.6, 0); if (!f) return; fit.S0.x += gv.w / 2 - f.x; fit.S0.y += gv.h * 0.55 - f.y; dirty = true; }
solo('bFitPitch', 'Fit Pitch', () => { S.fitMode = 'pitch'; applyPreset(S.preset); syncUI(); });
async function exportPng() { app.renderer.render(app.stage); const c = app.renderer.extract.canvas({ target: app.stage, frame: new Rectangle(gv.x || 0, gv.y || 0, gv.w, gv.h) }); return c.toDataURL ? c.toDataURL('image/png') : null; }
window.__exportPng = exportPng;
solo('bExport', 'Export PNG', async () => { const url = await exportPng(); const a = document.createElement('a'); a.href = url; a.download = 'goal-view-players.png'; a.click(); });
solo('bFocus', 'Focus', () => focusOn(S.selected, 2.4));
solo('bOpt', 'Options', () => { $('#opts').hidden = !$('#opts').hidden; });
solo('bHud', 'Info', () => { $('#hud').hidden = !$('#hud').hidden; });
solo('bDiag', 'Tests', () => { $('#diag').hidden = !$('#diag').hidden; });
UIROOT = $('#opts');
seg('Fit', [['pitch', 'Fit Pitch'], ['all', 'Players'], ['action', 'Action zone']], () => S.fitMode, (v) => { S.fitMode = v; applyPreset(S.preset); });
seg('Speed', [['slow', 'Slow'], ['normal', 'Normal'], ['fast', 'Fast']], () => orch.getSpeed(), (v) => orch.setSpeed(v));
seg('Facing', [['attack', 'Fixed'], ['movement', 'From movement']], () => S.facing, (v) => { S.facing = v; });
seg('Heading debug', [['1', 'On'], ['0', 'Off']], () => (S.debug ? '1' : '0'), (v) => { S.debug = v === '1'; });
{ const g = document.createElement('div'); g.className = 'grp'; g.innerHTML = '<b>Moves</b>'; const mk = (id, t, f) => { const b = document.createElement('button'); b.id = id; b.textContent = t; b.onclick = () => { f(); dirty = true; }; g.appendChild(b); }; mk('bUndo', 'Undo', undo); mk('bRedo', 'Redo', redoMove); mk('bSave', 'Save', () => { savedJson = JSON.stringify(boardOf()); toast('Saved (lab model)'); }); mk('bRevert', 'Revert', () => { const s = JSON.parse(savedJson); s.tokens.forEach((t) => setPos(t.id, { x: t.x, y: t.y }, 'undo')); hist.length = 0; redo.length = 0; syncUI(); }); UIROOT.appendChild(g); }
UIROOT = $('#bar');
$('#hud').hidden = !S.hud;
const say = (t) => { const o = $('#dOut'); if (o) o.textContent = t; return t; };
const f1 = (v, d = 1) => (Number.isFinite(v) ? v.toFixed(d) : '–');
const pct = (a, p) => { if (!a.length) return NaN; const s = [...a].sort((x, y) => x - y); return s[Math.min(s.length - 1, Math.floor(p * s.length))]; };
function refreshHud() {
  const h = $('#hud'); if (h.hidden) return; const p = byId.get(S.selected), c = store.get(p.id), hd = p.hd, st = savedStatus(), M = U_PER_M;
  const ang = hd.has ? ((Math.atan2(hd.hy, hd.hx) * 180 / Math.PI + 90 + 360) % 360) : null; // 0° = toward far goal (up the flat board), clockwise
  $('#hudT').innerHTML = `<b>${p.id}</b> · #${p.n} · ${p.side === 'A' ? S.kits.A.name : S.kits.B.name}${p.gk ? ' (GK)' : ''}`;
  $('#hudB').innerHTML = [['Store position', `x ${f1(c.x, 1)} · y ${f1(c.y, 1)} (0–100)`], ['Speed', `${f1(hd.spd)} units/s → <b>${gaitOf(hd.spd)}</b>`], ['Heading', ang == null ? 'none yet' : `${f1(ang, 0)}° (clockwise from far goal)`], ['Facing source', `<b>${S.facing === 'movement' && hd.has ? 'movement' : 'team attack direction'}</b>`], ['Size (effective)', `×${f1(S.scale * S.kUsed, 2)} · sprite ${f1(p.sh, 0)} px tall`], ['Sprite yaw frame', p.yi >= 0 ? `${p.yi}/16 (${(p.yi * 22.5).toFixed(1)}° rel. camera)` : '–'],
    ['Writes (engine/flat/goal/undo)', `${writes.engine}/${writes.flat}/${writes.goal}/${writes.undo || 0}`], ['Saved board', playState.isPlaying || playState.isPaused ? 'playback (not an edit)' : st.changed ? `<span class="e">${st.changed} position(s) differ from saved copy</span>` : '<span class="m">unchanged</span>'], ['Saved schema keys', st.schemaSame ? '<span class="m">identical</span>' : '<span class="n">CHANGED</span>'], ['Engine', `${playState.isPlaying ? 'playing' : playState.isPaused ? 'paused' : 'stopped'} · ${orch.getSpeed()} ×${orch.getSpeedMultiplier()}`]].map(([a, b]) => `<tr><td>${a}</td><td>${b}</td></tr>`).join('');
  const cvs = $('#spd'), g = cvs.getContext('2d'), W = cvs.width, H = cvs.height; g.clearRect(0, 0, W, H); const vmax = 40; const bands = [[0, 1.5, '#334155'], [1.5, 7, '#1e3a8a'], [7, 14, '#14532d'], [14, 40, '#7c2d12']];
  bands.forEach(([a, b, col]) => { g.fillStyle = col; g.globalAlpha = 0.45; g.fillRect(0, H - b / vmax * H, W, (b - a) / vmax * H); }); g.globalAlpha = 1; g.strokeStyle = '#4ade80'; g.lineWidth = 1.5; g.beginPath();
  const t1 = performance.now(); spdLog.forEach(([t, v], i) => { const x = W - (t1 - t) / 8000 * W, y = H - Math.min(vmax, v) / vmax * H; i ? g.lineTo(x, y) : g.moveTo(x, y); }); g.stroke();
}

// ------------------------------------------------------------ MEASUREMENTS (pure maths on the real production projection; valid in any browser, unlike GPU timings)
function withCam(preset, yaw, elev, fn) { const keep = { p: S.preset, y: S.yaw, e: S.elev, z: S.baseZoom, u: S.uz, fit }; applyPreset(preset); if (yaw != null) S.yaw = yaw; if (elev != null) S.elev = elev; const pj = makeProj(), iv = groundInverse(pj); const r = fn(pj, iv); S.preset = keep.p; S.yaw = keep.y; S.elev = keep.e; S.baseZoom = keep.z; S.uz = keep.u; fit = keep.fit; dirty = true; return r; }
function sweepInverse() {
  const rows = [], A = [10, 30, 50, 70, 90], B = [20, 50, 80, 110, 140]; let worstM = 0, worstPx = 0, n = 0, fails = 0; const res = { near: [], far: [] }, failBy = {};
  for (const preset of ['full', 'half', 'behind', 'diag']) for (const el of [20, 30, 45, 60, 75]) for (const yaw of [-90, -45, 0, 45, 90, 180]) {
    withCam(preset, yaw, el, (pj, iv) => { if (!iv) { fails++; failBy[preset] = (failBy[preset] || 0) + 1; return; }
      for (const a of A) for (const b of B) { const s = pj.project(a, b, 0); if (!s) continue; const g = iv(s.x, s.y); if (!g) { fails++; continue; } n++; const em = Math.hypot((g.a - a) / U_ACROSS, (g.b - b) / U_ALONG); worstM = Math.max(worstM, em);
        const s2 = pj.project(g.a, g.b, 0); worstPx = Math.max(worstPx, Math.hypot(s2.x - s.x, s2.y - s.y)); }
      // ground metres per screen pixel at a player-height row (a=50): far row b=30 and near row b=130
      for (const [k, b] of [['far', 30], ['near', 130]]) { const s = pj.project(50, b, 0); if (!s) continue; const g0 = iv(s.x, s.y), gx = iv(s.x + 1, s.y), gy = iv(s.x, s.y + 1); if (!g0 || !gx || !gy) continue; const mx = Math.hypot((gx.a - g0.a) / U_ACROSS, (gx.b - g0.b) / U_ALONG), my = Math.hypot((gy.a - g0.a) / U_ACROSS, (gy.b - g0.b) / U_ALONG); res[k].push({ preset, el, yaw, mPerPxX: mx, mPerPxY: my }); } }); }
  const sum = (arr, key) => ({ n: arr.length, p50: +pct(arr.map((r) => r[key]), 0.5).toFixed(3), p95: +pct(arr.map((r) => r[key]), 0.95).toFixed(3), max: +Math.max(...arr.map((r) => r[key])).toFixed(3) });
  const byEl = {}; for (const el of [20, 30, 45, 60, 75]) { const rr = [...res.far, ...res.near].filter((r) => r.el === el); byEl[el + '°'] = { alongMetresPerPx_p50: +pct(rr.map((r) => r.mPerPxY), 0.5).toFixed(2), alongMetresPerPx_max: +Math.max(...rr.map((r) => r.mPerPxY)).toFixed(2), acrossMetresPerPx_max: +Math.max(...rr.map((r) => r.mPerPxX)).toFixed(2) }; }
  const out = { samples: n, pointsWithNoInverse: fails, noInverseByPreset: failBy, byTilt: byEl, maxRoundTripErrorMetres: +worstM.toExponential(2), maxRoundTripErrorPx: +worstPx.toExponential(2),
    groundMetresPerScreenPixel: { 'far row (b=30), across': sum(res.far, 'mPerPxX'), 'far row, along-pitch (vertical px)': sum(res.far, 'mPerPxY'), 'near row (b=130), across': sum(res.near, 'mPerPxX'), 'near row, along-pitch (vertical px)': sum(res.near, 'mPerPxY') } };
  window.__sweep = out; return out;
}
function hitSweep() {
  const out = {}; let seed = 12345; const rnd = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296);
  for (const preset of ['full', 'half', 'diag']) { const r = { players: 0, medianSpriteHeightPx: 0, spritesUnder48px: 0, tapsPerPlayer: 40, depthRule: { correctPct: 0 }, nearestRule: { correctPct: 0 }, centreOverlapPct: 0 };
    withCam(preset, null, null, () => { updateGV(performance.now()); const hs = []; let ok1 = 0, ok2 = 0, n = 0, ov = 0;
      for (const p of roster) { if (p.sx == null) continue; r.players++; hs.push(p.sh); if (p.sh < 48) r.spritesUnder48px++; let amb = 0; const cx = p.sx, cy = p.sy - p.sh * 0.5; for (const q of roster) { if (q === p || q.sx == null) continue; const hw = Math.max(q.sw / 2, 24), top = q.sy - Math.max(q.sh, 48), bot = q.sy + 6; if (cx >= q.sx - hw && cx <= q.sx + hw && cy >= top && cy <= bot) amb++; } if (amb) ov++;
        for (let i = 0; i < 40; i++) { const px = p.sx + (rnd() - 0.5) * p.sw, py = p.sy - rnd() * p.sh; /* a tap INSIDE the drawn silhouette */ n++; if (pickGV(px, py, 'depth') === p) ok1++; if (pickGV(px, py, 'nearest') === p) ok2++; } }
      r.medianSpriteHeightPx = +pct(hs, 0.5).toFixed(0); r.depthRule.correctPct = +(100 * ok1 / n).toFixed(0); r.nearestRule.correctPct = +(100 * ok2 / n).toFixed(0); r.centreOverlapPct = +(100 * ov / r.players).toFixed(0); }); out[preset] = r; }
  out.note = 'taps are uniformly random inside each sprite\'s drawn silhouette; "correct" = the tapped player is the one picked; occluded players lose taps to the player in front by design';
  window.__hit = out; return out;
}
function dragTest() {
  const id = 'A11', p = byId.get(id), keep = { ...store.get(id) }; const res = { cases: 0, maxFootErrPx: 0, maxStoreRoundTripUnits: 0, clampOk: true, rejects: 0 };
  withCam('diag', null, null, (pj, iv) => { updateGV(performance.now()); const pj2 = proj; // sprite foot after one update
    for (const [tx, ty] of [[30, 40], [50, 20], [70, 60], [20, 80], [85, 30], [50, 90]]) { const a = tx, b = ty * 1.6, s = pj2.project(a, b, 0); if (!s) continue; const g = inv(s.x, s.y); if (!g) { res.rejects++; continue; } commit(id, g.a, g.b / 1.6, 'goal'); const c = store.get(id); res.cases++; res.maxStoreRoundTripUnits = Math.max(res.maxStoreRoundTripUnits, Math.hypot(c.x - tx, c.y - ty)); const f = pj2.project(c.x, c.y * 1.6, 0); res.maxFootErrPx = Math.max(res.maxFootErrPx, Math.hypot(f.x - s.x, f.y - s.y)); }
    for (const [sx, sy] of [[-400, 300], [4000, 300], [300, -3000], [300, 4000]]) { const g = inv(sx, sy); if (!g) { res.rejects++; continue; } commit(id, g.a, g.b / 1.6, 'goal'); const c = store.get(id); if (c.x < 0 || c.x > 100 || c.y < 0 || c.y > 100) res.clampOk = false; } });
  setPos(id, keep, 'undo'); res.maxFootErrPx = +res.maxFootErrPx.toExponential(2); res.maxStoreRoundTripUnits = +res.maxStoreRoundTripUnits.toExponential(2); window.__drag = res; return res;
}
function headingRun(mult) { // synchronous simulation of the production orchestrator with a synthetic clock; compares the view-derived heading with the analytic route tangent
  orch.stop(); for (const p of roster) setPos(p.id, startPos.get(p.id), 'engine'); clearHeadings(); orch.setSpeed(mult || 'normal'); orch.start();
  const perP = {}, errs = [], gait = { idle: 0, walk: 0, jog: 0, run: 0 }, firstH = {}; let t = 0, ticks = 0; const dt = 1000 / 60, maxSpd = {};
  while (playState.isPlaying && ticks < 6000) { orch.step(dt); t += dt; ticks++; const now = 1e6 + t;
    for (const p of roster) { track(p, dt, now); const h = p.hd, route = sampledRoute.get(p.id); if (!route) continue; if (h.has && firstH[p.id] == null) firstH[p.id] = t; if (h.spd > 1.5) gait[gaitOf(h.spd)]++; maxSpd[p.id] = Math.max(maxSpd[p.id] || 0, h.spd);
      if (h.has && h.spd > 4) { const c = store.get(p.id); let bi = 0, bd = 1e9; for (let i = 0; i < route.length - 1; i++) { const a = route[i], b = route[i + 1], vx = b.x - a.x, vy = b.y - a.y, L = vx * vx + vy * vy || 1, u = Math.max(0, Math.min(1, ((c.x - a.x) * vx + (c.y - a.y) * vy) / L)), dx = a.x + u * vx - c.x, dy = a.y + u * vy - c.y, d = dx * dx + dy * dy; if (d < bd) { bd = d; bi = i; } }
        const a = route[bi], b = route[bi + 1], tx = b.x - a.x, ty = (b.y - a.y) * 1.6, ang = Math.atan2(ty, tx), hh = Math.atan2(h.hy, h.hx); let d = Math.abs(((hh - ang + Math.PI * 3) % (Math.PI * 2)) - Math.PI); const dd = d * 180 / Math.PI; errs.push(dd); const pp = (perP[p.id] ||= { n: 0, sum: 0, max: 0, worst: null }); pp.n++; pp.sum += dd; if (dd > pp.max) { pp.max = dd; pp.worst = { t: Math.round(t), spd: +h.spd.toFixed(1), hd: Math.round(hh * 180 / Math.PI), tan: Math.round(ang * 180 / Math.PI), seg: bi + '/' + (route.length - 1) }; } } } }
  const done = { simulatedSeconds: +(t / 1000).toFixed(1), ticks, playersWithRoutes: sampledRoute.size, headingSamples: errs.length, headingErrDeg: { mean: +(errs.reduce((x, y) => x + y, 0) / errs.length).toFixed(1), p95: +pct(errs, 0.95).toFixed(1), max: +Math.max(...errs).toFixed(1) },
    gaitTicks: gait, peakSpeedUnitsPerS: +Math.max(...Object.values(maxSpd)).toFixed(1), firstHeadingAfterMs: Object.values(firstH).length ? +(Math.min(...Object.values(firstH))).toFixed(0) : null, headingsEstablished: Object.keys(firstH).length, perPlayer: Object.fromEntries(Object.entries(perP).map(([k, v]) => [k, { mean: +(v.sum / v.n).toFixed(1), max: +v.max.toFixed(0), worst: v.worst }])) };
  orch.stop(); window.__head = done; doReset(); return done;
}

// ---- A0.6 measurements -----------------------------------------------------------------------------------------------------------
const settle = (n = 4) => { S.smoothK = false; for (let i = 0; i < n; i++) updateGV(performance.now()); };
async function preloadAll() { S.autoRelease = false; const need = []; for (const [kind, pats] of [['out', ['plain', 'hoops']], ['gk', ['plain']]]) for (let e = 0; e < ELEVS.length; e++) { need.push(() => getTex(kind, e, 'beauty', null, performance.now())); for (const pt of pats) need.push(() => getTex(kind, e, 'mask', pt, performance.now())); }
  for (let i = 0; i < 400; i++) { need.forEach((f) => f()); if (!pending.size && need.every((f) => f())) break; await new Promise((r) => setTimeout(r, 50)); } settle(2); return { texturesLoaded: tex.size }; }
function readNow() {
  const P = roster.filter((p) => p.sx != null && p.sh > 0), box = (q) => ({ x0: q.sx - Math.max(q.sw * 1.15, 6) / 2, x1: q.sx + Math.max(q.sw * 1.15, 6) / 2, y0: q.sy - q.sh, y1: q.sy });
  const hs = P.map((p) => p.sh), fr = []; let ok1 = 0, ok2 = 0, nT = 0, seed = 777; const rnd = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296);
  for (const p of P) { const b = box(p); let vis = 0, tot = 0; for (let i = 0; i < 5; i++) for (let j = 0; j < 8; j++) { const x = b.x0 + (i + 0.5) / 5 * (b.x1 - b.x0), y = b.y0 + (j + 0.5) / 8 * (b.y1 - b.y0); tot++; let cov = false; for (const q of P) { if (q === p || q.z <= p.z) continue; const c = box(q); if (x >= c.x0 && x <= c.x1 && y >= c.y0 && y <= c.y1) { cov = true; break; } } if (!cov) { vis++; if (rnd() < 0.5) { nT++; if (pickGV(x, y, 'nearest') === p) ok2++; if (pickGV(x, y, 'depth') === p) ok1++; } } } fr.push(vis / tot); }
  const sorted = [...hs].sort((a, b) => a - b), pc = (a, f) => a.filter(f).length / a.length * 100;
  return { players: P.length, effScale: +(S.scale * S.kUsed).toFixed(2), medianSpriteHeightPx: +median(hs).toFixed(0), minSpriteHeightPx: +sorted[0].toFixed(0), pctSpritesAtLeast36px: +pc(hs, (h) => h >= 36).toFixed(0),
    meanVisiblePct: +(100 * fr.reduce((a, b) => a + b, 0) / fr.length).toFixed(0), pctPlayersHalfVisible: +pc(fr, (v) => v >= 0.5).toFixed(0), pctPlayersThreeQuarterVisible: +pc(fr, (v) => v >= 0.75).toFixed(0), tapPickNearestPct: +(100 * ok2 / nT).toFixed(0), tapPickTopmostPct: +(100 * ok1 / nT).toFixed(0) };
}
function readMatrix(scenes, scales, preset) { const out = {}; const keep = { sc: S.scale, sn: S.scene, sm: S.scaleMode };
  for (const sn of scenes) { loadScene(sn); applyPreset(preset); out[sn] = {}; for (const sc of scales) { S.scale = sc; settle(4); out[sn][sc] = readNow(); } } S.scale = keep.sc; loadScene(keep.sn); return out; }
function anchorTest() { const res = { scales: {}, note: 'anchor computed from the quad vertex buffer actually sent to the GPU; error vs the projected ground point (px)' }; const snap = JSON.stringify([...store]); applyPreset('diag');
  for (const sc of [2, 2.4, 2.6, 3]) { S.scale = sc; settle(4); let mx = 0, n = 0; for (const p of roster) { if (p.sx == null || !p.mesh.visible || !p.pr) continue; const d = p.mesh._d, r = p.pr, ax = d[0] + (AX * F - r.fr4) * r.s, ay = d[1] + (AY * F - r.fr5) * r.s; mx = Math.max(mx, Math.hypot(ax - p.sx, ay - p.sy)); n++; } res.scales[sc] = { players: n, maxAnchorErrorPx: +mx.toExponential(2) }; }
  res.storeUnchangedAcrossScales = JSON.stringify([...store]) === snap; return res; }
function heightSweep() { const out = {}; const keep = { hl: S.hlaw, e: S.elev, p: S.preset };
  for (const law of ['physical', 'smooth']) { S.hlaw = law; applyPreset('diag'); S.yaw = -34; const rows = []; for (let E = 20; E <= 75.01; E += 0.25) { S.elev = E; settle(2); rows.push([E, median(roster.filter((p) => p.sx != null).map((p) => p.sh))]); }
    let worst = [], max = 0; for (let i = 1; i < rows.length; i++) { const st = Math.abs(rows[i][1] - rows[i - 1][1]) / rows[i - 1][1]; worst.push([+st.toFixed(4), rows[i][0]]); max = Math.max(max, st); } worst.sort((a, b) => b[0] - a[0]);
    out[law] = { maxStepPctPer0_25deg: +(max * 100).toFixed(2), worstFive: worst.slice(0, 5).map(([s, e]) => `${(s * 100).toFixed(1)}% @${e}°`), heightAt20deg: +rows[0][1].toFixed(1), heightAt75deg: +rows[rows.length - 1][1].toFixed(1) }; }
  for (const law of ['physical', 'smooth']) { S.hlaw = law; applyPreset('diag'); S.elev = 30; let max = 0, prev = null; for (let y = -180; y <= 180; y += 1) { S.yaw = y; settle(2); const h = median(roster.filter((p) => p.sx != null).map((p) => p.sh)); if (prev) max = Math.max(max, Math.abs(h - prev) / prev); prev = h; } out[law].maxStepPctPer1degYaw = +(max * 100).toFixed(2); }
  S.hlaw = keep.hl; S.elev = keep.e; applyPreset(keep.p); return out; }
function zoomSweep() { const out = {}; const keep = { m: S.scaleMode, p: S.preset, sc: S.scale }; for (const base of [2, 2.4, 3]) for (const mode of ['fixed', 'adaptive']) { S.scale = base; S.scaleMode = mode; applyPreset('full'); const rows = []; for (let uz = 0.4; uz <= 3.001; uz *= 1.01) { S.uz = uz; settle(3); rows.push([uz, median(roster.filter((p) => p.sx != null).map((p) => p.sh)), S.kUsed]); }
    let max = 0; for (let i = 1; i < rows.length; i++) max = Math.max(max, Math.abs(rows[i][1] - rows[i - 1][1]) / rows[i - 1][1]);
    const at = (z) => rows.reduce((b, r) => (Math.abs(r[0] - z) < Math.abs(b[0] - z) ? r : b))[1]; out[`x${base} ${mode}`] = { maxStepPctPer1pctZoom: +(max * 100).toFixed(2), heightPx_at_zoom_0_5: +at(0.5).toFixed(0), at_1: +at(1).toFixed(0), at_2: +at(2).toFixed(0), at_3: +at(3).toFixed(0), maxK: +Math.max(...rows.map((r) => r[2])).toFixed(2) }; }
  S.scaleMode = keep.m; S.scale = keep.sc; applyPreset(keep.p); return out; }
function invariance() { const sig = {}; for (const sc of [2, 3]) { S.scale = sc; orch.stop(); for (const p of roster) setPos(p.id, startPos.get(p.id), 'engine'); clearHeadings(); orch.start(); let h = 0, t = 0; const dt = 1000 / 60; while (playState.isPlaying && t < 20000) { orch.step(dt); t += dt; for (const p of roster) { track(p, dt, 1e6 + t); const c = store.get(p.id); h = (h * 31 + Math.round(c.x * 1e4) + 7 * Math.round(c.y * 1e4) + (p.hd.has ? Math.round(Math.atan2(p.hd.hy, p.hd.hx) * 1e3) : 0)) | 0; } } sig[sc] = { ticks: Math.round(t / dt), hash: h }; orch.stop(); }
  doReset(); S.scale = 2.4; return { ...sig, identical: sig[2].hash === sig[3].hash && sig[2].ticks === sig[3].ticks }; }

function pitchCoverage() { const pr = makeProj(); const poly0 = [[0, 0], [100, 0], [100, 160], [0, 160]].map(([a, b]) => pr.project(a, b, 0)); if (poly0.some((q) => !q)) return null; let poly = poly0.map((q) => [q.x, q.y]);
  const clip = (P, inside, inter) => { const o = []; for (let i = 0; i < P.length; i++) { const A = P[i], B = P[(i + 1) % P.length], ia = inside(A), ib = inside(B); if (ia) o.push(A); if (ia !== ib) o.push(inter(A, B)); } return o; };
  const W = gv.w, H = gv.h, X = (x) => (A, B) => [x, A[1] + (B[1] - A[1]) * (x - A[0]) / (B[0] - A[0])], Y = (y) => (A, B) => [A[0] + (B[0] - A[0]) * (y - A[1]) / (B[1] - A[1]), y];
  const area = (P) => { let s = 0; for (let i = 0; i < P.length; i++) { const [x1, y1] = P[i], [x2, y2] = P[(i + 1) % P.length]; s += x1 * y2 - x2 * y1; } return Math.abs(s) / 2; }, full = area(poly);
  for (const [f, i] of [[(p) => p[0] >= 0, X(0)], [(p) => p[0] <= W, X(W)], [(p) => p[1] >= 0, Y(0)], [(p) => p[1] <= H, Y(H)]]) { if (poly.length) poly = clip(poly, f, i); }
  const pitchPct = +(100 * area(poly) / (W * H)).toFixed(1), wholePct = +(100 * area(poly) / full).toFixed(1);
  const hs = roster.filter((p) => p.sh > 0 && p.sx != null).map((p) => p.sh); return { pitchFillsViewportPct: pitchPct, pitchVisiblePct: wholePct, medianSpritePx: +median(hs).toFixed(0), medianSpriteFracOfViewportH: +(median(hs) / H).toFixed(3) }; }
function elevSweep(scenes, elevs, yaws) { const out = {}; const keep = { sc: S.scale, sn: S.scene, p: S.preset, fm: S.fitMode }; S.scale = 2.6;
  for (const sn of scenes) { loadScene(sn); out[sn] = {}; for (const E of elevs) { let best = null; for (const y of yaws) { applyPreset('diag', { yaw: y, elev: E }); settle(4); const r = readNow(); r.yaw = y; if (!best || r.meanVisiblePct > best.meanVisiblePct) best = r; } out[sn][E] = { bestYaw: best.yaw, meanVisiblePct: best.meanVisiblePct, pctHalfVisible: best.pctPlayersHalfVisible, medianPx: best.medianSpriteHeightPx, tapNearest: best.tapPickNearestPct }; } }
  S.scale = keep.sc; loadScene(keep.sn); S.fitMode = keep.fm; applyPreset(keep.p); return out; }
function exportSig() { return exportPng().then((u) => { let h = 5381; for (let i = 0; i < u.length; i += 7) h = ((h << 5) + h + u.charCodeAt(i)) | 0; return { len: u.length, hash: h }; }); }
function toggleInvariance() { const run = () => { orch.stop(); for (const p of roster) setPos(p.id, startPos.get(p.id), 'engine'); clearHeadings(); orch.start(); let h = 0, t = 0, ticks = 0; const dt = 1000 / 60; while (playState.isPlaying && t < 20000) { orch.step(dt); t += dt; ticks++; for (const p of roster) { const c = store.get(p.id); h = (h * 31 + Math.round(c.x * 1000) + Math.round(c.y * 1000) * 7) | 0; } } const routes = JSON.stringify([...sampledRoute].map(([k, v]) => [k, v.length])); return { hash: h, ticks, routes }; };
  const res = {}; const keep = { n: S.numbers, a: S.arrows, s: S.scale }; for (const [k, n, a, s] of [['base', true, true, 2.6], ['noNum', false, true, 2.6], ['noArrows', true, false, 2.6], ['neither', false, false, 2.6], ['small', true, true, 2], ['large', true, true, 3]]) { S.numbers = n; S.arrows = a; S.scale = s; res[k] = run(); }
  S.numbers = keep.n; S.arrows = keep.a; S.scale = keep.s; doReset(); const b = res.base; res.identical = Object.values(res).every((r) => r.hash === b.hash && r.ticks === b.ticks && r.routes === b.routes); return res; }
function showJson(title, o) { say(title + '\n' + JSON.stringify(o, null, 1)); return o; }
{ const d = $('#diagBtns'); [['Inverse sweep', () => showJson('INVERSE PROJECTION', sweepInverse())], ['Hit-test sweep', () => showJson('HIT-TEST', hitSweep())], ['Drag test', () => showJson('DRAG', dragTest())], ['Anchor test', () => showJson('ANCHOR', anchorTest())], ['Height sweep', async () => { await preloadAll(); showJson('HEIGHT CONTINUITY', heightSweep()); }], ['Zoom sweep', async () => { await preloadAll(); showJson('ZOOM CONTINUITY', zoomSweep()); }], ['Readability', async () => { await preloadAll(); showJson('READABILITY (current view, 4 scenes × 4 sizes)', readMatrix(['kickout', 'man', 'press', 'overload'], [2, 2.4, 2.6, 3], 'diag')); }], ['Heading run', () => showJson('HEADING (simulated, normal speed)', headingRun('normal'))]].forEach(([t, f]) => { const b = document.createElement('button'); b.className = 'solo'; b.textContent = t; b.onclick = f; d.appendChild(b); }); }

// ------------------------------------------------------------ boot
try { await Promise.race([document.fonts.load('900 40px "Barlow Condensed"'), new Promise((r) => setTimeout(r, 2000))]); } catch (e) {}
['A', 'AG', 'B', 'BG'].forEach(rebuildNumberAtlas);
function rebuildTextObjects() { buildFlatTokens(); dirty = true; }
layout(); applyPreset(S.preset); syncUI(); $('#spl').textContent = 'Loading player sprites…';
let rz = 0; new ResizeObserver(() => { clearTimeout(rz); rz = setTimeout(() => { app.renderer.resolution = dprNow(); app.renderer.resize(stageEl.clientWidth, stageEl.clientHeight); layout(); applyPreset(S.preset); }, 120); }).observe(stageEl);
window.__demo = { pitchCoverage, elevSweep, exportPng, exportSig, toggleInvariance, setNumbers, zoomCap, focusOn, loadScene, setLayout, settle, preloadAll, readNow, readMatrix, anchorTest, heightSweep, zoomSweep, invariance, SCENES, ADAPT, __with: withCam, S, store, roster, byId, orch, writes, hist, redo, applyPreset, sweepInverse, hitSweep, dragTest, headingRun, pickGV, pickFlat, flatPx, flatInv, commit, doReset, savedStatus, get gv() { return gv; }, get flat() { return flat; }, get proj() { return proj; }, get inv() { return inv; }, get playState() { return playState; }, GLINFO, log, markDirty: () => { dirty = true; }, get ready() { return firstCompleteMs != null; } };
requestAnimationFrame(loop);
