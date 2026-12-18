// behavioural test: stress, export, context loss/restore, release. node demo/test2.mjs
import { createRequire } from 'module'; import path from 'path'; import fs from 'fs'; import http from 'http'; import { fileURLToPath } from 'url';
const require = createRequire(import.meta.url); const { chromium } = require('playwright'); const here = path.join(path.dirname(fileURLToPath(import.meta.url)), 'site'); const out = process.argv[2] || '/tmp/demo_out'; fs.mkdirSync(out, { recursive: true });
const mime = { '.html': 'text/html', '.js': 'text/javascript', '.json': 'application/json', '.png': 'image/png', '.webp': 'image/webp' };
const server = http.createServer((req, res) => { let u = decodeURIComponent(req.url.split('?')[0]); if (u === '/') u = '/index.html'; const f = path.join(here, u); if (!fs.existsSync(f)) { res.writeHead(404); res.end(); return; } res.writeHead(200, { 'content-type': mime[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(res); });
await new Promise((r) => server.listen(0, '127.0.0.1', r)); const port = server.address().port;
const b = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--enable-precise-memory-info', '--js-flags=--expose-gc'] });
const ctx = await b.newContext({ viewport: { width: 800, height: 420 }, deviceScaleFactor: 1.5, hasTouch: true }); const p = await ctx.newPage(); p.on('pageerror', (e) => console.log('pageerror', e.message)); p.on('console', (m) => { if (m.type() === 'error') console.log('console.error', m.text()); });
await p.goto(`http://127.0.0.1:${port}/?view=diag`); await p.waitForFunction('window.__demo && window.__demo.ready', null, { timeout: 90000 });
const res = {};
res.before = await p.evaluate(() => { const c = __demo.collect(); return { live: c.measured.liveTextures, created: c.measured.texturesCreated, estMB: c.estimated.textureMemoryMB }; });
res.export1 = await p.evaluate(() => __demo.doExport({ silent: true }));
res.exports = []; for (let i = 0; i < 6; i++) res.exports.push((await p.evaluate(() => __demo.doExport({ silent: true }))).bytes);
// sweep all views/sizes then release
for (const v of ['full', 'half', 'behind', 'diag']) { await p.evaluate((v) => __demo.applyPreset(v), v); await p.waitForTimeout(1500); }
res.afterViews = await p.evaluate(() => { const c = __demo.collect(); return { live: c.measured.liveTextures, created: c.measured.texturesCreated, disposed: c.measured.texturesDisposed, estMB: c.estimated.textureMemoryMB }; });
await p.evaluate(() => { __demo.S.autoRelease = true; __demo.S.releaseMs = 1500; }); await p.waitForTimeout(5000);
res.afterAutoRelease = await p.evaluate(() => { const c = __demo.collect(); return { live: c.measured.liveTextures, created: c.measured.texturesCreated, disposed: c.measured.texturesDisposed, estMB: c.estimated.textureMemoryMB }; });
// context loss
await p.evaluate(() => __demo.simulateContextLoss()); await p.waitForTimeout(1500);
res.ctx = await p.evaluate(() => { const c = __demo.collect().measured; return { lost: c.contextLost, restored: c.contextRestored, players: c.playersDrawn, errors: c.jsErrors }; });
await p.screenshot({ path: out + '/after_ctx_restore.png' });
res.stress = await p.evaluate(() => __demo.runStress(15)); res.afterStress = await p.evaluate(() => { const c = __demo.collect(); return { live: c.measured.liveTextures, created: c.measured.texturesCreated, disposed: c.measured.texturesDisposed, estMB: c.estimated.textureMemoryMB, shaders: c.measured.shaders }; });
await p.screenshot({ path: out + '/after_stress.png' });
console.log(JSON.stringify(res, null, 1)); fs.writeFileSync(out + '/test2.json', JSON.stringify(res, null, 1)); await b.close(); server.close();
