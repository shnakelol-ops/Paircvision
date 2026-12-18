#!/usr/bin/env node
// Event Stats PNG export capture (Guardian V1, C4 — Export Consistency Audit). Real UI.
//
//   node run-export-png-probe.mjs <store.json> <outDir> [baseUrl] [--live]
//
// Saved (default): <store.json> is runs/X/state/final.json, opened from Saved Matches → Review match.
// Live (--live): <store.json> is runs/X/state/HT.json (the in-progress match at half-time), resumed
// and opened from the live screen's ⋯ Options → Match Analysis (the live data path).
//
// Loads a copy of a saved Golden Match (the store as the browser run left it) into a fresh profile,
// opens Saved Matches → Review match → Match Analysis and renders every page the app offers:
// Dashboard, Scoring and Turnovers, at HT and FT, for each team on the two map pages. For every PNG
// it records what the app actually drew — each fillText / strokeText (text, position, measured
// width, font) and each filled colour of the marker layer — on the canvas the PNG was encoded from
// (HTMLCanvasElement.toBlob), and saves the encoded PNG itself. Nothing is read from the view model:
// the comparison (compare-exports.mjs) works from this capture and the independent ledgers only.
//
// Saved matches also generate the Review Intelligence Pack (three PNG cards, IP-1).
//
// Writes <outDir>/state/png-exports.json and <outDir>/png/<page>-<period>[-<team>].png (+ pack-*.png).

import { chromium } from "playwright";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { CHROME } from "./ui-driver.mjs";

const args = process.argv.slice(2);
const LIVE = args.includes("--live");
const [finalStatePath, outDir, baseUrl = "http://localhost:5199"] = args.filter((a) => a !== "--live");
mkdirSync(`${outDir}/state`, { recursive: true });
mkdirSync(`${outDir}/png`, { recursive: true });
const KEY = "pitchflow_pro_tagger_matches_v1";
const store = readFileSync(finalStatePath, "utf8");
const saved = JSON.parse(store)[0];

// ── Canvas capture (installed before any app code runs) ─────────────────────
const CAPTURE = () => {
  const texts = new WeakMap(), fills = new WeakMap();
  const push = (map, canvas, rec) => { let a = map.get(canvas); if (!a) { a = []; map.set(canvas, a); } a.push(rec); };
  const P = CanvasRenderingContext2D.prototype;
  for (const fn of ["fillText", "strokeText"]) {
    const orig = P[fn];
    P[fn] = function (t, x, y, maxWidth) {
      try {
        const m = this.measureText(String(t));
        const tr = this.getTransform();
        const sx = Math.hypot(tr.a, tr.b) || 1;
        push(texts, this.canvas, {
          t: String(t), fn, x: +(tr.a * x + tr.c * y + tr.e).toFixed(1), y: +(tr.b * x + tr.d * y + tr.f).toFixed(1),
          w: +(m.width * sx).toFixed(1), asc: +((m.actualBoundingBoxAscent || 0) * sx).toFixed(1), desc: +((m.actualBoundingBoxDescent || 0) * sx).toFixed(1),
          font: this.font, align: this.textAlign, base: this.textBaseline, fill: String(fn === "fillText" ? this.fillStyle : this.strokeStyle), maxWidth: maxWidth ?? null,
        });
      } catch { /* capture must never break rendering */ }
      return orig.apply(this, arguments);
    };
  }
  // Path geometry (device pixels): the bounding box of the current path, so a marker can be told
  // from a legend swatch or a tile accent by where it is drawn and how big it is.
  const bb = new WeakMap();
  const addPt = (c, x, y) => { const tr = c.getTransform(); const X = tr.a * x + tr.c * y + tr.e, Y = tr.b * x + tr.d * y + tr.f; const b = bb.get(c) ?? { x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity }; b.x0 = Math.min(b.x0, X); b.y0 = Math.min(b.y0, Y); b.x1 = Math.max(b.x1, X); b.y1 = Math.max(b.y1, Y); bb.set(c, b); };
  const oBegin = P.beginPath; P.beginPath = function (...a) { bb.delete(this); return oBegin.apply(this, a); };
  for (const fn of ["moveTo", "lineTo"]) { const o = P[fn]; P[fn] = function (x, y, ...r) { try { addPt(this, x, y); } catch { /* ignore */ } return o.call(this, x, y, ...r); }; }
  const oArc = P.arc; P.arc = function (x, y, r, ...rest) { try { addPt(this, x - r, y - r); addPt(this, x + r, y + r); } catch { /* ignore */ } return oArc.call(this, x, y, r, ...rest); };
  for (const fn of ["fill", "stroke"]) {
    const orig = P[fn];
    P[fn] = function (...a) {
      try {
        const b = bb.get(this);
        push(fills, this.canvas, { fn, style: String(fn === "fill" ? this.fillStyle : this.strokeStyle).toLowerCase(), alpha: this.globalAlpha,
          box: b && Number.isFinite(b.x0) ? { cx: +((b.x0 + b.x1) / 2).toFixed(1), cy: +((b.y0 + b.y1) / 2).toFixed(1), w: +(b.x1 - b.x0).toFixed(1), h: +(b.y1 - b.y0).toFixed(1) } : null });
      } catch { /* ignore */ }
      return orig.apply(this, a);
    };
  }
  const origDraw = P.drawImage;
  P.drawImage = function (src, ...rest) {
    try {
      if (src instanceof HTMLCanvasElement) {
        for (const r of texts.get(src) ?? []) push(texts, this.canvas, { ...r, nested: true });
        for (const r of fills.get(src) ?? []) push(fills, this.canvas, { ...r, nested: true });
      }
    } catch { /* ignore */ }
    return origDraw.call(this, src, ...rest);
  };
  window.__pngs = [];
  const origToBlob = HTMLCanvasElement.prototype.toBlob;
  HTMLCanvasElement.prototype.toBlob = function (cb, ...args) {
    const canvas = this, rec = { w: canvas.width, h: canvas.height, texts: texts.get(canvas) ?? [], fills: fills.get(canvas) ?? [], dataUrl: null };
    try { rec.dataUrl = canvas.toDataURL("image/png"); } catch { /* ignore */ }
    window.__pngs.push(rec);
    return origToBlob.call(this, cb, ...args);
  };
};

