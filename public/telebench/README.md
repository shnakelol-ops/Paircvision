# Telestration benchmark (internal, isolated, not part of the app)

Standalone static page. No build step, no imports from `src/`, not linked from any route, `noindex`.
Everything runs on-device: images and video are read locally and never uploaded.

Open `/telebench/` on the test device. Tap **Benchmark** for load, detection, mask, compose and touch timings,
stress test, cache sizes, offline switch, clean-export check and **Copy results JSON** (contains no images).

Third-party: `vendor/mediapipe/` = @mediapipe/tasks-vision 0.10.21 (Apache-2.0).
`models/` = TensorFlow EfficientDet-Lite0 int8 from Kaggle (licence stated Apache-2.0 by the publisher; see MODEL-LICENSE.txt).
The MediaPipe-hosted float16 model is optional and fetched from Google at runtime, not redistributed here.
