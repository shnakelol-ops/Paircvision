// Repeatable browser-level Goal View lifecycle regression (real /vision-board page, real production hook).
// Usage: node lifecycle.mjs [switches=102] [baseUrl=http://127.0.0.1:5173] [--out=result.json]
//   Playwright is resolved from PLAYWRIGHT_DIR (a dir containing node_modules/playwright) or the CWD.
// Counts live GL textures/buffers/framebuffers, listeners and JS heap; asserts they plateau after warm-up, that
// every sampled screenshot shows a rendered pitch (screenshot-based, NOT a WebGL readback), and that Top-Down and
// Goal View really differ. Exit code 1 on any failed assertion. Headless SwiftShader: lifecycle evidence only.
import { createRequire } from 'module'; import fs from 'fs';
const args = process.argv.slice(2).filter((a) => !a.startsWith('--')); const opt = Object.fromEntries(process.argv.slice(2).filter((a) => a.startsWith('--')).map((a) => a.slice(2).split('=')));
const N = +(args[0] || 102), BASE = args[1] || 'http://127.0.0.1:5173', WARM = +(opt.warm || 12), TOGGLE = opt.toggle || '[data-experimental="goal-view-quick-toggle"]';
const { chromium } = createRequire((process.env.PLAYWRIGHT_DIR || process.cwd()) + '/')('playwright');
const b = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--js-flags=--expose-gc'] });
const p = await b.newPage({ viewport: { width: 1280, height: 800 } });
const errs = []; p.on('pageerror', (e) => errs.push(String(e.message))); p.on('console', (m) => { if (m.type() === 'error') errs.push(m.text()); });
await p.addInitScript(() => {
  const W = { tex: 0, buf: 0, fb: 0, lis: 0 }; window.__W = W;
  for (const C of [WebGL2RenderingContext, WebGLRenderingContext]) { const P = C.prototype;
    for (const [k, f] of [['tex', 'Texture'], ['buf', 'Buffer'], ['fb', 'Framebuffer']]) { const c = P['create' + f], d = P['delete' + f]; P['create' + f] = function () { W[k]++; return c.apply(this, arguments); }; P['delete' + f] = function (t) { if (t) W[k]--; return d.apply(this, arguments); }; } }
  const ae = EventTarget.prototype.addEventListener, re = EventTarget.prototype.removeEventListener;
  EventTarget.prototype.addEventListener = function () { W.lis++; return ae.apply(this, arguments); }; EventTarget.prototype.removeEventListener = function () { W.lis--; return re.apply(this, arguments); };
});
await p.goto(BASE + '/vision-board', { waitUntil: 'load' }); await p.waitForTimeout(7000);
const nn = p.getByText('Not now'); if (await nn.count()) await nn.first().click().catch(() => {});
const tog = () => p.locator(TOGGLE), label = () => tog().getAttribute('aria-label');
const snap = async (tag) => p.evaluate(async (tag) => { if (window.gc) window.gc(); await new Promise((r) => setTimeout(r, 60)); return { tag, ...window.__W, heapMB: Math.round((performance.memory?.usedJSHeapSize || 0) / 1e6), dom: document.getElementsByTagName('*').length, canvases: document.querySelectorAll('canvas').length }; }, tag);
/** Screenshot-based: decode a real page screenshot and count distinct quantised colours + the mean colour. */
const shot = async () => { const buf = await p.screenshot(); const url = 'data:image/png;base64,' + buf.toString('base64');
  return p.evaluate(async (url) => { const im = new Image(); im.src = url; await im.decode(); const c = document.createElement('canvas'); c.width = 160; c.height = 100; const g = c.getContext('2d'); g.drawImage(im, 0, 0, 160, 100); const d = g.getImageData(0, 0, 160, 100).data; const s = new Set(); let r = 0, gg = 0, bb = 0; for (let i = 0; i < d.length; i += 4) { s.add((d[i] >> 4) << 8 | (d[i + 1] >> 4) << 4 | d[i + 2] >> 4); r += d[i]; gg += d[i + 1]; bb += d[i + 2]; } const n = d.length / 4; return { colours: s.size, mean: [r / n, gg / n, bb / n].map((x) => Math.round(x)) }; }, url); };
const fails = [], res = { switches: N, snaps: [], shots: [] };
const A = (ok, msg) => { if (!ok) fails.push(msg); };
res.snaps.push(await snap('baseline'));
const top0 = await shot(); A(top0.colours > 12, 'Top-Down baseline screenshot looks blank'); res.shots.push({ tag: 'top-down-0', ...top0 });
let sawGoalView = false, sawTop = false;
for (let i = 1; i <= N; i++) {
  await tog().click(); await p.waitForTimeout(150);
  const l = await label(); const goalView = !/^Goal View: Top-Down/.test(l);
  if (i % 10 === 0 || i === N) { const s = await snap('sw' + i); res.snaps.push(s); const sh = await shot(); res.shots.push({ tag: 'sw' + i, goalView, ...sh }); A(sh.colours > 12, `blank screenshot after switch ${i} (${l})`);
    if (goalView) { sawGoalView = true; A(Math.abs(sh.mean[0] - top0.mean[0]) + Math.abs(sh.mean[1] - top0.mean[1]) + Math.abs(sh.mean[2] - top0.mean[2]) > 2 || sh.colours !== top0.colours, `Goal View screenshot at switch ${i} identical to Top-Down`); } else sawTop = true; }
}
A(sawGoalView && sawTop, 'did not sample both Goal View and Top-Down');
// plateau after warm-up: compare same-phase samples (every 3rd switch is a full cycle; samples at i%10 vary in phase, so use max-min band)
const post = res.snaps.filter((s) => +s.tag.replace('sw', '') > WARM);
const band = (k) => Math.max(...post.map((s) => s[k])) - Math.min(...post.map((s) => s[k]));
const grow = (k) => post.at(-1)[k] - post[0][k];
res.assert = { bufBand: band('buf'), texBand: band('tex'), lisBand: band('lis'), heapBand: band('heapMB'), bufGrowth: grow('buf'), texGrowth: grow('tex'), lisGrowth: grow('lis'), heapGrowth: grow('heapMB'), domBand: band('dom') };
A(band('buf') <= 4, `GL buffers not stable after warm-up (band ${band('buf')})`); A(grow('buf') <= 3, `GL buffers grew by ${grow('buf')} after warm-up`);
A(band('tex') <= 2 && grow('tex') <= 1, `GL textures accumulate (band ${band('tex')}, growth ${grow('tex')})`); A(grow('lis') <= 0 && band('lis') <= 2, `listeners accumulate (growth ${grow('lis')})`);
A(grow('heapMB') <= 8, `JS heap grew ${grow('heapMB')} MB`); A(post.every((s) => s.canvases === 1), 'canvas count != 1'); A(band('dom') <= 12, `DOM node band ${band('dom')}`);
const real = errs.filter((e) => !/ServiceWorker|MIME type/.test(e)); A(real.length === 0, 'page errors: ' + real.slice(0, 3).join(' | '));
res.errors = real; res.fails = fails; if (opt.out) fs.writeFileSync(opt.out, JSON.stringify(res, null, 1));
console.log(JSON.stringify({ assert: res.assert, shots: res.shots.length, fails }, null, 1)); await b.close(); process.exit(fails.length ? 1 : 0);
