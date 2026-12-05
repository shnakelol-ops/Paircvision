// audit-probe.mjs — extra match-day probes for the pre-match Guardian audit (real UI, Chromium, Samsung emulation).
//   node audit-probe.mjs <outDir> [baseUrl]
// P1 kill / reload immediately after a committed event (no debounce wait), replaying real events of fixture I
// P2 rapid taps: double / triple tap on the pitch, back-to-back events with no wait for the saved-feedback
// P3 repeated save / reopen of the saved match: stored events byte-identical every time
// P4 JSON export → import into a fresh profile: every event identical
// P5 saved-match cards: no overlapping / clipped / undersized controls at Samsung viewports, with 1, 6 and 21 matches
import { chromium, devices } from "playwright";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { CHROME, markTile } from "../persistence/ui-driver.mjs";
async function pitchTap(page, nx, ny) {
  const svg = page.locator("svg[aria-label='Pitch - tap to place event']");
  const box = await svg.boundingBox();
  const VW = 100, VH = 160, scale = Math.min(box.width / VW, box.height / VH);
  const offX = (box.width - VW * scale) / 2, offY = (box.height - VH * scale) / 2;
  await page.touchscreen.tap(box.x + offX + (VW - ny * VW) * scale, box.y + offY + nx * VH * scale);
}

const [outDir, BASE = "http://localhost:5199"] = process.argv.slice(2);
mkdirSync(outDir, { recursive: true });
const KEY = "pitchflow_pro_tagger_matches_v1";
const fx = JSON.parse(readFileSync(new URL("../fixtures/match-I.json", import.meta.url), "utf8"));
const finalState = JSON.parse(readFileSync(new URL("../runs/I/state/final.json", import.meta.url), "utf8"));
const results = [];
const ck = (id, name, pass, detail = null) => { results.push({ id, name, pass: !!pass, detail }); console.log(`${pass ? "PASS" : "FAIL"}  ${id}  ${name}${detail ? "  — " + JSON.stringify(detail).slice(0, 240) : ""}`); };

