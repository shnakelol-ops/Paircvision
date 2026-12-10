# Goal View Player Mode — Phase A0.2 report (isolated prototype only)

Status: investigation. **No production files changed**, no dependencies added, nothing merged. Stops at the owner approval gate.
Honesty labels: **[M]** measured here, **[E]** estimate, **[A]** artistic/prototype output, **[W]** working code. All timings were taken on headless Chromium with software GL (SwiftShader) — **frame timings are not valid and are not quoted**. No Samsung/real-device claims are made.

## 1. Deliverables (individual full-resolution JPGs, phone-reviewable)
`lab/goal-view-sprites/out/a02/final/` — identical player arrangement and (invented demo) kits in every image. Portrait = 1080×1920, landscape = 1920×1080 (CSS 540×960 / 960×540 at DPR 2). Every image carries "Players enlarged ×2.0 for clarity".

| Mock-up | Files |
|---|---|
| **A – clean semi-realistic, no labels** | `A1_behind`, `A2_diag`, `A3_elevbehind`, `A4_half`, `A5_full` (the five cameras) |
| **B – tactical + refined number overlays** | `B1…B5_*_n3` (auto), plus `Bx_{behind,full,half}_{n1,n2}` (floating number / compact badge) |
| **C – premium elevated diagonal** | `C1_hero_diag` (clean), `C2_hero_diag_n1`, `C3_hero_elevbehind` |

Comparisons: `out/a02/cmp/` (`cmp_scale_*.jpg` ×2.0 vs ×2.4, `cmp_frames*.jpg` 128/192/256, metrics.json). Memory/export probe: `out/a02/mem.json`.

## 2. Model refinement [A]
Procedural model (three.js bake, unchanged approach): knees bent (hip lowered, ~25° flex), forward lean with head compensated, relaxed shoulders/arms with elbow bend, outfield hands rebuilt (palm + curled fingers + thumb, larger gloves for GK), softer shadow (separate shadow pass, blurred + contact blob). Hands/fingers are **not legible at ×2.0 tactical sizes (15–40 px tall players)**; face detail likewise. Verdict: good enough for tactical presentation, would not survive a close-up marketing shot.

**Authored-model option (not tested):** web search did not confirm any CC0 football-player GLB (Quaternius/Kenney lists not reached; CGTrader/itch listings are paid or licence-unstated). Mixamo: forum reports say commercial use is allowed and 2D renders are OK, but that is **not** an official ruling and the Mixamo additional terms contain AI/ML restrictions — read the PDF/ask counsel. Recommendation: no purchase now; if the owner wants more realism, commission or buy **one** licensed rigged body, bake it with the existing pipeline (bake is model-agnostic). Verify every licence before use. [E] cost unknown — needs quotes.

## 3. Cameras (production `createGoalViewProjection`, unmodified, + uniform zoom/offset wrapper)
Wrapper only scales/translates (feet stay on the true projected ground points; pitch geometry untouched). Pitch texture now extends as turf instead of fading to black, to cut empty background.

| Camera | Screen | Median player height ×2.0 [M] | Elevation bins used |
|---|---|---|---|
| Behind goals (h22, behind 40, aim 30) | land. | 39 px | 10°, 25° |
| Elevated diagonal sideline (yaw −34°, el 26°) | land. | 30 px | 25°, 40° |
| Elevated behind goals (el 46°) | port. | 15.6 px | 40°, 60° |
| Half-pitch | port. | 18 px | 25–60° |
| Full-pitch | port. | 18.9 px | 25–60° |

Finding: **portrait full-pitch is inherently small** (≈16–24 px). Landscape/behind/diagonal are where the visual upgrade shines. Residual elevation snapping error median 1.9–5.2° [M]; add a 5th elevation bin (≈50°) if portrait cameras ship.

## 4. Player scale [M]
Foot pixel positions identical at ×2.0 and ×2.4 for all 30 players, 3 cameras (max diff 0.000 px) — players stay grounded at the correct coordinates; framing was held identical (`fits=2`). Median heights ×2.0→×2.4: behind 39.8→47.7, diagonal 30→36, full 18.9→22.7 px. ×2.4 starts to overlap neighbours in dense groups and exaggerates physical size; ×2.0 recommended default. A size control (×1.5/2.0/2.4) is a **view-only parameter** (session/UI preference); it never touches board data, so saved-board formats are unaffected. Exports must carry the "enlarged" note (implemented, toggle `disc`).

## 5. Number overlays [W]
N1 floating outlined number; N2 compact team-colour badge (≈11 px tall vs 15 px before); N3 automatic by projected height (<13 px hidden, <34 px compact badge, <62 px floating number, larger = none). Greedy collision placement (above → raised → left/right shifted) avoiding other labels and other players' bodies; **player positions never moved**; label hidden if no free spot. Results [M] (30 players): N1/N2 30 shown everywhere (6–7 nudged); N3 behind 25 shown / 5 hidden by size; diagonal 1 hidden by collision; full/half 30 shown. Clean mode = labels off (A set). Jersey numbers on the kit itself remain.

## 6. Performance & memory
Frame size, same field coverage per frame (`ppm = frame/2.56`):

