import { boot } from './serve.mjs'; const out = process.argv[2];
const t = await boot({ width: 412, height: 860 }, ''); const { p } = t;
console.log(await p.evaluate(() => __demo.preloadAll()));
console.log('anchor', JSON.stringify(await p.evaluate(() => __demo.anchorTest())));
console.log('inv', JSON.stringify(await p.evaluate(() => __demo.invariance())));
console.log('height', JSON.stringify(await p.evaluate(() => __demo.heightSweep()), null, 0));
console.log('zoom', JSON.stringify(await p.evaluate(() => __demo.zoomSweep()), null, 0));
await p.screenshot({ path: out + '/t5.png' }); console.log(t.errs); await t.close();
