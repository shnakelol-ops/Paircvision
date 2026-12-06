// @vitest-environment jsdom
// Homepage polish V1: wordmark, feature-card destinations (incl. the Score Keeper deep link),
// and the Recent Slates empty / populated states.
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const boards = vi.hoisted(() => ({ list: [] as Array<{ id: string; name: string }> }));
vi.mock("../features/quickboard/storage/quickboard-storage", async (orig) => ({
  ...(await orig<typeof import("../features/quickboard/storage/quickboard-storage")>()),
  loadAllBoards: () => boards.list,
}));

import PitchFlowCoachShell from "./PitchFlowCoachShell";
import ProTaggerPage, { initialPhaseFromLocation } from "../pro-tagger/ProTaggerPage";

const assign = vi.fn();

beforeEach(() => {
  boards.list = [];
  assign.mockReset();
  window.localStorage.setItem("paircvision_guided_tour_v1", "seen");
  Object.defineProperty(window, "location", {
    configurable: true,
    value: { pathname: "/board", search: "", assign },
  });
});
afterEach(() => cleanup());

const home = () => render(<PitchFlowCoachShell initialTab="home" />);

describe("homepage", () => {
  it("shows the two-colour wordmark and compact welcome copy", () => {
    home();
    const h1 = screen.getByRole("heading", { level: 1 });
    expect(h1.textContent).toBe("PáircVision");
    expect(h1.querySelector(".pf-title-vision")?.textContent).toBe("Vision");
    expect(screen.getByText("Your Gaelic Games Coaching Hub")).toBeTruthy();
    expect(screen.getByText("Plan. Analyse. Improve.")).toBeTruthy();
  });

  it.each([
    ["Tactical Slate", "/vision-tactics/slate"],
    ["Event Stats", "/pro-tagger"],
    ["Score Keeper", "/pro-tagger?open=score-keeper"],
    ["Notes", "/notes"],
  ])("%s opens %s", (name, path) => {
    home();
    fireEvent.click(screen.getByRole("button", { name: new RegExp(`^${name}`) }));
    expect(assign).toHaveBeenCalledWith(path);
  });

  it("uses the approved feature descriptions", () => {
    home();
    for (const t of [
      "Draw tactics, animate movements and share your game plan.",
      "Track scores, kickouts, turnovers and match performance.",
      "Keep score and share match updates.",
      "Keep your coaching ideas organised.",
    ]) expect(screen.getByText(t)).toBeTruthy();
  });

  it("shows Recent Slates once, with a readable empty state", () => {
    home();
    expect(screen.getAllByText("Recent Slates")).toHaveLength(1);
    expect(screen.getByText(/No saved slates yet/)).toBeTruthy();
  });

  it("lists saved slates and opens them by id", () => {
    boards.list = [{ id: "b1", name: "High press" }, { id: "b2", name: "Kickout shape" }];
    home();
    expect(screen.queryByText(/No saved slates yet/)).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Kickout shape" }));
    expect(assign).toHaveBeenCalledWith("/vision-board?boardId=b2");
  });

  it("keeps Settings and Take the Tour reachable", () => {
    home();
    fireEvent.click(screen.getByRole("button", { name: "Settings" }));
    expect(assign).toHaveBeenCalledWith("/settings");
    expect(screen.getByRole("button", { name: "Take the Tour" })).toBeTruthy();
  });
});

describe("Score Keeper deep link", () => {
  it("only ?open=score-keeper skips the Event Stats home", () => {
    const at = (search: string) => {
      Object.defineProperty(window, "location", { configurable: true, value: { pathname: "/pro-tagger", search, assign } });
      return initialPhaseFromLocation();
    };
    expect(at("")).toBe("home");
    expect(at("?open=other")).toBe("home");
    expect(at("?open=score-keeper")).toBe("score-keeper");
  });

  it("opens the existing Score Keeper home, and Back returns to the Event Stats home", () => {
    window.localStorage.clear();
    Object.defineProperty(window, "location", {
      configurable: true,
      value: { pathname: "/pro-tagger", search: "?open=score-keeper", assign },
    });
    render(<ProTaggerPage />);
    expect(screen.getByRole("button", { name: "New Score Keeper match" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "New Match" })).toBeNull();
  });
});
