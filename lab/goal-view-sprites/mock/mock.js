// Isolated Pixi 8 sprite mock-up. Reuses the REAL goalViewCamera.ts / goalViewGoalGeometry.ts (pure maths) unchanged.
import { Application, Container, Graphics, PerspectiveMesh, Sprite, Text, Texture, Rectangle } from 'pixi.js';
import { createGoalViewProjection, DEFAULT_GOAL_VIEW_CAMERA } from '../../../src/experimental/goal-view/goalViewCamera.ts';
import { buildGoalGeometry } from '../../../src/experimental/goal-view/goalViewGoalGeometry.ts';
import { numberAtlas } from '../../goal-view-3d-players/src/textures.js';

const q = new URLSearchParams(location.search);
const mode = q.get('mode') || 'pitch';              // pitch | closeup
const mock = q.get('mock') || 'A';                  // A true scale | B enlarged | C enlarged + number overlays
const camKey = q.get('cam') || 'default';           // default | behind | elevated | half
const SCALE = +(q.get('scale') || (mock === 'A' ? 1 : 2));
const YAWS = +(q.get('yaws') || 16);                // 16 | 8 baked directions used
const OVERLAY = mock === 'C' || q.get('overlay') === '1';
const OVERLAY_BELOW_PX = +(q.get('ovpx') || 40);
const DPR = +(q.get('dpr') || 2);
const ASSET = q.get('assets') || '../assets/main_';

const U_ACROSS = 96 / 88, U_ALONG = 156 / 145, U_PER_M = (U_ACROSS + U_ALONG) / 2;
const bx = (x) => 50 + x * U_ACROSS, bz = (z) => 80 + z * U_ALONG;

// ---------------- assets + tint compositor ----------------
const loadImg = (src) => new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = () => rej(new Error('load ' + src)); i.src = src; });
const toData = (img) => { const c = document.createElement('canvas'); c.width = img.width; c.height = img.height; const g = c.getContext('2d', { willReadFrequently: true }); g.drawImage(img, 0, 0); return g.getImageData(0, 0, c.width, c.height); };
const t0 = performance.now();
const manifest = await (await fetch(ASSET + 'manifest.json')).json();
const F = manifest.frame, ELEVS = manifest.elevs, GRID = manifest.grid, AX = manifest.ax, AY = manifest.ay, PPM = manifest.ppm;
const [outBeauty, gkBeauty, mPlain, mBand, mHoops, gkPlain] = await Promise.all(['outfield_beauty.png', 'gk_beauty.png', 'outfield_mask_plain.png', 'outfield_mask_band.png', 'outfield_mask_hoops.png', 'gk_mask_plain.png'].map((n) => loadImg(ASSET + n).then(toData)));
const SHEETS = { out: { beauty: outBeauty, mask: { plain: mPlain, band: mBand, hoops: mHoops } }, gk: { beauty: gkBeauty, mask: { plain: gkPlain } } };
const loadMs = performance.now() - t0;

