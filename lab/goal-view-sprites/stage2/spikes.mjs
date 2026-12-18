import { boot } from './serve.mjs'; import fs from 'fs'; const out = process.argv[2]; fs.mkdirSync(out, { recursive: true });
const res = { note: 'Real production Slate surface + Goal View lens in headless Chromium (SwiftShader). Correctness/plumbing evidence only; NOT real-GPU or timing evidence.', spikes: {} };
const t = await boot({ width: 1000, height: 600 }, ''); const { p } = t;
const ev = (f, a) => p.evaluate(f, a);
// helper in page: pixel stats of an exported canvas
await ev(() => {
  window.__stats = (cv) => { const c = document.createElement('canvas'); c.width = cv.width; c.height = cv.height; const x = c.getContext('2d', { willReadFrequently: true }); x.drawImage(cv, 0, 0); const d = x.getImageData(0, 0, c.width, c.height).data; let mag = 0, h = 5381; for (let i = 0; i < d.length; i += 4) { if (d[i] > 240 && d[i + 1] < 20 && d[i + 2] > 240) mag++; if (i % 64 === 0) h = ((h << 5) + h + d[i] + d[i + 1] * 3 + d[i + 2] * 7) | 0; } return { w: c.width, h: c.height, magenta: mag, hash: h }; };
  window.__shot = () => window.__stats(window.__t.surface.exportImageCanvas());
  window.__mainCanvas = () => new Promise((res) => { const T = window.__t; const fn = () => { T.app.ticker.remove(fn); res(window.__stats(T.app.canvas)); }; T.app.ticker.add(fn, undefined, -50); });
});
// ---------------- Spike 1: export + recording-path capture with a custom-shader overlay, and lens parity
const s1 = {};
const HELP = `window.__stats = (cv) => { const c = document.createElement('canvas'); c.width = cv.width; c.height = cv.height; const x = c.getContext('2d', { willReadFrequently: true }); x.drawImage(cv, 0, 0); const d = x.getImageData(0, 0, c.width, c.height).data; let mag = 0, h = 5381; for (let i = 0; i < d.length; i += 4) { if (d[i] > 240 && d[i + 1] < 20 && d[i + 2] > 240) mag++; if (i % 64 === 0) h = ((h << 5) + h + d[i] + d[i + 1] * 3 + d[i + 2] * 7) | 0; } return { w: c.width, h: c.height, magenta: mag, hash: h }; };
window.__shot = () => window.__stats(window.__t.surface.exportImageCanvas());
window.__mainCanvas = () => new Promise((res) => { const T = window.__t; const fn = () => { T.app.ticker.remove(fn); res(window.__stats(T.app.canvas)); }; T.app.ticker.add(fn, undefined, -50); });`;
await t.close();
async function page(q) { const x = await boot({ width: 1000, height: 600 }, q); await x.p.evaluate(HELP); return x; }
const goal = async (x, overlay, hide) => x.p.evaluate(async ([o, h]) => { const T = window.__t; T.setEnd('left-end'); T.setOverlay(o, h); await T.frames(8); return window.__shot(); }, [overlay, hide]);
// baseline Top-Down + classic Goal View, lens WITHOUT hooks (= unmodified lens behaviour)
let A = await page('?hooks=0');
s1.baselineTopDown = await A.p.evaluate(async () => { await window.__t.frames(4); return window.__shot(); });
s1.classicGoalView_noHooks = await goal(A, false, false);
await A.p.screenshot({ path: out + '/s1_classic_goalview.png' });
await A.p.evaluate(async () => { window.__t.lens.setEnd(null); await window.__t.frames(4); });
s1.topDownAfterGoalView_noHooks = await A.p.evaluate(() => window.__shot());
await A.close();
let A2 = await page('?hooks=0'); await A2.p.evaluate(async () => { await window.__t.frames(4); });
s1.determinism_second_load_topdown = await A2.p.evaluate(() => window.__shot()); s1.determinismOk = s1.determinism_second_load_topdown.hash === s1.baselineTopDown.hash; await A2.close();
// lens WITH hooks supplied but inactive
let B = await page('?hooks=1');
s1.baselineTopDown_hooksLens = await B.p.evaluate(async () => { await window.__t.frames(4); return window.__shot(); });
s1.classicGoalView_hooksInactive = await goal(B, false, false);
s1.classicParity_hooksInactive_vs_noHooks = s1.classicGoalView_hooksInactive.hash === s1.classicGoalView_noHooks.hash;
// tokens hidden for the texture pass only
s1.tokensHiddenInTexture = await goal(B, false, true);
s1.tokenLayerActuallyHidden = s1.tokensHiddenInTexture.hash !== s1.classicGoalView_hooksInactive.hash;
s1.layersRestoredAfterPass = await B.p.evaluate(() => ({ players: window.__t.targets.playersLayer.visible, ball: window.__t.targets.ballLayer.visible }));
// full Tactical-Player-style overlay: custom-shader meshes above the mesh, tokens hidden in texture
s1.playersOverlayExport = await goal(B, true, true);
s1.playersOverlayMainCanvas_recordingPath = await B.p.evaluate(() => window.__mainCanvas());
s1.overlayMeshCount = await B.p.evaluate(() => window.__t.meshes.size);
s1.projectionFrames = await B.p.evaluate(() => window.__t.projSeen);
s1.exportContainsOverlay = s1.playersOverlayExport.magenta > 500;
s1.recordingCanvasContainsOverlay = s1.playersOverlayMainCanvas_recordingPath.magenta > 500;
await B.p.screenshot({ path: out + '/s1_players_overlay_goalview.png' });
await B.p.evaluate(async () => { const T = window.__t; T.setOverlay(false, false); T.lens.setEnd(null); await T.frames(6); });
s1.topDownAfterPlayersOverlay = await B.p.evaluate(() => window.__shot());
s1.topDownRestoredExactly = s1.topDownAfterPlayersOverlay.hash === s1.baselineTopDown_hooksLens.hash && s1.baselineTopDown_hooksLens.hash === s1.baselineTopDown.hash;
s1.overlayErrors = await B.p.evaluate(() => window.__t.errors); s1.pageErrors = B.errs;
await B.close();
res.spikes.s1_export_and_lens_parity = s1;
fs.writeFileSync(out + '/stage2_spikes.json', JSON.stringify(res, null, 1)); console.log(JSON.stringify(s1, null, 1)); 
