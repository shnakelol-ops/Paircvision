import { createRequire } from 'module'; import path from 'path'; import fs from 'fs'; import { fileURLToPath, pathToFileURL } from 'url';
const require = createRequire(import.meta.url); const { chromium } = require('playwright'); const here = path.dirname(fileURLToPath(import.meta.url));
const role = process.argv[2] || 'out', q = process.argv[3] || 'frame=512';
const b = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] }); const p = await b.newPage();
p.on('pageerror', (e) => console.log('[pageerror]', e.message)); await p.goto(pathToFileURL(path.join(here, 'bake/bake.html')).href + '?' + q); await p.waitForFunction('window.__ready');
const r = await p.evaluate((role) => { const B = window.__bake, k = B.makeBaker(role); const f = (phi, el) => B.renderBeauty(k, phi, el).toDataURL(); return [f(0, 25), f(45, 25), f(90, 25), f(180, 25), f(30, 10)]; }, role);
r.forEach((d, i) => fs.writeFileSync(`/tmp/claude-0/s/329738871947/scratchpad/pv_${role}_${i}.png`, Buffer.from(d.split(',')[1], 'base64'))); await b.close();
