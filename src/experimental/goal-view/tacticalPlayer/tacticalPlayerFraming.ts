// Tactical Player — camera framing profile and camera-aware sprite scale.
// Presentation only: nothing here touches board data, positions, timing or the Classic Goal View.
import {
  DEFAULT_GOAL_VIEW_CAMERA,
  GOAL_VIEW_DISTANCES,
  type GoalViewCameraParams,
  type GoalViewDistance,
  type GoalViewFramingProfile,
} from "../goalViewCamera";
import type { TacticalPlayerSize } from "./tacticalPlayerPrefs";

/**
 * How much of the near pitch may run off-screen at each distance preset (see GoalViewCameraParams).
 * Near is the owner-approved framing. Wide and Balanced are tighter than Classic's (0 and 30) so less of the
 * screen is empty background; Fit Pitch still shows the whole pitch at every angle.
 * Mutable plain data so the browser experiments can compare candidates in DEV; production never writes it.
 */
export const TACTICAL_PLAYER_NEAR_CROP: Record<GoalViewDistance, number> = { wide: 15, balanced: 45, near: 65 };

/**
 * Camera-aware sprite scale per size and distance preset. Near is the owner-approved size (x2.0 / x2.6 / x3.0);
 * Balanced and Wide are bounded boosts (at most 1.23x Near) that bring figures back to roughly Near's on-screen
 * height as the pitch is framed further away, while Wide still reads a touch smaller than Near. It depends only
 * on the preset (never on camera rotation or tilt), so figures never change size while orbiting, and the natural
 * near/far perspective difference between players is untouched.
 */
export const TACTICAL_PLAYER_SCALE_MATRIX: Record<TacticalPlayerSize, Record<GoalViewDistance, number>> = {
  small: { near: 2.0, balanced: 2.3, wide: 2.6 },
  normal: { near: 2.6, balanced: 2.9, wide: 3.2 },
  large: { near: 3.0, balanced: 3.3, wide: 3.6 },
};

/**
 * Fraction of the screen height the scene is moved up at each preset, trimming the empty background above the far
 * end on tall (portrait) screens; landscape is height-limited, so it has no such slack and the shift just trims
 * a little margin. Near is the owner-approved framing and is left exactly as it was.
 */
export const TACTICAL_PLAYER_VERTICAL_SHIFT: Record<GoalViewDistance, number> = { wide: 0.1, balanced: 0.06, near: 0 };

export function tacticalPlayerCameraFor(distance: GoalViewDistance): GoalViewCameraParams {
  return { ...DEFAULT_GOAL_VIEW_CAMERA, nearCropUnits: TACTICAL_PLAYER_NEAR_CROP[distance], verticalShift: TACTICAL_PLAYER_VERTICAL_SHIFT[distance] };
}

/** Tactical Player starts on Near; Classic keeps Balanced. */
export const TACTICAL_PLAYER_FRAMING: GoalViewFramingProfile = {
  id: "tactical-player",
  defaultDistance: "near",
  cameraFor: tacticalPlayerCameraFor,
};

/** The distance preset a Tactical Player camera belongs to (nearest crop). */
export function distanceFromCamera(camera: GoalViewCameraParams): GoalViewDistance {
  let best: GoalViewDistance = "near";
  let bestD = Infinity;
  for (const { id } of GOAL_VIEW_DISTANCES) {
    const d = Math.abs(TACTICAL_PLAYER_NEAR_CROP[id] - camera.nearCropUnits);
    if (d < bestD) { bestD = d; best = id; }
  }
  return best;
}

export function tacticalPlayerScale(size: TacticalPlayerSize, camera: GoalViewCameraParams): number {
  return TACTICAL_PLAYER_SCALE_MATRIX[size][distanceFromCamera(camera)];
}
