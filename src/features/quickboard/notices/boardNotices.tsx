// Presentation-only helpers for the Tactical Slate status notices (save, load and recovery
// feedback) and the recovered-draft prompt. Nothing here reads or writes board storage: the
// Slate decides WHEN a notice is raised, this module decides how long it stays and where it
// sits, so routine feedback can never linger over the Phases counter.

import { useCallback, useEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";

/** How long a routine notice stays fully visible. */
export const NOTICE_HOLD_MS = 4000;
/** Length of the fade-out once the hold has elapsed. */
export const NOTICE_FADE_MS = 300;

/** Routine success feedback. Anything NOT listed here is treated as needing attention. */
const ROUTINE_NOTICES: ReadonlySet<string> = new Set([
  "Board saved",
  "Board loaded",
  "Board renamed",
  "Board duplicated",
  "Board deleted",
  "Recovered unsaved board",
  "Recovered board draft discarded",
  "New board ready",
]);

export type BoardNoticeKind = "routine" | "attention";

/**
 * Routine successes auto-dismiss. Storage errors, failures and actionable warnings (save limit,
 * "stop playback first", invalid recovered draft, ...) are "attention" and stay until dismissed or
 * replaced. Unknown text defaults to "attention" so a new warning is never silently hidden.
 */
export function classifyBoardNotice(message: string): BoardNoticeKind {
  return ROUTINE_NOTICES.has(message) ? "routine" : "attention";
}

export type NoticeView<T> = {
  /** Changes on every show(), so an identical repeat still restarts the timers. */
  id: number;
  value: T;
  sticky: boolean;
  fading: boolean;
};

function prefersReducedMotion(): boolean {
  return typeof window !== "undefined" && typeof window.matchMedia === "function"
    ? window.matchMedia("(prefers-reduced-motion: reduce)").matches
    : false;
}

/**
 * One notice slot: show() starts (or restarts) the 4 s hold; the notice then fades for 300 ms and
 * is removed from the tree entirely. Sticky notices are never timed out. All timers are cleared
 * on unmount and whenever a newer notice replaces the current one.
 */
export function useTransientNotice<T>() {
  const [view, setView] = useState<NoticeView<T> | null>(null);
  const holdTimer = useRef<number | null>(null);
  const fadeTimer = useRef<number | null>(null);
  const nextId = useRef(0);

  const clearTimers = useCallback(() => {
    if (holdTimer.current !== null) window.clearTimeout(holdTimer.current);
    if (fadeTimer.current !== null) window.clearTimeout(fadeTimer.current);
    holdTimer.current = null;
    fadeTimer.current = null;
  }, []);

  const dismiss = useCallback(() => {
    clearTimers();
    setView(null);
  }, [clearTimers]);

  const show = useCallback(
    (value: T, options?: { sticky?: boolean }) => {
      clearTimers();
      const sticky = options?.sticky === true;
      const id = ++nextId.current;
      setView({ id, value, sticky, fading: false });
      if (sticky) return;
      holdTimer.current = window.setTimeout(() => {
        holdTimer.current = null;
        if (prefersReducedMotion()) {
          setView(null);
          return;
        }
        setView((current) => (current && current.id === id ? { ...current, fading: true } : current));
        fadeTimer.current = window.setTimeout(() => {
          fadeTimer.current = null;
          setView((current) => (current && current.id === id ? null : current));
        }, NOTICE_FADE_MS);
      }, NOTICE_HOLD_MS);
    },
    [clearTimers],
  );

  useEffect(() => clearTimers, [clearTimers]);

  return { view, show, dismiss };
}

// Sits directly under the Phases counter (same left edge, counter is 32px tall), so no notice
// can cover it. The container ignores touches; only the recovery prompt and the Dismiss button
// opt back in.
const PHASES_COUNTER_CLEARANCE =
  "calc(max(12px, calc(env(safe-area-inset-top, 0px) + 10px)) + 32px + 8px)";
const STACK_LEFT = "max(12px, calc(env(safe-area-inset-left, 0px) + 10px))";

export const NOTICE_STACK_STYLE: CSSProperties = {
  position: "fixed",
  top: PHASES_COUNTER_CLEARANCE,
  left: STACK_LEFT,
  width: `min(320px, calc(100vw - 24px - env(safe-area-inset-left, 0px) - env(safe-area-inset-right, 0px)))`,
  maxWidth: "calc(100vw - 24px)",
  maxHeight: `calc(100dvh - ${PHASES_COUNTER_CLEARANCE} - 12px)`,
  overflowY: "auto",
  boxSizing: "border-box",
  display: "flex",
  flexDirection: "column",
  gap: "6px",
  zIndex: 23,
  pointerEvents: "none",
};

const NOTICE_CARD_STYLE: CSSProperties = {
  boxSizing: "border-box",
  width: "100%",
  padding: "8px 10px",
  borderRadius: "12px",
  border: "1px solid rgba(191, 214, 235, 0.26)",
  background: "rgba(12, 22, 29, 0.84)",
  backdropFilter: "blur(12px)",
  WebkitBackdropFilter: "blur(12px)",
  boxShadow: "0 12px 26px rgba(2, 8, 15, 0.34), inset 0 1px 0 rgba(255, 255, 255, 0.1)",
  color: "#e5f2ff",
  fontFamily: "Inter, system-ui, sans-serif",
  fontSize: "11px",
  fontWeight: 600,
  lineHeight: 1.35,
  whiteSpace: "pre-line",
  overflowWrap: "anywhere",
  pointerEvents: "none",
};

const DISMISS_BUTTON_STYLE: CSSProperties = {
  alignSelf: "flex-end",
  marginTop: "6px",
  minHeight: "32px",
  padding: "0 12px",
  borderRadius: "8px",
  border: "1px solid rgba(191, 214, 235, 0.32)",
  background: "rgba(255, 255, 255, 0.08)",
  color: "#e5f2ff",
  fontFamily: "inherit",
  fontSize: "11px",
  fontWeight: 600,
  cursor: "pointer",
  pointerEvents: "auto",
};

export const RECOVERY_PROMPT_STYLE: CSSProperties = {
  ...NOTICE_CARD_STYLE,
  display: "grid",
  gap: "8px",
  pointerEvents: "auto",
};

export const RECOVERY_ACTIONS_STYLE: CSSProperties = {
  display: "flex",
  flexWrap: "wrap",
  gap: "8px",
};

/** Resume / Discard buttons share the row and may wrap, but never overflow the panel. */
export const RECOVERY_BUTTON_STYLE: CSSProperties = {
  flex: "1 1 120px",
  minWidth: 0,
};

function fadeStyle(fading: boolean, reduced: boolean): CSSProperties {
  return {
    opacity: fading ? 0 : 1,
    transition: reduced ? "none" : `opacity ${NOTICE_FADE_MS}ms ease-out`,
  };
}

export type BoardNoticeStackProps = {
  /** Recovered-draft prompt content; stays until the user decides. */
  recoveryPrompt?: ReactNode;
  toast: NoticeView<string> | null;
  status: NoticeView<string[]> | null;
  onDismissToast: () => void;
};

export function BoardNoticeStack({ recoveryPrompt, toast, status, onDismissToast }: BoardNoticeStackProps) {
  if (!recoveryPrompt && !toast && !(status && status.value.length > 0)) return null;
  const reduced = prefersReducedMotion();
  return (
    <div style={NOTICE_STACK_STYLE} data-testid="board-notice-stack">
      {recoveryPrompt}
      {toast ? (
        <div
          style={{ ...NOTICE_CARD_STYLE, ...fadeStyle(toast.fading, reduced) }}
          role={toast.sticky ? "alert" : "status"}
          aria-live={toast.sticky ? "assertive" : "polite"}
          data-testid="board-notice-toast"
        >
          <div>{toast.value}</div>
          {toast.sticky ? (
            <button type="button" style={DISMISS_BUTTON_STYLE} onClick={onDismissToast}>
              Dismiss
            </button>
          ) : null}
        </div>
      ) : null}
      {status && status.value.length > 0 ? (
        <div
          style={{ ...NOTICE_CARD_STYLE, ...fadeStyle(status.fading, reduced) }}
          role="status"
          aria-live="polite"
          data-testid="board-notice-status"
        >
          {status.value.map((line) => (
            <div key={line}>{line}</div>
          ))}
        </div>
      ) : null}
    </div>
  );
}
