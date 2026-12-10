
// ------------------------------------------------------------ UI
const syncs = []; const syncUI = () => { syncs.forEach((f) => f()); const u = $('#bUndo'), r = $('#bRedo'); if (u) { u.disabled = !hist.length; r.disabled = !redo.length; u.style.opacity = hist.length ? 1 : 0.4; r.style.opacity = redo.length ? 1 : 0.4; } const pb = $('#bPlay'); if (pb) pb.textContent = playState.isPlaying ? '⏸ Pause' : '▶ Play'; };
function seg(label, opts, get, set) { const g = document.createElement('div'); g.className = 'grp'; g.innerHTML = label ? `<b>${label}</b>` : ''; opts.forEach(([v, txt]) => { const b = document.createElement('button'); b.textContent = txt; b.dataset.v = v; b.onclick = () => { set(v); syncUI(); dirty = true; }; g.appendChild(b); }); g.sync = () => [...g.querySelectorAll('button')].forEach((b) => b.classList.toggle('on', String(get()) === b.dataset.v)); $('#bar').appendChild(g); syncs.push(g.sync); return g; }
function solo(id, txt, fn) { const b = document.createElement('button'); b.className = 'solo'; b.id = id; b.textContent = txt; b.onclick = () => { fn(); dirty = true; }; $('#bar').appendChild(b); return b; }
solo('bPlay', '▶ Play', () => { if (playState.isPlaying) orch.pause(); else if (playState.isPaused) orch.resume(); else { clearHeadings(); orch.start(); } });
solo('bReset', '⟲ Reset', doReset);
seg('Speed', [['slow', 'Slow'], ['normal', 'Normal'], ['fast', 'Fast']], () => orch.getSpeed(), (v) => orch.setSpeed(v));
seg('Facing', [['attack', 'Fixed'], ['movement', 'From movement']], () => S.facing, (v) => { S.facing = v; });
seg('Arrows', [['1', 'On'], ['0', 'Off']], () => (S.debug ? '1' : '0'), (v) => { S.debug = v === '1'; });
seg('View', Object.entries(PRESETS).map(([k, v]) => [k, v.label]), () => S.preset, (v) => applyPreset(v));
{ const g = document.createElement('div'); g.className = 'grp'; g.innerHTML = '<b>Moves</b>'; const mk = (id, t, f) => { const b = document.createElement('button'); b.id = id; b.textContent = t; b.onclick = () => { f(); dirty = true; }; g.appendChild(b); }; mk('bUndo', 'Undo', undo); mk('bRedo', 'Redo', redoMove); mk('bSave', 'Save', () => { savedJson = JSON.stringify(boardOf()); toast('Saved (lab model)'); }); mk('bRevert', 'Revert', () => { const s = JSON.parse(savedJson); s.tokens.forEach((t) => setPos(t.id, { x: t.x, y: t.y }, 'undo')); hist.length = 0; redo.length = 0; syncUI(); }); $('#bar').appendChild(g); }
function focusOn(id, uz) { const p = byId.get(id), c = store.get(id); S.uz = uz; const f = makeProj().project(c.x, c.y * 1.6, 0); if (!f) return; fit.S0.x += gv.w / 2 - f.x; fit.S0.y += gv.h * 0.55 - f.y; dirty = true; }
solo('bFocus', 'Focus', () => focusOn(S.selected, 2.4));
solo('bHud', 'Info', () => { $('#hud').hidden = !$('#hud').hidden; });
solo('bDiag', 'Tests', () => { $('#diag').hidden = !$('#diag').hidden; });
$('#hud').hidden = !S.hud;
const say = (t) => { const o = $('#dOut'); if (o) o.textContent = t; return t; };
const f1 = (v, d = 1) => (Number.isFinite(v) ? v.toFixed(d) : '–');
const pct = (a, p) => { if (!a.length) return NaN; const s = [...a].sort((x, y) => x - y); return s[Math.min(s.length - 1, Math.floor(p * s.length))]; };
function refreshHud() {
  const h = $('#hud'); if (h.hidden) return; const p = byId.get(S.selected), c = store.get(p.id), hd = p.hd, st = savedStatus(), M = U_PER_M;
  const ang = hd.has ? ((Math.atan2(hd.hy, hd.hx) * 180 / Math.PI + 90 + 360) % 360) : null; // 0° = toward far goal (up the flat board), clockwise
  $('#hudT').innerHTML = `<b>${p.id}</b> · #${p.n} · ${p.side === 'A' ? S.kits.A.name : S.kits.B.name}${p.gk ? ' (GK)' : ''}`;
  $('#hudB').innerHTML = [['Store position', `x ${f1(c.x, 1)} · y ${f1(c.y, 1)} (0–100)`], ['Speed', `${f1(hd.spd)} units/s → <b>${gaitOf(hd.spd)}</b>`], ['Heading', ang == null ? 'none yet' : `${f1(ang, 0)}° (clockwise from far goal)`], ['Facing source', `<b>${S.facing === 'movement' && hd.has ? 'movement' : 'team attack direction'}</b>`], ['Sprite yaw frame', p.yi >= 0 ? `${p.yi}/16 (${(p.yi * 22.5).toFixed(1)}° rel. camera)` : '–'],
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
function showJson(title, o) { say(title + '\n' + JSON.stringify(o, null, 1)); return o; }
{ const d = $('#diagBtns'); [['Inverse sweep', () => showJson('INVERSE PROJECTION', sweepInverse())], ['Hit-test sweep', () => showJson('HIT-TEST', hitSweep())], ['Drag test', () => showJson('DRAG', dragTest())], ['Heading run', () => showJson('HEADING (simulated, normal speed)', headingRun('normal'))]].forEach(([t, f]) => { const b = document.createElement('button'); b.className = 'solo'; b.textContent = t; b.onclick = f; d.appendChild(b); }); }

// ------------------------------------------------------------ boot
try { await Promise.race([document.fonts.load('900 40px "Barlow Condensed"'), new Promise((r) => setTimeout(r, 2000))]); } catch (e) {}
['A', 'AG', 'B', 'BG'].forEach(rebuildNumberAtlas);
function rebuildTextObjects() { buildFlatTokens(); dirty = true; }
layout(); applyPreset(S.preset); syncUI(); $('#spl').textContent = 'Loading player sprites…';
let rz = 0; new ResizeObserver(() => { clearTimeout(rz); rz = setTimeout(() => { app.renderer.resolution = dprNow(); app.renderer.resize(stageEl.clientWidth, stageEl.clientHeight); layout(); applyPreset(S.preset); }, 120); }).observe(stageEl);
window.__demo = { focusOn, __with: withCam, S, store, roster, byId, orch, writes, hist, redo, applyPreset, sweepInverse, hitSweep, dragTest, headingRun, pickGV, pickFlat, flatPx, flatInv, commit, doReset, savedStatus, get gv() { return gv; }, get flat() { return flat; }, get proj() { return proj; }, get inv() { return inv; }, get playState() { return playState; }, GLINFO, log, markDirty: () => { dirty = true; }, get ready() { return firstCompleteMs != null; } };
requestAnimationFrame(loop);
