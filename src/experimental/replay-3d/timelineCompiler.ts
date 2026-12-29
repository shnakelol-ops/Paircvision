import { normalizedToWorld } from "../../movement-board/coordinates/coordinates";
import type { NormalizedPoint } from "../../movement-board/coordinates/normalization";
import { createPlaybackOrchestrator } from "../../movement-board/playback/playback-orchestrator";
import { computeBallFlightWorldPosition } from "../../movement-board/ball/pass-trajectory";
import { sampleRoutePoints } from "../../movement-board/routes/route-sampling";
import type { MovementBoardToken } from "../../movement-board/shell/types";
import { isGoalkeeperToken, isOppositionToken } from "../../features/vision-tactics/teamKit";
import {
  BOARD_VIEWBOX_H,
  BOARD_VIEWBOX_W,
  PITCH_HALF_LENGTH_M,
  normalizedToPitch3D,
  worldToPitch3D,
  type BallActionKind,
  type BallFramePose,
  type CompiledReplayTimeline,
  type CompiledRoute3D,
  type PitchPoint2D,
  type PlayerActionKind,
  type PlayerFramePose,
  type Replay3DSnapshot,
  type ReplayFlightEvent,
  type ReplayFrame,
} from "./types";

const SAMPLE_RATE_HZ = 60;
const STEP_MS = 1000 / SAMPLE_RATE_HZ;
const MAX_DURATION_SEC = 45;
const WORLD_SIZE = { width: BOARD_VIEWBOX_W, height: BOARD_VIEWBOX_H };

// Matches createMovementCanvasShell.ts constants exactly so 3D replay timing
// stays 1:1 with PáircVision's Tactical Slate playback.
const PASS_MIN_DURATION_MS = 850;
const PASS_MAX_DURATION_MS = 1800;
const PASS_SPEED_PX_PER_MS = 0.067;

// Distance threshold (meters) separating a Gaelic football handpass from a kickpass.
const HANDPASS_MAX_DISTANCE_M = 22.5;

type ActiveFlightSim = {
  id: string;
  kind: BallActionKind;
  fromPlayerId: string;
  toPlayerId: string | null;
  fromWorld: { x: number; y: number };
  toWorld: { x: number; y: number };
  fromPos: PitchPoint2D;
  toPos: PitchPoint2D;
  elapsedMs: number;
  durationMs: number;
  startTimeSec: number;
  peakHeightM: number;
  releaseHeightM: number;
  landHeightM: number;
  distanceM: number;
  label: string;
};

type RawSample = {
  timeSec: number;
  positions: Record<string, PitchPoint2D>;
  ball: BallFramePose;
  activeCallout: string | null;
};

function lerpAngle(a: number, b: number, t: number): number {
  let diff = ((b - a + Math.PI * 3) % (Math.PI * 2)) - Math.PI;
  if (diff < -Math.PI) diff += Math.PI * 2;
  return a + diff * t;
}

function classifyPassKind(
  fromToken: MovementBoardToken | undefined,
  fromPos: PitchPoint2D,
  distanceM: number,
): BallActionKind {
  const isGk = fromToken ? isGoalkeeperToken(fromToken) || fromToken.number === 1 : false;
  const nearOwnGoal = Math.abs(fromPos.x - -PITCH_HALF_LENGTH_M) <= 23 || Math.abs(fromPos.x - PITCH_HALF_LENGTH_M) <= 23;
  if (isGk && nearOwnGoal && distanceM >= 14) {
    return "kickout";
  }
  if (distanceM <= HANDPASS_MAX_DISTANCE_M) {
    return "handpass";
  }
  return "kickpass";
}

function computeFlightArcParams(kind: BallActionKind, distanceM: number): {
  peakHeightM: number;
  releaseHeightM: number;
  landHeightM: number;
} {
  switch (kind) {
    case "kickout":
      return {
        peakHeightM: Math.min(13.5, Math.max(4.8, distanceM * 0.21)),
        releaseHeightM: 0.28,
        landHeightM: 1.55,
      };
    case "kickpass":
      return {
        peakHeightM: Math.min(10.5, Math.max(3.2, distanceM * 0.17)),
        releaseHeightM: 0.55,
        landHeightM: 1.45,
      };
    case "handpass":
      return {
        peakHeightM: Math.min(2.6, Math.max(1.45, 1.2 + distanceM * 0.085)),
        releaseHeightM: 1.18,
        landHeightM: 1.32,
      };
    case "shot":
      return {
        peakHeightM: Math.min(12.0, Math.max(4.6, distanceM * 0.19)),
        releaseHeightM: 0.55,
        landHeightM: 3.45, // clears 2.5m crossbar cleanly for a GAA point
      };
  }
}