const hex = (s) => { const n = parseInt(s.replace('#', ''), 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255]; };
const TEAMS = {
  S: { name: 'Shamrocks', pattern: 'band', primary: hex('#f4f6f4'), secondary: hex('#15803d'), shorts: hex('#166534'), socks: hex('#166534'), gloves: hex('#f97316'), numberColor: '#14532d', numberOutline: '#ffffff', pill: '#15803d' },
  SG: { name: 'Shamrocks GK', pattern: 'plain', primary: hex('#f97316'), secondary: hex('#111827'), shorts: hex('#111827'), socks: hex('#111827'), gloves: hex('#fde047'), numberColor: '#111827', numberOutline: '#ffffff', pill: '#f97316' },
  C: { name: 'Carraturk', pattern: 'plain', primary: hex('#1d4ed8'), secondary: hex('#facc15'), shorts: hex('#1e3a8a'), socks: hex('#1d4ed8'), gloves: hex('#a3e635'), numberColor: '#facc15', numberOutline: '#0b1e5a', pill: '#1d4ed8' },
  CG: { name: 'Carraturk GK', pattern: 'plain', primary: hex('#111827'), secondary: hex('#a3e635'), shorts: hex('#111827'), socks: hex('#111827'), gloves: hex('#f97316'), numberColor: '#a3e635', numberOutline: '#0a0f1a', pill: '#334155' },
};
const SKINS = [hex('#f1c9a5'), hex('#e0ac86'), hex('#c98f67'), hex('#a86f4c'), hex('#7d4f35')], HAIRS = [hex('#2b1d12'), hex('#4a3020'), hex('#6b4a2a'), hex('#1a1a1a'), hex('#9a6b3a'), hex('#8a8a86')];
const WHITE = 0.86; // lit-white reference of the beauty pass
const atlasCache = {};
const atlasFor = (key) => (atlasCache[key] ||= (() => { const t = TEAMS[key]; const c = numberAtlas({ numberColor: t.numberColor, numberOutline: t.numberOutline }, 128).source || null; return c; })());
const atlasData = {};
function getAtlas(key) {
  if (atlasData[key]) return atlasData[key];
  const t = TEAMS[key], tex = numberAtlas({ numberColor: t.numberColor, numberOutline: t.numberOutline }, 128), c = tex.image;
  const g = c.getContext('2d', { willReadFrequently: true }); atlasData[key] = { data: g.getImageData(0, 0, c.width, c.height), cw: tex.cellW, ch: tex.cellH, w: c.width };
  return atlasData[key];
}
const compStats = { n: 0, ms: 0 };
/** Composite one baked frame with team tints + number into a 256² canvas. */
function composite({ sheet, frame, teamKey, number, skin, hair }) {
  const tc = performance.now();
  const team = TEAMS[teamKey], S = SHEETS[sheet], B = S.beauty, M = (S.mask[team.pattern] || S.mask.plain), cols = GRID.cols;
  const ox = (frame % cols) * F, oy = Math.floor(frame / cols) * F;
  const out = new ImageData(F, F), o = out.data, bd = B.data, md = M.data, bw = B.width;
  const atlas = getAtlas(teamKey), ad = atlas.data.data, tint = [null, team.primary, team.secondary, team.shorts, team.socks, team.gloves, team.primary, skin, hair];
  for (let y = 0; y < F; y++) for (let x = 0; x < F; x++) {
    const si = ((oy + y) * bw + ox + x) * 4, di = (y * F + x) * 4, a = bd[si + 3];
    if (!a) continue;
    let r = bd[si], g = bd[si + 1], b = bd[si + 2];
    const reg = md[si];
    const t = reg <= 8 ? tint[reg] : null;
    if (t) { const k = 1 / WHITE; r = Math.min(255, r * t[0] / 255 * k); g = Math.min(255, g * t[1] / 255 * k); b = Math.min(255, b * t[2] / 255 * k); }
    if (reg === 6) {
      const u = md[si + 1] / 255, v = md[si + 2] / 255, px = Math.min(atlas.w - 1, ((number - 1) % 4) * atlas.cw + u * atlas.cw), py = Math.floor((number - 1) / 4) * atlas.ch + (1 - v) * atlas.ch;
      const ai = ((py | 0) * atlas.w + (px | 0)) * 4, na = ad[ai + 3] / 255, shade = Math.min(1.1, (bd[si] * 0.3 + bd[si + 1] * 0.59 + bd[si + 2] * 0.11) / 255 / WHITE);
      r = r * (1 - na) + ad[ai] * shade * na; g = g * (1 - na) + ad[ai + 1] * shade * na; b = b * (1 - na) + ad[ai + 2] * shade * na;
    }
    o[di] = r; o[di + 1] = g; o[di + 2] = b; o[di + 3] = a;
  }
  const c = document.createElement('canvas'); c.width = F; c.height = F; c.getContext('2d').putImageData(out, 0, 0);
  compStats.n++; compStats.ms += performance.now() - tc; return c;
}
const texCache = new Map();
function spriteTexture(opts) {
  const key = [opts.sheet, opts.frame, opts.teamKey, opts.number, opts.si, opts.hi].join('|');
  if (!texCache.has(key)) { const t = Texture.from(composite(opts)); t.source.autoGenerateMipmaps = true; t.source.style.mipmapFilter = 'linear'; t.source.style.scaleMode = 'linear'; texCache.set(key, t); }
  return texCache.get(key);
}

