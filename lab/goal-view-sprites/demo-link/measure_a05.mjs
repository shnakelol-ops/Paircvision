import { boot } from './serve.mjs'; import fs from 'fs'; const out = process.argv[2]; fs.mkdirSync(out, { recursive: true });
const DEV = [['phone_portrait_360x680', 360, 680], ['phone_large_portrait_412x780', 412, 780], ['phone_landscape_780x340', 780, 340], ['phone_large_landscape_915x380', 915, 380], ['tablet_portrait_800x1180', 800, 1180], ['tablet_landscape_1280x760', 1280, 760], ['whiteboard_1366x690', 1366, 690], ['whiteboard_1920x1000', 1920, 1000]];
const res = { note: 'Nominal CSS viewport sizes (approximate usable browser area) — NOT real-device tests. Maths/layout metrics only; no GPU timings.', devices: {}, global: {} };
const shots = { phone_portrait_360x680: 1, phone_landscape_780x340: 1, tablet_landscape_1280x760: 1, whiteboard_1920x1000: 1 };
for (const [name, w, h] of DEV) {
  const t = await boot({ width: w, height: h }, '?layout=goal'); const { p } = t; await p.evaluate(() => __demo.preloadAll());
  const r = {}; r.fixed = await p.evaluate(() => __demo.readMatrix(['kickout', 'man', 'press', 'overload'], [2, 2.4, 2.6, 3], 'diag'));
  r.adaptive_2_4 = await p.evaluate(() => { __demo.S.scaleMode = 'adaptive'; const o = __demo.readMatrix(['kickout', 'man', 'press', 'overload'], [2.4], 'diag'); __demo.S.scaleMode = 'fixed'; return o; });
  if (shots[name]) { for (const sc of [2, 2.4, 3]) { await p.evaluate((sc) => { __demo.S.smoothK = false; __demo.S.scale = sc; __demo.loadScene('kickout'); __demo.markDirty(); }, sc); await p.waitForTimeout(600); await p.screenshot({ path: `${out}/${name}_kickout_x${sc}.png` }); } }
  r.errors = t.errs; res.devices[name] = r; await t.close(); console.log('done', name); }
{ const t = await boot({ width: 412, height: 780 }, '?layout=goal'); const { p } = t; await p.evaluate(() => __demo.preloadAll());
  res.global.anchor = await p.evaluate(() => __demo.anchorTest()); res.global.movementInvariance = await p.evaluate(() => __demo.invariance()); res.global.heightContinuity = await p.evaluate(() => __demo.heightSweep()); res.global.zoomContinuity = await p.evaluate(() => __demo.zoomSweep()); await t.close(); }
fs.writeFileSync(out + '/measurements_a05.json', JSON.stringify(res, null, 1)); console.log('ok');
