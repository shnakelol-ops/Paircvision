# Telestration benchmark — R4 accepted baseline

**Status:** R4 passed owner Samsung mobile usability testing. The interface is "considerably smoother". R4 is the accepted mobile interaction and visual baseline.

| Item | Value |
|---|---|
| R4 commit | `d33d8b705350833144c5c12c107380fc70a8dfa9` (branch `claude/inspiring-lamport-m2sx8j`) |
| Code | `public/telebench/` (standalone vanilla JS + Canvas 2D; imports nothing from `src/`) |
| Preview | `https://paircvision-5nc4e5ql6-shnakelol-pitchisde.vercel.app/telebench/` |
| Production impact | None. PR #444 stays parked. No merge or production change without owner approval. |

An archive tag could not be pushed from the agent environment (proxy 403), so the SHA above is the record of R4.

## Owner finding to design around
Zooming in on an individual player *before* placing and adjusting spotlights, rings and rectangles is essential to professional results. Zoom, pan and precise placement are therefore protected behaviour, not conveniences.

## Frozen (do not change without owner approval)
- Spotlight look: column, feathered flat top, ground pool; presets Subtle 0.75 / Standard 1.25 / Strong 2.1.
- Ring / hexagon / arrow / zone / link rendering.
- Mobile layout: top strip + bottom tool bar (portrait); side columns (landscape); contextual bar; advanced sheet; handle visible radius 4.6 px with 24 px touch target; footage never resized by selection or sheets.
- Export is footage-only; handles, panels and toolbars never appear in it.

## Regression protection
`tests/telebench/regression.cjs` (Playwright; synthetic generated fixture; no owner footage). Run with `node tests/telebench/regression.cjs [portrait|landscape]`. Result at R4: **114/114 checks pass** (412×915 and 915×412).

| ID | Protects |
|---|---|
| T1 | Zoom 1.37–12× with pans: marker centre and size relative to the footage unchanged (<1e-6), item data byte-identical, export identical to zoom 1. |
| T2 | Placement accuracy: a tap at zoom 1/4/8 lands within 0.5 px (unzoomed) of the target. |
| T3 | Resize at zoom 1/4/8: a 20 px handle drag changes the radius by rx·20/d0 (grab-relative), same at every zoom. |
| T4 | Wheel and two-finger pinch create no items and change no item data. |
| T5 | Move at zoom: a 20 px drag moves the centre by 20 px in view at every zoom. |
| T6 | Place + undo restores byte-identical data. |
| T7 | Taps just outside the footage create nothing; centres stay inside; no live-canvas pixels outside the footage rect. |
| T8 | Export unchanged by QA overlays; export size = footage size (no bars). |
| T9 | Align-grid extremes (corners at the −0.2…1.2 clamp): nothing drawn outside the footage; export footage-sized. |
| L | Footage rect unchanged on select and with the advanced sheet open. |

Earlier pixel-level golden checks (arrows, zones, rings, links, three spotlight presets byte-identical R3→R4; 27 UI checks × 7 viewports) remain in the working scratch set and are summarised in the R4 report; they used owner footage and are not committed.
