// Self-test of guardian-integrity.mjs (node --test). Each planted case is a way to make the
// mandatory checks pass without a real, complete Export Consistency Audit, or to change Guardian's
// protection; every one must be detected.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { checkWorkflow, criticalChanges } from "./guardian-integrity.mjs";

const BROWSER = ".github/workflows/browser-lab.yml";
const CI = ".github/workflows/ci.yml";
const INTEGRITY = ".github/workflows/guardian-integrity.yml";
const real = (p) => readFileSync(p, "utf8");
const AUDIT = "      - name: Export Consistency Audit (Match Analysis and Share Summary PNGs)\n        if: ${{ !cancelled() }}\n        run: node lab/event-stats/tools/run-export-audit.mjs --base http://localhost:5199 --summary \"$GITHUB_STEP_SUMMARY\"\n";
const VERIFY = "      - name: Verify the Export Consistency Audit ran completely in this job\n        if: ${{ always() }}\n        run: node lab/event-stats/tools/verify-export-audit.mjs --summary \"$GITHUB_STEP_SUMMARY\"\n";

test("the committed workflows pass", () => {
  for (const p of [BROWSER, CI, INTEGRITY]) assert.deepEqual(checkWorkflow(p, real(p)), [], p);
});

test("planted: the export audit step removed", () => {
  const text = real(BROWSER).replace(AUDIT, "");
  assert.ok(text !== real(BROWSER));
  assert.match(checkWorkflow(BROWSER, text).join("\n"), /required step missing or renamed: Export Consistency Audit/);
});

test("planted: the export audit allowed to continue after failing (continue-on-error)", () => {
  const text = real(BROWSER).replace(AUDIT, AUDIT + "        continue-on-error: true\n");
  const p = checkWorkflow(BROWSER, text).join("\n");
  assert.match(p, /continue-on-error is not allowed/);
  assert.match(p, /step "Export Consistency Audit \(Match Analysis and Share Summary PNGs\)" changed/);
});

test("planted: the export audit skipped (if: false) or its command neutralised", () => {
  assert.match(checkWorkflow(BROWSER, real(BROWSER).replace(AUDIT, AUDIT.replace("${{ !cancelled() }}", "false"))).join("\n"), /changed/);
  assert.match(checkWorkflow(BROWSER, real(BROWSER).replace(AUDIT, AUDIT.replace('"$GITHUB_STEP_SUMMARY"', '"$GITHUB_STEP_SUMMARY" || true'))).join("\n"), /changed/);
});

test("planted: the result verification removed, and a job-level condition", () => {
  assert.match(checkWorkflow(BROWSER, real(BROWSER).replace(VERIFY, "")).join("\n"), /required step missing or renamed: Verify the Export Consistency Audit/);
  const jobIf = real(BROWSER).replace("    runs-on: ubuntu-latest", "    if: false\n    runs-on: ubuntu-latest");
  assert.match(checkWorkflow(BROWSER, jobIf).join("\n"), /job-level condition is not allowed/);
});

test("planted: the guard or the structure check removed from ci.yml; a required job renamed", () => {
  assert.match(checkWorkflow(CI, real(CI).replace("      - name: Guardian workflow structure\n", "")).join("\n"), /Guardian workflow structure/);
  assert.match(checkWorkflow(CI, real(CI).replace("      - name: Test-integrity guard\n", "      - name: Tests\n")).join("\n"), /Test-integrity guard/);
  assert.match(checkWorkflow(CI, real(CI).replace("    name: Unit tests", "    name: Unit tests (optional)")).join("\n"), /"Unit tests" is missing or renamed/);
});

test("planted: unauthorised change to the protection system is detected; ordinary changes are not", () => {
  assert.deepEqual(criticalChanges([".github/scripts/test-guard.mjs"]), [".github/scripts/test-guard.mjs"]);
  assert.deepEqual(criticalChanges([".github/protected-expectations.txt", ".github/test-baseline.txt"]).length, 2);
  assert.deepEqual(criticalChanges([".github/workflows/browser-lab.yml", ".github/workflows/guardian-integrity.yml"]).length, 2);
  assert.deepEqual(criticalChanges(["lab/event-stats/tools/run-export-audit.mjs", "lab/event-stats/browser/export-coverage-minimum.json"]).length, 2);
  assert.deepEqual(criticalChanges(["src/App.tsx", "src/stats/newFeature.test.ts", "lab/event-stats/docs/OBSERVATIONS.md", "README.md"]), []);
});
