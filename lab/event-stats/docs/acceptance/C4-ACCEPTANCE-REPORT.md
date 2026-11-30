# Guardian V1 — C4 Final Acceptance Report

**Verdict: AMBER.** Guardian and Event Stats statistics are verified GREEN across all four sports
and every scenario. Two new **export** findings (EX-1, EX-2) were found by the Export Consistency
Audit and documented, not repaired. They need an owner decision.

- **Branch** `claude/event-stats-presentation-repairs`, PR #411 (draft).
- **Application candidate** `1bd47f6` (application source unchanged since `b5501b2`).
- **Laboratory head** `6efbbf6`, plus this report.
- No merge, deployment or branch-protection change. PR #409 is untouched.

## Results on the final candidate

| Check | Result |
|---|---|
| App unit tests | 3,914 / 3,914 passed, 0 skipped |
| TypeScript | 0 new errors (baseline unchanged) |
| Production build | passes |
| Test-integrity guard | passes (manifest regenerated, protected changes listed below) |
| Engine laboratory | GREEN — 6,490 / 6,490 (minimum 6,490); 0 unclassified, 0 stale |
| Browser laboratory | PASS — 637 results, 0 blocking, 0 unclassified, 0 stale; only BL-L1 (10 rows, exact, non-blocking) |
| Export Consistency Audit | AMBER — 1,358 / 1,392; 34 failures, all registered (EX-1: 3, EX-2: 31); 0 unclassified, 0 stale |
| Planted defects | 26 / 26 detected in their own sport only (P1–P12, R1–R14) |
| Reproducibility / reference pins | 65 / 65 · 6 / 6 |
| CI (`ci.yml`, `browser-lab.yml`) on `6efbbf6` | both green |

### Browser laboratory by area

| Area | Results |
|---|---|
| Golden Matches A–F | A 20/20, B 56/56, C 20/20, D 15/25 (the 10 are BL-L1), E 60/60, F 74/74 |
| UI / PDF comparisons | 5,350 rows passed across matches A–F; the only failures are BL-L1's exact rows |
| Match A fully offline | 32/32 |
| Persistence and storage-failure scenarios | 19/19 |
| Constructed probes | 76/76: legacy import, hurling Review Edit, camogie sideline, Ladies sin-bin timing 54 checks |
| Four-sport switching | 203/203 |
| PDF files produced | 52/52 |

## Sport verdicts

| Sport | Statistics (engine + browser) | Exports | Verdict |
|---|---|---|---|
| Gaelic Football (A, B) | GREEN | Match Analysis PNGs correct; B's Scoring Map hits EX-1 (one unattributed score); Share Summary hits EX-2 | AMBER (exports) |
| Hurling (C, D) | GREEN (BL-L1 within its boundary) | Match Analysis PNGs correct except D's EX-1 row; Share Summary hits EX-2, including football wording | AMBER (exports) |
| Ladies Football (E) | GREEN, with LF-1, LF-2 and LF-2T repaired | Match Analysis PNGs fully correct; Share Summary hits EX-2 | AMBER (exports) |
| Camogie (F) | GREEN, with CF-1, CF-2 and XS-1 repaired | Match Analysis PNGs fully correct; Share Summary hits EX-2, including kickout wording | AMBER (exports) |

## Export verification

What was audited, what it covers, and what it found:
- **Automated, Full Review PDF, HT/FT snapshot PDFs and Quick Review** (browser lab, in CI): live,
  reopened and after Review edits, all compared with the independent ledgers. All agree.
- **Automated, Match Analysis PNGs** (new audit): 60 PNGs from the saved match and 30 from the live
  screen at HT, across six matches, with 232 checks per match. Covered: team names, scores, margin,
  every figure, halves, legend, marker counts per locked category, sport wording, clipping, overlap
  and no write on view. Everything agrees except EX-1.
