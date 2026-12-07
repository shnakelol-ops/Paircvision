// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { LoggedMatchEvent } from "../core/stats/saved-match";
import { ProTaggerReviewScreen } from "../pro-tagger/ProTaggerReviewScreen";
import { MatchAnalysisPreview } from "../pro-tagger/dashboard/MatchAnalysisPreview";
import { mapSourceFromSavedMatch } from "../pro-tagger/dashboard/matchMapPerspective";
import { perfEntries, perfReport } from "../pro-tagger/dashboard/matchAnalysisPerf";
import { buildDefaultSquad } from "../pro-tagger/pro-tagger-session";
import type { ProTaggerSavedMatch } from "../pro-tagger/pro-tagger-storage";
import { ftFixtureMatch } from "../pro-tagger/dashboard/matchMapTestFixtures";

const ev = (id: string, kind: LoggedMatchEvent["kind"], side: "FOR" | "OPP", period: "1H" | "2H") =>
  ({ id, kind, type: kind, teamSide: side, period, half: period === "1H" ? 1 : 2, nx: 0.5, ny: 0.5, x: 0.5, y: 0.5, segment: 1, timestamp: 1, matchClockSeconds: 1, createdAt: 1 }) as LoggedMatchEvent;

function match(): ProTaggerSavedMatch {
  const home = buildDefaultSquad("HOME");
  const away = buildDefaultSquad("AWAY");
  return {
    id: "m", createdAt: 1, updatedAt: 1, homeTeamName: "Ballylanders", awayTeamName: "Galbally", venue: "", sport: "gaelic", matchType: "league",
    halfDurationMinutes: 30, scorelineSnapshot: "", eventCount: 2, events: [ev("a", "POINT", "FOR", "1H"), ev("b", "POINT", "OPP", "2H")],
    homeSquad: home, awaySquad: away, homeSquadLiveState: home.players, awaySquadLiveState: away.players,
    restoreContext: { matchState: "FULL_TIME", currentHalf: 2, matchTimeSeconds: 0, firstHalfAttackingDirection: "right" },
  } as ProTaggerSavedMatch;
}

beforeEach(() => {
  window.localStorage.clear();
  URL.createObjectURL = vi.fn(() => "blob:x") as typeof URL.createObjectURL;
  URL.revokeObjectURL = vi.fn() as typeof URL.revokeObjectURL;
  window.matchMedia ??= ((q: string) => ({ matches: false, media: q, onchange: null, addListener() {}, removeListener() {}, addEventListener() {}, removeEventListener() {}, dispatchEvent: () => false })) as unknown as typeof window.matchMedia;
  globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} } as unknown as typeof ResizeObserver;
});
afterEach(() => { cleanup(); window.history.replaceState(null, "", "/"); });

describe("Review menu", () => {
  it("has one Match Analysis entry (no HT/FT duplicates), keeps the (PNG) label and the Intelligence Pack", () => {
    render(<ProTaggerReviewScreen match={match()} onBack={() => {}} onMatchUpdate={() => {}} />);
    expect(screen.getByRole("button", { name: "Match Analysis (PNG)" })).toBeTruthy();
    expect(screen.queryByText(/View (HT|FT) Match Analysis/)).toBeNull();
    expect(screen.getByText("Dashboard, maps and outcomes · HT or FT · share or save")).toBeTruthy();
    expect(screen.getByText("Intelligence Pack")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Generate" })).toBeTruthy();
  });

  it("orders Match Analysis, Match Reports (HT, FT, Full Review) and Match Data", () => {
    render(<ProTaggerReviewScreen match={match()} onBack={() => {}} onMatchUpdate={() => {}} />);
    const text = document.body.innerText ?? document.body.textContent ?? "";
    const order = ["Match Analysis (PNG)", "Match Reports", "HT Snapshot PDF", "FT Snapshot PDF", "Full Review PDF", "Match Data", "Export Match JSON"].map((s) => text.indexOf(s));
    expect(order.every((n) => n >= 0)).toBe(true);
    expect([...order].sort((a, b) => a - b)).toEqual(order);
    expect(screen.queryByText("PDF Export")).toBeNull();
  });
});

describe("?perf=1 diagnostics", () => {
  const png = (n: string) => new File([new Uint8Array([1, 2])], n, { type: "image/png" });
  const renderers = () => ({ dashboard: vi.fn(async () => png("d.png")) }) as never;

  it("is off by default: no panel, renderers called with their normal arguments, nothing recorded", async () => {
    const r = renderers() as { dashboard: ReturnType<typeof vi.fn> };
    render(<MatchAnalysisPreview source={mapSourceFromSavedMatch(ftFixtureMatch())} onClose={() => {}} renderers={r as never} />);
    await screen.findByAltText(/FT Dashboard/);
    expect(screen.queryByText("Copy Diagnostics")).toBeNull();
    expect(r.dashboard.mock.calls[0][1]).toBeUndefined();
    expect(perfEntries().length).toBe(0);
  });

  it("with ?perf=1 shows the panel, records the pipeline steps and builds a copyable report", async () => {
    window.history.replaceState(null, "", "/?perf=1");
    const r = renderers();
    render(<MatchAnalysisPreview source={mapSourceFromSavedMatch(ftFixtureMatch())} onClose={() => {}} renderers={r} />);
    const img = await screen.findByAltText(/FT Dashboard/);
    await act(async () => { fireEvent.load(img); await new Promise((res) => setTimeout(res, 60)); });
    const report = perfReport();
    for (const label of ["viewer mounted", "crest snapshot ready", "view model", "cache MISS", "render dashboard: total", "PNG encode", "image decode + load", "graphic visible", "TOTAL: tap"]) {
      expect(report).toContain(label);
    }
    expect(report).not.toMatch(/Ballylanders|Galbally/); // no team names in the report
    const write = vi.fn(async () => {});
    Object.assign(navigator, { clipboard: { writeText: write } });
    await act(async () => { fireEvent.click(screen.getByText("Copy Diagnostics")); });
    expect(write).toHaveBeenCalledTimes(1);
    expect(String(write.mock.calls[0])).toContain("Match Analysis timing report");
  });
});
