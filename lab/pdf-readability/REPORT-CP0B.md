# PáircVision Full Review PDF — Checkpoint 0B

Status: **prototype and audit only. Stopped for product-owner approval.**
Nothing in `src/`, `.github/`, the Guardian manifests or `lab/event-stats/` was changed. No capture, schema,
engine or persistence changes. No deployment, no merge.

All prototype figures come from the production export of each fixture: the drawn text ledger, the
production `values()` strings, captured event fields, `deriveMatchSwingColumns`, and the rendered Shot Pitch
Maps page (pitches are cropped from the production page; marker positions are unchanged). No figure is
recalculated inside a prototype.

Fixtures: the real match **Ballylanders v Galbally** (100 events) and the two realistic-name lab matches A
(134 events) and C (175 events).

---

## 1. Recommendation in one paragraph

**Keep landscape A4 as the primary format.** On a phone, a portrait page held upright and a landscape page
turned sideways give almost the same smallest text (11.5 vs 12.3 CSS px). Portrait shows a whole page
without scrolling. But portrait needs about twice the pages (an estimated 77 against 38 for the real match),
makes the PDF about 2.5 times larger, and halves the pitch-map width on a page. The pitch markers end up
slightly *smaller* on screen in portrait than in landscape turned sideways. Landscape at the approved 28 px
minimum, with the consolidation below, gives a 38-page report for the real match. That is 7 more pages than
today, and every page is readable sideways on a phone.

---

## 2. Portrait vs landscape (deliverables 1 and 2)

### Prototypes built (real match)

| Page | Landscape prototype | Portrait prototype | Notes on portrait |
|---|---|---|---|
| Match Summary | production page, 1 | `p-summary`, 3 | Navy banner, score hero "2-08 (14 pts)", then a one-column comparison table (metric · home · away) |
| Player Cards | `cards-4`, 7 | `p-cards`, 14 (two per page) | Same card, same values; the explained "no recorded actions" panel is kept |
| Match Event Timeline | `timeline`, 5 | `p-timeline`, 11 | One column, 80 px rows |
| Turnover Chain | `turnover-chain`, 3 | `p-turnover`, 5 | One page per team panel, then sections and insights |
| Restart (Kickout) Chain | `restart-chain`, 2 | `p-restart`, 4 | Hero share bar, then one team card per page half |
| Shot Pitch Maps | `l-pitch`, 1 | `p-pitch`, 2 | One half per page, two pitches stacked |

Portrait uses a 950 × 1343 layout drawn at 1.43× on a 1358 × 1920 page. The 28 px landscape minimum
becomes 40 px.

Verification on all three fixtures:

- every player value matches production (real 28/28; A 25 cards plus 15 in the panel; C 27 plus 13);
- every timeline event appears exactly once (100/100, 134/134, 175/175), in both orientations;
- no production number is missing from any chain, summary or pitch page;
- no narrowed, overlapping or clipped text.

Evidence is in `output/cp0b/evidence/verify-*.json`.

### Phone views

`output/cp0b/phone/compare-<page>.jpg` shows four real-size screens (2 device px per CSS px) for each page:
A landscape upright, B landscape sideways, C portrait upright, D portrait sideways.

| Measure | A Landscape · upright | B Landscape · sideways | C Portrait · upright | D Portrait · sideways |
|---|---|---|---|---|
| Page scale on screen | 0.203 | 0.440 | 0.287 | 0.622 |
| Smallest text (28 px land / 40 px port) | **5.7 CSS px** — unreadable | **12.3 CSS px** | **11.5 CSS px** | 24.9 CSS px |
| Whole page visible? | yes (198 CSS tall) | no — 340 of 597 CSS px visible, scroll ≈ 1.8 screens | **yes** (551 of ~664 CSS px) | no — scroll ≈ 4 screens |
| Pitch marker diameter | 2.7 CSS px | **5.9 CSS px** (l-pitch) / 6.2 (production page) | 5.3 CSS px | 11.4 CSS px |
| Pitch width on screen | 180 CSS px | 390 CSS px | 340 CSS px | 760 CSS px |

