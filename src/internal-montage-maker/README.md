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

## Limits (V1.2, provisional)

Creation Studio: **120 s and 40 items** (owner decision; provisional until repeat Samsung acceptance). The
V1.1 `?trial=` switches were retired. Create MP4 refuses to start when the browser reports free storage below
1.5x the estimated MP4 size. The diagnostics report lists the limits in force and, after a render, JS heap
(Chromium only; it does not include native codec, GPU or audio memory) and storage used/quota.

## Export speed and quality (V1.2 Stage D/E)

**Measured cause of slow audio (container Chromium, software, relative numbers only):** the offline mixer's
cost grows with the number of scheduled sources, not the amount of sound. 120 s of sound as 5,600 pieces
(one per ~21 ms AAC packet, what the decoder yields) took ~70 s; as 120 pieces ~1.1 s; as 1 piece ~0.4 s.
`montage-audio-chunks.ts` joins contiguous decoded pieces into ~1 s blocks before scheduling (same samples,
timing and gain; unit-tested). The Samsung audio phase (93.7 s for 120 s) is consistent with this; the real
saving there must be confirmed on the device with the new report ("Performance" block).

**Not a bottleneck (measured):** creating a frame from an unchanged canvas costs ~0.03 ms; clone is the same,
so reusing one frame per photo was *not* added. A static 1080×1920 frame encodes in ~4.7 ms (software).

**Report:** the diagnostics now show per-phase time (video decode wait, drawing, frame creation, video vs photo
encoding, audio decode/mix/encode), slow-frame count, speed per 300 frames (thermal slowdown shows as falling
speed), hidden-page time, CPU pressure if the browser reports it, and "Sound as rendered" with a note when the
project was edited after the render (the earlier 50% / 100% mismatch was the report printing the *current*
slider; `mixAudio` is tested to apply the project volume and print the same value).

**Export quality (not implemented, deferred):** 480p/720p/1080p would need a per-size encoder config, bitrate,
verification thresholds and timeline checks to follow `encodeSize`. Feasible but touches the verified output
path, so it should be a separate, owner-approved change after the Samsung measurement above.
