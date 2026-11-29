#!/usr/bin/env node
// Ladies Football sin-bin timing probe (Guardian V1, C3 — findings LF-2 / LF-2T). Constructed
// test, real UI.
//
//   node run-ladies-sinbin-timing-probe.mjs <outDir> [baseUrl]
//
// Golden Match E checks the sanction COUNTS; it never reads a player's live status at the moment a
// sin bin ends. This probe does, through the live player picker (its "SIN BIN" / "RED" label),
// with the browser's clock driven by Playwright (the app's clock is Date.now-based, so playing
// time, a paused clock and a stopped tab behave as on a device). Expectations are worked out by
// hand from LGFA Official Guide 2026 Rule 327 — a first Yellow is a sin bin of 10 minutes of
// playing time (5 where a half is under 30 minutes); time not served before half-time is served
// from the start of the second half; a second Yellow is a dismissal:
//
// A. 30-min halves, Yellow at 27:00, half ended 30:00 → 7:00 to serve in the second half; through
//    a reload, a 10-minute pause and a closed tab; then a second Yellow (RED) and its undo.
// B. 30-min halves, Yellow at 27:00, half ended 32:00 (stoppage) → 5:00 to serve; a second
//    player's two second-half Yellows before the first one's sin bin ends → RED.
// C. 25-min halves (5-minute sin bin): Yellow at 05:00 ends at 10:00 within the half; Yellow at
//    24:00, half ended 25:00 → 4:00 to serve.
// D. A match saved before the half's end was recorded (the field removed from storage, as an
//    older save holds it): the app estimates the end as the half length (30:00) — never storing
//    the estimate as a recorded value — so the Yellow at 27:00 runs to 2H 07:00.
// E. Viewing a saved match in Review writes nothing.
// F. A second Yellow dismisses at once; only a Discipline → Red tap may pick that player, to record
//    the Red once; cancelling restores RED; a duplicate Red and normal playing actions are refused;
//    close + reopen and undo re-derive the status.
//
// Writes <outDir>/state/ladies-sinbin-timing-probe.json: { checks: [{ check, expected, actual, pass }] }.

import { chromium } from "playwright";
import { mkdirSync, writeFileSync } from "node:fs";
import { CHROME, readPickerStatus, tagEvent, tapTile } from "./ui-driver.mjs";

const [outDir, baseUrl = "http://localhost:5199"] = process.argv.slice(2);
mkdirSync(`${outDir}/state`, { recursive: true });
mkdirSync(`${outDir}/screens`, { recursive: true });
const KEY = "pitchflow_pro_tagger_matches_v1";
const checks = [];
const ck = (check, expected, actual) => checks.push({ check, expected, actual, pass: JSON.stringify(expected) === JSON.stringify(actual) });
const mmss = (m, s = 0) => m * 60 + s;

const browser = await chromium.launch({ executablePath: CHROME });

/** A fresh profile with the clock under the probe's control. */
async function freshPage() {
  const ctx = await browser.newContext({ viewport: { width: 430, height: 932 } });
  const page = await ctx.newPage();
  await page.clock.install({ time: new Date("2026-10-23T14:00:00Z") });
  return { ctx, page };
}

const button = (page, name) => page.getByRole("button", { name, exact: true }).first();

async function readClock(page) {
  const txt = await page.evaluate(() => Array.from(document.querySelectorAll("span")).map((s) => s.textContent.trim()).find((s) => /^\d{2}:\d{2}$/.test(s)) ?? null);
  if (!txt) throw new Error("clock not found");
  const [m, s] = txt.split(":").map(Number);
  return m * 60 + s;
}

/** Runs the clock until the live screen reads exactly `target` (playing-clock seconds). */
async function advanceTo(page, target) {
  let now = await readClock(page);
  if (target - now > 2) await page.clock.runFor((target - now - 2) * 1000);
  for (let i = 0; i < 80 && (now = await readClock(page)) < target; i++) await page.clock.runFor(100);
  if (now !== target) throw new Error(`clock reads ${now}, wanted ${target}`);
}

