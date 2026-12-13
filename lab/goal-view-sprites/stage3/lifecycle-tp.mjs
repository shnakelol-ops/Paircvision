// Tactical Player lifecycle acceptance on the real /vision-board page (needs the dev server started with
// VITE_GOAL_VIEW_PLAYERS=true). Usage: node lifecycle-tp.mjs [switches=104] [baseUrl] [--out=result.json] [--shots=dir]
// Scenarios: appearance switching (UI quick toggle) with plateau assertions; Top-Down<->Goal View with sprites on;
// Full View open/close; switching during playback; New Board; WebGL context loss/restore; forced overlay failure
// (Classic fallback); disposal. Evidence is headless SwiftShader: lifecycle/plumbing only, not real-GPU acceptance.
import { createRequire } from 'module'; import fs from 'fs';
const args = process.argv.slice(2).filter((a) => !a.startsWith('--')); const opt = Object.fromEntries(process.argv.slice(2).filter((a) => a.startsWith('--')).map((a) => a.slice(2).split('=')));
const N = +(args[0] || 104), BASE = args[1] || 'http://127.0.0.1:5173', WARM = 13;
if (opt.shots) fs.mkdirSync(opt.shots, { recursive: true });
const { chromium } = createRequire((process.env.PLAYWRIGHT_DIR || process.cwd()) + '/')('playwright');
const b = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--js-flags=--expose-gc'] });
const p = await b.newPage({ viewport: { width: 1280, height: 800 } });
const errs = []; p.on('pageerror', (e) => errs.push(String(e.message))); p.on('console', (m) => { if (m.type() === 'error') errs.push(m.text()); });
await p.addInitScript(() => {
  const W = { tex: 0, buf: 0, fb: 0, lis: 0 }; window.__W = W;
  for (const C of [WebGL2RenderingContext, WebGLRenderingContext]) { const P = C.prototype;
    for (const [k, f] of [['tex', 'Texture'], ['buf', 'Buffer'], ['fb', 'Framebuffer']]) { const c = P['create' + f], d = P['delete' + f]; P['create' + f] = function () { W[k]++; return c.apply(this, arguments); }; P['delete' + f] = function (t) { if (t) W[k]--; return d.apply(this, arguments); }; } }
  const ae = EventTarget.prototype.addEventListener, re = EventTarget.prototype.removeEventListener;
  EventTarget.prototype.addEventListener = function () { W.lis++; return ae.apply(this, arguments); }; EventTarget.prototype.removeEventListener = function () { W.lis--; return re.apply(this, arguments); };
});
await p.goto(BASE + '/vision-board', { waitUntil: 'load' }); await p.waitForTimeout(7000);
const nn = p.getByText('Not now'); if (await nn.count()) await nn.first().click().catch(() => {});
const fails = [], res = { scenarios: {} }; const A = (ok, msg) => { if (!ok) fails.push(msg); return ok; };
const snap = async (tag) => p.evaluate(async (tag) => { if (window.gc) window.gc(); await new Promise((r) => setTimeout(r, 60)); const l = window.__tacticalPlayer?.layer; return { tag, ...window.__W, heapMB: Math.round((performance.memory?.usedJSHeapSize || 0) / 1e6), canvases: document.querySelectorAll('canvas').length, drawn: l ? l.drawn : -1, shaders: l ? l.shaderCount : -1, slots: l ? l.slotCount : -1, atlasTex: l ? l.atlasTextureCount : -1 }; }, tag);
const stageInfo = async () => p.evaluate(() => { const s = window.__goalViewSlateTargets().app.stage; return { overlays: s.children.filter((c) => c.label === 'tactical-player-overlay').length, meshes: s.children.filter((c) => c.label === 'goal-view-mesh').length }; });
const state = async () => p.evaluate(() => window.__tacticalPlayer.controller.getSnapshot());
let shotN = 0;
const shot = async (tag) => { const buf = await p.screenshot(); if (opt.shots) fs.writeFileSync(`${opt.shots}/${String(++shotN).padStart(2, '0')}_${tag}.png`, buf); const url = 'data:image/png;base64,' + buf.toString('base64');
  return p.evaluate(async (url) => { const im = new Image(); im.src = url; await im.decode(); const c = document.createElement('canvas'); c.width = 160; c.height = 100; const g = c.getContext('2d'); g.drawImage(im, 0, 0, 160, 100); const d = g.getImageData(0, 0, 160, 100).data; const s = new Set(); let r = 0, gg = 0, bb = 0; for (let i = 0; i < d.length; i += 4) { s.add((d[i] >> 4) << 8 | (d[i + 1] >> 4) << 4 | d[i + 2] >> 4); r += d[i]; gg += d[i + 1]; bb += d[i + 2]; } const n = d.length / 4; return { colours: s.size, mean: [r / n, gg / n, bb / n].map((x) => Math.round(x)) }; }, url); };
