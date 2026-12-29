import { describe, expect, it } from "vitest";
import {
  build30PlayerSlateBenchmarkBoard,
  compileTacticalSlateBoardTo3D,
} from "../slateTimelineAdapter";
import { sampleCompiledTimeline } from "../timelineCompiler";

describe("Tactical Slate multi-phase 3D timeline adapter", () => {
  it("compiles a real multi-phase 30-player (15v15) TacticalBoardState via compileSlatePlaybackTimeline & passFlights", () => {
    const board = build30PlayerSlateBenchmarkBoard();
    const timeline = compileTacticalSlateBoardTo3D({
      routineName: "15v15 Multi-Phase Slate Test",
      sport: "gaelic",
      boardState: board,
    });

    expect(timeline.tokens).toHaveLength(30);
    expect(timeline.durationSec).toBeGreaterThan(2.5);
    expect(timeline.frames.length).toBeGreaterThan(150);

    // Must extract canonical passFlights + shot from multi-phase Slate transitions
    const kinds = timeline.flights.map((f) => f.kind);
    expect(kinds).toContain("kickout");
    expect(kinds).toContain("handpass");
    expect(kinds).toContain("kickpass");
    expect(kinds).toContain("shot");

    // Verify aerial arc rises above ground during kickout flight
    const kickout = timeline.flights.find((f) => f.kind === "kickout")!;
    const mid = sampleCompiledTimeline(
      timeline,
      (kickout.startTimeSec + kickout.endTimeSec) / 2,
    );
    expect(mid.ball.flightKind).toBe("kickout");
    expect(mid.ball.y).toBeGreaterThan(4);

    // Verify multi-phase movement trajectories are compiled into 3D run arrows
    expect(timeline.routes3D.length).toBeGreaterThanOrEqual(15);
  });

  it("handles a static Tactical Slate board (no phases) cleanly", () => {
    const board = build30PlayerSlateBenchmarkBoard();
    const staticBoard = { ...board, phases: [], movementPaths: [] };
    const timeline = compileTacticalSlateBoardTo3D({
      routineName: "Static Slate",
      sport: "gaelic",
      boardState: staticBoard,
    });

    expect(timeline.tokens).toHaveLength(30);
    expect(timeline.durationSec).toBe(0);
    expect(timeline.frames).toHaveLength(1);
  });
});