async function newLadiesMatch(page, halfMinutes, label) {
  await page.goto(`${baseUrl}/pro-tagger`);
  await page.getByText("New Match").click();
  await button(page, "Ladies Football").click();
  await page.getByPlaceholder("e.g. Kilkenny").fill(`${label} Home`);
  await page.getByPlaceholder("e.g. Tipperary").fill(`${label} Away`);
  await button(page, `${halfMinutes} min`).click();
  await page.getByText("Continue → Squads").click();
  await page.getByText("Go To Game").first().click();
  await page.getByText("RIGHT", { exact: true }).click();
  await button(page, "▶ Start").click();
  await page.waitForTimeout(300);
}

const yellow = (number) => ({ family: "DISCIPLINE", row: "FOR", tile: "Yellow", player: { team: "FOR", number }, nx: 0.5, ny: 0.5 });
async function tagYellow(page, number) {
  await tagEvent(page, "football", yellow(number), null, { sport: "ladies_football" });
  await page.clock.runFor(1500); // past the autosave debounce, as on a device
}
/** The picker's status label for a home shirt number ("SIN BIN", "RED" or null) and whether the tile is disabled. */
const statusOf = (page, number) => readPickerStatus(page, "football", { family: "DISCIPLINE", row: "FOR", tile: "Yellow" }, number, { sport: "ladies_football" });
const stored = (page) => page.evaluate((k) => { try { return JSON.parse(localStorage.getItem(k) || "[]")[0] ?? null; } catch { return null; } }, KEY);
const storedJson = (page) => page.evaluate((k) => localStorage.getItem(k), KEY);

async function halfTimeAt(page, clock) {
  await advanceTo(page, clock);
  await button(page, "HT").click();
  await button(page, "End Half").click();
  await page.waitForTimeout(300);
  await page.clock.runFor(1500);
}
async function startSecondHalf(page) {
  await button(page, "START SECOND HALF").click();
  await page.waitForTimeout(300);
}
async function resume(page) {
  await page.getByText("Resume in-progress match").click();
  await page.waitForTimeout(300);
  const r = page.getByRole("button", { name: "RESUME MATCH", exact: true });
  if (await r.count()) await r.click();
}

