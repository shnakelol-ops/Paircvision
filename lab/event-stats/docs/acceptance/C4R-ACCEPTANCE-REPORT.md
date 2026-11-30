# Guardian V1 — C4R Acceptance Repairs Report

**Verdict: GREEN, subject to owner review.**
- EX-1 and EX-2 are repaired. Every export check passes: 0 blocking, 0 unclassified, 0 stale.
- The Export Consistency Audit now runs in CI, and any export difference fails the job.
- There is one change of method, explained in §4: the audit measures text in the Android font
  (Roboto) instead of whatever font the machine has installed.

**Scope.**
- Branch `claude/event-stats-presentation-repairs`, PR #411 (draft).
- No merge, deployment or branch-protection change. PR #409 is untouched.
- OBS-1 to OBS-6 were not repaired.

| Commit | Content |
|---|---|
| `7c535ce` | EX-1: Scoring Map shows scores without a recorded source as Unattributed (app) |
| `82f4012` | EX-2: live Share Summary PNG uses the verified report definitions and sport wording (app) |
| `9b93433` | Laboratory / CI: audit in CI, register emptied, comparator checks, plants X1–X4, docs |
| `89a4695` | Protected-file diffs for review |
| `bd99631` | Laboratory / CI: audit font pinned to Roboto (§4) |
| this commit | This report and an image |

## 1. EX-1: Scoring Map attribution

**Defect.** The Scoring Map counted a score with no recorded source (`eventSource` UNKNOWN) as
"From play". The Full Review shows the same score as Unattributed.

**Repair.**
- `scoringMapView.ts` now classifies every score with the Full Review's own classifier. That
  classifier, `classifyDirectScoreSource` (`scoreLedger.ts`), is exported unchanged: Placed,
  Unattributed, or From play.
- `sources` gains `unattributed`.
- `matchMapRenderer.ts` adds a third column, **Unattributed**, to SCORES BY SOURCE, only when the
  team has such scores. Otherwise the original two-column layout is unchanged.

**Unchanged.** Totals, scoring events, player attribution, pitch locations, marker colours and
shapes, the legend, and the stored events (nothing is rewritten).

**Results.**
- New unit test `ex1ScoringMapAttribution.test.ts` covers all four sports. It checks agreement with
  `buildDirectScoringBreakdown` and that no event is rewritten.
- The Export Consistency Audit checks the column against the ledger's `directBreakdown.unattributed`
  for every match. Golden Matches B and D include unattributed scores.
- The three registered EX-1 failures pass, and their register selectors were removed as stale.

## 2. EX-2: live Share Summary PNG

**Audit of the old calculation path (`applyShareTagCounts`).** It was a second, independent
production calculation that:

1. Counted turnover methods by each event's own `teamSide`. Event Stats stores both teams'
   turnovers on the home row, so **every away-team method was 0**.
2. Looked for obsolete tags (`INTERCEPT`, `HP_ERROR` …). Event Stats records `INTERCEPTION`,
   `HP ERROR` and `KP ERROR`.
3. Never incremented its yellow / black / red counters, so there was **no discipline information**.
4. Used football wording in every sport (Kickouts, Kicked Dead, 45, 2PT in hurling).
5. Mixed restarts won and conceded in its "Clean / Break" row, which had no definition.

**Repair.** When a sport is passed (Event Stats live screen), the card reads the **verified Full
Review definitions**. No new calculation path was created.
- Method and restart rows come from `buildTeamSummaryBlock(report, "FOR" / "OPP")`, the Match
  Summary figures already checked by the engine laboratory and the PDF comparator. Both teams are
  mirrored.
- Discipline comes from `summariseDiscipline` (C3), shown as Yellow / Sin Bin / Red in football
  and Ladies Football, and Yellow / Red in hurling and camogie.
- Wording follows the sport: Puckouts / Puckout Dead / 65 in hurling; no 2PT row in hurling;
  "Sideline 2PT" in camogie.

Shots, scores, goals, points, wides, conversion, restart share, turnovers and frees keep their
previous (correct) values.

**Clean / Break.** No new metric was invented.
- The existing verified definitions are Full Review "Restart Share — Clean Won / Break Won"
  (`koCleanWon` / `koBreakWon`: restarts the team won cleanly / from a break).
- The row now uses them and is renamed **"Clean / Break Won"** so the label states the definition.

**Not changed (OBS-8).** The Match Stats surface (`StatsModeSurface`, no sport passed) draws the
original card. That path is outside Event Stats and was left as scoped.

**Results.**
- New unit test `ex2ShareSummaryCard.test.ts` (7 tests) covers mirrored methods, current tags,
  discipline per sport, wording, the Clean / Break definition, full time, and the unchanged Match
  Stats path.
- All 31 registered EX-2 failures pass, and their selectors were removed as stale.

## 3. Export verification

