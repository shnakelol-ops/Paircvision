// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";

// A live Pixi surface cannot be constructed under jsdom (no WebGL), so the
// engine is replaced by a recording fake. Everything else is the real page.
type FakeOptions = Record<string, ((...args: unknown[]) => void) | undefined>;
const engine = vi.hoisted(() => ({
  hosts: [] as HTMLElement[],
  options: null as null | Record<string, ((...args: unknown[]) => void) | undefined>,
  surface: null as null | Record<string, ReturnType<typeof vi.fn>>,
  destroyCount: 0,
  /** Mutable fake board: the tour tests drag players by editing this. */
  board: { players: [] as Array<Record<string, unknown>> },
}));

vi.mock("../engine/pixi/createTacticalPadLiteSurface", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../engine/pixi/createTacticalPadLiteSurface")>()),
  createTacticalPadLiteSurface: vi.fn(async (host: HTMLElement, options: FakeOptions) => {
    engine.hosts.push(host);
    engine.options = options;
    const methods: Record<string, ReturnType<typeof vi.fn>> = {
      exportBoardState: vi.fn(() => ({
        players: JSON.parse(JSON.stringify(engine.board.players)),
        items: [],
        drawings: [],
        phases: [],
        movementPaths: [],
      })),
      getTacticalPlayer: vi.fn((playerId: string) => ({ id: playerId, number: 7, team: "BLUE" })),
      getShapeLockState: vi.fn(() => ({ mode: "off", memberIds: [] })),
      getShapeLinksState: vi.fn(() => ({
        isSelectMode: false,
        selectedCount: 0,
        isSelectionClosed: false,
        showShapeLinks: true,
        links: [],
      })),
      hasFreeDrawContent: vi.fn(() => false),
      getCanvas: vi.fn(() => null),
      exportImageCanvas: vi.fn(() => null),
      importBoardState: vi.fn(() => true),
      destroy: vi.fn(() => {
        engine.destroyCount += 1;
      }),
    };
    const surface = new Proxy(methods, {
      get(target, key) {
        if (typeof key !== "string" || key === "then") return undefined;
        if (!target[key]) target[key] = vi.fn();
        return target[key];
      },
    });
    engine.surface = surface;
    return surface;
  }),
}));

// The real canvas recorder needs MediaRecorder/captureStream (absent in
// jsdom). This stand-in keeps the hook's contract — React state for the
// phase/blob, the same onBeforeCountdown/onComplete callbacks — so the page's
// wiring to the existing recording system is exercised, not a copy of it.
type RecorderParams = { onBeforeCountdown?: () => void; onComplete?: () => void };
const recorder = vi.hoisted(() => ({
  initialPhase: "idle" as string,
  setPhase: null as null | ((phase: string) => void),
  setBlob: null as null | ((blob: Blob | null) => void),
  params: null as null | RecorderParams,
  startCountdown: null as null | ReturnType<typeof vi.fn>,
  stopRecording: null as null | ReturnType<typeof vi.fn>,
  dismissRecord: null as null | ReturnType<typeof vi.fn>,
}));

vi.mock("../features/shared/useCanvasRecorder", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../features/shared/useCanvasRecorder")>();
  const React = await import("react");
  return {
    ...actual,
    useCanvasRecorder: (params: RecorderParams) => {
      const [recordPhase, setRecordPhase] = React.useState(recorder.initialPhase);
      const [recordBlob, setRecordBlob] = React.useState<Blob | null>(null);
      recorder.setPhase = setRecordPhase;
      recorder.setBlob = setRecordBlob;
      recorder.params = params;
      return {
        recordPhase,
        setRecordPhase,
        recordCountdown: 3,
        recordElapsed: 0,
        recordBlob,
        recordBlobUrl: null,
        recordHasAudio: false,
        recordMimeType: "video/webm",
        micStatus: "off",
        isSharing: false,
        canRecord: () => true,
        startCountdown: recorder.startCountdown,
        startCountdownWithVoice: vi.fn(async () => {}),
        stopRecording: recorder.stopRecording,
        dismissRecord: recorder.dismissRecord,
        saveClip: vi.fn(),
        shareClip: vi.fn(async () => {}),
      };
    },
  };
});

import TacticalPadLiteClean from "./TacticalPadLiteClean";
import { OverlayPortalProvider } from "../overlay/OverlayPortalContext";

async function renderSlate() {
  const view = render(
    <OverlayPortalProvider>
      <TacticalPadLiteClean />
    </OverlayPortalProvider>,
  );
  // Let the (fake) async surface creation resolve.
  await act(async () => {
    await Promise.resolve();
    await Promise.resolve();
  });
  return view;
}


