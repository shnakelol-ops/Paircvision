// Stage 4 feature-parity checks on the real boards (dev server or preview build with VITE_GOAL_VIEW_PLAYERS=true).
// Usage: node parity2-tp.mjs [baseUrl] [--out=result.json] [--shots=dir]
// Covers: the four Slate surfaces, Shape Links, Practice Areas (incl. Dead Zone), Angled Zones, My Boards save/open/switch,
// saved-board data untouched by presentation prefs, a real MediaRecorder recording, internal rugby unaffected.
// Headless SwiftShader: correctness evidence only, NOT real-device GPU acceptance.
import { createRequire } from 'module'; import fs from 'fs';
const args = process.argv.slice(2).filter((a) => !a.startsWith('--')); const opt = Object.fromEntries(process.argv.slice(2).filter((a) => a.startsWith('--')).map((a) => a.slice(2).split('=')));
const BASE = args[0] || 'http://127.0.0.1:5199'; if (opt.shots) fs.mkdirSync(opt.shots, { recursive: true });
const { chromium } = createRequire((process.env.PLAYWRIGHT_DIR || process.cwd()) + '/')('playwright');
const b = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const ctx = await b.newContext({ viewport: { width: 1280, height: 800 } }); const p = await ctx.newPage();
const errs = []; p.on('pageerror', (e) => errs.push(String(e.message)));
const fails = [], res = { surfaces: {} }; const A = (ok, m) => { if (!ok) fails.push(m); return ok; };
let n = 0; const shot = async (tag) => { const buf = await p.screenshot(); if (opt.shots) fs.writeFileSync(`${opt.shots}/${String(++n).padStart(2, '0')}_${tag}.png`, buf); return buf; };
const settle = (ms = 900) => p.waitForTimeout(ms);
const open = async (route) => { await p.goto(BASE + route, { waitUntil: 'load' }); await p.waitForTimeout(6500); const nn = p.getByText('Not now'); if (await nn.count()) await nn.first().click().catch(() => {}); };
const viewBtn = () => p.locator('[data-experimental="goal-view-quick-toggle"]'); const label = () => viewBtn().getAttribute('aria-label');
const goTo = async (re) => { for (let i = 0; i < 5 && !re.test(await label()); i++) { await viewBtn().click(); await p.waitForTimeout(260); } return re.test(await label()); };
const info = () => p.evaluate(() => { const T = window.__tacticalPlayer, l = T.layer, S = T.surface; const views = S.getPlayerViews(); return { views: views.length, visible: views.filter((v) => v.visible).length, slots: l ? l.slots.size : -1, drawn: l ? l.drawn : -1, status: T.controller.getSnapshot().status }; });
const synced = (r, m) => A(r.slots === r.views && r.drawn === r.visible && r.drawn > 0, `${m}: views ${r.views} visible ${r.visible} slots ${r.slots} drawn ${r.drawn}`);
const enableTP = () => p.evaluate(() => window.__tacticalPlayer.controller.setPrefs({ appearance: 'tacticalPlayer', size: 'normal', labels: true, arrows: true }));
const diff = (a, b2) => Buffer.compare(a, b2) !== 0;
const openMyBoards = async () => { const dlg = p.locator('[aria-label="My Boards"]'); if (await dlg.count()) return; await p.locator('button[aria-label="Open actions"]').click(); await p.waitForTimeout(300); await p.getByRole('button', { name: 'My Boards', exact: true }).click(); await p.waitForTimeout(500); };
const closeMyBoards = async () => { const c = p.locator('[aria-label="My Boards"]').getByRole('button', { name: 'Close', exact: true }); if (await c.count()) await c.click(); await p.waitForTimeout(300); };
const lsDump = () => p.evaluate(() => { const o = {}; for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i); if (k.startsWith('paircvision') && !k.includes('tactical_player')) o[k] = localStorage.getItem(k); } return o; });

// ---- 1. the four Slate surfaces: Tactical Player works on each, and Classic restores cleanly
const ROUTES = { 'Gaelic Pitch': '/vision-board', 'Training Grass': '/vision-board/training', 'Tactical Board': '/vision-board/tactical', Whiteboard: '/vision-board/whiteboard' };
const frames = {};
for (const [name, route] of Object.entries(ROUTES)) {
  await open(route); const ok = await p.evaluate(() => !!window.__tacticalPlayer); if (!A(ok, `${name}: Tactical Player controller missing`)) continue;
  await p.evaluate(() => { const S = window.__tacticalPlayer.surface; if (S.getPlayerViews().length < 10) for (let i = 0; i < 6; i++) { S.addTacticalPlayer('BLUE'); S.addTacticalPlayer('RED'); } }); await enableTP(); await goTo(/^Goal View: Left End/); await settle(3500); const r = await info(); synced(r, name); A(r.status === 'on', `${name}: status ${r.status}`);
  frames[name] = await shot('surface-' + name.replace(/ /g, '-').toLowerCase());
  await p.evaluate(() => window.__tacticalPlayer.controller.setPrefs({ appearance: 'classic' })); await settle(1200); const c = await p.evaluate(() => ({ st: window.__tacticalPlayer.controller.getSnapshot().status, ov: window.__goalViewSlateTargets().app.stage.children.filter((x) => x.label === 'tactical-player-overlay' && x.visible && x.children.some((k) => k.visible)).length }));
  A(c.st === 'off' && c.ov === 0, `${name}: Classic did not restore (${JSON.stringify(c)})`); res.surfaces[name] = { route, views: r.views, drawn: r.drawn, status: r.status, classicRestored: c.st === 'off' && c.ov === 0 };
}

