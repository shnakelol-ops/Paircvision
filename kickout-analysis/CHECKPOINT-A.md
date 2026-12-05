# Kickout Analysis Graphics V1 — Checkpoint A (read-only audit and plan)

Baseline: `main` = `9e8b88c`. Nothing was built or changed; this file is the only addition.
Status: **awaiting owner approval (Checkpoint B). No implementation has started.**

---

## 1. What exists today

| Item | Where |
|---|---|
| Match Analysis screen (tabs Dashboard / Scoring / Turnovers, HT/FT toggle, Home/Away team toggle showing the real club names, 1080×1350 PNG preview, ShareSheet) | `src/pro-tagger/dashboard/MatchAnalysisPreview.tsx` |
| Scoring Map and Turnover Map renderers, shared header/banner/legend/tile/footer helpers, PNG export | `src/pro-tagger/dashboard/matchMapRenderer.ts` (1,003 lines) |
| Pure view builders (the precedent for a kickout view) | `scoringMapView.ts`, `turnoverMapView.ts` |
| Team frame, HT/FT scoping, coordinate plotting, unplotted-event summary | `matchMapPerspective.ts` (`buildScopedMapReport`, `plotEvent`, `summariseLocations`, `mapOrientation`) |
| HT/FT snapshot source (live and saved match) | `htFtDashboardView.ts` (`dashboardAvailability`, source adapters) |
| Canonical restart metrics | `src/stats/restarts/restartMetrics.ts` (`computeRestartMetrics`: own retention and "Won on Their Kickout", with h1/h2 splits) and `src/stats/reporting/restartTeamMetrics.ts` (own taken/retained/lost, `unknownOwnerRestarts`) |
| Kickout dataset (one outcome per kickout event) | `chain-engine.ts` `buildKickoutDataset`; definition in `lab/event-stats/docs/KICKOUT-ORIGIN-DEFINITION.md` |
| Guardian references | `lab/event-stats/scripts/reference.mjs`, `reference-kickout-phase.mjs`, ledgers `ownRestarts` / `oppRestarts` for FULL / H1 / H2, `compare-exports.mjs` (Dashboard, Scoring, Turnovers pages only) |

The Scoring Map is **not touched** by anything proposed here. The Turnover Map is the architectural twin: a team-relative portrait map, per-half split at FT only, an unplotted-event note, and counts that come from the report.

## 2. Event schema for a kickout

Stored as `KICKOUT_WON` or `KICKOUT_CONCEDED` with:
- `restartOwner`: `FOR` or `OPP`. This is who took the kickout. It is always recorded for Event Stats V1.2 and later.
- `teamSide`: with `kind`, it determines the winner (`restartWinningSide`). `KICKOUT_WON` means `teamSide` won. `KICKOUT_CONCEDED` means `teamSide` lost.
- `tags`: Clean / Break / Foul (how the winner won it).
- `nx`, `ny` (and `x`, `y`): the tapped pitch spot, 0–1. `nx` runs along the pitch length, `ny` across it.
- `period` `"1H"` or `"2H"`, `matchClockSeconds`, and optionally the winning player.

Capture is unchanged by this work. The owner toggle resets to OUR K/O after every capture. That behaviour is protected by `ProTaggerLiveScreen.restartOwnerReset.test.tsx`, and nothing here touches it.

## 3. What the data supports

| Requirement | Verdict | Basis |
|---|---|---|
| Kickout location | **Captured** | `nx`/`ny` from the mandatory pitch tap. Events with no valid value (older Match Stats / Rapid Capture, imports) are treated as missing, never clamped. |
| Taking team | **Captured** (V1.2+) | `restartOwner`. Older Event Stats matches get `UNKNOWN` from `toEventStatsReportEvents`, and the existing dashboard already excludes them with a note. |
| Retained / lost | **Safely derived** | `winningSide` from the chain engine. Own kickouts: retained when winner = taker. |
| First / second half | **Captured** | `period`. HT = first-half events only (existing `buildScopedMapReport`). |
| Team-relative orientation | **Safely derived** | `plotEvent` with the existing `REPORT` / `OPP` perspective, then portrait projection. This is the same method that already puts the Turnover Map in the selected team's frame. |
| Left / centre / right | **Derivable** | Existing nine-grid zones (`ZONE_MAP_V1_NINE_GRID`). Caveat: matches recorded before the touchline-mirror fix have `ny` flipped (see `pro-tagger-coordinate-repair.ts`), which swaps left and right but not depth. |
| Short / medium / long | **Unavailable** | There is no kickout origin and no distance. Any metre threshold would be arbitrary, which the brief forbids. |
| Kickout → score chains | **Captured / derivable**, out of V1 scope | Existing `nextScore` logic. Not used in V1. |

