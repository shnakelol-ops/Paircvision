#!/usr/bin/env node
// Camogie sideline scoring probe (Guardian V1, C2 — finding CF-2). Constructed test, real UI.
//
//   node run-camogie-sideline-probe.mjs <runs/F/state/final.json> <outDir> [baseUrl]
//
// Golden Match F records its sideline events but never undoes, edits or deletes one, and never
// takes one through a storage failure or a JSON backup. This probe does, with expectations worked
// out by hand from the camogie rules (Camogie Official Guide 2025 Part 2 Rule 11.3: a sideline puck
// is a placed ball; Rule 15.4: direct and untouched it is worth two points, otherwise one):
//
// Part 1 — live capture (a new camogie match): a sideline two-pointer is stored at once as ONE
//   event (TWO_POINTER, source SIDELINE); undo removes it; while storage writes fail a sideline
//   point is not stored and the coach is warned; once storage recovers, the next tap stores every
//   event; reload and close + resume keep every event unchanged.
// Part 2 — the saved Golden Match F (a copy, in a fresh profile): Review Edit turns Lab F Away's
//   1-point sideline score into a sideline two-pointer (+1 point), deletes Lab F Away's first-half
//   sideline wide (score unchanged), then a JSON backup is exported and imported into another fresh
//   profile with every event identical.
//
// Writes <outDir>/state/camogie-sideline-probe.json: { checks: [{ check, expected, actual, pass }] }.

import { chromium } from "playwright";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { CHROME, tagEvent } from "./ui-driver.mjs";

const [finalStatePath, outDir, baseUrl = "http://localhost:5199"] = process.argv.slice(2);
mkdirSync(`${outDir}/state`, { recursive: true });
mkdirSync(`${outDir}/screens`, { recursive: true });
const KEY = "pitchflow_pro_tagger_matches_v1";
const fx = JSON.parse(readFileSync(new URL("../fixtures/match-F.json", import.meta.url), "utf8"));
const checks = [];
const ck = (check, expected, actual) => checks.push({ check, expected, actual, pass: JSON.stringify(expected) === JSON.stringify(actual) });
const brief = (events) => (events ?? []).map((e) => ({ kind: e.kind, tags: e.tags, teamSide: e.teamSide }));
const storedEvents = (page) => page.evaluate((k) => { try { return JSON.parse(localStorage.getItem(k) || "[]")[0]?.events ?? []; } catch { return null; } }, KEY);
const saveStrip = (page) => page.evaluate(() => (document.body.innerText.match(/(✓ Event saved|Save failed[^\n]*|Save blocked[^\n]*)/) || [null])[0]);
const settle = (page) => page.waitForTimeout(1600); // past the 1.2 s autosave debounce, as on a device

const browser = await chromium.launch({ executablePath: CHROME });

