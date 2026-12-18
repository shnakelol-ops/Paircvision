// Club flag: the rectangular two-colour fallback shown when a team has no uploaded crest
// (primary | secondary, 50/50 vertical split, no letters). Shared by Score Keeper and every
// Event Stats graphic and report so one team looks the same everywhere. Reuses the crest
// drawing's sizing (fitCrest), so a flag takes exactly the footprint a crest of 3:2 would.
import type { CrestArtwork } from "./crest-artwork";
import { drawCrest, fitCrest, type CrestBox } from "../dashboard/crestDraw";

/** Club flag artwork size (3:2). */
export const FLAG_WIDTH = 300;
export const FLAG_HEIGHT = 200;

/** Paints the flag into the rectangle (x, y, w, h): primary left half, secondary right half, light edge. */
export function paintClubFlag(g: CanvasRenderingContext2D, primary: string, secondary: string, x: number, y: number, w: number, h: number): void {
  g.fillStyle = primary;
  g.fillRect(x, y, w / 2, h);
  g.fillStyle = secondary;
  g.fillRect(x + w / 2, y, w / 2, h);
  // Light edge so a dark flag still stands out on a dark background.
  const lw = (6 * w) / FLAG_WIDTH;
  g.strokeStyle = "rgba(255,255,255,0.55)";
  g.lineWidth = lw;
  g.strokeRect(x + lw / 2, y + lw / 2, w - lw, h - lw);
}

/** A rectangular two-colour club flag as crest artwork (handed to the existing crest drawing). */
export function clubFlagArtwork(primary: string, secondary: string, doc: Document = document): CrestArtwork | null {
  const canvas = doc.createElement("canvas");
  canvas.width = FLAG_WIDTH;
  canvas.height = FLAG_HEIGHT;
  const g = canvas.getContext("2d");
  if (!g) return null;
  paintClubFlag(g, primary, secondary, 0, 0, FLAG_WIDTH, FLAG_HEIGHT);
  return { image: canvas, width: FLAG_WIDTH, height: FLAG_HEIGHT, needsBacking: false, key: `flag:${primary}:${secondary}` };
}

/** Draws the flag centred in `box`, at the size a 3:2 crest would get. */
export function drawClubFlag(ctx: CanvasRenderingContext2D, primary: string, secondary: string, box: CrestBox): void {
  const { width, height } = fitCrest(FLAG_WIDTH, FLAG_HEIGHT, box);
  ctx.save();
  try {
    paintClubFlag(ctx, primary, secondary, box.cx - width / 2, box.cy - height / 2, width, height);
  } finally {
    ctx.restore();
  }
}

/** The team's crest when it has a drawable one; otherwise its club flag. */
export function drawCrestOrFlag(ctx: CanvasRenderingContext2D, crest: CrestArtwork | null | undefined, box: CrestBox, team: { primary: string; secondary: string }): void {
  if (!drawCrest(ctx, crest, box)) drawClubFlag(ctx, team.primary, team.secondary, box);
}
