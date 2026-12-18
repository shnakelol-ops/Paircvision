// Procedural loft helpers shared by all three concepts. Pure three.js, no assets.
import * as THREE from 'three';

export const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
export const lerp = (a, b, t) => a + (b - a) * t;
export const clamp01 = (x) => Math.min(1, Math.max(0, x));
export const smooth = (a, b, x) => { const t = clamp01((x - a) / (b - a)); return t * t * (3 - 2 * t); };
const sgnpow = (v, p) => Math.sign(v) * Math.pow(Math.abs(v), p);

/** Seeded PRNG (mulberry32) so every concept gets identical player variation. */
export function rng(seed) {
  let a = seed >>> 0;
  return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

/**
 * Loft a super-elliptical cross-section through `sections`.
 * section = { c: Vector3, rx, rz, side: Vector3, front: Vector3, n? }
 * u runs around the section (seam at the player's -x side), v along the loft.
 */
export function loft(sections, { around = 16, color = null, colorFn = null, n = 2.6, caps = true, capColor = null } = {}) {
  const R = around + 1, rows = sections.length;
  const ringCount = rows * R;
  const capVerts = caps ? 2 * (R + 1) : 0;
  const total = ringCount + capVerts;
  const pos = new Float32Array(total * 3), uv = new Float32Array(total * 2), col = new Float32Array(total * 3);
  const tmp = new THREE.Color(color ?? 0xffffff);
  const T = sections[1].c.clone().sub(sections[0].c);
  const flip = new THREE.Vector3().crossVectors(sections[0].side, sections[0].front).dot(T) > 0;
  const p = V();
  for (let i = 0; i < rows; i++) {
    const s = sections[i];
    const ex = 2 / (s.n ?? n);
    for (let j = 0; j < R; j++) {
      const ph = -Math.PI / 2 + (2 * Math.PI * j) / around;
      const x = sgnpow(Math.sin(ph), ex) * s.rx, z = sgnpow(Math.cos(ph), ex) * s.rz;
      p.copy(s.c).addScaledVector(s.side, x).addScaledVector(s.front, z);
      const k = i * R + j;
      pos[k * 3] = p.x; pos[k * 3 + 1] = p.y; pos[k * 3 + 2] = p.z;
      uv[k * 2] = j / around; uv[k * 2 + 1] = i / (rows - 1);
      const c = colorFn ? colorFn(i / (rows - 1), j / around, i, j) : tmp;
      col[k * 3] = c.r; col[k * 3 + 1] = c.g; col[k * 3 + 2] = c.b;
    }
  }
  const idx = [];
  for (let i = 0; i < rows - 1; i++) for (let j = 0; j < around; j++) {
    const a = i * R + j, b = a + 1, c = a + R, d = c + 1;
    if (flip) idx.push(a, c, b, b, c, d); else idx.push(a, b, c, b, d, c);
  }
  if (caps) {
    const cc = new THREE.Color(capColor ?? color ?? 0xffffff);
    [[0, false], [rows - 1, true]].forEach(([row, top], ci) => {
      const base = ringCount + ci * (R + 1);
      const s = sections[row];
      for (let j = 0; j < R; j++) {
        const k = row * R + j, o = base + j;
        pos[o * 3] = pos[k * 3]; pos[o * 3 + 1] = pos[k * 3 + 1]; pos[o * 3 + 2] = pos[k * 3 + 2];
        const c = colorFn ? colorFn(row / (rows - 1), j / around, row, j) : cc;
        col[o * 3] = c.r; col[o * 3 + 1] = c.g; col[o * 3 + 2] = c.b;
      }
      const o = base + R;
      pos[o * 3] = s.c.x; pos[o * 3 + 1] = s.c.y; pos[o * 3 + 2] = s.c.z;
      col[o * 3] = cc.r; col[o * 3 + 1] = cc.g; col[o * 3 + 2] = cc.b;
      for (let j = 0; j < around; j++) {
        const a = base + j, b = base + j + 1;
        const up = top !== flip;
        if (up) idx.push(o, a, b); else idx.push(o, b, a);
      }
    });
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  g.setIndex(idx);
  g.userData.rows = rows; g.userData.R = R; g.userData.ringCount = ringCount;
  fixNormals(g);
  return g;
}

/** computeVertexNormals + weld the u-seam so there is no shading crease. */
export function fixNormals(g) {
  g.computeVertexNormals();
  const { rows, R } = g.userData; if (!rows) return;
  const n = g.attributes.normal;
  for (let i = 0; i < rows; i++) {
    const a = i * R, b = i * R + R - 1;
    const x = n.getX(a) + n.getX(b), y = n.getY(a) + n.getY(b), z = n.getZ(a) + n.getZ(b);
    const l = Math.hypot(x, y, z) || 1;
    n.setXYZ(a, x / l, y / l, z / l); n.setXYZ(b, x / l, y / l, z / l);
  }
  n.needsUpdate = true;
}

/** Sections swept along a joint polyline with a radius profile prof(t)->{rx,rz}. */
export function tubeSections(points, m, prof, frontRef = V(0, 0, 1)) {
  const curve = new THREE.CatmullRomCurve3(points, false, 'centripetal');
  const out = [];
  for (let k = 0; k <= m; k++) {
    const t = k / m;
    const c = curve.getPoint(t), T = curve.getTangent(t).normalize();
    const side = new THREE.Vector3().crossVectors(frontRef, T).normalize();
    const front = new THREE.Vector3().crossVectors(T, side).normalize();
    const r = prof(t);
    out.push({ c, rx: r.rx, rz: r.rz, side, front, t });
  }
  return { sections: out, curve };
}

/** Sections at explicit t values (for hard colour bands: one loft per band, no colour bleed). */
export function sectionsBetween(curve, t0, t1, n, prof, grow = 0, frontRef = V(0, 0, 1)) {
  const out = [];
  for (let k = 0; k <= n; k++) {
    const t = lerp(t0, t1, k / n);
    const c = curve.getPoint(t), T = curve.getTangent(t).normalize();
    const side = new THREE.Vector3().crossVectors(frontRef, T).normalize();
    const front = new THREE.Vector3().crossVectors(T, side).normalize();
    const r = prof(t);
    out.push({ c, rx: r.rx + grow, rz: r.rz + grow, side, front, t });
  }
  return out;
}

export function sphereGeo(radius, segs, color, sx = 1, sy = 1, sz = 1, at = V()) {
  const g = new THREE.SphereGeometry(radius, segs, Math.max(4, Math.round(segs * 0.7)));
  g.scale(sx, sy, sz); g.translate(at.x, at.y, at.z);
  paint(g, color); return g;
}
export function paint(g, color) {
  const c = new THREE.Color(color), n = g.attributes.position.count, a = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) { a[i * 3] = c.r; a[i * 3 + 1] = c.g; a[i * 3 + 2] = c.b; }
  g.setAttribute('color', new THREE.BufferAttribute(a, 3));
  if (!g.attributes.uv) g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(n * 2), 2));
  return g;
}
export function strip(g) { // make attribute sets mergeable
  for (const k of Object.keys(g.attributes)) if (!['position', 'normal', 'uv', 'color'].includes(k)) g.deleteAttribute(k);
  g.userData = {};
  return g.index ? g : g;
}
