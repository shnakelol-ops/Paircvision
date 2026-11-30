# Guardian V1 — Final Release Acceptance Report

## Executive verdict: AMBER

The candidate is statistically GREEN everywhere Guardian verifies it:
- 0 blocking, 0 unclassified and 0 stale results in the engine laboratory, the browser laboratory
  and the Export Consistency Audit;
- every planted defect was detected;
- CI is green.

The verdict is AMBER for one reason. This audit found an **application defect, IP-1**, in an
Event Stats export that Guardian did not cover until now. The **Intelligence Pack** says
**KICKOUTS** in hurling and camogie. Its figures are correct; only the locked restart terminology
is wrong. It is reported with evidence and **has not been repaired**, as instructed. Merging needs
the owner's decision on IP-1: repair it in a small checkpoint first (recommended), or accept and
defer it.

## Release baseline

| Item | Value |
|---|---|
| `main` | `79b8d92` (Merge PR #408, Guardian V1 engine completion); no commits since the PR branched |
| PR #411 head (audited release candidate) | **`f71cbde704882452e690c863c293e3771fda0928`** (this report and its docs follow as a docs-only commit) |
| PR #411 | open, **draft**, mergeable (`clean`), 27 commits on `main` |
| Working tree | clean |
| PR #409 | open, draft, untouched. Its head `c8a69ac` is already contained in PR #411 (Checkpoint 2), so it is superseded. |
| Preview of `f71cbde` | https://paircvision-7ttooe9la-shnakelol-pitchisde.vercel.app (GitHub deployment record) |

**Changes on `main` (122 files):**
- **32 application files.** Every one comes from the nine owner-approved repairs:
  - BL-F1–F4 (`049af3b`);
  - CF-1 (`8f16b47`), XS-1 (`b7e990b`), LF-1 (`cd12f51`);
  - CF-2 (`2f1cc97`, follow-up `d8f5868`);
  - LF-2 / LF-2T (`b5501b2`);
  - EX-1 (`7c535ce`), EX-2 (`82f4012`).

  No unrelated application change.
- 80 laboratory files and 8 engineering files (`.github`).
- One dependency: `playwright@1.63.0`, an exact-pinned **devDependency** for the browser laboratory,
  never bundled.

**Checkpoints, each with evidence and owner approval:**

| Checkpoint | Status |
|---|---|
| Phase B, C0, C1, C2 | Complete, approved |
| C3 | Complete, approved |
| C4 | AMBER, accepted |
| C4R | GREEN, approved |
| Final safety hardening (`f71cbde`) | Complete. CI green; awaiting this acceptance. |

There is no outstanding Guardian checkpoint other than this one.

## Samsung device acceptance (owner-confirmed)

The product owner tested on a physical Samsung device and reports **PASS**. Owner-confirmed
observations:
- Hurling Full Review PDF and FT Snapshot generation.
- Club crests and the Match Analysis presentation.
- Ladies Football: a Yellow is a sin bin; a second Yellow is a dismissal; the player is available
  again after the 10-minute sin bin.
- Camogie: sideline two-point capture; the scoreboard rises by two from one recorded event.
- Camogie: 45 and puckout terminology.

These are the owner's observations, not automated results. They do not cover every device
scenario: share targets, storage pressure and other Android models or versions were not
exhaustively tested.

## Statistical verification (independent laboratories, candidate source)

**Engine laboratory: GREEN, 6,490 / 6,490** (minimum 6,490); 0 unclassified, 0 stale; run
verifier GREEN. Expected values come only from the independent reference calculators.

| Match | Sport | Engine checks | Browser UI / PDF comparison rows | Browser results |
|---|---|---|---|---|
| A | Gaelic Football | 646 | 617 pass · 22 unverified · 3 limitation | 20 / 20 |
| B | Football stress & recovery | 1,373 | 1,042 pass · 44 unverified · 8 limitation | 56 / 56 |
| C | Hurling | 671 | 626 pass · 22 unverified · 4 limitation | 20 / 20 |
| D | Hurling edge cases | 1,200 | 980 pass · 5 BL-L1 · 38 unverified · 4 limitation | 15 / 25 (10 = BL-L1) |
| E | Ladies Football | 1,311 | 1,017 pass · 38 unverified | 60 / 60 |
| F | Camogie | 1,287 | 1,068 pass · 44 unverified | 74 / 74 |
| A offline | Gaelic Football | — | 617 pass · 22 unverified · 3 limitation | 32 / 32 |

The engine total includes 2 match-independent checks.

**Engine checks by statistic, all matches:**

| Statistic | Checks |
|---|---|
| Players | 2,938 |
| Restarts | 864 |
| Possession origins | 720 |
| Scores / shooting | 700 |
| Frees / placed balls | 480 |
| Discipline | 320 |
| Turnovers | 260 |
| Capture / wording | 60 |
| Momentum (scoring runs) | 60 |
| Chains / intelligence | 37 |
| Other | 49 |

They span FULL, H1 and H2 scopes for both teams.

The browser laboratory also checks, against the same ledgers:
- Game Segments (Full Review p6, Quick Review p3);
- Chain Intelligence;
- scoring runs and HT / FT totals, on every PDF and Quick Review page.

**By sport:**

| Sport | Matches | Engine | Browser |
|---|---|---|---|
| Football | A, B | 2,019 / 2,019 | 76 / 76 |
| Hurling | C, D | 1,871 / 1,871 | 35 / 45; the 10 are BL-L1 |
| Ladies Football | E | 1,311 / 1,311 | 60 / 60, plus the 54-check sin-bin timing probe |
| Camogie | F | 1,287 / 1,287 | 74 / 74, plus 18 sideline-scoring checks |

**Browser laboratory: PASS — 637 results**, 0 blocking, 0 unclassified, 0 stale:
- Golden Matches 245/255;
- offline 32/32;
- persistence 19/19;
- constructed 76/76;
- cross-sport switching 203/203;
- PDF files 52/52.

Local run 14 min; CI run 46396496761.

**Rows the comparator cannot judge** (listed every run, never counted as passes):
- UNVERIFIED — the per-player "NET BALL" column, whose formula is not documented on the page
  (198 rows).
- UNVERIFIED — "team comparison — chain rule matches" (10 rows).
- LIMITATION — the player pages show only the top 12 players per team with no "+N more" (19 rows).

## Export verification

**Export Consistency Audit: GREEN — 1,434 / 1,434** (96 PNGs; 0 unclassified, 0 stale), and the
result verification passed. Local run 4 min 14 s; CI 7 min 49 s.

| Export | Verified against the independent ledgers by |
|---|---|
| HT Snapshot PDF, FT Snapshot PDF (live, reopened, reopened twice) | Browser laboratory (page text) |
| Full Review PDF (live, reopened after Review edits), incl. Player Breakdown / Contributions | Browser laboratory |
| Quick Review (on screen; HT, FT). Event Stats has no Quick Review PDF. | Browser laboratory |
| Match Analysis Dashboard, Scoring Map and Turnover Map PNGs × HT / FT × team (saved and reopened; live at HT) | Export Consistency Audit |
| Live Share Summary PNG (HT; required in the inventory) | Export Consistency Audit |
| Match JSON export / import, backup and restore | Browser laboratory (round trip; events identical) |
| **Intelligence Pack** (3 PNG cards) | **This audit, ad hoc**: figures vs ledgers, no stale content; **wording found IP-1** |
| Review pitch board image (WebGL) | Not independently verifiable (see limitations) |

**The ten required properties:**

| # | Property | Result |
|---|---|---|
| 1 | Figures vs Golden expectations | Yes, all covered exports |
| 2 | Agreement across surfaces | Yes. Each surface is compared with the **independent ledger**, never only with another surface. |
| 3 | HT exports contain only first-half events | Yes (H1 ledgers) |
| 4 | FT exports contain all events | Yes (FULL ledgers) |
| 5 | Both teams represented | Yes |
| 6 | Pitch markers: team, half, outcome | Yes (count, colour and shape per category, per team and half). **Exact coordinates and attacking direction are not independently verified** (unit-tested in the app). |
| 7 | Sport terminology and scoring rules | Yes in all covered exports. **IP-1** in the Intelligence Pack. |
| 8 | Statistically identical after save, close and reopen | Yes (live vs reopened PDFs; live HT vs saved PNGs) |
| 9 | Edits, undo and deletion reflected | Yes. B, E and F include undo and Review edits / deletes; D an edit. |
| 10 | No stale figures from a previous match or sport | Yes: 24 / 24 images across six matches in one profile; cross-sport live-screen test 203 / 203 |

## Persistence, recovery and offline

All existing Guardian tests passed:
- **Persistence and storage, 19/19:**
  - kill after an event; five rapid events; kill after undo; kill at HT / FT;
  - backgrounded while running or paused; stale clock;
  - storage failure; reload and resume; the 21st match;
  - unreadable stores; a malformed record survives;
  - storage full (four scenarios); save-and-finish when the archive copy fails.
- **Offline (match A entirely offline), 32/32:** capture, close / reopen and reload offline, and HT
  / FT / Full Review PDFs offline. The negative control fails as it must.
- **Historical JSON:** legacy-format import 30/30. Stored events are byte-identical, and only
  `updatedAt` is stamped.
- **Backup / restore:** camogie export / import round trip.
- **Sport and match switching:** 203/203.

There is no data migration. The two new stored fields, `firstHalfEndSeconds` and
`disciplineModel`, are optional and additive. Older records still open, with documented fallbacks.

## Guardian effectiveness: planted defects

All plants ran in disposable clones. Every one was restored, and none can reach the release branch.

**The 30-plant suite (P1–P12, R1–R14, X1–X4): 30 / 30 detected, each in its own sport only (85 min 24 s, disposable clone, restored to 0 differences afterwards)**

| Category | Plants |
|---|---|
| Scoring values | P5 |
| Player attribution | P12 |
| Restart outcomes | P4, P8 |
| Turnovers | P9, X2 |
| PDF accuracy | P9, P10, P11 |
| PNG accuracy | X1–X4 |
| Camogie sideline | R6–R9 |
| Ladies discipline and sin-bin timing | R10–R14 |
| Terminology / cross-sport contamination | P3, P6, R1 |

**Registers cannot hide unrelated defects.**
- P12 plants into the Player Breakdown rows that BL-L1 already explains. It is still reported as
  UNCLASSIFIED.
- P10 does the same with rows an earlier finding explained.
- Every plant must be detected **only** in its own sport, so a defect cannot hide behind another
  sport's results.

**Added in this audit (browser laboratory on match B):**
- **PA — persistence: an undo that is never saved.** 5 blocking, unclassified: four lifecycle
  checks ("the undone event is not stored": 22 stored, 21 expected) and the `t4_killAfterUndo`
  persistence probe.
- **PE — historical editing: Review delete never applied.** 42 blocking, unclassified: the stored
  events (331 / 329), and the reopened FT Snapshot (away 1-23 (26) instead of 1-22 (25); margin 10
  instead of 11; shooting 21/42 instead of 20/41).

**Earlier hardening demonstrations** (`docs/GUARDIAN-PROTECTION.md`):
- missing Share Summary capture;
- incomplete comparison hidden by extra checks;
- audit step removed;
- `continue-on-error`;
- a weakened test-integrity guard.

All were detected.

## Engineering and production safety

| Check | Result |
|---|---|
| Application unit tests | 3,929 / 3,929, 0 skipped |
| Test-integrity guard | 0 failures, 0 review required; guard and integrity self-tests 18 / 18 |
| TypeScript known-errors baseline | 0 new errors |
| Production build | passes. **Byte-identical** to the C4R candidate (53 files). Against `main`: only the main application chunk changes (+7,576 bytes, the approved repairs); no file added or removed. |
| Engine / browser laboratories, export audit | GREEN / PASS / GREEN (above) |
| Reproducibility · reference pins · lab types | 65 / 65 · 6 / 6 · clean |
| Protected expectations | Golden fixtures, independent ledgers, rules table and reference script **unchanged since C0 (`81e6dd6`)**. All protected-file changes are listed in `C4-` and `C4R-protected-test-diffs.patch` and the hardening commit. No test weakened, skipped or removed. |
| Bundle isolation | 0 laboratory strings in `dist/`. Service-worker precache: 30 entries, all app files. `recorder-test.html` is a pre-existing `public/` file (OBS-6). |
| Runtime overhead for users | None: no laboratory code ships |
| Automatic repair / merge / deploy | None: all workflows `contents: read`, no secrets, no write steps |
| `main` protection | Ruleset `protect-main` active and unchanged. No deletion, no force-push, pull request required. Required: Unit tests, Production build, TypeScript (known-errors baseline), Event Stats laboratory (engine); up-to-date branch required; no bypass actors. |

**CI on `f71cbde`:** all six checks green.

| Workflow | Duration |
|---|---|
| CI | 1 min 25 s |
| Event Stats browser lab | 22 min 20 s: laboratory 13 min 37 s, audit 7 min 49 s, verification < 1 s |

- **Artifact:** 125 MB per browser-lab run, kept 14 days.
- **Ongoing cost:**
  - about 24 runner-minutes per pull-request push;
  - about 22 min weekly (Monday schedule) and per push to `main`;
  - the integrity check about 15 s per pull request once active;
  - the planted-defect run is manual, about 90 min.
- **Maintenance:** raise coverage minimums when checks are added, and review the register on
  each repair.

## Known exceptions and limitations

- **BL-L1:** match D's two lost-restart players cannot be entered live. Registered at exact rows
  (10), non-blocking.
- **IP-1:** open, reported (above).
- **OBS-1 to OBS-9:** open, documented in `docs/OBSERVATIONS.md`. **OBS-3, men's football sin-bin
  half-time timing, is the priority post-Guardian repair.** OBS-9 covers wider-font layouts;
  OBS-7 the Share Summary label.
- **DEF-A** (FT Snapshot shot maps by half) and **DEF-B** (Event Voice Notes sheet) are deferred to
  separate post-Guardian PRs, as instructed.
- **Not independently verified:**
  - exact marker coordinates and attacking direction;
  - the WebGL pitch-board image;
  - visual quality (legibility, crests, balance — a human review);
  - live full-time PNGs (a finished match cannot be resumed; saved FT PNGs are verified);
  - the Intelligence Pack in the permanent laboratory (ad hoc only).
- Guardian runs headless Chromium on a phone-sized viewport. Physical-device behaviour rests on the
  owner's Samsung testing.
- An authorised administrator can still deliberately change the protection system. With no bypass
  actors on `protect-main`, that means editing the ruleset itself.

## Remaining release blockers

1. **IP-1**, by owner decision. Recommended: a small, scoped repair checkpoint. Pass the match's
   sport to the Intelligence Pack and use the restart term. Add the pack to the Export Consistency
   Audit (wording and figures vs ledgers, coverage minimums). Use separate commits and a planted
   re-introduction. If the owner accepts IP-1 for V1 instead, it becomes a documented exception and
   the verdict can be GREEN.

Nothing else blocks.

## Branch protection: recommendation (owner action, after merge)

Add to `protect-main`'s required status checks:
- **`Event Stats laboratory (browser)`** — ready. It has been green on every candidate run, is
  deterministic (pinned font, fresh profiles, no retries) and takes about 22 min.
- **`Guardian protection integrity`** — once the workflow is on `main` and has run on one pull
  request.

Keep the four existing checks, "up to date", and no bypass actors. Optionally add `CODEOWNERS` for
`.github/` and `lab/` with code-owner review. Note that with "up to date" required, a browser-lab
run follows every update of `main`.

## Proposed merge and post-merge sequence

1. Owner decision on IP-1. If repaired: a scoped checkpoint, then repeat this audit's checks on the
   new head.
2. Confirm all CI is green on the final PR #411 head. The owner marks PR #411 ready for review.
3. Owner merges PR #411 with a **merge commit**, so each approved repair stays a separate commit.
4. On `main`, confirm:
   - CI and Event Stats browser lab (push run) green, export audit GREEN 1,434 / 1,434;
   - the Vercel production deployment, by the owner's normal process;
   - a quick device smoke test (one live match, HT / FT PDFs, Match Analysis).
5. Owner updates `protect-main` to require `Event Stats laboratory (browser)`. After a throwaway
   pull request shows `Guardian protection integrity` running, require it too.
6. Close PR #409 as superseded (its commits are in #411).
7. Post-Guardian pull requests, each separately approved: OBS-3, DEF-A, DEF-B, and IP-1 if
   deferred.

Nothing has been merged, deployed or changed in branch protection. PR #411 stays a draft; PR #409
is untouched.