| Check | Result |
|---|---|
| Export Consistency Audit (local, pinned font) | **GREEN — 1,434 / 1,434**: the 1,392 C4 checks plus 42 new (unattributed column, discipline values, sport wording). 0 failed, 0 unclassified, 0 stale register selectors. |
| Register `browser/export-findings.json` | empty (EX-1 / EX-2 moved to `repaired`) |
| Assertions | none weakened; no independent expected value changed. Comparator changes are listed in `C4R-protected-test-diffs.patch`. The "45 / 65" column was previously expected to be 0 and is now checked against the ledger's 45s / 65s won, so the check is stricter. |

**Exports verified (drawn content, all four sports, matches A–F).**
- Match Analysis Dashboard, Scoring Map and Turnover Map: HT / FT, each team, saved and reopened
  match.
- The same set live at half-time.
- Share Summary PNG, live at half-time.
- Full Review, HT and FT Snapshot PDFs (live, reopened, reopened twice) and the Quick Review,
  through the browser laboratory.

**Player Analysis.** Event Stats has no separate Player Analysis export. Player figures appear in
the Full Review PDF (Player Breakdown / Player Contributions). The browser laboratory compares them
row by row with the ledger. All are covered.

**Coverage gaps (documented in `docs/EXPORT-AUDIT.md`).**
- **Live full-time PNGs.** A finished match cannot be resumed. FT Match Analysis is verified from
  the saved match (same view builder). The FT Share Summary shares the HT code path and is
  unit-tested.
- **Visual quality** is a human check.
- **Fonts wider than Roboto** (§4, OBS-9).

**Images for owner review (`docs/acceptance/visual/`).**
- `EX1-before-after-B.jpg`, `EX1-before-after-D.jpg`: SCORES BY SOURCE before / after.
- `EX2-before-after-A.jpg`, `-C.jpg`, `-E.jpg`, `-F.jpg`: Share Summary before / after (football,
  hurling, Ladies Football, camogie).
- `png-sheet-A…F.jpg`: every Match Analysis PNG per match.
- `C4R-android-font-sheet.jpg`: Share Summary and two Scoring Maps as the audit renders them in
  Roboto.

The before / after images were rendered with the Inter font. The Android-font sheet shows the
pinned rendering.

## 4. The CI run and the font environment

The first CI run of the audit (`browser-lab.yml`, run 46365544195 on `89a4695`) failed **7 checks
that pass locally**:
- Six were the Share Summary labels "Restart Share Conceded" and "Overcarried / Stripped"
  overlapping the home value, in matches A–F.
- One was the hurling Scoring Map legend (C, FT, home) ellipsizing "Dropped short" and
  "Blocked / saved".

**Cause.** The exports' font stacks (`system-ui, …` and `Inter, system-ui, …`) resolved to
different fonts by machine: Inter locally, and DejaVu Sans on the GitHub runner. DejaVu Sans is
wider than any phone font. The app ships no web font for these canvases. A phone draws them in its
system font: Roboto on Android Chrome. Inter is not installed on phones.

**Measured widths (Chromium canvas).**

| Text (space available) | Inter | **Roboto** | DejaVu Sans |
|---|---|---|---|
| "Restart Share Conceded", 600 24px (288 px) | 282 | **268** | 328 |
| "Overcarried / Stripped", 600 24px (288 px) | 259 | **240** | 302 |
| "Dropped short", legend 22→16px (~125 px) | 111 at 16px | **fits at a reduced size** | 130 at 16px, truncated |

Both layouts predate C4R: the summary rows and the fixed value column existed at `d478a17`, and the
legend is the locked Scoring Map design. They are not regressions from EX-1 or EX-2.

**Decision taken (lab only, `bd99631`).** The audit is pinned to Roboto.
- `browser/fonts.conf` resolves the stacks to Roboto, with DejaVu Sans only for glyphs Roboto lacks.
- `run-export-audit.mjs` sets it for every capture. It goes **RED before capturing anything** if
  Roboto does not resolve; this was verified by removing the font.
- The workflow installs `fonts-roboto-unhinted`.
- No assertion, comparator check or expected value changed. The overlap and legend checks are the
  same checks, now measured in the font coaches' phones use.

The alternative was a presentation change: widening the summary label column, or allowing the
legend to wrap. That would redesign a locked layout without approval.

**Recorded, not hidden (OBS-9).** On a phone with a wider user-chosen system font, or very large
font scaling, these two layouts can still overlap or truncate. The tightest margin is 20 px
("Restart Share Conceded"). Fixing them is an owner decision (visual; the Scoring Map is locked).

## 5. Permanent export verification (CI)

- The audit is a step of `.github/workflows/browser-lab.yml`, run after the browser laboratory on
  every pull request, every push to `main`, weekly and on demand.
- Any failed export check fails the job, whether or not it is registered; a registered finding
  blocks like a new one.
- An unused register selector is STALE and also fails.
- The workflow uploads the PNGs with the run artifact.
- No exemptions were added, and no known defect is non-blocking.

