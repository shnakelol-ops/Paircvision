import type { NormalizedPoint } from "../../movement-board/coordinates/normalization";
import type { PitchSport } from "../../movement-board/pitch/pitch-config";
import type {
  BallState,
  MovementBoardRoute,
  MovementBoardToken,
  TacticalDrawingSnapshot,
  TacticalPassEvent,
  TacticalShotEvent,
  TacticalTrainingItem,
  ZoneRecord,
} from "../../movement-board/shell/types";

export const PITCH_LENGTH_M = 145;
export const PITCH_WIDTH_M = 90;
export const PITCH_HALF_LENGTH_M = PITCH_LENGTH_M / 2;
export const PITCH_HALF_WIDTH_M = PITCH_WIDTH_M / 2;

export const BOARD_VIEWBOX_W = 160;
export const BOARD_VIEWBOX_H = 100;
export const BOARD_INNER_X = 2;
export const BOARD_INNER_Y = 2;
export const BOARD_INNER_W = 156;
export const BOARD_INNER_H = 96;

export type Point3D = {
  x: number;
  y: number;
  z: number;
};

export type PitchPoint2D = {
  x: number;
  z: number;
};

/**
 * Maps a PáircVision normalized coordinate (0..100 on each axis) to exact 3D
 * pitch coordinates in meters (X: -72.5..+72.5 defending→attacking, Z: -45..+45
 * far→near sideline), accounting for the 160×100 viewBox and 156×96 inner pitch.
 */
export function normalizedToPitch3D(point: NormalizedPoint): PitchPoint2D {
  const worldX = (point.x / 100) * BOARD_VIEWBOX_W;
  const worldY = (point.y / 100) * BOARD_VIEWBOX_H;
  const fracX = (worldX - BOARD_INNER_X) / BOARD_INNER_W;
  const fracZ = (worldY - BOARD_INNER_Y) / BOARD_INNER_H;
  return {
    x: (fracX - 0.5) * PITCH_LENGTH_M,
    z: (fracZ - 0.5) * PITCH_WIDTH_M,
  };
}

export function worldToPitch3D(world: { x: number; y: number }): PitchPoint2D {
  const fracX = (world.x - BOARD_INNER_X) / BOARD_INNER_W;
  const fracZ = (world.y - BOARD_INNER_Y) / BOARD_INNER_H;
  return {
    x: (fracX - 0.5) * PITCH_LENGTH_M,
    z: (fracZ - 0.5) * PITCH_WIDTH_M,
  };
}

export type Replay3DSnapshot = {
  routineName: string;
  sport: PitchSport;
  tokens: MovementBoardToken[];
  routes: MovementBoardRoute[];
  ballState: BallState;
  passEvents: TacticalPassEvent[];
  shotEvents: TacticalShotEvent[];
  zones: ZoneRecord[];
  trainingItems: TacticalTrainingItem[];
  drawings: TacticalDrawingSnapshot[];
};

export type BallActionKind = "kickout" | "kickpass" | "handpass" | "shot";

export type PlayerActionKind =
  | "idle"
  | "jog"
  | "sprint"
  | "carry"
  | "kickout"
  | "kickpass"
  | "handpass"
  | "shot"
  | "catch";

export type ReplayFlightEvent = {
  id: string;
  kind: BallActionKind;
  startTimeSec: number;
  endTimeSec: number;
  fromPlayerId: string;
  toPlayerId: string | null;
  fromPos: PitchPoint2D;
  toPos: PitchPoint2D;
  distanceM: number;
  peakHeightM: number;
  releaseHeightM: number;
  landHeightM: number;
  label: string;
};

export type PlayerFramePose = {
  x: number;
  z: number;
  vx: number;
  vz: number;
  speedMps: number;
  yaw: number;
  action: PlayerActionKind;
  /** 0..1 progress within a discrete skill animation (kick, handpass, catch, shot). */
  actionPhase: number;
  hasBall: boolean;
};

export type BallFramePose = {
  visible: boolean;
  x: number;
  y: number;
  z: number;
  carrierId: string | null;
  flightId: string | null;
  flightKind: BallActionKind | null;
  flightProgress: number;
  spinRate: number;
};

export type ReplayFrame = {
  timeSec: number;
  players: Record<string, PlayerFramePose>;
  ball: BallFramePose;
  activeCallout: string | null;
};

export type CompiledRoute3D = {
  playerId: string;
  color: MovementBoardToken["color"];
  isOpposition: boolean;
  points: PitchPoint2D[];
};

export type CompiledReplayTimeline = {
  routineName: string;
  sport: PitchSport;
  durationSec: number;
  sampleRateHz: number;
  tokens: MovementBoardToken[];
  frames: ReplayFrame[];
  flights: ReplayFlightEvent[];
  routes3D: CompiledRoute3D[];
  zones: ZoneRecord[];
  trainingItems: TacticalTrainingItem[];
};

export type CameraPreset =
  | "coach"
  | "sideline"
  | "high"
  | "goalkeeper"
  | "goalkeeperEyes"
  | "player"
  | "playerEyes"
  | "ball"
  | "freeOrbit";

export type PlayerScalePreset = "small" | "normal" | "large";

export const PLAYER_SCALE_MULTIPLIER: Record<PlayerScalePreset, number> = {
  small: 1.0,
  normal: 1.38,
  large: 1.75,
};

export type NumberLabelScalePreset = "small" | "normal" | "large";

export const NUMBER_LABEL_SCALE_MULTIPLIER: Record<NumberLabelScalePreset, number> = {
  small: 0.78,
  normal: 1.05,
  large: 1.38,
};

export type ViewModePreset = "coaching" | "clean";

export type SlateBoardReplaySource = {
  sourceKind: "tactical-slate";
  routineName: string;
  sport: PitchSport;
  boardState: import("../../engine/pixi/createTacticalPadLiteSurface").TacticalBoardState;
};

export type Replay3DSource =
  | SlateBoardReplaySource
  | ({ sourceKind?: "tactical-sequence" } & Replay3DSnapshot);

export type OverlayVisibility = {
  runArrows: boolean;
  passArcs: boolean;
  numberLabels: boolean;
  zones: boolean;
  calloutHud: boolean;
  perfHud: boolean;
};

export type PerfMetrics = {
  fps: number;
  frameTimeMs: number;
  drawCalls: number;
  triangles: number;
  pixelRatio: number;
};