// ---------------- scene data (same positions for every mock-up) ----------------
const BALL = { x: 6, z: -14 };
const S_POS = [null, [0, 70.4], [-20, 55], [0, 58], [20, 55], [-30, 36], [0, 38], [30, 36], [-10, 16], [12, 12], [-28, -4], [-2, -8], [26, -2], [-22, -24], [4, -30], [24, -22]];
const roster = [];
for (let n = 1; n <= 15; n++) roster.push({ team: n === 1 ? 'SG' : 'S', n, x: S_POS[n][0], z: S_POS[n][1], gk: n === 1 });
roster.push({ team: 'CG', n: 1, x: 0, z: -70.4, gk: true });
for (let k = 2; k <= 15; k++) { const o = S_POS[17 - k]; let dx = (k % 2 ? 1.8 : -1.8), dz = k <= 7 ? -2.6 : k >= 10 ? 2.6 : 0; if (k === 8 || k === 9) dx = k === 8 ? 2.4 : -2.4; roster.push({ team: 'C', n: k, x: o[0] + dx, z: o[1] + dz, gk: false }); }
roster.forEach((p, i) => { p.skin = SKINS[(p.n * 7 + (p.team[0] === 'C' ? 3 : 0)) % SKINS.length]; p.hair = HAIRS[(p.n * 5 + i) % HAIRS.length]; p.a = bx(p.x); p.b = bz(p.z);
  const fa = (BALL.x - p.x) * U_ACROSS, fb = (BALL.z - p.z) * U_ALONG; const jit = (((p.n * 37 + (p.team[0] === 'C' ? 11 : 0)) % 9) - 4) * 0.06; const ang = Math.atan2(fa, fb) + (p.gk ? 0 : jit); p.fa = Math.sin(ang); p.fb = Math.cos(ang); });

// ---------------- cameras (all through the production projection) ----------------
const CAMS = {
  default: { camera: DEFAULT_GOAL_VIEW_CAMERA, orbit: null, screen: [540, 800], label: 'Default full-pitch (Camera C)' },
  behind: { camera: { heightUnits: 14, distanceBehindUnits: 40, lookAtUnits: 80, nearCropUnits: 30 }, orbit: null, screen: [960, 600], label: 'Behind-the-goals' },
  elevated: { camera: DEFAULT_GOAL_VIEW_CAMERA, orbit: { yawDeg: 0, elevationDeg: 60, zoom: 1 }, screen: [540, 800], label: 'Elevated tactical (60°)' },
  half: { camera: { heightUnits: 90, distanceBehindUnits: 70, lookAtUnits: 118, nearCropUnits: 30 }, orbit: { yawDeg: 0, elevationDeg: null, zoom: 1.9 }, screen: [540, 800], label: 'Half-pitch' },
};

const BACK = 0x13221d;
const app = new Application();
const C = mode === 'closeup' ? { screen: [+(q.get('w') || 1700), +(q.get('h') || 900)] } : CAMS[camKey];
await app.init({ width: C.screen[0], height: C.screen[1], resolution: DPR, autoDensity: true, background: BACK, antialias: true, preference: 'webgl' });
document.body.style.margin = '0'; document.body.appendChild(app.canvas);
const metrics = { mode, mock, camKey, scale: SCALE, yaws: YAWS, dpr: DPR, loadAssetsMs: Math.round(loadMs) };

