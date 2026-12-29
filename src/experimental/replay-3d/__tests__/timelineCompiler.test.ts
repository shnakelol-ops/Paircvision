import { describe, expect, it } from "vitest";
import { DEMO_REPLAY_ROUTINES } from "../demoRoutines";
import { compileTacticalSlateTimeline, sampleCompiledTimeline } from "../timelineCompiler";
import {
  normalizedToPitch3D,
  PITCH_HALF_LENGTH_M,
  PITCH_HALF_WIDTH_M,
} from "../types";

describe("3D Replay coordinate mapping & Tactical Slate timeline compiler", () => {
  it("maps Tactical Slate center (50, 50) to 3D pitch origin (0, 0)", () => {
    const center = normalizedToPitch3D({ x: 50, y: 50 });
    expect(center.x).toBeCloseTo(0, 4);
    expect(center.z).toBeCloseTo(0, 4);
  });

  it("maps inner pitch edges to 145m x 90m GAA field dimensions", () => {
    const leftEdge = normalizedToPitch3D({ x: 1.25, y: 50 });
    const rightEdge = normalizedToPitch3D({ x: 98.75, y: 50 });
    const topEdge = normalizedToPitch3D({ x: 50, y: 2 });
    const bottomEdge = normalizedToPitch3D({ x: 50, y: 98 });

    expect(leftEdge.x).toBeCloseTo(-PITCH_HALF_LENGTH_M, 2);
    expect(rightEdge.x).toBeCloseTo(PITCH_HALF_LENGTH_M, 2);
    expect(topEdge.z).toBeCloseTo(-PITCH_HALF_WIDTH_M, 2);
    expect(bottomEdge.z).toBeCloseTo(PITCH_HALF_WIDTH_M, 2);
  });

  it("compiles a kickout -> handpass -> point routine directly from Tactical Slate data", () => {
    const routine = DEMO_REPLAY_ROUTINES[0]!;
    const timeline = compileTacticalSlateTimeline(routine);

    expect(timeline.durationSec).toBeGreaterThan(2.5);
    expect(timeline.frames.length).toBeGreaterThan(150);

    // Must classify GK #1 pass as kickout, short pass as handpass, and shot as shot
    const kinds = timeline.flights.map((f) => f.kind);
    expect(kinds).toContain("kickout");
    expect(kinds).toContain("handpass");
    expect(kinds).toContain("shot");

    // Verify aerial ball arc rises above ground during kickout flight
    const kickout = timeline.flights.find((f) => f.kind === "kickout")!;
    const midKickout = sampleCompiledTimeline(
      timeline,
      (kickout.startTimeSec + kickout.endTimeSec) / 2,
    );
    expect(midKickout.ball.flightKind).toBe("kickout");
    expect(midKickout.ball.y).toBeGreaterThan(4);

    // Verify smooth player motion and sprint/jog/carry action derivation across the sequence
    const peakMovingPlayers = Math.max(
      ...timeline.frames.map(
        (fr) => Object.values(fr.players).filter((p) => p.speedMps > 1.5).length,
      ),
    );
    expect(peakMovingPlayers).toBeGreaterThanOrEqual(3);
  });

  it("handles static formations with no routes gracefully", () => {
    const staticRoutine = {
      ...DEMO_REPLAY_ROUTINES[0]!,
      routes: [],
      passEvents: [],
      shotEvents: [],
    };
    const timeline = compileTacticalSlateTimeline(staticRoutine);
    expect(timeline.frames.length).toBeGreaterThanOrEqual(1);
    const f0 = sampleCompiledTimeline(timeline, 0);
    expect(Object.keys(f0.players).length).toBe(staticRoutine.tokens.length);
  });
});
