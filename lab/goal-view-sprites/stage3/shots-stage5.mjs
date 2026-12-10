// Stage 5 before/after screenshots on the real board. Usage: node shots-stage5.mjs <baseUrl> <label> <outDir>
// Portrait (390x844) and landscape (844x390), full 15 v 15, Normal size. Headless SwiftShader: visual evidence only.
import { createRequire } from 'module'; import fs from 'fs';
const [BASE, LABEL, OUT] = process.argv.slice(2); fs.mkdirSync(OUT, { recursive: true });
const { chromium } = createRequire((process.env.PLAYWRIGHT_DIR || process.cwd()) + '/')('playwright');
const b = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const ORI = { portrait: [390, 844], landscape: [844, 390] }; const log = [];
for (const [on, [w, h]] of Object.entries(ORI)) {
  const ctx = await b.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: 2, serviceWorkers: 'block' }); const p = await ctx.newPage();
  await p.goto(BASE + '/vision-board', { waitUntil: 'load' }); await p.waitForTimeout(6500); const nn = p.getByText('Not now'); if (await nn.count()) await nn.first().click().catch(() => {});
  await p.evaluate(() => { const S = window.__tacticalPlayer.surface; for (let i = 0; i < 15; i++) S.addTacticalPlayer('RED'); const st = S.exportBoardState(); const B = st.players.filter((q) => q.team === 'BLUE'); for (const r of st.players.filter((q) => q.team === 'RED')) { const m = B.find((x) => x.number === r.number); if (m) { r.x = 100 - m.x; r.y = m.y; } } S.importBoardState(st); window.__tacticalPlayer.controller.setPrefs({ appearance: 'tacticalPlayer', size: 'normal', labels: true, arrows: true }); });
  const viewBtn = p.locator('[data-experimental="goal-view-quick-toggle"]'); const label = () => viewBtn.getAttribute('aria-label');
  for (let i = 0; i < 5 && !/^Goal View: Left End/.test(await label()); i++) { await viewBtn.click(); await p.waitForTimeout(260); }
  await p.waitForTimeout(1500);
  const shot = async (tag) => { await p.waitForTimeout(900); await p.screenshot({ path: `${OUT}/${LABEL}_${on}_${tag}.png` }); };
  const distBtn = () => p.locator('[aria-label^="Camera distance"]').first();
  const curDist = async () => ((await distBtn().getAttribute('aria-label')).match(/distance: (\w+)\./) || [])[1];
  const setDist = async (want) => { for (let i = 0; i < 4 && (await curDist()) !== want; i++) { await distBtn().click(); await p.waitForTimeout(500); } };
  const resetCam = async () => { const r = p.locator('[aria-label="Reset Camera"]'); if (await r.count() && await r.first().isEnabled()) await r.first().click().catch(() => {}); await p.waitForTimeout(400); };
  const cv = await p.evaluate(() => { const r = document.querySelector('canvas').getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width, h: r.height }; });
  const drag = async (dx) => { const x0 = cv.x + cv.w / 2, y0 = cv.y + cv.h * 0.78; await p.mouse.move(x0, y0); await p.mouse.down(); await p.mouse.move(x0 + dx / 2, y0, { steps: 4 }); await p.mouse.move(x0 + dx, y0, { steps: 4 }); await p.mouse.up(); await p.waitForTimeout(700); };
  log.push({ orientation: on, startDistance: await curDist() });
  for (const d of ['Near', 'Balanced', 'Wide']) { await resetCam(); await setDist(d); await shot(d.toLowerCase()); }
  await resetCam(); await setDist('Near'); await drag(90); await shot('diagonal-near'); await resetCam(); await setDist('Wide'); await drag(90); await shot('diagonal-wide'); await resetCam();
  // menu: collapsed then expanded (Actions menu -> Tactical Player)
  await p.locator('button[aria-label$="actions"]').first().click(); await p.waitForTimeout(500); await shot('menu-collapsed');
  const lau = p.locator('[data-action="tactical-player-launcher"]'); if (!(await lau.count())) { await p.getByRole('button', { name: /Player Tokens/ }).click().catch(() => {}); await p.waitForTimeout(300); }
  await lau.click(); await p.waitForTimeout(500); await shot('menu-open');
  const box = await p.locator('[data-testid="tactical-player-menu"]').boundingBox(); log.push({ orientation: on, menuBox: box && { w: Math.round(box.width), h: Math.round(box.height) }, hOverflow: await p.evaluate(() => document.documentElement.scrollWidth > window.innerWidth) });
  // Elevated through the menu control, at Near and Balanced
  await p.locator('[data-action="tp-elevated"]').click(); await p.waitForTimeout(1200); await p.keyboard.press('Escape'); await p.waitForTimeout(500);
  for (const d of ['Near', 'Balanced']) { await setDist(d); await shot('elevated-' + d.toLowerCase()); }
  await ctx.close();
}
fs.writeFileSync(`${OUT}/${LABEL}_log.json`, JSON.stringify(log, null, 1)); console.log(JSON.stringify(log)); await b.close();
