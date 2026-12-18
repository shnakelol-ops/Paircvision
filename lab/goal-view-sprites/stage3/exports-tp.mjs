// Tactical Player export validation on the real page: PNG export, recording stream and quick thumbnail must
// reflect size, labels, arrows and camera. Needs the dev server with VITE_GOAL_VIEW_PLAYERS=true.
// Usage: node exports-tp.mjs [baseUrl] [--out=result.json] [--shots=dir]
import { createRequire } from 'module'; import fs from 'fs';
const args = process.argv.slice(2).filter((a) => !a.startsWith('--')); const opt = Object.fromEntries(process.argv.slice(2).filter((a) => a.startsWith('--')).map((a) => a.slice(2).split('=')));
const BASE = args[0] || 'http://127.0.0.1:5173'; if (opt.shots) fs.mkdirSync(opt.shots, { recursive: true });
const { chromium } = createRequire((process.env.PLAYWRIGHT_DIR || process.cwd()) + '/')('playwright');
const b = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const p = await b.newPage({ viewport: { width: 1280, height: 800 } });
const errs = []; p.on('pageerror', (e) => errs.push(String(e.message)));
await p.goto(BASE + '/vision-board', { waitUntil: 'load' }); await p.waitForTimeout(7000);
const nn = p.getByText('Not now'); if (await nn.count()) await nn.first().click().catch(() => {});
const fails = [], res = { exports: {} }; const A = (ok, m) => { if (!ok) fails.push(m); return ok; };
const viewBtn = () => p.locator('[data-experimental="goal-view-quick-toggle"]'), label = () => viewBtn().getAttribute('aria-label');
const goTo = async (re) => { for (let i = 0; i < 4 && !re.test(await label()); i++) { await viewBtn().click(); await p.waitForTimeout(250); } };
const drag = async (x0, y0, x1, y1) => { await p.mouse.move(x0, y0); await p.mouse.down(); await p.mouse.move((x0 + x1) / 2, (y0 + y1) / 2, { steps: 6 }); await p.mouse.move(x1, y1, { steps: 6 }); await p.mouse.up(); await p.waitForTimeout(250); };
// real drawings on the real surface: a straight arrow, a curved arrow and a plain line (imported into the exported board)
await p.evaluate(() => { const S = window.__tacticalPlayer.surface, st = S.exportBoardState(); const mk = (id, kind, pts) => ({ id, kind, points: pts, color: 0xfbbf24, width: 1.6, opacity: 0.95, createdAt: 1 });
  st.drawings = [mk('d1', 'straight-arrow', [{ x: 25, y: 75 }, { x: 65, y: 35 }]), mk('d2', 'curved-arrow', [{ x: 30, y: 45 }, { x: 50, y: 38 }, { x: 70, y: 48 }]), mk('d3', 'plain-line', [{ x: 20, y: 90 }, { x: 80, y: 90 }])]; S.importBoardState(st); });
await p.waitForTimeout(800);
await goTo(/^Goal View: Left End/);
// drive the real UI: Actions -> Player Tokens -> Tactical Player
await p.locator('button[aria-label="Open actions"]').click(); await p.waitForTimeout(400); await p.getByRole('button', { name: /Player Tokens/ }).click(); await p.waitForTimeout(300);
await p.locator('[data-action="tactical-player-launcher"]').click(); await p.waitForTimeout(300); await p.locator('[data-action="tp-tactical"]').click(); await p.waitForTimeout(2500);
if (opt.shots) fs.writeFileSync(opt.shots + '/00_menu.png', await p.screenshot());
await p.keyboard.press('Escape'); await p.mouse.click(5, 400).catch(() => {}); await p.waitForTimeout(300);
const openPanel = async (want) => { await p.locator('button[aria-label="Open actions"]').click().catch(() => {}); await p.waitForTimeout(400);
  for (let i = 0; i < 3 && !(await p.locator(want).count()); i++) { if (!(await p.locator('[data-action="tactical-player-launcher"]').count())) await p.getByRole('button', { name: /Player Tokens/ }).click(); else await p.locator('[data-action="tactical-player-launcher"]').click(); await p.waitForTimeout(300); } };