// ---------------- pitch texture (board units, expanded margins) ----------------
const A0 = -40, A1 = 140, B0 = -40, B1 = 190, PPU = 8;
function pitchCanvas() {
  const c = document.createElement('canvas'); c.width = (A1 - A0) * PPU; c.height = (B1 - B0) * PPU; const g = c.getContext('2d');
  const X = (a) => (a - A0) * PPU, Y = (b) => (b - B0) * PPU;
  for (let i = -3; i < 14; i++) { g.fillStyle = (i & 1) ? '#637e46' : '#6e894e'; g.fillRect(0, Y(i * 16), c.width, 16 * PPU + 1); }
  const F2 = 22 * PPU, fade = (x0, y0, x1, y1, r) => { const gr = g.createLinearGradient(x0, y0, x1, y1); gr.addColorStop(0, 'rgba(19,34,29,1)'); gr.addColorStop(1, 'rgba(19,34,29,0)'); g.fillStyle = gr; g.fillRect(...r); };
  fade(0, 0, F2, 0, [0, 0, F2, c.height]); fade(c.width, 0, c.width - F2, 0, [c.width - F2, 0, F2, c.height]); fade(0, 0, 0, F2, [0, 0, c.width, F2]); fade(0, c.height, 0, c.height - F2, [0, c.height - F2, c.width, F2]);
  g.strokeStyle = 'rgba(244,247,244,0.9)'; g.lineWidth = 0.9 * PPU * 0.45; const L = (a0, b0, a1, b1) => { g.beginPath(); g.moveTo(X(a0), Y(b0)); g.lineTo(X(a1), Y(b1)); g.stroke(); };
  g.strokeRect(X(2), Y(2), 96 * PPU, 156 * PPU);
  for (const d of [13, 20, 45, 65]) for (const s of [-1, 1]) { const b = 80 + s * (78 - d * U_ALONG); L(2, b, 98, b); }
  L(2, 80, 98, 80);
  for (const s of [-1, 1]) {
    const bE = 80 + s * 78, dir = -s;
    const rect = (wM, dM) => { const w = wM * U_ACROSS, d = dM * U_ALONG; g.strokeRect(X(50 - w / 2), Y(dir < 0 ? bE - d : bE), w * PPU, d * PPU); };
    rect(14, 4.5); rect(19, 13);
    g.beginPath(); const cb = 80 + s * (78 - 20 * U_ALONG), a0 = s > 0 ? Math.PI : 0; g.save(); g.translate(X(50), Y(cb)); g.scale(U_ACROSS, U_ALONG); g.arc(0, 0, 13 * PPU, a0, a0 + Math.PI); g.restore(); g.stroke();
  }
  return c;
}
const world = new Container(); app.stage.addChild(world);
world.addChild(new Graphics().rect(0, 0, C.screen[0], C.screen[1]).fill({ color: BACK }));
const projection = mode === 'closeup' ? null : createGoalViewProjection(C.camera, { width: C.screen[0], height: C.screen[1] }, { orbit: C.orbit });
if (projection) {
  const mesh = new PerspectiveMesh({ texture: Texture.from(pitchCanvas()), verticesX: 28, verticesY: 28 });
  const P = (a, b) => projection.project(a, b) || { x: NaN, y: NaN };
  const tl = P(A0, B0), tr = P(A1, B0), br = P(A1, B1), bl = P(A0, B1);
  mesh.setCorners(tl.x, tl.y, tr.x, tr.y, br.x, br.y, bl.x, bl.y); world.addChild(mesh);
  // goals from the production geometry (drawn under players, as in production)
  const gl = new Graphics(); world.addChild(gl);
  const toS = (p) => projection.project(p[0], p[1], p[2]);
  for (const end of ['far', 'near']) {
    const G = buildGoalGeometry(end);
    for (const panel of G.netPanels) { const pts = panel.map(toS); if (pts.some((p) => !p)) continue; gl.poly(pts.flatMap((p) => [p.x, p.y])).fill({ color: 0xffffff, alpha: 0.07 }); }
    for (const s of G.netLines) { const a = toS(s.from), b = toS(s.to); if (a && b) gl.moveTo(a.x, a.y).lineTo(b.x, b.y).stroke({ color: 0xffffff, width: 0.7, alpha: 0.25 }); }
    const k = Math.max(1.5, projection.groundScale(50, end === 'near' ? 158 : 2).across * 0.35);
    for (const s of [...G.uprights, G.crossbar]) { const a = toS(s.from), b = toS(s.to); if (a && b) gl.moveTo(a.x, a.y).lineTo(b.x, b.y).stroke({ color: 0xf5f7f5, width: k, alpha: 1 }); }
  }
}

