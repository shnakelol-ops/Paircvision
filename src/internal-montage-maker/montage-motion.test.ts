// @vitest-environment node
import { describe, expect, it } from "vitest";
import { CINEMATIC_ZOOM, MIN_PAN_FRACTION, NO_MOTION, PAN_REACH, ZOOM_AMOUNT, drawMovedItem, ease, frameT, moveRect, motionAt, seedOf, stillStrategy } from "./montage-motion";
import { FIT, NO_CROP, FUN_MOTIONS, PHOTO_MOTIONS, applyPhotoMotion, emptyProject, motionOf, placeItem, planTimeline, type ImageItem, type MontageProject, type PhotoMotion } from "./montage-plan";

const W = 1080, H = 1920;
const photo = (over: Partial<ImageItem> = {}): ImageItem => ({ id: "p1", kind: "image", file: new File(["x"], "a.jpg"), caption: "", width: 4032, height: 3024, crop: NO_CROP, framing: FIT, seconds: 4, ...over });
const motions = PHOTO_MOTIONS.map((m) => m.value);

describe("deterministic frame-time calculations", () => {
  it("frameT runs 0…1 across the segment and ends exactly on 1", () => {
    expect(frameT(0, 120)).toBe(0);
    expect(frameT(119, 120)).toBe(1);
    expect(frameT(0, 1)).toBe(0);
    expect(frameT(60, 120)).toBeCloseTo(60 / 119, 10);
    expect(frameT(-5, 10)).toBe(0);
    expect(frameT(99, 10)).toBe(1);
  });
  it("ease is smooth, monotonic and clamped", () => {
    expect(ease(0)).toBe(0);
    expect(ease(1)).toBeCloseTo(1, 12);
    expect(ease(0.5)).toBeCloseTo(0.5, 12);
    let prev = -1;
    for (let i = 0; i <= 100; i++) { const v = ease(i / 100); expect(v).toBeGreaterThanOrEqual(prev); prev = v; }
    expect(ease(-3)).toBe(0);
    expect(ease(7)).toBeCloseTo(1, 12);
  });
  it("same inputs always give the same state (no clock, no randomness)", () => {
    for (const m of motions) for (const t of [0, 0.13, 0.5, 0.99, 1]) expect(motionAt(m, t, 12345)).toEqual(motionAt(m, t, 12345));
  });
  it("seeds are stable and spread out", () => {
    expect(seedOf("m1")).toBe(seedOf("m1"));
    expect(new Set(["m1", "m2", "m3", "m4", "m5", "m6", "m7", "m8"].map((s) => seedOf(s) & 3)).size).toBeGreaterThan(1);
  });
});

describe("motion boundaries", () => {
  it("none is the identity at every time", () => {
    for (const t of [0, 0.3, 1]) expect(motionAt("none", t)).toEqual(NO_MOTION);
  });
  it("zoom in goes 1 → 1.12, zoom out 1.12 → 1, both ending exactly on target", () => {
    expect(motionAt("zoomIn", 0).scale).toBe(1);
    expect(motionAt("zoomIn", 1).scale).toBeCloseTo(1 + ZOOM_AMOUNT, 12);
    expect(motionAt("zoomOut", 0).scale).toBeCloseTo(1 + ZOOM_AMOUNT, 12);
    expect(motionAt("zoomOut", 1).scale).toBeCloseTo(1, 12);
  });
  it("pans move the right way, hold the zoom, and stay inside ±PAN_REACH", () => {
    expect(motionAt("panLeft", 0).panX).toBeCloseTo(PAN_REACH);
    expect(motionAt("panLeft", 1).panX).toBeCloseTo(-PAN_REACH);
    expect(motionAt("panRight", 0).panX).toBeCloseTo(-PAN_REACH);
    expect(motionAt("panRight", 1).panX).toBeCloseTo(PAN_REACH);
    expect(motionAt("panUp", 0).panY).toBeCloseTo(PAN_REACH);
    expect(motionAt("panUp", 1).panY).toBeCloseTo(-PAN_REACH);
    expect(motionAt("panDown", 1).panY).toBeCloseTo(PAN_REACH);
    for (const m of ["panLeft", "panRight", "panUp", "panDown"] as PhotoMotion[]) {
      for (let i = 0; i <= 20; i++) {
        const s = motionAt(m, i / 20);
        expect(s.scale).toBeCloseTo(1 + ZOOM_AMOUNT, 12);
        expect(Math.abs(s.panX)).toBeLessThanOrEqual(PAN_REACH + 1e-9);
        expect(Math.abs(s.panY)).toBeLessThanOrEqual(PAN_REACH + 1e-9);
      }
    }
    expect(motionAt("panLeft", 0.5).panY).toBe(0);
    expect(motionAt("panUp", 0.5).panX).toBe(0);
  });
  it("cinematic pushes in to 1.15 with a drift whose direction depends only on the seed", () => {
    expect(motionAt("cinematic", 1, 0).scale).toBeCloseTo(1 + CINEMATIC_ZOOM);
    const dirs = new Set([0, 1, 2, 3].map((s) => `${Math.sign(motionAt("cinematic", 1, s).panX)}${Math.sign(motionAt("cinematic", 1, s).panY)}`));
    expect(dirs.size).toBe(4);
    for (let i = 0; i <= 20; i++) for (const s of [0, 1, 2, 3]) {
      const m = motionAt("cinematic", i / 20, s);
      expect(Math.abs(m.panX)).toBeLessThanOrEqual(0.5 + 1e-9);
      expect(Math.abs(m.panY)).toBeLessThanOrEqual(0.3 + 1e-9);
    }
  });
  it("unknown motion values behave as none", () => {
    expect(motionAt("teleport" as PhotoMotion, 0.5)).toEqual(NO_MOTION);
    expect(motionOf(photo({ motion: "teleport" as PhotoMotion }))).toBe("none");
    expect(motionOf(photo())).toBe("none");
  });
});