### The one thing the schema does not tell us
Nothing in the schema or the UI says whether the tap marks where the kickout **landed**, where it was **first contested** or where **possession was won**. The prompt is just "Tap the pitch to place the event". The map therefore will not call the marker "landing", "first contact" or "trajectory". Proposed caption: **"Where each kickout was recorded"**. I will not draw a path from the goal.

## 4. Proposed statistical definitions (for Checkpoint B)

All figures come from the existing `computeRestartMetrics` and `computeRestartTeamMetrics`; no new engine.

Our graphic (Home = "us", the same as the capture screen's OUR K/O):
- Total = `ownRestartsTaken`. Retained = `ownRestartsRetained`. Lost = `ownRestartsLost`. Total = Retained + Lost by construction.
- Headline = retained ÷ total, `Math.round`, per the existing `fraction()`. Halves come from `ownKickoutRetention.h1` / `.h2`.

Opposition graphic (Away team's kickouts, from our point of view):
- Total = Away `ownRestartsTaken`. Won by us = `oppKickoutWinRate.full.num`. Retained by opposition = total − won by us.
- Headline = won by us ÷ total.

Rules:
- **Zero:** when the denominator is 0, show "No kickouts recorded" and "—", never "0%". The existing `fraction()` returns `pct: 0` for `den 0`, so the view must apply its own guard rather than trust that value.
- **HT:** first-half block only; no second-half line at all. The Turnover Map already sets `halves: null` at HT.
- **FT:** both halves, shown as "8/10" and "6/10". If any kickout lacks a recorded half, hide the split rather than print halves that do not sum to the total (the Turnover Map's rule).
- **Unknown taker:** events whose taker is not recorded are excluded from both graphics' totals and markers (the same rule as the dashboard), with the dashboard's note "N kickouts with no recorded taker — not included". They are never guessed.
- **Missing coordinates:** counted in every statistic and shown as "N of M not shown on the map — location not recorded" (existing `summariseLocations` wording).
- **Rounding:** `Math.round` half-up on retained ÷ total, which is what `fraction()` does. Known note, D-3 of the earlier audit: the Dashboard restart-share split uses largest-remainder rounding, so an exact .5 can differ by 1 point between those pages. The new graphics use the own-retention and opposition-win-rate fractions only.

### Replacement for short / medium / long (needs your decision)
Use the pitch thirds the maps already draw (`pitchThirdOf`, nine-grid bands): **recorded in own third / middle third / opposition third**, as retained/total plus a percent. These are the existing zone definitions, with no new thresholds. Optional second row: left / centre / right.
Caveat: if you confirm the tap means landing or contest spot, own third approximates "short", middle "medium" and opposition third "long". I would not use those words unless you approve them.

## 5. Visual and interaction plan

- Same 1080×1350 canvas, background, pitch drawing, banner, tiles, legend and footer as the Turnover Map. New draw function `drawKickoutMap` sits **beside** `drawTurnoverMap` in `matchMapRenderer.ts`. This avoids exporting private helpers, and `drawScoringMap` is not edited.
- Titles: **OUR KICKOUT ANALYSIS** and **OPPOSITION KICKOUT ANALYSIS**. For hurling and camogie the word becomes **PUCKOUT** through `getRestartTerm` (CLAUDE.md terminology).
- Headline: a large percentage with "14 of 20 kickouts retained" or "8 of 20 opposition kickouts won".
- Panels: totals, retained / lost (or retained by opposition / won by us), 1H / 2H, and the thirds panel as bars.
- Markers: cyan `#22d3ee` and pink `#fb7185`, thin `#0b1428` outline. Pitch thirds and a team-relative caption as on the Turnover Map. A direction arrow and the label "Kicking ↑" show which way the taking team attacks.
- Legend wording, per your brief:
  - Our graphic: Cyan, "Retained by <club>"; Pink, "Won by <opposition>".
  - Opposition graphic: Cyan, "Retained by opposition"; Pink, "Won by us".
- Identical locations: markers are drawn in event order, not merged. Overlap is visible only as stacked discs, so the panel counts remain the authority. I propose a small "×N" badge where 2 or more events share an identical position. This is a design question.
- Navigation: add a fourth tab **Kickouts** to the existing bar and reuse the HT/FT and team toggles. The Home name gives OUR KICKOUT ANALYSIS and the Away name gives OPPOSITION KICKOUT ANALYSIS. No new screens and no homepage module.
- Risk: four tabs at 360 px (about 84 px each). "Turnovers" is already tight at 14 px bold, so I will trim tab font and padding and test at 360×780 and 412×915.
- Colour risk to flag: on the Opposition graphic pink means "good for us", and elsewhere pink means "lost". Your explicit legend wording handles this. The Review Event Map uses purple / red for kickouts, so cyan and pink here match CLAUDE.md and the PDF but not that surface.

## 6. Affected files (estimate)

New:
- `src/pro-tagger/dashboard/kickoutMapView.ts` (pure view model) and `kickoutMapView.test.ts`.
- Kickout tests in a new `matchMapRenderer.kickout.test.ts`.
- `kickout-analysis/` acceptance fixtures and a ledger comparison script (Checkpoint D).

Modified, additive only:
- `matchMapRenderer.ts`: new constants, `drawKickoutMap`, `renderKickoutMapPng`, `AnalysisPage` gains `"kickouts"`, `mapFilename` page slug.
- `MatchAnalysisPreview.tsx`: a fourth page entry, title, and job.
- `matchMapPerspective.ts`: nothing expected.
- Existing tab tests: `MatchAnalysisPreview.test.tsx`, `MatchAnalysisPreview.crest.test.tsx` and `dashboardEntryPoints.test.tsx` find tabs by name, so they should keep passing. I will extend them and loosen nothing.

Not touched: live capture, `ProTaggerFamilyGrid`, the Scoring Map code, Score Keeper, Tactical Slate, PDF layouts, storage and the stats engine.

Guardian: the export audit's page list (`compare-exports.mjs`, `tools/run-export-audit.mjs`) covers three pages only. I would add a kickouts page there, and an acceptance script under `kickout-analysis/`. That edits protected-area tooling, so I will make it additive, run the test-integrity guard, and ask you before touching those files.

## 7. Verification plan (Checkpoint D)

- Fixtures: the three synthetic matches G / H / I with their independent ledgers (`ownRestarts` / `oppRestarts`, H1 / H2 / FULL). I need to add independent expected values for the positions and thirds, computed from the fixture coordinates by my own transform and not from the production engine.
- Edge fixtures: no kickouts, all retained, all lost, opposition retains all, we win all opposition kickouts, unequal halves, rounding boundaries (n = 8: 1/8 = 12.5%, 3/8 = 37.5%), undo and corrected entries, missing coordinates, legacy saved matches with unknown taker, long team names, identical coordinates.
- Checks: totals, outcomes, halves, thirds, marker colour and position by pixel sampling of the PNG, team ownership, direction, no duplicates, HT snapshot not contaminated by second-half events, saved match parity, 1080×1350 export size, the existing Scoring Map PNG unchanged against a before/after of the current renderer.
- Regression: all of Phase 6 from the previous audit, with no assertion weakened.
- Mobile: 360×780 and 412×915 Chromium emulation (not a physical device) for the tab bar, no horizontal overflow and the share flow.
- Rendered PNGs for owner review: Our HT, Our FT, Opposition HT, Opposition FT.

## 8. Estimate and risk

| Work | Estimate |
|---|---|
| View model + unit tests | 0.5 day |
| Renderer, legend, thirds, direction arrow, empty states | 1 day |
| Tab / navigation + component tests | 0.25 day |
| Guardian acceptance (fixtures, edge cases, pixel checks) | 1 day |
| Mobile checks and the four review PNGs, preview deployment | 0.25 day |
| **Total** | **about 3 days** |

Risks:
1. **Tap meaning is undocumented** (Medium). Mitigation: neutral wording and no trajectory.
2. **No distance data** (Medium, a scope item). Mitigation: pitch thirds in place of short / medium / long.
3. **Pink semantics flip between the two graphics** (Low–Medium). Mitigation: explicit legend and a team-named caption.
4. **Four tabs on a 360 px screen** (Low). Mitigation: tab sizing and a mobile test.
5. **Legacy matches** (Low). Unknown takers are excluded with a note. Pre-mirror-fix matches may have left and right swapped in any lateral split, so I propose depth thirds only unless you want left / centre / right.
6. **Existing Scoring Map**: no edits to it, plus a pixel before/after check (Low).

## 9. Decisions needed from you (Checkpoint B)

1. **Distance panel:** approve pitch thirds (own / middle / opposition) in place of short / medium / long? And may they be described as short / medium / long?
2. **What does the coach's tap mean?** Landing, first contest, or where possession was won? Until you confirm, the caption is "Where each kickout was recorded".
3. **Home = "us":** approve that the Home team is the "Our" graphic and the Away team is the "Opposition" graphic, with the existing team toggle.
4. **Lateral split:** include left / centre / right, or depth thirds only (given the pre-fix mirrored matches)?
5. **"×N" badge** where several kickouts share a position: yes or no?
6. **Guardian files:** may I add a kickouts page to the export-audit tooling (additive, guard-checked)?
