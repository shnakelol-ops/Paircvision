# Stage 7 — Final owner visual polish (Large size, goalkeeper facing, attached ball, Movement Arrows)

Status: ready for final owner visual approval on the private Samsung preview. Nothing merged or released. Pixel numbers are headless SwiftShader **[M]**, not real-device GPU acceptance. Small and Normal sizes, player models, pitch, shadows, camera framing, menu, feature flag, offline architecture and Classic fallback are unchanged.

## 1. Large size (−12.5%)
Large scale 4.6 / 5.2 / 5.7 → **4.0 / 4.55 / 5.0** (Near / Balanced / Wide; −13.0 / −12.5 / −12.3%). Small and Normal are untouched (unit-tested against the exact Stage 6 values). Smooth interpolation by camera crop and the foot anchor are unchanged.
Median body height, full 15 v 15, same board / camera / viewport [M] (before → after):

| | Portrait Near | Balanced | Wide | Landscape Near | Balanced | Wide |
|---|---|---|---|---|---|---|
| Large | 28.5 → 24.8 | 29.4 → 25.7 | 27.6 → 24.2 | 25.7 → 22.3 | 29.0 → 25.4 | 31.8 → 27.9 |
| Normal (unchanged) | 22.9 | 23.8 | 22.8 | 20.6 | 23.4 | 26.2 |

Note for the owner: Large is now only about 1.08–1.09× Normal. That follows from the requested reduction; if a clearer Small / Normal / Large separation is wanted, the choice is a one-line table change.

## 2. Goalkeeper facing
Cause: a stationary player with no movement heading was given a **team-colour** default (BLUE faces +x, RED −x). Slate teams have no fixed direction (presets and swapped sides put either team on either end), so a keeper at the other team's end looked at their own goal.
Fix (renderer only, `tacticalPlayerHeading.ts`):
- A goalkeeper with no heading faces away from the goal they defend; the defending end is resolved from where the keeper stands (`goalkeeperFacing`), so both ends and both teams work. It is derived in world axes, then projected, so it is correct from every camera yaw and never turns toward the camera.
- Meaningful movement headings still win while the keeper moves (recorded movement included). If a keeper stops with a heading that points back at their own goal for 1.2 s, the stationary default is restored; sideways or into-play headings are kept.
- The teleport guard (phase jumps clear the heading) is unchanged and also resets the settle timer.
- Outfield players are unchanged. No board, token or save data is touched.
Evidence: `stage7/sheets/gk_*` (both ends, rotated, portrait and landscape; before: keepers face their own goal / the camera; after: they face outfield).

## 3. Attached ball
Cause: the displayed ball sat at Slate's carry offset, to the holder's side and above the feet. Slate's authoritative ball coordinates, possession, carry offsets, routes and playback are not modified.
Presentation fix (`tacticalPlayerLayer.ts`): the ball is drawn on the ground straight ahead of its holder along their facing (goalkeeper 0.34, outfield 0.26 m per unit of sprite scale, so it clears the enlarged body at every size and camera). A keeper preparing a kickout therefore holds it centrally in front, towards the field. The ball is drawn in front of its holder so it stays visible when ahead of them; a goalkeeper or player facing away from the camera shows it overlapping the lower body only.
Transitions: a small per-ball ease (110 ms) carries the display offset in and out, so attach, release and pass never snap. A first-seen carried ball starts in place; a ball that becomes carried later (a pass arriving) eases in. A first version without that rule showed a 20 px pop on a pass arriving; it was fixed and re-measured. Frame-to-frame display steps over a recorded pass playback [M]: before max 13.5 / 11.7 px (portrait / landscape), attach-state transition steps 0.5 / 9.0 px; after max 13.1 / 11.9 px, transition steps 8.7 / 1.5 and 7.8 / 3.6 px, all within the ordinary in-flight step, none larger than the flight itself.
Sampled ball offset from the holder's feet, carried ball [M] (dx, dy px): before |dx| 0.5…8.9 px to the side, dy −21.8…+9.4 px; after dx 0 (centred), dy −9.8…−1.5 px (a keeper facing away from the camera shows the ball slightly higher than an outfield player facing it, because it lies further up the pitch).
Validated: Small / Normal / Large; Near, Balanced, Wide, Elevated; camera rotation; Left and Right End; both teams; goalkeeper and outfield holders; football and sliotar; attach, pass and release playback. Authoritative ball coordinates are identical before and after in every run. Free Ball takes no part (offset only exists while `attachedPlayerId` is set). Not covered in the portrait BLUE-keeper case: the harness could not attach there (tap target); the same keeper was validated in landscape and RED in both.

## 4. Movement Arrows investigation
Method: reproduced on the real board with a straight, curved, dashed and wavy coach-drawn arrow plus a plain line, then Goal View with Tactical Player on, Arrows On / Off / On again, then a two-phase board with a recorded player path and ball, played back with Arrows On and Off (`stage7/sheets/arrows_*`).
Findings:
- **Coach-drawn arrows (straight, curved, dashed, wavy): no defect.** They render in Goal View with Tactical Player on, hide when Arrows is Off (plain lines and zones stay), reappear on On, remain visible through multi-phase playback, and all 5 drawings stay in the board state across the round trip. The setting persists across reload (`arrows: false` reloaded; the surface only hides arrows while Goal View is showing the overlay and restores them in Top-Down, Classic, or on any failure).
- **Not a visibility-rule, rendering-layer or persistence defect.**
- **Recorded movement routes (player paths) and recorded ball routes are never drawn by Slate at all** — in Top-Down either. A path is only shown as a live preview while it is being captured (`renderFreeDrawPreview`) and is cleared on pointer-up (`clearFreeDrawPreview`); afterwards it is data used by playback (`freeDrawPathByPlayerId`, phase `path`). So the owner's "Arrows enabled but no arrows" is existing Slate behaviour for recorded routes, which Movement Arrows (defined as the four coach drawing kinds in `movementArrowKinds.ts`) has never covered.
- The On / Off control only toggles visibility; drawings, tactical movement and undo history are never changed.
No code change was needed for arrows.
Smallest safe implementation proposal (not built, awaiting direction): add one read-only presentation layer that draws committed player paths (and attached-ball paths) of the *current to next phase* as thin dashed lines in the existing `whiteboardDrawingsLayer`, gated by the same Movement Arrows pref, fed from the same `freeDrawPathByPlayerId` / phase snapshots Slate already stores. It would reuse the existing drawing renderer styles and the Goal View projection of drawings, add no new saved data or dependencies, and change no playback. It would also appear in Top-Down, which is a Slate behaviour change, so it needs the owner's decision first.

## 5. Checks
- Vitest: 323 files / 4478 tests pass (new: Large and Small/Normal-exact scale test, goalkeeper facing, settle and teleport-guard tests).
- TypeScript baseline: 0 new errors; guard self-tests 20 / 20; no Guardian, baseline, workflow, CODEOWNERS or `lab/event-stats` changes; no tests removed or skipped.
- Builds: preview + this branch 67 precache entries (feature present); production 42 (absent).
- Browser (SwiftShader): lifecycle (102 switches), Tactical Player lifecycle (104 switches), parity, parity2 (saved data untouched, recording), exports: 0 failures.
- Data in `stage7/data/`: `ball_after.json` holds the first (pre-fix) pass sampling with the 20 px arrival pop; `pass_after_fix.json` is the final one.
