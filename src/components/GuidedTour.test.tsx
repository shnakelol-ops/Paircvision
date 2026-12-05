// @vitest-environment jsdom
// Guided Tour: six concise steps, optional/skippable, same completion key, no Match Clipper / video-clip claims.
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import GuidedTour from "./GuidedTour";

const KEY = "paircvision_guided_tour_v1";
beforeEach(() => window.localStorage.clear());
afterEach(() => cleanup());

const titles = () => screen.getByRole("dialog").querySelector("h2")!.textContent;

describe("GuidedTour", () => {
  it("walks six steps, including Score Keeper, and Done completes with the existing key", () => {
    render(<GuidedTour />);
    const seen: string[] = [];
    for (let i = 0; i < 5; i++) {
      seen.push(titles()!);
      expect(screen.getByText(`${i + 1} of 6`)).toBeTruthy();
      fireEvent.click(screen.getByRole("button", { name: "Next" }));
    }
    seen.push(titles()!);
    expect(seen).toEqual([
      "Welcome to PáircVision",
      "Plan — Tactical Slate",
      "Capture & Understand — Event Stats",
      "Score Keeper",
      "Remember — Notes",
      "Save, share and back up",
    ]);
    expect(screen.getByText(/Backup & Restore/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Done" }));
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(window.localStorage.getItem(KEY)).toBe("seen");
  });

  it("Skip dismisses at any step and records completion", () => {
    render(<GuidedTour />);
    fireEvent.click(screen.getByRole("button", { name: "Next" }));
    fireEvent.click(screen.getByRole("button", { name: "Skip" }));
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(window.localStorage.getItem(KEY)).toBe("seen");
  });

  it("does not reappear for returning users and does not touch the key", () => {
    window.localStorage.setItem(KEY, "seen");
    render(<GuidedTour />);
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(window.localStorage.getItem(KEY)).toBe("seen");
  });

  it("makes no Match Clipper or video-clip claims", () => {
    render(<GuidedTour />);
    let text = "";
    for (let i = 0; i < 6; i++) {
      text += screen.getByRole("dialog").textContent;
      if (i < 5) fireEvent.click(screen.getByRole("button", { name: "Next" }));
    }
    expect(text).not.toMatch(/clip|video|clipper/i);
  });
});
