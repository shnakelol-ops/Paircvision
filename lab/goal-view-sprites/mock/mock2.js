// A0.2 isolated Pixi 8 sprite mock-up. Reuses the REAL goalViewCamera.ts / goalViewGoalGeometry.ts (pure maths) unchanged.
import { Application, Container, Graphics, PerspectiveMesh, Sprite, Text, Texture, Rectangle, Mesh, MeshGeometry, Shader } from 'pixi.js';
import { createGoalViewProjection, DEFAULT_GOAL_VIEW_CAMERA } from '../../../src/experimental/goal-view/goalViewCamera.ts';
import { buildGoalGeometry } from '../../../src/experimental/goal-view/goalViewGoalGeometry.ts';
import { numberAtlas } from '../../goal-view-3d-players/src/textures.js';

const q = new URLSearchParams(location.search);
const camKey = q.get('cam') || 'full';            // behind | diag | elevbehind | half | full
const SCALE = +(q.get('scale') || 2);
const FITS = +(q.get('fits') || 2);
const LAB = q.get('lab') || 'off';                // off | n1 | n2 | n3
const DPR = +(q.get('dpr') || 2);
const ASSET = q.get('assets') || '../assets/r256_';
const TINT = q.get('tint') || 'cpu';              // cpu | gpu
const DISC = q.get('disc') !== '0';
const VIG = q.get('vig') === '1';
const NOLAB_BELOW = +(q.get('minpx') || 13);
const FOCUS = q.get('focus');                      // optional z filter handled per camera

const U_ACROSS = 96 / 88, U_ALONG = 156 / 145, U_PER_M = (U_ACROSS + U_ALONG) / 2;
const bx = (x) => 50 + x * U_ACROSS, bz = (z) => 80 + z * U_ALONG;
const probe = { heap0: performance.memory ? performance.memory.usedJSHeapSize : 0 };

