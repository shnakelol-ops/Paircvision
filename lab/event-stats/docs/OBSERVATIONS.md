# Observations outside the approved repairs

Things noticed while repairing the registered findings. None is repaired, and none is in a
register: each needs an owner decision first. None affects the Golden Match expectations.

| Id | Sport(s) | Observation | Where | Status |
|---|---|---|---|---|
| OBS-1 | Hurling | Hurling Goal, Point and Wide offer a **Mark** scoring source. The camogie Mark option was removed in C1 (XS-1); hurling's was left unchanged, as instructed ("Hurling must remain unaffected"). Whether hurling's rules provide a mark scoring source needs a rules decision. | `src/pro-tagger/pro-tagger-families.ts` (Mark tile, `hideForSports: ["camogie"]`) | Not repaired — owner decision |
| OBS-2 | All | The Review screen labels the end-line-free award **"45/65 WON" / "45/65 LOST"** for every sport, instead of the sport's own term ("45" for football and camogie, "65" for hurling). Shared label; not sport-specific wording. | `src/pro-tagger/ProTaggerReviewScreen.tsx` (kind labels), `src/pro-tagger/pro-tagger-review-edit.ts` (`KIND_NAME`) | Not repaired — owner decision |
| OBS-3 | Gaelic Football (men's) | The sin-bin **half-time timing** defect found for Ladies Football (LF-2T: a sin bin given late in the first half stays active for the whole second half) is in the shared `buildDisciplineStatusMap`, so men's football has it too. C3 repairs Ladies Football only; men's football discipline is not changed in that PR. | `src/pro-tagger/pro-tagger-discipline.ts` | Documented separately — not repaired |
| OBS-4 | Camogie | Rapid Capture Lite (a separate capture feature, not Event Stats) labels the end-line-free source **"65"** for puck-out sports, camogie included. CF-1 changed Event Stats only. | `src/rapid-capture/RapidCaptureLitePage.tsx` | Not repaired — outside Event Stats |
| OBS-5 | Camogie | The Event Stats **Scoring Map** (approved marker design, CLAUDE.md) shows a "Two-point scores" legend row for camogie only when a sideline two-pointer was scored; football shows the row at zero too. C2 kept the map's existing rule (`twoPointApplicable` stays football-only) because the map design is locked and the approved CF-2 report design does not cover it. A sideline two-pointer is drawn with the approved Two Pointer marker. | `src/pro-tagger/dashboard/scoringMapView.ts` | Design question — owner decision |