Readability. B and C are equivalent for text, so either format reads well when held the natural way.

- C (portrait upright) needs no rotation and shows the whole page at once. That is a genuine comfort
  advantage for text-heavy pages such as the Timeline and Player Cards.
- B (landscape sideways) needs about one scroll per page.
- A (landscape upright) is not usable and is not a target.

Pitch usability. Portrait is worse.

- Portrait stacks two pitches per page, at 340 CSS px wide upright against 390 CSS px for one landscape
  half-page pitch sideways.
- Markers are 5.3 against 5.9 CSS px.
- Portrait also splits the four pitches across two pages, so one team's first and second halves can't be
  compared on one screen.
- Zooming in on a landscape pitch page (D-style) gives more, but that is true of both formats.

Information density. Portrait has roughly half the content per page:

- cards: 2 vs 4;
- timeline: about 9 vs 20 rows per page (real match: 11 pages against 5);
- pitch: 2 vs 4.

Comparisons that the landscape pages show side by side, such as home and away turnover panels or the 2×2
pitches, become sequential pages.

### Page count, export performance and complexity

| | Landscape (proposed, §3) | Portrait (estimate) | Today |
|---|---|---|---|
| Pages — real match | **38** | ~77 | 31 |
| Pages — lab match A | 40 | ~83 | 30–31 |
| Pages — lab match C | 42 | ~88 | 30–31 |
| PDF size — real match | ~7.7 MB (0.2 MB/page) | ~20 MB (0.27 MB/page) | 6.3 MB |
| Build + encode — real match | ~2.4 s | ~5 s | 1.9 s |

How the estimates were made:

- **Portrait page counts.** Measured portrait-to-landscape ratios: cards 2.0×, timeline 2.2×, turnover 1.7×,
  restart 2.0×, pitch 2.0×, summary 3×. The ratio for pages not prototyped is assumed to be 2×.
- **Performance.** Prototype timings per page: cards build/encode 141/374 ms for 14 portrait pages against
  40/204 ms for 7 landscape pages. The PDF timings are the production wall clock (1.7–2.1 s).
- **Large portrait files.** C-names portrait pages are larger: its portrait timeline alone is 6.9 MB.

A ~20 MB portrait PDF approaches common email attachment limits (20–25 MB) and slows sharing over WhatsApp
on mobile data.

**Implementation complexity.**

- **Landscape** is the existing page geometry, so Guardian position readers keep working with only the
  changes in §6.
- **Portrait** would need:
  - a second geometry for all ~25 page builders;
  - new pagination for every comparison layout;
  - every Guardian position reader (x < 960 home/away splits, column x positions) rewritten.

  As instructed, two production editions were **not** implemented.

**Optional later step (not proposed for Checkpoint 1):** a portrait *appendix* for only the Player Cards
and the Timeline. These are the two text-heavy, video-review pages where upright reading helps most.

---

## 3. Consolidated report structure (deliverables 3 and 4)

The proposal keeps the three layers apart: Match Facts (direct events), Possession Facts (who won possession
and what followed, counted directly), and Game Origin Analysis (chain and possession-origin attribution).
Direct event metrics and origin metrics are never placed in the same panel.

### Proposed contents (landscape)

