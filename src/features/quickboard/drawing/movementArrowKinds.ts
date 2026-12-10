import type { TacticalDrawingKind, TacticalDrawingRecord } from "./tacticalDrawingTypes";

/**
 * Tactical Player "Movement arrows": the drawing kinds a coach uses to show
 * movement. Hiding them is presentation only — the drawings stay in the
 * store, the saved board and undo history.
 *
 *  - straight-arrow  Draw tab "Straight" / "Arrow"
 *  - curved-arrow    "Curved"
 *  - dashed-arrow    "Dashed" / "Dash"
 *  - wavy-line       "Wavy" / "Pen" (the carry / dribble line)
 *
 * Everything else — plain lines, Free Pen, Rect / Circle / Angled zones and
 * Training Practice Areas — is never affected. (Text labels are DOM overlays
 * and equipment lives on its own layer; neither is a drawing.)
 */
export const MOVEMENT_ARROW_DRAWING_KINDS: ReadonlySet<TacticalDrawingKind> = new Set<TacticalDrawingKind>([
  "straight-arrow",
  "curved-arrow",
  "dashed-arrow",
  "wavy-line",
]);

export function isMovementArrowDrawing(drawing: Pick<TacticalDrawingRecord, "kind">): boolean {
  return MOVEMENT_ARROW_DRAWING_KINDS.has(drawing.kind);
}
