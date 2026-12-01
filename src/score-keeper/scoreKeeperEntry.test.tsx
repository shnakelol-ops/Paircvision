// @vitest-environment jsdom
// Score Keeper's entry from the Event Stats home and its simplified setup —
// and that Event Stats' own home and setup are unchanged.
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import ProTaggerPage from "../pro-tagger/ProTaggerPage";
import { ProTaggerSetupScreen } from "../pro-tagger/ProTaggerSetupScreen";
import { saveTeam, buildNewTeam } from "../pro-tagger/pro-tagger-team-storage";
import { readScoreKeeperMatches } from "./score-keeper-storage";

beforeEach(() => window.localStorage.clear());
afterEach(() => { cleanup(); vi.restoreAllMocks(); });

const buttonTexts = () => screen.getAllByRole("button").map((b) => b.textContent?.trim());

describe("Event Stats home", () => {
  it("lists New Match, Score Keeper, Saved Matches, Options — New Match text unchanged", () => {
    render(<ProTaggerPage />);
    expect(buttonTexts()).toEqual(["New Match", "Score Keeper", "Saved Matches", "Options"]);
    // The browser laboratory finds the Event Stats home by this text (substring, case-insensitive).
    expect(screen.getAllByText(/new match/i)).toHaveLength(1);
  });

  it("New Match still opens the unchanged Event Stats setup", () => {
    render(<ProTaggerPage />);
    fireEvent.click(screen.getByRole("button", { name: "New Match" }));
    expect(screen.getByText("Event Stats")).toBeTruthy();
    expect(screen.getByText("MATCH TARGETS")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Continue → Squads" })).toBeTruthy();
    expect(screen.getAllByRole("button").map((b) => b.textContent)).not.toContain("10 min");
    expect(screen.queryByLabelText("Home primary colour")).toBeNull();
  });

  it("Score Keeper → New → simplified setup → straight to capture, saved separately", () => {
    render(<ProTaggerPage />);
    fireEvent.click(screen.getByRole("button", { name: "Score Keeper" }));
    fireEvent.click(screen.getByRole("button", { name: "New Score Keeper match" }));
    expect(screen.queryByText("MATCH TARGETS")).toBeNull();
    for (const d of ["10 min", "15 min", "20 min", "25 min", "30 min", "35 min", "40 min"]) {
      expect(screen.getByRole("button", { name: d })).toBeTruthy();
    }
    fireEvent.change(screen.getByPlaceholderText("e.g. Kilkenny"), { target: { value: "Ballylanders" } });
    fireEvent.change(screen.getByPlaceholderText("e.g. Tipperary"), { target: { value: "Galbally" } });
    fireEvent.click(screen.getByRole("button", { name: "15 min" }));
    fireEvent.click(screen.getByRole("button", { name: "Start Score Keeper" }));

    // Capture screen — no squads, direction or pitch steps in between.
    fireEvent.click(screen.getByRole("button", { name: "Start match" }));
    fireEvent.click(screen.getByRole("button", { name: "Ballylanders Point" }));
    const [m] = readScoreKeeperMatches();
    expect(m).toMatchObject({ format: "score-keeper", halfDurationMinutes: 15, sport: "gaelic" });
    expect(m.home.name).toBe("Ballylanders");
    expect(window.localStorage.getItem("pitchflow_pro_tagger_matches_v1")).toBeNull();

    // Back to the Score Keeper list: the match is there to resume.
    fireEvent.click(screen.getByRole("button", { name: "‹ Exit" }));
    expect(screen.getByText(/Resume match/)).toBeTruthy();
    expect(screen.getAllByText(/Ballylanders 0-01 \(1\) v Galbally 0-00 \(0\)/).length).toBeGreaterThan(0);
  });
});

describe("saved Score Keeper match history", () => {
  it("each saved match opens its Match Timeline", () => {
    render(<ProTaggerPage />);
    fireEvent.click(screen.getByRole("button", { name: "Score Keeper" }));
    fireEvent.click(screen.getByRole("button", { name: "New Score Keeper match" }));
    fireEvent.change(screen.getByPlaceholderText("e.g. Kilkenny"), { target: { value: "Ballylanders" } });
    fireEvent.click(screen.getByRole("button", { name: "Start Score Keeper" }));
    fireEvent.click(screen.getByRole("button", { name: "Start match" }));
    fireEvent.click(screen.getByRole("button", { name: "Ballylanders Goal" }));
    fireEvent.click(screen.getByRole("button", { name: "‹ Exit" }));

    fireEvent.click(screen.getByRole("button", { name: "Match Timeline" }));
    const dialog = screen.getByRole("dialog", { name: "Match Timeline" });
    expect(dialog.textContent).toContain("Goal");
    expect(dialog.textContent).toContain("1-00 – 0-00");
  });
});

describe("simplified setup — saved club", () => {
  it("picking a saved club fills its name, colours and crest link", () => {
    saveTeam(buildNewTeam({ teamName: "Ballylanders", primaryColour: "#7f1d1d", secondaryColour: "#ffffff", players: [] }));
    const onStart = vi.fn();
    render(<ProTaggerSetupScreen scoreKeeper={{ onBack: () => {}, onStart }} />);
    const select = screen.getByLabelText("Home saved club") as HTMLSelectElement;
    fireEvent.change(select, { target: { value: select.options[1].value } });
    fireEvent.click(screen.getByRole("button", { name: "Start Score Keeper" }));
    const setup = onStart.mock.calls[0][0];
    expect(setup.home).toEqual({
      name: "Ballylanders", primaryColour: "#7f1d1d", secondaryColour: "#ffffff", savedTeamId: select.options[1].value,
    });
    expect(setup.away.savedTeamId).toBeUndefined();
    expect(setup).not.toHaveProperty("targets");
    expect(setup).not.toHaveProperty("homeSquad");
  });
});