// ── Part 1: live capture ────────────────────────────────────────────────────
{
  const ctx = await browser.newContext({ viewport: { width: 430, height: 932 } });
  let page = await ctx.newPage();
  await page.goto(`${baseUrl}/pro-tagger`);
  await page.getByText("New Match").click();
  await page.getByRole("button", { name: "Camogie", exact: true }).first().click();
  await page.getByPlaceholder("e.g. Kilkenny").fill(fx.homeTeam);
  await page.getByPlaceholder("e.g. Tipperary").fill(fx.awayTeam);
  await page.getByText("Continue → Squads").click();
  await page.getByText("Go To Game").first().click();
  await page.getByText(fx.attackDirection === "right" ? "RIGHT" : "LEFT", { exact: true }).click();
  await page.getByRole("button", { name: "▶ Start", exact: true }).first().click();
  await page.waitForTimeout(400);
  // First-half fixture sideline taps, with their pitch positions, tagged with no player.
  const ev = (id) => ({ ...fx.steps.find((s) => s.ev?.id === id).ev, player: null });
  const two = ev("F-016"), point = ev("F-059"), wide = ev("F-039");
  const T = (kind, team) => ({ kind, tags: ["SIDELINE"], teamSide: team });

  await tagEvent(page, "hurling", two, fx.squads, { sport: "camogie" });
  await settle(page);
  ck("live: a sideline two-pointer is stored at once, as one TWO_POINTER event with the SIDELINE source", [T("TWO_POINTER", "FOR")], brief(await storedEvents(page)));
  await page.screenshot({ path: `${outDir}/screens/sideline-01-after-2pt.png` });

  await page.getByRole("button", { name: "↩", exact: true }).first().click();
  await settle(page);
  ck("live: undo removes the sideline two-pointer from storage", [], brief(await storedEvents(page)));

  await tagEvent(page, "hurling", two, fx.squads, { sport: "camogie" });
  await settle(page);
  ck("live: the sideline two-pointer tagged again is stored", [T("TWO_POINTER", "FOR")], brief(await storedEvents(page)));

  await page.evaluate(() => { window.__set = Storage.prototype.setItem; Storage.prototype.setItem = function () { throw new DOMException("The quota has been exceeded.", "QuotaExceededError"); }; });
  await tagEvent(page, "hurling", point, fx.squads, { sport: "camogie" });
  await settle(page);
  ck("live: while storage writes fail, the sideline point is not stored", [T("TWO_POINTER", "FOR")], brief(await storedEvents(page)));
  ck("live: while storage writes fail, the coach is warned", true, /^Save failed/.test((await saveStrip(page)) ?? ""));
  await page.evaluate(() => { Storage.prototype.setItem = window.__set; });
  await tagEvent(page, "hurling", wide, fx.squads, { sport: "camogie" });
  await settle(page);
  const afterRecovery = brief(await storedEvents(page));
  ck("live: once storage recovers, the next tap stores every event (2PT, the point tagged while failing, the wide)", [T("TWO_POINTER", "FOR"), T("POINT", "OPP"), T("WIDE", "OPP")], afterRecovery);

  const json = JSON.stringify(await storedEvents(page));
  await page.reload();
  await page.getByText("Resume in-progress match").click();
  await page.waitForTimeout(300);
  if (await page.getByRole("button", { name: "RESUME MATCH", exact: true }).count()) await page.getByRole("button", { name: "RESUME MATCH", exact: true }).click();
  ck("live: reload + resume keeps every sideline event unchanged", true, JSON.stringify(await storedEvents(page)) === json);

  await page.close();
  page = await ctx.newPage();
  await page.goto(`${baseUrl}/pro-tagger`);
  await page.getByText("Resume in-progress match").click();
  await page.waitForTimeout(300);
  if (await page.getByRole("button", { name: "RESUME MATCH", exact: true }).count()) await page.getByRole("button", { name: "RESUME MATCH", exact: true }).click();
  ck("live: close + resume keeps every sideline event unchanged", true, JSON.stringify(await storedEvents(page)) === json);
  await page.screenshot({ path: `${outDir}/screens/sideline-02-resumed.png` });
  await ctx.close();
}

// ── Part 2: the saved Golden Match F — Review Edit, delete, JSON backup ─────
const store = readFileSync(finalStatePath, "utf8");
const saved = JSON.parse(store)[0];
const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const scoreRe = new RegExp(`${esc(saved.homeTeamName)} (\\d+)-(\\d+) \\((\\d+)\\) v ${esc(saved.awayTeamName)} (\\d+)-(\\d+) \\((\\d+)\\)`);
const readScore = async (page) => { const m = (await page.locator("body").innerText()).match(scoreRe); return m ? m.slice(1, 7).map(Number) : null; };
const pointTarget = saved.events.find((e) => e.kind === "POINT" && e.teamSide === "OPP" && (e.tags ?? []).includes("SIDELINE"));
const wideTarget = saved.events.find((e) => e.kind === "WIDE" && e.teamSide === "OPP" && e.period === "1H" && (e.tags ?? []).includes("SIDELINE"));

