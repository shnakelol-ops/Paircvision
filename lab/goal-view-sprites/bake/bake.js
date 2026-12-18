// Offline sprite bake: one authored-style model -> transparent beauty sheet + data (mask/number-UV) sheets.
import * as THREE from 'three';
import { buildPlayerGeometry } from '../../goal-view-3d-players/src/player.js';
import { jerseyTexture, weaveBump } from '../../goal-view-3d-players/src/textures.js';

const q = new URLSearchParams(location.search);
export const CFG = {
  frame: +(q.get('frame') || 256), ppm: +(q.get('ppm') || (+(q.get('frame') || 256) / 2.56)),
  yaws: 16, elevs: (q.get('elevs') || '10,25,40,60').split(',').map(Number),
  ax: 0.42, ay: 0.80, ss: 2,
};
const F = CFG.frame, SPAN = F / CFG.ppm; // metres covered by a frame

// ---- synthetic bake kit: every tintable region has a unique marker colour ----
const KIT = { pattern: 'plain', primary: '#ff0000', secondary: '#00ff00', sleeve: 0x00ff00, collar: 0x00ff00, cuff: 0x00ff00,
  shorts: 0x0000ff, shortsTrim: 0x00ff00, socks: 0xffff00, sockTop: 0x00ff00, boots: 0x16191e, bootAccent: 0x2b3038, gloves: 0xff00ff };
const SKIN0 = 0xe0ac86, HAIR0 = 0x4a3020;
const REG = { fixed: 0, primary: 1, secondary: 2, shorts: 3, socks: 4, gloves: 5, number: 6, skin: 7, hair: 8, bg: 255 };

const lin = (hex) => new THREE.Color(hex);
const norm = (c) => { const m = Math.max(c.r, c.g, c.b) || 1; return [c.r / m, c.g / m, c.b / m, m]; };
const MARK = [
  [REG.secondary, [0, 1, 0]], [REG.shorts, [0, 0, 1]], [REG.socks, [1, 1, 0]], [REG.gloves, [1, 0, 1]],
  [REG.skin, norm(lin(SKIN0))], [REG.hair, norm(lin(HAIR0))],
];
const BASEMAX = { [REG.skin]: norm(lin(SKIN0))[3], [REG.hair]: norm(lin(HAIR0))[3] };
function classify(r, g, b) {
  const m = Math.max(r, g, b); if (m < 1e-4) return [REG.fixed, 1];
  const n = [r / m, g / m, b / m];
  for (const [id, mk] of MARK) {
    const d = Math.hypot(n[0] - mk[0], n[1] - mk[1], n[2] - mk[2]);
    if (d < 0.06) return [id, id === REG.skin || id === REG.hair ? m / BASEMAX[id] : 1];
  }
  return [REG.fixed, 1];
}
function tagGeometry(g) {
  const c = g.attributes.color, n = c.count, region = new Float32Array(n), beauty = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    const r = c.getX(i), gg = c.getY(i), b = c.getZ(i), [id, k] = classify(r, gg, b);
    region[i] = id;
    if (id === REG.fixed) { beauty[i * 3] = r; beauty[i * 3 + 1] = gg; beauty[i * 3 + 2] = b; } else { beauty[i * 3] = beauty[i * 3 + 1] = beauty[i * 3 + 2] = k; }
  }
  g.setAttribute('region', new THREE.BufferAttribute(region, 1));
  g.setAttribute('beautyColor', new THREE.BufferAttribute(beauty, 3));
  return g;
}

// ---- jersey region texture per pattern (flat colours, nearest) ----
function regionTexture(pattern) {
  const W = 1024, H = 512, c = document.createElement('canvas'); c.width = W; c.height = H; const g = c.getContext('2d');
  g.fillStyle = '#ff0000'; g.fillRect(0, 0, W, H); g.fillStyle = '#00ff00';
  const y = (v) => (1 - v) * H;
  if (pattern === 'band') g.fillRect(0, y(0.62), W, y(0.50) - y(0.62));
  if (pattern === 'hoops') for (let i = 0; i < 4; i++) g.fillRect(0, y(0.9 - i * .24), W, H * .12);
  if (pattern !== 'plain') g.fillRect(0, y(0.035), W, H * 0.035);
  const t = new THREE.CanvasTexture(c); t.minFilter = t.magFilter = THREE.NearestFilter; t.generateMipmaps = false; t.colorSpace = THREE.NoColorSpace; return t;
}

