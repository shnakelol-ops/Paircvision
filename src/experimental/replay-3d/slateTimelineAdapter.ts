import type { TacticalBoardState } from "../../engine/pixi/createTacticalPadLiteSurface";
import { SLATE_CARRY_WORLD } from "../../engine/pixi/slateCarryPresentation";
import { SLATE_WORLD_SCALE } from "../../engine/pixi/slatePlayerContinuity";
import {
  compileSlatePlaybackTimeline,
  sampleSlatePlaybackTimeline,
  type TimelineSnapshot,
} from "../../engine/pixi/slatePlaybackTimeline";
import type {
  MovementBoardToken,
  PremiumPlayerTokenColor,
  TacticalTrainingItem,
} from "../../movement-board/shell/types";
import {
  PITCH_HALF_LENGTH_M,
  normalizedToPitch3D,
  type BallActionKind,
  type BallFramePose,
  type CompiledReplayTimeline,
  type CompiledRoute3D,
  type PitchPoint2D,
  type PitchSport,
  type PlayerActionKind,
  type PlayerFramePose,
  type ReplayFlightEvent,
  type ReplayFrame,
} from "./types";

const SAMPLE_RATE_HZ = 60;
const STEP_MS = 1000 / SAMPLE_RATE_HZ;
const HANDPASS_MAX_DISTANCE_M = 22.5;

type RawSlatePlayer = {
  id: string;
  number?: number;
  team?: "BLUE" | "RED";
  teamColor?: string;
  x?: number;
  y?: number;
  kitBaseColor?: string;
  kitPattern?: string;
  kitPatternColor?: string;
};

type RawSlateItem = {
  id: string;
  type?: string;
  x?: number;
  y?: number;
  scale?: number;
};

const VALID_COLORS = new Set<PremiumPlayerTokenColor>([
  "red",
  "yellow",
  "blue",
  "black",
  "green",
  "orange",
  "purple",
  "white",
]);

function normalizeColor(raw: unknown, fallback: PremiumPlayerTokenColor): PremiumPlayerTokenColor {
  if (typeof raw === "string") {
    const lower = raw.toLowerCase() as PremiumPlayerTokenColor;
    if (VALID_COLORS.has(lower)) return lower;
  }
  return fallback;
}

function normalizeKitPattern(raw: unknown): MovementBoardToken["kitPattern"] {
  if (
    raw === "plain" ||
    raw === "hoops" ||
    raw === "stripes" ||
    raw === "slash" ||
    raw === "chestDash" ||
    raw === "gradient"
  ) {
    return raw;
  }
  return "plain";
}

function lerpAngle(a: number, b: number, t: number): number {
  let diff = ((b - a + Math.PI * 3) % (Math.PI * 2)) - Math.PI;
  if (diff < -Math.PI) diff += Math.PI * 2;
  return a + diff * t;
}

function isTimelineSnapshot(raw: unknown): raw is TimelineSnapshot {
  if (!raw || typeof raw !== "object") return false;
  const obj = raw as Record<string, unknown>;
  return Array.isArray(obj.players) && Array.isArray(obj.football);
}

function classifySlatePassKind(
  passerToken: MovementBoardToken | undefined,
  fromPos: PitchPoint2D,
  distanceM: number,
): BallActionKind {
  const isGk = passerToken?.number === 1;
  const nearGoal =
    Math.abs(fromPos.x + PITCH_HALF_LENGTH_M) <= 24 ||
    Math.abs(fromPos.x - PITCH_HALF_LENGTH_M) <= 24;
  if (isGk && nearGoal && distanceM >= 14) {
    return "kickout";
  }
  if (distanceM <= HANDPASS_MAX_DISTANCE_M) {
    return "handpass";
  }
  return "kickpass";
}