| # | Page | Layer | Pages: real / A / C | Change from today |
|---|---|---|---|---|
| 1 | Match Summary | Match Facts | 1 / 1 / 1 | Score notation "2-08 (14 pts)" |
| 2 | Understanding PáircVision Analytics | — | 1 / 1 / 1 | — |
| 3 | Scoring Breakdown | Match Facts | 1 / 1 / 1 | — |
| 4 | **Match Event Timeline** | Match Facts | 5 / 7 / 8 | Replaces the Match Swing Timeline; swing rows kept as marked observations |
| 5 | Scoring Momentum | Match Facts | 1 / 1 / 1 | Moved from the chain layer: runs are sequences of scoring events, not possession origins (**decision for product owner**) |
| 6 | Game Segments Breakdown | Match Facts | 1 / 1 / 1 | — |
| 7 | Player Contributions Dashboard | Match Facts | 2 / 2 / 2 | Retained |
| 8 | **Player Cards** (4 per page, plus the no-action panel) | Match Facts | 7 / 7 / 8 | Replaces Player Breakdown and Player Contributions |
| 9 | Shot Pitch Maps | Match Facts | 1 / 1 / 1 | — |
| 10 | Shot & Scoring Efficiency | Match Facts | 1 / 1 / 1 | — |
| 11 | Zone Analysis | Match Facts | 1 / 1 / 1 | — |
| 12 | 1H and 2H Pitch Overview | Match Facts | 2 / 2 / 2 | — |
| 13 | Opposition Facts | Possession Facts | 1 / 1 / 1 | — |
| 14 | Restart (Kickout/Puckout) Analysis | Possession Facts | 1 / 1 / 1 | — |
| 15 | Turnover Analysis | Possession Facts | 1 / 1 / 1 | — |
| 16 | Free Kick Analysis | Possession Facts | 1 / 1 / 1 | — |
| 17 | Scoring Possession Origins | Game Origin | 1 / 1 / 1 | — |
| 18 | Player Chain Involvement | Game Origin | 1 / 1 / 1 | Chain columns only; score/share/shots/net ball now on the cards |
| 19 | Opposition Origin & Chain Analysis | Game Origin | 1 / 1 / 1 | — |
| 20 | **Chain Intelligence** (merged with Intelligence Summary) | Game Origin | 2 / 2 / 2 | Two pages become two, with Match Markers folded in; repeats removed |
| 21 | Restart Chain Analysis (visual) | Game Origin | 2 / 2 / 2 | Visual direction from CP0 |
| 22 | Turnover Chain Analysis (visual) | Game Origin | 3 / 3 / 3 | Visual direction from CP0 |
| | **Total** | | **38 / 40 / 42** | today 31 (real) |

Removed pages:

- **Three chapter divider pages** (today p03, p17, p22). The part name moves into the page header layer
  label, which already shows "STATISTICS / POSSESSION / CHAIN". No information is lost; this saves 3 pages.
- **Match Markers** (p27). Its sentences repeat the Restart and Turnover Analysis intelligence lines word for
  word, and its two threshold badges also appear on Intelligence Summary. See the inventory below.
- **Player Contributions** (p11). Its unique items move to the cards (see the inventory below). This also
  removes a known Guardian *LIMITATION*: that page shows only the top 12 players per team.
- **Match Swing Timeline** (p05). Every swing item appears as a marked row in the Event Timeline (verified:
  `swingMismatch: false` on all fixtures).

Page-count driver: the Timeline grows with the event count, at about 20 rows per page including swing rows. Cards
grow with squad size. Everything else is fixed. A 300-event match would add about 7 timeline pages.

### Unique-metric preservation inventory (deliverable 5)

Key: **R** = repeated elsewhere (the other location is named), **U** = unique. Layers: MF = Match Facts,
PF = Possession Facts, GO = Game Origin.

#### Player pages

