import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { HT_FIXTURE, savedMatch, secondHalfOf } from "../pro-tagger/dashboard/matchMapTestFixtures";
import { mapSourceFromSavedMatch } from "../pro-tagger/dashboard/matchMapPerspective";
import { buildHtFtDashboardView } from "../pro-tagger/dashboard/htFtDashboardView";
import {
  OUTCOME_GRAPHIC_IDS,
  buildOutcomeGraphicView,
  outcomeFamilyCounts,
  outcomeFilename,
  outcomeGraphicLabel,
  possessionStartsLine,
  type OutcomeGraphicView,
  type OutcomePanel,
} from "./outcomeInsightsModel";
import { fillWidth } from "./outcomeInsightsRenderer";

const events = JSON.parse(readFileSync(fileURLToPath(new URL("./fixtures/events-only-fulltime.json", import.meta.url)), "utf8"));
const SPORTS = ["gaelic", "ladies_football", "hurling", "camogie"] as const;

function source(sport: (typeof SPORTS)[number], full = true) {
  const evs = full ? events.events : HT_FIXTURE.events;
  const rc = { matchState: full ? "FULL_TIME" : "HALF_TIME", currentHalf: full ? 2 : 1, matchTimeSeconds: full ? 3600 : 1800, firstHalfAttackingDirection: HT_FIXTURE.firstHalfAttackingDirection };
  return mapSourceFromSavedMatch(savedMatch({ events: evs, sport, restoreContext: rc as never }));
}
const allText = (v: OutcomeGraphicView): string[] => {
  const out: string[] = [v.pageName, v.empty ?? ""];
  for (const p of v.panels) {
    if (p.kind === "stat") out.push(p.title, p.home.detail, p.away.detail);
    else if (p.kind === "rows") p.rows.forEach((r) => out.push(r.label, r.homeDetail ?? "", r.awayDetail ?? ""));
    else if (p.kind === "placed") out.push(p.title, p.note);
    else p.rows.forEach((r) => out.push(p.title, p.note, r.label, r.homeNote ?? "", r.awayNote ?? ""));
  }
  return out;
};
const outcomes = (v: OutcomeGraphicView): Extract<OutcomePanel, { kind: "outcomes" }> | undefined =>
  v.panels.find((p): p is Extract<OutcomePanel, { kind: "outcomes" }> => p.kind === "outcomes");

describe("Outcomes model: reconciliation", () => {
  it("Source of Scores: the sources add up exactly to the scoreboard, per team, HT and FT", () => {
    for (const period of ["HT", "FT"] as const) {
      const s = source("gaelic");
      const dash = buildHtFtDashboardView(s, period);
      const v = buildOutcomeGraphicView(s, "scores", period);
      const stat = v.panels.filter((p): p is Extract<OutcomePanel, { kind: "stat" }> => p.kind === "stat");
      const [board, ...sources] = stat;
      expect(board.home.value).toBe(dash.home.totalText.replace(/\D/g, ""));
      expect(board.away.value).toBe(dash.away.totalText.replace(/\D/g, ""));
      const sum = (side: "home" | "away") => sources.reduce((a, p) => a + Number(p[side].value), 0);
      expect(sum("home")).toBe(Number(board.home.value));
      expect(sum("away")).toBe(Number(board.away.value));
    }
  });

  it("every recorded origin lands in exactly one outcome category", () => {
    const counts = outcomeFamilyCounts(source("gaelic"), "FT");
    for (const f of ["kickouts", "turnovers", "frees"] as const) expect(counts[f].sum).toBe(counts[f].origins);
  });

  it("possession-starts line uses the engine's recorded origins and carries the limitation wording", () => {
    const s = source("gaelic");
    const c = outcomeFamilyCounts(s, "FT");
    const line = possessionStartsLine(s, "FT");
    expect(line).toContain(`${c.kickouts.origins} kickouts`);
    expect(line).toContain(`${c.turnovers.origins} turnovers`);
    expect(line).toContain(`${c.frees.origins} possession frees`);
    expect(line).toContain("Based on recorded events, not all match possessions.");
    expect(line).not.toMatch(/restart/i);
  });

  it("hurling and camogie say Puckouts, never Kickouts or two-pointer", () => {
    for (const sport of ["hurling", "camogie"] as const) {
      const s = source(sport);
      expect(outcomeGraphicLabel("kickouts", sport)).toBe("Puckouts");
      expect(possessionStartsLine(s, "FT")).toContain("puckouts");
      for (const g of OUTCOME_GRAPHIC_IDS) {
        const text = allText(buildOutcomeGraphicView(s, g, "FT")).join(" | ");
        expect(text).not.toMatch(/kickout/i);
        expect(text).not.toMatch(/two[- ]?point/i);
      }
    }
  });

  it("gaelic and ladies football say Kickouts", () => {
    for (const sport of ["gaelic", "ladies_football"] as const) expect(outcomeGraphicLabel("kickouts", sport)).toBe("Kickouts");
  });
});

