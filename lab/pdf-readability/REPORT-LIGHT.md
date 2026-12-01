# Full Review PDF — light-theme refinement (experiment)

**For owner approval. Not merged, not deployed to production.**

| | |
|---|---|
| Branch | `claude/pdf-visual-readability-experiment-kbo6qv` |
| Commit | `3839e05` code; evidence refreshed in `95a9d08` |
| Recoverable Hybrid checkpoint | commit `c598816` (in the branch history). The tag `pdf-hybrid-checkpoint` exists locally; the remote refused tag pushes from this session. |
| Changed | `src/stats/pdf-a4/pages.ts`, `src/stats/reviewPdfExport.ts` (Full Review only). Lab tooling under `lab/pdf-readability/`. |
| Not changed | event capture, statistics, attribution, match data, intelligence logic, Guardian files or expectations, HT/FT snapshots. No new public feature. |

## Changes (by owner item)

1. **Off-white everywhere.**
   - Match Summary, Understanding PáircVision Analytics and the three chapter pages now use the
     report's off-white background.
   - Every page in the report is now light.
2. **Identity kept:**
   - navy titles;
   - the brand gradient bar;
   - chapter colours (blue, green, purple) as the full-height chapter stripe and accent rules;
   - deep variants of those colours for text, so it stays readable on white.
3. **Navy scoreboard banner** on Match Summary: team names in the team colours, white scores. The
   statistical sections below are off-white.
4. **Larger supporting text:**
   - Chapter pages: description 32 → 38 px, coach question 28 → 32, contents 30 → 36, smallest 26 px.
   - Understanding PáircVision Analytics, now redesigned natively at A4:
     - question 32 px, quotes 26, body 24, "found in this report" lists 22–25;
     - before: 15–20 px, of which 44 of 53 texts were under 20 px;
     - now: smallest 21 px.
   - Its footnotes are set one sentence per line, so no phrase is split.
5. **Dashboard layout preserved:** same six charts, same order, same values. See items 6–8 for the
   refinements.
6. **"#14 #14" fixed (display only).** When no name is recorded:
   - the dashboard shows "#14";
   - the table shows "#14" in the number column and "Name not recorded" in the name column.
   - `resolvePlayerDisplayName` and every statistic are unchanged.
7. **Adaptive dashboard spacing.**
   - Each chart picks the largest of five row scales that fits its own player count: 64 px rows /
     30 px names, down to 34 / 22.
   - The label column fits the longest label in that chart.
   - Sparse charts (e.g. Ballylanders "Scores", 2 players) get 30 px names and 36 px bars. Dense
     charts list as many players as before. "+ N more" counts are identical to the Hybrid in all
     three matches.
8. **Won vs lost** on the Turnovers, Kickouts/Puckouts and Frees charts:
   - explicit column headings ("◂ LOST" / "WON ▸", "◂ CONCEDED" / "WON ▸");
   - lost/conceded bars are **hatched and outlined**, won bars solid;
   - value numbers are coloured to match;
   - the distinction survives greyscale printing and does not rely on colour.
9. **Sparse pages: Opposition Facts redesigned at A4.**
   - Hero values 120 px, rows 30/36 px.
   - Its figures were gathered, unchanged, into `buildOppositionFactsContent()`.
   - Other sparse pages are listed under remaining concerns.
10. **Player Breakdown table preserved.** The only change is the missing-name display (item 6).

## Statistical consistency (vs the Hybrid checkpoint, which was itself verified against main)

Three matches:
* Ballylanders v Galbally (real event log, names anonymised);
* Ardcarrig Gaels v Knockmeal Harps (football);
* Gleann an Óir v Carraig na Siúire (hurling).

| Check | Real match | Football | Hurling |
|---|---|---|---|
| Pages not redesigned: text identical | ✓ | ✓ | ✓ |
| Redesigned pages: every number present | ✓ | ✓ | ✓ |
| Chapter pages: every line present | ✓ | ✓ | ✓ |
| Player Contributions Dashboard: bar values per player per chart identical | 77/77 | 81/81 | 87/87 |
| Player Breakdown rows identical (13 values each) | ✓ | ✓ | ✓ |
| Pitch pixels (Shot Pitch Maps turf box) | 100% | 100% | 100% |
| Text under 20 px on redesigned pages / narrowed | 0 / 0 | 0 / 0 | 0 / 0 |

## Guardian

Run on the code at `3839e05` (the Opposition Facts overlap fix); everything up to the build also ran
on `60d7ba2` with the same results.

| Check | Result |
|---|---|
| Unit tests | 3,944 / 3,944 pass |
| Guardian self-tests, structure, test guard, TypeScript baseline (53) | pass |
| Engine lab (reproduce, lab types, engine, verify) | GREEN, 6,490 / 6,490 |
| Export consistency audit | GREEN, 1,626 / 1,626 |
| Browser lab: values read from the PDFs (6 matches, live, reopened and offline) | 0 wrong, 0 missing |
| Browser lab: Match D | 5 items, all the registered non-blocking finding BL-L1 (unchanged) |
| Browser lab: overall | **FAIL only on page count**: 15 PDFs have 31 pages against the pinned 30 (needs your maintenance window) |

**Found and fixed in this phase:** the first browser-lab run on `60d7ba2` flagged an overlap on the
redesigned Opposition Facts page. Guardian sizes text boxes from the font size, so the 120 px figures
overlapped their labels in all six matches. Fixed in `3839e05` (presentation only). The re-run shows no
overlaps, including in the offline pass.

## Export performance and size (median of 3, desktop Chromium; Android timing needs your device)

| Match | Hybrid | Light | PDF size Hybrid → Light |
|---|---|---|---|
| Real Ballylanders v Galbally | 1.28 s | 1.52 s | 5.93 → 6.32 MB |
| Football (lab A) | 1.34 s | 1.49 s | 6.64 → 7.02 MB |
| Hurling (lab C) | 1.39 s | 1.38 s | 6.53 → 6.89 MB |

Light pages with dense text compress a little less well as JPEG, so files are about 6% larger.

## Preview

* **Vercel preview** of `95a9d08`: **https://paircvision-ch73ymdv9-shnakelol-pitchisde.vercel.app**
  (GitHub deployment status: success).
* **Not opened from here:** this session's network policy and permissions block `vercel.app`, so
  please verify it on your devices.

## Remaining concerns
1. **19 pages are still not redesigned**:
   - Game Segments, Player Contributions, the pitch-map pages, Shot & Scoring Efficiency, Zone
     Analysis, Restart, Turnover and Free Analysis, and all Part 3 chain and intelligence pages.
   - They are in Option C light at true proportions, but their text is about 20% shorter than in the
     pre-Phase-3 report (it is no longer stretched). Many items are under 20 px.
   - They are the next redesign batch.
2. **Guardian page count:** the browser laboratory pins 30 pages; the report has 31 since Phase 3.
   This needs your maintenance window (see GUARDIAN-PROTECTION.md).
3. **Real-match names:** the real Ballylanders v Galbally fixture in the repo has player names
   removed (anonymised). With names present, labels read "#11 Name" as in the lab matches.
4. **Chapter pages** still leave the lower third empty. The content is short, and I didn't add
   filler.
5. **Very long player names** keep their full text at 20 px and are narrowed if a column is too
   narrow. Recorded as an exception; none occur in these three matches.