| Metric | Current location | R / U | Proposed final location | Layer |
|---|---|---|---|---|
| Player score G-PP (pts) | Breakdown, Dashboard, Contributions, Chain Involvement | R ×4 | Card (score hero) + Dashboard "Scores" | MF |
| Shots, wides | Breakdown; Dashboard "5 · 2 wides" | R | Card "Shooting" + Dashboard | MF |
| Scoring shots / shots ("3/5") | Contributions, Chain Involvement | **U** (display ratio) | Card Shooting: "3 of 5 scored" | MF |
| Share of team score ("36%") | Contributions, Chain Involvement | **U** | Card score sub-line: "36% of Ballylanders' score" | MF |
| Turnovers won / lost / net | Breakdown; Contributions "T/O W-L"; Dashboard | R | Card + Dashboard | MF |
| Kickouts won / lost | Breakdown; Contributions "KO W-L"; Dashboard | R | Card + Dashboard | MF |
| Frees won / conceded | Breakdown; Dashboard | R | Card + Dashboard | MF |
| Frees conceded by player, **1H / 2H** | Contributions "Frees conceded by player" | **U** (by half) | Card Frees: "Conceded 2 (1H 1 · 2H 1)" | MF |
| Frees conceded "Not attributed to a player", team total | Contributions | **U** | Team totals card at the end of each team's cards | MF |
| Net Ball | Contributions, Chain Involvement | **U** (formula undocumented; Guardian marks it UNVERIFIED) | Card "Net ball" with the production value; flag the missing definition | MF |
| Recorded actions | Breakdown | U | Card "Recorded" | MF |
| No-action players ("—" in every column) | Breakdown | U | Explained "No recorded actions" panel (zero is not missing) | MF |
| "Other players" row | Contributions | **U** | Team totals card | MF |
| Scoring-chain involvement ("in 3 of 8 scoring chains") | Chain Involvement | **U** | Player Chain Involvement (chain columns only) | GO |
| Most scoring-chain involvements, top 3 | Chain Involvement | U | Player Chain Involvement | GO |
| Recorded patterns sentences | Chain Involvement | U | Player Chain Involvement | GO |

#### Intelligence pages

| Metric | Current location | R / U | Proposed final location | Layer |
|---|---|---|---|---|
| Restart share (14 of 24, 58%) | Intelligence Summary, Match Markers, Restart Analysis, Chain Intelligence, Restart Chain, Summary | R ×6 | Possession Facts: Restart Analysis. Origin pages cite it once. | PF |
| Kickout wins → origin score / losses → origin score against | Intelligence Summary, Chain Intelligence, Restart Analysis, Restart Chain | R ×4 | Restart Chain + Chain Intelligence comparison | GO |
| Net kickout advantage (%pt) | Intelligence Summary | **U** | Chain Intelligence "Kickout platform" | GO |
| Turnover share, wins → origin score / shot, losses → score against | Intelligence Summary, Chain Intelligence, Turnover Analysis, Turnover Chain | R ×4 | Turnover Chain + Chain Intelligence comparison | GO |
| Match-intelligence sentences (kickout, turnover, runs) | Intelligence Summary, Match Markers, Restart/Turnover Analysis | R | Restart/Turnover Analysis (PF sentences); Chain Intelligence keeps the run sentence | PF / GO |
| Marker badges and thresholds (Kickout Share ≥55%, Kickout Net <−10%pt) | Match Markers, Intelligence Summary | R | Chain Intelligence "Kickout platform" header badges | GO |
| Scoring runs: longest burst, max consecutive, total runs | Intelligence Summary, Chain Intelligence ×2 panels, Scoring Momentum | R ×4 | Scoring Momentum (full); Chain Intelligence keeps one "longest run" row | MF |
| Chain rule matches (KO → score, T/O → score, placed → goal) | Intelligence Summary, Chain Intelligence, Restart/Turnover Chain | R | Chain Intelligence "Chain patterns" table | GO |
| Turnover Won → Shot; Free Won → Goal; total rule matches | Chain Intelligence | **U** | Chain Intelligence | GO |
| "(rule match) … origin panels follow the full possession" note; "— not measurable" note | Chain Intelligence | **U** | Chain Intelligence footnotes | GO |
| Team comparison: turnover conversion rate, chain rule matches | Intelligence Summary | **U** | Chain Intelligence comparison table | GO |
| Team comparison: yellow / sin bin / red cards | Intelligence Summary | **U** (discipline is a direct event) | **Match Summary** discipline rows (MF; not mixed into origin) | MF |
| Placed frees inside kickout-origin possessions note | Restart Analysis, Chain Intelligence, Restart Chain | R | Restart Chain + Restart Analysis | PF / GO |

