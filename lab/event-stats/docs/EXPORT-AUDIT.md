# Export Consistency Audit (Guardian V1, C4 / C4R)

Checks that what Event Stats **actually exports** agrees with the independent Golden Match ledgers.
It reads what the app drew (each `fillText` / `strokeText` and the marker paths, captured on the
canvas the PNG is encoded from), never the data handed to the export function.

```sh
# after a browser-lab run (it needs runs/<X>/state/final.json and HT.json), with the build served:
node lab/event-stats/tools/run-export-audit.mjs --base http://localhost:5199
```

Writes `out/export-audit.{json,md}`. Keeps every PNG under `runs/<X>-png-{saved,live}/png/` for
human review. Contact sheets are in `docs/acceptance/visual/`.

## Coverage by export

| Export | How it is verified | Where |
|---|---|---|
| Full Review PDF (live, and reopened after Review edits) | Page text vs ledgers, player rows, wording, layout (overlap) | Browser laboratory (`compare.mjs`) — CI |
| HT / FT Snapshot PDFs (live, reopened, reopened twice) | Page text vs ledgers | Browser laboratory — CI |
| Quick Review (HT and FT, on screen) | Counts vs ledgers | Browser laboratory — CI |
| Legacy-format JSON import → PDFs | Figures vs ledger A; stored events not rewritten | Browser laboratory (`compare-legacy.mjs`) — CI |
| Match Analysis PNGs: Dashboard, Scoring Map, Turnover Map × HT / FT × team (saved match) | Text vs ledgers; legend; marker count per category on the pitch (locked marker set); halves split; layout; viewing writes nothing | **This audit** |
| Player Analysis PNGs (Players tab) — **one card per player**: every player of Goalkeeper, Defenders, Midfielders, Forwards, Substitutes × HT / FT × team, visited with the number chips / Next player | Card inventory and chip count per group (from the fixture squad and substitution steps), identity (number, recorded name, or number only — never "Name not recorded"), score and points, shots / wides / actions, the **shooting-accuracy segmented bar derived independently from ledger score and shot facts (never points ÷ shots; omitted when the player has no shots)**, turnovers / kickouts-puckouts / frees (large figure over Won / Lost / Conceded) vs the ledger `players` / `playersH1` table, substitute qualification and note, goalkeeper card (individual statistics then `TEAM KICKOUT OUTCOMES`; taken / retained / lost / retention vs `ownRestarts`; markers: count, colour and position in the team-attacking-up frame, both halves in one frame at FT, from ledger facts; location note only when locations are missing), card heights (outfield 1350, goalkeeper 1920), limitation notes, no Net Turnovers / minutes / ratings / rankings, layout. The lost-restart taker the browser run cannot enter (BL-L1, Match D) is taken out of the expectation, nothing else | **This audit** |
| The same at half-time from the live screen (live data path) | As above | **This audit** |
| Share Summary PNG (live screen, half-time) | Rows vs ledger; sport wording; discipline row | **This audit** |
| Intelligence Pack (Review → Generate, saved match: Restart Outcomes, Turnover & Free Outcomes, Match Impact) | Restart term (Kickouts / Puckouts) in every label; restart, turnover and possession-free counts and scoreline vs ledgers; layout. The "produced" G-PP lines are not compared (the ledger counts point scores, the cards a points value — OBSERVATIONS.md, IP-1) | **This audit** (final release, IP-1) |
| Match JSON export (Review → Export) | Stored record round trip (camogie probe: backup export and import, events identical) | Browser laboratory constructed probe — CI |

