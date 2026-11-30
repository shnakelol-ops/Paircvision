# Browser laboratory

Drives the **real Event Stats UI** of the production build in Chromium (Playwright) with the
synthetic matches and compares what the app stores, shows and exports with the independent
expected ledgers. Developer-side only: nothing here is imported by `src/`, built, cached or served.

## Run

```bash
npm ci
npx playwright install chromium                     # or PLAYWRIGHT_CHROMIUM_EXECUTABLE=<chromium binary>
node node_modules/vite/bin/vite.js build
node node_modules/vite/bin/vite.js preview --port 5199 --strictPort &
node lab/event-stats/tools/run-browser-lab.mjs      # --matches A,C  --no-persistence  --summary <file>
```

Output (gitignored): `out/browser-report.{json,md}`, `results/`, `runs/<match>/{pdf,pdf-text,state,screens}`,
`persistence/results/`. About 12 minutes locally (match B, the stress match, takes about half).

## What a run checks

| Area | How | Fails on |
|---|---|---|
| Capture (A–F) | `scripts/run-match.mjs`: every fixture event entered as a coach would (family tile, owner toggle, player picker, pitch tap), Playwright fake clock, fresh browser profile per match | any step that cannot be done; a player the picker does not offer (except register entry BL-L1). Golden Matches E and F run with `NOT_OFFERED=record`: an event whose family or source tile the app does not offer is **recorded as not entered and never substituted** (`state/tag-results.json`), and fails as its own result |
| Stored events | `scripts/verify-events.mjs`: `localStorage` at HT, FT and after Review/reopen vs the fixture — kind, team, half, clock second, player, position, tags | any missing, extra or altered event or field |
| Lifecycle | every fixture lifecycle step is judged: undo (the undone tap is not stored, also while storage is failing), pause (the clock does not move), reload mid-half (every event kept, clock resumes), tab closed and reopened, storage writes failing then recovering (failure strip, leave guard, recovery), substitutions | any check not passing |
| Capture options (E, F) | before the first tap, the tiles the live screen shows for each family listed in `rules/sport-rules.json` → `captureProbes` (`state/capture-probes.json`): each required source must be offered, each invalid one must not (e.g. Ladies Football: no Penalty 2PT, no separate Sin Bin; Camogie: Sideline 2PT, a "45", no Mark, no Sin Bin) | any option missing or wrongly offered |
| Review Edit (A–F) | Review → Event Map → marker → (Events at this spot) → Edit/Delete; probes that a type is not offered or is refused | a target that cannot be opened, a probe that fails, an edit not applied |
| UI and PDF figures | `scripts/compare.mjs`: Quick Review panes and the text the app draws on every HT Snapshot, FT Snapshot and Full Review page (live and reopened) vs `expected-authoritative/` | any FAIL or MISSING not in the register |
| PDF presentation (automated) | every distinct report (live; reopened too when Review edits change it): text off the page edge, overlapping text, internal enum names, `undefined/NaN/null`, page-header team names, two-way splits totalling 100% | as above |
| Sport wording (automated) | every page of every distinct report, Quick Review counts and panes at HT and FT, and the Review screen. Hurling: no "kick" wording, no two-point wording, no "sin bin" (the app's hurling ruleset has none). Football: no "puck" wording. Ladies Football and Camogie: the forbidden patterns in `rules/sport-rules.json` → `wording` (Ladies: no "puck", no "65"; Camogie: no "kick", no "65", no football two-point arc material, no "sin bin"). Each occurrence is listed | any occurrence not explained occurrence by occurrence in the register |
| Coverage | every fixture tap entered; one lifecycle check per fixture lifecycle step; one result per Review operation; three stored-event stages; UI/PDF checks ≥ `browser/coverage-minimum.json`; all 7 PDF exports per match and the 3 legacy PDFs; ≥ 18 persistence scenarios; both constructed tests | any shortfall |
| PDF files | present, `%PDF-` header and `%%EOF` trailer, ≥ 1 KB, page count = `browser/expected-pdf-pages.json` = pages the app drew, no page with fewer than 5 drawn text items | any problem |
| Offline reliability | match A again, **entirely offline** (key `A-offline`): the runner starts its own `vite preview` of the production build (port 5299), installs the app online (service worker active, page controlled after a reload, precache populated), then **stops the server** (checked: it no longer answers) and takes the browser offline. Event Stats is opened offline; all 134 events are captured; the app is closed and reopened offline mid first half and reloaded offline mid second half (`browser/offline-plan.json`; stored events must be byte-identical before and after, the clock must resume); HT, FT, Save & Finish; reopened from Saved Matches; HT Snapshot, FT Snapshot and Full Review exported offline (live and reopened). Everything is then judged exactly like match A: stored events vs the fixture, every UI and PDF figure vs the independent ledger, the full PDF set. No network response may come from the app's origin while offline. Negative control: the same app, loaded online with service workers blocked, must fail to open offline | any rule not met, any missing result or PDF |
| Persistence | `persistence/probe-p0.mjs` (T1–T10: kill after event/undo/HT/FT, rapid taps, background, reload), `probe-sp.mjs` (21st match, unreadable stores, malformed record, storage full), `probe-final.mjs` (save/finish with a failing archive copy, storage full → backup → delete → recovery, leave guard) | any scenario not meeting its pass rule in `tools/run-browser-lab.mjs` |
| Cross-sport switching | `scripts/run-cross-sport.mjs`: each of the four sports created first in a fresh profile (baseline), then all four created back to back in ONE profile (order football → camogie → Ladies → hurling → camogie → football → Ladies → hurling). Each switched match must show exactly its fresh-profile families, tiles and restart term (K/O or P/O), keep every earlier match, be stored as the chosen sport, and meet the sport's rules (restart term, live-screen wording, capture probes) | any carry-over, any rule not met (≥ `crossSportChecksMin` checks) |
| Constructed tests | legacy-format import of match A through Options → Import (`run-legacy-import.mjs`, `compare-legacy.mjs`); hurling Review Edit on a copy of match C (`run-edit-probe.mjs`); camogie sideline scoring (`run-camogie-sideline-probe.mjs`, CF-2): live capture of sideline events in a new camogie match (stored at once as one event, undo, storage failure and recovery, reload, close + resume) and, on a copy of match F, Review Edit of a sideline point to a sideline two-pointer (+1 point), deletion of a sideline wide, and a JSON backup exported and imported into a fresh profile with every event identical — expectations worked out by hand from Part 2 Rules 11.3 and 15.4 (≥ `camogieSidelineChecksMin` checks); Ladies Football sin-bin timing (`run-ladies-sinbin-timing-probe.mjs`, LF-2 / LF-2T): the live player picker's SIN BIN / RED status, read through the UI with the browser clock driven by Playwright, at the moments LGFA Rule 327 fixes — a Yellow at 27:00 of a 30-minute half carrying 7:00 into the second half (through a reload, a 10-minute pause and a closed tab), first-half stoppage time (half ended 32:00 → 5:00 left), 25-minute halves (5-minute sin bin, within a half and across half-time), an older save with no recorded half end (estimated from the half length, never stored as recorded), second Yellows before and after the sin bin ends, undo, and a saved match viewed in Review with storage unchanged (≥ `ladiesSinBinTimingChecksMin` checks) | any check not passing |

Constructed tests are kept apart from capture: apart from the live part of the camogie sideline
probe, they are the only places a match is loaded into storage rather than entered through the UI.

## Results, classification and the register

`browser/known-findings.json` lists every accepted reason a result may not pass:

- **app-finding** — a genuine application defect, with location and evidence. It still **fails the
  run** until it is fixed or the product owner records `ownerAccepted: true`.
- **live-not-supported** — a fixture scenario the live UI does not offer by design (match D's lost-restart
  players). The engine path covers it.

**Direct and downstream (E, F).** A register entry names, event by event, the fixture events it
explains as not enterable (`blockedCapture: { "F": ["F-016", …] }`). The run recomputes the
independent reference without exactly those registered events (`authoritativeLedger` with
`excludeIds`, `results/reduced-<match>/`) and compares the same UI and PDFs again. A row that fails
against the full reference but passes against the reduced one is **downstream** of the registered
capture defect and is attributed to that entry (it still blocks). A row that still fails is
**direct** and needs its own entry. Any other event the app cannot record is not left out of the
reduced reference, so it and everything it changes stay **UNCLASSIFIED**; the not-entered and
stored-event selectors list the event ids, and the capture count rows are explained only at their
exact expected and actual values. The engine laboratory applies the same rule (one exact
classification key per not-enterable event). The summary shows both counts.

**Camogie 45 values (CF-1, repaired in C1).** Before the repair, CF-1 rows failed because the app
labelled the 45 "65", so under the "45" label no value was found. Each such row has a companion check — "… value under the
label shown" — that reads the same figure under whichever label the app shows ("45" or "65") and
compares it with the independent expectation. The label defect could therefore never hide a wrong 45
count; the companion checks are kept and pass with the corrected "45" label. Camogie keeps storing
its historical "65" code for the 45: the stored-event check (verify-events.mjs) and the engine check
`stored-code|F|…` fail if a camogie 45 event is ever stored as "45".

**Exact rows and values.** The Phase B findings (LF-1, LF-2, CF-1, CF-2, XS-1 — all repaired in
Phase C, their entries removed) and BL-L1 (match D's two lost-restart players, still registered)
explain results one row at a time: each selector states the exact surface, page, scope,
statistic, team, status, expected value, actual value and note of a UI/PDF row, or the exact item and
detail of a capture-option, Review-probe or not-entered result. A further difference in the same
statistic (another value, another team, another page) matches no selector and stays UNCLASSIFIED.
Every pinned expected value was checked independently against the fixtures and the rules table. The
engine register (`engine/classifications.json`) follows the same rule: exact key and exact expected
and engine values, no patterns, and an entry that explains nothing fails as stale (check
`register|stale`).

A non-passing result that matches no entry fails as **UNCLASSIFIED**. Where a result lists
occurrences, each occurrence must match an entry's pattern. An entry — any single occurrence
pattern, or any single selector — that matches nothing in a run whose scope it covers fails as
**STALE**, so a fixed or partly fixed defect must be removed from the register. A run that does not cover the full required scope (all of
`requiredMatches`, persistence, constructed tests) is **INCOMPLETE** and never passes. Expected values are never edited to
make a run pass: comparator changes only re-map where the app now draws a figure or how it words it,
and every such change is listed in `PROVENANCE.md`. The register, the comparators, the page counts
and the pass rules are protected by the test-integrity guard.

## Visual checks that need a person

Automated: everything in the table above. Not automated (pixel content is not compared): colours,
chart and pitch drawings, marker placement, crests, legibility on a phone. The CI artifact holds every
PDF; review at least the first page of each report type and the Shot Profile, Restart Battle and
Player Breakdown pages when a PR changes `src/stats/reviewPdfExport.ts` or the snapshot renderers.

## CI

Workflow `.github/workflows/browser-lab.yml`, job **Event Stats laboratory (browser)**:

- the **full** laboratory on every PR to `main`, every push to `main`, weekly (Monday 02:41 UTC) and
  on demand (`workflow_dispatch`). No path filter: Event Stats imports code from across `src/`
  (19 files outside `src/pro-tagger`, `src/stats`, `src/core/stats` on `79b8d92`), so a path-based
  skip could report success for a change the laboratory never exercised.
- A newer push to a PR cancels that PR's older run. Runs on `main`, scheduled and manual runs are
  never cancelled or replaced (each has its own concurrency group; `ci.yml` does the same).
- The fast engine laboratory stays in `ci.yml` on every PR.
- Report and PDFs are uploaded as the artifact `event-stats-browser-lab-<run id>` (14 days); a run
  with no artifact fails.

### Making it mandatory for Event Stats changes (proposal — owner decision)

1. Let it run for two weeks (weekly + dispatch + Event Stats PRs) and confirm it is stable: no
   UNCLASSIFIED results that turn out to be harness timing, run time well under the 45-minute limit.
2. Resolve or explicitly accept the open app findings (BL-F1 to BL-F3) so `main` is green.
3. Add **Event Stats laboratory (browser)** to the `protect-main` ruleset's required status checks
   (same integration as the four existing checks). The job always runs in full, so every PR waits
   for it (about 7–8 minutes).
4. Keep "Require branches to be up to date" so the check is judged on the merge result.

## Planted-defect detection (four-sport isolation)

`node lab/event-stats/tools/planted-defects.mjs <disposable clone>` plants, one at a time in a
clone (it refuses the working repository), twelve sport-specific application defects — camogie 2PT
family offering a football source (P1), camogie Sin Bin offered (P2), Ladies Football "P/O" wording (P3), Ladies
Football kickout owner taken from the tapped side (P4), camogie goals recorded as 1-point scores
(P5), camogie PDFs saying "Kickout" (P6), camogie Turnover without its Tackle tile (P7), camogie
puck-out owner taken from the tapped side (P8), camogie saved-match reports without turnovers
won (P9), Ladies Football saved-match reports without red cards (P10) and camogie saved-match
reports without 45s won (P11) and hurling saved-match reports that credit every event without a
player to that team's #1 (P12) — and requires each to be detected, as new
unexplained failures, **in its own sport only** (engine laboratory over all six matches; browser
laboratory over the cross-sport test and, for P5–P12, match F, E or D (P6 also C)). P5, P7, P8 and P9 are made
while CF-2's five sideline events are still missing: each must also appear as new UNCLASSIFIED
failures in match F in both laboratories (P9, a report-only defect, in the browser laboratory;
never absorbed into CF-2), and P5 — which changes
statistics CF-2 already explains — must turn at least one CF-2 row into an UNCLASSIFIED one. P10
changes the red-card figures LF-2 explained until C3 repaired it: those rows now pass, so the plant must
turn them into UNCLASSIFIED failures (the "Red cards" rows).
P11 changes the camogie 45 figures behind CF-1's rows: the "value under the label shown" checks
must report it as UNCLASSIFIED. For every one of these plants, no open finding (CF-2, LF-2, CF-1)
may explain any engine check or browser row that it did not explain before the plant. P12 does the
same for BL-L1, the non-blocking match D entry: it changes match D's #1 Player Breakdown rows,
which BL-L1 explains only at their exact known values, so they must become UNCLASSIFIED.
R1–R5 re-introduce the defects repaired in C1 (CF-1 wording, CF-1's stored "65" code, XS-1, the
LF-1 tile and the LF-1 Review Edit); their register entries are gone, so each must come back as new
UNCLASSIFIED failures in its own sport only. R6–R9 do the same for CF-2 (repaired in C2): no camogie
2PT family, sideline scores not counted as placed balls, Review Edit refusing a sideline
two-pointer, and no Quick Review "Sideline 2PT" row. X1–X4 re-introduce the C4 export findings
EX-1 / EX-2 (repaired in C4R) and are detected by the Export Consistency Audit (docs/EXPORT-AUDIT.md).
R10–R14 do the same for LF-2 / LF-2T (repaired
in C3): a separate Ladies Football Sin Bin card offered again, counts that read the recorded cards only,
a Red after a second Yellow counted as a second dismissal, a first-half sin bin active for the whole
second half, and the recorded first-half end ignored. Failures in constructed tests (the camogie sideline
probe, the Ladies Football sin-bin timing probe, the hurling Review Edit probe, the legacy import) and aborted runs count towards detection
in the sport they exercise. Every plant is reverted and the clone's results must return
to the baseline. Every laboratory run inside the tool reads only a report it has just written: the
engine and browser reports are deleted before each run and must be re-created, and be newer than
the run's start, or the plant fails (no earlier report is ever reused). The browser laboratory
likewise clears each match's run folder, stored-event and comparison results, and its
reduced-reference outputs before running it. Not part of CI (about 45 minutes); run before changing the register, the
comparators or the rules table.

## Limitations

- Match D's two lost-restart players (D-005, D-029) cannot be entered live; the run tags them with
  no player and the register records the expected differences (engine path covers them).
- The live setup screen offers 25, 30, 35 and 40-minute halves, so the 3-minute sin bin (halves of
  15 minutes or less, Rule 327) cannot be reached through the live UI; the engine probes and unit
  tests cover it.
- Golden Match F's 5 sideline events are entered and verified like every other event since CF-2
  was repaired (C2). The direct / downstream mechanism (`blockedCapture`, reduced reference) stays
  for any future event the app cannot record; no register entry uses it now.
- The camogie end-line free is stored under the app's internal code `65` (shared with hurling);
  `verify-events.mjs` decodes it as the 45-metre free and fails if a camogie 45 is stored as `45`.
  Coach-facing wording is checked separately.
- Camogie intelligence prompts are held to the camogie wording rules in `rules/sport-rules.json`
  (no kick-out wording, no football arc two-point analysis, no "65", no sin bin) — camogie has a
  two-point score, the direct sideline puck, so a prompt may count it. Hurling prompts may contain
  no two-point wording at all.
- The browser lab checks one browser engine (Chromium) and one viewport (430 × 932); no WebKit or
  real-device run.
- PDF pages are JPEG images; figures are read from the text the app draws, not from the pixels.
- Offline: the fixtures set no crests or images, so offline display of team crests and other PNG / JPG
  assets (which the service worker does not precache — `globPatterns` covers js, css, html, svg, json,
  webmanifest) is not exercised; any same-origin request that fails offline is listed in the report.
  Service-worker **updates** (a new build replacing an installed one; `skipWaiting` / `clientsClaim`
  are off) are not tested. The offline run is Chromium only; iOS Safari's service-worker and storage
  behaviour is not covered.
- `persistence/quota*.mjs`, `latency.mjs`, `savecost.mjs`, `probe-review.mjs`, `probe.mjs` and
  `run-match-clearplayer.mjs` are recovered measurement and historical probe scripts; they are not
  part of the automated run.
