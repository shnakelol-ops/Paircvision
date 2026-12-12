import { boot } from './serve.mjs';
const t = await boot({ width: 1000, height: 560 }); const { p } = t;
for (const f of ['sweepInverse', 'hitSweep', 'dragTest']) console.log(f, JSON.stringify(await p.evaluate((f) => __demo[f](), f), null, 0));
console.log('heading', JSON.stringify(await p.evaluate(() => __demo.headingRun('normal'))));
console.log('heading fast', JSON.stringify(await p.evaluate(() => __demo.headingRun('fast'))));
console.log('heading slow', JSON.stringify(await p.evaluate(() => __demo.headingRun('slow'))));
console.log(t.errs); await t.close();
