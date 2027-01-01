# PáircVision Mirror Match — current-format audit (advisory QA only)

Statistical verification of the public **Event Stats** module, Gaelic football only. Synthetic data only.
Baseline `720884af904d046864093f2969abe34d96f4aa8a` (main); builds on Stage 1 commit `1fffe653`.
Report-only: not a merge gate. Never imported by production. Guardian is unchanged and still mandatory.

Out of scope: Match Stats, Rapid Capture, Score Keeper, Tactical Slate/Sequence, Tactical Player and 3D, Notes, Season Intelligence, other sports.

## Run

```sh
npm ci                      # repository root
cd qa/mirror-match && npm ci
MM_SEED=20270101 npm test   # MM_RUNS=1000 MM_OUT=out/stage2 by default
```

| Variable | Effect |
|---|---|
| `MM_SEED`, `MM_RUNS`, `MM_OUT` | seed, matches generated, output folder |
| `MM_SCOPE` | `current` (default): today's capture only. `all`: also the two older-format lanes and the hypothetical input |
| `MM_ACCEPT_PROPOSED=1` | **Preview only.** Treats the unapproved list in `known.ts` as approved |
| `MM_SHRINK` | how many unexpected failures to shrink (default 8, 0 = none) |
| `MM_REPLAY=<file>` | replay one saved counterexample; fails if it no longer reproduces |
| `MM_WRITE_REGRESSIONS=1` | rewrite `regressions/*.json` (review the diff) |

## Verdicts

Checked in this order: harness errors → unexpected statistical failures → generator coverage → stale known entries →
**known failures awaiting founder approval** → PASSED. Only a verdict starting `PASSED` exits 0.
Until `approvedBy` is filled in `known.ts`, a normal run is red by design.

`report.json` / `summary.txt` list separately: passing property counts, known defects, unexpected failures,
schema limitations, contract conflicts, robustness observations, harness errors.

## The five rules

R1 same metric same value · R2 mirror · R3 buckets · R4 scoring · R5 unknown is not zero.
R5 is **not fully verified**: a missing restart owner is handled, but the saved data has no way to say
"turnovers were not tracked", so an untracked match reads as zero turnovers (S1).

## Inputs

Only `current` runs by default. The older lanes are kept, unchanged in purpose, behind `MM_SCOPE=all`.

| Lane | Meaning |
|---|---|
| `current` | shapes today's capture screen writes |
| `legacy-v2`, `legacy-v2-noowner` | shapes written 31 May – 24 Aug 2026 (with / without restart owner) |
| `e1-may2026` | 29–31 May 2026 shapes; their turnover meaning reads inverted today. Regression evidence only |
| `hypothetical` | never produced with this meaning; robustness only, not a defect |

## What is compared with what

- **Expected values** come from Guardian's independent ledger (`lab/event-stats/scripts/reference.mjs`, imports nothing from `src/`)
  or from a stated relation between two runs of the app.
- **Drawn level**: the app's real Full Review PDF, Full-Time Snapshot and Share Card code runs, and the text it draws is read
  (`canvas.ts`, `drawn.ts`). Only the PDF file writer is replaced.
- **Model level**: live counters, Quick Review, HT/FT dashboard, turnover map and segment builders. Their on-screen rendering is **not** checked.
- One exception to independence: `restartPhase` in `surfaces.ts` is a transcription of the app's own restart-origin rule.
  The reference's looser rule is checked separately (C3).

## Checks added after Stage 2 (current format only)

| # | Check |
|---|---|
| T1 | Match Summary: the remaining shot, restart, turnover and placed-ball rows |
| T2 | Opposition Facts: half scores, goals, points |
| T3 | Turnover Chain: each method row, and the rows against the total |
| T4 | Restart Chain: each team's own restart types |
| T5 | Empty denominators (`fixed.ts`, run every time): the cell must say "—" |
| T6 | Mirrored match: the Match Summary and Share Card columns must swap |

Bug-planting tool: `tools/mutate.py <disposable clone>` (it edits source files in that clone; never point it at a working copy).
Evidence: `evidence/`. Known list awaiting review: `KNOWN-LIST.md`.

## Not checked

Browser layout, images and real devices; several report pages and figures (timeline, scoring origins, momentum,
free-kick analysis, maps' pixels, coaching text); editing, deleting, importing and restoring matches; live clock behaviour.
A passing run does not mean every number in the report is right.

## Regression evidence

`regressions/*.json`: exact synthetic input, expected, actual, surface, source file, classification, reproduction.
`regressions.test.ts` pins **today's** behaviour: it goes red when a defect is fixed (or changes), which is the signal
to update the entry. No production code is repaired here.

## CI

`mirror-match.workflow.yml.example` stays inactive (Stage 1 proposal, not updated for Stage 2).
`.github/workflows/` is Guardian-protected; activation needs Seány's explicit approval.
