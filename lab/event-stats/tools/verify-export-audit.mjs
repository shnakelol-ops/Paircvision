#!/usr/bin/env node
// Guardian V1 (C4R hardening): proves the Export Consistency Audit actually ran in THIS job and
// passed completely. browser-lab.yml runs it as its last step with `if: always()`, so the
// "Event Stats laboratory (browser)" check fails if the audit step was removed, skipped, disabled,
// allowed to continue after failing, or ran partially:
//   - out/export-audit.json must exist and belong to this workflow run (GITHUB_RUN_ID);
//   - verdict GREEN, not partial, all required matches, 0 failed, 0 problems, 0 stale;
//   - at least the recorded minimum number of checks (browser/export-coverage-minimum.json).
//
//   node lab/event-stats/tools/verify-export-audit.mjs [--summary <file>]

import { appendFileSync, existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const LAB = fileURLToPath(new URL("..", import.meta.url));
const args = process.argv.slice(2);
const summary = args.includes("--summary") ? args[args.indexOf("--summary") + 1] : null;
const COVERAGE = JSON.parse(readFileSync(join(LAB, "browser/export-coverage-minimum.json"), "utf8"));
const path = join(LAB, "out/export-audit.json");

const errors = [];
let r = null;
if (!existsSync(path)) errors.push("No Export Consistency Audit result (out/export-audit.json): the audit step did not run.");
else {
  try { r = JSON.parse(readFileSync(path, "utf8")); } catch { errors.push("The Export Consistency Audit result is unreadable."); }
}
if (r) {
  const runId = process.env.GITHUB_RUN_ID;
  if (runId && String(r.runId) !== String(runId)) errors.push(`The audit result is not from this workflow run (result ${r.runId ?? "none"}, run ${runId}).`);
  if (r.verdict !== "GREEN") errors.push(`Export Consistency Audit verdict ${r.verdict}, not GREEN.`);
  if (r.partial !== false) errors.push("The audit ran partially (not every required match).");
  const missing = COVERAGE.requiredMatches.filter((m) => !(r.matches ?? []).includes(m));
  if (missing.length) errors.push(`Required matches not audited: ${missing.join(", ")}.`);
  if (!(r.total >= COVERAGE.totalChecksMin)) errors.push(`${r.total ?? 0} export checks; the minimum is ${COVERAGE.totalChecksMin}.`);
  if (r.failed !== 0) errors.push(`${r.failed ?? "?"} export check(s) failed.`);
  if ((r.problems ?? [null]).length) errors.push(`${(r.problems ?? []).length} audit problem(s) (capture, coverage or font environment).`);
  if ((r.stale ?? [null]).length) errors.push("Stale export register selectors.");
}

const line = errors.length
  ? `Export Consistency Audit verification: FAILED\n${errors.map((e) => `- ${e}`).join("\n")}`
  : `Export Consistency Audit verification: passed — ${r.passed}/${r.total} checks (minimum ${COVERAGE.totalChecksMin}), all six Golden Matches, this run.`;
console.log(line);
for (const e of errors) console.log(`::error::${e}`);
if (summary) appendFileSync(summary, `\n${line}\n`);
process.exit(errors.length ? 1 : 0);