const viewBtn = () => p.locator('[data-experimental="goal-view-quick-toggle"]');
const modeLabel = () => viewBtn().getAttribute('aria-label');
const goTo = async (re) => { for (let i = 0; i < 4 && !re.test(await modeLabel()); i++) { await viewBtn().click(); await p.waitForTimeout(250); } };
const quick = () => p.locator('[data-action="tactical-player-quick"]');
const diff = (a, b) => Math.abs(a.mean[0] - b.mean[0]) + Math.abs(a.mean[1] - b.mean[1]) + Math.abs(a.mean[2] - b.mean[2]);
const scenario = async (name, fn) => { const before = fails.length; try { res.scenarios[name] = (await fn()) || {}; } catch (e) { A(false, `${name}: threw ${String(e.message).split('\n')[0]}`); res.scenarios[name] = { threw: String(e.message).split('\n')[0] }; } res.scenarios[name].ok = fails.length === before; };
const btn = (l) => p.locator(`button[aria-label="${l}"]`);
const drag = async (x0, y0, x1, y1) => { await p.mouse.move(x0, y0); await p.mouse.down(); await p.mouse.move((x0 + x1) / 2, (y0 + y1) / 2, { steps: 6 }); await p.mouse.move(x1, y1, { steps: 6 }); await p.mouse.up(); await p.waitForTimeout(250); };

// ---- real board content: a route, a second phase, a drawn arrow
await btn('Open phases').click(); await p.waitForTimeout(400);
await p.getByRole('button', { name: 'Draw Route', exact: true }).click(); await drag(461, 424, 700, 250);
await p.getByRole('button', { name: 'Move', exact: true }).click();
await p.getByRole('button', { name: 'Add Phase', exact: true }).click(); await p.waitForTimeout(400); await drag(774, 424, 900, 300);
await p.keyboard.press('Escape');

await scenario('appearanceSwitching', async () => {
  await goTo(/^Goal View: Left End/); await p.waitForTimeout(500);
  const out = { snaps: [], shots: [] }; const classic = await shot('classic'); A(classic.colours > 12, 'classic screenshot blank');
  const base = await snap('baseline'); out.snaps.push(base);
  let tpShot = null;
  for (let i = 1; i <= N; i++) {
    await quick().click(); await p.waitForTimeout(130);
    if (i % 13 === 0 || i === N) {
      await p.waitForTimeout(300); const s = await snap('sw' + i); out.snaps.push(s); const st = await stageInfo(); const sh = await shot((i % 2 ? 'tp' : 'classic') + i); out.shots.push({ i, ...sh, ...st });
      A(sh.colours > 12, `blank screenshot after appearance switch ${i}`); A(st.overlays <= 1, `duplicate overlays (${st.overlays}) after switch ${i}`); A(st.meshes === 1, `goal-view mesh count ${st.meshes} after switch ${i}`);
      if (i % 2) { tpShot = sh; A(s.drawn > 0, `Tactical Player drew nothing after switch ${i}`); A(diff(sh, classic) > 1 || sh.colours !== classic.colours, `Tactical Player screenshot identical to Classic at switch ${i}`); }
    }
  }
  const post = out.snaps.filter((s) => +s.tag.replace('sw', '') > WARM), band = (k) => Math.max(...post.map((s) => s[k])) - Math.min(...post.map((s) => s[k])), grow = (k) => post.at(-1)[k] - post[0][k];
  out.assert = { bufBand: band('buf'), texBand: band('tex'), lisBand: band('lis'), heapBand: band('heapMB'), bufGrowth: grow('buf'), texGrowth: grow('tex'), lisGrowth: grow('lis'), heapGrowth: grow('heapMB'), shaderBand: band('shaders'), slotBand: band('slots') };
  A(band('buf') <= 8 && grow('buf') <= 4, `GL buffers unstable (band ${band('buf')}, growth ${grow('buf')})`); A(band('tex') <= 40 && grow('tex') <= 3, `GL textures unstable (band ${band('tex')}, growth ${grow('tex')})`);
  A(grow('lis') <= 0 && band('lis') <= 4, `listeners accumulate (band ${band('lis')}, growth ${grow('lis')})`); A(grow('heapMB') <= 10, `heap grew ${grow('heapMB')} MB`); A(band('shaders') <= 3, `shader cache band ${band('shaders')}`); A(post.every((s) => s.canvases === 1), 'canvas count != 1');
  if ((await state()).prefs.appearance !== 'tacticalPlayer') await quick().click(); await p.waitForTimeout(600);
  return out;
});

