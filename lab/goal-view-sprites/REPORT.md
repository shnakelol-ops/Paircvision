# Goal View Player Audit — Follow-up: Pre-rendered Sprite Approach

Status: **audit and isolated prototypes only.** Nothing in `src/`, the root `package.json`, CI, Guardian, saved board formats, Tactical Slate or Tactical Play was changed. Nothing is merged and no PR is open. Work is in `lab/goal-view-sprites/`, with its own `package.json` (Pixi 8.18.1, the same version as production; three.js is used only for the offline bake). Stopped at the owner approval gate.

---

## 0. Verdict in five lines

1. **The sprite approach works, and the evidence is real Pixi output** (not concept art). Dynamic team colours, jersey patterns, back numbers, baked shadows, real production camera maths and static export all work in an isolated Pixi 8 page.
2. **It reuses the existing Goal View architecture.** The mock-ups call the unmodified `createGoalViewProjection()` for positioning, ground anchoring, perspective scale and depth sort. There is no second WebGL renderer, and export is the existing Pixi `extract` path.
3. **Visual quality is at least Concept B's and in practice closer to C's.** Baking is offline, so the sprites use the ~39k-triangle model at zero runtime cost, plus baked shadow and ambient shading. It is still the same procedural mannequin-class model, so the *authored-model* conclusion from the first audit still stands. The sprite route removes the runtime penalty of a rich model, not the need for a good one.
4. **Best fit is the behind-the-goals camera and close camera work** (agreed in your review). At default Camera C, a ×2 player is only ~14 px tall and detail is not readable. That is a camera/size limit, not a sprite limit.
5. **Estimated effort is about 5–7 engineering weeks (plus art), versus 8–13 for three.js**, with lower runtime risk. These are estimates. Samsung performance is **not** measured.

---

## 1. What is real, what is not

