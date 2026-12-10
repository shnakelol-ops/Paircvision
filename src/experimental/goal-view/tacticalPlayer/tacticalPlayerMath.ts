// Tactical Player — pure sprite maths (frame choice, size law, kit colours).

export const SPRITE_ELEVATIONS = [10, 25, 40, 60] as const;
export const SPRITE_YAWS = 16;

/** Presentation height law: gentler than physical cos(E) foreshortening. */
export const heightLaw = (elevDeg: number): number => 0.5 + 0.5 * Math.cos((elevDeg * Math.PI) / 180);

/** Camera elevation (deg) implied by the screen-space along/across ground-scale ratio. */
export const elevationFromRatio = (ratio: number): number => (Math.asin(Math.min(1, Math.max(0, ratio))) * 180) / Math.PI;

/** Elevation-bin indices ordered nearest-first for a camera elevation. */
export const elevationOrder = (elevDeg: number): number[] =>
  SPRITE_ELEVATIONS.map((_, i) => i).sort((a, b) => Math.abs(SPRITE_ELEVATIONS[a] - elevDeg) - Math.abs(SPRITE_ELEVATIONS[b] - elevDeg));

/**
 * Yaw frame (0..15) for a facing vector in BOARD axes (a across, b along) seen by a
 * camera with the given yaw (radians). Frame 0 faces away from the camera.
 */
export function yawFrameIndex(fa: number, fb: number, camYawRad: number): number {
  const c = Math.cos(camYawRad), s = Math.sin(camYawRad);
  const right = fa * c + fb * s, forward = -fa * s + fb * c;
  const phi = (((Math.atan2(right, forward) * 180) / Math.PI) + 360) % 360;
  return Math.round(phi / 22.5) % SPRITE_YAWS;
}

const clamp01 = (x: number) => Math.max(0, Math.min(1, x));
export const hexToRgb = (n: number): [number, number, number] => [(n >> 16) & 255, (n >> 8) & 255, (n & 255)];
export const rgbToHex = (r: number, g: number, b: number): number => ((Math.round(r) & 255) << 16) | ((Math.round(g) & 255) << 8) | (Math.round(b) & 255);
export const luminance = (n: number): number => { const [r, g, b] = hexToRgb(n); return (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255; };
export const darken = (n: number, f: number): number => { const [r, g, b] = hexToRgb(n); const k = 1 - clamp01(f); return rgbToHex(r * k, g * k, b * k); };
export const lighten = (n: number, f: number): number => { const [r, g, b] = hexToRgb(n); const k = clamp01(f); return rgbToHex(r + (255 - r) * k, g + (255 - g) * k, b + (255 - b) * k); };

export type DerivedKit = { primary: number; secondary: number; shorts: number; socks: number; gloves: number; number: number };

/**
 * Slate stores a jersey base colour, a pattern and a pattern colour. Shorts, socks,
 * gloves and the shirt-number colour are not Slate fields, so they are derived
 * (documented approximation): shorts = darkened base, socks = pattern colour (or
 * darkened base when plain), gloves contrast with the jersey, number contrasts
 * with the jersey.
 */
export function deriveKit(base: number, pattern: string, patternColor: number): DerivedKit {
  const plain = pattern === "plain" || pattern === "solid";
  const lum = luminance(base);
  return {
    primary: base,
    secondary: plain ? base : patternColor,
    shorts: darken(base, 0.4),
    socks: plain ? darken(base, 0.25) : patternColor,
    gloves: lum > 0.5 ? 0xf97316 : 0xfde047,
    number: lum > 0.55 ? 0x14213d : 0xffffff,
  };
}

/** Slate patterns the baked atlas has a mask for (the atlas "band" mask is not a Slate pattern); everything else is drawn plain (owner-approved). */
export const MASKED_PATTERNS: readonly string[] = ["plain", "hoops"];
export const resolveMaskPattern = (pattern: string, isGoalkeeper: boolean): string =>
  isGoalkeeper ? "plain" : MASKED_PATTERNS.includes(pattern) ? pattern : "plain";

export const median = (xs: readonly number[]): number => {
  if (!xs.length) return 0;
  const s = [...xs].sort((a, b) => a - b);
  return s[s.length >> 1];
};
