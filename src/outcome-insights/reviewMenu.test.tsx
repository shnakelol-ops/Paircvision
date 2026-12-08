// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { LoggedMatchEvent } from "../core/stats/saved-match";
import { ProTaggerReviewScreen } from "../pro-tagger/ProTaggerReviewScreen";
import { MatchAnalysisPreview } from "../pro-tagger/dashboard/MatchAnalysisPreview";
import { mapSourceFromSavedMatch } from "../pro-tagger/dashboard/matchMapPerspective";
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
  it("has one Match Analysis entry (no HT/FT duplicates); the Intelligence Pack sits under Options at the bottom", () => {
    render(<ProTaggerReviewScreen match={match()} onBack={() => {}} onMatchUpdate={() => {}} />);
    expect(screen.getByRole("button", { name: "Match Analysis" })).toBeTruthy();
    expect(screen.queryByText(/View (HT|FT) Match Analysis/)).toBeNull();
    expect(screen.getByText("PNG images · dashboard, maps and outcomes · HT or FT · share or save")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Generate" })).toBeNull(); // folded away until Options is opened
    fireEvent.click(screen.getByRole("button", { name: "Options" }));
    expect(screen.getByText("Generate Intelligence Pack")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Generate" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Options" }));
    expect(screen.queryByRole("button", { name: "Generate" })).toBeNull();
  });

  it("orders Match Analysis, Match Reports (Half-Time, Full-Time, Full Match Report), Match Data and Options", () => {
    render(<ProTaggerReviewScreen match={match()} onBack={() => {}} onMatchUpdate={() => {}} />);
    const text = document.body.innerText ?? document.body.textContent ?? "";
    const order = ["Match Analysis", "Match Reports", "Half-Time Snapshot", "Full-Time Snapshot", "Full Match Report", "Match Data", "Export Match Data", "Options"].map((s) => text.indexOf(s));
    expect(order.every((n) => n >= 0)).toBe(true);
    expect([...order].sort((a, b) => a - b)).toEqual(order);
    expect(screen.queryByText("PDF Export")).toBeNull();
  });
});

describe("Match Analysis viewer without diagnostics", () => {
  const png = (n: string) => new File([new Uint8Array([1, 2])], n, { type: "image/png" });

  it("shows no diagnostics panel and calls the renderers with their normal arguments", async () => {
    const r = { dashboard: vi.fn(async () => png("d.png")) };
    render(<MatchAnalysisPreview source={mapSourceFromSavedMatch(ftFixtureMatch())} onClose={() => {}} renderers={r as never} />);
    await screen.findByAltText(/FT Dashboard/);
    expect(screen.queryByText("Copy Diagnostics")).toBeNull();
    expect((r.dashboard.mock.calls[0] as unknown[])[1]).toBeUndefined();
    window.history.replaceState(null, "", "/?perf=1");
    cleanup();
    render(<MatchAnalysisPreview source={mapSourceFromSavedMatch(ftFixtureMatch())} onClose={() => {}} renderers={r as never} />);
    await screen.findByAltText(/FT Dashboard/);
    expect(screen.queryByText("Copy Diagnostics")).toBeNull(); // ?perf=1 no longer does anything
  });
});
