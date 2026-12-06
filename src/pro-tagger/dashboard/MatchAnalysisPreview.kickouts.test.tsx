// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { HtFtDashboardView } from "./htFtDashboardView";
import type { KickoutMapView } from "./kickoutMapView";
import { kickoutFilename, mapFilename } from "./matchMapRenderer";
import { mapSourceFromSavedMatch } from "./matchMapPerspective";
import { MatchAnalysisPreview, analysisPageJob, type MatchAnalysisRenderers } from "./MatchAnalysisPreview";
import { ftFixtureMatch, htFixtureMatch } from "./matchMapTestFixtures";
import type { ScoringMapView } from "./scoringMapView";
import type { TurnoverMapView } from "./turnoverMapView";

const png = (name: string) => new File([new Uint8Array([137, 80, 78, 71])], name, { type: "image/png" });
function fakeRenderers() {
  return {
    dashboard: vi.fn(async (v: HtFtDashboardView) => png(`dash-${v.period}.png`)),
    scoring: vi.fn(async (v: ScoringMapView) => png(mapFilename(v, "scoring"))),
    turnovers: vi.fn(async (v: TurnoverMapView) => png(mapFilename(v, "turnovers"))),
    kickouts: vi.fn(async (v: KickoutMapView) => png(kickoutFilename(v))),
  } satisfies MatchAnalysisRenderers;
}
const tab = (name: string) => screen.getByRole("tab", { name });
const inGroup = (group: string, name: string) => within(screen.getByRole("group", { name: group })).getByRole("button", { name }) as HTMLButtonElement;
const click = async (el: HTMLElement) => { await act(async () => { fireEvent.click(el); }); };

beforeEach(() => {
  let n = 0;
  URL.createObjectURL = vi.fn(() => `blob:${++n}`) as typeof URL.createObjectURL;
  URL.revokeObjectURL = vi.fn() as typeof URL.revokeObjectURL;
  window.localStorage.clear();
});
afterEach(() => cleanup());

describe("Match Analysis — Kickouts tab", () => {
  it("full time: both halves are available, one at a time, for both teams", async () => {
    const r = fakeRenderers();
    render(<MatchAnalysisPreview source={mapSourceFromSavedMatch(ftFixtureMatch())} onClose={() => {}} renderers={r} />);
    await click(tab("Kickouts"));
    await screen.findByAltText("Kickout Analysis, Ballylanders, First half");
    expect(r.kickouts.mock.calls.at(-1)![0]).toMatchObject({ half: "1H", perspective: "OUR" });
    // The Half control is now 1st / 2nd half, not HT / FT.
    expect(within(screen.getByRole("group", { name: "Half" })).queryByRole("button", { name: "HT" })).toBeNull();
    expect(inGroup("Half", "2nd half").disabled).toBe(false);

    await click(inGroup("Half", "2nd half"));
    await screen.findByAltText("Kickout Analysis, Ballylanders, Second half");
    expect(r.kickouts.mock.calls.at(-1)![0]).toMatchObject({ half: "2H", perspective: "OUR" });

    await click(inGroup("Team", "Galbally"));
    await screen.findByAltText("Kickout Analysis, Galbally, Second half");
    expect(r.kickouts.mock.calls.at(-1)![0]).toMatchObject({ half: "2H", perspective: "OPPOSITION" });
  });

  it("half time: only the first-half graphic exists", async () => {
    const r = fakeRenderers();
    render(<MatchAnalysisPreview source={mapSourceFromSavedMatch(htFixtureMatch())} onClose={() => {}} renderers={r} />);
    await click(tab("Kickouts"));
    await screen.findByAltText("Kickout Analysis, Ballylanders, First half");
    expect(inGroup("Half", "2nd half").disabled).toBe(true);
    await click(inGroup("Half", "2nd half"));
    expect(r.kickouts.mock.calls.every((c) => c[0].half === "1H")).toBe(true);
  });

  it("other pages and their HT / FT control are unchanged", async () => {
    const r = fakeRenderers();
    render(<MatchAnalysisPreview source={mapSourceFromSavedMatch(ftFixtureMatch())} onClose={() => {}} renderers={r} />);
    await click(tab("Kickouts"));
    await click(tab("Scoring"));
    await screen.findByAltText("Scoring Map, Ballylanders, Full-Time");
    expect(inGroup("Half", "HT")).toBeTruthy();
    expect(r.kickouts.mock.calls.length).toBeGreaterThan(0);
  });

  it("each half and team is its own cached image with its own file name", () => {
    const r = fakeRenderers();
    const src = mapSourceFromSavedMatch(ftFixtureMatch());
    const names = (["1H", "2H"] as const).flatMap((h) => (["FOR", "OPP"] as const).map((s) => analysisPageJob(src, "kickouts", "FT", s, r, undefined, h)));
    expect(new Set(names.map((j) => j.key)).size).toBe(4);
    expect(names.map((j) => j.filename)).toEqual([
      "ballylanders-v-galbally-first-half-kickout-map-ballylanders.png",
      "ballylanders-v-galbally-first-half-kickout-map-galbally.png",
      "ballylanders-v-galbally-second-half-kickout-map-ballylanders.png",
      "ballylanders-v-galbally-second-half-kickout-map-galbally.png",
    ]);
  });
});
