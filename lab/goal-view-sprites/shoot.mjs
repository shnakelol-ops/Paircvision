// node shoot.mjs '<jobs json>' outDir   (jobs: [{name, q:{...}}]); serves this folder over http so canvas reads are not tainted
import { createRequire } from 'module'; import path from 'path'; import fs from 'fs'; import http from 'http'; import { fileURLToPath } from 'url';
const require = createRequire(import.meta.url); const { chromium } = require('playwright');
const here = path.dirname(fileURLToPath(import.meta.url));
const jobs = JSON.parse(process.argv[2]); const outDir = process.argv[3]; fs.mkdirSync(outDir, { recursive: true });
const mime = { '.html': 'text/html', '.js': 'text/javascript', '.json': 'application/json', '.png': 'image/png', '.webp': 'image/webp' };
const server = http.createServer((req, res) => { const f = path.join(here, decodeURIComponent(req.url.split('?')[0])); if (!f.startsWith(here) || !fs.existsSync(f)) { res.writeHead(404); res.end(); return; } res.writeHead(200, { 'content-type': mime[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(res); });
await new Promise((r) => server.listen(0, '127.0.0.1', r)); const port = server.address().port;
const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const all = {};
for (const j of jobs) {
  const page = await browser.newPage({ viewport: { width: 1800, height: 1200 } });
  page.on('console', (m) => { if (m.type() === 'error') console.log('[err]', m.text()); }); page.on('pageerror', (e) => console.log('[pageerror]', e.message));
  await page.goto(`http://127.0.0.1:${port}/mock/${process.env.MOCK||"mock"}.html?` + new URLSearchParams(j.q).toString());
  await page.waitForFunction('window.__ready === true', null, { timeout: 120000 });
  const t = Date.now(); const url = await page.evaluate('window.__export()'); const ms = Date.now() - t;
  fs.writeFileSync(path.join(outDir, j.name + '.png'), Buffer.from(url.split(',')[1], 'base64'));
  const m = await page.evaluate('window.__metrics'); m.exportDataUrlMs = ms; m.exportPngBytes = fs.statSync(path.join(outDir, j.name + '.png')).size; all[j.name] = m;
  console.log('ok', j.name, m.stats ? JSON.stringify(m.stats.projectedHeightPx) : '', m.composite && m.composite.count);
  await page.close();
}
const mf = path.join(outDir, 'metrics.json'); const prev = fs.existsSync(mf) ? JSON.parse(fs.readFileSync(mf)) : {}; fs.writeFileSync(mf, JSON.stringify({ ...prev, ...all }, null, 1));
await browser.close(); server.close();