const loadImg = (src) => new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = () => rej(new Error('load ' + src)); i.src = src; });
const toData = (img) => { const c = document.createElement('canvas'); c.width = img.width; c.height = img.height; const g = c.getContext('2d', { willReadFrequently: true }); g.drawImage(img, 0, 0); return g.getImageData(0, 0, c.width, c.height); };
const t0 = performance.now();
const manifest = await (await fetch(ASSET + 'manifest.json')).json();
const F = manifest.frame, ELEVS = manifest.elevs, GRID = manifest.grid, AX = manifest.ax, AY = manifest.ay, PPM = manifest.ppm;
const FILES = { 'out.beauty': 'outfield_beauty.png', 'gk.beauty': 'gk_beauty.png', 'out.plain': 'outfield_mask_plain.png', 'out.band': 'outfield_mask_band.png', 'out.hoops': 'outfield_mask_hoops.png', 'gk.plain': 'gk_mask_plain.png' };
const imgs = {}, cpuSheets = {}, loadLog = [];
async function sheetImg(k) { return (imgs[k] ||= loadImg(ASSET + FILES[k]).then((i) => { loadLog.push(k); return i; })); }
async function cpuSheet(k) { cpuSheets[k] = toData(await sheetImg(k)); }
const hex = (s) => { const n = parseInt(s.replace('#', ''), 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255]; };
const TEAMS = {
  S: { pattern: 'band', primary: hex('#f4f6f4'), secondary: hex('#15803d'), shorts: hex('#166534'), socks: hex('#166534'), gloves: hex('#f97316'), numberColor: '#14532d', numberOutline: '#ffffff', pill: '#15803d' },
  SG: { pattern: 'plain', primary: hex('#f97316'), secondary: hex('#111827'), shorts: hex('#111827'), socks: hex('#111827'), gloves: hex('#fde047'), numberColor: '#111827', numberOutline: '#ffffff', pill: '#c2570c' },
  C: { pattern: 'plain', primary: hex('#1d4ed8'), secondary: hex('#facc15'), shorts: hex('#1e3a8a'), socks: hex('#1d4ed8'), gloves: hex('#a3e635'), numberColor: '#facc15', numberOutline: '#0b1e5a', pill: '#1d4ed8' },
  CG: { pattern: 'plain', primary: hex('#111827'), secondary: hex('#a3e635'), shorts: hex('#111827'), socks: hex('#111827'), gloves: hex('#f97316'), numberColor: '#a3e635', numberOutline: '#0a0f1a', pill: '#334155' },
};
const SKINS = [hex('#f1c9a5'), hex('#e0ac86'), hex('#c98f67'), hex('#a86f4c'), hex('#7d4f35')], HAIRS = [hex('#2b1d12'), hex('#4a3020'), hex('#6b4a2a'), hex('#1a1a1a'), hex('#9a6b3a'), hex('#8a8a86')];
const WHITE = 0.86;
const atlasInfo = {};
function getAtlas(key) {
  if (atlasInfo[key]) return atlasInfo[key];
  const t = TEAMS[key], tex = numberAtlas({ numberColor: t.numberColor, numberOutline: t.numberOutline }, 128), c = tex.image;
  const g = c.getContext('2d', { willReadFrequently: true }); return (atlasInfo[key] = { canvas: c, data: g.getImageData(0, 0, c.width, c.height), cw: tex.cellW, ch: tex.cellH, w: c.width, h: c.height });
}
const compStats = { n: 0, ms: 0 };
function composite({ sheet, frame, teamKey, number, skin, hair }) {
  const tc = performance.now(), team = TEAMS[teamKey], B = cpuSheets[sheet + '.beauty'], M = cpuSheets[sheet + '.' + (sheet === 'gk' ? 'plain' : team.pattern)], cols = GRID.cols;
  const ox = (frame % cols) * F, oy = Math.floor(frame / cols) * F, out = new ImageData(F, F), o = out.data, bd = B.data, md = M.data, bw = B.width;
  const atlas = getAtlas(teamKey), ad = atlas.data.data, tint = [null, team.primary, team.secondary, team.shorts, team.socks, team.gloves, team.primary, skin, hair];
  for (let y = 0; y < F; y++) for (let x = 0; x < F; x++) {
    const si = ((oy + y) * bw + ox + x) * 4, di = (y * F + x) * 4, a = bd[si + 3]; if (!a) continue;
    let r = bd[si], g = bd[si + 1], b = bd[si + 2]; const reg = md[si], t = reg <= 8 ? tint[reg] : null;
    if (t) { const k = 1 / WHITE; r = Math.min(255, r * t[0] / 255 * k); g = Math.min(255, g * t[1] / 255 * k); b = Math.min(255, b * t[2] / 255 * k); }
    if (reg === 6) {
      const u = md[si + 1] / 255, v = md[si + 2] / 255, px = Math.min(atlas.w - 1, ((number - 1) % 4) * atlas.cw + u * atlas.cw), py = Math.floor((number - 1) / 4) * atlas.ch + (1 - v) * atlas.ch;
      const ai = ((py | 0) * atlas.w + (px | 0)) * 4, na = ad[ai + 3] / 255, shade = Math.min(1.1, (bd[si] * 0.3 + bd[si + 1] * 0.59 + bd[si + 2] * 0.11) / 255 / WHITE);
      r = r * (1 - na) + ad[ai] * shade * na; g = g * (1 - na) + ad[ai + 1] * shade * na; b = b * (1 - na) + ad[ai + 2] * shade * na;
    }
    o[di] = r; o[di + 1] = g; o[di + 2] = b; o[di + 3] = a;
  }
  const c = document.createElement('canvas'); c.width = F; c.height = F; c.getContext('2d').putImageData(out, 0, 0); compStats.n++; compStats.ms += performance.now() - tc; return c;
}
const texCache = new Map();
function spriteTexture(opts) {
  const key = [opts.sheet, opts.frame, opts.teamKey, opts.number, opts.si, opts.hi].join('|');
  if (!texCache.has(key)) { const t = Texture.from(composite(opts)); t.source.autoGenerateMipmaps = true; t.source.style.mipmapFilter = 'linear'; t.source.style.scaleMode = 'linear'; texCache.set(key, t); }
  return texCache.get(key);
}