function formatActionLabel(
  kind: BallActionKind,
  fromNum: number | undefined,
  toNum: number | undefined,
): string {
  const fromStr = fromNum != null ? `#${fromNum}` : "Player";
  const toStr = toNum != null ? `#${toNum}` : "";
  switch (kind) {
    case "kickout":
      return `${fromStr} Kickout → ${toStr}`;
    case "handpass":
      return `${fromStr} Handpass → ${toStr}`;
    case "kickpass":
      return `${fromStr} Kickpass → ${toStr}`;
    case "shot":
      return `${fromStr} Shot for Score`;
  }
}

/**
 * Compiles a PáircVision Tactical Slate snapshot into a deterministic, seekable
 * 60Hz 3D Replay Timeline using PáircVision's exact `createPlaybackOrchestrator`
 * and `computeBallFlightWorldPosition` algorithms.
 */
export function compileTacticalSlateTimeline(snapshot: Replay3DSnapshot): CompiledReplayTimeline {
  const tokens = snapshot.tokens.map((t) => ({
    ...t,
    position: { x: t.position.x, y: t.position.y },
  }));
  const tokenById = new Map(tokens.map((t) => [t.id, t]));

  const currentPositions = new Map<string, NormalizedPoint>();
  const startPositions = new Map<string, NormalizedPoint>();
  for (const token of tokens) {
    currentPositions.set(token.id, { x: token.position.x, y: token.position.y });
    startPositions.set(token.id, { x: token.position.x, y: token.position.y });
  }

  const routeByTokenId = new Map<string, NormalizedPoint[]>();
  const routeMetaByTokenId = new Map<string, { delayMs?: number; triggeredBy?: string }>();
  for (const r of snapshot.routes) {
    routeByTokenId.set(
      r.playerId,
      r.points.map((p) => ({ x: p.x, y: p.y })),
    );
    routeMetaByTokenId.set(r.playerId, {
      delayMs: r.delayMs,
      triggeredBy: r.triggeredBy,
    });
  }

  const routes3D: CompiledRoute3D[] = snapshot.routes
    .filter((r) => r.points.length >= 2)
    .map((r) => {
      const tok = tokenById.get(r.playerId);
      const sampled = sampleRoutePoints(r.points);
      return {
        playerId: r.playerId,
        color: tok?.color ?? "yellow",
        isOpposition: tok ? isOppositionToken(tok) : false,
        points: sampled.map(normalizedToPitch3D),
      };
    });

  let carrierId: string | null = snapshot.ballState.carrierId ?? null;
  let freeBallPos: NormalizedPoint | null =
    !carrierId && snapshot.ballState.position
      ? { x: snapshot.ballState.position.x, y: snapshot.ballState.position.y }
      : null;

  let activeFlight: ActiveFlightSim | null = null;
  const deferredPasses: Array<{ fromPlayerId: string; toPlayerId: string }> = [];
  const deferredShots: string[] = [];
  const recordedFlights: ReplayFlightEvent[] = [];

  let simTimeMs = 0;
  let flightSeq = 0;

  const getTokenWorld = (id: string): { x: number; y: number } => {
    const pt = currentPositions.get(id) ?? { x: 50, y: 50 };
    return normalizedToWorld(pt, WORLD_SIZE);
  };

  let orchestrator: ReturnType<typeof createPlaybackOrchestrator>;

  const startPassFlight = (fromPlayerId: string, toPlayerId: string) => {
    const fromWorld = getTokenWorld(fromPlayerId);
    const toWorldNow = getTokenWorld(toPlayerId);
    const distWorld = Math.hypot(toWorldNow.x - fromWorld.x, toWorldNow.y - fromWorld.y);
    const durationMs = Math.max(
      PASS_MIN_DURATION_MS,
      Math.min(PASS_MAX_DURATION_MS, distWorld / PASS_SPEED_PX_PER_MS),
    );
    const predictedNorm = orchestrator.predictTokenPositionAfter(toPlayerId, durationMs);
    const toWorld = normalizedToWorld(predictedNorm, WORLD_SIZE);
    const fromPos = worldToPitch3D(fromWorld);
    const toPos = worldToPitch3D(toWorld);
    const distanceM = Math.hypot(toPos.x - fromPos.x, toPos.z - fromPos.z);
    const fromToken = tokenById.get(fromPlayerId);
    const toToken = tokenById.get(toPlayerId);
    const kind = classifyPassKind(fromToken, fromPos, distanceM);
    const arc = computeFlightArcParams(kind, distanceM);
    const id = `flight-${++flightSeq}`;
    const label = formatActionLabel(kind, fromToken?.number, toToken?.number);

    activeFlight = {
      id,
      kind,
      fromPlayerId,
      toPlayerId,
      fromWorld,
      toWorld,
      fromPos,
      toPos,
      elapsedMs: 0,
      durationMs,
      startTimeSec: simTimeMs / 1000,
      distanceM,
      label,
      ...arc,
    };
    carrierId = null;
    freeBallPos = null;
  };

  const startShotFlight = (shooterId: string) => {
    const fromWorld = getTokenWorld(shooterId);
    const goalWorld = { x: WORLD_SIZE.width - 2, y: WORLD_SIZE.height / 2 };
    const distWorld = Math.hypot(goalWorld.x - fromWorld.x, goalWorld.y - fromWorld.y);
    const durationMs = Math.max(
      PASS_MIN_DURATION_MS,
      Math.min(PASS_MAX_DURATION_MS, distWorld / PASS_SPEED_PX_PER_MS),
    );
    const fromPos = worldToPitch3D(fromWorld);
    const toPos = worldToPitch3D(goalWorld);
    const distanceM = Math.hypot(toPos.x - fromPos.x, toPos.z - fromPos.z);
    const arc = computeFlightArcParams("shot", distanceM);
    const shooter = tokenById.get(shooterId);
    const id = `flight-${++flightSeq}`;
    const label = formatActionLabel("shot", shooter?.number, undefined);

    activeFlight = {
      id,
      kind: "shot",
      fromPlayerId: shooterId,
      toPlayerId: null,
      fromWorld,
      toWorld: goalWorld,
      fromPos,
      toPos,
      elapsedMs: 0,
      durationMs,
      startTimeSec: simTimeMs / 1000,
      distanceM,
      label,
      ...arc,
    };
    carrierId = null;
    freeBallPos = null;
  };

  orchestrator = createPlaybackOrchestrator("normal", {
    getTokens: () =>
      tokens.map((t) => ({
        id: t.id,
        position: currentPositions.get(t.id) ?? t.position,
      })),
    getRoute: (tokenId) => routeByTokenId.get(tokenId) ?? null,
    getRouteMeta: (tokenId) => routeMetaByTokenId.get(tokenId) ?? null,
    getStartPosition: (tokenId) => startPositions.get(tokenId) ?? null,
    getPassEvents: () => snapshot.passEvents,
    getShotEvents: () => snapshot.shotEvents,
    onPlaybackReset: (tokenId, startPos) => {
      currentPositions.set(tokenId, { x: startPos.x, y: startPos.y });
    },
    onTokenStep: (tokenId, pos) => {
      currentPositions.set(tokenId, { x: pos.x, y: pos.y });
    },
    onStateChange: () => {},
    onPassStart: (fromPlayerId, toPlayerId) => {
      if (carrierId !== fromPlayerId) {
        deferredPasses.push({ fromPlayerId, toPlayerId });
        return;
      }
      startPassFlight(fromPlayerId, toPlayerId);
    },
    onShotStart: (shooterId) => {
      if (carrierId !== shooterId) {
        deferredShots.push(shooterId);
        return;
      }
      startShotFlight(shooterId);
    },
    hasActiveBallAnimation: () =>
      activeFlight !== null || deferredPasses.length > 0 || deferredShots.length > 0,
  });

  const sampleBallPose = (): { ball: BallFramePose; callout: string | null } => {
    if (activeFlight) {
      const f = activeFlight;
      const t = Math.min(1, f.elapsedMs / f.durationMs);
      const worldXY = computeBallFlightWorldPosition({
        fromWorld: f.fromWorld,
        toWorld: f.toWorld,
        t,
      });
      const pitchXZ = worldToPitch3D(worldXY);
      // Parabolic aerial arc: smooth blend between releaseHeightM and landHeightM + 4*t*(1-t)*peakDelta
      const baseH = f.releaseHeightM + (f.landHeightM - f.releaseHeightM) * t;
      const peakLift = Math.max(0.2, f.peakHeightM - Math.max(f.releaseHeightM, f.landHeightM));
      const y = baseH + 4 * t * (1 - t) * peakLift;
      return {
        ball: {
          visible: true,
          x: pitchXZ.x,
          y,
          z: pitchXZ.z,
          carrierId: null,
          flightId: f.id,
          flightKind: f.kind,
          flightProgress: t,
          spinRate: f.kind === "handpass" ? 6 : 14,
        },
        callout: f.label,
      };
    }

    if (carrierId) {
      const norm = currentPositions.get(carrierId);
      if (norm) {
        const p = normalizedToPitch3D(norm);
        const tok = tokenById.get(carrierId);
        return {
          ball: {
            visible: true,
            x: p.x,
            y: 1.05,
            z: p.z,
            carrierId,
            flightId: null,
            flightKind: null,
            flightProgress: 0,
            spinRate: 0,
          },
          callout: tok ? `#${tok.number} in possession` : null,
        };
      }
    }

    if (freeBallPos) {
      const p = normalizedToPitch3D(freeBallPos);
      return {
        ball: {
          visible: true,
          x: p.x,
          y: 0.14,
          z: p.z,
          carrierId: null,
          flightId: null,
          flightKind: null,
          flightProgress: 0,
          spinRate: 0,
        },
        callout: null,
      };
    }

    return {
      ball: {
        visible: false,
        x: 0,
        y: 0.14,
        z: 0,
        carrierId: null,
        flightId: null,
        flightKind: null,
        flightProgress: 0,
        spinRate: 0,
      },
      callout: null,
    };
  };

  const captureSample = (): RawSample => {
    const positions: Record<string, PitchPoint2D> = {};
    for (const token of tokens) {
      const norm = currentPositions.get(token.id) ?? token.position;
      positions[token.id] = normalizedToPitch3D(norm);
    }
    const { ball, callout } = sampleBallPose();
    return {
      timeSec: simTimeMs / 1000,
      positions,
      ball,
      activeCallout: callout,
    };
  };

  const rawSamples: RawSample[] = [];
  orchestrator.start();
  rawSamples.push(captureSample());

  const maxSteps = Math.ceil((MAX_DURATION_SEC * 1000) / STEP_MS);
  for (let i = 0; i < maxSteps && orchestrator.getState().isPlaying; i++) {
    simTimeMs += STEP_MS;

    // Advance active ball flight (mirrors createMovementCanvasShell.ts tick())
    if (activeFlight) {
      activeFlight.elapsedMs += STEP_MS;
      if (activeFlight.elapsedMs >= activeFlight.durationMs - 1e-6) {
        const landed = activeFlight;
        activeFlight = null;
        recordedFlights.push({
          id: landed.id,
          kind: landed.kind,
          startTimeSec: landed.startTimeSec,
          endTimeSec: simTimeMs / 1000,
          fromPlayerId: landed.fromPlayerId,
          toPlayerId: landed.toPlayerId,
          fromPos: landed.fromPos,
          toPos: landed.toPos,
          distanceM: landed.distanceM,
          peakHeightM: landed.peakHeightM,
          releaseHeightM: landed.releaseHeightM,
          landHeightM: landed.landHeightM,
          label: landed.label,
        });

        if (landed.toPlayerId) {
          carrierId = landed.toPlayerId;
          orchestrator.notifyPassLanded(landed.toPlayerId);

          // Flush deferred passes/shots matching the new carrier
          const nextPassIdx = deferredPasses.findIndex((p) => p.fromPlayerId === carrierId);
          if (nextPassIdx >= 0) {
            const [nextPass] = deferredPasses.splice(nextPassIdx, 1);
            if (nextPass) {
              startPassFlight(nextPass.fromPlayerId, nextPass.toPlayerId);
            }
          } else {
            const nextShotIdx = deferredShots.indexOf(carrierId);
            if (nextShotIdx >= 0) {
              deferredShots.splice(nextShotIdx, 1);
              startShotFlight(carrierId);
            }
          }
        } else {
          // Shot landed at goal
          freeBallPos = { x: 99, y: 50 };
        }
      }
    }

    orchestrator.step(STEP_MS);
    rawSamples.push(captureSample());
  }

  // Add a brief 0.75s hold tail at the end of a non-empty routine so the coach
  // can see the final catch/shot follow-through before playback completes.
  if (rawSamples.length > 1) {
    const last = rawSamples[rawSamples.length - 1]!;
    const tailSteps = Math.round(0.75 * SAMPLE_RATE_HZ);
    for (let k = 1; k <= tailSteps; k++) {
      rawSamples.push({
        timeSec: last.timeSec + k / SAMPLE_RATE_HZ,
        positions: last.positions,
        ball: last.ball,
        activeCallout: last.activeCallout,
      });
    }
  }

  // Second pass: derive smooth velocities, natural facing yaw, and Gaelic football
  // action states (kickout, kickpass, handpass, shot, catch, carry, sprint, jog, idle).
  const dt = 1 / SAMPLE_RATE_HZ;
  const smoothYawByToken = new Map<string, number>();

  // Initialize default facing: home team faces attacking goal (+X = yaw Math.PI/2),
  // opposition/bib faces defending goal (-X = yaw -Math.PI/2).
  // Note: in Three.js with +Z forward on the local player mesh, yaw = atan2(dx, dz).
  for (const token of tokens) {
    const initialYaw = isOppositionToken(token) ? -Math.PI / 2 : Math.PI / 2;
    smoothYawByToken.set(token.id, initialYaw);
  }

  const frames: ReplayFrame[] = rawSamples.map((sample, idx) => {
    const prev = rawSamples[Math.max(0, idx - 1)]!;
    const next = rawSamples[Math.min(rawSamples.length - 1, idx + 1)]!;
    const spanSec = Math.max(dt, next.timeSec - prev.timeSec);
    const tSec = sample.timeSec;

    const players: Record<string, PlayerFramePose> = {};

    for (const token of tokens) {
      const pos = sample.positions[token.id] ?? normalizedToPitch3D(token.position);
      const pPrev = prev.positions[token.id] ?? pos;
      const pNext = next.positions[token.id] ?? pos;

      const vx = (pNext.x - pPrev.x) / spanSec;
      const vz = (pNext.z - pPrev.z) / spanSec;
      const speedMps = Math.hypot(vx, vz);
      const hasBall = sample.ball.carrierId === token.id;

      // Determine discrete Gaelic football skill animation window
      let action: PlayerActionKind = "idle";
      let actionPhase = 0;
      let forcedYaw: number | null = null;

      for (const fl of recordedFlights) {
        // Release animation (wind-up 0.28s before release → follow-through 0.34s after release)
        if (fl.fromPlayerId === token.id) {
          const pre = fl.kind === "handpass" ? 0.18 : 0.28;
          const post = fl.kind === "handpass" ? 0.24 : 0.36;
          if (tSec >= fl.startTimeSec - pre && tSec <= fl.startTimeSec + post) {
            action = fl.kind;
            actionPhase = Math.max(0, Math.min(1, (tSec - (fl.startTimeSec - pre)) / (pre + post)));
            forcedYaw = Math.atan2(fl.toPos.x - pos.x, fl.toPos.z - pos.z);
            break;
          }
        }
        // Catch animation (hands reach up 0.30s before arrival → absorb 0.22s after)
        if (fl.toPlayerId === token.id) {
          const pre = 0.3;
          const post = 0.22;
          if (tSec >= fl.endTimeSec - pre && tSec <= fl.endTimeSec + post) {
            action = "catch";
            actionPhase = Math.max(0, Math.min(1, (tSec - (fl.endTimeSec - pre)) / (pre + post)));
            forcedYaw = Math.atan2(fl.fromPos.x - pos.x, fl.fromPos.z - pos.z);
            break;
          }
        }
      }

      if (action === "idle") {
        if (hasBall) {
          action = speedMps > 0.6 ? "carry" : "idle";
        } else if (speedMps > 4.2) {
          action = "sprint";
        } else if (speedMps > 0.45) {
          action = "jog";
        } else {
          action = "idle";
        }
      }

      // Compute natural target yaw
      let targetYaw = smoothYawByToken.get(token.id) ?? Math.PI / 2;
      if (forcedYaw !== null) {
        targetYaw = forcedYaw;
      } else if (speedMps > 0.45) {
        targetYaw = Math.atan2(vx, vz);
      } else if (sample.ball.visible && !hasBall) {
        // Stationary players naturally track the ball with their body orientation
        const dxBall = sample.ball.x - pos.x;
        const dzBall = sample.ball.z - pos.z;
        if (dxBall * dxBall + dzBall * dzBall > 0.25) {
          targetYaw = Math.atan2(dxBall, dzBall);
        }
      }

      const prevYaw = smoothYawByToken.get(token.id) ?? targetYaw;
      const yaw = idx === 0 ? targetYaw : lerpAngle(prevYaw, targetYaw, 0.22);
      smoothYawByToken.set(token.id, yaw);

      players[token.id] = {
        x: pos.x,
        z: pos.z,
        vx,
        vz,
        speedMps,
        yaw,
        action,
        actionPhase,
        hasBall,
      };
    }

    return {
      timeSec: tSec,
      players,
      ball: sample.ball,
      activeCallout: sample.activeCallout,
    };
  });

  const durationSec = frames.length > 0 ? frames[frames.length - 1]!.timeSec : 0;

  return {
    routineName: snapshot.routineName,
    sport: snapshot.sport,
    durationSec,
    sampleRateHz: SAMPLE_RATE_HZ,
    tokens,
    frames,
    flights: recordedFlights,
    routes3D,
    zones: snapshot.zones,
    trainingItems: snapshot.trainingItems,
  };
}