// ── A: 30-min halves, Yellow at 27:00, half ended 30:00 ─────────────────────
{
  const fresh = await freshPage();
  const ctx = fresh.ctx;
  let page = fresh.page;
  await newLadiesMatch(page, 30, "Probe A");
  await advanceTo(page, mmss(27));
  await tagYellow(page, 6);
  const m1 = await stored(page);
  ck("A: the first Yellow is stored as one YELLOW_CARD at 27:00 (no separate Sin Bin event)", [{ kind: "YELLOW_CARD", clock: mmss(27), number: 6 }], (m1?.events ?? []).map((e) => ({ kind: e.kind, clock: e.matchClockSeconds, number: e.playerNumber })));
  ck("A: the match stores the Rule 327 discipline model", "LGFA_2026", m1?.disciplineModel ?? null);
  ck("A: 1H 27:00 — the player shows SIN BIN at once", { status: "SIN BIN", disabled: false }, await statusOf(page, 6));
  await advanceTo(page, mmss(29, 59));
  ck("A: 1H 29:59 — still SIN BIN", { status: "SIN BIN", disabled: false }, await statusOf(page, 6));
  await halfTimeAt(page, mmss(30));
  ck("A: Half Time at 30:00 stores the first half's end (playing clock)", mmss(30), (await stored(page))?.restoreContext?.firstHalfEndSeconds ?? null);
  await startSecondHalf(page);
  ck("A: 2H 00:00 — SIN BIN carried into the second half", { status: "SIN BIN", disabled: false }, await statusOf(page, 6));

  await advanceTo(page, mmss(3));
  await page.clock.runFor(1500);
  const beforeReload = await readClock(page);
  await page.reload();
  await resume(page);
  ck("A: reload + resume at 2H 03:00 — the clock resumes where it stopped", beforeReload, await readClock(page));
  ck("A: after reload (2H 03:00) — still SIN BIN", { status: "SIN BIN", disabled: false }, await statusOf(page, 6));

  await advanceTo(page, mmss(4));
  await button(page, "⏸ Pause").click();
  const paused = await readClock(page);
  await page.clock.runFor(10 * 60 * 1000);
  ck("A: a 10-minute pause at 2H 04:00 — the match clock does not move", paused, await readClock(page));
  ck("A: during the pause — still SIN BIN (only playing time counts)", { status: "SIN BIN", disabled: false }, await statusOf(page, 6));
  await button(page, "▶ Resume").click();

  await advanceTo(page, mmss(5));
  await page.clock.runFor(1500);
  const beforeClose = await readClock(page);
  await page.close();
  page = await ctx.newPage();
  await page.goto(`${baseUrl}/pro-tagger`);
  await resume(page);
  ck("A: tab closed and reopened at 2H 05:00 — the clock resumes where it stopped", beforeClose, await readClock(page));
  ck("A: after closing the tab (2H 05:00) — still SIN BIN", { status: "SIN BIN", disabled: false }, await statusOf(page, 6));

  await advanceTo(page, mmss(6, 59));
  ck("A: 2H 06:59 — still SIN BIN (7:00 of second-half play not yet served)", { status: "SIN BIN", disabled: false }, await statusOf(page, 6));
  await page.screenshot({ path: `${outDir}/screens/ladies-A-2H-0659.png` });
  await advanceTo(page, mmss(7));
  ck("A: 2H 07:00 — the sin bin has ended", { status: null, disabled: false }, await statusOf(page, 6));
  await page.screenshot({ path: `${outDir}/screens/ladies-A-2H-0700.png` });

  await advanceTo(page, mmss(12));
  await tagYellow(page, 6);
  ck("A: second Yellow at 2H 12:00 (after the sin bin ended) — RED, tile disabled", { status: "RED", disabled: true }, await statusOf(page, 6));
  ck("A: the second Yellow is stored as a YELLOW_CARD; no Red event is invented", ["YELLOW_CARD", "YELLOW_CARD"], ((await stored(page))?.events ?? []).map((e) => e.kind));
  // The referee shows the Red for the second Yellow: the coach can still record it for #6 (same dismissal).
  await tagEvent(page, "football", { ...yellow(6), tile: "Red" }, null, { sport: "ladies_football" });
  await page.clock.runFor(1500);
  ck("A: the Red shown for the second Yellow can be recorded for the dismissed player", ["YELLOW_CARD", "YELLOW_CARD", "RED_CARD"], ((await stored(page))?.events ?? []).map((e) => e.kind));
  ck("A: after that Red the player is RED and unselectable, on a Red tap too", { status: "RED", disabled: true }, await readPickerStatus(page, "football", { family: "DISCIPLINE", row: "FOR", tile: "Red" }, 6, { sport: "ladies_football" }));
  await button(page, "↩").click();
  await page.clock.runFor(1500);
  await button(page, "↩").click();
  await page.clock.runFor(1500);
  ck("A: undo the second Yellow — the player is no longer dismissed (the sin bin had ended)", { status: null, disabled: false }, await statusOf(page, 6));
  ck("A: after undo one event remains in storage", 1, ((await stored(page))?.events ?? []).length);
  await ctx.close();
}