function computeFlightArcParams(kind: BallActionKind, distanceM: number) {
  switch (kind) {
    case "kickout":
      return {
        peakHeightM: Math.min(18, Math.max(7.5, distanceM * 0.28)),
        releaseHeightM: 0.28,
        landHeightM: 1.9,
      };
    case "shot":
      return {
        peakHeightM: Math.min(14, Math.max(5.2, distanceM * 0.24)),
        releaseHeightM: 0.4,
        landHeightM: 3.4,
      };
    case "kickpass":
      return {
        peakHeightM: Math.min(12.5, Math.max(3.8, distanceM * 0.21)),
        releaseHeightM: 0.35,
        landHeightM: 1.65,
      };
    case "handpass":
    default:
      return {
        peakHeightM: Math.min(3.2, Math.max(1.7, 1.35 + distanceM * 0.09)),
        releaseHeightM: 1.15,
        landHeightM: 1.35,
      };
  }
}

function actionLabelForKind(kind: BallActionKind): string {
  switch (kind) {
    case "kickout":
      return "Kickout";
    case "handpass":
      return "Handpass";
    case "kickpass":
      return "Kickpass";
    case "shot":
      return "Shot";
  }
}

function extractTokensFromBoardState(boardState: TacticalBoardState): MovementBoardToken[] {
  const rawPlayers = Array.isArray(boardState.players)
    ? (boardState.players as RawSlatePlayer[])
    : [];

  return rawPlayers
    .filter((p) => p && typeof p.id === "string")
    .map((p, idx) => {
      const isAway = p.team === "RED";
      const fallbackColor: PremiumPlayerTokenColor = isAway ? "red" : "blue";
      const color = normalizeColor(p.kitBaseColor ?? p.teamColor, fallbackColor);
      const patternColor = normalizeColor(p.kitPatternColor, "white");
      return {
        id: p.id,
        number: Number.isFinite(p.number) ? Math.max(1, Math.floor(p.number!)) : idx + 1,
        color,
        kitPattern: normalizeKitPattern(p.kitPattern),
        kitPatternColor: patternColor,
        position: {
          x: typeof p.x === "number" && Number.isFinite(p.x) ? p.x : 50,
          y: typeof p.y === "number" && Number.isFinite(p.y) ? p.y : 50,
        },
        team: isAway ? "away" : "home",
        playerRole: isAway ? "bib" : "normal",
      };
    });
}

function extractTrainingItemsFromBoardState(
  boardState: TacticalBoardState,
): TacticalTrainingItem[] {
  const rawItems = Array.isArray(boardState.items) ? (boardState.items as RawSlateItem[]) : [];
  const out: TacticalTrainingItem[] = [];
  for (const item of rawItems) {
    if (!item || typeof item.id !== "string") continue;
    const t = item.type;
    if (t === "cone" || t === "pole" || t === "mannequin") {
      out.push({
        id: item.id,
        type: t,
        position: {
          x: typeof item.x === "number" ? item.x : 50,
          y: typeof item.y === "number" ? item.y : 50,
        },
      });
    }
  }
  return out;
}

function buildCurrentSnapshotFallback(
  boardState: TacticalBoardState,
  startSnapshot: TimelineSnapshot | null,
): TimelineSnapshot {
  const rawPlayers = Array.isArray(boardState.players)
    ? (boardState.players as RawSlatePlayer[])
    : [];
  const rawItems = Array.isArray(boardState.items) ? (boardState.items as RawSlateItem[]) : [];

  const players = rawPlayers
    .filter((p) => p && typeof p.id === "string")
    .map((p) => ({
      id: p.id,
      x: typeof p.x === "number" && Number.isFinite(p.x) ? p.x : 50,
      y: typeof p.y === "number" && Number.isFinite(p.y) ? p.y : 50,
    }));

  // Preserve ball attachments from startSnapshot if available, otherwise read ball items
  const football =
    startSnapshot && startSnapshot.football.length > 0
      ? startSnapshot.football.map((b) => {
          const item = rawItems.find((it) => it.id === b.id);
          return {
            ...b,
            x: typeof item?.x === "number" ? item.x : b.x,
            y: typeof item?.y === "number" ? item.y : b.y,
          };
        })
      : rawItems
          .filter((it) => it.type === "football" || it.type === "sliotar" || it.type === "ball")
          .map((it) => ({
            id: it.id,
            x: typeof it.x === "number" ? it.x : 50,
            y: typeof it.y === "number" ? it.y : 50,
            attachedPlayerId: null,
            isFree: true,
          }));

  return { players, football };
}

