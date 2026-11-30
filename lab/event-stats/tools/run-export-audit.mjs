#!/usr/bin/env node
// Export Consistency Audit (Guardian V1, C4 / C4R). Runs in CI after the browser laboratory
// (.github/workflows/browser-lab.yml); see docs/EXPORT-AUDIT.md.
//
//   node lab/event-stats/tools/run-export-audit.mjs [--base http://localhost:5199] [--matches A,B,C,D,E,F] [--summary <file>]
//
// Needs a completed browser-lab run (runs/<X>/state/final.json and HT.json) and the production
// build served at --base. For each Golden Match it captures, through the real UI:
//   - saved: every Match Analysis PNG of the saved match (Dashboard, Scoring Map, Turnover Map ×
//     HT / FT × team), opened from Saved Matches → Review match;
//   - live: the same at half-time from the live screen (⋯ Options), plus the Share Summary PNG;
// and compares what the app drew with the independent ledgers (scripts/compare-exports.mjs).
// Every failed check must match an exact entry in browser/export-findings.json (match, source, PNG,
// check, expected and actual values) or the audit is RED; an entry that matches nothing is STALE.
// Any failed check — registered or not — exits non-zero: a known export defect blocks like a new one.
// Writes out/export-audit.json and out/export-audit.md; the PNGs are kept under runs/<X>-png-*/png
// for human visual review.

import { spawnSync } from "node:child_process";
import { appendFileSync, existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const LAB = fileURLToPath(new URL("..", import.meta.url));
const args = process.argv.slice(2);
const opt = (k, d) => (args.includes(k) ? args[args.indexOf(k) + 1] : d);
const BASE = opt("--base", "http://localhost:5199");
const MATCHES = opt("--matches", "A,B,C,D,E,F").split(",");
const REGISTER = JSON.parse(readFileSync(join(LAB, "browser/export-findings.json"), "utf8")).findings;
// Font environment (C4R): text widths decide fitting, truncation and overlap, so every run measures
// with the font an Android phone draws these canvases in (Roboto), never with whatever the machine
// has installed (Inter on one machine, DejaVu Sans on the GitHub runner). See browser/fonts.conf.
const FONTS = join(LAB, "browser/fonts.conf");
const env = { ...process.env, FONTCONFIG_FILE: FONTS };
const node = (script, argv) => spawnSync(process.execPath, [join(LAB, script), ...argv], { cwd: LAB, encoding: "utf8", timeout: 15 * 60_000, env });

const results = [], problems = [];
for (const family of ["system\\-ui", "sans\\-serif", "Inter"]) {
  const fc = spawnSync("fc-match", [family, "family"], { encoding: "utf8", env });
  if (fc.status !== 0 || fc.stdout.trim() !== "Roboto") problems.push(`font environment: ${family.replace(/\\/g, "")} resolves to ${JSON.stringify((fc.stdout || fc.stderr || "").trim())}, not Roboto — install fonts-roboto-unhinted (see docs/EXPORT-AUDIT.md)`);
}
for (const m of problems.length ? [] : MATCHES) {
  for (const source of ["saved", "live"]) {
    const store = join(LAB, `runs/${m}/state/${source === "saved" ? "final" : "HT"}.json`);
    if (!existsSync(store)) { problems.push(`${m} ${source}: no browser-lab state (${store}) — run the browser laboratory first`); continue; }
    const out = join(LAB, `runs/${m}-png-${source}`);
    const cap = node("scripts/run-export-png-probe.mjs", [store, out, BASE, ...(source === "live" ? ["--live"] : [])]);
    if (cap.status !== 0) { problems.push(`${m} ${source}: capture failed: ${(cap.stderr || cap.stdout).slice(-400)}`); continue; }
    const liveLedger = join(LAB, `expected-authoritative/ledger-${m}-live.json`);
    const ledger = source === "live" && existsSync(liveLedger) ? liveLedger : join(LAB, `expected-authoritative/ledger-${m}.json`);
    const cmpOut = join(out, "state/export-compare.json");
    node("scripts/compare-exports.mjs", [join(out, "state/png-exports.json"), join(LAB, `fixtures/match-${m}.json`), ledger, cmpOut]);
    if (!existsSync(cmpOut)) { problems.push(`${m} ${source}: comparison wrote no result`); continue; }
    const r = JSON.parse(readFileSync(cmpOut, "utf8"));
    for (const c of r.checks) results.push({ match: m, source, ...c });
  }
}

const used = new Set();
const explain = (c) => REGISTER.find((f) => f.select.some((s) => {
  const hit = s.match === c.match && s.source === c.source && s.png === c.png && s.check === c.check &&
    JSON.stringify(s.expected) === JSON.stringify(c.expected) && JSON.stringify(s.actual) === JSON.stringify(c.actual);
  if (hit) used.add(`${f.id}|${JSON.stringify(s)}`);
  return hit;
}));
const failed = results.filter((c) => !c.pass).map((c) => ({ ...c, finding: explain(c)?.id ?? null }));
const unclassified = failed.filter((c) => !c.finding);
const stale = REGISTER.flatMap((f) => f.select.filter((s) => !used.has(`${f.id}|${JSON.stringify(s)}`)).map((s) => `${f.id}: ${s.match} ${s.source} ${s.png} ${s.check}`));
const verdict = problems.length || unclassified.length || stale.length ? "RED" : failed.length ? "RED (registered export findings open)" : "GREEN";
const report = { verdict, total: results.length, passed: results.length - failed.length, failed: failed.length, unclassified: unclassified.length, stale, problems,
  byFinding: Object.fromEntries(REGISTER.map((f) => [f.id, failed.filter((c) => c.finding === f.id).length])), failures: failed };
writeFileSync(join(LAB, "out/export-audit.json"), JSON.stringify(report, null, 1));
const md = [`# Export Consistency Audit — ${verdict}`, "", `${report.passed}/${report.total} checks passed; ${report.failed} failed (${report.unclassified} unclassified); stale register selectors: ${stale.length}.`, "",
  ...problems.map((p) => `- PROBLEM: ${p}`), "", "| Match | Source | PNG | Check | Expected (independent) | App drew | Finding |", "|---|---|---|---|---|---|---|",
  ...failed.map((c) => `| ${c.match} | ${c.source} | ${c.png} | ${c.check} | ${JSON.stringify(c.expected)} | ${JSON.stringify(c.actual)} | ${c.finding ?? "**UNCLASSIFIED**"} |`),
  ...(stale.length ? ["", "## Stale register selectors", ...stale.map((s) => `- ${s}`)] : [])].join("\n");
writeFileSync(join(LAB, "out/export-audit.md"), md + "\n");
console.log(md.split("\n").slice(0, 3).join("\n"));
if (opt("--summary", null)) appendFileSync(opt("--summary", null), `\n${md}\n`);
for (const c of unclassified) console.log(`::error::Export check failed: ${c.match} ${c.source} ${c.png} — ${c.check}: expected ${JSON.stringify(c.expected)}, the app drew ${JSON.stringify(c.actual)}`.slice(0, 600));
process.exit(verdict === "GREEN" ? 0 : 1);