const exp = async (tag) => p.evaluate(async (tag) => { const T = window.__tacticalPlayer; await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))); const c = T.surface.exportImageCanvas(); if (!c) return null; const url = c.toDataURL('image/png'); let h = 0; for (let i = 0; i < url.length; i += 97) h = (h * 33 + url.charCodeAt(i)) | 0; const g = document.createElement('canvas'); g.width = 160; g.height = 100; const x = g.getContext('2d'); x.drawImage(c, 0, 0, 160, 100); const d = x.getImageData(0, 0, 160, 100).data; const s = new Set(); for (let i = 0; i < d.length; i += 4) s.add((d[i] >> 4) << 8 | (d[i + 1] >> 4) << 4 | d[i + 2] >> 4); return { tag, w: c.width, h: c.height, hash: h, colours: s.size, url: url.length > 0 ? url : '' }; }, tag);
const save = async (tag, r) => { if (opt.shots && r) fs.writeFileSync(`${opt.shots}/${tag}.png`, Buffer.from(r.url.split(',')[1], 'base64')); if (r) delete r.url; return r; };
const prefs = async (patch) => { await p.evaluate((patch) => window.__tacticalPlayer.controller.setPrefs(patch), patch); await p.waitForTimeout(900); };
await prefs({ appearance: 'classic' }); const classic = await save('classic', await exp('classic'));
await prefs({ appearance: 'tacticalPlayer', size: 'normal', labels: true, arrows: true }); const normal = await save('tp_normal', await exp('normal'));
await prefs({ size: 'small' }); const small = await save('tp_small', await exp('small')); await prefs({ size: 'large' }); const large = await save('tp_large', await exp('large')); await prefs({ size: 'normal' });
await prefs({ labels: false }); const noLabels = await save('tp_nolabels', await exp('nolabels')); await prefs({ labels: true });
await prefs({ arrows: false }); const noArrows = await save('tp_noarrows', await exp('noarrows')); await prefs({ arrows: true }); const arrowsBack = await exp('arrowsBack');
// camera through the real controls: Elevated and Fit Pitch from the Tokens-menu panel
await openPanel('[data-action="tp-elevated"]'); await p.locator('[data-action="tp-elevated"]').click(); await p.waitForTimeout(1200); const elevOn = await p.evaluate(() => document.querySelector('[data-action="tp-elevated"]')?.getAttribute('aria-pressed')); await p.keyboard.press('Escape'); await p.waitForTimeout(500);
const elevated = await save('tp_elevated', await exp('elevated'));
await openPanel('[data-action="tp-fit"]'); await p.locator('[data-action="tp-fit"]').click(); await p.waitForTimeout(1200); await p.keyboard.press('Escape'); await p.waitForTimeout(500);
const fit = await save('tp_fit', await exp('fit'));
Object.assign(res.exports, { classic, normal, small, large, noLabels, noArrows, elevated, fit }); res.elevatedPressed = elevOn;
const H = (r) => r && r.hash; const dim = (r) => r && `${r.w}x${r.h}`;
A([classic, normal, small, large, noLabels, noArrows, elevated, fit].every((r) => r && r.colours > 12), 'an export was blank');
A(new Set([classic, normal, small, large, noLabels, noArrows, elevated, fit].map(dim)).size === 1, 'export dimensions differ between settings');
A(H(normal) !== H(classic), 'export identical to Classic with Tactical Player on'); A(H(small) !== H(normal) && H(normal) !== H(large) && H(small) !== H(large), 'size did not change the export'); A(H(noLabels) !== H(normal), 'labels off did not change the export');
A(H(noArrows) !== H(normal), 'arrows off did not change the export'); A(H(arrowsBack) === H(normal), 'arrows back on did not restore the export'); A(elevOn === 'true', 'Elevated control not pressed'); A(H(elevated) !== H(normal), 'camera (Elevated) did not change the export'); A(H(fit) !== H(elevated), 'Fit Pitch did not change the export');
// the app's own PNG pipeline + thumbnail, on the same surface
const pipeline = await p.evaluate(async () => { const T = window.__tacticalPlayer; const png = await import('/src/features/quickboard/export/board-png-export.ts'); const th = await import('/src/features/quickboard/storage/quickboard-thumbnail.ts'); const file = await png.exportBoardSetupAsPng(T.surface, { textAnnotations: [], topDown: false }); const thumb = await th.generateQuickBoardThumbnail(T.surface); return { png: file ? { type: file.type, size: file.size } : null, thumb: thumb ? { prefix: thumb.slice(0, 22), len: thumb.length } : null }; });
res.pipeline = pipeline; A(pipeline.png && pipeline.png.size > 20000, 'exportBoardSetupAsPng produced no usable PNG'); A(pipeline.thumb && pipeline.thumb.len > 500, 'thumbnail not produced');
// recording path: the live canvas stream carries the sprites
const rec = await p.evaluate(async () => { const T = window.__tacticalPlayer; const canvas = T.surface.getCanvas(); const stream = canvas.captureStream(30); const v = document.createElement('video'); v.muted = true; v.playsInline = true; v.srcObject = stream; document.body.appendChild(v); await v.play(); await new Promise((r) => setTimeout(r, 1200)); const g = document.createElement('canvas'); g.width = 320; g.height = 200; const x = g.getContext('2d'); x.drawImage(v, 0, 0, 320, 200); const d = x.getImageData(0, 0, 320, 200).data; const s = new Set(); for (let i = 0; i < d.length; i += 4) s.add((d[i] >> 4) << 8 | (d[i + 1] >> 4) << 4 | d[i + 2] >> 4); v.remove(); stream.getTracks().forEach((t) => t.stop()); return { vw: v.videoWidth, vh: v.videoHeight, colours: s.size, drawn: T.layer ? T.layer.drawn : -1 }; });
res.recording = rec; A(rec.vw > 0 && rec.colours > 12, `recording stream blank (${JSON.stringify(rec)})`); A(rec.drawn > 0, 'no sprites drawn while recording');
const real = errs.filter((e) => !/ServiceWorker|MIME type/.test(e)); A(real.length === 0, 'page errors: ' + [...new Set(real)].slice(0, 3).join(' | '));
res.fails = fails; if (opt.out) fs.writeFileSync(opt.out, JSON.stringify(res, null, 1)); console.log(JSON.stringify({ ...res, fails }, null, 1)); await b.close(); process.exit(fails.length ? 1 : 0);
