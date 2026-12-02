import type { TacticalPadLiteSurface } from "../../../engine/pixi/createTacticalPadLiteSurface";
import { type SlateTextAnnotation, FONT_SIZE_PX } from "../annotations/slateTextAnnotation";

type BoardPngExportOptions = {
  /** CSS colour string for the canvas background behind the pitch. Defaults to the tactical board dark colour. */
  boardBackground?: string;
  /** Text annotations to composite onto the exported image. */
  textAnnotations?: SlateTextAnnotation[];
  /** Watermark colour. Defaults to the standard light watermark; Whiteboard passes black. */
  watermarkColor?: string;
  /** Keep the watermark inside a share-safe inset on Top-Down Slate images. */
  topDown?: boolean;
};

export const BOARD_PNG_WATERMARK_COLOR = "rgba(255, 255, 255, 0.42)";
/** Tactical Slate Whiteboard: clean solid black, matching the on-board Whiteboard watermark. */
export const BOARD_PNG_WATERMARK_DARK_COLOR = "rgb(0, 0, 0)";

function nextFrame(): Promise<void> {
  return new Promise((resolve) => window.requestAnimationFrame(() => resolve()));
}

// Verbose export diagnostics are gated behind the same "?diag" opt-in
// convention used elsewhere in the app, so they don't ship to every user's
// console by default.
function isDiagPreview(): boolean {
  return typeof window !== "undefined" && new URLSearchParams(window.location.search).has("diag");
}

function dataUrlToBlob(dataUrl: string): Blob | null {
  try {
    const [header, body] = dataUrl.split(",");
    if (!header || !body) return null;
    const mimeMatch = header.match(/:(.*?);/);
    const mime = mimeMatch?.[1] ?? "image/png";
    const binary = atob(body);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) {
      bytes[i] = binary.charCodeAt(i);
    }
    return new Blob([bytes], { type: mime });
  } catch {
    return null;
  }
}

/**
 * Exports the current static board setup as a PNG File.
 *
 * Follows the same frame-wait + extract pattern as generateQuickBoardThumbnail,
 * but targets full canvas resolution and adds a watermark via Canvas 2D.
 */
export async function exportBoardSetupAsPng(
  surface: TacticalPadLiteSurface,
  options: BoardPngExportOptions = {},
): Promise<File | null> {
  if (typeof document === "undefined" || typeof window === "undefined") return null;

  // Wait one frame so PixiJS has rendered the latest state before extracting.
  await nextFrame();

  const diag = isDiagPreview();
  if (diag) console.debug("[PV PNG] exportBoardSetupAsPng: calling exportImageCanvas");
  const source = surface.exportImageCanvas();
  if (diag) console.debug("[PV PNG] exportImageCanvas result:", source ? `${source.width}x${source.height}` : "null");

  if (!source || source.width <= 0 || source.height <= 0) return null;

  const { width, height } = source;

  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;

  // alpha: false prevents transparent pixels becoming black after compositing.
  const ctx = canvas.getContext("2d", { alpha: false });
  if (diag) console.debug("[PV PNG] 2d context:", ctx ? "ok" : "null");
  if (!ctx) return null;

  // Fill solid background first — the PixiJS canvas uses backgroundAlpha: 0,
  // so any region not painted by Pixi would otherwise be transparent.
  ctx.fillStyle = options.boardBackground ?? "#13221d";
  ctx.fillRect(0, 0, width, height);

  ctx.drawImage(source, 0, 0);

  // Composite text annotations before the watermark so watermark sits on top.
  const anns = options.textAnnotations;
  if (anns && anns.length > 0) {
    for (const ann of anns) {
      if (!ann.text.trim()) continue;
      const px = (ann.x / 100) * width;
      const py = (ann.y / 100) * height;
      const pxSize = Math.round(FONT_SIZE_PX[ann.fontSize ?? "md"] * (height / 500));
      ctx.save();
      ctx.font = `bold ${pxSize}px Inter, system-ui, Arial, sans-serif`;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.shadowColor = "rgba(0,0,0,0.85)";
      ctx.shadowBlur = 4;
      ctx.fillStyle = ann.color ?? "#ffffff";
      // Render each line of multi-line text
      const lines = ann.text.split("\n");
      const lineH = pxSize * 1.3;
      const totalH = lines.length * lineH;
      lines.forEach((line, i) => {
        ctx.fillText(line, px, py - totalH / 2 + lineH * i + lineH / 2);
      });
      ctx.restore();
    }
  }

  // PáircVision watermark — small, corner-anchored, low opacity.
  const fontSize = Math.max(10, Math.round(height * 0.022));
  ctx.save();
  ctx.font = `600 ${fontSize}px Inter, "Arial Narrow", Arial, sans-serif`;
  ctx.textAlign = "right";
  ctx.textBaseline = "bottom";
  ctx.fillStyle = options.watermarkColor ?? BOARD_PNG_WATERMARK_COLOR;
  const watermark = "PáircVision";
  if (options.topDown) {
    const insetX = width * 0.07;
    const insetY = height * 0.05;
    const { actualBoundingBoxLeft, actualBoundingBoxRight, actualBoundingBoxAscent, actualBoundingBoxDescent } =
      ctx.measureText(watermark);
    // Keep the glyph bounds inside the inset, including any overhang. Only
    // unusually small canvases need to scale the text to fit the safe area.
    const scale = Math.min(
      1,
      (width - 2 * insetX) / (actualBoundingBoxLeft + actualBoundingBoxRight),
      (height - 2 * insetY) / (actualBoundingBoxAscent + actualBoundingBoxDescent),
    );
    ctx.translate(width - insetX, height - insetY);
    ctx.scale(scale, scale);
    ctx.fillText(watermark, -actualBoundingBoxRight, -actualBoundingBoxDescent);
  } else {
    const pad = Math.round(height * 0.016);
    ctx.fillText(watermark, width - pad, height - pad);
  }
  ctx.restore();

  // Primary path: toBlob
  const blob = await new Promise<Blob | null>((resolve) =>
    canvas.toBlob(
      (b) => {
        if (diag) console.debug("[PV PNG] toBlob result:", b ? `${b.size} bytes` : "null");
        resolve(b);
      },
      "image/png",
    ),
  );
  if (blob) {
    return new File([blob], "paircvision-board.png", { type: "image/png" });
  }

  // Fallback: toDataURL → Blob conversion (Android Chrome resilience)
  if (diag) console.debug("[PV PNG] toBlob returned null — trying toDataURL fallback");
  try {
    const dataUrl = canvas.toDataURL("image/png");
    if (!dataUrl || dataUrl === "data:,") {
      if (diag) console.debug("[PV PNG] toDataURL also failed");
      return null;
    }
    const fallbackBlob = dataUrlToBlob(dataUrl);
    if (diag) console.debug("[PV PNG] dataUrl fallback blob:", fallbackBlob ? `${fallbackBlob.size} bytes` : "null");
    if (!fallbackBlob) return null;
    return new File([fallbackBlob], "paircvision-board.png", { type: "image/png" });
  } catch (err) {
    console.error("[PV PNG] toDataURL fallback threw:", err);
    return null;
  }
}