await scenario('modeCyclingWithSprites', async () => {
  if ((await state()).prefs.appearance !== 'tacticalPlayer') await quick().click();
  const seen = []; for (let i = 0; i < 30; i++) { await viewBtn().click(); await p.waitForTimeout(200); const l = await modeLabel(); const st = await stageInfo(); if (i % 5 === 4) { const sh = await shot('mode' + i); A(sh.colours > 12, `blank pitch in mode cycling ${i}`); seen.push({ l, ...st, ...sh }); } A(st.overlays <= 1, 'duplicate overlays in mode cycling'); }
  await goTo(/^Goal View: Left End/); await p.waitForTimeout(500); A((await snap('x')).drawn > 0, 'sprites not drawn after returning to Goal View');
  return { samples: seen.length };
});

await scenario('topDownRestoresArrowsAndOverlay', async () => {
  await p.evaluate(() => window.__tacticalPlayer.controller.setPrefs({ arrows: false })); await p.waitForTimeout(400);
  const hidden = await p.evaluate(() => window.__goalViewSlateTargets && true); await goTo(/^Goal View: Top-Down/); await p.waitForTimeout(500);
  const td = await p.evaluate(() => { const t = window.__goalViewSlateTargets(); return { overlayVisible: t.app.stage.children.filter((c) => c.label === 'tactical-player-overlay').some((c) => c.visible) }; });
  A(!td.overlayVisible, 'overlay still visible in Top-Down'); const sh = await shot('topdown'); A(sh.colours > 12, 'blank Top-Down');
  await p.evaluate(() => window.__tacticalPlayer.controller.setPrefs({ arrows: true })); await goTo(/^Goal View: Left End/); await p.waitForTimeout(500); return { hidden };
});

await scenario('fullViewOpenClose', async () => {
  const out = []; for (let i = 0; i < 3; i++) {
    await btn('Open actions').click(); await p.waitForTimeout(300); await p.getByText('⛶ Full View').first().click(); await p.waitForTimeout(1200);
    const sh = await shot('fullview' + i); A(sh.colours > 12, `blank in Full View (${i})`); const st = await stageInfo(); A(st.overlays <= 1, 'duplicate overlays in Full View');
    out.push({ ...st, colours: sh.colours });
    const exit = p.getByRole('button', { name: /exit/i }).first(); if (await exit.count()) await exit.click(); else await p.keyboard.press('Escape'); await p.waitForTimeout(800);
  }
  A((await snap('y')).drawn > 0, 'sprites missing after Full View'); return { out };
});

await scenario('switchDuringPlayback', async () => {
  await btn('Open phases').click(); await p.waitForTimeout(300);
  await p.getByRole('button', { name: 'Play', exact: true }).click(); await p.waitForTimeout(300);
  const out = []; for (let i = 0; i < 8; i++) { await quick().click({ force: true }).catch(() => {}); await p.waitForTimeout(350); const s = await snap('pb' + i); const sh = await shot('playback' + i); A(sh.colours > 12, `blank during playback ${i}`); out.push({ drawn: s.drawn, colours: sh.colours }); }
  await p.getByRole('button', { name: 'Pause', exact: true }).click().catch(() => {}); await p.waitForTimeout(500);
  const a = await shot('paused_a'); await p.waitForTimeout(500); const c = await shot('paused_b'); A(a.colours > 12, 'blank after pause');
  if ((await state()).prefs.appearance !== 'tacticalPlayer') await quick().click(); await p.waitForTimeout(400); return { out };
});

await scenario('newBoard', async () => {
  await p.keyboard.press('Escape'); await btn('Open actions').click(); await p.waitForTimeout(300);
  await p.getByRole('button', { name: 'New Board', exact: true }).first().click(); await p.waitForTimeout(500);
  const confirm = p.getByRole('button', { name: 'New Board', exact: true }); if (await confirm.count() > 1) await confirm.last().click(); await p.waitForTimeout(1500);
  const s = await snap('nb'); const st = await stageInfo(); const sh = await shot('newboard'); A(sh.colours > 12, 'blank after New Board'); A(st.overlays <= 1, 'duplicate overlays after New Board'); A(s.drawn > 0, `no sprites after New Board (drawn ${s.drawn})`);
  return { drawn: s.drawn };
});

