# Kickout Analysis — acceptance assets

Independent acceptance for the first-half / second-half Kickout Analysis graphics
(Match Analysis → Kickouts). Test data only; nothing here is imported by the app.

## What is here
- `fixtures/match-{G,H,I}.json` — three deterministic **synthetic** football matches (clearly labelled
  "SYNTHETIC TEST DATA"; not replays of the Golden Matches) in the Guardian lab's UI-script format.
- `ledgers/ledger-{G,H,I}.json` — their independent expected-results ledgers (reference calculator,
  not the production engine). The acceptance compares kickout totals per half against `ownRestarts`
  and `oppRestarts` in these.
- `scripts/make-variants.py` — builds 12 edge-case variants of match H (no kickouts, all retained,
  all lost, opposition retains all, we win all, unequal halves, 12.5% / 37.5% rounding, missing
  coordinates, legacy no-taker, long team names, identical coordinates, no recorded attack direction).
- `scripts/render-kickouts.mjs` — drives the real app (Saved Matches → Review → Match Analysis →
  Kickouts), saves the PNG the app encodes for each half and team, and records tab/button layout.
- `scripts/verify-kickouts.py` — computes the expected values independently from the stored events
  (its own team-frame, third and rounding rules; imports nothing from the app), then checks text and
  marker colour at each expected pixel position, half-time vs full-time availability, and layout.
- `evidence/` — the accepted run: `guardian-results.json` (960 checks, 0 failures, 36 ledger
  comparisons), `regression-png-identity.json` (13 existing Dashboard / Scoring / Turnover /
  Intelligence-pack PNGs byte-identical between `main` and the feature build),
  `team-toggle-ellipsis.txt` (pre-existing team-toggle behaviour, identical on every tab).

## Reproducing
1. Run fixtures G, H, I through the lab's real-UI runner (`lab/event-stats/scripts/run-match.mjs`) to
   produce each match's `runs/<id>/state/final.json`.
2. `python3 make-variants.py <runs-dir> <variants-dir>`
3. `node render-kickouts.mjs <variants-dir>/<name>/store.json <out>/<name>-<FT|HT>-<WxH> <base-url> <FT|HT>`
   (with `VIEWPORT=412x915` or `360x780`); the script needs Playwright, so run it from a checkout
   that has the repo's dependencies.
4. `python3 verify-kickouts.py <variants-dir> <out> kickout-analysis/acceptance/ledgers results.json`

## Limits
Chromium emulation of Samsung sizes with touch; the owner separately reviewed the graphics on a
physical Samsung. Kickout positions are the recorded tap location (not claimed to be where the ball
landed). Older matches with no recorded taker are excluded with a note.
