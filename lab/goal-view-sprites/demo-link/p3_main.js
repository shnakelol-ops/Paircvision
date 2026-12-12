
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
