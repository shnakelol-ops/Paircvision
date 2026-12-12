# Goal View Player Mode — Phase A0.3: interactive device-evidence spike

Isolated lab only. No production change, no merge, no dependency added, no animation, no paid asset. Labels: **[M]** measured, **[E]** estimate, **[N]** not measurable from a web page.
Source: `lab/goal-view-sprites/demo/` (`app.js`, `index.html`, `prep.py`, `build.sh`, tests `test*.mjs`, publishable folder `demo/site/`).

## 1. Demonstration
**URL:** https://claude.ai/artifact/TReABjz1yYsbEJ9aEQoLeY (private artifact: open it signed in to the owner's Claude account on the phone/tablet — open in Chrome or Samsung Internet, not an in-app preview with WebGL disabled. I cannot change sharing from here; if you want to hand it to someone else use Share on the artifact's claude.ai page.)
Download: ~1.2 MB total (app 0.56 MB + 24 atlases 0.6 MB) [M].

Contents: 30 full-body players, two teams, two contrasting GK kits; per-kit colour pickers (jersey / trim-band / shorts / socks / gloves / number); plain, band and hoops patterns; individual numbers 1–15; Player / Classic* / Split view; size ×1.5 / **×2.0 (default)** / ×2.4; numbers Off / On / Auto (On = badge or floating number, choose in Kits); production orbit gestures (one-finger drag = yaw/tilt, from `goalViewOrbitGesture.ts`), pinch zoom, wheel, ⟲⟳▲▼＋－ buttons, Reset; views Full / Half / Behind / Diagonal; Kit check (four big players, yaw/elevation/number sliders and colour swatches for judging colour accuracy and number readability); PNG export (shown in a viewer: long-press → save, because the artifact sandbox blocks download links); Diag panel; Hide UI. Landscape-first layout, portrait supported (re-fits on rotation).
*Classic\** is **an approximation** (flat upright tokens, stretched like production billboards) — the real production Classic renderer is not in the isolated lab. Real Classic parity stays a production test item.
Production maths reused unmodified: `createGoalViewProjection`, orbit clamp/gesture functions, `buildGoalGeometry`.

## 2. Facing
Production movement-board tokens carry **no heading** (`token-layer.ts`: "tokens remain upright", only viewport counter-rotation). Therefore: every player faces its team's attacking goal (Team A → far goal, Team B → near goal); goalkeepers face into play (same direction). Never derived from the camera. No saved-board field is read or written. Open item: if a future heading field is wanted, it must be additive and optional.

## 3. Asset pipeline (replaceable)
192 px frames baked from the existing procedural model; **trimmed** per frame (alpha bbox + 2 px) and packed into **per-elevation atlases** (`prep.py`): outfield 480×450–597, GK 512×455–597 px [M]; 24 atlases (beauty WebP + lossless mask PNG per pattern) = 603 KB total [M]. A manifest (`data/manifest.json`: frame rects + offsets, anchor, px-per-metre, elevations) is the only contract with the renderer, so a better authored model only has to be re-baked into the same layout (beauty RGBA + region/number-UV mask). GPU shader tints regions from masks, writes numbers from a per-team number atlas, per-vertex skin/hair/number cell; one shader per team/sheet/elevation/pattern. **Lazy**: only the nearest elevation (and the patterns in use) are fetched; unused textures are released after 15 s (toggle) or on demand.

