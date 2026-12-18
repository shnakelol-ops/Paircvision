# Goal View — Phase A0.5: player visibility & scale (lab only)

Extends the A0.4 prototype in `lab/goal-view-sprites/demo-link/`. **No production change, no new animation engine, no saved-board change, no merge.** Labels: **[M]** measured · **[E]** estimate · **[N]** not measurable without real devices.
Evidence: `out/a05/measurements_a05.json`, `out/a05/cmp_*.png`. Rebuild: `sh demo-link/build.sh`; re-measure: `node demo-link/measure_a05.mjs out/a05`.

## What changed in the demo
* **Size ×2.0 / ×2.4 / ×2.6 / ×3.0**, **×2.4 is the initial setting** (`?scale=` overrides).
* **Goal only (full screen)** is now the default layout; **With board** restores the split view (`?layout=split`). The store/engine/token sync is unchanged; the flat board is simply not drawn when hidden.
* **Test scenes** (lab layouts using the same store, orchestrator and routes): Kickout pod (14 players in ≈ 15 × 10 m), Man-to-man (every B marker goal-side of its A player and shadowing its run), High press (7 pressers closing on a ball carrier), Overload (8 v 5 on one wing). Plus *Default*.
* **Options** panel: Scaling Fixed/Adaptive, Height law Physical/Smooth, Fit All/Action zone, Speed, Facing, Arrows, Undo/Redo/Save/Revert. Tests panel gained Anchor, Height sweep, Zoom sweep and Readability.
* Camera framing is computed for a fixed reference size, so changing Size never moves the camera: same positions, bigger players.

## Requirements → evidence
| Requirement | Result |
|---|---|
| Exact ground positions / foot anchoring at every scale | Anchor recomputed from the **vertex buffer sent to the GPU** vs the projected ground point: max error **3·10⁻⁵ px** at all four scales (float32 precision) [M]; store positions identical across scale changes [M]. |
| Paths, timing, facing, Vision V3 sync unchanged | Full orchestrator simulation at ×2.0 and ×3.0: identical tick count and identical hash of every position + heading every tick [M]. Scale is a view-only multiplier. |
| Shadows scale naturally | Shadow is baked into each sprite frame, so it scales (and stays attached to the feet) with the figure by construction; visually checked in `cmp_*` strips at ×2.0/×2.4/×3.0. |
| Camera-dependent scaling without size jumps | See next section. |
| Crowded scenes | See readability table. |
| Device comparison | See table; **nominal CSS viewports, not real Samsung devices [N]**. |
| Full-screen Goal View | Done (default). |

## Size-jump investigation [M]
1. **Found a real pop in A0.3/A0.4:** the baked frames have different head-to-foot heights per elevation bin (135.6 / 125.6 / 106.6 / 81.6 frame-px at 10/25/40/60°), so a player's size jumped when the camera tilt crossed a bin boundary (and differed between neighbours at different depths). Orbiting through 20→75° tilt: **max 4.05 % height step per 0.25°** (3.58 % per 1° of yaw, from frame-to-frame height differences).
2. **Fix (view-only):** each frame is rescaled so its drawn height follows one continuous presentation law `T(E)=0.5+0.5·cos(E)` (gentler than physical foreshortening, which would shrink players to 26 % at 75°). Result: **0.58 % per 0.25° tilt, 0.40 % per 1° yaw** — the remainder is genuine perspective change, not a pop. Heights at 20°/75°: 31.3 / 18.4 px vs 30.5 / 19.1 physical. Option *Height law → Physical* restores the old behaviour for comparison.
3. **Adaptive scaling:** a global factor `k = clamp(56 px / median sprite height, 1, 1.6)` (continuous, eased over 140 ms, relative sizes preserved, one value for all players — no per-player distortion). Zoom sweep at 1 % steps: **max step 1.00 % per 1 % zoom for both Fixed and Adaptive** (no discontinuity). Effect at ×2.4, full-pitch view, 412-wide phone: height at zoom 0.5/1/2/3 = 10/21/41/62 px Fixed vs 16/33/56/62 px Adaptive. Zoom-in is untouched (k→1 once big enough).
   Trade-off: Adaptive makes wide shots readable but makes player size depend on framing (a coach zooming out no longer sees players shrink naturally). **Recommendation: keep Fixed ×2.4 default, offer Adaptive as an option; revisit after real-device testing.**

## Readability matrix [M] (Action-zone framing, Diagonal view, Smooth law)
Median sprite height (CSS px) / mean visible % of each player's silhouette (box model, conservative) / players ≥ 75 % visible. Heights ≥ ~36 px are my *estimate [E]* for comfortably legible numbers; ≥ 28 px for recognising kit and posture.

| Viewport (nominal) | Kickout pod ×2.0 / ×2.4 / ×3.0 | Man-to-man | High press | Overload |
|---|---|---|---|---|
| Phone portrait 360×680 | 63 / 75 / 94 px | 24 / 29 / 36 | 24 / 29 / 36 | 43 / 51 / 64 |
| Phone landscape 780×340 | 66 / 79 / 98 | 38 / 46 / 57 | 31 / 37 / 46 | 71 / 86 / 107 |
| Tablet landscape 1280×760 | 171 / 205 / 256 | 92 / 111 / 138 | 81 / 97 / 121 | 164 / 196 / 246 |
| Whiteboard 1920×1000 | 226 / 271 / 339 | 137 / 164 / 205 | 109 / 131 / 164 | 221 / 265 / 331 |

Crowding cost (same in every viewport — it depends on scale, not pixels): **Kickout pod mean visible 91 % → 87 % → 82 %** and players ≥ 75 % visible **83 → 73 → 70 %** (×2.0 → ×2.4 → ×3.0); press 95 → 94 → 93; overload 97 → 95 → 93; man-to-man ≈ 100 % (pairs are side by side). Tap picking on visible parts: nearest-centre rule 91 → 87 → 85 % (pod), topmost rule 94 → 94 → 98 % — neither dominates in dense pods; **keep both rules available and prefer "topmost visible" with pinch-zoom** (a finding to carry into Scenario B).
Full tables (all 8 viewports incl. phone 412×780, 915×380 landscape, tablet portrait, 1366×690 whiteboard) are in the JSON.

## Findings
* **×2.4 is a sound default.** ×3.0 clearly helps small screens (phone portrait/landscape heights 36–107 px in wide scenes) but costs ~5 points of visibility in pods; ×2.0 is fine on tablets and whiteboards, where everything is ≥ 80 px.
* **Phone portrait is the weak format:** wide scenes (man-to-man, press) are width-limited to 24–36 px even at ×3.0 → use landscape, the zoom/Action zone, or Adaptive. Phone landscape is workable (31–107 px); tablets and whiteboards are comfortable.
* Whiteboard/tablet sprites become very large in the Action zone (up to 339 px): consider a cap so a pod doesn't zoom into cartoonish scale (the demo caps Action-zone fit at ×6 zoom).
* Pod overlap is a layout problem, not a scale problem: at ×2.4 the numbers on 13 % of silhouettes are partly hidden; real mitigations are tilt (higher camera separates players) and the Focus/zoom tools.

## Limits
Headless software GL: no frame-time/GPU claims. Viewports are nominal sizes, not Samsung hardware **[N]**; legibility thresholds are estimates **[E]**; visible-% uses rectangular silhouette boxes (conservative); scenes are invented layouts. Lab only — production untouched.
