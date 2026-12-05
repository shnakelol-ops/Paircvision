# Kickout Analysis — first half / second half graphics (for owner acceptance)

Status: **built on the audit branch, not merged, not deployed. Awaiting your approval.**

## What was built
- New tab **Kickouts** (Puckouts in hurling and camogie) in the existing Match Analysis screen. It reuses the Home/Away team toggle. The Half control on that tab is **1H / 2H**; 2H is disabled until the match is marked Full Time. Nothing is combined across halves.
- Home = "us": the Home team gives **OUR** kickouts, the Away team gives **OPPOSITION** kickouts with the headline **WON BY US**.
- Layout follows your screenshot: header panel, RETENTION (or WON BY US) tile, KICKOUTS tile with cyan/pink counts, whole pitch with the three thirds, "Kickout direction ↑ · First/Second half", and the "by pitch third" panel with proportion bars, count and percentage, then the footer.
- Pitch oriented to the **taking** team (it attacks up) in both halves; markers cyan = kept by the taker, pink = won by the other team, on both graphics. Legend wording on the opposition graphic: "Retained / by opposition" and "Won by us".
- No new statistics: counts come from `computeRestartTeamMetrics` (existing chain-engine outcomes), halves from the existing period scoping, positions from `plotEvent`, thirds from `pitchThirdOf`. Percentages use the same half-up rounding as every restart figure. No kickouts → "No kickouts recorded" and "—", never 0%.

## Decisions I made that you should look at
1. **Canvas is 1080 × 1920 (9:16), not 1080 × 1350.** Your screenshot is much taller than the existing pages. At 1350 the pitch cannot keep its true proportions at the size shown. Existing Dashboard / Scoring / Turnover PNGs stay 1080 × 1350. Tell me if you want 1350 instead (the pitch would be smaller).
2. **Colours are the CLAUDE.md canonical cyan `#22d3ee` and pink `#fb7185`.** The screenshot's teal and pink look slightly different; I did not introduce page-specific colours.
3. **On the opposition graphic the bar's cyan part is "retained by opposition" and pink is "won by us".** The number and percentage beside it are "won by us", so the pink share equals the percentage. On our graphic the cyan share equals the percentage.
4. **Opposition graphic title / tile:** "WON BY US", "N of M kickouts", "KICKOUTS WON BY US BY PITCH THIRD".
5. The tap location is described only as where the kickout was **recorded** ("Kickout direction ↑"). No landing claim and no trajectory.
6. A small dark pill sits behind ATTACKING / MIDDLE / DEFENSIVE so a pitch line does not strike through the label.
7. Kickouts with no valid position count in every figure, are not drawn and are disclosed ("N of M not shown on the map"). Kickouts with no recorded taker (older matches) are excluded and disclosed.

## Evidence (in `evidence/`, scripts in `scripts/`)
- `guardian-results.json`: 960 checks, 0 failures — see ACCEPTANCE results in the chat summary.
- `regression-png-identity.json`: the 13 existing Dashboard / Scoring / Turnover / Intelligence-pack PNGs are byte-identical between `main` and this build.
- `renders/`: four required examples (Corrán TEST v Drumlish TEST, the audit match with synthetic data), plus phone-size screenshots in `renders/mobile-screens/`. Chromium emulation, **not a physical Samsung**.
