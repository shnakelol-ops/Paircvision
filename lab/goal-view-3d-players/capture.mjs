// Usage: node capture.mjs <outDir> <concept> <view> [w h scale who dpr extra=...]
import { createRequire } from 'module';
import path from 'path'; import fs from 'fs'; import { fileURLToPath, pathToFileURL } from 'url';
const require = createRequire(import.meta.url);
let chromium; try { ({ chromium } = require('playwright')); } catch { ({ chromium } = require('/home/user/Paircvision/lab/goal-view-3d-players/../../node_modules/playwright')); }
const here = path.dirname(fileURLToPath(import.meta.url));
const jobs = JSON.parse(process.argv[2]);
const outDir = process.argv[3];
fs.mkdirSync(outDir, { recursive: true });
const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--enable-webgl'] });
const metrics = {};
for (const j of jobs) {
  const qs = new URLSearchParams(j.q).toString();
  const page = await browser.newPage({ viewport: { width: +j.q.w || 1600, height: +j.q.h || 1000 }, deviceScaleFactor: 1 });
  page.on('console', (m) => { if (m.type() === 'error') console.log('[console.error]', m.text()); });
  page.on('pageerror', (e) => console.log('[pageerror]', e.message));
  await page.goto(pathToFileURL(path.join(here, 'index.html')).href + '?' + qs);
  await page.waitForFunction('window.__ready === true', null, { timeout: 280000 });
  const file = path.join(outDir, j.name + '.png');
  await page.locator('canvas').screenshot({ path: file });
  metrics[j.name] = await page.evaluate('window.__metrics');
  console.log('ok', j.name, JSON.stringify(metrics[j.name].playersBuilt), metrics[j.name].trisPerPlayerAvg);
  await page.close();
}
fs.writeFileSync(path.join(outDir, 'metrics-' + (jobs[0].name.split('_')[0]) + '.json'), JSON.stringify(metrics, null, 1));
await browser.close();