const SIDE_VERT = 'varying vec2 vUv; attribute float region; varying float vRegion; void main(){ vUv=uv; vRegion=region; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0); }';
const MASK_VC = new THREE.ShaderMaterial({ vertexShader: SIDE_VERT, fragmentShader: 'varying float vRegion; void main(){ gl_FragColor=vec4(floor(vRegion+0.5)/255.0,0.0,0.0,1.0); }' });
const maskJersey = (tex) => new THREE.ShaderMaterial({ uniforms: { uMap: { value: tex } }, vertexShader: 'varying vec2 vUv; void main(){ vUv=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0);}',
  fragmentShader: 'uniform sampler2D uMap; varying vec2 vUv; void main(){ vec4 t=texture2D(uMap,vUv); float id = (t.g>0.5 && t.r<0.5) ? 2.0 : 1.0; gl_FragColor=vec4(id/255.0,0.0,0.0,1.0);} ' });
const MASK_DECAL = new THREE.ShaderMaterial({ vertexShader: 'varying vec2 vUv; void main(){ vUv=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0);}',
  fragmentShader: 'varying vec2 vUv; void main(){ gl_FragColor=vec4(6.0/255.0, clamp(vUv.x,0.0,1.0), clamp(vUv.y,0.0,1.0), 1.0);} ', polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 });

function orthoCam(elevDeg) {
  const e = elevDeg * Math.PI / 180, D = 12;
  const left = -CFG.ax * SPAN, right = (1 - CFG.ax) * SPAN, top = CFG.ay * SPAN, bottom = -(1 - CFG.ay) * SPAN;
  const cam = new THREE.OrthographicCamera(left, right, top, bottom, 0.1, 40);
  cam.position.set(0, Math.sin(e) * D, Math.cos(e) * D); cam.lookAt(0, 0, 0); cam.updateMatrixWorld(); return cam;
}

export function makeBaker(role) {
  const seed = role === 'gk' ? 101 : 107;
  const POSE = role === 'gk'
    ? { lFl: .27, rFl: .20, ab: .17, lean: .12, twist: .0, armAb: .62, armFl: .30, elbow: .85, armAbR: .62, armFlR: .30, elbowR: .85, headTilt: -.07, headTurn: 0, toeOut: .18, shY: 1.385, shX: .166, neckZ: .014, headZ: .034 }
    : { lFl: .25, rFl: .14, ab: .10, lean: .11, twist: .05, armAb: .12, armFl: .16, elbow: .40, armAbR: .15, armFlR: .08, elbowR: .52, headTilt: -.05, headTurn: .03, toeOut: .16, shY: 1.385, shX: .166, neckZ: .012, headZ: .030 };
  const parts = buildPlayerGeometry('C', KIT, 7, seed, role, { skin: SKIN0, hair: HAIR0, hs: 1.0, ws: 1.0, hipY: role === 'gk' ? .905 : .925, pose: POSE });
  [parts.skin, parts.cloth].forEach(tagGeometry);
  const beautyJerseyTex = jerseyTexture({ pattern: 'plain', primary: '#ffffff', secondary: '#ffffff' }, 2048, 1024, true);
  const bump = weaveBump();
  const mats = {
    skin: new THREE.MeshPhysicalMaterial({ vertexColors: true, roughness: 0.6, sheen: 0.1, sheenColor: new THREE.Color(0xffd9c0), sheenRoughness: 0.7 }),
    cloth: new THREE.MeshPhysicalMaterial({ vertexColors: true, roughness: 0.82, sheen: 0.12, sheenRoughness: 0.7, bumpMap: bump, bumpScale: 0.35 }),
    jersey: new THREE.MeshPhysicalMaterial({ map: beautyJerseyTex, roughness: 0.84, sheen: 0.12, sheenRoughness: 0.7, bumpMap: bump, bumpScale: 0.45 }),
  };
  const withBeautyColors = (geo) => { const g = geo.clone(); g.setAttribute('color', g.attributes.beautyColor); return g; };
  // beauty scene
  const bs = new THREE.Scene();
  const bgrp = new THREE.Group();
  const mk = (geo, mat, shadow = true) => { const m = new THREE.Mesh(geo, mat); m.castShadow = shadow; m.receiveShadow = shadow; return m; };
  const sk = withBeautyColors(parts.skin), cl = withBeautyColors(parts.cloth);
  bgrp.add(mk(sk, mats.skin), mk(cl, mats.cloth), mk(parts.jersey, mats.jersey));
  bs.add(bgrp);
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(30, 30).rotateX(-Math.PI / 2), new THREE.ShadowMaterial({ opacity: 0.36 }));
  ground.receiveShadow = true; bs.add(ground);
  bs.add(new THREE.HemisphereLight(0xdfe9ff, 0x56633f, 0.95));
  const sun = new THREE.DirectionalLight(0xfff0dc, 2.35); sun.position.set(-4.2, 8, 5.2); sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048); const sc = sun.shadow.camera; sc.left = -2.6; sc.right = 2.6; sc.top = 2.6; sc.bottom = -2.6; sc.near = 1; sc.far = 25;
  sun.shadow.bias = -0.0004; sun.shadow.normalBias = 0.015; sun.shadow.radius = 3; bs.add(sun);
  // mask scenes (per pattern)
  const maskScene = (pattern) => {
    const s = new THREE.Scene(), g = new THREE.Group();
    g.add(new THREE.Mesh(parts.skin, MASK_VC), new THREE.Mesh(parts.cloth, MASK_VC), new THREE.Mesh(parts.jersey, maskJersey(regionTexture(pattern))));
    const d = new THREE.Mesh(parts.decal, MASK_DECAL); g.add(d); s.add(g); return { s, g };
  };
  return { parts, bs, bgrp, maskScene, tris: [parts.skin, parts.cloth, parts.jersey].reduce((n, g) => n + g.index.count / 3, 0) };
}

