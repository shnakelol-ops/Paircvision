import { describe, expect, it } from "vitest";
import { clubFlagArtwork as scoreKeeperFlag } from "../../score-keeper/scoreKeeperGraphic";
import { DASHBOARD_CREST_SIZE, MAP_CREST_SIZE, crestRect } from "../dashboard/crestDraw";
import { FLAG_HEIGHT, FLAG_WIDTH, clubFlagArtwork, drawClubFlag, drawCrestOrFlag, paintClubFlag } from "./club-flag";

type Call = { op: string; args: unknown[] };
function recorder() {
  const calls: Call[] = [];
  const state: Record<string, unknown> = {};
  const ctx = new Proxy(state, {
    get(t, p: string) {
      if (p in t) return t[p];
      return (...args: unknown[]) => { calls.push({ op: p, args: p.endsWith("Rect") ? [...args, t.fillStyle, t.strokeStyle] : args }); };
    },
    set(t, p: string, v) { t[p] = v; return true; },
  }) as unknown as CanvasRenderingContext2D;
  return { ctx, calls };
}
const doc = () => { const r = recorder(); return { r, doc: { createElement: () => ({ getContext: () => r.ctx, width: 0, height: 0 }) } as unknown as Document }; };

describe("club flag (shared by Score Keeper and Event Stats)", () => {
  it("is one implementation: Score Keeper uses the shared artwork", () => {
    expect(scoreKeeperFlag).toBe(clubFlagArtwork);
    expect([FLAG_WIDTH, FLAG_HEIGHT]).toEqual([300, 200]);
  });

  it("primary left half, secondary right half, light edge, no letters", () => {
    const { r, doc: d } = doc();
    const art = clubFlagArtwork("#16a34a", "#fbbf24", d)!;
    expect(art).toMatchObject({ width: 300, height: 200, needsBacking: false, key: "flag:#16a34a:#fbbf24" });
    const rects = r.calls.filter((c) => c.op === "fillRect");
    expect(rects.map((c) => c.args.slice(0, 4))).toEqual([[0, 0, 150, 200], [150, 0, 150, 200]]);
    expect(rects.map((c) => c.args[4])).toEqual(["#16a34a", "#fbbf24"]);
    expect(r.calls.some((c) => c.op === "strokeRect")).toBe(true);
    expect(r.calls.some((c) => c.op === "fillText" || c.op === "arc")).toBe(false);
  });

  it("drawn directly it takes exactly the footprint of the flag artwork drawn as a crest", () => {
    for (const size of [DASHBOARD_CREST_SIZE, MAP_CREST_SIZE, { maxW: 140, maxH: 136, targetSide: 120 }]) {
      const box = { cx: 290, cy: 248, ...size };
      const { ctx, calls } = recorder();
      drawClubFlag(ctx, "#111111", "#eeeeee", box);
      const want = crestRect({ width: FLAG_WIDTH, height: FLAG_HEIGHT }, box);
      const [x, y, w, h] = calls.filter((c) => c.op === "fillRect")[0].args as number[];
      expect(x).toBeCloseTo(want.x, 6);
      expect(y).toBeCloseTo(want.y, 6);
      expect(w * 2).toBeCloseTo(want.width, 6);
      expect(h).toBeCloseTo(want.height, 6);
    }
  });

  it("paintClubFlag at the artwork size reproduces the artwork exactly (same edge geometry)", () => {
    const a = recorder(); paintClubFlag(a.ctx, "#1", "#2", 0, 0, FLAG_WIDTH, FLAG_HEIGHT);
    const { r } = doc(); clubFlagArtwork("#1", "#2", { createElement: () => ({ getContext: () => r.ctx }) } as unknown as Document);
    expect(a.calls).toEqual(r.calls);
  });

  it("a drawable crest wins; otherwise the flag", () => {
    const box = { cx: 100, cy: 100, ...MAP_CREST_SIZE };
    const crest = { image: { tag: "c", width: 10, height: 10 } as unknown as CanvasImageSource, width: 10, height: 10, needsBacking: false, key: "c" };
    const withCrest = recorder(); drawCrestOrFlag(withCrest.ctx, crest, box, { primary: "#1", secondary: "#2" });
    expect(withCrest.calls.map((c) => c.op)).toContain("drawImage");
    expect(withCrest.calls.map((c) => c.op)).not.toContain("strokeRect");
    const without = recorder(); drawCrestOrFlag(without.ctx, null, box, { primary: "#1", secondary: "#2" });
    expect(without.calls.map((c) => c.op)).toContain("strokeRect");
    expect(without.calls.map((c) => c.op)).not.toContain("drawImage");
  });
});
