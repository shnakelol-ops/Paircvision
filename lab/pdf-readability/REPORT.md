# Full Review PDF — visual quality & readability investigation

**Experiment for owner review. Nothing here changes the app. No design has been selected.**

| | |
|---|---|
| Branch | `claude/pdf-visual-readability-experiment-kbo6qv` (the session's assigned branch, so not the plain name in the brief) |
| Based on | `main` @ `1b8c3ffa25ea0f4eb472fcf6fccbe5b725993bba` (merge of PR #413) |
| Files changed | Only new files under `lab/pdf-readability/`. **`src/` unchanged** (`git diff 1b8c3ff -- src` is empty). Nothing under `lab/event-stats/`, `.github/` or the Guardian manifests was touched. |
| Open PRs reviewed | 10 open, none touching the PDF export styling (#410 tactical, #384 montage, #381 Event Stats audit tests, #366 matchday cover, #344/#323/#337 tactical, #333 research, #319/#316 team sheet / squads). |

Data: Golden Match A (football) as saved by the Event Stats laboratory, which includes goals, points,
two-pointers, a 45 two-pointer, wides, kickouts won/conceded, turnovers, frees, cards and a sin-bin.
The sparse fixture keeps every 7th event of the same match (20 of 134 events).

---

## A. Visual defect investigation

### How the PDF is made (root of most findings)

Each page is drawn on a **1920 × 1080 canvas** (16:9), then encoded with
`canvas.toDataURL("image/jpeg", 0.88)` and placed on an **A4 landscape page (297 × 210 mm)**
with `pdf.addImage(..., 0, 0, 297, 210)`. So the PDF has **no text at all**: every page is one
photo-like JPEG.

| Property | Measured | Effect |
|---|---|---|
| Text | Raster (one JPEG per page), no text layer | Text cannot be re-rendered sharper by the viewer at any zoom. Not selectable or searchable. |
| Resolution | 164 ppi across, 131 ppi down | Fine on screen at fit-to-page. Soft on paper (print wants 200–300 ppi). |
| Aspect | 16:9 canvas drawn onto a 1.414 page | **Every glyph is stretched 1.257× vertically** (`evidence/stretch.png`). Text looks condensed and "less defined". |
| JPEG | quality 0.88, **4:2:0 chroma subsampling** (colour stored at half resolution) | Ringing around every glyph. Colour fringing on coloured text. |

### 1. Unexplained box lines: **confirmed, embedded in the document, not a viewer artefact**

* **They are in the file.** I extracted the page JPEGs and drew every line the renderer asked for
  (`evidence/lines-pNN.png`). On the representative pages there are 41 straight lines, all
  `rgba(255,255,255, 0.05–0.10)`. On top of those are hundreds of faint **tinted panel and row
  rectangles** at 2.4–6% white over navy. On the Player Breakdown they cover 28% of the page.
* **Why they look like stray lines.** Each panel or row tint differs from the navy by only about
  3–8 RGB levels. On a phone that is invisible. On a bright, high-contrast laptop panel, the
  *edges* of those faint boxes become visible while their fills don't read as panels. The result is
  a grid of thin vertical and horizontal lines (brightness ×8 view: `evidence/lines-p01.png`).
* **Not the viewer.**
  - PDFium (the engine in Microsoft Edge and Chrome) renders the same lines.
  - PDFium rendering in 256 px tiles, as a viewer does, is **pixel-identical** to a single-pass
    render at 75–200% zoom.
  - MuPDF and Poppler show the same structure (`evidence/engines-pNN.png`).
* **Ruled out.** Image stitching or tiling (one image per page), JPEG block grid (no extra energy
  at 8 px boundaries: ratio 0.85–0.96), and fractional coordinates as a visible cause (the 1 px
  lines sit on integer coordinates, which blurs them to 2 px at half strength, making them *fainter*).
* Minor and unconfirmed as visible: the image is placed 0.0044 pt off the page edge (jsPDF
  matrix), leaving a sub-pixel sliver.

### 2. Poor text contrast: **confirmed; secondary greys are the main failures**

Measured per text item, against the actual pixels behind it, all 30 pages, full fixture:

| Text colour (baseline) | Uses | Median contrast | Below WCAG |
|---|---|---|---|
| `#475569` (footnotes, wordmark, "—") | 43 | **2.5 : 1** | 43 / 43 |
| `#64748b` (14 px secondary labels) | 64 | **3.5 : 1** | 63 / 64 |
| `#e2e8f0` at 38% opacity (inactive-player rows) | 150 | 3.1 : 1 | 150 |
| `#60a5fa`, `#818cf8` (blue chips "STATISTICS", "CHAIN") | 34 | 4.8–5.4 : 1 at **13 px** | 0 (just above the limit) |
| `#7dd3fc` (light-blue headings / team names) | 73 | 10.9 : 1 | 5 (dimmed rows) |

Overall: **296 of 2,480 text items (12%) fail** on the full fixture, and **439 (20%) on the sparse one**.
The sparse match has more inactive, dimmed rows.

**Blue text, plainly.** Most blue text *passes* the numeric contrast test. It reads poorly because:
* mid-blue is used for the **smallest** text in the report (13 px canvas ≈ 2.5 mm on A4), close to
  the minimum;
* it is blue on a blue-tinted navy (same hue family);
* it sits on top of the stretch and JPEG softening that affects all text.

JPEG is **not** worse for blue than for white text: luma error on the glyphs is 3.2 vs 3.4 levels.
The hue-similarity point is established colour-vision guidance, not something this experiment
measured.

### 3. Text sharpness: **confirmed causes, in order of impact**

1. **Rasterised text** at 164 × 131 ppi. No viewer can sharpen it, and print is soft.
2. **Non-uniform 1.257× vertical stretch** of every glyph.
3. **Thin regular weight** at small sizes (13–19 px canvas), plus low-contrast greys.
4. **JPEG q0.88 with 4:2:0 chroma**: average error of about 7 levels inside text boxes, with
   colour fringes on coloured text.

The themes below address 3 and the contrast part of 4. Causes 1 and 2 are pipeline decisions
(geometry and encoding) that apply equally to every design. They are listed as separate options
for the owner, and I have **not** changed them, so the four designs compare like with like.

---

## B. Comparison PDFs (`output/pdf/`)

Six pages in the same order in each file: Match Overview · Part 1 — Match Facts · Scoring Breakdown
· Match Swing Timeline · Shot & Scoring Efficiency · Player Breakdown.
Each page is copied **byte for byte from the PDF the app itself downloaded** (same JPEG stream,
same A4 geometry). Page numbers ("5 / 30") are those of the full 30-page report.

| File | Full fixture | Sparse fixture |
|---|---|---|
| `0-baseline.pdf` | 1.04 MB | 0.84 MB |
| `A-refined-dark.pdf` | 1.09 MB | 0.88 MB |
| `B-professional-light.pdf` | 1.08 MB | 0.87 MB |
| `C-hybrid.pdf` | 1.09 MB | 0.87 MB |

## C. Side-by-side images

* `output/compare/{full,sparse}-NN-*.jpg`: each page in all four designs, rendered with PDFium.
* `output/closeups/full-*.png`: 2× zoom of small labels, dense tables, secondary text, chips.
* `output/device/`: simulated phone, tablet and laptop views, plus greyscale print.

---

## D. Professional assessment

### Measured evidence (six representative pages)

| | Baseline | A Refined Dark | B Prof. Light | C Hybrid |
|---|---|---|---|---|
| Text items passing WCAG (full / sparse) | 93.9% / 86.4% | **100% / 100%** | **100% / 100%** | **100% / 100%** |
| Weakest text contrast | 1.32 : 1 | 7.08 : 1 | 4.78 : 1 | 4.95 : 1 |
| Median contrast, small text | 7.4 : 1 | 12.8 : 1 | 7.2 : 1 | 12.2 : 1 |
| 10th-percentile contrast, small text (sparse) | 3.1 : 1 | 7.4 : 1 | 5.9 : 1 | 5.9 : 1 |
| Straight lines drawn (of 41 requested) | 41 (37 below 15% alpha) | 4 | 4 | 4 |
| Toner coverage, printed (mean per page) | 90.5% | 90.4% | **5.3%** | 32.9% |
| Greyscale separation, "for" green vs "against" red text | 1.54 : 1 | 1.40 : 1 | 1.10 : 1 | 1.10 : 1 |
| JPEG error inside text boxes (lower is better) | 7.6 | 6.8 | 7.3 | ≈7.2 |
| Six-page PDF size | 1.04 MB | +4.2% | +3.5% | +3.9% |

Over all 30 pages, A and B each leave **4 failing items**. All 4 are labels on the zone heat-map,
inside a pitch drawing, which is deliberately left unchanged (the baseline has the same 4).

### Scores (/10)

Scores are judgement, informed by the measurements above. Phone scores are capped for every
design: the smallest text is 13 px on a 1920 px canvas, which is **3.5 CSS px tall on a phone at
fit-to-width**. No colour scheme fixes that. Only zooming in, or a page-geometry change, does.

| | Baseline | A | B | C |
|---|---|---|---|---|
| Phone readability | 4 | 6 | 6 | 6 |
| Laptop readability | 4 | 7 | 8 | 8 |
| Text clarity | 5 | 7 | 7 | 7 |
| Visual hierarchy | 6 | 7 | 7 | 8 |
| Professional appearance | 5 | 7 | 8 | 8 |
| PáircVision brand identity | 8 | 9 | 6 | 8 |
| Printing suitability | 2 | 2 | 8 | 7 |
| Information density | 7 | 7 | 7 | 7 |
| **Total /80** | **41** | **52** | **57** | **59** |

* **Information density is the same** in all four, because content and layout are identical by
  design. On sparse pages (`compare/sparse-04-*`, about 85% empty) the emptiness is a layout
  matter that no colour scheme fixes.
* **Greyscale:** B and C lose the green/red distinction (1.1 : 1). Meaning is still carried by
  words and signs: every swing-timeline line names the team, and nets carry +/−. So nothing relies
  on colour alone, but a greyscale print looks flatter.

### Recommendation (the decision is the owner's)

**Option C — Hybrid Professional** scores highest. It keeps the navy identity where it does
branding work (cover, chapter pages). It gives the analytical pages the light treatment, which
reads best on a laptop and costs about a third of the toner. If printing is rare, **A** is the
lowest-risk step: same identity, every text item passing, and the grid lines gone.

Independent of the theme, and worth deciding separately:
1. **Fix the 1.257× stretch.** Draw the canvas at A4 proportions (e.g. 1920 × 1358), or letterbox
   it. This is a layout change for all page builders.
2. **Encoding.** Use JPEG 0.92 with 4:4:4 colour, or PNG for text-heavy pages. File size would
   need measuring, and Android memory would need checking before any change.
3. **Vector text** (jsPDF text) is the only route to truly sharp, printable text. It is a much
   larger rewrite.

---

## E. Engineering assessment

### Statistical integrity: **no differences**

On every one of the 30 pages, for both fixtures, the text drawn by each theme was compared with
the baseline. Strings, order, x/y positions, font sizes and numeric tokens are **identical**.
There are no new text overlaps. The baseline harness's 30 page images are **byte-identical** to
the Event Stats laboratory's own export of the same match.

### Guardian results (run on this branch, in this session)

| Check | Result |
|---|---|
| Unit tests (`vitest run`) | 279 files, **3,944 / 3,944 passed** |
| Guard self-tests | 20 / 20 |
| Guardian workflow structure | passed |
| Test-integrity guard | 3,944 executed (baseline 3,944), 0 failures, 0 review required |
| TypeScript known-errors baseline | 0 new, 0 resolved-but-listed, 0 added |
| Engine lab: reproducibility / lab types / ledgers / verifier | 65/65 · 0 lab errors · **GREEN 6,490/6,490** |
| Browser laboratory (matches A–F, offline, persistence, constructed) | **PASS** |
| Export Consistency Audit | **GREEN — 1,626 / 1,626 checks**, 0 unclassified, 0 stale |
| Production build | OK |

No test expectations were changed.

### Export performance (full 30-page report, headless desktop Chromium, 3 runs each, no capture)

| | Median | Runs (ms) | JS heap peak |
|---|---|---|---|
| Baseline | 1,273 ms | 1278 · 1256 · 1273 | 15.8 MB |
| A Refined Dark | 1,225 ms | 1178 · 1225 · 1274 | 16.1 MB |
| B Professional Light | 1,246 ms | 1208 · 1269 · 1246 | 16.1 MB |

No measurable difference (within run-to-run noise). Times are desktop-class; an Android phone will be slower in absolute terms for all designs alike.

The theme layer adds colour lookups per draw call and no canvases, so canvas memory (the dominant
Android cost: 8.3 MB per 1920 × 1080 page canvas) is unchanged. Full-report size changes by
+2% (A) and +3% (B). **Device testing was simulated** (rendered at device pixel sizes). No
physical phone, tablet, Edge on Windows, or printer was used. The owner's device test is the next step.

### Known limitations

* Themes are applied by colour remapping at draw time. That is ideal for a fair trial but is not
  how production should do it.
* A few colour decisions are rules-based (by hue family and lightness), not hand-tuned per page.
  Pages outside the six were exported and checked for integrity and contrast, but not reviewed by eye.
* Option C is assembled from two runs. A production version would choose the palette per page.
* The 0.45 px outline on small text is a rendering trick to add definition without changing
  layout. Switching to Roboto Medium was tried first and rejected: it widened short labels by up to 17 px.
* Simulated device views are not a substitute for real devices.

### Estimated effort to apply to the full report

The renderer (`src/stats/reviewPdfExport.ts`, 14k lines, 42 page builders) has **1,162 colour
literals (98 distinct)**. Several cards in `src/stats/*Card.ts` share them.

| Option | Work | Estimate |
|---|---|---|
| A Refined Dark | Introduce a palette-token module and replace literals; remove panel tints and hairlines; small-text definition; review all 30 pages × 4 sports; Guardian/export-audit run | 3–4 days |
| B Professional Light | As A, plus pitch-frame and badge adjustments for light pages, and HT/FT snapshot alignment if they must match | 5–7 days |
| C Hybrid | As B, plus a per-page palette switch (cover, how-to-read and chapter pages dark) | 5–7 days |
| + aspect-ratio fix | Re-lay out every page builder for an A4-proportioned canvas | +5–8 days |

Guardian's Export Consistency Audit compares exported **PNG** images, not the Full Review PDF
pixels, and the browser lab checks PDF **text**. A theme change should therefore not change
Guardian expectations. This needs confirming on the real change.
