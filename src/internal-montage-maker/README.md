# Internal Montage Maker

Internal-only tool at `/internal/montage-maker` (Internal launcher). Videos, images and
title cards from the phone's gallery become one H.264/AAC MP4, made on the phone with
Mediabunny + WebCodecs. Nothing is uploaded.

- `montage-plan.ts`: item model, timeline, limits, music timing, output checks (pure).
- `montage-compose.ts`: canvas drawing (background, framed media, captions, titles, wordmark).
- `montage-render.ts`: probing, frame preview, audio mix, encoding, verification.
- `music-preview.ts`: live Play/Stop music preview in the Sound section (not used by the renderer).
- `montage-storage.ts`: OPFS output and cleanup.

## Framing

Each image and video has Fit (default, whole item contained), Fill (covers the frame, centred) or Custom
(zoom 1 = Fit size, plus x/y alignment), and optional edge crop. `placeItem()` in `montage-plan.ts` is the one
geometry used by the live Edit preview, Preview frame and the MP4, always at a single uniform scale. The watermark
and captions are drawn afterwards in output-canvas coordinates. Source files are never changed.

## Longer montages — feasibility (V1.1, nothing raised)

Production limits stay **60 s / 20 items**. For step-by-step device testing, open
`/internal/montage-maker?trial=2`, `?trial=3` or `?trial=5` (2 min/40 items, 3 min/60, 5 min/100).
Normal addresses are unaffected; a banner shows when a trial limit is active. The report
("Diagnostics and report") lists the trial limit and, after a render, JS heap (Chromium only) and storage
used/quota. Create MP4 also refuses to start when the browser says free storage is below 1.5× the
estimated MP4 size.

Code-level findings (estimates marked [A]; none measured on a device yet):
- Video encode is frame-by-frame, so video memory does not grow with duration. [A: from reading the render loop]
- Audio is the part that grows: every kept video's decoded audio and the music are scheduled as AudioBufferSource
  nodes in one OfflineAudioContext, then rendered to one buffer. Float32 stereo 48 kHz is ~0.37 MB per second per copy:
  5 min ≈ 115 MB for the rendered mix, plus up to ~115 MB of decoded video sound and ~115 MB of decoded music held until
  rendering ends — roughly 350 MB worst case (60 s today: ~70 MB). [A]
- A music file the sink cannot stream falls back to `decodeWhole`, which decodes the whole file (existing behaviour);
  a long MP3 could be very large in memory. A 5-minute trial should use a short or streamable music file first.
- Output: 6 Mbps video + 128 kbps audio ≈ 0.77 MB/s → ~230 MB for 5 min, written to OPFS (needs that much free). [A]
- Time: the 58 s baseline rendered in 36.7 s (~0.63× real time) → ~3.2 min for 5 min. [A]
- Cancellation and cleanup already check per frame and remove the partial OPFS file. Samsung may suspend the page
  if the screen turns off for minutes; the wake lock is requested, and an interrupted run is reported on return.
- Not yet tested: audio mixing at 2/3/5 min, OPFS at ~230 MB, export verification time, 100 items in the list, Samsung.
