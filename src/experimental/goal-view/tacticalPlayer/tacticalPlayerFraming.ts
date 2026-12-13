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
 * Camera-aware sprite scale per size and distance preset (Stage 6 legibility pass; Stage 8 final calibration: Small is the
 * accepted Small, Large is the previously accepted Normal, and the new Normal is exactly halfway between them). Coaching clarity comes before
 * physical proportions, so the full-body players are the dominant element: about 1.35-1.6x the Stage 5 on-screen
 * body height (Normal at Near is x3.7, up from x2.6). Wide and Balanced are a little larger than Near because the
 * pitch is framed further away. The scale depends only on the camera's distance framing (never on rotation or
 * tilt), so figures never change size while orbiting, and the natural near/far perspective is untouched.
 */
export const TACTICAL_PLAYER_SCALE_MATRIX: Record<TacticalPlayerSize, Record<GoalViewDistance, number>> = {
  small: { near: 2.7, balanced: 3.1, wide: 3.6 },
  normal: { near: 3.2, balanced: 3.65, wide: 4.15 },
  large: { near: 3.7, balanced: 4.2, wide: 4.7 },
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

/**
 * Scale for a camera: the preset values, linearly interpolated by how far the camera's crop sits between presets,
 * so a distance change (or any in-between crop) never makes figures jump in size.
 */
export function tacticalPlayerScale(size: TacticalPlayerSize, camera: GoalViewCameraParams): number {
  const row = TACTICAL_PLAYER_SCALE_MATRIX[size];
  const pts = GOAL_VIEW_DISTANCES.map(({ id }) => [TACTICAL_PLAYER_NEAR_CROP[id], row[id]] as const).sort((p, q) => p[0] - q[0]);
  const c = camera.nearCropUnits;
  if (c <= pts[0][0]) return pts[0][1];
  for (let i = 1; i < pts.length; i++) {
    if (c <= pts[i][0]) { const [c0, s0] = pts[i - 1], [c1, s1] = pts[i]; return s0 + ((c - c0) / (c1 - c0)) * (s1 - s0); }
  }
  return pts[pts.length - 1][1];
}
