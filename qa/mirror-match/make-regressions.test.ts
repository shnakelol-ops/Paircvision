// Writes regressions/*.json. Runs only with MM_WRITE_REGRESSIONS=1.
import { it, vi } from "vitest";
import { writeFileSync } from "node:fs";
import { installCanvas } from "./canvas";
import { fixtureOf, type MatchCaseInput } from "./generator";
import { capture } from "./capture";
import { observe, type Scenario } from "./scenarios";
import { zeroDenominator } from "./fixed";

const a = (kind: string, extra: object = {}) => ({ kind, pick: 0, flag: true, x: 400, y: 500, gap: 10, restartMethod: "Clean", retain: true, restartTapped: true, player: 3, ...extra });
const match = (first: object[], extra: object = {}) => ({ attackDirection: "right", firstOwner: "FOR", secondOwner: "OPP", restartsRecorded: true, first, second: [], ...extra }) as unknown as MatchCaseInput;
// Home wins the kickout, loses the ball, away scores.
const lostAndPunished = match([a("turnover"), a("point")]);
// Eight kickouts, five won by home: 62.5% v 37.5%.
// A side retains its own kickout when the winner changes from the previous one.
const eight = match([true, false, false, false, false, true, false, false].map(retain => a("point", { retain })));

const zero = (name: string, title: string, surface: string, source: string, id: string, input: MatchCaseInput): [string, Scenario] =>
  [name, { title, classification: "confirmed defect (current)", representation: "current", surface, source, check: { id, scope: "FOR" }, input,
    note: "The denominator is zero, so no percentage exists." }];
const IS = "Full Review, Intelligence Summary: ", TI = "src/stats/reviewPdfExport.ts makeTacticalIntelligencePage";

const list: [string, Scenario][] = [
  zero("D3-kickout-origin-rate-no-restarts", "0% restart wins to score with no restarts won", IS + "Kickout wins → origin score", TI, "surface.current.zero.kickoutWins", zeroDenominator.scoresOnly),
  zero("D3-turnover-rate-no-turnovers", "0% turnover wins to score with no turnovers won", IS + "Turnover wins → origin score", TI, "surface.current.zero.turnoverWinsScore", zeroDenominator.scoresOnly),
  zero("D3-conversion-rate-no-turnovers", "0% turnover conversion rate with no turnovers", IS + "Team Comparison, Turnover conversion rate", TI, "surface.current.zero.conversionRateHome", zeroDenominator.cardOnly),
  zero("D3-target-shooting-efficiency-no-shots", "Match Target reports 0 shooting efficiency with no shots", "Match Targets: shooting efficiency", "src/stats/matchTargets.ts computeActuals",
    "surface.current.zero.targetsShootingEfficiency", zeroDenominator.turnoversOnly),
  ["N1-turnover-chain-omits-overcarried", { title: "An Overcarried turnover has no row on the Turnover Chain page", classification: "confirmed defect (current)", representation: "current",
    surface: "Full Review, Turnover Chain Analysis: How turnovers were won", source: "src/stats/reviewPdfExport.ts turnoverChainModel",
    check: { id: "surface.current.turnoverChain.methodsTotal", scope: "FOR" }, input: match([a("turnover"), a("turnover", { pick: 4 })]),
    note: "The home team wins one turnover (the opposition overcarried). The method rows add up to 0, not 1." }],
  ["D1-turnover-damage-older-match", { title: "Older match: turnover damage reads 0", classification: "confirmed defect (historical)", representation: "legacy-v2",
    surface: "Full Review, Turnover Analysis: Lost → Score against (origin)", source: "src/stats/reviewPdfExport.ts makeTurnoverVisualPage / turnoverChainModel",
    check: { id: "surface.legacy-v2.turnoverPage.damageScore", scope: "FOR" }, input: lostAndPunished, note: "Turnover stored TURNOVER_WON + OPP." }],
  ["D2-zone-opposition-gains-older-match", { title: "Older match: zone page loses opposition gains", classification: "confirmed defect (historical)", representation: "legacy-v2",
    surface: "Full Review, Zone Analysis: Opposition Gains", source: "src/stats/reviewPdfExport.ts makeZoneAnalysisPage",
    check: { id: "surface.legacy-v2.zone.oppositionGains", scope: "FOR" }, input: lostAndPunished, note: "Same match as D1." }],
  ["D3-restart-share-no-denominator", { title: "0% restart share with no restarts recorded", classification: "confirmed defect (current)", representation: "current",
    surface: "Share Card: Restart Share", source: "src/stats/reporting/teamStatsViews.ts buildShareCardBreakdown",
    check: { id: "surface.current.shareCard.restartShareLabel", scope: "BOTH" }, input: match([a("turnover"), a("point")], { restartsRecorded: false }), note: "No restart tapped." }],
  ["D4-away-restart-share-rounding", { title: "Away restart share differs by a point from the same figure elsewhere", classification: "confirmed defect (current, minor)", representation: "current",
    surface: "Full Review, Intelligence Summary: Restart Share (away)", source: "src/stats/reviewPdfExport.ts makeTacticalIntelligencePage",
    check: { id: "surface.current.intelligence.restartShare", scope: "BOTH" }, input: eight, note: "5 and 3 of 8: away is drawn as 100 − 63." }],
  ["S1-missing-turnover-coverage", { title: "Opposition turnovers not tracked read as 0", classification: "schema limitation", representation: "current",
    surface: "HT/FT dashboard: away turnovers won", source: "src/pro-tagger/dashboard/htFtDashboardView.ts",
    check: { id: "unknown.turnovers", scope: "FULL/OPP" }, input: lostAndPunished, note: "The away turnover is removed from the events; the app has no way to know it was not tracked." }],
  ["E1-may2026-turnovers-inverted", { title: "29–31 May 2026 rows read the opposite way round", classification: "historical ambiguity, founder decision", representation: "e1-may2026",
    surface: "Match Summary turnovers (home)", source: "src/stats/reporting/teamStatsViews.ts buildTeamSummaryBlock; capture: dfb70270 pro-tagger-adapter.ts",
    check: { id: "e1.summaryTurnovers", scope: "FOR" }, input: lostAndPunished, note: "TURNOVER_LOST + OPP meant the away team won the ball. Not known whether any real match holds these rows." }],
  ["E1-may2026-territory", { title: "29–31 May 2026 rows are missed by the territory page", classification: "historical ambiguity, founder decision", representation: "e1-may2026",
    surface: "HT/FT Snapshot, Turnover & Territory", source: "src/stats/reviewPdfExport.ts makeTurnoverTerritoryPage",
    check: { id: "e1.territory", scope: "FOR" }, input: lostAndPunished, note: "Territory is correct for the formats in use from 31 May 2026 (0 failures); it misses only this shape." }],
];

it.runIf(process.env.MM_WRITE_REGRESSIONS === "1")("writes the scenarios", async () => {
  installCanvas();
  for (const [name, s] of list) {
    const seen = await observe(s);
    writeFileSync(new URL(`./regressions/${name}.json`, import.meta.url), JSON.stringify({ ...s, ...seen, fixture: fixtureOf(s.input), events: capture(fixtureOf(s.input), s.representation),
      reproduce: `cd qa/mirror-match && npx vitest run regressions.test.ts -t ${name}` }, null, 2) + "\n");
    console.log(name, "expected", JSON.stringify(seen.expected), "actual", JSON.stringify(seen.actual));
  }
  vi.unstubAllGlobals();
});
