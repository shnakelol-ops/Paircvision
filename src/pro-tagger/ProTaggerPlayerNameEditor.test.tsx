// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { ProTaggerPlayerNameEditor } from "./ProTaggerPlayerNameEditor";
import { buildDefaultSquad } from "./pro-tagger-session";

afterEach(cleanup);
const home = buildDefaultSquad("HOME");
const away = buildDefaultSquad("AWAY");
const named = { ...away, players: away.players.map((p) => (p.number === 3 ? { ...p, name: "Old Name" } : p)) };

function mount(extra: Partial<Parameters<typeof ProTaggerPlayerNameEditor>[0]> = {}) {
  const onSave = vi.fn(), onCancel = vi.fn();
  render(<ProTaggerPlayerNameEditor homeTeamName="Ballylanders" awayTeamName="Galtee Gaels" homePlayers={home.players} awayPlayers={named.players} onSave={onSave} onCancel={onCancel} {...extra} />);
  return { onSave, onCancel };
}
const input = (n: number) => screen.getByLabelText(`Name for number ${n}`) as HTMLInputElement;

describe("ProTaggerPlayerNameEditor", () => {
  it("offers only names: no add / load / save team / colour / kit controls", () => {
    mount();
    expect(screen.queryByText(/Add Player/i)).toBeNull();
    expect(screen.queryByText(/Load Team|Save Team|Team Colours|Jersey/i)).toBeNull();
    expect(screen.getByText("Save & Return")).toBeTruthy();
  });

  it("saves only the changed rows, by player id, for each team", () => {
    const { onSave } = mount();
    fireEvent.change(input(8), { target: { value: "  Seán Ryan " } });
    fireEvent.click(screen.getByText("Galtee Gaels"));
    fireEvent.change(input(3), { target: { value: "New Name" } });
    fireEvent.click(screen.getByText("Save & Return"));
    expect(onSave).toHaveBeenCalledTimes(1);
    const patches = onSave.mock.calls[0][0];
    expect(patches.home).toEqual({ [home.players.find((p) => p.number === 8)!.id]: "Seán Ryan" });
    expect(patches.away).toEqual({ [named.players.find((p) => p.number === 3)!.id]: "New Name" });
  });

  it("blocks a blank overwrite of a saved name and writes nothing", () => {
    const { onSave } = mount();
    fireEvent.click(screen.getByText("Galtee Gaels"));
    fireEvent.change(input(3), { target: { value: "   " } });
    fireEvent.click(screen.getByText("Save & Return"));
    expect(onSave).not.toHaveBeenCalled();
    expect(screen.getByRole("alert").textContent).toContain("#3");
  });

  it("saving with no changes just returns; Cancel with changes asks before discarding", () => {
    const a = mount();
    fireEvent.click(screen.getByText("Save & Return"));
    expect(a.onSave).not.toHaveBeenCalled();
    expect(a.onCancel).toHaveBeenCalledTimes(1);
    cleanup();
    const b = mount();
    fireEvent.change(input(8), { target: { value: "Seán" } });
    fireEvent.click(screen.getByText("Cancel"));
    expect(b.onCancel).not.toHaveBeenCalled();
    expect(screen.getByText("Discard name changes?")).toBeTruthy();
    fireEvent.click(screen.getByText("Keep editing"));
    expect(input(8).value).toBe("Seán");
    fireEvent.click(screen.getByText("Cancel"));
    fireEvent.click(screen.getByText("Discard"));
    expect(b.onCancel).toHaveBeenCalledTimes(1);
  });

  it("warns (without blocking) when a name will show as a number, and allows duplicates", () => {
    const { onSave } = mount();
    fireEvent.change(input(8), { target: { value: "Dave" } });
    expect(screen.getByText(/Reports will show this as #8/)).toBeTruthy();
    fireEvent.change(input(9), { target: { value: "Dave" } });
    fireEvent.click(screen.getByText("Save & Return"));
    expect(onSave).toHaveBeenCalledTimes(1);
  });

  it("shows an unconfirmed-save notice with a read-only recheck, keeping the draft", () => {
    const onRecheck = vi.fn();
    mount({ notice: { kind: "uncertain", text: "Could not confirm the names were saved." }, onRecheck });
    fireEvent.change(input(8), { target: { value: "Seán" } });
    fireEvent.click(screen.getByText("Check storage again"));
    expect(onRecheck).toHaveBeenCalled();
    expect(input(8).value).toBe("Seán");
  });

  it("Enter moves to the next row and the keyboard hints are set", () => {
    mount();
    expect(input(1).getAttribute("autocapitalize")).toBe("words");
    expect(input(1).getAttribute("enterkeyhint")).toBe("next");
    input(1).focus();
    fireEvent.keyDown(input(1), { key: "Enter" });
    expect(document.activeElement).toBe(input(2));
  });
});