describe("placement: the photograph never leaves a Fill frame uncovered", () => {
  const fill = { mode: "fill" as const, zoom: 1, x: 0.5, y: 0.5 };
  it("with Fill framing every camera move at every time still covers the whole frame (playful effects deliberately move the whole photograph)", () => {
    const item = photo({ framing: fill });
    const { dest } = placeItem(item, W, H);
    for (const m of motions.filter((x) => !FUN_MOTIONS.includes(x))) for (let i = 0; i <= 40; i++) for (const seed of [0, 1, 2, 3]) {
      const r = moveRect(dest, motionAt(m, i / 40, seed), W, H);
      expect(r.x).toBeLessThanOrEqual(1e-6);
      expect(r.y).toBeLessThanOrEqual(1e-6);
      expect(r.x + r.width).toBeGreaterThanOrEqual(W - 1e-6);
      expect(r.y + r.height).toBeGreaterThanOrEqual(H - 1e-6);
    }
  });
  it("with no motion the rectangle is exactly the framed one", () => {
    const item = photo();
    const { dest } = placeItem(item, W, H);
    expect(moveRect(dest, NO_MOTION, W, H)).toEqual(dest);
  });
  it("a Fit photo with no spare room on an axis still moves a little when asked to pan", () => {
    const { dest } = placeItem(photo(), W, H); // landscape photo in a portrait frame: no vertical spare
    const a = moveRect(dest, motionAt("panUp", 0), W, H);
    const b = moveRect(dest, motionAt("panUp", 1), W, H);
    expect(a.y - b.y).toBeGreaterThan(0);
    expect(a.y - b.y).toBeLessThanOrEqual(2 * PAN_REACH * MIN_PAN_FRACTION * H + 1e-6);
  });
  it("draws through drawImage with the crop and the scale of the decoded bitmap", () => {
    const calls: number[][] = [];
    const ctx = { drawImage: (_s: unknown, ...a: number[]) => calls.push(a) } as unknown as CanvasRenderingContext2D;
    drawMovedItem(ctx, {} as CanvasImageSource, 2016, 1512, photo({ crop: { top: 0.1, bottom: 0, left: 0, right: 0 } }), W, H, NO_MOTION);
    const [sx, sy, sw, sh] = calls[0];
    expect(sx).toBe(0);
    expect(sy).toBeCloseTo(151.2, 0); // 10 % of 3024 display rows, scaled by the half-size bitmap
    expect(sw).toBe(2016);
    expect(sh).toBeCloseTo(1360.8, 0);
  });
});

describe("static rendering with motion disabled", () => {
  it("only photographs with a real motion leave the draw-once path", () => {
    expect(stillStrategy(photo(), "none")).toBe("static");
    expect(stillStrategy(photo(), "zoomIn")).toBe("motion");
    expect(stillStrategy(null, "zoomIn")).toBe("static");
    const video = { ...photo(), kind: "video" } as never;
    expect(stillStrategy(video, "zoomIn")).toBe("static");
  });
});

describe("Apply to all photographs, overrides and reset", () => {
  const base = (): MontageProject => ({
    ...emptyProject(),
    items: [photo({ id: "a", seconds: 3, caption: "One" }), { ...photo({ id: "v" }), kind: "video", sourceStart: 0, sourceEnd: 5, trimStart: 0, trimEnd: 5, hasAudio: true, keepAudio: true, rotation: 0, codec: "avc" } as never, photo({ id: "b", seconds: 6, motion: "panLeft" })],
  });
  it("applies to photographs only and changes nothing else, including duration", () => {
    const p = base();
    const q = applyPhotoMotion(p, "cinematic");
    expect(q.items.map((i) => motionOf(i))).toEqual(["cinematic", "none", "cinematic"]);
    expect(planTimeline(q)).toEqual(planTimeline(p));
    expect(q.items[0]).toMatchObject({ caption: "One", seconds: 3, framing: FIT, crop: NO_CROP });
    expect(q.items[1]).toBe(p.items[1]);
  });
  it("reset removes the field entirely, so a reset project equals an untouched one", () => {
    const p = base();
    const reset = applyPhotoMotion(applyPhotoMotion(p, "zoomIn"), "none");
    expect(reset.items.map((i) => motionOf(i))).toEqual(["none", "none", "none"]);
    expect("motion" in reset.items[0]).toBe(false);
    expect(reset.items[0]).toEqual(p.items[0]);
  });
  it("an individual override survives until the next Apply to all, and Apply to all replaces it", () => {
    let p = applyPhotoMotion(base(), "zoomOut");
    p = { ...p, items: p.items.map((i) => (i.id === "a" ? ({ ...i, motion: "panDown" } as ImageItem) : i)) };
    expect(p.items.map((i) => motionOf(i))).toEqual(["panDown", "none", "zoomOut"]);
    expect(applyPhotoMotion(p, "zoomIn").items.map((i) => motionOf(i))).toEqual(["zoomIn", "none", "zoomIn"]);
  });
  it("projects made before V1.3 (no motion field anywhere) plan and read exactly as before", () => {
    const p = base();
    for (const i of p.items) if (i.id === "b") delete (i as { motion?: PhotoMotion }).motion;
    expect(p.items.every((i) => motionOf(i) === "none")).toBe(true);
  });
});
