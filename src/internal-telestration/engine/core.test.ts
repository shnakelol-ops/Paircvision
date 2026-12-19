import { describe, expect, it } from "vitest";
import * as C from "./core";

const view = (W: number, H: number, doc = C.newDoc()) => ({ W, H, ox: 0, oy: 0, S: W / 1000, U: 1, pl: C.planeH(doc.plane), frontFade: true, look: "v3", family: "broadcast", noLabels: true, fl: 1 });

describe("engine geometry (R4 baseline)", () => {
  it("projects the pitch plane through a 4-point homography and back with no drift", () => {
    const h = C.planeH(C.defaultQuad())!;
    for (const [x, y] of [[3, 4], [30, 20], [57, 38], [0, 0], [60, 40]]) {
      const q = h.fwd(x, y)!, back = h.inv(q[0], q[1])!;
      expect(Math.hypot(back[0] - x, back[1] - y)).toBeLessThan(1e-9);
    }
  });
  it("round-trips a document through snapshot/restore (undo/redo storage) exactly", () => {
    const d = C.newDoc(); d.items.push({ id: "i1", type: "ring", space: "screen", color: "#22d3ee", p: [0.25, 0.5], r: 5 }); d.nextId = 2;
    const s = C.snapshot(d); d.items.length = 0; d.plane[0] = [0.9, 0.9]; C.restore(d, s);
    expect(C.snapshot(d)).toBe(s);
  });
  it("is zoom-invariant: scaling the view scales marker size and position exactly (no drift relative to the footage)", () => {
    for (const space of ["screen", "plane"] as const) {
      const it = { id: "i1", type: "ring", space, color: "#fff", p: space === "plane" ? [30, 28] : [0.4, 0.7], r: 5, dk: 1.3 } as const;
      const a = C.ringEllipse(it, view(1000, 560))!, k = 7.25, b = C.ringEllipse(it, view(1000 * k, 560 * k))!;
      expect(b.c[0] / k).toBeCloseTo(a.c[0], 8); expect(b.c[1] / k).toBeCloseTo(a.c[1], 8); expect(b.rx / k).toBeCloseTo(a.rx, 8); expect(b.ry / k).toBeCloseTo(a.ry, 8);
    }
  });
  it("keeps the accepted spotlight presets frozen: Subtle 0.75, Standard 1.25, Strong 2.1", () => {
    expect(Object.fromEntries(Object.entries(C.SPOT_PRESETS).map(([k, v]) => [k, v.intensity]))).toEqual({ subtle: 0.75, standard: 1.25, strong: 2.1 });
  });
  it("hit-tests markers through the same layout used for drawing", () => {
    const d = C.newDoc(); d.items.push({ id: "i1", type: "ring", space: "screen", color: "#fff", p: [0.5, 0.5], r: 5 });
    const V: any = view(1000, 560, d); V.layoutOnly = true; C.renderDoc(new Proxy({}, { get: () => () => undefined, set: () => true }) as unknown as CanvasRenderingContext2D, d, V);
    expect(C.hitItem(d, V, 500, 280, 20)?.id).toBe("i1"); expect(C.hitItem(d, V, 5, 5, 20)).toBeNull();
  });
});
