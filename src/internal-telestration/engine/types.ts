/** Public data model of the telestration engine. Documents are plain JSON and are the only thing that is ever stored. */
export type Pt = [number, number];
/** "plane" items are anchored to the 4-point pitch grid; "screen" items are anchored to the footage. */
export type Space = "plane" | "screen";
export type ItemType = "arrow" | "zone" | "ring" | "spot" | "link";
export type Family = "broadcast" | "flat";

export interface Item {
  id: string;
  type: ItemType;
  space: Space;
  color: string;
  width?: number;
  opacity?: number | null;
  /** Ring / spot: footage-or-plane centre; zone / arrow: control points are in `pts`. */
  p?: Pt;
  pts?: Pt[];
  /** Ring/spot size (ring radii, resolved against the view), depth factor, style. */
  r?: number;
  dk?: number;
  style?: string;
  shape?: string;
  snapped?: boolean;
  /** Spotlight: preset, mode, intensity, beam height (ring radii) and width, protect-box for the mask hook. */
  preset?: string;
  mode?: string;
  intensity?: number;
  beamR?: number;
  beamW?: number;
  pb?: number[];
  label?: string;
  [extra: string]: unknown;
}

export interface Doc {
  /** Four corners (far-left, far-right, near-right, near-left) of the pitch grid, in footage-normalised coordinates. */
  plane: Pt[];
  items: Item[];
  nextId: number;
}

/** Mask hook (Phase 3). Phase 1 never supplies one; the compositor then treats every pixel as background. */
export interface MaskResult {
  /** 0/255 per work pixel, row-major, work.width * work.height. */
  mask: Uint8Array;
  /** Optional per-player QA boxes in work pixels (used for snapping and spotlight protect boxes). */
  items?: { box: { x: number; y: number; w: number; h: number; s?: number }; verdict?: string; fill?: number; core?: number }[];
  /** Estimated horizon row in work pixels. */
  y0?: number;
}
export interface MaskProvider {
  /** Called once per captured frame; resolve null to continue without a mask. Never blocks the editor. */
  compute(frame: HTMLCanvasElement, signal: AbortSignal): Promise<MaskResult | null>;
}
