// @vitest-environment node
// V1.3 Stage B: playful whole-photograph effects, intensity levels, safety and determinism.
import { describe, expect, it } from "vitest";
import { LAYER_MAX_EDGE, MAX_RHYTHM_HZ, NO_MOTION, ROTATING_MOTIONS, buildPhotoLayer, drawMovedItem, drawMovedLayer, usesPhotoLayer, isFunMotion, moveRect, motionAt, frameT, type MotionState } from "./montage-motion";
import { FIT, FUN_MOTIONS, MOTION_INTENSITIES, NO_CROP, applyPhotoMotion, emptyProject, intensityOf, motionOf, planTimeline, setMotion, type ImageItem, type MontageProject, type MotionIntensity, type PhotoMotion } from "./montage-plan";

const W = 1080, H = 1920, FPS = 30;
const intensities: MotionIntensity[] = ["gentle", "normal", "wild"];
const photo = (over: Partial<ImageItem> = {}): ImageItem => ({ id: "p1", kind: "image", file: new File(["x"], "a.jpg"), caption: "", width: 4032, height: 3024, crop: NO_CROP, framing: FIT, seconds: 4, ...over });
const frames = (m: PhotoMotion, i: MotionIntensity, seconds: number, seed = 7): MotionState[] => {
  const n = Math.round(seconds * FPS);
  return Array.from({ length: n }, (_, f) => ({ ...motionAt(m, frameT(f, n), seed, { seconds, intensity: i }) }));
};
const peak = (s: MotionState[], pick: (m: MotionState) => number) => Math.max(...s.map((m) => Math.abs(pick(m))));

describe("the eight playful effects", () => {
  it("are all listed and recognised as playful", () => {
    expect([...FUN_MOTIONS]).toEqual(["bounce", "shake", "wobble", "swing", "pulse", "spin", "dance", "punch"]);
    for (const m of FUN_MOTIONS) expect(isFunMotion(m)).toBe(true);
    expect(isFunMotion("zoomIn")).toBe(false);
    expect(isFunMotion("none")).toBe(false);
  });

  it("are deterministic: same inputs, same pose, with or without a reused object", () => {
    const reuse = { ...NO_MOTION };
    for (const m of FUN_MOTIONS) for (const i of intensities) for (const t of [0, 0.21, 0.5, 0.77, 1]) {
      const a = motionAt(m, t, 99, { seconds: 5, intensity: i });
      expect(motionAt(m, t, 99, { seconds: 5, intensity: i })).toEqual(a);
      expect({ ...motionAt(m, t, 99, { seconds: 5, intensity: i }, reuse) }).toEqual(a);
    }
  });

  it("the reused object is the one returned (no allocation per frame)", () => {
    const reuse = { ...NO_MOTION };
    expect(motionAt("bounce", 0.3, 1, undefined, reuse)).toBe(reuse);
  });

  it("are visually distinct: each effect moves a different combination of properties", () => {
    const sig = (m: PhotoMotion) => {
      const s = frames(m, "normal", 4);
      return ["scale", "shiftX", "shiftY", "rot"].map((k) => (peak(s, (x) => (k === "scale" ? x.scale - 1 : (x as unknown as Record<string, number>)[k])) > 1e-4 ? 1 : 0)).join("");
    };
    expect(sig("bounce")).toBe("1010"); // scale + vertical hop
    expect(sig("shake")).toBe("0111");
    expect(sig("wobble")).toBe("0001");
    expect(sig("swing")).toBe("0111");
    expect(sig("pulse")).toBe("1000");
    expect(sig("spin")).toBe("1001");
    expect(sig("dance")).toBe("1111");
    expect(sig("punch")).toBe("1000");
    // Effects that share a signature still differ in shape.
    const a = frames("shake", "normal", 4).map((x) => x.shiftX.toFixed(4)).join();
    const b = frames("swing", "normal", 4).map((x) => x.shiftX.toFixed(4)).join();
    expect(a).not.toBe(b);
    const c = frames("pulse", "normal", 4).map((x) => x.scale.toFixed(4)).join();
    const d = frames("punch", "normal", 4).map((x) => x.scale.toFixed(4)).join();
    expect(c).not.toBe(d);
  });
});

