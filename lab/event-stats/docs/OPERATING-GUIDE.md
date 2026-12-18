# Guardian V1 — operating guide

Guardian is the developer-side verification of PáircVision **Event Stats**. It never runs in the
app, never changes data, and can never repair, merge or deploy anything. It answers one question:
*does what the app records, shows and exports agree with independently worked-out expected values?*

## 1. What runs, and when

| What | Where | When | Runtime |
|---|---|---|---|
| App unit tests (~3,900) + test-integrity guard + TypeScript baseline + build | `.github/workflows/ci.yml` | every pull request and push to `main` | ~2 min |
| Engine laboratory (6 Golden Matches vs independent ledgers, 6,490 checks), run verifier, reproducibility, lab TypeScript | `ci.yml` | every pull request and push to `main` | included above |
| Browser laboratory (real UI, Chromium): Golden Matches A–F, match A fully offline, legacy JSON import, persistence and storage-failure scenarios, Review Edit / undo / delete, four-sport switching, constructed probes (hurling Review Edit, camogie sideline, Ladies sin-bin timing) | `.github/workflows/browser-lab.yml` | every pull request, push to `main`, Mondays 02:41 UTC, manual | ~13 min (45 min limit) |
| Export Consistency Audit (Match Analysis PNGs, live Share Summary PNG, saved-match Intelligence Pack, ~1,626 checks), measured in the Android font (Roboto, pinned by `browser/fonts.conf`; installed by the workflow) | `browser-lab.yml`, step after the browser laboratory (`tools/run-export-audit.mjs`) | with the browser laboratory | ~8 min |
| Export audit result verification (complete, GREEN, this run; coverage minimums) | `browser-lab.yml`, last step, always runs (`tools/verify-export-audit.mjs`) | with the browser laboratory | < 1 s |
| Guardian workflow structure + integrity self-tests | `ci.yml` (`Unit tests`) | every pull request and push to `main` | < 1 s |
| Guardian protection integrity (base-branch judge; fails a pull request that changes Guardian) | `.github/workflows/guardian-integrity.yml` (`pull_request_target`; active once on `main`) | every pull request to `main` | ~15 s |
| Planted-defect isolation (30 plants incl. export plants X1–X4) | `tools/planted-defects.mjs <disposable clone>` | **manual** — before changing a register, comparator or the rules table | ~90 min |

Costs: GitHub-hosted `ubuntu-latest` minutes only (about 23 min per pull request across both
workflows, of which ~8 min is the export audit and font install); no secrets, no external services
beyond the Ubuntu package mirror, read-only tokens. Running the export audit locally needs the
Ubuntu package `fonts-roboto-unhinted`; without it the audit goes RED and names the missing font.

The five mandatory checks, the advisory integrity report, the protection layers and the remaining
limitation are in `docs/GUARDIAN-PROTECTION.md`.

## 2. Reading a failure

- **Engine laboratory RED** (`lab/event-stats/out/engine-report.md`): each failed check names the
  match, ledger, scope (FULL / H1 / H2), team, statistic, the independent expected value and the
  engine value. A failure is *registered* only if `engine/classifications.json` has an entry with
  the exact key **and** the exact expected and actual values. Otherwise it is **UNCLASSIFIED**,
  which always fails. An entry that explains nothing is **STALE** (check `register|stale`), so it
  must be removed once its defect is fixed.
- **Browser laboratory FAIL** (`out/browser-report.md`, uploaded as the workflow artifact with
  PDFs and screenshots):
  - **BLOCKING**: an unclassified result, an open app finding, or a STALE register entry.
  - **UNVERIFIED / LIMITATION**: rows the comparator cannot judge; listed, never silent.
  - **BL-L1**: match D's two lost-restart players, registered at exact rows. It is non-blocking,
    and any other value fails.
- **Run verifier / coverage failure**: fewer checks than `engine/coverage-minimum.json` or
  `browser/coverage-minimum.json` require. A partial run never passes. Never lower a minimum to
  make a run pass.
- **Test-integrity guard failure**: a baselined test did not run (deleted, renamed or skipped),
  or a protected expectation file changed without a manifest update. Updating the manifest
  (`node .github/scripts/test-guard.mjs update --report <vitest json>`) is an owner-reviewed
  change: list every protected diff in the pull request.

## 3. Reproducing a failed match locally

```sh
npm ci && npm run build && npx vite preview --port 5199 &
node lab/event-stats/tools/run-browser-lab.mjs --base http://localhost:5199 --matches E   # one match
node lab/event-stats/scripts/run-match.mjs lab/event-stats/fixtures/match-E.json lab/event-stats/runs/E http://localhost:5199
npx vitest run --config lab/event-stats/engine/vitest.lab.config.ts                       # engine only
```

