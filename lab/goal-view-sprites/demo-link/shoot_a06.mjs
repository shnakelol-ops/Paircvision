import { boot } from './serve.mjs'; import fs from 'fs'; const out = process.argv[2]; fs.mkdirSync(out, { recursive: true });
const D = [['phone_portrait', 360, 680], ['tablet_landscape', 1280, 760], ['whiteboard', 1920, 1000]];
const cov = {};
for (const [n, w, h] of D) { const t = await boot({ width: w, height: h }, '?layout=goal'); const { p } = t; await p.evaluate(() => __demo.preloadAll());
  const shot = async (tag, f) => { await p.evaluate(f); await p.waitForTimeout(700); await p.screenshot({ path: `${out}/${n}_${tag}.png` }); };
  await shot('kickout_normal', () => { __demo.S.scale = 2.6; __demo.loadScene('kickout'); __demo.S.fitMode = 'action'; __demo.applyPreset('diag'); __demo.settle(4); });
  await shot('kickout_elevated', () => { __demo.applyPreset('diag', { yaw: -10, elev: 50 }); __demo.settle(4); });
  await shot('kickout_large_elevated', () => { __demo.S.scale = 3; __demo.settle(4); });
  await shot('kickout_small_elevated', () => { __demo.S.scale = 2; __demo.settle(4); });
  await shot('clean_no_numbers_no_arrows', () => { __demo.S.scale = 2.6; __demo.setNumbers(false); __demo.S.arrows = false; __demo.settle(4); });
  await shot('press_numbers_arrows', () => { __demo.setNumbers(true); __demo.S.arrows = true; __demo.loadScene('press'); __demo.applyPreset('diag', { yaw: -34, elev: 50 }); __demo.settle(4); });
  await shot('fit_pitch', () => { __demo.loadScene('default'); __demo.S.fitMode = 'pitch'; __demo.applyPreset('diag'); __demo.settle(4); });
  cov[n] = await p.evaluate(() => __demo.pitchCoverage()); if (t.errs.length) console.log(n, t.errs); await t.close(); }
fs.writeFileSync(out + '/fitpitch_coverage.json', JSON.stringify(cov, null, 1)); console.log(JSON.stringify(cov));
