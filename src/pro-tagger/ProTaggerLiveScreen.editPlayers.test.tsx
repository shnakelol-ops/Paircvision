// @vitest-environment jsdom
/**
 * Edit Players V1 — the Half-Time / Full-Time "Edit Players" flow against the REAL live screen and real storage.
 * Covers: both copies of the squad updated and stored, read-back-verified, nothing else changed, failed and
 * unconfirmed writes, Cancel, reload straight after saving, the second half afterwards, repeated edits.
 */
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ProTaggerLiveScreen, type RestoreState } from "./ProTaggerLiveScreen";
import { PRO_TAGGER_MATCHES_STORAGE_KEY, type ProTaggerSavedMatch } from "./pro-tagger-storage";
import { buildDefaultSquad, type ProTaggerSession, type ProTaggerSquadPlayer } from "./pro-tagger-session";
import { findDisallowedRecordDifferences } from "./pro-tagger-player-name-edit";
import { proTaggerMatchToPdfInput } from "./pro-tagger-review-adapter";

const base: ProTaggerSession = {
  id: "edit-players", sport: "gaelic", homeTeamName: "Ballylanders", awayTeamName: "Galtee Gaels", venue: "Home ground",
  matchType: "friendly", attackDirection: "right", halfDurationMinutes: 30, createdAt: 1_790_000_000_000,
  homeSquad: buildDefaultSquad("HOME"), awaySquad: buildDefaultSquad("AWAY"),
};
function stored(): ProTaggerSavedMatch {
  return (JSON.parse(window.localStorage.getItem(PRO_TAGGER_MATCHES_STORAGE_KEY)!) as ProTaggerSavedMatch[]).find((m) => m.id === base.id)!;
}
const nameOf = (players: readonly ProTaggerSquadPlayer[], n: number) => players.find((p) => p.number === n)?.name;
const tick = (ms: number) => act(() => { vi.advanceTimersByTime(ms); });
const click = (el: Element) => act(() => { fireEvent.click(el); });
const button = (name: string | RegExp) => screen.getByRole("button", { name });
const type = (n: number, value: string) => act(() => { fireEvent.change(screen.getByLabelText(`Name for number ${n}`), { target: { value } }); });
const input = (n: number) => screen.getByLabelText(`Name for number ${n}`) as HTMLInputElement;

function tagTurnoverWon() {
  click(screen.getByLabelText("OUR TURNOVERS WON: Tackle"));
  click(button("No player / Unknown"));
  act(() => { fireEvent.pointerDown(screen.getByLabelText("Pitch - tap to place event")); });
}
function playToHalfTime(session: ProTaggerSession = base) {
  const view = render(<ProTaggerLiveScreen session={session} onEnd={() => {}} />);
  click(button("▶ Start")); tick(30_000);
  tagTurnoverWon(); tick(800); tick(60_000);
  click(button("HT")); click(button("End Half"));
  return view;
}
function openEditor() { click(button("Edit Players")); }
const saveEditor = () => click(button("Save & Return"));
const restoreFromStored = (): { session: ProTaggerSession; restore: RestoreState } => {
  const m = stored();
  return {
    session: { ...base, homeSquad: m.homeSquad, awaySquad: m.awaySquad },
    restore: { events: m.events, homeSquadLiveState: m.homeSquadLiveState, awaySquadLiveState: m.awaySquadLiveState, matchState: m.restoreContext.matchState, half: m.restoreContext.currentHalf, clockSeconds: m.restoreContext.matchTimeSeconds, firstHalfEndSeconds: m.restoreContext.firstHalfEndSeconds },
  };
};

beforeEach(() => { vi.useFakeTimers({ now: new Date("2026-12-12T14:00:00Z") }); window.localStorage.clear(); });
afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.useRealTimers(); });

