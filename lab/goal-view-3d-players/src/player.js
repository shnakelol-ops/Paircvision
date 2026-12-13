// Procedural Gaelic football player, three LOD/"concept" levels from one rig.
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { V, lerp, smooth, clamp01, rng, loft, tubeSections, sectionsBetween, sphereGeo, paint, fixNormals } from './geom.js';

export const CONCEPTS = {
  A: { name: 'A · Lightweight', around: 10, m: 4, head: 10, face: 0, wrinkle: 0, sockBands: 1, boots: 'simple', hairSeg: 10 },
  B: { name: 'B · Premium sports-game', around: 20, m: 9, head: 28, face: 1, wrinkle: 0, sockBands: 2, boots: 'full', hairSeg: 20 },
  C: { name: 'C · Enhanced semi-realistic', around: 44, m: 18, head: 64, face: 2, wrinkle: 1, sockBands: 2, boots: 'laces', hairSeg: 44 },
};

export const SKIN = [0xf1c9a5, 0xe0ac86, 0xc98f67, 0xa86f4c, 0x7d4f35];
export const HAIR = [0x2b1d12, 0x4a3020, 0x6b4a2a, 0x1a1a1a, 0x9a6b3a, 0x8a8a86];

// Torso table: [y, rx, rz] (metres, 1.80 m player).
export const TORSO = [[0.86, .166, .104], [0.94, .170, .108], [1.02, .148, .097], [1.12, .158, .106], [1.24, .184, .120], [1.34, .200, .118], [1.40, .196, .108], [1.45, .160, .094], [1.49, .104, .076], [1.515, .08, .07]];
export function torsoAt(y) {
  for (let i = 0; i < TORSO.length - 1; i++) {
    const a = TORSO[i], b = TORSO[i + 1];
    if (y <= b[0] || i === TORSO.length - 2) { const t = clamp01((y - a[0]) / (b[0] - a[0])); return { rx: lerp(a[1], b[1], t), rz: lerp(a[2], b[2], t) }; }
  }
}

/** Static "ready" pose. Everything is a fixed offset: no animation, no skeleton. */
export function makePose(seed, role) {
  const r = rng(seed * 7919 + 13);
  const gk = role === 'gk';
  return {
    stance: gk ? 0.13 : 0.075 + r() * 0.04,     // half foot spacing offset
    lFl: gk ? 0.16 : 0.10 + r() * 0.12, rFl: gk ? 0.10 : -0.02 + r() * 0.10,
    ab: gk ? 0.16 : 0.07 + r() * 0.05,
    lean: gk ? 0.10 : 0.05 + r() * 0.05,
    twist: (r() - 0.5) * 0.28,
    armAb: gk ? 0.52 : 0.16 + r() * 0.10, armFl: gk ? 0.22 : 0.10 + r() * 0.14, elbow: gk ? 0.95 : 0.35 + r() * 0.5,
    armAbR: gk ? 0.52 : 0.14 + r() * 0.10, armFlR: gk ? 0.22 : 0.05 + r() * 0.16, elbowR: gk ? 0.95 : 0.3 + r() * 0.5,
    headTurn: (r() - 0.5) * 0.3, headTilt: -0.02 - r() * 0.05,
    toeOut: 0.12 + r() * 0.1,
  };
}

const col = (c) => new THREE.Color(c);
const mix = (a, b, t) => new THREE.Color(a).lerp(new THREE.Color(b), t);

