# Tactical Player — Stage 2 report: smallest safe integration + technical spikes

**Scope:** additive, read-only plumbing in the existing Goal View architecture (dev branch only, **no UI, no Tactical Player layer yet, nothing wired into the page, not merged**) plus the five Stage 1 spikes. Option C confirmed by owner. Labels: **[M]** measured here · **[I]** inference still to prove · **[N]** needs real devices.
Evidence: `out/stage2/stage2_spikes.json`, `out/stage2/s*.png`. Re-run: `sh stage2/build.sh && node stage2/spikes.mjs out/stage2 && node stage2/spikes2.mjs out/stage2 && node stage2/spikes3.mjs out/stage2` (from `lab/goal-view-sprites`). The harness bundles the **real production** `createTacticalPadLiteSurface` + `createGoalViewLens` (no mocks) in headless Chromium/SwiftShader → plumbing/correctness evidence, **not** GPU/timing evidence [N].

## 1. Production changes (all additive; defaults = today's behaviour)
| File | Change |
|---|---|
| `engine/pixi/createTacticalPadLiteSurface.ts` | `getPlayerViews()`, `getBallViews()` (read-only; reuse Slate's own effective-kit, goalkeeper-override and label resolvers; id-keyed); `setMovementArrowsVisible()/get…` (presentation flag, default visible, not persisted, not in board state) |
| `features/quickboard/drawing/tacticalDrawingController.ts` | optional `isDrawingVisible(drawing)` render rule (node stays, store untouched) |
| `features/quickboard/drawing/movementArrowKinds.ts` (new) | the single list of "movement arrow" kinds |
| `experimental/goal-view/createGoalViewLens.ts` | optional targets `hideDuringTexturePass`, `onFrame({projection,end})`, `onDetach`, `onOverlayError`; overlay exceptions are contained (Classic Goal View keeps running) |
| `experimental/goal-view/slateGoalView.ts` | optional overlay argument on the adapter/host; none supplied ⇒ unchanged |
| tests | 8 new vitest tests (`movementArrowKinds.test.ts`, `slateGoalView.test.ts`) — no test removed/skipped |
Not touched: `package.json`, Guardian/CI files, baselines, Tactical Play, saved-board schema, page UI.

**Q1 identifiers (confirm):** hidden = `straight-arrow`, `curved-arrow`, `dashed-arrow` (the only kinds with arrowheads; Draw tab "Straight/Arrow", "Curved", "Dashed/Dash") and `wavy-line` ("Wavy/Pen", the carry line). Always visible: `plain-line`, `free-pen`, `rectangle-zone`, `circle-zone`, `angled-zone`, Practice Areas, text labels, equipment. One-line change in `movementArrowKinds.ts` if you want Plain/Free Pen included.

## 2. Spike results
**Spike 1 — export/recording capture of a custom-shader overlay on the lens [M]**
* A custom-shader mesh added above the lens mesh (fed by the new accessor + lens projection) **is present in `exportImageCanvas()` (68 821 magenta px) and in the live canvas read after render (the recording path, 68 689 px)**. 15 overlay meshes, 27 frames, no errors.
* Classic parity: Goal View with hooks supplied but inactive is **pixel-identical** to a lens without hooks (hash equal); Top-Down is pixel-identical before/after Goal View and after the overlay session (hash equal) once `onDetach` hides the overlay (added after the first run showed the overlay lingering in Top-Down — a real lifecycle requirement, now covered).
* Token/ball layers hidden only for the texture pass and restored (`visible` true afterwards); hiding changes the texture (hash differs).
* Page load is deterministic (two loads, identical Top-Down hash).
**Spike 2 — ball billboard source [M]** `generateTexture` of the item's own graphic works for all 7 ball types (football ×3, sliotar ×3, rugby): view type/radius from the accessor match the node. The graphic lives in world units (~2 units wide), so the texture needs resolution ≈ 32 px/unit (128 px+) and the sprite must be sized with the lens `groundScale` — a Stage 3 detail; the spike deliberately drew them tiny. Sliotar/hurling-camogie balls therefore need no new art.
**Spike 3 — heading & transients on real boards [M]** Authored a 2-phase play with a held ball through real pointer drags + `addPhase`; played it 3×.
* Final positions and path lengths identical across Top-Down runs and Goal View + overlay (overlay does not perturb the engine); frame counts differ only with wall-clock.
* Ball attached to the holder at the carry offset (≈5 world units) every frame; **first sampled frame after `play()` shows 8.7 units** — a Slate transient that Classic shows too (sprites follow nodes, so they will match; documented, not fixed).
* Heading from position deltas (lab algorithm): a phase jump (`goToPhase`) moves players up to ≥12 world units in one frame (10 such jumps); **without a teleport guard 13 heading updates exceed 60° (max 180°); with a guard (>12 units/frame ⇒ reset heading) 0 extra** — the guard is mandatory (Stage 3).
**Spike 4 — offline [M]** Real `vite build` (in a sandbox copy): with the current Workbox glob a `tactical-player/` folder of the 24 atlases gets **0 of 24 webp/png files precached** (only its `manifest.json`); adding `"tactical-player/*.{webp,png}"` gives **24 more entries, precache 4 240.75 → 4 840.42 KiB (+≈600 KiB)**. Decision for you: eager precache (+600 KiB on every install, offline guaranteed) vs runtime cache (lighter install; offline only after first online use). Recommend precache. Installed-PWA/airplane-mode run still required [N].
**Spike 5 — real device [N]** not possible here.

## 3. Accessor/feature-parity acceptance on the real surface [M]
| Check | Result |
|---|---|
| 15 players ↔ 15 token nodes, positions equal | ✔ |
| Token replacement (`patchTacticalPlayer` kit) | node object replaced ✔, id stable ✔, position unchanged ✔, view shows new kit ✔ (confirms the id-keyed design) |
| Labels | number "3" → name "Murphy" → initials "JM" → number "3" ✔ (Slate's resolver) |
| Goalkeeper override | B1: black/lime, `isGoalkeeper`; B2 not; new RED #1 = navy GK ✔ |
| Roster add/remove | 16→17→14, nodes==views, unique ids ✔ |
| Free ball / attach by tap / holder dragged / `freeBall()` / holder removed | ✔ ball attaches, follows dragged holder (carry dist constant), releases, frees when holder removed |
| Arrow toggle on a real board (7 drawings, 7 kinds) | off ⇒ only the 4 movement kinds hidden; store & `exportBoardState()` byte-identical; on ⇒ all visible; node count unchanged ✔ |
| Existing suites | full vitest **317 files / 4433 tests passed**; test-integrity guard: 0 failures, 0 review-required, 8 new tests accepted; `tsc -b` known-errors check: **0 new** (53/53) |

## 4. New findings / risks
1. **Lens destroy → recreate on the same live Slate app fails rendering** (`Cannot read properties of null (reading '0')` in the stage mesh) — **reproduced on the unmodified lens** [M in harness; production `useGoalView` path unverified [I]]. Tactical Player must not rely on destroy/recreate; the Stage 3 test "50× Classic↔Tactical Player↔Top-Down" must run in production code and decide whether a lens fix is needed.
2. Overlay lifecycle needs a detach signal (added) and host-owned creation/destruction.
3. First-frame ball transient exists in Classic (inherited).
4. Equipment stays behind sprites (accepted V1 limitation).
5. Real-device cost of 30 meshes + 24 atlases [N].

## 5. Updated implementation plan & estimate [E]
Done in Stage 2 (≈ 4 d of the original 21–26): accessors, arrow rule, lens hooks, tests, spikes. **Remaining ≈ 18–22 working days (provisional):** Tactical Player layer port (sprite pool, shader/atlas, ball billboard, depth sort, height law, heading+teleport guard) 6–7 · page integration (Tokens-menu launcher + presentation panel: Small/Normal/Large, Player Labels, Movement Arrows, Fit Pitch, Elevated, touch-target pass, Full View compatibility, device prefs) 4–5 · lens destroy/recreate investigation + context-loss/disposal 2 · export/recording/thumbnail checks incl. real-GPU 1.5 · offline (glob + installed PWA) 1 · tests & parity regression 3 · real-device QA 3.
**Stage 3 starts** with: Layer module → connect visibility/Free Ball/routes/phases/controls (per owner sequence).

## 6. Stage gate
Stopped after Stage 2. Decisions requested: (1) confirm the Q1 kind list; (2) eager precache of the 24 atlases (+≈600 KiB) vs runtime cache; (3) approve starting Stage 3 on this branch (still no merge/public release).
