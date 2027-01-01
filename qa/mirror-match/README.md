# PáircVision Mirror Match — Stage 1 (advisory QA only)

Baseline: `720884af904d046864093f2969abe34d96f4aa8a` (main). Football Event Stats / Pro Tagger. This directory must never be imported by production. No real match or player data. Guardian remains unchanged and mandatory.

## Run

From the repository root, install existing dependencies with `npm ci --no-audit --no-fund`, then:

```sh
cd qa/mirror-match
npm ci --no-audit --no-fund
MM_SEED=20270101 MM_RUNS=1000 MM_OUT=out/run-20270101 npm test
MM_SEED=20270102 MM_RUNS=1000 MM_OUT=out/run-20270102 npm test
```

Vitest comes from the existing root install. Fast-check 4.3.0 has its own lockfile here. Output belongs in a dedicated `out/` subdirectory; findings from that output directory are replaced on rerun. `summary.md` is the phone-friendly result, `report.json` machine-readable, and `findings/*.json` holds the shrunk synthetic input, captured events, expected/actual, source file, seed/path, commit and replay command. Replay from this directory using the command in the finding JSON. The saved input is also sufficient to reproduce without depending on the seed's generator version. A seed/path is valid for this exact arbitrary and fast-check version. Findings are local shrink minima, not guaranteed mathematically minimal matches.

## Evidence and contracts

- `generator.ts`: synthetic kickout/possession phases, two halves, both teams' capture modeled as complete, alternating possession on turnovers, score/wide finishes, supported goal/point/two-pointer incl 45, valid clocks/coordinates. A complete log may legitimately have no events for a team or half. A separate censoring operation removes an entire team's won-turnover facts. Current captures use the production tap adapter; legacy-compatible alternate encodings represent the same facts with kind/side swapped. Neither imports real data.
- `properties.ts`: independent expected counts from the existing Guardian fact ledger (`lab/event-stats/scripts/reference.mjs`), plus equality relations across report surfaces; does not derive score totals from the production score ledger. Where no independent chain oracle is used, explicitly checks consistency rather than correctness. Compare numerator and denominator independently. Share = all restart contests won / all recorded contests, own retention = own kickouts retained / own kickouts taken; never conflate them.
- Same metric: direct comparison of like-for-like counts across live, canonical report, summary, quick, snapshot, share, coaching brief, targets, dashboard, maps, outcome graphics and instrumented PDF text where exposed. `—` (no denominator) differs from a measured 0%. Match targets are checked in populated raw-FOR scopes where they claim data exists; suppressed target results are not silently treated as numbers.
- Mirror: swap teams, rows, restart ownership, squads and attacking direction, leaving physical positions and clocks unchanged. Compare full dashboard statistical panels (HT/FT), turnover map counts/methods/markers, summary data, alternate turnover encoding. Presentation-only names, colours and layout excluded. Strict split-percent rounding remains checked even when it conflicts with the existing ordered tie-break contract.
- Buckets: turnover and restart labelled method buckets, score-ledger rows, outcome families, map thirds, segment halves and rounded splits, where explicitly exclusive. No assertion that overlapping tactical categories partition a total.
- Scoring: goals=3, points=1, two-pointers=2. Check separate score counts, scoring values and selected visible count labels. Not an exhaustive UI text search.
- Unknown: censored away-benefiting turnover rows must not display zero; three surfaces are probed, classified as schema-limitation because an omitted row and a genuine zero cannot be distinguished without coverage metadata. Positive control: missing restart owner is representable today and must show taker not recorded. No production changes to make unknown pass.
- `mirror-match.test.ts`: unmutated positive controls, five deliberate mutations of test-only output projections, then seeded discovery and independent shrinking per failed assertion ID. This proves the comparator catches each planted output corruption; it does not claim whole-engine mutation coverage. Real failures remain in reports, not a blocking test status; runner errors, missing coverage or missed planted bugs fail Vitest.
- `canvas.ts`: instruments the actual exported PDF canvas functions to inspect text. Not browser layout/image/OCR validation. Existing Guardian browser/export checks remain necessary. No end-to-end rendering, device testing, other sports, player-level tagging, arbitrary edits/imports, or season aggregates here. Some public panels are covered only through model projections; not every UI panel is mirrored yet.

Classifications: `current-capture` observable in valid generated data; `legacy-compatible` equivalent alternate encoding (not a claim current capture emits it); `schema-limitation` cannot distinguish incomplete data; `contract-conflict` requires an owner decision. An assertion ID is not a root-cause count. Do not edit checks to hide findings, and do not repair production in this lab.

## PR integration

`mirror-match.workflow.yml.example` is an inactive proposal. Guardian protects all `.github/workflows/` paths. Activation requires Seány's explicit maintenance-window approval, review of the workflow and no required-check/ruleset changes. It runs report-only with a fixed seed and a PR-derived seed, writes a job summary and uploads synthetic counterexamples. No repair agent, write token, PR-comment permission or deployment.
