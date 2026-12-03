# Full Review PDF — Phase 2: information design & typography

**Experiment for owner review. No application code changed. Nothing adopted, merged or deployed.**
Working colour scheme: Option C (light analytical pages).

| | |
|---|---|
| Branch | `claude/pdf-visual-readability-experiment-kbo6qv` (continues Phase 1) |
| `src/` | unchanged (`git diff 1b8c3ff -- src` is empty) |
| New files | `lab/pdf-readability/phase2/` (harness, trial pages, checks), two named fixtures, `output/phase2/` |
| Fixtures | **A**: Golden Match A (football). Ardcarrig Gaels 1-24 (27) v Knockmeal Harps 4-21 (33); 134 events; subs #16 and #17 who came on, #18–#20 unused; 10 players with no recorded actions; 6 events logged without a player. **B**: lab Match B (stress test). Drumcolla Óg 3-27 (36) v Kilbrack Rangers 1-22 (25); 329 events. Player and club names are invented; only display names were changed. |

## How the trials were built

The trial pages are drawn by `lab/pdf-readability/phase2/src/*.ts`, which runs in the browser on the
**production modules**:

* players: `proTaggerMatchToPdfInput` → `normalizeEventsForReporting` → `collectPlayerStats`
* scoring: `buildDirectScoringBreakdown` and `fmtScoreLine` / `fmtMarginLabel` / `fmtLedgerSide` / `fmtNet`

Every player value string uses the production Player Breakdown format (`1-03 (6)`, `+2`, `0`).
The Swing Timeline trial re-lays out the exact items the production page drew, read from its text
ledger, because those items are derived inside the page function and are not exported.

The only new arithmetic is layout: positions, pagination and bar lengths. Pages go through the
production pipeline (canvas → JPEG q0.88 → jsPDF A4 landscape). The one difference is that trial
canvases are **1920 × 1358 (A4 proportions)**, so nothing is stretched.

## A. Typography

**The main cause of "condensed" text is the page geometry, not the font.** Production draws on a
16:9 canvas and stretches it onto A4, so every glyph comes out 1.257× taller than it is wide
(`fonts/font-comparison-2.png`). Roboto itself is not a condensed face.

Measured at the same pixel size (per em; `metrics.json → font_metrics`):

| Font | x-height | Cap height | Width of a sample sentence | Tabular digits | Notes |
|---|---|---|---|---|---|
| Roboto (Android system, current) | 0.53 | 0.71 | 14.6 | yes | no download; not present on iPhone/Windows |
| **Inter** | **0.55** | **0.73** | **15.7 (+7%)** | no (columns right-aligned instead) | widest and tallest of the five; 4 weights |
| Atkinson Hyperlegible | 0.50 | 0.67 | 14.3 | no | very distinct I/l/1 and slashed 0; only 2 weights |
| Source Sans 3 | 0.49 | 0.66 | 13.8 | yes | narrowest; not suitable |
| IBM Plex Sans | 0.52 | 0.70 | 14.7 | yes | distinct I, slightly technical look |

Trials use **Inter**. The same improved table is also exported in Roboto (`v1-table-roboto.pdf`,
`fonts/roboto-vs-inter-table.jpg`), so the cost of each change can be separated: most of the gain
comes from geometry and size, and Inter adds width and polish.

### Sizes on the page (fixture A, physical size of the printed A4 page)

On the current pages the glyph height is in the stretched direction, so heights are a little
flattering to the current design; widths are 20% smaller than heights.

| Page | Smallest text | Typical text (median) | Text under 20 px |
|---|---|---|---|
| Current Player Breakdown | 13 px → 2.5 mm tall | 18 px → 3.5 mm tall × 2.8 mm wide | **99%** |
| Trial 1 Improved table | 20 px → 3.1 mm | 27 px → **4.2 mm** both ways | 0% |
| Trial 2 Categorised | 20 px → 3.1 mm | 24 px → 3.7 mm | 0% |
| Trial 3 Cards, 6 per page | 20 px → 3.1 mm | 22 px labels; values 34 px → **5.3 mm** | 0% |
| Trial 3 Cards, 4 per page | 20 px → 3.1 mm | 24 px labels; values 38 px → **5.9 mm** | 0% |
| Trial 4 Dashboard | 20 px → 3.1 mm | 26 px → 4.0 mm | 0% |
| Current Scoring Breakdown | 13 px → 2.5 mm | 22 px → 4.3 mm | 17% |
| Trial Scoring Breakdown | 20 px → 3.1 mm | 40 px → **6.2 mm**; score 108 px | 0% |
| Current Swing Timeline | 13 px → 2.5 mm | 18 px → 3.5 mm | 65% |
| Trial Swing Timeline | 20 px → 3.1 mm | 24 px → 3.7 mm | 0% |

No trial element is smaller than the element it replaces. One honest exception:

