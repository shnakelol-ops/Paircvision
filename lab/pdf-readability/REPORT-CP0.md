# Full Review PDF: Final Visual Presentation and Readability, Checkpoint 0

Status: **audit and prototypes only, awaiting product-owner approval.**

- Branch: `claude/pdf-visual-readability-experiment-kbo6qv`.
- Production code is unchanged in this checkpoint. Everything new is under `lab/pdf-readability/cp0/` (harness, prototypes, tools) and `lab/pdf-readability/output/cp0/` (renders, PDFs, verification).
- Nothing has been merged, and nothing is deployed.

Matches used:
- **Ballylanders v Galbally** (the real event log; player names are anonymised in the fixture).
- Two lab matches with full player names: Ardcarrig Gaels v Knockmeal Harps (football, 42 players) and Gleann an Óir v Carraig na Siúire (hurling, 42 players).

---

## 1. Page and metric inventory (current light report, real match, 31 pages)

Text sizes are canvas px on the 1920 × 1358 page. The "under 20 px" column counts drawn strings below the kit minimum.

| # | Page | Smallest | Under 20 px | Main content |
|---|---|---|---|---|
| 1 | Match Summary | 21 | 0 | Scoreboard banner, headline totals |
| 2 | Understanding PáircVision | 21 | 0 | Definitions |
| 3, 17, 22 | Chapter pages | 26 | 0 | Part 1 / 2 / 3 introductions |
| 4 | Scoring Breakdown | 20 | 0 | Score sources per team |
| 5 | Match Swing Timeline | 20 | 0 | Up to 13 swing items per half: scoring runs, kickout and turnover clusters, lead changes, equalisers |
| 6 | Game Segments | 13 | 24 | Six 10-minute segments |
| 7–8 | Player Contributions Dashboard | 20 | 0 | Per-player bar charts |
| 9–10 | Player Breakdown (table) | 20 | 0 | 11 values per player |
| 11 | Player Contributions | 12 | 241 of 243 | Per-player action matrix |
| 12 | Shot Pitch Maps | 13 | 12 | Four pitches |
| 13 | Shot & Scoring Efficiency | 13 | 21 | Conversion tables |
| 14 | Zone Analysis | 12 | 43 | Zone grid and table |
| 15–16 | 1H / 2H overviews | 13 | 12 each | Half pitches |
| 18 | Opposition Facts | 20 | 0 | Redesigned in the light phase |
| 19 | Restart Analysis | 13 | 59 | Kickout types, pitch |
| 20 | Turnover Analysis | 13 | 52 | Turnover types, pitch |
| 21 | Free Kick Analysis | 13 | 50 | Placed balls |
| 23 | Scoring Possession Origins | 13 | 4 | Origin of each score |
| 24 | Player Chain Involvement | 13 | 145 | Player × chain matrix |
| 25 | Opposition Origin & Chain | 12 | 43 | Opposition score origins |
| 26 | Intelligence Summary | 13 | 18 | 4 KPIs, sentences, comparison |
| 27 | Match Markers | 13 | 10 | Review guide |
| 28 | Chain Intelligence | 13 | 15 | Chain summary |
| 29 | Restart Chain Analysis | 13 | 10 | Kickout → score chains |
| 30 | Turnover Chain Analysis | 13 | 37 | Turnover → outcome chains |
| 31 | Scoring Momentum | 13 | 4 | Scoring runs |

The per-page text dumps used for this table are produced by `tools/export-trial.mjs` (ledger) and kept with the Phase 4 evidence.

## 2. Font sizes at phone width: the key constraint

The PDF is A4 landscape. It is drawn at 1920 px and placed 1:1. Fonts are Inter, embedded through the canvas. Nothing is stretched. The size a coach sees depends only on how the phone fits the page:

