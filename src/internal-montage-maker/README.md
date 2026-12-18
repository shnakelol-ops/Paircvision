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

## Limits (V1.2)

Creation Studio: **120 s and 40 items** (owner-approved after Samsung acceptance). The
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

## Final reliability fixes (V1.2 patch)

- **Unreadable gallery file (`SourceReadError … bytes 0–524288`).** Only videos stay live gallery references
  (photos, music and the background photo are copied into memory when picked). On pick, a video is now copied
  in 4 MiB slices into private storage (`montage-staging.ts`, OPFS dir `paircvision-montage-maker-sources`);
  if there is no OPFS or not enough free space (needs size + 300 MiB) the picked reference is used as before.
  Copies are deleted when the item is removed/replaced; copies older than 6 h from closed pages are cleaned on open.
  A read failure during export now names the file (audio and video phases), keeps the project, marks the item
  "needs replacing" and offers **Replace <file>** (same kind only; same-length replacement keeps trim, caption,
  framing and sound choice). Then tap Create MP4 again.
- **Over-limit editing.** The 120 s / 40-item limits are unchanged, but a project may go over while editing
  (videos are no longer auto-trimmed or refused on import; Apply to all photos works over the limit). The bar shows
  total, time left or time over, and Create MP4 stays off until the total is within 2:00. Nothing is ever cleared.
- **Background export.** The screen wake lock was requested once and, per the platform, dropped whenever the page is
  hidden; it is now requested again when the page becomes visible during an export, and the export panel says to
  keep Creation Studio open and the screen awake. No encoder changes.

## V1.2 owner acceptance evidence (Samsung, recorded by the owner)

Accepted: compact header and collapsible settings; Creation Studio naming; bulk photo duration; custom title
colours and styles; custom backgrounds, gradients and gallery images; two-minute export; audio optimisation;
private video copies; over-limit editing and recovery; unreadable-file replacement; MP4 playback and WhatsApp
sharing. Final run: 118.83 s project, 1080x1920, 40 MB, exported in 69.6 s (audio 2.2 s), 3,565 of 3,565
frames, all 10 output checks passed, WhatsApp share about 20 s. (Previously 357 s for 119.83 s of output.)

## V1.3 Creative Edition

**Stage A — Photo motion.** `montage-motion.ts` is the single, pure motion engine for preview and export
(`motionAt(motion, t, seed)` → scale/pan, `moveRect`, `drawMovedItem`). Motions: none (default), zoom in/out, pan
left/right/up/down, cinematic. Pans move by a fraction of the photograph's real overflow, so a Fill photo never
shows an edge; a Fit photo (bars) moves a small fixed amount. Photos without motion keep the draw-once path
(`stillStrategy`); moving photos are re-placed per frame from one decoded bitmap with the cached background and
caption layers. Controls: Media → Photo motion (Apply motion to all photos, Reset to still) and per-photo Edit →
Photo motion with an animated preview. Durations, framing, captions, audio and verification are unchanged.

**Stage B — Fun effects.** Same engine (`montage-motion.ts`), eight playful whole-photograph effects: bounce, shake,
wobble, swing, pulse, spin, dance, punch-in, each at Gentle / Normal / Wild (per photo or Apply to all; strength is
stored as absent when Normal, and ignored by zoom/pan). Captions, watermark and background never move. Comfort rules
(tested): every periodic effect runs whole cycles over the photograph's own duration (starts and ends in the same
pose), is smooth sine/ease only, repeats no faster than 3 per second (shake components ≤ 6 Hz at under 2.5 % of the
frame), and no channel jumps more than a fixed amount between frames. Rotating effects (shake, wobble, swing, spin,
dance) move a framed layer made once per photograph (decoded bitmap closed straight after), measured ≈2× cheaper
per frame than rotating the full-resolution bitmap. Poses are written into one reused object per segment.