import {
  QUICKBOARD_ACTIVE_DRAFT_STORAGE_KEY,
  loadAllBoards,
  loadQuickBoardDraft,
  saveBoard,
  saveQuickBoardDraft,
} from "../features/quickboard/storage/quickboard-storage";
import { TACTICAL_SLATE_TOUR_STORAGE_KEY, TOUR_COMPLETION_MESSAGE } from "../components/TacticalSlateTour";

const fire = (name: string, ...args: unknown[]) =>
  act(() => {
    engine.options?.[name]?.(...args);
  });

const player = (id: string, x: number, y: number) => ({
  id,
  number: Number(id.replace(/\D/g, "")) || 1,
  team: "BLUE",
  teamColor: "blue",
  x,
  y,
});
const PRISTINE = () => [player("b1", 20, 30), player("b2", 40, 60)];

/** Drag a player: the page only ever reads positions through exportBoardState. */
const dragPlayer = (id: string, x: number, y: number) => {
  const p = engine.board.players.find((entry) => entry.id === id)!;
  p.x = x;
  p.y = y;
};

/** Run the page's real autosave tick without waiting for its 1.2 s interval. */
const autosaveNow = () =>
  act(() => {
    const original = Object.getOwnPropertyDescriptor(Document.prototype, "visibilityState");
    Object.defineProperty(document, "visibilityState", { configurable: true, get: () => "hidden" });
    document.dispatchEvent(new Event("visibilitychange"));
    if (original) Object.defineProperty(document, "visibilityState", { configurable: true, get: () => "visible" });
  });

const settle = () =>
  act(async () => {
    await Promise.resolve();
    await Promise.resolve();
  });

const click = async (name: string | RegExp) => {
  fireEvent.click(screen.getByRole("button", { name }));
  await settle();
};

const card = () => screen.queryByTestId("slate-tour-card");
const stepText = () => card()?.textContent ?? "";

async function startTourFromMenu() {
  fireEvent.click(screen.getByRole("button", { name: "Open actions" }));
  await click(/How to use Tactical Slate/);
}

const storedBoards = () => loadAllBoards("");
const draftRaw = () => window.localStorage.getItem(QUICKBOARD_ACTIVE_DRAFT_STORAGE_KEY);

/** Clean board: autosave has taken its pristine baseline. */
async function renderCleanSlate() {
  const view = await renderSlate();
  if (!window.localStorage.getItem(TACTICAL_SLATE_TOUR_STORAGE_KEY)) {
    await screen.findByTestId("slate-tour-offer");
  }
  autosaveNow();
  return view;
}

