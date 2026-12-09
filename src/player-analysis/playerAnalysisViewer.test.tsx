// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MatchAnalysisPreview, analysisPageJob, type MatchAnalysisRenderers } from "../pro-tagger/dashboard/MatchAnalysisPreview";
import { kickoutFilename, mapFilename } from "../pro-tagger/dashboard/matchMapRenderer";
import { mapSourceFromSavedMatch } from "../pro-tagger/dashboard/matchMapPerspective";
import { ev, ftFixtureMatch, savedMatch } from "../pro-tagger/dashboard/matchMapTestFixtures";
import type { LoggedMatchEvent } from "../core/stats/saved-match";
import type { ProTaggerSquad } from "../pro-tagger/pro-tagger-session";
import type { PlayerAnalysisView } from "./playerAnalysisModel";

const png = (name: string) => new File([new Uint8Array([137, 80, 78, 71])], name, { type: "image/png" });
function renderers() {
  return {
    dashboard: vi.fn(async (v: { period: string }) => png(`dash-${v.period}.png`)),
    scoring: vi.fn(async (v: never) => png(mapFilename(v, "scoring"))),
    turnovers: vi.fn(async (v: never) => png(mapFilename(v, "turnovers"))),
    kickouts: vi.fn(async (v: never) => png(kickoutFilename(v))),
    outcomes: vi.fn(async (v: { filename: string }) => png(v.filename)),
    players: vi.fn(async (v: PlayerAnalysisView) => png(v.filename)),
  };
}
const asR = (r: ReturnType<typeof renderers>) => r as unknown as Partial<MatchAnalysisRenderers>;
const click = async (el: HTMLElement) => { await act(async () => { fireEvent.click(el); }); };
const flush = async () => { await act(async () => { await new Promise((r) => setTimeout(r, 30)); }); };
const tab = (name: string) => screen.getByRole("tab", { name });
const inGroup = (g: string, name: string) => within(screen.getByRole("group", { name: g })).getByRole("button", { name }) as HTMLButtonElement;
const sheet = () => within(screen.getByRole("dialog", { name: "Analysis Pack" }));

/** A full-time match whose home squad has 15 starters and `subs` named bench players who all took part. */
function matchWithSubs(subs: number) {
  const players = [
    ...Array.from({ length: 15 }, (_, i) => ({ id: `H${i + 1}`, number: i + 1, name: `Player ${i + 1}` })),
    ...Array.from({ length: subs }, (_, i) => ({ id: `H${16 + i}`, number: 16 + i, name: `Sub ${16 + i}`, position: "SUB" })),
  ];
  const events = players.slice(14).map((p, i) =>
    ev("POINT", "FOR", { teamSide: "FOR", squadId: "hs", playerId: p.id, playerNumber: p.number, playerName: p.name, period: i % 2 ? "2H" : "1H" } as Partial<LoggedMatchEvent>),
  );
  const base = ftFixtureMatch();
  return savedMatch({
    events: [...base.events, ...events],
    homeSquad: { id: "hs", teamSide: "HOME", players } as ProTaggerSquad,
    awaySquad: { id: "as", teamSide: "AWAY", players: [] } as unknown as ProTaggerSquad,
    restoreContext: base.restoreContext,
  });
}

function mount(r: ReturnType<typeof renderers>, match = ftFixtureMatch()) {
  return render(<MatchAnalysisPreview source={mapSourceFromSavedMatch(match)} onClose={() => {}} renderers={asR(r)} />);
}

beforeEach(() => {
  let n = 0;
  URL.createObjectURL = vi.fn(() => `blob:${++n}`) as typeof URL.createObjectURL;
  URL.revokeObjectURL = vi.fn() as typeof URL.revokeObjectURL;
  delete (navigator as unknown as Record<string, unknown>).canShare;
  delete (navigator as unknown as Record<string, unknown>).share;
});
afterEach(() => cleanup());

