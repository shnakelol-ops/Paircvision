# Full Review PDF — Phase 3 implementation (experimental branch)

**For owner review and physical device testing. Not merged, not deployed to production.**

| | |
|---|---|
| Branch | `claude/pdf-visual-readability-experiment-kbo6qv` |
| Based on | `main` @ `1b8c3ff` |
| Code commits | `9b9f961` (Phase 3); `ade1c86` (legacy pages keep their font); `e681ada` (Guardian-readable layout and footer width). Evidence and Guardian figures are for `e681ada`. |
| Production code changed | `src/stats/reviewPdfExport.ts` (Full Review export only), new `src/stats/pdf-a4/` (5 files), `src/assets/fonts/inter/` (8 woff2 + OFL.txt), `vite.config.ts` (precache woff2) |
| Not changed | event capture, statistics, definitions, possession logic, attribution, stored data, intelligence logic, pitch coordinates, HT/FT snapshot PDFs, any test or Guardian expectation |

Note: the approval refers to "the previously supplied Phase 3 instructions". No such
instructions are in this session's record. This work follows the approval message itself.

## What the Full Review now does

1. **Every page is A4-proportioned and placed 1:1.**
   - Canvas is 1920 × 1358 px on a 297 × 210 mm page (0.4385 pt per px in *both* directions).
   - Previously a 1920 × 1080 canvas was stretched to fit: 0.4385 pt per px across, 0.5512 pt per
     px down, a 1.257× vertical stretch.
2. **Option C colours throughout:**
   - Navy: Match Summary (cover), "Understanding PáircVision Analytics", the three chapter pages.
   - Off-white: every analytical page.
3. **Redesigned natively at A4 with bundled Inter and a ≥ 20 px minimum:**
   - Match Summary
   - Part 1, Part 2 and Part 3 chapter pages
   - Scoring Breakdown
   - Match Swing Timeline
   - **Player Contributions Dashboard** (one per team)
   - **Player Breakdown** table (2 pages: one per team for squads up to 22)
4. **Remaining 21 pages** (pitch maps, possession, chain and intelligence pages) are *not yet
   redesigned*:
   - drawn by their existing code in Option C colours;
   - copied 1:1, without scaling, onto the A4 page;
   - they keep the device sans-serif their layouts were fitted to (see Exceptions).
5. **"Involvement" is renamed "Recorded Actions"** (dashboard chart title, table column header and
   legend: "Recorded Actions = logged events only").
6. **Player cards and categorised tables are not in the Full Review**, as approved. The card
   experiment remains in `lab/pdf-readability/phase2/` for future individual player reviews.

Two pieces of report logic were **moved without modification** so the new and old pages share
one source:
* `deriveMatchSwingColumns()` (swing items, priority cap, chronological order);
* `buildSummarySections()` (the Match Summary rows per team).

The pre-Phase-3 page functions stay in the file, exported, for comparison until you sign off.

## Acceptance evidence (`output/phase3/`)

### PDFs (`output/phase3/pdf/`)
| File | Pages | Size |
|---|---|---|
| `PHASE3-football-full-review.pdf` (Ardcarrig Gaels v Knockmeal Harps, lab Golden Match A) | 31 | 6.86 MB |
| `PHASE3-hurling-full-review.pdf` (Gleann an Óir v Carraig na Siúire, lab Match C) | 31 | 6.75 MB |
| `BEFORE-main-football-full-review.pdf` / `BEFORE-main-hurling-full-review.pdf` | 30 / 30 | 5.41 / 5.28 MB |

Both PDFs are the files the real app downloads (production build, Saved Matches → Review → Full
Review PDF). Player and club names are invented; every event, number and coordinate is from the lab
matches.

### Before/after comparisons (`output/phase3/compare/`)
Pages covered, per sport:
* Match Summary
* Part 1 chapter
* Scoring Breakdown
* Match Swing Timeline
* Player Breakdown → Player Contributions Dashboard
* Player Breakdown → new table
* Restart Analysis (an unchanged-layout page in Option C)
* Shot Pitch Maps (A4 correction)

`phone-A-*.jpg` show the same pages at phone width (1080 device px), before above after.

