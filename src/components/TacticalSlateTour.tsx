import { useCallback, useEffect, useRef, useState, type CSSProperties, type RefObject } from "react";

// Tactical Slate "Build Your First Play" guided tour.
//
// An action-driven tour: the coach performs each step with the real Slate
// controls and the tour advances only when a verified action signal arrives.
// There are no Next buttons. It is separate from the homepage GuidedTour.
//
// Design rules (see the owner-approved brief):
//  - Never blocks input: no backdrop, no cutout mask. A non-interactive ring
//    highlights the current control and a small card explains the step.
//  - Movement is verified by a read-only comparison of player positions
//    (see readPlayerPositions / positionsDiffer), never by assumption.
//  - The tour only observes. Board isolation (practice board, draft
//    suppression) is owned by the page; this module has no storage access
//    except its own preference flag.

/** Device-local preference. "offered" = first-visit offer answered; "completed" = tour finished. */
export const TACTICAL_SLATE_TOUR_STORAGE_KEY = "paircvision_tactical_slate_tour_v1";

export type TacticalSlateTourStoredState = "offered" | "completed";

export function readTacticalSlateTourState(): TacticalSlateTourStoredState | null {
  if (typeof window === "undefined") return null;
  try {
    const value = window.localStorage.getItem(TACTICAL_SLATE_TOUR_STORAGE_KEY);
    return value === "offered" || value === "completed" ? value : null;
  } catch {
    return null;
  }
}

/** Never downgrades "completed" to "offered". Failures are swallowed: the tour is optional. */
export function writeTacticalSlateTourState(next: TacticalSlateTourStoredState): void {
  if (typeof window === "undefined") return;
  try {
    if (next === "offered" && window.localStorage.getItem(TACTICAL_SLATE_TOUR_STORAGE_KEY) === "completed") return;
    window.localStorage.setItem(TACTICAL_SLATE_TOUR_STORAGE_KEY, next);
  } catch {
    /* storage unavailable — the tour simply cannot remember its state */
  }
}

// ---------------------------------------------------------------------------
// Read-only movement detection
// ---------------------------------------------------------------------------

export type PlayerPositions = Record<string, { x: number; y: number }>;

/** Board coordinates are normalised 0–100; 1.0 is 1% of the pitch — above touch jitter. */
export const TOUR_MOVEMENT_THRESHOLD = 1;

export function readPlayerPositions(boardState: { players?: unknown[] } | null | undefined): PlayerPositions | null {
  if (!boardState || !Array.isArray(boardState.players)) return null;
  const positions: PlayerPositions = {};
  for (const entry of boardState.players) {
    if (!entry || typeof entry !== "object") continue;
    const player = entry as Record<string, unknown>;
    if (typeof player.id !== "string" || typeof player.x !== "number" || typeof player.y !== "number") continue;
    if (!Number.isFinite(player.x) || !Number.isFinite(player.y)) continue;
    positions[player.id] = { x: player.x, y: player.y };
  }
  return Object.keys(positions).length > 0 ? positions : null;
}

/** True when at least one player present in both snapshots moved by more than the threshold. */
export function positionsDiffer(a: PlayerPositions | null, b: PlayerPositions | null): boolean {
  if (!a || !b) return false;
  for (const id of Object.keys(a)) {
    const other = b[id];
    if (!other) continue;
    if (Math.hypot(a[id]!.x - other.x, a[id]!.y - other.y) > TOUR_MOVEMENT_THRESHOLD) return true;
  }
  return false;
}

// ---------------------------------------------------------------------------
// State machine
// ---------------------------------------------------------------------------

export type TacticalSlateTourStep = 1 | 2 | 3 | 4;
export type TacticalSlateTourPauseReason = "fullView" | "goalView";

export type TacticalSlateTourOptions = {
  /** Read-only snapshot of current player positions (null when the surface is not ready). */
  readPositions: () => PlayerPositions | null;
  isPlaying: boolean;
  isPaused: boolean;
  /** Non-null while the coach is not on the normal editing surface; the tour holds its place. */
  pauseReason: TacticalSlateTourPauseReason | null;
};

export type TacticalSlateTourController = {
  active: boolean;
  step: TacticalSlateTourStep | null;
  paused: boolean;
  pauseReason: TacticalSlateTourPauseReason | null;
  /** Guidance shown when an action was taken but did not satisfy the step (e.g. no player moved). */
  hint: string | null;
  /** Increments each time an action fails to satisfy the step, so the page can re-open the control it closed. */
  attempt: number;
  /** Shown on step 4 when a save fails. The tour never advances or claims success in that case. */
  saveError: string | null;
  completionVisible: boolean;
  /** (Re)starts at step 1. The page must already have put the practice board in place. */
  start: () => void;
  /** Ends the tour without completing it. Never touches board data. */
  exit: () => void;
  dismissCompletion: () => void;
  reportSetStart: () => void;
  reportAddPhase: () => void;
  reportSaved: () => void;
  reportSaveFailed: (message: string) => void;
};

