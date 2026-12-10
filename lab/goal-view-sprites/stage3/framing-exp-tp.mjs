// Stage 5: camera framing vs camera-aware scaling experiment (dev server with VITE_GOAL_VIEW_PLAYERS=true).
// Compares variants on real boards: median/min/max figure height, overlap, in-view count, pitch fill, pitch visible.
// Usage: node framing-exp-tp.mjs [baseUrl] --out=dir [--shots]. Headless SwiftShader: geometry evidence only.
import { createRequire } from 'module'; import fs from 'fs';
const args = process.argv.slice(2).filter((a) => !a.startsWith('--')); const opt = Object.fromEntries(process.argv.slice(2).filter((a) => a.startsWith('--')).map((a) => a.slice(2).split('=')));
const BASE = args[0] || 'http://127.0.0.1:5199', OUT = opt.out || 'exp-out'; fs.mkdirSync(OUT, { recursive: true });
const { chromium } = createRequire((process.env.PLAYWRIGHT_DIR || process.cwd()) + '/')('playwright');
const b = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const DEVICES = { 'phone-portrait': [390, 844], 'phone-landscape': [844, 390], 'tablet-portrait': [820, 1180], 'tablet-landscape': [1180, 820] };
const OWNER = { small: { near: 2.0, balanced: 2.4, wide: 2.8 }, normal: { near: 2.6, balanced: 3.0, wide: 3.5 }, large: { near: 3.0, balanced: 3.5, wide: 4.0 } };
const FLAT = { small: { near: 2.0, balanced: 2.0, wide: 2.0 }, normal: { near: 2.6, balanced: 2.6, wide: 2.6 }, large: { near: 3.0, balanced: 3.0, wide: 3.0 } };
const VARIANTS = JSON.parse(process.env.VARIANTS || 'null') || {
  V0_baseline: { crop: { wide: 0, balanced: 30, near: 65 }, scale: FLAT },
  V1_framing_only: { crop: { wide: 20, balanced: 42, near: 65 }, scale: FLAT },
  V2_scaling_only: { crop: { wide: 0, balanced: 30, near: 65 }, scale: OWNER },
  V3_both: { crop: { wide: 20, balanced: 42, near: 65 }, scale: OWNER },
};
const SCEN = ['full30', 'kickout-pods', 'defensive-block', 'training-5v4'];
const res = []; const SIZE = process.env.SIZE || 'normal';
for (const [dn, [w, h]] of Object.entries(DEVICES)) {
  if (process.env.ONLY && process.env.ONLY !== dn) continue;
  const ctx = await b.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: 2, serviceWorkers: 'block' }); const p = await ctx.newPage();
  await p.goto(BASE + '/vision-board', { waitUntil: 'load' }); await p.waitForTimeout(6500); const nn = p.getByText('Not now'); if (await nn.count()) await nn.first().click().catch(() => {});
  await p.evaluate(() => { const S = window.__tacticalPlayer.surface; for (let i = 0; i < 15; i++) S.addTacticalPlayer('RED'); });
  await p.evaluate((size) => window.__tacticalPlayer.controller.setPrefs({ appearance: 'tacticalPlayer', size, labels: true, arrows: true }), SIZE);
  const layout = (name) => p.evaluate((name) => { const S = window.__tacticalPlayer.surface, st = S.exportBoardState(); const B = st.players.filter((q) => q.team === 'BLUE'), R = st.players.filter((q) => q.team === 'RED'); const set = (q, x, y) => { q.x = x; q.y = y; };
    if (name === 'full30') { for (const r of R) { const m = B.find((x) => x.number === r.number); if (m) set(r, 100 - m.x, m.y); } st.players = [...B, ...R]; }
    if (name === 'kickout-pods') { const pods = [[42, 36], [42, 64], [56, 50]]; let bi = 1, ri = 1; for (const [cx, cy] of pods) for (let k = 0; k < 3; k++) { const bq = B[bi++], rq = R[ri++]; if (bq) set(bq, cx - 2.2 + (k % 2) * 1.6, cy - 3 + k * 3); if (rq) set(rq, cx + 1.6 + (k % 2) * 1.6, cy - 3 + k * 3); } for (; bi < B.length; bi++) set(B[bi], 12 + (bi % 5) * 8, 15 + Math.floor(bi / 5) * 30); for (; ri < R.length; ri++) set(R[ri], 70 + (ri % 5) * 5, 15 + Math.floor(ri / 5) * 30); st.players = [...B, ...R]; }
    if (name === 'defensive-block') { B.forEach((q, i) => set(q, 8 + (i % 3) * 7, 18 + Math.floor(i / 3) * 13)); R.forEach((q, i) => set(q, 38 + (i % 5) * 9, 10 + Math.floor(i / 5) * 40 + (i % 2) * 5)); st.players = [...B, ...R]; }
    if (name === 'training-5v4') { st.players = [...B.slice(0, 5), ...R.slice(0, 4)]; st.players.forEach((q, i) => set(q, 44 + (i % 3) * 8 + (q.team === 'RED' ? 4 : 0), 34 + Math.floor(i / 3) * 14 + (q.team === 'RED' ? 6 : 0))); }
    return S.importBoardState(st); }, name);
  const viewBtn = p.locator('[data-experimental="goal-view-quick-toggle"]'); const label = () => viewBtn.getAttribute('aria-label');
  const goTo = async (re) => { for (let i = 0; i < 5 && !re.test(await label()); i++) { await viewBtn.click(); await p.waitForTimeout(260); } };
  const distBtn = () => p.locator('[aria-label^="Camera distance"]').first();
  const setDist = async (want) => { for (let i = 0; i < 4; i++) { const t = await distBtn().getAttribute('aria-label'); if (new RegExp(`distance: ${want}\\.`).test(t)) return; await distBtn().click(); await p.waitForTimeout(450); } };
  const resetCam = async () => { const r = p.locator('[aria-label="Reset Camera"]'); if (await r.count()) await r.first().click().catch(() => {}); await p.waitForTimeout(400); };
  const cvBox = async () => p.evaluate(() => { const r = document.querySelector('canvas').getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width, h: r.height }; });
  const drag = async (dx) => { const c = await cvBox(); const x0 = c.x + c.w / 2, y0 = c.y + c.h * 0.78; await p.mouse.move(x0, y0); await p.mouse.down(); await p.mouse.move(x0 + dx / 2, y0, { steps: 4 }); await p.mouse.move(x0 + dx, y0, { steps: 4 }); await p.mouse.up(); await p.waitForTimeout(700); };
  const measure = () => p.evaluate(() => { const T = window.__tacticalPlayer, l = T.layer, pr = l.lastProjection; const cr = document.querySelector('canvas').getBoundingClientRect(); const bx = []; for (const [, s] of l.slots) if (s.mesh.visible) { const b = s.mesh.getBounds(); bx.push({ x: b.x, y: b.y, w: b.width, h: b.height }); }
    const hs = bx.map((q) => q.h).sort((a, c) => a - c); const med = hs[Math.floor(hs.length / 2)] || 0; let pairs = 0, ov = 0; const heavy = new Set();
    for (let i = 0; i < bx.length; i++) for (let j = i + 1; j < bx.length; j++) { const a = bx[i], c = bx[j]; const ix = Math.max(0, Math.min(a.x + a.w, c.x + c.w) - Math.max(a.x, c.x)), iy = Math.max(0, Math.min(a.y + a.h, c.y + c.h) - Math.max(a.y, c.y)); const inter = ix * iy; pairs++; const m = Math.min(a.w * a.h, c.w * c.h); if (m > 0 && inter / m > 0.35) { ov++; heavy.add(i); heavy.add(j); } }
    const inView = bx.filter((q) => q.x + q.w / 2 > 0 && q.x + q.w / 2 < cr.width && q.y + q.h > 0 && q.y + q.h < cr.height).length;
    let fill = null, vis = null; if (pr) { const C = pr.corners; const inQuad = (x, y) => { let s = 0; for (let i = 0; i < 4; i++) { const a = C[i], c = C[(i + 1) % 4]; const cr2 = (c.x - a.x) * (y - a.y) - (c.y - a.y) * (x - a.x); if (cr2 !== 0) { const sg = cr2 > 0 ? 1 : -1; if (s === 0) s = sg; else if (s !== sg) return false; } } return true; }; let n = 0, tot = 0; for (let x = 4; x < cr.width; x += 8) for (let y = 4; y < cr.height; y += 8) { tot++; if (inQuad(x, y)) n++; } fill = n / tot;
      let v = 0, t2 = 0; for (let a = 1; a < 100; a += 3) for (let b2 = 1; b2 < 160; b2 += 4) { t2++; const q = pr.project(a, b2, 0); if (q && q.x >= 0 && q.x <= cr.width && q.y >= 0 && q.y <= cr.height) v++; } vis = v / t2; }
    return { n: bx.length, inView, medianH: Math.round(med), minH: Math.round(hs[0] || 0), maxH: Math.round(hs[hs.length - 1] || 0), perspectiveRatio: +((hs[hs.length - 1] || 1) / Math.max(1, hs[0] || 1)).toFixed(2), overlapPairs: ov, heavyOverlapPlayers: heavy.size, pitchFillPct: fill == null ? null : Math.round(fill * 100), pitchVisiblePct: vis == null ? null : Math.round(vis * 100) }; });
  await goTo(/^Goal View: Left End/);
  for (const sc of SCEN) {
    await layout(sc); await p.waitForTimeout(900);
    for (const [vn, v] of Object.entries(VARIANTS)) {
      await p.evaluate(([v]) => { const t = window.__tacticalPlayer.tables; Object.assign(t.crop, v.crop); for (const sz of Object.keys(v.scale)) Object.assign(t.scale[sz], v.scale[sz]); }, [v]);
      for (const dist of ['wide', 'balanced', 'near']) {
        await resetCam(); await setDist(dist === 'wide' ? 'Near' : dist === 'balanced' ? 'Wide' : 'Balanced'); await setDist(dist[0].toUpperCase() + dist.slice(1)); await p.waitForTimeout(900);
        const m0 = await measure(); res.push({ device: dn, scenario: sc, variant: vn, distance: dist, view: 'default', ...m0 });
        if (opt.shots && (sc === 'full30' || sc === 'kickout-pods')) await p.screenshot({ path: `${OUT}/${dn}_${sc}_${vn}_${dist}.png` });
        await drag(90); const m1 = await measure(); res.push({ device: dn, scenario: sc, variant: vn, distance: dist, view: 'diagonal', ...m1 });
        if (opt.shots && sc === 'full30') await p.screenshot({ path: `${OUT}/${dn}_${sc}_${vn}_${dist}_diag.png` });
      }
    }
  }
  await ctx.close();
}
fs.writeFileSync(`${OUT}/results.json`, JSON.stringify(res, null, 1)); console.log('rows', res.length); await b.close();
