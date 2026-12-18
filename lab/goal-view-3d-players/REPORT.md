# Goal View 3D Players — Phase A0 Audit & Visual Exploration

Status: **audit only. Nothing in `src/`, `package.json`, CI, Guardian or any production path was modified.**
All work lives in `lab/goal-view-3d-players/` on branch `claude/intelligent-rubin-4n6u6l`. Nothing is merged to `main`, and no PR was opened.
Stopped at the owner approval gate (§12).

---

## 0. Read this first (the five findings that matter)

1. **Goal View is not a 3D engine.** It is Pixi 8 (2D) re-projecting a flat 160×100 board texture through a `PerspectiveMesh`. Players are flat sprites stretched upright. There is no three.js, no depth buffer, no lights and no shadow maps. Full-body 3D players therefore need a **second renderer or an offline-baked sprite pipeline**. They are not a token-art swap.
2. **At the real Goal View camera, true-scale players are too small to show any body detail.** In a replica of Camera C (1080×1350 export), a true-scale player is **12–17 px tall**. The current Classic jersey tokens are about 55–70 px, because they are drawn far oversized. To match that size you would need ×4 scaled players, which breaks "natural proportions". The premium look pays off on **closer or lower cameras** (behind-the-goals, half-pitch, zoomed orbit, export crops). It does not pay off at default Camera C.
3. **Procedural (code-built) players reach "clearly human, correct kit, readable number, grounded", but not "premium".** The images below are honest evidence. Concept C used about 4× the triangles of B and the visible gain is small. **The limiting factor is sculpting, not polygon count.** A premium result needs an *authored* mesh (Blender → GLB), not more procedural code.
4. **Appearance can be isolated** in the Goal View renderer. Saved boards, player data, Tactical Play and 2D tokens do not need to change. The risk is in the camera/export/WebGL-context plumbing, not in the data.
5. **No device testing was possible.** Every performance number below is either a **measured count** (triangles, draw calls, texture bytes, bundle size) or an **estimate**. No timing was measured on real hardware, and **nothing here claims Samsung acceptance.**

---

## 1. What is real and what is not

| Label | Meaning | Items |
|---|---|---|
| **ACTUAL — production Goal View** | Screenshot of the current internal Goal View route, run from a clean checkout in headless Chromium (software GL) | `out/baseline_classic_goalview.jpg` |
| **ACTUAL — working prototype output** | Rendered by the isolated three.js prototype in this folder (`src/*.js`). It is **not** integrated into PáircVision and is not Pixi | every `out/[ABC]_*.jpg` and `out/sheet_*.jpg` |
| **ARTISTIC CONCEPT IMAGERY** | **None produced.** I have no image-generation tool here. Every picture is real renderer output | — |
| Assumed | Shamrocks / Carraturk colours are **invented for the demo**. The repo defines no such teams. Shamrocks: white/green. Carraturk: blue/gold. GKs: orange and black/lime | `src/kits.js` |
| Re-created | The pitch is the production Gaelic bands (`0x6e894e`/`0x637e46`, 10 bands), the Slate backdrop `#13221d` and GAA goal dimensions, redrawn in the prototype. It is **not** the app's own pitch texture | `src/world.js` |

Prototype caveats you should hold me to:
- Poses are static offsets, with no skeleton or animation.
- Facing is "towards the ball" for demo purposes only.
- Hands are crude. Boots are simplified. Hair is a cap.
- Lighting and tone mapping are the same for all three concepts.

---

## 2. Existing architecture findings