// ---------------- GPU tint path ----------------
const VERT = `in vec2 aPosition; in vec2 aUV; out vec2 vUV; uniform mat3 uProjectionMatrix; uniform mat3 uWorldTransformMatrix; uniform mat3 uTransformMatrix;
void main(){ mat3 mvp = uProjectionMatrix * uWorldTransformMatrix * uTransformMatrix; gl_Position = vec4((mvp * vec3(aPosition, 1.0)).xy, 0.0, 1.0); vUV = aUV; }`;
const FRAG = `in vec2 vUV; out vec4 finalColor; uniform sampler2D uBeauty; uniform sampler2D uMask; uniform sampler2D uAtlas;
uniform vec3 uP; uniform vec3 uS; uniform vec3 uSh; uniform vec3 uSo; uniform vec3 uG; uniform vec3 uSk; uniform vec3 uH; uniform vec4 uCell;
void main(){
  vec4 b = texture(uBeauty, vUV); if (b.a < 0.003) { finalColor = vec4(0.0); return; }
  vec3 c = b.rgb / b.a; float id = floor(texture(uMask, vUV).r * 255.0 + 0.5);
  vec3 t = vec3(-1.0);
  if (id == 1.0 || id == 6.0) t = uP; else if (id == 2.0) t = uS; else if (id == 3.0) t = uSh; else if (id == 4.0) t = uSo; else if (id == 5.0) t = uG; else if (id == 7.0) t = uSk; else if (id == 8.0) t = uH;
  if (t.x >= 0.0) c = min(c * t / ${WHITE.toFixed(2)}, vec3(1.0));
  if (id == 6.0) { vec4 m = texture(uMask, vUV); vec4 a = texture(uAtlas, uCell.xy + vec2(m.g, 1.0 - m.b) * uCell.zw); float shade = min(1.1, dot(b.rgb / b.a, vec3(0.3, 0.59, 0.11)) / ${WHITE.toFixed(2)}); c = mix(c, a.rgb / max(a.a, 0.001) * shade, a.a); }
  finalColor = vec4(c * b.a, b.a);
}`;
const gpuTex = {};
const gpuTexture = async (k, nearest) => { if (!gpuTex[k]) { const img = await sheetImg(k); const t = Texture.from(img); if (nearest) { t.source.style.scaleMode = 'nearest'; t.source.autoGenerateMipmaps = false; } else { t.source.autoGenerateMipmaps = true; t.source.style.mipmapFilter = 'linear'; t.source.style.scaleMode = 'linear'; } gpuTex[k] = t; } return gpuTex[k]; };
const atlasTex = {};
const gpuAtlas = (key) => (atlasTex[key] ||= (() => { const a = getAtlas(key); const t = Texture.from(a.canvas); t.source.autoGenerateMipmaps = false; t.source.style.scaleMode = 'linear'; return t; })());
function gpuSprite(p, left, top, size, frame) {
  const team = TEAMS[p.team], sheet = p.gk ? 'gk' : 'out', pat = p.gk ? 'plain' : team.pattern, cols = GRID.cols, rows = GRID.rows || Math.ceil(64 / cols), SW = cols * F, SH = rows * F;
  const u0 = (frame % cols) * F / SW, v0 = Math.floor(frame / cols) * F / SH, du = F / SW, dv = F / SH, at = getAtlas(p.team), n = p.n - 1;
  const geo = new MeshGeometry({ positions: new Float32Array([left, top, left + size, top, left + size, top + size, left, top + size]), uvs: new Float32Array([u0, v0, u0 + du, v0, u0 + du, v0 + dv, u0, v0 + dv]), indices: new Uint32Array([0, 1, 2, 0, 2, 3]) });
  const n3 = (c) => ({ value: c.map((x) => x / 255), type: 'vec3<f32>' });
  const shader = Shader.from({ gl: { vertex: VERT, fragment: FRAG }, resources: {
    uBeauty: gpuTex[sheet + '.beauty'].source, uMask: gpuTex[sheet + '.' + pat].source, uAtlas: gpuAtlas(p.team).source,
    tint: { uP: n3(team.primary), uS: n3(team.secondary), uSh: n3(team.shorts), uSo: n3(team.socks), uG: n3(team.gloves), uSk: n3(p.skin), uH: n3(p.hair), uCell: { value: [(n % 4) * at.cw / at.w, Math.floor(n / 4) * at.ch / at.h, at.cw / at.w, at.ch / at.h], type: 'vec4<f32>' } } } });
  return new Mesh({ geometry: geo, shader });
}

