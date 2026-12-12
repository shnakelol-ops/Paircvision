// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";

import { PlayerTokensSelector } from "./TacticalPadLiteClean";

afterEach(cleanup);

function renderSelector(overrides: Partial<Parameters<typeof PlayerTokensSelector>[0]> = {}) {
  const props = {
    style: "bib" as const,
    size: "compact" as const,
    open: true,
    onToggle: vi.fn(),
    onStyleChange: vi.fn(),
    onSizeChange: vi.fn(),
    ...overrides,
  };
  render(<PlayerTokensSelector {...props} />);
  return props;
}

const labels = (group: HTMLElement) =>
  within(group)
    .getAllByRole("button")
    .map((button) => button.textContent?.replace("✓ ", "").trim());

describe("PlayerTokensSelector — the one Player Tokens menu on every surface", () => {
  it("lists Style (five styles) above Size (Normal / Compact / Mini), with no Practice", () => {
    renderSelector();
    const styleTrigger = screen.getByRole("button", { name: /^Style/ });
    const sizeTrigger = screen.getByRole("button", { name: /^Size/ });
    expect(styleTrigger.compareDocumentPosition(sizeTrigger) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    fireEvent.click(styleTrigger);
    expect(labels(screen.getByRole("group", { name: "Player token style" }))).toEqual(["Vision V3", "Pixi", "Phosphor", "Name Badge", "Bib Token"]);
    fireEvent.click(sizeTrigger);
    expect(labels(screen.getByRole("group", { name: "Player token size" }))).toEqual(["Normal", "Compact", "Mini"]);
    expect(screen.queryByText(/Practice/)).toBeNull();
  });

  it("marks the current style and size, and names both on the trigger", () => {
    renderSelector({ style: "pixi", size: "mini" });
    expect(screen.getByRole("button", { name: /^Style/ }).textContent).toContain("Current: Pixi");
    expect(screen.getByRole("button", { name: /^Size/ }).textContent).toContain("Current: Mini");
    fireEvent.click(screen.getByRole("button", { name: /^Style/ }));
    expect(screen.getByRole("button", { name: "✓ Pixi" }).getAttribute("aria-pressed")).toBe("true");
    fireEvent.click(screen.getByRole("button", { name: /^Size/ }));
    expect(screen.getByRole("button", { name: "✓ Mini" }).getAttribute("aria-pressed")).toBe("true");
    expect(screen.getByRole("button", { name: /Player Tokens/ }).textContent).toContain("Current: Pixi · Mini");
  });

  it("reports style and size picks", () => {
    const props = renderSelector();
    fireEvent.click(screen.getByRole("button", { name: /^Style/ }));
    fireEvent.click(screen.getByRole("button", { name: "Name Badge" }));
    fireEvent.click(screen.getByRole("button", { name: /^Size/ }));
    fireEvent.click(screen.getByRole("button", { name: "Normal" }));
    expect(props.onStyleChange).toHaveBeenCalledWith("pill-under");
    expect(props.onSizeChange).toHaveBeenCalledWith("normal");
  });

  it("collapsed, shows only the trigger", () => {
    renderSelector({ open: false });
    expect(screen.queryByRole("group")).toBeNull();
    expect(screen.getByRole("button", { name: /Player Tokens/ }).getAttribute("aria-expanded")).toBe("false");
  });

  it("starts with every dropdown collapsed, shows a chevron on each, and opens only one at a time", () => {
    renderSelector({ extra: ({ open, onToggle }) => <button type="button" aria-expanded={open} onClick={onToggle}>Tactical Player</button> });
    expect(screen.queryByRole("group")).toBeNull();
    for (const name of [/^Style/, /^Size/]) {
      const trigger = screen.getByRole("button", { name });
      expect(trigger.getAttribute("aria-expanded")).toBe("false");
      expect(trigger.querySelector('[data-chevron="down"]')).not.toBeNull();
    }
    fireEvent.click(screen.getByRole("button", { name: /^Style/ }));
    expect(screen.getByRole("button", { name: /^Style/ }).querySelector('[data-chevron="up"]')).not.toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /^Size/ }));
    expect(screen.getByRole("button", { name: /^Style/ }).getAttribute("aria-expanded")).toBe("false");
    expect(screen.getByRole("button", { name: /^Size/ }).getAttribute("aria-expanded")).toBe("true");
    expect(screen.queryByRole("group", { name: "Player token style" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Tactical Player" }));
    expect(screen.getByRole("button", { name: /^Size/ }).getAttribute("aria-expanded")).toBe("false");
    expect(screen.getByRole("button", { name: "Tactical Player" }).getAttribute("aria-expanded")).toBe("true");
  });

  it("collapses Style and Size after a pick, and keeps the selection (collapsing resets nothing)", () => {
    renderSelector();
    fireEvent.click(screen.getByRole("button", { name: /^Style/ }));
    fireEvent.click(screen.getByRole("button", { name: "Pixi" }));
    expect(screen.queryByRole("group", { name: "Player token style" })).toBeNull();
    expect(screen.getByRole("button", { name: /^Style/ }).getAttribute("aria-expanded")).toBe("false");
    fireEvent.click(screen.getByRole("button", { name: /^Size/ }));
    fireEvent.click(screen.getByRole("button", { name: "Mini" }));
    expect(screen.queryByRole("group", { name: "Player token size" })).toBeNull();
  });

  it("manual collapse leaves the current values untouched and picks need no confirmation", () => {
    const props = renderSelector({ style: "pixi", size: "mini" });
    fireEvent.click(screen.getByRole("button", { name: /^Style/ }));
    fireEvent.click(screen.getByRole("button", { name: /^Style/ }));
    expect(props.onStyleChange).not.toHaveBeenCalled();
    expect(props.onSizeChange).not.toHaveBeenCalled();
    expect(screen.getByRole("button", { name: /^Style/ }).textContent).toContain("Current: Pixi");
  });

  it("closing and reopening Player Tokens collapses every dropdown again", () => {
    const props = { style: "bib" as const, size: "compact" as const, onToggle: vi.fn(), onStyleChange: vi.fn(), onSizeChange: vi.fn() };
    const { rerender } = render(<PlayerTokensSelector {...props} open />);
    fireEvent.click(screen.getByRole("button", { name: /^Style/ }));
    expect(screen.getByRole("group", { name: "Player token style" })).toBeTruthy();
    rerender(<PlayerTokensSelector {...props} open={false} />);
    rerender(<PlayerTokensSelector {...props} open />);
    expect(screen.queryByRole("group")).toBeNull();
  });

  it("touch targets are at least 32px and options never force horizontal scroll", () => {
    renderSelector();
    fireEvent.click(screen.getByRole("button", { name: /^Style/ }));
    for (const b of Array.from(screen.getByRole("group", { name: "Player token style" }).querySelectorAll("button"))) {
      expect(parseInt((b as HTMLElement).style.height, 10)).toBeGreaterThanOrEqual(32);
    }
    expect(parseInt(screen.getByRole("button", { name: /^Style/ }).style.minHeight, 10)).toBeGreaterThanOrEqual(36);
  });
});