export function buildPlayerGeometry(concept, kit, number, seed, role, over = {}) {
  const L = CONCEPTS[concept];
  const r = rng(seed * 104729 + 7);
  const pose = { ...makePose(seed, role), ...(over.pose || {}) };
  let hs = 0.965 + r() * 0.08, ws = 0.95 + r() * 0.1;
  if (over.hs != null) hs = over.hs; if (over.ws != null) ws = over.ws;
  let skin = SKIN[Math.floor(r() * SKIN.length)], hair = HAIR[Math.floor(r() * HAIR.length)];
  if (over.skin != null) skin = over.skin; if (over.hair != null) hair = over.hair;
  const hairStyle = Math.floor(r() * 3);
  const skinC = col(skin);
  const gk = role === 'gk';
  const A = L.around, M = L.m;
  const geo = { skin: [], cloth: [], jersey: [] };
  const S = (x) => x * ws; // build scale for widths

  // ---------- legs ----------
  const HIP_Y = over.hipY ?? 0.95, ANKLE_Y = 0.085, TARGET = HIP_Y - ANKLE_Y, L1 = 0.435;
  const feet = [];
  const legs = [];
  for (const side of [-1, 1]) {
    const fl1 = side < 0 ? pose.lFl : pose.rFl, ab = pose.ab * (gk ? 1 : 1);
    const hip = V(side * S(0.092), HIP_Y, 0);
    const d1 = V(side * Math.sin(ab), -Math.cos(ab) * Math.cos(fl1), Math.cos(ab) * Math.sin(fl1)).normalize();
    const knee = hip.clone().addScaledVector(d1, L1);
    // solve shin flexion so the ankle lands at ANKLE_Y (both feet flat on the ground)
    const dy = knee.y - ANKLE_Y, L2 = 0.44, abS = ab * 0.35;
    const cosf = clamp01(dy / (L2 * Math.cos(abS)));
    const fl2 = -Math.acos(cosf);
    const d2 = V(side * Math.sin(abS), -Math.cos(abS) * Math.cos(fl2), Math.cos(abS) * Math.sin(fl2)).normalize();
    const ankle = knee.clone().addScaledVector(d2, L2); ankle.y = ANKLE_Y;
    const legProf = (t) => {
      const th = lerp(.090, .062, smooth(0, .5, t)), calf = .058 * Math.exp(-Math.pow((t - .66) / .17, 2));
      const rr = Math.max(.034, (t < .5 ? th : lerp(.058, .036, smooth(.5, 1, t))) + (t > .5 ? calf * .5 : 0));
      return { rx: S(rr), rz: S(rr * (t < .5 ? 1.02 : .95)) };
    };
    const { sections, curve } = tubeSections([hip, knee, ankle], M * 2, legProf);
    legs.push({ side, hip, knee, ankle, sections, legProf, curve });
    feet.push({ side, ankle });
  }

  for (const lg of legs) {
    const mk = (t0, t1, n, grow, o) => loft(sectionsBetween(lg.curve, t0, t1, n, lg.legProf, grow), { around: A, caps: false, ...o });
    geo.skin.push(mk(0, 1, M * 2, 0, { color: skinC }));
    // shorts leg: flared hem, with a trim band (concepts B/C)
    const hemT = 0.40, flare = (t) => .012 + .016 * smooth(.15, hemT, t);
    const nS = Math.max(3, M);
    const shortSec = sectionsBetween(lg.curve, .07, hemT - (concept === 'A' ? 0 : .03), nS, lg.legProf, 0).map((s) => ({ ...s, rx: s.rx + flare(s.t), rz: s.rz + flare(s.t) }));
    geo.cloth.push(loft(shortSec, { around: A, color: col(kit.shorts), caps: false }));
    if (concept !== 'A') {
      const trim = sectionsBetween(lg.curve, hemT - .03, hemT, 2, lg.legProf, 0).map((s) => ({ ...s, rx: s.rx + flare(s.t) + .0025, rz: s.rz + flare(s.t) + .0025 }));
      geo.cloth.push(loft(trim, { around: A, color: col(kit.shortsTrim), caps: false }));
    }
    // sock: main + turnover band(s)
    const nk = Math.max(3, M);
    geo.cloth.push(loft(sectionsBetween(lg.curve, .60, 1.0, nk, lg.legProf, .0065), { around: A, color: col(kit.socks), caps: false }));
    geo.cloth.push(loft(sectionsBetween(lg.curve, .52, .60, 2, lg.legProf, .0085), { around: A, color: col(kit.sockTop), caps: false }));
    if (L.sockBands > 1) geo.cloth.push(loft(sectionsBetween(lg.curve, .70, .74, 1, lg.legProf, .0075), { around: A, color: col(kit.sockTop), caps: false }));
    geo.cloth.push(bootGeo(lg, pose, L, kit, A));
  }

  // ---------- pelvis / shorts body ----------
  const lean = pose.lean;
  const leanZ = (y) => (y - 0.9) * Math.tan(lean);
  const twistAt = (y) => pose.twist * smooth(0.9, 1.45, y);
  const frameAt = (y) => {
    const tw = twistAt(y);
    const side = V(Math.cos(tw), 0, -Math.sin(tw)), front = V(Math.sin(tw), 0, Math.cos(tw));
    return { c: V(0, y, leanZ(y)), side, front };
  };
  {
    const ys = [0.80, 0.86, 0.94, 1.00];
    const sec = ys.map((y, i) => { const f = frameAt(Math.min(y, 0.9)); return { c: V(0, y, leanZ(Math.min(y, .9))), side: f.side, front: f.front, rx: S([.155, .172, .172, .168][i]), rz: [.100, .112, .114, .108][i] }; });
    geo.cloth.push(loft(sec, { around: A, colorFn: (v) => (v > 0.85 && concept !== 'A' ? col(kit.shortsTrim) : col(kit.shorts)), caps: true }));
  }

  // ---------- jersey (torso) ----------
  const JY = L.m >= 9 ? [0.86, 0.92, 0.98, 1.05, 1.12, 1.19, 1.26, 1.33, 1.39, 1.43, 1.46, 1.485, 1.50, 1.515] : [0.86, 0.93, 1.0, 1.15, 1.30, 1.40, 1.46, 1.50, 1.515];
  const clr = (y) => (y < 1.0 ? lerp(.046, .026, smooth(.86, 1.0, y)) : lerp(.026, .008, smooth(1.0, 1.32, y)));
  const jSections = JY.map((y) => {
    const t = torsoAt(Math.min(y, 1.51)), f = frameAt(y);
    let rx = S(t.rx) + clr(y), rz = t.rz + clr(y);
    if (y > 1.49) { const k = smooth(1.49, 1.515, y); rx = lerp(rx, .088, k); rz = lerp(rz, .074, k); }
    return { c: f.c, side: f.side, front: f.front, rx, rz, y };
  });
  const jerseyGeo = loft(jSections, { around: A, caps: false, colorFn: kit.jerseyVertexColors ? kit.jerseyVertexColors : null, color: 0xffffff, n: 2.5 });
  if (L.wrinkle) addWrinkles(jerseyGeo, jSections, A);
  geo.jersey.push(jerseyGeo);
  // collar rib
  {
    const sec = [1.50, 1.525, 1.55].map((y, i) => ({ c: V(0, y, leanZ(y) + .004), side: V(1, 0, 0), front: V(0, 0, 1), rx: [.094, .076, .066][i], rz: [.080, .069, .062][i] }));
    geo.cloth.push(loft(sec, { around: A, color: col(kit.collar), caps: false }));
  }

  // ---------- neck, head ----------
  const headC = V(0, 1.675 + (over.headDy ?? 0), leanZ(1.5) + (pose.headZ ?? .014));
  {
    const sec = [1.44, 1.52, 1.60, 1.66].map((y, i) => ({ c: V(0, y, leanZ(1.45) + (pose.neckZ ?? .006) * i), side: V(1, 0, 0), front: V(0, 0, 1), rx: S(.058) , rz: .057 }));
    geo.skin.push(loft(sec, { around: Math.max(10, A), color: skinC, caps: false }));
  }
  buildHead(geo, L, headC, pose, skinC, hair, hairStyle, concept, r);

  // ---------- arms ----------
  const shoulderY = pose.shY ?? 1.395;
  for (const side of [-1, 1]) {
    const ab = side < 0 ? pose.armAb : pose.armAbR, fl = side < 0 ? pose.armFl : pose.armFlR, el = side < 0 ? pose.elbow : pose.elbowR;
    const f = frameAt(shoulderY);
    const sh = V(side * (S(pose.shX ?? .168)), shoulderY, leanZ(shoulderY));
    const dU = V(side * Math.sin(ab), -Math.cos(ab) * Math.cos(fl), Math.cos(ab) * Math.sin(fl)).normalize();
    const elbow = sh.clone().addScaledVector(dU, .295);
    const dF = V(side * Math.sin(ab) * .6, -Math.cos(ab * .7) * Math.cos(fl + el), Math.cos(ab * .7) * Math.sin(fl + el)).normalize();
    const wrist = elbow.clone().addScaledVector(dF, .265);
    const armProf = (t) => {
      const up = lerp(.060, .046, smooth(0, .5, t)) * (1 + .10 * Math.exp(-Math.pow((t - .22) / .12, 2)));
      const fo = t < .5 ? up : lerp(.046, .031, smooth(.5, 1, t)) * (1 + .12 * Math.exp(-Math.pow((t - .62) / .1, 2)));
      return { rx: S(fo), rz: S(fo) * .94 };
    };
    const aa = Math.max(8, A - 2);
    const { sections, curve } = tubeSections([sh, elbow, wrist], M * 2, armProf);
    geo.skin.push(loft(sections, { around: aa, color: skinC, caps: false }));
    // sleeve: main + cuff band (hard colour break, no bleed)
    const sleeveT = .34;
    geo.cloth.push(loft(sectionsBetween(curve, 0, sleeveT - .035, Math.max(3, M >> 1), armProf, .0045), { around: aa, color: col(kit.sleeve), caps: false }));
    geo.cloth.push(loft(sectionsBetween(curve, sleeveT - .035, sleeveT, 2, armProf, .0065), { around: aa, color: col(concept === 'A' ? kit.sleeve : kit.cuff), caps: false }));
    // deltoid cap closes the shoulder inside the sleeve colour
    geo.cloth.push(sphereGeo(.046, Math.max(8, A * .8 | 0), kit.sleeve, 1.0, 1.0, 1.0, sh.clone().add(V(side * .002, .002, 0))));
    // hand: relaxed palm + curled fingers + thumb (offline bake can afford the triangles)
    buildHand(geo, wrist, dF, side, S, Math.max(8, A - 4), gk ? col(kit.gloves) : skinC, gk, L);
  }

  // ---------- merge ----------
  const out = {};
  for (const k of Object.keys(geo)) {
    const list = geo[k].map(stripAttrs);
    out[k] = list.length ? mergeGeometries(list, false) : null;
  }
  // number decal patch (curved to the jersey back)
  out.decal = decalPatch(jSections, ws, concept === 'A' ? 4 : concept === 'B' ? 8 : 14);
  out.meta = { pose, hs, ws, skin, hair, number };
  return out;
}

