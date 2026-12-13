import { createRequire } from 'module'; import path from 'path'; import fs from 'fs'; import { fileURLToPath, pathToFileURL } from 'url';
const require = createRequire(import.meta.url); const { chromium } = require('playwright');
const here = path.dirname(fileURLToPath(import.meta.url));
const mode = process.argv[2] || 'preview'; const outDir = path.join(here, 'assets'); fs.mkdirSync(outDir, { recursive: true });
const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const page = await browser.newPage();
page.on('console', (m) => { if (m.type() === 'error') console.log('[err]', m.text()); }); page.on('pageerror', (e) => console.log('[pageerror]', e.message));
await page.goto(pathToFileURL(path.join(here, 'bake/bake.html')).href + '?' + (process.argv[3] || '')); await page.waitForFunction('window.__ready', null, { timeout: 60000 });
const save = (name, b64) => fs.writeFileSync(path.join(outDir, name), Buffer.from(b64.split(',')[1], 'base64'));
if (mode === 'preview') {
  const r = await page.evaluate(() => { const B = window.__bake, k = B.makeBaker('out'); const ms = k.maskScene('band');
    const f = (phi, el) => [B.renderBeauty(k, phi, el).toDataURL(), B.renderMask(k, ms, phi, el).toDataURL()];
    return { a: f(0, 25), b: f(180, 25), c: f(45, 10), tris: k.tris }; });
  save('prev_front_beauty.png', r.a[0]); save('prev_front_mask.png', r.a[1]); save('prev_rear_beauty.png', r.b[0]); save('prev_rear_mask.png', r.b[1]); save('prev_q_beauty.png', r.c[0]);
  console.log('tris', r.tris);
} else {
  const t0 = Date.now();
  const r = await page.evaluate(async () => {
    const B = window.__bake, out = {};
    const a = B.makeBaker('out'), s1 = B.bakeSheets(a, ['plain', 'band', 'hoops']);
    out.outfield = { beauty: s1.beauty.toDataURL('image/png'), webp: s1.beauty.toDataURL('image/webp', 0.92), masks: Object.fromEntries(Object.entries(s1.masks).map(([k, c]) => [k, c.toDataURL()])) };
    const g = B.makeBaker('gk'), s2 = B.bakeSheets(g, ['plain']);
    out.gk = { beauty: s2.beauty.toDataURL('image/png'), webp: s2.beauty.toDataURL('image/webp', 0.92), masks: { plain: s2.masks.plain.toDataURL() } };
    out.cfg = B.CFG; out.grid = B.sheetGrid(); out.tris = a.tris; return out; });
  const tag = process.argv[4] || 'main';
  save(`${tag}_outfield_beauty.png`, r.outfield.beauty); save(`${tag}_outfield_beauty.webp`, r.outfield.webp);
  for (const [k, v] of Object.entries(r.outfield.masks)) save(`${tag}_outfield_mask_${k}.png`, v);
  save(`${tag}_gk_beauty.png`, r.gk.beauty); save(`${tag}_gk_beauty.webp`, r.gk.webp); save(`${tag}_gk_mask_plain.png`, r.gk.masks.plain);
  fs.writeFileSync(path.join(outDir, `${tag}_manifest.json`), JSON.stringify({ ...r.cfg, grid: r.grid, tris: r.tris, bakeSeconds: (Date.now() - t0) / 1000 }, null, 1));
  console.log('baked', tag, (Date.now() - t0) / 1000, 's');
}
await browser.close();
