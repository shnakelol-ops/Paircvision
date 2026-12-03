# Full Review PDF — visual readability experiment

**Status: experiment for owner review. Not a production change, not for merging.**
No file under `src/` is changed. The production PDF renderer
(`src/stats/reviewPdfExport.ts`) runs unmodified; the trial themes are applied
from outside by a browser init script.

## How it works

```
saved match (fixtures/*.saved.json)
   │  tools/export-trial.mjs — Playwright, production build (vite preview)
   ▼
real app: Saved Matches → Review match → "Full Review PDF"
   │  browser/theme-layer.js (init script) wraps CanvasRenderingContext2D:
   │    • colour of each fillText / fill / stroke passed through the theme map
   │    • decorative hairlines and large faint panel tints optionally dropped
   │    • pitch drawings (anything inside a turf rectangle) never touched
   │    • every page canvas captured losslessly + a text / line ledger
   ▼
the PDF the app downloads (same jsPDF, same JPEG q0.88, same A4 geometry)
   │  tools/build-comparison.py
   ▼
output/: 6-page comparison PDFs, side-by-side images, close-ups, metrics.json
```

Because the page builders are untouched, every number, string, position and
font size is computed by production code. `build-comparison.py` proves it per
run: the text ledger of each theme is compared with the baseline on all 30
pages (strings, order, positions, font sizes, numeric tokens).

| Theme | What the layer does |
|---|---|
| `baseline` | Nothing (capture only). Its PDF page images are byte-identical to the Event Stats laboratory's own export of the same match. |
| `refined-dark` (Option A) | Navy kept. Primary text near-white, secondary `#cbd5e1`, faint `#94a3b8`; blue body text → white; cyan kept for headings; semantic colours kept (red lifted to `#fc8181`); hairlines (≤2px, alpha < 0.3) and faint panel backgrounds taller than 60px removed; row bands kept at ≤3.5% white; small regular text given a 0.45px same-colour outline (advance widths unchanged); alpha-dimmed rows drawn opaque in `#94a3b8`. |
| `professional-light` (Option B) | Page `#F8FAFC`, panels white, text `#0F172A` / `#475569` / `#52627a`; separators `#E2E8F0`; text colours deepened (green `#166534`, red `#B91C1C`, blue `#1E40AF`, cyan `#0E7490`, purple `#6D28D9`, amber `#92400E`, orange `#9A3412`); data fills (bars, markers) keep canonical colours; pitches unchanged. |
| Option C (Hybrid) | Assembled: cover and chapter pages from A, analytical pages from B. |

## Reproduce

```bash
npm ci && node node_modules/vite/bin/vite.js build
node node_modules/vite/bin/vite.js preview --port 5199 --strictPort &
sudo apt-get install -y fonts-roboto-unhinted        # Android canvas font, as the lab pins it
pip install pymupdf pypdfium2 pillow numpy
lab/pdf-readability/tools/run-trials.sh /tmp/pv-trials
python3 lab/pdf-readability/tools/build-comparison.py /tmp/pv-trials lab/pdf-readability/output
python3 lab/pdf-readability/tools/investigate-defects.py /tmp/pv-trials lab/pdf-readability/output
```

Fixtures: `match-A-full.saved.json` is the saved-match store the Event Stats
laboratory leaves after Golden Match A (football; goals, points, two-pointers,
wides, kickouts, turnovers, frees, 40 players). `match-A-sparse.saved.json`
keeps every 7th event of it (20 events) — `tools/make-sparse.py`.

See `REPORT.md` for findings, scores and the engineering assessment.
