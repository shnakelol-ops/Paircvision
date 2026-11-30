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
| OBS-7 | All | Live **Share Summary PNG**: the "Restart Share Conceded" label runs into the home value column (the label is wider than the fixed 360 px value column). Present before and after C4R (unchanged layout); values are correct and readable. | `src/stats/statsShareCard.ts` (`row`, value x = 360) | Open — owner decision (visual) |
| OBS-9 | All (seen in hurling) | **Exports with fonts wider than Roboto.** These are pre-existing fixed layouts with no room to spare. With a wide fallback font (DejaVu Sans on the GitHub runner):<br>• The Share Summary labels "Restart Share Conceded" and "Overcarried / Stripped" overlap the home value column. They need 328 / 302 px; 288 px is available.<br>• The hurling Scoring Map legend ellipsizes "Dropped short" and "Blocked / saved". Its portrait pitch leaves ~125 px per legend label, and the label is shrunk to 16px before truncating.<br>With Roboto (Android) everything fits. The tightest margin is "Restart Share Conceded", at 268 / 288 px. A phone with a wider user-chosen system font, or very large font scaling, could show it. The audit pins Roboto (docs/EXPORT-AUDIT.md "Font environment"), so this is recorded here rather than tested. | `src/stats/statsShareCard.ts` (`row`, value x = 360); `src/pro-tagger/dashboard/matchMapRenderer.ts` (`drawLegend`, locked Scoring Map design) | Open — owner decision (visual; Scoring Map design locked) |
| OBS-8 | Match Stats (not Event Stats) | The same Share Summary card drawn by **Match Stats** (`StatsModeSurface`, no sport passed) keeps its original rows: per-team method counts by each event's own side, football wording, and no Discipline row (its counts are never filled). C4R changed only the Event Stats path, as scoped. | `src/stats/statsShareCard.ts` (no-sport path), `src/StatsModeSurface.tsx` | Open — outside Event Stats |
| OBS-6 | — | The production build ships two unrelated files from `public/` that pre-date Guardian (`Screenshot_20260510_195230_ChatGPT.jpg`, `recorder-test.html`, from PR #347 on `main`). Not laboratory content and not in the service-worker precache; noted only because the C4 isolation audit listed `dist/`. | `public/` | Open — outside Guardian scope |

## Final release acceptance audit — findings and deferred work

| Id | Sport(s) | Finding | Evidence | Status |
|---|---|---|---|---|
| **IP-1** | Hurling, Camogie | **Intelligence Pack (Review → Generate) uses football restart wording in every sport.** The cards draw "&lt;TEAM&gt; KICKOUTS", "KICKOUTS" and "Kickout wins" (6 texts per pack) in hurling and camogie, where the locked term is Puckouts (CLAUDE.md Terminology). `ProTaggerReviewScreen.handleGeneratePack` passes no sport to `buildIntelligencePack`, and the three card renderers hard-code the word. The figures are correct: 67 of 72 compared figures equal the independent ledgers exactly, and the other 5 differ only because the cards show a goals-points value (a two-pointer adds 2) while the ledger counts point scores. Recomputed by value, all agree (A, C, D, E, F with the reference rule; B with the authoritative count plus its three two-pointers). The export was outside Guardian's coverage until this audit. | Real-UI capture of all six Golden Matches (candidate `f71cbde`); `docs/acceptance/visual/IP1-intelligence-pack-hurling-camogie.jpg` | **Repaired (final release, owner-approved)**: the pack takes the match sport (Review screen; Match Stats passes its mode) and the two cards draw Kickouts / Puckouts. Terminology only: all 18 cards of the six Golden Matches are text-identical to before apart from the restart word. Permanent coverage: `src/stats/ip1IntelligencePackTerminology.test.ts` and the Export Consistency Audit (Intelligence Pack, 32 checks per saved match). |
| DEF-A | All (esp. Hurling) | FT Snapshot shot maps: distinguish first-half and second-half shots, keeping outcome colours, symbols and recorded locations (hurling shots can come from a team's own half). | Owner Samsung testing | Deferred — separate post-Guardian PR |
| DEF-B | All | Event Voice Notes bottom sheet: bring it to the PáircVision design system (no default browser buttons, no duplicate headings, spacing, a clear recording state, match timestamp, existing playback controls). | Owner Samsung testing | Deferred — separate post-Guardian PR |

## Export coverage notes (final audit)

| Export | Independent verification |
|---|---|
| Intelligence Pack (3 PNG cards) | In the Export Consistency Audit since the final release (restart term, counts, scoreline, layout). The "produced" G-PP lines are not compared automatically: they show a points value (a two-pointer adds 2) and the ledgers count point scores; checked by value ad hoc in the final audit (all agree). |
| Review pitch board "Share pitch map image" (Pixi / WebGL) | Not independently verified: canvas text / path capture cannot read WebGL. Category labels use the sport's restart term. |
| Marker positions on Match Analysis maps and the Snapshot PDF shot maps | Count, colour, shape, team and half are verified against the ledgers; **exact coordinates and attacking direction are not** (unit-tested in the app, not independently in the exported image). |
| Several matches exported one after another in one profile (stale content) | Ad-hoc check in the final audit: 24 / 24 images (dashboard + three pack cards × six matches, four sports, one profile) showed only the match just opened. |

## Export findings (C4 Export Consistency Audit) — repaired in C4R

| Id | Export | Finding | Repair |
|---|---|---|---|
| EX-1 | Match Analysis → Scoring Map | Scores with no recorded source were counted as "From play" (the Full Review shows them as Unattributed). | `7c535ce`: the Scoring Map uses the Full Review classifier (`classifyDirectScoreSource`); an "Unattributed" column appears in SCORES BY SOURCE when a team has such scores. Markers, legend, totals unchanged. |
| EX-2 | Live screen → Share Summary PNG | Away-team method rows 0; obsolete method tags; no discipline row; football wording in every sport; "Clean / Break" undefined. | `88f6532`: method and restart rows from `buildTeamSummaryBlock` (the verified Full Review figures, both teams mirrored); discipline from `summariseDiscipline` (C3); sport wording (Puckouts / Puckout Dead / 65; no 2PT in hurling; Sideline 2PT in camogie); "Clean / Break" → "Clean / Break Won" (restarts won clean / from a break — the Full Review "Clean Won" / "Break Won" definitions). |

Both registers (`browser/export-findings.json`) are empty; any future export difference fails CI.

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
