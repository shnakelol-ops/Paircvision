# Stray hexagon investigation and segmentation review (post-R4)

Evidence labels: [V] verified from code, [N] newly tested, [R] reported by owner, [A] assumption, [U] unknown.

## 1. Stray hexagon outside the exported footage

**Result: not reproducible on R4. No code change made.**

- [R] The owner saw a hexagon outside the exported footage. [U] No screenshot or step list identifying it is in the record.
- [V] Export canvas is exactly the footage size (`exportPNG`), so a graphic cannot lie outside an R4 export by construction. [N] Asserted for portrait and landscape (T8) and under Align-grid extremes (T9).
- [N] Live canvas: no non-black pixel outside the footage rect at zoom 1 (T7), including with the grid corners moved to the clamp limits (T9: far corners, shifted right, above horizon).
- [N] Taps within 12 px outside the footage create nothing (T7).
- [V] The only out-of-footage graphics ever found were in the owner's R1 exports (beam in the top bar, orange ring in the bottom bar). Cause was R1's treating the whole tall image, bars included, as footage; fixed in R2 by the crop step.
- [A] Most likely explanation: an R1-era export (hexagon marker placed over the black bar). Alternatives that remain untested: an Android screenshot of the live UI showing the handle/selection dots or hexagon preview, and a device-specific canvas size. 

**Needed from the owner to close it:** the screenshot or export plus build (R1/R2/R3/R4). If it is on R4, T7/T9 give a place to add the failing case.

## 2. Zoom / pan / coordinate protection
Implemented as `tests/telebench/regression.cjs` (see BASELINE-R4.md). Finding: items are stored in footage-normalised or pitch-plane coordinates, so zoom is view-only; no defect found. Note for implementers: resize is grab-relative, so on small on-screen rings the drag moves the radius by less than the finger travel (handle sits ~6 px beyond the edge); this is accepted behaviour and is why zooming first gives precise sizing.

## 3. Segmentation weaknesses
Measured on the owner's two test frames (733×841 after crop; internal footage, not committed). "upper/mid/legs" = share of box pixels kept as foreground in the top/middle/bottom third. `greenTorso` = share of mid-torso pixels that are green-dominant.

| Frame | Players detected | Height range px | Legs < 0.25 | Upper < 0.2 | Green torso > 0.4 |
|---|---|---|---|---|---|
| orange | 7 | 21–85 | 2 of 7 | 4 of 7 | 3 of 7 |
| green | 8 | 21–88 | 4 of 8 | 3 of 8 | 4 of 8 |

Every verdict was "ok": the existing QA (empty / bleed / thin / ok) does **not** flag these partial masks.

1. **Green jerseys** [N]: where torso is green-dominant, the upper-third coverage is 0.13–0.2 (e.g. orange #2: torso green 0.78, upper 0.13). The grass chroma key removes the kit. Spotlight light then shows over the shirt.
2. **Legs and boots** [N]: 2–4 of 7–8 players keep under a quarter of the lower third. Boots and socks on grass are lost first.
3. **Small players** [N]: boxes of ~21 px height get mask fills of 0.24–0.26 and blob-like shapes; they are the least reliable.
4. **QA gap** [N]: core coverage still reads 0.64–1.0 for these, so "thin" never fires. A thirds-based check (upper/legs) would flag them.
5. **Existing safety net** [V]: the protect-box (`pb`) and the soft mask scaling mean a weak mask under-masks rather than cuts holes; the accepted look is unchanged.

### Candidate improvements (not implemented; no new tools or tracking)
| Option | Fixes | Cost / risk |
|---|---|---|
| Kit-aware keying: sample the detected box's own colours, exempt green hues that are far from the local grass distribution | green jerseys | small code, pure JS; needs tuning on more footage |
| Legs heuristic: extend the mask downward inside the box when the torso is solid and the lower third is sparse | legs, boots | small; may add grass under feet |
| Per-player "thirds" QA verdict, surfaced in the existing QA overlay | all (visibility) | very small, no visual change |
| Tap-to-refine (interactive segmenter on a single player crop) | all | model/licence [U]; larger bundle; offline cache; not requested |
| Brush fallback (already present) | all | manual; keep as the guaranteed fix |

**Recommendation:** thirds-based QA first (no visual change), then the kit-aware key and legs heuristic behind the existing Mask toggle, each verified against a synthetic and owner-footage set before any default change. Dataset/model licence sign-off (COCO terms, EfficientDet-Lite0) remains open and must be settled before shipping detection in production.