/**
 * Compiles an actual multi-phase Tactical Slate `TacticalBoardState` directly
 * using PáircVision's canonical `compileSlatePlaybackTimeline`,
 * `sampleSlatePlaybackTimeline`, and `passFlights` engine.
 */
export function compileTacticalSlateBoardTo3D(params: {
  routineName: string;
  sport: PitchSport;
  boardState: TacticalBoardState;
}): CompiledReplayTimeline {
  const { routineName, sport, boardState } = params;
  const tokens = extractTokensFromBoardState(boardState);
  const tokenById = new Map(tokens.map((t) => [t.id, t] as const));
  const trainingItems = extractTrainingItemsFromBoardState(boardState);

  const startSnapshot = isTimelineSnapshot(boardState.startSnapshot)
    ? boardState.startSnapshot
    : null;
  const validPhases = Array.isArray(boardState.phases)
    ? boardState.phases.filter(isTimelineSnapshot)
    : [];

  let path: TimelineSnapshot[] = [];
  if (startSnapshot && validPhases.length > 0) {
    path = [startSnapshot, ...validPhases];
  } else if (validPhases.length >= 2) {
    path = validPhases;
  } else if (startSnapshot) {
    const current = buildCurrentSnapshotFallback(boardState, startSnapshot);
    const moved = current.players.some((cp) => {
      const sp = startSnapshot.players.find((p) => p.id === cp.id);
      return sp ? Math.hypot(cp.x - sp.x, cp.y - sp.y) > 0.2 : false;
    });
    path = moved ? [startSnapshot, current] : [startSnapshot];
  } else {
    const current = buildCurrentSnapshotFallback(boardState, null);
    path = [current];
  }

  // Static formation fallback (fewer than 2 phase snapshots)
  if (path.length < 2) {
    const snap = path[0]!;
    const players: Record<string, PlayerFramePose> = {};
    for (const tok of tokens) {
      const pSnap = snap.players.find((p) => p.id === tok.id);
      const pos = normalizedToPitch3D(pSnap ? { x: pSnap.x, y: pSnap.y } : tok.position);
      players[tok.id] = {
        x: pos.x,
        z: pos.z,
        vx: 0,
        vz: 0,
        speedMps: 0,
        yaw: tok.team === "away" ? -Math.PI / 2 : Math.PI / 2,
        action: "idle",
        actionPhase: 0,
        hasBall: false,
      };
    }
    const primaryBall = snap.football[0];
    const ballPos = primaryBall ? normalizedToPitch3D({ x: primaryBall.x, y: primaryBall.y }) : { x: 0, z: 0 };
    if (primaryBall?.attachedPlayerId && players[primaryBall.attachedPlayerId]) {
      players[primaryBall.attachedPlayerId]!.hasBall = true;
    }

    return {
      routineName,
      sport,
      durationSec: 0,
      sampleRateHz: SAMPLE_RATE_HZ,
      tokens,
      frames: [
        {
          timeSec: 0,
          players,
          ball: {
            visible: Boolean(primaryBall),
            x: ballPos.x,
            y: primaryBall?.attachedPlayerId ? 1.05 : 0.14,
            z: ballPos.z,
            carrierId: primaryBall?.attachedPlayerId ?? null,
            flightId: null,
            flightKind: null,
            flightProgress: 0,
            spinRate: 0,
          },
          activeCallout: null,
        },
      ],
      flights: [],
      routes3D: [],
      zones: [],
      trainingItems,
    };
  }

  // Compile using Tactical Slate's EXACT canonical playback timeline engine
  const slateTimeline = compileSlatePlaybackTimeline(path, "default", SLATE_WORLD_SCALE, {
    world: SLATE_CARRY_WORLD,
  });

  const totalMs = Math.max(STEP_MS, slateTimeline.totalDurationMs);
  const durationSec = totalMs / 1000;

  // Convert canonical slateTimeline.passFlights into 3D aerial flight events
  const flights: ReplayFlightEvent[] = [];
  let flightIdx = 0;
  for (const [, pf] of slateTimeline.passFlights) {
    const fromPos = normalizedToPitch3D(pf.start);
    const toPos = normalizedToPitch3D(pf.end);
    const distanceM = Math.hypot(toPos.x - fromPos.x, toPos.z - fromPos.z);
    const passer = tokenById.get(pf.passerId);
    const receiver = tokenById.get(pf.receiverId);
    const kind = classifySlatePassKind(passer, fromPos, distanceM);
    const arc = computeFlightArcParams(kind, distanceM);
    const label = `#${passer?.number ?? "?"} ${actionLabelForKind(kind)} → #${receiver?.number ?? "?"}`;
    flights.push({
      id: `slate-flight-${flightIdx++}`,
      kind,
      startTimeSec: pf.launchMs / 1000,
      endTimeSec: pf.arrivalMs / 1000,
      fromPlayerId: pf.passerId,
      toPlayerId: pf.receiverId,
      fromPos,
      toPos,
      distanceM,
      peakHeightM: arc.peakHeightM,
      releaseHeightM: arc.releaseHeightM,
      landHeightM: arc.landHeightM,
      label,
    });
  }

  // Also detect free-ball shots / kicks across segments where a ball becomes free and moves significantly
  for (let segIdx = 0; segIdx < slateTimeline.segments.length; segIdx++) {
    const seg = slateTimeline.segments[segIdx]!;
    const fromSnap = path[segIdx]!;
    const toSnap = path[segIdx + 1]!;
    const bFrom = fromSnap.football[0];
    const bTo = toSnap.football[0];
    if (!bFrom || !bTo) continue;
    // Skip if already covered by passFlights
    const hasPassFlight = flights.some(
      (f) => f.startTimeSec >= seg.startMs / 1000 - 0.05 && f.startTimeSec <= (seg.startMs + seg.durationMs) / 1000 + 0.05,
    );
    if (hasPassFlight) continue;

    if (bTo.isFree && !bTo.attachedPlayerId) {
      const fromPos = normalizedToPitch3D({ x: bFrom.x, y: bFrom.y });
      const toPos = normalizedToPitch3D({ x: bTo.x, y: bTo.y });
      const dist = Math.hypot(toPos.x - fromPos.x, toPos.z - fromPos.z);
      if (dist >= 8) {
        const nearGoalMouth =
          (Math.abs(toPos.x - PITCH_HALF_LENGTH_M) <= 10 || Math.abs(toPos.x + PITCH_HALF_LENGTH_M) <= 10) &&
          Math.abs(toPos.z) <= 14;
        const kind: BallActionKind = nearGoalMouth ? "shot" : "kickpass";
        const arc = computeFlightArcParams(kind, dist);
        const passer = bFrom.attachedPlayerId ? tokenById.get(bFrom.attachedPlayerId) : undefined;
        flights.push({
          id: `slate-free-${flightIdx++}`,
          kind,
          startTimeSec: seg.startMs / 1000,
          endTimeSec: (seg.startMs + seg.durationMs) / 1000,
          fromPlayerId: bFrom.attachedPlayerId ?? "",
          toPlayerId: null,
          fromPos,
          toPos,
          distanceM: dist,
          peakHeightM: arc.peakHeightM,
          releaseHeightM: arc.releaseHeightM,
          landHeightM: arc.landHeightM,
          label: passer
            ? `#${passer.number} ${kind === "shot" ? "Shot for Score" : "Kick"}`
            : kind === "shot"
              ? "Shot for Score"
              : "Ball Flight",
        });
      }
    }
  }

  flights.sort((a, b) => a.startTimeSec - b.startTimeSec);

  // Sample canonical Slate timeline at 60Hz
  const rawSamples: Array<{
    timeSec: number;
    positions: Record<string, PitchPoint2D>;
    ball: BallFramePose;
    activeCallout: string | null;
  }> = [];

  const stepCount = Math.ceil(totalMs / STEP_MS);
  for (let i = 0; i <= stepCount; i++) {
    const timeMs = Math.min(totalMs, i * STEP_MS);
    const timeSec = timeMs / 1000;
    const sample = sampleSlatePlaybackTimeline(slateTimeline, timeMs);

    const positions: Record<string, PitchPoint2D> = {};
    for (const tok of tokens) {
      const pSample = sample.players.find((p) => p.id === tok.id);
      if (pSample) {
        positions[tok.id] = normalizedToPitch3D({ x: pSample.x, y: pSample.y });
      } else {
        positions[tok.id] = normalizedToPitch3D(tok.position);
      }
    }

    // Active aerial flight overlay (exact parabolic height over Tactical Slate's 2D x/z)
    const activeFlight = flights.find(
      (f) => timeSec >= f.startTimeSec && timeSec <= f.endTimeSec && f.endTimeSec > f.startTimeSec,
    );

    const primaryBall = sample.balls[0];
    let ball: BallFramePose;
    let activeCallout: string | null = null;

    if (activeFlight) {
      const u = Math.max(
        0,
        Math.min(
          1,
          (timeSec - activeFlight.startTimeSec) /
            Math.max(0.001, activeFlight.endTimeSec - activeFlight.startTimeSec),
        ),
      );
      const b2d = primaryBall
        ? normalizedToPitch3D({ x: primaryBall.x, y: primaryBall.y })
        : {
            x: activeFlight.fromPos.x + (activeFlight.toPos.x - activeFlight.fromPos.x) * u,
            z: activeFlight.fromPos.z + (activeFlight.toPos.z - activeFlight.fromPos.z) * u,
          };
      const baseLineY =
        activeFlight.releaseHeightM +
        (activeFlight.landHeightM - activeFlight.releaseHeightM) * u;
      const arcBoost =
        4 * u * (1 - u) * Math.max(0.4, activeFlight.peakHeightM - baseLineY);
      ball = {
        visible: true,
        x: b2d.x,
        y: Math.max(0.14, baseLineY + arcBoost),
        z: b2d.z,
        carrierId: null,
        flightId: activeFlight.id,
        flightKind: activeFlight.kind,
        flightProgress: u,
        spinRate: activeFlight.kind === "handpass" ? 9 : 16,
      };
      activeCallout = activeFlight.label;
    } else if (primaryBall) {
      const b2d = normalizedToPitch3D({ x: primaryBall.x, y: primaryBall.y });
      const carrierId =
        primaryBall.kind === "attached" || primaryBall.kind === "pickup"
          ? primaryBall.attachedPlayerId
          : null;
      const carrierPos = carrierId ? positions[carrierId] : null;
      ball = {
        visible: true,
        x: carrierPos ? carrierPos.x : b2d.x,
        y: carrierId ? 1.02 : 0.14,
        z: carrierPos ? carrierPos.z : b2d.z,
        carrierId,
        flightId: null,
        flightKind: null,
        flightProgress: 0,
        spinRate: 0,
      };
      if (carrierId) {
        const cTok = tokenById.get(carrierId);
        activeCallout = `Phase ${sample.segmentIndex + 1} · #${cTok?.number ?? "?"} in possession`;
      } else {
        activeCallout = `Phase ${sample.segmentIndex + 1} of ${slateTimeline.segments.length}`;
      }
    } else {
      ball = {
        visible: false,
        x: 0,
        y: 0.14,
        z: 0,
        carrierId: null,
        flightId: null,
        flightKind: null,
        flightProgress: 0,
        spinRate: 0,
      };
      activeCallout = `Phase ${sample.segmentIndex + 1} of ${slateTimeline.segments.length}`;
    }

    rawSamples.push({ timeSec, positions, ball, activeCallout });
  }

  // Derive smooth velocities, orientations, and Gaelic football skill actions
  const prevYawById = new Map<string, number>();
  for (const tok of tokens) {
    prevYawById.set(tok.id, tok.team === "away" ? -Math.PI / 2 : Math.PI / 2);
  }

  const frames: ReplayFrame[] = rawSamples.map((sample, idx) => {
    const prev = rawSamples[Math.max(0, idx - 2)]!;
    const next = rawSamples[Math.min(rawSamples.length - 1, idx + 2)]!;
    const dt = Math.max(0.016, next.timeSec - prev.timeSec);
    const players: Record<string, PlayerFramePose> = {};

    for (const tok of tokens) {
      const pCurr = sample.positions[tok.id]!;
      const pPrev = prev.positions[tok.id] ?? pCurr;
      const pNext = next.positions[tok.id] ?? pCurr;
      const vx = (pNext.x - pPrev.x) / dt;
      const vz = (pNext.z - pPrev.z) / dt;
      const speedMps = Math.hypot(vx, vz);
      const hasBall = sample.ball.carrierId === tok.id;

      let targetYaw = prevYawById.get(tok.id) ?? Math.PI / 2;
      if (speedMps > 0.35) {
        targetYaw = Math.atan2(vx, vz);
      } else if (sample.ball.visible) {
        const bx = sample.ball.x - pCurr.x;
        const bz = sample.ball.z - pCurr.z;
        if (Math.hypot(bx, bz) > 0.6) {
          targetYaw = Math.atan2(bx, bz);
        }
      }

      let action: PlayerActionKind = "idle";
      let actionPhase = 0;

      // Check discrete skill windows synchronized with canonical passFlights
      for (const fl of flights) {
        if (fl.fromPlayerId === tok.id) {
          const dtLaunch = sample.timeSec - fl.startTimeSec;
          if (dtLaunch >= -0.22 && dtLaunch <= 0.34) {
            action = fl.kind;
            actionPhase = Math.max(0, Math.min(1, (dtLaunch + 0.22) / 0.56));
            const dx = fl.toPos.x - pCurr.x;
            const dz = fl.toPos.z - pCurr.z;
            if (Math.hypot(dx, dz) > 0.3) targetYaw = Math.atan2(dx, dz);
            break;
          }
        }
        if (fl.toPlayerId === tok.id) {
          const dtCatch = sample.timeSec - fl.endTimeSec;
          if (dtCatch >= -0.2 && dtCatch <= 0.26) {
            action = "catch";
            actionPhase = Math.max(0, Math.min(1, (dtCatch + 0.2) / 0.46));
            const dx = fl.fromPos.x - pCurr.x;
            const dz = fl.fromPos.z - pCurr.z;
            if (Math.hypot(dx, dz) > 0.3) targetYaw = Math.atan2(dx, dz);
            break;
          }
        }
      }

      if (action === "idle") {
        if (hasBall && speedMps > 0.45) {
          action = "carry";
        } else if (speedMps >= 5.2) {
          action = "sprint";
        } else if (speedMps >= 0.45) {
          action = "jog";
        }
      }

      const smoothedYaw = lerpAngle(prevYawById.get(tok.id) ?? targetYaw, targetYaw, 0.24);
      prevYawById.set(tok.id, smoothedYaw);

      players[tok.id] = {
        x: pCurr.x,
        z: pCurr.z,
        vx,
        vz,
        speedMps,
        yaw: smoothedYaw,
        action,
        actionPhase,
        hasBall,
      };
    }

    // Offset carried ball naturally in front of carrier's hands
    const ball = { ...sample.ball };
    if (ball.carrierId && players[ball.carrierId]) {
      const carrier = players[ball.carrierId]!;
      ball.x = carrier.x + Math.sin(carrier.yaw) * 0.42;
      ball.z = carrier.z + Math.cos(carrier.yaw) * 0.42;
      ball.y = carrier.speedMps > 0.5 ? 1.0 + Math.abs(Math.sin(sample.timeSec * 9)) * 0.14 : 1.04;
    }

    return {
      timeSec: sample.timeSec,
      players,
      ball,
      activeCallout: sample.activeCallout,
    };
  });

  // Build 3D run-arrow polylines directly from each moving player's multi-phase trajectory
  const routes3D: CompiledRoute3D[] = [];
  const stride = Math.max(1, Math.floor(rawSamples.length / 40));
  for (const tok of tokens) {
    const pts: PitchPoint2D[] = [];
    let totalDist = 0;
    for (let i = 0; i < rawSamples.length; i += stride) {
      const pt = rawSamples[i]!.positions[tok.id]!;
      if (pts.length > 0) {
        const prevPt = pts[pts.length - 1]!;
        totalDist += Math.hypot(pt.x - prevPt.x, pt.z - prevPt.z);
      }
      pts.push(pt);
    }
    const lastPt = rawSamples[rawSamples.length - 1]!.positions[tok.id]!;
    if (pts.length > 0) {
      const prevPt = pts[pts.length - 1]!;
      totalDist += Math.hypot(lastPt.x - prevPt.x, lastPt.z - prevPt.z);
      pts.push(lastPt);
    }
    if (totalDist >= 2.2) {
      routes3D.push({
        playerId: tok.id,
        color: tok.color,
        isOpposition: tok.team === "away",
        points: pts,
      });
    }
  }

  return {
    routineName,
    sport,
    durationSec,
    sampleRateHz: SAMPLE_RATE_HZ,
    tokens,
    frames,
    flights,
    routes3D,
    zones: [],
    trainingItems,
  };
}

