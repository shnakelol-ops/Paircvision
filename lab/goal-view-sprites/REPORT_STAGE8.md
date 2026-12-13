# Stage 8 — Final size calibration

Status: ready for owner approval on the private Samsung preview. Nothing merged or released. Measurements are headless SwiftShader **[M]** (not real-device GPU acceptance).

## Change
Only the scale table in `tacticalPlayerFraming.ts` changed. Camera compensation, viewport clamp, ground anchoring, models, goalkeeper facing, ball positioning, framing, themes, shadows, labels, arrows, menus and playback are untouched. The previous oversized Large no longer exists; the three sizes keep their ids (`small` / `normal` / `large`), so saved preferences map onto the new sizes (a saved Large now shows the previous Normal size; Normal stays the default).

| Scale (Near / Balanced / Wide) | Previous | New |
|---|---|---|
| Small | 2.7 / 3.1 / 3.6 | **2.7 / 3.1 / 3.6** (unchanged) |
| Normal | 3.7 / 4.2 / 4.7 | **3.2 / 3.65 / 4.15** = Small + 50% of (Normal − Small) |
| Large | 4.0 / 4.55 / 5.0 | **3.7 / 4.2 / 4.7** = previous Normal |

Sprite scale depends only on this table (interpolated by camera crop; Elevated and rotation do not change it) and the viewport clamp never engaged (0 clamped sprites in every run), so rendered body height follows the table linearly. No extra percentage change was applied.

## Verification [M]
Median body height (head-top to foot, labels and shadows excluded), full 15 v 15, identical board / camera / viewport, previous build (`f822fb0`) versus new build:

| View | Prev S / N / L | New S / N / L | New S = prev S | New L = prev N | New N − midpoint |
|---|---|---|---|---|---|
| Portrait Near | 16.73 / 22.92 / 24.78 | 16.73 / 19.83 / 22.92 | yes | yes | 0.00 |
| Portrait Balanced | 17.54 / 23.76 / 25.74 | 17.54 / 20.65 / 23.76 | yes | yes | 0.00 |
| Portrait Wide | 17.45 / 22.79 / 24.24 | 17.45 / 20.12 / 22.79 | yes | yes | 0.00 |
| Portrait Elevated | 14.72 / 20.18 / 21.81 | 14.72 / 17.45 / 20.18 | yes | yes | 0.00 |
| Landscape Near | 15.06 / 20.64 / 22.31 | 15.06 / 17.85 / 20.64 | yes | yes | 0.00 |
| Landscape Balanced | 17.29 / 23.43 / 25.38 | 17.29 / 20.36 / 23.43 | yes | yes | 0.00 |
| Landscape Wide | 20.08 / 26.21 / 27.89 | 20.08 / 23.15 / 26.21 | yes | yes | 0.00 |
| Landscape Elevated | 13.25 / 18.16 / 19.64 | 13.25 / 15.71 / 18.16 | yes | yes | +0.01 |

Visual identity: new Small versus previous Small, and new Large versus previous Normal, differ in **0.0%** of pixels (threshold 24/255) in all eight views. Rotation sweep (16 samples per size): the Normal/Large ratio stays 0.865 (portrait) and 0.856–0.877 (landscape), Small/Large 0.73 / 0.72–0.74, and halfway(Small, Large)/Normal 1.00 / 0.99–1.01, i.e. the three sizes keep the same progression through camera rotation (the ±0.3 px sample-to-sample wobble is the pre-existing yaw-dependent pose frame, not scale). Playback is covered by the lifecycle / parity runs below; no playback or position code changed.

## Evidence
`stage8/sheets/sizes_{portrait,landscape}_{near,balanced,wide,elevated}.png` (top row: previous Small / Normal / Large; bottom row: new Small / Normal / Large), data in `stage8/data/`, script `stage3/sizes-tp.mjs`.

## Checks
- Vitest: 323 files / 4478 tests pass (the scale test now pins Small = previous Small, Large = previous Normal, Normal = exact midpoint at every preset and in-between crop).
- TypeScript baseline: 0 new errors; guard self-tests 20 / 20; no Guardian, baseline, workflow, CODEOWNERS or `lab/event-stats` changes; no tests removed or skipped.
- Builds: preview + this branch 67 precache entries (feature present); production 42 (absent).
- Browser (SwiftShader): lifecycle (102 switches), Tactical Player lifecycle (104 switches), parity, parity2 (saved data untouched, recording), exports: 0 failures.