**Runtime and cost.**
- The audit adds about 8 minutes to the browser-lab job: 8 min 10 s in run 46374774581, plus
  2 s to install the font. Locally it takes 5 min 33 s.
- Total per pull request is about 23 GitHub-hosted minutes across `ci.yml` (~2 min) and
  `browser-lab.yml` (22.5 min in run 46374774581: browser laboratory 13.5 min, audit 8 min).
- There are no secrets and no external services beyond the Ubuntu package mirror.
- The planted-defect run stays manual: about 90 minutes for all 30 plants.

## 6. Planted defects

Full run on the C4R source (disposable clone): **30 / 30 detected, each in its own sport only.**
This covers P1–P12, R1–R14 and the new export plants:

| Plant | Re-introduces | Detected in |
|---|---|---|
| X1 | EX-1: Scoring Map counts unattributed scores as From play (football; matches B, D) | football only |
| X2 | EX-2: Share Summary away Tackle / Press reads 0 (Ladies Football) | Ladies Football only |
| X3 | EX-2: Share Summary says Kickouts (camogie) | camogie only |
| X4 | EX-2: Share Summary has no Discipline row (hurling) | hurling only |

X1–X4 were re-run with the pinned font environment (§4): **4 / 4 detected, each in its own sport only** (29 min 39 s); clone restored.

## 7. Final regression (C4R application source; `bd99631` changed laboratory files only)

| Check | Result |
|---|---|
| App unit suite | 3,929 / 3,929 passed, 0 skipped |
| Independent engine laboratory | GREEN — 6,490 / 6,490 (minimum 6,490); 0 unclassified, 0 stale; run verifier GREEN |
| Complete browser laboratory | PASS — 637 results, 0 blocking, 0 unclassified, 0 stale; only BL-L1 (10 exact rows, non-blocking). Also passed in CI (run 46365544195, laboratory step). |
| Export Consistency Audit | GREEN — 1,434 / 1,434 |
| Planted-defect verification | 30 / 30 (§6) |
| TypeScript baseline | 0 new errors |
| Production build | passes |
| Test-integrity guard | 0 failures, 0 review required (manifest regenerated for the protected changes below) |
| Historical JSON compatibility | 30 / 30: legacy import; stored events byte-identical; only `updatedAt` stamped |
| Reproducibility / reference pins / lab types | 65 / 65 · 6 / 6 · clean |
| Production bundle isolation | 0 laboratory strings in `dist/`; service-worker precache 30 entries, all app files |
| CI on `bd99631` | **all green**: Unit tests, TypeScript baseline, Production build, engine laboratory (`ci.yml`); browser laboratory passed and Export Consistency Audit **GREEN 1,434 / 1,434** (`browser-lab.yml` run 46374774581) |

## 8. Protected test diffs

All protected diffs are listed in `C4R-protected-test-diffs.patch`:
- `src/pro-tagger/dashboard/scoringMapView.test.ts`: the two exact `sources` objects gain
  `unattributed: 0`, and the reconciliation identities add the unattributed figures. This is
  stronger: every score must still be accounted for.
- `lab/event-stats/scripts/compare-exports.mjs`: the new checks and repaired row labels described
  above.
- `lab/event-stats/tools/run-export-audit.mjs`, `lab/event-stats/browser/fonts.conf` and
  `.github/workflows/browser-lab.yml`: CI blocking, and the font environment.

**Unchanged since C0 (`81e6dd6`).** Every previously approved independent expectation:
`fixtures/`, `expected-authoritative/` ledgers, `rules/sport-rules.json`, `scripts/reference.mjs`.
The engine register and coverage minimums are also unchanged.

## 9. Observations (not repaired; `docs/OBSERVATIONS.md`)

| Id | Status |
|---|---|
| OBS-1 | Hurling Mark scoring source — rules decision. |
| OBS-2 | Review screen "45/65 WON" label for every sport. |
| **OBS-3** | **PRIORITY FOLLOW-UP — men's football sin-bin half-time timing** (the LF-2T defect remains outside Ladies Football). |
| OBS-4 | Rapid Capture Lite "65" in camogie (outside Event Stats). |
| OBS-5 | Scoring Map two-point wording in camogie (locked design). |
| OBS-6 | Two unrelated files in `public/`. |
| OBS-7 | Share Summary "Restart Share Conceded" label is close to the value column (visual). |
| OBS-8 | Match Stats share card unchanged (outside Event Stats). |
| OBS-9 | **new** — export layouts overlap or truncate with fonts wider than Roboto (§4). |

**Accepted for V1.** The Ladies Football RED label is hidden only on the Discipline → Red tap.

## Owner decisions requested

1. Approve C4R, including the font-environment method (§4).
2. OBS-9 / OBS-7: whether to give the Share Summary labels and the Scoring Map legend room for
   wider fonts (a presentation change; the Scoring Map design is locked).
3. OBS-3 as the next repair checkpoint.
