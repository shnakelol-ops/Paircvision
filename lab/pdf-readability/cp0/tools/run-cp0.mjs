// run-cp0.mjs — Checkpoint 0 prototypes (EXPERIMENT).
//   node run-cp0.mjs <saved.json> <productionLedger.json> <outDir> [devBaseUrl]
// The chain and intelligence prototypes take their figures from what the production page drew
// (ledger.json from tools/export-trial.mjs for the same saved match): label/value pairs, the
// insight sentences and notes. Nothing is recalculated.
import { chromium } from "playwright";
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { join } from "node:path";

const [savedPath, ledgerPath, outDir, base = "http://localhost:5300", variantArg = "", pagesDir = ""] = process.argv.slice(2);
const saved = JSON.parse(readFileSync(savedPath, "utf8"))[0];
const ledger = JSON.parse(readFileSync(ledgerPath, "utf8"));
const home = saved.homeTeamName, away = saved.awayTeamName;
const px = (t) => +(/(\d+(?:\.\d+)?)px/.exec(t.font)?.[1] ?? 0);
const pageBy = (title) => ledger.find((p) => p.texts.some((t) => t.t === title && t.y < 60));
const body = (p) => p.texts.filter((t) => !t.nested && t.t.trim() && t.y > 90 && t.y < 1040);
let BOUNDS = [600, 1250];
const colOf = (x) => BOUNDS.filter((b) => x >= b).length;
// "Ballyland…" (production truncation) → the full team name.
const fullName = (s) => {
  // Longest prefix of a team name (whole words, may contain spaces) immediately followed by "…".
  for (const team of [home, away].sort((a, b) => b.length - a.length)) {
    for (let k = team.length - 1; k >= 3; k--) { const stem = team.slice(0, k).trimEnd(); if (s.includes(stem + "…")) { s = s.split(stem + "…").join(team); break; } }
  }
  return s;
};

function pairs(p, skip = new Set()) {
  const T = body(p).filter((t) => !skip.has(t));
  const vals = T.filter((t) => t.align === "right");
  const used = new Set();
  const out = [];
  for (const L of T.filter((t) => t.align !== "right").sort((a, b) => a.y - b.y || a.x - b.x)) {
    // A value belongs to the column whose right edge it is anchored to (≈ 300 px right of the next column start).
    const cand = vals.filter((v) => !used.has(v) && Math.abs(v.y - L.y) <= 10 && v.x > L.x && colOf(v.x - 300) === colOf(L.x)).sort((a, b) => a.x - b.x)[0];
    if (cand) used.add(cand);
    out.push({ col: colOf(L.x), y: L.y, label: fullName(L.t), value: cand ? fullName(cand.t) : null, px: px(L) });
  }
  const orphans = vals.filter((v) => !used.has(v)).map((v) => ({ col: colOf(v.x - 400), y: v.y, label: "", value: fullName(v.t) }));
  return { list: [...out, ...orphans], orphans };
}
const joinLines = (lines) => { const out = []; for (const l of lines) { if (/^•/.test(l) || !out.length) out.push(l); else out[out.length - 1] += " " + l; } return out; };

