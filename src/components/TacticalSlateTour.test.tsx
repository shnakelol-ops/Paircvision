// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { act, cleanup, render, renderHook, screen } from "@testing-library/react";

import {
  ADD_PHASE_NEEDS_MOVE_HINT,
  SET_START_NEEDS_MOVE_HINT,
  TACTICAL_SLATE_TOUR_STORAGE_KEY,
  TOUR_COMPLETION_MESSAGE,
  TacticalSlateTourOverlay,
  positionsDiffer,
  readPlayerPositions,
  readTacticalSlateTourState,
  useTacticalSlateTour,
  writeTacticalSlateTourState,
  type PlayerPositions,
  type TacticalSlateTourOptions,
} from "./TacticalSlateTour";

const at = (x: number, y: number): PlayerPositions => ({ p1: { x, y }, p2: { x: 50, y: 50 } });

beforeEach(() => window.localStorage.clear());
afterEach(cleanup);

describe("player position helpers (read-only)", () => {
  it("reads id/x/y from board-state players and ignores malformed entries", () => {
    const positions = readPlayerPositions({
      players: [{ id: "a", x: 10, y: 20, kit: "x" }, { id: "b", x: "no", y: 1 }, null, { x: 1, y: 2 }, { id: "c", x: NaN, y: 3 }],
    });
    expect(positions).toEqual({ a: { x: 10, y: 20 } });
    expect(readPlayerPositions(null)).toBeNull();
    expect(readPlayerPositions({ players: [] })).toBeNull();
  });

  it("identical positions and sub-threshold jitter are not movement", () => {
    expect(positionsDiffer(at(10, 10), at(10, 10))).toBe(false);
    expect(positionsDiffer(at(10, 10), at(10.4, 10.3))).toBe(false);
  });

  it("a real drag counts as movement; missing snapshots never do", () => {
    expect(positionsDiffer(at(10, 10), at(14, 10))).toBe(true);
    expect(positionsDiffer(null, at(1, 1))).toBe(false);
    expect(positionsDiffer(at(1, 1), null)).toBe(false);
  });

  it("only players present in both snapshots are compared", () => {
    expect(positionsDiffer({ a: { x: 1, y: 1 } }, { b: { x: 90, y: 90 } })).toBe(false);
  });
});

describe("tour preference storage", () => {
  it("round-trips offered/completed and ignores junk", () => {
    expect(readTacticalSlateTourState()).toBeNull();
    writeTacticalSlateTourState("offered");
    expect(readTacticalSlateTourState()).toBe("offered");
    window.localStorage.setItem(TACTICAL_SLATE_TOUR_STORAGE_KEY, "garbage");
    expect(readTacticalSlateTourState()).toBeNull();
  });

  it("never downgrades completed to offered", () => {
    writeTacticalSlateTourState("completed");
    writeTacticalSlateTourState("offered");
    expect(readTacticalSlateTourState()).toBe("completed");
  });

  it("uses its own key, distinct from the homepage tour", () => {
    expect(TACTICAL_SLATE_TOUR_STORAGE_KEY).not.toBe("paircvision_guided_tour_v1");
  });

  it("does not throw when storage is unavailable", () => {
    const original = Storage.prototype.setItem;
    Storage.prototype.setItem = () => {
      throw new Error("quota");
    };
    try {
      expect(() => writeTacticalSlateTourState("completed")).not.toThrow();
    } finally {
      Storage.prototype.setItem = original;
    }
  });
});

function setup(initial: Partial<TacticalSlateTourOptions> = {}) {
  const board = { positions: at(10, 10) as PlayerPositions | null };
  const props: TacticalSlateTourOptions = {
    readPositions: () => board.positions,
    isPlaying: false,
    isPaused: false,
    pauseReason: null,
    ...initial,
  };
  const hook = renderHook((p: TacticalSlateTourOptions) => useTacticalSlateTour(p), { initialProps: props });
  const update = (patch: Partial<TacticalSlateTourOptions>) => hook.rerender({ ...props, ...patch, readPositions: props.readPositions });
  return { board, hook, update, props };
}