#### Restart and turnover pages

| Metric | Current location | R / U | Proposed final location | Layer |
|---|---|---|---|---|
| Restarts won by half ("H1: 5–5 / H2: 9–5") | Restart Analysis, Restart Chain | R | Both kept: one is direct possession, the other is origin by half | PF + GO |
| How won: clean / break / foul | Restart Analysis, Restart Chain | R | Restart Analysis (PF); Restart Chain shows types visually | PF |
| Own kickout retention (83%, 10 of 12) | Restart Analysis | **U** | Restart Analysis | PF |
| Clean lost / break lost / foul conceded / kicked dead | Restart Chain | **U** | Restart Chain cards | GO |
| Restart share by half; won → score by half | Restart Chain | **U** | Restart Chain "By half" | GO |
| Won → shot attempt / no shot | Restart Analysis, Restart Chain | R | Restart Chain | GO |
| Avg secs to score after a won kickout | Restart Analysis, Restart Chain | R | Restart Chain | GO |
| Turnovers won, led to scores, led to shots | Turnover Analysis, Turnover Chain, Summary | R | Turnover Analysis (PF), Turnover Chain (GO) | PF / GO |
| How won (Tackle/Press, Swarm/Intercept, Unforced, Slack) | Turnover Analysis, Turnover Chain | R | Both, **subject to defects D1 and D2** | PF / GO |
| Attack immediately lost; avg time to outcome; by-half won and scored | Turnover Chain | **U** | Turnover Chain | GO |
| Punishment summary, net turnover pressure (score / shot differential) | Turnover Chain | **U** | Turnover Chain p2 | GO |
| Damage conceded (lost → OPP scored / shot) | Turnover Analysis, Turnover Chain | R | Turnover Chain | GO |
| Possession chain insights | Turnover Chain | **U** | Turnover Chain p2–3 | GO |

#### Scoring Momentum

| Metric | Current location | R / U | Proposed final location | Layer |
|---|---|---|---|---|
| Unanswered runs table (team, ×scores, when, value) | Scoring Momentum; Chain Intelligence "All scoring runs"; Timeline swing rows | R | Scoring Momentum + Timeline swing rows | MF |
| Per-half runs, run-scores, momentum edge, late burst | Scoring Momentum | **U** | Scoring Momentum | MF |
| Response after opposition run (avg / fastest) | Scoring Momentum | **U** | Scoring Momentum | MF |
| Run-scores by segment (early / mid / late) | Scoring Momentum | **U** | Scoring Momentum | MF |

The three investigations asked for:

1. **Remove the dense Player Contributions table?** Yes. Its five unique items (share, scoring
   shots/shots, frees conceded by half, unattributed row, Net Ball) fit on the cards and a team totals card.
2. **Fold Match Markers into their pages?** Yes. Its content is fully repeated in Restart and Turnover
   Analysis, and its badges move to the Chain Intelligence header.
3. **Merge Intelligence Summary with Chain Intelligence?** Yes, into two pages (the CP0 `intelligence`
   prototype), keeping every unique row listed above. Discipline moves to the Match Summary because it is a
   direct event.

---

## 4. Match Event Timeline (requirement 3)

Implemented in the prototype (landscape `timeline`, portrait `p-timeline`):

- **Columns.** Time · team · event · player · outcome or subtype, in plain English. Stored and canonical
  tags map to the same words and are shown once (for example INTERCEPTION/INTERCEPT → "Intercept", HP
  ERROR/SLACK_HAND_PASS → "Slack hand pass").
- **Exactly once.** Every valid captured event is rendered once: 100/100, 134/134 and 175/175. No missing
  events, no duplicates, no ids outside the valid set.
- **Swing rows.** Shown as amber rows tagged "SWING · SCORING RUN / KICKOUT RUN / TURNOVER RUN / LEAD CHANGE
  / EQUALISED". They are not counted as events; the footer says so. Every production swing item appears
  exactly once.