// Turnover Chain Analysis
const toP = pageBy("Turnover Chain Analysis");
const toInsightTexts = body(toP).filter((t) => px(t) <= 15 && t.x > 1250);
const to = pairs(toP, new Set(toInsightTexts));
const insights = joinLines(toInsightTexts.sort((a, b) => a.y - b.y).map((t) => t.t));
// Restart Chain Analysis
const reP = pageBy("Restart Chain Analysis");
const reNoteTexts = body(reP).filter((t) => px(t) <= 17 && t.align !== "right");
const re = pairs(reP, new Set(reNoteTexts));
const notes = [reNoteTexts.filter((t) => t.x < 600).sort((a, b) => a.y - b.y).map((t) => t.t).join(" "), ...reNoteTexts.filter((t) => t.x >= 600).map((t) => t.t)].filter(Boolean);
// Intelligence Summary
const inP = pageBy("Intelligence Summary");
const inT = body(inP);
const heroes = inT.filter((t) => px(t) >= 40);
const heroCol = (x) => (x < 960 ? 0 : 1);
const captions = heroes.map((h) => inT.find((t) => Math.abs(t.x - h.x) <= 6 && t.y > h.y && t.y - h.y < 40));
const sentT = inT.filter((t) => px(t) === 19 && t.x < 600 && t.y > 700);
const sentences = sentT.sort((a, b) => a.y - b.y).reduce((acc, t) => { if (!acc.length || /[.)]$/.test(acc[acc.length - 1])) acc.push(t.t); else acc[acc.length - 1] += " " + t.t; return acc; }, []).map(fullName);
const cmpHead = inT.find((t) => t.t === "TEAM COMPARISON");
const cmpRows = inT.filter((t) => cmpHead && t.y > cmpHead.y + 40 && Math.abs(t.x - cmpHead.x) <= 4 && t.t !== "METRIC");
const cmpVals = new Set();
const compare = cmpRows.map((r) => { const v = inT.filter((t) => Math.abs(t.y - r.y) <= 4 && t.x > r.x + 200).sort((a, b) => a.x - b.x); v.forEach((x) => cmpVals.add(x)); return { metric: r.t, a: v[0]?.t ?? "—", b: v[1]?.t ?? "—" }; });
const legendT = inT.filter((t) => px(t) <= 16 && t.y > 980);
const skip = new Set([...heroes, ...captions.filter(Boolean), ...sentT, ...cmpRows, ...cmpVals, ...legendT, cmpHead, ...inT.filter((t) => t.t === "METRIC")]);
BOUNDS = [960];
const intel = pairs(inP, skip);
const kpis = heroes.map((h, i) => ({ col: -1, x: heroCol(h.x), y: h.y, label: captions[i]?.t ?? "", value: h.t }));

// Match Summary (production page 1): scores and every label/value row, both teams, as drawn.
const msP = ledger[0];
const msT = msP.texts.filter((t) => t.t.trim());
const big = msT.filter((t) => px(t) >= 90).sort((a, b) => a.x - b.x);
const heads = msT.filter((t) => px(t) >= 48 && px(t) <= 52).sort((a, b) => a.x - b.x);
const secHeads = msT.filter((t) => px(t) === 21 && t.x < 960);
const rowL = msT.filter((t) => px(t) >= 20 && px(t) <= 23 && t.align === "left" && t.y > 470);
const valAt = (l, dx) => msT.find((t) => t.align === "right" && Math.abs(t.y - l.y) <= 3 && t.x > l.x + dx - 520 && t.x < l.x + dx + 520 && px(t) === 26 && (dx === 0 ? t.x < (l.x < 960 ? (l.x < 500 ? 480 : 940) : 1e9) : true));
const sections = secHeads.sort((a, b) => a.x - b.x || a.y - b.y).map((h) => {
  const col = rowL.filter((l) => l.x < 960 && Math.abs(l.x - (h.x - 4)) <= 4).sort((a, b) => a.y - b.y);
  const next = secHeads.filter((o) => Math.abs(o.x - h.x) <= 4 && o.y > h.y).sort((a, b) => a.y - b.y)[0];
  const rows = col.filter((l) => l.y > h.y && (!next || l.y < next.y)).map((l) => {
    const a = msT.find((t) => t.align === "right" && Math.abs(t.y - l.y) <= 3 && t.x > l.x && t.x - l.x < 460);
    const lb = msT.find((t) => t.align === "left" && t.t === l.t && Math.abs(t.y - l.y) <= 3 && t.x > 960 && Math.abs(t.x - (l.x + 940)) <= 6);
    const b = lb && msT.find((t) => t.align === "right" && Math.abs(t.y - lb.y) <= 3 && t.x > lb.x && t.x - lb.x < 460);
    return { label: l.t, a: a?.t ?? "—", b: b?.t ?? "—" };
  });
  return { label: h.t, rows };
});
void valAt;
const msSummary = { home, away, homeHeader: heads[0]?.t ?? home, awayHeader: heads[1]?.t ?? away, homeScore: big[0]?.t ?? "", awayScore: big[1]?.t ?? "",
  subtitle: msT.find((t) => t.y > 70 && t.y < 100 && t.x < 100)?.t ?? "", eventsNote: msT.find((t) => /total events/.test(t.t))?.t ?? "", sections };
