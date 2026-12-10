import { boot } from './serve.mjs'; const out = process.argv[2];
const t = await boot({ width: 1000, height: 560 }, '?hud=1'); const { p } = t;
await p.evaluate(() => { __demo.S.selected = 'B5'; __demo.focusOn('A9', 1.7); }); await p.waitForTimeout(500);
const g = await p.evaluate(() => { const r = __demo.byId.get('A9'), c = document.querySelector('canvas').getBoundingClientRect(), gv = __demo.gv; return { x: c.left + gv.x + r.sx, y: c.top + gv.y + r.sy - r.sh * 0.45 }; });
await p.mouse.move(g.x, g.y); await p.mouse.down(); await p.mouse.move(g.x - 90, g.y + 60, { steps: 12 }); await p.waitForTimeout(500); await p.screenshot({ path: out + '/b_drag.png' }); await p.mouse.up(); await p.waitForTimeout(300);
console.log(JSON.stringify(await p.evaluate(() => ({ sel: __demo.S.selected, w: __demo.writes, hist: __demo.hist.length })))); console.log(t.errs); await t.close();
