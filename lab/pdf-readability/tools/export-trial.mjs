// export-trial.mjs — PDF visual readability EXPERIMENT (not production).
//
//   node lab/pdf-readability/tools/export-trial.mjs <saved-matches.json> <outDir> <theme> [baseUrl]
//
//   theme: baseline | refined-dark | professional-light | probe
//
// Seeds the app's saved-match store with <saved-matches.json> (the store dump the
// Event Stats laboratory writes as state/final.json), opens Saved Matches →
// Review match → Full Review PDF in the REAL production build, and saves:
//
//   <outDir>/<theme>/full-review.pdf      the file the app downloaded
//   <outDir>/<theme>/pages/pNN.png        every page canvas, lossless, at the
//                                         moment the app rasterised it
//   <outDir>/<theme>/ledger.json          every fillText per page (text, font,
//                                         position, colour) for integrity checks
//   <outDir>/<theme>/strokes.json         every stroked / thin filled line per page
//   <outDir>/<theme>/timing.json          export wall time and JS heap figures
//
// The theme is applied by an init script (../browser/theme-layer.js) that remaps
// colours and font weights on CanvasRenderingContext2D at draw time. No
// application source file is changed, so page builders, statistics and layout
// code are byte-identical to production.

import { chromium } from "playwright";
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const [storePath, outRoot, theme = "baseline", baseUrl = "http://localhost:5199"] = process.argv.slice(2);
if (!storePath || !outRoot) {
  console.error("usage: export-trial.mjs <saved-matches.json> <outDir> <theme> [baseUrl]");
  process.exit(2);
}
const store = readFileSync(storePath, "utf8");
const outDir = join(outRoot, process.env.PV_NOCAPTURE ? `${theme}-timing` : theme);
mkdirSync(join(outDir, "pages"), { recursive: true });

const themeLayer = readFileSync(join(here, "../browser/theme-layer.js"), "utf8");

const browser = await chromium.launch({ executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE || undefined });
const context = await browser.newContext({ viewport: { width: 430, height: 932 }, acceptDownloads: true });
// PV_NOCAPTURE=1: timing run — the theme still applies but no PNG / ledger capture is taken.
const capture = !process.env.PV_NOCAPTURE;
await context.addInitScript({ content: `window.__PV_THEME_NAME = ${JSON.stringify(theme)}; window.__PV_CAPTURE = ${capture};\n${themeLayer}` });
await context.addInitScript(({ s }) => {
  // Seed once, before the app reads the store.
  if (!sessionStorage.getItem("__pv_seeded")) {
    localStorage.setItem("pitchflow_pro_tagger_matches_v1", s);
    sessionStorage.setItem("__pv_seeded", "1");
  }
}, { s: store });

const page = await context.newPage();
const errors = [];
page.on("pageerror", (e) => { if (!/ServiceWorker/.test(e.message)) errors.push(e.message); });
page.on("console", (m) => { if (m.type() === "error" && !/ServiceWorker|sw\.js/.test(m.text())) errors.push(m.text().slice(0, 300)); });
await page.clock.install({ time: new Date("2026-10-23T14:00:00Z") });

await page.goto(`${baseUrl}/pro-tagger`);
await page.getByText("Saved Matches").click();
await page.getByRole("button", { name: "Review match", exact: true }).first().click();
await page.waitForTimeout(400);

await page.evaluate(() => { window.__pvPages = []; window.__pvT0 = performance.now(); });
// JS heap sampled through the DevTools protocol while the export runs.
const cdp = await context.newCDPSession(page);
await cdp.send("Performance.enable");
const heapNow = async () => { try { const { metrics } = await cdp.send("Performance.getMetrics"); return metrics.find((m) => m.name === "JSHeapUsedSize")?.value ?? null; } catch { return null; } };
const heap0 = await heapNow();
let heapPeak = heap0 ?? 0;
const dl = page.waitForEvent("download", { timeout: 180000 });
const t0 = Date.now();
await page.getByRole("button", { name: "Full Match Report", exact: true }).first().click();
let done = false; let download;
dl.then((d) => { done = true; download = d; });
for (let i = 0; i < 900 && !done; i++) { await page.clock.runFor(200).catch(() => {}); await page.waitForTimeout(50); const h = await heapNow(); if (h) heapPeak = Math.max(heapPeak, h); }
if (!done) throw new Error("no download");
const wallMs = Date.now() - t0;
await download.saveAs(join(outDir, "full-review.pdf"));

const pages = await page.evaluate(() => window.__pvPages);
const heap1 = { used: await heapNow(), peak: heapPeak };
const ledger = [];
const strokes = [];
pages.forEach((p, i) => {
  const n = String(i + 1).padStart(2, "0");
  writeFileSync(join(outDir, "pages", `p${n}.png`), Buffer.from(p.png.split(",")[1], "base64"));
  ledger.push({ page: i + 1, texts: p.texts });
  strokes.push({ page: i + 1, lines: p.lines });
});
writeFileSync(join(outDir, "ledger.json"), JSON.stringify(ledger));
writeFileSync(join(outDir, "strokes.json"), JSON.stringify(strokes));
const inventory = await page.evaluate(() => window.__pvInventory ?? null);
if (inventory) writeFileSync(join(outDir, "colour-inventory.json"), JSON.stringify(inventory, null, 1));
writeFileSync(join(outDir, "timing.json"), JSON.stringify({ theme, wallMs, pages: pages.length, heapBefore: heap0, heapAfter: heap1.used, heapPeakSampled: heap1.peak, errors }, null, 1));
console.log(JSON.stringify({ theme, wallMs, pages: pages.length, errors: errors.length }));
await browser.close();
