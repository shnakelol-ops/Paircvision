import { describe, expect, it } from "vitest";
import { ACCENT, TEXT } from "../pro-tagger/dashboard/htFtDashboardRenderer";
import { BRAND, brandRuns, captionLayout, drawItem, titleLayout, watermarkLayout, type Ctx2D } from "./montage-compose";
import { FIT, NO_CROP, placeItem } from "./montage-plan";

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
  it("stacks title, green accent and subtitle top to bottom with no logo block", () => {
    const L = titleLayout(measure, measure, "Kickout Strategy", "Ballylanders U14", 1080, 1920);
    expect(L).not.toHaveProperty("logo");
    expect(L.titleY).toBeLessThan(L.accent.y);
    expect(L.accent.y).toBeLessThan(L.subtitleY);
    expect(L.subtitleY).toBeLessThan(1920);
    expect(L.title.lines.join(" ")).toBe("KICKOUT STRATEGY");
  });

  it("works without a subtitle and keeps the block centred", () => {
    const L = titleLayout(measure, measure, "PáircVision", "", 1920, 1080);
    expect(L.subtitle).toBeNull();
    const top = L.titleY - Math.round(Math.round(L.title.size * 1.02) * 0.82);
    const bottom = L.accent.y + L.accent.height;
    expect(Math.abs(top - (1080 - bottom))).toBeLessThanOrEqual(2);
  });
});

describe("PáircVision wordmark", () => {
  it("uses the exact Analysis Card colours: white Páirc, green Vision", () => {
    expect(BRAND.wordPairc).toBe(TEXT);
    expect(BRAND.wordVision).toBe(ACCENT);
  });

  it("splits PáircVision into white Páirc + green Vision inside any line, any case", () => {
    expect(brandRuns("PÁIRCVISION")).toEqual([{ text: "PÁIRC", color: TEXT }, { text: "VISION", color: ACCENT }]);
    expect(brandRuns("Made with PáircVision today")).toEqual([
      { text: "Made with ", color: null }, { text: "Páirc", color: TEXT }, { text: "Vision", color: ACCENT }, { text: " today", color: null },
    ]);
    expect(brandRuns("PAIRCVISION")[1]).toEqual({ text: "VISION", color: ACCENT });
    expect(brandRuns("Kickout plan")).toEqual([{ text: "Kickout plan", color: null }]);
    expect(brandRuns("")).toEqual([{ text: "", color: null }]);
  });

  it.each([[1080, 1920], [1080, 1080], [1920, 1080]])("watermark is top-right, inset at least 5%% of the short side in %i×%i", (W, H) => {
    const L = watermarkLayout(W, H);
    const unit = Math.min(W, H);
    expect(W - L.right).toBeGreaterThanOrEqual(unit * 0.05 - 1);
    expect(L.baseline - L.size).toBeGreaterThanOrEqual(unit * 0.05 - L.size * 0.2 - 1);
    expect(L.size).toBeGreaterThanOrEqual(40);
    expect(L.size).toBeLessThanOrEqual(unit * 0.05);
  });
});

describe("drawItem", () => {
  const calls = () => {
    const out: number[][] = [];
    const ctx = { drawImage: (_s: unknown, ...a: number[]) => out.push(a) } as unknown as Ctx2D;
    return { ctx, out };
  };
  const item = { width: 1920, height: 1080, crop: { ...NO_CROP, left: 0.1, top: 0.05 }, framing: { mode: "custom" as const, zoom: 2.2, x: 0.3, y: 0.6 } };

  it("full-size pictures and half-size decoded video frames land on the same output rectangle", () => {
    const a = calls(), b = calls();
    drawItem(a.ctx, {} as CanvasImageSource, 1920, 1080, item, 1080, 1920);
    drawItem(b.ctx, {} as CanvasImageSource, 960, 540, item, 1080, 1920);
    const { src, dest } = placeItem(item, 1080, 1920);
    expect(a.out[0]).toEqual([src.x, src.y, src.width, src.height, dest.x, dest.y, dest.width, dest.height]);
    expect(b.out[0].slice(4)).toEqual(a.out[0].slice(4));
    expect(b.out[0].slice(0, 4)).toEqual(a.out[0].slice(0, 4).map((v) => v / 2));
  });

  it("Fit with no crop draws the whole source contained", () => {
    const a = calls();
    drawItem(a.ctx, {} as CanvasImageSource, 1920, 1080, { ...item, crop: NO_CROP, framing: FIT }, 1080, 1920);
    expect(a.out[0]).toEqual([0, 0, 1920, 1080, 0, 656, 1080, 608]);
  });
});
