# Recording finalisation fixtures

Regression fixtures for the P0 "shared video shows ~3 s and repeats" defect
(see `../recordingFinaliser.ts`). Both are fragmented MP4s whose moov header
declares only the first fragment's duration. That is the exact defect Chrome's
MediaRecorder produces on Android.

| File | How it was made | Header (defect) | Real media |
|---|---|---|---|
| `fragmented-h264-aac-samsung-shape.mp4` | ffmpeg `testsrc2` 160×256 @30 fps H.264 Baseline (GOP 102) + 440 Hz AAC, 6.2 s, `-movflags frag_keyframe+empty_moov+default_base_moof`. Then `shape-samsung-header.py … 3397` rewrites only the header durations to match the owner's affected Samsung file | mvhd 0, tkhd 3.397 s, 2 `moof` | 6.22 s |
| `fragmented-chrome-mediarecorder-vp9-opus.mp4` | Real Chromium MediaRecorder output (`record-chrome-fixture.cjs video/mp4 5 160 256 1`): animated canvas `captureStream(30)` + oscillator audio, `start(200)`, the same settings as the app | mvhd 0, tkhd 3.261 s, 2 `moof` | 5.03 s |

The owner's Samsung file itself (mvhd 0, tkhd 3397 ms, 2 `moof`, 1,323,017 bytes)
is not committed. The H.264+AAC fixture reproduces its header shape and codecs
at a small size.

To regenerate (ffmpeg and the repo's Playwright Chromium are required):

```sh
ffmpeg -f lavfi -i "testsrc2=size=160x256:rate=30" -f lavfi -i "sine=frequency=440:sample_rate=48000" \
  -t 6.2 -c:v libx264 -profile:v baseline -pix_fmt yuv420p -g 102 -keyint_min 102 -sc_threshold 0 -b:v 150k \
  -c:a aac -b:a 32k -movflags frag_keyframe+empty_moov+default_base_moof raw.mp4
python3 shape-samsung-header.py raw.mp4 fragmented-h264-aac-samsung-shape.mp4 3397
node record-chrome-fixture.cjs video/mp4 5 160 256 1 fragmented-chrome-mediarecorder-vp9-opus.mp4
```
