import { createRequire } from 'module'; import path from 'path'; import fs from 'fs'; import http from 'http'; import { fileURLToPath } from 'url';
export const require = createRequire(import.meta.url); export const { chromium } = require('playwright'); const here = path.join(path.dirname(fileURLToPath(import.meta.url)), 'site');
const mime = { '.html': 'text/html', '.js': 'text/javascript', '.json': 'application/json', '.png': 'image/png', '.webp': 'image/webp' };
export async function boot(viewport = { width: 1000, height: 560 }, q = '') {
  const server = http.createServer((req, res) => { let u = decodeURIComponent(req.url.split('?')[0]); if (u === '/') u = '/index.html'; const f = path.join(here, u); if (!fs.existsSync(f)) { res.writeHead(404); res.end(); return; } res.writeHead(200, { 'content-type': mime[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(res); });
  await new Promise((r) => server.listen(0, '127.0.0.1', r)); const port = server.address().port;
  const b = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  const p = await (await b.newContext({ viewport, deviceScaleFactor: 1.5, hasTouch: false })).newPage(); const errs = []; p.on('pageerror', (e) => errs.push('pageerror ' + e.message)); p.on('console', (m) => { if (m.type() === 'error') errs.push('console ' + m.text()); });
  await p.goto(`http://127.0.0.1:${port}/${q}`); await p.waitForFunction('window.__demo && window.__demo.ready', null, { timeout: 90000 });
  return { p, b, server, errs, close: async () => { await b.close(); server.close(); } };
}