// ---------------- scene data (identical for every mock-up) ----------------
const BALL = { x: 6, z: -14 };
const S_POS = [null, [0, 70.4], [-20, 55], [0, 58], [20, 55], [-30, 36], [0, 38], [30, 36], [-10, 16], [12, 12], [-28, -4], [-2, -8], [26, -2], [-22, -24], [4, -30], [24, -22]];
const roster = [];
for (let n = 1; n <= 15; n++) roster.push({ team: n === 1 ? 'SG' : 'S', n, x: S_POS[n][0], z: S_POS[n][1], gk: n === 1 });
roster.push({ team: 'CG', n: 1, x: 0, z: -70.4, gk: true });
for (let k = 2; k <= 15; k++) { const o = S_POS[17 - k]; let dx = (k % 2 ? 1.8 : -1.8), dz = k <= 7 ? -2.6 : k >= 10 ? 2.6 : 0; if (k === 8 || k === 9) dx = k === 8 ? 2.4 : -2.4; roster.push({ team: 'C', n: k, x: o[0] + dx, z: o[1] + dz, gk: false }); }
roster.forEach((p, i) => { p.skin = SKINS[(p.n * 7 + (p.team[0] === 'C' ? 3 : 0)) % SKINS.length]; p.hair = HAIRS[(p.n * 5 + i) % HAIRS.length]; p.a = bx(p.x); p.b = bz(p.z);
  const fa = (BALL.x - p.x) * U_ACROSS, fb = (BALL.z - p.z) * U_ALONG, jit = (((p.n * 37 + (p.team[0] === 'C' ? 11 : 0)) % 9) - 4) * 0.06, ang = Math.atan2(fa, fb) + (p.gk ? 0 : jit); p.fa = Math.sin(ang); p.fb = Math.cos(ang); });

// ---------------- cameras: production projection + a uniform framing wrapper (zoom + offset only) ----------------
const P = [540, 960], L = [960, 540];
const CAMS = {
  behind: { label: 'Behind the goals', camera: { heightUnits: +(q.get('bh') || 22), distanceBehindUnits: 40, lookAtUnits: +(q.get('ba') || 30), nearCropUnits: 30 }, orbit: null, screen: L, pad: [26, 56, 20, 20], kmax: 3, anchorY: +(q.get('ay') || 0.7) },
  diag: { label: 'Elevated diagonal sideline', camera: DEFAULT_GOAL_VIEW_CAMERA, orbit: { yawDeg: +(q.get('yaw') || -34), elevationDeg: +(q.get('el') || 26), zoom: 1 }, screen: L, pad: [26, 56, 20, 20], kmax: 4, focus: (p) => p.z >= -34 },
  elevbehind: { label: 'Elevated behind the goals', camera: DEFAULT_GOAL_VIEW_CAMERA, orbit: { yawDeg: 0, elevationDeg: 46, zoom: 1 }, screen: P, pad: [30, 56, 30, 30], kmax: 3 },
  half: { label: 'Half-pitch tactical', camera: { heightUnits: 90, distanceBehindUnits: 70, lookAtUnits: 118, nearCropUnits: 30 }, orbit: { yawDeg: 0, elevationDeg: null, zoom: 1.9 }, screen: P, pad: [26, 56, 30, 30], kmax: 4, focus: (p) => p.z >= -16 },
  full: { label: 'Full-pitch tactical', camera: DEFAULT_GOAL_VIEW_CAMERA, orbit: null, screen: P, pad: [26, 56, 26, 26], kmax: 3 },
};
const C = CAMS[camKey]; if (q.get('fz')) C.focus = (p) => p.z >= +q.get('fz'); if (q.get('kmax')) C.kmax = +q.get('kmax');
function frameProjection(def) {
  const [W, H] = def.screen, base = createGoalViewProjection(def.camera, { width: W, height: H }, { orbit: def.orbit });
  let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9;
  for (const p of roster) { if (def.focus && !def.focus(p)) continue; const f = base.project(p.a, p.b, 0), h = base.project(p.a, p.b, 1.85 * U_PER_M * FITS); if (!f || !h) continue; const hw = 0.42 * base.cameraGroundScale(p.a, p.b).across * U_ACROSS * FITS;
    x0 = Math.min(x0, f.x - hw, h.x - hw); x1 = Math.max(x1, f.x + hw, h.x + hw); y0 = Math.min(y0, f.y, h.y); y1 = Math.max(y1, f.y, h.y); }
  const [pl, pt, pb, pr] = def.pad, k = Math.min(def.kmax, (W - pl - pr) / (x1 - x0), (H - pt - pb) / (y1 - y0)), tx = (W - (x1 - x0) * k) / 2 - x0 * k, ty = pt + ((H - pt - pb) - (y1 - y0) * k) * (def.anchorY ?? 0.5) - y0 * k;
  const proj = (a, b, h = 0) => { const p = base.project(a, b, h); return p ? { ...p, x: p.x * k + tx, y: p.y * k + ty } : p; };
  const gsw = (fn) => (a, b) => { const g = fn(a, b); return { ...g, across: g.across * k, along: g.along * k }; };
  return { project: proj, groundScale: gsw(base.groundScale), cameraGroundScale: gsw(base.cameraGroundScale), depthOf: base.depthOf, yawRad: base.yawRad, fitK: k };
}
const BACK = 0x13221d;
const app = new Application();
await app.init({ width: C.screen[0], height: C.screen[1], resolution: DPR, autoDensity: true, background: BACK, antialias: true, preference: 'webgl' });
document.body.style.margin = '0'; document.body.appendChild(app.canvas);
const projection = frameProjection(C);
const metrics = { cam: camKey, scale: SCALE, lab: LAB, tint: TINT, dpr: DPR, frame: F, fitK: +projection.fitK.toFixed(3), screen: C.screen };