export const SET_START_NEEDS_MOVE_HINT = "Move a player first, then tap Set Start.";
export const ADD_PHASE_NEEDS_MOVE_HINT = "Move a player first, then tap Add Phase.";

export function useTacticalSlateTour(options: TacticalSlateTourOptions): TacticalSlateTourController {
  const { readPositions, isPlaying, isPaused, pauseReason } = options;
  const [step, setStepState] = useState<TacticalSlateTourStep | null>(null);
  const [hint, setHint] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [completionVisible, setCompletionVisible] = useState(false);

  const stepRef = useRef<TacticalSlateTourStep | null>(null);
  const readPositionsRef = useRef(readPositions);
  readPositionsRef.current = readPositions;
  // Positions the coach must move away from to satisfy the current step.
  const baselineRef = useRef<PlayerPositions | null>(null);
  // Positions captured at Set Start — playback that ends back here was a Reset, not a viewing.
  const startPositionsRef = useRef<PlayerPositions | null>(null);
  const wasPlayingRef = useRef(false);

  const setStep = useCallback((next: TacticalSlateTourStep | null) => {
    stepRef.current = next;
    setStepState(next);
  }, []);

  const start = useCallback(() => {
    baselineRef.current = readPositionsRef.current();
    startPositionsRef.current = null;
    wasPlayingRef.current = false;
    setHint(null);
    setSaveError(null);
    setCompletionVisible(false);
    setStep(1);
    // Answering the offer by starting counts as "offered" so it is never shown again.
    writeTacticalSlateTourState("offered");
  }, [setStep]);

  const exit = useCallback(() => {
    baselineRef.current = null;
    startPositionsRef.current = null;
    setHint(null);
    setSaveError(null);
    setCompletionVisible(false);
    setStep(null);
  }, [setStep]);

  const dismissCompletion = useCallback(() => setCompletionVisible(false), []);

  const reportSetStart = useCallback(() => {
    if (stepRef.current !== 1) return;
    const current = readPositionsRef.current();
    if (!positionsDiffer(baselineRef.current, current)) {
      setHint(SET_START_NEEDS_MOVE_HINT);
      setAttempt((n) => n + 1);
      return;
    }
    startPositionsRef.current = current;
    baselineRef.current = current;
    setHint(null);
    setStep(2);
  }, [setStep]);

  const reportAddPhase = useCallback(() => {
    if (stepRef.current !== 2) return;
    const current = readPositionsRef.current();
    if (!positionsDiffer(baselineRef.current, current)) {
      setHint(ADD_PHASE_NEEDS_MOVE_HINT);
      setAttempt((n) => n + 1);
      return;
    }
    setHint(null);
    setStep(3);
  }, [setStep]);

  const reportSaved = useCallback(() => {
    if (stepRef.current !== 4) return;
    writeTacticalSlateTourState("completed");
    setSaveError(null);
    setHint(null);
    setStep(null);
    setCompletionVisible(true);
  }, [setStep]);

  const reportSaveFailed = useCallback((message: string) => {
    if (stepRef.current !== 4) return;
    setSaveError(message);
  }, []);

  // Step 3 -> 4: playback ran to its natural end. A Pause (isPaused) never counts, and a
  // Reset (positions back at the start shape) never counts.
  useEffect(() => {
    const wasPlaying = wasPlayingRef.current;
    wasPlayingRef.current = isPlaying;
    if (stepRef.current !== 3) return;
    if (!wasPlaying || isPlaying || isPaused) return;
    if (!positionsDiffer(startPositionsRef.current, readPositionsRef.current())) return;
    setHint(null);
    setStep(4);
  }, [isPlaying, isPaused, setStep]);

  return {
    active: step !== null,
    step,
    paused: step !== null && pauseReason !== null,
    pauseReason: step !== null ? pauseReason : null,
    hint,
    attempt,
    saveError,
    completionVisible,
    start,
    exit,
    dismissCompletion,
    reportSetStart,
    reportAddPhase,
    reportSaved,
    reportSaveFailed,
  };
}

// ---------------------------------------------------------------------------
// UI
// ---------------------------------------------------------------------------

export const TOUR_TITLE = "Build Your First Play";
export const TOUR_COMPLETION_MESSAGE =
  "Your first tactical play is ready! You can now create, animate and save your own tactical boards.";

export const TOUR_STEP_COPY: Record<TacticalSlateTourStep, { title: string; instruction: string }> = {
  1: { title: "Set your starting position", instruction: "Move a player, then tap Set Start." },
  2: { title: "Create your movement", instruction: "Move a player again, then tap Add Phase." },
  3: { title: "Bring your tactics to life", instruction: "Tap Play and watch the animation." },
  4: { title: "Save your first play", instruction: "Tap Save Current to keep your board." },
};

