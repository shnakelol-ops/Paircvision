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

## Build r3 (after second Samsung test)
- Marker editing: rings, hexagons and spotlights stay editable after placement (also while a marker tool is active). Tap to select; drag to move; white handles = width / depth independently, gold = overall size (and spot beam height); centre cross or the arrow pad nudges 2 px. Panel tabs: Size, Light (spot), Colour, Snap. Delete, Done, undo/redo for every edit. Handles and the panel are UI-only and never appear in exports.
- Auto-snap to detected players is optional (Snap toggle, top of the marker tools and in the panel); "Snap this one" re-snaps an existing marker; any manual edit un-snaps it.
- Spotlight rebuilt: flat-topped, feathered light column, illuminated ground disc with rim, no top edge, never leaves the footage; beam height / width / intensity sliders and Subtle / Standard / Strong presets. Player pixels are protected by the mask (and a soft clear zone when the mask is weak or missing).
- Spectators at the touchline fence are no longer given a mask (they showed as a small dark rectangle inside the beam).
- The editor reserves its own screen space, so it never covers the footage being edited.
- Arrows, zones, links and rings render byte-identically to r2 (regression-tested).

## Build r4 (mobile ergonomics only)
- Layout: slim top strip (menu, undo, redo, Mask, Export) + compact bottom tool bar in portrait; the same two bars become side columns in landscape. Seven tools: Select, Arrow, Zone, Marker, Spotlight, Colour, More (connect players, mask brush, pan/zoom, ground mode, align grid). Everything else lives in the menu (☰). No scrolling toolbar, nothing clipped.
- Selecting or editing never moves or resizes the footage: toolbars are fixed chrome; the contextual bar and sheets float over the footage on the side away from the selected graphic.
- Compact contextual bar: size slider, colour, light strength (spotlights), More, Delete, Done. "More" opens the advanced sheet (width/depth, nudge pad, beam height/width/intensity, colour, snap).
- Editing handles are ~65% smaller visually (13px to 4.6px radius) with 24px invisible touch targets.
- "Hide toolbars" gives edge-to-edge footage; ⌄ brings them back.
- Rendering (arrows, zones, links, rings, spotlight) is unchanged and byte-identical to r3.