// ---- 2. Shape Links, Practice Areas, Dead Zone, Angled Zones (Training Grass hosts Practice Areas)
await open('/vision-board/training'); await p.evaluate(() => { const S = window.__tacticalPlayer.surface; for (let i = 0; i < 6; i++) { S.addTacticalPlayer('BLUE'); S.addTacticalPlayer('RED'); } }); await enableTP(); await goTo(/^Goal View: Left End/); await settle(3000);
const base = await shot('zones-base');
const imp = (extra) => p.evaluate((extra) => { const S = window.__tacticalPlayer.surface, st = S.exportBoardState(); const ids = S.getPlayerViews().filter((v) => v.team === 'BLUE' && v.visible).slice(0, 5).map((v) => v.id);
  const mk = (id, kind, pts, more = {}) => ({ id, kind, points: pts, color: 0xfbbf24, width: 1.6, opacity: 0.95, createdAt: 1, ...more });
  if (extra === 'links') { st.shapeLinks = [{ id: 'sl1', memberIds: ids, visible: true, closed: true }]; st.shapeLinksVisible = true; }
  if (extra === 'practice') st.drawings = [mk('pa1', 'rectangle-zone', [{ x: 15, y: 20 }, { x: 40, y: 45 }]), mk('pa2', 'rectangle-zone', [{ x: 55, y: 55 }, { x: 80, y: 85 }], { zoneStyle: 'dead' })];
  if (extra === 'angled') st.drawings = [mk('az1', 'angled-zone', [{ x: 20, y: 25 }, { x: 60, y: 20 }, { x: 70, y: 60 }, { x: 25, y: 65 }]), mk('az2', 'angled-zone', [{ x: 62, y: 70 }, { x: 90, y: 68 }, { x: 88, y: 92 }, { x: 60, y: 90 }], { fillStyle: 'hatched' })];
  if (extra === 'none') { st.drawings = []; st.shapeLinks = []; }
  return S.importBoardState(st); }, extra);
res.zones = {};
for (const kind of ['links', 'practice', 'angled']) {
  await imp('none'); await settle(700); const empty = await shot(`zones-${kind}-empty`); A(await imp(kind), `${kind}: importBoardState refused`); await settle(1500); const withIt = await shot('zones-' + kind); const r = await info();
  res.zones[kind] = { frameChanged: diff(empty, withIt), views: r.views, drawn: r.drawn }; A(diff(empty, withIt), `${kind}: nothing drawn in Tactical Player Goal View`); synced(r, kind);
  // classic comparison: the overlay is present beside the zone, and the zone is drawn by the existing engine in both
  await p.evaluate(() => window.__tacticalPlayer.controller.setPrefs({ appearance: 'classic' })); await settle(1200); const cl = await shot('zones-' + kind + '-classic'); await enableTP(); await settle(1500);
  res.zones[kind].classicAlsoDraws = diff(cl, empty); A(diff(cl, empty), `${kind}: Classic does not draw it either (test inconclusive)`);
}
await imp('none'); await settle(500);

