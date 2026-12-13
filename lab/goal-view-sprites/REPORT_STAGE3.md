# Tactical Player — Stage 3 report (controlled production integration)

Branch `claude/intelligent-rubin-4n6u6l`. **Nothing merged, nothing released, no PR.** Behind `VITE_GOAL_VIEW_PLAYERS` (off in public builds).
All browser evidence is headless Chromium on a **software renderer (SwiftShader)**: correctness/lifecycle evidence **[M]**, **not** real-device GPU acceptance, no timing or frame-rate claims, no Samsung/real-device claim.
Raw results: `out/stage3/*.json`; screenshots `out/stage3/*.png`; repeatable scripts `stage3/*.mjs`.

## 1. P0 — Goal View lifecycle
* **Harness destroy→recreate error:** harness-only. The production hook creates one lens per shell and switches with `setEnd`; not reproduced on the real page.
* **Real production defect found and fixed (own commit `b5a5a4d`):** `PerspectiveMesh.destroy()` does not destroy its geometry, so **every Goal View entry leaked the mesh's vertex/index GL buffers** (~1 per switch; 6 → 114 over 102 switches **[M]**). Fix: `meshGeometry.destroy(true)` on detach (5 lines, `createGoalViewLens.ts`).
* Ownership verified: Pixi builds each `PerspectiveMesh`'s geometry privately in its constructor; the render texture is separate and destroyed only with the lens. Two vitest tests pin this (sibling mesh + texture survive).
* Repeatable regression `stage3/lifecycle.mjs` (screenshot-based blank check replaces the WebGL readback): **fixed code PASS** (102 switches: buffer band 3, growth −3; textures/listeners/heap growth 0); **same test against the unfixed lens FAILS** (+81 buffers) → the test is sensitive.
* **With Tactical Player** (`stage3/lifecycle-tp.mjs`, real page, UI-driven): 104 Classic↔Tactical Player switches + Top-Down↔Goal View cycling + Full View ×3 + switching during playback + New Board + WebGL context loss/restore + forced overlay failure + disposal — **all 9 scenarios PASS**; GL buffers/textures/listeners/heap/shader cache/slot band **0** after warm-up; never >1 overlay or ≠1 lens mesh; no blank pitch; sprites redraw after context restore (status stays `on`); forced overlay error → status `unavailable`, Classic players visible, **Goal View stays on**, overlay removed, and a fresh request retries; destroy returns textures 112 → 105 and buffers 90 → 60 (= pre-enable).
* Not covered here: loading a *different saved board* from My Boards (New Board and `importBoardState` round-trip are covered), and a Tactical Sequence board (not in scope).

## 2. What changed (production)
`createGoalViewLens.ts` (P0 fix), `sequenceGoalView.tsx` (optional `setElevation`, optional camera-row `extra`), `TacticalPadLiteClean.tsx` (+41 lines: controller creation, Tokens-menu entry, camera-row switch, rugby = unsupported), `vite.config.ts` (atlas precache, only in builds that include the feature), `public/tactical-player/` (24 atlases + manifest, 660 KB), and new `src/experimental/goal-view/tacticalPlayer/` (controller, layer, shader, assets, prefs, heading, maths, menu, flag, hook) + tests. Stage 2 plumbing reused as-is. **No** saved-board schema, `playerTokenStyle`, Guardian/CI/baseline, `lab/event-stats`, Tactical Play or rugby changes.

## 3. Design as built
* One retained lens; Classic↔Tactical Player is a state flip inside stable hooks; any overlay error → Classic Goal View.
* Stable player IDs, Slate kit/GK/label resolvers, Slate projection, ball graphics + carry offsets, Slate playback, drawing controller — all unchanged. Heading from consecutive positions with the validated teleport guard (>12 world units resets).
* UI: Tokens menu → **Tactical Player** (launcher + View [Classic | Tactical Player], Size [Small ×2.0 | Normal ×2.6 | Large ×3.0], Player Labels On/Off, Movement Arrows On/Off, Camera [Elevated 50° | Fit Pitch]); plus a one-tap Classic↔Tactical Player switch in the camera row. 44 px targets on phone and tablet **[M]**. Choosing Tactical Player from Top-Down opens Goal View (the only place it draws). Prefs per device (`paircvision_tactical_player_v1`), Classic default, never saved with a board.
* Movement Arrows Off hides exactly straight/curved/dashed arrows and wavy lines — **plain line stays** (verified on a real exported frame) — only while sprites are drawing; Top-Down always restores them; saved board state byte-identical **[M]**.

