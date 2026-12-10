// Stage 4: attached-ball presentation before/after. Needs a dev server whose Tactical Player layer carries the
// proposal patch (lab/goal-view-sprites/stage4/attached-ball-foot.patch): window.__tpAttached = 'foot' | 'carry'.
// Usage: node ball-compare.mjs [baseUrl] --out=dir. Headless SwiftShader: visual/correctness evidence only.
import { createRequire } from 'module'; import fs from 'fs';
const args = process.argv.slice(2).filter((a) => !a.startsWith('--')); const opt = Object.fromEntries(process.argv.slice(2).filter((a) => a.startsWith('--')).map((a) => a.slice(2).split('=')));
const BASE = args[0] || 'http://127.0.0.1:5199', OUT = opt.out || 'ball-out'; fs.mkdirSync(OUT, { recursive: true });
const { chromium } = createRequire((process.env.PLAYWRIGHT_DIR || process.cwd()) + '/')('playwright');
const b = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const fails = [], res = { runs: [] }; const A = (ok, m) => { if (!ok) fails.push(m); return ok; };
const VIEWPORTS = { desktop: { width: 1280, height: 800, dsf: 2 }, 'phone-portrait': { width: 390, height: 844, dsf: 3 }, 'tablet-landscape': { width: 1024, height: 768, dsf: 2 } };
for (const [vn, vp] of Object.entries(VIEWPORTS)) {
  if (process.env.ONLY && process.env.ONLY !== vn) continue;
  const ctx = await b.newContext({ viewport: { width: vp.width, height: vp.height }, deviceScaleFactor: vp.dsf, hasTouch: vn !== 'desktop', isMobile: vn !== 'desktop', serviceWorkers: 'block' }); const p = await ctx.newPage();
  await p.goto(BASE + '/vision-board', { waitUntil: 'load' }); await p.waitForTimeout(6500); const nn = p.getByText('Not now'); if (await nn.count()) await nn.first().click().catch(() => {});
  const viewBtn = () => p.locator('[data-experimental="goal-view-quick-toggle"]'); const label = () => viewBtn().getAttribute('aria-label');
  const goTo = async (re) => { for (let i = 0; i < 5 && !re.test(await label()); i++) { await viewBtn().click(); await p.waitForTimeout(260); } };
  await p.evaluate(() => { const S = window.__tacticalPlayer.surface; for (let i = 0; i < 15; i++) S.addTacticalPlayer('RED'); const st = S.exportBoardState(); let k = 0; for (const q of st.players) if (q.team === 'RED') { q.x = 55 + (k % 5) * 8; q.y = 14 + Math.floor(k / 5) * 36 + (k % 2) * 6; k++; } S.importBoardState(st); }); await p.waitForTimeout(1200);
  await p.evaluate(() => window.__tacticalPlayer.controller.setPrefs({ appearance: 'tacticalPlayer', size: 'normal', labels: true, arrows: true })); await goTo(/^Goal View: Top-Down/);
  await p.evaluate(() => window.__tacticalPlayer.surface.setItems([{ id: 'ball-1', type: 'football', x: 30, y: 30 }])); await p.waitForTimeout(600);
  const nodeOf = (team) => p.evaluate((team) => { const T = window.__tacticalPlayer, t = T.surface.getExperimentalRenderTargets(); const vs = T.surface.getPlayerViews().filter((x) => x.team === team && !x.isGoalkeeper && x.visible); const v = vs[Math.min(vs.length - 1, team === 'BLUE' ? 2 : 3)]; const node = t.playersLayer.children.find((c) => Math.abs(c.position.x - v.worldX) < 0.01 && Math.abs(c.position.y - v.worldY) < 0.01); const g = node.getGlobalPosition(), r = document.querySelector('canvas').getBoundingClientRect(); return { id: v.id, x: r.x + g.x, y: r.y + g.y }; }, team);
  const attachTo = async (team) => { await goTo(/^Goal View: Top-Down/); await p.waitForTimeout(400);
    if (!(await p.getByRole('button', { name: 'Ball', exact: true }).count())) { await p.locator('button[aria-label="Open phases"]').click(); await p.waitForTimeout(300); }
    await p.getByRole('button', { name: 'Ball', exact: true }).click(); await p.waitForTimeout(200); const h = await nodeOf(team);
    if (vn === 'desktop') await p.mouse.click(h.x, h.y); else await p.touchscreen.tap(h.x, h.y); await p.waitForTimeout(800); await p.keyboard.press('Escape'); await p.waitForTimeout(300);
    if (await p.getByRole('button', { name: 'Ball', exact: true }).count()) { await p.locator('button[aria-label$="phases"]').first().click().catch(() => {}); await p.waitForTimeout(400); }
    return h; };
  const setElevated = async () => { const pt = () => p.getByRole('button', { name: /Player Tokens/ }), lau = () => p.locator('[data-action="tactical-player-launcher"]'), el = () => p.locator('[data-action="tp-elevated"]');
    if (!(await pt().count()) && !(await lau().count()) && !(await el().count())) { await p.locator('button[aria-label$="actions"]').first().click(); await p.waitForTimeout(500); }
    if (!(await el().count())) { if (!(await lau().count())) { await pt().click(); await p.waitForTimeout(300); } await lau().click(); await p.waitForTimeout(400); }
    await el().click(); await p.waitForTimeout(1200); await p.keyboard.press('Escape'); await p.waitForTimeout(600); };
  for (const cam of ['default', 'elevated']) {
    if (cam === 'elevated') await setElevated();
    for (const team of ['BLUE', 'RED']) {
      await p.evaluate(() => { globalThis.__tpAttached = 'carry'; }); await attachTo(team); await goTo(/^Goal View: Left End/); await p.waitForTimeout(900);
      const balls0 = await p.evaluate(() => window.__tacticalPlayer.surface.getBallViews().map((v) => ({ id: v.id, att: v.attachedPlayerId, x: +v.worldX.toFixed(4), y: +v.worldY.toFixed(4) })));
      if (!A(balls0.some((x) => x.att), `${vn}/${cam}/${team}: ball did not attach (${JSON.stringify(balls0)})`)) continue;
      for (const mode of ['carry', 'foot']) {
        await p.evaluate((m) => { globalThis.__tpAttached = m; }, mode); await p.waitForTimeout(900);
        const q = await p.evaluate(() => { const l = window.__tacticalPlayer.layer, S = window.__tacticalPlayer.surface, r = document.querySelector('canvas').getBoundingClientRect(); const bv = S.getBallViews().find((x) => x.attachedPlayerId); const sp = l.ballSprites.get(bv.id), pm = l.slots.get(bv.attachedPlayerId).mesh; const sb = sp.getBounds(), pb = pm.getBounds(); return { ball: { x: r.x + sb.x + sb.width / 2, y: r.y + sb.y + sb.height / 2, d: sb.width }, player: { x: r.x + pb.x + pb.width / 2, footY: r.y + pb.y + pb.height, h: pb.height } }; });
        const dist = Math.round(Math.hypot(q.ball.x - q.player.x, q.ball.y - q.player.footY)); res.runs.push({ vn, cam, team, mode, dist, ratioToHeight: +(dist / q.player.h).toFixed(2), ballPx: Math.round(q.ball.d), playerH: Math.round(q.player.h) });
        const pad = Math.max(70, q.player.h * 1.8); await p.screenshot({ path: `${OUT}/${vn}_${cam}_${team}_${mode}.png`, clip: { x: Math.max(0, q.player.x - pad), y: Math.max(0, q.player.footY - pad * 1.3), width: Math.min(vp.width - Math.max(0, q.player.x - pad), pad * 2), height: pad * 1.6 } });
        if (mode === 'foot') { const balls1 = await p.evaluate(() => window.__tacticalPlayer.surface.getBallViews().map((v) => ({ id: v.id, att: v.attachedPlayerId, x: +v.worldX.toFixed(4), y: +v.worldY.toFixed(4) }))); A(JSON.stringify(balls0) === JSON.stringify(balls1), `${vn}: authoritative ball data changed by the placement`); }
      }
      await p.evaluate(() => { globalThis.__tpAttached = 'foot'; }); await p.waitForTimeout(500); await p.screenshot({ path: `${OUT}/${vn}_${cam}_${team}_foot_full.png` }); await p.evaluate(() => { globalThis.__tpAttached = 'carry'; }); await p.waitForTimeout(500); await p.screenshot({ path: `${OUT}/${vn}_${cam}_${team}_carry_full.png` });
    }
  }
  await ctx.close();
}
res.pass = fails.length === 0; res.fails = fails; fs.writeFileSync(`${OUT}/result.json`, JSON.stringify(res, null, 1)); console.log(JSON.stringify({ pass: res.pass, fails, summary: res.runs.map((r) => `${r.vn}/${r.cam}/${r.team}/${r.mode}: ${r.dist}px = ${r.ratioToHeight}x height (ball ${r.ballPx}px, player ${r.playerH}px)`) })); await b.close(); process.exit(res.pass ? 0 : 1);