const A0 = -110, A1 = 210, B0 = -170, B1 = 190, PPU = 5;
function pitchCanvas() {
  const c = document.createElement('canvas'); c.width = (A1 - A0) * PPU; c.height = (B1 - B0) * PPU; const g = c.getContext('2d'); const X = (a) => (a - A0) * PPU, Y = (b) => (b - B0) * PPU;
  for (let i = -12; i < 14; i++) { g.fillStyle = (i & 1) ? '#637e46' : '#6e894e'; g.fillRect(0, Y(i * 16), c.width, 16 * PPU + 1); }
  const F2 = 34 * PPU, fade = (x0, y0, x1, y1, r) => { const gr = g.createLinearGradient(x0, y0, x1, y1); gr.addColorStop(0, 'rgba(19,34,29,1)'); gr.addColorStop(1, 'rgba(19,34,29,0)'); g.fillStyle = gr; g.fillRect(...r); };
  fade(0, 0, 0, F2 * 1.6, [0, 0, c.width, F2 * 1.6]); fade(0, 0, F2, 0, [0, 0, F2, c.height]); fade(c.width, 0, c.width - F2, 0, [c.width - F2, 0, F2, c.height]); fade(0, c.height, 0, c.height - F2, [0, c.height - F2, c.width, F2]);
  g.strokeStyle = 'rgba(244,247,244,0.9)'; g.lineWidth = 0.9 * 8 * 0.45; const Ln = (a0, b0, a1, b1) => { g.beginPath(); g.moveTo(X(a0), Y(b0)); g.lineTo(X(a1), Y(b1)); g.stroke(); };
  g.strokeRect(X(2), Y(2), 96 * PPU, 156 * PPU);
  for (const d of [13, 20, 45, 65]) for (const s of [-1, 1]) { const b = 80 + s * (78 - d * U_ALONG); Ln(2, b, 98, b); } Ln(2, 80, 98, 80);
  for (const s of [-1, 1]) { const bE = 80 + s * 78, dir = -s; const rect = (wM, dM) => { const w = wM * U_ACROSS, d = dM * U_ALONG; g.strokeRect(X(50 - w / 2), Y(dir < 0 ? bE - d : bE), w * PPU, d * PPU); }; rect(14, 4.5); rect(19, 13);
    g.beginPath(); const cb = 80 + s * (78 - 20 * U_ALONG), a0 = s > 0 ? Math.PI : 0; g.save(); g.translate(X(50), Y(cb)); g.scale(U_ACROSS, U_ALONG); g.arc(0, 0, 13 * PPU, a0, a0 + Math.PI); g.restore(); g.stroke(); }
  return c;
}
const world = new Container(); app.stage.addChild(world);
{ const c = document.createElement('canvas'); c.width = 4; c.height = 256; const g = c.getContext('2d'), gr = g.createLinearGradient(0, 0, 0, 256); gr.addColorStop(0, '#0b1712'); gr.addColorStop(1, '#25392e'); g.fillStyle = gr; g.fillRect(0, 0, 4, 256); const s = new Sprite(Texture.from(c)); s.width = C.screen[0]; s.height = C.screen[1]; world.addChild(s); }
{
  const mesh = new PerspectiveMesh({ texture: Texture.from(pitchCanvas()), verticesX: 28, verticesY: 28 }), Pp = (a, b) => projection.project(a, b) || { x: NaN, y: NaN };
  const tl = Pp(A0, B0), tr = Pp(A1, B0), br = Pp(A1, B1), bl = Pp(A0, B1); mesh.setCorners(tl.x, tl.y, tr.x, tr.y, br.x, br.y, bl.x, bl.y); world.addChild(mesh);
  const gl = new Graphics(); world.addChild(gl), toS = (p) => projection.project(p[0], p[1], p[2]);
  for (const end of ['far', 'near']) { const G = buildGoalGeometry(end);
    for (const panel of G.netPanels) { const pts = panel.map(toS); if (pts.some((p) => !p)) continue; gl.poly(pts.flatMap((p) => [p.x, p.y])).fill({ color: 0xffffff, alpha: 0.07 }); }
    for (const s of G.netLines) { const a = toS(s.from), b = toS(s.to); if (a && b) gl.moveTo(a.x, a.y).lineTo(b.x, b.y).stroke({ color: 0xffffff, width: 0.7, alpha: 0.25 }); }
    const k = Math.max(1.5, projection.groundScale(50, end === 'near' ? 158 : 2).across * 0.35);
    for (const s of [...G.uprights, G.crossbar]) { const a = toS(s.from), b = toS(s.to); if (a && b) gl.moveTo(a.x, a.y).lineTo(b.x, b.y).stroke({ color: 0xf5f7f5, width: k, alpha: 1 }); } }
}
var toS;

