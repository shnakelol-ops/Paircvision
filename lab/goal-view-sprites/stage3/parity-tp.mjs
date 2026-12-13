// Tactical Player feature-parity checks on the real /vision-board page (dev server with VITE_GOAL_VIEW_PLAYERS=true).
// Usage: node parity-tp.mjs [baseUrl] [--out=result.json] [--shots=dir]. Headless SwiftShader: correctness evidence only.
import { createRequire } from 'module'; import fs from 'fs';
const args = process.argv.slice(2).filter((a) => !a.startsWith('--')); const opt = Object.fromEntries(process.argv.slice(2).filter((a) => a.startsWith('--')).map((a) => a.slice(2).split('=')));
const BASE = args[0] || 'http://127.0.0.1:5173'; if (opt.shots) fs.mkdirSync(opt.shots, { recursive: true });
const { chromium } = createRequire((process.env.PLAYWRIGHT_DIR || process.cwd()) + '/')('playwright');
const b = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const p = await b.newPage({ viewport: { width: 1280, height: 800 } });
const errs = []; p.on('pageerror', (e) => errs.push(String(e.message)));
await p.goto(BASE + '/vision-board', { waitUntil: 'load' }); await p.waitForTimeout(7000);
const nn = p.getByText('Not now'); if (await nn.count()) await nn.first().click().catch(() => {});
const fails = [], res = {}; const A = (ok, m) => { if (!ok) fails.push(m); return ok; };
let n = 0; const shot = async (tag) => { const buf = await p.screenshot(); if (opt.shots) fs.writeFileSync(`${opt.shots}/${String(++n).padStart(2, '0')}_${tag}.png`, buf); return buf; };
const viewBtn = () => p.locator('[data-experimental="goal-view-quick-toggle"]'); const label = () => viewBtn().getAttribute('aria-label');
for (let i = 0; i < 4 && !/^Goal View: Left End/.test(await label()); i++) { await viewBtn().click(); await p.waitForTimeout(250); }
await p.evaluate(() => window.__tacticalPlayer.controller.setPrefs({ appearance: 'tacticalPlayer', size: 'normal', labels: true, arrows: true })); await p.waitForTimeout(3500);
// helpers run in page
const info = () => p.evaluate(() => { const T = window.__tacticalPlayer, l = T.layer, S = T.surface; const views = S.getPlayerViews(); const slots = [...l.slots.entries()]; const vis = views.filter((v) => v.visible);
  return { views: views.length, visibleViews: vis.length, slots: slots.length, drawn: l.drawn, labels: slots.filter(([, s]) => s.label && s.label.visible).map(([id, s]) => [id, s.labelText]), viewLabels: views.map((v) => [v.id, v.label]), balls: S.getBallViews().map((v) => ({ id: v.id, type: v.type, att: v.attachedPlayerId, free: v.isFree, vis: v.visible })), ballSprites: l.ballSprites.size, shaders: l.shaderCount }; });
const settle = (ms = 900) => p.waitForTimeout(ms);

// P1 full 15v15 (BLUE default + RED), then reduced numbers
await p.evaluate(() => { const S = window.__tacticalPlayer.surface; for (let i = 0; i < 15; i++) S.addTacticalPlayer('RED'); }); await settle(1500);
let r = await info(); res.full = { views: r.views, slots: r.slots, drawn: r.drawn }; A(r.views >= 30 && r.slots === r.views, `full board: views ${r.views} slots ${r.slots}`); A(r.drawn === r.visibleViews, `drawn ${r.drawn} != visible ${r.visibleViews}`); await shot('full15v15');
await p.evaluate(() => { const S = window.__tacticalPlayer.surface; for (let i = 0; i < 9; i++) { S.removeTacticalPlayer('RED'); S.removeTacticalPlayer('BLUE'); } }); await settle(1200);
r = await info(); res.reduced = { views: r.views, slots: r.slots, drawn: r.drawn }; A(r.slots === r.views && r.views < 30, `reduced numbers: views ${r.views} slots ${r.slots}`); A(r.drawn === r.visibleViews, 'reduced: drawn != visible'); await shot('reduced');

