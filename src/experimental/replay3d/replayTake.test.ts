import { describe, expect, it } from "vitest";
import { hasMovement, readReplayScene, sampleReplayScene, type ReplaySource } from "./replayScene";
import { buildReplayTake, DT, frameAt, toPitchMetres } from "./replayTake";

const scene = sampleReplayScene();
const take = buildReplayTake(scene.path, scene.players)!;

describe("toPitchMetres", () => {
  it("maps the Slate endlines and sidelines onto a 145 × 90 m pitch", () => {
    expect(toPitchMetres(1.25, 98)).toEqual([0, 0]);
    expect(toPitchMetres(98.75, 2)).toEqual([90, 145]);
    expect(toPitchMetres(1.25, 98, true)).toEqual([90, 145]);
  });
});

describe("buildReplayTake", () => {
  it("reads the sample as kickout, handpass, two kicks and a handpass", () => {
    expect(take.log.map((e) => [e.type, e.from, e.to])).toEqual([
      ["kickout", "B1", "B5"],
      ["hand", "B5", "B8"],
      ["kick", "B8", "B11"],
      ["kick", "B11", "B14"],
      ["hand", "B14", "B15"],
    ]);
  });

  it("gives the ball to the receiver when each flight ends and keeps it airborne before", () => {
    for (const event of take.log) {
      const after = frameAt(take, event.t1 + 2 * DT);
      expect(after.o).toBe(event.to);
      const mid = frameAt(take, (event.t0 + event.t1) / 2);
      expect(mid.o).toBeNull();
    }
  });

  it("finishes with every player exactly where the last snapshot put them", () => {
    const last = scene.path[scene.path.length - 1]!;
    const end = frameAt(take, take.dur);
    take.ids.forEach((id, index) => {
      const point = last.players.find((p) => p.id === id)!;
      const [across, along] = toPitchMetres(point.x, point.y);
      expect(end.p[index]![0]).toBeCloseTo(across, 6);
      expect(end.p[index]![1]).toBeCloseTo(along, 6);
    });
  });

  it("slows the board down and starts the kickout from the ground with a run-up", () => {
    expect(take.K).toBeGreaterThanOrEqual(3);
    expect(take.K).toBeLessThanOrEqual(6);
    expect(frameAt(take, 1).b[2]).toBeCloseTo(0.17);
    expect(take.nudge("B1", take.log[0]!.t0 - 1.3)).not.toBeNull();
    expect(take.nudge("B2", take.log[0]!.t0 - 1.3)).toBeNull();
  });

  it("starts the routine at the near end even when the kick comes from the right", () => {
    const mirrored = scene.path.map((s) => ({
      players: s.players.map((p) => ({ ...p, x: 100 - p.x })),
      football: s.football.map((b) => ({ ...b, x: 100 - b.x })),
    }));
    const turned = buildReplayTake(mirrored, scene.players)!;
    expect(turned.frames[0]!.b[1]).toBeLessThan(72.5);
  });

  it("does not modify the board data it was given", () => {
    const before = JSON.stringify(scene.path);
    buildReplayTake(scene.path, scene.players);
    expect(JSON.stringify(scene.path)).toBe(before);
  });
});

describe("readReplayScene", () => {
  const snapshot = (x: number) => ({ players: [{ id: "p", x, y: 50 }], football: [] });
  const source = (phases: unknown[]): ReplaySource => ({
    exportBoardState: () =>
      ({ startSnapshot: snapshot(10), phases, players: [{ id: "p", x: 40, y: 50 }] }) as unknown as ReturnType<
        ReplaySource["exportBoardState"]
      >,
    getPlayerViews: () => [
      { id: "p", number: 1, team: "BLUE", isGoalkeeper: true, label: "1", kitBaseColor: "black", kitBaseColorNumeric: 0x111827, kitPattern: "plain", kitPatternColor: "lime", kitPatternColorNumeric: 0x84cc16, worldX: 64, worldY: 50, visible: true },
    ],
    getBallViews: () => [],
  });

  it("uses the recorded phases when there are any", () => {
    expect(readReplayScene(source([snapshot(20), snapshot(30)])).path.map((s) => s.players[0]!.x)).toEqual([10, 20, 30]);
  });

  it("otherwise plays from the start shape to the board as it stands, like Slate's Play", () => {
    const read = readReplayScene(source([]));
    expect(read.path.map((s) => s.players[0]!.x)).toEqual([10, 40]);
    expect(read.players[0]!.keeper).toBe(true);
    expect(hasMovement(read.path)).toBe(true);
  });
});
