import { boot } from './serve.mjs'; import fs from 'fs'; const out = process.argv[2]; const J = out + '/stage2_spikes.json'; const res = JSON.parse(fs.readFileSync(J));
const t = await boot({ width: 1000, height: 600 }, '?hooks=1'); const { p } = t; const ev = (f, a) => p.evaluate(f, a);
await ev(() => { const T = window.__t; window.__scr = (id) => { const v = T.surface.getPlayerViews().find((q) => q.id === id); const rect = T.app.canvas.getBoundingClientRect(); const g = T.targets.world.toGlobal({ x: v.worldX, y: v.worldY }); return { x: rect.left + g.x * rect.width / T.app.screen.width, y: rect.top + g.y * rect.height / T.app.screen.height }; };
  window.__series = async (maxFrames, quietFrames) => { const rows = []; let quiet = 0, moved = false, prev = null; for (let i = 0; i < maxFrames; i++) { await new Promise((r) => requestAnimationFrame(r)); const pv = T.surface.getPlayerViews(); const sig = pv.map((v) => v.worldX.toFixed(4) + ',' + v.worldY.toFixed(4)).join('|'); rows.push({ t: performance.now(), p: pv.map((v) => [v.id, v.worldX, v.worldY]) , b: T.surface.getBallViews().map((v) => [v.id, v.worldX, v.worldY, v.isFree, v.attachedPlayerId]) }); if (prev !== null && sig !== prev) { moved = true; quiet = 0; } else if (moved) quiet++; prev = sig; if (moved && quiet >= quietFrames) break; } return rows; }; });