// P2 kits: GK override (number 1 keeps its kit), different colours + hoops; colour reaches the sprite
const kitProbe = async (id) => p.evaluate((id) => { const l = window.__tacticalPlayer.layer, m = l.slots.get(id).mesh; const bd = m.getBounds(), cr = document.querySelector('canvas').getBoundingClientRect(); return { x: bd.x + cr.x, y: bd.y + cr.y, w: bd.width, h: bd.height }; }, id);
const nearest = async (buf, box, rgb) => p.evaluate(async ({ url, box, rgb }) => { const im = new Image(); im.src = url; await im.decode(); const c = document.createElement('canvas'); c.width = im.width; c.height = im.height; const g = c.getContext('2d'); g.drawImage(im, 0, 0); const x0 = Math.max(0, Math.floor(box.x)), y0 = Math.max(0, Math.floor(box.y)), w = Math.min(im.width - x0, Math.ceil(box.w)), h = Math.min(im.height - y0, Math.ceil(box.h)); if (w <= 0 || h <= 0) return 0;
  const hsv = (r, g2, b2) => { r /= 255; g2 /= 255; b2 /= 255; const mx = Math.max(r, g2, b2), mn = Math.min(r, g2, b2), d = mx - mn; let hh = 0; if (d) { if (mx === r) hh = ((g2 - b2) / d) % 6; else if (mx === g2) hh = (b2 - r) / d + 2; else hh = (r - g2) / d + 4; hh *= 60; if (hh < 0) hh += 360; } return { h: hh, s: mx ? d / mx : 0, v: mx }; };
  const k = hsv(rgb[0], rgb[1], rgb[2]); const d = g.getImageData(x0, y0, w, h).data; let hit = 0, tot = 0;
  for (let i = 0; i < d.length; i += 4) { const q = hsv(d[i], d[i + 1], d[i + 2]); tot++; if (k.s < 0.25 || k.v < 0.3) { if (k.v < 0.4 ? q.v < 0.25 : q.v > 0.8 && q.s < 0.25) hit++; } else { const dh = Math.min(Math.abs(q.h - k.h), 360 - Math.abs(q.h - k.h)); if (q.s > 0.4 && q.v > 0.25 && dh < 22) hit++; } }
  return +(hit / tot).toFixed(3); }, { url: 'data:image/png;base64,' + buf.toString('base64'), box, rgb });
const ids = await p.evaluate(() => window.__tacticalPlayer.surface.getPlayerViews().map((v) => ({ id: v.id, n: v.number, team: v.team, gk: v.isGoalkeeper })));
const red = ids.find((v) => v.team === 'RED' && !v.gk), blue = ids.find((v) => v.team === 'BLUE' && !v.gk && v.n === 6) || ids.find((v) => v.team === 'BLUE' && !v.gk);
const kits = [[red.id, 'yellow', 'hoops', 'black', [0xfa, 0xcc, 0x15]], [blue.id, 'green', 'plain', 'white', [0x16, 0xa3, 0x4a]]]; res.kits = [];
for (const [id, base, pat, patc, rgb] of kits) { await p.evaluate(([id, base, pat, patc]) => window.__tacticalPlayer.surface.patchTacticalPlayer(id, { kitBaseColor: base, kitPattern: pat, kitPatternColor: patc }), [id, base, pat, patc]); }
await settle(1500); const kb = await shot('kits');
for (const [id, base, pat, , rgb] of kits) { const box = await kitProbe(id); const d = await nearest(kb, box, rgb); res.kits.push({ id, base, pat, matchFraction: d }); A(d >= 0.05, `kit ${base}/${pat}: only ${d} of the sprite matches the kit colour`); }
const gk = ids.find((v) => v.gk); const gkv = await p.evaluate((id) => window.__tacticalPlayer.surface.getPlayerViews().find((v) => v.id === id), gk.id); const gkBox = await kitProbe(gk.id); const gkD = await nearest(kb, gkBox, [(gkv.kitBaseColorNumeric >> 16) & 255, (gkv.kitBaseColorNumeric >> 8) & 255, gkv.kitBaseColorNumeric & 255]); res.gk = { kit: gkv.kitBaseColor, matchFraction: gkD }; A(gkD >= 0.05, `GK kit colour ${gkv.kitBaseColor} not on the GK sprite (match ${gkD})`);
// unmasked pattern falls back to plain without error
await p.evaluate((id) => window.__tacticalPlayer.surface.patchTacticalPlayer(id, { kitPattern: 'stripes' }), blue.id); await settle(1200); A((await info()).drawn === (await info()).visibleViews, 'stripes (unmasked pattern) player not drawn');