// ── B: 30-min halves, Yellow at 27:00, half ended 32:00 (stoppage) ──────────
{
  const { ctx, page } = await freshPage();
  await newLadiesMatch(page, 30, "Probe B");
  await advanceTo(page, mmss(27));
  await tagYellow(page, 6);
  await halfTimeAt(page, mmss(32));
  ck("B: Half Time at 32:00 (first-half stoppage) stores 32:00 as the half's end", mmss(32), (await stored(page))?.restoreContext?.firstHalfEndSeconds ?? null);
  await startSecondHalf(page);
  await advanceTo(page, mmss(1));
  await tagYellow(page, 9);
  await advanceTo(page, mmss(3));
  await tagYellow(page, 9);
  ck("B: a second player's second Yellow at 2H 03:00, before their sin bin ended — RED", { status: "RED", disabled: true }, await statusOf(page, 9));
  await advanceTo(page, mmss(4, 59));
  ck("B: 2H 04:59 — the first player still SIN BIN (5:00 left after 5:00 served incl. stoppage)", { status: "SIN BIN", disabled: false }, await statusOf(page, 6));
  await advanceTo(page, mmss(5));
  ck("B: 2H 05:00 — the first player's sin bin has ended", { status: null, disabled: false }, await statusOf(page, 6));
  ck("B: the second player stays RED", { status: "RED", disabled: true }, await statusOf(page, 9));
  await ctx.close();
}

// ── C: 25-min halves (5-minute sin bin) ─────────────────────────────────────
{
  const { ctx, page } = await freshPage();
  await newLadiesMatch(page, 25, "Probe C");
  await advanceTo(page, mmss(5));
  await tagYellow(page, 7);
  await advanceTo(page, mmss(9, 59));
  ck("C: 25-min halves, Yellow at 05:00 — 09:59 still SIN BIN", { status: "SIN BIN", disabled: false }, await statusOf(page, 7));
  await advanceTo(page, mmss(10));
  ck("C: 25-min halves, Yellow at 05:00 — 10:00 the 5-minute sin bin has ended", { status: null, disabled: false }, await statusOf(page, 7));
  await advanceTo(page, mmss(24));
  await tagYellow(page, 6);
  await halfTimeAt(page, mmss(25));
  await startSecondHalf(page);
  await advanceTo(page, mmss(3, 59));
  ck("C: Yellow at 24:00, half ended 25:00 — 2H 03:59 still SIN BIN", { status: "SIN BIN", disabled: false }, await statusOf(page, 6));
  await advanceTo(page, mmss(4));
  ck("C: Yellow at 24:00, half ended 25:00 — 2H 04:00 the sin bin has ended", { status: null, disabled: false }, await statusOf(page, 6));
  await ctx.close();
}

// ── D: a match saved before the half's end was recorded ─────────────────────
{
  const fresh = await freshPage();
  const ctx = fresh.ctx;
  let page = fresh.page;
  await newLadiesMatch(page, 30, "Probe D");
  await advanceTo(page, mmss(27));
  await tagYellow(page, 6);
  await halfTimeAt(page, mmss(31));
  await startSecondHalf(page);
  await advanceTo(page, mmss(1));
  await page.clock.runFor(1500);
  await page.close();
  // As a match saved by an earlier version holds it: no recorded first-half end, no stored model.
  const pg0 = await ctx.newPage();
  await pg0.goto(`${baseUrl}/pro-tagger`);
  await pg0.evaluate((k) => {
    const all = JSON.parse(localStorage.getItem(k) || "[]");
    for (const m of all) { delete m.restoreContext.firstHalfEndSeconds; delete m.disciplineModel; }
    localStorage.setItem(k, JSON.stringify(all));
  }, KEY);
  await pg0.close();
  page = await ctx.newPage();
  await page.goto(`${baseUrl}/pro-tagger`);
  await resume(page);
  await advanceTo(page, mmss(6, 59));
  ck("D: no recorded half end — 2H 06:59 still SIN BIN (estimated end 30:00, the half length)", { status: "SIN BIN", disabled: false }, await statusOf(page, 6));
  await advanceTo(page, mmss(7));
  ck("D: no recorded half end — 2H 07:00 the sin bin has ended on the estimate", { status: null, disabled: false }, await statusOf(page, 6));
  await page.clock.runFor(1500);
  const m = await stored(page);
  ck("D: the estimate is never stored as a recorded half end", false, "firstHalfEndSeconds" in (m?.restoreContext ?? {}));
  ck("D: the match keeps the reading its events give (no Sin Bin card → Rule 327)", "LGFA_2026", m?.disciplineModel ?? null);
  await ctx.close();
}

