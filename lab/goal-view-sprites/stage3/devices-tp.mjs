// Phone/tablet screenshots of the production UI (vite preview of a VITE_GOAL_VIEW_PLAYERS=true build). Headless
// SwiftShader: layout/visual evidence only, NOT real-device GPU acceptance. Usage: node devices-tp.mjs [baseUrl] --shots=dir
import { createRequire } from 'module'; import fs from 'fs';
const args = process.argv.slice(2).filter((a) => !a.startsWith('--')); const opt = Object.fromEntries(process.argv.slice(2).filter((a) => a.startsWith('--')).map((a) => a.slice(2).split('=')));
const BASE = args[0] || 'http://127.0.0.1:4173', DIR = opt.shots || 'device-shots'; fs.mkdirSync(DIR, { recursive: true });
const { chromium } = createRequire((process.env.PLAYWRIGHT_DIR || process.cwd()) + '/')('playwright');
const b = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const DEVICES = [['phone-portrait', 390, 844], ['phone-landscape', 844, 390], ['tablet-portrait', 820, 1180], ['tablet-landscape', 1180, 820]]; const out = {};
for (const [name, w, h] of DEVICES) {
  const ctx = await b.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: 2, hasTouch: true, isMobile: true, serviceWorkers: 'block' }); const p = await ctx.newPage(); const errs = []; p.on('pageerror', (e) => errs.push(String(e.message)));
  await p.goto(BASE + '/vision-board', { waitUntil: 'load' }); await p.waitForTimeout(6000);
  const nn = p.getByText('Not now'); if (await nn.count()) await nn.first().tap().catch(() => {});
  const viewBtn = p.locator('[data-experimental="goal-view-quick-toggle"]'); const label = () => viewBtn.getAttribute('aria-label'); const r = { name, w, h };
  for (let i = 0; i < 4 && !/^Goal View: Left End/.test(await label()); i++) { await viewBtn.tap(); await p.waitForTimeout(300); }
  await p.waitForTimeout(800); await p.screenshot({ path: `${DIR}/${name}_1_classic_goalview.png` });
  const q = p.locator('[data-action="tactical-player-quick"]'); r.quickSwitchBox = await q.boundingBox(); await q.tap(); await p.waitForTimeout(5000); await p.screenshot({ path: `${DIR}/${name}_2_tactical_player.png` });
  await p.locator('button[aria-label="Open actions"]').tap(); await p.waitForTimeout(500); const pt = p.getByRole('button', { name: /Player Tokens/ }); if (await pt.count()) await pt.tap(); await p.waitForTimeout(300);
  const lau = p.locator('[data-action="tactical-player-launcher"]'); r.launcher = !!(await lau.count()); if (r.launcher) { await lau.tap(); await p.waitForTimeout(400); }
  r.targets = await p.evaluate(() => [...document.querySelectorAll('[data-testid="tactical-player-menu"] button')].map((b) => { const bb = b.getBoundingClientRect(); return { t: b.textContent.trim().slice(0, 18), w: Math.round(bb.width), h: Math.round(bb.height) }; }));
  r.minTargetH = Math.min(...r.targets.map((t) => t.h)); await p.screenshot({ path: `${DIR}/${name}_3_menu.png` });
  r.errors = errs.filter((e) => !/ServiceWorker/.test(e)); out[name] = r; await ctx.close();
}
fs.writeFileSync(`${DIR}/devices.json`, JSON.stringify(out, null, 1)); console.log(JSON.stringify(Object.fromEntries(Object.entries(out).map(([k, v]) => [k, { quick: v.quickSwitchBox && [Math.round(v.quickSwitchBox.width), Math.round(v.quickSwitchBox.height)], launcher: v.launcher, minTargetH: v.minTargetH, errors: v.errors.length }])), null, 1)); await b.close();
