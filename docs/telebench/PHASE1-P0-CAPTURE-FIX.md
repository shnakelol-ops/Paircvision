# Phase 1 P0 — Samsung blank-frame capture fix (internal)

Owner report: attempt 1 worked; attempts 2 and 3 opened a **black canvas** with "This frame looks blank. Close and step a little to find the picture." Release blocker.

Evidence labels: **[N]** newly tested here (desktop Chromium 158, synthetic fixtures), **[V]** verified in the code, **[A]** assumption, **[U]** unknown until measured on the Samsung. Nothing below was run on a real Samsung.

## 1. Root cause — what is confirmed and what is not

| Finding | Status |
|---|---|
| The Phase 1 code **opened the editor even when it had detected an empty frame** (it only showed a notice). That is how a black canvas reached the coach. | **[V]** `frame-capture.ts`/`TelestrationOverlay.tsx` at `2a613a71` |
| Capture was a **single synchronous `drawImage` straight after `pause()`**: no wait for a pending seek, no check that a decoded frame had been presented, no retry, no second read method. | **[V]** |
| Tapping Telestrate **right after a seek** failed on desktop: `Can't open telestration` on 24/30 (H.264 MP4) and 17/30 (WebM) taps. A genuine race. | **[N]** `repro.cjs` against `2a613a71` |
| The blank frame **does not reproduce on desktop**: 0 blanks in 180 captures (H.264 and WebM; seek-immediate, seek-settled, play→pause). Desktop Chromium decodes in software and presents frames synchronously. | **[N]** |
| The Samsung blank is therefore a **hardware-decode / presentation timing or memory** effect that desktop Chromium cannot show. Two mechanisms fit "first works, 2nd and 3rd black": (a) `drawImage(video)` returns an empty picture when the hardware decoder has not presented a frame for the paused position; (b) each open allocated ~7 full-resolution canvases (work, mask, 3 render caches, temporaries) that were left to the garbage collector, so repeated opens starve the phone's canvas memory. | **[A]** — consistent with the code and with the pattern, **not proven** |
| Whether the video element itself is left invalid after the editor closes: the editor never touches it (no `load()`, no source change, no seek), and 30 close→reopen cycles on desktop leave it paused at the exact time. | **[V]/[N]** on desktop; **[U]** on Samsung |

I am not claiming (a) or (b) as the confirmed cause. The fix removes the unsafe behaviour (never open blank), covers both mechanisms, and **records exactly which one happens** on the phone (see §3), so the Samsung run settles it.

## 2. The fix

`captureFrameReliably()` (`src/internal-telestration/frame-capture.ts`) replaces the single read:

1. Pause; the moment is fixed at the **timestamp the coach paused at** (kept for the life of the overlay, so retries and recovery seeks always return to it).
2. Wait until the player is not seeking and has a decoded frame (`readyState ≥ 2`, real dimensions). Waits on `seeked`/`canplay`, never polls blindly.
3. Wait for a **presented frame** (`requestVideoFrameCallback`, where supported) plus two animation frames, so the frame is on screen before it is read.
4. Read it with `drawImage`; if that is blank or throws, read it again with `createImageBitmap(video)` (a different readback path).
5. **Validate**: a 24×24 grid of pixels must not be all transparent/black; the player must still be at the requested time (±60 ms) and not seeking.
6. If it fails, retry through a **bounded ladder** (max 5 attempts, 8 s budget): settle → wait-and-present → re-seek in place → nudge ±80 ms and return → 140 ms play pulse and return. No coach action is needed.
7. The video is always left **paused at the original timestamp**, success or failure.
8. **If every rung fails, the editor is not opened.** The coach stays on the Match Clipper screen and sees "Couldn't capture this frame" with **Try again**, **Copy diagnostics**, **Back to the video**. Project, marks, clips and position are untouched. A genuinely black frame (a fade) also lands here rather than in a black editor.

