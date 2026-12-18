// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MatchAnalysisPreview, analysisPageJob, type MatchAnalysisRenderers } from "../pro-tagger/dashboard/MatchAnalysisPreview";
import { kickoutFilename, mapFilename } from "../pro-tagger/dashboard/matchMapRenderer";
import { mapSourceFromSavedMatch } from "../pro-tagger/dashboard/matchMapPerspective";
import { ftFixtureMatch, htFixtureMatch, savedMatch } from "../pro-tagger/dashboard/matchMapTestFixtures";
import type { OutcomeGraphicView } from "./outcomeInsightsModel";

const png = (name: string) => new File([new Uint8Array([137, 80, 78, 71])], name, { type: "image/png" });
function renderers() {
  return {
    dashboard: vi.fn(async (v: { period: string }) => png(`dash-${v.period}.png`)),
    scoring: vi.fn(async (v: never) => png(mapFilename(v, "scoring"))),
    turnovers: vi.fn(async (v: never) => png(mapFilename(v, "turnovers"))),
    kickouts: vi.fn(async (v: never) => png(kickoutFilename(v))),
    outcomes: vi.fn(async (v: OutcomeGraphicView) => png(v.filename)),
  };
}
const asR = (r: ReturnType<typeof renderers>) => r as unknown as Partial<MatchAnalysisRenderers>;
const click = async (el: HTMLElement) => { await act(async () => { fireEvent.click(el); }); };
const tab = (name: string) => screen.getByRole("tab", { name });
const inGroup = (g: string, name: string) => within(screen.getByRole("group", { name: g })).getByRole("button", { name }) as HTMLButtonElement;

beforeEach(() => {
  let n = 0;
  URL.createObjectURL = vi.fn(() => `blob:${++n}`) as typeof URL.createObjectURL;
  URL.revokeObjectURL = vi.fn() as typeof URL.revokeObjectURL;
});
afterEach(() => cleanup());

describe("Outcomes tab", () => {
  it("adds a fifth tab and leaves the first four in their original order", async () => {
    render(<MatchAnalysisPreview source={mapSourceFromSavedMatch(ftFixtureMatch())} onClose={() => {}} renderers={asR(renderers())} />);
    // Player Analysis later added a sixth tab AFTER these five; the five and their order are unchanged.
    expect(screen.getAllByRole("tab").map((t) => t.textContent).slice(0, 5)).toEqual(["Dashboard", "Scoring", "Turnovers", "Kickouts", "Outcomes"]);
  });

  it("Puckouts replaces Kickouts for hurling", async () => {
    const m = savedMatch({ events: ftFixtureMatch().events, sport: "hurling", restoreContext: ftFixtureMatch().restoreContext });
    render(<MatchAnalysisPreview source={mapSourceFromSavedMatch(m)} onClose={() => {}} renderers={asR(renderers())} />);
    await click(tab("Outcomes"));
    expect(inGroup("Outcome graphic", "Puckouts")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Kickouts" })).toBeNull();
  });

  it("selects the four graphics, shares the HT/FT toggle, hides the team selector and caches renders", async () => {
    const r = renderers();
    render(<MatchAnalysisPreview source={mapSourceFromSavedMatch(ftFixtureMatch())} onClose={() => {}} renderers={asR(r)} />);
    await click(tab("Outcomes"));
    await screen.findByAltText(/Outcomes · Scores/);
    expect(screen.queryByRole("group", { name: "Team" })).toBeNull();
    expect(r.outcomes).toHaveBeenCalledTimes(1);
    expect(r.outcomes.mock.calls[0][0].graphic).toBe("scores");
    expect(r.outcomes.mock.calls[0][0].period).toBe("FT");

    await click(inGroup("Outcome graphic", "Turnovers"));
    await screen.findByAltText(/Outcomes · Turnovers/);
    expect(r.outcomes).toHaveBeenCalledTimes(2);

    await click(inGroup("Outcome graphic", "Scores"));
    await screen.findByAltText(/Outcomes · Scores/);
    expect(r.outcomes).toHaveBeenCalledTimes(2); // cached

    await click(inGroup("Half", "HT"));
    await screen.findByAltText(/Half-Time · Outcomes · Scores/);
    expect(r.outcomes).toHaveBeenCalledTimes(3);
    await click(tab("Scoring"));
    await click(tab("Outcomes"));
    expect(inGroup("Half", "HT").getAttribute("aria-pressed")).toBe("true");
  });

  it("shows the possession-starts line outside the image, only on Outcomes", async () => {
    render(<MatchAnalysisPreview source={mapSourceFromSavedMatch(ftFixtureMatch())} onClose={() => {}} renderers={asR(renderers())} />);
    expect(screen.queryByText(/Tracked possession starts/)).toBeNull();
    await click(tab("Outcomes"));
    const line = await screen.findByText(/Tracked possession starts/);
    expect(line.textContent).toContain("Based on recorded events, not all match possessions.");
  });

  it("existing pages keep their original job keys, filenames and share behaviour", () => {
    const s = mapSourceFromSavedMatch(ftFixtureMatch());
    const r = renderers() as unknown as MatchAnalysisRenderers;
    expect(analysisPageJob(s, "dashboard", "FT", "FOR", r).key).toBe("dashboard:FT:" + analysisPageJob(s, "dashboard", "FT", "FOR", r).key.split(":").slice(2).join(":"));
    expect(analysisPageJob(s, "scoring", "FT", "OPP", r).key.startsWith("scoring:FT:OPP:")).toBe(true);
    expect(analysisPageJob(s, "outcomes", "FT", "FOR", r, undefined, "1H", "kickouts").key.startsWith("outcomes:kickouts:FT:")).toBe(true);
  });

  it("initialScope opens at the requested scope; default behaviour is unchanged", async () => {
    const ft = mapSourceFromSavedMatch(ftFixtureMatch());
    render(<MatchAnalysisPreview source={ft} initialScope="HT" onClose={() => {}} renderers={asR(renderers())} />);
    expect(inGroup("Half", "HT").getAttribute("aria-pressed")).toBe("true");
    cleanup();
    render(<MatchAnalysisPreview source={ft} onClose={() => {}} renderers={asR(renderers())} />);
    expect(inGroup("Half", "FT").getAttribute("aria-pressed")).toBe("true");
    cleanup();
    // FT requested but the match is only at half-time: falls back to HT.
    render(<MatchAnalysisPreview source={mapSourceFromSavedMatch(htFixtureMatch())} initialScope="FT" onClose={() => {}} renderers={asR(renderers())} />);
    expect(inGroup("Half", "HT").getAttribute("aria-pressed")).toBe("true");
  });
});