/**
 * Generates a realistic multi-phase 30-player (15v15) Tactical Slate board
 * in exact `TacticalBoardState` format for founder preview & 30-player mobile
 * performance benchmarking.
 */
export function build30PlayerSlateBenchmarkBoard(): TacticalBoardState {
  const blueStart = [
    { id: "b-1", number: 1, x: 9, y: 50 },
    { id: "b-2", number: 2, x: 20, y: 20 },
    { id: "b-3", number: 3, x: 18, y: 50 },
    { id: "b-4", number: 4, x: 20, y: 80 },
    { id: "b-5", number: 5, x: 34, y: 18 },
    { id: "b-6", number: 6, x: 33, y: 50 },
    { id: "b-7", number: 7, x: 34, y: 82 },
    { id: "b-8", number: 8, x: 48, y: 38 },
    { id: "b-9", number: 9, x: 48, y: 62 },
    { id: "b-10", number: 10, x: 64, y: 20 },
    { id: "b-11", number: 11, x: 63, y: 50 },
    { id: "b-12", number: 12, x: 64, y: 80 },
    { id: "b-13", number: 13, x: 80, y: 24 },
    { id: "b-14", number: 14, x: 82, y: 50 },
    { id: "b-15", number: 15, x: 80, y: 76 },
  ];
  const redStart = [
    { id: "r-1", number: 1, x: 92, y: 50 },
    { id: "r-2", number: 2, x: 81, y: 28 },
    { id: "r-3", number: 3, x: 84, y: 50 },
    { id: "r-4", number: 4, x: 81, y: 72 },
    { id: "r-5", number: 5, x: 67, y: 24 },
    { id: "r-6", number: 6, x: 68, y: 50 },
    { id: "r-7", number: 7, x: 67, y: 76 },
    { id: "r-8", number: 8, x: 52, y: 40 },
    { id: "r-9", number: 9, x: 52, y: 60 },
    { id: "r-10", number: 10, x: 38, y: 22 },
    { id: "r-11", number: 11, x: 39, y: 50 },
    { id: "r-12", number: 12, x: 38, y: 78 },
    { id: "r-13", number: 13, x: 24, y: 26 },
    { id: "r-14", number: 14, x: 23, y: 50 },
    { id: "r-15", number: 15, x: 24, y: 74 },
  ];

  const players = [
    ...blueStart.map((p) => ({
      ...p,
      team: "BLUE" as const,
      teamColor: "green",
      kitBaseColor: p.number === 1 ? "yellow" : "green",
      kitPattern: p.number === 1 ? "plain" : "hoops",
      kitPatternColor: p.number === 1 ? "black" : "yellow",
    })),
    ...redStart.map((p) => ({
      ...p,
      team: "RED" as const,
      teamColor: "blue",
      kitBaseColor: p.number === 1 ? "orange" : "blue",
      kitPattern: "plain",
      kitPatternColor: "white",
    })),
  ];

  const shift = (
    list: Array<{ id: string; x: number; y: number }>,
    overrides: Record<string, { x: number; y: number }>,
    dxAll: number,
  ) =>
    list.map((p) => {
      const ov = overrides[p.id];
      if (ov) return { id: p.id, x: ov.x, y: ov.y };
      const clampedX = Math.max(6, Math.min(94, p.x + dxAll));
      return { id: p.id, x: clampedX, y: p.y };
    });

  const allStart = [...blueStart, ...redStart].map(({ id, x, y }) => ({ id, x, y }));

  // Phase 1: GK #1 kickout to #5 breaking wide left
  const p1Players = shift(
    allStart,
    {
      "b-5": { x: 42, y: 15 },
      "b-8": { x: 54, y: 30 },
      "b-10": { x: 68, y: 18 },
      "r-10": { x: 44, y: 20 },
      "r-8": { x: 56, y: 36 },
    },
    3,
  );

  // Phase 2: #5 handpass inside to #8 sprinting through the middle
  const p2Players = shift(
    p1Players,
    {
      "b-5": { x: 48, y: 17 },
      "b-8": { x: 62, y: 34 },
      "b-11": { x: 72, y: 46 },
      "b-14": { x: 84, y: 48 },
      "r-6": { x: 73, y: 49 },
    },
    4,
  );

  // Phase 3: #8 kickpass across to #14 peeling off the full-back
  const p3Players = shift(
    p2Players,
    {
      "b-8": { x: 68, y: 36 },
      "b-14": { x: 84, y: 42 },
      "b-13": { x: 86, y: 26 },
      "r-3": { x: 86, y: 46 },
    },
    2,
  );

  // Phase 4: #14 strikes point over the bar
  const p4Players = shift(
    p3Players,
    {
      "b-14": { x: 86, y: 44 },
    },
    1,
  );

  const startSnapshot: TimelineSnapshot = {
    players: allStart,
    football: [{ id: "ball-1", x: 9, y: 50, attachedPlayerId: "b-1", isFree: false }],
  };

  const phases: TimelineSnapshot[] = [
    {
      players: p1Players,
      football: [{ id: "ball-1", x: 42, y: 15, attachedPlayerId: "b-5", isFree: false }],
    },
    {
      players: p2Players,
      football: [{ id: "ball-1", x: 62, y: 34, attachedPlayerId: "b-8", isFree: false }],
    },
    {
      players: p3Players,
      football: [{ id: "ball-1", x: 84, y: 42, attachedPlayerId: "b-14", isFree: false }],
    },
    {
      players: p4Players,
      football: [{ id: "ball-1", x: 98.5, y: 50, attachedPlayerId: null, isFree: true }],
    },
  ];

  return {
    version: 4,
    players,
    items: [{ id: "ball-1", type: "football", x: 9, y: 50 }],
    drawings: [],
    phases,
    movementPaths: phases,
    startSnapshot,
  };
}
