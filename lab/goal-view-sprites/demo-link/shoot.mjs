import { boot } from './serve.mjs'; const out = process.argv[2];
let t = await boot({ width: 1000, height: 560 }, '?hud=1'); let { p } = t;
await p.waitForTimeout(800); await p.screenshot({ path: out + '/s_idle.png' });
await p.evaluate(() => { __demo.S.selected = 'A9'; __demo.S.facing = 'attack'; }); await p.click('#bPlay'); await p.waitForTimeout(1800); await p.click('#bPlay'); await p.waitForTimeout(600); await p.screenshot({ path: out + '/s_play_fixed.png' });
await p.evaluate(() => { __demo.S.facing = 'movement'; __demo.markDirty(); }); await p.waitForTimeout(800); await p.screenshot({ path: out + '/s_play_move.png' });
console.log(t.errs); await t.close();
t = await boot({ width: 412, height: 860 }, ''); p = t.p; await p.waitForTimeout(800); await p.click('#bPlay'); await p.waitForTimeout(1700); await p.click('#bPlay'); await p.waitForTimeout(600); await p.screenshot({ path: out + '/s_phone.png' }); console.log(t.errs); await t.close();
