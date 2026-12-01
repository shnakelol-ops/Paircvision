// @vitest-environment jsdom
/**
 * Kickout / puckout owner toggle — the intentional reset to OUR K/O.
 *
 * Owner-approved design (Player Influence Checkpoint 0): to keep live capture
 * to the fewest taps, the analyst selects THEIR K/O (THEIR P/O) only for an
 * opposition restart, and the toggle returns to OUR K/O (OUR P/O) after every
 * capture. There is no persistent owner selection and no owner prediction.
 *
 * These tests drive the real live screen and read what was actually stored, so
 * a change to that behaviour — a sticky toggle, a remembered or predicted
 * owner, an extra prompt — fails here. They change no production code.
 */
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ProTaggerLiveScreen } from "./ProTaggerLiveScreen";
import { PRO_TAGGER_MATCHES_STORAGE_KEY, type ProTaggerSavedMatch } from "./pro-tagger-storage";
import { buildDefaultSquad, type ProTaggerSession, type ProTaggerSport } from "./pro-tagger-session";

function sessionFor(sport: ProTaggerSport): ProTaggerSession {
  return {
    id: `owner-reset-${sport}`,
    sport,
    homeTeamName: "Ballyboden",
    awayTeamName: "Na Fianna",
    venue: "Home ground",
    matchType: "league",
    attackDirection: "right",
    halfDurationMinutes: 30,
    createdAt: 1_790_000_000_000,
    homeSquad: buildDefaultSquad("HOME"),
    awaySquad: buildDefaultSquad("AWAY"),
  };
}

type StoredRestart = Pick<ProTaggerSavedMatch["events"][number], "kind" | "teamSide" | "restartOwner" | "tags">;

function storedRestarts(sessionId: string): StoredRestart[] {
  const raw = window.localStorage.getItem(PRO_TAGGER_MATCHES_STORAGE_KEY);
  const match = raw ? (JSON.parse(raw) as ProTaggerSavedMatch[]).find((m) => m.id === sessionId) : undefined;
  return (match?.events ?? [])
    .filter((e) => e.kind === "KICKOUT_WON" || e.kind === "KICKOUT_CONCEDED")
    .map(({ kind, teamSide, restartOwner, tags }) => ({ kind, teamSide, restartOwner, tags }));
}

const tick = (ms: number) => act(() => { vi.advanceTimersByTime(ms); });
const click = (el: Element) => act(() => { fireEvent.click(el); });
const button = (name: string) => screen.getByRole("button", { name });

function start(sport: ProTaggerSport) {
  render(<ProTaggerLiveScreen session={sessionFor(sport)} onEnd={() => {}} />);
  click(button("▶ Start"));
  tick(10_000);
}

/** Our row's restart tile (the row tapped names the team that WON the ball). */
function tapOurRowRestart(tile: "Clean" | "Break" | "Foul") {
  click(button(tile));
}

/** Player step skipped, pitch tapped, confirmation allowed to finish: back to the grid. */
function completeCapture() {
  click(button("No player / Unknown"));
  act(() => { fireEvent.pointerDown(screen.getByLabelText("Pitch - tap to place event")); });
  tick(800);
}

beforeEach(() => {
  vi.useFakeTimers({ now: new Date("2026-11-30T14:00:00Z") });
  window.localStorage.clear();
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.useRealTimers();
});

describe("Kickout owner toggle starts on OUR K/O", () => {
  it("a restart captured without touching the toggle is stored as our own kickout", () => {
    const s = sessionFor("gaelic");
    start("gaelic");
    tapOurRowRestart("Clean");
    completeCapture();
    expect(storedRestarts(s.id)).toEqual([
      { kind: "KICKOUT_WON", teamSide: "FOR", restartOwner: "FOR", tags: ["CLEAN"] },
    ]);
  });
});

describe("THEIR K/O applies to one capture only, then the toggle returns to OUR K/O", () => {
  it("THEIR K/O is stored for the restart it was selected for; the next restart is ours again", () => {
    const s = sessionFor("gaelic");
    start("gaelic");

    click(button("THEIR K/O"));
    tapOurRowRestart("Break"); // we won their kickout
    completeCapture();

    tapOurRowRestart("Clean"); // toggle not touched
    completeCapture();

    expect(storedRestarts(s.id)).toEqual([
      { kind: "KICKOUT_CONCEDED", teamSide: "OPP", restartOwner: "OPP", tags: ["BREAK"] },
      { kind: "KICKOUT_WON", teamSide: "FOR", restartOwner: "FOR", tags: ["CLEAN"] },
    ]);
  });

  it("repeated opposition kickouts never make THEIR K/O the default (no remembered or predicted owner)", () => {
    const s = sessionFor("gaelic");
    start("gaelic");

    for (let i = 0; i < 3; i++) {
      click(button("THEIR K/O"));
      tapOurRowRestart("Clean");
      completeCapture();
    }
    tapOurRowRestart("Foul"); // toggle not touched after three opposition kickouts in a row
    completeCapture();

    const owners = storedRestarts(s.id).map((e) => e.restartOwner);
    expect(owners).toEqual(["OPP", "OPP", "OPP", "FOR"]);
  });

  it("a cancelled capture also returns the toggle to OUR K/O", () => {
    const s = sessionFor("gaelic");
    start("gaelic");

    click(button("THEIR K/O"));
    tapOurRowRestart("Clean");
    click(button("Cancel")); // abandoned at the player step: nothing stored
    expect(storedRestarts(s.id)).toEqual([]);

    tapOurRowRestart("Clean");
    completeCapture();
    expect(storedRestarts(s.id).map((e) => e.restartOwner)).toEqual(["FOR"]);
  });

  it("a THEIR K/O selection left unused at half time does not carry into the second half", () => {
    const s = sessionFor("gaelic");
    start("gaelic");

    click(button("THEIR K/O")); // selected, never used
    click(button("HT"));
    click(button("End Half"));
    click(button("START SECOND HALF"));
    tick(5_000);

    tapOurRowRestart("Clean");
    completeCapture();
    expect(storedRestarts(s.id).map((e) => e.restartOwner)).toEqual(["FOR"]);
  });
});

describe("Puckout wording, same reset (hurling and camogie)", () => {
  it.each(["hurling", "camogie"] as const)("%s: THEIR P/O for one capture, then OUR P/O again", (sport) => {
    const s = sessionFor(sport);
    start(sport);
    expect(button("OUR P/O")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "THEIR K/O" })).toBeNull();

    click(button("THEIR P/O"));
    tapOurRowRestart("Clean");
    completeCapture();
    tapOurRowRestart("Clean");
    completeCapture();

    expect(storedRestarts(s.id).map((e) => e.restartOwner)).toEqual(["OPP", "FOR"]);
  });
});

describe("No extra capture step", () => {
  it("a restart needs exactly tile → player → pitch: no owner prompt or confirmation appears", () => {
    const s = sessionFor("gaelic");
    start("gaelic");
    click(button("THEIR K/O"));
    tapOurRowRestart("Clean");
    // The very next screen is the existing player picker, then the pitch.
    expect(button("No player / Unknown")).toBeTruthy();
    click(button("No player / Unknown"));
    expect(screen.getByLabelText("Pitch - tap to place event")).toBeTruthy();
    act(() => { fireEvent.pointerDown(screen.getByLabelText("Pitch - tap to place event")); });
    expect(storedRestarts(s.id)).toHaveLength(1);
  });
});