| Topic | Finding (source) |
|---|---|
| Engine | Pixi 8.18.1 (`package.json` ^8.17.1). No three.js / WebGL scene graph. Goal View = shared lens `createGoalViewLens.ts` (782 lines). It renders the board into an offscreen `RenderTexture` each frame, then shows it on `PerspectiveMesh` (32×32). |
| Camera | Pure pinhole maths in `goalViewCamera.ts`. Camera C: height 112, behind 92, aim 80, near crop 30 (units ≈ 0.929 m), ≈ 33.1° elevation. Orbit (yaw 360°, tilt 20–75°, zoom 0.4–2×) is already implemented and unit-tested. This file is **pure and reusable** to drive a 3D camera. |
| Player geometry | Flat Pixi tokens, stretched ("billboards") by the lens (`createGoalViewLens.ts` ~L460–510). Rotated with camera yaw so numbers stay upright. The token layer's draw order is restored after each pass. Slate equipment is also billboarded. |
| Materials / lighting / shadows | None as such. A soft ellipse shadow is baked into each token. Goals are drawn twice from `goalViewGoalGeometry.ts`: a ground-projected decal inside the texture and a screen-space underlay. There is no real lighting. |
| Position transforms | Board coords (a 0–100, b 0–160) → world → texture matrix (`worldToTextureMatrix`). Round-trip tested. |
| Team colours | Inherited from the token renderer. Production boards use the `vision` (Vision V3) renderer. The internal prototype route shows the legacy jersey token (see §3). |
| Numbers | Pixi `Text` on the token (Barlow Condensed 900, stroke). Texture density is the known weak point: the README records blur and a texture of ≈6 px/unit per DPR. |
| Export | `renderer.extract.canvas(app.stage)` (Slate: `createTacticalPadLiteSurface.ts` ~L6005). The lens pins `stage.boundsArea` to the canvas so the export equals the canvas. Recording uses `useCanvasRecorder`. A second canvas would need compositing into this path. |
| Mobile performance | **Not measured on a device.** The README states SwiftShader numbers are "not evidence of device performance". My baseline HUD read "12 fps, p95 100 ms" in software GL, which means nothing for Android. |
| Offline | Workbox precache of `js,css,html,svg,json,webmanifest,woff2` (6 MiB per-file cap). `.glb`, `.ktx2` and `.bin` are **not** in the glob, so a GLB asset would need a one-line `vite.config.ts` change. |
| Bundle | Measured from a clean `vite build`: main chunk 2.65 MB (773 kB gzip), precache **4.2 MiB / 42 entries**. Pixi's WebGL renderer chunk is 68 kB. |
| Existing protections | Goal View public gate and kill switch (`VITE_GOAL_VIEW_PUBLIC`), safe fallback to Top-Down on init failure, WebGL context-loss recovery, and 10 test files in `src/experimental/goal-view/`. A second WebGL context must plug into all of these. |
| TWA / Android V1 | No TWA/Bubblewrap config exists in this repo, so I **cannot assess** TWA specifics. TWA runs Chrome, so WebGL behaviour equals Chrome-on-Android. This is unverified. |

---

## 3. Retired Jersey Token — recovery findings

- **Git history:** the repo has only 199 commits and starts at PR #378, so there is no deep history to recover from. The artefacts still exist in the tree.
- **Files (all still present, none restored or modified):**
  - `src/movement-board/tokens/createJerseyTokenV2.ts` — a 2D Pixi jersey silhouette derived from `ProTaggerMiniJersey.tsx`.
  - `createSimpleJerseyToken.ts` — rounded-rect number badge.
  - `token-layer.ts` still maps `"jersey"` and still defaults `_renderer` to it. Production surfaces call `setTokenRenderer("vision")`.
  - Related: `src/pro-tagger/ProTaggerJersey.tsx` and `jersey-kit.ts` (kit patterns Plain / Chest V / Hoop / Stripes, sleeve and collar colours, WCAG number-contrast rule).
- **Visible in the baseline screenshot:** the internal Goal View route draws that jersey-silhouette token (not Vision V3).
- **Reusable ideas (not code):**
  - the **8-colour primary/secondary palette**;
  - the **WCAG 3:1 rule** that switches to a dark number on light kits (`jersey-kit.ts`);
  - **number sizing** (1 digit ≈ 1.04r, 2 digits ≈ 0.84r) and the heavy-condensed numeral style;
  - the **kit pattern vocabulary**, which I mirrored in the prototype texture painter.
- **Not reusable:** the geometry. It is a flat 2D polygon (a SVG outline "no head, no legs, no arms"), so it cannot seed a 3D jersey. I did not use it.

---

## 4. The three concepts (actual prototype renders)

All three use the **same** pitch, 30 player positions, kits, light direction, camera presets, tone mapping and seeded per-player variation (height ±4 %, build ±5 %, skin, hair, stance, arm pose).

Contact sheets (A left → C right) are in `out/`:

| Requirement | File |
|---|---|
| 1 Close-up front | `sheet_close_front.jpg` |
| 2 Close-up rear (number) | `sheet_close_rear.jpg`, `sheet_close_opposition_rear.jpg` |
| 3 Three-quarter | `sheet_close_threequarter.jpg`, `sheet_close_goalkeeper.jpg` |
| 4 Team arrangement | `sheet_team_arrangement.jpg` |
| 5 Behind the goals | `sheet_behind_goals.jpg` |
| 6 Elevated tactical (Camera C replica) | `sheet_elevated_camera_c_x2.4.jpg` (players ×2.4, disclosed), `sheet_elevated_camera_c_truescale.jpg` (true scale), `sheet_elevated_truescale_crop_1to1.jpg` (1:1 crop) |
| Baseline (current Classic) | `baseline_classic_goalview.jpg` |

Individual frames: `out/{A,B,C}_*.jpg`. Raw metrics: `out/metrics/`.

| | **A — Lightweight** | **B — Premium sports-game** | **C — Enhanced semi-realistic** |
|---|---|---|---|
| Limb sections | 10-sided, 4 rings | 20-sided, 9 rings | 44-sided, 18 rings |
| Face | none (blank, ears) | nose, brow, eye spots, mouth | adds eyeballs/irises, lips, chin |
| Clothing | vertex-colour jersey, sleeves, shorts, one sock band | textured jersey (band), collar rib, cuffs, shorts hem trim, sock turnovers, boot accents | B + geometric fabric folds, knit bump map, cloth sheen, studs |
| Number | curved decal from a shared 4×4 atlas | same, higher resolution | same, 2048-class atlas |
| Shadow | baked blob, no shadow maps | real shadow map (PCF soft) | shadow map + contact blob |
| Shading | Lambert | Standard (PBR) | Physical (PBR + sheen + bump) |

### Honest visual assessment
- **Works in all three:** natural proportions at a glance, readable back numbers (verified in `sheet_close_rear.jpg`), team and GK contrast, correct grounding and shadows, Gaelic kit language (short sleeves, mid-thigh shorts, hooped/turnover socks, boots).
- **Does not meet "premium" in any of them:** the bodies still read as **well-made mannequins**. Hands are paddle-shaped, shoulders are simplified, jersey cloth is smooth, and the faces are flat.
- **A → B** is a visible step (shadows, face, trim). **B → C** is a *small* step for 4× the cost. The extra triangles mostly smooth silhouettes that nobody sees at tactical range.
- **Recommendation implication:** the premium bar is an **art-asset problem**.

---

## 5. Technical comparison

**Measured** (prototype, 30 players, one frame; counts from `renderer.info` / geometry):

| Metric | A | B | C |
|---|---|---|---|
| Triangles per player | 2,558 | 10,156 | 39,556 |
| Triangles, 30 players | 76,740 | 304,680 | 1,186,680 |
| Draw calls per frame (**not instanced**) | 131 | 101 | 161 |
| Player texture bytes (approx. incl. mips) | 3.9 MB | 17.7 MB | 103 MB |
| Geometry build time (headless CPU, one-off) | ~0.1 s | ~0.2 s | ~0.6–0.8 s |
| Player pixel height at Camera C, 1080×1350, true scale | 12.5–17.4 px | same | same |
| Same, scale ×2.4 | 30–42 px | same | same |
| Player pixel height, team camera (1600×1000) | 14–85 px | same | same |

Measured bundle: the prototype's three.js usage is **≈700 KB minified, ≈188 KB gzip** (whole import set used here; a trimmed build would be smaller). Compare the existing app's main chunk at 773 KB gzip.

**Not measured (do not quote):**
- Frame time. Software GL timings are meaningless and the `renderMs` values in the metrics JSON must be ignored.
- GPU memory on a phone.
- Draw-call reduction from instancing. The prototype merges per-player parts but does not instance, so 6–20 calls is an **estimate**.

**Texture notes:**
- A shares one number atlas and has no jersey texture.
- B and C share **one jersey texture per team** plus one atlas.
- C's 103 MB comes from 2048-class textures. A phone-appropriate C would be about 20–30 MB at 1024-class.
- Per-player unique textures are not needed.

### Feasibility rating