| Frame | Shipped PNG (outfield + GK beauty) | WebP | Decoded sheet (8×8) | CPU-composite JS heap (30 players) [M] | CPU composite ms/frame [M, software] |
|---|---|---|---|---|---|
| 256 | 2.56 MB | 0.64 MB | 16.8 MB | 90 MB | 3.2 |
| 192 | 1.61 MB | 0.46 MB | 9.4 MB | 56 MB | 2.3 |
| 128 | 0.84 MB | 0.28 MB | 4.2 MB | 31 MB | 1.3 |

Masks add ~0.2 MB PNG each. Visual: 128 px is visibly soft in close crops; **192 px is visually near-identical to 256 at ×2.0** (magnification <1 everywhere) — `cmp_frames_zoom.jpg`. Recommendation: 192 px.

**GPU tint (custom Pixi mesh shader) [W]**: matches the CPU composite (mean abs diff 0.11–0.20/255; 0.15–0.26 % of pixels differ by >24, edge pixels from nearest-sampled masks). No per-sprite composites, no per-variant texture cache (5 textures instead of 30+), JS heap 11 MB vs 31–90 MB. **Caveat [E]:** raw decoded texture memory moves to the GPU/browser image cache and is *not* captured by JS heap: 5 sheets × (8F)²×4 B = 84 / 47 / 21 MB at 256/192/128 (+≈33 % mipmaps on beauty). Trimming each frame to its alpha bounding box (measured mean 35 % of the frame, max 41–47 %) would cut that to ≈ 29 / 16 / 7 MB [E] — **the main route to getting under the 100 MB concern**, plus lazy loading per elevation (a camera uses only 2–3 of 4 elevations → 25–50 % fewer frames) and loading only the kit-pattern masks in use. Mask minification aliasing is the GPU path's weak point; production fix = coverage-weight masks (not built).
Release/reload [M]: CPU path releases 20–80 MB of JS heap on `destroy`; GPU path textures destroyed cleanly. Export [M]: 8 consecutive exports byte-identical (all 6 configs); export after forced WebGL context loss + restore produced an image (SwiftShader only; pixel-equality after restore not verified; releasing source images before a restore would break re-upload — keep sources until context-restored or re-fetch). Offline [E, not tested in a real service worker]: assets are PNG/WebP so the Workbox `globPatterns` must be extended (currently js/css/html/svg/json/webmanifest/woff2) — ~1–1.5 MB WebP total at 192 px; or lazy-fetch on first Player Mode use and cache. **Device evidence for memory/frame time is still required on a real Samsung before any acceptance.**

## 7. Minimum viable scope & estimate [E]
Integration facts read from the repo: players are Pixi tokens in `tokenLayer`; the lens already depth-sorts and billboards them in an offscreen pass (`createGoalViewLens.ts` ~L460–510), export uses `renderer.extract`. Unknowns to resolve in V1 spike: how token **facing** is exposed (prototype faces the ball; if no heading exists, V1 must derive facing without changing board formats) and team/jersey data per token.

**Essential V1:** Classic | Player Mode selector (UI pref, flag-gated, existing `VITE_GOAL_VIEW_PUBLIC` kill switch, fallback to Classic/Top-Down); static full-body sprites at existing coordinates; team colours + kit numbers; existing camera controls; **one** improved presentation camera; image export parity; asset trim/atlas + lazy load + precache; tests.
**Optional (priced separately):** float/badge labels with collision (+3–4 d), size control (+2 d), extra camera presets (+2–3 d each), GK variants beyond one, additional kit patterns (+2 d), authored-model swap (external), extra elevation bin (+1 d).
**Excluded:** animation, advanced lighting, pose editing, customisation.

| Work item | Days [E] |
|---|---|
| Finalise bake, trim/atlas, WebP, licence note | 4 |
| Player layer in lens (GPU tint, frame select, depth sort, Classic parity) | 7 |
| Mode selector, persistence, flag, fallback | 3 |
| One presentation camera + framing | 3 |
| Export parity, precache/offline | 3 |
| Tests & regression (frame/projection unit tests, Classic pixel parity, Top-Down byte-identical, fallback, context loss, export) | 6 |
| Real-device matrix (Samsung low/mid/high), memory evidence | 5 |
| Review/buffer (~15 %) | 4 |
| **Total** | **≈ 35 working days ≈ 5–7 weeks** |

Reassessment: the 5–7 week range **stands** for a safe V1 incl. testing and devices; the savings from dropping animation/lighting were already excluded in the sprite estimate. Going lower means cutting tests or device evidence, which I have not done. three.js remains a documented long-term alternative (8–13 weeks, estimate from A0).

## 8. Limitations
Demo kits/colours are invented. Procedural model is a placeholder-quality body; hero images are the ceiling of this model, not of the approach. Software-GL environment; no real-device data. Authored-asset licence terms unverified.

## 9. Questions for the owner
1. Is 192 px frames + GPU tint + trimmed atlas acceptable to take into a device-evidence spike before committing?
2. Default ×2.0 confirmed; is a ×1.5/2.0/2.4 control wanted in V1 or later?
3. Portrait full-pitch players are small (~16–24 px): accept, or prioritise landscape/half-pitch for Player Mode?
4. Should we obtain quotes for one licensed authored model, or proceed with the procedural body?
5. How should player facing be derived if tokens carry no heading?