function buildHand(geo, wrist, dF, side, S, around, color, gk, L) {
  const k = gk ? 1.18 : 1;
  const dh = dF.clone().add(V(-side * .10, 0, .10)).normalize();
  const nIn = V(-side, 0, 0.0).addScaledVector(dh, -dh.x * -side * 0).normalize(); // palm faces the thigh
  const target = L.face >= 2 ? around : Math.max(6, around - 2);
  const palm = tubeSections([wrist.clone(), wrist.clone().addScaledVector(dh, .045 * k), wrist.clone().addScaledVector(dh, .092 * k)], 6,
    (t) => ({ rx: S(lerp(.030, .040, smooth(0, .6, t)) * k * (t > .85 ? .95 : 1)), rz: lerp(.022, .017, t) * k }), nIn);
  geo[gk ? 'cloth' : 'skin'].push(loft(palm.sections, { around: target, color, caps: true }));
  const across = new THREE.Vector3().crossVectors(dh, nIn).normalize();
  const lens = [0.94, 1.0, 0.95, 0.78];
  for (let i = 0; i < 4; i++) {
    const base = wrist.clone().addScaledVector(dh, .088 * k).addScaledVector(across, (i - 1.5) * .0158 * k);
    const len = lens[i] * k, c = 0.55 + i * 0.05;
    const p0 = base, p1 = base.clone().addScaledVector(dh, .030 * len).addScaledVector(nIn, .006), p2 = p1.clone().addScaledVector(dh, .022 * len).addScaledVector(nIn, .020 * c), p3 = p2.clone().addScaledVector(dh, .006 * len).addScaledVector(nIn, .020 * c);
    const f = tubeSections([p0, p1, p2, p3], 4, (t) => ({ rx: .0088 * k * (1 - .28 * t), rz: .0082 * k * (1 - .28 * t) }), nIn);
    geo[gk ? 'cloth' : 'skin'].push(loft(f.sections, { around: 6, color, caps: true }));
  }
  const tb = wrist.clone().addScaledVector(dh, .040 * k).addScaledVector(across, -.030 * k);
  const th = tubeSections([tb, tb.clone().addScaledVector(dh, .030 * k).addScaledVector(across, -.012 * k).addScaledVector(nIn, .006), tb.clone().addScaledVector(dh, .052 * k).addScaledVector(across, -.010 * k).addScaledVector(nIn, .016)], 4,
    (t) => ({ rx: .0105 * k * (1 - .2 * t), rz: .0095 * k * (1 - .2 * t) }), nIn);
  geo[gk ? 'cloth' : 'skin'].push(loft(th.sections, { around: 6, color, caps: true }));
}

