# Telestration Phase 1 — Match Clipper integration (internal)

Status: **built, tested, awaiting your review. Not merged.** Branch `claude/inspiring-lamport-m2sx8j`. PR #444 stays parked. No production change. Evidence labels: [N] newly tested, [V] verified from code, [U] unknown (needs Samsung).

## What the coach gets
In Match Clipper, open a match video, scrub to a frame, tap **Telestrate this frame** (new button under the speed controls). The video pauses, the **actual decoded frame at its native resolution** is captured from the `<video>` (not a screenshot) and the accepted R4 editor opens full screen. **Export → Save PNG / Share** gives a clean annotated PNG at the video's own size, named `<video> mm-ss telestration.png`. ✕ returns to the same paused position with the clip selection and project untouched.

## Architecture (answers "no two copies of the engine")
```
src/internal-telestration/
  engine/   core.ts  compose.ts  scene.ts  types.ts     typed, DOM-free except the compositor's canvases
  editor/   editor.ts  skeleton.ts  telestration.css     R4 editor as mountTelestrationEditor(host, opts)
  frame-capture.ts  drafts.ts  TelestrationOverlay.tsx   Match Clipper glue (lazy-loaded chunk, 96 KB / 33 KB gz)
```
- **One maintained engine:** `src/internal-telestration/engine`. `public/telebench/` is now the **frozen R4 reference** (the owner-accepted artefact, SHA `d33d8b70`). It is not edited. A golden parity test proves the two render identically, so drift is detected, not assumed.
- The engine is a mechanical port of R4's `core.js` / `compose.js`, **rendering code unchanged**; `pipe.js` (MediaPipe detection, chroma-key mask) is **not ported**. Only the model-free horizon estimate (`scene.ts`) is.
- Types: public surface (`Doc`, `Item`, `Pt`, `MaskProvider`, `MaskResult`, editor options/handle) is fully typed; internal drawing/pointer code is annotated `any` where R4's dense code was ported verbatim, to avoid changing behaviour. Tightening those is a later refactor. `tsc` strict passes for all new files.
- Match Clipper change: **10 added lines** in `MatchClipperScreen.tsx` (lazy import, one state flag, one button, one conditional render). No changes to clip export, trimming, storage, montage, audio, Tactical Slate/Play/Goal View/Player, or `package.json` (no new dependencies).
- Editor CSS is scoped under `.tele-root` (no leakage into Match Clipper). Listeners use an `AbortController`; `destroy()` cancels timers and frames.

## Results [N]
| Suite | Result |
|---|---|
| Existing 114 R4 regression checks, frozen benchmark (portrait 57 + landscape 57) | **114 / 114** |
| Same 114 checks run against the integrated editor in Match Clipper | **114 / 114** |
| Pixel parity, TypeScript engine vs frozen R4, 28 scenes (every graphic, 3 presets × 3 spotlight modes, both styles, plane + screen space) | **31 / 31 byte-identical** |
| Integration (Playwright; portrait 47 + landscape 43) | **90 / 90** |
| Vitest, new (frame capture, drafts, engine geometry, overlay flows, Match Clipper wiring) | **31 / 31** |
| Vitest, entire repository | **356 files, 4,758 tests, all pass** |
| `tsc -b` for new/changed files; `vite build` | clean (pre-existing type errors in unrelated files are untouched) |

Integration covers: native-resolution capture (640×360, 360×640 portrait, 3840×2160), correct frame (closer to t=1.00 than 0.96/1.04 s against independent ffmpeg decodes), no player chrome in the frame, tap→data→exported-pixel coordinates on the real frame, clean export (identical to a render with handles/sheets hidden; PNG header size = video size), keep-editing / keep-draft / discard / restore, browser Back interception, reload guard, return to the exact time/paused/speed/volume/source with clips and marks unchanged, playback + audio still work, feature walk-through through the real toolbar (styles, markers, spotlight presets, arrows, zones, connections, colour, undo/redo), rotation keeps annotation position, portrait and 4K video.

Defects found and fixed by these tests during the work: the leave-page guard never armed (dirty state wasn't polled), a Phase-1 spotlight tip referenced the removed Mask button (null error), and the dirty flag counted an id counter (prompted after deleting everything).

## Measurements (desktop Chromium, not the Samsung) [N]
4K: tap to editor 0.85–0.93 s; full-resolution export compose 0.15–0.26 s. Samsung figures are **[U]**: see the acceptance checklist.

## Known limitations
1. **No player masking.** Spotlight light and graphics fall over players. A soft clear zone (R4's protect-box) limits this for spotlights, but the polished "light behind the player" look needs Phase 3. Segmentation weaknesses: see `R5-hexagon-and-segmentation-review.md`.
2. Phase 1 menu has no Open/Crop/Mask/Show mask/QA/Brush/Benchmark (they belong to the benchmark harness or to Phase 3). Added: ✕ close button. The strip shows ✕ ☰ ↶ ↷ … Export.
3. Frames above 3840 px on the long edge are scaled down once (reported by `loadFrame`; a notice appears). Memory on low-end phones for 4K work is **[U]** until measured.
4. Drafts live in memory only: lost on reload. The reload warning covers unsaved annotations. JSON persistence into clip metadata is a later, additive step.
5. One frame at a time; no video or freeze-frame output; no tracking.
6. Chromium can't play H.264 in the test browser, so tests use VP9/WebM. Match Clipper's own MP4 path is unchanged; the Samsung run should use real MP4s (check an H.264 and an HEVC file if you have one).
7. Share uses the Web Share API with files; where it isn't available the Share button is hidden and Save PNG remains.
8. The frozen benchmark still exists in `public/telebench/` (deployed). Retire it whenever you wish.
9. The 4K video fixture was 2 fps; real-time decode behaviour of 4K H.264 on the Samsung is **[U]**.

## Internal preview
Commit `13150066`, deployed as `https://paircvision-ecv2yvtgo-shnakelol-pitchisde.vercel.app/internal/match-clipper` (Vercel login required; I could not open it from this environment, so the Samsung run is its first real-device check). The route is the existing internal Match Clipper; nothing is public and nothing is merged.

## Phase 3 hooks
See `PHASE3-MASKING-INTEGRATION-POINTS.md` (contract, ten integration points, source to port, gates).