Player Analysis lives in the Full Review PDF (Player Breakdown / Player Contributions pages,
compared row by row with the ledger's player figures); Event Stats has no separate Player Analysis
export.

## Per PNG

Every check below is made against the ledger only.

- **Identity and scores:** team names, stage label, scoreline and margin (always naming the team).
- **Shooting:** accuracy and its "N of M" line, scoring shots, goals, one-point and two-point scores
  (sport rule: football always, hurling never, camogie when scored), misses by type, and scores by
  source.
- **Turnovers:** turnovers won and lost, balance, halves split, and methods.
- **Markers:** the count of each marker category drawn on the pitch, by the locked colours.
- **Wording:** the rules-table forbidden wording, plus the restart term (kickout / puckout).
- **Layout:** every text inside the image, no two texts overlapping, no empty text, and the image
  size.

The comparator was itself tested by planting mutations in a captured export: a changed figure, a
recoloured marker, text pushed off the image, overlapping text, kickout wording in camogie, and a
changed method count. Each was detected.

## Register and CI

`browser/export-findings.json` records exact rows (match, source, PNG, check, expected and actual
values) for documented findings. It is empty: EX-1 and EX-2 were repaired in C4R. Any failed check —
registered or not — fails the audit, and an unused selector is STALE.

The audit runs in CI as a step of `.github/workflows/browser-lab.yml`, right after the browser
laboratory (it reuses the match states that run leaves). A failed export check fails the job. The
PNGs are uploaded with the workflow artifact. It adds about 8 minutes (CI run 46374774581: 8 min 10 s) to the browser-lab job (about
1,434 checks over 96 PNGs per run; 1,626 over 114 since the Intelligence Pack was added); no other cost.

**Inventory and coverage (C4R hardening).** Every expected export must be produced, including the
live Share Summary PNG of each match. Coverage may not fall below `browser/export-coverage-minimum.json`:
1,626 in total, per match and source, and per export (126 minimums; 1,434 / 108 before the
Intelligence Pack was added in the final release). A run limited with `--matches`
is PARTIAL, never GREEN. The browser job's last step (`tools/verify-export-audit.mjs`, always runs)
fails unless a complete GREEN result from that same workflow run exists. See
`docs/GUARDIAN-PROTECTION.md`.

## Font environment

Fitting, truncation ("…") and overlap depend on the measured width of the drawn text, so the audit
pins its font. `tools/run-export-audit.mjs` runs every capture with
`FONTCONFIG_FILE=browser/fonts.conf`, which resolves the exports' font stacks (`system-ui`,
`sans-serif`, `Inter`, `Roboto`, `Arial`, `Segoe UI`) to **Roboto**, the font Android Chrome draws
them in. The app ships no web font for these canvases, and Inter is not on phones. DejaVu Sans is
only a fallback for glyphs Roboto lacks (the caption's "↑"). The audit goes RED before capturing
anything if Roboto does not resolve. In CI, `browser-lab.yml` installs `fonts-roboto-unhinted`.
Locally, install the same package (`/usr/share/fonts/truetype/roboto/unhinted`).

Why: until C4R the result depended on the machine. Locally Inter was installed; the GitHub runner
fell back to DejaVu Sans, which is wider than any phone font. In C4R's first CI run, 7 checks
passed locally and failed in CI. Six were the Share Summary labels "Restart Share Conceded" and
"Overcarried / Stripped" running into the value column. The seventh was the hurling Scoring Map
legend, which ellipsized "Dropped short" and "Blocked / saved". Measured widths:

| Text (space available) | Inter | Roboto (pinned) | DejaVu Sans |
|---|---|---|---|
| "Restart Share Conceded", 600 24px (288 px) | 282 | 268 | 328 |
| "Overcarried / Stripped", 600 24px (288 px) | 259 | 240 | 302 |
| "Dropped short", legend at its 16px minimum (~125 px) | 111 | ~103 | 130 |

With wider fonts these pre-existing layouts truncate or overlap (OBS-9). They are recorded, not
hidden.

## Planted export defects

`tools/planted-defects.mjs` plants X1–X4, each re-introducing part of EX-1 or EX-2 in one sport, and
requires the audit to detect it in that sport only:
- X1: Scoring Map unattributed → From play (football).
- X2: Share Summary away Tackle / Press reads 0 (Ladies Football).
- X3: Share Summary says Kickouts (camogie).
- X4: Share Summary loses its Discipline row (hurling).

## Coverage gaps

- **Live full-time PNGs.** A match at full time cannot be resumed, so live FT Match Analysis and the
  FT Share Summary are not captured. FT Match Analysis is verified from the saved match (same view
  builder). The FT summary card uses the same code path as HT (scope FULL); unit-tested.
- **Visual quality** is a human check (contact sheets and before / after images in
  `docs/acceptance/visual/`).
