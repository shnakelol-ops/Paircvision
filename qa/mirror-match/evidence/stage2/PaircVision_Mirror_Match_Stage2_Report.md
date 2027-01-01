# PáircVision Mirror Match — Stage 2 report

**For Seány's approval.** Event Stats, Gaelic football, synthetic data only.
No production code, Guardian file or workflow was changed. Nothing was committed or pushed.
`main` is still `720884af` and the audit branch is still `1fffe653` (checked at the end of the work).

## Bottom line

- The harness now catches **every original planted bug that Event Stats data can reach** (Stage 1 caught 1 of 14).
- It found **4 confirmed defects**.
- It **does not check the whole report**. Against 16 bugs placed at random in report rows and counters, it caught **3 of the 13 that ran**.
- Keep it **report-only**. It is not ready to be a merge gate.

## 1. What changed in the test harness

| Area | Stage 2 |
|---|---|
| Match generator | Rebuilt: possession chains, both halves, both teams, restart ownership, all pitch zones, timing edges, empty halves, matches with no restarts. About 60 events per match, all 17 current event kinds |
| Data kinds kept apart | Current; older (31 May – 24 Aug 2026), with and without restart owner; 29–31 May 2026; hypothetical |
| Report coverage | Now runs the app's own Full Review PDF, Full-Time Snapshot and Share Card and reads the drawn text. Adds zone, territory, turnover, restart, player, segment and Quick Review figures |
| Expected values | From Guardian's independent reference, or a stated relation between two runs of the app |
| Verdict | Fails on any unexpected result, harness error, missing event kind, or known entry that stopped occurring. Stays red until you approve the known list |
| Evidence | 7 saved synthetic cases, saved counterexamples that can be replayed |

All five rules are kept. One Stage 1 check (`mirror.alternateEncoding`) was replaced by a check that the two encodings give the same team summary.
**Rule 5 is not fully verified**: saved data cannot say "turnovers were not tracked".
One exception to independence: the restart-origin expectation copies the app's own rule; the reference's different rule is reported separately (C3).

## 2. Mutation detection, before and after

Each bug was planted one at a time in a throwaway copy.

| Set | Stage 1 | Stage 2 |
|---|---|---|
| 14 original bugs | 1 of 14 | **12 of 12 reachable**; 2 cannot be reached |
| 2 control bugs | 2 of 2 | 2 of 2 |
| 10 new bugs I chose | not run | 3 of 10 at first, **9 of 10 after I added checks** |
| 16 bugs drawn at random | not run | **3 of 16 planted (3 of 13 that ran)** |

- **Cannot be reached:** the old share-card tackle counter is only used when no sport is set, and Event Stats always sets one. Event Stats never stores the "opposition error" tag.
- **"9 of 10" is not an independent score.** I wrote those checks after seeing what was missed.
- **The one still missed** only changes which way an exact half rounds. It is not one of the five rules; unit tests catch it.
- **The random set is the honest measure** of how much of the report is covered. It was drawn by a fixed seed from 97 report rows and team counters. Three of the 16 never ran on generated matches (45s, forced, stripped counters).
- **Random bugs that ran and were missed:** placed scores and placed misses; kickout break, break-won, foul-conceded and kicked-dead figures; opposition goals and points on Opposition Facts; swarm/intercept and slack-pass counts on the turnover chain page.
- **Other test suites on the same random set:** Guardian engine lab caught 0 of 16; unit tests caught 1 of 16.
- **What Mirror Match adds:** of the original bugs, the lost-turnover damage, away restart share, zone opposition gains and share-card frees conceded bugs were missed by both the engine lab and the unit tests, and are now caught.

"Caught" here means all three: the changed code ran, a comparison failed, and the test run went red.

After the mutation run I added one check (the Match Summary "OC / Stripped" figure) and reran all seven seeds, but not the mutations.

## 3. Confirmed defects, ranked by coaching impact

| # | Defect | What a coach sees | Applies to |
|---|---|---|---|
| D1 | Turnover damage lost | Scores and shots conceded from our turnovers show **0**; the chain page shows **—** | Matches saved 31 May – 24 Aug 2026 |
| D2 | Opposition gains lost | Zone page shows **0** opposition gains | Same older matches |
| D3 | 0% with nothing to divide by | **0%** restart share or origin rate where there were none to measure | Current and older |
| D4 | Away restart share | Can be **1 point out** (shown as 100 minus home) | Current and older |

D1 and D2 were also seen in the real app in the browser during Phase 2. D3 and D4 are checked on drawn text only.