`runs/<X>/` keeps everything a match run produced: stored-event snapshots
(`state/HT.json`, `FT.json`, `final.json`), downloaded PDFs, PDF text, screenshots and the run log.
`DEVICE="Pixel 7"` runs a match under phone emulation.

## 4. Adding a regression test

1. Reproduce the defect in a unit test next to the code, then fix it. Unit tests are added to the
   baseline automatically (new tests are accepted). A new test file under a protected pattern
   (for example `src/stats/**/*.test.ts`) must also be added to the manifest; see step 6.
2. If the defect is visible to a coach, add a laboratory check. Use the engine laboratory for a
   statistic; use the browser comparator or a constructed probe (`scripts/run-*-probe.mjs`) for
   something only the UI shows.
3. Derive every expected value by hand from the rules or the fixture, never from app output.
4. Prove the check can fail. Add a plant to `tools/planted-defects.mjs` that re-introduces the
   defect, and confirm it is detected in its own sport only.
5. Raise the relevant coverage minimum to the new check count.
6. Register the new protected files in `.github/scripts/test-guard.mjs` and regenerate the
   manifest in the same pull request. A protected file missing from the manifest fails the guard.
   The pull request then changes Guardian's protection: `Guardian protection integrity` reports it
   (advisory, not required) and the owner reviews the declared changes before merging
   (`docs/GUARDIAN-PROTECTION.md`).

## 5. Introducing a new Golden Match

1. Write `fixtures/match-<X>.json` (taps, players, clock, half-time, Review operations). Base it on
   the rules table `rules/sport-rules.json`, with its source documented.
2. Generate the independent ledger with `scripts/reference.mjs`. It reads only the fixture and the
   rules table, never app code. Check the totals by hand, then record provenance in
   `lab/event-stats/PROVENANCE.md` (with its generator script under `scripts/`).
3. Add the match to `MATCHES` (engine), `requiredMatches` (both coverage files) and the browser-lab
   match list.
4. Run `tools/reproduce.mjs` (the ledger must be identical on a second run) and the planted-defect
   tool.

## 6. Maintaining independent expected values

- Expected values change only when the **rules** or an **owner-approved definition** change. Never
  change them to match the app. A difference is registered, with evidence, or fixed in the app.
- `expected-authoritative/` and `fixtures/` are protected files. Any change needs a manifest
  update and an owner review. Since C0 they have not changed.
- `tools/reproduce.mjs` re-derives every ledger and fails on any difference.

## 7. Auditing an older match JSON (read-only)

Current capability: the **legacy-import run** imports an older-format match through the real
**Options → Import Match JSON** flow. It reopens, reviews and exports the match (HT, FT and Full
Review PDFs). It then checks the reported figures, and that every stored event is byte-identical
to the file with no field added, removed or changed (only `updatedAt` is stamped).

Proposed route for a coach-supplied file. Nothing new has been built; this needs approval first.
1. Copy the file into a disposable folder. Never into `fixtures/`, and never committed: it may hold
   personal data.
2. Import it through the same real-UI flow in a fresh profile. Today `scripts/run-legacy-import.mjs`
   first converts an app-saved match into the older shape, so a small variant that takes the
   supplied file as is would be needed. Then run `run-export-png-probe.mjs` on the stored record
   and compare every export with a ledger derived from the file's own events
   (`scripts/reference.mjs`).
3. Report **internal consistency only**:
   - every export agrees with the others and with the stored events;
   - nothing was rewritten;
   - the file still opens.

**Internal consistency is not statistical correctness.** A match coded wrongly at the touchline
will be wrong in every export, all in agreement. Correctness needs independent expected values:
either a hand-verified event list (a new Golden Match), or totals the owner has confirmed from
another source (video, official scoresheet).

## 8. What Guardian cannot guarantee

- It verifies the matches and scenarios it has. Six Golden Matches and constructed probes are
  broad, but not exhaustive.
- A match at full time cannot be resumed, so the live full-time PNGs are not captured (saved-match FT
  PNGs are).
- It runs headless Chromium on a phone-sized viewport, not real Samsung or Android hardware. Share
  sheets, downloads, storage pressure, PWA install and OS-level behaviour are not exercised.
- It checks text content, positions, overlap and marker counts, not visual quality. Legibility,
  colour, crest rendering and visual balance need human review.
- It cannot tell whether an assertion inside a unit test was weakened. The guard only ensures
  tests ran and protected files did not change unreviewed.
- It cannot judge whether the event coding itself was right.
- The Export Consistency Audit checks exported images, not their visual quality.
