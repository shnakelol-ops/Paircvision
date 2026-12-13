import { createRequire } from 'module'; import path from 'path'; import fs from 'fs'; import { fileURLToPath, pathToFileURL } from 'url';
const require = createRequire(import.meta.url); const { chromium } = require('playwright');
const here = path.dirname(fileURLToPath(import.meta.url));
const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const page = await browser.newPage(); page.on('pageerror', (e) => console.log('[pageerror]', e.message));
await page.goto(pathToFileURL(path.join(here, 'bake/bake.html')).href); await page.waitForFunction('window.__ready');
const r = await page.evaluate(() => {
  const B = window.__bake, k = B.makeBaker('out'), F = B.CFG.frame;
  const alpha = (c) => { const d = c.getContext('2d').getImageData(0, 0, F, F).data, a = new Uint8Array(F * F); for (let i = 0; i < F * F; i++) a[i] = d[i * 4 + 3] > 128 ? 1 : 0; return a; };
  const lum = (c) => { const d = c.getContext('2d').getImageData(0, 0, F, F).data; return d; };
  const iou = (a, b) => { let i = 0, u = 0; for (let x = 0; x < a.length; x++) { if (a[x] & b[x]) i++; if (a[x] | b[x]) u++; } return i / u; };
  const nearest = (phi, step) => ((Math.round(phi / step) * step) % 360 + 360) % 360;
  const res = { yaw: {}, elev: {} };
  // yaw snapping: 48 facing angles at 25 deg elevation (exactly a baked elevation)
  const s16 = [], s8 = [], s4 = [];
  for (let i = 0; i < 48; i++) { const phi = i * 7.5, ref = alpha(B.renderBeauty(k, phi, 25));
    s16.push(iou(ref, alpha(B.renderBeauty(k, nearest(phi, 22.5), 25)))); s8.push(iou(ref, alpha(B.renderBeauty(k, nearest(phi, 45), 25)))); s4.push(iou(ref, alpha(B.renderBeauty(k, nearest(phi, 90), 25)))); }
  const st = (a) => ({ mean: +(a.reduce((x, y) => x + y, 0) / a.length).toFixed(4), worst: +Math.min(...a).toFixed(4) });
  res.yaw = { yaws16: st(s16), yaws8: st(s8), yaws4: st(s4) };
  // elevation snapping: true elevations vs nearest baked bin (10,25,40,60), 8 yaw samples
  const bins = [10, 25, 40, 60], se = {};
  for (const E of [6, 10, 17, 25, 33, 40, 50, 60, 70]) { const near = bins.reduce((a, b) => (Math.abs(b - E) < Math.abs(a - E) ? b : a)); const v = [];
    for (let i = 0; i < 8; i++) { const phi = i * 45; v.push(iou(alpha(B.renderBeauty(k, phi, E)), alpha(B.renderBeauty(k, phi, near)))); } se[E] = { nearestBin: near, ...st(v) }; }
  res.elev = se;
  // visual strip: reference vs 16 vs 8 for 8 off-grid angles
  const angs = [11, 34, 56, 79, 101, 146, 191, 236], W = F * angs.length, c = document.createElement('canvas'); c.width = W; c.height = F * 3; const g = c.getContext('2d'); g.fillStyle = '#4f6f3f'; g.fillRect(0, 0, W, F * 3);
  angs.forEach((a, i) => { g.drawImage(B.renderBeauty(k, a, 25), i * F, 0); g.drawImage(B.renderBeauty(k, nearest(a, 22.5), 25), i * F, F); g.drawImage(B.renderBeauty(k, nearest(a, 45), 25), i * F, 2 * F); });
  g.fillStyle = '#fff'; g.font = 'bold 18px Arial'; angs.forEach((a, i) => { g.fillText(`${a}° exact`, i * F + 8, 22); g.fillText(`16 dirs → ${nearest(a, 22.5)}°`, i * F + 8, F + 22); g.fillText(`8 dirs → ${nearest(a, 45)}°`, i * F + 8, 2 * F + 22); });
  res.strip = c.toDataURL('image/png'); return res; });
fs.mkdirSync('out/snap', { recursive: true }); fs.writeFileSync('out/snap/yaw_snap_strip.png', Buffer.from(r.strip.split(',')[1], 'base64')); delete r.strip;
fs.writeFileSync('out/snap/snap_metrics.json', JSON.stringify(r, null, 1)); console.log(JSON.stringify(r));
await browser.close();
