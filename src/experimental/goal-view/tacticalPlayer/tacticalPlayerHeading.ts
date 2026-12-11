// Tactical Player — view-side heading (facing) derived from consecutive token
// positions. Nothing here is saved; headings live and die with the overlay.
// Coordinates are Slate WORLD units (160×100), which are independent of the
// Goal View end, so a heading survives a Left↔Right End switch.

/** Travel (world units) before a heading sample is taken (≈0.9 normalised). */
export const HEADING_GATE_WORLD = 1.44;
/** Smoothing time constant, ms. */
export const HEADING_TAU_MS = 140;
/** A single-frame jump larger than this is a teleport (phase jump/reset), never "running". */
export const HEADING_TELEPORT_WORLD = 12;

export type HeadingState = {
  init: boolean;
  anchorX: number;
  anchorY: number;
  lastX: number;
  lastY: number;
  tAnchor: number;
  has: boolean;
  hx: number;
  hy: number;
  /** Goalkeeper settling: where and since when the token has been standing still. */
  stillInit: boolean;
  stillX: number;
  stillY: number;
  tStill: number;
};

export const createHeadingState = (): HeadingState => ({
  init: false, anchorX: 0, anchorY: 0, lastX: 0, lastY: 0, tAnchor: 0, has: false, hx: 0, hy: 0,
  stillInit: false, stillX: 0, stillY: 0, tStill: 0,
});

export function resetHeading(h: HeadingState, x: number, y: number, now: number): void {
  h.init = true; h.anchorX = h.lastX = x; h.anchorY = h.lastY = y; h.tAnchor = now; h.has = false; h.hx = 0; h.hy = 0;
  h.stillInit = false;
}

/** Feed the latest position; updates the smoothed heading in place. */
export function trackHeading(h: HeadingState, x: number, y: number, now: number): void {
  if (!h.init) {
    resetHeading(h, x, y, now);
    return;
  }
  if (Math.hypot(x - h.lastX, y - h.lastY) > HEADING_TELEPORT_WORLD) {
    resetHeading(h, x, y, now);
    return;
  }
  h.lastX = x; h.lastY = y;
  const dx = x - h.anchorX, dy = y - h.anchorY, d = Math.hypot(dx, dy);
  if (d < HEADING_GATE_WORLD) return;
  const ux = dx / d, uy = dy / d;
  if (!h.has) {
    h.hx = ux; h.hy = uy; h.has = true;
  } else {
    const k = 1 - Math.exp(-(now - h.tAnchor) / HEADING_TAU_MS);
    h.hx += (ux - h.hx) * k; h.hy += (uy - h.hy) * k;
    const m = Math.hypot(h.hx, h.hy) || 1;
    h.hx /= m; h.hy /= m;
  }
  h.anchorX = x; h.anchorY = y; h.tAnchor = now;
}

/** Default facing with no movement: towards the team's attacking goal (BLUE → +x, RED → −x). */
export const defaultFacing = (team: "BLUE" | "RED"): { x: number; y: number } => ({ x: team === "BLUE" ? 1 : -1, y: 0 });

/** World x of the halfway line: a goalkeeper left of it defends the low-x end, right of it the high-x end. */
export const PITCH_MID_WORLD_X = 80;
/** A goalkeeper standing still this long (ms) with a heading that points back at their own goal turns to face outfield again. */
export const GOALKEEPER_SETTLE_MS = 1200;

/**
 * Stationary goalkeeper facing: out into play, away from the goal they defend. The defending end is the end the
 * keeper stands at (teams have no fixed direction on the Slate, and a preset may put either team on the left), so
 * it is resolved from position, never from team colour and never from the camera.
 */
export const goalkeeperFacing = (worldX: number): { x: number; y: number } => ({ x: worldX < PITCH_MID_WORLD_X ? 1 : -1, y: 0 });

/** The facing a token is drawn with: its movement heading when it has one, else its stationary default. */
export function resolveFacing(
  h: HeadingState,
  v: { team: "BLUE" | "RED"; isGoalkeeper: boolean; worldX: number },
): { x: number; y: number } {
  if (h.has) return { x: h.hx, y: h.hy };
  return v.isGoalkeeper ? goalkeeperFacing(v.worldX) : defaultFacing(v.team);
}

/**
 * Goalkeepers only: once a keeper has stopped moving, a movement heading that points back at their own goal (for
 * example after being dragged out and back) is dropped so the stationary default (facing outfield) returns. Headings
 * from movement are kept while the keeper moves and when they point sideways or into play.
 */
export function settleGoalkeeperHeading(h: HeadingState, x: number, y: number, now: number): void {
  if (!h.stillInit || Math.hypot(x - h.stillX, y - h.stillY) > 0.05) {
    h.stillInit = true; h.stillX = x; h.stillY = y; h.tStill = now;
    return;
  }
  if (!h.has || now - h.tStill < GOALKEEPER_SETTLE_MS) return;
  const d = goalkeeperFacing(x);
  if (h.hx * d.x + h.hy * d.y < 0) {
    h.has = false; h.hx = 0; h.hy = 0; h.anchorX = x; h.anchorY = y; h.tAnchor = now;
  }
}
