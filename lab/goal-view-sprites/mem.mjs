// Memory / release / export-reliability probe. node mem.mjs > out/a02/mem.json
import { createRequire } from 'module'; import path from 'path'; import fs from 'fs'; import http from 'http'; import crypto from 'crypto'; import { fileURLToPath } from 'url';
const require = createRequire(import.meta.url); const { chromium } = require('playwright'); const here = path.dirname(fileURLToPath(import.meta.url));
const mime = { '.html': 'text/html', '.js': 'text/javascript', '.json': 'application/json', '.png': 'image/png' };
const server = http.createServer((req, res) => { const f = path.join(here, decodeURIComponent(req.url.split('?')[0])); if (!fs.existsSync(f)) { res.writeHead(404); res.end(); return; } res.writeHead(200, { 'content-type': mime[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(res); });
await new Promise((r) => server.listen(0, '127.0.0.1', r)); const port = server.address().port;
const b = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--js-flags=--expose-gc', '--enable-precise-memory-info'] });
const mb = (x) => +(x / 1048576).toFixed(1), out = {};
for (const frame of [256, 192, 128]) for (const tint of ['cpu', 'gpu']) {
  const p = await b.newPage({ viewport: { width: 1200, height: 1000 } }); p.on('pageerror', (e) => console.log('[pageerror]', e.message));
  const heap = () => p.evaluate(() => { gc(); gc(); return performance.memory.usedJSHeapSize; });
  const h0 = await p.evaluate(() => { gc(); return performance.memory.usedJSHeapSize; });
  await p.goto(`http://127.0.0.1:${port}/mock/mock2.html?cam=behind&tint=${tint}&assets=../assets/r${frame}_&disc=0`); await p.waitForFunction('window.__ready === true', null, { timeout: 120000 });
  const h1 = await heap(); const m = await p.evaluate('window.__metrics');
  const row = { frame, tint, heapBeforeMB: mb(h0), heapAfterSceneMB: mb(h1), jsHeapDeltaMB: mb(h1 - h0), sheetsLoaded: m.sheetsLoaded.length, textures: m.pixiTextures, compositeMsEach: m.composite.msEach, loadAssetsMs: m.loadAssetsMs };
  // export reliability: 8 exports, hashes, at DPR as built
  const hashes = []; for (let i = 0; i < 8; i++) { const u = await p.evaluate('window.__export()'); hashes.push(crypto.createHash('sha1').update(u).digest('hex').slice(0, 10)); }
  row.exportDeterministic = new Set(hashes).size === 1; row.exportHash = hashes[0];
  // context loss + restore, then export again
  const lost = await p.evaluate(async () => { const c = document.querySelector('canvas'), gl = c.getContext('webgl2') || c.getContext('webgl'); const ext = gl.getExtension('WEBGL_lose_context'); if (!ext) return 'no-ext'; ext.loseContext(); await new Promise((r) => setTimeout(r, 400)); ext.restoreContext(); await new Promise((r) => setTimeout(r, 1500)); try { const u = window.__export(); return u.length; } catch (e) { return 'ERR ' + e.message; } });
  row.exportAfterContextRestore = typeof lost === 'number' ? 'ok (' + lost + ' chars)' : lost;
  // release
  await p.evaluate('window.__release()'); const h2 = await heap(); row.heapAfterReleaseMB = mb(h2); row.releasedMB = mb(h1 - h2);
  out[`${tint}_${frame}`] = row; console.error(JSON.stringify(row)); await p.close();
}
console.log(JSON.stringify(out, null, 1)); await b.close(); server.close();