const TOUR_STEP_COUNT = 4;

type Rect = { top: number; left: number; width: number; height: number };

export function TacticalSlateTourOverlay({
  step,
  paused,
  pauseReason,
  hint,
  saveError,
  completionVisible,
  targetRef,
  onSkip,
  onRestart,
  onDismissCompletion,
}: {
  step: TacticalSlateTourStep | null;
  paused: boolean;
  pauseReason: TacticalSlateTourPauseReason | null;
  hint: string | null;
  saveError: string | null;
  completionVisible: boolean;
  targetRef: RefObject<HTMLElement | null> | null;
  onSkip: () => void;
  onRestart: () => void;
  onDismissCompletion: () => void;
}) {
  const [ring, setRing] = useState<Rect | null>(null);
  const showRing = step !== null && !paused;

  useEffect(() => {
    if (!showRing || !targetRef) {
      setRing(null);
      return;
    }
    // The target lives in a popout the page opens as each step begins, so it
    // mounts a moment after this effect runs — re-measure on a short interval.
    const measure = () => {
      const el = targetRef.current;
      if (!el) {
        setRing((prev) => (prev === null ? prev : null));
        return;
      }
      const r = el.getBoundingClientRect();
      setRing((prev) =>
        prev && prev.top === r.top && prev.left === r.left && prev.width === r.width && prev.height === r.height
          ? prev
          : { top: r.top, left: r.left, width: r.width, height: r.height },
      );
    };
    measure();
    const intervalId = window.setInterval(measure, 250);
    window.addEventListener("resize", measure);
    window.addEventListener("orientationchange", measure);
    return () => {
      window.clearInterval(intervalId);
      window.removeEventListener("resize", measure);
      window.removeEventListener("orientationchange", measure);
    };
  }, [showRing, targetRef, step]);

  // Auto-hide the completion message; the coach can also dismiss it.
  useEffect(() => {
    if (!completionVisible) return;
    const timerId = window.setTimeout(onDismissCompletion, 12000);
    return () => window.clearTimeout(timerId);
  }, [completionVisible, onDismissCompletion]);

  if (completionVisible) {
    return (
      <div style={S.card} role="status" aria-live="polite" data-testid="slate-tour-complete">
        <p style={S.title}>{TOUR_TITLE}</p>
        <p style={S.instruction}>{TOUR_COMPLETION_MESSAGE}</p>
        <div style={S.row}>
          <button type="button" style={S.primaryBtn} onClick={onDismissCompletion}>
            Done
          </button>
        </div>
      </div>
    );
  }

  if (step === null) return null;

  // Full View hides the editor chrome entirely, so there is nothing to point at.
  if (paused && pauseReason === "fullView") return null;

  if (paused) {
    return (
      <div style={S.card} role="status" aria-live="polite" data-testid="slate-tour-paused">
        <p style={S.title}>{TOUR_TITLE} · paused</p>
        <p style={S.instruction}>Switch back to Top-Down view to continue the tour.</p>
        <div style={S.row}>
          <button type="button" style={S.linkBtn} onClick={onSkip}>
            Skip
          </button>
        </div>
      </div>
    );
  }

  const copy = TOUR_STEP_COPY[step];
  return (
    <>
      {ring ? (
        <div
          aria-hidden="true"
          data-testid="slate-tour-ring"
          style={{ ...S.ring, top: ring.top - 6, left: ring.left - 6, width: ring.width + 12, height: ring.height + 12 }}
        />
      ) : null}
      <div style={S.card} role="status" aria-live="polite" aria-label={`${TOUR_TITLE}, step ${step} of ${TOUR_STEP_COUNT}`} data-testid="slate-tour-card">
        <div style={S.headerRow}>
          <div style={S.headerLeft}>
            <p style={S.stepLabel}>{TOUR_TITLE}</p>
            <div style={S.dots} aria-hidden="true">
              {[1, 2, 3, 4].map((n) => (
                <span key={n} style={n === step ? S.dotActive : n < step ? S.dotDone : S.dot} />
              ))}
            </div>
          </div>
          <div style={S.headerButtons}>
            <button type="button" style={S.linkBtn} onClick={onRestart}>
              Restart
            </button>
            <button type="button" style={S.linkBtn} onClick={onSkip}>
              Skip
            </button>
          </div>
        </div>
        <p style={S.title}>
          <span style={S.stepNumber}>
            Step {step} of {TOUR_STEP_COUNT} ·{" "}
          </span>
          <span>{copy.title}</span>
        </p>
        <p style={S.instruction}>{copy.instruction}</p>
        {hint ? (
          <p style={S.hint} role="alert">
            {hint}
          </p>
        ) : null}
        {saveError ? (
          <p style={S.error} role="alert" data-testid="slate-tour-save-error">
            {saveError}
          </p>
        ) : null}
      </div>
    </>
  );
}

