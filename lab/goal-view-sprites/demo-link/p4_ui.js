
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