| How the coach holds the phone | Page fitted to | Scale | 20 px (today's minimum) | 13 px (most legacy pages) | 28 px (proposed minimum) |
|---|---|---|---|---|---|
| Upright (portrait) | 390 CSS px | 0.203 | 4.1 CSS px | 2.6 CSS px | 5.7 CSS px |
| Sideways (landscape) | 844–915 CSS px | 0.44–0.48 | 8.8 CSS px | 5.7 CSS px | **12.3 CSS px** |

- Upright, no landscape A4 page is readable without zooming, whatever the font size. The renders in `output/cp0/phone/phone-portrait-*.jpg` show this.
- Sideways, 28 px becomes about 12 CSS px, which is comfortable phone body text.
- **Proposal: design every page for a sideways phone with a 28 px minimum.** A portrait A4 variant was prototyped for the timeline (scale 0.287, so 28 px becomes 8 CSS px). It is still small, and it needs about 60% more pages. It is offered as a decision, not a recommendation.

### Typography hierarchy (canvas px; CSS px when sideways in brackets)

| Role | Size | Weight |
|---|---|---|
| Page title | 56 (25) | 700 |
| Subtitle (teams) | 30 (13) | 400 |
| Section heading | 34 (15) | 700 |
| Headline figure | 96–120 (42–53) | 700 |
| Headline label | 28 (12) | 600 caps |
| Label / row text | 30 (13) | 400 |
| Value in a row | 32–42 (14–18) | 700 |
| Chart annotation | 28 (12) | 400 |
| Legend | 28 (12) | 400 |
| Note / footer | 28 (12) | 400 |
| **Minimum anywhere** | **28 (12.3)** | |

Prototype result: every prototype page on all three matches has a smallest text of **28 px**. Texts narrowed by `maxWidth`: **0**. Overlaps: **0**. Clipping: **0** (`verify.json`).

## 3. Reusable components

Already in production and used unchanged by the prototypes:
- `A4Page` kit (`src/stats/pdf-a4/kit.ts`): text, para, measure, card, bar, foot.
- The palette (`palette.ts`) and fonts (`fonts.ts`, `ensurePdfFonts`).
- `values()`, the Player Breakdown value strings. They are copied verbatim into the prototype, and production would export them instead.
- `collectPlayerStats`, `deriveMatchSwingColumns`, `buildMatchReport`, `normalizeEventsForReporting`, `formatMatchClock` and `resolvePlayerDisplayName`.
- The `buildOppositionFactsContent` pattern: pure content builders with page drawing kept separate.

New components proposed for Checkpoint 1, all presentation-only:

| Component | Use |
|---|---|
| `heroFigure` | Big value plus caps label (baseline-safe for Guardian's overlap reader) |
| `outcomeBar` (stacked) | "What happened next" with "n of N · p%" rows. The percentages are production strings. |
| `compareBar` | Home v away share with production captions |
| `hbar` | Category bars ("How possession was won") |
| `sectionCards` | Production label–value groups as balanced cards. Labels wrap and never shrink; long values get their own line. |
| `playerCard` (4-up and 6-up) and `noActionPanel` | Player Breakdown replacement |
| `timelineRow` and `swingRow` | Match Event Timeline |
| `wrapLines` | Shared wrapping. It replaces every `maxWidth` narrowing on redesigned pages. |

For Checkpoint 1, each chain page's inline string building is moved, unchanged, into a `buildXContent(report)` function, as was done for Opposition Facts. The page then draws only what the builder returns. No calculation moves into the page.

## 4. Prototypes (actual data)

All prototypes are in `output/cp0/real-ballylanders-galbally/` (PDF and page images), with phone views in `output/cp0/phone/`.

| Prototype | Real match | Football (42 players) | Hurling (42 players) | Replaces (pages today) |
|---|---|---|---|---|
| Player cards, 4 per page (no-action players in a compact panel) | 7 | 7 | 8 | Player Breakdown (2) |
| Player cards, 4 per page, every player a card | 7 | 10 | 10 | — |
| Player cards, 6 per page | 5 | 5 | 6 | Player Breakdown (2) |
| Match Event Timeline, landscape | 5 | 7 | 8 | Match Swing Timeline (1) |
| Match Event Timeline, portrait | 8 | 10 | 12 | — |
| Turnover Chain Analysis | 3 | 3 | 3 | 1 |
| Kickout / Puckout Chain Analysis | 2 | 2 | 2 | 1 |
| Intelligence Summary | 2 | 2 | 2 | 1 |

Build time per prototype is 13–127 ms in the browser.

### Where the figures come from (no new calculation)

- **Cards:** `collectPlayerStats` and the production `values()` strings.
- **Timeline:**
  - Events come from the normalised event list. The order follows the chain engine (`resolveEventClock`): period offset + `matchClockSeconds`, with a stable sort.
  - Swing rows come from `deriveMatchSwingColumns`.
- **Chain and intelligence pages:** every figure is the label–value pair the production page drew, read from that page's export ledger. Percentages are production strings, and bars only draw lengths from them.

### Verification (`tools/verify-cp0.py`, results in each `verify.json`)

| Check | Real | Football | Hurling |
|---|---|---|---|
| Card values = Player Breakdown values, per player (4-up / 6-up / full) | 28/28 players, 0 mismatches | 25 cards + 15 in panel, 0 mismatches | 27 cards + 13 in panel, 0 mismatches |
| No-action players: production row is all "—", and the player is in the panel (or the card says "No recorded actions") | n/a (none) | 15/15 | 13/13 |
| Timeline: each valid event exactly once | 100/100 | 134/134 | 175/175 |
| Timeline: halves in order, clock non-decreasing in each half | ✓ | ✓ | ✓ |
| Timeline: every swing item present once | 21/21 | ✓ | ✓ |
| Chain / intelligence: every number the production page drew is present | ✓ (3 pages) | ✓ | ✓ |
| Smallest text / narrowed / overlaps / clipped | 28 / 0 / 0 / 0 | 28 / 0 / 0 / 0 | 28 / 0 / 0 / 0 |

### Player cards: design notes

**4-up layout:**
- Row 1: Score (hero) | Shooting (Shots, Wides) | Recorded Actions.
- Row 2: Turnovers (Won, Lost, Net) | Kickouts (Won, Lost) | Frees (Won, Conceded).
- All 11 fields of the table are kept.

**How zero, no actions and missing information stay distinct:**
- A **zero** is printed "0".
- A **player with no recorded actions** is listed in a "No recorded actions" panel that says this does not mean the player was not involved. Production's table prints "—" in every cell for these players, and the panel explains that. In the every-player-a-card variant, the card itself says it.
- A **missing name** is shown in italics as "Name not recorded", with the number kept.
- An **attribution note** appears in the footer when some events had no player selected.

Teams keep separate sections, and the order is unchanged. Cards are never split, and the panel never truncates: it moves to its own page when the players don't fit.

**The score figure:** "0-02 (2)" is drawn as "0-02" in the hero size plus "(2)" smaller, so it is never squeezed. In the 4-up layout it reads "(2) total". That word is new wording and needs your approval.

**6-up is tight:** the value and label lines touch in the small tiles (`output/cp0/real-…/cards-6-p01.jpg`). **Recommendation: 4-up.**

### Match Event Timeline: design notes

- Each row shows mm:ss (match clock within the half), the event type in its canonical family colour (with a text label, so colour is a secondary cue), tags (e.g. Tackle, Clean, Hit the post), the team in team colour, and the player number and name ("No player recorded" when none).
- Kickout rows also say whose kickout it was.
- Rows are grouped under FIRST HALF / SECOND HALF headers, which repeat as "(continued)" on new columns and pages.
- A missing clock shows "--:--" and "time not recorded". The row is placed at the chain engine's segment midpoint and no seconds are invented. None of the three fixtures has a missing clock, so this path is covered only by code review until the test fixture in §8 exists.
- **Swing information is preserved:** each Match Swing item (scoring runs, kickout and turnover clusters, **lead changes**, **equalisers**) appears as a highlighted amber row at its clock. Lead changes and equalisers exist only on the swing page today, so they now live in the timeline. Scoring runs are also on Scoring Momentum.
- Virtual "-instant-score-" events are excluded, as the chain engine does.

### Turnover Chain: notes

Page 1 follows your reference design:
- Hero figures: 10 won · 30% led to a score · 60% no shot.
- The "What happened next" outcome bar: 3 / 1 / 6 of 10.
- "Attack immediately lost" is kept separate and labelled as overlapping "No shot generated" (not stacked, because the categories are not exclusive).
- "How possession was won" bars and the half split.
- A bottom key fact naming both teams: "Ballylanders won 10 turnovers; 6 did not lead to a shot. Galbally won 10; 5 did not lead to a shot."

Pages 2–3 carry every remaining production figure in grouped cards, plus the production insight sentences.

## 5. Duplication and unique information (nothing removed)

| Overlap | Classification | Note |
|---|---|---|
| Dashboard vs Player cards vs Player Contributions | Repeated, justified: dashboard = ranking view, cards = per-player record | Player Contributions (page 11, 241 strings under 20 px) shows the same per-player counts as a matrix. It is a **candidate for removal or a redesign as a heat strip**, but only with your approval. |
| Shot Pitch Maps vs 1H/2H overviews | Repeated, justified | The half split is unique |
| Restart Analysis vs Restart Chain | Distinct: possession facts vs game origin | Keep the separation |
| Turnover Analysis vs Turnover Chain | Distinct, as above | "Turnovers won" appears on both, by design |
| Intelligence Summary / Match Markers / Chain Intelligence | Partly genuine duplication | The kickout and turnover → score rule matches appear on all three. Proposal: Intelligence keeps the KPIs, Markers keeps the review guide, and Chain Intelligence keeps the chain table. **Decision needed.** |
| Swing Timeline vs Scoring Momentum | Scoring runs repeated | Lead changes and equalisers are unique to Swing and move into the timeline |

## 6. Estimated page counts

These figures assume the A-list redesigns in the brief, with the prototyped pages as measured above and the other A-list pages at about +1 page each:

| Match | Today | 4-up cards + landscape timeline | 6-up cards |
|---|---|---|---|
| Real (28 players, 100 events) | 31 | ~50 | ~48 |
| Football lab (42 players, 134 events) | 31 | ~52 | ~50 |
| Hurling lab (42 players, 175 events) | 31 | ~54 | ~52 |

The timeline grows by about 1 landscape page per 25 rows (events plus swing rows). A 300-event match would need about 12 pages.

## 7. Risks

1. **Guardian browser lab pins 30 pages and reads Player Breakdown by geometry** (`#n` at x = 278, values right of x = 600). Replacing the table breaks that reader. The new card reader and the page count need **owner maintenance of the Guardian lab**; I will not edit the Guardian or its thresholds.
2. **Title position:** Guardian finds page titles at y ≈ 38. The prototype header puts the 56 px title at y = 52. Checkpoint 1 will keep y = 38, or this needs an agreed lab update.
3. **Page count rises by about 60%.** The brief accepts this; it means more scrolling in WhatsApp.
4. **Portrait readers:** no landscape layout is readable upright. If coaches will not turn the phone, a portrait edition is a separate decision.
5. **Swing cap:** `deriveMatchSwingColumns` keeps at most 13 items per half by priority. The timeline shows exactly what the swing page shows, so it carries the same cap.
6. **Clock 0:** the swing page treats `matchClockSeconds = 0` as missing; the chain engine treats it as a real 00:00. The timeline follows the engine. This is reported, not changed.
7. **Export time:** the prototype pages take about 0.2 s in total to draw per match. JPEG encoding and embedding of the ~20 extra pages comes on top and will be measured at Checkpoint 1.

### Suspected definition gaps (reported separately; not fixed)

- **Turnover Chain, "How turnovers were won":** the `OVERCARRIED` tag is not counted in any category, so Galbally's rows sum to 9 of 10.
- **"Opposition unforced error"** counts an `UNFORCED` tag that Pro Tagger never produces. Capture offers TACKLE, INTERCEPTION, HP ERROR, KP ERROR and OVERCARRIED.
- **Galbally's turnovers won** are derived from Ballylanders' TURNOVER_LOST events, because the real log has no opposition TURNOVER_WON events. This is consistent, but worth knowing.
- **The swing page's "1H 0'" kickout cluster** is placed before the scores it describes, because of the cluster clock. It is preserved as is.

## 8. How Guardian and export checks are kept and extended

- No Guardian file, manifest, threshold or test is changed in any checkpoint without your approval. Existing regression coverage stays.
- **New checks (Checkpoint 1):**
  - unit tests for each `buildXContent()`: same strings as today's page for the fixtures;
  - card values = `values()` per player;
  - timeline exactly-once and ordering (the logic in `verify-cp0.py`, moved into vitest);
  - a missing-clock fixture;
  - an identical-timestamp tie order fixture;
  - a no-action / unnamed / unnumbered player fixture;
  - a long-name fixture.
- **Export audit:** add selectors for the new page titles, keeping the old ones until the owner retires them.
- **Guardian lab (owner maintenance):** a card reader replacing the table reader, a timeline reader, and the new page count.
- **Test matrix to run at Checkpoint 2:** football, hurling, sparse, high-event, large panels with subs, unnamed and unattributed events, no-action players, long names, missing or identical timestamps, historical saved formats, and empty categories.

## 9. Decisions requested

1. Player cards **4-up** (recommended) or 6-up.
2. No-action players in a **compact panel** (recommended) or a card each.
3. Design for a **sideways phone at a 28 px minimum** (recommended), or also produce a portrait edition.
4. Timeline wording: event labels as on the Review screen ("Kickout Won", "Turnover Lost", "Placed Scored"), and tag names such as "Hand-pass error".
5. "(2) total" under the score on cards.
6. Player Breakdown uses "Frees Won" while CLAUDE.md says "Possession frees". Which one should the cards use?
7. Whether to remove or redesign Player Contributions (page 11), and the Intelligence / Markers / Chain Intelligence split (§5).
8. The Guardian lab maintenance window (page count, card and timeline readers, title position).
