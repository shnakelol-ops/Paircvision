#!/usr/bin/env node
// Four-sport isolation: planted-defect detection (Guardian V1, Phase B).
//
//   node lab/event-stats/tools/planted-defects.mjs <disposable-clone> [--only P1,P3] [--no-browser]
//
// Plants one sport-specific application defect at a time IN A DISPOSABLE CLONE of this repository
// (never in the working tree: the tool refuses to run on the repository it lives in), runs the
// laboratory there, and requires that the defect is detected — as new failures that the registers
// do not explain — in the affected sport ONLY. Every other sport's results must be exactly what
// they were before the defect was planted. Each plant is reverted (git checkout) before the next.
//
// Engine laboratory (all six Golden Matches, vitest) runs for every plant. Browser plants also
// build the clone, serve it on port 5399 and run the browser laboratory over the matches listed
// (and the cross-sport switching test), with persistence and offline runs left out.
//
// Plants made while the Phase B findings are still open must not be absorbed by them (notAbsorbed):
// P10 (LF-2) and P11 (CF-1) the same way for Ladies Football and camogie report figures.
// Camogie plants made while CF-2's five sideline events are still missing (P5, P7, P8, P9) must ALSO
// surface as UNCLASSIFIED failures in match F in the engine (P9 is report-only, so browser only) and the browser laboratories — they
// must never be absorbed into CF-2. P5 changes statistics that CF-2 already explains (the score
// lines): at least one row that CF-2 explained before the plant must become UNCLASSIFIED.
//
// Writes <clone>/lab/event-stats/out/planted-defects.json and prints a summary. Exit 0 only when
// every planted defect was detected in exactly its own sport.

