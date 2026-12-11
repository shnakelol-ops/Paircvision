// Stage 6: rotation smoothness and ground anchoring at the enlarged scale (dev server, VITE_GOAL_VIEW_PLAYERS=true).
// Samples every frame while orbiting: median/max body height step between samples, and the foot (ground) point of every
// player versus the lens projection of its authoritative position. Headless SwiftShader: geometry evidence only.
import { createRequire } from 'module'; import fs from 'fs';
const args = process.argv.slice(2).filter((a) => !a.startsWith('--')); const opt = Object.fromEntries(process.argv.slice(2).filter((a) => a.startsWith('--')).map((a) => a.slice(2).split('=')));
const BASE = args[0] || 'http://127.0.0.1:5199', OUT = opt.out || 'probe-out'; fs.mkdirSync(OUT, { recursive: true });
const { chromium } = createRequire((process.env.PLAYWRIGHT_DIR || process.cwd()) + '/')('playwright');
const b = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const fails = [], res = {}; const A = (ok, m) => { if (!ok) fails.push(m); return ok; };
for (const [dn, [w, h]] of Object.entries({ 'phone-portrait': [390, 844], 'phone-landscape': [844, 390] })) {
  const ctx = await b.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: 2, serviceWorkers: 'block' }); const p = await ctx.newPage();
  await p.goto(BASE + '/vision-board', { waitUntil: 'load' }); await p.waitForTimeout(6500); const nn = p.getByText('Not now'); if (await nn.count()) await nn.first().click().catch(() => {});
  await p.evaluate(() => { const S = window.__tacticalPlayer.surface; for (let i = 0; i < 15; i++) S.addTacticalPlayer('RED'); const st = S.exportBoardState(); const B = st.players.filter((q) => q.team === 'BLUE'); for (const r of st.players.filter((q) => q.team === 'RED')) { const m = B.find((x) => x.number === r.number); if (m) { r.x = 100 - m.x; r.y = m.y; } } S.importBoardState(st); window.__tacticalPlayer.controller.setPrefs({ appearance: 'tacticalPlayer', size: 'large', labels: true, arrows: true }); });
  const viewBtn = p.locator('[data-experimental="goal-view-quick-toggle"]'); for (let i = 0; i < 5 && !/^Goal View: Left End/.test(await viewBtn.getAttribute('aria-label')); i++) { await viewBtn.click(); await p.waitForTimeout(260); }
  await p.waitForFunction(() => window.__tacticalPlayer.layer && window.__tacticalPlayer.layer.drawn > 0, null, { timeout: 20000 }).catch(() => {}); await p.waitForTimeout(800);
  const sample = () => p.evaluate(() => { const l = window.__tacticalPlayer.layer; if (!l) return { med: 0, n: 0, footInsideBounds: 0, footAnchorErr: 0, noLayer: true }; const hs = [], err = []; let inQuad = 0, n = 0; for (const [, s] of l.slots) if (s.mesh.visible && s.quad) { hs.push(s.bodyH); n++; const [L, T, W, H] = s.quad; const bb = s.mesh.getBounds(); if (s.foot.x >= bb.x - 1 && s.foot.x <= bb.x + bb.width + 1 && s.foot.y >= bb.y - 1 && s.foot.y <= bb.y + bb.height + 1) inQuad++; err.push(Math.abs(s.foot.y - (T + (s.quad[7] - s.quad[5]) * s.quad[8]))); } hs.sort((a, c) => a - c); return { med: hs[Math.floor(hs.length / 2)], n, footInsideBounds: inQuad, footAnchorErr: Math.max(...err) }; });
  const cv = await p.evaluate(() => { const r = document.querySelector('canvas').getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width, h: r.height }; });
  for (const dist of ['Near', 'Balanced', 'Wide']) {
    const distBtn = p.locator('[aria-label^="Camera distance"]').first(); for (let i = 0; i < 4; i++) { const t = await distBtn.getAttribute('aria-label'); if (new RegExp(`distance: ${dist}\\.`).test(t)) break; await distBtn.click(); await p.waitForTimeout(450); }
    await p.waitForTimeout(600);
    const x0 = cv.x + cv.w * 0.3, y0 = cv.y + cv.h * 0.78; await p.mouse.move(x0, y0); await p.mouse.down(); const meds = [], errs = []; let anchorBad = 0, insideBad = 0;
    for (let i = 0; i < 24; i++) { await p.mouse.move(x0 + i * 7, y0); await p.waitForTimeout(60); const s = await sample(); meds.push(s.med); errs.push(s.footAnchorErr); if (s.footInsideBounds < s.n) insideBad++; }
    await p.mouse.up();
    const steps = meds.slice(1).map((m, i) => Math.abs(m - meds[i])); const maxStep = Math.max(...steps);
    res[`${dn}/${dist}`] = { medRange: [Math.min(...meds), Math.max(...meds)].map((x) => +x.toFixed(2)), maxStepPx: +maxStep.toFixed(2), maxAnchorErrPx: +Math.max(...errs).toFixed(4), samplesWithFootOutsideBounds: insideBad };
    A(maxStep < 1.0, `${dn}/${dist}: body height jumped ${maxStep}px between orbit samples`); A(Math.max(...errs) < 0.01, `${dn}/${dist}: foot anchor error ${Math.max(...errs)}`); A(insideBad === 0, `${dn}/${dist}: foot outside sprite bounds`);
    const rb = p.locator('[aria-label="Reset Camera"]'); if (await rb.count()) await rb.first().click().catch(() => {}); await p.waitForTimeout(500);
  }
  await ctx.close();
}
res.pass = fails.length === 0; res.fails = fails; fs.writeFileSync(`${OUT}/probe.json`, JSON.stringify(res, null, 1)); console.log(JSON.stringify(res, null, 1)); await b.close();
