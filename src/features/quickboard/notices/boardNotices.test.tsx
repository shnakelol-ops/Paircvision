// @vitest-environment jsdom
//
// Regression coverage for the Tactical Slate status notices and recovery prompt (presentation
// only): routine save/load/recovery notices dismiss after 4 s with a 300 ms fade, repeated
// identical updates never create a permanent or flashing notice, timers are cleaned up, errors
// are never auto-dismissed, and the stack stays clear of the Phases counter and inside the
// viewport.

import { act, cleanup, fireEvent, render, renderHook, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  BoardNoticeStack,
  NOTICE_FADE_MS,
  NOTICE_HOLD_MS,
  NOTICE_STACK_STYLE,
  RECOVERY_ACTIONS_STYLE,
  RECOVERY_BUTTON_STYLE,
  RECOVERY_PROMPT_STYLE,
  classifyBoardNotice,
  useTransientNotice,
} from "./boardNotices";
import { PHASES_CHIP_STYLE } from "../../../pages/TacticalPadLiteClean";

function setReducedMotion(reduced: boolean) {
  window.matchMedia = ((query: string) => ({
    matches: reduced && query.includes("prefers-reduced-motion"),
    media: query,
    addEventListener: () => {},
    removeEventListener: () => {},
    addListener: () => {},
    removeListener: () => {},
    onchange: null,
    dispatchEvent: () => false,
  })) as unknown as typeof window.matchMedia;
}

