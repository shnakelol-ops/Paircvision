/** Reads the Slate board (read-only) into a path the replay can compile. */
import type { TacticalPadLiteSurface } from "../../engine/pixi/createTacticalPadLiteSurface";
import type { TimelineSnapshot } from "../../engine/pixi/slatePlaybackTimeline";
import type { ReplayKit, ReplayPlayer } from "./replayTake";

export type ReplaySource = Pick<TacticalPadLiteSurface, "exportBoardState" | "getPlayerViews" | "getBallViews">;
export type ReplayScene = { players: ReplayPlayer[]; path: TimelineSnapshot[]; sample: boolean };

const hex = (value: number) => `#${value.toString(16).padStart(6, "0")}`;

function kitFor(base: number, patternColor: number, pattern: string): ReplayKit {
  const jersey = hex(base);
  const trim = hex(patternColor);
  const white = jersey === "#ffffff";
  return {
    jersey,
    trim,
    socks: jersey,
    shorts: white ? trim : "#f4f4f5",
    style: pattern === "hoops" ? "hoops" : pattern === "slash" ? "sash" : pattern === "chestDash" ? "hoop" : "plain",
  };
}

export function readReplayScene(source: ReplaySource): ReplayScene {
  const state = source.exportBoardState();
  const views = source.getPlayerViews().filter((view) => view.visible);
  const players: ReplayPlayer[] = views.slice(0, 32).map((view) => ({
    id: view.id,
    number: view.number,
    team: view.team,
    keeper: view.isGoalkeeper,
    kit: kitFor(view.kitBaseColorNumeric, view.kitPatternColorNumeric, view.kitPattern),
  }));
  const phases = (state.phases ?? []) as TimelineSnapshot[];
  const start = state.startSnapshot as TimelineSnapshot | undefined;
  if (!start) return { players, path: [], sample: false };
  if (phases.length > 0) return { players, path: [start, ...phases], sample: false };
  // No recorded phases: Slate's own Play runs from the start shape to the board as it stands.
  const current: TimelineSnapshot = {
    players: (state.players as { id: string; x: number; y: number }[]).map(({ id, x, y }) => ({ id, x, y })),
    football: source.getBallViews().map((ball) => ({
      id: ball.id,
      x: ball.worldX / 1.6,
      y: ball.worldY,
      attachedPlayerId: ball.attachedPlayerId,
      isFree: ball.isFree,
    })),
  };
  return { players, path: [start, current], sample: false };
}

/** True when anything at all moves between the first and a later snapshot. */
export function hasMovement(path: readonly TimelineSnapshot[]): boolean {
  const first = path[0];
  if (!first) return false;
  const moved = (a: { x: number; y: number } | undefined, b: { x: number; y: number }) =>
    !!a && Math.hypot(a.x - b.x, a.y - b.y) > 0.5;
  return path.slice(1).some(
    (snapshot) =>
      snapshot.players.some((p) => moved(first.players.find((q) => q.id === p.id), p)) ||
      snapshot.football.some((ball) => moved(first.football.find((q) => q.id === ball.id), ball)),
  );
}

/** A built-in two-team kickout, so the 3D view can be judged without drawing a routine first. */
export function sampleReplayScene(): ReplayScene {
  // [number, x, y] in Slate's 0–100 space; team BLUE kicks out from the left.
  const blue: [number, number, number][] = [
    [1, 4, 50], [2, 14, 18], [3, 16, 50], [4, 14, 82], [5, 24, 26], [6, 27, 50], [7, 24, 74], [8, 40, 40],
    [9, 42, 62], [10, 50, 20], [11, 54, 50], [12, 50, 80], [13, 72, 25], [14, 76, 50], [15, 72, 75],
  ];
  const red: [number, number, number][] = [
    [1, 96, 50], [2, 82, 28], [3, 82, 52], [4, 82, 74], [5, 66, 24], [6, 64, 50], [7, 66, 76], [8, 46, 36],
    [9, 47, 66], [10, 36, 22], [11, 34, 48], [12, 36, 78], [13, 22, 36], [14, 21, 55], [15, 23, 68],
  ];
  const BLUE_KIT = kitFor(0x2563eb, 0xffffff, "hoops");
  const RED_KIT = kitFor(0xdc2626, 0xffffff, "plain");
  const roster = [
    ...blue.map(([number, x, y]) => ({ id: `B${number}`, number, team: "BLUE" as const, x, y })),
    ...red.map(([number, x, y]) => ({ id: `R${number}`, number, team: "RED" as const, x, y })),
  ];
  const players: ReplayPlayer[] = roster.map((p) => ({
    id: p.id,
    number: p.number,
    team: p.team,
    keeper: p.number === 1,
    kit:
      p.number === 1
        ? kitFor(p.team === "BLUE" ? 0x111827 : 0xfacc15, p.team === "BLUE" ? 0x84cc16 : 0x111827, "plain")
        : p.team === "BLUE"
          ? BLUE_KIT
          : RED_KIT,
  }));
  // Each step: players who move to a new spot, then who has the ball.
  const steps: { move: Record<string, [number, number]>; ball: string }[] = [
    { move: {}, ball: "B1" },
    { move: { B5: [28, 14], B10: [44, 14], R10: [33, 17], B8: [33, 24] }, ball: "B5" },
    { move: { B5: [34, 16], B8: [41, 30], R10: [35, 20], B11: [52, 42] }, ball: "B8" },
    { move: { B8: [47, 32], B11: [56, 40], R8: [49, 36], B14: [72, 40], R6: [63, 46] }, ball: "B11" },
    { move: { B11: [62, 42], B14: [78, 42], R3: [80, 46], B9: [58, 58], B15: [80, 54] }, ball: "B14" },
    { move: { B14: [83, 46], R3: [84, 48], B15: [83, 56] }, ball: "B15" },
  ];
  const at = new Map(roster.map((p) => [p.id, { x: p.x, y: p.y }]));
  const path: TimelineSnapshot[] = steps.map((step) => {
    for (const [id, [x, y]] of Object.entries(step.move)) at.set(id, { x, y });
    const holder = at.get(step.ball)!;
    return {
      players: [...at].map(([id, p]) => ({ id, x: p.x, y: p.y })),
      football: [{ id: "ball", x: holder.x, y: holder.y, attachedPlayerId: step.ball, isFree: false }],
    };
  });
  return { players, path, sample: true };
}
