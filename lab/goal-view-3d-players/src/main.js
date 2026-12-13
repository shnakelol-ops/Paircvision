import * as THREE from 'three';
import { buildPlayerGeometry, CONCEPTS } from './player.js';
import { KITS, vertexJersey } from './kits.js';
import { numberAtlas, jerseyTexture, weaveBump, blobTexture } from './textures.js';
import { buildPitch, buildGoal, buildBall, addLights, fitShadow, PITCH_L, HALF_L, BG } from './world.js';

const q = new URLSearchParams(location.search);
const concept = q.get('concept') || 'B';
const view = q.get('view') || 'team';
const W = +(q.get('w') || 1600), H = +(q.get('h') || 1000);
const presScale = +(q.get('scale') || 1);
const dpr = +(q.get('dpr') || 1);
const who = q.get('who') || 'S7';
const L = CONCEPTS[concept];

const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true, powerPreference: 'high-performance' });
renderer.setPixelRatio(dpr); renderer.setSize(W, H);
renderer.outputColorSpace = THREE.SRGBColorSpace; renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 1.0;
const shadows = concept !== 'A';
renderer.shadowMap.enabled = shadows; renderer.shadowMap.type = THREE.PCFSoftShadowMap;
document.body.style.margin = '0'; document.body.appendChild(renderer.domElement);

const scene = new THREE.Scene();
{ // dark Slate backdrop with a soft horizon lift
  const c = document.createElement('canvas'); c.width = 4; c.height = 256; const g = c.getContext('2d');
  const gr = g.createLinearGradient(0, 0, 0, 256); gr.addColorStop(0, '#0b1428'); gr.addColorStop(0.55, '#16302a'); gr.addColorStop(1, '#13221d');
  g.fillStyle = gr; g.fillRect(0, 0, 4, 256); const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; scene.background = t;
}
const t0 = performance.now();
const pitch = buildPitch(); scene.add(pitch.mesh);
const goalNear = buildGoal(1), goalFar = buildGoal(-1); scene.add(goalNear, goalFar);
const lights = addLights(scene, shadows);

// ---- teams (15 v 15) ----
const BALL = { x: 6, z: -14 };
const S = [null, [0, 70.4], [-20, 55], [0, 58], [20, 55], [-30, 36], [0, 38], [30, 36], [-10, 16], [12, 12], [-28, -4], [-2, -8], [26, -2], [-22, -24], [4, -30], [24, -22]];
const roster = [];
for (let n = 1; n <= 15; n++) roster.push({ team: 'S', n, x: S[n][0], z: S[n][1], kit: n === 1 ? KITS.shamrocksGK : KITS.shamrocks, role: n === 1 ? 'gk' : 'out' });
roster.push({ team: 'C', n: 1, x: 0, z: -70.4, kit: KITS.carraturkGK, role: 'gk' });
for (let k = 2; k <= 15; k++) {
  const o = S[17 - k]; let dx = (k % 2 ? 1.8 : -1.8), dz = k <= 7 ? -2.6 : k >= 10 ? 2.6 : 0;
  if (k === 8 || k === 9) dx = k === 8 ? 2.4 : -2.4;
  roster.push({ team: 'C', n: k, x: o[0] + dx, z: o[1] + dz, kit: KITS.carraturk, role: 'out' });
}
const seedOf = (p) => (p.team === 'S' ? 100 : 300) + p.n;