describe("Outcomes model: wording and honesty", () => {
  it("no net figures, verdicts or 'Restarts' wording; the window and limitation are stated", () => {
    for (const sport of SPORTS) for (const g of OUTCOME_GRAPHIC_IDS) {
      const v = buildOutcomeGraphicView(source(sport), g, "FT");
      const text = allText(v).join(" | ");
      expect(text).not.toMatch(/\bnet\b|verdict|dominat|advantage|clinical/i);
      expect(text).not.toMatch(/restart/i);
      const o = outcomes(v);
      if (o) {
        expect(o.note).toMatch(/within (90|60|45) seconds/);
        expect(o.note).toContain("Based on recorded events, not full possession chains.");
      }
    }
  });

  it("each window matches the engine: kickouts 90s, turnovers 60s, frees 45s", () => {
    const s = source("gaelic");
    expect(outcomes(buildOutcomeGraphicView(s, "kickouts", "FT"))!.note).toContain("90 seconds");
    expect(outcomes(buildOutcomeGraphicView(s, "turnovers", "FT"))!.note).toContain("60 seconds");
    expect(outcomes(buildOutcomeGraphicView(s, "frees", "FT"))!.note).toContain("45 seconds");
  });

  it("only 'Scored' is emphasised; categories that are zero for both teams are hidden", () => {
    const o = outcomes(buildOutcomeGraphicView(source("gaelic"), "turnovers", "FT"))!;
    expect(o.rows.filter((r) => r.strong).map((r) => r.label)).toEqual(["Scored"]);
    for (const r of o.rows) expect((r.home ?? 0) + (r.away ?? 0)).toBeGreaterThan(0);
  });

  it("empty families say so instead of showing zero charts", () => {
    const empty = mapSourceFromSavedMatch(savedMatch({ events: [], restoreContext: { matchState: "HALF_TIME", currentHalf: 1, matchTimeSeconds: 1800, firstHalfAttackingDirection: HT_FIXTURE.firstHalfAttackingDirection } as never }));
    for (const g of ["kickouts", "turnovers", "frees"] as const) {
      const v = buildOutcomeGraphicView(empty, g, "HT");
      expect(v.panels).toHaveLength(0);
      expect(v.empty).toMatch(/^No .* recorded$/);
    }
  });

  it("filenames are stable, named and scoped", () => {
    const v = buildOutcomeGraphicView(source("gaelic"), "frees", "HT");
    expect(v.filename).toBe(outcomeFilename(v));
    expect(v.filename).toMatch(/-v-.*-ht-.*\.png$/);
  });

  it("the full-time view is unaffected by half-time scoping (HT <= FT origins)", () => {
    const s = mapSourceFromSavedMatch(savedMatch({ events: [...HT_FIXTURE.events, ...secondHalfOf(HT_FIXTURE.events)], restoreContext: { matchState: "FULL_TIME", currentHalf: 2, matchTimeSeconds: 3600, firstHalfAttackingDirection: HT_FIXTURE.firstHalfAttackingDirection } as never }));
    const ht = outcomeFamilyCounts(s, "HT");
    const ft = outcomeFamilyCounts(s, "FT");
    for (const f of ["kickouts", "turnovers", "frees"] as const) expect(ht[f].origins).toBeLessThanOrEqual(ft[f].origins);
  });
});

describe("Outcomes drawing helpers", () => {
  it("bar fill is exactly share x track width and is clamped", () => {
    expect(fillWidth(0.5, 172)).toBe(86);
    expect(fillWidth(0, 172)).toBe(0);
    expect(fillWidth(1, 172)).toBe(172);
    expect(fillWidth(2, 172)).toBe(172);
    expect(fillWidth(-1, 172)).toBe(0);
  });
});