* **Swing Timeline headlines:** the current headlines are 24 px stretched (4.7 mm tall). The trial's
  are 30 px unstretched (4.6 mm). So they are the same height, but 25% wider, darker and better
  spaced. The category labels grow from 17 to 21 px.

### Phone

A full A4 landscape page is never comfortably readable on a phone at fit-to-width. That holds for
every layout. What changes is how far a coach has to zoom (412 CSS px phone; 12 CSS px taken as
comfortable reading size):

| | Player values at fit-to-width | Zoom needed |
|---|---|---|
| Current table | 4.9 CSS px tall (and squeezed) | about 2.5× |
| Improved table | 5.8 CSS px | about 2.1× |
| Cards, 6 per page | 7.3 CSS px | about 1.6× |
| Cards, 4 per page | 8.2 CSS px | about 1.5× |

See `phone/A-closeup-*.png`: the same phone pixels, current versus trial.
These are simulated renders, not real devices.

## B. Player Breakdown — four trial layouts

`compare/<fx>-<layout>.jpg` shows current and trial side by side. `phone/A-<layout>.jpg` shows them
at phone width.

| | Pages (A / B) | What it does well | Weaknesses |
|---|---|---|---|
| **Current** (Option C colours) | 3 / 3 | One row per player | 13–18 px squeezed text; 13 unlabelled columns; inactive players as rows of dashes |
| **1 Improved table** | **2 / 2** | Fewest pages. Category headers (Scoring, Shooting, Turnovers, Kickouts, Frees). Right-aligned numbers. One page per team. "No recorded actions" written out. | Still a wide grid; reading across 13 columns |
| **2 Categorised tables** | 3 / 3 | Answers "who won our turnovers?" at a glance, sorted highest first. Lists only players with a value, then "All other players with recorded actions: 0" | One team needed a second page for Involvement alone; repeats names across tables |
| **3 Cards, 6 per page** | 5 / 5 | Best for discussing one player; largest numbers; "None recorded" collapses all-zero categories | 5 pages; hard to compare players; defenders' cards are mostly empty |
| **3 Cards, 4 per page** | 7 / 8 | Most readable per player | 7–8 pages; same weaknesses, more so |
| **4 Dashboard + table** | 4 / 4 | Bars make the leaders and the won/lost balance visible immediately; the table keeps every figure | One extra page per team; long categories show their top rows then "+ N more — see the table" |

**Kept as in production:**
* the zero vs no-data distinction: `0` means none recorded for a player who has other actions;
  "No recorded actions" means the player has no logged events (production shows a dimmed row of
  "—");
* both production notes, verbatim ("Player totals include only identified receivers." and
  "Player stats show only events logged with a selected player.");
* a missing name shows as the number, through production's `resolvePlayerDisplayName`.

**Not added:** ratings, positions, percentages or any other new statistic.
**Substitutes:** cannot be labelled as substitutes, because the PDF input carries no substitution
data. That would be a data-structure change, so it is out of scope. They appear by number and name
like everyone else.

**Terminology to confirm:** production labels this column "Frees Won", and the trials keep it.
CLAUDE.md lists "Possession frees" as the term for that statistic.

### Completeness and integrity: **all passed**

`check-phase2.py` (output `integrity.json`) works in two steps:

1. It reads the production Player Breakdown rows from the production export's text ledger and
   confirms the harness's data matches them row by row: 40/40 players, 13 values each, in both
   fixtures.
2. It checks each layout for every player × every statistic (13 × 40 = **520 per layout per
   fixture**):
   * an explicit value must equal production;
   * "0 by omission" must be a production zero;
   * "No recorded actions" must be a production no-data row.

| Layout | Fixture A | Fixture B |
|---|---|---|
| Improved table (Inter) / (Roboto) | 520/520 ✓ / 520/520 ✓ | 520/520 ✓ / 520/520 ✓ |
| Categorised tables | 520/520 ✓ | 520/520 ✓ |
| Cards 6 / Cards 4 | 520/520 ✓ / 520/520 ✓ | 520/520 ✓ / 520/520 ✓ |
| Dashboard + table | 520/520 ✓ | 520/520 ✓ |
| Scoring Breakdown | all 18 numeric tokens present | all 23 present |
| Swing Timeline | all 85 numeric tokens and every line present | all 96 and every line |

**Negative control:** I planted a changed value, removed statistics, and falsely marked an active
player as having no actions. The checker reported all three. **Clipping:** 0 truncated strings on
any trial page; names shrink to fit, to a minimum of 20 px, before any cut.

## C. Page utilisation

* **Scoring Breakdown** (`compare/A-scoring-breakdown.jpg`):
  - score 108 px, team names 40 px, table text 44 px, nets 52 px;
  - the content block is centred vertically.
  - Nothing was added: the same rows, sum line and cross-reference as production. The page is
    still about a quarter empty, because the content is genuinely small.