// ---------------- players ----------------
const players = new Container(); world.addChild(players);
const overlays = new Container(); world.addChild(overlays);
const need = new Set(); for (const p of roster) { need.add(p.gk ? 'gk.beauty' : 'out.beauty'); need.add(p.gk ? 'gk.plain' : 'out.' + TEAMS[p.team].pattern); }
if (TINT === 'cpu') await Promise.all([...need].map(cpuSheet)); else for (const k of need) await gpuTexture(k, !k.endsWith('beauty'));
probe.heapAfterSheets = performance.memory ? performance.memory.usedJSHeapSize : 0; metrics.loadAssetsMs = Math.round(performance.now() - t0); metrics.sheetsLoaded = [...need];
const stat = { eb: {}, heights: [], elevErr: [], mags: [], feet: [] };
function drawPlayer(p) {
  const foot = projection.project(p.a, p.b, 0); if (!foot || foot.x < -20 || foot.x > C.screen[0] + 20 || foot.y < -20 || foot.y > C.screen[1] + 40) return null;
  const gs = projection.cameraGroundScale(p.a, p.b), pxPerM = gs.across * U_ACROSS, spriteScale = (pxPerM / PPM) * SCALE;
  const cY = Math.cos(projection.yawRad), sY = Math.sin(projection.yawRad), fr = p.fa * cY + p.fb * sY, ft = -p.fa * sY + p.fb * cY, phi = ((Math.atan2(fr, ft) * 180 / Math.PI) + 360) % 360, yi = Math.round(phi / 22.5) % 16;
  const E = Math.asin(Math.min(1, gs.along / gs.across)) * 180 / Math.PI; let ei = 0; for (let i = 1; i < ELEVS.length; i++) if (Math.abs(ELEVS[i] - E) < Math.abs(ELEVS[ei] - E)) ei = i;
  const frame = ei * 16 + yi; let node;
  if (TINT === 'gpu') node = gpuSprite(p, foot.x - AX * F * spriteScale, foot.y - AY * F * spriteScale, F * spriteScale, frame);
  else { node = new Sprite(spriteTexture({ sheet: p.gk ? 'gk' : 'out', frame, teamKey: p.team, number: p.n, skin: p.skin, hair: p.hair, si: p.n, hi: p.team })); node.anchor.set(AX, AY); node.position.set(foot.x, foot.y); node.scale.set(spriteScale); }
  const spriteH = 1.8 * PPM * Math.cos(ELEVS[ei] * Math.PI / 180) * spriteScale + 0.0; // upright height of a 1.8 m player at the baked elevation
  stat.heights.push(spriteH); stat.eb[ELEVS[ei]] = (stat.eb[ELEVS[ei]] || 0) + 1; stat.elevErr.push(Math.abs(ELEVS[ei] - E)); stat.mags.push(spriteScale * DPR); stat.feet.push([p.team + p.n, +foot.x.toFixed(2), +foot.y.toFixed(2)]);
  return { node, depth: projection.depthOf(p.a, p.b), foot, spriteH, w: 0.62 * pxPerM * SCALE, p };
}
const list = roster.map(drawPlayer).filter(Boolean).sort((x, y) => x.depth - y.depth); list.forEach((e) => players.addChild(e.node));