describe("intensity levels", () => {
  const strength: Record<string, (m: MotionState) => number> = {
    bounce: (m) => m.shiftY, shake: (m) => m.shiftX, wobble: (m) => m.rot, swing: (m) => m.rot, pulse: (m) => m.scale - 1, dance: (m) => m.shiftY, punch: (m) => m.scale - 1,
  };
  for (const [name, pick] of Object.entries(strength)) {
    it(`${name}: Gentle < Normal < Wild`, () => {
      const [g, n, w] = intensities.map((i) => peak(frames(name as PhotoMotion, i, 6), pick));
      expect(g).toBeGreaterThan(0);
      expect(g).toBeLessThan(n);
      expect(n).toBeLessThan(w);
    });
  }
  it("spin: Wild turns faster than Gentle over a long photograph", () => {
    const turns = (i: MotionIntensity) => Math.abs(motionAt("spin", 1, 2, { seconds: 8, intensity: i }).rot) / (2 * Math.PI);
    expect(turns("gentle")).toBeLessThan(turns("normal"));
    expect(turns("normal")).toBeLessThan(turns("wild"));
  });
  it("zoom and pan ignore intensity", () => {
    for (const m of ["zoomIn", "zoomOut", "panLeft", "panRight", "panUp", "panDown", "cinematic"] as PhotoMotion[]) {
      expect(motionAt(m, 0.4, 3, { seconds: 4, intensity: "wild" })).toEqual(motionAt(m, 0.4, 3, { seconds: 4, intensity: "gentle" }));
    }
  });
  it("an unknown intensity falls back to Normal", () => {
    expect(motionAt("bounce", 0.3, 1, { seconds: 4, intensity: "extreme" as MotionIntensity })).toEqual(motionAt("bounce", 0.3, 1, { seconds: 4, intensity: "normal" }));
  });
});

describe("clean cuts and comfort", () => {
  it("periodic effects start and end in the same neutral pose, for any duration of a second or more", () => {
    for (const m of ["bounce", "shake", "wobble", "swing", "pulse", "dance"] as PhotoMotion[]) for (const i of intensities) for (const seconds of [1, 1.5, 2.5, 4, 7, 12, 30]) for (const seed of [0, 5, 123456]) {
      const a = motionAt(m, 0, seed, { seconds, intensity: i });
      const b = motionAt(m, 1, seed, { seconds, intensity: i });
      for (const k of ["scale", "shiftX", "shiftY", "rot"] as const) {
        const want = k === "scale" ? 1 : 0;
        if (m === "shake" && k !== "scale") { expect(Math.abs(a[k] - b[k])).toBeLessThan(1e-9); continue; } // shake starts at its seeded phase, ends the same
        expect(a[k]).toBeCloseTo(want, 9);
        expect(b[k]).toBeCloseTo(want, 9);
      }
    }
  });
  it("spin finishes upright after whole turns", () => {
    for (const i of intensities) for (const seconds of [1, 2, 4, 9]) {
      const end = motionAt("spin", 1, 3, { seconds, intensity: i });
      expect(Math.abs(Math.sin(end.rot / 2))).toBeLessThan(1e-9);
      expect(end.scale).toBeCloseTo(1, 9);
      expect(motionAt("spin", 0, 3, { seconds, intensity: i }).rot).toBe(0);
    }
  });
  it("no frame jumps: per-frame change stays small at 30 fps for every effect, intensity and duration", () => {
    for (const m of FUN_MOTIONS) for (const i of intensities) for (const seconds of [0.5, 1, 2, 4, 10, 30]) {
      const s = frames(m, i, seconds, 11);
      for (let f = 1; f < s.length; f++) {
        expect(Math.abs(s[f].shiftX - s[f - 1].shiftX)).toBeLessThan(0.035);
        expect(Math.abs(s[f].shiftY - s[f - 1].shiftY)).toBeLessThan(0.035);
        expect(Math.abs(s[f].rot - s[f - 1].rot)).toBeLessThan(0.36); // about 20 degrees
        expect(Math.abs(s[f].scale - s[f - 1].scale)).toBeLessThan(0.16);
      }
    }
  });
  it("rhythmic effects never repeat faster than the comfort limit", () => {
    const channels: Record<string, (m: MotionState) => number> = { bounce: (m) => m.shiftY, wobble: (m) => m.rot, swing: (m) => m.rot, pulse: (m) => m.scale, dance: (m) => m.shiftY };
    for (const [name, pick] of Object.entries(channels)) for (const i of intensities) for (const seconds of [1, 3, 8, 20]) {
      const s = frames(name as PhotoMotion, i, seconds).map(pick);
      let reversals = 0;
      let dir = 0;
      for (let f = 1; f < s.length; f++) {
        const d = s[f] - s[f - 1];
        if (Math.abs(d) < 1e-9) continue;
        const nd = Math.sign(d);
        if (dir !== 0 && nd !== dir) reversals++;
        dir = nd;
      }
      expect(reversals / seconds).toBeLessThanOrEqual(2 * MAX_RHYTHM_HZ + 0.5);
    }
  });
  it("shake is a small movement (under 2.5 % of the frame) at every strength", () => {
    for (const i of intensities) {
      const s = frames("shake", i, 5);
      expect(peak(s, (m) => m.shiftX)).toBeLessThan(0.025);
      expect(peak(s, (m) => m.shiftY)).toBeLessThan(0.025);
      expect(peak(s, (m) => m.rot)).toBeLessThan(0.03);
    }
  });
  it("shake differs between photographs but repeats exactly for the same one", () => {
    const f = (seed: number) => frames("shake", "normal", 3, seed).map((m) => m.shiftX.toFixed(5)).join();
    expect(f(1)).toBe(f(1));
    expect(f(1)).not.toBe(f(2));
  });
  it("punch-in lands on its full size, overshoots slightly, and then creeps", () => {
    const s = frames("punch", "normal", 4).map((m) => m.scale);
    expect(s[0]).toBeCloseTo(1, 9);
    expect(Math.max(...s.slice(0, 16))).toBeGreaterThan(1.28); // reaches its size within half a second
    expect(s.at(-1)!).toBeGreaterThan(1.28);
    expect(s.at(-1)!).toBeLessThan(1.4);
  });
});

