// run-phase2.mjs — Phase 2 information-design trials (EXPERIMENT).
//
//   node run-phase2.mjs <saved.json> <productionLedger.json> <outDir> <font> [devBaseUrl]
//
// <productionLedger.json>: ledger.json from tools/export-trial.mjs (theme "baseline") for the
// same saved match — the Swing Timeline items are taken from what production drew.
// Needs the Vite DEV server of the repo root (it serves lab/pdf-readability/phase2/harness.html
// and compiles the production modules it imports).
import { chromium } from "playwright";
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { join } from "node:path";

const [savedPath, ledgerPath, outDir, font = "inter", base = "http://localhost:5300"] = process.argv.slice(2);
const saved = JSON.parse(readFileSync(savedPath, "utf8"))[0];
const ledger = JSON.parse(readFileSync(ledgerPath, "utf8"));

// ── Swing Timeline items exactly as production drew them ─────────────────────
const swingPage = ledger.find((p) => p.texts.some((r) => r.t === "Match Swing Timeline" && r.y < 60));
const T = swingPage.texts.filter((r) => !r.nested);
const items = []; const empty = [];
for (let i = 0; i < T.length; i++) {
  const r = T[i];
  if (r.y < 80 || r.y > 1040 || /^(FIRST|SECOND) HALF$/.test(r.t)) continue;
  if (/^18px/.test(r.font) && r.align === "right" && T[i + 1] && /^bold 24px/.test(T[i + 1].font) && T[i + 2]) {
    items.push({ half: r.x < 960 ? 1 : 2, clock: r.t, title: T[i + 1].t, cat: T[i + 2].t, colour: T[i + 1].fill });
    i += 2; continue;
  }
  empty.push({ half: r.x < 960 ? 1 : 2, text: r.t, font: r.font });
}
const footer = T.find((r) => r.y > 1040 && /events?$/.test(r.t))?.t ?? "";
const subtitle = T.find((r) => r.y > 50 && r.y < 70 && r.x < 100)?.t ?? "";
const swing = { items, empty, footer, subtitle, home: saved.homeTeamName, away: saved.awayTeamName };

const variants = ["font-specimen", "v1-table-roboto", "v1-table", "v2-categorised", "v3-cards-4", "v3-cards-6", "v4-dashboard",
  "scoring-breakdown-roboto", "scoring-breakdown", "swing-timeline"];

mkdirSync(outDir, { recursive: true });
const browser = await chromium.launch({ executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE || undefined });
const page = await browser.newPage();
const errors = [];
page.on("pageerror", (e) => errors.push(e.message));
page.on("console", (m) => { if (m.type() === "error") errors.push(m.text().slice(0, 300)); });
await page.goto(`${base}/lab/pdf-readability/phase2/harness.html`);
await page.waitForFunction(() => window.pv2ready === true, null, { timeout: 120000 });
const t0 = Date.now();
const res = await page.evaluate(([s, o]) => window.pv2.run(s, o), [saved, { font, swing, variants }]);
const wall = Date.now() - t0;
const summary = { font, wallMs: wall, fontLoadMs: res.fontMs, fontTimes: res.fontTimes, errors, attributionNote: res.attributionNote,
  swingItemsFromProduction: items.length, swingEmptyMessages: empty, variants: {} };
for (const o of res.outs) {
  const d = join(outDir, o.name); mkdirSync(d, { recursive: true });
  writeFileSync(join(d, `${o.name}.pdf`), Buffer.from(o.pdf, "base64"));
  o.pages.forEach((p, i) => writeFileSync(join(d, `p${String(i + 1).padStart(2, "0")}.png`), Buffer.from(p.png.split(",")[1], "base64")));
  writeFileSync(join(d, "coverage.json"), JSON.stringify(o.pages.map((p) => p.coverage)));
  writeFileSync(join(d, "texts.json"), JSON.stringify(o.pages.map((p) => p.texts)));
  writeFileSync(join(d, "sizes.json"), JSON.stringify(o.pages.map((p) => p.sizes)));
  summary.variants[o.name] = { pages: o.pages.length, buildMs: o.ms, pdfBytes: o.pdfBytes, truncations: o.pages.flatMap((p) => p.truncations) };
}
writeFileSync(join(outDir, "players.json"), JSON.stringify(res.players, null, 1));
writeFileSync(join(outDir, "font-metrics.json"), JSON.stringify(res.metrics, null, 1));
writeFileSync(join(outDir, "swing-input.json"), JSON.stringify(swing, null, 1));
writeFileSync(join(outDir, "summary.json"), JSON.stringify(summary, null, 1));
console.log(JSON.stringify({ wall, errors: errors.length, variants: summary.variants }, null, 0));
await browser.close();
