import { boot } from './serve.mjs'; const out = process.argv[2];
const t = await boot({ width: 860, height: 520 }, ''); const { p } = t;
await p.evaluate(() => { __demo.S.facing = 'movement'; }); await p.click('#bPlay'); await p.waitForTimeout(1300); await p.click('#bPlay'); await p.waitForTimeout(400);
await p.evaluate(() => { __demo.S.selected = 'A10'; __demo.S.debug = false; __demo.focusOn('A10', 2.6); __demo.S.facing = 'attack'; __demo.markDirty(); }); await p.waitForTimeout(900); await p.screenshot({ path: out + '/g_fixed.png' });
await p.evaluate(() => { __demo.S.facing = 'movement'; __demo.markDirty(); }); await p.waitForTimeout(900); await p.screenshot({ path: out + '/g_move.png' });
await p.evaluate(() => { __demo.S.debug = true; __demo.markDirty(); }); await p.waitForTimeout(900); await p.screenshot({ path: out + '/g_move_dbg.png' });
console.log(t.errs); await t.close();