// ---------------- label systems (positions of players are never touched) ----------------
const FONT = '"Barlow Condensed","Arial Narrow",Arial,sans-serif';
const lab = { shown: 0, hidden: 0, hiddenByCollision: 0, hiddenBySize: 0, moved: 0 };
function labelStyle(e, mode) {
  const h = e.spriteH;
  if (mode === 'n1') return { kind: 'float', fs: 11 };
  if (mode === 'n2') return { kind: 'badge', fs: 8.5 };
  // n3: automatic by projected player height — tiny players get a compact badge (kit number unreadable), mid-size a floating number, large players none (kit number legible)
  if (h < NOLAB_BELOW) return null; if (h < 34) return { kind: 'badge', fs: Math.max(7.5, Math.min(9, h * 0.3)) }; if (h < 62) return { kind: 'float', fs: Math.max(9, Math.min(11.5, h * 0.24)) }; return 'big';
}
if (LAB !== 'off') {
  const placed = [], hit = (a, b) => a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;
  const bodies = list.map((e) => ({ x: e.foot.x - e.w / 2, y: e.foot.y - e.spriteH, w: e.w, h: e.spriteH, e }));
  for (const e of [...list].reverse()) { // nearest (drawn last) gets first pick
    const st = labelStyle(e, LAB);
    if (st === null) { lab.hidden++; lab.hiddenBySize++; continue; } if (st === 'big') { lab.hidden++; lab.hiddenBySize++; continue; }
    const t = TEAMS[e.p.team], str = String(e.p.n), isB = st.kind === 'badge', lh = isB ? st.fs + 4 : st.fs + 2, lw = isB ? Math.max(lh, str.length * st.fs * 0.62 + 6) : str.length * st.fs * 0.6 + 2;
    const top = e.foot.y - e.spriteH, cands = []; for (const dy of [0, lh + 1]) for (const dx of [0, -(lw * 0.85 + e.w * 0.25), lw * 0.85 + e.w * 0.25]) cands.push([dx, dy]);
    let spot = null;
    for (const [dx, dy] of cands) {
      const r = { x: e.foot.x + dx - lw / 2, y: top - 2 - lh - dy, w: lw, h: lh }; if (r.x < 2 || r.y < 2 || r.x + r.w > C.screen[0] - 2) continue;
      if (placed.some((o) => hit(r, o))) continue; if (bodies.some((b) => b.e !== e && hit(r, { x: b.x + b.w * 0.15, y: b.y + b.h * 0.1, w: b.w * 0.7, h: b.h * 0.9 }))) continue; spot = { r, dy, dx }; break;
    }
    if (!spot) { lab.hidden++; lab.hiddenByCollision++; continue; } placed.push(spot.r); lab.shown++; if (spot.dx || spot.dy) lab.moved++;
    const cx = spot.r.x + lw / 2, cy = spot.r.y + lh / 2;
    if (isB) { const g = new Graphics(); g.roundRect(spot.r.x, spot.r.y, lw, lh, lh / 2.4).fill({ color: t.pill, alpha: 0.92 }).stroke({ color: 0xffffff, width: 0.9, alpha: 0.85 }); overlays.addChild(g);
      const tx = new Text({ text: str, style: { fill: 0xffffff, fontSize: st.fs, fontWeight: '800', fontFamily: FONT } }); tx.resolution = DPR * 1.5; tx.anchor.set(0.5); tx.position.set(cx, cy + 0.3); overlays.addChild(tx); }
    else { const tx = new Text({ text: str, style: { fill: 0xffffff, fontSize: st.fs, fontWeight: '800', fontFamily: FONT, stroke: { color: 0x0b1428, width: 2.6, join: 'round' } } }); tx.resolution = DPR * 1.5; tx.anchor.set(0.5); tx.position.set(cx, cy); overlays.addChild(tx); }
  }
}
// optional vignette + disclosure
if (VIG) { const c = document.createElement('canvas'); c.width = 256; c.height = 256; const g = c.getContext('2d'), gr = g.createRadialGradient(128, 128, 60, 128, 128, 200); gr.addColorStop(0, 'rgba(8,16,12,0)'); gr.addColorStop(1, 'rgba(8,16,12,0.55)'); g.fillStyle = gr; g.fillRect(0, 0, 256, 256); const s = new Sprite(Texture.from(c)); s.width = C.screen[0]; s.height = C.screen[1]; app.stage.addChild(s); }
if (DISC) { const t = new Text({ text: `Players enlarged ×${SCALE.toFixed(1)} for clarity`, style: { fill: 0xe2e8f0, fontSize: 10.5, fontFamily: 'Arial', fontWeight: '600' } }); t.alpha = 0.7; t.resolution = DPR * 1.5; t.anchor.set(1, 1); t.position.set(C.screen[0] - 8, C.screen[1] - 6); app.stage.addChild(t); }
if (q.get('caption') === '1') { const t = new Text({ text: `${C.label} · ${TINT} · ${F}px`, style: { fill: 0xe2e8f0, fontSize: 11, fontFamily: 'Arial', fontWeight: '700' } }); t.position.set(8, 6); app.stage.addChild(t); }

