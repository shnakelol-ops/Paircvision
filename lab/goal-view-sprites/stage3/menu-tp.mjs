// Stage 9: Player Tokens menu (three accordion dropdowns). Behaviour + layout checks and screenshots.
// Usage: node menu-tp.mjs <baseUrl> <label> <outDir>. Works on the old menu too (records what exists).
import { createRequire } from 'module'; import fs from 'fs';
const [BASE, LABEL, OUT] = process.argv.slice(2); fs.mkdirSync(OUT, { recursive: true });
const { chromium } = createRequire((process.env.PLAYWRIGHT_DIR || process.cwd()) + '/')('playwright');
const b = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const res = { devices: {}, fails: [] }; const A = (ok, m) => { if (!ok) res.fails.push(m); };
for (const [dn, [w, h]] of Object.entries({ 'samsung-narrow-portrait': [360, 780], 'phone-landscape': [844, 390] })) {
  const ctx = await b.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: 2, hasTouch: true, isMobile: true, serviceWorkers: 'block' }); const p = await ctx.newPage();
  await p.goto(BASE + '/vision-board', { waitUntil: 'load' }); await p.waitForTimeout(6500); const nn = p.getByText('Not now'); if (await nn.count()) await nn.first().click().catch(() => {});
  await p.evaluate(() => window.__tacticalPlayer.controller.setPrefs({ appearance: 'tacticalPlayer', size: 'normal', labels: true, arrows: true }));
  const info = { };
  const tap = async (loc) => { await loc.scrollIntoViewIfNeeded().catch(() => {}); await p.waitForTimeout(150); const bb = await loc.boundingBox(); await p.touchscreen.tap(bb.x + bb.width / 2, bb.y + bb.height / 2); await p.waitForTimeout(350); };
  await p.locator('button[aria-label$="actions"]').first().click(); await p.waitForTimeout(500);
  const mainLabels = await p.evaluate(() => [...document.querySelectorAll('button.control-button')].map((x) => (x.textContent || '').trim().split('\n')[0].slice(0, 40)).filter(Boolean));
  info.mainMenuEntries = mainLabels;
  const shot = async (tag) => { await p.waitForTimeout(250); await p.screenshot({ path: `${OUT}/${LABEL}_${dn}_${tag}.png` }); };
  const menuMetrics = () => p.evaluate(() => { const el = document.querySelector('[data-testid="tactical-player-menu"]') || document.body; const sw = document.documentElement.scrollWidth, iw = window.innerWidth; const hs = [...document.querySelectorAll('button.control-button')].filter((x) => x.offsetParent && /Style|Size|Tactical Player|Classic|Small|Normal|Large|Labels|Arrows|Elevated|Fit|Compact|Mini|Vision V3|Pixi|Phosphor|Badge|Bib/.test(x.textContent || '')).map((x) => Math.round(x.getBoundingClientRect().height)); let menuH = 0; const pt = [...document.querySelectorAll('button')].find((x) => /^Player Tokens/.test((x.textContent || '').trim())); if (pt) { const r = pt.parentElement.getBoundingClientRect(); menuH = Math.round(r.height); } return { hOverflow: sw > iw, minTouchH: Math.min(...hs), sectionH: menuH }; });
  const pt = p.getByRole('button', { name: /^Player Tokens/ }); await pt.scrollIntoViewIfNeeded().catch(() => {}); await shot('menu_before_open');
  await tap(pt); await p.waitForTimeout(300); await shot('player_tokens_open'); info.collapsedMetrics = await menuMetrics();
  const hasDropdowns = await p.locator('[data-action="player-tokens-style"]').count();
  info.hasDropdowns = hasDropdowns;
  if (hasDropdowns) {
    const ex = async (sel) => (await p.locator(sel).getAttribute('aria-expanded')) === 'true';
    const S = '[data-action="player-tokens-style"]', Z = '[data-action="player-tokens-size"]', T = '[data-action="tactical-player-launcher"]';
    A(!(await ex(S)) && !(await ex(Z)) && !(await ex(T)), `${dn}: not all collapsed by default`);
    info.currentLines = { style: (await p.locator(S).textContent()), size: (await p.locator(Z).textContent()), tactical: (await p.locator(T).textContent()) };
    await tap(p.locator(S)); await shot('style_open'); A(await ex(S), 'style opens'); info.styleMetrics = await menuMetrics();
    await tap(p.locator(Z)); A(!(await ex(S)) && (await ex(Z)), 'opening Size collapses Style'); await shot('size_open');
    await tap(p.locator(T)); A(!(await ex(Z)) && (await ex(T)), 'opening Tactical Player collapses Size'); await shot('tactical_open'); info.tacticalMetrics = await menuMetrics();
    // Tactical Player stays open while adjusting
    const before = await p.evaluate(() => window.__tacticalPlayer.controller.getSnapshot().prefs);
    for (const a of ['tp-size-small', 'tp-size-large', 'tp-labels', 'tp-arrows', 'tp-arrows', 'tp-labels', 'tp-size-normal']) { await tap(p.locator(`[data-action="${a}"]`)); A(await ex(T), `Tactical Player collapsed after ${a}`); }
    const after = await p.evaluate(() => window.__tacticalPlayer.controller.getSnapshot().prefs); A(JSON.stringify(before) === JSON.stringify(after), `prefs changed after toggling back ${JSON.stringify(before)} ${JSON.stringify(after)}`);
    // set non-default values, collapse/expand: nothing resets
    await tap(p.locator('[data-action="tp-size-large"]')); await tap(p.locator('[data-action="tp-labels"]'));
    const set = await p.evaluate(() => window.__tacticalPlayer.controller.getSnapshot().prefs);
    await tap(p.locator(T)); await tap(p.locator(T)); const kept = await p.evaluate(() => window.__tacticalPlayer.controller.getSnapshot().prefs); A(JSON.stringify(set) === JSON.stringify(kept), 'Tactical Player prefs reset by collapsing'); info.prefsKeptAfterCollapse = kept;
    await tap(p.locator('[data-action="tp-size-normal"]')); await tap(p.locator('[data-action="tp-labels"]')); await tap(p.locator(T));
    // Style: pick collapses, value kept in trigger
    await tap(p.locator(S)); const styleBtns = await p.locator('[aria-label="Player token style"] button').allTextContents(); info.styleOptions = styleBtns;
    const pick = p.locator('[aria-label="Player token style"] button').nth(1); const pickName = (await pick.textContent()).replace('✓ ', '').trim(); await tap(pick);
    A(!(await ex(S)), 'style did not collapse after pick'); A(((await p.locator(S).textContent()) || '').includes(pickName), 'style current line not updated'); await shot('style_picked_collapsed');
    await tap(p.locator(Z)); const sizeBtns = await p.locator('[aria-label="Player token size"] button').allTextContents(); info.sizeOptions = sizeBtns;
    const pz = p.locator('[aria-label="Player token size"] button').nth(2); const pzName = (await pz.textContent()).replace('✓ ', '').trim(); await tap(pz); A(!(await ex(Z)), 'size did not collapse after pick'); A(((await p.locator(Z).textContent()) || '').includes(pzName), 'size current line not updated');
    // restore style/size to defaults (Vision V3? first / Normal)
    await tap(p.locator(S)); await tap(p.locator('[aria-label="Player token style"] button').nth(0)); await tap(p.locator(Z)); await tap(p.locator('[aria-label="Player token size"] button').nth(0));
    // reopen Player Tokens: collapsed again
    await tap(pt); await tap(pt); A(!(await ex(S)) && !(await ex(Z)) && !(await ex(T)), 'dropdowns not collapsed after reopening Player Tokens');
    await tap(p.locator(T)); await shot('tactical_open_final'); await tap(p.locator('[data-action="tp-classic"]')); await tap(p.locator('[data-action="tp-tactical"]'));
  } else { await tap(p.locator('[data-action="tactical-player-launcher"]')).catch(() => {}); await shot('tactical_open'); info.tacticalMetrics = await menuMetrics(); }
  info.finalMetrics = await menuMetrics(); A(!info.finalMetrics.hOverflow && !(info.styleMetrics?.hOverflow) && !(info.tacticalMetrics?.hOverflow), `${dn}: horizontal overflow`);
  res.devices[dn] = info; await ctx.close();
}
fs.writeFileSync(`${OUT}/${LABEL}_menu.json`, JSON.stringify(res, null, 1)); console.log(JSON.stringify(res)); await b.close();