const drag = async (id, dx, dy) => { const a = await ev((i) => window.__scr(i), id); await p.mouse.move(a.x, a.y); await p.mouse.down(); await p.mouse.move(a.x + dx / 2, a.y + dy / 2, { steps: 6 }); await p.mouse.move(a.x + dx, a.y + dy, { steps: 6 }); await p.mouse.up(); await p.waitForTimeout(100); };
// author a 2-phase play with the real surface (Top-Down), ball held by B7
await ev(async () => { const S = window.__t.surface; S.setItems([{ id: 'ball1', type: 'football', x: 40, y: 50 }]); S.setStart(); await window.__t.frames(2); });
let c = await ev((i) => window.__scr(i), 'B7'); await p.mouse.click(c.x, c.y); await p.waitForTimeout(150);
await drag('B7', 150, 0); await drag('B9', 0, 90); await ev(() => window.__t.surface.addPhase());
await drag('B7', 40, 130); await drag('B9', 120, -20); await ev(() => window.__t.surface.addPhase());
await ev(() => window.__t.surface.goToPhase(0));
const savedBoard = await ev(() => JSON.stringify(window.__t.surface.exportBoardState()));
const runPlay = async (goalView) => { await ev(async ([g]) => { const T = window.__t; T.surface.goToPhase(0); await T.frames(3); if (g) { T.setEnd('left-end'); T.setOverlay(true, true); } else { T.lens.setEnd(null); T.setOverlay(false, false); } await T.frames(4); T.surface.play(); }, [goalView]); const rows = await ev(() => window.__series(900, 40)); return rows; };
const hashRows = (rows) => { let h = 5381; for (const r of rows) for (const [id, x, y] of r.p) h = ((h << 5) + h + Math.round(x * 1000) + Math.round(y * 1000) * 7 + id.length) | 0; return { frames: rows.length, hash: h }; };
const top1 = await runPlay(false); const top2 = await runPlay(false); const gv = await runPlay(true);
const S3 = { phasesAuthored: JSON.parse(savedBoard).phases.length, playback: { topDownRun1: hashRows(top1), topDownRun2: hashRows(top2), goalViewPlayersOverlay: hashRows(gv) } };
// compare end positions between runs (frame counts depend on rAF timing; compare final positions + path polyline length)
const endPos = (rows) => Object.fromEntries(rows[rows.length - 1].p.map(([id, x, y]) => [id, [+x.toFixed(3), +y.toFixed(3)]]));
const pathLen = (rows) => { const L = {}; for (let i = 1; i < rows.length; i++) rows[i].p.forEach(([id, x, y], k) => { const [, px, py] = rows[i - 1].p[k]; L[id] = (L[id] || 0) + Math.hypot(x - px, y - py); }); return L; };
const same = (a, b) => Object.keys(a).every((k) => Math.abs(a[k][0] - b[k][0]) < 0.01 && Math.abs(a[k][1] - b[k][1]) < 0.01);
const lenSame = (a, b) => Object.keys(a).every((k) => Math.abs(a[k] - b[k]) < 0.6);
S3.playback.finalPositionsIdentical_td1_td2 = same(endPos(top1), endPos(top2)); S3.playback.finalPositionsIdentical_td_vs_goalViewOverlay = same(endPos(top1), endPos(gv));
S3.playback.pathLengthsMatch_td_vs_goalViewOverlay = lenSame(pathLen(top1), pathLen(gv));
S3.playback.ballDiag = (() => { const o = { frames: 0, free: 0, maxDist: 0, holders: new Set() }; for (const r of top1) { const b = r.b[0]; if (!b) continue; o.frames++; if (b[3]) { o.free++; continue; } o.holders.add(b[4]); const h = r.p.find((q) => q[0] === b[4]); if (h) o.maxDist = Math.max(o.maxDist, Math.hypot(b[1] - h[1], b[2] - h[2])); } o.firstFrameDist = (() => { const r = top1[0], b = r.b[0], h = r.p.find((q) => q[0] === b[4]); return +Math.hypot(b[1] - h[1], b[2] - h[2]).toFixed(1); })(); o.holders = [...o.holders]; o.maxDist = +o.maxDist.toFixed(2); return o; })();
S3.playback.ballFollowedHolderEveryFrame_excludingFirstSampledFrame = top1.slice(1).every((r) => { const b = r.b[0]; if (!b || b[3]) return true; const h = r.p.find((q) => q[0] === b[4]); return h && Math.hypot(b[1] - h[1], b[2] - h[2]) < 8; });
// teleports: goToPhase jumps, reset
const tele = await ev(async () => { const T = window.__t, S = T.surface; T.lens.setEnd(null); T.setOverlay(false, false); S.goToPhase(0); await T.frames(2); const rows = []; const snap = () => rows.push({ t: performance.now(), p: S.getPlayerViews().map((v) => [v.id, v.worldX, v.worldY]) }); for (const f of [() => S.goToPhase(1), () => S.goToPhase(0), () => S.goToPhase(1), () => S.reset?.(), () => S.goToPhase(0)]) { for (let i = 0; i < 5; i++) { await T.frames(1); snap(); } f(); } for (let i = 0; i < 5; i++) { await T.frames(1); snap(); } return rows; });
// ---- heading tracker (lab algorithm, world units) with / without teleport guard
function run(seriesList, guard) { const GATE = 1.44, TAU = 140; const H = {}; let maxJump = 0, bigTurns = 0, nHead = 0, errSum = 0, errN = 0; let prevT = null; const jumpFrames = [];
  for (const rows of seriesList) for (let i = 0; i < rows.length; i++) { const r = rows[i], dt = i ? r.t - rows[i - 1].t : 0;
    for (const [id, x, y] of r.p) { let h = H[id]; if (!h) h = H[id] = { ax: x, ay: y, lx: x, ly: y, tg: r.t, has: false, hx: 0, hy: 0 };
      const step = Math.hypot(x - h.lx, y - h.ly); if (guard && step > 12) { h.ax = x; h.ay = y; h.lx = x; h.ly = y; h.tg = r.t; h.has = false; continue; } h.lx = x; h.ly = y;
      const dx = x - h.ax, dy = y - h.ay, d = Math.hypot(dx, dy);
      if (d >= GATE) { const ux = dx / d, uy = dy / d; const prev = h.has ? Math.atan2(h.hy, h.hx) : null; if (!h.has) { h.hx = ux; h.hy = uy; h.has = true; } else { const k = 1 - Math.exp(-(r.t - h.tg) / TAU); h.hx += (ux - h.hx) * k; h.hy += (uy - h.hy) * k; const m = Math.hypot(h.hx, h.hy) || 1; h.hx /= m; h.hy /= m; }
        if (prev !== null) { let da = Math.abs(Math.atan2(h.hy, h.hx) - prev); if (da > Math.PI) da = 2 * Math.PI - da; const deg = da * 180 / Math.PI; maxJump = Math.max(maxJump, deg); if (deg > 60) bigTurns++; } nHead++; h.ax = x; h.ay = y; h.tg = r.t; } } }
  return { headingUpdates: nHead, maxHeadingChangeDegPerUpdate: +maxJump.toFixed(1), updatesOver60deg: bigTurns }; }
