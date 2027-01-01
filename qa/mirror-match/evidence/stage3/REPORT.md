# Mirror Match — current-format stage: report for independent review

Test-only. Current public Event Stats, Gaelic football, synthetic data.
No production, `scoreLedger.ts`, Guardian or workflow file differs from `main` (`720884af`).
Frozen harness code: commit `10696dd6` (later commits add evidence and documents only).
**The known-failure list is not approved.** Strict mode fails. The production repairs are not authorised and are not in this branch.

## Before and after

"Before" is the Stage 2 harness (commit `ce6bfa54`). "After" is this stage.
"Visible" means the planted bug can change something an Event Stats coach sees.

| Bug set (one bug at a time) | Before | After |
|---|---|---|
| 14 original bugs | 12 of 12 visible | 12 of 12 visible |
| 2 control bugs | 2 of 2 | 2 of 2 |
| 10 chosen by the author | 9 of 10 | 9 of 10 |
| 16 random (first benchmark) | 3 of 11 visible (3 of 16 planted) | **11 of 11 visible** (11 of 16) |
| 24 fresh random, drawn after the code was frozen | 5 of 19 visible (5 of 24) | **15 of 19 visible** (15 of 24) |

Read the last row as the best estimate of coverage. The 11 of 11 was the target the checks were written for.

### Fresh bugs still missed (visible)

| Id | Page and row |
|---|---|
| W03 | Restart Chain: shots from kickout |
| W08 | Restart Chain: kickout wins with no shot attempt |
| W16 | Restart Chain: "other team lost → score" rule match |
| W07 | Turnover Chain: total turnovers gained, both teams |

### Planted bugs that cannot be seen (author's classification, please check)

- Camogie-only row: W01.
- Share Card fallback drawn only when no sport is set: V03, V10, M09, W04, W21, W24.
- Never recorded by today's capture (45 shot tag, forced, stripped, opposition error): V01, V05, V06, W09, M13.
- U02 only changes which way an exact half rounds; unit tests catch it.

## Coverage added

| # | Check | Pages |
|---|---|---|
| T1 | Remaining shot, restart, turnover and placed-ball rows | Match Summary |
| T2 | Half scores, goals, points | Opposition Facts |
| T3 | Each method row; rows against the total | Turnover Chain |
| T4 | Own restart types for both teams | Restart Chain |
| T5 | Empty denominators, in three fixed matches on every run | Intelligence Summary, Match Targets (Share Card was already covered) |
| T6 | Mirrored match: columns must swap | Match Summary, Share Card |

The five rules are unchanged. Current format is now the default scope; `MM_SCOPE=all` restores the older lanes.

## New regression evidence (`regressions/`)

| File | Expected | App shows |
|---|---|---|
| `N1-turnover-chain-omits-overcarried` | method rows total 1 | 0 |
| `D3-kickout-origin-rate-no-restarts` | — | 0% |
| `D3-turnover-rate-no-turnovers` | — | 0% |
| `D3-conversion-rate-no-turnovers` | — | 0% |
| `D3-target-shooting-efficiency-no-shots` | none | 0 |

The seven Stage 2 cases are unchanged. Result: 13 tests pass (they pin today's behaviour), 1 skipped (the generator of these files).

## Runs

- Seeds `20270101`, `20270102`, `5868354`, `2425300`, `5316762`, `6994780`, `8728372`, 1,000 matches each:
  all passed **in preview**, 0 unexpected results, 0 harness errors (`seed-results.txt`).
- Strict mode, seed `20270101`: **FAILED: known failures awaiting founder approval** (`strict-report-seed-20270101.json`).
- Mutation detail: `mutation-results.json`, `mutation-results-fresh-before.json`.

## The list awaiting approval

Exact matching rules are in [`KNOWN-LIST.md`](../../KNOWN-LIST.md). Items found on seed `20270101`: C1, C2, C3, C4, D3, D4, N1, S1.
D3 is wider than in Stage 2 and N1 is new.

## For the reviewer to challenge

1. The same author wrote the harness, the checks and the bug tool. Plant your own bugs.
2. The "cannot be seen" classifications above.
3. C2 accepts any mismatch between two labels, and C3 any app value at or below the reference.
4. The restart-origin expectation in `surfaces.ts` copies the app's own rule.
5. Dead-ball rows are expected to be 0 because today's restart buttons are Clean, Break and Foul.
6. T5 covers only the listed cells. T6 mirrors two drawn pages, not the chain pages.
7. Nothing here checks the screen layout, a real device, or editing and restoring matches.

## Reproduce

```sh
npm ci && cd qa/mirror-match && npm ci
MM_SEED=20270101 npm test                          # strict: red
MM_SEED=20270101 MM_ACCEPT_PROPOSED=1 npm test     # preview
npx vitest run --config vitest.config.ts regressions
# bug planting, only against a separate disposable clone with both installs done:
python3 tools/mutate.py /path/to/disposable-clone
```
