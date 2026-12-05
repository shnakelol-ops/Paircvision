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