- **Ordering.** Deterministic: half, then clock, then capture order. Clocks are non-decreasing within each
  half (no ordering errors on any fixture).
- **Precision.** Timestamps are shown with the original precision (mm:ss). Swing rows keep production's
  minute precision ("1H 7'"). No fixture contains fractional or missing clocks.
- **Video sync.** The footer reads: "times are the match clock (mm:ss in each half), not video time".

---

## 5. Defect register (deliverable 6)

These are reported only. **None has been corrected.**

### PDF-D1 — Turnover Chain "How won" omits Overcarried, Stripped, Opposition error and Forced

- **Root cause.** `src/stats/reviewPdfExport.ts:3670–3679` (Turnover Chain page) and `:7881–7884`
  (`countToTag`) count only TACKLE/PRESS, SWARM/INTERCEPT, UNFORCED and SLACK_KICK_PASS/SLACK_HAND_PASS. The
  tags OVERCARRIED, STRIPPED, OPP_ERROR and FORCED go uncounted. The Match Summary counts OVERCARRIED and
  STRIPPED as "OC / Stripped" (`src/stats/reporting/teamStatsViews.ts:309–314`).
- **Evidence (real match).**
  - Galbally won 10 turnovers, but its how-won bars sum to 9 (4 + 2 + 0 + 3).
  - The missing turnover is Ballylanders' one OVERCARRIED loss, which the Match Summary shows as
    "OC / Stripped 1".
  - Lab match B has 9 OVERCARRIED tags.
- **Affected surfaces.**
  - Full Review: the Turnover Chain "How turnovers were won / gained" panel and the Turnover Analysis
    "How won" panel (same tag set).
  - Any insight built from these counts.
  - The categories silently fail to sum to the total won.
- **Historical data.** Stored events are correct; only the presentation omits them. Any historical match with
  Overcarried or Stripped losses shows under-counted "How won" bars. Correcting the counting fixes old
  reports when they are re-exported, with no data migration.
- **Severity.** Medium. The headline totals are right, but a category breakdown that doesn't add up
  undermines trust and hides a real cause of turnovers.
- **Proposed correction (Checkpoint 1+, separate reviewed commit).**
  - Add an "Opposition overcarried / stripped" category.
  - Map OPP_ERROR (see D2).
  - Show an "Other / untagged" remainder so the bars always sum to turnovers won.
  - Take the mapping from a single shared tag map rather than two inline lists.
- **Regression coverage.** A Guardian check that each team's how-won categories plus "Other / untagged"
  equal turnovers won. A unit test that OVERCARRIED and STRIPPED losses appear as the opponent's
  "overcarried / stripped" gains.

### PDF-D2 — "Unforced" is reported, but no current capture pathway records it

- **Root cause.**
  - UNFORCED is a legacy Match Stats tag. No current pathway produces it: Pro Tagger
    (`pro-tagger-review-edit.ts:36`: TACKLE, INTERCEPTION, HP ERROR, KP ERROR, OVERCARRIED), Match Stats
    (`StatsModeSurface.tsx`: TURNOVER_WON follow-ups TACKLE, INTERCEPT, OPP_ERROR) and Rapid Capture
    (`rapid-capture-events.ts`: OPP_ERROR "Opposition Error") all use other tags.
  - Match Stats shows legacy UNFORCED events as "HP Error" (`StatsModeSurface.tsx:451`). The legacy tag
    therefore already has two meanings across surfaces.
  - OPP_ERROR, which Match Stats and Rapid Capture capture today, is counted by **no** report row.
- **Can Unforced be populated from historical or current data?**
  - Historical matches captured with the legacy Match Stats tag do carry UNFORCED. The repository can't
    inspect stored user matches, and none of the six fixtures contains it.
  - The likely current source is OPP_ERROR ("Opposition Error"), which is semantically "opposition unforced
    error". Mapping OPP_ERROR → "Opposition unforced error" would populate the row for Match Stats and Rapid
    Capture matches.
  - Pro Tagger has no equivalent; its HP/KP ERROR already maps to "Slack pass".
