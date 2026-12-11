# Tactical Player — Samsung acceptance checklist (private preview)

Open the private preview link on the phone, then on the tablet. Use Chrome (or Samsung Internet) and
**Add to Home screen / install** only when a step says so. Tick each line; write anything odd next to it.

Two kinds of result are kept apart on purpose:

- **MEASURED** — numbers captured by the optional `?tpstats` probe (frame pacing on your device).
- **OWNER FEEDBACK** — how it looks and feels. No number replaces this.

Open the board at `/vision-board` on the preview link. Tactical Player exists only on this preview build.

---

## A. Getting in (OWNER FEEDBACK)

- [ ] **A1** Tap the Tools button (bottom right) → **Player Tokens**. You can see a **Tactical Player** entry at the end of the menu.
- [ ] **A2** Tap **Tactical Player** to open its settings. Every button is easy to hit with a thumb (none feels tiny).
- [ ] **A3** Turn the board to **Goal View** (the end-view button, top right). Players change from tokens to figures.
- [ ] **A4** Use the one-tap **Classic / Tactical Player** switch in the camera row. Switching back and forth is instant, never leaves a blank pitch, and Classic is unchanged.

## B. Look and legibility (OWNER FEEDBACK)

- [ ] **B1** Sizes **Small / Normal / Large**. Large reads well on the phone; Small is not too small. (Say which you would pick as the default.)
- [ ] **B2** **Player Labels** on/off. Numbers are readable on the phone in a full 15 v 15 setup. Note where labels collide.
- [ ] **B3** **Movement Arrows** off hides straight, curved, dashed and wavy arrows only. Plain lines, zones and Free Pen drawings stay. Back on restores them.
- [ ] **B4** **Elevated** view and **Fit Pitch**. Players are easier to see when Elevated. Fit Pitch shows the whole pitch.
- [ ] **B5** Rotate the phone to landscape. Figures are bigger and clearer.
- [ ] **B6** Camera: drag to orbit, **Distance** (Wide / Balanced / Near) and **Reset Camera** all work.

## C. Boards and tactics (OWNER FEEDBACK)

- [ ] **C1** **Full View** (the expand button) shows the same figures, no blank frame.
- [ ] **C2** **Free Ball**: place a ball, see it on the pitch beside the figures. Attach it to a player (Ball tool in Top-Down). Say whether the attached ball looks naturally placed (a before/after proposal is in the report).
- [ ] **C3** Set up a full **15 v 15** (add players until both teams have 15). All 30 figures show with the right team colours; the goalkeeper is in a different kit.
- [ ] **C4** Draw routes, press **Play** and watch **tactical playback**. Figures move and turn smoothly, nobody jumps or spins.
- [ ] **C5** **Shape Links**, **Shape Lock**, a **Practice Area** (Training Grass) and an **Angled Zone** show correctly with figures.
- [ ] **C6** Try each surface from the **Surface** entry in the Tools menu: Gaelic Pitch, Training Grass, Tactical Board, Whiteboard.

## D. Saving and sharing (OWNER FEEDBACK)

- [ ] **D1** **Save Current** in My Boards, change something, then **Open** the saved board. Everything comes back exactly.
- [ ] **D2** Open two different saved boards back to back several times. Figures always match the board.
- [ ] **D3** Switch **Classic ↔ Tactical Player** after saving. The saved board is unchanged (sizes/labels are device settings, not saved with a board).
- [ ] **D4** **Share Board** image and a **video clip** recording (from the share/record options you normally use). The image and the video show the figures.

## E. Offline and install (OWNER FEEDBACK)

- [ ] **E1** Open the preview once online and wait ~10 s. (First load downloads about 0.6 MB of player art.)
- [ ] **E2** Switch to airplane mode, close the tab, reopen the link. The board loads and Tactical Player still works.
- [ ] **E3** (Optional) **Install** to the home screen, then repeat E2 from the installed app.

## F. Extended use and responsiveness (MEASURED + OWNER FEEDBACK)

