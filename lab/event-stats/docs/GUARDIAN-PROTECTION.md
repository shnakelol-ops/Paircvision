# Guardian V1 — how Guardian protects itself (C4R hardening)

The guarantee: **a pull request cannot obtain a successful set of the five mandatory checks while the
Export Consistency Audit is missing, skipped, partial, failing or allowed to continue after a
failure.** Guardian's own protection files are watched by an **advisory** integrity check
(`Guardian protection integrity`): it runs on every pull request and reports any change to them, but
it is deliberately **not** a required check, so legitimate protection edits do not need a ruleset
change (owner decision, 4 December).

## Mandatory checks (required on `main`, ruleset `protect-main`)

| Check name (exactly as GitHub shows it) | Workflow | What it covers |
|---|---|---|
| `Unit tests` | CI (`ci.yml`) | App unit suite, test-integrity guard, guard self-tests, **Guardian workflow structure** |
| `Production build` | CI | `vite build` |
| `TypeScript (known-errors baseline)` | CI | `tsc -b` against the known-errors baseline |
| `Event Stats laboratory (engine)` | CI | Engine vs the independent ledgers, run verifier, reproducibility, lab types |
| `Event Stats laboratory (browser)` | Event Stats browser lab (`browser-lab.yml`) | Browser laboratory, then the **Export Consistency Audit**, then **verification of the audit result** |

**Advisory, not required:** `Guardian protection integrity` (`guardian-integrity.yml`) reports pull
requests that change Guardian's protection system (judged by `main`'s copy, see layer 5). A red result
is information for the owner's review. It does not block a merge.

The export audit is **not a separate status check**. It is a step of `Event Stats laboratory
(browser)`, followed by a step that verifies its result. Either one failing fails that check.

## The layers

1. **The audit itself** (`tools/run-export-audit.mjs`) is RED (non-zero exit) when:
   - any export check fails, registered or not, or a register selector is stale;
   - a capture fails, or a match state is missing;
   - the font environment is wrong;
   - any expected export is missing from the inventory, including the live **Share Summary PNG**
     and the saved-match **Intelligence Pack** (three cards) of every match (missing, failed, or
     drew nothing);
   - coverage falls below `browser/export-coverage-minimum.json`:
     - 1,626 checks in total (1,434 before the Intelligence Pack was added in the final release);
     - each match × source (175 saved, 96 live);
     - each of the 126 exports (match × source × PNG).
   Because every export has its own minimum, additional checks elsewhere cannot hide a missing
   comparison. A run limited with `--matches` is **PARTIAL**, never GREEN.
2. **Result verification** (`tools/verify-export-audit.mjs`) is the last step of the browser job
   and runs with `if: always()`. It fails unless `out/export-audit.json`:
   - exists and was written by **this workflow run** (`GITHUB_RUN_ID`);
   - is GREEN and not partial;
   - covers all six Golden Matches with at least 1,626 checks and no problems.
   A removed, skipped (`if: false`) or disabled audit step therefore fails the check, and so does a
   failing audit marked `continue-on-error`.
3. **Workflow structure** (`.github/scripts/guardian-integrity.mjs structure`, in `Unit tests`).
   The three browser-lab steps (laboratory, audit, verification) must be present exactly as
   approved, in order, once each.
   - No `continue-on-error` is allowed anywhere, and no job-level `if:`.
   - The required job names, the test-integrity guard step and this structure step must be present.
4. **Test-integrity guard** (`.github/scripts/test-guard.mjs`, in `Unit tests`). The guard protects:
   - both workflow files and the integrity workflow;
   - every script in `.github/scripts`, the guard included;
   - the export audit tools and the coverage minimums.
   Changing any of these without a manifest update fails the guard, and so does a file matching a
   protected pattern that is missing from the manifest. Changing the manifest or the
   baseline is listed under REVIEW REQUIRED.
5. **Protection integrity — advisory** (`guardian-integrity.yml`, `pull_request_target`). The **base branch's**
   workflow and script compare the pull request with its base, so the pull request cannot rewrite
   its own judge. The check reports (red) if the pull request changes:
   - `.github/workflows/` or `.github/scripts/`;
   - the guard's manifest or baseline;
   - `CODEOWNERS`;
   - anything under `lab/event-stats/` except `docs/`.
   It also checks the pull request's workflow structure, reading its files as data. The pull
   request's code is never checked out, installed or run. Ordinary application work, including new
   tests in protected test files, does not trip it.