- **Automated, Share Summary PNG** (live, HT): EX-2.
- **Automated, historical JSON**: a legacy import keeps all 134 events byte-identical through
  review and three PDF exports (now a permanent check).
- **Human approval required:** visual quality of the PNGs and PDFs. Contact sheets are in
  `docs/acceptance/visual/png-sheet-{A..F}.jpg`; the full PNGs and PDFs are workflow artifacts.

### Findings, not repaired

1. **EX-1: Scoring Map "scores by source" counts a score with no recorded source as "From play".**
   The Full Review PDF shows that score as Unattributed. Example: Golden Match B, away team at FT,
   shows "15 scores · 1-16 (19)"; the expected figure is 14 scores from play plus 1 unattributed.
2. **EX-2: the Share Summary PNG.**
   - The away team's method rows always read 0.
   - The method rows read tags that capture no longer writes.
   - There is no discipline row.
   - It uses football wording in every sport.
   - The "Clean / Break" row has no definition.

## Protected-file changes (C1–C4)

Exact diffs are in `docs/acceptance/C4-protected-test-diffs.patch`.

- **Pre-existing protected tests changed:** `pro-tagger-families.test.ts`,
  `r1StatisticalAccuracy.test.ts`, `pro-tagger-discipline.test.ts` and
  `sportPresentationRepairs.test.ts`.
  - Each change corrects a rule expectation (CF-1 "45", CF-2 sideline rows, LF-2 Yellow/Red).
  - Each keeps every other sport's assertion and adds assertions.
  - Seven test names changed; each has a renamed counterpart that runs. No test was removed.
- **Golden Match fixtures, independent ledgers, rules table, reference scripts:** unchanged since
  C0.
- **Registers:** LF-1, LF-2, CF-1, CF-2, XS-1 and LF-2T entries were removed only after each was
  shown stale. BL-L1 was narrowed to exact rows (C1). EX-1 and EX-2 were added (C4).
- **Coverage minimums:** only raised (engine 6,478 → 6,490; Ladies timing 54; camogie 18).

## Remaining limitations and observations

See `docs/OBSERVATIONS.md`.
- OBS-1 to OBS-6, with **OBS-3, men's football sin-bin timing, the priority follow-up**.
- The accepted V1 RED-label behaviour.
- **Coverage gaps:**
  - 15-minute halves;
  - older cached app versions;
  - the picker in the engine lab;
  - Review Edit of discipline in the live UI;
  - visual quality;
  - live FT Match Analysis and the Share Summary at FT;
  - physical devices.

## Recommended Samsung device acceptance tests

Run on a Samsung phone with Chrome, installed as a PWA:
1. A full live match, with the screen locking, app switching and a phone call mid-half. Check the
   clock and events survive.
2. Airplane mode for a whole half, then reopen. Check every event, and that the HT PDF opens.
3. Ladies Football:
   - a Yellow at 27:00 shows SIN BIN at 2H 06:59 and clears at 07:00;
   - a second Yellow then its Red;
   - Cancel on the Red tap.
4. Share Image / Save Image / Copy for each Match Analysis page. Open the saved PNG in Gallery and
   check it is legible outdoors at arm's length.
5. Full Review PDF download and open in Samsung's viewer and Google Drive. Check the page count
   and that text is readable.
6. Storage pressure (a nearly full device): the save warning appears and no event is lost.
7. Import an older JSON match from Downloads, review it and export it.
8. Camogie sideline two-pointer and hurling 65 entry on a small-screen device (tap targets).

## Branch protection recommendation

Make **Event Stats browser lab** a required status check on `main`, alongside **CI**. No intermittent
failure was seen in the C3–C4 runs (every failure traced to a real defect or a lab bug), takes about 13 minutes, needs no secrets,
and caught the defects the engine laboratory cannot see (the second-Yellow Red gap). Add the Export
Consistency Audit to it only after EX-1 and EX-2 are decided, so it does not block every pull
request on findings already known. This is a recommendation only; branch protection has not been
changed.
