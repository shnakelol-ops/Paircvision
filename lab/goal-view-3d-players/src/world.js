import * as THREE from 'three';
import { noiseBump } from './textures.js';

export const PITCH_L = 145, PITCH_W = 88, HALF_L = PITCH_L / 2, HALF_W = PITCH_W / 2;
export const BG = 0x13221d; // Slate pitch panel backdrop colour used by the production Goal View

export function buildPitch() {
  const PPM = 14, padX = 22, padZ = 30; // metres of surround
  const Wm = PITCH_W + padX * 2, Lm = PITCH_L + padZ * 2;
  const c = document.createElement('canvas'); c.width = Wm * PPM; c.height = Lm * PPM;
  const g = c.getContext('2d');
  const X = (x) => (x + Wm / 2) * PPM, Z = (z) => (z + Lm / 2) * PPM;
  // Production Gaelic bands: 10 bands along the length, 0x6e894e / 0x637e46
  const bw = Lm / 10;
  for (let i = 0; i < 10; i++) { g.fillStyle = i % 2 ? '#637e46' : '#6e894e'; g.fillRect(0, i * bw * PPM, c.width, bw * PPM + 1); }
  // edge fade to the Slate backdrop
  const fade = (x0, y0, x1, y1, rect) => { const gr = g.createLinearGradient(x0, y0, x1, y1); gr.addColorStop(0, 'rgba(19,34,29,1)'); gr.addColorStop(1, 'rgba(19,34,29,0)'); g.fillStyle = gr; g.fillRect(...rect); };
  const F = 12 * PPM;
  fade(0, 0, F, 0, [0, 0, F, c.height]); fade(c.width, 0, c.width - F, 0, [c.width - F, 0, F, c.height]);
  fade(0, 0, 0, F, [0, 0, c.width, F]); fade(0, c.height, 0, c.height - F, [0, c.height - F, c.width, F]);
  // markings
  g.strokeStyle = 'rgba(244,247,244,0.92)'; g.lineWidth = 0.14 * PPM; g.lineCap = 'butt';
  const line = (x0, z0, x1, z1) => { g.beginPath(); g.moveTo(X(x0), Z(z0)); g.lineTo(X(x1), Z(z1)); g.stroke(); };
  g.strokeRect(X(-HALF_W), Z(-HALF_L), PITCH_W * PPM, PITCH_L * PPM);
  for (const d of [13, 20, 45, 65]) for (const s of [-1, 1]) line(-HALF_W, s * (HALF_L - d), HALF_W, s * (HALF_L - d));
  line(-HALF_W, 0, HALF_W, 0);
  for (const s of [-1, 1]) {
    const zE = s * HALF_L, dir = -s;
    g.strokeRect(X(-7), Z(Math.min(zE, zE + dir * 4.5)), 14 * PPM, 4.5 * PPM);
    g.strokeRect(X(-9.5), Z(Math.min(zE, zE + dir * 13)), 19 * PPM, 13 * PPM);
    // D arc: 13 m radius from the 20 m line mid-point, on the pitch side of it
    g.beginPath(); const a0 = s > 0 ? Math.PI : 0; g.arc(X(0), Z(s * (HALF_L - 20)), 13 * PPM, a0, a0 + Math.PI, false); g.stroke();
    g.fillStyle = 'rgba(244,247,244,.95)'; g.beginPath(); g.arc(X(0), Z(s * (HALF_L - 11)), .15 * PPM, 0, 7); g.fill();
  }
  const map = new THREE.CanvasTexture(c); map.colorSpace = THREE.SRGBColorSpace; map.anisotropy = 8;
  const geo = new THREE.PlaneGeometry(Wm, Lm); geo.rotateX(-Math.PI / 2);
  const bump = noiseBump(256, [Wm * 1.2, Lm * 1.2]);
  const mat = new THREE.MeshStandardMaterial({ map, roughness: 0.95, metalness: 0, bumpMap: bump, bumpScale: 0.9 });
  const mesh = new THREE.Mesh(geo, mat); mesh.receiveShadow = true; mesh.name = 'pitch';
  return { mesh, texBytes: c.width * c.height * 4 * 4 / 3 };
}

export function buildGoal(end /* +1 near (z+), -1 far */) {
  const g = new THREE.Group(), z0 = end * HALF_L, out = end;
  const half = 3.25, cb = 2.5, post = 7, depthT = 2.0, depthB = 4.0;
  const white = new THREE.MeshStandardMaterial({ color: 0xf5f7f5, roughness: 0.4 });
  const cyl = (r, h) => new THREE.CylinderGeometry(r, r, h, 12);
  for (const s of [-1, 1]) { const m = new THREE.Mesh(cyl(.06, post), white); m.position.set(s * half, post / 2, z0); m.castShadow = true; g.add(m); }
  const bar = new THREE.Mesh(cyl(.06, half * 2), white); bar.rotation.z = Math.PI / 2; bar.position.set(0, cb, z0); bar.castShadow = true; g.add(bar);
  // net: wire mesh on back, roof, sides
  const pts = [];
  const quad = (p0, p1, p2, p3, nu, nv) => {
    const lerp3 = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t);
    for (let i = 0; i <= nu; i++) { const t = i / nu; pts.push(...lerp3(p0, p1, t), ...lerp3(p3, p2, t)); }
    for (let j = 0; j <= nv; j++) { const t = j / nv; pts.push(...lerp3(p0, p3, t), ...lerp3(p1, p2, t)); }
  };
  const zb = z0 + out * depthT, zg = z0 + out * depthB;
  quad([-half, cb, zb], [half, cb, zb], [half, 0, zg], [-half, 0, zg], 52, 18);
  quad([-half, cb, z0], [half, cb, z0], [half, cb, zb], [-half, cb, zb], 52, 12);
  quad([-half, cb, z0], [-half, cb, zb], [-half, 0, zg], [-half, 0, z0], 12, 18);
  quad([half, cb, z0], [half, cb, zb], [half, 0, zg], [half, 0, z0], 12, 18);
  const lg = new THREE.BufferGeometry(); lg.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
  const net = new THREE.LineSegments(lg, new THREE.LineBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.28 }));
  g.add(net);
  return g;
}

export function buildBall(at) {
  const m = new THREE.Mesh(new THREE.SphereGeometry(0.11, 24, 16), new THREE.MeshStandardMaterial({ color: 0xf8f8f4, roughness: 0.45 }));
  m.position.set(at.x, 0.11, at.z); m.castShadow = true; m.name = 'ball'; return m;
}

export function addLights(scene, shadows) {
  const hemi = new THREE.HemisphereLight(0xcfe0ff, 0x3b4a2c, 1.05); scene.add(hemi);
  const sun = new THREE.DirectionalLight(0xfff1dc, 2.7); sun.position.set(-38, 62, 44); sun.target.position.set(0, 0, 0);
  sun.castShadow = shadows; scene.add(sun, sun.target);
  return { hemi, sun };
}
export function fitShadow(sun, box, mapSize) {
  const c = box.getCenter(new THREE.Vector3()), r = box.getSize(new THREE.Vector3()).length() / 2 + 3;
  sun.target.position.copy(c); sun.position.copy(c).add(new THREE.Vector3(-38, 62, 44).normalize().multiplyScalar(120));
  const cam = sun.shadow.camera; cam.left = -r; cam.right = r; cam.top = r; cam.bottom = -r; cam.near = 1; cam.far = 260; cam.updateProjectionMatrix();
  sun.shadow.mapSize.set(mapSize, mapSize); sun.shadow.bias = -0.0003; sun.shadow.normalBias = 0.02; sun.shadow.radius = 2.5;
}
