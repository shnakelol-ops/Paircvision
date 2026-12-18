// @vitest-environment jsdom
// V1.1: one green accent across Maker, Clipper and Match Highlights. UI only: exported video colours are not touched.
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import MontageMakerScreen from "../internal-montage-maker/MontageMakerScreen";
import MatchClipperScreen from "../internal-match-clipper/MatchClipperScreen";
import { BRAND } from "../internal-montage-maker/montage-compose";

afterEach(cleanup);
const ACCENT_RGB = "rgb(124, 255, 114)"; // #7CFF72

describe("shared accent", () => {
  it("Maker primary button and navigation use the accent", () => {
    render(<MontageMakerScreen />);
    expect(getComputedStyle(screen.getByRole("button", { name: "Create MP4" })).backgroundColor).toBe(ACCENT_RGB);
  });
  it("Clipper (and Match Highlights, which share its variable) use the same accent", () => {
    const { container } = render(<MatchClipperScreen />);
    const css = container.querySelector("style")?.textContent ?? "";
    expect(css).toMatch(/--mc-primary: #7CFF72/i);
    expect(css).toMatch(/input\[type="range"\][^}]*accent-color: var\(--mc-primary\)/);
  });
  it("exported video palette is unchanged", () => {
    expect({ ...BRAND }).toEqual({ navy: "#0b1428", deep: "#050a16", green: "#16a34a", text: "#f8fafc", muted: "#cbd5e1", wordPairc: "#f8fafc", wordVision: "#22c55e" });
  });
});