### Page count
| | Before | After |
|---|---|---|
| Football (40 listed players) | 30 | **31** |
| Hurling (40 listed players) | 30 | **31** |
| Player section | 3 table pages | 2 dashboards + 2 table pages |

With targets set, add one page to both. The table holds 22 players per team per page.

### A4 aspect-ratio correction (`metrics.json → aspect`, `evidence/*-pitch-aspect.jpg`)
* **PDF geometry**, read from the PDFs: vertical stretch **1.257 → 0.9997** (both sports).
* **Pitch shape on the printed page:** the same Shot Pitch Maps pitch, cropped through the page
  geometry:
  - drawn at width/height 2.173;
  - on the old PDF it measured **1.729** (distortion 1.257);
  - on the new PDF it measures **2.173** (distortion 1.000), in both sports.
  - Circles, arcs and markers are round again.
* **Event locations:**
  - On every page with a pitch, the turf, markings, zone labels and every event marker are
    pixel-identical to `main`. The Shot Pitch Maps turf box is 100.000% identical, max
    difference 0, in both sports.
  - The only pixels that differ near pitches are green interface strips and values *outside* the
    pitch, which Option C recolours.
  - No coordinate code was touched.

### Inter typography
* **Licence:** SIL Open Font License 1.1 (`src/assets/fonts/inter/OFL.txt`), from @fontsource/inter 5.3.0.
* **Bundled and offline:**
  - 8 woff2 files (400/500/600/700 × Latin + Latin Extended, 240 KB) are emitted as hashed assets.
  - They are listed in the service-worker precache (verified in the built `sw.js`), so export
    works offline and **never downloads a font**.
  - They are loaded through `FontFace` from the app's own origin.
* **Irish names:** fadas (á é í ó ú, Á É Í Ó Ú) and the dotted consonants of older spelling
  (ḃ ċ ḋ ḟ ġ ṁ ṗ ṡ ṫ) were verified present in the font files.
* **Weights used:**
  - 400 for body text;
  - 500 for labels and values;
  - 600 for sub-heads;
  - 700 for titles, scores and key values.
* **Failure behaviour:** loading takes about 30 ms and is awaited before drawing. It never throws:
  if it fails or times out (5 s), pages fall back to the system sans-serif.
* **Fonts actually used**, read from the exported pages' text ledger:
  - all 962 texts on redesigned pages use the bundled Inter;
  - legacy pages use the device sans-serif (see Exceptions).

### Effective exported text size (`metrics.json → sizes_after / sizes_before`)
Measured from every drawn text, converted to millimetres on the printed A4 page.

| Page | Before: smallest / median glyph height | After: smallest / median | Under 20 px after |
|---|---|---|---|
| Match Summary | 3.30 / 4.28 mm (stretched) | **3.09 / 3.64 mm** | 0 |
| Chapter pages | 2.92 / 3.89 mm | 3.40 / 4.64 mm | 0 |
| Scoring Breakdown | 2.53 / 4.28 mm | 3.09 / **6.19 mm** | 0 |
| Match Swing Timeline | 2.53 / 3.50 mm | 3.09 / 3.71 mm | 0 |
| Player Contributions Dashboard (new) | — | 3.09 / 3.40 mm | 0 |
| Player Breakdown | 2.53 / 3.50 mm (squeezed: 2.8 mm wide) | 3.09 / 4.18 mm | 0 |

On the redesigned pages:
* nothing is below 20 px (3.09 mm ≈ 8.8 pt printed);
* nothing is truncated;
* no text needed narrowing.

**Before figures are taller than they were wide**, because of the stretch. For example, Match
Summary values were 3.3 mm tall but 2.6 mm wide; after, they are 3.6 mm in both directions.

## Exceptions for owner decision

1. **21 pages are not yet redesigned.** On these pages, *removing the stretch makes text about 20%
   shorter than before* (widths unchanged). In the football report 860 of 1,583 texts on those
   pages are under 20 px; the smallest is 1.87 mm.
   - The pages, most affected first: Player Contributions, Player Chain Involvement, Restart /
     Turnover / Free Analysis, Zone Analysis, Opposition Origin, Game Segments, Shot & Scoring
     Efficiency, Intelligence Summary, Chain pages, Pitch Overviews.
   - These are the pages your brief lists for the "wider report improvements". They need the same
     native A4 redesign as the pages above. **This batch did not complete them.**
   - Interim options for device testing:
     - (a) accept smaller-but-undistorted legacy pages;
     - (b) temporarily keep the old stretch on legacy pages only. That brings back distorted pitch
       maps on those pages, so I don't recommend it.