const browser = await chromium.launch({ executablePath: CHROME });
const ctx = await browser.newContext({ viewport: { width: 430, height: 932 } });
await ctx.addInitScript(CAPTURE);
const page = await ctx.newPage();
const errors = [];
page.on("pageerror", (e) => { if (!/ServiceWorker/.test(e.message)) errors.push(e.message); });
await page.goto(`${baseUrl}/pro-tagger`);
await page.evaluate(([k, v]) => localStorage.setItem(k, v), [KEY, store]);
const before = await page.evaluate((k) => localStorage.getItem(k), KEY);
await page.goto(`${baseUrl}/pro-tagger`);
if (LIVE) {
  await page.getByText("Resume in-progress match").click();
  await page.waitForTimeout(300);
  const r = page.getByRole("button", { name: "RESUME MATCH", exact: true });
  if (await r.count()) await r.click();
  await page.waitForTimeout(300);
} else {
  await page.getByText("Saved Matches").click();
  await page.waitForTimeout(300);
  await page.getByRole("button", { name: "Review match", exact: true }).first().click();
  await page.waitForTimeout(600);
}
const openScreen = async () => {
  if (LIVE) { await page.getByRole("button", { name: "⋯ Options", exact: true }).first().click(); await page.waitForTimeout(150); }
  await page.getByRole("button", { name: /^Match Analysis(?:\s|$)/ }).first().click();
};
const dialog = page.getByRole("dialog", { name: "Match Analysis" });
const exports = [];
const waitIdle = async () => {
  for (let i = 0; i < 100; i++) { if (!(await dialog.getByText(/^Creating /).count())) break; await page.waitForTimeout(150); }
};
// The screen keeps each rendered page (page, half, team) for as long as it is open, so each target
// is taken in a freshly opened screen whose LAST state is the target, visited for the first time:
// the latest PNG encoded there is the target's.
async function capture(pageId, label, period, team, teamName) {
  const name = `${pageId}-${period}${team ? `-${team}` : ""}`;
  await page.evaluate(() => { window.__pngs = []; });
  await openScreen();
  await dialog.waitFor();
  await waitIdle();
  await dialog.getByRole("tab", { name: label, exact: true }).click();
  await waitIdle();
  const half = dialog.getByRole("group", { name: "Half" }).getByRole("button", { name: period, exact: true });
  if (await half.isDisabled()) { exports.push({ name, page: pageId, period, team, unavailable: true }); await dialog.getByRole("button", { name: "← Back" }).click(); return; }
  await half.click();
  await waitIdle();
  if (teamName) { await dialog.getByRole("group", { name: "Team" }).getByRole("button", { name: teamName, exact: true }).click(); await waitIdle(); }
  for (let i = 0; i < 100 && !(await page.evaluate(() => window.__pngs.length)); i++) await page.waitForTimeout(150);
  await waitIdle();
  await page.waitForTimeout(300);
  const shown = await dialog.locator("img").count();
  const recs = await page.evaluate(() => { const r = window.__pngs; window.__pngs = []; return r; });
  const rec = recs.at(-1);
  if (!rec) exports.push({ name, page: pageId, period, team, missing: true, renders: 0 });
  else {
    if (rec.dataUrl) writeFileSync(`${outDir}/png/${name}.png`, Buffer.from(rec.dataUrl.split(",")[1], "base64"));
    exports.push({ name, page: pageId, period, team, renders: recs.length, previewShown: shown > 0, w: rec.w, h: rec.h, texts: rec.texts, fills: rec.fills });
  }
  await dialog.getByRole("button", { name: "← Back" }).click();
  await page.waitForTimeout(200);
}
for (const [pageId, label] of [["dashboard", "Dashboard"], ["scoring", "Scoring"], ["turnovers", "Turnovers"]]) {
  for (const period of ["HT", "FT"]) {
    if (pageId === "dashboard") await capture(pageId, label, period, null, null);
    else for (const [team, teamName] of [["home", saved.homeTeamName], ["away", saved.awayTeamName]]) await capture(pageId, label, period, team, teamName);
  }
}
// Player Analysis (Players tab): ONE CARD PER PLAYER. The Players screen is opened once per (half, team);
// every group is chosen with the "Player group" buttons and its players are visited with "Next player"
// (each card is rendered for the first time in that screen, so the newest PNG encoded is the card shown).
const GROUPS = [["goalkeeper", "GK"], ["defenders", "Defenders"], ["midfielders", "Midfield"], ["forwards", "Forwards"], ["substitutes", "Subs"]];
async function nextCard() {
  for (let i = 0; i < 100 && !(await page.evaluate(() => window.__pngs.length)); i++) await page.waitForTimeout(150);
  await waitIdle();
  await page.waitForTimeout(250);
  const recs = await page.evaluate(() => { const r = window.__pngs; window.__pngs = []; return r; });
  return recs;
}
async function capturePlayerScreen(period, team, teamName) {
  if (process.env.PROBE_VERBOSE) console.log("capture players", period, team);
  await page.evaluate(() => { window.__pngs = []; });
  await openScreen();
  await dialog.waitFor();
  await waitIdle();
  await dialog.getByRole("tab", { name: "Players", exact: true }).click();
  await waitIdle();
  const half = dialog.getByRole("group", { name: "Half" }).getByRole("button", { name: period, exact: true });
  if (await half.isDisabled()) {
    for (const [group] of GROUPS) exports.push({ name: `players-${group}-p1-${period}-${team}`, page: "players", group, pageIndex: 0, pageCount: 1, period, team, unavailable: true });
    await dialog.getByRole("button", { name: "← Back" }).click();
    return;
  }
  await half.click();
  await waitIdle();
  await dialog.getByRole("group", { name: "Team" }).getByRole("button", { name: teamName, exact: true }).click();
  await waitIdle();
  let first = await nextCard(); // the Players tab opens on GK: the card rendered for this half and team is the GK card
  for (const [group, groupLabel] of GROUPS) {
    if (group !== "goalkeeper") await page.evaluate(() => { window.__pngs = []; });
    const groupBtn = dialog.getByRole("group", { name: "Player group" }).getByRole("button", { name: groupLabel, exact: true });
    if (group !== "goalkeeper") await groupBtn.click(); // GK is already selected (clicking it again would only show the cached card)
    await waitIdle();
    const chips = dialog.getByRole("group", { name: "Player", exact: true }).getByRole("button");
    const players = (await chips.count()) || 1;
    for (let k = 0; k < players; k++) {
      const name = `players-${group}-p${k + 1}-${period}-${team}`;
      if (k > 0) { await page.evaluate(() => { window.__pngs = []; }); await dialog.getByRole("button", { name: "Next player", exact: true }).click(); await waitIdle(); }
      const recs = group === "goalkeeper" && k === 0 ? first : await nextCard();
      const rec = recs.at(-1);
      const chipLabel = (await chips.count()) ? await chips.nth(k).getAttribute("aria-label") : null;
      if (!rec) exports.push({ name, page: "players", group, pageIndex: k, pageCount: players, period, team, chipLabel, missing: true, renders: 0 });
      else {
        if (rec.dataUrl) writeFileSync(`${outDir}/png/${name}.png`, Buffer.from(rec.dataUrl.split(",")[1], "base64"));
        exports.push({ name, page: "players", group, pageIndex: k, pageCount: players, period, team, chipLabel, renders: recs.length, w: rec.w, h: rec.h, texts: rec.texts, fills: rec.fills });
      }
    }
  }
  await dialog.getByRole("button", { name: "← Back" }).click();
  await page.waitForTimeout(200);
}
for (const period of ["HT", "FT"]) {
  for (const [team, teamName] of [["home", saved.homeTeamName], ["away", saved.awayTeamName]]) await capturePlayerScreen(period, team, teamName);
}
// Live only: Options → Share Summary PNG → Save Image (the summary card the live screen shares).
let summary = null;
if (LIVE) {
  await page.evaluate(() => { window.__pngs = []; });
  await page.getByRole("button", { name: "⋯ Options", exact: true }).first().click();
  await page.waitForTimeout(150);
  await page.getByRole("button", { name: "Share Summary PNG", exact: true }).first().click();
  const save = page.getByRole("dialog", { name: "Share" }).getByRole("button", { name: /Save Image/ }).first();
  await save.click().catch(() => {});
  for (let i = 0; i < 60 && !(await page.evaluate(() => window.__pngs.length)); i++) await page.waitForTimeout(150);
  const rec = (await page.evaluate(() => window.__pngs)).at(-1);
  if (rec) {
    if (rec.dataUrl) writeFileSync(`${outDir}/png/summary-HT.png`, Buffer.from(rec.dataUrl.split(",")[1], "base64"));
    summary = { name: "summary-HT", w: rec.w, h: rec.h, texts: rec.texts };
  }
}
// Saved only (IP-1, final release): Review → Options → Generate (Intelligence Pack) (three PNG cards).
// Each card is identified by the title it draws, not by encoding order (the cards render in parallel).
let pack = null;
if (!LIVE) {
  await page.evaluate(() => { window.__pngs = []; });
  await page.getByRole("button", { name: "Options", exact: true }).first().click(); // Review → Options (bottom of the menu)
  await page.getByRole("button", { name: "Generate", exact: true }).first().click();
  for (let i = 0; i < 80 && (await page.evaluate(() => window.__pngs.length)) < 3; i++) await page.waitForTimeout(150);
  await page.waitForTimeout(300);
  const recs = await page.evaluate(() => { const r = window.__pngs; window.__pngs = []; return r; });
  const TITLES = [["pack-restarts", "Restart Outcomes"], ["pack-turnovers-frees", "Turnover & Free Outcomes"], ["pack-impact", "Match Impact"]];
  pack = { renders: recs.length, cards: [] };
  for (const [cardName, title] of TITLES) {
    const rec = recs.find((r) => r.texts.some((t) => !t.nested && t.t === title));
    if (!rec) { pack.cards.push({ name: cardName, missing: true }); continue; }
    if (rec.dataUrl) writeFileSync(`${outDir}/png/${cardName}.png`, Buffer.from(rec.dataUrl.split(",")[1], "base64"));
    pack.cards.push({ name: cardName, title, w: rec.w, h: rec.h, texts: rec.texts });
  }
}
const after = await page.evaluate((k) => localStorage.getItem(k), KEY);
await browser.close();
writeFileSync(`${outDir}/state/png-exports.json`, JSON.stringify({
  source: LIVE ? "live" : "saved", matchState: saved.restoreContext?.matchState ?? null,
  match: { id: saved.id, sport: saved.sport, home: saved.homeTeamName, away: saved.awayTeamName },
  storageUnchanged: before === after, pageErrors: errors, exports, summary, pack,
}, null, 1));
console.log(`${exports.filter((e) => !e.missing && !e.unavailable).length} PNG exports captured (${exports.filter((e) => e.missing).length} missing)`);