Layers 1–4 are defined in the pull request's own files and are enforced by the required checks. Layer
5 takes its definition from `main`, so a pull request cannot rewrite its own judge; because it is
advisory, its red result is for the owner to review before merging, not a gate.

## Demonstrations (C4R hardening)

Planted in disposable copies, never pushed. Every one was detected; the planted changes were
restored and the normal suite was re-run.

| Planted | Detected by |
|---|---|
| Share Summary capture skipped | Audit RED: inventory check; coverage minimums for each `summary-HT` and each live match. The verification step fails. |
| Incomplete comparison: Turnover Map checks dropped (−372), padded with +480 checks elsewhere (total 1,542 ≥ 1,434) | Audit RED: per-export and per-match minimums. The verification step fails. |
| Export audit step removed | Structure check fails. Protection integrity fails. The verification step fails (no result). |
| Audit failure allowed to continue (`continue-on-error: true`) | Structure check fails. Protection integrity fails. The verification step fails (RED result). |
| `if: false`, `\|\| true`, job-level `if`, verification step removed, guard step or required job renamed | Structure check (self-test `guardian-integrity.test.mjs`, run in `Unit tests`) |
| A stale result from an earlier run | The verification step fails (run id differs) |
| Test-integrity guard modified (a protected pattern removed) | The guard fails without a manifest update. With the manifest regenerated, the guard passes with REVIEW REQUIRED, and protection integrity fails. |

## Activation

`pull_request_target` always runs the workflow as it exists on the base branch, so `Guardian
protection integrity` judges pull requests only once it is on `main`. It reached `main` with PR #411
(`d8ff743`) and first reported on PRs #412 and #413.

The owner keeps the five checks above required on `main` (ruleset `protect-main`), keeps "require
branches to be up to date" (strict freshness) on, and keeps the **bypass list empty**. With no bypass
actors, nobody (the owner included) can merge past a failing required check.

## Maintaining Guardian's protection (advisory integrity policy)

A change to Guardian's protection (workflows, scripts, the guard's manifest and baseline, `CODEOWNERS`,
anything under `lab/event-stats/` except `docs/`) turns `Guardian protection integrity` red on that pull
request. That is expected and is **not** a reason to edit the ruleset. There is no maintenance window.

What still applies to such a change, before the owner merges it:

1. **Declare it.** The pull request lists every protected file it changes and why (the guard lists the
   same under REVIEW REQUIRED).
2. **Keep protection equal or stronger.** No coverage minimum is lowered, no baselined test is removed
   without a stated replacement, and expectations that change are changed to the new intended behaviour
   (never loosened). An additive change is not safe merely because a count goes up, so it is read
   rather than assumed.
3. **All five required checks pass on the exact head.** In particular `Event Stats laboratory
   (browser)` (the Export Consistency Audit and its verification) and `Unit tests` (which runs the
   test-integrity guard and the workflow-structure check).
4. **Owner reads the advisory result** and merges through GitHub. Agents never edit rulesets.
5. **After the merge**, post-merge CI on `main` is green.

The manifest (`.github/protected-expectations.txt`) and baseline (`.github/test-baseline.txt`) are
regenerated with `node .github/scripts/test-guard.mjs update --report <vitest-json>` in the same pull
request as the change they describe, so the required `Unit tests` guard passes on it.

**New protected files.** A file matching a protected pattern in `test-guard.mjs` (for example any new
`src/stats/**/*.test.ts`) must be in the manifest, or the test-integrity guard fails. A pull request that
adds one also adds its manifest entry. Place a test under a protected pattern only when it holds Event
Stats expectations.

## Remaining limitation

The repository owner can still change or remove the ruleset, the required checks, the workflows or
this integrity check. Guardian makes such changes visible (failing checks, REVIEW REQUIRED, the
integrity report, the ruleset history) but cannot prevent them. Because `Guardian protection integrity`
is advisory, the owner's review of its report and of the declared protected-file changes is the control
over changes to Guardian's protection.