### Contract conflicts (your decision, not counted as defects)

| # | Question |
|---|---|
| C1 | With current data, away rows on the chain page always show **—**, although the facts are recorded. The app says this is by design |
| C2 | "Overcarried / Stripped" means errors **we made** on one page and errors **we forced** on another |
| C3 | Restart-origin score: the app counts only the unbroken possession; Guardian's reference counts any score within 90 seconds. They differ in about half of generated matches |
| C4 | A rounded pair of shares can differ by 1 depending on which team is listed first |

### Limitation, robustness and history

- **S1:** a match where turnovers were not tracked looks the same as one with none.
- **H1:** the live counter ignores one turnover shape that today's app does not write. Not a confirmed defect.
- **E1:** matches saved 29–31 May 2026 would have turnovers **read the opposite way round** today.
  **Correction to my Phase 2 report:** I said Event Stats never wrote this shape. It did, for about two days, with the opposite meaning.
  **Question for you: do any real matches from those dates exist?**
- **Rounding note:** 23 of 40 shows as 57%, not 58%, because of how the computer stores the number. The app and reference agree, so the harness accepts it.

## 4. Remaining verification weaknesses

- **Most single report rows are still unchecked** (section 2). A green run does not mean every number is right.
- Not checked at all: event timeline, scoring origins, momentum, free-kick analysis, coaching text, pixel layout of maps.
- Quick Review, HT/FT dashboards, live counters and turnover maps are checked as data, **not as shown on screen**.
- No real phone or browser run in this stage.
- Editing, deleting, importing and restoring matches are not tested.
- The same author (me) wrote the harness and chose the first two bug sets.
- The known list matches exact wrong values for most entries. C3 accepts any app value at or below the reference, and C2 accepts any mismatch between the two labels (each side is now checked on its own).
- The CI workflow example has not been updated and was not run.

## 5. Reproducible evidence

Final code, 1,000 matches per seed. Seeds: `20270101`, `20270102` (original) and `5868354`, `2425300`, `5316762`, `6994780`, `8728372` (fresh).
All seven passed **with the proposed list treated as approved**, with 0 unexpected results and 0 harness errors. A normal run is red: "known failures awaiting founder approval".

Seed `20270101`:

| Rule | Passed | Failed (all matched to D/C/S/H items) |
|---|---|---|
| Same metric | 700,482 | 14,440 |
| Mirror | 29,640 | 5,207 |
| Buckets | 174,210 | 0 |
| Scoring | 188,851 | 0 |
| Unknown is not zero | 16,344 | 3,133 |

- Saved cases: 8 tests pass, confirming today's behaviour.
- Replay: a saved counterexample reproduced with its planted bug and stopped reproducing once the bug was removed.
- Stage 1's saved output is unchanged.

To run it (`stage2-harness.patch` applies cleanly to `1fffe653`):

```sh
git checkout 1fffe65399e601190e73fd917a9d4bb288bcf01b
git apply stage2-harness.patch
npm ci && cd qa/mirror-match && npm ci
MM_SEED=20270101 npm test                          # red until the list is approved
MM_SEED=20270101 MM_ACCEPT_PROPOSED=1 npm test     # preview
```

Files beside this report: the patch, `mutation-results-final.json`, `mutation-results-first-pass.json`, `mutation-runner.py` (paths are specific to this session) and `seed-results.txt`.

## 6. Acceptance criteria

| Criterion | Result |
|---|---|
| Five rules intact | **Met** (Rule 5 only partly verifiable, as above) |
| Current and historical inputs generated separately | **Met** |
| Confirmed defects have permanent synthetic evidence | **Met** (in the patch; permanent only once committed) |
| Zone analysis and PDF calculations now exercised | **Met for zone; partial for the PDF** |
| Real-engine mutations detected, or gaps explained | **Met**: originals caught, gaps listed |
| Original and fresh seeds run | **Met** |
| No production, Guardian or workflow change | **Met** |
| Results reproducible | **Met** |

**Overall: Stage 2 meets the criteria as a report-only tool, with partial report coverage.**

## 7. Recommendation

1. **Decide the known list** entry by entry (D1–D4, C1–C4, S1, H1), and answer the E1 question.
2. **Approve a separate, narrow repair stage for D1 and D2**, then D3 and D4. These are wrong numbers a coach could act on.
3. **Then widen coverage** (test-only): check Match Summary, Opposition Facts and the chain pages row by row, and measure again with a new random bug set.
4. Do not make Mirror Match a required gate yet.

**I have stopped here. Nothing further happens without your approval.**