| Concept | Engineering | Premium-look goal | Overall |
|---|---|---|---|
| **A** | **GREEN** (2.6k tris, 3.9 MB). Plausible on ordinary Android; **unverified** | AMBER. Clean but reads simplified; fine at range | **GREEN** as a tactical style; not "premium" on its own |
| **B** | **AMBER.** 10k tris × 30 ≈ 305k tris plausible mid-range, *unverified*; needs instancing and an authored mesh | AMBER→GREEN **only if the model is authored** | **AMBER** (recommended basis) |
| **C** | **RED** as procedural for live use (1.19 M tris, ~100 MB textures, slow build) | AMBER. Marginal gain over B as built | **RED for live; AMBER as an export-only quality tier** |

---

## 6. Engineering feasibility

Options considered:

1. **Overlay renderer (three.js, separate canvas) with a matched camera.** Reuse the pure `goalViewCamera.ts` to derive the 3D camera, and composite the two canvases in export. Pitch, markings, routes and equipment stay in Pixi.
2. **Full 3D Goal View scene when "3D Players" is selected.** Use the lens's *existing offscreen board texture* as the ground plane (so drawings, zones, equipment and markings stay identical), hide player tokens in that pass, and draw players, goals and shadows in three.js. This avoids two overlapping views and gives real depth ordering with goals. **Likely best.**
3. **Pre-rendered sprite impostors in Pixi.** Render the authored model offline into a yaw × team sprite sheet (e.g. 16 yaws) and draw them through the existing billboard path. No second WebGL context and the lowest risk, but a static-ish look and visible angle snapping on orbit. Worth keeping as a **fallback tier**.
4. **Pixi-only 3D:** not viable. Pixi 8 has no lit mesh/PBR pipeline.

Other decisions:
- **GLB vs procedural:** procedural gives zero asset licensing and offline risk, but quality plateaus (§4). A single authored **GLB, ~8–12k tris, ~300–600 KB with Draco/Meshopt** is the route to "premium".
- **One mesh for 30 players:** yes. Per-instance attributes: colour tint masks (jersey/shorts/socks), number atlas offset, yaw, height/build scale. This is what the prototype does with shared materials and an atlas, minus true instancing.
- **Numbers:** a curved atlas decal (prototype) is crisp and cheap. Camera-facing labels are not needed for static images.
- **Export tier:** render the same scene at 2× with a 4096 shadow map and 4× MSAA off-screen. This is feasible, and static image export is a clean place for the high-quality path.
- **Poses:** static pose variants only for now.

## 7. Mobile, offline, Android

- Estimated viable (unverified): B-class at ~300k triangles with instancing on current Samsung A-series and above. Entry devices are an open question.
- Risks: two WebGL contexts (Pixi + three) on low-RAM Android, context loss, export of a second canvas, and texture memory at DPR 2–3.
- Offline: procedural needs no extra assets. A GLB needs the glob change and a first-run precache check.
- Load: a lazy chunk of ≈190 KB gzip (three) plus the model. It must not enter the main bundle path (the Goal View lens is already lazy and flag-gated).
- WebGL2 required for a few features. A WebGL1/low-end fallback → Classic is mandatory.
- TWA: no repo config; **to be tested on device.**

## 8. Future compatibility

- Facing: supported (per-instance yaw). Board heading data exists at runtime for moving tokens; Slate static players probably have no facing. Verify before promising it.
- Alternative static poses: supported (pose variants or blendshapes).
- Walk/run/kick/tackle and Tactical Play animation: a **skinned GLB + AnimationMixer** is the usual route, which argues for authoring the mesh *rigged* now even if the first release is static. Instancing skinned meshes is harder (a vertex-texture approach). This is deliberately out of scope.

## 9. Proposed UX and isolation

An optional **Appearance: Classic | 3D Players** selector inside Goal View only.
- Classic remains the default and the automatic fallback.
- It can live entirely in the Goal View hook/lens (`useGoalView`) and persist nothing, or at most a local UI preference.
- Saved boards, player data, the animation engine, 2D tokens, Tactical Slate/Play behaviour, Event Stats and Notes are untouched.
- Not implemented in this phase.

## 10. Licensing

- This prototype uses **no third-party assets**. Code is original; three.js is MIT. No fonts shipped (the prototype fell back to system fonts for numbers).
- Any future GLB needs a verified licence: commissioned work with assignment, or CC0. **Mixamo, Sketchfab CC-BY and sports-game extracts need legal review**; I would not rely on them. Fonts: confirm the licence of whatever numeral face is bundled.