## 4. Headless evidence (software GL — **timings are not device timings**) [M]
- Rendering: 30 players drawn in every view; no JS errors; pointer drag orbit works (yaw/elevation update, elevation clamped to production limit 20°).
- Texture lifecycle: all four views visited → 25 live textures (24 created); after auto-release → 15 live, 10 disposed; atlases still in use are never released. After a 15 s automated stress (camera sweep, size cycling, kit/pattern changes, preset switches, exports): 34 created / 36 disposed, live 13–15 — **no leak trend**. JS heap 11.9 → peak 21 → 8.5 MB (JS only).
- Estimated live texture memory [E]: 23.8 MB typical (pitch 7.4 MB + number atlases + ~10 atlases), 34.9 MB with all 24 atlases loaded, vs ≈100 MB decoded for the A0.2 CPU-composite path. Not a GPU measurement.
- Exports: 6 consecutive exports byte-identical (317 KB, 1200×630). Export after WebGL context loss + restore works.
- **Bug found and fixed:** after a context loss, Pixi `Text` objects (labels, caption) rendered blank/black. Canvas-backed textures that we own (pitch, number atlases, caption sprite) and image atlases recover; label texts are now rebuilt on `webglcontextrestored`, the caption is a canvas sprite. Production must treat any Pixi Text as non-recoverable after context loss.
- Emulator note: the artifact viewer emulator here has WebGL off, so the live artifact's WebGL view could not be checked in the real viewer; the page itself loads without CSP errors, and it shows an explicit "WebGL not available" message if the context cannot be created.

## 5. Diagnostics — how to use
Tap **Diag**. Colour code: green = measured, amber = estimate, red = not available.
Shows: rAF rate; interaction frame interval avg/p95; render CPU time avg/p95; render + GPU-sync time (turn on "GPU sync" — forces `gl.finish()`, this is the closest thing to real frame cost on a phone); time to first frame and to all 30 players (from navigation start); atlas loads count/avg; textures created/disposed/live; atlas dimensions and **estimated** texture memory per texture and total (w×h×4, +⅓ mip); JS heap used/limit (**JS only — not GPU or device memory**; hidden if the browser does not expose it); export durations/size; context lost/restored counts; GPU string, DPR, canvas px; visibility (background/foreground) log; JS errors. Buttons: GPU sync, Release unused now, Auto-release, Simulate context loss (then check nothing is black), DPR cap (1/1.5/2/3), **Run 40 s stress test**, **Copy report (JSON)** — paste the JSON into the chat and I will analyse it.
Suggested measurement run: open Diag → GPU sync on → Run 40 s stress test → Copy report; repeat at DPR cap 3 and 2; then Simulate context loss; then background the browser for 30 s and reopen and check the visibility log and that the view is intact.

## 6. Samsung acceptance checklist (tick on each device: phone / tablet)
Device & browser: ____ (Chrome / Samsung Internet), Android ____, portrait/landscape tested ☐/☐
1. ☐ **Initial loading** — page usable < ~5 s on mobile data; all 30 players appear; note time-to-all-players from Diag.
2. ☐ **Camera responsiveness** — one-finger drag orbit follows the finger with no stutter in all four views.
3. ☐ **Pinch-to-zoom** — smooth, no jumps when a second finger lands.
4. ☐ **Rotation** — 360° yaw; tilt clamps; players always upright, grounded on their spots, correct facing (backs to camera when behind own team).
5. ☐ **Player visibility** — players distinguishable in Full / Half / Behind / Diagonal at ×2.0 (note which views are too small).
6. ☐ **Jersey colour accuracy** — Kit check: compare sprite colours with the swatches under each player; note any shift (e.g. whites, dark navy).
7. ☐ **Number readability** — Kit check at yaw 180 and 0; Auto/On labels readable at arm's length in each view; no label clutter.
8. ☐ **Player size** — ×1.5 / ×2.0 / ×2.4 switch instantly; players stay on their spots.
9. ☐ **Patterns/kits** — change colours and plain/band/hoops live; no flicker or stale colours; Swap A/B works.
10. ☐ **Portrait ↔ landscape rotation** — view re-fits, no black screen, no layout break.
11. ☐ **Repeated exports** — 10 exports in a row; each completes; saved image matches the screen; note times in Diag.
12. ☐ **Backgrounding** — switch app away for 30 s and 5 min, reopen: view intact, context-loss count noted.
13. ☐ **Extended use** — 10 minutes of mixed use plus one 40 s stress test: no crash, black screen, browser reload, or heat/slow-down.
14. ☐ **Classic* vs Player vs Split** — comparison feels fair (remember Classic* is an approximation).
15. ☐ **Offline** — *cannot be tested here* (see below).
Cannot be tested in this isolated environment: offline/service-worker precache (the artifact sandbox blocks service workers), installed-app/TWA behaviour, file download via `<a download>` (blocked; export uses long-press save), real GPU/device memory (not exposed to web pages), thermal throttling over long sessions, Samsung-specific GPU driver quirks beyond what you observe, and parity with the real Classic renderer.