beforeEach(() => {
  vi.useFakeTimers();
  setReducedMotion(false);
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe("classifyBoardNotice", () => {
  it("treats save, load and recovery successes as routine", () => {
    for (const m of ["Board saved", "Board loaded", "Recovered unsaved board", "Recovered board draft discarded"]) {
      expect(classifyBoardNotice(m)).toBe("routine");
    }
  });
  it("never auto-dismisses errors or actionable warnings", () => {
    for (const m of [
      "Save failed",
      "Load failed",
      "Could not recover board",
      "Recovered board draft was invalid and ignored.",
      "Stop playback before saving the board",
      "Board limit reached (50).\nDelete old boards or export/share important ones.",
      "Some brand new warning",
    ]) {
      expect(classifyBoardNotice(m)).toBe("attention");
    }
  });
});

describe("useTransientNotice", () => {
  it("holds 4 s, fades for 300 ms, then removes the notice", () => {
    const { result } = renderHook(() => useTransientNotice<string>());
    act(() => result.current.show("Board saved"));
    expect(result.current.view?.fading).toBe(false);
    act(() => void vi.advanceTimersByTime(NOTICE_HOLD_MS - 1));
    expect(result.current.view?.fading).toBe(false);
    act(() => void vi.advanceTimersByTime(1));
    expect(result.current.view?.fading).toBe(true);
    act(() => void vi.advanceTimersByTime(NOTICE_FADE_MS));
    expect(result.current.view).toBeNull();
    expect(vi.getTimerCount()).toBe(0);
  });

  it("a new notice resets the dismissal timer", () => {
    const { result } = renderHook(() => useTransientNotice<string>());
    act(() => result.current.show("Board saved"));
    act(() => void vi.advanceTimersByTime(3500));
    act(() => result.current.show("Board loaded"));
    act(() => void vi.advanceTimersByTime(3500));
    expect(result.current.view?.value).toBe("Board loaded");
    expect(result.current.view?.fading).toBe(false);
    act(() => void vi.advanceTimersByTime(500 + NOTICE_FADE_MS));
    expect(result.current.view).toBeNull();
  });

  it("a notice replacing one mid-fade cancels the old fade", () => {
    const { result } = renderHook(() => useTransientNotice<string>());
    act(() => result.current.show("Board saved"));
    act(() => void vi.advanceTimersByTime(NOTICE_HOLD_MS + 100));
    expect(result.current.view?.fading).toBe(true);
    act(() => result.current.show("Board loaded"));
    act(() => void vi.advanceTimersByTime(NOTICE_FADE_MS + 100));
    expect(result.current.view?.value).toBe("Board loaded");
    expect(result.current.view?.fading).toBe(false);
  });

  it("sticky notices are not auto-dismissed until dismissed", () => {
    const { result } = renderHook(() => useTransientNotice<string>());
    act(() => result.current.show("Save failed", { sticky: true }));
    act(() => void vi.advanceTimersByTime(60_000));
    expect(result.current.view?.value).toBe("Save failed");
    expect(vi.getTimerCount()).toBe(0);
    act(() => result.current.dismiss());
    expect(result.current.view).toBeNull();
  });

  it("reduced motion removes the notice at 4 s with no fade phase", () => {
    setReducedMotion(true);
    const { result } = renderHook(() => useTransientNotice<string>());
    act(() => result.current.show("Board saved"));
    act(() => void vi.advanceTimersByTime(NOTICE_HOLD_MS));
    expect(result.current.view).toBeNull();
    expect(vi.getTimerCount()).toBe(0);
  });

  it("clears every timer when leaving the screen", () => {
    const { result, unmount } = renderHook(() => useTransientNotice<string>());
    act(() => result.current.show("Board saved"));
    expect(vi.getTimerCount()).toBe(1);
    act(() => void vi.advanceTimersByTime(NOTICE_HOLD_MS));
    expect(vi.getTimerCount()).toBe(1); // the fade timer
    unmount();
    expect(vi.getTimerCount()).toBe(0);
  });

  it("repeated autosaves (an unchanged status key) never leave a permanent or flashing notice", () => {
    // Mirrors the Slate: status is re-shown only when its text changes, never on a draft autosave.
    const { result, rerender } = renderHook(({ tick }) => ({ ...useTransientNotice<string[]>(), tick }), {
      initialProps: { tick: 0 },
    });
    act(() => result.current.show(["Last saved: 10:00"]));
    const firstId = result.current.view?.id;
    for (let i = 0; i < 10; i += 1) {
      rerender({ tick: i + 1 }); // autosave tick: no status change, no show()
      act(() => void vi.advanceTimersByTime(300));
    }
    expect(result.current.view?.id).toBe(firstId);
    act(() => void vi.advanceTimersByTime(NOTICE_HOLD_MS + NOTICE_FADE_MS));
    expect(result.current.view).toBeNull();
  });
});

describe("BoardNoticeStack", () => {
  const view = <T,>(value: T, extra: Partial<{ sticky: boolean; fading: boolean }> = {}) => ({
    id: 1,
    value,
    sticky: false,
    fading: false,
    ...extra,
  });

  it("renders nothing once dismissed, so it occupies no space and intercepts no touches", () => {
    const { container } = render(
      <BoardNoticeStack toast={null} status={null} onDismissToast={() => {}} />,
    );
    expect(container.firstChild).toBeNull();
  });

  it("shows the status lines and the toast, and fades via opacity", () => {
    render(
      <BoardNoticeStack
        toast={view("Board saved", { fading: true })}
        status={view(["Last saved: 10:00", "Loaded: Recovered draft"])}
        onDismissToast={() => {}}
      />,
    );
    expect(screen.getByText("Loaded: Recovered draft")).toBeTruthy();
    expect(screen.getByTestId("board-notice-toast").style.opacity).toBe("0");
    expect(screen.getByTestId("board-notice-toast").style.transition).toContain(`${NOTICE_FADE_MS}ms`);
    expect(screen.getByTestId("board-notice-status").style.opacity).toBe("1");
  });

  it("uses no transition under reduced motion", () => {
    setReducedMotion(true);
    render(<BoardNoticeStack toast={view("Board saved")} status={null} onDismissToast={() => {}} />);
    expect(screen.getByTestId("board-notice-toast").style.transition).toBe("none");
  });

  it("keeps errors visible with an accessible Dismiss button", () => {
    const onDismiss = vi.fn();
    render(<BoardNoticeStack toast={view("Save failed", { sticky: true })} status={null} onDismissToast={onDismiss} />);
    expect(screen.getByRole("alert").textContent).toContain("Save failed");
    fireEvent.click(screen.getByRole("button", { name: "Dismiss" }));
    expect(onDismiss).toHaveBeenCalledTimes(1);
  });

  it("routine notices carry no interactive control", () => {
    render(<BoardNoticeStack toast={view("Board saved")} status={null} onDismissToast={() => {}} />);
    expect(screen.queryByRole("button")).toBeNull();
  });

  it("keeps the recovery prompt (Resume and Discard) until the user decides", () => {
    const resume = vi.fn();
    const discard = vi.fn();
    render(
      <BoardNoticeStack
        toast={null}
        status={null}
        onDismissToast={() => {}}
        recoveryPrompt={
          <div style={RECOVERY_PROMPT_STYLE} role="dialog" aria-label="Recovered board draft">
            <p>Recovered unsaved board — Resume or Discard</p>
            <div style={RECOVERY_ACTIONS_STYLE}>
              <button style={RECOVERY_BUTTON_STYLE} onClick={resume}>Resume</button>
              <button style={RECOVERY_BUTTON_STYLE} onClick={discard}>Discard</button>
            </div>
          </div>
        }
      />,
    );
    act(() => void vi.advanceTimersByTime(120_000));
    fireEvent.click(screen.getByRole("button", { name: "Resume" }));
    fireEvent.click(screen.getByRole("button", { name: "Discard" }));
    expect(resume).toHaveBeenCalledTimes(1);
    expect(discard).toHaveBeenCalledTimes(1);
  });
});

describe("layout contract", () => {
  it("sits below the Phases counter on the same left edge and never intercepts touches", () => {
    expect(PHASES_CHIP_STYLE.height).toBe("32px");
    expect(NOTICE_STACK_STYLE.left).toBe(PHASES_CHIP_STYLE.left);
    // Stack top = the counter's own top inset + the counter's 32px height + a gap.
    expect(String(NOTICE_STACK_STYLE.top)).toContain(String(PHASES_CHIP_STYLE.top).replace(/^max\(12px, /, "max(12px, "));
    expect(String(NOTICE_STACK_STYLE.top)).toContain("+ 32px");
    expect(NOTICE_STACK_STYLE.pointerEvents).toBe("none");
    expect(NOTICE_STACK_STYLE.position).toBe("fixed");
  });

  it("fits the viewport in portrait and landscape (width and height bounded, scrolls if needed)", () => {
    expect(String(NOTICE_STACK_STYLE.width)).toContain("100vw");
    expect(NOTICE_STACK_STYLE.maxWidth).toBe("calc(100vw - 24px)");
    expect(String(NOTICE_STACK_STYLE.maxHeight)).toContain("100dvh");
    expect(NOTICE_STACK_STYLE.overflowY).toBe("auto");
    expect(NOTICE_STACK_STYLE.boxSizing).toBe("border-box");
    // No fixed left offset like the old 62px, which pushed a 320px panel off a 360px phone.
    expect(String(NOTICE_STACK_STYLE.left)).not.toContain("62px");
  });

  it("lets Resume and Discard wrap inside the panel rather than overflow it", () => {
    expect(RECOVERY_ACTIONS_STYLE.flexWrap).toBe("wrap");
    expect(RECOVERY_BUTTON_STYLE.minWidth).toBe(0);
    expect(RECOVERY_PROMPT_STYLE.boxSizing).toBe("border-box");
    expect(RECOVERY_PROMPT_STYLE.width).toBe("100%");
    expect(RECOVERY_PROMPT_STYLE.pointerEvents).toBe("auto");
  });
});