async function openOnMap(page, target) {
  const cat = { POINT: "SCORES", TWO_POINTER: "SCORES", WIDE: "WIDES" }[target.kind];
  const mm = String(Math.floor(target.matchClockSeconds / 60)).padStart(2, "0"), ss = String(target.matchClockSeconds % 60).padStart(2, "0");
  const chip = async (name, nth) => (name === "ALL" ? page.getByRole("button", { name: "ALL", exact: true }).nth(nth).click() : page.getByRole("button", { name, exact: true }).first().click());
  const offsets = [[0, 0]];
  for (const r of [2, 4, 6, 8, 10]) for (let k = 0; k < 16; k++) offsets.push([Math.round(r * Math.cos((k * Math.PI) / 8)), Math.round(r * Math.sin((k * Math.PI) / 8))]);
  const timeShown = () => page.evaluate(() => { const t = document.body.innerText; const i = t.search(/EVENT DETAIL/i); return i < 0 ? null : ((t.slice(i).match(/\nTime\s*\n\s*(\d{2}:\d{2})/i) || [])[1] ?? null); });
  for (const [h, t, c] of [[target.period === "1H" ? "H1" : "H2", target.teamSide, cat], [target.period === "1H" ? "H1" : "H2", "ALL", cat]]) {
    await chip(h, 0); await chip(t, 1); await chip(c, 2);
    await page.waitForTimeout(400);
    const box = await page.locator("canvas").first().boundingBox();
    const W = box.width - 28, H = W / 1.6, x = box.x + 14 + target.nx * W, y = box.y + (box.height - H) / 2 + target.ny * H;
    for (const [dx, dy] of offsets) {
      await page.mouse.click(x + dx, y + dy);
      await page.waitForTimeout(200);
      if (!(await page.getByText("Event detail").count())) continue;
      if ((await timeShown()) === `${mm}:${ss}`) return true;
      const items = page.locator('[aria-label="Events at this spot"] button').filter({ hasText: `${mm}:${ss}` });
      if (await items.count()) { await items.first().click(); await page.waitForTimeout(200); if ((await timeShown()) === `${mm}:${ss}`) return true; }
      await page.getByRole("button", { name: "Close" }).first().click();
    }
  }
  return false;
}

