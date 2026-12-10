// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { TacticalPlayerMenuSection, TacticalPlayerQuickToggle, ELEVATED_CAMERA_DEG } from "./TacticalPlayerMenu";
import type { TacticalPlayerController, TacticalPlayerSnapshot } from "./tacticalPlayerController";
import type { GoalViewCamera } from "../sequenceGoalView";

afterEach(() => cleanup());

const snap = (over: Partial<TacticalPlayerSnapshot["prefs"]> = {}, status: TacticalPlayerSnapshot["status"] = "on"): TacticalPlayerSnapshot => ({
  prefs: { appearance: "tacticalPlayer", size: "normal", labels: true, arrows: true, ...over }, supported: true, status, active: status === "on", error: null,
});
const controller = () => ({ setPrefs: vi.fn() }) as unknown as TacticalPlayerController & { setPrefs: ReturnType<typeof vi.fn> };
const camera = (over: Partial<GoalViewCamera> = {}) =>
  ({ orbit: { yawDeg: 0, elevationDeg: null, zoom: 1 }, fitted: false, toggleFit: vi.fn(), setElevation: vi.fn(), ...over }) as unknown as GoalViewCamera;

describe("Tactical Player menu section (compact)", () => {
  it("is collapsed by default: one launcher row with the current setting, no controls", () => {
    render(<TacticalPlayerMenuSection controller={controller()} snapshot={snap()} goalViewMode="left-end" camera={camera()} onEnterGoalView={vi.fn()} />);
    const launcher = screen.getByRole("button", { name: /Tactical Player/ });
    expect(launcher.getAttribute("aria-expanded")).toBe("false");
    expect(launcher.textContent).toContain("Current: On · Normal");
    expect(screen.queryByRole("group")).toBeNull();
  });

  it("expands to compact segmented controls with every approved setting and no redundant headings", () => {
    const c = controller();
    render(<TacticalPlayerMenuSection controller={c} snapshot={snap()} goalViewMode="left-end" camera={camera()} onEnterGoalView={vi.fn()} />);
    fireEvent.click(screen.getByRole("button", { name: /Tactical Player/ }));
    for (const n of ["Classic", "Tactical Player", "Small", "Normal", "Large", "Player Labels", "Movement Arrows", "Elevated", "Fit Pitch"]) {
      expect(screen.getAllByRole("button", { name: new RegExp(n) }).length).toBeGreaterThan(0);
    }
    // Only one text heading is left (the inline "Size" label); the old View / Player Labels / Movement Arrows / Camera headings are gone.
    expect(document.querySelectorAll("p").length).toBe(1);
    expect(document.querySelector("p")?.textContent).toBe("Size");
    // compact: the grouped controls are four rows (appearance, size, display options, camera)
    expect(screen.getAllByRole("group").length).toBe(4);
  });

  it("Player Labels and Movement Arrows are inline toggles that keep their state in one tap", () => {
    const c = controller();
    render(<TacticalPlayerMenuSection controller={c} snapshot={snap()} goalViewMode="left-end" camera={camera()} onEnterGoalView={vi.fn()} />);
    fireEvent.click(screen.getByRole("button", { name: /Tactical Player/ }));
    fireEvent.click(document.querySelector('[data-action="tp-labels"]')!);
    expect(c.setPrefs).toHaveBeenLastCalledWith({ labels: false });
    fireEvent.click(document.querySelector('[data-action="tp-arrows"]')!);
    expect(c.setPrefs).toHaveBeenLastCalledWith({ arrows: false });
    fireEvent.click(document.querySelector('[data-action="tp-size-large"]')!);
    expect(c.setPrefs).toHaveBeenLastCalledWith({ size: "large" });
  });

  it("touch targets are at least 32px high and no control forces a horizontal scroll", () => {
    render(<TacticalPlayerMenuSection controller={controller()} snapshot={snap()} goalViewMode="left-end" camera={camera()} onEnterGoalView={vi.fn()} />);
    fireEvent.click(screen.getByRole("button", { name: /Tactical Player/ }));
    for (const b of Array.from(document.querySelectorAll<HTMLButtonElement>('[role="group"] button'))) {
      expect(parseInt(b.style.height, 10)).toBeGreaterThanOrEqual(32);
      expect(parseInt(b.style.minWidth, 10)).toBe(0);
    }
    for (const g of Array.from(document.querySelectorAll<HTMLElement>('[role="group"]'))) expect(g.style.gridTemplateColumns).toContain("minmax(0, 1fr)");
  });

  it("camera row (Elevated / Fit Pitch) only shows in Goal View with Tactical Player on, and drives the camera", () => {
    const cam = camera();
    const { rerender } = render(<TacticalPlayerMenuSection controller={controller()} snapshot={snap()} goalViewMode="top-down" camera={cam} onEnterGoalView={vi.fn()} />);
    fireEvent.click(screen.getByRole("button", { name: /Tactical Player/ }));
    expect(document.querySelector('[data-action="tp-elevated"]')).toBeNull();
    rerender(<TacticalPlayerMenuSection controller={controller()} snapshot={snap()} goalViewMode="left-end" camera={cam} onEnterGoalView={vi.fn()} />);
    fireEvent.click(document.querySelector('[data-action="tp-elevated"]')!);
    expect(cam.setElevation).toHaveBeenCalledWith(ELEVATED_CAMERA_DEG);
    fireEvent.click(document.querySelector('[data-action="tp-fit"]')!);
    expect(cam.toggleFit).toHaveBeenCalled();
  });

  it("choosing Tactical Player from Top-Down opens Goal View", () => {
    const enter = vi.fn(); const c = controller();
    render(<TacticalPlayerMenuSection controller={c} snapshot={snap({ appearance: "classic" }, "off")} goalViewMode="top-down" camera={null} onEnterGoalView={enter} />);
    fireEvent.click(screen.getByRole("button", { name: /Tactical Player/ }));
    fireEvent.click(document.querySelector('[data-action="tp-tactical"]')!);
    expect(c.setPrefs).toHaveBeenCalledWith({ appearance: "tacticalPlayer" });
    expect(enter).toHaveBeenCalled();
  });
});

describe("Tactical Player quick toggle icon", () => {
  it("uses an SVG icon (Heroicons family, like the Slate tokens) instead of an emoji", () => {
    render(<TacticalPlayerQuickToggle controller={controller()} snapshot={snap()} />);
    const btn = screen.getByRole("button", { name: /Tactical Player: on/ });
    expect(btn.querySelector("svg")).not.toBeNull();
    expect(btn.textContent).not.toMatch(/\p{Extended_Pictographic}/u);
    expect(btn.getAttribute("aria-pressed")).toBe("true");
  });
});
