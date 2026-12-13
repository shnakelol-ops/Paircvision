// headless smoke/regression test of the demo (software GL). node demo/test.mjs <outdir>
import { createRequire } from 'module'; import path from 'path'; import fs from 'fs'; import http from 'http'; import { fileURLToPath } from 'url';
const require = createRequire(import.meta.url); const { chromium } = require('playwright'); const here = path.join(path.dirname(fileURLToPath(import.meta.url)), 'site'); const out = process.argv[2] || '/tmp/demo_out'; fs.mkdirSync(out, { recursive: true });
const mime = { '.html': 'text/html', '.js': 'text/javascript', '.json': 'application/json', '.png': 'image/png', '.webp': 'image/webp' };
const server = http.createServer((req, res) => { let u = decodeURIComponent(req.url.split('?')[0]); if (u === '/') u = '/index.html'; const f = path.join(here, u); if (!fs.existsSync(f)) { res.writeHead(404); res.end(); return; } res.writeHead(200, { 'content-type': mime[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(res); });
await new Promise((r) => server.listen(0, '127.0.0.1', r)); const port = server.address().port;
const b = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--enable-precise-memory-info', '--js-flags=--expose-gc'] });
const run = async (name, vp, q, fn) => { const ctx = await b.newContext({ viewport: vp, deviceScaleFactor: 2, hasTouch: true }); const p = await ctx.newPage(); p.on('pageerror', (e) => console.log(`[${name}] pageerror`, e.message)); p.on('console', (m) => { if (m.type() === 'error') console.log(`[${name}] console.error`, m.text()); });
  await p.goto(`http://127.0.0.1:${port}/?` + q); await p.waitForFunction('window.__demo && window.__demo.ready', null, { timeout: 90000 }).catch(() => console.log(`[${name}] NOT READY`)); await p.waitForTimeout(500); if (fn) await fn(p); await p.screenshot({ path: `${out}/${name}.png` }); const m = await p.evaluate('JSON.stringify(window.__demo.collect().measured)'); console.log(name, m.slice(0, 600)); await ctx.close(); };
await run('land_diag', { width: 960, height: 440 }, 'view=diag');
await run('port_full', { width: 440, height: 900 }, 'view=full&labels=auto');
await run('land_behind', { width: 960, height: 440 }, 'view=behind&labels=on');
await run('land_classic', { width: 960, height: 440 }, 'view=diag&mode=split');
await run('land_kits', { width: 960, height: 440 }, 'view=diag', async (p) => { await p.click('#bKit'); await p.waitForTimeout(300); });
await b.close(); server.close();