let exportedFile = null;
{
  const ctx = await browser.newContext({ viewport: { width: 430, height: 932 }, acceptDownloads: true });
  const page = await ctx.newPage();
  await page.goto(`${baseUrl}/pro-tagger`);
  await page.evaluate(([k, s]) => localStorage.setItem(k, s), [KEY, store]);
  await page.goto(`${baseUrl}/pro-tagger`);
  await page.getByText("Saved Matches").click();
  await page.getByRole("button", { name: "Review match" }).click();
  const before = await readScore(page);
  await page.getByRole("button", { name: /Event Map/ }).first().click();
  await page.waitForTimeout(1000);

  const openedPoint = await openOnMap(page, pointTarget);
  ck("saved: Lab F Away's sideline point opens on the Event Map", true, openedPoint);
  let offered = [];
  if (openedPoint) {
    await page.getByRole("button", { name: "Edit event" }).click();
    offered = await page.locator("select").first().evaluate((sel) => Array.from(sel.options).map((o) => o.value));
    if (offered.includes("TWO_POINTER")) { await page.locator("select").first().selectOption("TWO_POINTER"); await page.getByRole("button", { name: "Save", exact: true }).click(); }
    else await page.getByRole("button", { name: "Cancel", exact: true }).first().click();
    await page.waitForTimeout(300);
    const close = page.getByRole("button", { name: "Close" });
    if (await close.count()) await close.first().click();
  }
  ck("saved: Review Edit offers a two-pointer for a sideline score (Rule 15.4)", true, offered.includes("TWO_POINTER"));
  const edited = (await storedEvents(page)).find((e) => e.id === pointTarget.id);
  ck("saved: the edited event is stored as TWO_POINTER and keeps its SIDELINE source", { kind: "TWO_POINTER", tags: ["SIDELINE"], teamSide: "OPP" }, edited && { kind: edited.kind, tags: edited.tags, teamSide: edited.teamSide });

  await page.getByRole("button", { name: "ALL", exact: true }).first().click();
  const openedWide = await openOnMap(page, wideTarget);
  ck("saved: Lab F Away's first-half sideline wide opens on the Event Map", true, openedWide);
  if (openedWide) {
    await page.getByRole("button", { name: "Delete event" }).click();
    await page.getByRole("button", { name: "Confirm delete" }).click();
    await page.waitForTimeout(300);
  }
  const afterOps = await storedEvents(page);
  ck("saved: the deleted sideline wide is gone and nothing else is removed", saved.events.length - 1, afterOps.length);
  ck("saved: the deleted event is the sideline wide", false, afterOps.some((e) => e.id === wideTarget.id));

  await page.getByRole("button", { name: "← Review" }).click();
  await page.waitForTimeout(300);
  const after = await readScore(page);
  // Rule 15.4: 1-point sideline score → direct sideline two-pointer = +1 point to Lab F Away; the wide changes nothing.
  ck("saved: Lab F Away's score rises by exactly 1 point; Lab F Home's is unchanged", before && [before[0], before[1], before[2], before[3], before[4] + 1, before[5] + 1], after);
  await page.screenshot({ path: `${outDir}/screens/sideline-03-review-after-edit.png` });

  const [download] = await Promise.all([page.waitForEvent("download", { timeout: 60000 }), page.getByRole("button", { name: "Export Match JSON", exact: true }).click()]);
  exportedFile = `${outDir}/state/camogie-sideline-backup.json`;
  await download.saveAs(exportedFile);
  const exported = JSON.parse(readFileSync(exportedFile, "utf8"));
  const exportedEvents = (Array.isArray(exported) ? exported[0] : exported.match ?? exported).events;
  ck("backup: the exported JSON holds every stored event, unchanged", JSON.stringify(afterOps), JSON.stringify(exportedEvents));
  writeFileSync(`${outDir}/state/camogie-sideline-after-edit.json`, JSON.stringify(afterOps, null, 1));
  await ctx.close();
}

{
  const ctx = await browser.newContext({ viewport: { width: 430, height: 932 } });
  const page = await ctx.newPage();
  await page.goto(`${baseUrl}/pro-tagger`);
  await page.getByRole("button", { name: "Options", exact: true }).click();
  await page.getByText("Import Match JSON").first().click();
  const [chooser] = await Promise.all([page.waitForEvent("filechooser"), page.getByRole("button", { name: "Choose file…" }).click()]);
  await chooser.setFiles(exportedFile);
  await page.waitForTimeout(800);
  const imported = JSON.parse(await page.evaluate((k) => localStorage.getItem(k) || "[]", KEY));
  const afterOps = JSON.parse(readFileSync(`${outDir}/state/camogie-sideline-after-edit.json`, "utf8"));
  ck("import: the backup imports into a fresh profile with every event identical", JSON.stringify(afterOps), JSON.stringify(imported[0]?.events ?? null));
  ck("import: the imported match is still a camogie match", "camogie", imported[0]?.sport ?? null);
  await page.screenshot({ path: `${outDir}/screens/sideline-04-imported.png` });
  await ctx.close();
}

await browser.close();
writeFileSync(`${outDir}/state/camogie-sideline-probe.json`, JSON.stringify({ checks }, null, 1));
console.log(`camogie sideline probe: ${checks.filter((c) => c.pass).length}/${checks.length} checks pass`);
for (const c of checks.filter((c) => !c.pass)) console.log("FAIL", c.check, JSON.stringify(c.expected), "→", JSON.stringify(c.actual));
