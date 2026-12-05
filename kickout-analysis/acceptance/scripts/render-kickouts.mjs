// render-kickouts.mjs — drives the REAL app (Saved Matches → Review → Match Analysis → Kickouts)
// and saves the PNG the app itself encodes for each half / team, plus what it drew.
//
//   node render-kickouts.mjs <saved-store.json> <outDir> [baseUrl] [FT|HT]
//
// <saved-store.json> is a Guardian run's state/final.json (a saved-matches list). "HT" turns the
// match into a half-time save (first-half events only, state HALF_TIME) so the half-time
// behaviour is exercised end to end. Output: <outDir>/<name>.png and <outDir>/captured.json.
import { chromium } from "playwright";
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";

const [storePath, outDir, baseUrl = "http://localhost:5199", mode = "FT"] = process.argv.slice(2);
const KEY = "pitchflow_pro_tagger_matches_v1";
mkdirSync(outDir, { recursive: true });
const store = JSON.parse(readFileSync(storePath, "utf8"));
const m = store[0];
if (mode === "HT") {
  m.events = m.events.filter((e) => e.period === "1H");
  m.eventCount = m.events.length;
  m.restoreContext = { ...(m.restoreContext ?? {}), matchState: "HALF_TIME", currentHalf: 1, matchTimeSeconds: 1800 };
}
const [W, H] = (process.env.VIEWPORT ?? "412x915").split("x").map(Number);

const CAPTURE = () => {
  const P = CanvasRenderingContext2D.prototype;
  const texts = new WeakMap();
  const oFill = P.fillText;
  P.fillText = function (t, x, y, ...r) { const a = texts.get(this.canvas) ?? []; a.push(String(t)); texts.set(this.canvas, a); return oFill.call(this, t, x, y, ...r); };
  window.__pngs = [];
  const oBlob = HTMLCanvasElement.prototype.toBlob;
  HTMLCanvasElement.prototype.toBlob = function (cb, ...a) {
    const rec = { w: this.width, h: this.height, texts: texts.get(this) ?? [], dataUrl: null };
    try { rec.dataUrl = this.toDataURL("image/png"); } catch { /* ignore */ }
    window.__pngs.push(rec);
    return oBlob.call(this, cb, ...a);
  };
};

const browser = await chromium.launch({ executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE || undefined });
const ctx = await browser.newContext({ viewport: { width: W, height: H }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 });
await ctx.addInitScript(CAPTURE);
const page = await ctx.newPage();
const errors = [];
page.on("pageerror", (e) => { if (!/ServiceWorker/.test(e.message)) errors.push(e.message); });
await page.goto(`${baseUrl}/pro-tagger`);
await page.evaluate(([k, v]) => localStorage.setItem(k, v), [KEY, JSON.stringify(store)]);
const before = await page.evaluate((k) => localStorage.getItem(k), KEY);
await page.goto(`${baseUrl}/pro-tagger`);
await page.getByText("Saved Matches").tap();
await page.waitForTimeout(300);
await page.getByRole("button", { name: "Review match", exact: true }).first().tap();
await page.waitForTimeout(600);
const dialog = page.getByRole("dialog", { name: "Match Analysis" });
const idle = async () => { for (let i = 0; i < 120; i++) { if (!(await dialog.getByText(/^Creating /).count())) break; await page.waitForTimeout(150); } };
await page.getByRole("button", { name: /Match Analysis \(PNG\)/ }).first().tap();
await dialog.waitFor();
await idle();
await page.evaluate(() => { window.__pngs = []; });
await dialog.getByRole("tab", { name: /^(Kickouts|Puckouts)$/ }).tap();
await idle();
for (let i = 0; i < 100 && !(await page.evaluate(() => window.__pngs.length)); i++) await page.waitForTimeout(150);
await page.waitForTimeout(300);
const initial = (await page.evaluate(() => window.__pngs)).at(-1);

const out = [];
const layout = async (label) => page.evaluate((label) => {
  const d = document.querySelector('[role="dialog"]');
  const box = (el) => { const r = el.getBoundingClientRect(); return { x: +r.x.toFixed(1), y: +r.y.toFixed(1), w: +r.width.toFixed(1), h: +r.height.toFixed(1) }; };
  const tabs = [...d.querySelectorAll('[role="tab"]')].map((t) => ({ text: t.textContent, ...box(t), clipped: t.scrollWidth > t.clientWidth + 1 }));
  const btns = [...d.querySelectorAll("button")].map((b) => ({ text: b.textContent, ...box(b), clipped: b.scrollWidth > b.clientWidth + 1 }));
  const img = d.querySelector("img");
  return { label, docScrollW: document.documentElement.scrollWidth, innerW: window.innerWidth, tabs, btns, img: img ? box(img) : null, overflowX: document.documentElement.scrollWidth > window.innerWidth };
}, label);

async function take(name, half, team) {
  if (name === "our-1H") {
    // The tab opens on the first half for the Home team: that render is the first capture.
    writeFileSync(`${outDir}/${name}.png`, Buffer.from(initial.dataUrl.split(",")[1], "base64"));
    await page.screenshot({ path: `${outDir}/${name}.screen-${W}x${H}.png` });
    out.push({ name, half, team, available: true, w: initial.w, h: initial.h, texts: initial.texts, layout: await layout(name) });
    return;
  }
  await page.evaluate(() => { window.__pngs = []; });
  const g = dialog.getByRole("group", { name: "Half" }).getByRole("button", { name: half === "1H" ? "1st half" : "2nd half", exact: true });
  const disabled = await g.isDisabled();
  if (disabled) { out.push({ name, half, team, available: false }); return; }
  await g.tap(); await idle();
  await dialog.getByRole("group", { name: "Team" }).getByRole("button", { name: team, exact: true }).tap();
  await idle();
  for (let i = 0; i < 100 && !(await page.evaluate(() => window.__pngs.length)); i++) await page.waitForTimeout(150);
  await page.waitForTimeout(300);
  const recs = await page.evaluate(() => window.__pngs);
  const rec = recs.at(-1);
  if (!rec) { out.push({ name, half, team, available: true, missing: true }); return; }
  writeFileSync(`${outDir}/${name}.png`, Buffer.from(rec.dataUrl.split(",")[1], "base64"));
  await page.screenshot({ path: `${outDir}/${name}.screen-${W}x${H}.png` });
  out.push({ name, half, team, available: true, w: rec.w, h: rec.h, texts: rec.texts, layout: await layout(name) });
}
const home = m.homeTeamName, away = m.awayTeamName;
await take("our-1H", "1H", home);
await take("our-2H", "2H", home);
await take("opp-1H", "1H", away);
await take("opp-2H", "2H", away);
const secondHalfDisabled = await dialog.getByRole("group", { name: "Half" }).getByRole("button", { name: "2nd half", exact: true }).isDisabled();
const after = await page.evaluate((k) => localStorage.getItem(k), KEY);
await browser.close();
writeFileSync(`${outDir}/captured.json`, JSON.stringify({ mode, viewport: `${W}x${H}`, home, away, matchState: m.restoreContext?.matchState, storageUnchanged: before === after, pageErrors: errors, secondHalfDisabled, out }, null, 1));
console.log(JSON.stringify({ mode, viewport: `${W}x${H}`, storageUnchanged: before === after, pageErrors: errors, secondHalfDisabled, shots: out.map((o) => ({ n: o.name, a: o.available, w: o.w, h: o.h, ovf: o.layout?.overflowX })) }));