| Label | Items |
|---|---|
| **ACTUAL — Pixi 8 working prototype output** (exported through `renderer.extract`, the same path as the app's Share Image) | all of `out/mock/`, `out/scale/`, `out/closeup/` and the `out/sheet_*.jpg` sheets |
| **ACTUAL — offline bake output** (three.js renders of the model) | `assets/main_*` (256 px frames), `assets/hi_*` (512 px frames), `out/snap/` |
| **Artistic concept imagery** | **None.** No image-generation tool is available; I have not mocked anything up by hand |
| Reused production code, unmodified | `goalViewCamera.ts` (projection, ground scale, depth), `goalViewGoalGeometry.ts` (goals) |
| Re-created (not the app's own pixels) | pitch texture (production grass bands/colours and GAA markings redrawn), team kits (Shamrocks white/green, Carraturk blue/gold, GK orange / black-lime — **invented for the demo**), the player model |
| Not integrated | the prototype is a standalone page. The real lens, token layer, Slate and Sequence were not touched |

**Honest limits of the prototype:** the pitch is not the app's exact texture; the model is the same procedural player as before (so hands, faces and cloth are still simple); facing is "towards the ball" for demo; no device testing.

---

## 2. How the prototype works (the part that answers questions 1, 3, 4, 5)

**Bake (offline, 13 s for everything, `bake.mjs`).** One model is rendered with an orthographic camera into transparent frames:
- **16 directions × 4 elevations (10°, 25°, 40°, 60°) = 64 frames per sheet**, one 2048×2048 sheet at 256 px per frame. 8-direction use is simply the even frames of the same sheet.
- **Pass 1, "beauty":** the model with *white* albedo on every tintable part, lit with a fixed light, soft self-shadow and a baked ground shadow, supersampled 2× and downsampled. Skin and hair are also white, so they can be tinted.
- **Pass 2, "data":** an opaque RGB image per frame. R = region id (jersey, secondary trim, shorts, socks, gloves, number area, skin, hair, none). On the number area, G and B hold the number-patch UV.
- **Jersey patterns are just mask sheets.** Plain, band and hoops are three extra ~225 KB mask sheets. No extra beauty art is needed.

**Runtime (Pixi).** For each player:
1. Project the foot point with the production projection → screen position, which is the ground anchor (sprite origin = the baked foot point).
2. Scale = projected px-per-metre at that spot × presentation scale.
3. Pick direction = player facing relative to the camera (works with orbit yaw too).
4. Pick elevation bin from the ground foreshortening (`along / across` = sin(elevation)).
5. Composite the beauty frame × team tints, and look the back number up in a shared atlas through the number UV. Cache the result.
6. Depth-sort with `depthOf()`.

→ **Shared assets:** the same two sheets serve every team colour, skin tone, hair colour and number (1–15+). There are no per-team or per-number images. Per-player cost is one small cached texture.

---

## 3. Mock-ups (all Pixi, same 30 positions, same cameras)

All four cameras go through the production `createGoalViewProjection`:
- **Default:** Camera C. **Elevated tactical:** the production orbit at 60° tilt. **Half-pitch:** orbit zoom 1.9 aimed at the attacking half.
- **Behind-the-goals:** a custom camera (height 14, 40 behind, aim 80, crop 30) through the *unmodified* projection. The existing fit logic wastes the bottom third of the frame for a low camera, so a behind-goals preset would need its own framing (small work, noted in §7).

| Mock-up | Scale | Number overlays |
|---|---|---|
| A | ×1.0 (true scale) | no |
| B | ×2.0 | no |
| C | ×2.0 | yes, for players under 40 px tall |

Files (A → B → C left to right in each sheet):

| Requirement | File |
|---|---|
| Default full-pitch | `out/sheet_cam_default.jpg` |
| Behind-the-goals | `out/sheet_cam_behind.jpg`, 1:1 crop: `out/sheet_behind_1to1_crop.jpg` |
| Elevated tactical | `out/sheet_cam_elevated.jpg` |
| Half-pitch | `out/sheet_cam_half.jpg` |
| Static export | every `out/mock/*.jpg` was produced by `renderer.extract` (the same path as Share Image) |
| Scales ×1 / 1.5 / 2 / 2.4 | `out/sheet_scales_default.jpg`, `out/sheet_scales_behind.jpg` |
| Individual close-ups | `out/closeup/closeup_{S,C,SG,CG}_256.jpg` (256 px set), `…_hires512.jpg` (512 px set), 8 directions at 25° elevation |
| Angle snapping evidence | `out/snap/yaw_snap_strip.png`, `out/snap/snap_metrics.json` |

### Measured player height (CSS px, 540×800 portrait; behind-goals 960×600)

| Camera | ×1.0 | ×1.5 | ×2.0 | ×2.4 |
|---|---|---|---|---|
| Default (median / max) | 7.0 / 7.9 | 10.6 / 11.9 | 14.1 / 16.0 | 17.0 / 19.2 |
| Behind-goals (median / max) | 12.4 / 27.8 | 18.7 / 41.8 | 24.9 / 55.9 | 29.9 / 67.2 |
| Half-pitch (median) | 13.1 | n/a | 26.3 | n/a |
| Elevated 60° (median) | 3.8 | n/a | 7.7 | n/a |

(Exports are 2× these in pixels.) Reading: **true scale is legible as a shape only on the behind-goals and half-pitch cameras. At the default and elevated cameras even ×2.4 stays under 20 px, so number overlays (Mock-up C) or a close camera are needed there.** This confirms the first audit's finding; sprites do not change the geometry of the camera.

### Visual assessment
- **Behind-the-goals at ×2:** convincing. Back numbers, kit patterns, GK contrast, grounded shadows and the net/goal frame read as a premium tactical image at the nearest 6–8 players. This is the strongest result.
- **Close-ups:** good at 256 px and sharper at 512 px; the limit is the model (still mannequin-like hands, simplified face/cloth), not the sprite format.
- **Scale:** ×2.0 is the best compromise on the behind/half cameras. ×2.4 starts to crowd the marking pairs (adjacent players overlap). ×1.5 is a reasonable "realistic" option. True scale reads as a realistic wide shot but small.
- **Number overlays (C):** necessary on default/elevated views. They collide when two players are adjacent (the marking pairs), so a production version needs simple collision avoidance. They are a Pixi `Graphics`+`Text` pill and cost nothing in assets.

---

## 4. Answers to the investigation questions

1. **Single authored model → transparent sprites:** yes, proven (13 s bake). The model is the quality ceiling. Since baking is offline, a far richer (even 100k+ triangle, subdivided) authored model is affordable, which three.js cannot do at runtime on phones.
2. **8 vs 16 directions, elevation variants** (measured against exact renders of the same model, silhouette+shadow IoU):
   - Direction snapping (48 test angles at 25°): **16 dirs mean 0.923 (worst 0.851)**, **8 dirs 0.846 (worst 0.675)**, 4 dirs 0.756. 8 directions is visibly "popping" at the worst-case angle; **16 is the safer default**. For static images either is acceptable (see the strip).
   - Elevation snapping with bins 10/25/40/60: exact bin = 1.00; worst gaps are 33°→40° (mean 0.79), 50°→40° (0.70), 70°→60° (0.58), 17°→10° (0.89). **The elevation bin is the larger error, not yaw.** In the mock-ups the median elevation error was 1.9–7.0° depending on camera. Mitigations to test: 6–8 bins, or cross-fading two bins. Not built.
3. **Colours / patterns / numbers without thousands of assets:** yes. Tint regions + pattern mask sheets + a number atlas. Total unique images: 2 beauty sheets, 4 mask sheets, 1 atlas per number colour pair.
4. **Existing positioning, perspective and ground anchoring retained:** yes, proven by reusing the real projection unchanged (foot anchor, scale, depth order). Compromise below: sprites are baked orthographically, so there is no per-pixel perspective distortion of the body.
5. **Lightweight shadows / baked lighting:** the ground shadow and self-shadow are baked into the beauty frame; no shadow maps at runtime. The light is baked **relative to the camera**, so it stays consistent in screen space, including under orbit. The shadow direction does not follow the pitch perspective, and "sun" cannot be moved at runtime.
6. **True scale vs ×1.5 / ×2.0 / ×2.4:** see §3. Suggested default ×2.0 (adjustable), with a presentation-scale control as a product decision.
7. **Number overlays:** built (Mock-up C); works, needs collision handling.
8. **Tactical Play without skeletal animation:** *partly.* Yaw can follow the heading frame by frame, so players turn and slide. There is no gait, so movement looks like gliding, and feet do not match speed. Walk/run cycles would be extra baked frames (§6) and are a separate decision.

---

## 5. Engineering comparison: sprites vs the three.js proposal

| | **Sprites (this prototype)** | **three.js overlay/scene (previous audit)** |
|---|---|---|
| Development effort (estimate) | **~5–7 wk eng** (bake tooling ~1; Pixi sprite layer + compositor + overlays ~3–4; fallback/tests/devices ~1–2) + art | ~8–13 wk (incl. 2–4 wk art) |
| Quality of model that can be afforded | very high (offline, any triangle count) | ~10k triangles per player on phones |
| Runtime renderer | existing Pixi, 30 sprite draws, **no second WebGL context** | adds three.js (~188 KB gzip measured) and a second GL context on Android |
| Camera freedom | fixed bins: 16 directions × a few elevations, light baked to camera; frame popping under orbit; no true parallax | free camera, real lighting, real depth with goals |
| Asset size (measured) | beauty sheet **1.03 MB PNG / 218 KB WebP**; masks ~225 KB each (3 patterns outfield); GK 1.1 MB / 233 KB + 226 KB. **≈1.35 MB shipped** (WebP beauty + PNG masks, outfield + GK) | GLB ~0.3–0.6 MB (estimate) + three.js |
| Memory (measured / estimated) | decoded sheet = 16.8 MB raw each; the prototype decodes 6 sheets on the CPU (~100 MB — **too much as built**); per-player cached textures 30 × 256² = ~7.9 MB. **Frames could be ≈192 px** (see below), which would cut sheet memory 2–4× | player textures **measured 17.7 MB** (B) with 305k triangles on screen |
| Rendering complexity | low: positions + sprite scale + sort | high: scene, camera sync, instancing, shadows, compositing two canvases |
| Image export | **same single Pixi `extract`** (measured 60–105 ms to extract, 0.17–0.48 MB PNG, software GL) | must composite two canvases, new failure modes |
| Offline | PNG/WebP must be added to the Workbox `globPatterns` (currently `js,css,html,svg,json,webmanifest,woff2`) | same for a GLB |
| Licensing | bake from our own authored model; sprites derive from it. Needs the model's licence to cover **derivative rendered images** | model + three.js MIT |
| Samsung performance risk | **lower in principle** (no 3D pass), **not measured**. Main risk: CPU composite cost per sprite (measured 1.5–3 ms each on a desktop software-GL host, ~50–90 ms for 30; a phone could be several times slower — estimate) | higher: second context, ~300k triangles, shadow maps |
| Camera/zoom limits | magnification stays **below 1×** on all cameras (0.1–0.77 device px per sprite px, measured with DPR 2), so 256 px frames already oversample; extreme close-ups need the 512 px set | none |

**Memory options (computed from frame size; not measured on device).**

| Option | Frames per sheet | Frame px | Raw sheet |
|---|---|---|---|
| As prototyped | 64 | 256 | 16.8 MB |
| 16 directions × 3 elevations | 48 | 192 | 7.1 MB |
| 8 directions × 3 elevations | 24 | 192 | 3.5 MB |
| Above, GPU-compressed (ASTC/ETC2, estimate) | | | ~1–2 MB |

Because measured magnification never exceeds 0.77, a ≈192 px frame is the right target, not 256 (at DPR 3 the nearest player would be ≈1.15×, so 192 is the floor, not 128).

---

## 6. Visual compromises and architectural limits (disclosed)

1. **Orthographic baking:** bodies do not show per-pixel perspective, so players near a wide-angle camera look slightly "pasted"; fine at tactical distances.
2. **Frame popping:** 16 directions × a few elevations means visible steps when a player turns or when the camera orbits or tilts. Static images mostly hide it; live orbit shows it (not tested).
3. **Light follows the camera:** baked, no sun control, the shadow doesn't follow ground perspective.
4. **No true occlusion with the goal net/frame:** the production design draws players over goals; the sprites follow that (the GK stands in front of the net).
5. **Tint is a multiply on a white-lit render**, so strongly saturated or very dark kits (black) lose some lighting contrast. It looked right for these four kits; more kits need checking. Fabric highlights are baked and not kit-specific. I did not measure the tint-vs-direct-render difference.
6. **Skin and hair tones are tinted;** face features are fixed.
7. **Pose variety:** one outfield pose and one GK pose only. More poses = more sheets.
8. **Lens fit:** the existing fit logic is made for the high Camera C; a low behind-goals camera leaves empty foreground (visible in the sheets). It needs its own framing.
9. **Number overlays** collide for adjacent players.
10. **Tactical Play:** turning works; there is no gait. Walk/run cycles would need extra frames: e.g. 8 phases × 8 directions × 2 elevations = 128 frames per run-cycle sheet at ≈192 px (estimate), several MB, i.e. a separate decision.
11. **Mipmaps** were enabled on the sprite textures for the final renders; without them minified sprites shimmer.

---

## 7. How it would fit the existing Goal View (for the later implementation plan)

- Sprites are screen-space Pixi sprites drawn after the lens mesh, exactly like the existing goal underlay. The token layer must be hidden in the offscreen board pass (the lens already manipulates token nodes there), with positions and headings read from the tokens. **Heading availability for Slate players is unverified.**
- Appearance selector: Classic | 3D Players, stored nowhere (or a UI preference). Classic stays the default and the fallback. Saved boards, player data and the animation engine are untouched.
- Likely files (after approval): `createGoalViewLens.ts` (hide tokens, expose positions), `sequenceGoalView.tsx` / `slateGoalView.ts` (appearance state), a new `players-sprites/` folder (compositor, sheets, overlays), `vite.config.ts` (add `png,webp` to SW globs), plus the selector in the two board pages.
- Required tests: existing `goal-view/*.test.*` unchanged and green; Classic pixel-identical; Top-Down byte-identical after visiting 3D Players; fallback on asset-load failure; export parity with screen; sprite selection unit tests (direction/elevation/anchor); asset presence in the precache.

## 8. Effort and phases (estimates, not measurements)

| Phase | Scope | Estimate |
|---|---|---|
| 0 | Art: authored model sign-off and licence confirmation (derivative images) | 2–4 wk (artist; parallel) |
| 1 | Bake tooling productionised, asset budget (≈192 px, WebP/ASTC), elevation bins | ~1 wk |
| 2 | Sprite layer in the lens: positioning, selection, GPU tint or cached composite, depth sort, token hiding | ~3 wk |
| 3 | Selector, fallback, export parity, number overlays with collision handling, precache | ~1–2 wk |
| 4 | Samsung/Android device matrix, perf tuning | ~1–2 wk |
| Total engineering | | **~6–8 wk including devices**; ≈5–7 without the device matrix |

## 9. Device acceptance criteria (proposed, to be agreed)

On ≥2 Samsung phones and 1 tablet incl. a low-end model, in browser and TWA:
- first 3D Players frame ≤ 2 s from warm start; sprite composite for 30 players ≤ 150 ms (otherwise GPU tint);
- 20/20 successful PNG exports;
- orbit/tilt at ≥ 30 fps with 30 players;
- sheet memory within an agreed budget (target < 20 MB GPU);
- airplane-mode operation, Classic fallback on asset failure, no context loss over 10 mode switches.

No performance or Samsung claim should be made until this is done.

---

## 10. Recommendation and approval gate

**Recommend the sprite route as the primary plan** and defer three.js unless you later need a free camera or live lighting. It gives the best visual result for the smallest engineering investment, keeps Pixi/one canvas/one export path, and the baked quality is not constrained by phone triangle budgets.

Needed from you:
1. Approve the sprite direction (with the §6 compromises) or keep three.js as the alternative.
2. Presentation scale: default ×2.0 with a control, or fixed? Number overlays on by default for distant players?
3. Authored model: commission one (recommended) or continue with the procedural one?
4. Whether a custom behind-goals camera preset (own framing) is in scope.
5. Whether walk/run frames for Tactical Play are a future phase.

## 11. Reproduce

```bash
cd lab/goal-view-sprites && npm i          # pixi.js 8.18.1 + three + esbuild (isolated)
npx esbuild bake/bake.js --bundle --format=iife --outfile=dist/bake.js
node bake.mjs full "" main                  # sheets -> assets/
npx esbuild mock/mock.js --bundle --format=esm --outfile=dist/mock.js --loader:.ts=ts --target=es2022
node shoot.mjs '[{"name":"B_behind","q":{"mock":"B","cam":"behind"}}]' out/mock
node snap.mjs                               # direction / elevation snapping metrics
```

Query params: `mock=A|B|C`, `cam=default|behind|elevated|half`, `scale`, `yaws=8|16`, `dpr`, `mode=closeup&team=S|C|SG|CG`.