// P3 labels: number -> initials -> name through Slate's resolver; sprite labels mirror it exactly
res.labels = {};
for (const mode of ['initials', 'name', 'number']) { await p.evaluate(([id, mode]) => window.__tacticalPlayer.surface.patchTacticalPlayer(id, { labelMode: mode, initials: 'AB', name: 'Murphy' }), [blue.id, mode]); await settle(900); r = await info(); const sp = Object.fromEntries(r.labels), vw = Object.fromEntries(r.viewLabels); res.labels[mode] = { slate: vw[blue.id], sprite: sp[blue.id] }; A(sp[blue.id] === vw[blue.id], `label mode ${mode}: sprite "${sp[blue.id]}" != Slate "${vw[blue.id]}"`); }
await p.evaluate(() => window.__tacticalPlayer.controller.setPrefs({ labels: false })); await settle(700); r = await info(); A(r.labels.length === 0, 'labels not hidden by Player Labels Off'); await p.evaluate(() => window.__tacticalPlayer.controller.setPrefs({ labels: true })); await settle(700);

// P4 balls: free ball, then attached to a player (real Ball tool tap in Top-Down), carry offset follows the holder
await p.evaluate(() => window.__tacticalPlayer.surface.setItems([{ id: 'ball-1', type: 'football', x: 50, y: 50 }])); await settle(1800);
r = await info(); res.freeBall = { balls: r.balls, sprites: r.ballSprites }; A(r.balls.length === 1 && r.balls[0].free, `free ball not on the board (${JSON.stringify(r.balls)})`); A(r.ballSprites === 1, `free ball sprites ${r.ballSprites}`); await shot('freeball');
const bl = await p.evaluate(() => { const sp = [...window.__tacticalPlayer.layer.ballSprites.values()][0]; const bd = sp.getBounds(); return { w: bd.width, vis: sp.visible }; }); A(bl.vis && bl.w >= 6 && bl.w < 60, `ball billboard size ${Math.round(bl.w)}px`); res.ballPx = Math.round(bl.w);
for (let i = 0; i < 4 && !/^Goal View: Top-Down/.test(await label()); i++) { await viewBtn().click(); await p.waitForTimeout(250); }
await p.locator('button[aria-label="Open phases"]').click(); await p.waitForTimeout(400); await p.getByRole('button', { name: 'Ball', exact: true }).click(); await p.waitForTimeout(200);
const holder = await p.evaluate(() => { const T = window.__tacticalPlayer, t = T.surface.getExperimentalRenderTargets(); const v = T.surface.getPlayerViews().find((x) => x.team === 'BLUE' && !x.isGoalkeeper && x.visible); const node = t.playersLayer.children.find((c) => Math.abs(c.position.x - v.worldX) < 0.01 && Math.abs(c.position.y - v.worldY) < 0.01) || null; const g = node ? node.getGlobalPosition() : null; return { id: v.id, g: g && { x: g.x, y: g.y }, n: t.playersLayer.children.length }; });
res.holder = holder;
if (A(!!holder.g, 'could not find the holder token node to tap')) {
  const canvasBox = await p.evaluate(() => { const r = document.querySelector('canvas').getBoundingClientRect(); return { x: r.x, y: r.y }; }); await p.mouse.click(canvasBox.x + holder.g.x, canvasBox.y + holder.g.y); await p.waitForTimeout(900);
}
await p.keyboard.press('Escape'); for (let i = 0; i < 4 && !/^Goal View: Left End/.test(await label()); i++) { await viewBtn().click(); await p.waitForTimeout(250); } await settle(1800);
r = await info(); res.attachedBall = { balls: r.balls, sprites: r.ballSprites }; A(r.balls[0] && r.balls[0].att === holder.id, `ball not attached to the tapped player (${JSON.stringify(r.balls)})`); A(r.ballSprites === 1, 'attached ball sprite missing');
const near = await p.evaluate((id) => { const l = window.__tacticalPlayer.layer; const sp = [...l.ballSprites.values()][0].getBounds(), pm = l.slots.get(id).mesh.getBounds(); const dx = (sp.x + sp.width / 2) - (pm.x + pm.width / 2), dy = (sp.y + sp.height / 2) - (pm.y + pm.height); return { dist: Math.hypot(dx, dy), playerH: pm.height }; }, holder.id); res.attachedBallDistance = { px: Math.round(near.dist), playerH: Math.round(near.playerH) }; A(near.dist < near.playerH * 2, `attached ball ${Math.round(near.dist)}px from its holder (player height ${Math.round(near.playerH)}px)`); await shot('attached-ball');

