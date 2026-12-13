# Tactical Player — Stage 4 report (private preview + acceptance preparation)

Branch `claude/intelligent-rubin-4n6u6l`. No merge, no PR, no public release, no production variable touched.
Evidence class tags: **[M]** measured · **[E]** estimated · **[I]** inferred · **[N]** not measurable here.
All browser results are **headless software renderer (SwiftShader)**: correctness and lifecycle evidence only,
**not real-device GPU acceptance**. No Samsung / real-device performance claim is made.

## 1. Private preview

- Vercel builds a Preview deployment for every push to this branch (separate from production).
- To turn the feature on **without any Vercel setting change**, `vite.config.ts` sets
  `VITE_GOAL_VIEW_PLAYERS=true` only when `VERCEL_ENV=preview` **and** the branch is
  `claude/intelligent-rubin-4n6u6l` (an explicit `VITE_GOAL_VIEW_PLAYERS` always wins, including `false`).
  [M] Local builds of the three cases: preview+this branch → feature + 25 atlas files precached
  (67 entries); production → feature absent from the bundle (42 entries, 4228.7 KiB); preview of another
  branch → absent (42 entries). **This gate must be deleted before any merge.**
- The Vercel deployment status for each push is `success` (GitHub deployment record). [N] This environment's
  network policy blocks the Vercel host, so the live page itself was **not opened by me**; the same build
  configuration was verified locally and on the dev server.
- Preview deployments may sit behind Vercel's own access protection; the owner's Vercel login opens them.

## 2. Feature-parity checks (`stage3/parity2-tp.mjs`, evidence in `stage4/parity2/`) — PASS [M]

| Check | Result |
|---|---|
| Four Slate surfaces (Gaelic Pitch, Training Grass, Tactical Board, Whiteboard) | Tactical Player turns on, all figures drawn (15/15 or 12/12), Classic restores cleanly on each |
| Shape Links | tether drawn with sprites; frame differs from the empty board; sprites stay in step |
| Practice Areas incl. Dead Zone (Training Grass) | both zone styles drawn under the figures |
| Angled Zones (normal + hatched) | drawn under the figures |
| My Boards: save two boards, open each 6 times back to back in Goal View with sprites on | sprites match the loaded board every time; the two boards load their own different drawings |
| Presentation preferences vs saved data | every saved-board storage key is byte-identical after cycling Classic/Tactical Player, all three sizes, labels, arrows; no "tacticalPlayer/appearance" string in any saved board or in exported board state |
| Recording | a real `MediaRecorder` capture of the live canvas produced a valid webm (61,773 bytes) with 15 figures drawn (earlier stage: PNG export, thumbnail and canvas stream also carry the figures) |
| Internal rugby Slate | Tactical Player reports unsupported, no launcher, no overlay; setting the preference changes nothing |
| Other routes (`/`, `/flowstats`, `/notes`) | load with no page errors |

Zones and Shape Links are drawn by the existing engine inside the Goal View texture, beneath the sprite overlay;
figures stand on them. Screenshots reviewed by eye (`stage4/parity2/shots/`).

Interpretation note: "Tactical Play" was read as the other products/routes that must be unaffected. No Tactical
Sequence/Play page code is changed; the only Goal View host is the Slate, and the shared Goal View module
(`sequenceGoalView.tsx`) received additive optional members only.
Existing playback was covered in the Stage 3 lifecycle run. **Not tested:** a saved board imported from a
shared link; 100-board library limit behaviour.

## 3. Visual polish (investigation only — nothing committed to product code)

### 3a. Phone legibility and framing [M]
`stage3/framing-tp.mjs`: 15 v 15, Normal size, existing camera controls, CSS-px figure height (median):

| Device | Wide | Balanced (default) | Near | Fit Pitch | Elevated + Balanced | Elevated + Near |
|---|---|---|---|---|---|---|
| Phone portrait 390×844 | 13 | **16** | 19 | 10 | 15 | 17 |
| Phone landscape 844×390 | 17 | 17 | 17 | 13 | 16 | 16 |
| Tablet landscape 1180×820 | 38 | 38 | 38 | 30 | 35 | 35 |

- In portrait the pitch **width** limits the scale; the top ~30% of the board is empty sky/horizon.
- The clearest legibility problem seen is **label clutter** (overlapping numbers where players stand close),
  not figure drawing. Evidence: `stage4/framing/phone-portrait_*.png`.