import { execFileSync, spawn, spawnSync } from "node:child_process";
import { existsSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const args = process.argv.slice(2);
const CLONE = resolve(args[0] ?? "");
const ONLY = args.includes("--only") ? args[args.indexOf("--only") + 1].split(",") : null;
const BROWSER = !args.includes("--no-browser");
const HERE = resolve(fileURLToPath(new URL("../../..", import.meta.url)));
if (!args[0] || !existsSync(join(CLONE, ".git")) || !existsSync(join(CLONE, "node_modules"))) {
  console.error("usage: planted-defects.mjs <disposable clone with node_modules>"); process.exit(2);
}
if (CLONE === HERE) { console.error("refusing to plant defects in the working repository — pass a disposable clone"); process.exit(2); }
const LAB = join(CLONE, "lab/event-stats");
const SPORT_OF_MATCH = { A: "football", B: "football", C: "hurling", D: "hurling", E: "ladies_football", F: "camogie" };

/** Each plant: one exact replacement in the app (must occur once), the sport it must affect, and
 *  the browser scope (matches) it is checked over in addition to the engine laboratory. */
const PLANTS = [
  { id: "P1", sport: "camogie", what: "camogie 2PT family offers a football source (Play) — only the sideline puck can score two",
    file: "src/pro-tagger/pro-tagger-families.ts", find: `      { label: "Play", hideForSports: ["camogie"] },`, replace: `      { label: "Play" },`, browser: [] },
  { id: "P2", sport: "camogie", what: "camogie offers a Sin Bin discipline option",
    file: "src/pro-tagger/pro-tagger-discipline.ts", find: `  if (sport === "gaelic") {\n    return ["YELLOW_CARD", "SIN_BIN", "RED_CARD"];`, replace: `  if (sport === "gaelic" || sport === "camogie") {\n    return ["YELLOW_CARD", "SIN_BIN", "RED_CARD"];`, browser: [] },
  { id: "P3", sport: "ladies_football", what: "Ladies Football live screen says P/O (puck-out) instead of K/O",
    file: "src/pro-tagger/pro-tagger-families.ts", find: `  return isHurlingOrCamogie(sport) ? "P/O" : "K/O";`, replace: `  return isHurlingOrCamogie(sport) || sport === "ladies_football" ? "P/O" : "K/O";`, browser: [], engineBlind: true },
  { id: "P4", sport: "ladies_football", what: "Ladies Football kickout owner taken from the tapped side (restart misclassification)",
    file: "src/pro-tagger/pro-tagger-families.ts", find: `  return PRO_TAGGER_FAMILIES.filter((f) => !f.hideForSports?.includes(sport));`, replace: `  return PRO_TAGGER_FAMILIES.filter((f) => !f.hideForSports?.includes(sport)).map((f) => (sport === "ladies_football" && f.id === "RESTART" ? { ...f, ownerImplicitFromTappedSide: true } : f));`, browser: [] },
  { id: "P5", sport: "camogie", what: "camogie Goal tiles record a 1-point score (goal value)",
    file: "src/pro-tagger/pro-tagger-families.ts", find: `  return PRO_TAGGER_FAMILIES.filter((f) => !f.hideForSports?.includes(sport));`, replace: `  return PRO_TAGGER_FAMILIES.filter((f) => !f.hideForSports?.includes(sport)).map((f) => (sport === "camogie" && f.id === "GOAL" ? { ...f, id: "POINT" as typeof f.id } : f));`, browser: ["F"], noCrossSport: true, notAbsorbed: { finding: "CF-2", match: "F" } },
  { id: "P6", sport: "camogie", what: "camogie PDFs say Kickout instead of Puckout",
    file: "src/stats/reviewPdfExport.ts", find: `function koLabel(sport: PitchSport): string {\n  return isPuck(sport) ? "Puckout" : "Kickout";`, replace: `function koLabel(sport: PitchSport): string {\n  return isPuck(sport) && sport !== "camogie" ? "Puckout" : "Kickout";`, browser: ["C", "F"], engineBlind: true, noCrossSport: true },
  { id: "P7", sport: "camogie", what: "camogie Turnover family no longer offers the Tackle tile (unrelated capture defect, not in the rules probes)",
    file: "src/pro-tagger/pro-tagger-families.ts", find: `  if (family.id !== "DISCIPLINE") return offered;`, replace: `  if (sport === "camogie" && family.id === "TURNOVER") return offered.filter((t) => t.label !== "Tackle");\n  if (family.id !== "DISCIPLINE") return offered;`, browser: ["F"], noCrossSport: true, notAbsorbed: { finding: "CF-2", match: "F" } },
  { id: "P8", sport: "camogie", what: "camogie puck-out owner taken from the tapped side (unrelated statistical defect)",
    file: "src/pro-tagger/pro-tagger-families.ts", find: `  return PRO_TAGGER_FAMILIES.filter((f) => !f.hideForSports?.includes(sport));`, replace: `  return PRO_TAGGER_FAMILIES.filter((f) => !f.hideForSports?.includes(sport)).map((f) => (sport === "camogie" && f.id === "RESTART" ? { ...f, ownerImplicitFromTappedSide: true } : f));`, browser: ["F"], noCrossSport: true, notAbsorbed: { finding: "CF-2", match: "F" } },
  { id: "P9", sport: "camogie", what: "camogie saved-match reports leave out turnovers won (unrelated statistical defect, reports only)",
    file: "src/pro-tagger/pro-tagger-review-adapter.ts", find: `    events:           toEventStatsReportEvents(m.events),`, replace: `    events:           toEventStatsReportEvents(m.sport === "camogie" ? m.events.filter((e) => e.kind !== "TURNOVER_WON") : m.events),`, browser: ["F"], noCrossSport: true, notAbsorbed: { finding: "CF-2", match: "F" }, engineBlind: true },
  // P10: LF-2 explained the red-card rows until C3 repaired it; they now pass, so the plant must make
  // them fail as UNCLASSIFIED (mustSurface) — and nothing may be absorbed by a register entry.
  { id: "P10", sport: "ladies_football", what: "Ladies Football saved-match reports leave out red cards (the rows LF-2 explained before C3)",
    file: "src/pro-tagger/pro-tagger-review-adapter.ts", find: `    events:           toEventStatsReportEvents(m.events),`, replace: `    events:           toEventStatsReportEvents(m.sport === "ladies_football" ? m.events.filter((e) => e.kind !== "RED_CARD") : m.events),`, browser: ["E"], noCrossSport: true, notAbsorbed: { finding: "LF-2", match: "E" }, mustSurface: "Red cards", engineBlind: true },
  { id: "P11", sport: "camogie", what: "camogie saved-match reports leave out 45s won (the values behind CF-1's '45' rows)",
    file: "src/pro-tagger/pro-tagger-review-adapter.ts", find: `    events:           toEventStatsReportEvents(m.events),`, replace: `    events:           toEventStatsReportEvents(m.sport === "camogie" ? m.events.filter((e) => e.kind !== "FORTY_FIVE_WON") : m.events),`, browser: ["F"], noCrossSport: true, notAbsorbed: { finding: "CF-1", match: "F" }, mustSurface: "value under the label shown", engineBlind: true },
  { id: "P12", sport: "hurling", what: "hurling saved-match reports credit every event without a player to that team's #1 (Player Breakdown rows BL-L1 already explains)",
    file: "src/pro-tagger/pro-tagger-review-adapter.ts", find: `    events:           toEventStatsReportEvents(m.events),`, replace: `    events:           toEventStatsReportEvents(m.sport === "hurling" ? m.events.map((e) => { if (e.playerId) return e; const sq = e.teamSide === "FOR" ? m.homeSquad : m.awaySquad; const p1 = sq.players.find((x) => x.number === 1); return p1 ? { ...e, playerId: p1.id, playerName: p1.name, playerNumber: 1, squadId: sq.id } : e; }) : m.events),`, browser: ["D"], noCrossSport: true, notAbsorbed: { finding: "BL-L1", match: "D" }, registeredStat: true, engineBlind: true },
  // Re-introductions of the defects repaired in C1 (CF-1, XS-1, LF-1). Their register entries are
  // gone, so each must come back as new UNCLASSIFIED failures in its own sport only.
  { id: "R1", sport: "camogie", what: "CF-1 re-introduced: camogie shows the end-line free as \"65\" again",
    file: "src/pro-tagger/pro-tagger-families.ts", find: `  altLabel: "65",\n  altForSports: ["hurling"],\n};`, replace: `  altLabel: "65",\n  altForSports: ["hurling", "camogie"],\n};`, browser: ["F"] },
  { id: "R2", sport: "camogie", what: "CF-1 stored code broken: camogie 45 events stored as \"45\" instead of the historical \"65\"",
    file: "src/pro-tagger/pro-tagger-families.ts", find: `  return sport === "camogie" && displayLabel === "45" ? "65" : displayLabel;`, replace: `  return displayLabel;`, browser: ["F"], noCrossSport: true },
  { id: "R3", sport: "camogie", what: "XS-1 re-introduced: camogie Goal offers a Mark source again",
    file: "src/pro-tagger/pro-tagger-families.ts", find: `      { label: "Mark", hideForSports: ["camogie"] },\n      FORTY_FIVE_TILE,\n    ],\n    hasMinus: true,\n  },\n  {\n    id: "POINT",`, replace: `      { label: "Mark" },\n      FORTY_FIVE_TILE,\n    ],\n    hasMinus: true,\n  },\n  {\n    id: "POINT",`, browser: [] },
  { id: "R4", sport: "ladies_football", what: "LF-1 re-introduced: Ladies Football 2PT family offers a Penalty tile again",
    file: "src/pro-tagger/pro-tagger-families.ts", find: `      { label: "Penalty", hideForSports: ["ladies_football", "camogie"] },`, replace: `      { label: "Penalty", hideForSports: ["camogie"] },`, browser: [] },
  { id: "R5", sport: "ladies_football", what: "LF-1 re-introduced: Ladies Football Review Edit offers a penalty two-pointer again",
    file: "src/pro-tagger/pro-tagger-review-edit.ts", find: `  sport === "ladies_football" && hasTag(e, "PENALTY");`, replace: `  false && sport === "ladies_football" && hasTag(e, "PENALTY");`, browser: ["E"], noCrossSport: true },
  // Re-introductions of CF-2 (repaired in C2): camogie sideline scoring.
  { id: "R6", sport: "camogie", what: "CF-2 re-introduced: camogie offers no 2PT family (the sideline two-pointer cannot be recorded)",
    file: "src/pro-tagger/pro-tagger-families.ts", find: `    hideForSports: ["hurling"],\n    hasMinus: true,\n  },\n  {\n    // Non-scoring`, replace: `    hideForSports: ["hurling", "camogie"],\n    hasMinus: true,\n  },\n  {\n    // Non-scoring`, browser: ["F"] },
  { id: "R7", sport: "camogie", what: "CF-2 broken: a sideline score is not counted as a placed ball",
    file: "src/stats/ledger/scoreLedger.ts", find: `  return src === "FREE" || src === "45" || src === "PENALTY" || src === "MARK" || src === "SIDELINE";`, replace: `  return src === "FREE" || src === "45" || src === "PENALTY" || src === "MARK";`, browser: ["F"], noCrossSport: true },
  { id: "R8", sport: "camogie", what: "CF-2 broken: Review Edit refuses to make a sideline score a sideline two-pointer",
    file: "src/pro-tagger/pro-tagger-review-edit.ts", find: `  sport === "camogie" && !hasTag(e, "SIDELINE");`, replace: `  sport === "camogie";`, browser: ["F"], noCrossSport: true, engineBlind: true },
  { id: "R9", sport: "camogie", what: "CF-2 broken: the Quick Review has no Sideline 2PT row",
    file: "src/pro-tagger/ProTaggerLiveScreen.tsx", find: `                      ...(session.sport === "camogie" ? [["Sideline 2PT", forCts.twoPointers, oppCts.twoPointers] as [string, number, number]] : []),`, replace: `                      ...([] as [string, number, number][]),`, browser: ["F"], noCrossSport: true, engineBlind: true },
  // Re-introductions of LF-2 / LF-2T (repaired in C3): Ladies Football discipline, LGFA Rule 327.
  { id: "R10", sport: "ladies_football", what: "LF-2 re-introduced: Ladies Football offers a separate Sin Bin card again",
    file: "src/pro-tagger/pro-tagger-discipline.ts", find: `  if (sport === "gaelic") {\n    return ["YELLOW_CARD", "SIN_BIN", "RED_CARD"];`, replace: `  if (sport === "gaelic" || sport === "ladies_football") {\n    return ["YELLOW_CARD", "SIN_BIN", "RED_CARD"];`, browser: ["E"] },
  { id: "R11", sport: "ladies_football", what: "LF-2 re-introduced: Ladies Football counts read the recorded cards only (a first Yellow is no sin bin)",
    file: "src/stats/discipline/disciplineInterpretation.ts", find: `  if (opts.sport !== "ladies_football") {`, replace: `  if (true) {`, browser: ["E"], noCrossSport: true },
  { id: "R12", sport: "ladies_football", what: "LF-2 broken: a Red after a second Yellow is counted as a second dismissal",
    file: "src/stats/discipline/disciplineInterpretation.ts", find: `      if (!(key && dismissed.has(key))) incident = { kind: "DISMISSAL", ...at };`, replace: `      incident = { kind: "DISMISSAL", ...at };`, browser: ["E"], noCrossSport: true },
  { id: "R13", sport: "ladies_football", what: "LF-2T re-introduced: a first-half sin bin stays active for the whole second half",
    file: "src/pro-tagger/pro-tagger-discipline.ts", find: `      const remaining = duration - Math.max(0, halfEnd - from.clock);`, replace: `      const remaining = Number.POSITIVE_INFINITY;`, browser: ["E"], noCrossSport: true },
  { id: "R14", sport: "ladies_football", what: "LF-2T broken: the recorded first-half end is ignored (stoppage time not served)",
    file: "src/stats/discipline/disciplineInterpretation.ts", find: `  if (recorded != null && Number.isFinite(recorded) && recorded >= 0) return { seconds: recorded, estimated: false };`, replace: `  void recorded;`, browser: ["E"], noCrossSport: true },
  // Re-introductions of the C4 export findings (repaired in C4R). Only the Export Consistency Audit
  // sees the exported PNGs, so these are engine-blind; `exports` names the matches the audit runs on.
  { id: "X1", sport: "football", what: "EX-1 re-introduced (football): Scoring Map counts scores with no recorded source as From play",
    file: "src/pro-tagger/dashboard/scoringMapView.ts", find: `scoreSource = direct === "PLACED" ? "PLACED" : direct === "UNATTRIBUTED" ? "UNATTRIBUTED" : "PLAY";`, replace: `scoreSource = direct === "PLACED" ? "PLACED" : direct === "UNATTRIBUTED" && source.sport !== "gaelic" ? "UNATTRIBUTED" : "PLAY";`, browser: ["B", "D"], exports: ["B", "D"], noCrossSport: true, engineBlind: true },
  { id: "X2", sport: "ladies_football", what: "EX-2 re-introduced (Ladies Football): Share Summary away-team Tackle / Press reads 0",
    file: "src/stats/statsShareCard.ts", find: `row(ctx,y,"Tackle / Press",String(hb.toTacklePress),String(ab.toTacklePress)); y+=42;`, replace: `row(ctx,y,"Tackle / Press",String(hb.toTacklePress),String(sport === "ladies_football" ? 0 : ab.toTacklePress)); y+=42;`, browser: ["E"], exports: ["E"], noCrossSport: true, engineBlind: true },
  { id: "X3", sport: "camogie", what: "EX-2 re-introduced (camogie): Share Summary says Kickouts",
    file: "src/stats/statsShareCard.ts", find: `head(puck ? "Puckouts" : "Kickouts");`, replace: `head(puck && sport !== "camogie" ? "Puckouts" : "Kickouts");`, browser: ["F"], exports: ["F"], noCrossSport: true, engineBlind: true },
  { id: "X4", sport: "hurling", what: "EX-2 re-introduced (hurling): Share Summary has no Discipline row",
    file: "src/stats/statsShareCard.ts", find: `  if (hasDiscipline){`, replace: `  if (hasDiscipline && sport !== "hurling"){`, browser: ["C"], exports: ["C"], noCrossSport: true, engineBlind: true },
].filter((p) => !ONLY || ONLY.includes(p.id));

const sh = (cmd, argv, opts = {}) => spawnSync(cmd, argv, { cwd: CLONE, encoding: "utf8", maxBuffer: 1 << 28, ...opts });
const readJson = (p) => JSON.parse(readFileSync(p, "utf8"));

const hasFinding = (classification, id) => new RegExp(`(^|\\+)${id}(\\+|$)`).test(classification ?? "");
/** Open findings watched for absorption: for every plant with notAbsorbed, NO watched finding may
 *  explain a check or row it did not explain before the plant (engine and browser). BL-L1 is the
 *  non-blocking match D entry: a defect it absorbed would neither block nor show as unclassified. */
const FINDING_IDS = ["CF-2", "LF-2", "CF-1", "BL-L1"];

/** Fresh results only: the report is deleted before the run and must be re-created by it (and be
 *  newer than the run's start); otherwise the plant fails instead of reading an earlier report. */
function freshReport(path, started, what) {
  if (!existsSync(path)) throw new Error(`${what} wrote no report (${path}) — no earlier report is reused`);
  if (statSync(path).mtimeMs < started) throw new Error(`${what} report ${path} predates this run`);
  return readJson(path);
}
let runCount = 0;
function engine() {
  const path = join(LAB, "out/engine-report.json"), started = Date.now();
  rmSync(path, { force: true });
  sh(process.execPath, ["node_modules/vitest/vitest.mjs", "run", "--config", "lab/event-stats/engine/vitest.lab.config.ts"]);
  const r = freshReport(path, started, "engine laboratory");
  runCount++;
  const per = {};
  for (const m of Object.keys(SPORT_OF_MATCH)) {
    const mine = r.checks.filter((c) => c.match === m && c.status !== "PASS");
    per[m] = { failed: mine.length, unclassified: mine.filter((c) => !c.classification).length, keys: mine.map((c) => c.key ?? c.stat).sort(),
      unclassifiedKeys: mine.filter((c) => !c.classification).map((c) => c.key),
      byFinding: Object.fromEntries(FINDING_IDS.map((id) => [id, mine.filter((c) => hasFinding(c.finding, id)).map((c) => c.key)])) };
  }
  return per;
}

let server = null;
async function serve() {
  const b = sh(process.execPath, ["node_modules/vite/bin/vite.js", "build"]);
  if (b.status !== 0) throw new Error(`build failed: ${b.stderr.slice(-800)}`);
  server = spawn(process.execPath, ["node_modules/vite/bin/vite.js", "preview", "--port", "5399", "--strictPort"], { cwd: CLONE, stdio: "ignore" });
  for (let i = 0; i < 60; i++) { try { const r = await fetch("http://localhost:5399/"); if (r.ok) return; } catch {} await new Promise((r) => setTimeout(r, 500)); }
  throw new Error("preview server did not start");
}
function unserve() { if (server) { server.kill("SIGTERM"); server = null; } }

/** Browser signals: results the registers do not explain (coverage/scope rows aside), by sport;
 *  and (lastBrowserByFinding) the failing results each watched register entry explains. */
let lastBrowserByFinding = {};
/** The sport a browser result belongs to: its match, its cross-sport sport, or — for constructed
 *  tests and aborted runs — the sport the test exercises (a failure there is never ignored). */
function sportOf(x) {
  if (x.area === "Cross-sport") return x.item.split(" ")[0];
  const text = `${x.area}: ${x.item}`;
  const m = text.match(/Match ([A-F])\b/);
  if (m) return SPORT_OF_MATCH[m[1]];
  if (/camogie/i.test(text)) return "camogie";
  if (/hurling/i.test(text)) return "hurling";
  if (/ladies/i.test(text)) return "ladies_football";
  if (/legacy/i.test(text)) return "football";
  return x.area;
}
function browser(matches, crossSport) {
  const path = join(LAB, "out/browser-report.json"), started = Date.now();
  rmSync(path, { force: true });
  sh(process.execPath, ["lab/event-stats/tools/run-browser-lab.mjs", "--base", "http://localhost:5399", "--matches", matches.join(","), "--no-persistence", "--no-offline", ...(crossSport ? [] : ["--no-cross-sport"])], { timeout: 30 * 60_000 });
  const r = freshReport(path, started, "browser laboratory");
  runCount++;
  lastBrowserByFinding = Object.fromEntries(FINDING_IDS.map((id) => [id, r.results.filter((x) => x.status === "FAIL" && hasFinding(x.classification, id)).map((x) => `${x.area}: ${x.item}`)]));
  const per = {};
  for (const x of r.results.filter((x) => x.classification === "UNCLASSIFIED" && !/^coverage — /.test(x.item))) {
    const sport = sportOf(x);
    (per[sport] ??= []).push(`${x.area}: ${x.item}`);
  }
  return per;
}

/** Export Consistency Audit over the matches just run (the browser laboratory left their states):
 *  every failed export check, by the sport of its match. Fresh report only. */
function exportAudit(matches) {
  const path = join(LAB, "out/export-audit.json"), started = Date.now();
  rmSync(path, { force: true });
  spawnSync(process.execPath, ["lab/event-stats/tools/run-export-audit.mjs", "--base", "http://localhost:5399", "--matches", matches.join(",")], { cwd: CLONE, stdio: "inherit", timeout: 40 * 60_000 });
  const r = freshReport(path, started, "export audit");
  const per = {};
  for (const f of r.failures) (per[SPORT_OF_MATCH[f.match]] ??= []).push(`Export ${f.match} ${f.source} ${f.png}: ${f.check}`);
  for (const p of r.problems) (per["export-audit"] ??= []).push(p);
  return per;
}

const report = { clone: CLONE, generatedAt: new Date().toISOString(), freshReportsOnly: true, plants: [] };
const baseline = engine();
let baseBrowser = null, baseBrowserByFinding = {};
const needBrowser = BROWSER && PLANTS.some((p) => p.browser.length || !p.noCrossSport);
const EXPORT_MATCHES = [...new Set(PLANTS.flatMap((p) => p.exports ?? []))].sort();
let baseExports = {};
if (needBrowser) {
  await serve();
  baseBrowser = browser(["B", "C", "D", "E", "F"].filter((m) => PLANTS.some((p) => p.browser.includes(m))), true); baseBrowserByFinding = lastBrowserByFinding;
  if (EXPORT_MATCHES.length) baseExports = exportAudit(EXPORT_MATCHES);
  unserve();
}
report.baseline = { engine: Object.fromEntries(Object.entries(baseline).map(([m, v]) => [m, { failed: v.failed, unclassified: v.unclassified }])), browserUnexplained: baseBrowser, exportFailures: baseExports };

for (const p of PLANTS) {
  const file = join(CLONE, p.file);
  const src = readFileSync(file, "utf8");
  const n = src.split(p.find).length - 1;
  if (n !== 1) { report.plants.push({ ...p, error: `patch site found ${n} times` }); continue; }
  writeFileSync(file, src.replace(p.find, p.replace));
  const out = { id: p.id, sport: p.sport, what: p.what, file: p.file };
  try {
    const e = engine();
    const changed = Object.keys(SPORT_OF_MATCH).filter((m) => e[m].unclassified > 0 || JSON.stringify(e[m].keys) !== JSON.stringify(baseline[m].keys));
    out.engine = { matchesChanged: changed, sportsChanged: [...new Set(changed.map((m) => SPORT_OF_MATCH[m]))], newUnclassified: Object.fromEntries(changed.map((m) => [m, e[m].unclassified])) };
    let newUnexplained = {};
    if (BROWSER) {
      await serve();
      const b = browser(p.browser, !p.noCrossSport);
      // Export plants: the audit's new failures join the browser results, by sport.
      if (p.exports) {
        const x = exportAudit(p.exports);
        for (const [s, v] of Object.entries(x)) b[s] = [...(b[s] ?? []), ...v.filter((k) => !(baseExports[s] ?? []).includes(k))];
        out.exportAudit = Object.fromEntries(Object.entries(x).map(([s, v]) => [s, v.slice(0, 6)]));
      }
      unserve();
      newUnexplained = Object.fromEntries(Object.entries(b).map(([s, v]) => [s, v.filter((x) => !(baseBrowser?.[s] ?? []).includes(x))]));
      out.browser = { scope: [...p.browser, ...(p.noCrossSport ? [] : ["Cross-sport"])], sportsChanged: Object.keys(b).filter((s) => JSON.stringify(b[s]) !== JSON.stringify(baseBrowser?.[s] ?? [])), sample: Object.fromEntries(Object.entries(b).map(([s, v]) => [s, v.slice(0, 5)])) };
    }
    const detected = [...new Set([...(out.engine.sportsChanged ?? []), ...(out.browser?.sportsChanged ?? [])])];
    out.detected = detected.includes(p.sport);
    out.isolated = detected.every((s) => s === p.sport);
    out.engineDetected = out.engine.sportsChanged.includes(p.sport);
    if (p.notAbsorbed) {
      // Not absorbed into the open register entry: new UNCLASSIFIED failures in its match, in the
      // engine (unless the plant is engine-blind) and in the browser laboratory.
      const { finding, match } = p.notAbsorbed;
      const newEngine = e[match].unclassifiedKeys.filter((k) => !baseline[match].unclassifiedKeys.includes(k));
      const newBrowser = (newUnexplained[SPORT_OF_MATCH[match]] ?? []).filter((x) => x.startsWith(`Match ${match}: `) || x.startsWith(`Run: Match ${match}:`));
      out.notAbsorbed = { finding, match,
        engine: { newUnclassified: newEngine.length, findingKeysBefore: baseline[match].byFinding[finding].length, findingKeysAfter: e[match].byFinding[finding].length,
          findingKeysNowUnclassified: newEngine.filter((k) => baseline[match].byFinding[finding].includes(k)).slice(0, 20) },
        browser: BROWSER ? { newUnclassified: newBrowser.length, findingRowsBefore: (baseBrowserByFinding[finding] ?? []).length, findingRowsAfter: (lastBrowserByFinding[finding] ?? []).length,
          findingRowsNowUnclassified: newBrowser.filter((x) => (baseBrowserByFinding[finding] ?? []).includes(x)).slice(0, 20),
          mustSurface: p.mustSurface ? newBrowser.filter((x) => new RegExp(p.mustSurface).test(x)).slice(0, 20) : undefined } : null };
      const nb = out.notAbsorbed.browser;
      // Newly explained by any watched finding (anything here would be an absorbed defect).
      out.newlyExplainedByOpenFindings = Object.fromEntries(FINDING_IDS.map((id) => [id, {
        engine: Object.keys(SPORT_OF_MATCH).flatMap((mm) => e[mm].byFinding[id].filter((k) => !baseline[mm].byFinding[id].includes(k)).map((k) => `${mm}: ${k}`)),
        browser: BROWSER ? (lastBrowserByFinding[id] ?? []).filter((x) => !(baseBrowserByFinding[id] ?? []).includes(x)) : [] }]));
      const absorbed = Object.values(out.newlyExplainedByOpenFindings).some((v) => v.engine.length || v.browser.length);
      out.notAbsorbedOk = !absorbed && (p.engineBlind || newEngine.length > 0) && (!BROWSER || nb.newUnclassified > 0) && (!p.mustSurface || !BROWSER || nb.mustSurface.length > 0);
      // A plant on a statistic the entry already explains: at least one of its rows must become UNCLASSIFIED.
      if (p.registeredStat) out.registeredStatSurfaced = (p.engineBlind || out.notAbsorbed.engine.findingKeysNowUnclassified.length > 0) && (!BROWSER || nb.findingRowsNowUnclassified.length > 0);
    }
    out.pass = out.detected && out.isolated && (p.engineBlind || out.engineDetected) && (!p.notAbsorbed || out.notAbsorbedOk) && (!p.registeredStat || out.registeredStatSurfaced);
  } catch (err) { out.error = String(err.message ?? err).slice(0, 600); unserve(); }
  finally { execFileSync("git", ["checkout", "--", p.file], { cwd: CLONE }); }
  report.plants.push(out);
  console.log(`${out.pass ? "PASS" : "FAIL"}  ${p.id} ${p.what} — detected in: ${[...new Set([...(out.engine?.sportsChanged ?? []), ...(out.browser?.sportsChanged ?? [])])].join(", ") || "nothing"}${out.error ? ` (${out.error})` : ""}`);
}
// Leave the clone's build unplanted too.
if (BROWSER) sh(process.execPath, ["node_modules/vite/bin/vite.js", "build"]);
const after = engine();
report.restored = Object.keys(SPORT_OF_MATCH).every((m) => JSON.stringify(after[m].keys) === JSON.stringify(baseline[m].keys));
report.labRuns = runCount; // every one read a report it had just written (freshReport)
writeFileSync(join(LAB, "out/planted-defects.json"), JSON.stringify(report, null, 1));
const ok = report.plants.every((p) => p.pass) && report.restored;
console.log(`\n${report.plants.filter((p) => p.pass).length}/${report.plants.length} planted defects detected in their own sport only; clone restored: ${report.restored}`);
process.exit(ok ? 0 : 1);
