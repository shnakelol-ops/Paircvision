# Goal View — Vision V3 Player Movement Integration Audit (A0.4)

Audit + isolated prototype only. **No production file touched** (`git diff --stat origin/main -- src package.json` is empty), no new production dependency, no merge, no saved-board format change. Stops at the owner approval gate.
Labels: **[M]** measured here · **[E]** estimate · **[R]** read from production source · **[N]** cannot be measured from a web page / without real devices.
Prototype: `lab/goal-view-sprites/demo-link/` (publishable folder `demo-link/site/`). Evidence: `out/a04/` (screenshots + `measurements.json`).
**Live demo (private artifact):** https://claude.ai/artifact/9xafTWu8SugW6xtZFXM2Es

## 0. Verdict

| Scenario | Feasible? | Difficulty | Production surface touched |
|---|---|---|---|
| **A — shared positioning** (move token in Slate → sprite moves in Goal View) | **Yes, nearly free** | Low | One additive read-only accessor (identity) |
| **C — Tactical Play movement** (sprites follow timeline/routes; facing from movement) | **Yes** | Low–Medium | None to engine; view-side heading tracker |
| **B — drag the sprite in Goal View, token moves on the board** | **Yes, with real work** | **High** (the only risky one) | A pointer seam in Slate and in Play, gesture arbitration with the orbit, undo decision |
| Walk/run frames later | **Yes** — architecture supports it with no new engine | Medium (asset-driven, not architecture-driven) | None |

Recommended order: **A + C first (read-only, no input risk), B later as its own flag-gated phase with its own approval.** A and C can ship without ever letting a sprite write anything.

## 1. What the prototype proves (all in `demo-link/`)

One page, one Pixi app, **two views of one store**:

