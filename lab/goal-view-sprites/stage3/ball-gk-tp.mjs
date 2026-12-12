// Stage 7: goalkeeper facing and attached-ball presentation, before/after. Usage:
//   node ball-gk-tp.mjs <baseUrl> <label> <outDir> [--only=gk|ball|pass]
// Board: BLUE defends the RIGHT end and RED the LEFT end (the case where a team-colour default faces the keeper at
// their own goal). Headless SwiftShader: visual/geometry evidence only.
import { createRequire } from 'module'; import fs from 'fs';
const [BASE, LABEL, OUT] = process.argv.slice(2, 5); const only = (process.argv.find((a) => a.startsWith('--only=')) || '').slice(7);
fs.mkdirSync(OUT, { recursive: true });
const { chromium } = createRequire((process.env.PLAYWRIGHT_DIR || process.cwd()) + '/')('playwright');
const b = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const DEV = { portrait: [390, 844], landscape: [844, 390] }; const res = { runs: [], pass: [] }; const fails = [];
for (const [dn, [w, h]] of Object.entries(DEV)) {
  const ctx = await b.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: 2, hasTouch: true, isMobile: true, serviceWorkers: 'block' }); const p = await ctx.newPage();
  await p.goto(BASE + '/vision-board', { waitUntil: 'load' }); await p.waitForTimeout(6500); const nn = p.getByText('Not now'); if (await nn.count()) await nn.first().click().catch(() => {});
  await p.evaluate(() => { const S = window.__tacticalPlayer.surface; for (let i = 0; i < 15; i++) S.addTacticalPlayer('RED'); const st = S.exportBoardState(); const B = st.players.filter((q) => q.team === 'BLUE'); for (const q of B) q.x = 100 - q.x; const R = st.players.filter((q) => q.team === 'RED'); for (const r of R) { const m = B.find((x) => x.number === r.number); if (m) { r.x = 100 - m.x; r.y = m.y; } } S.importBoardState(st); window.__tacticalPlayer.controller.setPrefs({ appearance: 'tacticalPlayer', size: 'normal', labels: true, arrows: true }); });
  const viewBtn = p.locator('[data-experimental="goal-view-quick-toggle"]'); const label = () => viewBtn.getAttribute('aria-label');
  const goTo = async (re) => { for (let i = 0; i < 5 && !re.test(await label()); i++) { await viewBtn.click(); await p.waitForTimeout(280); } await p.waitForTimeout(900); };
  const distBtn = () => p.locator('[aria-label^="Camera distance"]').first();
  const setDist = async (want) => { for (let i = 0; i < 4; i++) { const t = await distBtn().getAttribute('aria-label'); if (new RegExp(`distance: ${want}\\.`).test(t)) return; await distBtn().click(); await p.waitForTimeout(450); } };
  const resetCam = async () => { const r = p.locator('[aria-label="Reset Camera"]'); if (await r.count() && await r.first().isEnabled()) await r.first().click().catch(() => {}); await p.waitForTimeout(400); };
  const cv = async () => p.evaluate(() => { const r = document.querySelector('canvas').getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width, h: r.height }; });
  const drag = async (dx) => { const c = await cv(); const x0 = c.x + c.w * 0.3, y0 = c.y + c.h * 0.78; await p.mouse.move(x0, y0); await p.mouse.down(); await p.mouse.move(x0 + dx / 2, y0, { steps: 4 }); await p.mouse.move(x0 + dx, y0, { steps: 4 }); await p.mouse.up(); await p.waitForTimeout(700); };
  const setSize = (size) => p.evaluate((size) => window.__tacticalPlayer.controller.setPrefs({ size }), size);
  const setElev = async (on) => { await p.locator('button[aria-label$="actions"]').first().click(); await p.waitForTimeout(400); const lau = p.locator('[data-action="tactical-player-launcher"]'); if (!(await lau.count())) { await p.getByRole('button', { name: /Player Tokens/ }).click().catch(() => {}); await p.waitForTimeout(300); } await lau.click(); await p.waitForTimeout(300); const e = p.locator('[data-action="tp-elevated"]'); if (((await e.getAttribute('aria-pressed')) === 'true') !== on) await e.click(); await p.waitForTimeout(900); await p.keyboard.press('Escape'); await p.waitForTimeout(500); };
  const holderBox = (id) => p.evaluate((id) => { const T = window.__tacticalPlayer, l = T.layer, r = document.querySelector('canvas').getBoundingClientRect(); const s = l.slots.get(id); if (!s || !s.mesh.visible) return null; const bb = s.mesh.getBounds(); const bv = T.surface.getBallViews().find((x) => x.attachedPlayerId === id); const sp = bv && l.ballSprites.get(bv.id); const sb = sp && sp.visible ? sp.getBounds() : null; return { foot: { x: r.x + s.foot.x, y: r.y + s.foot.y }, bodyH: s.bodyH, ball: sb ? { x: r.x + sb.x + sb.width / 2, y: r.y + sb.y + sb.height / 2, d: sb.width } : null, heading: s.heading.has, facingNote: null }; }, id);
  const crop = async (id, tag) => { const hb = await holderBox(id); if (!hb) return null; const pad = Math.max(60, hb.bodyH * 2.4); const c = await cv(); const x = Math.max(0, hb.foot.x - pad), y = Math.max(0, hb.foot.y - pad * 1.5); await p.screenshot({ path: `${OUT}/${LABEL}_${dn}_${tag}.png`, clip: { x, y, width: Math.min(w - x, pad * 2), height: Math.min(h - y, pad * 1.9) } }); return hb; };
  // ---- A. goalkeeper orientation (both ends, rotation) ----
  if (!only || only === 'gk') {
    await goTo(/^Goal View: Left End/); await setDist('Near'); await resetCam(); await p.waitForTimeout(1200);
    await p.screenshot({ path: `${OUT}/${LABEL}_${dn}_gk_left.png` });
    await drag(110); await p.screenshot({ path: `${OUT}/${LABEL}_${dn}_gk_left_rotated.png` }); await resetCam();
    await goTo(/^Goal View: Right End/); await resetCam(); await p.waitForTimeout(1200); await p.screenshot({ path: `${OUT}/${LABEL}_${dn}_gk_right.png` });
  }
  // ---- B. attached ball ----
  if (!only || only === 'ball' || only === 'pass') {
    await p.evaluate(() => { const S = window.__tacticalPlayer.surface; S.setItems([{ id: 'ball-1', type: 'football', x: 50, y: 50 }]); }); await p.waitForTimeout(500);
    const nodeOfId = (id) => p.evaluate((id) => { const T = window.__tacticalPlayer, t = T.surface.getExperimentalRenderTargets(); const v = T.surface.getPlayerViews().find((x) => x.id === id); const node = t.playersLayer.children.find((c) => Math.abs(c.position.x - v.worldX) < 0.01 && Math.abs(c.position.y - v.worldY) < 0.01); const g = node.getGlobalPosition(), r = document.querySelector('canvas').getBoundingClientRect(); return { x: r.x + g.x, y: r.y + g.y }; }, id);
    const attachTo = async (id, useMouse = false) => { await goTo(/^Goal View: Top-Down/); await p.evaluate(() => window.__tacticalPlayer.surface.setItems([{ id: 'ball-1', type: 'football', x: 50, y: 50 }])); await p.waitForTimeout(700);
      if (!(await p.getByRole('button', { name: 'Ball', exact: true }).count())) { await p.locator('button[aria-label="Open phases"]').click(); await p.waitForTimeout(300); }
      await p.getByRole('button', { name: 'Ball', exact: true }).click(); await p.waitForTimeout(200); const n = await nodeOfId(id); if (useMouse) await p.mouse.click(n.x, n.y); else await p.touchscreen.tap(n.x, n.y); await p.waitForTimeout(1400); await p.keyboard.press('Escape'); await p.waitForTimeout(300);
      if (await p.getByRole('button', { name: 'Ball', exact: true }).count()) { await p.locator('button[aria-label$="phases"]').first().click().catch(() => {}); await p.waitForTimeout(400); } };
    const ballBefore = () => p.evaluate(() => window.__tacticalPlayer.surface.getBallViews().map((v) => ({ id: v.id, att: v.attachedPlayerId, x: +v.worldX.toFixed(5), y: +v.worldY.toFixed(5) })));
    const isolated = (team) => p.evaluate((team) => { const vs = window.__tacticalPlayer.surface.getPlayerViews().filter((v) => v.visible); let best = null, bd = -1; for (const v of vs.filter((q) => q.team === team && !q.isGoalkeeper)) { const d = Math.min(...vs.filter((q) => q.id !== v.id).map((q) => Math.hypot(q.worldX - v.worldX, q.worldY - v.worldY))); if (d > bd && v.worldX > 25 && v.worldX < 135) { bd = d; best = v.id; } } return best; }, team);
    const fullState = await p.evaluate(() => JSON.stringify(window.__tacticalPlayer.surface.exportBoardState()));
    const loadBoard = (blueOnly) => p.evaluate(([s, blueOnly]) => { const st = JSON.parse(s); if (blueOnly) st.players = st.players.filter((q) => q.team === 'BLUE' || q.id === 'R1'); window.__tacticalPlayer.surface.importBoardState(st); }, [fullState, blueOnly]);
    for (const [team, id, kind] of only === 'pass' ? [] : [['BLUE', 'B1', 'gk'], ['BLUE', 'B3', 'out'], ['RED', 'R1', 'gk'], ['RED', 'R3', 'out']]) {
      await goTo(/^Goal View: Top-Down/); await loadBoard(team === 'BLUE'); await p.waitForTimeout(500);
      await attachTo(id); let b0 = await ballBefore(); if (!b0.some((x) => x.att === id)) { await attachTo(id, true); b0 = await ballBefore(); } if (process.env.DBG) console.log(dn, id, JSON.stringify(b0)); if (!b0.some((x) => x.att === id)) { fails.push(`${dn}/${id}: ball did not attach`); continue; }
      await goTo(/^Goal View: Left End/); await setDist('Near'); await resetCam(); await setSize('normal'); await p.waitForTimeout(900);
      const shot = async (tag) => { const hb = await crop(id, `ball_${team}_${kind}_${tag}`); if (hb && hb.ball) { const dx = hb.ball.x - hb.foot.x, dy = hb.ball.y - hb.foot.y; res.runs.push({ dn, id, tag, ballDx: +dx.toFixed(1), ballDy: +dy.toFixed(1), ballD: +hb.ball.d.toFixed(1), bodyH: +hb.bodyH.toFixed(1) }); } };
      await shot('near');
      if (team === 'RED') {
        for (const size of ['small', 'large']) { await setSize(size); await p.waitForTimeout(500); await shot('near_' + size); } await setSize('normal');
        for (const d of ['Balanced', 'Wide']) { await setDist(d); await p.waitForTimeout(700); await shot(d.toLowerCase()); } await setDist('Near');
        await drag(100); await shot('rotated'); await resetCam();
        await goTo(/^Goal View: Right End/); await p.waitForTimeout(800); await shot('right_end'); await goTo(/^Goal View: Left End/);
        await setElev(true); await shot('elevated'); await setElev(false);
        const b1 = await ballBefore(); if (JSON.stringify(b0.map(({ id: i, x, y }) => ({ i, x, y }))) !== JSON.stringify(b1.map(({ id: i, x, y }) => ({ i, x, y })))) fails.push(`${dn}/${id}: authoritative ball moved ${JSON.stringify(b0)} -> ${JSON.stringify(b1)}`); // (the sliotar swap below re-imports the board, which re-snaps Slate's own carry offset: harness artifact, identical before/after)
        // sliotar: swap the displayed ball type on the same ball
        await goTo(/^Goal View: Top-Down/); await p.evaluate(() => { const S = window.__tacticalPlayer.surface; const st = S.exportBoardState(); for (const it of st.items || []) if (/football/.test(it.type)) it.type = 'sliotar'; S.importBoardState(st); }); await p.waitForTimeout(600);
        await goTo(/^Goal View: Left End/); await p.waitForTimeout(900); await shot('sliotar');
        await goTo(/^Goal View: Top-Down/); await p.evaluate(() => { const S = window.__tacticalPlayer.surface; const st = S.exportBoardState(); for (const it of st.items || []) if (/sliotar/.test(it.type)) it.type = 'football'; S.importBoardState(st); }); await p.waitForTimeout(600);
      }
    }
  // ---- C. attach / pass / release continuity (display step per frame during playback) ----
    {
      await goTo(/^Goal View: Top-Down/); await loadBoard(false); await p.waitForTimeout(500);
      await attachTo('R3'); await p.evaluate(() => window.__tacticalPlayer.surface.addPhase()); await p.waitForTimeout(300);
      await attachTo('R6'); await p.waitForTimeout(1800); await p.evaluate(() => window.__tacticalPlayer.surface.addPhase()); await p.waitForTimeout(300);
      await goTo(/^Goal View: Left End/); await setDist('Near'); await p.waitForTimeout(600);
    const r = await p.evaluate(async () => {
      const T = window.__tacticalPlayer, S = T.surface, l = T.layer; const cvr = document.querySelector('canvas').getBoundingClientRect(); void cvr;
      S.goToPhase(0); const steps = []; let last = null; const t0 = performance.now(); S.play();
      while (performance.now() - t0 < 4500) { await new Promise((q) => requestAnimationFrame(q)); const bv = S.getBallViews()[0]; const sp = bv && l.ballSprites.get(bv.id); if (!sp || !sp.visible) { last = null; continue; } const cur = { x: sp.position.x, y: sp.position.y, att: !!bv.attachedPlayerId }; if (last) steps.push({ d: Math.hypot(cur.x - last.x, cur.y - last.y), att: cur.att, wasAtt: last.att }); last = cur; }
      S.pausePlayback(); S.goToPhase(0); const ds = steps.map((q) => q.d).sort((a, c) => a - c); return { n: steps.length, med: ds[Math.floor(ds.length / 2)] || 0, max: ds[ds.length - 1] || 0, transitions: steps.filter((q) => q.att !== q.wasAtt).map((q) => +q.d.toFixed(2)) };
    });
    res.pass.push({ dn, ...r });
  }
  }
  await ctx.close();
}
res.fails = fails; fs.writeFileSync(`${OUT}/${LABEL}_result.json`, JSON.stringify(res, null, 1)); console.log(JSON.stringify(res)); await b.close();