- **Action-zone framing [E]:** a 15 v 15 spans only ~64% of the pitch width (player y 18–82), so a perfect fit
  could zoom at most ~1.4× in portrait; small-sided or one-half scenes could gain 2× or more. It needs new
  camera logic (target + zoom from player/ball bounds) — not implemented, per "no further scaling changes until
  owner review". Existing options already give +19% (Near) and Fit Pitch is preserved.
- Sizes unchanged (Small ×2.0 / Normal ×2.6 / Large ×3.0).

### 3b. Attached ball — proposal with before/after (`stage4/ball/`, patch `stage4/attached-ball-foot.patch`) [M]
Presentation-only: the ball sprite is drawn on the ground a little ahead and to the side of the holder's feet
instead of at Slate's carry offset. Ball coordinates, carry logic, routes, playback and Free Ball are untouched
(authoritative ball data compared before/after: identical in every run).

| Viewport | Distance ball↔feet before | after |
|---|---|---|
| Desktop 1280×800 (Blue holder) | 48 px = 1.06 × figure height | 16 px = 0.35 × |
| Tablet 1024×768 | 40 px = 1.06 × | 13 px = 0.34 × |
| Phone portrait | 20 px = 1.09 × | 8 px = 0.44 × |

A first variant (ahead only) hid the ball behind the legs when the player faces away from the camera, so the
shipped-in-patch variant adds a side offset. **Not applied.** The patch is in the lab folder; applying it is a
5-line change in `tacticalPlayerLayer.ts` awaiting owner choice after viewing the screenshots.

### 3c. Kit appearance
Accepted for V1 as instructed: derived shorts/socks/gloves, plain fallback for unmasked patterns, team colours and
goalkeeper distinction preserved. No change.

## 4. Owner testing

- Checklist: `lab/goal-view-sprites/SAMSUNG_ACCEPTANCE_CHECKLIST.md` (A–F, tick boxes).
- **Real-device performance capture:** a small opt-in probe, `?tpstats` (see `README.md`), measures
  `requestAnimationFrame` pacing (fps, p50/p95/p99, % frames >33 ms), the GPU name the browser reports, DPR,
  screen size and current settings, with a 60-second record and a one-tap **Copy report**.
  [M] Checked here in a mobile-emulated browser: absent without `?tpstats`, present with it, report complete,
  clipboard copy identical. The fps value it showed here (≈15) is the software renderer and means nothing for
  the device. The probe is **frame pacing, not GPU time or battery**; owner usability feedback is separate.
- This probe is the only code added in Stage 4 (lazy chunk, off unless `?tpstats` in a Tactical Player build;
  absent from production builds [M]). Remove or keep behind the internal gate at the owner's choice.

## 5. Engineering safeguards — all CI-equivalent checks run locally (CI itself only triggers on PRs/main) [M]

| Check | Result |
|---|---|
| Full Vitest | **4454 / 4454** passed, twice in a row. (One earlier cold-start full run showed 3 timeouts in `TacticalPadLiteClean.browser.test.ts` — page-load timeouts straight after a file sync; the file passes alone 8/8 and both reruns of the full suite passed. Reported, not hidden.) |
| Test-integrity guard | 0 failures, 0 review-required; 29 new tests accepted (baseline 4425) |
| Guard self-tests / Guardian workflow structure | 20/20 pass; structure passed |
| Guardian protection integrity (diff vs merge-base with `main`) | passed |
| TypeScript known-errors baseline (`tsc -b`) | 0 new errors (53/53 known) |
| TS baseline self-test | 7/7 |
| Production build | passes in all three release-protection configurations |
| Event Stats lab (reproduce 65/65, lab types, engine vs ledgers, run verification) | all pass |

No Guardian workflow/script/baseline/CODEOWNERS, `lab/event-stats/`, test, saved-board schema or production
environment change was made.

## 6. Outstanding (not done, separately listed)
1. Opening the live Vercel page and testing on Samsung phone/tablet — [N] from this environment.
2. Real-device frame pacing, GPU/driver differences, memory, real context loss, PWA install over a real network.
3. Owner decisions: attached-ball patch; default size on phones; whether to pursue action-zone framing and
   label de-cluttering (new work, would need approval).
4. Before merge: remove the branch-gated preview line in `vite.config.ts`; decide the probe's fate.
5. Gaps still untested: dedicated visual-diff tests for Shape Links / zones (checked by frame change + eye),
   saved board from a shared link.