* **Match Swing Timeline** (`compare/A-swing-timeline.jpg`):
  - the same items as production, in larger and wider type;
  - a team-coloured bar per item, with headlines fitted rather than truncated;
  - a legend naming both teams.
  - With 13 items per half it fills the page. Sparse matches will still leave space, by design.

## D. Page count implications (complete report)

Current report for fixture A: **30 pages** (27 fixed + 3 Player Breakdown).

| Layout | Player pages A / B | Full report A |
|---|---|---|
| Current | 3 / 3 | 30 |
| Improved table | 2 / 2 | **29** |
| Categorised | 3 / 3 | 30 |
| Dashboard + table | 4 / 4 | 31 |
| Cards, 6 per page | 5 / 5 | 32 |
| Cards, 4 per page | 7 / 8 | 34–35 |

How each layout scales:
* **Improved table:** 22 rows per page, so 1 page per team up to 22 listed players.
* **Cards:** one page per 6 (or 4) players *with actions*, per team.
* **Dashboard:** 1 summary page per team, plus the table.

## E. Export performance

These timings are headless desktop Chromium, so a phone will be slower, but the ratios hold.

* **Build time:** each trial layout builds in **14–53 ms**. A full 30-page report takes about 1.25 s
  in production.
* **Font cost:** loading Inter (4 weights) takes about 30 ms. A production bundle would add about
  72 KB (3 weights, woff2). The export must wait for the font, otherwise text silently falls back
  and is measured wrongly.
* **Canvas memory:** 10.4 MB per A4-proportioned page against 8.3 MB now.
  - Production keeps all Player Breakdown canvases alive until they are added.
  - At 5–8 card pages that would be 52–83 MB, so a production version should add each page as
    soon as it is drawn.
* **PDF size:** trial pages are about 230–290 KB against about 115 KB for current pages (larger
  canvas, sharper and denser text). The text-heavy Swing Timeline trial is about 400 KB, against
  250–270 KB now.

| Player section | Current | Improved table | Categorised | Dashboard + table | Cards 6 | Cards 4 |
|---|---|---|---|---|---|---|
| PDF size (A) | 0.34 MB | 0.54 MB | 0.77 MB | 1.06 MB | 1.17 MB | 1.43 MB |

## F. Guardian (run on commit `a61ef27` with the Phase 2 files)

| Check | Result |
|---|---|
| Unit tests | 279 files, **3,944 / 3,944 passed** |
| Guard self-tests / workflow structure | 20 / 20 · passed |
| Test-integrity guard | 3,944 executed (baseline 3,944), 0 failures, 0 review required |
| TypeScript known-errors baseline | 0 new, 0 resolved-but-listed, 0 added |
| Engine lab (reproducibility / lab types / ledgers) | 65/65 · 0 lab errors · **GREEN 6,490/6,490** |
| Production build | OK |
| Browser laboratory (matches A–F, offline, persistence, constructed) | **PASS** |
| Export Consistency Audit | **GREEN — 1,626 / 1,626 checks**, 0 unclassified, 0 stale |

No test expectations were changed, and no production code changed.

## G. Recommendation (the decision is the owner's)

1. **Adopt the improved table (layout 1) as the Player Breakdown record.** It is the only option that
   is clearer *and* shorter (3 → 2 pages). Every figure stays in one place, and coaches can compare
   players down a column.
2. **Add the dashboard page per team (layout 4) in front of it.** This is the part coaches act on:
   who won and lost the ball, who won kickouts, who conceded frees, shown with bars and exact numbers,
   naming players. The cost is +2 pages.
3. **Keep cards (layout 3) for a separate single-player export later,** for example a sheet to hand
   a player. For a match report they cost 2–5 extra pages and make comparison harder.
4. **Categorised tables (layout 2)** overlap with the dashboard and are weaker at it. I don't
   suggest both.
5. **Fonts and geometry:**
   * Bundle Inter: consistent across Android, iPhone and Windows exports; wider and taller than
     Roboto.
   * Fix the 16:9 → A4 stretch for the whole report. It is the largest single readability gain and
     applies to every page.
   * Set a 20 px (≈ 9 pt printed) minimum text size.

These steps change page builders across the report (effort as estimated in Phase 1: about 5–8 days
for geometry, plus about 2–3 days for the Player Breakdown and dashboard). They need owner approval
first.

## Reproduce

```bash
node node_modules/vite/bin/vite.js build && node node_modules/vite/bin/vite.js preview --port 5199 &
node node_modules/vite/bin/vite.js --port 5300 &            # dev server for the trial harness
lab/pdf-readability/phase2/tools/run-all.sh /tmp/p2run inter
python3 lab/pdf-readability/phase2/tools/check-phase2.py /tmp/p2run
python3 lab/pdf-readability/phase2/tools/build-phase2.py /tmp/p2run lab/pdf-readability/output/phase2
```
