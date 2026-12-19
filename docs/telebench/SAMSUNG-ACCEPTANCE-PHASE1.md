# Samsung acceptance checklist — Telestration Phase 1 (internal)

Open `https://paircvision-ecv2yvtgo-shnakelol-pitchisde.vercel.app/internal/match-clipper` in Chrome on the Samsung. Use a **real match video** from the phone (kept on the phone; nothing uploads). Tick each line; note the video's resolution and length.

**Device:** ______  **Android / Chrome:** ______  **Video:** ______ (res ____ , length ____)

## P0 — repeated capture reliability (do this first)
Same video, any 1080p+ match video from the phone.
- [ ] 10 times in a row: pause at a different moment → **Telestrate this frame** → draw one ring → ✕ → **Discard**. Every time the picture is real. **No black canvas, no "looks blank" message.** (Tick when 10/10.)
- [ ] Tap Telestrate **immediately after** a scrub/seek (don't wait): it opens on the right frame.
- [ ] Tap Telestrate **immediately after pressing Play** (while it is moving): it pauses and opens on a real frame.
- [ ] Repeat on the same frame 5 times: always the same picture.
- [ ] After closing, the video is at the same time and paused; marks and clips unchanged.
- [ ] If a capture ever fails you see **Couldn't capture this frame** with **Try again** (never a black editor). Tap **Copy diagnostics**, paste into a message, and note whether **Try again** worked.
- [ ] Match Clipper → Diagnostics → **Copy diagnostics** contains a "telestration frame capture" section. Send it even if everything passed (it shows readyState, timings and whether the frame callback exists on your phone).

## A. Entering and the frame
- [ ] Open a match video; **Telestrate this frame** appears under the speed buttons. It is greyed until the video has loaded.
- [ ] Scrub to a clear moment, tap it. The video pauses and the editor opens full screen in a second or two.
- [ ] The picture is the paused frame, sharp, with no player controls or page chrome in it. Zoom right in on a face/number: it is as sharp as the video.
- [ ] Try a frame during fast movement and one just after a seek: you get the right frame (or a plain "try again" message), never a blank.

## B. R4 look and feel is unchanged (compare with the R4 build you accepted)
- [ ] Bottom bar in portrait, side bars in landscape, small handles, compact context bar, advanced ⋯ sheet: all as R4.
- [ ] Broadcast and Professional Flat (☰ → Style) both work; the Broadcast hexagon and the Flat ring both draw.
- [ ] Spotlight Subtle / Standard / Strong (☀ chip) look as accepted. **Expected difference:** no player masking yet, so the beam light also falls on the player (a soft clear zone is applied). See "Known limits".
- [ ] Arrows (tapered, solid, dashed), zones (rectangle, ellipse, polygon), player connections, colour dot and swatches all work.

## C. Precision (the zoom-first workflow)
- [ ] Zoom in on one player (pinch), place a ring, hexagon and spotlight, resize with the handles, nudge with ⋯ → arrows.
- [ ] Zoom out and in again: nothing moves or changes size relative to the footage.
- [ ] Pan while zoomed: no stray graphics appear. Undo and redo step back and forward correctly.

## D. Export
- [ ] **Export** shows a preview. **Save PNG** downloads a PNG named `<video> mm-ss telestration.png`.
- [ ] The PNG is the full frame size of your video (check the file details), has the graphics exactly where you put them, and **no** handles, toolbars, grid or selection.
- [ ] **Share** opens the Android share sheet (WhatsApp etc.) with the PNG.

## E. Leaving safely
- [ ] ✕ with no changes: returns immediately.
- [ ] ✕ with annotations: asks "You have unsaved annotations" with Keep editing / Export PNG first / Close and keep draft / Discard.
- [ ] Android Back button (or swipe) with annotations: the same question, you stay in the editor.
- [ ] After **Close and keep draft**, tap Telestrate on the same frame again: your annotations are back. (Drafts last until the page is reloaded.)
- [ ] After **Save PNG** you can leave without being asked.
- [ ] Reload the page with unsaved annotations: the browser warns before leaving.

## F. Match Clipper is untouched
- [ ] After closing, the video is at the exact same time, paused; marks, saved clips and the project are as you left them.
- [ ] Play, pause, ±10 s, speed, sound, Mark Start/End, Save Clip, Add timestamps all work as before.
- [ ] Export a clip and a montage as you normally would: same result as before this build.
- [ ] Rotate the phone with the editor open: layout re-arranges (bars move) and your graphics stay on the same spot on the footage.

## G. Performance (please note numbers)
- [ ] Time from tapping Telestrate to a usable editor: ____ s (1080p) / ____ s (4K if you have one).
- [ ] Drag/zoom feels: smooth / slight lag / laggy. Any heat or crash after 5+ minutes of use: ____.
- [ ] Export time for the PNG: ____ s.

## Known limits to expect (not failures)
No player masking, no tracking, no video/freeze-frame output, drafts are in memory only, one frame at a time.