function stripAttrs(g) {
  const keep = ['position', 'normal', 'uv', 'color'];
  for (const k of Object.keys(g.attributes)) if (!keep.includes(k)) g.deleteAttribute(k);
  g.userData = {};
  if (g.index) g.setIndex(g.index); // keep indexed
  return g;
}

function bootGeo(lg, pose, L, kit, A) {
  const ankle = lg.ankle.clone();
  const yaw = lg.side * pose.toeOut;
  const f = V(Math.sin(yaw), 0, Math.cos(yaw)), s = V(Math.cos(yaw), 0, -Math.sin(yaw));
  const up = V(0, 1, 0);
  const rows = [[-.085, .038, .054, .059], [-.050, .044, .064, .064], [.02, .049, .058, .056], [.10, .052, .043, .045], [.17, .046, .030, .032], [.225, .028, .018, .023]];
  const sec = rows.map(([z, rx, rz, cy]) => ({ c: ankle.clone().addScaledVector(f, z + .03).add(V(0, -ankle.y + cy, 0)), rx, rz, side: s, front: up }));
  const sole = col(0xe8e8e8), up_ = col(kit.boots), acc = col(kit.bootAccent);
  const colorFn = (v, u) => {
    const ph = -Math.PI / 2 + 2 * Math.PI * u, cz = Math.cos(ph);
    if (cz < -.9) return sole;
    if (L.boots !== 'simple' && v > .30 && v < .52 && Math.abs(Math.sin(ph)) > .93 && cz > -.1) return acc;
    return up_;
  };
  const g = loft(sec, { around: Math.max(10, Math.round(A * .8)), colorFn, caps: true, n: 3.0 });
  if (L.boots === 'laces') {
    const parts = [g];
    for (let i = 0; i < 4; i++) for (const sx of [-1, 1]) {
      const p = ankle.clone().addScaledVector(f, -.045 + i * .05).addScaledVector(s, sx * .03).add(V(0, -.082, 0));
      const st = new THREE.ConeGeometry(.007, .014, 6); st.translate(p.x, p.y, p.z); paint(st, 0xcfcfcf); parts.push(st);
    }
    return mergeGeometries(parts.map(stripAttrs), false);
  }
  return g;
}