S3.heading = { smoothPlayback_guarded: run([top1], true), smoothPlayback_unguarded: run([top1], false), withTeleports_guarded: run([top1, tele], true), withTeleports_unguarded: run([top1, tele], false), teleportFramesObserved: tele.reduce((n, r, i) => n + (i && r.p.some(([id, x, y], k) => Math.hypot(x - tele[i - 1].p[k][1 - 1 + 1], 0) > 12) ? 0 : 0), 0) };
// measure the actual jump sizes in the teleport series
let jumps = 0, maxJumpWorld = 0; for (let i = 1; i < tele.length; i++) tele[i].p.forEach(([id, x, y], k) => { const [, px, py] = tele[i - 1].p[k]; const d = Math.hypot(x - px, y - py); if (d > 12) jumps++; maxJumpWorld = Math.max(maxJumpWorld, d); });
S3.heading.teleportJumps_over12worldUnits = jumps; S3.heading.maxSingleFrameMoveWorldUnits_inSmoothPlayback = +Math.max(...top1.slice(1).flatMap((r, i) => r.p.map(([id, x, y], k) => Math.hypot(x - top1[i].p[k][1], y - top1[i].p[k][2])))).toFixed(2); delete S3.heading.teleportFramesObserved;
// ---- movement arrows toggle on the REAL surface (drawings imported into a copy of a real exported board)
const D = await ev(async () => { const T = window.__t, S = T.surface; T.lens.setEnd(null); const st = S.exportBoardState(); const pts = (y) => [{ x: 0.2, y }, { x: 0.4, y }, { x: 0.6, y }];
  const mk = (id, kind, y) => ({ id, kind, points: kind.endsWith('zone') ? [{ x: 0.2, y }, { x: 0.5, y: y + 0.1 }] : pts(y), color: 0xfbbf24, width: 1.15, opacity: 0.95, createdAt: 1 });
  st.drawings = [mk('d1', 'plain-line', 0.1), mk('d2', 'straight-arrow', 0.2), mk('d3', 'curved-arrow', 0.3), mk('d4', 'dashed-arrow', 0.4), mk('d5', 'wavy-line', 0.5), mk('d6', 'free-pen', 0.6), mk('d7', 'rectangle-zone', 0.7)];
  S.importBoardState(st); await T.frames(3);
  const layer = T.targets.world.children.find((c) => c.children.length === 7 && c.eventMode === 'none');
  const vis = () => layer.children.map((g) => g.visible); const store = () => JSON.stringify(S.exportBoardState().drawings);
  const o = { layerFound: !!layer, childCount: layer.children.length, storeCount: JSON.parse(store()).length, default: vis(), kindsInOrder: JSON.parse(store()).map((d) => d.kind) };
  const s0 = store(); S.setMovementArrowsVisible(false); await T.frames(2); o.arrowsOff = vis(); o.storeIdenticalWhileHidden = store() === s0; o.exportedBoardIdenticalWhileHidden = JSON.stringify(S.exportBoardState()) === JSON.stringify((() => { S.setMovementArrowsVisible(true); const x = JSON.stringify(S.exportBoardState()); S.setMovementArrowsVisible(false); return JSON.parse(x); })());
  S.setMovementArrowsVisible(true); await T.frames(2); o.arrowsOn = vis(); o.getterFollows = S.getMovementArrowsVisible(); return o; });
S3.arrowToggleOnRealSurface = D;
res.spikes.s3_heading_playback_arrows = S3; fs.writeFileSync(J, JSON.stringify(res, null, 1)); console.log(JSON.stringify(S3, null, 1)); console.log('pageerrors', t.errs, await ev(() => window.__t.errors)); await t.close();