Add `?tpstats` to the end of the address (for example `…/vision-board?tpstats`). A small **PERF** pill appears at the top-left.

- [ ] **F1** Tap the pill. Choose a typical scene: Goal View, Tactical Player on, **Normal** size, full 15 v 15.
- [ ] **F2** Tap **Record 60 s**, and during the 60 seconds **orbit the camera** and then **Play** a phase.
- [ ] **F3** When it finishes tap **Copy report** and paste it into a message to me (a text box shows it if the copy is blocked).
- [ ] **F4** Repeat with **Large** size, and once with **Classic** for comparison.
- [ ] **F5** Use the board normally for 10+ minutes (switching views, opening boards). Note any slowdown, heat, lag when dragging, or crashes.
- [ ] **F6** Background the app for a minute and come back. The board is still correct.

What the probe records: frame pacing of the page (fps, median / 95th-percentile / worst frame time, share of frames over 33 ms), the GPU name the browser reports, device pixel ratio, screen size and the
current Tactical Player settings. It is **not** a GPU-time or battery measurement.

---

## Reporting back

For each section send: **pass / fail / not sure**, the device (model + browser) and any screenshot.
Things I most want your eye on: phone legibility at the default camera, label clutter in 15 v 15,
the attached-ball placement, and whether Normal or Large should be the default on a phone.

## Stage 5 additions
- [ ] **S5-1** Tactical Player opens at **Near**; Classic Goal View still opens at Balanced.
- [ ] **S5-2** Balanced and Wide: players are readable, empty background reduced, no clipped pitch.
- [ ] **S5-3** Crowded kickout pods at Wide/Balanced: overlap acceptable; rotating the view shows no size jumps.
- [ ] **S5-4** Compact Tactical Player menu: collapsed by default, Player Labels / Movement Arrows inline, no horizontal scroll, touch targets comfortable.
- [ ] **S5-5** Camera-toolbar player icon looks native to Slate.

## Stage 6 additions (player legibility)
- [ ] **S6-1** Players are the dominant element at Near, Balanced and Wide; shirt number/orientation easy to read.
- [ ] **S6-2** Large is clearly bigger than Normal; Small is still readable.
- [ ] **S6-3** Kickout pods remain readable at Near; foreground players are not excessively large.
- [ ] **S6-4** Orbit and Elevated: no size jumps, feet stay on the ground; attached ball clear.

## Stage 7 additions (final owner polish)
- [ ] **S7-1** Large is about 12% smaller than before; Small and Normal look exactly as before.
- [ ] **S7-2** Goalkeepers at both ends face out into play (not at their own goal), from every rotation, for both teams.
- [ ] **S7-3** Carried ball sits centred just ahead of the holder (goalkeeper: in front, towards the field); clear in Near / Balanced / Wide / Elevated; no pop on pass, release or pick-up; Free Ball unchanged.
- [ ] **S7-4** Movement Arrows On shows coach-drawn arrows; Off hides them and On restores them, nothing deleted. (Recorded player/ball routes are not drawn by Slate: see REPORT_STAGE7.md section 4.)

## Stage 8 additions (final size calibration)
- [ ] **S8-1** Small looks exactly as before; Large looks exactly like the previous Normal; the oversized Large is gone.
- [ ] **S8-2** The new Normal (default) sits visibly halfway between Small and Large.
- [ ] **S8-3** The three sizes keep their relative proportions while orbiting and during playback.

## Stage 9 additions (Player Tokens menu dropdowns)

- [ ] Player Tokens opens with Style, Size and Tactical Player all collapsed; each shows its current value beneath the heading.
- [ ] Opening one dropdown collapses the other; chevrons point down (closed) / up (open).
- [ ] Picking a Style or Size collapses it and the current line updates; Tactical Player stays open while changing size, labels, arrows.
- [ ] Collapsing and reopening changes no setting; reopening Player Tokens starts collapsed.
- [ ] Taps are comfortable; nothing scrolls sideways on a narrow screen (portrait and landscape).
- [ ] All other Slate menu entries behave as before.
