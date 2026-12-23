// Tactical Player inside Tactical Sequence Goal View (/vision-tactics/play): defaults, toggle, sprites,
// stationary facing (screenshots), playback + carried ball, Save Image export, recording stream,
// controller lifecycle (plateau), WebGL context loss and asset-failure fallback to Classic.
// Needs the dev server with VITE_GOAL_VIEW_PLAYERS=true (DEV hooks). Usage: node sequence-tp.mjs [baseUrl] [--out=r.json] [--shots=dir]
import { createRequire } from 'module'; import fs from 'fs';
const args = process.argv.slice(2).filter((a) => !a.startsWith('--')); const opt = Object.fromEntries(process.argv.slice(2).filter((a) => a.startsWith('--')).map((a) => a.slice(2).split('=')));
const BASE = args[0] || 'http://127.0.0.1:5199'; if (opt.shots) fs.mkdirSync(opt.shots, { recursive: true });
const { chromium } = createRequire((process.env.PLAYWRIGHT_DIR || process.cwd()) + '/')('playwright');
const b = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const fails = [], res = {}; const A = (ok, m) => { if (!ok) fails.push(m); return ok; };
const shot = async (p, tag) => { if (opt.shots) fs.writeFileSync(`${opt.shots}/${tag}.png`, await p.screenshot()); };
async function open(viewport, { blockAssets = false } = {}) {
  const ctx = await b.newContext({ viewport, acceptDownloads: true, serviceWorkers: 'block' }); const p = await ctx.newPage();
  const errs = []; p.on('pageerror', (e) => errs.push(String(e.message)));
  if (blockAssets) await p.route('**/tactical-player/**', (r) => r.abort());
  await p.goto(BASE + '/vision-tactics/play', { waitUntil: 'load' }); await p.waitForTimeout(6500);
  const tools = { p, ctx, errs,
    view: () => p.locator('[data-experimental="goal-view-quick-toggle"]'),
    label: () => p.locator('[data-experimental="goal-view-quick-toggle"]').getAttribute('aria-label'),
    async goTo(re) { for (let i = 0; i < 4 && !re.test(await tools.label()); i++) { await tools.view().click(); await p.waitForTimeout(400); } },
    quick: () => p.locator('[data-action="tactical-player-quick"]'),
    info: () => p.evaluate(() => { const T = window.__tacticalPlayer; if (!T) return null; const L = T.layer, s = T.controller.getSnapshot(), st = T.surface.getExperimentalRenderTargets().app.stage;
      return { appearance: s.prefs.appearance, status: s.status, active: s.active, drawn: L ? L.drawn : 0, slots: L ? L.slotCount : 0, atlas: L ? L.atlasTextureCount : 0, shaders: L ? L.shaderCount : 0, balls: L ? L.ballSprites.size : 0,
        ballVisible: L ? [...L.ballSprites.values()].some((x) => x.visible) : false, overlays: st.children.filter((c) => c.label === 'tactical-player-overlay').length, stageChildren: st.children.length }; }),
    views: () => p.evaluate(() => { const S = window.__tacticalPlayer.surface; return { players: S.getPlayerViews().map((v) => ({ id: v.id, x: v.worldX, y: v.worldY, gk: v.isGoalkeeper, team: v.team })), ball: S.getBallViews() }; }),
  }; return tools;
}
const tapView = async (T, re) => { await T.goTo(re); await T.p.waitForTimeout(1200); };

// ---- 1. defaults, toggle, sprites, facing screenshots (landscape and a narrow portrait phone)
for (const [name, vp] of [['landscape', { width: 844, height: 390 }], ['portrait', { width: 390, height: 780 }]]) {
  const T = await open(vp); const { p } = T; const r = (res[name] = {});
  const i0 = await T.info(); r.fresh = i0; A(i0 && i0.appearance === 'classic', `${name}: Classic is not the default for a fresh profile`);
  A(!(await T.quick().count()), `${name}: Tactical Player toggle offered in Top-Down`);
  await tapView(T, /Goal View: Left End/);
  A((await T.quick().count()) === 1 && (await T.quick().getAttribute('aria-pressed')) === 'false', `${name}: toggle missing or pressed by default`);
  const classic = await T.info(); r.classicLeft = classic; A(classic.drawn === 0 && classic.overlays <= 1, `${name}: sprites drawn while Classic`);
  await shot(p, `${name}_classic_left`);
  await T.quick().click(); await p.waitForTimeout(2500);
  const on = await T.info(); r.tpLeft = on; A(on.active && on.drawn === 15 && on.slots === 15, `${name}: expected 15 sprites, got ${JSON.stringify(on)}`);
  A((await T.quick().getAttribute('aria-pressed')) === 'true', `${name}: toggle not pressed after enabling`);
  await shot(p, `${name}_tp_left`); await tapView(T, /Goal View: Right End/); await shot(p, `${name}_tp_right`); r.tpRight = await T.info(); A(r.tpRight.drawn === 15, `${name}: right end drew ${r.tpRight.drawn}`);
  await tapView(T, /Goal View: Top-Down/); const top = await T.info(); A(top.drawn === 0, `${name}: sprites visible in Top-Down`); await shot(p, `${name}_topdown`);
  const real = T.errs.filter((e) => !/ServiceWorker|MIME type/.test(e)); A(real.length === 0, `${name}: page errors ${real.slice(0, 2)}`);
  await T.ctx.close();
}