const SAMSUNG = [
  { name: "Galaxy S23 (SM-S911B) 360x780", o: { viewport: { width: 360, height: 780 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true } },
  { name: "Galaxy A54 (SM-A546B) 412x915", o: { viewport: { width: 412, height: 915 }, deviceScaleFactor: 2.625, isMobile: true, hasTouch: true } },
];
const browser = await chromium.launch({ executablePath: CHROME });
const ctxOpts = { ...SAMSUNG[0].o, userAgent: "Mozilla/5.0 (Linux; Android 14; SM-S911B) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36", acceptDownloads: true };

async function startMatch(ctx) {
  const page = await ctx.newPage();
  page.setDefaultTimeout(10000);
  await page.goto(`${BASE}/pro-tagger`);
  await page.getByText("New Match").tap();
  await page.getByRole("button", { name: "Gaelic Football", exact: true }).tap();
  await page.getByPlaceholder("e.g. Kilkenny").fill(fx.homeTeam);
  await page.getByPlaceholder("e.g. Tipperary").fill(fx.awayTeam);
  await page.getByText("Continue → Squads").tap();
  await page.getByText("Go To Game").first().tap();
  await page.getByText("RIGHT", { exact: true }).tap();
  await page.getByRole("button", { name: "▶ Start", exact: true }).tap();
  return page;
}
const stored = (page) => page.evaluate((k) => { try { return JSON.parse(localStorage.getItem(k) || "[]"); } catch { return null; } }, KEY);
const storedEvents = async (page) => (await stored(page))?.[0]?.events ?? [];
const tagsOf = fx.steps.filter((s) => s.op === "tag" && !s.ev.erroneous).map((s) => s.ev);

/** Commit one event (tile → no player → pitch) and return the instant the pitch tap lands — no waiting. */
async function commit(page, ev) {
  const sel = await markTile(page, "football", ev.family, ev.row, ev.tile);
  if (ev.family === "RESTART") { /* owner toggle handled by caller in P1 (restarts avoided) */ }
  await page.locator(sel).tap();
  await page.getByRole("button", { name: "No player / Unknown" }).tap();
  await pitchTap(page, ev.nx, ev.ny);
}
const nonRestart = tagsOf.filter((e) => e.family !== "RESTART" && e.family !== "DISCIPLINE");

if (!process.env.ONLY_P5) {
// ── P1 ───────────────────────────────────────────────────────────────────────
{
  const kinds = [];
  for (const mode of ["close-tab", "reload", "context-kill"]) {
    for (const waitMs of [0, 60, 300]) {
      const ctx = await browser.newContext(ctxOpts);
      let page = await startMatch(ctx);
      const N = 6;
      for (let i = 0; i < N; i++) { await commit(page, nonRestart[i]); await page.waitForTimeout(900); }
      // the event under test: committed, then killed after waitMs of REAL time
      await commit(page, nonRestart[N]);
      if (waitMs) await page.waitForTimeout(waitMs);
      let count;
      if (mode === "reload") { await page.reload(); }
      else if (mode === "close-tab") { await page.close(); page = await ctx.newPage(); await page.goto(`${BASE}/pro-tagger`); }
      else { const state = await ctx.storageState(); await ctx.close(); const c2 = await browser.newContext({ ...ctxOpts, storageState: state }); page = await c2.newPage(); await page.goto(`${BASE}/pro-tagger`); }
      await page.getByText("Resume in-progress match").tap();
      await page.waitForTimeout(300);
      const evs = await storedEvents(page);
      count = evs.length;
      const last = evs.at(-1);
      ck(`P1.${mode}.${waitMs}ms`, `kill/${mode} ${waitMs} ms after the ${N + 1}th committed event: all ${N + 1} events survive, last one intact`, count === N + 1 && last && last.matchClockSeconds != null, { stored: count, expected: N + 1, lastKind: last?.kind });
      await page.context().close();
    }
  }
}

// ── P2 ───────────────────────────────────────────────────────────────────────
{
  const ctx = await browser.newContext(ctxOpts);
  const page = await startMatch(ctx);
  // double tap on the pitch (two taps ~30 ms apart) after choosing a tile and "no player"
  const sel = await markTile(page, "football", "POINT", "FOR", "Play");
  await page.locator(sel).tap();
  await page.getByRole("button", { name: "No player / Unknown" }).tap();
  const svg = page.locator("svg[aria-label='Pitch - tap to place event']");
  const box = await svg.boundingBox();
  const x = box.x + box.width * 0.5, y = box.y + box.height * 0.25;
  await page.touchscreen.tap(x, y); await page.waitForTimeout(30); await page.touchscreen.tap(x, y);
  await page.waitForTimeout(1500);
  let n = (await storedEvents(page)).length;
  ck("P2.double-tap-pitch", "two taps on the pitch 30 ms apart create exactly one event", n === 1, { stored: n });
  // accidental double tap on a family tile: where does the second tap land? (the picker replaces the grid)
  for (const gap of [30, 150, 300]) {
    const c2 = await browser.newContext(ctxOpts);
    const pg = await startMatch(c2);
    const sel2 = await markTile(pg, "football", "POINT", "FOR", "Play");
    const tb = await pg.locator(sel2).boundingBox();
    const cx = tb.x + tb.width / 2, cy = tb.y + tb.height / 2;
    await pg.touchscreen.tap(cx, cy); await pg.waitForTimeout(gap); await pg.touchscreen.tap(cx, cy);
    await pg.waitForTimeout(200);
    const pickerStillOpen = await pg.getByRole("button", { name: "No player / Unknown" }).count();
    if (pickerStillOpen) await pg.getByRole("button", { name: "No player / Unknown" }).tap();
    await pitchTap(pg, 0.8, 0.5);
    await pg.waitForTimeout(1500);
    const evs = await storedEvents(pg);
    const e = evs[0];
    ck(`P2.double-tap-tile.${gap}ms`, `double tap on a family tile ${gap} ms apart then the coach intends "No player": exactly one event and no player silently attributed`,
      evs.length === 1 && !e?.playerId && pickerStillOpen > 0, { events: evs.length, pickerStillOpenAfter2ndTap: pickerStillOpen > 0, playerIdStored: e?.playerId ?? null, playerNumber: e?.playerNumber ?? null });
    await c2.close();
  }
  n = (await storedEvents(page)).length;
  // back-to-back events: next tile tapped immediately after the pitch tap (inside the 750 ms saved-feedback)
  const before = n; const attempted = 8; let dropped = 0;
  for (let i = 0; i < attempted; i++) {
    const ev = nonRestart[10 + i];
    const s = await markTile(page, "football", ev.family, ev.row, ev.tile).catch(() => null);
    if (!s) { dropped++; await page.waitForTimeout(900); i--; if (dropped > 40) break; continue; }
    await page.locator(s).tap({ timeout: 1500 }).catch(() => { dropped++; });
    await page.getByRole("button", { name: "No player / Unknown" }).tap({ timeout: 1500 }).catch(() => { dropped++; });
    await pitchTap(page, ev.nx, ev.ny);
  }
  await page.waitForTimeout(1500);
  const after = (await storedEvents(page)).length;
  ck("P2.back-to-back", `${attempted} events entered with no wait between them (taps inside the saved-feedback window): none lost, none duplicated`, after - before === attempted, { attempted, stored: after - before, tapsRetried: dropped });
  const evs = await storedEvents(page);
  const ids = new Set(evs.map((e) => e.id));
  ck("P2.unique-ids", "every stored event has a unique id", ids.size === evs.length, { events: evs.length, unique: ids.size });
  await ctx.close();
}

// ── P3 / P4 ─────────────────────────────────────────────────────────────────
{
  const ctx = await browser.newContext(ctxOpts);
  const page = await ctx.newPage();
  await page.addInitScript(([k, v]) => { if (!localStorage.getItem(k)) localStorage.setItem(k, v); }, [KEY, JSON.stringify(finalState)]);
  const ref = JSON.stringify(finalState[0].events);
  let allSame = true; const scores = [];
  for (let i = 0; i < 6; i++) {
    await page.goto(`${BASE}/pro-tagger`);
    await page.getByText("Saved Matches").tap();
    await page.waitForTimeout(300);
    await page.getByRole("button", { name: "Review match" }).first().tap();
    await page.waitForTimeout(500);
    scores.push(await page.evaluate(() => (document.body.innerText.match(/\b\d-\d{2}\b/g) || []).slice(0, 2).join(" v ")));
    const now = JSON.stringify((await storedEvents(page)));
    if (now !== ref) allSame = false;
    await page.reload();
  }
  ck("P3.reopen-x6", "saved match opened 6 times (reload between): stored events byte-identical to the saved record each time", allSame, { headlineScores: [...new Set(scores)] });
  // export JSON
  await page.goto(`${BASE}/pro-tagger`);
  await page.getByText("Saved Matches").tap();
  await page.getByRole("button", { name: "Review match" }).first().tap();
  await page.waitForTimeout(400);
  const [dl] = await Promise.all([page.waitForEvent("download", { timeout: 60000 }), page.getByRole("button", { name: "Export Match JSON", exact: true }).tap()]);
  const file = `${outDir}/audit-I-export.json`; await dl.saveAs(file);
  const exported = JSON.parse(readFileSync(file, "utf8"));
  const exEvents = (Array.isArray(exported) ? exported[0] : exported.match ?? exported).events;
  ck("P4.export", "exported JSON holds every stored event unchanged", JSON.stringify(exEvents) === ref, { exported: exEvents?.length, stored: finalState[0].events.length });
  const ctx2 = await browser.newContext(ctxOpts);
  const p2 = await ctx2.newPage();
  await p2.goto(`${BASE}/pro-tagger`);
  await p2.getByRole("button", { name: "Options", exact: true }).tap();
  await p2.getByText("Import Match JSON").first().tap();
  const [chooser] = await Promise.all([p2.waitForEvent("filechooser"), p2.getByRole("button", { name: "Choose file…" }).tap()]);
  await chooser.setFiles(file);
  await p2.waitForTimeout(800);
  const imp = await stored(p2);
  ck("P4.import", "JSON imported into a fresh profile: every event identical, match name and score unchanged", imp?.[0] && JSON.stringify(imp[0].events) === ref && imp[0].homeTeamName === finalState[0].homeTeamName, { events: imp?.[0]?.events?.length });
  await ctx2.close(); await ctx.close();
}

}
// ── P5 ───────────────────────────────────────────────────────────────────────
for (const dev of SAMSUNG) {
  for (const count of [1, 6, 21]) {
    const ctx = await browser.newContext({ ...dev.o, userAgent: ctxOpts.userAgent });
    const page = await ctx.newPage();
    const many = Array.from({ length: count }, (_, i) => ({ ...JSON.parse(JSON.stringify(finalState[0])), id: `${finalState[0].id}-copy${i}`, homeTeamName: `${finalState[0].homeTeamName} ${i + 1}`, updatedAt: (finalState[0].updatedAt ?? 0) - i }));
    await page.addInitScript(([k, v]) => { localStorage.setItem(k, v); }, [KEY, JSON.stringify(many)]);
    await page.goto(`${BASE}/pro-tagger`);
    await page.getByText("Saved Matches").tap();
    await page.waitForTimeout(500);
    const shot = `${outDir}/saved-${dev.name.split(" ")[1].replace(/[()]/g, "")}-${count}.png`;
    await page.screenshot({ path: shot, fullPage: false });
    const m = await page.evaluate(() => {
      const vw = window.innerWidth;
      const btns = Array.from(document.querySelectorAll("button")).filter((b) => /^(Review match|Repair mirrored Event Stats locations|Delete match)$/.test(b.getAttribute("aria-label") || ""));
      const rects = btns.map((b) => { const r = b.getBoundingClientRect(); return { t: b.getAttribute("aria-label"), x: r.x, y: r.y, w: r.width, h: r.height, clipped: b.scrollWidth > b.clientWidth + 1 || b.scrollHeight > b.clientHeight + 1 }; });
      let overlaps = 0, offscreenX = 0;
      for (let i = 0; i < rects.length; i++) {
        if (rects[i].x < -0.5 || rects[i].x + rects[i].w > vw + 0.5) offscreenX++;
        for (let j = i + 1; j < rects.length; j++) {
          const a = rects[i], b = rects[j];
          if (a.w && b.w && a.x < b.x + b.w - 1 && b.x < a.x + a.w - 1 && a.y < b.y + b.h - 1 && b.y < a.y + a.h - 1) overlaps++;
        }
      }
      const cards = new Set(btns.map((b) => b.parentElement?.parentElement)).size;
      return { buttons: rects.length, overlaps, offscreenX, clipped: rects.filter((r) => r.clipped).length, minH: Math.min(...rects.map((r) => r.h)), minW: Math.min(...rects.map((r) => r.w)), docScrollW: document.documentElement.scrollWidth, vw };
    });
    ck(`P5.${dev.name.split(" ")[1]}.${count}`, `${dev.name}, ${count} saved match(es): ${m.buttons} Review / Repair / Delete buttons, none overlapping, none clipped, none off-screen, none under 36 px tall, no sideways scroll`,
      m.buttons >= count * 3 && m.overlaps === 0 && m.offscreenX === 0 && m.clipped === 0 && m.minH >= 36 && m.docScrollW <= m.vw + 1, m);
    // every button must be reachable: scroll to the last card and tap its Review button
    await page.getByRole("button", { name: "Review match" }).last().scrollIntoViewIfNeeded();
    const lastBox = await page.getByRole("button", { name: "Review match" }).last().boundingBox();
    const hit = await page.evaluate(([x, y]) => { const el = document.elementFromPoint(x, y); return el?.closest("button")?.getAttribute("aria-label") ?? el?.tagName; }, [lastBox.x + lastBox.width / 2, lastBox.y + lastBox.height / 2]);
    ck(`P5.${dev.name.split(" ")[1]}.${count}.hit`, `${dev.name}, ${count}: the last card's Review button is the element actually under its centre point (nothing overlaps it)`, hit === "Review match", { under: hit });
    await ctx.close();
  }
}
writeFileSync(`${outDir}/audit-probe-results.json`, JSON.stringify(results, null, 1));
console.log(`\n${results.filter((r) => r.pass).length}/${results.length} probe checks passed`);
await browser.close();
process.exit(results.every((r) => r.pass) ? 0 : 1);