// Shot Pitch Maps (production page): panel titles/counts as drawn, and the rendered page itself.
const spIdx = ledger.findIndex((p) => p.texts.some((t) => t.t === "Shot Pitch Maps" && t.y < 60));
const spT = spIdx >= 0 ? ledger[spIdx].texts : [];
const pTitles = spT.filter((t) => /SHOTS$/.test(t.t)).sort((a, b) => a.y - b.y || a.x - b.x)
  .map((t) => ({ title: fullName(t.t.replace(/ SHOTS$/, "").replace(/^(1H|2H) — /, "$1 — ")), count: spT.find((c) => c.align === "right" && Math.abs(c.y - t.y) <= 3 && c.x > t.x)?.t ?? "" }));
const pitchEvents = spT.find((t) => /events$/.test(t.t))?.t ?? "";
const pitchPng = pagesDir && spIdx >= 0 ? "data:image/png;base64," + readFileSync(join(pagesDir, `p${String(spIdx + 1).padStart(2, "0")}.png`)).toString("base64") : undefined;

const opts = {
  pairs: { turnover: [...to.list], restart: [...re.list], intel: [...kpis, ...intel.list] },
  insights, notes, sentences, compare, legend: legendT.map((t) => fullName(t.t)),
  variants: variantArg ? variantArg.split(",") : ["cards-4", "cards-4-full", "cards-6", "timeline", "timeline-portrait", "turnover-chain", "restart-chain", "intelligence"],
  summary: msSummary, pitchPng, pitchTitles: pTitles, pitchEvents,
};
mkdirSync(outDir, { recursive: true });
writeFileSync(join(outDir, "source-pairs.json"), JSON.stringify({ turnover: to, restart: re, intel, kpis, insights, notes, sentences, compare, legend: opts.legend }, null, 1));

const browser = await chromium.launch();
const page = await browser.newPage();
const errors = [];
page.on("pageerror", (e) => errors.push(e.message));
page.on("console", (m) => { if (m.type() === "error") errors.push(m.text().slice(0, 300)); });
await page.goto(`${base}/lab/pdf-readability/cp0/harness.html`);
await page.waitForFunction(() => window.cp0ready === true, null, { timeout: 120000 });
const res = await page.evaluate(([s, o]) => window.cp0.run(s, o), [saved, opts]);
const summary = { errors, home: res.home, away: res.away, sport: res.sport, hiddenTags: res.hiddenTags, fractionalClocks: res.fracClocks, pitchRects: res.pitchRects, variants: {} };
for (const o of res.outs) {
  const d = join(outDir, o.name); mkdirSync(d, { recursive: true });
  if (o.pdf) writeFileSync(join(d, `${o.name}.pdf`), Buffer.from(o.pdf, "base64"));
  o.pages.forEach((p, i) => writeFileSync(join(d, `p${String(i + 1).padStart(2, "0")}.png`), Buffer.from(p.png.split(",")[1], "base64")));
  writeFileSync(join(d, "texts.json"), JSON.stringify(o.pages.map((p) => ({ w: p.w, h: p.h, texts: p.texts, meta: p.meta }))));
  summary.variants[o.name] = { pages: o.pages.length, buildMs: o.ms, encodeMs: o.encMs, pdfBytes: o.pdfBytes };
}
writeFileSync(join(outDir, "players.json"), JSON.stringify(res.players, null, 1));
writeFileSync(join(outDir, "timeline.json"), JSON.stringify(res.timeline, null, 1));
writeFileSync(join(outDir, "summary.json"), JSON.stringify(summary, null, 1));
console.log(JSON.stringify(summary));
await browser.close();
