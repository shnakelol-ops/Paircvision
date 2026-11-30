#!/usr/bin/env node
// Guardian V1 — protection integrity (C4R hardening).
//
//   node .github/scripts/guardian-integrity.mjs structure [--ref <git-ref>] [--summary <file>]
//   node .github/scripts/guardian-integrity.mjs diff --base <sha> --head <sha> [--summary <file>]
//
// structure: the mandatory workflows still contain Guardian's checks exactly as approved: every
//   required job, the browser laboratory, the Export Consistency Audit and the step that verifies
//   its result. Nothing may make them optional: no `continue-on-error`, no job-level `if:`, no
//   other condition on the audit steps. Runs in the "Unit tests" check (ci.yml), and on a pull
//   request's files in the "Guardian protection integrity" check (guardian-integrity.yml).
//   With --ref, files are read from that commit as data (git show), never executed.
// diff: fails when a pull request changes Guardian's protection system: the workflows, the scripts
//   in .github/scripts (this file and the test-integrity guard included), the guard's manifest and
//   baseline, CODEOWNERS, or anything under lab/event-stats/ except docs/. Run by
//   guardian-integrity.yml on pull_request_target, so the BASE branch's copy of this script judges
//   the pull request and a pull request cannot rewrite its own judge. Such a change can only be
//   merged by an administrator's deliberate bypass of branch protection (docs/GUARDIAN-PROTECTION.md).

import { execFileSync } from "node:child_process";
import { appendFileSync, readFileSync } from "node:fs";

export const CRITICAL = [
  /^\.github\/workflows\//,
  /^\.github\/scripts\//,
  /^\.github\/(protected-expectations|test-baseline)\.txt$/,
  /^\.github\/CODEOWNERS$/,
  /^lab\/event-stats\/(?!docs\/)/,
];

/** Exact step blocks the browser workflow must contain, in this order, once each. */
export const BROWSER_STEPS = [
  [
    "      - name: Browser laboratory (matches A–F; offline; cross-sport; persistence; constructed tests; PDFs)",
    '        run: node lab/event-stats/tools/run-browser-lab.mjs --base http://localhost:5199 --summary "$GITHUB_STEP_SUMMARY"',
  ],
  [
    "      - name: Export Consistency Audit (Match Analysis and Share Summary PNGs)",
    "        if: ${{ !cancelled() }}",
    '        run: node lab/event-stats/tools/run-export-audit.mjs --base http://localhost:5199 --summary "$GITHUB_STEP_SUMMARY"',
  ],
  [
    "      - name: Verify the Export Consistency Audit ran completely in this job",
    "        if: ${{ always() }}",
    '        run: node lab/event-stats/tools/verify-export-audit.mjs --summary "$GITHUB_STEP_SUMMARY"',
  ],
];

export const REQUIRED = {
  ".github/workflows/ci.yml": {
    jobs: ["Unit tests", "Production build", "TypeScript (known-errors baseline)", "Event Stats laboratory (engine)"],
    lines: [
      "  pull_request:",
      "      - name: Test-integrity guard",
      "      - name: Guardian workflow structure",
      '        run: node .github/scripts/guardian-integrity.mjs structure --summary "$GITHUB_STEP_SUMMARY"',
      "      - name: Verify the laboratory ran completely",
    ],
  },
  ".github/workflows/browser-lab.yml": {
    jobs: ["Event Stats laboratory (browser)"],
    lines: ["  pull_request:", "  push:", "    timeout-minutes: 45"],
    steps: BROWSER_STEPS,
  },
  ".github/workflows/guardian-integrity.yml": {
    jobs: ["Guardian protection integrity"],
    lines: [
      "  pull_request_target:",
      '        run: node .github/scripts/guardian-integrity.mjs diff --base "$BASE_SHA" --head "$HEAD_SHA" --summary "$GITHUB_STEP_SUMMARY"',
    ],
  },
};

