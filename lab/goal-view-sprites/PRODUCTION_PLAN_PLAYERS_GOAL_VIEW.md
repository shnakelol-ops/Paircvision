# Production integration audit & plan — "Players" appearance in the existing Tactical Slate Goal View

**Audit and plan only. No production code changed. No merge. Awaiting owner approval.** Labels: [M] measured, [E] estimate, [V] verified by reading code, [I] inference still to verify.

## 1. Product workflow (unchanged data model)
1. Coach builds a setup with existing Vision V3 tokens. 2. Opens the existing Goal View. 3. Chooses **Classic | Players**. 4. Existing positions, drawings, routes and supported playback render in that appearance.
Principles: one player identity (Slate's), one coordinate source, one movement engine, no second board, no saved-board change. Players mode is a **read-only view layer**.

## 2. Owner-approved controls (all inside Slate's Goal View)
| Control | Values | Behaviour |
|---|---|---|
| Appearance | Classic / **Players** | Classic = today's output, pixel-identical |
| Size | Small ×2.0 · **Normal ×2.6** · Large ×3.0 | Fixed scaling; view only; framing independent of size |
| Numbers | On / Off | Independent; Off = clean presentation |
| Movement arrows | On / Off | Hides/shows existing arrows only; **never deletes routes or touches movement/timing/playback**; available in static views and supported playback |
Numbers and arrows are independent and are reflected in PNG export (lab-proved: 4 distinct images, repeatable [M]). Preferences are **device preferences**, not board data (no saved-board change).

## 3. Current architecture facts [V]
* Lens: `createGoalViewLens.ts` renders the flat board into an offscreen RenderTexture on a `PerspectiveMesh`; token/ball/equipment billboards stand up inside the texture pass; goals are a decal + underlay. Options: strategy, textureScale, billboards, uprightGoals, depthSort, camera, goalDecalColor, orbit, mipmaps, anisotropy, surround.
* Slate adapter `slateGoalView.ts`: `toSlateGoalViewTargets(getExperimentalRenderTargets())` → {app, world, tokenLayer(playersLayer), ballLayer, itemsLayer…}. **Gaps: no player ids, no kit/number accessor, no drawings layer.**
* UI/hook: `useGoalView` (modes top-down / left-end / right-end, orbit, distance); **"Fit pitch" already exists** (`toggleFit`/`wholePitchFitZoom`); read-only DOM shield; orbit tilt 20–75°, zoom 0.4–2 — nothing persisted.
* Page: `TacticalPadLiteClean.tsx` (`goalViewSupported`, `goalViewActive`, host creation, tour pause reason, export call). Not offered in Whiteboard/Stats modes.
* Arrows are tactical drawings in `whiteboardDrawingsLayer`; playback fades them via alpha. Hiding must use `visible`, not alpha, so it composes with the fade [I].
* Export: `exportBoardSetupAsPng` → `surface.exportImageCanvas()` (renderer extract of app) [V]; a sprite layer on `app.stage` should be captured [I — must verify, including `topDown:!goalViewActive`].
* PWA: Workbox precache globs `js,css,html,svg,json,webmanifest,woff2` — **webp/png not precached → offline gap** [V].

## 4. Target design
```
Slate (unchanged state/engine) ──getPlayerViews() [new, read-only]──┐
                                                                     ├─> PlayersLayer (screen-space, above the mesh)
Lens: token layer hidden during texture pass; exposes project(a,b,z) ┘      · sprite pool keyed by player id
Drawings accessor [new] ──> arrows visible=true/false (hide only)            · ground anchor via lens projection
Prefs (localStorage) ──> appearance / size / numbers / arrows                · heading tracked view-side from position deltas
```
* Sprites are a screen-space layer above the lens mesh (like the goal underlay). The token layer is hidden during the texture pass only in Players mode; routes/zones stay in the texture unchanged → Classic unaffected.
* Foot anchoring uses the lens's own projection (lab: error 3·10⁻⁵ px [M]); heading derived from position deltas (mean error 3.7–5.1° [M]); 16 yaw × 4 elevation baked frames, per-frame height law (pop 4.05 % → 0.58 % per 0.25° [M]).
* Position/kit/number/side come from Slate objects; no copies persisted. Playback needs nothing new: sprites follow the nodes Slate's engine already moves.
* Fallback: any failure → Classic (existing lens fallback pattern); context loss rebuilds textures.

## 5. Essential work [E] (working days, one engineer, to release candidate)
| # | Work | Days |
|---|---|---|
| 1 | Slate `getPlayerViews()` additive read-only accessor (id, side, number, GK, kit fields, node) + types + tests | 0.5 |
| 2 | Drawings accessor: kind→node, visibility-only toggle, composes with playback fade | 1 |
| 3 | PlayersLayer module: port lab renderer (mesh pool, tint shader, number atlas, depth sort, anchoring) to TS, lifecycle/destroy | 4–5 |
| 4 | Lens integration: hide token layer in texture pass, projection hook, Classic parity guard | 2 |
| 5 | View-side heading tracker | 1 |
| 6 | Ball + upright equipment depth vs sprites (ball as screen-space billboard) | 1–2 |
| 7 | UI: Classic/Players, Size, Numbers, Arrows in existing Goal View controls; device prefs; Elevated/Fit Pitch defaults; zoom caps (30 % framing / 50 % user) | 2–3 |
| 8 | Export: PNG capture parity (sprites, numbers, arrows state), recording check | 1–1.5 |
| 9 | Assets + offline: 24 atlases (603 KB [M]) + PWA glob/runtimeCaching, lazy-load on first Players use | 1 |
| 10 | Context-loss rebuild, memory/lifecycle, kill-switch flag | 1 |
| 11 | Tests (vitest): heading, scale/height law, accessor, prefs, arrows hide-only, Classic parity; CI baselines | 2 |
| 12 | Real-device QA + polish loop | 3 |
| | **Total essential** | **≈ 19–23 d [E]** |
Earlier lab-level figures (A ≈ 3–4 d, C ≈ 2–3 d) covered the prototype; productionising, offline, export and QA are what raise it. Confidence: medium; the largest uncertainties are #4, #6, #8 (unverified inferences).

## 6. Optional (not required for approval)
Walk/run gait (+3–4 d; playback speed near-constant so it can't come from speed [M]) · masks for the 3 missing kit patterns (+2–3) · Adaptive scaling (+1; owner chose Fixed) · hurley/other-sport poses for hurling/camogie (+3–5; question below) · Scenario B (drag-edit in Goal View, +6–8; excluded) · Goal-only full-screen presentation mode · extra yaw/elevation bins for crispness.

## 7. Risks
Ball/sprite ordering; export capture path; texture memory on low-end Samsung [N]; Pixi duplicate-instance bundling (alias to one copy); 3/6 kit patterns fall back to plain; hurling/camogie visuals; one more asset load path offline; read-only shield means no sprite tap-to-select (consistent with today).

## 8. Acceptance requirements still open
* **Real device [N]:** Samsung phone (portrait/landscape) + tablet + whiteboard: frame rate, memory, thermals, touch orbit/zoom, sprite readability, 30-player kickout pod.
* **Offline:** install PWA, airplane mode, first Players use after update, cache eviction, atlas version bump.
* **Export:** PNG (numbers/arrows on/off, each size, both orientations), recording, share path; byte-repeatable.
* **Persistence:** prefs survive reload; board JSON byte-identical before/after using Players mode; undo/redo untouched.
* **Regression:** existing goal-view vitest suites; Classic pixel parity; Top-Down byte-identical; fallback paths; Tactical Play playback; Whiteboard/Stats modes unaffected; CI (test-integrity guard — new tests only, no skips; TS baseline no new errors; production build); Guardian/`lab/` untouched; no new production dependency; kill-switch tested.

## 9. Approval gate — decisions needed
1. Approve essential scope (§5) and the **19–23 d [E]** budget?
2. Ball treatment: screen-space ball billboard in Players mode (recommended)?
3. Hurling/camogie: same human model for v1, or exclude until hurley pose exists?
4. Kits with the 3 unmasked patterns: plain-fallback acceptable for v1?
5. Default for Players preference: remembered per device (recommended) vs. reset each session?
6. Release gating: behind existing kill-switch first, then public after real-device pass?
7. Provide Samsung devices/testers for §8.
