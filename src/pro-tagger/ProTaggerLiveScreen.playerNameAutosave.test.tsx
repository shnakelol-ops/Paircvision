// @vitest-environment jsdom
/**
 * Edit Players V1 — step 1: the autosave / player-name persistence hazard,
 * demonstrated against the REAL live screen (Phase 0 only showed it at
 * persister and source level).
 *
 * The saved record carries the match's squads twice:
 *   - `homeSquad` / `awaySquad`            — the SETUP squad, written from the `session` the screen was given
 *                                            (buildSaveRecords). Every report, PDF and Player Analysis reads names here.
 *   - `homeSquadLiveState` / `...`         — the LIVE squad (substitutions), written from the screen's own state.
 *
 * Every autosave rewrites BOTH from what the screen holds at that moment. So a rename that reaches only the live
 * squad is silently undone in `homeSquad` by the next autosave, and a rename that reaches only the session squad is
 * not stored until something else triggers a write. These tests pin that behaviour so the feature cannot regress it,
 * and show the one safe shape: both copies carry the same names.
 *
 * Nothing here edits a name through the UI — the feature does not exist yet. Where a rename would happen, the
 * "after the rename" state is built by remounting at Half Time with the squads a rename would have produced.
 */
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ProTaggerLiveScreen, type RestoreState } from "./ProTaggerLiveScreen";
import { PRO_TAGGER_MATCHES_STORAGE_KEY, type ProTaggerSavedMatch } from "./pro-tagger-storage";
import { buildDefaultSquad, type ProTaggerSession, type ProTaggerSquad, type ProTaggerSquadPlayer } from "./pro-tagger-session";
import { proTaggerMatchToPdfInput } from "./pro-tagger-review-adapter";

const base: ProTaggerSession = {
  id: "autosave-hazard",
  sport: "gaelic",
  homeTeamName: "Ballylanders",
  awayTeamName: "Galtee Gaels",
  venue: "Home ground",
  matchType: "friendly",
  attackDirection: "right",
  halfDurationMinutes: 30,
  createdAt: 1_790_000_000_000,
  homeSquad: buildDefaultSquad("HOME"),
  awaySquad: buildDefaultSquad("AWAY"),
};

const withNames = (players: ProTaggerSquadPlayer[], names: Record<number, string>): ProTaggerSquadPlayer[] =>
  players.map((p) => (names[p.number] ? { ...p, name: names[p.number] } : p));
const awayNames = { 8: "Seán Ryan", 11: "Darragh Ó Riain", 14: "Patrick O'Brien" };
const squadWith = (squad: ProTaggerSquad, names: Record<number, string>): ProTaggerSquad => ({ ...squad, players: withNames(squad.players, names) });

function stored(): ProTaggerSavedMatch {
  const raw = window.localStorage.getItem(PRO_TAGGER_MATCHES_STORAGE_KEY);
  return (JSON.parse(raw!) as ProTaggerSavedMatch[]).find((m) => m.id === base.id)!;
}
const nameOf = (players: ProTaggerSquadPlayer[], n: number) => players.find((p) => p.number === n)?.name;
const tick = (ms: number) => act(() => { vi.advanceTimersByTime(ms); });
const click = (el: Element) => act(() => { fireEvent.click(el); });
const button = (name: string) => screen.getByRole("button", { name });

function tagTurnoverWon() {
  click(screen.getByLabelText("OUR TURNOVERS WON: Tackle"));
  click(button("No player / Unknown"));
  act(() => { fireEvent.pointerDown(screen.getByLabelText("Pitch - tap to place event")); });
}
const finishConfirmation = () => tick(800);

/** Plays a first-half event and ends the half, returning the state stored at Half Time. */
function playToHalfTime(session: ProTaggerSession): ProTaggerSavedMatch {
  const view = render(<ProTaggerLiveScreen session={session} onEnd={() => {}} />);
  click(button("▶ Start"));
  tick(30_000);
  tagTurnoverWon(); finishConfirmation();
  tick(60_000);
  click(button("HT"));
  click(button("End Half"));
  const atHalfTime = stored();
  expect(atHalfTime.restoreContext.matchState).toBe("HALF_TIME");
  view.unmount();
  cleanup();
  return atHalfTime;
}
const restoreFrom = (m: ProTaggerSavedMatch, live: { home: ProTaggerSquadPlayer[]; away: ProTaggerSquadPlayer[] }): RestoreState => ({
  events: m.events,
  homeSquadLiveState: live.home,
  awaySquadLiveState: live.away,
  matchState: m.restoreContext.matchState,
  half: m.restoreContext.currentHalf,
  clockSeconds: m.restoreContext.matchTimeSeconds,
  firstHalfEndSeconds: m.restoreContext.firstHalfEndSeconds,
});
/** Remounts at Half Time, resumes through the normal workflow, tags one second-half event (an autosave). */
function resumeAndTag(session: ProTaggerSession, restore: RestoreState) {
  render(<ProTaggerLiveScreen session={session} onEnd={() => {}} restoreState={restore} />);
  click(button("START SECOND HALF"));
  tick(5_000);
  tagTurnoverWon(); finishConfirmation();
}