## 4. Feature parity (`stage3/parity-tp.mjs`, real page) — PASS
15v15 (30 players) and reduced rosters (sprites == Slate views == drawn); GK override colour reaches the GK sprite; different team colours and `hoops`; unmasked patterns (stripes…) fall back to plain without error; number/initials/name labels equal Slate's resolver output string-for-string; Labels Off hides them; free ball (billboard), ball attached via the real Ball tool (stays beside its holder), cones + mannequin still drawn; overlay hides exactly players+ball layers; `importBoardState` round-trip keeps sprites in step; size heights 25/33/38 px (ratios 1.32/1.15 ≈ 2.0:2.6:3.0). Routes/phases/playback covered by the lifecycle scenarios; Shape Links, Practice Areas, Angled Zones are untouched world layers rendered by the unchanged lens (no dedicated pixel test — see §9).

## 5. Offline (`stage3/offline-tp.mjs`, real production build via `vite preview`) — PASS
Online install: 25/25 `tactical-player/` files in the Workbox precache; network cut; reload; board loads; Tactical Player renders; **16/16 atlas requests answered 200 by the service worker**. Precache: flag-on 43 → 67 entries (4240.8 → 4862.8 KiB, +≈622 KiB, the accepted cost); flag-off build 43 entries / 4263 KiB (+22 KiB of bundled code, atlases not precached).

## 6. Export (`stage3/exports-tp.mjs`) — PASS
Exported PNG, the app's own `exportBoardSetupAsPng` + `generateQuickBoardThumbnail`, and the live recording stream all carry the sprites; size, labels, arrows, Elevated and Fit Pitch each change the exported image; arrows back on restores it exactly. Existing thumbnail/Goal View export behaviour untouched (Q3).

## 7. Regression / CI (sandbox, Linux)
Full vitest **4451/4451** (1316 files; 26 new tests); test-integrity guard **0 failures, 0 review-required** (baseline 4425); `tsc -b` baseline **0 new** (53/53 known); `vite build` passes (flag on and off). No test removed/skipped/changed except typing one of my own Stage 2 tests.

## 8. Screenshots
`out/stage3/{phone,tablet}-{portrait,landscape}_{1_classic_goalview,2_tactical_player,3_menu}.png`, `export_*.png`, `parity_*.png` (software renderer).

## 9. Findings, limits and remaining real-device acceptance
* **Phone legibility:** at the default whole-pitch camera, Normal players are small on a phone portrait (~14 CSS px tall); labels were as tall as the figures, so they now scale with sprite height (min 60%). Large / Elevated / Fit Pitch / Near camera help; **owner judgement on a real phone is needed.**
* **Attached ball** sits at Slate's carry offset (retained as instructed), which looks ~1.2× a player-height away at the whole-pitch camera. Ball is drawn at ~0.55 m × player scale (a real ball would vanish).
* Shorts/socks/gloves/number colours are **derived** from Slate's 3 kit fields (documented approximation); only `plain`/`hoops` patterns have masks (others plain).
* Shirt numbers on the sprite exist for 1–16; floating labels use Slate's resolver for any text.
* Equipment is drawn behind sprites (accepted V1 limit). Shape Links / Practice Areas / Angled Zones have no dedicated sprite test.
* **Not measured / needs real devices (Samsung etc.):** frame rate and input latency, GPU/driver differences (SwiftShader only), memory under real load, texture-upload hitches on first use, thermal behaviour, real WebGL context loss on mobile, true appearance (colour/AA/mip quality), installing the PWA over a real network.
* Private preview link: **not available from this environment.** The existing branch-preview mechanism targets a different branch; to preview, build this branch with `VITE_GOAL_VIEW_PLAYERS=true` (e.g. as a Vercel preview env var). Local build and scripts are reproducible.

## 10. Updated estimate
Remaining to a releasable state (excluding owner review): real-device pass + fixes ≈ 3–4 days; visual polish from that review (labels/size defaults, optional ball/kit refinements) ≈ 2–3 days; Shape Links/Practice Area/Angled Zone pixel tests + saved-board load test ≈ 1 day; rollout (flag, staged enable) ≈ 1 day. **≈ 7–9 working days**, down from the Stage 2 estimate; dominated by real-device findings.