/** Problems in one workflow's text (pure; unit-tested). */
export function checkWorkflow(path, text) {
  const want = REQUIRED[path];
  const problems = [];
  if (text == null) return [`${path}: missing`];
  const lines = text.split("\n").map((l) => l.replace(/\s+#.*$/, "").replace(/\s+$/, ""));
  for (const job of want.jobs) {
    const n = lines.filter((l) => l === `    name: ${job}`).length;
    if (n !== 1) problems.push(`${path}: required job "${job}" ${n ? "appears more than once" : "is missing or renamed"}`);
  }
  for (const l of want.lines) if (!lines.includes(l)) problems.push(`${path}: required line missing: ${l.trim()}`);
  lines.forEach((l, i) => {
    if (/^\s*continue-on-error\s*:/.test(l)) problems.push(`${path}:${i + 1}: continue-on-error is not allowed (a failure must fail the check)`);
    if (/^ {4}if\s*:/.test(l)) problems.push(`${path}:${i + 1}: a job-level condition is not allowed (a required job must always run)`);
  });
  let from = 0;
  for (const block of want.steps ?? []) {
    const at = lines.indexOf(block[0]);
    if (at < 0) { problems.push(`${path}: required step missing or renamed: ${block[0].replace(/^\s*- name: /, "")}`); continue; }
    if (lines.filter((l) => l === block[0]).length !== 1) problems.push(`${path}: step appears more than once: ${block[0].replace(/^\s*- name: /, "")}`);
    // The step is exactly these lines: no added condition, no other command, nothing after it.
    const body = [];
    for (let i = at + 1; i < lines.length && (lines[i] === "" || /^ {8,}\S/.test(lines[i])); i++) if (lines[i]) body.push(lines[i]);
    if (JSON.stringify(body) !== JSON.stringify(block.slice(1))) problems.push(`${path}: step "${block[0].replace(/^\s*- name: /, "")}" changed: expected ${JSON.stringify(block.slice(1).map((l) => l.trim()))}, found ${JSON.stringify(body.map((l) => l.trim()))}`);
    if (at < from) problems.push(`${path}: step out of order: ${block[0].replace(/^\s*- name: /, "")}`);
    from = at;
  }
  return problems;
}

/** Changed paths that belong to Guardian's protection system (pure; unit-tested). */
export function criticalChanges(paths) {
  return paths.filter((p) => CRITICAL.some((re) => re.test(p))).sort();
}

const git = (...a) => execFileSync("git", a, { encoding: "utf8", maxBuffer: 1 << 26 });

function main() {
  const [mode, ...rest] = process.argv.slice(2);
  const opt = (k) => (rest.includes(k) ? rest[rest.indexOf(k) + 1] : null);
  let problems, title;
  if (mode === "structure") {
    const ref = opt("--ref");
    const read = (p) => { try { return ref ? git("show", `${ref}:${p}`) : readFileSync(p, "utf8"); } catch { return null; } };
    problems = Object.keys(REQUIRED).flatMap((p) => checkWorkflow(p, read(p)));
    title = `Guardian workflow structure${ref ? ` (${ref.slice(0, 12)})` : ""}`;
  } else if (mode === "diff") {
    const base = opt("--base"), head = opt("--head");
    if (!base || !head) throw new Error("diff needs --base and --head");
    const changed = git("diff", "--name-only", `${base}...${head}`).split("\n").filter(Boolean);
    problems = criticalChanges(changed).map((p) => `Guardian protection changed in this pull request: ${p}`);
    title = "Guardian protection integrity";
  } else {
    console.error("Usage: guardian-integrity.mjs structure [--ref <ref>] | diff --base <sha> --head <sha> [--summary <file>]");
    process.exit(2);
  }
  const md = problems.length
    ? [`## ${title}: FAILED`, "", ...problems.map((p) => `- ${p}`), "",
        mode === "diff" ? "Changes to Guardian's protection system need a deliberate administrator decision (docs/GUARDIAN-PROTECTION.md)." : ""].join("\n")
    : `## ${title}: passed`;
  console.log(md);
  for (const p of problems) console.log(`::error::${p}`);
  if (opt("--summary")) appendFileSync(opt("--summary"), `\n${md}\n`);
  process.exit(problems.length ? 1 : 0);
}

if (import.meta.url === `file://${process.argv[1]}`) main();
