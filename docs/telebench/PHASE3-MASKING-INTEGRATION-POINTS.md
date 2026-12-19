# Phase 3 (player segmentation): where masking plugs in

Phase 1 ships with **no detection model and no mask**. The editor was built so masking can be added without rebuilding it. Nothing below is implemented yet; each point exists today and is exercised by the R4 benchmark.

## Contract (already in the code)
`src/internal-telestration/engine/types.ts`
```ts
interface MaskResult { mask: Uint8Array /* 0/255, work.width*work.height */; items?: { box:{x,y,w,h,s?}; verdict?; fill?; core? }[]; y0?: number }
interface MaskProvider { compute(frame: HTMLCanvasElement, signal: AbortSignal): Promise<MaskResult | null> }
```

## Integration points
| # | Where | What happens today | What Phase 3 adds |
|---|---|---|---|
| 1 | `TelestrationOverlay.tsx`, after `ed.loadFrame(...)` | nothing | start `provider.compute(frame.canvas, signal)` in the background; the editor stays usable meanwhile; abort on close |
| 2 | `editor.ts`: `state.gate`, `state.comp.setMaskArray(arr)` | `gate = null`, mask canvas empty | an `applyMask(result)` method that sets `state.gate = {items, mask, y0}`, calls `comp.setMaskArray`, then `schedule(true)` |
| 3 | `engine/compose.ts` `compose({ useMask })` | `f = 1` everywhere (light and graphics over everything) | already multiplies light/graphics by `1 − mask`; no change |
| 4 | `editor.ts` `snapPlayer`, `snapItem`, `placeMarker` | find no candidates, so markers go where tapped | already snap to `state.gate.items[].box` (feet + size) |
| 5 | `editor.ts` `protectBox` | a soft clear zone is added to spotlights (no mask) | already switches off when the box verdict is `ok` |
| 6 | `syncUI`/`syncMk` | Snap chip and Snap tab are hidden while `state.gate` is null | appear automatically once a mask exists |
| 7 | `drawOverlay` (QA boxes, mask tint), `comp.stroke/snapshot/undoMask` (brush) | present but unreachable | expose the Mask / Show mask / QA / Brush entries removed from the Phase 1 menu |
| 8 | Toolbar | no Mask button | restore the R4 `Mask` button in `#strip` and the menu entries (`maskon`, `tint`, `qa`, `mundo`, `detect` cases are documented in `public/telebench/app.js`) |
| 9 | Drafts (`drafts.ts`) | store annotation JSON only | masks are recomputed or cached separately; never stored with the document |
| 10 | Export | clean frame + graphics | unchanged; mask only affects compositing |

## Source to port (frozen reference: `public/telebench/pipe.js`)
`detectTiled` (MediaPipe ObjectDetector, EfficientDet-Lite0), `runGate` (grass chroma key + QA verdicts), the horizon rule (`b.y + b.h − y0 < 0.35·b.h` drops spectators). Known weaknesses to fix first (see `R5-hexagon-and-segmentation-review.md`): green kit, legs/boots, small players, thirds-based QA.

## Gates before Phase 3 can start
1. Owner approval and an explicit model decision (MediaPipe tasks-vision is Apache-2.0; **COCO dataset terms and the model licence remain unresolved**).
2. No new dependency without approval (tasks-vision is not currently installed in the app).
3. Samsung timing for detection on a full-resolution frame (desktop figures: ~0.8 s tiled).