await scenario('webglContextLossRestore', async () => {
  const before = await snap('pre-loss');
  const ok = await p.evaluate(async () => { const c = document.querySelector('canvas'); const gl = c.getContext('webgl2') || c.getContext('webgl'); const ext = gl && gl.getExtension('WEBGL_lose_context'); if (!ext) return false; ext.loseContext(); await new Promise((r) => setTimeout(r, 400)); ext.restoreContext(); await new Promise((r) => setTimeout(r, 2500)); return true; });
  if (!A(ok, 'WEBGL_lose_context unavailable')) return {};
  await p.waitForTimeout(1500); const after = await snap('post-restore'); const sh = await shot('after-context-restore'); const stt = await state();
  A(sh.colours > 12, 'blank after context restore'); A(after.drawn > 0, `sprites not drawn after context restore (drawn ${after.drawn})`); A(stt.status === 'on', `status after restore: ${stt.status}`);
  return { before: before.drawn, after: after.drawn, status: stt.status };
});

await scenario('overlayFailureFallsBackToClassic', async () => {
  await p.evaluate(() => { const l = window.__tacticalPlayer.layer; l.update = () => { throw new Error('forced overlay failure'); }; });
  await p.waitForTimeout(1200); const st = await state(); const lbl = await modeLabel(); const gv = !/^Goal View: Top-Down/.test(lbl); const sh = await shot('after-failure'); const info = await stageInfo();
  A(st.status === 'unavailable', `status after failure: ${st.status}`); A(!st.active, 'still active after failure'); A(gv, 'Goal View was dropped by an overlay failure (should stay Classic Goal View)'); A(sh.colours > 12, 'blank pitch after overlay failure'); A(info.overlays === 0, `overlay not removed after failure (${info.overlays})`);
  // Classic players are visible again: the offscreen pass must include players
  const players = await p.evaluate(() => { const t = window.__goalViewSlateTargets(); return t.playersLayer.visible; }); A(players, 'Classic players layer hidden after failure');
  return { status: st.status, error: st.error, mode: lbl };
});

await scenario('disposal', async () => {
  // a fresh request after the forced failure must recover (retry), then destroy must give every GL resource back
  const before = await snap('pre-enable');
  await p.evaluate(() => window.__tacticalPlayer.controller.setPrefs({ appearance: 'classic' })); await p.waitForTimeout(300);
  await p.evaluate(() => window.__tacticalPlayer.controller.setPrefs({ appearance: 'tacticalPlayer' })); await p.waitForTimeout(3500);
  const mid = await snap('enabled'); A(mid.drawn > 0, `sprites did not recover after a failure + new request (drawn ${mid.drawn})`);
  A(mid.tex > before.tex, `enabling allocated no textures (${before.tex} -> ${mid.tex})`);
  await p.evaluate(() => window.__tacticalPlayer.controller.destroy()); await p.waitForTimeout(700); const after = await snap('post-destroy'); const info = await stageInfo();
  A(info.overlays === 0, 'overlay still on stage after destroy');
  A(after.tex <= before.tex + 2, `textures not released on destroy (${before.tex} -> ${mid.tex} -> ${after.tex})`); A(after.buf <= before.buf + 2, `buffers not released on destroy (${before.buf} -> ${mid.buf} -> ${after.buf})`);
  return { texBefore: before.tex, texEnabled: mid.tex, texAfter: after.tex, bufBefore: before.buf, bufEnabled: mid.buf, bufAfter: after.buf };
});
const real = errs.filter((e) => !/ServiceWorker|MIME type|forced overlay failure|CONTEXT_LOST|WebGL context|Context Lost|context lost/i.test(e)); A(real.length === 0, 'page errors: ' + [...new Set(real)].slice(0, 3).join(' | '));
res.fails = fails; res.errors = [...new Set(real)].slice(0, 6); if (opt.out) fs.writeFileSync(opt.out, JSON.stringify(res, null, 1));
console.log(JSON.stringify({ scenarios: Object.fromEntries(Object.entries(res.scenarios).map(([k, v]) => [k, v.ok])), assert: res.scenarios.appearanceSwitching?.assert, fails }, null, 1)); await b.close(); process.exit(fails.length ? 1 : 0);