2. **Legacy pages keep the device font.**
   - Applying Inter underneath their fixed layouts changed those pages' own line wrapping and
     widened some strings by up to 26% (95th percentile +15%), which risks collisions.
   - Font consistency therefore arrives page by page as each is redesigned.
3. **Very long names.** A name too long for its column at 20 px (e.g. a 70-character test name in
   a protected unit test) is kept whole at 20 px height and narrowed horizontally, never truncated
   or shortened.
   - It is recorded as an exception.
   - None occur in the two acceptance matches.
4. **Cover header truncation kept.** Long club names in the cover's score header are still
   truncated at 22 characters, as before; a protected unit test pins this behaviour.
5. **Swing Timeline headlines** can step down to 22 px for very long team names before any
   exception.

## Box lines (original investigation, Phase 1)

The lines are **embedded in the file**, not created by the PDF viewer:
* faint tinted panel and row boxes (2–6% white) plus hairlines (5–10% white) drawn over navy;
* a bright laptop panel shows their edges.

Confirmed with PDFium (Edge/Chrome), MuPDF and Poppler; viewer tiling is seam-free.

In Phase 3:
* redesigned pages use solid light bands and a few deliberate rules;
* legacy pages in Option C light drop hairlines under 30% opacity, and their navy page and panel
  backgrounds become off-white and white.

## Statistical integrity: **identical to main on every page, both sports** (`metrics.json → integrity`)

| Check | Football | Hurling |
|---|---|---|
| Legacy pages: text sequence identical to main | 21/21 | 21/21 |
| Redesigned pages (Match Summary, Scoring Breakdown, Swing Timeline): every number on the old page present | 3/3 | 3/3 |
| Chapter pages: every line and listed item present | 3/3 | 3/3 |
| Player Breakdown: every row × 13 values identical to main | 40/40 rows | 40/40 rows |

## Guardian (run on `9b9f961`)

| Check | Result |
|---|---|
| Unit tests | **3,944 / 3,944 passed** (279 files). No test changed. |
| Guard self-tests / workflow structure / test-integrity guard | 20/20 · passed · 0 failures, 0 review required |
| TypeScript known-errors baseline | 0 new (53 total = baseline) |
| Engine lab: reproducibility, lab types, ledgers | 65/65 · 0 · **GREEN 6,490/6,490** |
| Production build | OK |
| Browser laboratory | BROWSER_LAB_RESULT |
| Export Consistency Audit | AUDIT_RESULT |

The final fix after `9b9f961` (legacy pages keep their font; one footer width) was re-checked with
the full unit suite, TypeScript, both PDFs and the integrity verification above.

## Export performance and size

| | Before (main) | After |
|---|---|---|
| Export time, 30/31 pages (median of 3, desktop Chromium) | football 1.18 s · hurling 1.15 s | football 1.61 s · hurling 1.54 s (+37%) |
| PDF size | 5.41 / 5.28 MB | 6.86 / 6.75 MB (+27%) |
| Page canvas | 8.3 MB | 10.4 MB |
| Canvases alive at once | all player pages before adding | one at a time; legacy canvas released right after copying |
| Font payload (app download, once) | — | 240 KB precached |

The time increase comes from font loading (about 30 ms), larger canvases, the A4 copy of legacy
pages and one extra page. Android timing needs your device test.

## Vercel preview

VERCEL_PREVIEW

## Open items (owner)
1. Decide exception 1 for device testing. Then authorise the next batch of native A4 redesigns, in
   your listed order: Game Segments, Kickout/Restart, Turnover, Shot & Scoring Efficiency,
   Possession and Intelligence pages.
2. Terminology: the Player Breakdown keeps "Frees Won". CLAUDE.md lists "Possession frees". Please
   confirm.
3. Physical device testing (Android phone, tablet, Windows/Edge, print).
