# Stage 6 — Tactical Player final player legibility polish

Status: ready for owner visual approval on the private preview. Nothing merged or released. Numbers are headless SwiftShader **[M]**; they are not real-device GPU acceptance.

## 1. Audit of the current (Stage 5) effective scale
Rendered scale = `(pxPerM / ppm) × matrix scale × heightFactor`, with `pxPerM` from the projected ground at each player (this is the perspective), then a viewport clamp of 30% of canvas height (`MAX_SPRITE_VIEWPORT_FRACTION`). The only camera compensation is the per-preset matrix; nothing depends on yaw or tilt.
- The clamp never engaged: 0 capped sprites in every run, largest figure 39 px on a 390 px-high canvas (10%), against a 117 px cap.
- Body height is measured as head-top to foot (a dev-only hook in the layer; compiled out of builds), so labels and shadows are excluded.
- Stage 5 Normal body height, median [M]: phone portrait 16.1 / 16.4 / 15.5 px (Near / Balanced / Wide), phone landscape 14.5 / 16.2 / 17.8 px. Small was 11–14 px.
- **Large was only 1.15× Normal** (18.6 vs 16.1 px, Near, portrait) — a real but weak step.

## 2. Matrix tested and chosen
Owner's experimental matrix (B) gave 1.30–1.53× (Small), 1.34–1.41× (Normal), 1.50–1.53× (Large). Normal fell just under the 40% target, so the final values are nudged up:

| Size | Near | Balanced | Wide |
|---|---|---|---|
| Small | 2.7 | 3.1 | 3.6 |
| Normal | 3.7 | 4.2 | 4.7 |
| Large | 4.6 | 5.2 | 5.7 |

Phone-portrait body height, full 15 v 15 [M] (current → final):

| | Near | Balanced | Wide |
|---|---|---|---|
| Small | 12.4 → 16.7 (1.35×) | 13.0 → 17.5 (1.35×) | 12.6 → 17.5 (1.39×) |
| Normal | 16.1 → 22.9 (1.42×) | 16.4 → 23.8 (1.45×) | 15.5 → 22.8 (1.47×) |
| Large | 18.6 → 28.5 (1.53×) | 18.7 → 29.4 (1.57×) | 17.5 → 27.6 (1.58×) |

Phone landscape Normal: 14.5 → 20.6 / 16.2 → 23.4 / 17.8 → 26.2 px (1.42–1.47×). Diagonal and Elevated views scale by the same factors (1.42–1.47× Normal). Large now sits 1.21–1.25× above Normal and Normal 1.3–1.4× above Small, so Large is a meaningful step.
Largest foreground figure (Large, full 30): 36 px portrait, 39 px landscape; 0 sprites clamped.

## 3. Smooth transitions
The scale used to be picked by the nearest distance preset, so a camera mid-way between presets would jump at the midpoint. With larger step sizes that would be visible, so the scale is now linearly interpolated by the camera crop (unit-tested: no step >0.1 per 0.5 crop unit; exact preset values at the presets). It still depends only on distance framing, never on rotation or tilt. Orbit probe, Large size, 24 samples per run [M]: largest body-height change between samples 0.27–0.34 px at Near, Balanced and Wide in portrait and landscape; the median stays within about 1 px across a sweep (the variation is the pre-existing yaw-dependent pose frame, not scale).

## 4. Acceptance checks
- **Scenarios** (full 15 v 15, kickout pods, defensive block, 5v4 training; portrait and landscape; Near, Balanced, Wide, Elevated; default and diagonal): sheets in `stage6/sheets/`, data in `stage6/data/`. Bodies read clearly larger; kit colours and body orientation are easier to distinguish.
- **Crowding:** defensive block and training show 0 heavily overlapping players at every distance. The deliberately packed kickout pods (3 pods of 6 within a few metres) reach 23 of 30 heavily overlapping at every distance; before, Near was 14, Balanced 21, Wide 23. This is the main trade-off, and the pods are still individually readable in the Near sheet.
- **Labels:** unchanged size (11.4 px tall); relative to the body they are now about half the figure rather than two-thirds, and they stay above the head.
- **Attached ball:** the ball scales with the player (about a third of figure height) and stays clearly visible next to the carrier; the ball-attachment check (authoritative ball unchanged) passes.
- **Ground anchoring:** foot point equals the projected authoritative position to 0.0000 px and is always inside the sprite bounds for every sample in the orbit probe. Authoritative positions, Free Ball and movement timing are not touched.
- **Playback:** the lifecycle runs (102 switches Classic, 104 switches Tactical Player, including switching during playback) pass with no heap growth or leaks.
- **Regression:** Vitest 323 files / 4473 tests pass; TS baseline 0 new; guard self-tests 20/20; builds: preview branch 67 precache entries (feature present), production 42 (absent). Browser: lifecycle, lifecycle-tp, parity, parity2, exports/recording and ball-attachment all report zero failures.
- Camera framing, vertical shift, menu and the viewport clamp are unchanged.

## 5. Evidence
`stage6/sheets/{portrait,landscape}_{full30|kickout-pods}_{near,balanced,wide}_{default,diagonal,elevated}.png` — current (left) vs enlarged (right), identical boards, cameras and viewports (390×844 and 844×390, Normal size). Scripts: `stage3/legibility-exp-tp.mjs`, `stage3/legibility-probe-tp.mjs`.

## 6. For the owner's Samsung
Judge whether Normal is now the right default, whether pods at Near are still readable, and whether Large feels too big. Values are one table (`tacticalPlayerFraming.ts`), so a tweak is a one-line change. The branch-gated preview line in `vite.config.ts` must be removed before any merge.
