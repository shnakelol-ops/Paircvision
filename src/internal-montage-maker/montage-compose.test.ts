import { describe, expect, it } from "vitest";
import { captionLayout, logoRect, titleLayout } from "./montage-compose";

// 0.5 em per character: deterministic stand-in for canvas measureText.
const measure = (text: string, size: number) => text.length * size * 0.5;

describe("captionLayout", () => {
  it("is null for empty captions", () => {
    expect(captionLayout(measure, "  ", 1080, 1920)).toBeNull();
  });

  it.each([[1080, 1920], [1080, 1080], [1920, 1080]])("stays inside a %i×%i frame, near the bottom", (W, H) => {
    const long = "Ballylanders win the kickout and work it through the hands to a point";
    const L = captionLayout(measure, long, W, H)!;
    expect(L.fitted.lines.length).toBeLessThanOrEqual(2);
    expect(L.band.x).toBeGreaterThanOrEqual(0);
    expect(L.band.x + L.band.width).toBeLessThanOrEqual(W);
    expect(L.band.y + L.band.height).toBeLessThan(H);
    expect(L.band.y).toBeGreaterThan(H / 2);
    for (const line of L.fitted.lines) expect(measure(line, L.fitted.size)).toBeLessThanOrEqual(L.band.width);
  });
});

describe("titleLayout", () => {
  it("centres logo, title, accent and subtitle top to bottom", () => {
    const L = titleLayout(measure, measure, "Kickout Strategy", "Ballylanders U14", 1080, 1920, true, 880 / 300);
    expect(L.logo!.y).toBeLessThan(L.titleY);
    expect(L.titleY).toBeLessThan(L.accent.y);
    expect(L.accent.y).toBeLessThan(L.subtitleY);
    expect(L.subtitleY).toBeLessThan(1920);
    expect(L.title.lines.join(" ")).toBe("KICKOUT STRATEGY");
  });

  it("works without logo or subtitle", () => {
    const L = titleLayout(measure, measure, "PáircVision", "", 1920, 1080, false, 1);
    expect(L.logo).toBeNull();
    expect(L.subtitle).toBeNull();
  });
});

it("places the watermark in the top-right corner", () => {
  const r = logoRect(1080, 1920, 880 / 300);
  expect(r.x + r.width).toBeLessThan(1080);
  expect(r.y).toBeGreaterThan(0);
  expect(r.width).toBeLessThan(1080 / 4);
});
