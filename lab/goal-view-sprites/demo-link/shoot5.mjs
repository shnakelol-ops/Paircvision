import { boot } from './serve.mjs'; const out = process.argv[2]; import fs from 'fs'; fs.mkdirSync(out, { recursive: true });
const t = await boot({ width: 412, height: 780 }, '?layout=goal'); const { p } = t;
await p.evaluate(() => __demo.preloadAll());
for (const sc of ['kickout', 'man', 'press', 'overload']) { await p.evaluate((sc) => { __demo.S.smoothK = false; __demo.loadScene(sc); }, sc); await p.waitForTimeout(500); await p.screenshot({ path: `${out}/p_${sc}.png` }); }
console.log(t.errs); await t.close();