// ---- 2. playback with a carried ball, Save Image, recording stream (landscape)
{
  const T = await open({ width: 844, height: 390 }); const { p } = T; const r = (res.playback = {});
  await p.mouse.click(560, 195); await p.waitForTimeout(500);                                     // select #14 (Top-Down)
  await p.mouse.move(560, 195); await p.mouse.down(); await p.waitForTimeout(1200); await p.mouse.up(); await p.waitForTimeout(600);   // long-press: player sheet
  await p.getByRole('button', { name: 'Give Ball' }).click(); await p.waitForTimeout(600);
  await p.getByRole('button', { name: 'TOOLS' }).click(); await p.waitForTimeout(400);
  await p.getByRole('button', { name: 'DRAW ROUTE' }).click(); await p.waitForTimeout(500);
  await p.mouse.click(610, 140); await p.waitForTimeout(400); await p.mouse.click(660, 105); await p.waitForTimeout(400);
  await p.getByRole('button', { name: 'TOOLS' }).click(); await p.waitForTimeout(400);
  const v0 = await T.views(); r.ball0 = v0.ball[0]; A(v0.ball.length === 1 && !!v0.ball[0].attachedPlayerId && v0.ball[0].visible, 'ball not carried by #14 in the shell data');
  const carrier = v0.ball[0].attachedPlayerId; const p14 = (v) => v.players.find((x) => x.id === carrier);
  await tapView(T, /Goal View: Left End/); await p.locator('[data-action="tactical-player-quick"]').click(); await p.waitForTimeout(2500);
  const st = await T.info(); A(st.active && st.drawn === 15, `playback: sprites not drawn before play ${JSON.stringify(st)}`); A(st.balls === 1 && st.ballVisible, 'carried ball sprite not drawn');
  await shot(p, 'playback_before');
  await p.getByRole('button', { name: '▶ Play' }).click();
  const samples = [];
  for (let i = 0; i < 6; i++) { await p.waitForTimeout(450); const v = await T.views(); const info = await T.info(); samples.push({ x: p14(v).x, y: p14(v).y, drawn: info.drawn, ballVisible: info.ballVisible, bx: v.ball[0].worldX, by: v.ball[0].worldY, att: v.ball[0].attachedPlayerId }); if (i === 2) await shot(p, 'playback_mid'); }
  r.samples = samples; const moved = Math.hypot(samples[samples.length - 1].x - p14(v0).x, samples[samples.length - 1].y - p14(v0).y);
  A(moved > 3, `playback: #14 did not move in the shell data (${moved.toFixed(2)})`); A(samples.every((s) => s.drawn === 15), 'playback: sprite count changed while playing');
  A(samples.some((s) => s.ballVisible), 'playback: ball sprite not visible during play'); A(Math.hypot(samples[5].bx - samples[0].bx, samples[5].by - samples[0].by) > 2, 'playback: ball did not move with its carrier');
  await p.waitForTimeout(2500); await shot(p, 'playback_end');
  // Save Image with Tactical Player on (the app's own export path)
  await p.getByRole('button', { name: 'SHARE' }).click().catch(() => {}); await p.waitForTimeout(500);
  await p.getByRole('button', { name: 'Share board image' }).click(); await p.waitForTimeout(2500);
  const [dl] = await Promise.all([p.waitForEvent('download', { timeout: 20000 }).catch(() => null), p.getByRole('button', { name: 'Save Image' }).click()]);
  if (A(!!dl, 'Save Image produced no download')) { const f = (opt.shots || '.') + '/sequence_export_tp.png'; await dl.saveAs(f); r.exportBytes = fs.statSync(f).size; A(r.exportBytes > 20000, 'exported image too small'); }
  // recording stream carries the sprites
  await p.keyboard.press('Escape'); const rec = await p.evaluate(async () => { const canvas = document.querySelector('canvas'); const stream = canvas.captureStream(30); const v = document.createElement('video'); v.muted = true; v.playsInline = true; v.srcObject = stream; await v.play();
    await new Promise((r) => setTimeout(r, 800)); const c = document.createElement('canvas'); c.width = 160; c.height = 100; const g = c.getContext('2d'); g.drawImage(v, 0, 0, 160, 100); const d = g.getImageData(0, 0, 160, 100).data; const set = new Set(); for (let i = 0; i < d.length; i += 4) set.add((d[i] >> 4) * 256 + (d[i + 1] >> 4) * 16 + (d[i + 2] >> 4)); stream.getTracks().forEach((t) => t.stop());
    return { vw: v.videoWidth, colours: set.size, drawn: window.__tacticalPlayer.layer.drawn }; });
  r.recording = rec; A(rec.vw > 0 && rec.colours > 12 && rec.drawn > 0, `recording stream blank ${JSON.stringify(rec)}`);
  const real = T.errs.filter((e) => !/ServiceWorker|MIME type/.test(e)); A(real.length === 0, `playback: page errors ${real.slice(0, 2)}`);
  await T.ctx.close();
}