app.renderer.render(app.stage); const te = performance.now();
app.stage.boundsArea = new Rectangle(0, 0, C.screen[0], C.screen[1]);
const ex = app.renderer.extract.canvas({ target: app.stage, frame: new Rectangle(0, 0, C.screen[0], C.screen[1]), resolution: DPR });
window.__export = () => ex.toDataURL('image/png'); metrics.exportExtractMs = Math.round(performance.now() - te); metrics.exportPixels = [ex.width, ex.height];
const med = (a) => { const s = a.filter(Number.isFinite).sort((x, y) => x - y); return s.length ? +s[s.length >> 1].toFixed(2) : null; };
metrics.players = list.length; metrics.heightPx = { min: +Math.min(...stat.heights).toFixed(1), median: med(stat.heights), max: +Math.max(...stat.heights).toFixed(1) }; metrics.magDpr = { median: med(stat.mags), max: +Math.max(...stat.mags).toFixed(2) };
metrics.medianElevErrDeg = med(stat.elevErr); metrics.labels = lab; metrics.elevBins = stat.eb; metrics.feet = stat.feet;
metrics.composite = { count: compStats.n, totalMs: +compStats.ms.toFixed(1), msEach: compStats.n ? +(compStats.ms / compStats.n).toFixed(2) : 0 }; metrics.pixiTextures = texCache.size + Object.keys(gpuTex).length;
probe.heapAfterScene = performance.memory ? performance.memory.usedJSHeapSize : 0; metrics.probe = probe;
window.__release = () => { for (const t of texCache.values()) t.destroy(true); texCache.clear(); for (const k of Object.keys(cpuSheets)) delete cpuSheets[k]; for (const k of Object.keys(imgs)) delete imgs[k]; for (const t of Object.values(gpuTex)) t.destroy(true); for (const k of Object.keys(gpuTex)) delete gpuTex[k]; players.removeChildren(); };
window.__metrics = metrics; window.__ready = true;
