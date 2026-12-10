import { boot } from './serve.mjs'; import fs from 'fs'; const out = process.argv[2]; fs.mkdirSync(out, { recursive: true });
const res = { note: 'Nominal CSS viewports in headless Chromium/SwiftShader — layout maths only, NOT real devices; no GPU timings.', global: {}, portrait: {}, devices: {} };
{ const t = await boot({ width: 412, height: 780 }, '?layout=goal'); const { p } = t; await p.evaluate(() => __demo.preloadAll());
  res.global.toggleInvariance = await p.evaluate(() => __demo.toggleInvariance());
  res.global.anchor = await p.evaluate(() => __demo.anchorTest());
  // export: numbers/arrows reflected, same state identical
  const sig = async (n, a) => p.evaluate(async ([n, a]) => { __demo.setNumbers(n); __demo.S.arrows = a; __demo.loadScene('man'); __demo.S.fitMode='action'; __demo.applyPreset('diag'); __demo.settle(4); await new Promise(r=>setTimeout(r,300)); return __demo.exportSig(); }, [n, a]);
  const s = { all: await sig(true, true), all2: await sig(true, true), noNum: await sig(false, true), noArrows: await sig(true, false), neither: await sig(false, false) };
  res.global.export = { ...s, sameStateIdentical: s.all.hash === s.all2.hash, numbersChangeImage: s.all.hash !== s.noNum.hash, arrowsChangeImage: s.all.hash !== s.noArrows.hash, independent: new Set([s.all.hash, s.noNum.hash, s.noArrows.hash, s.neither.hash]).size === 4 };
  await p.evaluate(() => { __demo.setNumbers(true); __demo.S.arrows = true; });
  res.global.errors = t.errs; await t.close(); }
const ELEVS = [30, 40, 50, 60, 70], YAWS = [-60, -34, -10, 15, 40];
for (const [name, w, h] of [['phone_portrait_360x680', 360, 680], ['phone_landscape_780x340', 780, 340], ['tablet_landscape_1280x760', 1280, 760], ['whiteboard_1920x1000', 1920, 1000]]) {
  const t = await boot({ width: w, height: h }, '?layout=goal'); const { p } = t; await p.evaluate(() => __demo.preloadAll());
  const r = {}; r.elev = await p.evaluate(([E, Y]) => __demo.elevSweep(['kickout', 'man', 'press', 'overload'], E, Y), [ELEVS, YAWS]);
  r.large = await p.evaluate(() => { const o = {}; __demo.S.scale = 3; for (const sn of ['kickout', 'press']) { __demo.loadScene(sn); __demo.applyPreset('diag'); __demo.settle(4); o[sn] = { ...__demo.readNow(), zoomCap: +__demo.zoomCap().toFixed(2) }; } __demo.S.scale = 2.6; return o; });
  r.fit = await p.evaluate(() => { const o = {}; __demo.loadScene('default'); for (const m of ['pitch', 'players', 'action']) { __demo.S.fitMode = m === 'players' ? 'all' : m; __demo.applyPreset('diag'); __demo.settle(4); o[m] = __demo.pitchCoverage(); } return o; });
  r.errors = t.errs; res.devices[name] = r; await t.close(); console.log('done', name); }
// portrait framing sweep
for (const [name, w, h] of [['360x680', 360, 680], ['412x780', 412, 780]]) {
  const t = await boot({ width: w, height: h }, '?layout=goal'); const { p } = t; await p.evaluate(() => __demo.preloadAll());
  res.portrait[name] = await p.evaluate(() => { const o = []; __demo.loadScene('default'); __demo.S.fitMode = 'pitch'; for (const E of [35, 45, 55, 65]) for (const Y of [-30, -12, 0, 12]) { __demo.applyPreset('diag', { yaw: Y, elev: E }); __demo.settle(4); o.push({ elev: E, yaw: Y, ...__demo.pitchCoverage() }); } return o; });
  await t.close(); }
fs.writeFileSync(out + '/measurements_a06.json', JSON.stringify(res, null, 1)); console.log('ok');