// ── F: second-Yellow dismissal and its Red, through every path ──────────────
// The Discipline → Red tap is the only action that may pick a player dismissed by a second Yellow
// (to record the Red the referee shows — the same dismissal); the status itself never changes.
{
  const fresh = await freshPage();
  const ctx = fresh.ctx;
  let page = fresh.page;
  await newLadiesMatch(page, 30, "Probe F");
  const tapOf = (family, tile) => ({ family, row: "FOR", tile });
  const read = (family, tile) => readPickerStatus(page, "football", tapOf(family, tile), 6, { sport: "ladies_football" });
  const kinds = async () => ((await stored(page))?.events ?? []).map((e) => e.kind);
  const RED = { status: "RED", disabled: true };
  /** Taps the family tile, then clicks #6's picker button even if it is disabled (forced, as a stray
   *  tap would be); returns whether the capture moved past the picker. Leaves the flow cancelled. */
  async function forcePick(family, tile) {
    await tapTile(page, "football", tapOf(family, tile), { sport: "ladies_football" });
    await page.evaluate(() => {
      document.querySelectorAll("[data-audit-player]").forEach((x) => x.removeAttribute("data-audit-player"));
      const hits = Array.from(document.querySelectorAll("button")).filter((b) => b.innerText.split("\n")[0].trim() === "6");
      if (hits.length === 1) hits[0].setAttribute("data-audit-player", "1");
    });
    await page.locator("[data-audit-player='1']").click({ force: true, timeout: 2000 }).catch(() => {});
    await page.waitForTimeout(300);
    const stillPicking = (await page.getByRole("button", { name: "No player / Unknown" }).count()) > 0;
    await button(page, "Cancel").click();
    await page.clock.runFor(1500);
    return !stillPicking;
  }

  await advanceTo(page, mmss(10));
  await tagYellow(page, 6);
  await advanceTo(page, mmss(12));
  await tagYellow(page, 6);
  ck("F: a second Yellow dismisses at once — RED on a Discipline → Yellow tap", RED, await read("DISCIPLINE", "Yellow"));
  ck("F: dismissed — RED and unselectable for a normal playing action (Point)", RED, await read("POINT", "Play"));
  ck("F: dismissed — RED and unselectable for a normal playing action (Wide)", RED, await read("WIDE", "Play"));
  ck("F: a forced pick for a Point is refused (no event stored)", { movedOn: false, kinds: ["YELLOW_CARD", "YELLOW_CARD"] }, { movedOn: await forcePick("POINT", "Play"), kinds: await kinds() });
  ck("F: on the Discipline → Red tap only, the player can be picked (label not shown on that tap)", { status: null, disabled: false }, await read("DISCIPLINE", "Red"));
  ck("F: after cancelling the Red tap, the normal RED presentation returns", RED, await read("DISCIPLINE", "Yellow"));
  ck("F: after cancelling, still RED for a Point", RED, await read("POINT", "Play"));
  ck("F: cancelling stored nothing", ["YELLOW_CARD", "YELLOW_CARD"], await kinds());
  ck("F: control — the forced-pick helper does move on where the player is selectable (Red tap; then cancelled, nothing stored)", { movedOn: true, kinds: ["YELLOW_CARD", "YELLOW_CARD"] }, { movedOn: await forcePick("DISCIPLINE", "Red"), kinds: await kinds() });
  await tagEvent(page, "football", { ...yellow(6), tile: "Red" }, null, { sport: "ladies_football" });
  await page.clock.runFor(1500);
  ck("F: the explicit Red is recorded once", ["YELLOW_CARD", "YELLOW_CARD", "RED_CARD"], await kinds());
  ck("F: after the Red, a second Red tap shows RED, unselectable", RED, await read("DISCIPLINE", "Red"));
  ck("F: a forced duplicate Red is refused (no event stored)", { movedOn: false, kinds: ["YELLOW_CARD", "YELLOW_CARD", "RED_CARD"] }, { movedOn: await forcePick("DISCIPLINE", "Red"), kinds: await kinds() });

  await page.clock.runFor(1500);
  await page.close();
  page = await ctx.newPage();
  await page.goto(`${baseUrl}/pro-tagger`);
  await resume(page);
  ck("F: closed and reopened — every event kept", ["YELLOW_CARD", "YELLOW_CARD", "RED_CARD"], await kinds());
  ck("F: reopened — RED on a Yellow tap", RED, await read("DISCIPLINE", "Yellow"));
  ck("F: reopened — RED on a Red tap (the Red is recorded)", RED, await read("DISCIPLINE", "Red"));
  ck("F: reopened — RED for a Point", RED, await read("POINT", "Play"));

  await button(page, "↩").click();
  await page.clock.runFor(1500);
  ck("F: undo the Red — still dismissed by the second Yellow (RED on a Yellow tap)", RED, await read("DISCIPLINE", "Yellow"));
  ck("F: undo the Red — the Red can be recorded again on a Red tap", { status: null, disabled: false }, await read("DISCIPLINE", "Red"));
  await button(page, "↩").click();
  await page.clock.runFor(1500);
  ck("F: undo the second Yellow — back to the running sin bin (first Yellow at 10:00)", { status: "SIN BIN", disabled: false }, await read("DISCIPLINE", "Yellow"));
  ck("F: undo the second Yellow — selectable for a Point again", { status: "SIN BIN", disabled: false }, await read("POINT", "Play"));
  await ctx.close();
}