describe("drawing", () => {
  const record = () => {
    const log: string[] = [];
    const ctx = {
      save: () => log.push("save"), restore: () => log.push("restore"),
      translate: (x: number, y: number) => log.push(`translate ${x.toFixed(1)} ${y.toFixed(1)}`),
      rotate: (r: number) => log.push(`rotate ${r.toFixed(3)}`),
      drawImage: (_s: unknown, ...a: number[]) => log.push(`draw ${a.map((v) => v.toFixed(1)).join(" ")}`),
    } as unknown as CanvasRenderingContext2D;
    return { ctx, log };
  };
  it("without rotation it is a plain drawImage (no save/restore)", () => {
    const { ctx, log } = record();
    drawMovedItem(ctx, {} as CanvasImageSource, 4032, 3024, photo(), W, H, motionAt("bounce", 0.25, 1, { seconds: 4, intensity: "normal" }));
    expect(log).toHaveLength(1);
    expect(log[0].startsWith("draw")).toBe(true);
  });
  it("with rotation it rotates about the photograph's centre and restores the canvas", () => {
    const { ctx, log } = record();
    drawMovedItem(ctx, {} as CanvasImageSource, 4032, 3024, photo(), W, H, { ...NO_MOTION, rot: 0.1 });
    expect(log.map((l) => l.split(" ")[0])).toEqual(["save", "translate", "rotate", "draw", "restore"]);
    expect(log[1]).toBe("translate 540.0 960.0"); // centre of a Fit photograph in the frame
  });
  it("shift moves the rectangle by a fraction of the frame, scale about the centre", () => {
    const dest = { x: 0, y: 480, width: 1080, height: 810 };
    const r = moveRect(dest, { ...NO_MOTION, shiftX: 0.1, shiftY: -0.05, scale: 1.2 }, W, H);
    expect(r.width).toBeCloseTo(1296);
    expect(r.x + r.width / 2).toBeCloseTo(540 + 108);
    expect(r.y + r.height / 2).toBeCloseTo(885 - 96);
  });
});

describe("per-photo intensity, Apply to all and reset", () => {
  const base = (): MontageProject => ({ ...emptyProject(), items: [photo({ id: "a", seconds: 3, caption: "Hello" }), photo({ id: "b", seconds: 6 })] });
  it("normal intensity is stored as absent, so reset and untouched photographs are identical", () => {
    const p = base();
    const q = applyPhotoMotion(p, "bounce", "normal");
    expect("intensity" in q.items[0]).toBe(false);
    expect(applyPhotoMotion(q, "none")).toEqual(p);
  });
  it("applies a strength to every photograph without touching anything else", () => {
    const p = base();
    const q = applyPhotoMotion(p, "wobble", "wild");
    expect(q.items.map((i) => [motionOf(i), intensityOf(i)])).toEqual([["wobble", "wild"], ["wobble", "wild"]]);
    expect(planTimeline(q)).toEqual(planTimeline(p));
    expect(q.items[0]).toMatchObject({ caption: "Hello", framing: FIT, crop: NO_CROP, seconds: 3 });
  });
  it("one photograph can differ, and camera moves keep working", () => {
    let p = applyPhotoMotion(base(), "dance", "gentle");
    p = { ...p, items: p.items.map((i) => (i.id === "b" ? setMotion(i as ImageItem, "spin", "wild") : i)) };
    expect(p.items.map((i) => [motionOf(i), intensityOf(i)])).toEqual([["dance", "gentle"], ["spin", "wild"]]);
    expect(applyPhotoMotion(p, "cinematic").items.map((i) => motionOf(i))).toEqual(["cinematic", "cinematic"]);
  });
  it("the three strengths are offered in order", () => {
    expect(MOTION_INTENSITIES.map((m) => m.label)).toEqual(["Gentle", "Normal", "Wild"]);
  });
});

