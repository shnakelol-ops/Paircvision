/* Types for the ported (untyped) renderer. */
import type { ReplayPlayer, ReplayTake } from "./replayTake";

export type ReplayOverlayShapes = { polys: never[]; lines: never[]; flights: never[] };

export type ReplayRenderer = {
  draw: (state: {
    take: ReplayTake;
    t: number;
    f: { p: number[][]; b: number[]; o: string | null };
    layers: { tags: boolean; highlight: boolean };
    ov: ReplayOverlayShapes;
    dt: number;
    snap: boolean;
    jump?: boolean;
  }) => boolean;
  size: (width: number, height: number, pixelRatio: number) => void;
  set: (camera: string, selectedId?: string) => void;
  cam: { name: string; sel: string; watch: boolean };
  orbit: (dx: number, dy: number) => void;
  zoom: (factor: number) => void;
  reset: () => void;
  pick: (x: number, y: number) => string | null;
  destroy: () => void;
};

export function createReplayRenderer(
  canvas: HTMLCanvasElement,
  scene: { pitch: { width: number; length: number; goalX: number }; players: ReplayPlayer[] },
  engine: { DT: number },
): ReplayRenderer | null;