let beautyR, maskR;
function renderers() {
  if (beautyR) return;
  beautyR = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true, premultipliedAlpha: true });
  beautyR.setPixelRatio(1); beautyR.setSize(F * CFG.ss, F * CFG.ss); beautyR.setClearColor(0x000000, 0);
  beautyR.outputColorSpace = THREE.SRGBColorSpace; beautyR.toneMapping = THREE.ACESFilmicToneMapping; beautyR.toneMappingExposure = 0.78;
  beautyR.shadowMap.enabled = true; beautyR.shadowMap.type = THREE.PCFSoftShadowMap;
  maskR = new THREE.WebGLRenderer({ antialias: false, alpha: false, preserveDrawingBuffer: true });
  maskR.setPixelRatio(1); maskR.setSize(F, F); maskR.setClearColor(new THREE.Color(1, 0, 0), 1);
  maskR.outputColorSpace = THREE.LinearSRGBColorSpace; maskR.toneMapping = THREE.NoToneMapping;
}
const cv = (w, h) => { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; };

const SHADOW_ONLY = new THREE.MeshBasicMaterial({ colorWrite: false });
export function renderBeauty(baker, phiDeg, elevDeg, soft = true) {
  renderers(); baker.bgrp.rotation.y = phiDeg * Math.PI / 180;
  const cam = orthoCam(elevDeg), out = cv(F, F), g = out.getContext('2d'); g.imageSmoothingQuality = 'high';
  const ground = baker.bs.children.find((c) => c.material && c.material.isShadowMaterial);
  if (soft) {
    // pass 1: shadow only (bodies keep casting but write no colour), then blur + contact blob
    const saved = []; baker.bgrp.traverse((m) => { if (m.isMesh) { saved.push([m, m.material]); m.material = SHADOW_ONLY; } });
    ground.visible = true; beautyR.render(baker.bs, cam); saved.forEach(([m, mat]) => { m.material = mat; });
    const sh = cv(F, F), sg = sh.getContext('2d'); sg.imageSmoothingQuality = 'high'; sg.filter = `blur(${(F / 256) * 2.4}px)`; sg.drawImage(beautyR.domElement, 0, 0, F, F);
    const ax = CFG.ax * F, ay = CFG.ay * F, e = elevDeg * Math.PI / 180;
    sg.filter = 'none'; const rx = 0.36 * CFG.ppm, ry = Math.max(0.1, 0.36 * Math.sin(e)) * CFG.ppm;
    const gr = sg.createRadialGradient(ax, ay, 1, ax, ay, rx); gr.addColorStop(0, 'rgba(0,0,0,0.30)'); gr.addColorStop(1, 'rgba(0,0,0,0)');
    sg.save(); sg.translate(ax, ay); sg.scale(1, ry / rx); sg.translate(-ax, -ay); sg.fillStyle = gr; sg.beginPath(); sg.arc(ax, ay, rx, 0, 7); sg.fill(); sg.restore();
    g.drawImage(sh, 0, 0);
    ground.visible = false; beautyR.render(baker.bs, cam); ground.visible = true;
    g.drawImage(beautyR.domElement, 0, 0, F, F); return out;
  }
  beautyR.render(baker.bs, cam); g.drawImage(beautyR.domElement, 0, 0, F, F); return out;
}
export function renderMask(baker, ms, phiDeg, elevDeg) {
  renderers(); ms.g.rotation.y = phiDeg * Math.PI / 180; maskR.render(ms.s, orthoCam(elevDeg));
  const out = cv(F, F), g = out.getContext('2d'); g.imageSmoothingEnabled = false; g.drawImage(maskR.domElement, 0, 0); return out;
}
export const frameIndex = (ei, yi) => ei * CFG.yaws + yi;
export function sheetGrid() { const n = CFG.elevs.length * CFG.yaws, cols = 8, rows = Math.ceil(n / cols); return { cols, rows, w: cols * F, h: rows * F }; }

