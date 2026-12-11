# Stage 9 — Player Tokens menu polish (menu presentation only)

Approved Tactical Player sizes (Small 2.7/3.1/3.6, Normal 3.2/3.65/4.15, Large 3.7/4.2/4.7) are untouched.
Nothing outside menu presentation changed: no player models, framing, goalkeeper facing, ball positioning,
Movement Arrows behaviour, playback, persistence, preferences, flags or Classic Goal View.

## What changed
Inside the existing **Player Tokens** section there are now three independent, collapsible dropdowns:

| Dropdown | Beneath the heading | Expands to |
|---|---|---|
| Style | `Current: <style>` | Vision V3, Pixi, Phosphor, Name Badge, Bib Token |
| Size | `Current: <size>` | Normal, Compact, Mini |
| Tactical Player | `Current: On/Off · <size>` | Classic/Tactical Player, Small/Normal/Large, Player Labels, Movement Arrows, Elevated, Fit Pitch |

- All collapsed by default; consistent down/up chevron; only one open at a time.
- Style and Size collapse after a selection; Tactical Player stays open while adjusting. Collapsing resets nothing.
- Reopening Player Tokens starts again with all three collapsed.
- Reuses the existing Slate trigger/option styles; no extra bordered wrappers. Text wraps (no truncation) in the
  128 px landscape popout; segment rows wrap instead of cramping.
- Code: new `src/pages/SlateMenuDropdown.tsx`; `PlayerTokensSelector` (still the single selector on every Slate
  surface) hosts the accordion; `TacticalPlayerMenuSection` is now a dropdown (controlled or uncontrolled).
  Existing test helpers that picked a style/size were adapted to open the dropdown first; assertions are unchanged.

## Verification (headless SwiftShader — layout/behaviour only, NOT real-device GPU acceptance)
- [M] `lab/goal-view-sprites/stage3/menu-tp.mjs`, touch taps, 360×780 portrait and 844×390 landscape:
  `fails: []`; defaults collapsed; one-at-a-time; Tactical Player stays open across size/labels/arrows toggles;
  prefs kept after collapse/expand; Style/Size pick collapses and updates the current line; no horizontal overflow;
  min touch height 38 (triggers) / 32 (options); main-menu entries identical before/after (9 entries).
- [M] Section height, portrait: before 390 px (532 px with Tactical Player open); after 208 px collapsed, 331–386 px with one open.
- Evidence: `stage9/sheets/menu_*.png` (before vs after), `stage9/data/menu_{before,after}.json`.
- Full Vitest 4483/4483 (323 files); ts-baseline 0 new; guard self-tests 20/20; builds 67 (preview/branch) vs 42 (production) precache entries;
  browser regressions (lifecycle, lifecycle-tp, parity, parity2, exports): lifecycle (102), lifecycle-tp (104), parity, parity2, exports all `fails: []`.

No merge, no public release; awaiting owner visual approval on the private preview.