describe("Edit Players — Half Time", () => {
  it("is offered at Half Time and Full Time, not during play", () => {
    render(<ProTaggerLiveScreen session={base} onEnd={() => {}} />);
    click(button("▶ Start")); tick(1000);
    expect(screen.queryByText("Edit Players")).toBeNull();
    click(button("HT")); click(button("End Half"));
    expect(screen.getByText("Edit Players")).toBeTruthy();
  });

  it("saves names for both teams to BOTH squad copies, verified in storage, changing nothing else", () => {
    playToHalfTime();
    const before = stored();
    openEditor();
    type(9, "Seán Ryan");
    click(button("Galtee Gaels"));
    type(8, "  Darragh Ó Riain ");
    saveEditor();

    expect(screen.queryByRole("dialog")).toBeNull();
    expect(screen.getByText("✓ Names saved")).toBeTruthy();
    expect(screen.getByText("START SECOND HALF")).toBeTruthy();                       // still at Half Time
    const after = stored();
    expect(nameOf(after.homeSquad.players, 9)).toBe("Seán Ryan");
    expect(nameOf(after.homeSquadLiveState, 9)).toBe("Seán Ryan");
    expect(nameOf(after.awaySquad.players, 8)).toBe("Darragh Ó Riain");
    expect(nameOf(after.awaySquadLiveState, 8)).toBe("Darragh Ó Riain");
    expect(findDisallowedRecordDifferences(before, after)).toEqual([]);              // names + updatedAt only
    expect(after.events).toEqual(before.events);
    expect(after.restoreContext).toEqual(before.restoreContext);
    expect(after.scorelineSnapshot).toBe(before.scorelineSnapshot);
    // …and the reports read the new names
    expect(proTaggerMatchToPdfInput(after).awaySquadPlayers!.find((p) => p.number === 8)!.name).toBe("Darragh Ó Riain");
  });

  it("an immediate reload shows the names (nothing lost, nothing reverted)", () => {
    const view = playToHalfTime();
    openEditor(); type(9, "Seán Ryan"); saveEditor();
    view.unmount(); cleanup();
    const { session, restore } = restoreFromStored();
    render(<ProTaggerLiveScreen session={session} onEnd={() => {}} restoreState={restore} />);
    expect(nameOf(stored().homeSquad.players, 9)).toBe("Seán Ryan");
    openEditor();
    expect(input(9).value).toBe("Seán Ryan");
  });

  it("the second half afterwards keeps the names in both copies and the first-half events", () => {
    playToHalfTime();
    const firstEventId = stored().events[0].id;
    openEditor(); type(9, "Seán Ryan"); saveEditor();
    click(button("START SECOND HALF")); tick(5000);
    tagTurnoverWon(); tick(800);
    const after = stored();
    expect(after.events).toHaveLength(2);
    expect(after.events[0].id).toBe(firstEventId);
    expect(nameOf(after.homeSquad.players, 9)).toBe("Seán Ryan");
    expect(nameOf(after.homeSquadLiveState, 9)).toBe("Seán Ryan");
    expect(after.restoreContext.matchState).toBe("SECOND_HALF");
  });

  it("repeated edits: a later correction replaces an earlier one, and a saved name can never be blanked", () => {
    playToHalfTime();
    openEditor(); type(9, "Sean Ryan"); saveEditor();
    openEditor(); expect(input(9).value).toBe("Sean Ryan"); type(9, "Seán Ryan"); saveEditor();
    expect(nameOf(stored().homeSquad.players, 9)).toBe("Seán Ryan");
    openEditor(); type(9, "  "); saveEditor();
    expect(screen.getByRole("alert").textContent).toContain("#9");
    expect(nameOf(stored().homeSquad.players, 9)).toBe("Seán Ryan");                  // untouched
    expect(screen.getByRole("dialog")).toBeTruthy();                                   // editor stays open
  });

  it("Cancel changes nothing, in memory or in storage", () => {
    playToHalfTime();
    const before = JSON.stringify(stored());
    openEditor(); type(9, "Seán Ryan");
    click(button("Cancel")); click(button("Discard"));
    expect(JSON.stringify(stored())).toBe(before);
    openEditor();
    expect(input(9).value).toBe("");
  });

  it("keeps substitution state exactly as it was (active flags and slots are never touched)", () => {
    const view = playToHalfTime();
    // Substitute #12 off for #18 by editing the stored live state, then reload.
    const m = stored();
    const sub = (live: ProTaggerSquadPlayer[]) => live.map((p) => (p.number === 12 ? { ...p, isActive: false, activeSlot: undefined } : p.number === 18 ? { ...p, isActive: true, activeSlot: 12 } : p));
    const edited = { ...m, awaySquadLiveState: sub(m.awaySquadLiveState) };
    window.localStorage.setItem(PRO_TAGGER_MATCHES_STORAGE_KEY, JSON.stringify([edited]));
    view.unmount(); cleanup();
    const { session, restore } = restoreFromStored();
    render(<ProTaggerLiveScreen session={session} onEnd={() => {}} restoreState={restore} />);
    const before = stored();
    openEditor(); click(button("Galtee Gaels")); type(12, "Subbed Off"); type(18, "Came On"); saveEditor();
    const after = stored();
    expect(findDisallowedRecordDifferences(before, after)).toEqual([]);
    const flags = (l: readonly ProTaggerSquadPlayer[]) => l.map((p) => [p.id, p.isActive, p.activeSlot]);
    expect(flags(after.awaySquadLiveState)).toEqual(flags(before.awaySquadLiveState));
    expect(nameOf(after.awaySquadLiveState, 12)).toBe("Subbed Off");
    expect(nameOf(after.awaySquadLiveState, 18)).toBe("Came On");
  });
});