describe("Players tab", () => {
  it("is a sixth tab after Outcomes with the five groups, the team and HT / FT selectors", async () => {
    const r = renderers();
    mount(r);
    const names = screen.getAllByRole("tab").map((t) => t.textContent);
    expect(names).toEqual(["Dashboard", "Scoring", "Turnovers", "Kickouts", "Outcomes", "Players"]);
    await click(tab("Players"));
    await screen.findByAltText(/Player Analysis · GK/);
    expect(inGroup("Player group", "GK").getAttribute("aria-pressed")).toBe("true");
    for (const g of ["Defenders", "Midfield", "Forwards", "Subs"]) expect(inGroup("Player group", g)).toBeTruthy();
    expect(screen.getByRole("group", { name: "Team" })).toBeTruthy();
    expect(inGroup("Half", "FT").getAttribute("aria-pressed")).toBe("true");
    expect(r.players).toHaveBeenCalledTimes(1);
    const view = r.players.mock.calls[0][0] as PlayerAnalysisView;
    expect([view.group, view.scope, view.team.side]).toEqual(["goalkeeper", "FT", "FOR"]);
  });

  it("switching group, team and scope renders the right graphic once, then reuses the cache", async () => {
    const r = renderers();
    mount(r);
    await click(tab("Players"));
    await screen.findByAltText(/Player Analysis · GK/);
    await click(inGroup("Player group", "Defenders"));
    await screen.findByAltText(/Player Analysis · Defenders/);
    expect(r.players).toHaveBeenCalledTimes(2);
    await click(inGroup("Player group", "GK"));
    await screen.findByAltText(/Player Analysis · GK/);
    expect(r.players).toHaveBeenCalledTimes(2); // cached
    await click(inGroup("Team", "Galbally"));
    await screen.findByAltText(/Player Analysis · GK · Galbally/);
    expect(r.players).toHaveBeenCalledTimes(3);
    await click(inGroup("Half", "HT"));
    await screen.findByAltText(/Half-Time · Player Analysis/);
    expect((r.players.mock.calls[3][0] as PlayerAnalysisView).scope).toBe("HT");
  });

  it("existing pages are untouched: job keys and filenames of the original pages are unchanged", () => {
    const s = mapSourceFromSavedMatch(ftFixtureMatch());
    const rr = renderers() as unknown as MatchAnalysisRenderers;
    expect(analysisPageJob(s, "scoring", "FT", "OPP", rr).key.startsWith("scoring:FT:OPP:")).toBe(true);
    expect(analysisPageJob(s, "kickouts", "FT", "FOR", rr, undefined, "2H").key.startsWith("kickouts:2H:FOR:")).toBe(true);
    const job = analysisPageJob(s, "players", "FT", "FOR", rr, undefined, "1H", "scores", "forwards", 0);
    expect(job.key.startsWith("players:forwards:0:FT:FOR:")).toBe(true);
    expect(job.filename).toMatch(/-ft-player-analysis-forwards-/);
  });

  it("one card per player: number chips and previous / next move through the group, and the cache is per player", async () => {
    const r = renderers();
    mount(r, matchWithSubs(3));
    await click(tab("Players"));
    await click(inGroup("Player group", "Subs"));
    await screen.findByAltText(/Player Analysis · Subs/);
    const chips = within(screen.getByRole("group", { name: "Player" })).getAllByRole("button");
    expect(chips.map((c) => c.textContent)).toEqual(["16", "17", "18"]);
    expect((screen.getByRole("button", { name: "Previous player" }) as HTMLButtonElement).disabled).toBe(true);
    await click(screen.getByRole("button", { name: "Next player" }));
    await flush();
    expect((r.players.mock.calls.at(-1)![0] as PlayerAnalysisView).pageIndex).toBe(1);
    await click(within(screen.getByRole("group", { name: "Player" })).getByRole("button", { name: /^No\. 18/ }));
    await flush();
    const view = r.players.mock.calls.at(-1)![0] as PlayerAnalysisView;
    expect([view.pageIndex, view.rows.length, view.rows[0]?.number]).toEqual([2, 1, 18]);
    expect((screen.getByRole("button", { name: "Next player" }) as HTMLButtonElement).disabled).toBe(true);
    const calls = r.players.mock.calls.length;
    await click(screen.getByRole("button", { name: "Previous player" }));
    await click(screen.getByRole("button", { name: "Next player" }));
    await flush();
    expect(r.players.mock.calls.length).toBe(calls); // earlier cards are reused
    expect(screen.getByRole("button", { name: "Share or Save Player Card" })).toBeTruthy();
  });
});

