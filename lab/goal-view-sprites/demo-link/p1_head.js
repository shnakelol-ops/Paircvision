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