function addWrinkles(g, sections, A) {
  const { rows, R } = g.userData, p = g.attributes.position;
  for (let i = 0; i < rows; i++) {
    const y = sections[i].y, wk = smooth(.9, 1.0, y) * (1 - smooth(1.12, 1.22, y)); // waist bunching
    const ck = smooth(1.28, 1.40, y) * (1 - smooth(1.42, 1.5, y)); // chest/shoulder tension
    for (let j = 0; j < R; j++) {
      const ph = -Math.PI / 2 + 2 * Math.PI * j / A, k = i * R + j;
      const d = .0075 * wk * Math.sin(ph * 11 + y * 22) + .004 * Math.sin(ph * 17 - y * 31) * wk + .003 * ck * Math.sin(ph * 6 + y * 14) + .0035 * Math.sin(ph * 5 + y * 9) * smooth(.88, .96, y) * (1 - smooth(.96, 1.04, y));
      const s = sections[i];
      const x = p.getX(k) - s.c.x, z = p.getZ(k) - s.c.z, l = Math.hypot(x, z) || 1;
      p.setX(k, p.getX(k) + (x / l) * d); p.setZ(k, p.getZ(k) + (z / l) * d);
    }
  }
  for (let i = 0; i < rows; i++) { const a = i * R, b = a + R - 1; p.setXYZ(b, p.getX(a), p.getY(a), p.getZ(a)); }
  fixNormals(g);
}

