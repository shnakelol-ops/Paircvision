// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ScoreKeeperScreen, shootingLabel, twoPointersApply } from "./ScoreKeeperScreen";
import {
  SCORE_KEEPER_MATCHES_STORAGE_KEY,
  newScoreKeeperMatch,
  readScoreKeeperMatches,
  type ScoreKeeperMatch,
} from "./score-keeper-storage";

function fresh(sport: ScoreKeeperMatch["sport"] = "gaelic"): ScoreKeeperMatch {
  return newScoreKeeperMatch({
    sport, venue: "", matchType: "league", halfDurationMinutes: 30,
    home: { name: "Ballylanders" }, away: { name: "Galbally" },
  });
}

const stored = () => readScoreKeeperMatches()[0];
const tap = (name: string) => fireEvent.click(screen.getByRole("button", { name }));

beforeEach(() => {
  window.localStorage.clear();
  vi.useFakeTimers();
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("Score Keeper capture", () => {
  it("offers five one-tap buttons per team; capture is disabled until the match starts", () => {
    render(<ScoreKeeperScreen match={fresh()} onExit={() => {}} />);
    for (const team of ["Ballylanders", "Galbally"]) {
      for (const label of ["Goal", "Point", "2-Pointer", "Shot Missed", "Wide"]) {
        expect(screen.getByRole("button", { name: `${team} ${label}` }).hasAttribute("disabled")).toBe(true);
      }
    }
    expect(readScoreKeeperMatches()).toEqual([]); // nothing stored before kick-off
  });

  it("hurling has no 2-Pointer; football, ladies football and camogie do", () => {
    expect(twoPointersApply("hurling")).toBe(false);
    expect(twoPointersApply("gaelic")).toBe(true);
    expect(twoPointersApply("ladies_football")).toBe(true);
    expect(twoPointersApply("camogie")).toBe(true);
    render(<ScoreKeeperScreen match={fresh("hurling")} onExit={() => {}} />);
    expect(screen.queryByRole("button", { name: "Ballylanders 2-Pointer" })).toBeNull();
  });

  it("records each tap once, updates the score and saves immediately", () => {
    render(<ScoreKeeperScreen match={fresh()} onExit={() => {}} />);
    tap("Start match");
    act(() => { vi.advanceTimersByTime(65_000); });
    tap("Ballylanders Goal");
    tap("Ballylanders Point");
    tap("Ballylanders 2-Pointer");
    tap("Ballylanders Wide");
    tap("Galbally Shot Missed");

    expect(screen.getByText("1-03")).toBeTruthy();
    expect(screen.getByText("Ballylanders lead by 6")).toBeTruthy();
    const m = stored();
    expect(m.events.map((e) => `${e.teamSide}:${e.kind}`)).toEqual([
      "FOR:GOAL", "FOR:POINT", "FOR:TWO_POINTER", "FOR:WIDE", "OPP:SHOT",
    ]);
    expect(m.events[0].half).toBe(1);
    expect(m.events[0].matchClockSeconds).toBeGreaterThanOrEqual(64);
    expect(m.matchState).toBe("FIRST_HALF");
  });

  it("labels the live shooting line as based on recorded shots", () => {
    render(<ScoreKeeperScreen match={fresh()} onExit={() => {}} />);
    expect(screen.getByText("Based on recorded shots")).toBeTruthy();
    expect(shootingLabel("SECOND_HALF", { HT: true })).toBe("Based on recorded shots");
    expect(shootingLabel("HALF_TIME", { HT: true })).toBe("All 1st-half shots recorded");
    expect(shootingLabel("FULL_TIME", { FT: true })).toBe("All shots recorded");
    expect(shootingLabel("FULL_TIME", { FT: false })).toBe("Based on recorded shots");
  });

  it("undo removes the last event and the removal is saved", () => {
    render(<ScoreKeeperScreen match={fresh()} onExit={() => {}} />);
    tap("Start match");
    tap("Galbally Point");
    tap("Galbally Goal");
    tap("↶ Undo");
    expect(stored().events.map((e) => e.kind)).toEqual(["POINT"]);
    expect(screen.getByText(/Removed: Galbally Goal/)).toBeTruthy();
  });

  it("half-time: confirm, answer the shooting question, then the second half restarts the clock", () => {
    render(<ScoreKeeperScreen match={fresh()} onExit={() => {}} />);
    tap("Start match");
    act(() => { vi.advanceTimersByTime(31 * 60_000); });
    tap("Ballylanders Point");
    tap("Half-time…");
    tap("Confirm half-time");
    expect(stored().matchState).toBe("HALF_TIME");
    tap("Yes, all shots recorded");
    expect(stored().shootingComplete).toEqual({ HT: true });
    expect(screen.getByText("Shooting stats included — all shots recorded.")).toBeTruthy();

    // Correcting the answer is kept with the match.
    tap("Change");
    tap("No, share the score only");
    expect(stored().shootingComplete).toEqual({ HT: false });

    tap("Start 2nd half");
    act(() => { vi.advanceTimersByTime(5_000); });
    tap("Galbally Goal");
    const m = stored();
    expect(m.matchState).toBe("SECOND_HALF");
    expect(m.half).toBe(2);
    const last = m.events[m.events.length - 1];
    expect(last.half).toBe(2);
    expect(last.matchClockSeconds).toBeLessThan(10);
  });

  it("full-time is stored and the shooting answer is asked for the whole match", () => {
    render(<ScoreKeeperScreen match={{ ...fresh(), matchState: "SECOND_HALF", half: 2 }} onExit={() => {}} />);
    tap("Full-time…");
    tap("Confirm full-time");
    expect(screen.getByText(/for the whole match/)).toBeTruthy();
    tap("No, share the score only");
    expect(stored()).toMatchObject({ matchState: "FULL_TIME", shootingComplete: { FT: false } });
    expect(screen.getByRole("button", { name: "Share full-time graphic" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Share half-time graphic" })).toBeTruthy();
  });

  it("Match Timeline opens at half-time, reflects Undo, and filters to scores", () => {
    render(<ScoreKeeperScreen match={fresh()} onExit={() => {}} />);
    tap("Start match");
    act(() => { vi.advanceTimersByTime(185_000); });
    tap("Ballylanders Point");
    act(() => { vi.advanceTimersByTime(60_000); });
    tap("Galbally Wide");
    tap("Galbally Goal");
    tap("↶ Undo");
    tap("Half-time…");
    tap("Confirm half-time");
    tap("Yes, all shots recorded");
    tap("Match Timeline");

    const dialog = screen.getByRole("dialog", { name: "Match Timeline" });
    expect(dialog.textContent).toContain("First half");
    expect(dialog.textContent).toContain("03:05");
    expect(dialog.textContent).toContain("04:05");
    expect(dialog.textContent).toContain("Wide");
    expect(dialog.textContent).not.toContain("Goal"); // undone
    expect(dialog.textContent).toContain("Half-time");
    expect(dialog.textContent).toContain("Ballylanders 0-01 (1) · Galbally 0-00 (0)");

    tap("Scores Only");
    expect(screen.getByRole("dialog", { name: "Match Timeline" }).textContent).not.toContain("Wide");
    tap("All Events");
    expect(screen.getByRole("dialog", { name: "Match Timeline" }).textContent).toContain("Wide");
    tap("← Back");
    expect(screen.queryByRole("dialog", { name: "Match Timeline" })).toBeNull();
  });

  it("Match Timeline is offered at full-time too", () => {
    render(<ScoreKeeperScreen match={{ ...fresh(), matchState: "FULL_TIME", half: 2 }} onExit={() => {}} />);
    tap("Match Timeline");
    expect(screen.getByRole("dialog", { name: "Match Timeline" })).toBeTruthy();
  });

  it("cancelling half-time leaves the match in play", () => {
    render(<ScoreKeeperScreen match={fresh()} onExit={() => {}} />);
    tap("Start match");
    tap("Half-time…");
    tap("Cancel");
    expect(stored().matchState).toBe("FIRST_HALF");
  });

  it("recovers a saved match mid-half with the clock paused at the saved time", () => {
    const saved = { ...fresh(), matchState: "FIRST_HALF" as const, clockSeconds: 754,
      events: [{ id: "a", kind: "POINT" as const, teamSide: "FOR" as const, half: 1 as const, matchClockSeconds: 700, createdAt: 1 }] };
    render(<ScoreKeeperScreen match={saved} onExit={() => {}} />);
    expect(screen.getByText("12:34")).toBeTruthy();
    expect(screen.getByText("0-01")).toBeTruthy();
    tap("Clock paused — tap to resume");
    act(() => { vi.advanceTimersByTime(3_000); });
    expect(screen.getByText("12:37")).toBeTruthy();
  });

  it("flushes the latest clock when the page is hidden", () => {
    render(<ScoreKeeperScreen match={fresh()} onExit={() => {}} />);
    tap("Start match");
    tap("Ballylanders Point");
    act(() => { vi.advanceTimersByTime(90_000); });
    Object.defineProperty(document, "visibilityState", { value: "hidden", configurable: true });
    act(() => { document.dispatchEvent(new Event("visibilitychange")); });
    expect(stored().clockSeconds).toBeGreaterThanOrEqual(89);
    Object.defineProperty(document, "visibilityState", { value: "visible", configurable: true });
  });

  it("shows a failed save immediately and asks before leaving unsaved changes", () => {
    const onExit = vi.fn();
    render(<ScoreKeeperScreen match={fresh()} onExit={onExit} />);
    tap("Start match");
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new DOMException("quota", "QuotaExceededError");
    });
    tap("Ballylanders Point");
    expect(screen.getByText("Not saved")).toBeTruthy();
    expect(screen.getAllByText(/storage full/).length).toBeGreaterThan(0);
    tap("‹ Exit");
    expect(onExit).not.toHaveBeenCalled();
    expect(screen.getByText("This match isn’t saved")).toBeTruthy();
  });

  it("never writes outside its own store", () => {
    render(<ScoreKeeperScreen match={fresh()} onExit={() => {}} />);
    tap("Start match");
    tap("Ballylanders Goal");
    expect(Object.keys(window.localStorage)).toEqual([SCORE_KEEPER_MATCHES_STORAGE_KEY]);
  });
});
