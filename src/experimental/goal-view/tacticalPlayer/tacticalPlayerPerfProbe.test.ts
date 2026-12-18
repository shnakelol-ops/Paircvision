import { describe, expect, it } from "vitest";
import { summariseFrameTimes } from "./tacticalPlayerPerfProbe";

describe("summariseFrameTimes", () => {
  it("returns zeros for no usable frames", () => {
    expect(summariseFrameTimes([]).frames).toBe(0);
    expect(summariseFrameTimes([0, -3, Number.NaN]).fpsAvg).toBe(0);
  });

  it("summarises a steady 60 fps run", () => {
    const s = summariseFrameTimes(Array.from({ length: 120 }, () => 16.67));
    expect(s.frames).toBe(120);
    expect(s.fpsAvg).toBeCloseTo(60, 0);
    expect(s.p95Ms).toBeCloseTo(16.7, 1);
    expect(s.over33Pct).toBe(0);
    expect(s.over50Count).toBe(0);
  });

  it("counts slow frames and reports percentiles by nearest rank", () => {
    const d = [...Array.from({ length: 96 }, () => 16), 40, 60, 120, 250];
    const s = summariseFrameTimes(d);
    expect(s.maxMs).toBe(250);
    expect(s.over33Pct).toBe(4);
    expect(s.over50Count).toBe(3);
    expect(s.over100Count).toBe(2);
    expect(s.p50Ms).toBe(16);
    expect(s.p99Ms).toBe(120);
  });
});