Memory hardening: `Composer.release()` and the editor's `destroy()` now zero every canvas and drop pixel buffers on close, and the transient render canvases are zeroed as soon as they are used, so repeated opens no longer depend on the garbage collector. Rendering output is unchanged (parity test, below).

The R4 appearance and every graphic are unchanged. No new dependency, no masking, no Phase 2. `public/telebench` untouched.

## 3. Diagnostics

Every capture (success or failure) is logged in memory: attempts, recovery step, method, `readyState`, `networkState`, seeking, paused, `currentTime`, frame size, whether a presented-frame callback fired and its media time, decoded/dropped frame counts, blank/not, retry count, duration, failure reason, user agent.

- On the failure dialog: **Copy diagnostics**.
- In Match Clipper **Diagnostics → Copy diagnostics**: new section "telestration frame capture" (plus the live video state).

Example line: `capture …: FAILED (blank-frame) requested=2.000s final=2.000s method=- retries=4 total=… rVFC=true` followed by one line per attempt.

## 4. Test results

Desktop Chromium, Playwright, synthetic fixtures only (VP9/WebM and **real H.264 MP4** generated with ffmpeg; this Chromium decodes H.264). **None of these is a Samsung result.**

| Suite | Result |
|---|---|
| New `capture-reliability.cjs` portrait / landscape | 25/25 + 25/25 |
| R4 regression on the frozen benchmark, portrait / landscape | 57/57 + 57/57 (114) |
| Same 114 checks on the integrated editor in Match Clipper | 57/57 + 57/57 (114) |
| Engine parity vs frozen R4 (28 scenes, byte-identical) | 31/31 |
| Integration (capture, coordinates, export, navigation, existing Match Clipper) | 90/90 |
| Vitest, whole repo | 357 files, 4,770 tests, all pass |
| `tsc -b` on new/changed files, `vite build` | 0 errors, builds |

`capture-reliability.cjs` covers: **30 consecutive open → annotate → close → reopen cycles** (30/30 real picture, 30/30 annotated, player back at the same time and paused every time, no detached canvas holding pixels); the **same frame captured 6×** (pixel-identical, equal to an independent decode); **tap immediately after a seek** (3 timestamps, correct frame); capture **while paused**; capture **immediately after Play** (8/8); **five sources** (WebM, portrait WebM, H.264 MP4 1280×720, H.264 MP4 portrait, 4K); **injected faults** (blank once, blank 4×, `drawImage` permanently blank → ImageBitmap path supplies the frame); **total decoder failure** (editor not opened, bounded under 12 s, timestamp/clips/project preserved, Try again works once the fault clears); and the **diagnostics** text. The faults are injected by wrapping `drawImage`/`createImageBitmap` for `<video>`; they prove the recovery logic, not the Samsung decoder.

Unit tests (`frame-capture-reliable.test.ts`, `TelestrationOverlay.test.tsx`): recovery ladder order, bounds, wrong-time rejection, abort, ImageBitmap fallback, never-blank, retry at the original timestamp, copy diagnostics.

## 5. Remaining device limitations

- **[U]** Whether the Samsung blank was (a) presentation timing, (b) memory, or something else. The fix covers (a) and (b); the first failing capture's diagnostics will say.
- **[U]** `requestVideoFrameCallback` support and frame timings on the phone's Chrome. If absent, the wait falls back to animation frames and a short settle.
- **[U]** Time cost of the ladder on the Samsung (desktop: first attempt succeeds, tens of ms). Worst case before giving up is bounded at ~8 s.
- A frame that is *genuinely* black will be refused rather than opened.
- Frames above 3840 px are still scaled down once (unchanged).

## 6. Internal preview

Commit `125ee58a`: `https://paircvision-ikk3xmklj-shnakelol-pitchisde.vercel.app/internal/match-clipper` (Vercel login required; not opened from this environment). The Samsung acceptance checklist now opens with a **P0 — repeated capture reliability** section.
