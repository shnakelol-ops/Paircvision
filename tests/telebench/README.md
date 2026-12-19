# Telestration tests

All fixtures in `fixtures/` are **synthetic** (generated with ffmpeg `testsrc2` and a drawn pitch) — never owner footage.

| Script | Target | What it proves |
|---|---|---|
| `regression.cjs [portrait\|landscape]` | frozen R4 benchmark (`public/telebench`) | 57 checks per orientation: zoom invariance, placement accuracy, resize/move at zoom, pan/pinch, undo, stray-graphic guard, clean export, layout |
| `regression.cjs [portrait\|landscape] --app=URL` | the integrated editor in Match Clipper | the **same** 57 checks per orientation |
| `parity.cjs --app=URL` | both | byte-identical PNG exports (TypeScript engine vs frozen R4) for every graphic, preset and style (28 scenes) |
| `integration.cjs --app=URL [portrait\|landscape]` | Match Clipper | frame capture (native size, right frame), coordinates on the real frame, export, navigation/draft safety, existing playback/marks/clips, feature walk-through, rotation, portrait + 4K video |
| `capture-reliability.cjs --app=URL [portrait\|landscape]` | Match Clipper | P0 frame-capture reliability: 30 open/annotate/close/reopen cycles, repeated/immediate/after-play captures, 5 sources incl. real H.264 MP4, injected blank-frame faults, bounded failure, diagnostics (desktop only) |

`URL` is a running `npm run build && npx vite preview` (or `npx vite`) server, e.g. `http://127.0.0.1:4173`. The scripts launch Chromium through Playwright (a repo devDependency).
Unit tests (Vitest, `npm test`): `src/internal-telestration/**` and `src/internal-match-clipper/MatchClipperTelestration.test.tsx`.

Fixture generation (ffmpeg): `testsrc2` at 640×360 (25 fps, VP9 + Opus), 360×640, and 3840×2160 (2 fps); `h264-720.mp4` / `h264-portrait-360.mp4` are real H.264 MP4s (libx264, 30 fps, B-frames). `pitch-1280.webm` is a still of the drawn synthetic pitch. `ref-motion-*.png` are independent ffmpeg decodes at 0.96 / 1.00 / 1.04 s used to prove the captured frame is the paused frame.
