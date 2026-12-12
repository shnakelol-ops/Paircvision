// Stage 7: Large-size before/after (full 15 v 15, identical board/camera/viewport) with measured body heights.
// Usage: node large-shots-tp.mjs <baseUrl> <label> <outDir>. Headless SwiftShader: geometry/visual evidence only.
import { createRequire } from 'module'; import fs from 'fs';
const [BASE, LABEL, OUT] = process.argv.slice(2); fs.mkdirSync(OUT, { recursive: true });
const { chromium } = createRequire((process.env.PLAYWRIGHT_DIR || process.cwd()) + '/')('playwright');
const b = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] }); const rows = [];
for (const [dn, [w, h]] of Object.entries({ portrait: [390, 844], landscape: [844, 390] })) {
  const ctx = await b.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: 2, serviceWorkers: 'block' }); const p = await ctx.newPage();
  await p.goto(BASE + '/vision-board', { waitUntil: 'load' }); await p.waitForTimeout(6500); const nn = p.getByText('Not now'); if (await nn.count()) await nn.first().click().catch(() => {});
  await p.evaluate(() => { const S = window.__tacticalPlayer.surface; for (let i = 0; i < 15; i++) S.addTacticalPlayer('RED'); const st = S.exportBoardState(); const B = st.players.filter((q) => q.team === 'BLUE'); for (const r of st.players.filter((q) => q.team === 'RED')) { const m = B.find((x) => x.number === r.number); if (m) { r.x = 100 - m.x; r.y = m.y; } } S.importBoardState(st); window.__tacticalPlayer.controller.setPrefs({ appearance: 'tacticalPlayer', size: 'large', labels: true, arrows: true }); });
  const viewBtn = p.locator('[data-experimental="goal-view-quick-toggle"]'); for (let i = 0; i < 5 && !/^Goal View: Left End/.test(await viewBtn.getAttribute('aria-label')); i++) { await viewBtn.click(); await p.waitForTimeout(280); } await p.waitForTimeout(1500);
  const distBtn = () => p.locator('[aria-label^="Camera distance"]').first(); const setDist = async (want) => { for (let i = 0; i < 4; i++) { const t = await distBtn().getAttribute('aria-label'); if (new RegExp(`distance: ${want}\\.`).test(t)) return; await distBtn().click(); await p.waitForTimeout(450); } };
  for (const d of ['Near', 'Balanced', 'Wide']) { await setDist(d); await p.waitForTimeout(900);
    for (const size of ['normal', 'large']) { await p.evaluate((size) => window.__tacticalPlayer.controller.setPrefs({ size }), size); await p.waitForTimeout(500);
      const m = await p.evaluate(() => { const l = window.__tacticalPlayer.layer; const hs = [...l.slots.values()].filter((s) => s.mesh.visible && s.bodyH).map((s) => s.bodyH).sort((a, c) => a - c); return { med: hs[Math.floor(hs.length / 2)], max: hs[hs.length - 1] }; });
      rows.push({ dn, d, size, med: +m.med.toFixed(1), max: +m.max.toFixed(1) }); if (size === 'large') await p.screenshot({ path: `${OUT}/${LABEL}_${dn}_large_${d.toLowerCase()}.png` }); } }
  await ctx.close();
}
fs.writeFileSync(`${OUT}/${LABEL}_large.json`, JSON.stringify(rows, null, 1)); console.log(JSON.stringify(rows)); await b.close();