export function bakeSheets(baker, patterns) {
  const { cols, w, h } = sheetGrid();
  const beauty = cv(w, h), bg = beauty.getContext('2d');
  const masks = Object.fromEntries(patterns.map((p) => [p, cv(w, h)]));
  const scenes = Object.fromEntries(patterns.map((p) => [p, baker.maskScene(p)]));
  CFG.elevs.forEach((el, ei) => { for (let yi = 0; yi < CFG.yaws; yi++) {
    const idx = frameIndex(ei, yi), x = (idx % cols) * F, y = Math.floor(idx / cols) * F, phi = (yi * 360) / CFG.yaws;
    bg.drawImage(renderBeauty(baker, phi, el), x, y);
    for (const p of patterns) masks[p].getContext('2d').drawImage(renderMask(baker, scenes[p], phi, el), x, y);
  } });
  // dilate mask 2px into silhouette pixels (beauty alpha > 0, mask background) so tint never leaves a white fringe
  const bd = bg.getImageData(0, 0, w, h).data;
  for (const p of patterns) {
    const mg = masks[p].getContext('2d'), id = mg.getImageData(0, 0, w, h), d = id.data;
    for (let pass = 0; pass < 2; pass++) {
      const copy = new Uint8ClampedArray(d);
      for (let yy = 1; yy < h - 1; yy++) for (let xx = 1; xx < w - 1; xx++) {
        const i = (yy * w + xx) * 4; if (copy[i] !== 255 || bd[i + 3] < 6) continue;
        for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [-1, -1], [1, -1], [-1, 1]]) {
          const j = ((yy + dy) * w + (xx + dx)) * 4; if (copy[j] !== 255) { d[i] = copy[j]; d[i + 1] = copy[j + 1]; d[i + 2] = copy[j + 2]; break; }
        }
      }
    }
    mg.putImageData(id, 0, 0);
  }
  return { beauty, masks };
}

// ---- real-kit reference (direct render, for tint-pipeline fidelity and snap tests) ----
export function makeReference(role, kit) {
  const parts = buildPlayerGeometry('C', kit, 7, role === 'gk' ? 101 : 107, role, { skin: 0xe0ac86, hair: 0x4a3020, hs: 1.0, ws: 1.0 });
  return parts;
}
window.__bake = { CFG, makeBaker, renderBeauty, renderMask, bakeSheets, sheetGrid, frameIndex, REG, THREE };
window.__ready = true;