* **One identity table + one position store** (`store: id → {x,y}`, normalised 0–100, the movement engine's own convention). No duplicated player data: the flat token and the sprite both *read* the store every frame; only the engine and the pointer handlers *write* it.
* **One movement engine = the production `createPlaybackOrchestrator`, imported unmodified** (with `createBasicRouteFollowSession` and `sampleRoutePoints` it pulls in). Its `onTokenStep`/`onPlaybackReset` callbacks write the store. Routes use the shell's own convention (`route[0]` = start), plus `delayMs` and `triggeredBy` (A14 starts when A12 finishes). Slow/Normal/Fast = the production multipliers.
* **Flat view uses the production `createVisionV3PlayerToken`**, unmodified (kit colours + hoops pattern from the same kit table that colours the sprite).
* **Goal View view** is the A0.3 sprite renderer with the production projection maths (`createGoalViewProjection`, orbit gesture, goal geometry) unmodified.
* **Facing derived from movement, view-side only** (§4), compared against the fixed team-attack direction (toggle *Facing*).
* **Scenario B** works in the prototype: grab a sprite in Goal View (or a token on the flat board) and drag; the other view follows, a lab-only Undo/Redo and a "saved copy" with a schema-key check show how a write path can be protected.
* *Tests* panel: inverse sweep, hit-test sweep, drag test, heading run — pure maths/CPU on the real production projection and orchestrator, so they are valid in any browser (GPU timings are not, and none are claimed).

Screenshots: `out/a04/facing_fixed_vs_movement.png`, `scenarioB_drag_in_goal_view.png`, `phone_portrait_playing.png`, `desktop_playing_paused.png`.

Prototype assumptions to be aware of: normalised (x,y) maps to board (a = x, b = 1.6·y) with Team A attacking the far goal — production maps through the lens's `worldToBoard`/quarter-turn logic; routes/rosters are demo data; sprite kit patterns are only plain/hoops (see §6).

## 2. Scenario A — shared positioning

**Reusable today [R]**
* Goal View already re-projects whatever the board drew: the lens reads `tokenLayer`/`ballLayer` child `position`s every frame (`createGoalViewLens.ts`). A sprite layer reading the same nodes follows Slate drags, phase playback and Play routes **with no new data path**.
* `GoalViewRenderTargets` already hands the lens `{app, world, tokenLayer, ballLayer, …}`; Play's shell has `getTokens()` (id, number, team, kit, position).

**Necessary changes**
1. **Identity is not exposed in Slate.** `getExperimentalRenderTargets()` returns `playersLayer` nodes with **no player ids**. Needs one additive, read-only accessor (e.g. `getExperimentalPlayerViews(): {id, number, side, kit…, node}[]`) — the node is the *same* object the lens already reads, so positions stay single-sourced. Play: `getTokens()` already carries this.
2. Sprite layer in the lens (new module), hiding the billboard token when Player mode is on (the lens already has hide strategies).
3. Kit mapping from Vision V3 kit fields (`kitBaseColor`, `kitPattern`, `kitPatternColor`, team colour) to the sprite tint table.

**Risks**
* **Kit-pattern gap [R]:** Vision V3 has six patterns (`plain, hoops, stripes, slash, chestDash, gradient`); the sprite masks cover three (plain/band/hoops). Three–four new region masks needed or an explicit fallback to plain.
* Players outside the camera frustum / behind the horizon (handled in the prototype by hiding).
* Slate players have `labelMode`/initials/name variants; the sprite number path must honour them or deliberately simplify.

**Effort [E]** (increment over the sprite MVP already estimated in A0.2): **3–4 dev-days** — accessor 0.5, sprite adapter 1.5, kit mapping + 4 new masks 1–1.5, tests 1.
**Regression requirements:** existing `goal-view` vitest suites; Classic Goal View pixel parity with Player mode OFF; Top-Down byte-identical; flag-off = zero new code path; Share Image/recording; context-loss; saved board JSON byte-identical after open/close Goal View (**no write is added in A**).

## 3. Scenario B — dragging the sprite in Goal View

Goal View is **read-only today** (DOM shield `GoalViewReadOnlyShield`; only camera orbit gestures pass). B means replacing the shield with an input layer.

**What the prototype measured [M]**

* **Inverse ground projection (screen → board).** A 4-point homography fitted to the live production projection (no change to `goalViewCamera.ts`). Swept 4 presets × 5 tilts (20–75°) × 6 yaws × 25 grid points = **2 980 samples, 0 inverse failures, max round-trip error 1.2·10⁻¹³ m (1.5·10⁻¹⁰ px)** — the projection *is* a plane homography, so it inverts exactly. One bug found and fixed in the prototype: the h₃₃=1 normalisation can flip the sign of *w* for low cameras ("Behind", 20° tilt), which made the inverse reject every point; sign-corrected and probe-validated.
* **Drag accuracy.** Simulated drag with grab-offset: foot lands within **2·10⁻¹³ px** of the intended point; store round-trip 3·10⁻¹⁴ units; clamping to 0–100 holds for off-pitch/above-horizon targets (those moves are rejected, not clamped to garbage). Real mouse drag in the page: pointer Δ(−70,+30) px → sprite foot Δ(−70,+30) px exactly.
* **Ground precision — the real limit.** Metres of pitch per **screen pixel**:

  | Tilt | along-pitch p50 | along-pitch max | across-pitch max |
  |---|---|---|---|
  | 20° | 0.40 m | **1.31 m** | 0.25 m |
  | 30° | 0.27 m | 0.82 m | 0.24 m |
  | 45° | 0.19 m | 0.47 m | 0.23 m |
  | 60° | 0.17 m | 0.31 m | 0.22 m |
  | 75° | 0.16 m | 0.23 m | 0.20 m |

  Across-pitch precision is fine at any tilt; **depth precision degrades at low camera angles** (a 2 px finger tremor = up to 2.6 m at 20°). Mitigations: an editing-only minimum tilt, a snap/hold-to-place affordance, or a ground-ring "shadow target" under the finger.
* **Touch hit-testing — the second real limit.** Sprites are small (median drawn height **11–43 px** across presets/viewports [M]: 15 px full-pitch on a phone, 24–32 px diagonal). Production's touch target is 48 px; at these sizes 48 px boxes of neighbours overlap for **93 % of players in Full/Half views** (30 % in a zoomed Diagonal desktop view). Picking "topmost by depth" then gives only **46–85 %** correct for taps inside the sprite; picking "nearest to the body centre among candidates" gives **92–98 %**. So: nearest-centre rule + pinch-zoom before editing, never plain depth.
* **Gesture arbitration.** Drag-on-sprite vs orbit-on-empty-space works with the production `orbitGestureDown/Move/Up` (orbit still moves yaw/elevation when the drag starts on empty pitch; sprite drag suppresses it; a second finger switches to pinch and cancels the drag).
* **Locked during playback** — production blocks moves while playing **or paused** (`isPlaybackInputLocked() = isPlaying || isPaused`, Slate [R]); the prototype mirrors that.

**What production would need [R]**
* **Slate** drags are wired to the Pixi token via `player.token.on("pointerdown")`, `activeDrag`, a movement threshold, `clampWorld`, Shape Lock group dragging, origin/shape-guide redraws (`createTacticalPadLiteSurface.ts` ~L3003, ~L4945). They read `getStagePointFromEvent(event, app.stage)` — **there is no seam for a synthetic world point.** Needs a small additive seam (e.g. `beginExternalPlayerDrag(id, worldPoint)` / `dragExternalPlayerTo(worldPoint)` / `endExternalPlayerDrag()`) that reuses the same code after the event→point step, so Shape Lock, clamping and redraws stay identical.
* **Play** `handleDragMove` (`createMovementCanvasShell.ts` ~L955) does more than set a position: it **rewrites `startPositionByTokenId` and re-anchors `route[0]`**, then fires `onTokenMove`. A Goal View drag therefore edits route data exactly like a flat drag does — which is correct *only if it goes through the same function*. Never write positions directly into `tokenLayer`.
* Pointer path: Goal View screen point → (inverse projection) → `boardToWorld` inverse (`worldToBoard`) → world point → existing handler. Quarter-turn modes must be applied (`quarterTurnsForMode`).
* **Undo/redo [R]:** there is **no per-token move undo** in Play or Slate (Slate has Undo Phase, whiteboard Undo, Undo Angled Zone; Play only "Clear all… cannot be undone"). B does not need undo to be *correct*, but coaches will drag small sprites imprecisely, so the absence is far more painful here than on the flat board. Options: ship without it (consistent with the flat board), or add a small session-only move stack (the prototype shows one: ~15 lines, view-state only, not saved).
* **Saved-board protection:** the safest contract is "Goal View never writes anywhere the flat board doesn't": all edits go through the existing drag path, no new fields, no new persistence calls. The prototype's saved-copy check (schema keys identical, only positions differ) is a template for a vitest: *drag in Goal View ⇒ serialised board differs from a flat-board drag of the same token only by nothing*.

**Risks:** depth precision at low tilt; tiny hit targets (§ above); accidental drags on a touch device while orbiting; Shape Lock groups moving unexpectedly; route re-anchoring surprises; two input layers (DOM shield removal) interacting with the existing flag gating; Samsung touch behaviour **[N]**.
**Effort [E]:** inverse projection 1 d · hit-test + nearest-centre + min-target 2 d · gesture arbitration/pinch/cancel 2 d · Slate seam 1.5–2 d · Play seam 1–1.5 d · optional session undo 1.5–2 d · tests/regression 3 d → **~10–14 dev-days** (+ device QA, not estimable here).
**Regression requirements (B):** every A requirement, plus: Goal View drag vs flat drag produce identical serialised boards; Shape Lock group drag parity; locked-during-playback; Top-Down/Classic unaffected with flag off; pointer-capture cleanup on cancel/leave/context loss; orbit gesture tests unchanged; Samsung real-device touch pass.

## 4. Scenario C — Tactical Play timeline, routes, interpolation, facing

**Reusable [R]:** the whole engine. Playback runs `createPlaybackOrchestrator` → `onTokenStep` → `tokenLayer.setTokenPosition`; the lens then re-projects; sprites follow with no engine involvement. Demonstrated in the prototype with the **same orchestrator unmodified** (11 routed players, delays, a `triggeredBy` chain, three speeds), writing one store that both views read.

**Facing from movement without touching saved data.**
* Production tokens carry no heading in saved state; Play's token layer already computes a private `movementAngle` for its own token tilt (`setTokenMoving`), cleared on reset; Slate has none. So the sprite layer derives its own, **view-side and transient**.
* Method (prototype `track()`): per player ID, anchor at the last sample; once travelled ≥ 0.9 normalised units, take the direction anchor→now, low-pass it (τ = 140 ms), re-anchor. Heading **holds when stationary**, falls back to the attack-direction default after Reset or before first movement (the same moment production clears its angle), and also reacts to drags (a design choice; can be disabled).
* **Measured [M]** against the analytic tangent of the sampled Catmull-Rom route (11 players, ~1 000–1 600 samples/run, sim at 60 Hz):

  | Playback speed | mean error | p95 | max | first heading after |
  |---|---|---|---|---|
  | Slow ×0.75 | 3.7° | 13.3° | 35° | 100 ms |
  | Normal ×1 | 4.5° | 15.7° | 38.5° | 83 ms |
  | Fast ×1.3 | 5.1° | 18.4° | 38° | 67 ms |

  Sprites use 22.5° yaw bins, so errors ≤ 11° are invisible; the p95 ≈ 1 bin, the max occurs at tight route corners (smoothing lag). A first version of my demo routes contained hairpins and gave 178° max — that was the *route*, not the tracker; sharp reversals will always lag by ~τ.
* Visible effect: `out/a04/facing_fixed_vs_movement.png` — same frame, same positions; with *Fixed* every player stands facing the attacking goal while lateral/retreating runners slide sideways; with *From movement* they turn into the run.
* **Needs no change** to saved boards, routes, phases, or any engine. Needs: per-player transient state in the sprite layer; a Play/Slate **reset hook or "positions jumped" detection** (teleport > threshold ⇒ clear heading) so a Reset/phase jump doesn't produce a spin. Slate phase playback interpolates `player.current` — also readable from the same nodes.

**Risks:** a coach drags a defender backwards and the sprite turns its back on the ball (the fixed default would not) — consider "From movement" only during playback, fixed otherwise; goalkeepers; ball possession facing ("face the ball") is out of scope; teleport/phase jumps.
**Effort [E]:** tracker + hold/default + reset handling 1–1.5 d, tests/regression 1–1.5 d → **~2–3 dev-days**.
**Regression:** tracker pure-function unit tests (straight, corner, hairpin, stationary, teleport, frame-rate independence); playback/record/Share Image parity; flag off = no tracker.

## 5. Walk/run in a future phase

**Determination: yes — this architecture supports it with no new engine and no new saved data.** The sprite layer already receives per-frame position for every player; speed and *distance travelled* are differences of that same stream, so gait is a pure function of data it has. Nothing in A/B/C blocks it.

* **Gait state** (prototype HUD shows it live): idle / walk / jog / run from smoothed speed. **Important finding [M]:** production playback speed is *nearly constant* (22 normalised units/s × multiplier, ease-in-out only at ends): in a normal-speed run **60 % of moving ticks classify as "run", 22 % jog, 18 % walk (the ease phases)**, peak 21.8 units/s. Speed thresholds therefore don't discriminate players during playback; practical rule: *moving ⇒ run cycle (cadence ∝ speed), ease phases ⇒ walk/jog, idle ⇒ stand*. Real-world metres/s can't be asserted: playback is time-compressed and the normalised scale isn't fixed to metres [R].
* **Foot-slide-free cadence:** drive the cycle phase by **distance travelled / stride length**, not by wall-clock time — this is again derived from the same positions and stays correct across Slow/Normal/Fast and pausing.
* **Asset cost [E]:** 8 frames × 16 yaws × 4 elevations = **512 frames per gait vs 64 now (8×)**. Current 24 atlases = 603 KB [M]; a gait ≈ **~4.8 MB** shipped (WebP, 8× scaling) and lazily loaded per elevation (~1.2 MB each); texture memory scales with the same factor — a real-device budget decision [N]. Reductions available: 12 yaws, 6 frames, or sprites only at the elevations actually used by presets.
* **Risks:** pattern masks multiply (6 patterns × gaits); frame-pop at yaw-bin changes while turning (mitigate with the existing smoothing); occlusion unchanged.

## 6. Findings that affect planning

1. **Identity accessor** is the only production change Scenario A needs (read-only, additive).
2. **Kit patterns:** 3 of 6 Vision V3 patterns have sprite masks.
3. **Goal View input shield** and the **orbit gesture** are the structural cost of B; nothing else is.
4. **Writes must reuse the existing drag functions** — Play's drag also rewrites start position + route anchor; Slate's drag handles Shape Lock groups.
5. **No per-token undo exists** in either surface; B makes that absence more visible.
6. **Touch precision, not maths, limits B:** inverse is exact; finger/sprite size and low-tilt depth resolution are the limits.
7. **Bundling gotcha (lab only):** importing production files from the lab resolved `pixi.js` from the repo-root `node_modules` as a *second copy*, producing Pixi errors (`createPattern`, buffer size). Aliasing to a single copy (`--alias:pixi.js=./node_modules/pixi.js`) fixed it. Worth remembering when the sprite layer is built *inside* the app: one Pixi instance only.
8. Pixi logs a deprecation ("addChild: only Containers…") originating in production token code; harmless here, pre-existing, not investigated.

## 7. Recommended phasing (all subject to owner approval)

1. **Phase L1 — Linked read-only sprites (A + C)**, flag-gated, no input change: accessor, sprite layer, kit mapping (+ missing masks), heading tracker. ~5–7 dev-days [E] on top of the sprite MVP.
2. **Phase L2 — Goal View editing (B)**, separate flag, only after L1 is in front of coaches on real devices; includes the seams, nearest-centre picking, min-tilt/pinch rule, and the undo decision. ~10–14 dev-days [E] + device QA.
3. **Phase L3 — walk/run** only if L1 testing shows static sprites look wrong in motion; asset-budget decision first.

## 8. How to rebuild / re-measure

```
cd lab/goal-view-sprites
sh demo-link/build.sh                 # composes demo-link/app.js parts + extracted A0.3 core, bundles to demo-link/site/
node demo-link/measure.mjs out/a04    # rewrites out/a04/measurements.json (CPU/maths only)
node demo-link/test_drag.mjs <outdir> # real-pointer drag test (flat → sprite, sprite → flat, undo, orbit)
```
Sources: `p1_head.js` (identity/store/routes) · `p2*.js` (Pixi + scene) · `p3_main.js` (layout, flat view, inverse, heading, picking, pointer, loop) · `p4_ui.js` (UI, HUD, measurements, boot); core texture/shader/mesh code is extracted verbatim from the A0.3 `demo/app.js` by `build.sh`.

## 9. Honest limits

* Headless SwiftShader: **no frame-time or GPU-memory claims**; no Samsung/real-device claims **[N]**.
* Hit-test accuracy figures are Monte-Carlo taps over *the prototype's* layout (30 players, start formation) at three viewport sizes — directional, not a usability study.
* Demo routes/roster are invented; heading error depends on route curvature.
* Prototype mapping of normalised → board is simplified vs the lens's quarter-turn logic.
* Effort figures are estimates; they exclude device QA and design iteration.
