// Stage 4: phone legibility / framing investigation (read-only; no scaling changes). Measures player height and on-screen
// coverage for the EXISTING camera options with a 15 v 15 setup. Usage: node framing-tp.mjs [baseUrl] --out=dir
// Headless SwiftShader: geometry/legibility evidence only, not real-device acceptance.
import { createRequire } from 'module'; import fs from 'fs';
const args = process.argv.slice(2).filter((a) => !a.startsWith('--')); const opt = Object.fromEntries(process.argv.slice(2).filter((a) => a.startsWith('--')).map((a) => a.slice(2).split('=')));
const BASE = args[0] || 'http://127.0.0.1:5199', OUT = opt.out || 'framing-out'; fs.mkdirSync(OUT, { recursive: true });
const { chromium } = createRequire((process.env.PLAYWRIGHT_DIR || process.cwd()) + '/')('playwright');
const b = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const DEV = { 'phone-portrait': [390, 844, 3], 'phone-landscape': [844, 390, 3], 'tablet-landscape': [1180, 820, 2] };
const res = {};
for (const [dn, [w, h, dsf]] of Object.entries(DEV)) {
  const ctx = await b.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: dsf, hasTouch: true, isMobile: true, serviceWorkers: 'block' }); const p = await ctx.newPage();
  await p.goto(BASE + '/vision-board', { waitUntil: 'load' }); await p.waitForTimeout(6500); const nn = p.getByText('Not now'); if (await nn.count()) await nn.first().tap().catch(() => {});
  // realistic 15 v 15: RED mirrors BLUE's default shape
  await p.evaluate(() => { const S = window.__tacticalPlayer.surface; for (let i = 0; i < 15; i++) S.addTacticalPlayer('RED'); const st = S.exportBoardState(); const blue = st.players.filter((q) => q.team === 'BLUE'); for (const q of st.players) if (q.team === 'RED') { const m = blue.find((x) => x.number === q.number); if (m) { q.x = 100 - m.x; q.y = m.y; } } S.importBoardState(st); window.__tacticalPlayer.controller.setPrefs({ appearance: 'tacticalPlayer', size: 'normal', labels: true, arrows: true }); }); await p.waitForTimeout(1500);
  const viewBtn = p.locator('[data-experimental="goal-view-quick-toggle"]'); const label = () => viewBtn.getAttribute('aria-label');
  for (let i = 0; i < 5 && !/^Goal View: Left End/.test(await label()); i++) { await viewBtn.tap(); await p.waitForTimeout(300); }
  const cam = (sel) => p.locator(`[data-experimental="goal-view-camera-controls"] button${sel}`);
  const measure = async () => p.evaluate(() => { const l = window.__tacticalPlayer.layer, r = document.querySelector('canvas').getBoundingClientRect(); const hs = [], inview = []; for (const [id, s] of l.slots) { if (!s.mesh.visible) continue; const bd = s.mesh.getBounds(); hs.push(bd.height); inview.push(bd.x + bd.width / 2 > 0 && bd.x + bd.width / 2 < r.width && bd.y + bd.height > 0 && bd.y + bd.height < r.height); } hs.sort((a, c) => a - c); return { n: hs.length, inView: inview.filter(Boolean).length, medianH: Math.round(hs[Math.floor(hs.length / 2)] || 0), minH: Math.round(hs[0] || 0), maxH: Math.round(hs[hs.length - 1] || 0), canvasW: Math.round(r.width), canvasH: Math.round(r.height) }; });
  const setDistance = async (want) => { for (let i = 0; i < 4; i++) { const t = await p.locator('[aria-label^="Camera distance"]').first().getAttribute('aria-label'); if (new RegExp(`distance: ${want}\\.`).test(t)) return; await p.locator('[aria-label^="Camera distance"]').first().tap(); await p.waitForTimeout(500); } };
  const shot = async (tag) => { await p.waitForTimeout(900); await p.screenshot({ path: `${OUT}/${dn}_${tag}.png` }); return measure(); };
  const resetCam = async () => { const r = p.locator('[aria-label="Reset Camera"]'); if (await r.count()) { await r.first().tap().catch(() => {}); await p.waitForTimeout(500); } };
  res[dn] = {};
  for (const d of ['Wide', 'Balanced', 'Near']) { await resetCam(); await setDistance(d); res[dn]['distance-' + d] = await shot('dist-' + d.toLowerCase()); }
  await resetCam(); await setDistance('Balanced');
  const fit = p.locator('[aria-label^="Fit pitch"]').first(); await fit.tap(); res[dn]['fit-pitch'] = await shot('fit'); await fit.tap(); await p.waitForTimeout(500);
  // Elevated (Tokens menu) then the same distance presets
  await p.locator('button[aria-label$="actions"]').first().tap(); await p.waitForTimeout(500); const pt = p.getByRole('button', { name: /Player Tokens/ }); if (await pt.count()) await pt.tap(); await p.waitForTimeout(300); await p.locator('[data-action="tactical-player-launcher"]').tap(); await p.waitForTimeout(400); await p.locator('[data-action="tp-elevated"]').tap(); await p.waitForTimeout(1200); await p.keyboard.press('Escape'); await p.waitForTimeout(500);
  for (const d of ['Balanced', 'Near']) { await setDistance(d); res[dn]['elevated-' + d] = await shot('elev-' + d.toLowerCase()); }
  await ctx.close();
}
fs.writeFileSync(`${OUT}/framing.json`, JSON.stringify(res, null, 1));
const summary = {}; for (const [d, r] of Object.entries(res)) { summary[d] = {}; for (const [k, v] of Object.entries(r)) summary[d][k] = `${v.inView}/${v.n} in view, median ${v.medianH}px (min ${v.minH}, max ${v.maxH})`; }
console.log(JSON.stringify(summary, null, 1)); await b.close();
