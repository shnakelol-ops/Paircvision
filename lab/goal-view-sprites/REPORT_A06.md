# Goal View — Phase A0.6: refinements + production integration plan (lab only)

**No production change, no new dependency, no saved-board change, no merge. Stops at the owner approval gate.**
Labels: **[M]** measured · **[E]** estimate · **[N]** not measurable here (no real devices; headless SwiftShader → no valid frame timings).
Evidence: `out/a06/measurements_a06.json`, `out/a06/cmp_*.png`, per-device PNGs, `fitpitch_coverage.json`. Re-run: `sh demo-link/build.sh`, `node demo-link/measure_a06.mjs out/a06`, `node demo-link/shoot_a06.mjs out/a06`.
The production plan is in **`PRODUCTION_PLAN_PLAYERS_GOAL_VIEW.md`**.

## Lab changes (demo-link)
* Size: **Small ×2.0 / Normal ×2.6 (default) / Large ×3.0**. Fixed scaling + smooth height law retained; Adaptive/Physical removed from the UI.
* **Numbers On/Off** (shader uniform; team shaders rebuilt on toggle) and **Arrows On/Off** (route arrows drawn under the sprites on the ground plane, faded during playback; hide-only). Heading debug arrows moved to Options as a separate lab aid.
* **Export PNG** (stage extract) — used by the tests below.
* **Fit Pitch** button + fit modes Pitch / Players / Action zone; **Elevated** view preset (≈50°).
* Zoom limits: framing cap and interactive zoom cap (below).

## Results
| Requirement | Result [M] |
|---|---|
| Positions / paths / timing / facing unchanged by size, numbers, arrows | 6 full simulations (base, no numbers, no arrows, neither, ×2.0, ×3.0): **identical tick count (256), position hash and route sample counts** |
| Ground anchoring | max error **2.3–2.8·10⁻⁵ px** at ×2.0/2.4/2.6/3.0; store unchanged |
| Arrows hide-only | Route data and playback identical with arrows off (above). Only the picture changes |
| Numbers/arrows independent + in exports | PNG hashes: all four on/off combinations differ (4 distinct); same state exported twice is byte-identical |
| Console errors | none on any device profile |

### Higher camera elevation (kickout pod / man / press / overload, ×2.6, best yaw per elevation)
Mean visible % of each player (kickout): **93 → 95 → 97 → 99 → 99 %** at 30/40/50/60/70°; man/press/overload already 97–100 %.
Cost: sprite height falls with tilt (tablet kickout 210 → 172 → 140 → 132 → 114 px; man-to-man 106 → 62 → 41 px at 30 → 50 → 70°).
**Recommendation: an "Elevated" preset at ≈50°** (97 % visible, ~⅔ of the 30° height). 60–70° buys only +2 pt visibility for −35 % size, and is where players start to look like tokens. Kickout pods prefer yaw ≈ −10°, structures (man/press/overload) prefer a side-on yaw ≈ −60° [M]. Screenshots: `cmp_phone_portrait.png` (normal vs elevated clearly separates overlapping players).

### Maximum zoom
* **Framing cap:** auto-fit never makes Large (×3.0) taller than **30 %** of the viewport (independent of chosen size, so framing never moves when size changes). Measured Large heights: kickout pod phone portrait 95 px (14 %), tablet 236 px (31 %), whiteboard 311 px (31 %); press ≤ 17 %.
* **User zoom cap:** median player ≤ **50 %** of viewport height (pinch/wheel). Resulting max zoom ×1.6 (tablet/whiteboard, kickout) to ×6 (press, phone).
* Whiteboard/tablet: at the cap Large reads as a 2–3 m figure on a 1920×1000 board; nothing stretches because frames are 192 px baked — upscaling beyond ≈1.6× the 192 px frame blurs, which is the real reason for a cap [E].

### Portrait framing (360×680, 412×780)
Pitch-fill of the viewport with the whole pitch visible: previous diagonal framing **12.5 %**; sweep of yaw/elev found best **48–49 % at 65°/0° but players only 9–10 px**; chosen portrait Fit Pitch (yaw −12°, 62°) → **37.7 %** with whole pitch (and goal posts) in frame. Default portrait framing remains *Action zone* (players ≈ 29 px at ×2.6 on 360×680, pitch 61 % fill). **Fit Pitch is retained** (button + mode); it is for orientation, not for reading players on a phone — a coach would pinch/Focus from it. [M]; phone sprite sizes in Fit Pitch are small (9–14 px) by geometry, not a bug.

## Not measurable
Real Samsung devices, touch ergonomics, GPU time/memory, thermals, battery, real offline install. [N]