// ---------------- players ----------------
const players = new Container(); world.addChild(players);
const overlays = new Container(); world.addChild(overlays);
const stat = { heights: [], mags: [], elevErr: [], yawErr: [], elevHist: {}, sprites: 0, overlays: 0 };
const bakedElev = ELEVS;
function placeSprite(p, o) {
  // o: { a,b, phiRad, sinE, scalePx } -> sprite
}
function drawPlayer(p) {
  const foot = projection.project(p.a, p.b, 0); if (!foot) return null;
  const gs = projection.cameraGroundScale(p.a, p.b), headU = 1.8 * U_PER_M * SCALE, head = projection.project(p.a, p.b, headU);
  const pxPerM = gs.across * U_ACROSS; // screen px per metre across, at the player's feet
  const spriteScale = (pxPerM / PPM) * SCALE;
  const cY = Math.cos(projection.yawRad), sY = Math.sin(projection.yawRad);
  const fr = p.fa * cY + p.fb * sY, ft = -p.fa * sY + p.fb * cY; // camera-right / towards-camera components
  const phi = ((Math.atan2(fr, ft) * 180 / Math.PI) + 360) % 360;
  const step = 360 / YAWS, yi16 = Math.round(phi / (360 / 16)) % 16;
  const yi = YAWS === 16 ? yi16 : (Math.round(phi / 45) % 8) * 2; // 8 = even frames
  const E = Math.asin(Math.min(1, gs.along / gs.across)) * 180 / Math.PI;
  let ei = 0; for (let i = 1; i < bakedElev.length; i++) if (Math.abs(bakedElev[i] - E) < Math.abs(bakedElev[ei] - E)) ei = i;
  const frame = ei * 16 + yi;
  const tex = spriteTexture({ sheet: p.gk ? 'gk' : 'out', frame, teamKey: p.team, number: p.n, skin: p.skin, hair: p.hair, si: p.n, hi: p.team });
  const s = new Sprite(tex); s.anchor.set(AX, AY); s.position.set(foot.x, foot.y); s.scale.set(spriteScale);
  const projH = head ? Math.hypot(head.x - foot.x, head.y - foot.y) : NaN;
  stat.heights.push(projH); stat.mags.push(spriteScale * DPR); stat.elevErr.push(Math.abs(bakedElev[ei] - E));
  stat.yawErr.push(Math.abs(((phi - yi * 22.5 + 540) % 360) - 180)); stat.elevHist[bakedElev[ei]] = (stat.elevHist[bakedElev[ei]] || 0) + 1; stat.sprites++;
  return { s, depth: projection.depthOf(p.a, p.b), foot, spriteH: 1.8 * PPM * Math.cos(bakedElev[ei] * Math.PI / 180) * spriteScale, p };
}
if (projection) {
  const list = roster.map(drawPlayer).filter(Boolean).sort((x, y) => x.depth - y.depth);
  list.forEach((e) => players.addChild(e.s));
  if (OVERLAY) for (const e of list) {
    if (e.spriteH >= OVERLAY_BELOW_PX) continue;
    const t = TEAMS[e.p.team], g = new Graphics(), r = 7.5;
    const cx = e.foot.x, cy = e.foot.y - e.spriteH - 9;
    g.roundRect(cx - r - (e.p.n > 9 ? 3 : 0), cy - r, 2 * r + (e.p.n > 9 ? 6 : 0), 2 * r, 5).fill({ color: t.pill }).stroke({ color: 0xffffff, width: 1.6 });
    const tx = new Text({ text: String(e.p.n), style: { fill: 0xffffff, fontSize: 10.5, fontWeight: '900', fontFamily: '"Barlow Condensed","Arial Narrow",Arial,sans-serif', stroke: { color: 0x000000, width: 1.5, join: 'round' } } });
    tx.anchor.set(0.5); tx.position.set(cx, cy + 0.5); overlays.addChild(g, tx); stat.overlays++;
  }
  if (q.get('caption') !== '0') {
    const cap = new Text({ text: `${C.label} · ${mock === 'A' ? 'Mock-up A true scale' : mock === 'B' ? 'Mock-up B ×' + SCALE : 'Mock-up C ×' + SCALE + ' + number overlays'}`, style: { fill: 0xe2e8f0, fontSize: 12, fontFamily: 'Arial', fontWeight: '700' } });
    cap.position.set(8, 6); app.stage.addChild(cap);
  }
}