## 11. Risks and potential regressions

1. Second WebGL context and context-loss on Android.
2. Camera mismatch between the Pixi lens and the 3D scene (mitigated by reusing `goalViewCamera.ts`).
3. Export compositing or tainted-canvas failures.
4. Players over/under goal-frame ordering. The current design deliberately draws players over goals.
5. Hidden-token pass must not leak into Top-Down (the existing README documents draw-order restoration).
6. Texture memory growth and the 6 MiB precache cap.
7. Scale illusion: true-scale players are unreadable at Camera C (§0.2). A "presentation scale" or auto-zoom is a product decision.
8. Kit contrast against the pitch (white or green kits on green grass).

## 12. Recommended approach

1. **Commission or author one rigged B-class model** (~10k tris, Draco/Meshopt GLB) with a team-tint mask and a number atlas. Do not push procedural quality further.
2. Build **Option 2** (3D ground = lens texture) behind the existing Goal View flags, with **Option 3** sprite impostors as a low-end fallback.
3. Offer a **higher-quality export tier** (2× supersampling, large shadow map).
4. Keep **Classic the default** and the automatic fallback.

### Phases and effort (estimates, not measurements)

| Phase | Scope | Est. |
|---|---|---|
| 1 | Art direction + authored model + licence sign-off | 2–4 wk (artist) |
| 2 | Three scene from the lens texture, camera sync, instanced players, kits/numbers | 3–5 wk eng |
| 3 | Selector, fallback, context-loss, export tier, offline glob | 2–3 wk eng |
| 4 | Samsung/Android device matrix, perf tuning | 1–2 wk |
| Total (B) | | **≈ 8–13 weeks** |
| Procedural A-class only | no art phase; lower ceiling | ≈ 5–7 weeks |

### Files likely to change (later, after approval)
`src/experimental/goal-view/sequenceGoalView.tsx` (appearance state, `useGoalView`), `createGoalViewLens.ts` (hide token layer, expose board texture), `slateGoalView.ts`, `goalViewCamera.ts` (read-only reuse), `src/features/vision-tactics/TacticalPlaySurface.tsx` and `src/pages/TacticalPadLiteClean.tsx` (selector, export path), `vite.config.ts` (SW globs, chunking), plus a new `players3d/` folder and tests.

### Required regression tests
- All existing `src/experimental/goal-view/*.test.*` unchanged and green.
- Classic output pixel-identical before/after (all three modes, both boards).
- Top-Down byte-identical after visiting 3D.
- Fallback tests: asset failure, context loss, init failure → Classic.
- Export tests: PNG matches the screen, 3D export reliability loop, recording.
- Saved plays / board data unchanged.
- A new Guardian/CI check for bundle size and chunk isolation.

### Device acceptance criteria (proposed, to be agreed)
On at least two Samsung phones and one tablet (including a low-end model), over TWA and the browser:
- sustained **≥ 30 fps** during orbit with 30 players;
- **≤ 2 s** to the first 3D frame after a warm start;
- **20/20** successful PNG exports, including under memory pressure;
- **10 mode switches** without a context loss or leak;
- full function in **airplane mode**;
- automatic Classic fallback verified.

Until that testing is done, no performance or Samsung claim should be made.

---

## 13. Reproducing the prototype

```bash
cd lab/goal-view-3d-players
npm i                      # three + esbuild only (isolated package.json)
npx esbuild src/main.js --bundle --minify --format=iife --outfile=dist/bundle.js
node capture.mjs '[{"name":"B_team","q":{"concept":"B","view":"team","w":1600,"h":1000}}]' out
```

Query params: `concept=A|B|C`, `view=front|rear|three|team|behind|elevated`, `who=S7`, `scale`, `w`, `h`. Rendered in headless Chromium with software GL.

---

## 14. Owner approval gate

I have stopped here. Needed from you:
1. Do you accept that the premium target needs an **authored asset** (B-class), rather than more procedural work?
2. Which direction: A (tactical style), B (recommended basis), or C as an export-only tier?
3. Approve or change the **presentation-scale** question (§0.2).
4. Approval of the implementation plan and phases above.