// ---- 3. lifecycle plateau: appearance and view switching
{
  const T = await open({ width: 844, height: 390 }); const { p } = T; const r = (res.lifecycle = { rounds: [] });
  await tapView(T, /Goal View: Left End/); await T.quick().click(); await p.waitForTimeout(2500);
  for (let i = 0; i < 12; i++) {
    await T.quick().click(); await p.waitForTimeout(250); await T.quick().click(); await p.waitForTimeout(500);
    await tapView(T, /Goal View: Top-Down/); await tapView(T, i % 2 ? /Goal View: Right End/ : /Goal View: Left End/);
    const s = await T.info(); r.rounds.push({ i, ...s });
  }
  const first = r.rounds[2], last = r.rounds[11]; A(last.overlays === 1, `lifecycle: ${last.overlays} overlays`); A(last.atlas <= first.atlas + 1 && last.shaders <= first.shaders + 1 && last.slots === 15 && last.stageChildren <= first.stageChildren, `lifecycle: resources grew ${JSON.stringify([first, last])}`);
  A(last.drawn === 15, 'lifecycle: sprites not drawn after cycling');
  // WebGL context loss and restore
  await p.evaluate(() => { const c = document.querySelector('canvas'); const gl = c.getContext('webgl2') || c.getContext('webgl'); window.__ext = gl.getExtension('WEBGL_lose_context'); window.__ext.loseContext(); }); await p.waitForTimeout(1500);
  await p.evaluate(() => window.__ext.restoreContext()); await p.waitForTimeout(5000);
  r.afterLoss = await T.info(); await shot(p, 'lifecycle_after_context_loss');
  if (r.afterLoss && r.afterLoss.drawn === 0) { await tapView(T, /Goal View: Top-Down/); await tapView(T, /Goal View: Left End/); await p.waitForTimeout(2500); r.afterLossReentered = await T.info(); }
  const fin = r.afterLossReentered || r.afterLoss; A(fin && fin.drawn === 15 && fin.overlays === 1, `context loss: did not recover ${JSON.stringify([r.afterLoss, r.afterLossReentered])}`);
  const real = T.errs.filter((e) => !/ServiceWorker|MIME type|WebGL|context/i.test(e)); A(real.length === 0, `lifecycle: page errors ${real.slice(0, 2)}`);
  await T.ctx.close();
}

// ---- 4. asset failure: falls back to Classic Goal View, nothing breaks
{
  const T = await open({ width: 844, height: 390 }, { blockAssets: true }); const { p } = T; const r = (res.fallback = {});
  await tapView(T, /Goal View: Left End/); await T.quick().click(); await p.waitForTimeout(3500);
  const s = await T.info(); r.info = s; A(s.status === 'unavailable' && s.drawn === 0, `fallback: expected unavailable, got ${JSON.stringify(s)}`);
  await shot(p, 'fallback_classic_visible'); const g = await T.label(); A(/Left End/.test(g), 'fallback: Goal View left');
  await tapView(T, /Goal View: Top-Down/); await tapView(T, /Goal View: Right End/); A((await p.locator('canvas').count()) === 1, 'fallback: canvas missing');
  await T.ctx.close();
}
res.fails = fails; if (opt.out) fs.writeFileSync(opt.out, JSON.stringify(res, null, 1)); console.log(JSON.stringify(res, null, 1).slice(0, 6000)); await b.close(); process.exit(fails.length ? 1 : 0);