describe("Player card bundle (selected group only)", () => {
  it("is offered as a separate choice for the selected group with its real count; existing choices are unchanged", async () => {
    mount(renderers(), matchWithSubs(3));
    await click(screen.getByRole("button", { name: "Share Analysis Pack" }));
    expect(sheet().getByRole("button", { name: /Share Match Analysis.*9 graphics · Full-Time/ })).toBeTruthy();
    expect(sheet().getByRole("button", { name: /Share Match Outcomes.*4 graphics · Full-Time/ })).toBeTruthy();
    expect(sheet().getByRole("button", { name: /Share GK Cards.*1 graphic · Ballylanders · Full-Time/ })).toBeTruthy();
  });

  it("generates exactly the selected group's cards for the selected team only, never the whole squad", async () => {
    const r = renderers();
    mount(r, matchWithSubs(3));
    await click(tab("Players"));
    await click(inGroup("Player group", "Subs"));
    await screen.findByAltText(/Player Analysis · Subs/);
    r.players.mockClear();
    await click(screen.getByRole("button", { name: "Share Analysis Pack" }));
    const btn = sheet().getByRole("button", { name: /Share Subs Cards/ });
    expect(btn.textContent).toMatch(/3 graphics/);
    await click(btn);
    await flush();
    expect(sheet().getByText(/Player Cards · 3 graphics ready · Full-Time/)).toBeTruthy();
    const views = r.players.mock.calls.map((c) => c[0] as PlayerAnalysisView);
    expect(views.every((v) => v.team.side === "FOR" && v.group === "substitutes")).toBe(true);
    expect(views.length).toBeGreaterThan(0); // earlier-rendered cards are reused from the cache
    expect(views.every((v) => [16, 17, 18].includes(v.rows[0]?.number as number))).toBe(true);
    expect(r.scoring).not.toHaveBeenCalled();
    expect(r.outcomes).not.toHaveBeenCalled();
  });

  it("shares in one native share with a title naming group and team; within the 10-file safeguard", async () => {
    const share = vi.fn(async () => {});
    Object.assign(navigator, { canShare: () => true, share });
    mount(renderers(), matchWithSubs(3));
    await click(tab("Players"));
    await click(inGroup("Player group", "Subs"));
    await click(screen.getByRole("button", { name: "Share Analysis Pack" }));
    await click(sheet().getByRole("button", { name: /Share Subs Cards/ }));
    await flush();
    const count = Number(/(\d+) graphics? ready/.exec(sheet().getByText(/graphics? ready/).textContent ?? "")![1]);
    await click(sheet().getByRole("button", { name: new RegExp(`Share ${count} images?`) }));
    await flush();
    const arg = (share.mock.calls[0] as unknown[])[0] as { files: File[]; title: string };
    expect(arg.files).toHaveLength(count);
    expect(arg.files.length).toBeLessThanOrEqual(10);
    expect(new Set(arg.files.map((f) => f.name)).size).toBe(count);
    expect(arg.title).toMatch(/Player Analysis · Subs · Ballylanders$/);
  });

  it("a different team means a different run: the sheet does not show another team's finished bundle", async () => {
    mount(renderers(), matchWithSubs(3));
    await click(tab("Players"));
    await click(inGroup("Player group", "Subs"));
    await click(screen.getByRole("button", { name: "Share Analysis Pack" }));
    await click(sheet().getByRole("button", { name: /Share Subs Cards/ }));
    await flush();
    expect(sheet().getByText(/graphics? ready/)).toBeTruthy();
    await click(sheet().getByRole("button", { name: "Close" }));
    await click(inGroup("Team", "Galbally"));
    await click(screen.getByRole("button", { name: "Share Analysis Pack" }));
    expect(sheet().queryByRole("button", { name: /Share Subs Cards/ })).toBeNull(); // Galbally has no recorded substitutes
    expect(sheet().queryByText(/graphics? ready/)).toBeNull();
  });
});
