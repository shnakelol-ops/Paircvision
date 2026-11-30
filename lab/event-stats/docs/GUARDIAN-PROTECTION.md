# Guardian V1 — how Guardian protects itself (C4R hardening)

The guarantee: **a pull request cannot obtain a successful set of mandatory checks while the
Export Consistency Audit is missing, skipped, partial, failing or allowed to continue after a
failure, or while Guardian's own protection has been changed.** The one exception is the limitation
at the end of this page.

## Mandatory checks (to be made required on `main` by the owner)

| Check name (exactly as GitHub shows it) | Workflow | What it covers |
|---|---|---|
| `Unit tests` | CI (`ci.yml`) | App unit suite, test-integrity guard, guard self-tests, **Guardian workflow structure** |
| `Production build` | CI | `vite build` |
| `TypeScript (known-errors baseline)` | CI | `tsc -b` against the known-errors baseline |
| `Event Stats laboratory (engine)` | CI | Engine vs the independent ledgers, run verifier, reproducibility, lab types |
| `Event Stats laboratory (browser)` | Event Stats browser lab (`browser-lab.yml`) | Browser laboratory, then the **Export Consistency Audit**, then **verification of the audit result** |
| `Guardian protection integrity` | Guardian integrity (`guardian-integrity.yml`) | Fails any pull request that changes Guardian's protection system (runs once the workflow is on `main`, see below) |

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
   Changing any of these without a manifest update fails the guard. Changing the manifest or the
   baseline is listed under REVIEW REQUIRED.
5. **Protection integrity** (`guardian-integrity.yml`, `pull_request_target`). The **base branch's**
   workflow and script compare the pull request with its base, so the pull request cannot rewrite
   its own judge. The check fails if the pull request changes:
   - `.github/workflows/` or `.github/scripts/`;
   - the guard's manifest or baseline;
   - `CODEOWNERS`;
   - anything under `lab/event-stats/` except `docs/`.
   It also checks the pull request's workflow structure, reading its files as data. The pull
   request's code is never checked out, installed or run. Ordinary application work, including new
   tests in protected test files, does not trip it.

Layers 1–4 are defined in the pull request's own files. A pull request that rewrote all of them at
once could make the checks in those files pass. Layer 5 closes that gap, because its definition
comes from `main`.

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

`pull_request_target` always runs the workflow as it exists on the base branch. So `Guardian
protection integrity` starts judging pull requests **after this branch is merged to `main`**. It
does not run on PR #411, which introduces it.

After the merge, the owner adds all six check names above as required status checks on `main`.
Until then, branch protection is unchanged.

## Remaining limitation

**An authorised administrator can still deliberately modify the protection system.** They can:
- merge a pull request despite failing required checks (administrator bypass);
- push directly to `main` where branch protection allows it;
- change or remove the required checks or branch protection;
- edit the workflows or this integrity check on `main`.

Guardian makes such changes visible — failing checks, REVIEW REQUIRED, the integrity failure —
but cannot prevent them. That is the intended escape hatch for approved changes to Guardian itself.

Recommended owner settings, when branch protection is next changed:
- require the six checks;
- "Do not allow bypassing the above settings" for everyone except the owner;
- optionally a `CODEOWNERS` entry for `.github/` and `lab/` with "Require review from Code Owners".