/**
 * Samples a compiled timeline at any arbitrary time `timeSec` with smooth linear
 * interpolation between adjacent 60Hz frames.
 */
export function sampleCompiledTimeline(
  timeline: CompiledReplayTimeline,
  timeSec: number,
): ReplayFrame {
  const { frames } = timeline;
  if (frames.length === 0) {
    return {
      timeSec: 0,
      players: {},
      ball: {
        visible: false,
        x: 0,
        y: 0.14,
        z: 0,
        carrierId: null,
        flightId: null,
        flightKind: null,
        flightProgress: 0,
        spinRate: 0,
      },
      activeCallout: null,
    };
  }
  if (frames.length === 1 || timeSec <= 0) return frames[0]!;
  if (timeSec >= timeline.durationSec) return frames[frames.length - 1]!;

  const floatIdx = timeSec * timeline.sampleRateHz;
  const i0 = Math.max(0, Math.min(frames.length - 1, Math.floor(floatIdx)));
  const i1 = Math.min(frames.length - 1, i0 + 1);
  const frac = Math.max(0, Math.min(1, floatIdx - i0));
  if (i0 === i1 || frac < 1e-4) return frames[i0]!;

  const f0 = frames[i0]!;
  const f1 = frames[i1]!;
  const players: Record<string, PlayerFramePose> = {};

  for (const id of Object.keys(f0.players)) {
    const p0 = f0.players[id]!;
    const p1 = f1.players[id] ?? p0;
    players[id] = {
      x: p0.x + (p1.x - p0.x) * frac,
      z: p0.z + (p1.z - p0.z) * frac,
      vx: p0.vx + (p1.vx - p0.vx) * frac,
      vz: p0.vz + (p1.vz - p0.vz) * frac,
      speedMps: p0.speedMps + (p1.speedMps - p0.speedMps) * frac,
      yaw: lerpAngle(p0.yaw, p1.yaw, frac),
      action: frac < 0.5 ? p0.action : p1.action,
      actionPhase: p0.actionPhase + (p1.actionPhase - p0.actionPhase) * frac,
      hasBall: frac < 0.5 ? p0.hasBall : p1.hasBall,
    };
  }

  return {
    timeSec,
    players,
    ball: {
      visible: f0.ball.visible || f1.ball.visible,
      x: f0.ball.x + (f1.ball.x - f0.ball.x) * frac,
      y: f0.ball.y + (f1.ball.y - f0.ball.y) * frac,
      z: f0.ball.z + (f1.ball.z - f0.ball.z) * frac,
      carrierId: frac < 0.5 ? f0.ball.carrierId : f1.ball.carrierId,
      flightId: frac < 0.5 ? f0.ball.flightId : f1.ball.flightId,
      flightKind: frac < 0.5 ? f0.ball.flightKind : f1.ball.flightKind,
      flightProgress: f0.ball.flightProgress + (f1.ball.flightProgress - f0.ball.flightProgress) * frac,
      spinRate: f0.ball.spinRate,
    },
    activeCallout: frac < 0.5 ? f0.activeCallout : f1.activeCallout,
  };
}