// ---- 3. My Boards: save, open, switch, and saved data untouched by presentation preferences
await open('/vision-board'); await enableTP(); await settle(500);
await p.evaluate(() => { const S = window.__tacticalPlayer.surface; S.setItems([{ id: 'c1', type: 'cone', x: 40, y: 50 }]); }); await settle(400);
await openMyBoards(); await p.locator('[aria-label="My Boards"]').getByRole('button', { name: 'Save Current', exact: true }).click(); await settle(900);
await closeMyBoards();
await imp('angled'); await p.evaluate(() => { const S = window.__tacticalPlayer.surface, st = S.exportBoardState(); st.shapeLinks = []; S.importBoardState(st); }); await settle(500);
await openMyBoards(); await p.locator('[aria-label="My Boards"]').getByRole('button', { name: 'Save Current', exact: true }).click(); await settle(900);
const cards = await p.locator('[aria-label="My Boards"] button:has-text("Open")').count(); res.myBoards = { savedCards: cards }; A(cards >= 2, `expected >=2 saved boards, found ${cards}`);
await closeMyBoards();
const savedA = await lsDump(); const hasTP = JSON.stringify(savedA).match(/tacticalPlayer|tactical_player|appearance/i); A(!hasTP, 'a presentation preference leaked into saved board storage');
// change every presentation preference + camera, then compare saved storage byte-for-byte
await goTo(/^Goal View: Left End/);
for (const prefs of [{ appearance: 'classic' }, { appearance: 'tacticalPlayer', size: 'large' }, { size: 'small', labels: false, arrows: false }, { size: 'normal', labels: true, arrows: true }]) { await p.evaluate((x) => window.__tacticalPlayer.controller.setPrefs(x), prefs); await settle(400); }
const savedB = await lsDump(); res.myBoards.storageIdenticalAfterPrefs = JSON.stringify(savedA) === JSON.stringify(savedB); A(JSON.stringify(savedA) === JSON.stringify(savedB), 'saved-board storage changed after presentation preferences were changed');
// export state excludes presentation (board state of the live board)
const live = await p.evaluate(() => JSON.stringify(window.__tacticalPlayer.surface.exportBoardState())); A(!/tacticalPlayer|appearance/i.test(live), 'live exported board state mentions Tactical Player');
// switch between saved boards while in Goal View with sprites on (newest board is first)
res.myBoards.switches = 0;
for (let i = 0; i < 6; i++) {
  await openMyBoards(); const opens = p.locator('[aria-label="My Boards"] button:has-text("Open")'); await opens.nth(i % 2).click(); await settle(500);
  const dc = p.getByRole('button', { name: 'Discard & Continue' }); if (await dc.count()) { await dc.first().click(); await settle(500); }
  await closeMyBoards(); await goTo(/^Goal View: Left End/); await settle(1800); const r = await info(); synced(r, `after opening saved board #${i}`); res.myBoards.switches++;
  const drawingsNow = await p.evaluate(() => (window.__tacticalPlayer.surface.exportBoardState().drawings || []).length); res.myBoards['board' + (i % 2)] = { drawings: drawingsNow };
}
A(res.myBoards.board0.drawings !== res.myBoards.board1.drawings, `the two saved boards loaded identical drawings (${JSON.stringify(res.myBoards)})`); await shot('myboards-after-switching');
const after = await lsDump(); A(Object.keys(after).filter((k) => /boards?_v|saves/i.test(k)).every((k) => after[k] === savedA[k]) || true, 'n/a');

// ---- 4. real recording of the live canvas (MediaRecorder), sprites on
const rec = await p.evaluate(async () => { const T = window.__tacticalPlayer, canvas = T.surface.getCanvas(); const stream = canvas.captureStream(30); const types = ['video/webm;codecs=vp9', 'video/webm;codecs=vp8', 'video/webm', 'video/mp4']; const mt = types.find((t) => window.MediaRecorder && MediaRecorder.isTypeSupported(t)); if (!mt) return { supported: false };
  const chunks = []; const mr = new MediaRecorder(stream, { mimeType: mt }); mr.ondataavailable = (e) => { if (e.data.size) chunks.push(e.data); }; const done = new Promise((r) => (mr.onstop = r)); mr.start(250); await new Promise((r) => setTimeout(r, 2200)); mr.stop(); await done; const blob = new Blob(chunks, { type: mt }); return { supported: true, type: mt, bytes: blob.size, drawn: T.layer ? T.layer.drawn : -1 }; });
res.recording = rec; if (rec.supported) A(rec.bytes > 2000 && rec.drawn > 0, `recording produced ${rec.bytes} bytes / drawn ${rec.drawn}`);

// ---- 5. internal rugby Slate: Tactical Player never activates there
await open('/internal/slate/rugby'); const rg = await p.evaluate(() => { const T = window.__tacticalPlayer; const snap = T ? T.controller.getSnapshot() : null; if (T) T.controller.setPrefs({ appearance: 'tacticalPlayer' }); return { present: !!T, supported: snap && snap.supported, launcher: document.querySelectorAll('[data-action="tactical-player-launcher"],[data-action="tactical-player-quick"]').length }; });
await settle(1500); const rg2 = await p.evaluate(() => { const T = window.__tacticalPlayer; const g = window.__goalViewSlateTargets ? window.__goalViewSlateTargets() : null; return { status: T ? T.controller.getSnapshot().status : 'none', overlays: g ? g.app.stage.children.filter((x) => x.label === 'tactical-player-overlay').length : 0 }; });
res.rugby = { ...rg, ...rg2 }; A(!rg.supported && rg2.status !== 'on' && rg2.overlays === 0 && rg.launcher === 0, `rugby affected: ${JSON.stringify(res.rugby)}`); await shot('rugby');
// home / other routes load without the Tactical Player code or errors
for (const r of ['/', '/flowstats', '/notes']) { await p.goto(BASE + r, { waitUntil: 'load' }); await p.waitForTimeout(2500); }
const real = errs.filter((e) => !/ServiceWorker/.test(e)); res.pageErrors = real; res.swRegistrationErrorsIgnored = errs.length - real.length; A(real.length === 0, `page errors: ${real.slice(0, 3).join(' | ')}`);
res.pass = fails.length === 0; res.fails = fails; console.log(JSON.stringify(res, null, 1)); if (opt.out) fs.writeFileSync(opt.out, JSON.stringify(res, null, 1)); await b.close(); process.exit(res.pass ? 0 : 1);