- **Affected surfaces.**
  - Match Summary "Unforced" row: always 0 for current captures.
  - Turnover Analysis "Unforced error" and Turnover Chain "Opposition unforced error" rows: always 0.
  - OPP_ERROR turnovers vanish from every "How won" breakdown.
- **Historical data.** Legacy UNFORCED events are counted today. If the row is renamed or remapped, legacy
  matches must keep counting UNFORCED. Also decide whether legacy UNFORCED means "unforced error" (the report)
  or "HP Error" (Match Stats display).
- **Severity.** Medium. A permanently-zero row misinforms coaches, and real captured information (OPP_ERROR)
  is dropped.
- **Proposed correction (needs a product decision, not removal).** Count UNFORCED **and** OPP_ERROR as
  "Opposition unforced error". Remove the row only if the product owner decides the concept is not
  captured. Align the Match Stats legacy display label.
- **Regression coverage.** A fixture with OPP_ERROR events (Match Stats and Rapid Capture pathways) and one
  with legacy UNFORCED. Assert both reach the row and that the D1 sum check holds.

### PDF-D3 — A valid match clock of 0:00 is treated as missing in swing detection

- **Root cause.** `deriveMatchSwingColumns` uses `mc > 0` at four sites:
  - `reviewPdfExport.ts:5996` (resolveRawClock);
  - `:6062` (scoring runs);
  - `:6116` (kickout clusters);
  - `:6170` (turnover clusters).

  The chain engine treats `0` as a real clock (`chain-engine.ts:78`, `raw >= 0`).
- **Effect.** An event logged at exactly 0:00, such as the throw-in or the first kickout of a half, is moved
  to its segment midpoint (about 5:00). Its swing label is then shown as approximate. That can mis-order a
  swing item and mis-merge runs (the 300 s clustering window). The swing layer and the chain layer then
  disagree about the same event's time.
- **Affected surfaces.** Match Swing Timeline (today), the swing rows in the proposed Event Timeline, and any
  swing-derived insight. The chain pages are unaffected.
- **Historical data.** None of the six fixtures has a 0:00 event. Any stored match with a 0:00 event is
  affected on re-export. No data change is needed.
- **Severity.** Low (a rare edge case), but it is a correctness inconsistency between two engines.
- **Proposed correction.** Change the four checks to `>= 0` to match the chain engine.
- **Regression coverage.** A unit test with a 2H kickout at 0:00 followed by a score at 0:40: the swing
  clock must read 2H 0', not ~5', and the order must be correct. Plus a Guardian fixture event at 0:00.

---

## 6. Guardian maintenance plan (deliverable 7) — for Checkpoint 1, separate commits

Scope is limited to what was authorised. There will be no threshold, canonical-value or branch-protection
changes. Each item below is its own commit, reviewed before merge.

| # | Current Guardian dependency | Change | Assertion coverage before → after |
|---|---|---|---|
| G1 | `scripts/compare.mjs:463 playerPages()` reads Player Breakdown rows by position (`#n` at x≈278, cells at x>600) | New `playerCards()` reader: groups texts by card header (`#n`, hero px) and reads labelled values. The CP0 verifier already does this. | All 11 per-player checks ("Score\|Shots\|Wides\|TO W\|TO L\|Net\|KO W\|KO L\|Frees W\|Frees C\|Actions") are kept with identical expected values. The "unexpected player row with activity" check becomes "no-action panel player has activity". |
| G2 | `compare.mjs:466–551` Player Contributions: T/O W-L, KO W-L, score; NET BALL unverified; top-12 LIMITATION | Same checks read from the card (T/O won-lost, KO won-lost, score, Net ball). NET BALL stays *unverified*. The LIMITATION entry is retired because all players are shown, and the retirement is recorded in the review. | 3 checks + 1 unverified → 3 checks + 1 unverified |
| G3 | `compare.mjs:662–730` Intelligence Summary (15 checks) and Chain Intelligence (rule matches, runs) read by title | Point both readers at the merged "Chain Intelligence" title; the labels are unchanged. Discipline rows are read from the Match Summary. | 24 → 24 checks, same expected values |
| G4 | `browser/expected-pdf-pages.json` pins FullReview = 30 | Replace the fixed count with structure assertions (see note 1 below this table). | Page-count pin → stronger structure checks |
| G5 | `browser/known-findings.json` entries with `"page": "^Player Breakdown$"` (4) | Update the selector to `^Player Cards$`. The finding text and status are unchanged. | 4 → 4 |
| G6 | — (new) | Timeline readers: every valid event id exactly once, deterministic order, swing rows never counted. The CP0 verifier logic, using row metadata. | New |
| G7 | — (new) | Presentation checks: minimum text px (28 landscape), no narrowed text, no overlap > 25%, no clipping, no orphaned card. | New |

