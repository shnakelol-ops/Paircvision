# Telestration benchmark (internal, isolated, not part of the app)

Standalone static page. No build step, no imports from `src/`, not linked from any route, `noindex`.
Everything runs on-device: images and video are read locally and never uploaded.

Open `/telebench/` on the test device. Tap **Benchmark** for load, detection, mask, compose and touch timings,
stress test, cache sizes, offline switch, clean-export check and **Copy results JSON** (contains no images).

Third-party: `vendor/mediapipe/` = @mediapipe/tasks-vision 0.10.21 (Apache-2.0).
`models/` = TensorFlow EfficientDet-Lite0 int8 from Kaggle (licence stated Apache-2.0 by the publisher; see MODEL-LICENSE.txt).
The MediaPipe-hosted float16 model is optional and fetched from Google at runtime, not redistributed here.

## Build r2 (after first Samsung test)
- Footage-aware import: black bars/Gallery chrome auto-detected, crop editor (8 handles). All graphics, beams and masks are clipped to the footage rect; taps outside are refused.
- Rings/hexagons are upright ellipses (never rotated), snap to detected players. Spot beams sized from the player box, ground pool in ellipse space.
- Detection: tiled mode (finds small players) or fast single-pass; failure analysis separates DETECTION / SEGMENTATION / RENDERING.
- Mobile: pinch-zoom + pan (no accidental annotations), fill-width, fullscreen + landscape lock, collapsible rail/top bar, contextual action bar (Finish zone / Done / Mask OK).
- Preview and export share one geometry; Geometry check and Verify-clean buttons in the Benchmark panel.
- Service worker is network-first for code (old builds no longer stick). Reload twice once to leave the old v1 worker.
