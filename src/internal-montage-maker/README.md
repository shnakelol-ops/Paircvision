# Internal Montage Maker

Internal-only tool at `/internal/montage-maker` (Internal launcher). Videos, images and
title cards from the phone's gallery become one H.264/AAC MP4, made on the phone with
Mediabunny + WebCodecs. Nothing is uploaded.

- `montage-plan.ts`: item model, timeline, limits, music timing, output checks (pure).
- `montage-compose.ts`: canvas drawing (background, contain-fit, crop, captions, titles, wordmark).
- `montage-render.ts`: probing, frame preview, audio mix, encoding, verification.
- `music-preview.ts`: live Play/Stop music preview in the Sound section (not used by the renderer).
- `montage-storage.ts`: OPFS output and cleanup.

## Future enhancements (not built)

- Image cropping by drag/pinch on the frame, instead of the per-edge sliders.
- Repositioning an image or video inside the frame.
- Per-item Fit / Fill choice (today every item is contained, never cropped by the frame).
