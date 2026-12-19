# Plan: integrating the accepted telestration engine into Match Clipper

**Proposal only. Nothing here is started. No merge or production change without owner approval. PR #444 stays parked.**
Scope guard: no new drawing tools, no automatic tracking, no interface redesign. The R4 interaction, graphics and layout are ported as accepted.

## 1. Smallest useful release (Phase 1 target)
In Match Clipper, pause the video, tap **Annotate**, edit the frame exactly as in R4 (zoom first, then place), and **export a PNG still** (footage-sized, no chrome). Nothing is added to the video yet. Internal only, under `/internal/*`.

## 2. Module boundary
- New `src/internal-telestration/` (TypeScript), imported only by Match Clipper. No edits to Tactical Slate / Play / Goal View / Player.
- Port `core.js` (pure geometry: homography, ring ellipse, drawing, hit layout, handles) to typed modules with **no DOM and no React**. Keep the projection-callback design. Port `compose.js` (spotlight/mask compositing) next to it. `app.js` UI becomes a React overlay that calls these modules; styling reuses the R4 CSS values.
- Document model stays footage-normalised/plane coordinates (zoom is a view transform), serialised as plain JSON.
- The benchmark in `public/telebench/` remains the visual reference and golden source until parity is shown.

## 3. Frame capture and data flow
1. `<video className="mc-video">` paused → draw the current frame to a canvas at native resolution (cap longest edge like the benchmark's `maxEdge`; test on Samsung).
2. Frame canvas → engine "work" canvas; crop step is not needed (the video frame is the footage).
3. Export: engine `exportPNG` → Blob → existing share/save path (`clip-share.ts`).
4. Storage: annotation JSON + frame time attached to the clip metadata, consistent with `ClipSelection`/`ClipProject` (metadata only; no media stored). Add fields additively; old clips unaffected.
5. Seek accuracy: use the video's decoded frame time; record `t` so the same frame can be re-opened.

## 4. Later phases
- **Phase 2: freeze-frame in the exported clip.** Insert the annotated still as N frames via `clip-export.ts` / `montage-export.ts` (Mediabunny `VideoSampleSource`, H.264) using `FrameSequencer` for monotonic timestamps. Audio copy path must keep A/V sync across the insertion; needs a prototype on Samsung hardware encode.
- **Phase 3: player detection + masking.** Port `pipe.js` (MediaPipe tasks-vision, EfficientDet-Lite0 tiled detection, grass-chroma gate). Lazy-load like `MontageMode`; wasm/model cached. Gated on licence sign-off (see §6). Adopt the segmentation fixes from the R5 report first (thirds QA, kit-aware key, legs heuristic).
- Moving annotations through time (tracking) is explicitly out of scope.

## 5. Tests
- Vitest: port geometry tests (homography round-trip, ring ellipse, footage-normalised invariance under zoom/pan, hit layout, handle ratios).
- Playwright (already a devDependency): port `tests/telebench/regression.cjs` (T1–T9, L) against the real Match Clipper screen with a synthetic video fixture; add pixel-golden exports for each graphic and the three spotlight presets, compared against benchmark output with a small tolerance.
- Samsung device checklist per phase (performance, zoom feel, memory, thermal).

## 6. Risks and open items
| Risk | Mitigation |
|---|---|
| COCO / model licence unresolved [U] | Owner/legal sign-off before Phase 3; Phase 1–2 need no model |
| Samsung performance (frame canvas, 0.7–0.9 s tiled detection desktop; mobile figures [U]) | measure early in Phase 1; fall back to single pass or brush-only |
| Segmentation weaknesses (small players, green kit, legs) | R5 report fixes; brush fallback kept |
| Video decoder frame accuracy | record frame time; verify with fixture |
| Freeze-frame encode on Android | prototype before committing to Phase 2 |
| Bundle size | lazy-load the engine and model |
| Visual drift from R4 | golden-export tests; owner approves visuals |

## 7. Phases and rough effort (one engineer, estimates only [A])
| Phase | Deliverable | Effort |
|---|---|---|
| 0 | Owner approval of this plan; licence decision; Samsung baseline timings | owner |
| 1 | Annotate paused frame → PNG; geometry port; tests | ~2–3 weeks |
| 2 | Freeze-frame in exported clip | ~1–2 weeks (+ device prototype) |
| 3 | Detection + masking | ~2–3 weeks after licence sign-off |
Each phase ships behind `/internal/*`, on a new branch from main, with its own PR for owner review. No phase starts without explicit approval.
