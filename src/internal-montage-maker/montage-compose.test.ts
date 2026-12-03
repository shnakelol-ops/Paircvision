import { describe, expect, it } from "vitest";
import { ACCENT, TEXT } from "../pro-tagger/dashboard/htFtDashboardRenderer";
import { BRAND, CAPTION_LOOKS, brandRuns, captionLayout, captionRuns, drawItem, titleLayout, watermarkLayout, type Ctx2D } from "./montage-compose";
import { fitText } from "../internal-matchday-pack/matchday-cover-text";
import { DEFAULT_CAPTION_STYLE, FIT, NO_CROP, placeItem, type CaptionStyle } from "./montage-plan";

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

describe("caption styles", () => {
  const FRAMES: [number, number][] = [[1080, 1920], [1080, 1080], [1920, 1080]];
  const TEXTS = ["Kickout", "Ballylanders win the kickout and work it through the hands to a point", "Supercalifragilisticexpialidociousandthensome"];
  const all: CaptionStyle[] = [];
  for (const preset of ["standard", "bold", "banner", "signature"] as const)
    for (const size of ["small", "medium", "large"] as const)
      for (const position of ["top", "middle", "bottom"] as const)
        for (const colour of ["white", "green", "whiteGreen"] as const) all.push({ preset, size, position, colour });

  // The original caption maths, kept here so the Standard preset can never drift from it.
  function legacy(text: string, W: number, H: number) {
    const unit = Math.min(W, H);
    const margin = Math.round(unit * 0.06), padX = Math.round(unit * 0.035), padY = Math.round(unit * 0.025);
    const maxSize = Math.round(unit * 0.058);
    const fitted = fitText(measure, text, { maxWidth: W - 2 * margin - 2 * padX, maxSize, minSize: Math.round(unit * 0.03), maxLines: 2, wrapBelow: Math.round(maxSize * 0.8) });
    const lineHeight = Math.round(fitted.size * 1.22);
    const textWidth = Math.max(...fitted.lines.map((l) => measure(l, fitted.size)));
    const bandW = Math.min(W - 2 * margin, Math.ceil(textWidth) + 2 * padX);
    const bandH = lineHeight * fitted.lines.length + 2 * padY;
    const band = { x: Math.round((W - bandW) / 2), y: H - Math.round(H * (H > W ? 0.1 : 0.07)) - bandH, width: bandW, height: bandH };
    return { fitted, band, lineHeight, firstBaseline: band.y + padY + Math.round(lineHeight * 0.8) };
  }

  it.each(FRAMES)("Standard / Medium / Bottom / White is the original caption at %i×%i", (W, H) => {
    for (const t of TEXTS) {
      const L = captionLayout(measure, t, W, H, DEFAULT_CAPTION_STYLE)!;
      const old = legacy(t, W, H);
      expect({ fitted: L.fitted, band: L.band, lineHeight: L.lineHeight, firstBaseline: L.firstBaseline }).toEqual(old);
      expect(L.align).toBe("center");
      expect(L.accent).toBeNull();
      expect(L.underline).toBeNull();
    }
  });

  it.each(FRAMES)("every style stays inside the safe margins and below the watermark at %i×%i", (W, H) => {
    const unit = Math.min(W, H);
    const margin = Math.round(unit * 0.06);
    const wm = watermarkLayout(W, H);
    for (const style of all) {
      for (const t of TEXTS) {
        const L = captionLayout(measure, t, W, H, style)!;
        const tag = `${style.preset}/${style.size}/${style.position} "${t}"`;
        expect(L.fitted.lines.length, tag).toBeLessThanOrEqual(2);
        expect(L.band.x, tag).toBeGreaterThanOrEqual(margin);
        expect(L.band.x + L.band.width, tag).toBeLessThanOrEqual(W - margin);
        const textLeft = L.align === "center" ? (W - Math.max(...L.fitted.lines.map((l) => measure(l, L.fitted.size)))) / 2 : L.textX;
        expect(textLeft, tag).toBeGreaterThanOrEqual(margin - 0.5);
        const bottom = Math.max(L.band.y + L.band.height, L.underline ? L.underline.y + L.underline.height : 0);
        expect(bottom, tag).toBeLessThanOrEqual(H - Math.round(H * 0.07));
        expect(L.fitted.size, tag).toBeGreaterThanOrEqual(Math.round(unit * 0.024));
        if (style.position === "top") expect(L.band.y, tag).toBeGreaterThan(wm.baseline);
        if (style.position === "middle") expect(Math.abs(L.band.y + L.band.height / 2 - H / 2), tag).toBeLessThanOrEqual(unit * 0.03);
      }
    }
  });

  it("sizes are ordered Small < Medium < Large for every preset", () => {
    for (const preset of Object.keys(CAPTION_LOOKS) as CaptionStyle["preset"][]) {
      const size = (s: CaptionStyle["size"]) => captionLayout(measure, "Kickout", 1080, 1920, { ...DEFAULT_CAPTION_STYLE, preset, size: s })!.fitted.size;
      expect(size("small")).toBeLessThan(size("medium"));
      expect(size("medium")).toBeLessThan(size("large"));
    }
  });

  it("Analysis Banner has a green accent bar; Signature has a green underline under the text", () => {
    const b = captionLayout(measure, "Press high", 1080, 1920, { ...DEFAULT_CAPTION_STYLE, preset: "banner" })!;
    expect(b.accent).toMatchObject({ x: b.band.x, y: b.band.y, height: b.band.height });
    expect(b.align).toBe("left");
    const s = captionLayout(measure, "Press high", 1080, 1920, { ...DEFAULT_CAPTION_STYLE, preset: "signature" })!;
    expect(s.underline!.y).toBeGreaterThan(s.firstBaseline);
    expect(Math.abs(s.underline!.x + s.underline!.width / 2 - 540)).toBeLessThanOrEqual(1);
  });

  it("Sports Bold and Analysis Banner use the title fonts in capitals", () => {
    expect(CAPTION_LOOKS.bold.font(40)).toContain("italic 800");
    expect(CAPTION_LOOKS.bold.upper).toBe(true);
    expect(CAPTION_LOOKS.banner.upper).toBe(true);
    expect(captionLayout(measure, "press high", 1080, 1920, { ...DEFAULT_CAPTION_STYLE, preset: "bold" })!.fitted.lines[0]).toBe("PRESS HIGH");
  });

  it("colours: White, Green and White & Green, keeping the PáircVision wordmark colours", () => {
    expect(captionRuns("Press high", 0, 1, "white")).toEqual([{ text: "Press high", color: BRAND.text }]);
    expect(captionRuns("Press high", 0, 1, "green")).toEqual([{ text: "Press high", color: BRAND.wordVision }]);
    expect(captionRuns("Press high", 0, 1, "whiteGreen")).toEqual([{ text: "Press ", color: BRAND.text }, { text: "high", color: BRAND.wordVision }]);
    expect(captionRuns("Line two", 1, 2, "whiteGreen")).toEqual([{ text: "Line two", color: BRAND.wordVision }]);
    expect(captionRuns("Line one", 0, 2, "whiteGreen")).toEqual([{ text: "Line one", color: BRAND.text }]);
    const runs = captionRuns("By PáircVision", 0, 1, "green");
    expect(runs.map((r) => r.text).join("")).toBe("By PáircVision");
    expect(runs.some((r) => r.color === BRAND.wordPairc)).toBe(true);
  });
});