function buildHead(geo, L, c, pose, skinC, hair, hairStyle, concept, r) {
  const seg = L.head;
  const g = new THREE.SphereGeometry(1, seg, Math.round(seg * .75));
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    let x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    const low = Math.max(0, -y);
    const jaw = 1 - .22 * Math.pow(low, 1.25);
    x *= .080 * jaw; z *= .100 * (1 - .16 * Math.pow(low, 1.4)); y *= .113;
    z += .008 * low * low;
    if (L.face >= 1) { // cheekbones / brow ridge
      const brow = Math.exp(-Math.pow((p.getY(i) - .22) / .09, 2)) * Math.max(0, p.getZ(i));
      z += .004 * brow;
    }
    p.setXYZ(i, x, y, z);
  }
  g.computeVertexNormals();
  g.rotateX(pose.headTilt); g.rotateY(pose.headTurn); g.translate(c.x, c.y, c.z);
  paint(g, skinC);
  geo.skin.push(g);
  const rot = (geom) => { geom.rotateX(pose.headTilt); geom.rotateY(pose.headTurn); geom.translate(c.x, c.y, c.z); return geom; };
  const hairC = new THREE.Color(hair);
  // hair cap
  const cap = new THREE.SphereGeometry(1, L.hairSeg, Math.max(6, L.hairSeg >> 1), 0, Math.PI * 2, 0, hairStyle === 2 ? Math.PI * .56 : Math.PI * .47);
  cap.scale(.081, .122, .104); cap.translate(0, .006, -.006 - (hairStyle === 2 ? .004 : 0));
  if (L.face >= 2) { const q = cap.attributes.position; for (let i = 0; i < q.count; i++) { const k = (Math.sin(q.getX(i) * 190 + q.getY(i) * 70) + Math.sin(q.getZ(i) * 210)) * .0016; q.setY(i, q.getY(i) + k); } }
  cap.computeVertexNormals(); paint(cap, hairC); geo.cloth.push(rot(cap));
  
  // ears
  const eseg = L.face >= 2 ? 14 : 8;
  for (const s of [-1, 1]) geo.skin.push(rot(sphereGeo(1, eseg, skinC.clone().multiplyScalar(.96), .012, .026, .017, V(s * .078, -.004, -.008))));
  if (L.face >= 1) {
    const sk = skinC.clone().multiplyScalar(.97);
    geo.skin.push(rot(sphereGeo(1, 12, sk, .009, .020, .012, V(0, -.018, .097)))); // nose
    geo.skin.push(rot(sphereGeo(1, 10, sk.clone().multiplyScalar(.96), .014, .008, .009, V(0, -.036, .094)))); // nose tip/base
    // eye sockets (soft shade) + eyes
    const shade = skinC.clone().multiplyScalar(.78);
    for (const s of [-1, 1]) {
      geo.skin.push(rot(sphereGeo(1, 10, shade, .021, .011, .01, V(s * .035, .028, .092))));
      geo.cloth.push(rot(sphereGeo(1, L.face >= 2 ? 14 : 8, 0xf4f1ea, .0105, .0075, .006, V(s * .035, .027, .098))));
      geo.cloth.push(rot(sphereGeo(1, L.face >= 2 ? 12 : 6, L.face >= 2 ? 0x3b2a1c : 0x1a1410, .0058, .0058, .004, V(s * .035, .027, .1034))));
    }
    // brow
    const bc = hairC.clone().lerp(new THREE.Color(0x000000), .15);
    for (const s of [-1, 1]) geo.cloth.push(rot(sphereGeo(1, 8, bc, .022, .004, .006, V(s * .035, .048, .094))));
    // mouth
    geo.cloth.push(rot(sphereGeo(1, 10, skinC.clone().lerp(new THREE.Color(0x7a2f2f), .45), .024, .0055, .008, V(0, -.067, .084))));
  }
  if (L.face >= 2) {
    geo.cloth.push(rot(sphereGeo(1, 10, skinC.clone().lerp(new THREE.Color(0x8a3a3a), .3), .019, .004, .006, V(0, -.058, .088)))); // upper lip
    geo.skin.push(rot(sphereGeo(1, 10, skinC.clone().multiplyScalar(.93), .02, .008, .01, V(0, -.082, .07)))); // chin
    for (const s of [-1, 1]) { geo.skin.push(rot(sphereGeo(1, 10, skinC.clone().multiplyScalar(.94), .008, .006, .006, V(s * .014, -.04, .098))));  }
  }
}

