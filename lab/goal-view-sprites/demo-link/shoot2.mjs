import { boot } from './serve.mjs'; const out = process.argv[2];
const t = await boot({ width: 412, height: 860 }, '?view=full'); const { p } = t;
await p.evaluate(() => __demo.applyPreset('half')); await p.waitForTimeout(500);
await p.evaluate(() => { __demo.S.facing = 'movement'; }); await p.click('#bPlay'); await p.waitForTimeout(1500); await p.click('#bPlay'); await p.waitForTimeout(500);
await p.evaluate(() => { __demo.S.debug = false; __demo.S.facing = 'attack'; __demo.markDirty(); }); await p.waitForTimeout(700); await p.screenshot({ path: out + '/f_fixed.png' });
await p.evaluate(() => { __demo.S.facing = 'movement'; __demo.markDirty(); }); await p.waitForTimeout(700); await p.screenshot({ path: out + '/f_move.png' });
console.log(t.errs); await t.close();
