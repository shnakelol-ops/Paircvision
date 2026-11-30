# Observations, open findings and coverage limitations

The register of everything Guardian V1 has seen but not repaired. Nothing here is silently closed:
an entry leaves this file only with an owner decision recorded against it. None affects the Golden
Match expectations.

## Observations outside the approved repairs

| Id | Sport(s) | Observation | Where | Status |
|---|---|---|---|---|
| OBS-1 | Hurling | Hurling Goal, Point and Wide offer a **Mark** scoring source. The camogie Mark option was removed in C1 (XS-1); hurling's was left unchanged, as instructed ("Hurling must remain unaffected"). Whether hurling's rules provide a mark scoring source needs a rules decision. | `src/pro-tagger/pro-tagger-families.ts` (Mark tile, `hideForSports: ["camogie"]`) | Open — owner decision |
| OBS-2 | All | The Review screen labels the end-line-free award **"45/65 WON" / "45/65 LOST"** for every sport, instead of the sport's own term ("45" for football and camogie, "65" for hurling). Shared label; not sport-specific wording. | `src/pro-tagger/ProTaggerReviewScreen.tsx` (kind labels), `src/pro-tagger/pro-tagger-review-edit.ts` (`KIND_NAME`) | Open — owner decision |
| OBS-3 | Gaelic Football (men's) | **PRIORITY FOLLOW-UP.** The sin-bin **half-time timing** defect repaired for Ladies Football in C3 (LF-2T: a sin bin given late in the first half stays active for the whole second half) remains in men's football, which still uses the original `buildDisciplineStatusMap` path. A men's-football player sin-binned at 27:00 of a 30-minute half shows SIN BIN for the whole second half. Recommended next repair: give men's football the same playing-time carry-over (recorded first-half end, estimate fallback), with its own unit tests, engine probes and a browser timing probe, under a separate approval. | `src/pro-tagger/pro-tagger-discipline.ts` (`buildDisciplineStatusMap` without a Ladies context) | Open — priority follow-up, not repaired |
| OBS-4 | Camogie | Rapid Capture Lite (a separate capture feature, not Event Stats) labels the end-line-free source **"65"** for puck-out sports, camogie included. CF-1 changed Event Stats only. | `src/rapid-capture/RapidCaptureLitePage.tsx` | Open — outside Event Stats |
| OBS-5 | Camogie | The Event Stats **Scoring Map** (approved marker design, CLAUDE.md) shows a "Two-point scores" row and a "Two-pointer" legend entry for camogie only when a sideline two-pointer was scored; football shows the row at zero too. The map says "Two-point scores" / "Two-pointer", not the camogie report wording "Sideline 2-pointer" (C2 decision covered intelligence and reports, not the locked map design). C2 kept the map unchanged. | `src/pro-tagger/dashboard/scoringMapView.ts`, `matchMapRenderer.ts` | Open — design question, owner decision |
| OBS-6 | — | The production build ships two unrelated files from `public/` that pre-date Guardian (`Screenshot_20260510_195230_ChatGPT.jpg`, `recorder-test.html`, from PR #347 on `main`). Not laboratory content and not in the service-worker precache; noted only because the C4 isolation audit listed `dist/`. | `public/` | Open — outside Guardian scope |

## Export findings (C4 Export Consistency Audit) — documented, not repaired

Registered at exact rows in `browser/export-findings.json`; checked by `tools/run-export-audit.mjs`.

| Id | Export | Finding | Status |
|---|---|---|---|
| EX-1 | Match Analysis → Scoring Map | **Scores by source** counts a score with no recorded source (e.g. a shot changed to a score in Review Edit) as "From play". The Full Review PDF and the independent reference keep it as Unattributed, so the two exports disagree (Golden Match B away HT/FT, D home FT). | Open — owner decision before any repair |
| EX-2 | Live screen → Share Summary PNG | Built from an older tag vocabulary: the away team's turnover-method and restart-foul rows always read 0; turnover-method rows read tags current capture no longer writes; the Discipline row is never drawn though cards were given; hurling and camogie show "Kickouts" / "Kicked Dead" (hurling also "2PT" and "45"). "Clean / Break" has no documented definition and does not match restarts won clean / from a break. Shots, scores, goals, points, wides, conversion, misses, restarts won / lost / share, turnovers won / lost, frees and placed balls are correct. | Open — owner decision before any repair |

## Accepted behaviour (V1)

| Item | Decision |
|---|---|
| Ladies Football RED label hidden on the Discipline → Red tap | Accepted for V1 (C4 instruction). Only for a player dismissed by a second Yellow whose Red has not been recorded, only on that one tap, so the Red the referee shows can be recorded once. Status, counts, normal actions, duplicate Reds and cancel behaviour verified (C3 probe, scenario F). Keeping the label visible would need a small picker change and four pinned picker tests — a possible later polish. |

## Coverage limitations (what Guardian V1 does not verify automatically)

| Area | Limitation | Covered instead by |
|---|---|---|
| 15-minute halves | The live setup offers 25 / 30 / 35 / 40-minute halves; the 3-minute sin bin cannot be reached through the UI. | Engine probes and unit tests |
| Older cached app versions | An older app version that re-saves a match drops `disciplineModel` and `firstHalfEndSeconds`; the reading is then derived and the half end estimated. | Unit tests (fallbacks), browser probe scenario D |
| Picker-level capture rules | The engine laboratory enters events without the live picker (it found nothing for the second-Yellow Red gap; the browser laboratory did). | Browser laboratory and constructed probes |
| Review Edit of discipline | Covered by unit tests and Golden Match E's Review operations, not a separate live-UI discipline edit probe. | Unit tests, Golden Match E |
| Visual quality | Legibility, colour, crest rendering, balance of layout: automated checks cover clipping (text inside the image), overlapping text, empty text and exact content only. | Human review of the saved PNGs / PDFs (`docs/acceptance/visual/`) |
| Live FT Match Analysis | Live Match Analysis is captured at half-time (a resumed in-progress match); at full time the match is no longer resumable, so FT PNGs are verified from the saved match (same view builder, unit-tested for live/saved equivalence). | Saved-match FT capture, unit tests |
| Share Summary PNG at FT | Captured at half-time only (live screen), for the same reason. | — |
| Physical devices | All runs are headless Chromium (phone viewport). Samsung / Android Chrome specifics (share sheet, downloads, storage pressure, PWA install) are not exercised. | Recommended device tests (C4 report) |
| BL-L1 | Match D's two lost-restart players (D-005, D-029) cannot be entered live; registered at exact rows, non-blocking. | Engine laboratory |
