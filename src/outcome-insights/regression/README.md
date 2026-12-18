# Zero-regression harness for Match Analysis

Proves that a change leaves every existing Match Analysis graphic and analytical figure unchanged.
It is **not** part of the test suite (CI does not run it) and changes no protected file.

## What it records
For 4 matches (Ballylanders v Galbally first half, the same match at full time, Ballylanders v Galbally full
match, and the anonymised events-only full-time match) in each of gaelic, ladies_football, hurling and
camogie: for every existing Match Analysis page (Dashboard, Scoring, Turnovers, Kickouts; HT and FT; both
teams; both halves) the file name, type, number of canvas calls and a hash of every canvas call and
property set; the possession-outcome summaries; the full match report (ledger, restarts, chains,
possessions); and the three existing Intelligence Pack cards. 244 comparison points.

Fields added by outcome-insights PR 1 (`stopReason`, `stopEvent`, `sawOppositionAttempt`,
`originClockKnown`) are removed before recording, so a before-run on the old code and an after-run on the
new code compare like for like. Nothing else is filtered.

## Procedure
```
# 1. BEFORE: put the base commit's engine files in place, capture, restore
git checkout <base-sha> -- src/stats/chains/chain-types.ts src/stats/chains/possession-outcomes-engine.ts   # the files the change touches
REGRESSION_OUT=/tmp/before.json npx vitest run --config src/outcome-insights/regression/vitest.harness.config.ts
git checkout HEAD -- src/stats/chains/chain-types.ts src/stats/chains/possession-outcomes-engine.ts

# 2. AFTER: your branch as committed
REGRESSION_OUT=/tmp/after.json npx vitest run --config src/outcome-insights/regression/vitest.harness.config.ts

# 3. Compare (exit 0 only if every comparison point is identical)
node src/outcome-insights/regression/compare.mjs /tmp/before.json /tmp/after.json
```
For a change that touches other files, check out those files from the base commit in step 1 as well.
Result for PR 1: 244 of 244 identical, and the two files byte-identical.

Add new pages (for example the PR 2 Outcomes tab) as **new** keys; existing keys must stay identical.

### Player Analysis points (opt-in)
Set `REGRESSION_PLAYERS=1` to also capture the Player Analysis graphics (`players|<group>|<scope>|<side>` and
`pack|players|<scope>|<side>`). They are **new** keys and are off by default, so a default run still produces exactly the
existing 440 points, identical to the base commit; `compare.mjs` is unchanged.