// ---- shared per-concept resources (the point of the prototype: nothing duplicated per player) ----
const res = { textures: [], geoms: new Set() };
const atlasW = concept === 'A' ? 96 : concept === 'B' ? 192 : 384;
const atlases = {}, jerseyTex = {};
const bump = concept === 'C' ? weaveBump() : null;
const matFor = (kind, kitKey, kit) => {
  const key = kind + kitKey; if (res[key]) return res[key];
  let m;
  if (kind === 'vc') m = concept === 'A' ? new THREE.MeshLambertMaterial({ vertexColors: true }) : new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.72, metalness: 0 });
  if (kind === 'skin') m = new THREE.MeshPhysicalMaterial({ vertexColors: true, roughness: 0.58, metalness: 0, sheen: 0.1, sheenColor: new THREE.Color(0xffd9c0), sheenRoughness: 0.7 });
  if (kind === 'cloth') m = new THREE.MeshPhysicalMaterial({ vertexColors: true, roughness: 0.82, metalness: 0, sheen: 0.15, sheenColor: new THREE.Color(0xffffff), sheenRoughness: 0.7, bumpMap: bump, bumpScale: 0.35 });
  if (kind === 'jersey') {
    if (concept === 'A') m = new THREE.MeshLambertMaterial({ vertexColors: true });
    else {
      const map = (jerseyTex[kitKey] ||= jerseyTexture(kit, concept === 'B' ? 512 : 2048, concept === 'B' ? 256 : 1024, concept === 'C')); res.textures.push(map);
      m = concept === 'B' ? new THREE.MeshStandardMaterial({ map, roughness: 0.78 })
        : new THREE.MeshPhysicalMaterial({ map, roughness: 0.84, sheen: 0.12, sheenColor: new THREE.Color(0xffffff), sheenRoughness: 0.7, bumpMap: new THREE.Texture(), bumpScale: 0 });
      if (concept === 'C') { m.bumpMap = bump; m.bumpScale = 0.45; }
    }
  }
  if (kind === 'decal') {
    const map = (atlases[kitKey] ||= numberAtlas(kit, atlasW)); res.textures.push(map);
    m = concept === 'A' ? new THREE.MeshLambertMaterial({ map, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 })
      : new THREE.MeshStandardMaterial({ map, transparent: true, depthWrite: false, roughness: 0.85, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
  }
  res[key] = m; return m;
};
const blobTex = concept === 'A' ? blobTexture() : null;
if (blobTex) res.textures.push(blobTex);
const blobMat = concept === 'A' ? new THREE.MeshBasicMaterial({ map: blobTex, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 }) : null;
const blobGeo = concept === 'A' ? (() => { const g = new THREE.PlaneGeometry(1, 1); g.rotateX(-Math.PI / 2); return g; })() : null;

let triTotal = 0, vertTotal = 0, perPlayerTris = 0, drawables = 0;
function geoTris(g) { return g ? (g.index ? g.index.count : g.attributes.position.count) / 3 : 0; }

function makePlayer(p) {
  const kitKey = p.kit === KITS.shamrocks ? 'S' : p.kit === KITS.carraturk ? 'C' : p.kit === KITS.shamrocksGK ? 'SG' : 'CG';
  const kit = concept === 'A' ? { ...p.kit, jerseyVertexColors: vertexJersey(p.kit, THREE) } : p.kit;
  const parts = buildPlayerGeometry(concept, kit, p.n, seedOf(p), p.role);
  const grp = new THREE.Group();
  const add = (geo, mat, name) => { if (!geo) return; const m = new THREE.Mesh(geo, mat); m.name = name; m.castShadow = shadows && name !== 'decal'; m.receiveShadow = shadows; grp.add(m); res.geoms.add(geo); triTotal += geoTris(geo); vertTotal += geo.attributes.position.count; drawables++; };
  if (concept === 'C') { add(parts.skin, matFor('skin', 'x'), 'skin'); add(parts.cloth, matFor('cloth', 'x'), 'cloth'); }
  else { // A and B: one vertex-coloured mesh for skin + cloth
    add(parts.skin && parts.cloth ? (await_merge(parts.skin, parts.cloth)) : parts.skin, matFor('vc', 'x'), 'body');
  }
  add(parts.jersey, matFor('jersey', kitKey, p.kit), 'jersey');
  // number decal: remap uv into the atlas cell (per-player geometry, shared atlas texture)
  const d = parts.decal, uv = d.attributes.uv, a = atlases[kitKey] || (atlases[kitKey] = numberAtlas(p.kit, atlasW));
  const col = (p.n - 1) % 4, row = Math.floor((p.n - 1) / 4);
  for (let i = 0; i < uv.count; i++) uv.setXY(i, (col + uv.getX(i)) / 4, 1 - (row + 1) / 4 + uv.getY(i) / 4);
  add(d, matFor('decal', kitKey, p.kit), 'decal'); grp.children[grp.children.length - 1].renderOrder = 2;
  if (concept === 'A') {
    const b = new THREE.Mesh(blobGeo, blobMat); b.scale.set(1.9, 1, 0.8); b.position.set(0.62, 0.015, -0.42); b.rotation.y = Math.atan2(0.42, 0.62) + 0; b.renderOrder = 1; grp.add(b); drawables++;
  }
  const yaw = Math.atan2(BALL.x - p.x, BALL.z - p.z) + (p.role === 'gk' ? 0 : ((seedOf(p) % 7) - 3) * 0.05);
  const hs = parts.meta.hs;
  grp.rotation.y = yaw; grp.position.set(p.x, 0, p.z); grp.scale.set(presScale, presScale * hs, presScale);
  grp.userData = { p, hs };
  return grp;
}
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
function await_merge(a, b) { return mergeGeometries([a, b], false); }

const players = new THREE.Group(); players.name = 'players';
const subset = (view === 'team' || view === 'behind' || view === 'elevated') ? roster : roster.filter((r) => `${r.team}${r.n}` === who);
for (const p of subset) { const g = makePlayer(p); players.add(g); if (subset.length === 1) { g.position.set(0, 0, 0); g.rotation.y = 0; g.scale.set(presScale, presScale * g.userData.hs, presScale); } }
if (subset.length === 1) perPlayerTris = triTotal; else perPlayerTris = Math.round(triTotal / subset.length);
scene.add(players);
if (subset.length > 1) scene.add(buildBall(BALL));
const buildMs = performance.now() - t0;

// ---- camera ----
const aspect = W / H;
const cam = new THREE.PerspectiveCamera(40, aspect, 0.05, 900);
const look = new THREE.Vector3();
const M_PER_UNIT = 145 / 156;
function placeCamera() {
  if (view === 'front' || view === 'rear' || view === 'three') {
    const az = view === 'front' ? 0 : view === 'rear' ? Math.PI : Math.PI * 0.2 + (q.get('az') ? 0 : 0);
    const az2 = q.get('az') ? +q.get('az') * Math.PI / 180 : az;
    const d = 5.0; cam.fov = 24; look.set(0, 0.93 * presScale, 0);
    cam.position.set(Math.sin(az2) * d, 1.25 * presScale, Math.cos(az2) * d);
  } else if (view === 'team') { // broadcast-style elevated end camera over the near goal
    cam.fov = 44; cam.position.set(0, 13, HALF_L + 20); look.set(0, 0.5, 30);
  } else if (view === 'behind') { // behind-the-goals camera, low, 12 m behind the endline
    cam.fov = 36; cam.position.set(0, 3.1, HALF_L + 12); look.set(0, 1.2, 38);
  } else if (view === 'elevated') { // replica of production Camera C (height 112, behind 92, aim = pitch centre), 33.1°
    cam.position.set(0, 112 * M_PER_UNIT, HALF_L + 92 * M_PER_UNIT); look.set(0, 0, 0);
    cam.lookAt(look); cam.updateMatrixWorld(); cam.fov = 20;
    // fit: the pitch width 30 units in from the near edge (Camera C "near crop") spans the canvas width
    const zc = HALF_L - 30 * M_PER_UNIT, half = 44;
    for (let f = 8; f < 60; f += 0.05) { cam.fov = f; cam.updateProjectionMatrix(); const v = new THREE.Vector3(half, 0, zc).project(cam); if (Math.abs(v.x) <= 1) break; }
    const w = +(q.get('fovscale') || 1); cam.fov /= w;
  }
  cam.lookAt(look); cam.updateProjectionMatrix(); cam.updateMatrixWorld();
}
placeCamera();

if (shadows) {
  const box = new THREE.Box3().setFromObject(players).expandByScalar(2);
  fitShadow(lights.sun, subset.length === 1 ? new THREE.Box3(new THREE.Vector3(-3, 0, -3), new THREE.Vector3(3, 2.2, 3)) : box, subset.length === 1 ? 2048 : (concept === 'B' ? 4096 : 4096));
}
if (concept === 'C' && view !== 'elevated') renderer.toneMappingExposure = 1.05;

// ground-contact shadow for A is the blob; C adds a tight contact-AO decal
if (concept === 'C') {
  const ao = blobTexture(); res.textures.push(ao);
  const m = new THREE.MeshBasicMaterial({ map: ao, transparent: true, depthWrite: false, opacity: 0.55, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 });
  const g = new THREE.PlaneGeometry(1, 1); g.rotateX(-Math.PI / 2);
  for (const pl of players.children) { const b = new THREE.Mesh(g, m); b.scale.set(0.95 * presScale, 1, 0.65 * presScale); b.position.set(pl.position.x, 0.012, pl.position.z); b.renderOrder = 1; scene.add(b); }
}

const t1 = performance.now();
renderer.render(scene, cam);
const renderMs = performance.now() - t1;
const t2 = performance.now(); renderer.render(scene, cam); const renderMs2 = performance.now() - t2;
renderer.getContext().finish();

// ---- metrics ----
const projH = (pl) => { const p0 = new THREE.Vector3(pl.position.x, 0, pl.position.z).project(cam), p1 = new THREE.Vector3(pl.position.x, 1.8 * presScale, pl.position.z).project(cam); return Math.abs(p1.y - p0.y) * H / 2; };
const heights = players.children.map(projH).sort((a, b) => a - b);
const texBytes = res.textures.reduce((s, t) => s + (t.bytes || 0), 0) + pitch.texBytes;
const info = renderer.info;
window.__metrics = {
  concept, view, W, H, dpr, presScale,
  playersBuilt: subset.length, trisPerPlayerAvg: perPlayerTris, trisAllPlayers: Math.round(triTotal), vertsAllPlayers: vertTotal,
  uniqueGeometries: res.geoms.size, meshesPlayers: drawables,
  drawCallsFrame: info.render.calls, trianglesFrame: info.render.triangles, geometriesInMemory: info.memory.geometries, texturesInMemory: info.memory.textures,
  textureBytesApprox_MB: +(texBytes / 1048576).toFixed(1), playerTextureBytes_MB: +((texBytes - pitch.texBytes) / 1048576).toFixed(2),
  buildMs: Math.round(buildMs), firstRenderMs_swiftshader: Math.round(renderMs), secondRenderMs_swiftshader: Math.round(renderMs2),
  playerPxHeight: { min: +(heights[0] ?? 0).toFixed(1), median: +(heights[heights.length >> 1] ?? 0).toFixed(1), max: +(heights[heights.length - 1] ?? 0).toFixed(1) },
  renderer: (() => { const gl = renderer.getContext(), e = gl.getExtension('WEBGL_debug_renderer_info'); return e ? gl.getParameter(e.UNMASKED_RENDERER_WEBGL) : 'n/a'; })(),
};
window.__ready = true;