describe("framed photo layer for rotating effects", () => {
  const fakeCanvas = () => {
    const calls: number[][] = [];
    const made: { w: number; h: number }[] = [];
    const create = (w: number, h: number) => { made.push({ w, h }); return { canvas: { w, h } as unknown as CanvasImageSource, ctx: { imageSmoothingQuality: "low", drawImage: (_s: unknown, ...a: number[]) => calls.push(a) } as unknown as CanvasRenderingContext2D }; };
    return { create, calls, made };
  };
  it("exactly the effects that can rotate use a layer", () => {
    const rotates = (m: PhotoMotion) => frames(m, "wild", 4).some((s) => Math.abs(s.rot) > 1e-6);
    for (const m of FUN_MOTIONS) expect(usesPhotoLayer(m)).toBe(rotates(m));
    expect([...ROTATING_MOTIONS].sort()).toEqual(["dance", "shake", "spin", "swing", "wobble"]);
    expect(usesPhotoLayer("zoomIn")).toBe(false);
  });
  it("makes the layer once at the size the photograph is drawn, applying crop and framing", () => {
    const f = fakeCanvas();
    const item = photo({ crop: { top: 0.1, bottom: 0, left: 0, right: 0 }, framing: { mode: "fill", zoom: 1, x: 0.5, y: 0.5 } });
    const layer = buildPhotoLayer(f.create, {} as CanvasImageSource, 2016, 1512, item, W, H);
    expect(f.made).toEqual([{ w: layer.width, h: layer.height }]);
    expect(layer.width).toBeLessThanOrEqual(LAYER_MAX_EDGE);
    expect(layer.height).toBeLessThanOrEqual(LAYER_MAX_EDGE);
    expect(layer.dest.height).toBeGreaterThanOrEqual(H); // Fill covers the frame
    const [sx, sy, sw, sh, dx, dy, dw, dh] = f.calls[0];
    expect([sx, dx, dy]).toEqual([0, 0, 0]);
    expect(sy).toBeCloseTo(151.2, 0); // 10 % crop at half-size bitmap
    expect(sw).toBe(2016);
    expect(sh).toBeCloseTo(1360.8, 0);
    expect([dw, dh]).toEqual([layer.width, layer.height]);
  });
  it("caps the layer for extreme zoom without changing where it is drawn", () => {
    const f = fakeCanvas();
    const item = photo({ framing: { mode: "custom", zoom: 4, x: 0.5, y: 0.5 } });
    const layer = buildPhotoLayer(f.create, {} as CanvasImageSource, 4032, 3024, item, W, H);
    expect(Math.max(layer.width, layer.height)).toBeLessThanOrEqual(LAYER_MAX_EDGE);
    expect(layer.dest.width).toBeGreaterThan(LAYER_MAX_EDGE); // true destination is unchanged; only the layer is capped
    const draws: number[][] = [];
    const ctx = { save() {}, restore() {}, translate() {}, rotate() {}, drawImage: (_s: unknown, ...a: number[]) => draws.push(a) } as unknown as CanvasRenderingContext2D;
    drawMovedLayer(ctx, layer, W, H, NO_MOTION);
    expect(draws[0].slice(4)).toEqual([layer.dest.x, layer.dest.y, layer.dest.width, layer.dest.height]);
  });
  it("moving the layer lands where moving the bitmap would (same rectangle, same rotation)", () => {
    const f = fakeCanvas();
    const layer = buildPhotoLayer(f.create, {} as CanvasImageSource, 4032, 3024, photo(), W, H);
    const pose = motionAt("wobble", 0.3, 5, { seconds: 4, intensity: "wild" });
    const log = (fn: (ctx: CanvasRenderingContext2D) => void) => {
      const out: string[] = [];
      fn({ save: () => out.push("save"), restore: () => out.push("restore"), translate: (x: number, y: number) => out.push(`t ${x.toFixed(3)} ${y.toFixed(3)}`), rotate: (r: number) => out.push(`r ${r.toFixed(5)}`), drawImage: (_s: unknown, ...a: number[]) => out.push(`d ${a.slice(4).map((v) => v.toFixed(3)).join(" ")}`) } as unknown as CanvasRenderingContext2D);
      return out;
    };
    expect(log((c) => drawMovedLayer(c, layer, W, H, pose))).toEqual(log((c) => drawMovedItem(c, {} as CanvasImageSource, 4032, 3024, photo(), W, H, pose)));
  });
});
