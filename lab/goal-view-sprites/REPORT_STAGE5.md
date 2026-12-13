# Stage 5 — Tactical Player owner feedback and final visual polish

Status: ready for owner visual approval. Nothing merged or released. All renderer measurements are headless SwiftShader **[M]** and are not real-device GPU acceptance.

## 1. Owner feedback addressed
Near is liked; Balanced and Wide made players too small and left too much empty background. Diagonal perspective is kept.

## 2. Camera framing and legibility
Investigated on four scenarios (full 30 players, crowded kickout pods, defensive block, 5v4 training) × four devices × Wide/Balanced/Near, default and diagonal views.

Median figure height in px, full-30, phone portrait (Wide / Balanced / Near) [M]:

| Variant | Wide | Balanced | Near | Note |
|---|---|---|---|---|
| V0 current | 13 | 16 | 19 | pitch fill 28 / 37 / 49 % |
| V1 framing only (crops 20/42/65) | 15 | 17 | 19 | |
| V2 camera-aware scale only (owner matrix) | 18 | 18 | 19 | |
| V3 both | 20 | 19 | 19 | more overlap |
| **V4 selected** (crops 15/45/65 + gentler matrix) | 18 | 19 | 19 | |

Selected: V4 plus a bounded vertical shift (top empty band ≈30 % → ≈13 % at portrait Wide). Landscape and tablet-landscape framing is height-limited, so presets differ only in sprite size there (phone landscape 21 / 19 / 17 px). Perspective ratio (largest/smallest figure) is unchanged at 1.62 in every variant [M]. Near is identical before and after (approved values untouched).
Trade-off: heavy-overlap players in the kickout pods rise from 15/30 (Near) to 21–23/30 at Wide/Balanced [M]; the owner matrix (V2/V3) went higher, which is why the gentler matrix was chosen. Size caps: at most 1.23× Near, so no unrealistic foreground size. Scale depends only on the preset, so rotation cannot cause an abrupt size change [by construction]; ground anchoring is the projected foot, unchanged [by construction].

## 3. Menu polish
Audited the Slate menus; reused Player Tokens trigger/submenu styles (moved unchanged into `src/pages/slateMenuStyles.ts`). Section height 425 → 200 px [M]; four rows (appearance, size, labels+arrows, Elevated+Fit); 32 px segments; no horizontal overflow at 316 px menu width; headings and notes removed; all approved settings retained. Camera-toolbar emoji replaced by a Heroicons "user" outline icon (MIT, already the repo's icon source).

## 4. Evidence
`stage5/sheets/{portrait,landscape}_{near,balanced,wide,diagonal-near,diagonal-wide,elevated-near,elevated-balanced,menu-collapsed,menu-open}.png` — before (left, commit 96ce90a) vs after.

## 5. Checks
- Vitest full suite: 323 files / 4471 tests pass (includes new framing, vertical-shift and menu render tests).
- TS baseline: 0 new errors. Guard self-tests: 20/20. No Guardian, baseline, workflow, CODEOWNERS or `lab/event-stats` changes.
- Browser (SwiftShader): lifecycle 102 and Tactical Player lifecycle 104 switches (heap growth 0, no leaks), parity, parity2, exports/recording — all pass, 0 fails.
- Builds: preview + this branch → feature present, 67 precache entries; production and other branches → absent, 42 entries.

## 6. Still needs the owner's Samsung
Confirm legibility at Balanced/Wide, overlap acceptability in crowded pods, and menu feel (see `SAMSUNG_ACCEPTANCE_CHECKLIST.md`). The branch-gated preview line in `vite.config.ts` must be removed before any merge.
