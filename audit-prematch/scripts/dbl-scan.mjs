import { chromium } from "playwright";
import { readFileSync, writeFileSync } from "node:fs";
import { CHROME, markTile } from "../persistence/ui-driver.mjs";
const BASE = "http://localhost:5199";
const fx = JSON.parse(readFileSync(new URL("../fixtures/match-H.json", import.meta.url), "utf8"));
const combos = [["POINT","FOR","Play"],["WIDE","FOR","Play"],["GOAL","OPP","Play"],["TWO_POINT","FOR","Play"],["TURNOVER","FOR","Tackle"],["TURNOVER","OPP","KP Error"],["FREE","FOR","Won"],["FREE","FOR","Conceded"],["SHOT","OPP","Block/Save"],["SIDELINE","FOR","Won"],["DISCIPLINE","FOR","Yellow"],["RESTART","FOR","Clean"],["RESTART","OPP","Break"]].map(([family,row,tile])=>({family,row,tile}));
const browser = await chromium.launch({ executablePath: CHROME });
const out = [];
for (const e of combos) {
  const ctx = await browser.newContext({ viewport: { width: 360, height: 780 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true });
  const page = await ctx.newPage();
  await page.goto(`${BASE}/pro-tagger`);
  page.setDefaultTimeout(10000);
  await page.getByText("New Match").tap();
  await page.getByRole("button", { name: "Gaelic Football", exact: true }).tap();
  await page.getByPlaceholder("e.g. Kilkenny").fill("Home FC"); await page.getByPlaceholder("e.g. Tipperary").fill("Away FC");
  await page.getByText("Continue → Squads").tap(); await page.getByText("Go To Game").first().tap();
  await page.getByText("RIGHT", { exact: true }).tap(); await page.getByRole("button", { name: "▶ Start", exact: true }).tap();
  const store = () => page.evaluate(() => JSON.parse(localStorage.getItem("pitchflow_pro_tagger_matches_v1") || "[]")[0]?.events ?? []);
  const name = `${e.family}/${e.row}/${e.tile}`;
  let sel; try { sel = await markTile(page, "football", e.family, e.row, e.tile); } catch { out.push({ combo: name, result: "tile not found" }); await ctx.close(); continue; }
  const tb = await page.locator(sel).boundingBox();
  const cx = tb.x + tb.width / 2, cy = tb.y + tb.height / 2;
  await page.touchscreen.tap(cx, cy); await page.waitForTimeout(120); await page.touchscreen.tap(cx, cy); await page.waitForTimeout(300);
  const picker = await page.getByRole("button", { name: "No player / Unknown" }).count();
  let state = picker ? "picker still open" : "picker closed by 2nd tap";
  if (!picker) {
    const svg = page.locator("svg[aria-label='Pitch - tap to place event']");
    try { const bx = await svg.boundingBox(); await page.touchscreen.tap(bx.x + bx.width * 0.5, bx.y + bx.height * (e.row === 'FOR' ? 0.8 : 0.2) * 1.0); } catch (err) { state += " (no pitch prompt: " + String(err.message).split("\n")[0].slice(0, 60) + ")"; }
    await page.waitForTimeout(1200);
  }
  const evs = await store();
  const ev = evs[0];
  out.push({ combo: name, state, events: evs.length, player: ev ? (ev.playerId ? `#${ev.playerNumber}` : "none") : "no event", kind: ev?.kind });
  await ctx.close();
}
console.log(out.map((o) => JSON.stringify(o)).join("\n")); writeFileSync(process.argv[2], JSON.stringify(out, null, 1));
await browser.close();