// ── E: viewing a saved match writes nothing ─────────────────────────────────
{
  const { ctx, page } = await freshPage();
  await newLadiesMatch(page, 30, "Probe E");
  await advanceTo(page, mmss(10));
  await tagYellow(page, 6);
  await halfTimeAt(page, mmss(30));
  await startSecondHalf(page);
  await advanceTo(page, mmss(30));
  await button(page, "FT").click();
  await button(page, "Finish Match").click();
  await page.waitForTimeout(300);
  await button(page, "⋯ Options").click();
  await page.waitForTimeout(150);
  await button(page, "Save Match").click();
  await page.clock.runFor(1500);
  // A saved match from an earlier version: no stored model.
  await page.evaluate((k) => { const all = JSON.parse(localStorage.getItem(k) || "[]"); for (const m of all) delete m.disciplineModel; localStorage.setItem(k, JSON.stringify(all)); }, KEY);
  const before = await storedJson(page);
  await page.goto(`${baseUrl}/pro-tagger`);
  await page.getByText("Saved Matches").click();
  await page.waitForTimeout(300);
  await button(page, "Review match").click();
  await page.waitForTimeout(800);
  await page.clock.runFor(3000);
  ck("E: opening a saved match in Review (view only) leaves storage byte-for-byte unchanged", true, before != null && before === (await storedJson(page)));
  await ctx.close();
}

await browser.close();
writeFileSync(`${outDir}/state/ladies-sinbin-timing-probe.json`, JSON.stringify({ checks }, null, 1));
const failed = checks.filter((c) => !c.pass);
console.log(`${checks.length - failed.length}/${checks.length} ladies sin-bin timing checks passed`);
for (const f of failed) console.log(`FAIL ${f.check}: expected ${JSON.stringify(f.expected)} | actual ${JSON.stringify(f.actual)}`);