/** Curved number patch hugging the jersey back. Returns geometry with uv 0..1 (remapped to atlas cell later). */
function decalPatch(jSections, ws, rowsN) {
  const w = .215, y0 = 1.065, y1 = 1.335, cols = 10;
  const pos = [], uv = [], idx = [];
  const at = (y) => { // interpolate jersey section at y
    for (let i = 0; i < jSections.length - 1; i++) {
      const a = jSections[i], b = jSections[i + 1];
      if (y <= b.y || i === jSections.length - 2) { const t = clamp01((y - a.y) / (b.y - a.y)); return { c: a.c.clone().lerp(b.c, t), side: a.side.clone().lerp(b.side, t).normalize(), front: a.front.clone().lerp(b.front, t).normalize(), rx: lerp(a.rx, b.rx, t), rz: lerp(a.rz, b.rz, t) }; }
    }
  };
  for (let i = 0; i <= rowsN; i++) {
    const y = lerp(y0, y1, i / rowsN), s = at(y);
    for (let j = 0; j <= cols; j++) {
      const x = (j / cols - .5) * w;
      const k = Math.pow(Math.min(.98, Math.abs(x) / s.rx), 2.5);
      const z = -s.rz * Math.pow(1 - k, 1 / 2.5);
      const p = s.c.clone().addScaledVector(s.side, x).addScaledVector(s.front, z - .0035);
      pos.push(p.x, p.y, p.z);
      uv.push(1 - j / cols, i / rowsN);
    }
  }
  for (let i = 0; i < rowsN; i++) for (let j = 0; j < cols; j++) { const a = i * (cols + 1) + j, b = a + 1, c = a + cols + 1, d = c + 1; idx.push(a, c, b, b, c, d); }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx); g.computeVertexNormals();
  return g;
}
