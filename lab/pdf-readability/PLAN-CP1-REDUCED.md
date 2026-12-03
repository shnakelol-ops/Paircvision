# Full Review PDF — Checkpoint 1, reduced scope (plan for owner approval)

No production code has been written. This revises the 11–14 day estimate in REPORT-CP0B §7.

## 1. Why the original estimate was 11–14 days

| Item | Days | What it actually was |
|---|---|---|
| Player Cards, plus moving Player Contributions' unique items onto them and deleting that page | 2–3 | ~1 presentation · ~1–2 consolidation |
| Match Event Timeline | 1.5–2 | ~1 presentation · ~0.5–1 pagination and tests |
| Merge Intelligence Summary and Chain Intelligence, fold Match Markers, remove chapter dividers | 1.5 | consolidation (page structure) |
| Visual Restart and Turnover Chain pages | 2 | ~1 presentation · ~1 binding to production values and test upkeep |
| Score notation and terminology pass | 0.5 | presentation |
| Guardian G1–G7 | 2–3 | migrating readers for removed and merged pages, plus new checks |
| D1–D3 | 1–1.5 | defect fixes (separate) |

Roughly **4–5 days were presentation work**. About 3–4 days went on consolidation: removing and merging pages,
moving metrics between pages, and re-pointing the 24 intelligence checks. About 2–3 days went on Guardian
migration, and 1–1.5 on defects. None of it was architectural redevelopment. The excess came from
consolidating the *whole report* and the test migration that this forces.

## 2. What existing code can be reused

- **Player cards** (`proto.ts` `playerCards`/`drawCard`/idle panel). This code draws on the production
  `A4Page` kit and palette, and takes `PlayerStatsFull` from production `collectPlayerStats`. About 90% is
  reusable; the change is moving it into `src/stats/pdf-a4/pages.ts` behind `playerSectionPagesA4`.
- **Timeline** (`timeline`, the tag-word map). This uses production events, `formatMatchClock` and
  `deriveMatchSwingColumns` directly. About 85% is reusable; the remaining work is page-number integration.
- **Chain pages**. Layout functions such as `turnoverTeamPanel`, `restartTeamCard`, `stacked`, `hbar` and
  `sectionCards` are about 60% reusable. The **data binding must be rewritten**: the prototype reads figures
  from the production page's drawn text, which production code must not do. The safe approach:
  - move (not change) the existing value expressions in `makeKickoutChainPage` and
    `makeTurnoverPunishmentPage` into a label/value list;
  - draw the visual page from that list.

  Every production label and value is still drawn. The CP0 `sections()` mechanism already guarantees this, so
  the label assertions in `r1StatisticalAccuracy.test.ts` and `eventStatsRedRepairs.pdf.test.ts` pass
  **without editing them**.
- **Verifier** (`verify-cp0.py`). About 70% of its card, timeline and number-containment logic can be reused
  for the Guardian card reader and the new unit tests.

## 3. Minimum safe Guardian maintenance

| # | Change | Why it can't be skipped | Coverage |
|---|---|---|---|
| M1 | `compare.mjs` `playerPages()`: positional table reader → card reader | The layout changes, so the positional reader would find nothing | Same 11 per-player checks, same expected values |
| M2 | `expected-pdf-pages.json` FullReview = 30 → structure check | Cards and the timeline add pages | Stronger: ordered title sequence, plus page counts from the pagination rules (cards = ceil(players with actions ÷ 4) plus the panel; timeline rows ≤ rows per page); drawn pages = PDF pages, none blank. HT 5 and FT 8 stay pinned. |
| M3 | `fullReviewPageOrder.test.ts`: "Match Swing Timeline" → "Match Event Timeline" | Title rename | 1 line, same assertion |
| M4 | New unit test: every valid event appears once on the timeline, order is deterministic, swing rows are not counted | Protects the new page | New |
| M5 | New unit test: smallest text ≥ 28 px and no narrowed text on the pages changed | Protects readability | New |

Avoided on purpose:

- **Keep the page title "Player Breakdown"** for the card pages. The four `known-findings.json` selectors and
  the identity tests then stay untouched.
- **No change to the 24 intelligence checks.** Those pages are not touched.
- **No threshold or canonical-value changes.**

M1–M3 go in one separately identifiable Guardian commit; M4 and M5 go with the page commits.

## 4. What fits a 2–4 day budget

| Day | Work | Days |
|---|---|---|
| 1 | Player Cards (4 per page, explained no-action panel, "2-03 (9 pts)") in place of the Breakdown table pages. The Player Contributions Dashboard and the Player Contributions page are kept unchanged. | 0.75 |
| 1–2 | Guardian M1–M3 (separate commit) | 0.75 |
| 2 | Match Event Timeline in place of Match Swing Timeline, with swing rows marked; M4 | 0.75 |
| 3 | Visual Kickout Chain and Turnover Chain pages: value list moved, not recalculated; existing tests unedited; M5 | 1.0 |
| 4 | Remove Match Markers (its sentences are word-for-word copies of the Restart and Turnover Analysis lines; Guardian doesn't read it). Text-size fixes on the pages already being changed. | 0.25 |
| 4 | Full verification: unit suite, browser lab on all lab matches, the three CP0 fixtures, phone check of the changed pages | 0.5 |
| | **Total** | **≈ 4 days** |

Core option, if 2–3 days is the limit: Player Cards, the Timeline and Guardian M1–M4 come to **≈ 2.5 days**.
The chain visuals would then follow as their own 1-day step.

Expected Full Review length for the real match: 31 today → **about 36** (cards +5, timeline +4, Match
Markers −1).

## 5. Deferred (presentation only, no data risk in deferring)

- The Intelligence Summary and Chain Intelligence merge. It needs the 24 Guardian checks re-pointed.
- Removing the Player Contributions page and moving its unique items onto the cards. It needs a Guardian
  reader change and retiring the top-12 LIMITATION.
- Removing the chapter divider pages, and the Scoring Momentum layer move.
- Larger text on the older pages drawn in the 16:9 layout and fitted onto A4. Each of these pages would need
  its own re-layout, so none is straightforward.
- Portrait (not pursued).
- D1, D2 and D3 stay separate tickets, about 0.5 day each after approval, each with its own regression test.
  They are not part of this budget.

## 6. Integrity safeguards that stay in place

- No change to capture, schemas, persistence, engines or calculations. Chain values are moved, never
  recalculated.
- Existing statistical tests are kept unedited, except the one-line title selector (M3).
- All 149 `compare.mjs` checks are kept. The 11 player checks are re-pointed to the cards with identical
  expected values.
- Each step is verified against production values before the next step starts.