describe("useTacticalSlateTour state machine", () => {
  it("is inactive until started — never auto-launches", () => {
    const { hook } = setup();
    expect(hook.result.current.active).toBe(false);
    expect(hook.result.current.step).toBeNull();
  });

  it("start() begins at step 1 and records the offer as answered", () => {
    const { hook } = setup();
    act(() => hook.result.current.start());
    expect(hook.result.current.step).toBe(1);
    expect(readTacticalSlateTourState()).toBe("offered");
  });

  it("Set Start without moving a player does not advance and explains why", () => {
    const { hook } = setup();
    act(() => hook.result.current.start());
    act(() => hook.result.current.reportSetStart());
    expect(hook.result.current.step).toBe(1);
    expect(hook.result.current.hint).toBe(SET_START_NEEDS_MOVE_HINT);
  });

  it("Set Start after a real move advances to step 2 and clears the hint", () => {
    const { hook, board } = setup();
    act(() => hook.result.current.start());
    act(() => hook.result.current.reportSetStart());
    board.positions = at(30, 40);
    act(() => hook.result.current.reportSetStart());
    expect(hook.result.current.step).toBe(2);
    expect(hook.result.current.hint).toBeNull();
  });

  it("Add Phase with identical positions does not advance; after a new move it does", () => {
    const { hook, board } = setup();
    act(() => hook.result.current.start());
    board.positions = at(30, 40);
    act(() => hook.result.current.reportSetStart());
    act(() => hook.result.current.reportAddPhase());
    expect(hook.result.current.step).toBe(2);
    expect(hook.result.current.hint).toBe(ADD_PHASE_NEEDS_MOVE_HINT);
    board.positions = at(60, 40);
    act(() => hook.result.current.reportAddPhase());
    expect(hook.result.current.step).toBe(3);
  });

  it("ignores signals that belong to other steps", () => {
    const { hook, board } = setup();
    act(() => hook.result.current.start());
    board.positions = at(70, 70);
    act(() => hook.result.current.reportAddPhase());
    act(() => hook.result.current.reportSaved());
    expect(hook.result.current.step).toBe(1);
    expect(readTacticalSlateTourState()).toBe("offered");
  });

  function toStep3() {
    const ctx = setup();
    act(() => ctx.hook.result.current.start());
    ctx.board.positions = at(30, 40);
    act(() => ctx.hook.result.current.reportSetStart());
    ctx.board.positions = at(60, 40);
    act(() => ctx.hook.result.current.reportAddPhase());
    expect(ctx.hook.result.current.step).toBe(3);
    return ctx;
  }

  it("step 3 advances only when playback finishes on its own", () => {
    const { hook, board, update } = toStep3();
    update({ isPlaying: true });
    expect(hook.result.current.step).toBe(3);
    board.positions = at(60, 40); // playback ended on the last phase
    update({ isPlaying: false });
    expect(hook.result.current.step).toBe(4);
  });

  it("a Pause is not 'watched'", () => {
    const { hook, update } = toStep3();
    update({ isPlaying: true });
    update({ isPlaying: false, isPaused: true });
    expect(hook.result.current.step).toBe(3);
  });

  it("a Reset back to the start shape is not 'watched'", () => {
    const { hook, board, update } = toStep3();
    update({ isPlaying: true });
    board.positions = at(30, 40); // reset: back at the Set Start positions
    update({ isPlaying: false });
    expect(hook.result.current.step).toBe(3);
  });

  it("playback that finished before step 3 never counts", () => {
    const { hook, board, update } = setup();
    update({ isPlaying: true });
    act(() => hook.result.current.start());
    board.positions = at(30, 40);
    act(() => hook.result.current.reportSetStart());
    board.positions = at(60, 40);
    act(() => hook.result.current.reportAddPhase());
    update({ isPlaying: false });
    expect(hook.result.current.step).toBe(3);
  });

  function toStep4() {
    const ctx = toStep3();
    ctx.update({ isPlaying: true });
    ctx.update({ isPlaying: false });
    expect(ctx.hook.result.current.step).toBe(4);
    return ctx;
  }

  it("step 4 completes only on a confirmed save, then persists completion", () => {
    const { hook } = toStep4();
    expect(readTacticalSlateTourState()).toBe("offered");
    act(() => hook.result.current.reportSaved());
    expect(hook.result.current.step).toBeNull();
    expect(hook.result.current.completionVisible).toBe(true);
    expect(readTacticalSlateTourState()).toBe("completed");
  });

  it("a failed save keeps step 4, shows the reason and never records completion", () => {
    const { hook } = toStep4();
    act(() => hook.result.current.reportSaveFailed("Board limit reached"));
    expect(hook.result.current.step).toBe(4);
    expect(hook.result.current.saveError).toBe("Board limit reached");
    expect(hook.result.current.completionVisible).toBe(false);
    expect(readTacticalSlateTourState()).toBe("offered");
    act(() => hook.result.current.reportSaved());
    expect(hook.result.current.step).toBeNull();
    expect(hook.result.current.saveError).toBeNull();
  });

  it("a save failure outside step 4 is ignored", () => {
    const { hook } = setup();
    act(() => hook.result.current.start());
    act(() => hook.result.current.reportSaveFailed("x"));
    expect(hook.result.current.saveError).toBeNull();
  });

  it("exit() ends the tour without completing it, from every step", () => {
    for (const target of [1, 2, 3, 4] as const) {
      window.localStorage.clear();
      const ctx = setup();
      act(() => ctx.hook.result.current.start());
      if (target >= 2) {
        ctx.board.positions = at(30, 40);
        act(() => ctx.hook.result.current.reportSetStart());
      }
      if (target >= 3) {
        ctx.board.positions = at(60, 40);
        act(() => ctx.hook.result.current.reportAddPhase());
      }
      if (target >= 4) {
        ctx.update({ isPlaying: true });
        ctx.update({ isPlaying: false });
      }
      expect(ctx.hook.result.current.step).toBe(target);
      act(() => ctx.hook.result.current.exit());
      expect(ctx.hook.result.current.active).toBe(false);
      expect(readTacticalSlateTourState()).not.toBe("completed");
    }
  });

  it("start() restarts from step 1 at any step and clears stale hints/errors", () => {
    const { hook, board } = setup();
    act(() => hook.result.current.start());
    board.positions = at(30, 40);
    act(() => hook.result.current.reportSetStart());
    act(() => hook.result.current.reportAddPhase());
    expect(hook.result.current.hint).not.toBeNull();
    act(() => hook.result.current.start());
    expect(hook.result.current.step).toBe(1);
    expect(hook.result.current.hint).toBeNull();
  });

  it("holds its place while paused for Full View / Goal View and resumes after", () => {
    const { hook, board, update } = setup();
    act(() => hook.result.current.start());
    update({ pauseReason: "fullView" });
    expect(hook.result.current.paused).toBe(true);
    expect(hook.result.current.step).toBe(1);
    update({ pauseReason: null });
    expect(hook.result.current.paused).toBe(false);
    board.positions = at(30, 40);
    act(() => hook.result.current.reportSetStart());
    expect(hook.result.current.step).toBe(2);
    update({ pauseReason: "goalView" });
    expect(hook.result.current.paused).toBe(true);
    expect(hook.result.current.pauseReason).toBe("goalView");
  });
});