describe("Edit Players — failed and unconfirmed writes never lose or change match data", () => {
  it("a refused write (storage full) changes nothing and keeps the editor and draft open", () => {
    playToHalfTime();
    const before = JSON.stringify(stored());
    openEditor(); type(9, "Seán Ryan");
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => { throw new DOMException("full", "QuotaExceededError"); });
    saveEditor();
    vi.restoreAllMocks();
    expect(screen.getByRole("alert").textContent).toMatch(/not saved|nothing was changed/i);
    expect(input(9).value).toBe("Seán Ryan");                                          // draft kept
    expect(JSON.stringify(stored())).toBe(before);                                     // storage untouched
    click(button("Cancel")); click(button("Discard"));
    openEditor();
    expect(input(9).value).toBe("");                                                   // memory untouched
    // and a later attempt works
    type(9, "Seán Ryan"); saveEditor();
    expect(nameOf(stored().homeSquad.players, 9)).toBe("Seán Ryan");
  });

  it("a write that cannot be read back is reported as unconfirmed: nothing changes in memory, recheck is read-only, Cancel is safe", () => {
    playToHalfTime();
    const before = JSON.stringify(stored());
    openEditor(); type(9, "Seán Ryan");
    const setItem = vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => { /* accepted, but not stored */ });
    saveEditor();
    expect(screen.getByRole("alert").textContent).toContain("Could not confirm");
    expect(input(9).value).toBe("Seán Ryan");                                          // draft kept
    setItem.mockClear();
    click(button("Check storage again"));
    expect(setItem).not.toHaveBeenCalled();                                            // the recheck never writes
    expect(screen.getByRole("alert").textContent).toContain("Still could not confirm");
    vi.restoreAllMocks();
    expect(JSON.stringify(stored())).toBe(before);
    click(button("Cancel")); click(button("Discard"));
    openEditor();
    expect(input(9).value).toBe("");                                                   // in-memory squad was never changed
  });

  it("an unconfirmed save is confirmed by a later read-only check once storage does hold the names", () => {
    playToHalfTime();
    openEditor(); type(9, "Seán Ryan");
    const realSet = Storage.prototype.setItem;
    let swallowed: string | null = null;
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(function (this: Storage, k: string, v: string) { if (k === PRO_TAGGER_MATCHES_STORAGE_KEY) swallowed = v; else realSet.call(this, k, v); });
    saveEditor();
    expect(screen.getByRole("alert").textContent).toContain("Could not confirm");
    // the browser later turns out to have kept the write
    realSet.call(window.localStorage, PRO_TAGGER_MATCHES_STORAGE_KEY, swallowed!);
    vi.restoreAllMocks();
    click(button("Check storage again"));
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(screen.getByText("✓ Names saved")).toBeTruthy();
  });
});

describe("Edit Players — Full Time", () => {
  it("works at Full Time too, and the finished match keeps its events and score", () => {
    playToHalfTime();
    click(button("START SECOND HALF")); tick(5000);
    tagTurnoverWon(); tick(800); tick(60_000);
    click(button("FT")); click(button("Finish Match"));
    expect(screen.getByText("MATCH COMPLETE")).toBeTruthy();
    const before = stored();
    openEditor(); type(9, "Seán Ryan"); saveEditor();
    const after = stored();
    expect(nameOf(after.homeSquad.players, 9)).toBe("Seán Ryan");
    expect(findDisallowedRecordDifferences(before, after)).toEqual([]);
    expect(after.restoreContext.matchState).toBe("FULL_TIME");
  });
});
