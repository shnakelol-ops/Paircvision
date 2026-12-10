import { boot } from './serve.mjs'; const out = process.argv[2];
const t = await boot({ width: 1000, height: 560 }, '?hud=1'); const { p } = t;
const info = () => p.evaluate(() => { const d = __demo; const o = {}; for (const id of ['A11', 'B5']) { const c = d.store.get(id), r = d.byId.get(id); o[id] = { x: +c.x.toFixed(2), y: +c.y.toFixed(2), sx: r.sx && +r.sx.toFixed(1), sy: r.sy && +r.sy.toFixed(1) }; } o.w = { ...d.writes }; o.hist = d.hist.length; o.saved = d.savedStatus(); return o; });
console.log('start', JSON.stringify(await info()));
// Scenario A: drag flat token B5 ; sprite must follow
const f = await p.evaluate(() => { const q = __demo.flatPx(__demo.store.get('B5').x, __demo.store.get('B5').y), r = document.querySelector('canvas').getBoundingClientRect(); return { x: q.x + r.left, y: q.y + r.top }; });
await p.mouse.move(f.x, f.y); await p.mouse.down(); await p.mouse.move(f.x + 40, f.y + 60, { steps: 8 }); await p.mouse.up(); await p.waitForTimeout(300);
console.log('after flat drag B5', JSON.stringify(await info()));
// Scenario B: drag the sprite of A11 in Goal View
const g = await p.evaluate(() => { const r = __demo.byId.get('A11'), c = document.querySelector('canvas').getBoundingClientRect(), gv = __demo.gv; return { x: c.left + gv.x + r.sx, y: c.top + gv.y + r.sy - r.sh * 0.5, sh: r.sh, sw: r.sw }; });
console.log('sprite box', JSON.stringify(g));
await p.mouse.move(g.x, g.y); await p.mouse.down(); await p.mouse.move(g.x - 70, g.y + 30, { steps: 10 }); await p.mouse.up(); await p.waitForTimeout(300);
console.log('after goal drag A11', JSON.stringify(await info()));
await p.screenshot({ path: out + '/l3_drag.png' });
await p.click('#bUndo'); await p.waitForTimeout(200); console.log('after undo', JSON.stringify(await info()));
// orbit still works on empty space
const y0 = await p.evaluate(() => [__demo.S.yaw, __demo.S.elev]); await p.mouse.move(1200 * 0 + 700, 450); await p.mouse.down(); await p.mouse.move(760, 430, { steps: 6 }); await p.mouse.up(); console.log('orbit', y0, await p.evaluate(() => [__demo.S.yaw, __demo.S.elev]));
console.log(t.errs); await t.close();