describe("TacticalSlateTourOverlay", () => {
  const noop = () => {};
  const base = {
    paused: false,
    pauseReason: null,
    hint: null,
    saveError: null,
    completionVisible: false,
    targetRef: null,
    onSkip: noop,
    onRestart: noop,
    onDismissCompletion: noop,
  } as const;

  it("shows the step indicator and copy, with Skip and Restart but no Next button", () => {
    render(<TacticalSlateTourOverlay {...base} step={2} />);
    expect(screen.getByText(/Step 2 of 4/)).toBeTruthy();
    expect(screen.getByText("Create your movement")).toBeTruthy();
    expect(screen.getByText("Move a player again, then tap Add Phase.")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Skip" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Restart" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: /next/i })).toBeNull();
  });

  it("uses the approved step copy", () => {
    const { rerender } = render(<TacticalSlateTourOverlay {...base} step={1} />);
    expect(screen.getByText("Set your starting position")).toBeTruthy();
    rerender(<TacticalSlateTourOverlay {...base} step={3} />);
    expect(screen.getByText("Bring your tactics to life")).toBeTruthy();
    rerender(<TacticalSlateTourOverlay {...base} step={4} />);
    expect(screen.getByText("Save your first play")).toBeTruthy();
  });

  it("renders nothing in Full View, a paused notice in Goal View", () => {
    const { container, rerender } = render(<TacticalSlateTourOverlay {...base} step={1} paused pauseReason="fullView" />);
    expect(container.innerHTML).toBe("");
    rerender(<TacticalSlateTourOverlay {...base} step={1} paused pauseReason="goalView" />);
    expect(screen.getByTestId("slate-tour-paused")).toBeTruthy();
  });

  it("shows the approved completion message", () => {
    render(<TacticalSlateTourOverlay {...base} step={null} completionVisible />);
    expect(screen.getByText(TOUR_COMPLETION_MESSAGE)).toBeTruthy();
    expect(TOUR_COMPLETION_MESSAGE).toBe(
      "Your first tactical play is ready! You can now create, animate and save your own tactical boards.",
    );
  });

  it("shows a save error without claiming success", () => {
    render(<TacticalSlateTourOverlay {...base} step={4} saveError="Your board was not saved: limit." />);
    expect(screen.getByTestId("slate-tour-save-error").textContent).toContain("not saved");
    expect(screen.queryByTestId("slate-tour-complete")).toBeNull();
  });
});
