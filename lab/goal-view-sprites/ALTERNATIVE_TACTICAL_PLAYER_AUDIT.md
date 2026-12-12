# Tactical Player alternative — integration audit (read-only)

**No production code, `package.json`, baselines or Guardian files changed. The Stage 1 / Goal View plan is not abandoned. No merge. Stops at the owner approval gate.**
Labels: **[V]** verified by reading code/measuring the lab · **[I]** inference to prove · **[E]** estimate · **[N]** not measurable here (no real devices).

## 1. What the A0.6 demo actually is (reuse baseline) [V]
* Demo source ≈ **75 KB** (hand-minified lab code): ≈ 15 KB sprite renderer (texture LRU, GPU tint shader, number atlases, mesh pool, `placePlayer`), 5 KB camera/zoom/fit, 4.3 KB scaling + height law, 1.4 KB heading, 2.4 KB route arrows, 6.9 KB controls, ≈ 7 KB layout/gestures; **≈ 31 KB is lab-only** (19 KB measurements/tests, 3.5 KB test scenes, inverse-projection/edit/undo/save plumbing). Built bundle without Pixi: 67 KB min / 28 KB gzip *including* the tests.
* **Its tactical data is not Slate's.** It owns a private store + the **Tactical Play** engine (`movement-board/playback/playback-orchestrator`), its own simplified pitch drawing and its own demo scenes. Slate plays with a *different* engine: `compileSlatePlaybackTimeline` / `sampleSlatePlaybackTimeline` (`slatePlaybackTimeline.ts`: Hermite phase continuity, pickup convergence, carry angles, pass flight, speed ×1.5 cap) driven by the surface's own tick loop. So the demo's "linked movement" proves *view-linking to a store*, not parity with Slate playback. [V]
* The demo already imports production modules unmodified: Goal View camera/projection/orbit gesture/goal geometry, `createVisionV3PlayerToken`, `sampleRoutePoints`. [V]

## 2. Answers to the ten questions
| # | Question | Answer |
|---|---|---|
| 1 | Reusable demo renderer | **All of the renderer/camera/scaling/heading/arrow/controls code (~45–50 % of demo source, ~100 % of the runtime parts)**; the other ~40 % is lab-only. What is *not* reusable is the data/engine/pitch side (private store, Tactical Play orchestrator, simplified pitch, scenes). |
| 2 | Launch from the Tokens menu | **Yes.** `PlayerTokensSelector` is rendered inside the Actions popout (`TacticalPadLiteClean.tsx` L6868). A new row/button there is trivial UI. **Caution:** that menu's Style/Size are *saved with the board* (`playerTokenStyle`/`playerPresentation`). Tactical Player must **not** become a token Style value (that would change the saved-board schema and break "no schema change"); it must be a separate launcher with device-level preferences. Naming clash to resolve: token Size = Normal/Compact/Mini vs Player Size = Small/Normal/Large. |
| 3 | Inherit positions, roster, numbers, names, colours, GK | **Yes, but only through the same new read-only accessor C needs** (`getPlayerViews()` using `getEffective*Kit*`, `resolvePlayerLabel`, GK override = number 1, id-keyed because `player.token` is replaced on kit/label change). No route avoids touching the Slate surface file. |
| 4 | Consume paths, timing, phases | **Only by reading the live Slate surface each frame** (it owns playback). Re-playing paths in a separate engine is possible via the pure sampler (`sampleSlatePlaybackTimeline`) but then Tactical Player needs its own clock/pause/speed/phase state machine = a second *driver* of the same engine (risk of divergence at completion/phase jump/possession-pass edge cases). Not recommended. Demo's current orchestrator **cannot** be used (different engine). |
| 5 | Free Ball / attached ball | **Yes** by following the ball item nodes (position, type, carry offset already applied by Slate) — identical to C. Ball art from the item's own graphic (`generateTexture`); sliotar/football/rugby types. |
| 6 | Arrows, drawings, annotations | **Partly, with real work.** A separate scene must **re-render** drawings from snapshots (`renderTacticalDrawing(graphic, drawing, mapper)` and `createTacticalPitchVisualRoot(sport,{theme})` are exported and reusable) and re-implement the playback fade (0.35), Practice Areas layer, background image, goals-per-theme, and **Shape Links/Lock guides (internal to the surface – not reusable → gap)**. Arrow On/Off becomes trivial (own renderer). DOM text annotations: not shown (same as Goal View today). |
| 7 | Image/video export | **Reusable with an adapter.** `exportBoardSetupAsPng`, `useCanvasRecorder`, thumbnails only need `exportImageCanvas()`/`getCanvas()`; but the page calls them on `surfaceRef.current` at ≥4 sites (snapshot, recorder, watermark, thumbnail) → an "active export target" indirection is required in the page. Recording watermark (drawn inside the Slate stage) must be re-done. In C these sites are untouched. |
| 8 | Offline | **Yes, same fix as C**: sprite atlases are not in the Workbox precache glob (`js,css,html,svg,json,webmanifest,woff2`). A lazy JS chunk is precached automatically; atlases need a glob/runtime-cache rule; prove in an installed PWA. [V gap] |
| 9 | Lazy-load / isolate | **Yes – best property of A/B.** A dynamic-import chunk with its own Pixi scene can be removed by deleting one menu row. C also lazy-loads its layer module but has small touchpoints in the lens/hook/surface. |
| 10 | No second state / engine | **A: no** (imports a copy, plays on a different engine). **B: yes** if it only reads the live surface (accessors) — but it is then a *second renderer of the same board* (pitch, drawings, equipment, goals, surround re-implemented next to the Goal View lens). **C: yes.** |