// ---------------- close-up mode ----------------
if (mode === 'closeup') {
  const key = q.get('team') || 'S', gk = key.endsWith('G'), elev = +(q.get('elev') || 25), ei = bakedElev.indexOf(elev), sc = +(q.get('cs') || 1.7);
  const bg = new Graphics().rect(0, 0, C.screen[0], C.screen[1]).fill({ color: 0x6a8a4c }); bg.alpha = 1; world.addChildAt(bg, 0);
  const yawsShow = (q.get('yawlist') || '0,45,90,135,180,225,270,315').split(',').map(Number), cols = Math.min(4, yawsShow.length);
  yawsShow.forEach((phi, i) => {
    const yi = Math.round(phi / 22.5) % 16, frame = ei * 16 + yi;
    const tex = spriteTexture({ sheet: gk ? 'gk' : 'out', frame, teamKey: key, number: +(q.get('num') || 7), skin: SKINS[1], hair: HAIRS[1], si: 1, hi: 1 });
    const s = new Sprite(tex); s.scale.set(sc); s.position.set((i % cols) * (F * sc) + 20, Math.floor(i / cols) * (F * sc * 0.88) + 4); world.addChild(s);
    const t = new Text({ text: `yaw ${phi}° · elev ${elev}°`, style: { fill: 0xffffff, fontSize: 13, fontFamily: 'Arial', fontWeight: '700' } }); t.position.set(s.x + 8, s.y + 6); world.addChild(t);
  });
}

app.renderer.render(app.stage);
const te = performance.now();
app.stage.boundsArea = new Rectangle(0, 0, C.screen[0], C.screen[1]);
const ex = app.renderer.extract.canvas({ target: app.stage, frame: new Rectangle(0, 0, C.screen[0], C.screen[1]), resolution: DPR });
window.__export = () => ex.toDataURL('image/png');
metrics.exportExtractMs = Math.round(performance.now() - te); metrics.exportPixels = [ex.width, ex.height];
const med = (a) => { const s = a.filter(Number.isFinite).sort((x, y) => x - y); return s.length ? +s[s.length >> 1].toFixed(2) : null; };
metrics.stats = { sprites: stat.sprites, overlays: stat.overlays, projectedHeightPx: { min: +Math.min(...stat.heights.filter(Number.isFinite)).toFixed(1), median: med(stat.heights), max: +Math.max(...stat.heights.filter(Number.isFinite)).toFixed(1) },
  magnification_dpr: { median: med(stat.mags), max: +Math.max(...stat.mags).toFixed(2) }, maxYawErrDeg: +Math.max(...(stat.yawErr.length ? stat.yawErr : [0])).toFixed(1), medianElevErrDeg: med(stat.elevErr), elevationBins: stat.elevHist };
metrics.composite = { count: compStats.n, totalMs: +compStats.ms.toFixed(1), msEach: compStats.n ? +(compStats.ms / compStats.n).toFixed(2) : 0 };
metrics.pixiTextures = texCache.size;
window.__metrics = metrics; window.__ready = true;
