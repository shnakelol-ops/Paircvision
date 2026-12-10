// Offline validation of Tactical Player on a REAL production build served by `vite preview`
// (build with VITE_GOAL_VIEW_PLAYERS=true). Online first visit installs the service worker and precache; then the
// network is cut, the page is reloaded and Tactical Player must still render from the precache.
// Usage: node offline-tp.mjs [baseUrl=http://127.0.0.1:4173] [--out=result.json] [--shots=dir]
import { createRequire } from 'module'; import fs from 'fs';
const args = process.argv.slice(2).filter((a) => !a.startsWith('--')); const opt = Object.fromEntries(process.argv.slice(2).filter((a) => a.startsWith('--')).map((a) => a.slice(2).split('=')));
const BASE = args[0] || 'http://127.0.0.1:4173'; if (opt.shots) fs.mkdirSync(opt.shots, { recursive: true });
const { chromium } = createRequire((process.env.PLAYWRIGHT_DIR || process.cwd()) + '/')('playwright');
const b = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const ctx = await b.newContext({ viewport: { width: 1280, height: 800 }, serviceWorkers: 'allow' }); const p = await ctx.newPage();
const fails = [], res = {}; const A = (ok, m) => { if (!ok) fails.push(m); return ok; }; const errs = []; p.on('pageerror', (e) => errs.push(String(e.message)));
const reqs = []; p.on('response', (r) => { const u = r.url(); if (/tactical-player\//.test(u)) reqs.push({ f: u.split('/').pop(), status: r.status(), sw: r.fromServiceWorker() }); });
await p.goto(BASE + '/vision-board', { waitUntil: 'load' }); await p.waitForTimeout(6000);
// wait for the service worker to take control and finish precaching
await p.evaluate(async () => { const reg = await navigator.serviceWorker.ready; if (!navigator.serviceWorker.controller) await new Promise((r) => { navigator.serviceWorker.addEventListener('controllerchange', r, { once: true }); setTimeout(r, 8000); }); return !!reg; });
await p.waitForTimeout(4000);
const cached = await p.evaluate(async () => { const names = await caches.keys(); const out = []; for (const n of names) { const c = await caches.open(n); out.push(...(await c.keys()).map((r) => r.url)); } return out.filter((u) => /tactical-player\//.test(u)).map((u) => u.split('/').pop()); });
res.precached = { count: cached.length, files: cached.sort() }; A(cached.length === 25, `precache holds ${cached.length}/25 tactical-player files (24 atlases + manifest)`);
// ---- cut the network and reload
await ctx.setOffline(true); reqs.length = 0; await p.reload({ waitUntil: 'load' }).catch((e) => fails.push('offline reload failed: ' + e.message)); await p.waitForTimeout(6000);
A(await p.evaluate(() => !!navigator.serviceWorker.controller), 'service worker not controlling the page after the offline reload');
const nn = p.getByText('Not now'); if (await nn.count()) await nn.first().click().catch(() => {});
const viewBtn = () => p.locator('[data-experimental="goal-view-quick-toggle"]'), label = () => viewBtn().getAttribute('aria-label');
A(await viewBtn().count() > 0, 'board did not load offline');
for (let i = 0; i < 4 && !/^Goal View: Left End/.test(await label()); i++) { await viewBtn().click(); await p.waitForTimeout(250); }
const shot = async (tag) => { const buf = await p.screenshot(); if (opt.shots) fs.writeFileSync(`${opt.shots}/${tag}.png`, buf); const url = 'data:image/png;base64,' + buf.toString('base64'); return p.evaluate(async (url) => { const im = new Image(); im.src = url; await im.decode(); const c = document.createElement('canvas'); c.width = 160; c.height = 100; const g = c.getContext('2d'); g.drawImage(im, 0, 0, 160, 100); const d = g.getImageData(0, 0, 160, 100).data; const s = new Set(); let r = 0; for (let i = 0; i < d.length; i += 4) { s.add((d[i] >> 4) << 8 | (d[i + 1] >> 4) << 4 | d[i + 2] >> 4); r += d[i] + d[i + 1] + d[i + 2]; } return { colours: s.size, mean: Math.round(r / (d.length / 4)) }; }, url); };
const classic = await shot('offline_classic'); A(classic.colours > 12, 'blank Classic offline');
// production UI path: quick switch (no dev hooks in a build)
const q = p.locator('[data-action="tactical-player-quick"]'); A(await q.count() === 1, 'Tactical Player quick switch missing in the build'); await q.click(); await p.waitForTimeout(5000);
const tp = await shot('offline_tp'); A(tp.colours > 12, 'blank Tactical Player offline'); A(tp.mean !== classic.mean || tp.colours !== classic.colours, 'Tactical Player offline looks identical to Classic');
const aria = await q.getAttribute('aria-label'); A(/Tactical Player: on/.test(aria), `switch state after offline enable: ${aria}`);
const atlas = reqs.filter((r) => /\.(webp|png)$/.test(r.f)); res.offlineRequests = { atlases: atlas.length, fromServiceWorker: atlas.filter((r) => r.sw).length, statuses: [...new Set(atlas.map((r) => r.status))] };
A(atlas.length > 0 && atlas.every((r) => r.status === 200), `offline atlas loads: ${JSON.stringify(res.offlineRequests)}`); A(atlas.every((r) => r.sw), 'an atlas was not served by the service worker');
res.screens = { classic, tp }; const real = errs.filter((e) => !/Failed to fetch|NetworkError|net::ERR|Load failed/.test(e)); A(real.length === 0, 'page errors: ' + [...new Set(real)].slice(0, 3).join(' | '));
res.fails = fails; if (opt.out) fs.writeFileSync(opt.out, JSON.stringify(res, null, 1)); console.log(JSON.stringify({ ...res, precached: { count: res.precached.count }, fails }, null, 1)); await b.close(); process.exit(fails.length ? 1 : 0);
