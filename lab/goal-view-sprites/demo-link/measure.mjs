import { boot } from './serve.mjs'; import fs from 'fs'; const out = process.argv[2]; const res = { generated: new Date().toISOString().slice(0, 10), note: 'Pure maths / CPU simulation on the production projection and orchestrator. No GPU timings (headless SwiftShader).', viewports: {} };
for (const [name, vp] of [['desktop_1000x560', { width: 1000, height: 560 }], ['phone_portrait_412x860', { width: 412, height: 860 }], ['phone_landscape_860x400', { width: 860, height: 400 }]]) {
  const t = await boot(vp); const { p } = t; const r = { hit: await p.evaluate(() => __demo.hitSweep()) };
  if (name.startsWith('desktop')) { r.inverse = await p.evaluate(() => __demo.sweepInverse()); r.drag = await p.evaluate(() => __demo.dragTest()); r.heading = {}; for (const s of ['slow', 'normal', 'fast']) { const h = await p.evaluate((s) => __demo.headingRun(s), s); delete h.perPlayer; r.heading[s] = h; } }
  r.pageErrors = t.errs; res.viewports[name] = r; await t.close(); }
fs.writeFileSync(out + '/measurements.json', JSON.stringify(res, null, 1)); console.log('ok');