// P5 items (cones, mannequin) remain on the board under the sprites; hide list is exactly players+ball
const hide = await p.evaluate(() => { const T = window.__tacticalPlayer, t = T.surface.getExperimentalRenderTargets(); const h = T.controller.overlay.hideDuringTexturePass(); return { n: h.length, players: h.includes(t.playersLayer), ball: h.includes(t.ballLayer), items: h.includes(t.itemsLayer) }; }); res.hide = hide; A(hide.n === 2 && hide.players && hide.ball && !hide.items, 'overlay hides more than players + ball');
const before = await shot('no-items');
await p.evaluate(() => window.__tacticalPlayer.surface.setItems([{ id: 'c1', type: 'cone', x: 45, y: 50 }, { id: 'c2', type: 'cone', x: 55, y: 50 }, { id: 'm1', type: 'mannequin', x: 50, y: 62 }])); await settle(1200); const withItems = await shot('cones-mannequin');
res.itemsChanged = Buffer.compare(before, withItems) !== 0; A(res.itemsChanged, 'cones/mannequin made no difference to the frame');

// P6 movement arrows: store/board state unchanged by the toggle; frame changes
const state0 = await p.evaluate(() => JSON.stringify(window.__tacticalPlayer.surface.exportBoardState()));
await p.evaluate(() => window.__tacticalPlayer.controller.setPrefs({ arrows: false })); await settle(900); const arrowsOff = await shot('arrows-off'); const hiddenFlag = await p.evaluate(() => window.__tacticalPlayer.surface.getMovementArrowsVisible());
await p.evaluate(() => window.__tacticalPlayer.controller.setPrefs({ arrows: true })); await settle(900); const shownFlag = await p.evaluate(() => window.__tacticalPlayer.surface.getMovementArrowsVisible()); const state1 = await p.evaluate(() => JSON.stringify(window.__tacticalPlayer.surface.exportBoardState()));
res.arrows = { hiddenFlag, shownFlag, boardStateIdentical: state0 === state1 }; A(hiddenFlag === false && shownFlag === true, 'arrow visibility flag not driven by the setting'); A(state0 === state1, 'saved board state changed by the arrows toggle');

// P7 existing saved board round-trip: export -> import keeps sprites in step
const exported = await p.evaluate(() => window.__tacticalPlayer.surface.exportBoardState()); await p.evaluate((st) => window.__tacticalPlayer.surface.importBoardState(st), exported); await settle(1500); r = await info(); res.reimport = { views: r.views, slots: r.slots, drawn: r.drawn }; A(r.slots === r.views && r.drawn === r.visibleViews, 'sprites out of step after importBoardState');
// P8 sizes change the drawn height
const hOf = async () => p.evaluate(() => { const T = window.__tacticalPlayer; const v = T.surface.getPlayerViews().find((x) => x.team === 'RED' && !x.isGoalkeeper && x.visible); return T.layer.slots.get(v.id).mesh.getBounds().height; }); res.sizes = {};
for (const s of ['small', 'normal', 'large']) { await p.evaluate((s) => window.__tacticalPlayer.controller.setPrefs({ size: s }), s); await settle(700); res.sizes[s] = Math.round(await hOf()); }
A(res.sizes.small < res.sizes.normal && res.sizes.normal < res.sizes.large, `sizes not increasing ${JSON.stringify(res.sizes)}`); res.sizeRatios = { normalOverSmall: +(res.sizes.normal / res.sizes.small).toFixed(2), largeOverNormal: +(res.sizes.large / res.sizes.normal).toFixed(2) };
const real = errs.filter((e) => !/ServiceWorker|MIME type/.test(e)); A(real.length === 0, 'page errors: ' + [...new Set(real)].slice(0, 3).join(' | '));
res.fails = fails; if (opt.out) fs.writeFileSync(opt.out, JSON.stringify(res, null, 1)); console.log(JSON.stringify({ ...res, fails }, null, 1)); await b.close(); process.exit(fails.length ? 1 : 0);