beforeEach(() => {
  vi.useFakeTimers({ now: new Date("2026-12-12T14:00:00Z") });
  window.localStorage.clear();
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.useRealTimers();
});

describe("Edit Players V1 — autosave reversion hazard (component level)", () => {
  it("HAZARD: names present only in the LIVE squad are undone in the stored setup squad by the next autosave", () => {
    const ht = playToHalfTime(base);
    const renamedLive = withNames(ht.awaySquadLiveState, awayNames);
    // The session the screen was given still carries the old (blank) names.
    resumeAndTag(base, restoreFrom(ht, { home: ht.homeSquadLiveState, away: renamedLive }));

    const after = stored();
    expect(after.events).toHaveLength(2);
    expect(nameOf(after.awaySquadLiveState, 8)).toBe("Seán Ryan");                // the live copy kept the rename…
    expect(nameOf(after.awaySquad.players, 8)).toBe("");                           // …the setup copy reverted to the session's blank
    // …and that setup copy is what every report reads:
    const reportNames = proTaggerMatchToPdfInput(after).awaySquadPlayers!.map((p) => p.name);
    expect(reportNames.every((n) => n === "")).toBe(true);
  });

  it("HAZARD (mirror): a session squad renamed AFTER mount is not stored by itself — only the next committed change stores it", () => {
    const ht = playToHalfTime(base);
    const restore = restoreFrom(ht, { home: ht.homeSquadLiveState, away: ht.awaySquadLiveState });
    const view = render(<ProTaggerLiveScreen session={base} onEnd={() => {}} restoreState={restore} />);
    expect(nameOf(stored().awaySquad.players, 8)).toBe("");                        // mounting writes the screen's current (blank) squads
    const renamedSession: ProTaggerSession = { ...base, awaySquad: squadWith(base.awaySquad, awayNames) };
    view.rerender(<ProTaggerLiveScreen session={renamedSession} onEnd={() => {}} restoreState={restore} />);
    // A changed `session` is not part of what triggers an autosave: storage is still the pre-rename record.
    expect(nameOf(stored().awaySquad.players, 8)).toBe("");
    // The next committed change (Start Second Half) writes whatever session the screen now holds.
    click(button("START SECOND HALF"));
    expect(nameOf(stored().awaySquad.players, 8)).toBe("Seán Ryan");
    // …while the live copy was never renamed, so the two copies now disagree:
    expect(nameOf(stored().awaySquadLiveState, 8)).toBe("");
  });

  it("SAFE SHAPE: when the session squad and the live squad carry the same names, every autosave keeps them in both copies", () => {
    const ht = playToHalfTime(base);
    const session: ProTaggerSession = { ...base, awaySquad: squadWith(base.awaySquad, awayNames) };
    resumeAndTag(session, restoreFrom(ht, { home: ht.homeSquadLiveState, away: withNames(ht.awaySquadLiveState, awayNames) }));

    const after = stored();
    expect(after.events).toHaveLength(2);
    for (const [n, name] of Object.entries(awayNames)) {
      expect(nameOf(after.awaySquad.players, Number(n))).toBe(name);
      expect(nameOf(after.awaySquadLiveState, Number(n))).toBe(name);
    }
    const reportNames = proTaggerMatchToPdfInput(after).awaySquadPlayers!.map((p) => p.name);
    expect(reportNames).toContain("Darragh Ó Riain");
    // ids, numbers and the recorded first-half event are untouched
    expect(after.awaySquad.players.map((p) => [p.id, p.number])).toEqual(base.awaySquad.players.map((p) => [p.id, p.number]));
    expect(after.events[0].id).toBe(ht.events[0].id);
  });
});