## 7. Updated technical findings
- The GPU-tint + trimmed per-elevation atlas design removes the ~100 MB CPU-composite footprint in principle (estimated 24–35 MB live in this scene, 603 KB shipped) and makes kit/pattern/number changes instant (uniform changes only). Real GPU/driver memory still unknown until your devices report.
- Frame cost is expected to be dominated by fill of ≤30 small quads + the perspective pitch mesh; I cannot quote device frame times from software GL.
- Elevation changes by orbit swap atlases lazily; there is a brief fallback to the nearest already-loaded elevation while a new atlas decodes (visible as a slight pose-angle error, not blank).
- Production orbit limits (tilt ≥20°) apply to gestures; the low "Behind goals" preset therefore jumps to ≥20° on first drag — a product decision for the real camera presets.
- Nearest-sampled masks can shimmer slightly at region edges under minification (seen as ≈0.2 % differing pixels vs the CPU composite in A0.2); coverage-weight masks are the production fix if devices show it.

## 8. Remaining risks
1. Unknown real-device GPU memory/frame time (primary risk; resolved only by your report).
2. Samsung/Android WebGL context loss when backgrounded — mitigated (atlases and canvases recover, texts rebuilt) but only emulated here.
3. Offline: PNG/WebP not in the current Workbox precache globs; ~0.6 MB to add; untested in a real service worker.
4. Number/jersey legibility at small portrait sizes (16–24 px players) — product decision on default presentation.
5. Facing: no heading data; "face attacking goal" may look stiff in non-standard setups.
6. Procedural body is placeholder quality at close range; pipeline is replaceable but a licensed/authored model is unpriced.
7. Mask shimmer/aliasing, elevation snapping (≤5° median) and yaw snapping (22.5° steps).
8. Classic* parity with the real renderer is unproven here.

## 9. Revised production implementation plan (conditional on your device evidence)
Gate 0 — you return device results (checklist + stress-test JSON). Proceed only if: loads <5 s, interaction ≥ ~50 fps (or p95 frame ≤ ~25 ms with GPU sync), no crash/black screen across background/rotation/exports, colours/numbers acceptable.
Phase 1 (≈1 wk): production-grade asset pipeline (committed bake scripts or checked-in assets, licence note, atlas format versioned, precache integration plan).
Phase 2 (≈2 wk): Player layer inside the existing lens: frame/shader selection, depth sort, facing rule, kit data from existing token team data, Classic untouched; flag + kill switch + fallback; context-loss handling incl. text rebuild.
Phase 3 (≈0.5–1 wk): Classic | Player Mode selector as a UI preference (not in boards), one presentation camera, export parity incl. the "enlarged" note.
Phase 4 (≈1.5 wk): tests and regression (frame/projection unit tests, Classic pixel parity, Top-Down byte-identical, fallback and context-loss tests, export, precache/offline test in a real SW), real-device matrix.
Optional afterwards: label system with collision, size control, extra presets, extra pattern/GK variants, authored-model swap.
Estimate [E]: ≈5–6 weeks for V1 with safeguards (the GPU path and atlas format are now de-risked, so the lower end of the previous 5–7 weeks is more credible); not to be shortened by dropping tests or device evidence.

## 10. Decision requested
Run the checklist on phone and tablet and send the copied JSON report(s). I will then update the findings and recommend go / no-go / adjust, and stop for your approval again.
