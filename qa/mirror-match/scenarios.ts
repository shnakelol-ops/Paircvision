// Reads one regression scenario against the current application.
import { fixtureOf, type MatchCaseInput } from "./generator";
import { capture, type Representation } from "./capture";
import { evaluate } from "./properties";
import { surfaceChecks, type Lane } from "./surfaces";
import { snapshot, page, nums } from "./drawn";
import { buildMatchReport } from "../../src/stats/reporting/matchReport";
import { buildTeamSummaryBlock } from "../../src/stats/reporting/teamStatsViews";
import { toEventStatsReportEvents } from "../../src/pro-tagger/pro-tagger-review-adapter";

export type Scenario = {
  title: string; classification: string; representation: Representation; surface: string; source: string;
  check: { id: string; scope: string }; input: MatchCaseInput; note: string;
  expected?: unknown; actual?: unknown; fixture?: unknown; events?: unknown; reproduce?: string;
};

export async function observe(s: Scenario): Promise<{ expected: unknown; actual: unknown }> {
  const f = fixtureOf(s.input);
  if (s.representation === "e1-may2026") {
    const events = capture(f, "e1-may2026");
    const report = buildMatchReport({ events: toEventStatsReportEvents(events), homeTeam: f.homeTeam, awayTeam: f.awayTeam });
    const home = buildTeamSummaryBlock(report, "FOR");
    const wanted = f.steps.filter(x => x.ev.family === "TURNOVER");
    const expected = [wanted.filter(x => x.ev.row === "FOR").length, wanted.filter(x => x.ev.row === "OPP").length];
    if (s.check.id === "e1.summaryTurnovers") return { expected, actual: [home.toWon, home.toLost] };
    const text = page(await snapshot(f, events), "Turnover & Territory – First Half");
    return { expected, actual: text.includes("No turnovers recorded") ? [0, 0] : nums(text, /^Won (\d+) · Lost (\d+) /) };
  }
  const checks = s.check.id.startsWith("surface.")
    ? (await surfaceChecks(f, s.representation as Lane, id => id === s.check.id)).checks
    : evaluate(s.input);
  const c = checks.find(x => x.id === s.check.id && x.scope === s.check.scope);
  if (!c) throw Error(`Check not produced: ${s.check.id} ${s.check.scope}`);
  return { expected: c.expected, actual: c.actual };
}