beforeEach(() => {
  engine.hosts = [];
  engine.options = null;
  engine.surface = null;
  engine.destroyCount = 0;
  engine.board.players = PRISTINE();
  recorder.initialPhase = "idle";
  recorder.startCountdown = vi.fn();
  recorder.stopRecording = vi.fn();
  recorder.dismissRecord = vi.fn();
  window.localStorage.clear();
  window.sessionStorage.clear();
  window.history.replaceState(null, "", "/vision-board");
  vi.stubGlobal(
    "matchMedia",
    vi.fn((query: string) => ({
      matches: query.includes("landscape"),
      media: query,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      addListener: vi.fn(),
      removeListener: vi.fn(),
    })),
  );
  Object.defineProperty(window, "innerWidth", { configurable: true, value: 1280 });
  Object.defineProperty(window, "innerHeight", { configurable: true, value: 800 });
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

/** Mirrors the real engine: a new board resets players to the pristine layout. */
/** Effective token appearance of the fake engine (what the real engine would be drawing). */
const appearance = { style: "vision-v3", compact: false, mini: false };
const wireNewBoard = () => {
  appearance.style = "vision-v3";
  appearance.compact = false;
  appearance.mini = false;
  const surface = engine.surface!;
  surface.setTacticalTokenStyle.mockImplementation((v: string) => {
    appearance.style = v;
  });
  surface.setCompactPlayerTokens.mockImplementation((v: boolean) => {
    appearance.compact = v;
  });
  surface.setMiniPlayerTokens.mockImplementation((v: boolean) => {
    appearance.mini = v;
  });
  surface.newBoard.mockImplementation(() => {
    engine.board.players = PRISTINE();
    // The real engine resets to the surface defaults and reports them.
    appearance.style = "vision-v3";
    appearance.compact = false;
    appearance.mini = false;
    engine.options?.onPlayerTokenSettingsChange?.({ style: "vision-v3", size: "normal" });
  });
};

/** Drives the tour to the given step with real clicks on the real controls. */
async function driveToStep(target: 1 | 2 | 3 | 4) {
  await startTourFromMenu();
  if (target === 1) return;
  dragPlayer("b1", 55, 25);
  await click("Set Start");
  if (target === 2) return;
  dragPlayer("b1", 75, 40);
  await click("Add Phase");
  fire("onPhaseCountChange", 1);
  if (target === 3) return;
  await click("Play");
  fire("onPlaybackStateChange", { isPlaying: true, isPaused: false });
  fire("onPlaybackStateChange", { isPlaying: false, isPaused: false });
  await settle();
}

describe("Tactical Slate guided tour — entry points and consent", () => {
  it("offers the tour once on first visit and never launches it automatically", async () => {
    await renderCleanSlate();
    expect(screen.getByTestId("slate-tour-offer")).toBeTruthy();
    expect(card()).toBeNull();
    expect(engine.surface!.newBoard).not.toHaveBeenCalled();
  });

  it("'Not now' dismisses the offer for good without starting anything", async () => {
    const view = await renderCleanSlate();
    await click("Not now");
    expect(screen.queryByTestId("slate-tour-offer")).toBeNull();
    expect(window.localStorage.getItem(TACTICAL_SLATE_TOUR_STORAGE_KEY)).toBe("offered");
    expect(engine.surface!.newBoard).not.toHaveBeenCalled();
    view.unmount();
    await renderCleanSlate();
    expect(screen.queryByTestId("slate-tour-offer")).toBeNull();
  });

  it("Start on the offer begins step 1 on a fresh practice board", async () => {
    await renderCleanSlate();
    wireNewBoard();
    await click("Start");
    expect(engine.surface!.newBoard).toHaveBeenCalledTimes(1);
    expect(stepText()).toContain("Step 1 of 4");
    expect(storedBoards()).toHaveLength(0);
  });

  it("does not offer while a recovered-board draft is pending, and does not mark it answered", async () => {
    saveQuickBoardDraft(
      { version: 1, players: [player("b1", 5, 5)], items: [], drawings: [], phases: [], movementPaths: [] } as never,
      "",
    );
    await renderSlate();
    expect(screen.queryByTestId("slate-tour-offer")).toBeNull();
    expect(window.localStorage.getItem(TACTICAL_SLATE_TOUR_STORAGE_KEY)).toBeNull();
  });

  it("puts 'How to use Tactical Slate' at the top of the ⋯ menu, before and after completion", async () => {
    await renderCleanSlate();
    await click("Not now");
    fireEvent.click(screen.getByRole("button", { name: "Open actions" }));
    const entry = screen.getByRole("button", { name: /How to use Tactical Slate/ });
    expect(entry.parentElement!.firstElementChild).toBe(entry);
    fireEvent.click(entry);
    await settle();
    wireNewBoard();
    await driveToStep(4);
    await click("Save Current");
    expect(window.localStorage.getItem(TACTICAL_SLATE_TOUR_STORAGE_KEY)).toBe("completed");
    fireEvent.click(screen.getByRole("button", { name: "Open actions" }));
    expect(screen.getByRole("button", { name: /How to use Tactical Slate/ })).toBeTruthy();
  });
});

describe("Tactical Slate guided tour — board protection", () => {
  it("never overwrites existing saved boards", async () => {
    const existing = saveBoard({ name: "My real board", boardState: { version: 1, players: [player("b1", 9, 9)], items: [], drawings: [], phases: [], movementPaths: [] } as never }, "")!;
    await renderCleanSlate();
    await click("Not now");
    wireNewBoard();
    await driveToStep(4);
    await click("Save Current");
    const boards = storedBoards();
    expect(boards).toHaveLength(2);
    expect(boards.find((b) => b.id === existing.id)?.name).toBe("My real board");
    expect(boards.find((b) => b.id === existing.id)?.boardState.players).toEqual(existing.boardState.players);
  });

  it("asks before replacing a board with unsaved changes and 'Cancel' leaves everything untouched", async () => {
    await renderCleanSlate();
    await click("Not now");
    dragPlayer("b1", 80, 80);
    await startTourFromMenu();
    expect(screen.getByText(/unsaved changes/i)).toBeTruthy();
    await click("Cancel");
    expect(engine.surface!.newBoard).not.toHaveBeenCalled();
    expect(card()).toBeNull();
    expect(storedBoards()).toHaveLength(0);
    expect(engine.board.players.find((p) => p.id === "b1")).toMatchObject({ x: 80, y: 80 });
  });

  it("'Save & Start' saves the unsaved board once as a normal board, then starts the practice board", async () => {
    await renderCleanSlate();
    await click("Not now");
    wireNewBoard();
    dragPlayer("b1", 80, 80);
    await startTourFromMenu();
    await click("Save & Start");
    const boards = storedBoards();
    expect(boards).toHaveLength(1);
    expect(boards[0]!.boardState.players).toEqual(expect.arrayContaining([expect.objectContaining({ id: "b1", x: 80, y: 80 })]));
    expect(engine.surface!.newBoard).toHaveBeenCalledTimes(1);
    expect(stepText()).toContain("Step 1 of 4");
    expect(engine.board.players.find((p) => p.id === "b1")).toMatchObject({ x: 20, y: 30 });
  });

  it("does not start (and does not touch the board) when the save-first fails", async () => {
    await renderCleanSlate();
    await click("Not now");
    dragPlayer("b1", 80, 80);
    const original = Storage.prototype.setItem;
    Storage.prototype.setItem = () => {
      throw new Error("quota exceeded");
    };
    try {
      await startTourFromMenu();
      await click("Save & Start");
    } finally {
      Storage.prototype.setItem = original;
    }
    expect(engine.surface!.newBoard).not.toHaveBeenCalled();
    expect(card()).toBeNull();
    expect(engine.board.players.find((p) => p.id === "b1")).toMatchObject({ x: 80, y: 80 });
  });

  it("refuses to start while a recovered board is waiting, leaving the draft intact", async () => {
    saveQuickBoardDraft(
      { version: 1, players: [player("b1", 5, 5)], items: [], drawings: [], phases: [], movementPaths: [] } as never,
      "",
    );
    await renderSlate();
    await startTourFromMenu();
    expect(engine.surface!.newBoard).not.toHaveBeenCalled();
    expect(card()).toBeNull();
    expect(loadQuickBoardDraft("").draft).not.toBeNull();
    expect(screen.getAllByText(/Resume or Discard/i).length).toBeGreaterThan(0);
  });

  it("does not write autosave drafts while the practice board is active", async () => {
    await renderCleanSlate();
    await click("Not now");
    wireNewBoard();
    await startTourFromMenu();
    dragPlayer("b1", 70, 70);
    autosaveNow();
    act(() => {
      window.dispatchEvent(new Event("pagehide"));
    });
    expect(draftRaw()).toBeNull();
  });

  it("reload at every step leaves no practice draft, no extra board and no tour state to restore", async () => {
    for (const step of [1, 2, 3, 4] as const) {
      window.localStorage.clear();
      engine.board.players = PRISTINE();
      const view = await renderCleanSlate();
      await click("Not now");
      wireNewBoard();
      await driveToStep(step);
      expect(stepText()).toContain(`Step ${step} of 4`);
      autosaveNow();
      act(() => {
        window.dispatchEvent(new Event("pagehide"));
      });
      view.unmount();
      cleanup();

      engine.board.players = PRISTINE();
      await renderCleanSlate();
      expect(card()).toBeNull();
      expect(screen.queryByText(/Recovered unsaved board/i)).toBeNull();
      expect(draftRaw()).toBeNull();
      expect(storedBoards()).toHaveLength(0);
      cleanup();
    }
  });

  it("an abandoned practice board is kept as a normal recoverable draft only after Skip", async () => {
    await renderCleanSlate();
    await click("Not now");
    wireNewBoard();
    await startTourFromMenu();
    dragPlayer("b1", 70, 70);
    autosaveNow();
    expect(draftRaw()).toBeNull();
    await click("Skip");
    autosaveNow();
    expect(draftRaw()).not.toBeNull();
  });
});

describe("Tactical Slate guided tour — action-driven progression", () => {
  it("Set Start without moving a player does not advance; after a move it does", async () => {
    await renderCleanSlate();
    await click("Not now");
    wireNewBoard();
    await startTourFromMenu();
    await click("Set Start");
    expect(stepText()).toContain("Step 1 of 4");
    expect(stepText()).toMatch(/Move a player first/);
    dragPlayer("b2", 60, 20);
    await click("Set Start");
    expect(stepText()).toContain("Step 2 of 4");
  });

  it("Add Phase with identical positions does not advance step 2", async () => {
    await renderCleanSlate();
    await click("Not now");
    wireNewBoard();
    await driveToStep(2);
    await click("Add Phase");
    expect(stepText()).toContain("Step 2 of 4");
    dragPlayer("b2", 10, 90);
    await click("Add Phase");
    expect(stepText()).toContain("Step 3 of 4");
  });

  it("a full run: Play to the end advances to Save, Save completes with the approved message", async () => {
    await renderCleanSlate();
    await click("Not now");
    wireNewBoard();
    await driveToStep(4);
    expect(stepText()).toContain("Step 4 of 4");
    expect(screen.queryByRole("button", { name: /next/i })).toBeNull();
    await click("Save Current");
    expect(storedBoards()).toHaveLength(1);
    expect(screen.getByTestId("slate-tour-complete").textContent).toContain(TOUR_COMPLETION_MESSAGE);
    expect(window.localStorage.getItem(TACTICAL_SLATE_TOUR_STORAGE_KEY)).toBe("completed");
  });

  it("a Pause during step 3 does not count as watching the animation", async () => {
    await renderCleanSlate();
    await click("Not now");
    wireNewBoard();
    await driveToStep(3);
    fire("onPlaybackStateChange", { isPlaying: true, isPaused: false });
    fire("onPlaybackStateChange", { isPlaying: false, isPaused: true });
    expect(stepText()).toContain("Step 3 of 4");
  });

  it("saves exactly once for one Save Current tap and a completed tour never re-offers", async () => {
    const view = await renderCleanSlate();
    await click("Not now");
    wireNewBoard();
    await driveToStep(4);
    await click("Save Current");
    expect(storedBoards()).toHaveLength(1);
    view.unmount();
    await renderCleanSlate();
    expect(screen.queryByTestId("slate-tour-offer")).toBeNull();
    expect(storedBoards()).toHaveLength(1);
  });
});

describe("Tactical Slate guided tour — save failures", () => {
  it("at the 100-board limit the tour stays on step 4, says the board was not saved and never completes", async () => {
    for (let i = 0; i < 100; i += 1) {
      saveBoard({ name: `Board ${i}`, boardState: { version: 1, players: [player("b1", 1, 1)], items: [], drawings: [], phases: [], movementPaths: [] } as never }, "");
    }
    await renderCleanSlate();
    await click("Not now");
    wireNewBoard();
    await driveToStep(4);
    await click("Save Current");
    expect(stepText()).toContain("Step 4 of 4");
    expect(screen.getByTestId("slate-tour-save-error").textContent).toMatch(/not saved/i);
    expect(screen.getByTestId("slate-tour-save-error").textContent).toMatch(/100/);
    expect(screen.queryByTestId("slate-tour-complete")).toBeNull();
    expect(window.localStorage.getItem(TACTICAL_SLATE_TOUR_STORAGE_KEY)).toBe("offered");
    expect(storedBoards()).toHaveLength(100);
  });

  it("a storage write failure is reported honestly and the tour does not complete", async () => {
    await renderCleanSlate();
    await click("Not now");
    wireNewBoard();
    await driveToStep(4);
    const original = Storage.prototype.setItem;
    Storage.prototype.setItem = () => {
      throw new Error("quota exceeded");
    };
    try {
      await click("Save Current");
    } finally {
      Storage.prototype.setItem = original;
    }
    expect(stepText()).toContain("Step 4 of 4");
    expect(screen.getByTestId("slate-tour-save-error").textContent).toMatch(/not saved/i);
    expect(screen.queryByTestId("slate-tour-complete")).toBeNull();
    expect(storedBoards()).toHaveLength(0);
  });
});

describe("Tactical Slate guided tour — skip, restart and pause", () => {
  it("Skip at every step ends the tour without completing it or losing the board", async () => {
    for (const step of [1, 2, 3, 4] as const) {
      window.localStorage.clear();
      engine.board.players = PRISTINE();
      await renderCleanSlate();
      await click("Not now");
      wireNewBoard();
      await driveToStep(step);
      await click("Skip");
      expect(card()).toBeNull();
      expect(window.localStorage.getItem(TACTICAL_SLATE_TOUR_STORAGE_KEY)).not.toBe("completed");
      expect(storedBoards()).toHaveLength(0);
      cleanup();
    }
  });

  it("Restart at every step returns to step 1 on a fresh practice board without a prompt", async () => {
    for (const step of [1, 2, 3, 4] as const) {
      window.localStorage.clear();
      engine.board.players = PRISTINE();
      await renderCleanSlate();
      await click("Not now");
      wireNewBoard();
      await driveToStep(step);
      const before = engine.surface!.newBoard.mock.calls.length;
      await click("Restart");
      expect(screen.queryByText(/unsaved changes/i)).toBeNull();
      expect(engine.surface!.newBoard.mock.calls.length).toBe(before + 1);
      expect(stepText()).toContain("Step 1 of 4");
      expect(engine.board.players.find((p) => p.id === "b1")).toMatchObject({ x: 20, y: 30 });
      cleanup();
    }
  });

  it("opening a saved board mid-tour ends the tour instead of fighting the coach", async () => {
    const saved = saveBoard({ name: "Kickout", boardState: { version: 1, players: [player("b1", 9, 9)], items: [], drawings: [], phases: [], movementPaths: [] } as never }, "")!;
    await renderCleanSlate();
    await click("Not now");
    wireNewBoard();
    await startTourFromMenu();
    fireEvent.click(screen.getByRole("button", { name: "Open actions" }));
    await click("My Boards");
    await click("Open");
    const confirm = screen.queryByRole("button", { name: "Discard & Continue" });
    if (confirm) await click("Discard & Continue");
    expect(card()).toBeNull();
    expect(storedBoards().map((b) => b.id)).toEqual([saved.id]);
  });

  it("hides in Full View, keeps its place, and resumes on exit", async () => {
    vi.spyOn(window.history, "back").mockImplementation(() => {});
    await renderCleanSlate();
    await click("Not now");
    wireNewBoard();
    await driveToStep(2);
    fireEvent.click(screen.getByRole("button", { name: "Open actions" }));
    await click("⛶ Full View");
    expect(card()).toBeNull();
    await click("Exit Full View");
    expect(stepText()).toContain("Step 2 of 4");
  });
});

describe("Existing surfaces stay untouched", () => {
  it("does not offer the tour on Training Grass or the internal Rugby Slate", async () => {
    render(
      <OverlayPortalProvider>
        <TacticalPadLiteClean surface="training" />
      </OverlayPortalProvider>,
    );
    await settle();
    expect(screen.queryByTestId("slate-tour-offer")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Open actions" }));
    expect(screen.queryByRole("button", { name: /How to use Tactical Slate/ })).toBeNull();
    cleanup();
    render(
      <OverlayPortalProvider>
        <TacticalPadLiteClean sport="rugby" />
      </OverlayPortalProvider>,
    );
    await settle();
    expect(screen.queryByTestId("slate-tour-offer")).toBeNull();
  });

  it("leaves the homepage tour's storage key alone", async () => {
    window.localStorage.setItem("paircvision_guided_tour_v1", "seen");
    await renderCleanSlate();
    await click("Start");
    expect(window.localStorage.getItem("paircvision_guided_tour_v1")).toBe("seen");
  });
});

// ---------------------------------------------------------------------------
// Permanent replay: the completion flag only governs the automatic first-visit
// offer. Manual access via the ⋯ menu must work every time, from any state.
// ---------------------------------------------------------------------------

/** From step 1 (already started), drive the remaining steps with real clicks. */
async function advanceFromStep1(target: 2 | 3 | 4) {
  dragPlayer("b1", 55, 25);
  await click("Set Start");
  if (target === 2) return;
  dragPlayer("b1", 75, 40);
  await click("Add Phase");
  fire("onPhaseCountChange", 1);
  if (target === 3) return;
  await click("Play");
  fire("onPlaybackStateChange", { isPlaying: true, isPaused: false });
  fire("onPlaybackStateChange", { isPlaying: false, isPaused: false });
  await settle();
}

const flag = () => window.localStorage.getItem(TACTICAL_SLATE_TOUR_STORAGE_KEY);
const menuEntry = () => screen.queryByRole("button", { name: /How to use Tactical Slate/ });

async function completeTourFromStep1() {
  await advanceFromStep1(4);
  await click("Save Current");
  expect(screen.getByTestId("slate-tour-complete")).toBeTruthy();
}

/** Asserts a launch produced a pristine tour: step 1, no stale hint/error/completion, practice layout. */
function expectFreshStep1() {
  expect(stepText()).toContain("Step 1 of 4");
  expect(screen.queryByTestId("slate-tour-save-error")).toBeNull();
  expect(screen.queryByTestId("slate-tour-complete")).toBeNull();
  expect(stepText()).not.toMatch(/Move a player first/);
  expect(engine.board.players.find((p) => p.id === "b1")).toMatchObject({ x: 20, y: 30 });
}

describe("Permanent tour replay (release blockers)", () => {
  it("1. complete the tour and immediately launch it again", async () => {
    await renderCleanSlate();
    await click("Not now");
    wireNewBoard();
    await startTourFromMenu();
    await completeTourFromStep1();
    expect(flag()).toBe("completed");

    await startTourFromMenu();
    expectFreshStep1();
    expect(engine.surface!.newBoard).toHaveBeenCalledTimes(2);
    expect(storedBoards()).toHaveLength(1); // the replay itself saved nothing
    // The replay is a real tour: Set Start without a move must not advance (baseline was reset).
    await click("Set Start");
    expect(stepText()).toContain("Step 1 of 4");
    await advanceFromStep1(4);
    expect(stepText()).toContain("Step 4 of 4");
  });

  it("2. complete the tour, reload the app and launch it again", async () => {
    const view = await renderCleanSlate();
    await click("Not now");
    wireNewBoard();
    await startTourFromMenu();
    await completeTourFromStep1();
    view.unmount();
    cleanup();

    engine.board.players = PRISTINE();
    await renderCleanSlate();
    expect(flag()).toBe("completed");
    expect(screen.queryByTestId("slate-tour-offer")).toBeNull(); // no automatic invitation…
    wireNewBoard();
    await startTourFromMenu(); // …but the menu entry works
    expectFreshStep1();
    await completeTourFromStep1();
    expect(storedBoards()).toHaveLength(2);
  });

  it("3. skip the tour and launch it again (at every step)", async () => {
    for (const step of [1, 2, 3, 4] as const) {
      window.localStorage.clear();
      engine.board.players = PRISTINE();
      await renderCleanSlate();
      await click("Not now");
      wireNewBoard();
      await startTourFromMenu();
      if (step > 1) await advanceFromStep1(step as 2 | 3 | 4);
      await click("Skip");
      expect(card()).toBeNull();
      expect(flag()).toBe("offered");
      const boardsBefore = storedBoards().length;

      await startTourFromMenu();
      // A skipped practice board with edits is protected, not silently replaced.
      const prompt = screen.queryByRole("button", { name: "Save & Start" });
      if (prompt) await click("Save & Start");
      expectFreshStep1();
      expect(storedBoards().length).toBe(boardsBefore + (prompt ? 1 : 0));
      cleanup();
    }
  });

  it("4. dismiss the first-visit invitation and launch it from the menu", async () => {
    await renderCleanSlate();
    await click("Not now");
    expect(screen.queryByTestId("slate-tour-offer")).toBeNull();
    wireNewBoard();
    await startTourFromMenu();
    expectFreshStep1();
    await completeTourFromStep1();
  });

  it("5. three consecutive runs: fresh state each time, exactly one save per run", async () => {
    await renderCleanSlate();
    await click("Not now");
    wireNewBoard();
    for (let run = 1; run <= 3; run += 1) {
      await startTourFromMenu();
      expectFreshStep1();
      expect(screen.queryByText(/unsaved changes/i)).toBeNull(); // previous run was saved, so the board is clean
      // Step 1 baseline is fresh each run: an unmoved Set Start never advances.
      await click("Set Start");
      expect(stepText()).toContain("Step 1 of 4");
      expect(storedBoards()).toHaveLength(run - 1);
      await completeTourFromStep1();
      expect(storedBoards()).toHaveLength(run);
      expect(flag()).toBe("completed");
    }
    expect(engine.surface!.newBoard).toHaveBeenCalledTimes(3);
    const ids = storedBoards().map((b) => b.id);
    expect(new Set(ids).size).toBe(3);
  });

  it("5b. Restart mid-tour resets action counters and baselines, with no extra saves", async () => {
    await renderCleanSlate();
    await click("Not now");
    wireNewBoard();
    await startTourFromMenu();
    await advanceFromStep1(3);
    await click("Restart");
    expectFreshStep1();
    await click("Set Start"); // would wrongly advance if the old movement baseline survived
    expect(stepText()).toContain("Step 1 of 4");
    expect(storedBoards()).toHaveLength(0);
    await advanceFromStep1(4);
    expect(stepText()).toContain("Step 4 of 4");
  });

  it("6. launching with unsaved work protects it, on first launch and on replays", async () => {
    await renderCleanSlate();
    await click("Not now");
    wireNewBoard();

    // First launch with unsaved work: Cancel keeps everything, Save & Start keeps a copy.
    dragPlayer("b1", 80, 80);
    await startTourFromMenu();
    await click("Cancel");
    expect(engine.board.players.find((p) => p.id === "b1")).toMatchObject({ x: 80, y: 80 });
    expect(storedBoards()).toHaveLength(0);
    await startTourFromMenu();
    await click("Save & Start");
    expect(storedBoards()).toHaveLength(1);
    expectFreshStep1();
    await completeTourFromStep1();
    expect(storedBoards()).toHaveLength(2);

    // Replay after completion, again with unsaved work on the board.
    dragPlayer("b2", 90, 10);
    await startTourFromMenu();
    expect(screen.getByText(/unsaved changes/i)).toBeTruthy();
    await click("Save & Start");
    const boards = storedBoards();
    expect(boards).toHaveLength(3);
    expect(boards.some((b) => (b.boardState.players as Array<Record<string, unknown>>).some((p) => p.id === "b2" && p.x === 90))).toBe(true);
    expectFreshStep1();
  });

  it("replay never depends on the stored flag: completed, offered, garbage or missing all launch", async () => {
    for (const value of ["completed", "offered", "garbage", null]) {
      window.localStorage.clear();
      if (value !== null) window.localStorage.setItem(TACTICAL_SLATE_TOUR_STORAGE_KEY, value);
      engine.board.players = PRISTINE();
      await renderSlate();
      // Dismiss a first-visit offer if this state shows one.
      const offer = screen.queryByTestId("slate-tour-offer");
      if (offer) await click("Not now");
      autosaveNow();
      wireNewBoard();
      fireEvent.click(screen.getByRole("button", { name: "Open actions" }));
      expect(menuEntry()).toBeTruthy();
      fireEvent.click(menuEntry()!);
      await settle();
      expectFreshStep1();
      cleanup();
    }
  });

  it("the menu entry is always present and first, in every tour state", async () => {
    await renderCleanSlate();
    await click("Not now");
    wireNewBoard();
    const checkEntry = () => {
      fireEvent.click(screen.getByRole("button", { name: "Open actions" }));
      const entry = menuEntry();
      expect(entry).toBeTruthy();
      expect(entry!.parentElement!.firstElementChild).toBe(entry);
      fireEvent.click(screen.getByRole("button", { name: "Open actions" })); // close again
    };
    checkEntry(); // dismissed
    await startTourFromMenu();
    checkEntry(); // active
    await completeTourFromStep1();
    checkEntry(); // completed
  });
});

// ---------------------------------------------------------------------------
// Token appearance (style + size) is a coach preference, not board content:
// the practice board must carry it, and defaults for everyone else stay put.
// ---------------------------------------------------------------------------

const tokenSetterCalls = () =>
  ["setTacticalTokenStyle", "setCompactPlayerTokens", "setMiniPlayerTokens"].reduce(
    (n, name) => n + engine.surface![name]!.mock.calls.length,
    0,
  );

async function chooseTokenAppearance(style: string, size: string) {
  fireEvent.click(screen.getByRole("button", { name: "Open actions" }));
  await click(/Player Tokens/);
  await click(/^Style/);
  await click(style);
  await click(/^Size/);
  await click(size);
  fireEvent.click(screen.getByRole("button", { name: "Open actions" })); // close menu
  await settle();
}

describe("Tour preserves the coach's token appearance", () => {
  it("starting the tour re-applies a non-default style and size to the practice board", async () => {
    await renderCleanSlate();
    await click("Not now");
    wireNewBoard();
    await chooseTokenAppearance("Name Badge", "Compact");
    expect(appearance.style).toBe("pill-under");
    await startTourFromMenu();
    expect(stepText()).toContain("Step 1 of 4");
    expect(engine.surface!.newBoard).toHaveBeenCalledTimes(1);
    expect(appearance).toEqual({ style: "pill-under", compact: true, mini: false });
  });

  it("Mini size is preserved too", async () => {
    await renderCleanSlate();
    await click("Not now");
    wireNewBoard();
    await chooseTokenAppearance("Pixi", "Mini");
    await startTourFromMenu();
    expect(appearance.style).toBe("pixi");
    expect(appearance.mini).toBe(true);
  });

  it("default appearance is left alone: the tour never touches the token setters", async () => {
    await renderCleanSlate();
    await click("Not now");
    wireNewBoard();
    const before = tokenSetterCalls();
    await startTourFromMenu();
    await completeTourFromStep1();
    await startTourFromMenu();
    await click("Skip");
    expect(tokenSetterCalls()).toBe(before);
    expect(appearance).toEqual({ style: "vision-v3", compact: false, mini: false });
  });

  it("completing and skipping never change appearance; every replay re-applies the coach's choice", async () => {
    await renderCleanSlate();
    await click("Not now");
    wireNewBoard();
    await chooseTokenAppearance("Name Badge", "Compact");
    await startTourFromMenu();
    const afterStart = tokenSetterCalls();
    await completeTourFromStep1(); // complete
    expect(tokenSetterCalls()).toBe(afterStart);

    await startTourFromMenu(); // replay after completion
    expect(appearance).toMatchObject({ style: "pill-under", compact: true });
    const afterReplay = tokenSetterCalls();
    await click("Skip"); // skip
    expect(tokenSetterCalls()).toBe(afterReplay);

    await startTourFromMenu(); // replay after skip
    if (screen.queryByRole("button", { name: "Save & Start" })) await click("Save & Start");
    expect(appearance).toMatchObject({ style: "pill-under", compact: true });
    expect(stepText()).toContain("Step 1 of 4");
  });

  it("Restart mid-tour keeps the appearance", async () => {
    await renderCleanSlate();
    await click("Not now");
    wireNewBoard();
    await chooseTokenAppearance("Phosphor", "Compact");
    await startTourFromMenu();
    await advanceFromStep1(3);
    await click("Restart");
    expect(stepText()).toContain("Step 1 of 4");
    expect(appearance).toMatchObject({ style: "phosphor", compact: true });
  });

  it("the preserved appearance does not weaken board protection (unsaved work still prompts)", async () => {
    await renderCleanSlate();
    await click("Not now");
    wireNewBoard();
    await chooseTokenAppearance("Name Badge", "Compact");
    dragPlayer("b1", 80, 80);
    await startTourFromMenu();
    expect(screen.getByText(/unsaved changes/i)).toBeTruthy();
    await click("Cancel");
    expect(engine.surface!.newBoard).not.toHaveBeenCalled();
    expect(storedBoards()).toHaveLength(0);
  });
});