## 3. The three options

### A — Demo as an isolated internal feature (snapshot viewer)
Launch → export a snapshot (roster, kits, positions, phases/paths, ball) → import into the demo store → demo plays with its own engine.
### B — Tactical Player connected to the live Slate state and playback
Full-screen viewer opened from the Tokens menu; Slate surface stays alive and authoritative; viewer reads accessors every frame (players, balls, equipment, drawings, theme, background); Slate's own Play/Pause/Phase controls drive it. Own scene (pitch texture + sprites + drawings + equipment), ported demo UI.
*Sub-variant B-GL:* render into Slate's existing `app` (one WebGL context) – but then it hides `world` and re-renders it offscreen, i.e. it **becomes the Goal View lens** (converges to C). *B-2:* its own `Application` (second WebGL context). The estimate below is B-2.
### C — Native Goal View integration (Stage 1 plan)
Players layer inside the existing lens; Classic | Players in the existing Goal View; controls in Goal View.

### 3.1 Metrics [E unless stated]
| | **A** | **B** | **C** |
|---|---|---|---|
| Demo code reusable (of runtime-relevant demo code) | **~95 %** (strip lab code) | **~80 %** (renderer, camera, scaling, heading, controls; engine/pitch/scene replaced) | **~55 %** (sprite pool, shader/atlas, height law, heading; camera/controls/pitch/arrows replaced by production lens, hook, drawings) |
| Development effort (working days) | **7–10** (accessor-lite 1.5, importer 2, strip/polish 2, offline 1, QA 2) | **22–28** (accessor 1.5, drawings/pitch/bg accessors 1, scene: pitch texture+goals+surround 2, drawings+fade+arrows 1.5, equipment billboards 2–3, ball 1.5, renderer port 4–5, full-screen UI port 3, export adapter+watermark+thumbs 2, offline 1, lifecycle/context loss 1.5, tests 2, QA 3) | **21–26** (Stage 1 §4, +arrows predicate, +ball, +accessor) |
| Architectural complexity | Low (but a parallel copy) | **High** (second renderer of the same board; two scene graphs to keep in step) | Medium (one renderer, small lens hook) |
| Performance | Lightest, own app only | **Worst**: Slate app keeps rendering underneath + second WebGL context + second texture set [I]; B-GL avoids it | **Best**: one context; offscreen pass already exists today |
| Maintenance burden | Medium (copy drifts from Slate on every Slate feature) | **High** (every new drawing kind, item, theme, token feature must be mirrored) | Low (Slate features appear automatically in the lens texture) |
| Regression risk to Slate | Very low | Low–medium (accessors + export indirection) | Medium (lens + surface accessors; guarded by flag + parity tests) |
| Offline | Same asset gap; chunk auto-precached | Same | Same |
| Samsung | Best memory profile [N] | **Highest risk**: 2 contexts + 2 texture sets, tablets/phones [N] | One context, same as today's Goal View [N] |
| User workflow | Separate "view a copy"; edits not reflected until re-import; plays differently from Slate | Tokens → Tactical Player (second 3D viewer next to Goal View: two ways to see 3D) | Goal View → Classic / Players (one concept) |
| Long-term scalability | Poor | Poor–medium | **Best** |

