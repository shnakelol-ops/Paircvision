// Stage 8: Small / Normal / Large calibration. Median body height (head-top to foot) for every size at Near, Balanced,
// Wide and Elevated, a rotation sweep, and screenshots on identical boards/cameras/viewports.
// Usage: node sizes-tp.mjs <baseUrl> <label> <outDir>. Headless SwiftShader: geometry/visual evidence only.
import { createRequire } from 'module'; import fs from 'fs';
const [BASE, LABEL, OUT] = process.argv.slice(2); fs.mkdirSync(OUT, { recursive: true });
const { chromium } = createRequire((process.env.PLAYWRIGHT_DIR || process.cwd()) + '/')('playwright');
const b = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] }); const rows = [], rot = [];
for (const [dn, [w, h]] of Object.entries({ portrait: [390, 844], landscape: [844, 390] })) {
  const ctx = await b.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: 2, serviceWorkers: 'block' }); const p = await ctx.newPage();
  await p.goto(BASE + '/vision-board', { waitUntil: 'load' }); await p.waitForTimeout(6500); const nn = p.getByText('Not now'); if (await nn.count()) await nn.first().click().catch(() => {});
  await p.evaluate(() => { const S = window.__tacticalPlayer.surface; for (let i = 0; i < 15; i++) S.addTacticalPlayer('RED'); const st = S.exportBoardState(); const B = st.players.filter((q) => q.team === 'BLUE'); for (const r of st.players.filter((q) => q.team === 'RED')) { const m = B.find((x) => x.number === r.number); if (m) { r.x = 100 - m.x; r.y = m.y; } } S.importBoardState(st); window.__tacticalPlayer.controller.setPrefs({ appearance: 'tacticalPlayer', size: 'normal', labels: true, arrows: true }); });
  const viewBtn = p.locator('[data-experimental="goal-view-quick-toggle"]'); for (let i = 0; i < 5 && !/^Goal View: Left End/.test(await viewBtn.getAttribute('aria-label')); i++) { await viewBtn.click(); await p.waitForTimeout(280); } await p.waitForTimeout(1500);
  const distBtn = () => p.locator('[aria-label^="Camera distance"]').first(); const setDist = async (want) => { for (let i = 0; i < 4; i++) { const t = await distBtn().getAttribute('aria-label'); if (new RegExp(`distance: ${want}\\.`).test(t)) return; await distBtn().click(); await p.waitForTimeout(450); } };
  const setSize = (size) => p.evaluate((size) => window.__tacticalPlayer.controller.setPrefs({ size }), size);
  const setElev = async (on) => { await p.locator('button[aria-label$="actions"]').first().click(); await p.waitForTimeout(400); const lau = p.locator('[data-action="tactical-player-launcher"]'); if (!(await lau.count())) { await p.getByRole('button', { name: /Player Tokens/ }).click().catch(() => {}); await p.waitForTimeout(300); } await lau.click(); await p.waitForTimeout(300); const e = p.locator('[data-action="tp-elevated"]'); if (((await e.getAttribute('aria-pressed')) === 'true') !== on) await e.click(); await p.waitForTimeout(900); await p.keyboard.press('Escape'); await p.waitForTimeout(500); };
  const med = () => p.evaluate(() => { const l = window.__tacticalPlayer.layer; const hs = [...l.slots.values()].filter((s) => s.mesh.visible && s.bodyH).map((s) => s.bodyH).sort((a, c) => a - c); return { med: hs[Math.floor(hs.length / 2)], max: hs[hs.length - 1], capped: [...l.slots.values()].filter((s) => s.capped).length }; });
  const cv = await p.evaluate(() => { const r = document.querySelector('canvas').getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width, h: r.height }; });
  const each = async (view) => { for (const size of ['small', 'normal', 'large']) { await setSize(size); await p.waitForTimeout(450); const m = await med(); rows.push({ dn, view, size, med: +m.med.toFixed(2), max: +m.max.toFixed(1), capped: m.capped }); await p.screenshot({ path: `${OUT}/${LABEL}_${dn}_${view}_${size}.png` }); } };
  for (const d of ['Near', 'Balanced', 'Wide']) { await setDist(d); await p.waitForTimeout(800); await each(d.toLowerCase()); }
  await setDist('Near'); await setElev(true); await p.waitForTimeout(600); await each('elevated'); await setElev(false); await p.waitForTimeout(600);
  // rotation sweep: per-size median body height while orbiting (the ratio between sizes must stay constant)
  const x0 = cv.x + cv.w * 0.3, y0 = cv.y + cv.h * 0.78;
  for (const size of ['small', 'normal', 'large']) { await setSize(size); await p.waitForTimeout(400); const meds = []; await p.mouse.move(x0, y0); await p.mouse.down(); for (let i = 0; i < 16; i++) { await p.mouse.move(x0 + i * 9, y0); await p.waitForTimeout(70); meds.push((await med()).med); } await p.mouse.up(); await p.waitForTimeout(300); rot.push({ dn, size, meds: meds.map((m) => +m.toFixed(2)) }); const rb = p.locator('[aria-label="Reset Camera"]'); if (await rb.count()) await rb.first().click().catch(() => {}); await p.waitForTimeout(500); }
  await ctx.close();
}
fs.writeFileSync(`${OUT}/${LABEL}_sizes.json`, JSON.stringify({ rows, rot }, null, 1)); console.log(JSON.stringify({ rows, rot })); await b.close();