Notes:

1. **G4 structure assertions.** These replace the fixed page count and check that:
   - every expected title appears in the expected order;
   - each paginated section's page count matches its pagination rule (cards = ceil(players with actions /
     4) plus the panel; timeline rows ≤ rows per page);
   - no page is blank;
   - drawn pages equal PDF pages.

   HT 5 and FT 8 stay pinned.
2. **Coverage mapping.** Before this work, compare.mjs had 149 `check(surf…)` sites. After, every statistic
   on a retired page is re-pointed to its new location (G1–G3 and G5). None is deleted.
3. **Defect checks.** The D1, D2 and D3 regression checks are added only when each correction is approved.
   A failing check must never be accommodated.

---

## 7. Effort and risks (deliverable 8)

| Work item (landscape, Checkpoint 1+) | Effort |
|---|---|
| Player Cards (4-up plus panel, unique Contributions items) replacing Breakdown and Contributions | 2–3 days |
| Match Event Timeline replacing Swing Timeline | 1.5–2 days |
| Chain Intelligence merge, Match Markers fold, chapter-divider removal | 1.5 days |
| Visual Restart and Turnover Chain pages | 2 days |
| Score notation and terminology pass | 0.5 day |
| Guardian G1–G7 (separate commits) | 2–3 days |
| Defect fixes D1–D3 (each separately, after approval) | 1–1.5 days |
| **Total** | **≈ 11–14 days** |
| *A portrait edition in addition* | *+ 8–12 days, plus a doubled Guardian position layer* |

Risks:

1. **Page count rises from 31 to 38–42**, and grows with event count through the Timeline. Mitigation: a
   later option to move the Timeline to an appendix, or an "events only" density.
2. **Guardian reader migration** could silently drop a check. Mitigation: the coverage mapping is asserted
   by a script that counts check sites per statistic before and after.
3. **The 28 px minimum is accepted provisionally.** Real-device checks are still needed, especially low
   light and older Android at 360 CSS px (the smallest text would be 11.3 CSS px sideways).
4. **D1 and D2 change displayed numbers** once fixed. Coaches comparing old and new exports will see "How
   won" totals change. Release notes are needed.
5. **Scoring Momentum layer move** is a classification change. It needs product-owner confirmation.
6. **Pitch markers** use filled circles for wides in production (`renderEventMarkers`), not the canonical red
   X. This was reported, not changed, and is out of scope for this experiment.

---

## Files

- Prototype sources: `lab/pdf-readability/cp0/src/{proto,portrait,harness}.ts`. Tools:
  `lab/pdf-readability/cp0/tools/{run-cp0.mjs, verify-cp0.py, phone-frames.py, phone-compare.py}`.
- Evidence: `lab/pdf-readability/output/cp0b/`
  - `phone/` — four-screen comparisons;
  - `portrait/` — portrait pages for the real match;
  - `evidence/` — verifier and summary output for the three fixtures.

**Stopped for product-owner approval of (a) landscape as the primary format and (b) the consolidated
structure in §3. Checkpoint 1 has not started.**