### 3.2 Feature-parity matrix (✔ equal to today's Slate/Goal View · ◐ partial/needs work · ✖ gap)
| Capability | A | B | C |
|---|---|---|---|
| Live link to Slate positions/roster/edits | ✖ (copy) | ✔ | ✔ |
| Numbers, names*, colours, GK | ◐ (import) | ✔ (accessor) | ✔ (accessor) |
| Slate movement paths & timing | ✖ (different engine) | ✔ (reads live) | ✔ |
| Phase transitions / goToPhase | ✖ | ✔ | ✔ |
| Free Ball, attach/release/pass | ◐ (re-modelled) | ✔ | ✔ |
| Sliotar / hurling-camogie balls | ✖ | ◐ (generateTexture) | ◐ (same) |
| Coach arrows & drawings | ✖ | ◐ (re-render) | ✔ native + hide predicate |
| Zones / Practice Areas / background image | ✖ | ◐ | ✔ |
| Pitch themes (4 surfaces) | ✖ | ◐ (`createTacticalPitchVisualRoot`) | ✔ |
| Shape Links / Lock guides | ✖ | ✖ (internal to surface) | ✔ |
| Equipment (cones, mannequins, goals) | ✖ | ◐ (to port; could depth-sort *better* than C) | ◐ (always behind sprites in V1) |
| Training Setup | ✖ | ◐ | ✔ |
| PNG export / thumbnail | ◐ own | ◐ adapter at ≥4 call sites | ✔ same path (spike needed) |
| Video recording + watermark | ◐ | ◐ re-do watermark | ✔ |
| Offline | ◐ | ◐ | ◐ (glob fix) |
| Demo controls (size, labels, arrows, fit, elevated, camera, full-screen) | ✔ already built | ✔ port | ◐ rebuilt in Goal View cluster |
| Saved boards unchanged | ✔ | ✔ | ✔ |
*names/initials on sprites: numbers-only V1 in every option (Stage 1 Q2).

## 4. Answer to the central question
**Could Tactical Player give substantially the same coaching value with less effort?**
* **A: cheaper (≈ 7–10 d) but it is not the same value** — it is a *copy viewer*: no live Slate link, no Slate playback fidelity, no drawings/zones/themes/equipment, ball semantics re-modelled. Presenting it as a Slate feature would silently sacrifice existing functionality, so it should **not** be recommended as the product route.
* **B: reaches parity only by rebuilding what the lens already provides** (pitch texture, drawings, equipment, goals/surround, export plumbing). Estimated **22–28 d — not cheaper than C**, with higher performance/maintenance risk and a second 3D concept in the product. Its genuine advantages: strongest isolation/rollback, trivial Arrows toggle, equipment can be depth-sorted correctly, no lens changes.
* **C remains the best value-per-risk** and the lowest long-term cost; its extra cost over B is only the small lens hook.

**What *is* worth taking from the Tactical Player idea (no conflict with C):**
1. **Tokens menu as the launch/settings entry** for the Players appearance — a "Tactical Player" row that switches Goal View to Players and holds Size / Labels / Arrows (device preferences, never `playerTokenStyle`). Cheap, familiar entry; Goal View stays the single 3D viewer.
2. **Option A repurposed as the Stage 5 owner-preview vehicle only** (clearly labelled "preview copy, not Slate-linked") if you want Samsung hands-on earlier than C can deliver — ≈ 7–10 d, throw-away, internal.
3. Reuse the demo's UI (Small/Normal/Large, Labels, Arrows, Fit Pitch, Elevated, full-screen) as the spec; Slate already has **Full View** (`isFullView`) for presentation mode.

## 5. Open items / risks if B were chosen anyway
Second WebGL context on Samsung [N]; mirror-maintenance of every Slate visual feature; Shape Links gap; export indirection in the page; recording watermark; two 3D viewers in the product; Slate must remain rendering/ticking underneath (cost and `visibilitychange` behaviour [I]).

## 6. Approval gate
Read-only audit complete. Decisions requested: (1) confirm C stays the production route; (2) approve the Tokens-menu "Tactical Player" entry as the launcher/settings for C (name + placement); (3) decide whether an internal Option-A preview copy is wanted for early device testing; (4) the Stage 1 questions Q1–Q5 still stand.