export function TacticalSlateTourOffer({ onStart, onDismiss }: { onStart: () => void; onDismiss: () => void }) {
  return (
    <div style={S.card} role="dialog" aria-label={TOUR_TITLE} data-testid="slate-tour-offer">
      <p style={S.title}>New to Tactical Slate?</p>
      <p style={S.instruction}>Build your first play in about 90 seconds. It runs on a practice board, so your own boards stay safe.</p>
      <div style={S.row}>
        <button type="button" style={S.linkBtn} onClick={onDismiss}>
          Not now
        </button>
        <button type="button" style={S.primaryBtn} onClick={onStart}>
          Start
        </button>
      </div>
    </div>
  );
}

const FONT = "Inter, system-ui, -apple-system, Segoe UI, Roboto, sans-serif";

const S = {
  ring: {
    position: "fixed",
    zIndex: 26,
    borderRadius: "12px",
    border: "2px solid #7CFF72",
    boxShadow: "0 0 0 3px rgba(124,255,114,0.22), 0 0 18px rgba(124,255,114,0.45)",
    pointerEvents: "none",
  } as CSSProperties,
  // Top-anchored: the controls popout and My Boards live at the bottom/middle,
  // so a top card never covers the buttons it points at.
  card: {
    position: "fixed",
    // Top-left, clear of the Phases chip (left) and the Goal View toggle (right).
    left: "96px",
    top: "max(8px, env(safe-area-inset-top))",
    zIndex: 27,
    width: "min(320px, calc(100vw - 108px))",
    boxSizing: "border-box",
    borderRadius: "14px",
    border: "1px solid #275C3B",
    background: "linear-gradient(180deg, rgba(23,61,40,0.97) 0%, rgba(16,41,27,0.97) 100%)",
    boxShadow: "0 12px 32px rgba(0,0,0,0.5)",
    padding: "4px 12px 8px",
    display: "flex",
    flexDirection: "column",
    gap: "3px",
    fontFamily: FONT,
  } as CSSProperties,
  headerRow: { display: "flex", alignItems: "center", justifyContent: "space-between", gap: "6px" } as CSSProperties,
  headerLeft: { display: "flex", alignItems: "center", gap: "8px", minWidth: 0 } as CSSProperties,
  headerButtons: { display: "flex", gap: "0" } as CSSProperties,
  stepNumber: { color: "#B9C9C0", fontWeight: 650 } as CSSProperties,
  stepLabel: { margin: 0, fontSize: "11px", fontWeight: 650, color: "#B9C9C0", whiteSpace: "nowrap" } as CSSProperties,
  dots: { display: "flex", gap: "4px" } as CSSProperties,
  dot: { width: "6px", height: "6px", borderRadius: "999px", background: "rgba(255,255,255,0.25)" } as CSSProperties,
  dotDone: { width: "6px", height: "6px", borderRadius: "999px", background: "rgba(124,255,114,0.55)" } as CSSProperties,
  dotActive: { width: "16px", height: "6px", borderRadius: "999px", background: "#7CFF72" } as CSSProperties,
  title: { margin: 0, fontSize: "12.5px", fontWeight: 760, color: "#7CFF72", letterSpacing: "0.01em" } as CSSProperties,
  instruction: { margin: 0, fontSize: "13px", fontWeight: 600, color: "#F1F7F0", lineHeight: 1.35 } as CSSProperties,
  hint: { margin: "2px 0 0", fontSize: "12px", fontWeight: 600, color: "#FBD38D", lineHeight: 1.35 } as CSSProperties,
  error: { margin: "2px 0 0", fontSize: "12px", fontWeight: 650, color: "#FCA5A5", lineHeight: 1.35 } as CSSProperties,
  row: { display: "flex", justifyContent: "flex-end", gap: "6px", marginTop: "2px" } as CSSProperties,
  linkBtn: {
    minHeight: "32px",
    minWidth: "52px",
    border: "none",
    background: "transparent",
    color: "#B9C9C0",
    fontSize: "12px",
    fontWeight: 650,
    cursor: "pointer",
    padding: "4px 8px",
    fontFamily: FONT,
  } as CSSProperties,
  primaryBtn: {
    minHeight: "36px",
    minWidth: "72px",
    borderRadius: "10px",
    border: "1px solid rgba(124,255,114,0.5)",
    background: "rgba(34,197,94,0.28)",
    color: "#F1F7F0",
    fontSize: "12px",
    fontWeight: 700,
    cursor: "pointer",
    padding: "4px 14px",
    fontFamily: FONT,
  } as CSSProperties,
};
