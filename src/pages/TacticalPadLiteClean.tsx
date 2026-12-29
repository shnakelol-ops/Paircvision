import { Suspense, lazy, useEffect, useRef, useState, type CSSProperties, type ChangeEvent, type ReactNode, type PointerEvent as ReactPointerEvent } from "react";
import type { SlateBoardReplaySource } from "../experimental/replay-3d/types";

const LazyReplay3DViewer = lazy(() => import("../experimental/replay-3d/Replay3DViewer"));
import { ConfirmSheet, type ConfirmSheetProps } from "../components/ConfirmSheet";
import { createPortal } from "react-dom";

import {
  createTacticalPadLiteSurface,
  type ItemMode,
  type TacticalPlayerTokenStyle,
  type TacticalPlayerKitPatch,
  type TacticalPlayerKitSnapshot,
  type TacticalPadLiteSurface,
  type PracticeAreaSelection,
  type AngledZoneEditState,
  type TacticalItem,
  type WhiteboardTokenColor,
  type ShapeLinksState,
  type PitchSport,
  sanitizeInitials,
  sanitizeName,
} from "../engine/pixi/createTacticalPadLiteSurface";
import type { AngledZoneFillStyle } from "../features/quickboard/drawing/tacticalDrawingTypes";
import {
  PlayerKitEditor,
  type PlayerKitEditorTab,
  type PlayerKitColorOption,
  PLAYER_KIT_EDITOR_MARGIN,
  PLAYER_KIT_EDITOR_MAX_WIDTH,
  PLAYER_KIT_EDITOR_MAX_HEIGHT_RATIO,
} from "../components/player-kit/PlayerKitEditor";
import { FULL_VISION_PATTERNS, PLAYER_KIT_PATTERN_LABEL } from "../components/player-kit/playerKitPatterns";
import {
  DrawToolPanel,
  type DrawToolPanelOption,
  type DrawColorPanelOption,
  type DrawToolPanelStyles,
} from "../components/draw-tools/DrawToolPanel";
import {
  TACTICAL_SLATE_PEN_COLOR_CHOICES,
  WHITEBOARD_PEN_COLOR_CHOICES,
} from "../components/draw-tools/drawColorPalette";
import {
  mergeTacticalSlateTeamRoster,
  TACTICAL_SLATE_FULL_TEAM_NUMBERS,
} from "../engine/pixi/tacticalSlateDefaultPlayers";
import StatsModeSurface from "../StatsModeSurface";
import OrientationGate, { usePortraitOrientation } from "../components/OrientationGate";
import { PitchWatermark } from "../components/PitchWatermark";
import {
  BoardNoticeStack,
  RECOVERY_ACTIONS_STYLE,
  RECOVERY_BUTTON_STYLE,
  RECOVERY_PROMPT_STYLE,
  classifyBoardNotice,
  useTransientNotice,
} from "../features/quickboard/notices/boardNotices";
import { useCanvasRecorder, type RecordPhase } from "../features/shared/useCanvasRecorder";
import { RecordingFinaliseWarning, RecordingFinalisingPill } from "../features/shared/RecordingFinaliseStatus";
import { captureQuickBoardSnapshot, restoreQuickBoardSnapshot } from "../features/quickboard/storage/quickboard-snapshot";
import { generateQuickBoardThumbnail } from "../features/quickboard/storage/quickboard-thumbnail";
import {
  clearQuickBoardDraft,
  deleteBoard,
  duplicateBoard,
  formatBoardUpdatedAt,
  hasReachedQuickBoardSaveLimit,
  loadAllBoards,
  loadBoard,
  loadQuickBoardDraft,
  renameBoard,
  saveBoard,
  saveQuickBoardDraft,
  setBoardThumbnail,
} from "../features/quickboard/storage/quickboard-storage";
import {
  MAX_QUICKBOARD_SAVES,
  sanitizeBoardName,
  withQuickBoardSurface,
  withTokenSettingsDefault,
  type QuickBoardBoardState,
  type SavedQuickBoard,
} from "../features/quickboard/storage/quickboard-types";
import { useOverlayPortalRoot } from "../overlay/OverlayPortalContext";
import { useScreenWakeLock } from "../hooks/useScreenWakeLock";
import VisionStadiumBackground from "../components/VisionStadiumBackground";
import {
  BOARD_PNG_WATERMARK_DARK_COLOR,
  exportBoardSetupAsPng,
} from "../features/quickboard/export/board-png-export";
import { buildRecordingWatermarkSpec } from "../features/quickboard/export/recordingWatermark";
import { ShareSheet } from "../features/shared/ShareSheet";
import SlateTextOverlay from "../features/quickboard/annotations/SlateTextOverlay";
import { resolveSlateQuarterTurns, shouldUseMobilePortraitToolsPanel } from "./tacticalSlateOrientation";
import {
  PLAYER_TOKEN_SIZE_CHOICES,
  playerTokenSizeFlags,
  resolvePlayerTokenSize,
  type PlayerTokenSize,
} from "../engine/pixi/playerTokenSize";
import {
  TACTICAL_SLATE_SURFACES,
  TACTICAL_SLATE_SURFACE_LABELS,
  TACTICAL_SLATE_SURFACE_ROUTES,
  resolveBoardStorageNamespace,
  resolveSurfaceDefaultTokenSettings,
  resolveSurfaceInitialRoster,
  resolveSurfacePitchTheme,
  surfaceUsesDarkWatermark,
  surfaceUsesPracticeAreas,
  type TacticalSlateSurface,
} from "./tacticalSlateSurface";
import SlateBackgroundPositioner from "../features/quickboard/background/SlateBackgroundPositioner";
import SlateLabelEntryModal from "../features/quickboard/annotations/SlateLabelEntryModal";
import { type SlateTextAnnotation, type SlateTextFontSize } from "../features/quickboard/annotations/slateTextAnnotation";
import { useCoachingClip } from "../features/quickboard/clips/useCoachingClip";
import CoachingClipPanel from "../features/quickboard/clips/CoachingClipPanel";
import SlateFullViewController from "../features/quickboard/presentation/SlateFullViewController";
// Goal View — every use below is gated by GOAL_VIEW_ENABLED (public release;
// kill switch: VITE_GOAL_VIEW_PUBLIC=false at build time). Rollback: delete the "EXPERIMENTAL Goal View" lines.
import {
  GOAL_VIEW_ENABLED,
  GoalViewQuickToggle,
  GoalViewReadOnlyShield,
  preloadGoalViewBeforeShell,
  useGoalView,
  type GoalViewHost,
} from "../experimental/goal-view/sequenceGoalView";
import { createSlateGoalViewHost } from "../experimental/goal-view/slateGoalView";
import { TACTICAL_PLAYER_ENABLED } from "../experimental/goal-view/tacticalPlayer/tacticalPlayerFlag";
import { createTacticalPlayerController, type TacticalPlayerController } from "../experimental/goal-view/tacticalPlayer/tacticalPlayerController";
import { TacticalPlayerMenuSection, TacticalPlayerQuickToggle } from "../experimental/goal-view/tacticalPlayer/TacticalPlayerMenu";
import { useTacticalPlayer } from "../experimental/goal-view/tacticalPlayer/useTacticalPlayer";
import { TACTICAL_PLAYER_FRAMING } from "../experimental/goal-view/tacticalPlayer/tacticalPlayerFraming";
import { CLASSIC_GOAL_VIEW_FRAMING } from "../experimental/goal-view/goalViewCamera";
import {
  FULL_VIEW_ROOT_PADDING,
  resolveFullViewContentStyle,
} from "../features/quickboard/presentation/fullViewPresentation";
import { PHASE_CURSOR_START } from "../engine/pixi/phaseCursor";
import {
  TacticalSlateTourOffer,
  TacticalSlateTourOverlay,
  readPlayerPositions,
  readTacticalSlateTourState,
  useTacticalSlateTour,
  writeTacticalSlateTourState,
} from "../components/TacticalSlateTour";
import { SELECTABLE_PLAYER_TOKEN_STYLES } from "../engine/pixi/playerTokenRenderer";
import { SlateMenuDropdown } from "./SlateMenuDropdown";
import {
  ACTIONS_MENU_BUTTON_STYLE,
  TOKEN_STYLE_MENU_SECTION_STYLE,
  TOKEN_STYLE_MENU_ROW_STYLE,
  TOKEN_STYLE_MENU_BUTTON_STYLE,
  TOKEN_STYLE_MENU_BUTTON_ACTIVE_STYLE,
  PLAYER_TOKENS_MENU_TRIGGER_STYLE,
  PLAYER_TOKENS_MENU_TRIGGER_TITLE_ROW_STYLE,
  PLAYER_TOKENS_MENU_TRIGGER_CURRENT_STYLE,
  PLAYER_TOKENS_SUBMENU_STYLE,
  PLAYER_TOKENS_SUBMENU_DIVIDER_STYLE,
} from "./slateMenuStyles";

type PadMode = "tactical" | "stats" | "whiteboard";
type TacticalPadLiteCleanProps = {
  initialMode?: PadMode;
  /** Defaults to "gaelic" — the public /vision-board Slate never passes this. */
  sport?: PitchSport;
  /** Defaults to "pitch" — the public /vision-board Slate never passes this. See tacticalSlateSurface.ts. */
  surface?: TacticalSlateSurface;
};

const CAN_USE_CSS_SUPPORTS = typeof window !== "undefined" && typeof window.CSS !== "undefined";
// Phase 1 image-background prototype. Frozen for V1.5 launch — Presentation
// Mode (Upload Image / Take Photo / background positioning / Coaching
// Slideshow) is deferred to V2. Set true only for dev/experiment.
// The compatibility layer (save/load + rendering of a background image on an
// existing board) is intentionally untouched by this flag — see
// applyBackgroundImage() and captureBoardState()/importBoardState() in
// createTacticalPadLiteSurface.ts, none of which read this constant.
const SLATE_IMAGE_BG_ENABLED = false;
const VIEWPORT_WIDTH_UNIT = CAN_USE_CSS_SUPPORTS && window.CSS.supports("width: 100dvw") ? "100dvw" : "100vw";
const BOARD_VIEWPORT_HEIGHT_CSS_VAR = "--board-app-height";
const VIEWPORT_HEIGHT_EXPR = `var(${BOARD_VIEWPORT_HEIGHT_CSS_VAR}, 100dvh)`;

// Mirrors ROOT_STYLE's paddingTop/paddingBottom exactly so CONTENT never overflows
// the flex container on notched landscape devices (e.g. iPhone with home indicator).
const CONTENT_MAX_HEIGHT_EXPR =
  `calc(${VIEWPORT_HEIGHT_EXPR} - max(4px, calc(env(safe-area-inset-top, 0px) + 2px)) - max(4px, calc(env(safe-area-inset-bottom, 0px) + 2px)))`;

const CONTENT_WIDTH_EXPR =
  `min(calc(${VIEWPORT_WIDTH_UNIT} - 24px - env(safe-area-inset-left, 0px) - env(safe-area-inset-right, 0px)), calc(${CONTENT_MAX_HEIGHT_EXPR} * 1.6), 1360px)`;
const WHITEBOARD_PLAYER_COLOR_CHOICES: ReadonlyArray<{
  value: WhiteboardTokenColor;
  css: string;
}> = [
  { value: "blue", css: "#2563eb" },
  { value: "red", css: "#dc2626" },
  { value: "yellow", css: "#facc15" },
  { value: "black", css: "#1f2937" },
];
const WHITEBOARD_DRAW_COLOR = WHITEBOARD_PEN_COLOR_CHOICES[0]?.value ?? 0x111111;
const PLAYBACK_SPEED_OPTIONS: ReadonlyArray<{ multiplier: number; label: string }> = [
  { multiplier: 0.25, label: "0.25x" },
  { multiplier: 0.5, label: "0.5x" },
  { multiplier: 0.75, label: "0.75x" },
  { multiplier: 1.0, label: "1.0x" },
  { multiplier: 1.25, label: "1.25x" },
  { multiplier: 1.5, label: "1.5x" },
];
const DEFAULT_PLAYBACK_SPEED_MULTIPLIER = 1.0;
export const TACTICAL_ITEM_CHOICES: ReadonlyArray<{ label: string; type: TacticalItem["type"] }> = [
  { label: "Cone", type: "cone" },
  { label: "Disc Cone", type: "discCone" },
  { label: "Pole", type: "pole" },
  { label: "Mini Goal", type: "miniGoal" },
  { label: "GAA Goal", type: "gaaGoal" },
  { label: "Mannequin", type: "mannequin" },
  { label: "Ladder", type: "ladder" },
  { label: "Hurdle", type: "hurdle" },
  { label: "Tackle Bag", type: "tackleBag" },
  // Football/sliotar are intentionally NOT addable from the Items menu — the
  // dedicated Ball mode is the single place to select and place a ball. The ball
  // FlowItemTypes remain fully supported by the type union, isBallItemType and
  // the renderer so previously saved boards containing ball items still load and
  // render correctly.
];

function isBallItemType(type: TacticalItem["type"]): boolean {
  return (
    type === "footballSmall" ||
    type === "football" ||
    type === "footballLarge" ||
    type === "sliotarSmall" ||
    type === "sliotar" ||
    type === "sliotarLarge" ||
    type === "rugbyBall"
  );
}
const ORIENTATION_SETTLE_DEBOUNCE_MS = 140;
type WhiteboardToolControl =
  | "move"
  | "line"
  | "arrow"
  | "curved"
  | "dashed"
  | "wavy"
  | "freePen"
  | "rectangleZone"
  | "circleZone"
  | "angledZone"
  | "eraser";
type WhiteboardToolAction = WhiteboardToolControl;

// PR3: Draw tool label text, extracted verbatim from the two Tools-hub
// layout branches this fed before the shared DrawToolPanel existed. The two
// sets genuinely differ today (compact-landscape says "Line"/"Arrow"/"Dash"/
// "Pen"; portrait/default says "Plain"/"Straight"/"Dashed"/"Wavy") — a
// pre-existing inconsistency between Slate's own two layouts, not something
// this extraction introduces or corrects. Preserved exactly so neither
// layout's rendered text changes.
type TacticalDrawToolLabels = Record<Exclude<WhiteboardToolControl, "move">, string> & { move: string };
const COMPACT_LANDSCAPE_DRAW_TOOL_LABELS: TacticalDrawToolLabels = {
  move: "Move",
  line: "Line",
  arrow: "Arrow",
  curved: "Curved",
  dashed: "Dash",
  wavy: "Pen",
  freePen: "Free Pen",
  rectangleZone: "Rect Zone",
  circleZone: "Circle Zone",
  angledZone: "Angled Zone",
  eraser: "Eraser",
};
const DEFAULT_DRAW_TOOL_LABELS: TacticalDrawToolLabels = {
  move: "Move",
  line: "Plain",
  arrow: "Straight",
  curved: "Curved",
  dashed: "Dashed",
  wavy: "Wavy",
  freePen: "Free Pen",
  rectangleZone: "Rect Zone",
  circleZone: "Circle Zone",
  angledZone: "Angled Zone",
  eraser: "Eraser",
};
export const PRACTICE_AREA_DRAW_TOOL_LABEL = "Practice Area";

/** The watermark is drawn into the recorded canvas from the record countdown until the clip stops. */
export function recordPhaseCapturesWatermark(phase: RecordPhase): boolean {
  return phase === "countdown" || phase === "recording";
}

/** Practice Area selection is off from the record countdown until the clip stops. */
export function recordPhaseSuspendsPracticeAreas(phase: RecordPhase): boolean {
  return phase === "countdown" || phase === "recording";
}
// Order the Draw tool grid renders in: Move, then Label (inserted second,
// see buildTacticalDrawToolOptions below), then the drawing tools in this
// exact sequence. Angled Zone sits beside the other zones, before Eraser.
const TACTICAL_DRAW_TOOL_ORDER: readonly Exclude<WhiteboardToolControl, "move">[] = [
  "line",
  "arrow",
  "curved",
  "dashed",
  "wavy",
  "freePen",
  "rectangleZone",
  "circleZone",
  "angledZone",
  "eraser",
];

/**
 * Where a contextual editing bar (Practice Area, Angled Zone) sits: the
 * screen corner diagonally away from the shape being edited, so it stays
 * clear of the corner handles being dragged.
 *  - vertically: whichever of top/bottom has more room beside the shape
 *    (bottom — the Shape Links position — when equal or no bounds);
 *  - horizontally (landscape only; in portrait the bar spans the width):
 *    the half of the screen the shape's centre is not in.
 */
export function resolveContextualBarPlacement(params: {
  bounds: { left: number; top: number; right: number; bottom: number } | null;
  viewportWidth: number;
  viewportHeight: number;
  isPortrait: boolean;
}): { atTop: boolean; horizontal: "default" | "right" | "left" } {
  const { bounds, viewportWidth, viewportHeight, isPortrait } = params;
  const atTop = bounds != null && viewportHeight - bounds.bottom < bounds.top;
  const horizontal =
    bounds == null || isPortrait ? "default" : (bounds.left + bounds.right) / 2 < viewportWidth / 2 ? "right" : "left";
  return { atTop, horizontal };
}

type ScreenPoint = { x: number; y: number };

/**
 * Where the Angled Zone toolbar sits (viewport CSS px). Candidate spots run
 * along the screen edges — the preferred corner first (the same diagonal-
 * corner rule as the Practice Area bar), then the other edge corners, then
 * stepping inward along each edge — and the first one that keeps clear of
 * every corner handle's touch target and every on-screen control in
 * `avoidRects` (the TOOLS, Phases and Actions bubbles) wins. So the toolbar
 * never covers a handle or those controls, even when the zone fills most of
 * the pitch; if no spot is fully clear, handles are protected first, then
 * the controls.
 */
export function resolveAngledZoneBarPosition(params: {
  handles: readonly ScreenPoint[];
  bounds: { left: number; top: number; right: number; bottom: number } | null;
  viewportWidth: number;
  viewportHeight: number;
  barWidth: number;
  barHeight: number;
  isPortrait: boolean;
  handleClearancePx?: number;
  avoidRects?: ReadonlyArray<{ left: number; top: number; right: number; bottom: number }>;
}): { left: number; top: number } {
  const { handles, viewportWidth, viewportHeight, barWidth, barHeight, isPortrait } = params;
  const clearance = params.handleClearancePx ?? ANGLED_ZONE_BAR_HANDLE_CLEARANCE_PX;
  const avoidRects = params.avoidRects ?? [];
  const avoidGap = 4;
  const preferred = resolveContextualBarPlacement({ bounds: params.bounds, viewportWidth, viewportHeight, isPortrait });
  const edge = 12;
  // The same insets the contextual bars already respect: left-rail controls
  // in landscape, the bottom-centre Actions bubble in portrait.
  const leftX = isPortrait ? edge : 60;
  const rightX = viewportWidth - edge - barWidth;
  const centreX = (viewportWidth - barWidth) / 2;
  const topY = edge;
  const bottomY = viewportHeight - (isPortrait ? 64 : edge) - barHeight;
  // Landscape keeps to the side columns first; the centre is a last resort
  // (it may cover the zone's middle, never a handle or a control).
  const xs = isPortrait
    ? [centreX, leftX, rightX]
    : preferred.horizontal === "left"
      ? [leftX, rightX, centreX]
      : [rightX, leftX, centreX];
  const [firstY, lastY] = preferred.atTop ? [topY, bottomY] : [bottomY, topY];
  const ys = [firstY, lastY];
  const step = 8;
  const span = Math.abs(lastY - firstY);
  for (let offset = step; offset < span; offset += step) {
    ys.push(firstY + Math.sign(lastY - firstY) * offset, lastY - Math.sign(lastY - firstY) * offset);
  }
  const clamp = (value: number, max: number) => Math.max(0, Math.min(value, Math.max(0, max)));
  const coveredHandles = (left: number, top: number) =>
    handles.filter((handle) => {
      const nearestX = Math.max(left, Math.min(handle.x, left + barWidth));
      const nearestY = Math.max(top, Math.min(handle.y, top + barHeight));
      return Math.hypot(handle.x - nearestX, handle.y - nearestY) < clearance;
    }).length;
  const blockedControls = (left: number, top: number) =>
    avoidRects.filter(
      (rect) =>
        left < rect.right + avoidGap &&
        left + barWidth > rect.left - avoidGap &&
        top < rect.bottom + avoidGap &&
        top + barHeight > rect.top - avoidGap,
    ).length;
  // Handles outrank controls: a spot covering a handle is always worse.
  let best: { left: number; top: number; score: number } | null = null;
  for (const y of ys) {
    for (const x of xs) {
      const left = clamp(x, viewportWidth - barWidth);
      const top = clamp(y, viewportHeight - barHeight);
      const score = coveredHandles(left, top) * 100 + blockedControls(left, top);
      if (score === 0) return { left, top };
      if (!best || score < best.score) best = { left, top, score };
    }
  }
  return best ? { left: best.left, top: best.top } : { left: clamp(xs[0]!, viewportWidth - barWidth), top: clamp(firstY, viewportHeight - barHeight) };
}

/** Half the 46px corner-handle touch target: the toolbar keeps at least this far from a handle centre. */
export const ANGLED_ZONE_BAR_HANDLE_CLEARANCE_PX = 23;

/**
 * On-screen boxes of the floating TOOLS / Phases / Actions bubbles and the
 * View (Top-Down / Goal View) toggle — empty outside the browser.
 */
function readFloatingBubbleRects(): Array<{ left: number; top: number; right: number; bottom: number }> {
  if (typeof document === "undefined") return [];
  return Array.from(document.querySelectorAll<HTMLElement>('.floating-bubble, button[aria-label^="Goal View:"]'))
    .map((element) => element.getBoundingClientRect())
    .filter((rect) => rect.width > 0 && rect.height > 0)
    .map((rect) => ({ left: rect.left, top: rect.top, right: rect.right, bottom: rect.bottom }));
}

const CONTEXTUAL_BAR_HORIZONTAL_STYLES: Record<"default" | "right" | "left", CSSProperties> = {
  default: {},
  right: { left: "auto", right: "max(12px, calc(env(safe-area-inset-right, 0px) + 10px))", transform: "none" },
  left: { left: "max(60px, calc(env(safe-area-inset-left, 0px) + 58px))", right: "auto", transform: "none" },
};
// Angled Zone bar buttons keep a 44px phone touch target.
const ANGLED_ZONE_BAR_BUTTON_SIZE: CSSProperties = { height: "44px", minWidth: "72px" };
const ANGLED_ZONE_FILL_CHOICES: ReadonlyArray<{ value: AngledZoneFillStyle; label: string }> = [
  { value: "normal", label: "Normal" },
  { value: "hatched", label: "Hatched" },
];
// Same selected ring as the Practice Area colour swatches.
const ANGLED_ZONE_FILL_ACTIVE_STYLE: CSSProperties = {
  boxShadow: "0 0 0 2px rgba(125, 211, 252, 0.9)",
  border: "1px solid rgba(125, 211, 252, 0.75)",
};
const CONTEXTUAL_BAR_TOP_STYLE: CSSProperties = { top: "max(12px, calc(env(safe-area-inset-top, 0px) + 10px))", bottom: "auto" };

/**
 * Builds the ordered Draw-tab tool list (Move, Label, then the nine drawing
 * tools) for the shared DrawToolPanel — pure reshape of existing state into
 * the panel's generic `{id, label, active, onSelect}` shape, no new
 * behaviour. "Move"'s active check (`tacticalTool === "move" && !textToolActive`)
 * and "Label"'s (`textToolActive`) are exactly what the original inline JSX
 * computed; extracting them here does not change either expression.
 */
export function buildTacticalDrawToolOptions(params: {
  labels: TacticalDrawToolLabels;
  tacticalTool: WhiteboardToolControl;
  textToolActive: boolean;
  onSelectTool: (tool: WhiteboardToolControl) => void;
  onSelectLabel: () => void;
  /**
   * Training Grass: the rectangle tool is the coach-facing "Practice Area"
   * and Circle Zone is not offered (circle Practice Areas are deferred).
   * Off by default, so Pitch and Whiteboard keep Rect Zone / Circle Zone.
   */
  practiceAreas?: boolean;
}): DrawToolPanelOption[] {
  const { labels, tacticalTool, textToolActive, onSelectTool, onSelectLabel, practiceAreas = false } = params;
  const options: DrawToolPanelOption[] = [
    {
      id: "move",
      label: labels.move,
      active: tacticalTool === "move" && !textToolActive,
      onSelect: () => onSelectTool("move"),
    },
    {
      id: "label",
      label: "Label",
      active: textToolActive,
      onSelect: onSelectLabel,
    },
  ];
  for (const id of TACTICAL_DRAW_TOOL_ORDER) {
    if (practiceAreas && id === "circleZone") continue;
    options.push({
      id,
      label: practiceAreas && id === "rectangleZone" ? PRACTICE_AREA_DRAW_TOOL_LABEL : labels[id],
      active: tacticalTool === id,
      onSelect: () => onSelectTool(id),
    });
  }
  return options;
}

/**
 * Builds the Draw-tab colour swatch list for the shared DrawToolPanel —
 * pure reshape of TACTICAL_SLATE_PEN_COLOR_CHOICES (the shared five-colour
 * palette, unchanged, plus Green) into the panel's generic shape. Does not
 * duplicate the palette itself.
 */
export function buildTacticalDrawColorOptions(params: {
  activeColor: number;
  onSelectColor: (color: number) => void;
}): DrawColorPanelOption[] {
  return TACTICAL_SLATE_PEN_COLOR_CHOICES.map((choice) => ({
    label: choice.label,
    value: choice.value,
    css: choice.css,
    active: params.activeColor === choice.value,
    ariaLabel: `Set tactical drawing colour ${choice.label}`,
    onSelect: () => params.onSelectColor(choice.value),
  }));
}

type MovementModePillOption = "move" | "ball" | "freeDraw";
const WHITEBOARD_BUBBLE_SIZE = 36;
const WHITEBOARD_BUBBLE_MARGIN = 12;
const KIT_COLOR_CHOICES = [
  "navy",
  "blue",
  "sky",
  "cyan",
  "green",
  "lime",
  "yellow",
  "orange",
  "red",
  "maroon",
  "purple",
  "pink",
  "white",
  "grey",
  "black",
] as const;
const KIT_COLOR_CSS: Record<(typeof KIT_COLOR_CHOICES)[number], string> = {
  navy: "#1e3a8a",
  blue: "#2563eb",
  sky: "#0ea5e9",
  cyan: "#06b6d4",
  green: "#16a34a",
  lime: "#84cc16",
  orange: "#f97316",
  red: "#dc2626",
  maroon: "#7f1d1d",
  purple: "#7c3aed",
  pink: "#ec4899",
  yellow: "#facc15",
  white: "#ffffff",
  grey: "#6b7280",
  black: "#111827",
};
const KIT_COLOR_OPTIONS: readonly PlayerKitColorOption[] = KIT_COLOR_CHOICES.map((color) => ({
  id: color,
  cssColor: KIT_COLOR_CSS[color],
}));
const TOKEN_STYLE_LABEL: Readonly<Record<TacticalPlayerTokenStyle, string>> = {
  "vision-v3": "Vision V3",
  pixi: "Pixi",
  phosphor: "Phosphor",
  "pill-under": "Name Badge",
  bib: "Bib Token",
  // Retired from the menu (see SELECTABLE_PLAYER_TOKEN_STYLES); labels kept
  // so "Current:" still names one if it is ever active.
  classic: "Classic",
  premium: "Heroicon",
};
const TOKEN_STYLE_CHOICES: ReadonlyArray<{ value: TacticalPlayerTokenStyle; label: string }> =
  SELECTABLE_PLAYER_TOKEN_STYLES.map((value) => ({ value, label: TOKEN_STYLE_LABEL[value] }));

type KitEditorState = {
  playerId: string;
  anchorLeft: number;
  anchorTop: number;
  revision: number;
};

type ViewportRect = { left: number; top: number; width: number; height: number };
const COMPACT_LANDSCAPE_TOOLS_MAX_WIDTH = 900;

function getViewportRect(): ViewportRect {
  const viewport = window.visualViewport;
  if (!viewport) {
    return {
      left: 0,
      top: 0,
      width: window.innerWidth,
      height: window.innerHeight,
    };
  }
  return {
    left: viewport.offsetLeft,
    top: viewport.offsetTop,
    width: viewport.width,
    height: viewport.height,
  };
}

function getMobileViewportHeight(): number {
  if (typeof window === "undefined") return 0;
  const viewport = window.visualViewport;
  const visualViewportHeight =
    viewport && Number.isFinite(viewport.height) ? Math.round(viewport.height) : 0;
  const innerHeight =
    Number.isFinite(window.innerHeight) ? Math.round(window.innerHeight) : 0;
  return Math.max(0, visualViewportHeight || innerHeight);
}

function clampWhiteboardBubblePosition(
  position: { left: number; top: number },
  viewport: ViewportRect,
): { left: number; top: number } {
  const minLeft = viewport.left + WHITEBOARD_BUBBLE_MARGIN;
  const maxLeft = viewport.left + viewport.width - WHITEBOARD_BUBBLE_MARGIN - WHITEBOARD_BUBBLE_SIZE;
  const minTop = viewport.top + WHITEBOARD_BUBBLE_MARGIN;
  const maxTop = viewport.top + viewport.height - WHITEBOARD_BUBBLE_MARGIN - WHITEBOARD_BUBBLE_SIZE;
  return {
    left: Math.min(Math.max(position.left, minLeft), Math.max(minLeft, maxLeft)),
    top: Math.min(Math.max(position.top, minTop), Math.max(minTop, maxTop)),
  };
}

function getDefaultWhiteboardBubblePosition(viewport: ViewportRect): { left: number; top: number } {
  return clampWhiteboardBubblePosition(
    {
      left: viewport.left + 14,
      top: viewport.top + 14,
    },
    viewport,
  );
}

function clampKitEditorPosition(anchor: { left: number; top: number }, viewport: ViewportRect): { left: number; top: number } {
  const editorWidth = Math.min(PLAYER_KIT_EDITOR_MAX_WIDTH, Math.max(0, viewport.width - PLAYER_KIT_EDITOR_MARGIN * 2));
  const editorHeight = Math.max(0, viewport.height * PLAYER_KIT_EDITOR_MAX_HEIGHT_RATIO);
  const minLeft = viewport.left + PLAYER_KIT_EDITOR_MARGIN;
  const maxLeft = viewport.left + viewport.width - PLAYER_KIT_EDITOR_MARGIN - editorWidth;
  const minTop = viewport.top + PLAYER_KIT_EDITOR_MARGIN;
  const maxTop = viewport.top + viewport.height - PLAYER_KIT_EDITOR_MARGIN - editorHeight;
  return {
    left: Math.min(Math.max(anchor.left, minLeft), Math.max(minLeft, maxLeft)),
    top: Math.min(Math.max(anchor.top, minTop), Math.max(minTop, maxTop)),
  };
}

/**
 * Resolves a player's kit snapshot into the fully-computed display value the
 * shared PlayerKitEditor renders — every fallback here (team-colour default,
 * white/black pattern-colour default, "number" label default) is Slate-
 * specific presentation logic, extracted as its own pure function purely so
 * it can be tested directly without needing a live Pixi surface. It is not
 * called from anywhere except the Kit Editor's render path, and its
 * behaviour is byte-for-byte the same expression that was previously inline
 * in that JSX.
 */
export function resolveActiveKitEditorValue(player: TacticalPlayerKitSnapshot) {
  const baseColor = player.kitBaseColor ?? (player.team === "RED" ? "red" : "blue");
  return {
    baseColor,
    pattern: player.kitPattern ?? "plain",
    patternColor: player.kitPatternColor ?? (baseColor === "white" ? "black" : "white"),
    labelMode: player.labelMode ?? "number",
    initials: sanitizeInitials(player.initials) ?? "",
    name: sanitizeName(player.name) ?? "",
  };
}

/**
 * Whether withDiscardConfirm must show the confirm sheet before running its
 * action. Reset always requires confirmation, regardless of the board's
 * dirty state — even a "clean" board (unchanged since the last save/open) is
 * still visibly populated and about to be wiped with no undo, matching Game
 * Timing's own Reset Board (TacticalPlaySurface.tsx), which always confirms
 * unconditionally. Load only needs confirmation when there is something
 * unsaved to discard. Exported and pure so this decision is directly
 * testable — a live createTacticalPadLiteSurface() instance cannot be
 * constructed in this test environment (no jsdom/canvas).
 */
export function shouldConfirmDiscard(reason: "load" | "reset", hasUnsavedChanges: boolean): boolean {
  if (reason === "reset") return true;
  return hasUnsavedChanges;
}

function shouldUseCompactLandscapeToolsMenu(viewport: ViewportRect): boolean {
  return viewport.width > viewport.height && viewport.width <= COMPACT_LANDSCAPE_TOOLS_MAX_WIDTH;
}

function isIphoneDevice(): boolean {
  if (typeof navigator === "undefined") return false;
  const ua = navigator.userAgent ?? "";
  const platform = navigator.platform ?? "";
  const uaPlatform = (navigator as Navigator & { userAgentData?: { platform?: string } }).userAgentData?.platform ?? "";
  return /iphone/i.test(ua) || /iphone/i.test(platform) || /iphone/i.test(uaPlatform);
}

function shouldUseIphoneLandscapeToolsOverride(viewport: ViewportRect): boolean {
  return isIphoneDevice() && viewport.width > viewport.height;
}

const ROOT_STYLE: CSSProperties = {
  position: "fixed",
  inset: 0,
  width: "100vw",
  height: VIEWPORT_HEIGHT_EXPR,
  minHeight: VIEWPORT_HEIGHT_EXPR,
  background: "#050c14",
  margin: 0,
  paddingTop: "max(4px, calc(env(safe-area-inset-top, 0px) + 2px))",
  paddingRight: "max(4px, calc(env(safe-area-inset-right, 0px) + 2px))",
  paddingBottom: "max(4px, calc(env(safe-area-inset-bottom, 0px) + 2px))",
  paddingLeft: "max(4px, calc(env(safe-area-inset-left, 0px) + 2px))",
  boxSizing: "border-box",
  display: "flex",
  alignItems: "center",
  justifyContent: "center",
  overflow: "hidden",
};

const ROOT_WHITEBOARD_STYLE: CSSProperties = {
  ...ROOT_STYLE,
  background:
    "linear-gradient(165deg, rgba(245, 248, 251, 1) 0%, rgba(236, 241, 246, 1) 52%, rgba(228, 235, 242, 1) 100%)",
  paddingTop: "max(8px, calc(env(safe-area-inset-top, 0px) + 6px))",
  paddingBottom: "max(8px, calc(env(safe-area-inset-bottom, 0px) + 6px))",
  paddingLeft: "max(12px, calc(env(safe-area-inset-left, 0px) + 8px))",
  paddingRight: "max(12px, calc(env(safe-area-inset-right, 0px) + 8px))",
};

const STADIUM_FLOODLIGHT_CSS = `
.floating-bubble {
  transition: transform 140ms ease, filter 140ms ease;
}

.floating-bubble:hover,
.floating-bubble:active {
  transform: scale(1.04);
  filter: brightness(1.1);
}

.floating-bubble-tool {
  background: transparent;
  border: none;
  box-shadow: none;
  color: rgba(255, 255, 255, 0.96);
}

.floating-bubble-tool:hover,
.floating-bubble-tool:active {
  transform: scale(0.96);
  filter: brightness(1.15);
}

.tool-bubble-icon {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 3px;
}

.tool-bubble-logo {
  width: 30px;
  height: 30px;
  object-fit: contain;
  display: block;
  image-rendering: -webkit-optimize-contrast;
  image-rendering: crisp-edges;
  filter: drop-shadow(0 4px 10px rgba(2, 8, 15, 0.26));
}

.tool-bubble-label {
  font-size: 9px;
  font-weight: 700;
  color: rgba(255, 255, 255, 0.78);
  letter-spacing: 0.5px;
  line-height: 1;
  text-transform: uppercase;
}

.control-button {
  transition: transform 140ms ease, filter 140ms ease;
}

.control-button:hover,
.control-button:active {
  transform: scale(1.04);
  filter: brightness(1.1);
}

.control-button:disabled {
  cursor: not-allowed;
  filter: none;
}

.control-button:disabled:hover,
.control-button:disabled:active {
  transform: none;
  filter: none;
}

.speed-control-range {
  -webkit-appearance: none;
  appearance: none;
  width: 100%;
  height: 12px;
  margin: 0;
  padding: 0;
  background: transparent;
  cursor: pointer;
}

.speed-control-range:focus {
  outline: none;
}

.speed-control-range::-webkit-slider-runnable-track {
  height: 5px;
  border-radius: 999px;
  border: 1px solid rgba(225, 232, 228, 0.42);
  background: var(
    --speed-track,
    linear-gradient(90deg, rgba(34, 197, 94, 0.95) 0%, rgba(34, 197, 94, 0.95) 50%, rgba(255, 255, 255, 0.9) 50%, rgba(255, 255, 255, 0.9) 100%)
  );
}

.speed-control-range::-webkit-slider-thumb {
  -webkit-appearance: none;
  appearance: none;
  width: 12px;
  height: 12px;
  border-radius: 999px;
  border: 1px solid rgba(14, 20, 19, 0.8);
  background: #f8fbfa;
  box-shadow: 0 0 0 1px rgba(255, 255, 255, 0.5), 0 2px 5px rgba(0, 0, 0, 0.34);
  margin-top: -4px;
}

.speed-control-range::-moz-range-track {
  height: 5px;
  border-radius: 999px;
  border: 1px solid rgba(225, 232, 228, 0.42);
  background: rgba(255, 255, 255, 0.9);
}

.speed-control-range::-moz-range-progress {
  height: 5px;
  border-radius: 999px;
  background: rgba(34, 197, 94, 0.95);
}

.speed-control-range::-moz-range-thumb {
  width: 12px;
  height: 12px;
  border-radius: 999px;
  border: 1px solid rgba(14, 20, 19, 0.8);
  background: #f8fbfa;
  box-shadow: 0 0 0 1px rgba(255, 255, 255, 0.5), 0 2px 5px rgba(0, 0, 0, 0.34);
}

/* Mobile portrait Tools panel (phone held normally, board rotated to portrait
   tactical mode). Kept out of the inline style objects so a plain vh value can
   serve as the fallback for browsers without dvh support, per @supports below. */
.mobile-portrait-tools-panel {
  max-height: 74vh;
}

@supports (height: 100dvh) {
  .mobile-portrait-tools-panel {
    max-height: min(74dvh, calc(100dvh - env(safe-area-inset-top, 0px) - env(safe-area-inset-bottom, 0px) - 96px));
  }
}

.mobile-portrait-tool-grid {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
}

@media (max-width: 349px) {
  .mobile-portrait-tool-grid {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
}

`;

const CONTENT_STYLE: CSSProperties = {
  width: CONTENT_WIDTH_EXPR,
  maxWidth: "calc(100vw - 24px)",
  aspectRatio: "16 / 10",
  maxHeight: CONTENT_MAX_HEIGHT_EXPR,
  boxSizing: "border-box",
  position: "relative",
  zIndex: 1,
  display: "flex",
  alignItems: "stretch",
};

// Portrait (end-line) Slate box. The world rotates a quarter-turn so its bounding
// box becomes 10:16 (100x160); the content box matches that aspect and grows to
// the largest size the phone-portrait viewport allows, so the pitch fills the
// screen vertically instead of sitting in a small landscape-shaped band.
//
// The pitch is flex-centred by ROOT_STYLE. Because it is width-limited on phones
// its height can exceed the space between the raised stadium lights (top) and the
// bottom control bubbles, which previously pushed the top edge up into the light
// region on shorter viewports. Reserving a symmetric top+bottom band caps the
// height so the centred pitch always keeps clear breathing room above it (below
// the lights) and below it (above the controls) on every viewport, without ever
// shrinking the pitch on tall phones where it stays width-limited.
const PORTRAIT_FIT_RESERVE_PX = 76; // top (lights) + bottom (controls) clearance, each side
const PORTRAIT_CONTENT_MAX_HEIGHT_EXPR = `calc(${VIEWPORT_HEIGHT_EXPR} - ${PORTRAIT_FIT_RESERVE_PX * 2}px - env(safe-area-inset-top, 0px) - env(safe-area-inset-bottom, 0px))`;
const PORTRAIT_CONTENT_WIDTH_EXPR = `min(calc(${VIEWPORT_WIDTH_UNIT} - 8px - env(safe-area-inset-left, 0px) - env(safe-area-inset-right, 0px)), calc(${PORTRAIT_CONTENT_MAX_HEIGHT_EXPR} * 0.625), 900px)`;
const PORTRAIT_CONTENT_STYLE: CSSProperties = {
  width: PORTRAIT_CONTENT_WIDTH_EXPR,
  maxWidth: "calc(100vw - 8px)",
  aspectRatio: "10 / 16",
  maxHeight: PORTRAIT_CONTENT_MAX_HEIGHT_EXPR,
  boxSizing: "border-box",
  position: "relative",
  zIndex: 1,
  display: "flex",
  alignItems: "stretch",
  margin: "0 auto",
};

const WHITEBOARD_CONTENT_STYLE: CSSProperties = {
  width: "100%",
  maxWidth: `min(900px, calc((${VIEWPORT_HEIGHT_EXPR} - 16px) * 1.6))`,
  aspectRatio: "16 / 10",
  maxHeight: `calc(${VIEWPORT_HEIGHT_EXPR} - 16px)`,
  boxSizing: "border-box",
  position: "relative",
  zIndex: 1,
  display: "flex",
  alignItems: "stretch",
  margin: "0 auto",
};

const PITCH_STYLE: CSSProperties = {
  width: "100%",
  height: "100%",
  borderRadius: "12px",
  overflow: "hidden",
  boxShadow: "0 50px 110px rgba(0, 0, 0, 0.55), 0 18px 45px rgba(0, 0, 0, 0.35)",
  background: "#13221d",
};

const PITCH_WHITEBOARD_STYLE: CSSProperties = {
  ...PITCH_STYLE,
  background: "#f8f9fb",
  boxShadow: "0 40px 90px rgba(34, 42, 51, 0.22), 0 14px 30px rgba(45, 56, 68, 0.17)",
};

const PORTRAIT_INTERACTION_SHIELD_STYLE: CSSProperties = {
  position: "absolute",
  inset: 0,
  zIndex: 3,
  borderRadius: "12px",
  background: "rgba(6, 14, 20, 0.03)",
  pointerEvents: "auto",
  touchAction: "pan-x pan-y pinch-zoom",
};

const BUBBLE_BASE_STYLE: CSSProperties = {
  position: "fixed",
  width: "40px",
  height: "40px",
  borderRadius: "999px",
  display: "flex",
  alignItems: "center",
  justifyContent: "center",
  color: "rgba(255, 255, 255, 0.95)",
  fontFamily: "Inter, system-ui, sans-serif",
  fontSize: "10px",
  fontWeight: 600,
  letterSpacing: "0.3px",
  border: "1px solid rgba(255, 255, 255, 0.24)",
  background: "rgba(20, 25, 30, 0.65)",
  backdropFilter: "blur(12px)",
  WebkitBackdropFilter: "blur(12px)",
  boxShadow:
    "0 8px 20px rgba(0, 0, 0, 0.42), 0 0 12px rgba(255, 255, 255, 0.1), inset 0 1px 2px rgba(255, 255, 255, 0.22)",
  cursor: "pointer",
  zIndex: 20,
};

const LEFT_BUBBLE_STYLE: CSSProperties = {
  ...BUBBLE_BASE_STYLE,
  left: "max(12px, calc(env(safe-area-inset-left, 0px) + 10px))",
  bottom: "max(12px, calc(env(safe-area-inset-bottom, 0px) + 10px))",
};

const ACTIONS_BUBBLE_STYLE: CSSProperties = {
  ...BUBBLE_BASE_STYLE,
  left: "max(12px, calc(env(safe-area-inset-left, 0px) + 10px))",
  top: "50%",
  transform: "translateY(-50%)",
  background: "rgba(32, 40, 50, 0.74)",
  border: "1px solid rgba(233, 242, 255, 0.3)",
  boxShadow: "0 8px 18px rgba(0, 0, 0, 0.38), inset 0 1px 2px rgba(255, 255, 255, 0.2)",
  zIndex: 21,
};

const PORTRAIT_ACTIONS_BUBBLE_STYLE: CSSProperties = {
  ...ACTIONS_BUBBLE_STYLE,
  left: "50%",
  right: "auto",
  top: "auto",
  bottom: "max(12px, calc(env(safe-area-inset-bottom, 0px) + 10px))",
  transform: "translateX(-50%)",
};

const RIGHT_BUBBLE_STYLE: CSSProperties = {
  ...BUBBLE_BASE_STYLE,
  right: "max(12px, calc(env(safe-area-inset-right, 0px) + 10px))",
  bottom: "max(12px, calc(env(safe-area-inset-bottom, 0px) + 10px))",
};

const TOOL_BUBBLE_STYLE: CSSProperties = {
  ...RIGHT_BUBBLE_STYLE,
  width: "52px",
  height: "64px",
  borderRadius: "16px",
  background: "transparent",
  border: "none",
  backdropFilter: "none",
  WebkitBackdropFilter: "none",
  boxShadow: "0 4px 11px rgba(2, 8, 15, 0.24)",
};

const MOBILE_TOOLS_BUBBLE_STYLE: CSSProperties = {
  ...RIGHT_BUBBLE_STYLE,
  width: "52px",
  height: "64px",
  borderRadius: "16px",
  border: "none",
  background: "transparent",
  backdropFilter: "none",
  WebkitBackdropFilter: "none",
  boxShadow: "0 4px 11px rgba(2, 8, 15, 0.24)",
};

const POPOUT_BASE_STYLE: CSSProperties = {
  position: "fixed",
  display: "flex",
  flexDirection: "row",
  gap: "6px",
  padding: "6px",
  borderRadius: "14px",
  background: "rgba(10, 20, 25, 0.62)",
  border: "1px solid rgba(215, 228, 224, 0.18)",
  backdropFilter: "blur(10px)",
  WebkitBackdropFilter: "blur(10px)",
  boxShadow: "0 10px 24px rgba(0, 0, 0, 0.2)",
  zIndex: 19,
};

const CONTROLS_POPOUT_STYLE: CSSProperties = {
  ...POPOUT_BASE_STYLE,
  left: "50%",
  transform: "translateX(-50%)",
  bottom: "max(12px, calc(env(safe-area-inset-bottom, 0px) + 10px))",
  width: "fit-content",
  maxWidth: "calc(100vw - 128px)",
  overflowX: "auto",
  overflowY: "hidden",
  whiteSpace: "nowrap",
  flexWrap: "nowrap",
  background: "rgba(20, 16, 17, 0.58)",
  border: "1px solid rgba(238, 146, 146, 0.16)",
};

// Portrait variant of the Phases controls card. Bottom-anchored and centred, sized
// to a phone-portrait width (never the full viewport height), wrapping the
// controls into rows instead of a cramped horizontal scroll, and lifted clear of
// the bottom Phases/Tools bubbles. Respects the bottom + side safe-area insets.
const PORTRAIT_CONTROLS_POPOUT_STYLE: CSSProperties = {
  ...CONTROLS_POPOUT_STYLE,
  left: "50%",
  right: "auto",
  transform: "translateX(-50%)",
  bottom: "max(64px, calc(env(safe-area-inset-bottom, 0px) + 60px))",
  width: "min(calc(100vw - 24px), 420px)",
  maxWidth: "min(calc(100vw - 24px), 420px)",
  overflowX: "hidden",
  overflowY: "visible",
  whiteSpace: "normal",
  flexWrap: "wrap",
  justifyContent: "center",
  rowGap: "6px",
  columnGap: "6px",
};

const ACTIONS_POPOUT_STYLE: CSSProperties = {
  ...POPOUT_BASE_STYLE,
  left: "max(58px, calc(env(safe-area-inset-left, 0px) + 56px))",
  top: "50%",
  transform: "translateY(-50%)",
  flexDirection: "column",
  width: "128px",
  padding: "7px",
  gap: "5px",
  overflow: "hidden",
  // Safety net for short landscape phones: scroll rather than clip entries.
  maxHeight: "calc(100dvh - 12px)",
  overflowY: "auto",
  background: "rgba(22, 30, 38, 0.78)",
  border: "1px solid rgba(218, 232, 246, 0.24)",
  boxShadow: "0 10px 24px rgba(0, 0, 0, 0.36)",
  zIndex: 21,
};

const PORTRAIT_POPOUT_BASE_STYLE: CSSProperties = {
  left: "16px",
  right: "16px",
  top: "auto",
  bottom: "max(64px, calc(env(safe-area-inset-bottom, 0px) + 62px))",
  transform: "none",
  width: "calc(100vw - 32px)",
  maxWidth: "calc(100vw - 32px)",
  boxSizing: "border-box",
  overflowX: "hidden",
};

const PORTRAIT_ACTIONS_POPOUT_STYLE: CSSProperties = {
  ...ACTIONS_POPOUT_STYLE,
  ...PORTRAIT_POPOUT_BASE_STYLE,
  width: "calc(100vw - 32px)",
  maxWidth: "calc(100vw - 32px)",
};

// Tactical Sequence — approved coach-facing product identity for the
// existing Game Timing experience, and the route it already lives at
// (TacticalPlaySurface.tsx via VisionTacticsShell.tsx's resolveView —
// unchanged). Exported so the copy/route this menu entry uses is directly
// testable, the same way GAME_TIMING_DRAW_TOOL_ORDER etc. are elsewhere.
export const TACTICAL_SEQUENCE_ROUTE = "/vision-tactics/play";
export const TACTICAL_SEQUENCE_MENU_LABEL = "Tactical Sequence";
export const TACTICAL_SEQUENCE_MENU_SUBTITLE = "Build in-game movement and timing";

// One entry in the Menu popout needs a second, smaller line of supporting
// copy (the approved "Tactical Sequence" product copy) — every other entry
// here is a single fixed-height label, so this is a dedicated two-line
// variant of ACTIONS_MENU_BUTTON_STYLE rather than a change to it.
const ACTIONS_MENU_TWO_LINE_BUTTON_STYLE: CSSProperties = {
  ...ACTIONS_MENU_BUTTON_STYLE,
  height: "auto",
  minHeight: "30px",
  padding: "6px 9px",
  display: "grid",
  gap: "1px",
};
const ACTIONS_MENU_BUTTON_SUBTITLE_STYLE: CSSProperties = {
  display: "block",
  fontSize: "8.5px",
  fontWeight: 500,
  letterSpacing: "0.1px",
  opacity: 0.68,
};

/** The three independent dropdowns inside Player Tokens; only one is expanded at a time. */
type PlayerTokensSection = "style" | "size" | "tactical";

/**
 * The one Player Tokens selector, used unchanged on every Tactical Slate
 * surface: three collapsible dropdowns (all collapsed by default, one open at a
 * time) — Style (the five selectable styles), Size (Normal / Compact / Mini),
 * and, where supported, Tactical Player. Style and Size are saved with the
 * board and collapse after a pick; Tactical Player is a device preference and
 * stays open while its controls are adjusted. Collapsing never changes a setting.
 */
export function PlayerTokensSelector({
  style,
  size,
  open,
  onToggle,
  onStyleChange,
  onSizeChange,
  extra,
}: {
  style: TacticalPlayerTokenStyle;
  size: PlayerTokenSize;
  /**
   * Tactical Player dropdown (device preference, not a token style), rendered as the third dropdown of the open
   * Tokens menu. It receives the accordion state so only one dropdown is open at a time.
   */
  extra?: (accordion: { open: boolean; onToggle: () => void }) => ReactNode;
  open: boolean;
  onToggle: () => void;
  onStyleChange: (style: TacticalPlayerTokenStyle) => void;
  onSizeChange: (size: PlayerTokenSize) => void;
}) {
  const [section, setSection] = useState<PlayerTokensSection | null>(null);
  // Every dropdown starts collapsed each time Player Tokens is opened (settings live elsewhere and are untouched).
  useEffect(() => { if (!open) setSection(null); }, [open]);
  const toggleSection = (next: PlayerTokensSection) => setSection((current) => (current === next ? null : next));
  const sizeLabel = PLAYER_TOKEN_SIZE_CHOICES.find((choice) => choice.value === size)?.label ?? "";
  const styleLabel = TOKEN_STYLE_LABEL[style] ?? "";
  const optionStyle = (active: boolean): CSSProperties => ({
    ...(active ? TOKEN_STYLE_MENU_BUTTON_ACTIVE_STYLE : TOKEN_STYLE_MENU_BUTTON_STYLE),
    height: 32,
    touchAction: "manipulation",
  });
  return (
    <div style={TOKEN_STYLE_MENU_SECTION_STYLE}>
      <button
        type="button"
        className="control-button"
        style={PLAYER_TOKENS_MENU_TRIGGER_STYLE}
        aria-expanded={open}
        onClick={onToggle}
      >
        <span style={PLAYER_TOKENS_MENU_TRIGGER_TITLE_ROW_STYLE}>Player Tokens</span>
        <span style={PLAYER_TOKENS_MENU_TRIGGER_CURRENT_STYLE}>
          Current: {styleLabel} · {sizeLabel} {open ? "⌄" : "›"}
        </span>
      </button>
      {open ? (
        <div style={PLAYER_TOKENS_SUBMENU_STYLE}>
          <SlateMenuDropdown title="Style" current={styleLabel} open={section === "style"} onToggle={() => toggleSection("style")} dataAction="player-tokens-style">
            <div style={TOKEN_STYLE_MENU_ROW_STYLE} role="group" aria-label="Player token style">
              {TOKEN_STYLE_CHOICES.map((choice) => (
                <button
                  key={`token-style-${choice.value}`}
                  type="button"
                  className="control-button"
                  style={optionStyle(style === choice.value)}
                  aria-pressed={style === choice.value}
                  onClick={() => { onStyleChange(choice.value); setSection(null); }}
                >
                  {style === choice.value ? "✓ " : ""}
                  {choice.label}
                </button>
              ))}
            </div>
          </SlateMenuDropdown>
          <div style={PLAYER_TOKENS_SUBMENU_DIVIDER_STYLE} />
          <SlateMenuDropdown title="Size" current={sizeLabel} open={section === "size"} onToggle={() => toggleSection("size")} dataAction="player-tokens-size">
            <div style={TOKEN_STYLE_MENU_ROW_STYLE} role="group" aria-label="Player token size">
              {PLAYER_TOKEN_SIZE_CHOICES.map((choice) => (
                <button
                  key={`player-token-size-${choice.value}`}
                  type="button"
                  className="control-button"
                  style={optionStyle(size === choice.value)}
                  aria-pressed={size === choice.value}
                  onClick={() => { onSizeChange(choice.value); setSection(null); }}
                >
                  {size === choice.value ? "✓ " : ""}
                  {choice.label}
                </button>
              ))}
            </div>
          </SlateMenuDropdown>
          {extra ? (
            <>
              <div style={PLAYER_TOKENS_SUBMENU_DIVIDER_STYLE} />
              {extra({ open: section === "tactical", onToggle: () => toggleSection("tactical") })}
            </>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

function formatRecordTime(secs: number): string {
  const m = Math.floor(secs / 60);
  const s = secs % 60;
  return `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
}

// Activated when the page loads with ?diag in the URL.
// Entry points: /vision-board?diag  or  /vision-tactics/slate?diag
// Must be in the URL at initial page load (hard refresh) — cannot be added dynamically.
const IS_DIAG_PREVIEW =
  typeof window !== "undefined" &&
  new URLSearchParams(window.location.search).has("diag");
const DIAG_RS: Record<number, string> = {
  0: "HAVE_NOTHING", 1: "HAVE_METADATA", 2: "HAVE_CURRENT_DATA",
  3: "HAVE_FUTURE_DATA", 4: "HAVE_ENOUGH_DATA",
};
const DIAG_NS: Record<number, string> = {
  0: "EMPTY", 1: "IDLE", 2: "LOADING", 3: "LOADED_META", 4: "LOADED_DATA",
};

const QUICK_SHARE_POPOUT_STYLE: CSSProperties = {
  ...POPOUT_BASE_STYLE,
  left: "max(194px, calc(env(safe-area-inset-left, 0px) + 192px))",
  top: "50%",
  transform: "translateY(-50%)",
  flexDirection: "column",
  width: "188px",
  padding: "9px",
  gap: "7px",
  overflow: "hidden",
  background: "rgba(20, 28, 36, 0.82)",
  border: "1px solid rgba(212, 228, 244, 0.24)",
  boxShadow: "0 12px 26px rgba(0, 0, 0, 0.34)",
  zIndex: 22,
};

const PORTRAIT_QUICK_SHARE_POPOUT_STYLE: CSSProperties = {
  ...QUICK_SHARE_POPOUT_STYLE,
  ...PORTRAIT_POPOUT_BASE_STYLE,
  width: "calc(100vw - 32px)",
  maxWidth: "calc(100vw - 32px)",
  maxHeight: "min(58vh, 360px)",
  overflowY: "auto",
};

const QUICK_SHARE_TITLE_STYLE: CSSProperties = {
  margin: 0,
  color: "#eef7ff",
  fontFamily: "Inter, system-ui, sans-serif",
  fontSize: "11.5px",
  fontWeight: 700,
  letterSpacing: "0.14px",
};

const QUICK_SHARE_OPTION_BUTTON_STYLE: CSSProperties = {
  ...ACTIONS_MENU_BUTTON_STYLE,
  height: "40px",
  display: "flex",
  flexDirection: "column",
  alignItems: "flex-start",
  justifyContent: "center",
  gap: "2px",
  padding: "6px 9px",
  lineHeight: 1.1,
};

const QUICK_SHARE_OPTION_TITLE_STYLE: CSSProperties = {
  color: "#eef6ff",
  fontSize: "10px",
  fontWeight: 650,
  letterSpacing: "0.16px",
};

const QUICK_SHARE_OPTION_SUBTITLE_STYLE: CSSProperties = {
  color: "rgba(206, 222, 238, 0.9)",
  fontSize: "9px",
  fontWeight: 520,
  letterSpacing: "0.12px",
  lineHeight: 1.25,
};

const BG_PICKER_OVERLAY_STYLE: CSSProperties = {
  position: "fixed",
  inset: 0,
  display: "flex",
  alignItems: "center",
  justifyContent: "center",
  background: "rgba(0, 0, 0, 0.55)",
  backdropFilter: "blur(4px)",
  WebkitBackdropFilter: "blur(4px)",
  zIndex: 50,
};

const BG_PICKER_CARD_STYLE: CSSProperties = {
  display: "flex",
  flexDirection: "column",
  gap: "10px",
  padding: "20px 16px",
  borderRadius: "16px",
  background: "rgba(10, 20, 25, 0.92)",
  border: "1px solid rgba(215, 228, 224, 0.20)",
  backdropFilter: "blur(16px)",
  WebkitBackdropFilter: "blur(16px)",
  boxShadow: "0 12px 36px rgba(0, 0, 0, 0.5)",
  minWidth: "220px",
  maxWidth: "calc(100vw - 48px)",
};

const QUICK_SHARE_ONBOARDING_OVERLAY_STYLE: CSSProperties = {
  position: "fixed",
  inset: 0,
  display: "flex",
  alignItems: "center",
  justifyContent: "center",
  padding: "max(16px, calc(env(safe-area-inset-top, 0px) + 10px)) max(16px, calc(env(safe-area-inset-right, 0px) + 8px)) max(16px, calc(env(safe-area-inset-bottom, 0px) + 10px)) max(16px, calc(env(safe-area-inset-left, 0px) + 8px))",
  background: "rgba(5, 11, 17, 0.36)",
  transition: "opacity 180ms ease-out",
  zIndex: 22,
};

const QUICK_SHARE_ONBOARDING_CARD_STYLE: CSSProperties = {
  width: "min(420px, calc(100vw - 32px))",
  display: "flex",
  flexDirection: "column",
  gap: "9px",
  padding: "12px",
  borderRadius: "14px",
  border: "1px solid rgba(194, 216, 235, 0.28)",
  background: "rgba(11, 21, 29, 0.84)",
  backdropFilter: "blur(12px)",
  WebkitBackdropFilter: "blur(12px)",
  boxShadow: "0 16px 34px rgba(2, 8, 15, 0.34), inset 0 1px 0 rgba(255, 255, 255, 0.11)",
  transition: "transform 180ms ease-out, opacity 180ms ease-out",
  zIndex: 23,
};

const QUICK_SHARE_ONBOARDING_TITLE_STYLE: CSSProperties = {
  margin: 0,
  color: "#eff8ff",
  fontFamily: "Inter, system-ui, sans-serif",
  fontSize: "13px",
  fontWeight: 700,
  letterSpacing: "0.16px",
};

const QUICK_SHARE_ONBOARDING_BODY_STYLE: CSSProperties = {
  margin: 0,
  color: "rgba(220, 236, 247, 0.92)",
  fontFamily: "Inter, system-ui, sans-serif",
  fontSize: "10px",
  fontWeight: 520,
  lineHeight: 1.4,
};

const QUICK_SHARE_ONBOARDING_BUTTON_STYLE: CSSProperties = {
  ...ACTIONS_MENU_BUTTON_STYLE,
  height: "34px",
  textAlign: "center",
  fontSize: "10.5px",
  fontWeight: 650,
  justifyContent: "center",
};

const QUICK_SHARE_ONBOARDING_STORAGE_KEY = "flowlabs_quick_share_onboarding_seen";

function safeReadLocalStorageFlag(key: string): boolean {
  if (typeof window === "undefined") return false;
  try {
    return window.localStorage.getItem(key) === "true";
  } catch (error) {
    console.warn("[quickboard-storage] Could not read localStorage flag", { key, error });
    return false;
  }
}

function safeWriteLocalStorageFlag(key: string, value: boolean): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(key, value ? "true" : "false");
  } catch (error) {
    console.warn("[quickboard-storage] Could not write localStorage flag", { key, error });
  }
}

function cloneBoardStateForDraft(state: QuickBoardBoardState): QuickBoardBoardState {
  if (typeof structuredClone === "function") {
    return structuredClone(state);
  }
  return JSON.parse(JSON.stringify(state)) as QuickBoardBoardState;
}

// Exported for tests: the draft/dirty signature must ignore presentation-only
// fields such as `viewport` (host size), so Full View never dirties a board.
export function serializeBoardState(state: QuickBoardBoardState | null): string | null {
  if (!state) return null;
  const recoverableState: QuickBoardBoardState = {
    players: Array.isArray(state.players) ? state.players : [],
    items: Array.isArray(state.items) ? state.items : [],
    drawings: Array.isArray(state.drawings) ? state.drawings : [],
    phases: Array.isArray(state.phases) ? state.phases : [],
    movementPaths: Array.isArray(state.movementPaths) ? state.movementPaths : [],
    ...(state.routes !== undefined ? { routes: state.routes } : {}),
    ...(state.kits !== undefined ? { kits: state.kits } : {}),
    ...(state.teamKits !== undefined ? { teamKits: state.teamKits } : {}),
    ...(state.teamState !== undefined ? { teamState: state.teamState } : {}),
    ...(state.startSnapshot !== undefined ? { startSnapshot: state.startSnapshot } : {}),
    ...(state.backgroundImage !== undefined ? { backgroundImage: state.backgroundImage } : {}),
    // Training only — Pitch/Whiteboard states never carry it, so their signatures are unchanged.
    ...(state.playerPresentation !== undefined ? { playerPresentation: state.playerPresentation } : {}),
    ...(state.playerTokenStyle !== undefined ? { playerTokenStyle: state.playerTokenStyle } : {}),
  };
  try {
    return JSON.stringify(recoverableState);
  } catch {
    return null;
  }
}

const MY_BOARDS_POPOUT_STYLE: CSSProperties = {
  ...POPOUT_BASE_STYLE,
  left: "max(194px, calc(env(safe-area-inset-left, 0px) + 192px))",
  top: "50%",
  transform: "translateY(-50%)",
  flexDirection: "column",
  width: "min(240px, calc(100vw - 24px))",
  maxHeight: "min(66vh, 430px)",
  padding: "8px",
  gap: "6px",
  overflowY: "auto",
  overflowX: "hidden",
  background: "rgba(20, 28, 36, 0.86)",
  border: "1px solid rgba(212, 228, 244, 0.24)",
  boxShadow: "0 12px 26px rgba(0, 0, 0, 0.34)",
  zIndex: 22,
};

const PORTRAIT_MY_BOARDS_POPOUT_STYLE: CSSProperties = {
  ...MY_BOARDS_POPOUT_STYLE,
  ...PORTRAIT_POPOUT_BASE_STYLE,
  width: "calc(100vw - 32px)",
  maxWidth: "calc(100vw - 32px)",
  maxHeight: "min(60vh, 430px)",
};

const MY_BOARDS_HEADER_STYLE: CSSProperties = {
  display: "flex",
  alignItems: "center",
  justifyContent: "space-between",
  gap: "6px",
};

const MY_BOARDS_TITLE_STYLE: CSSProperties = {
  margin: 0,
  color: "#eef7ff",
  fontFamily: "Inter, system-ui, sans-serif",
  fontSize: "11.5px",
  fontWeight: 700,
  letterSpacing: "0.14px",
};

const MY_BOARDS_SAVE_BUTTON_STYLE: CSSProperties = {
  ...ACTIONS_MENU_BUTTON_STYLE,
  width: "fit-content",
  height: "28px",
  padding: "0 8px",
  textAlign: "center",
  fontSize: "9.5px",
  lineHeight: 1,
};

const MY_BOARDS_CARD_STYLE: CSSProperties = {
  borderRadius: "10px",
  border: "1px solid rgba(183, 207, 230, 0.2)",
  background: "rgba(13, 22, 30, 0.72)",
  padding: "7px",
  display: "grid",
  gap: "5px",
};

const MY_BOARDS_THUMBNAIL_STYLE: CSSProperties = {
  width: "100%",
  height: "80px",
  borderRadius: "8px",
  objectFit: "cover",
  border: "1px solid rgba(176, 203, 228, 0.22)",
  background: "rgba(17, 32, 42, 0.86)",
};

const MY_BOARDS_META_STYLE: CSSProperties = {
  margin: 0,
  color: "rgba(214, 230, 244, 0.94)",
  fontSize: "10px",
  fontWeight: 620,
  fontFamily: "Inter, system-ui, sans-serif",
};

const MY_BOARDS_TIMESTAMP_STYLE: CSSProperties = {
  margin: 0,
  color: "rgba(184, 206, 224, 0.86)",
  fontSize: "9px",
  fontFamily: "Inter, system-ui, sans-serif",
};

const MY_BOARDS_ACTION_ROW_STYLE: CSSProperties = {
  display: "grid",
  gridTemplateColumns: "repeat(4, minmax(0, 1fr))",
  gap: "4px",
};

const MY_BOARDS_ACTION_BUTTON_STYLE: CSSProperties = {
  ...ACTIONS_MENU_BUTTON_STYLE,
  height: "26px",
  minWidth: 0,
  fontSize: "9px",
  textAlign: "center",
  justifyContent: "center",
  padding: "0 2px",
};

const MY_BOARDS_EMPTY_STYLE: CSSProperties = {
  margin: 0,
  color: "rgba(188, 210, 228, 0.86)",
  fontFamily: "Inter, system-ui, sans-serif",
  fontSize: "9.5px",
  lineHeight: 1.35,
  textAlign: "center",
  padding: "8px 4px",
};

const COACH_HUB_PANEL_STYLE: CSSProperties = {
  ...POPOUT_BASE_STYLE,
  display: "flex",
  flexDirection: "column",
  gap: "4px",
  width: "clamp(112px, 13vw, 148px)",
  maxWidth: "calc(100dvw - env(safe-area-inset-left, 0px) - env(safe-area-inset-right, 0px) - 12px)",
  maxHeight: "min(54vh, calc(100dvh - env(safe-area-inset-top, 0px) - env(safe-area-inset-bottom, 0px) - 72px))",
  overflowY: "auto",
  overflowX: "hidden",
  right: "max(10px, calc(env(safe-area-inset-right, 0px) + 8px))",
  bottom: "max(60px, calc(env(safe-area-inset-bottom, 0px) + 58px))",
  padding: "5px",
  background: "rgba(9, 17, 24, 0.68)",
  border: "1px solid rgba(165, 194, 220, 0.2)",
  backdropFilter: "blur(10px)",
  WebkitBackdropFilter: "blur(10px)",
  boxShadow: "0 8px 18px rgba(2, 8, 15, 0.26)",
  zIndex: 20,
};

const MOBILE_COACH_HUB_OVERLAY_STYLE: CSSProperties = {
  position: "fixed",
  inset: 0,
  display: "flex",
  justifyContent: "flex-end",
  alignItems: "flex-end",
  padding:
    "max(8px, calc(env(safe-area-inset-top, 0px) + 4px)) max(10px, calc(env(safe-area-inset-right, 0px) + 10px)) max(8px, calc(env(safe-area-inset-bottom, 0px) + 8px)) max(10px, calc(env(safe-area-inset-left, 0px) + 10px))",
  background: "rgba(5, 11, 17, 0.08)",
  zIndex: 24,
};

const TOOLS_PORTAL_BACKDROP_STYLE: CSSProperties = {
  position: "fixed",
  inset: 0,
  background: "transparent",
  pointerEvents: "auto",
  zIndex: 24,
};

const MOBILE_COACH_HUB_PANEL_STYLE: CSSProperties = {
  width: "min(52vw, 320px)",
  maxWidth: "calc(100dvw - env(safe-area-inset-left, 0px) - env(safe-area-inset-right, 0px) - 20px)",
  maxHeight: "min(58dvh, calc(100dvh - env(safe-area-inset-top, 0px) - env(safe-area-inset-bottom, 0px) - 18px))",
  overflow: "hidden",
  overscrollBehavior: "contain",
  display: "flex",
  flexDirection: "column",
  gap: "4px",
  padding: "6px",
  borderRadius: "11px",
  border: "1px solid rgba(140, 171, 159, 0.26)",
  background: "linear-gradient(180deg, rgba(12, 22, 24, 0.82) 0%, rgba(9, 16, 19, 0.88) 100%)",
  boxShadow: "inset 0 1px 0 rgba(255, 255, 255, 0.04), 0 10px 22px rgba(0, 0, 0, 0.26)",
  backdropFilter: "blur(8px)",
  WebkitBackdropFilter: "blur(8px)",
};

const MOBILE_COACH_HUB_HEADER_STYLE: CSSProperties = {
  display: "flex",
  alignItems: "center",
  justifyContent: "space-between",
  gap: "4px",
  paddingBottom: "2px",
  borderBottom: "1px solid rgba(135, 162, 151, 0.14)",
};

const MOBILE_COACH_HUB_TITLE_STYLE: CSSProperties = {
  margin: 0,
  color: "#ecf6ef",
  fontSize: "10.5px",
  fontWeight: 700,
  letterSpacing: "0.12px",
  fontFamily: "Inter, system-ui, sans-serif",
};

const MOBILE_COACH_HUB_CLOSE_STYLE: CSSProperties = {
  ...ACTIONS_MENU_BUTTON_STYLE,
  width: "fit-content",
  minWidth: "46px",
  height: "22px",
  fontSize: "8.5px",
  fontWeight: 620,
  textAlign: "center",
  justifyContent: "center",
  borderRadius: "8px",
  border: "1px solid rgba(142, 169, 155, 0.26)",
  background: "rgba(13, 22, 25, 0.8)",
};

const MOBILE_COACH_HUB_BODY_STYLE: CSSProperties = {
  display: "flex",
  flexDirection: "column",
  gap: "4px",
  flex: "1 1 auto",
  minHeight: 0,
  overflowY: "auto",
  overflowX: "hidden",
  overscrollBehavior: "contain",
  paddingRight: "1px",
};

const IPHONE_LANDSCAPE_TOOLS_OVERLAY_STYLE: CSSProperties = {
  ...MOBILE_COACH_HUB_OVERLAY_STYLE,
  justifyContent: "flex-end",
  alignItems: "flex-end",
};

const IPHONE_LANDSCAPE_TOOLS_PANEL_STYLE: CSSProperties = {
  position: "relative",
  left: "auto",
  right: "auto",
  top: "auto",
  bottom: "auto",
  width: "min(320px, calc(100dvw - env(safe-area-inset-left, 0px) - env(safe-area-inset-right, 0px) - 20px))",
  maxWidth: "calc(100dvw - env(safe-area-inset-left, 0px) - env(safe-area-inset-right, 0px) - 20px)",
  maxHeight: "min(58dvh, calc(100dvh - env(safe-area-inset-top, 0px) - env(safe-area-inset-bottom, 0px) - 18px))",
  height: "auto",
  overflow: "hidden",
  boxSizing: "border-box",
};

const IPHONE_LANDSCAPE_TOOLS_BODY_STYLE: CSSProperties = {
  ...MOBILE_COACH_HUB_BODY_STYLE,
  maxHeight: "100%",
};

const COACH_HUB_SECTION_STYLE: CSSProperties = {
  display: "flex",
  flexDirection: "column",
  gap: "2px",
};

const COACH_HUB_SECTION_TITLE_STYLE: CSSProperties = {
  margin: 0,
  color: "#d7e8f5",
  fontSize: "8.5px",
  fontWeight: 700,
  letterSpacing: "0.12px",
  textTransform: "uppercase",
  fontFamily: "Inter, system-ui, sans-serif",
};

const COACH_HUB_TOOL_GRID_STYLE: CSSProperties = {
  display: "grid",
  gridTemplateColumns: "repeat(3, minmax(0, 1fr))",
  gap: "3px",
};

const COACH_HUB_TOOL_BUTTON_STYLE: CSSProperties = {
  height: "30px",
  minWidth: "100%",
  borderRadius: "7px",
  fontSize: "9.5px",
  fontWeight: 600,
  fontFamily: "Inter, system-ui, sans-serif",
  letterSpacing: "0.1px",
  lineHeight: 1,
  whiteSpace: "nowrap",
  overflow: "hidden",
  textOverflow: "ellipsis",
  padding: "0 2px",
  cursor: "pointer",
  border: "1px solid rgba(121, 171, 208, 0.24)",
  background: "rgba(17, 30, 40, 0.56)",
  color: "#dbecfa",
};

const COACH_HUB_TOOL_BUTTON_ACTIVE_STYLE: CSSProperties = {
  ...COACH_HUB_TOOL_BUTTON_STYLE,
  border: "1px solid rgba(125, 211, 252, 0.68)",
  background: "rgba(38, 72, 102, 0.68)",
  color: "#f7fcff",
};

// One row for the whole Draw palette (six colours incl. Green).
const COACH_HUB_COLOR_GRID_STYLE: CSSProperties = {
  display: "grid",
  gridTemplateColumns: `repeat(${TACTICAL_SLATE_PEN_COLOR_CHOICES.length}, minmax(0, 1fr))`,
  gap: "2px",
  // Room for the 2px selected ring at the row's ends (the panel clips its content).
  padding: "3px",
};

const COACH_HUB_COLOR_BUTTON_STYLE: CSSProperties = {
  width: "100%",
  height: "20px",
  borderRadius: "999px",
  border: "1px solid rgba(147, 173, 196, 0.28)",
  background: "rgba(15, 25, 36, 0.58)",
  display: "inline-flex",
  alignItems: "center",
  justifyContent: "center",
  cursor: "pointer",
  padding: 0,
};

const COACH_HUB_COLOR_SWATCH_STYLE: CSSProperties = {
  width: "12px",
  height: "12px",
  borderRadius: "999px",
  border: "1px solid rgba(255, 255, 255, 0.44)",
};

const COACH_HUB_ACTION_GRID_STYLE: CSSProperties = {
  display: "grid",
  gridTemplateColumns: "repeat(2, minmax(0, 1fr))",
  gap: "3px",
};

const COACH_HUB_ACTION_BUTTON_STYLE: CSSProperties = {
  ...COACH_HUB_TOOL_BUTTON_STYLE,
  minWidth: 0,
};

const COACH_HUB_TAB_GRID_STYLE: CSSProperties = {
  display: "grid",
  gridTemplateColumns: "repeat(2, minmax(0, 1fr))",
  gap: "3px",
};

const COACH_HUB_TAB_BUTTON_STYLE: CSSProperties = {
  ...COACH_HUB_TOOL_BUTTON_STYLE,
  height: "26px",
  fontSize: "9px",
  letterSpacing: "0.12px",
};

const COACH_HUB_TAB_BUTTON_ACTIVE_STYLE: CSSProperties = {
  ...COACH_HUB_TAB_BUTTON_STYLE,
  border: "1px solid rgba(125, 211, 252, 0.68)",
  background: "rgba(38, 72, 102, 0.72)",
  color: "#f7fcff",
};

// Mobile portrait Tools panel (real phone in the default, non-rotated-landscape
// hold). COACH_HUB_PANEL_STYLE above is a desktop sidebar sized with
// `clamp(112px, 13vw, 148px)` — on any phone-width viewport 13vw is far below
// 112px, so it always clamps to the ~112-148px floor no matter how wide the
// phone actually is. These styles give the panel real, viewport-relative room
// instead, matching the pattern MOBILE_COACH_HUB_PANEL_STYLE already uses for
// the landscape-compact case. max-height is intentionally left off the panel
// style (set via the .mobile-portrait-tools-panel CSS class instead) so a
// plain vh value can act as a fallback for browsers without dvh support.
const MOBILE_PORTRAIT_COACH_HUB_PANEL_STYLE: CSSProperties = {
  position: "fixed",
  right: "max(10px, calc(env(safe-area-inset-right, 0px) + 8px))",
  bottom: "max(60px, calc(env(safe-area-inset-bottom, 0px) + 58px))",
  width: "min(92vw, 360px)",
  maxWidth: "calc(100dvw - env(safe-area-inset-left, 0px) - env(safe-area-inset-right, 0px) - 16px)",
  overflowY: "auto",
  overflowX: "hidden",
  overscrollBehavior: "contain",
  display: "flex",
  flexDirection: "column",
  gap: "6px",
  padding: "10px",
  borderRadius: "14px",
  border: "1px solid rgba(140, 171, 159, 0.26)",
  background: "linear-gradient(180deg, rgba(12, 22, 24, 0.92) 0%, rgba(9, 16, 19, 0.95) 100%)",
  boxShadow: "inset 0 1px 0 rgba(255, 255, 255, 0.04), 0 10px 24px rgba(0, 0, 0, 0.32)",
  backdropFilter: "blur(10px)",
  WebkitBackdropFilter: "blur(10px)",
  zIndex: 20,
};

const MOBILE_PORTRAIT_SECTION_TITLE_STYLE: CSSProperties = {
  ...COACH_HUB_SECTION_TITLE_STYLE,
  fontSize: "10px",
  letterSpacing: "0.16px",
};

const MOBILE_PORTRAIT_TAB_GRID_STYLE: CSSProperties = {
  display: "grid",
  gridTemplateColumns: "repeat(4, minmax(0, 1fr))",
  gap: "6px",
};

const MOBILE_PORTRAIT_TAB_BUTTON_STYLE: CSSProperties = {
  height: "42px",
  minWidth: 0,
  width: "100%",
  maxWidth: "100%",
  borderRadius: "10px",
  fontSize: "11px",
  fontWeight: 600,
  fontFamily: "Inter, system-ui, sans-serif",
  letterSpacing: "0.1px",
  padding: "0 4px",
  cursor: "pointer",
  border: "1px solid rgba(121, 171, 208, 0.24)",
  background: "rgba(17, 30, 40, 0.56)",
  color: "#dbecfa",
};

const MOBILE_PORTRAIT_TAB_BUTTON_ACTIVE_STYLE: CSSProperties = {
  ...MOBILE_PORTRAIT_TAB_BUTTON_STYLE,
  border: "1px solid rgba(125, 211, 252, 0.68)",
  background: "rgba(38, 72, 102, 0.72)",
  color: "#f7fcff",
};

// No gridTemplateColumns here on purpose — the 3-col / 2-col switch is done in
// CSS (see .mobile-portrait-tool-grid in STADIUM_FLOODLIGHT_CSS) via a media
// query on the real viewport width, so it stays correct on resize/rotation
// without an extra layer of JS state.
const MOBILE_PORTRAIT_TOOL_GRID_STYLE: CSSProperties = {
  display: "grid",
  gap: "8px",
};

const MOBILE_PORTRAIT_TOOL_BUTTON_STYLE: CSSProperties = {
  minHeight: "44px",
  height: "auto",
  minWidth: 0,
  width: "100%",
  maxWidth: "100%",
  borderRadius: "10px",
  fontSize: "12px",
  fontWeight: 600,
  fontFamily: "Inter, system-ui, sans-serif",
  letterSpacing: "0.1px",
  lineHeight: 1.15,
  whiteSpace: "normal",
  padding: "6px 6px",
  display: "flex",
  alignItems: "center",
  justifyContent: "center",
  textAlign: "center",
  cursor: "pointer",
  border: "1px solid rgba(121, 171, 208, 0.24)",
  background: "rgba(17, 30, 40, 0.56)",
  color: "#dbecfa",
};

const MOBILE_PORTRAIT_TOOL_BUTTON_ACTIVE_STYLE: CSSProperties = {
  ...MOBILE_PORTRAIT_TOOL_BUTTON_STYLE,
  border: "1px solid rgba(125, 211, 252, 0.68)",
  background: "rgba(38, 72, 102, 0.68)",
  color: "#f7fcff",
};

// Six colours in one row down to a 320px phone: a tighter gap keeps every
// button at least 44px wide and 44px tall, with a ~30px visible swatch.
const MOBILE_PORTRAIT_COLOR_GRID_STYLE: CSSProperties = {
  display: "grid",
  gridTemplateColumns: `repeat(${TACTICAL_SLATE_PEN_COLOR_CHOICES.length}, minmax(0, 1fr))`,
  gap: "4px",
};

const MOBILE_PORTRAIT_COLOR_BUTTON_STYLE: CSSProperties = {
  width: "100%",
  height: "44px",
  borderRadius: "999px",
  border: "1px solid rgba(147, 173, 196, 0.28)",
  background: "rgba(15, 25, 36, 0.58)",
  display: "inline-flex",
  alignItems: "center",
  justifyContent: "center",
  cursor: "pointer",
  padding: 0,
};

const MOBILE_PORTRAIT_COLOR_SWATCH_STYLE: CSSProperties = {
  width: "28px",
  height: "28px",
  borderRadius: "999px",
  border: "1px solid rgba(255, 255, 255, 0.44)",
};

const MOBILE_PORTRAIT_ACTION_GRID_STYLE: CSSProperties = {
  display: "grid",
  gridTemplateColumns: "repeat(2, minmax(0, 1fr))",
  gap: "8px",
};

const MOBILE_PORTRAIT_ACTION_BUTTON_STYLE: CSSProperties = {
  ...MOBILE_PORTRAIT_TOOL_BUTTON_STYLE,
  minHeight: "42px",
};

const CONTROL_BUTTON_STYLE: CSSProperties = {
  height: "34px",
  minWidth: "78px",
  borderRadius: "10px",
  border: "1px solid rgba(255, 255, 255, 0.25)",
  background: "rgba(20, 25, 30, 0.65)",
  color: "rgba(255, 255, 255, 0.95)",
  fontFamily: "Inter, system-ui, sans-serif",
  fontSize: "11px",
  fontWeight: 600,
  letterSpacing: "0.3px",
  padding: "0 10px",
  cursor: "pointer",
  backdropFilter: "blur(12px)",
  WebkitBackdropFilter: "blur(12px)",
  boxShadow:
    "0 6px 20px rgba(0, 0, 0, 0.45), 0 0 18px rgba(255, 255, 255, 0.12), inset 0 1px 2px rgba(255, 255, 255, 0.25)",
  flex: "0 0 auto",
};

const DISABLED_CONTROL_BUTTON_STYLE: CSSProperties = {
  ...CONTROL_BUTTON_STYLE,
  opacity: 0.45,
  boxShadow: "inset 0 1px 1px rgba(255, 255, 255, 0.08)",
  cursor: "not-allowed",
};

const SET_START_BUTTON_STYLE: CSSProperties = {
  ...CONTROL_BUTTON_STYLE,
  boxShadow:
    "0 6px 20px rgba(0, 0, 0, 0.45), 0 0 20px rgba(255, 255, 255, 0.2), inset 0 1px 2px rgba(255, 255, 255, 0.25)",
};

const ADD_PHASE_BUTTON_STYLE: CSSProperties = {
  ...CONTROL_BUTTON_STYLE,
  border: "1px solid rgba(59, 130, 246, 0.6)",
  boxShadow:
    "0 6px 20px rgba(0, 0, 0, 0.45), 0 0 18px rgba(59, 130, 246, 0.35), inset 0 1px 2px rgba(255, 255, 255, 0.25)",
};

const PLAY_BUTTON_STYLE: CSSProperties = {
  ...CONTROL_BUTTON_STYLE,
  border: "1px solid rgba(34, 197, 94, 0.6)",
  boxShadow:
    "0 6px 20px rgba(0, 0, 0, 0.45), 0 0 18px rgba(34, 197, 94, 0.35), inset 0 1px 2px rgba(255, 255, 255, 0.25)",
};

const PAUSE_BUTTON_STYLE: CSSProperties = {
  ...CONTROL_BUTTON_STYLE,
  border: "1px solid rgba(245, 158, 11, 0.62)",
  boxShadow:
    "0 6px 20px rgba(0, 0, 0, 0.45), 0 0 18px rgba(245, 158, 11, 0.32), inset 0 1px 2px rgba(255, 255, 255, 0.25)",
};

const RESET_BUTTON_STYLE: CSSProperties = {
  ...CONTROL_BUTTON_STYLE,
  border: "1px solid rgba(239, 68, 68, 0.6)",
  boxShadow:
    "0 6px 20px rgba(0, 0, 0, 0.45), 0 0 18px rgba(239, 68, 68, 0.35), inset 0 1px 2px rgba(255, 255, 255, 0.25)",
};

const SHAPE_LOCK_BUTTON_STYLE: CSSProperties = {
  ...CONTROL_BUTTON_STYLE,
  border: "1px solid rgba(148, 163, 184, 0.6)",
  boxShadow:
    "0 6px 20px rgba(0, 0, 0, 0.45), 0 0 18px rgba(148, 163, 184, 0.28), inset 0 1px 2px rgba(255, 255, 255, 0.25)",
};

const UNDO_PHASE_BUTTON_STYLE: CSSProperties = {
  ...CONTROL_BUTTON_STYLE,
  border: "1px solid rgba(168, 85, 247, 0.6)",
  boxShadow:
    "0 6px 20px rgba(0, 0, 0, 0.45), 0 0 18px rgba(168, 85, 247, 0.35), inset 0 1px 2px rgba(255, 255, 255, 0.25)",
};

const PLAYBACK_SPEED_BAR_STYLE: CSSProperties = {
  display: "grid",
  gridTemplateColumns: "auto 56px auto",
  alignItems: "center",
  gap: "5px",
  minWidth: "116px",
  height: "30px",
  padding: "0 7px",
  borderRadius: "999px",
  border: "1px solid rgba(211, 224, 217, 0.32)",
  background: "rgba(10, 20, 16, 0.72)",
  backdropFilter: "blur(12px)",
  WebkitBackdropFilter: "blur(12px)",
  boxShadow: "inset 0 1px 0 rgba(255, 255, 255, 0.16), 0 7px 20px rgba(0, 0, 0, 0.35)",
  flex: "0 0 auto",
};

const PLAYBACK_SPEED_LABEL_STYLE: CSSProperties = {
  color: "rgba(230, 238, 233, 0.62)",
  fontFamily: "Inter, system-ui, sans-serif",
  fontSize: "8px",
  fontWeight: 620,
  letterSpacing: "0.22px",
};

const PLAYBACK_SPEED_VALUE_STYLE: CSSProperties = {
  color: "#eef7f1",
  fontFamily: "Inter, system-ui, sans-serif",
  fontSize: "9px",
  fontWeight: 700,
  letterSpacing: "0.14px",
  textAlign: "right",
};

const PLAYBACK_SPEED_SLIDER_STYLE: CSSProperties = {
  width: "100%",
  minWidth: 0,
};

const MOVEMENT_MODE_CONTROLS_WRAP_STYLE: CSSProperties = {
  position: "fixed",
  left: "50%",
  transform: "translateX(-50%)",
  bottom: "max(54px, calc(env(safe-area-inset-bottom, 0px) + 52px))",
  display: "flex",
  flexDirection: "column",
  alignItems: "center",
  gap: "6px",
  zIndex: 20,
};

const MOVEMENT_MODE_PILL_STYLE: CSSProperties = {
  display: "inline-flex",
  alignItems: "center",
  gap: "4px",
  padding: "4px",
  borderRadius: "999px",
  border: "1px solid rgba(220, 236, 228, 0.26)",
  background: "rgba(9, 22, 18, 0.52)",
  backdropFilter: "blur(14px)",
  WebkitBackdropFilter: "blur(14px)",
  boxShadow: "0 12px 26px rgba(1, 7, 4, 0.42), inset 0 1px 0 rgba(255, 255, 255, 0.2)",
};

const MOVEMENT_MODE_PILL_BUTTON_STYLE: CSSProperties = {
  minWidth: "58px",
  height: "42px",
  borderRadius: "999px",
  border: "1px solid rgba(212, 229, 222, 0.26)",
  background: "rgba(14, 30, 24, 0.66)",
  color: "rgba(230, 244, 236, 0.9)",
  fontFamily: "Inter, system-ui, sans-serif",
  fontSize: "10.5px",
  fontWeight: 640,
  letterSpacing: "0.2px",
  padding: "0 11px",
  cursor: "pointer",
  boxShadow: "inset 0 1px 0 rgba(255, 255, 255, 0.14)",
};

const MOVEMENT_MODE_PILL_BUTTON_ACTIVE_STYLE: CSSProperties = {
  ...MOVEMENT_MODE_PILL_BUTTON_STYLE,
  border: "1px solid rgba(124, 255, 114, 0.56)",
  background: "linear-gradient(180deg, rgba(34, 112, 66, 0.82) 0%, rgba(14, 42, 27, 0.94) 100%)",
  color: "#f4fff6",
  boxShadow: "0 0 0 1px rgba(124, 255, 114, 0.22), inset 0 1px 0 rgba(255, 255, 255, 0.2)",
};

const MOVEMENT_MODE_PILL_BUTTON_DISABLED_STYLE: CSSProperties = {
  opacity: 0.46,
  cursor: "not-allowed",
};

const BALL_POPUP_STYLE: CSSProperties = {
  ...POPOUT_BASE_STYLE,
  left: "50%",
  transform: "translateX(-50%)",
  bottom: "max(100px, calc(env(safe-area-inset-bottom, 0px) + 98px))",
  flexDirection: "row",
  gap: "4px",
  padding: "4px",
  borderRadius: "999px",
  border: "1px solid rgba(220, 236, 228, 0.26)",
  background: "rgba(9, 22, 18, 0.72)",
  boxShadow: "0 12px 26px rgba(1, 7, 4, 0.42), inset 0 1px 0 rgba(255, 255, 255, 0.16)",
  zIndex: 20,
};

// Portrait control stack. The portrait controls card (bottom ~64px, cleared of
// the corner Phases/Tools bubbles) wraps to multiple rows, so the movement-mode
// pills and the ball-type popup are lifted above it to preserve the same
// bottom-up ordering the landscape stack uses (card -> pills -> ball popup).
const PORTRAIT_MOVEMENT_MODE_CONTROLS_WRAP_STYLE: CSSProperties = {
  ...MOVEMENT_MODE_CONTROLS_WRAP_STYLE,
  bottom: "max(196px, calc(env(safe-area-inset-bottom, 0px) + 194px))",
};
const PORTRAIT_BALL_POPUP_STYLE: CSSProperties = {
  ...BALL_POPUP_STYLE,
  bottom: "max(250px, calc(env(safe-area-inset-bottom, 0px) + 248px))",
};

const SHARE_TIP_TOAST_STYLE: CSSProperties = {
  position: "fixed",
  left: "max(62px, calc(env(safe-area-inset-left, 0px) + 60px))",
  top: "calc(50% + 98px)",
  width: "min(286px, calc(100vw - 72px))",
  display: "flex",
  flexDirection: "column",
  gap: "6px",
  padding: "9px 10px",
  borderRadius: "12px",
  border: "1px solid rgba(191, 214, 235, 0.26)",
  background: "rgba(12, 22, 29, 0.84)",
  backdropFilter: "blur(12px)",
  WebkitBackdropFilter: "blur(12px)",
  boxShadow: "0 12px 26px rgba(2, 8, 15, 0.34), inset 0 1px 0 rgba(255, 255, 255, 0.1)",
  zIndex: 23,
  pointerEvents: "none",
};

const SHARE_TIP_TEXT_STYLE: CSSProperties = {
  margin: 0,
  color: "#e5f2ff",
  fontSize: "10.5px",
  fontWeight: 600,
  letterSpacing: "0.14px",
  lineHeight: 1.35,
  whiteSpace: "pre-line",
  fontFamily: "Inter, system-ui, sans-serif",
};

const HOME_MENU_ICON_BUTTON_STYLE: CSSProperties = {
  width: "34px",
  height: "34px",
  borderRadius: "10px",
  border: "1px solid rgba(120, 168, 143, 0.34)",
  background: "rgba(13, 35, 23, 0.72)",
  color: "#f1f7f0",
  fontSize: "16px",
  lineHeight: 1,
  display: "inline-flex",
  alignItems: "center",
  justifyContent: "center",
  padding: 0,
  cursor: "pointer",
  backdropFilter: "blur(10px)",
  WebkitBackdropFilter: "blur(10px)",
  boxShadow: "inset 0 1px 0 rgba(255,255,255,0.06)",
};

const WHITEBOARD_TOOLS_BUTTON_STYLE: CSSProperties = {
  ...COACH_HUB_TOOL_BUTTON_STYLE,
  minWidth: 0,
  fontWeight: 600,
};

const WHITEBOARD_TOOLS_BUTTON_ACTIVE_STYLE: CSSProperties = {
  ...WHITEBOARD_TOOLS_BUTTON_STYLE,
  border: "1px solid rgba(125, 211, 252, 0.66)",
  background: "rgba(38, 72, 102, 0.72)",
  color: "#f8fcff",
};

export const PHASES_CHIP_STYLE: CSSProperties = {
  position: "fixed",
  left: "max(12px, calc(env(safe-area-inset-left, 0px) + 10px))",
  top: "max(12px, calc(env(safe-area-inset-top, 0px) + 10px))",
  height: "32px",
  borderRadius: "10px",
  border: "1px solid rgba(226, 236, 232, 0.22)",
  background: "rgba(10, 19, 20, 0.56)",
  color: "#dce9e4",
  fontFamily: "Inter, system-ui, sans-serif",
  fontSize: "10.5px",
  fontWeight: 560,
  padding: "0 10px",
  cursor: "pointer",
  backdropFilter: "blur(10px)",
  WebkitBackdropFilter: "blur(10px)",
  zIndex: 20,
};

const SHAPE_LOCK_PANEL_STYLE: CSSProperties = {
  position: "fixed",
  right: "max(12px, calc(env(safe-area-inset-right, 0px) + 10px))",
  top: "max(12px, calc(env(safe-area-inset-top, 0px) + 10px))",
  display: "flex",
  flexDirection: "column",
  gap: "6px",
  maxWidth: "min(72vw, 244px)",
  padding: "9px 11px",
  borderRadius: "12px",
  border: "1px solid rgba(148, 163, 184, 0.3)",
  background: "rgba(10, 19, 20, 0.66)",
  color: "#dce9e4",
  fontFamily: "Inter, system-ui, sans-serif",
  backdropFilter: "blur(10px)",
  WebkitBackdropFilter: "blur(10px)",
  boxShadow: "0 10px 24px rgba(0, 0, 0, 0.25)",
  zIndex: 21,
};

const SHAPE_LOCK_PANEL_TITLE_STYLE: CSSProperties = {
  fontSize: "11px",
  fontWeight: 700,
  letterSpacing: "0.2px",
};

const SHAPE_LOCK_PANEL_HINT_STYLE: CSSProperties = {
  fontSize: "10px",
  lineHeight: 1.35,
  opacity: 0.74,
};

const SHAPE_LOCK_PANEL_ACTIONS_STYLE: CSSProperties = {
  display: "flex",
  gap: "6px",
  flexWrap: "wrap",
};

// Bottom-anchored and centred instead of top-right: top-right sat directly
// over the pitch's right side, where a coach most often needs to tap players
// while building a Shape Link, blocking selection underneath it on phones.
// Centring it at the bottom, above the persistent Phases/Actions/Tools bubble
// row, keeps the whole pitch reachable during selection — same bottom-center
// + safe-area offset convention already used by the main controls popout
// (CONTROLS_POPOUT_STYLE / PORTRAIT_CONTROLS_POPOUT_STYLE). The two panels
// are never open at the same time (opening Shape Links closes the controls
// popout), so there's no risk of them colliding in that shared space.
const SHAPE_LINKS_PANEL_STYLE: CSSProperties = {
  ...SHAPE_LOCK_PANEL_STYLE,
  left: "50%",
  right: "auto",
  top: "auto",
  bottom: "max(12px, calc(env(safe-area-inset-bottom, 0px) + 10px))",
  transform: "translateX(-50%)",
  maxWidth: "min(calc(100vw - 24px), 320px)",
};

// Portrait needs a taller bottom offset than landscape — the "Actions" (⋯)
// bubble also sits bottom-center in portrait (PORTRAIT_ACTIONS_BUBBLE_STYLE),
// so this must clear it the same way PORTRAIT_CONTROLS_POPOUT_STYLE already
// does for the main controls popout.
const PORTRAIT_SHAPE_LINKS_PANEL_STYLE: CSSProperties = {
  ...SHAPE_LINKS_PANEL_STYLE,
  bottom: "max(64px, calc(env(safe-area-inset-bottom, 0px) + 60px))",
};

// Training Practice Area contextual bar: same bottom-centre placement as the
// Shape Links panel (never over the board's middle, where a small practice
// area usually sits), so it doesn't cover the area being edited.
const PRACTICE_AREA_BAR_ROW_STYLE: CSSProperties = {
  display: "flex",
  gap: "6px",
  flexWrap: "wrap",
  alignItems: "center",
};

const PRACTICE_AREA_BAR_CAPTION_STYLE: CSSProperties = {
  fontSize: "12px",
  fontWeight: 600,
  color: "rgba(203, 213, 225, 0.85)",
  marginRight: "2px",
};

const PRACTICE_AREA_SWATCH_BUTTON_STYLE: CSSProperties = {
  width: "36px",
  height: "36px",
  borderRadius: "999px",
  border: "1px solid rgba(130, 150, 170, 0.4)",
  background: "rgba(15, 23, 42, 0.52)",
  display: "inline-flex",
  alignItems: "center",
  justifyContent: "center",
  cursor: "pointer",
  padding: 0,
};

// The six Practice Area colours (Slate palette incl. Green) in one even row
// under the "Colour" caption, so they never wrap on a 320px phone. With the
// bar's 8px side padding every cell stays at least 44×44px down to 320px,
// and the 2px selected ring sits inside the grid's padding.
const PRACTICE_AREA_SWATCH_GRID_STYLE: CSSProperties = {
  display: "grid",
  gridTemplateColumns: `repeat(${TACTICAL_SLATE_PEN_COLOR_CHOICES.length}, minmax(0, 1fr))`,
  gap: "2px",
  padding: "2px",
};

const PRACTICE_AREA_SWATCH_CELL_STYLE: CSSProperties = {
  width: "100%",
  height: "44px",
};

const PRACTICE_AREA_SWATCH_ACTIVE_STYLE: CSSProperties = {
  ...PRACTICE_AREA_SWATCH_BUTTON_STYLE,
  boxShadow: "0 0 0 2px rgba(125, 211, 252, 0.9)",
  border: "1px solid rgba(125, 211, 252, 0.75)",
};

const SHAPE_LINKS_LIST_STYLE: CSSProperties = {
  display: "flex",
  flexDirection: "column",
  gap: "4px",
  maxHeight: "128px",
  overflowY: "auto",
};

const SHAPE_LINKS_LIST_ITEM_STYLE: CSSProperties = {
  display: "flex",
  alignItems: "center",
  justifyContent: "space-between",
  gap: "8px",
  fontSize: "11px",
  padding: "4px 8px",
  borderRadius: "8px",
  background: "rgba(148, 163, 184, 0.12)",
};

const SHAPE_LINKS_DELETE_BUTTON_STYLE: CSSProperties = {
  border: "none",
  background: "transparent",
  color: "#f87171",
  fontSize: "13px",
  lineHeight: 1,
  padding: "2px 4px",
  cursor: "pointer",
};

const SHAPE_LINKS_PANEL_HEADER_STYLE: CSSProperties = {
  display: "flex",
  alignItems: "center",
  justifyContent: "space-between",
  gap: "8px",
};

const SHAPE_LINKS_DISMISS_BUTTON_STYLE: CSSProperties = {
  border: "none",
  background: "transparent",
  color: "#94a3b8",
  fontSize: "13px",
  lineHeight: 1,
  padding: "2px 4px",
  cursor: "pointer",
};

const SHAPE_LINKS_STATUS_STYLE: CSSProperties = {
  fontSize: "10px",
  opacity: 0.65,
};

const PHASES_TRAY_STYLE: CSSProperties = {
  position: "fixed",
  left: "max(12px, calc(env(safe-area-inset-left, 0px) + 10px))",
  top: "max(48px, calc(env(safe-area-inset-top, 0px) + 46px))",
  width: "126px",
  maxHeight: "156px",
  overflowY: "auto",
  padding: "6px",
  borderRadius: "12px",
  border: "1px solid rgba(226, 236, 232, 0.16)",
  background: "rgba(10, 19, 20, 0.64)",
  color: "#dce9e4",
  backdropFilter: "blur(10px)",
  WebkitBackdropFilter: "blur(10px)",
  boxShadow: "0 10px 24px rgba(0, 0, 0, 0.2)",
  zIndex: 19,
};

const PHASE_ITEM_STYLE: CSSProperties = {
  height: "28px",
  borderRadius: "8px",
  border: "1px solid rgba(224, 235, 230, 0.18)",
  background: "rgba(15, 24, 24, 0.58)",
  color: "#dce9e4",
  fontFamily: "Inter, system-ui, sans-serif",
  fontSize: "10px",
  fontWeight: 550,
  padding: "0 8px",
  display: "flex",
  alignItems: "center",
  justifyContent: "center",
};

const PHASES_EMPTY_STYLE: CSSProperties = {
  ...PHASE_ITEM_STYLE,
  opacity: 0.75,
};

const WHITEBOARD_HEAD_BUTTON_BASE_STYLE: CSSProperties = {
  width: "36px",
  height: "36px",
  borderRadius: "999px",
  border: "1px solid rgba(148, 163, 184, 0.32)",
  background: "rgba(15, 23, 42, 0.72)",
  backdropFilter: "blur(6px)",
  WebkitBackdropFilter: "blur(6px)",
  color: "#e2e8f0",
  fontSize: "14px",
  lineHeight: 1,
  cursor: "pointer",
  display: "inline-flex",
  alignItems: "center",
  justifyContent: "center",
  boxShadow: "0 0 0 1px rgba(148, 163, 184, 0.14), 0 0 6px rgba(148, 163, 184, 0.16)",
};

const WHITEBOARD_COUNT_SELECTOR_STYLE: CSSProperties = {
  position: "fixed",
  right: "max(8px, calc(env(safe-area-inset-right, 0px) + 6px))",
  top: "max(16px, env(safe-area-inset-top, 0px))",
  bottom: "auto",
  zIndex: 22,
  width: "clamp(148px, 23vw, 176px)",
  display: "flex",
  flexDirection: "column",
  gap: "5px",
  padding: "7px",
  borderRadius: "12px",
  border: "1px solid rgba(163, 190, 212, 0.26)",
  background: "rgba(10, 19, 24, 0.74)",
  backdropFilter: "blur(12px)",
  WebkitBackdropFilter: "blur(12px)",
  boxShadow: "0 12px 24px rgba(2, 8, 15, 0.28), inset 0 1px 0 rgba(255, 255, 255, 0.1)",
  maxHeight: "min(62vh, 380px)",
  overflowY: "auto",
  overflowX: "hidden",
};

const WHITEBOARD_COUNT_SELECTOR_TITLE_STYLE: CSSProperties = {
  color: "#d7e8f5",
  fontSize: "8px",
  fontWeight: 700,
  letterSpacing: "0.2px",
  textTransform: "uppercase",
  margin: 0,
  fontFamily: "Inter, system-ui, sans-serif",
};

const WHITEBOARD_SUBSECTION_TITLE_STYLE: CSSProperties = {
  ...WHITEBOARD_COUNT_SELECTOR_TITLE_STYLE,
  opacity: 0.78,
};

const WHITEBOARD_PANEL_SECTION_STYLE: CSSProperties = {
  display: "flex",
  flexDirection: "column",
  gap: "4px",
};

const WHITEBOARD_TOOL_GRID_STYLE: CSSProperties = {
  display: "grid",
  gridTemplateColumns: "repeat(2, minmax(0, 1fr))",
  gap: "4px",
};

const WHITEBOARD_TEAM_SELECTOR_ROW_STYLE: CSSProperties = {
  display: "grid",
  gridTemplateColumns: "repeat(2, minmax(0, 1fr))",
  gap: "5px",
};

const WHITEBOARD_TEAM_OPTION_STYLE: CSSProperties = {
  height: "28px",
  borderRadius: "8px",
  border: "1px solid rgba(148, 163, 184, 0.36)",
  background: "rgba(15, 23, 42, 0.82)",
  color: "#dbe7f5",
  fontSize: "10px",
  fontWeight: 650,
  letterSpacing: "0.2px",
  cursor: "pointer",
  fontFamily: "Inter, system-ui, sans-serif",
};

const WHITEBOARD_TEAM_OPTION_ACTIVE_STYLE: CSSProperties = {
  ...WHITEBOARD_TEAM_OPTION_STYLE,
  border: "1px solid rgba(125, 211, 252, 0.6)",
  background: "rgba(30, 64, 175, 0.52)",
  color: "#f8fcff",
};

const WHITEBOARD_COUNT_SELECTOR_GRID_STYLE: CSSProperties = {
  display: "grid",
  gridTemplateColumns: "repeat(5, minmax(0, 1fr))",
  gap: "4px",
};

const WHITEBOARD_COUNT_OPTION_STYLE: CSSProperties = {
  height: "26px",
  borderRadius: "8px",
  border: "1px solid rgba(148, 163, 184, 0.36)",
  background: "rgba(15, 23, 42, 0.86)",
  color: "#dbe7f5",
  fontSize: "10px",
  fontWeight: 600,
  lineHeight: 1,
  letterSpacing: "0.2px",
  cursor: "pointer",
  fontFamily: "Inter, system-ui, sans-serif",
};

const WHITEBOARD_COUNT_OPTION_ACTIVE_STYLE: CSSProperties = {
  ...WHITEBOARD_COUNT_OPTION_STYLE,
  border: "1px solid rgba(125, 211, 252, 0.56)",
  background: "rgba(30, 64, 175, 0.5)",
  color: "#f8fcff",
};

const WHITEBOARD_COUNT_OPTIONS = Array.from({ length: 15 }, (_, index) => index + 1);

const WHITEBOARD_TOKEN_COLOR_OPTION_STYLE: CSSProperties = {
  width: "28px",
  height: "28px",
  borderRadius: "999px",
  border: "1px solid rgba(130, 150, 170, 0.4)",
  background: "rgba(15, 23, 42, 0.52)",
  display: "inline-flex",
  alignItems: "center",
  justifyContent: "center",
  cursor: "pointer",
  padding: 0,
};

const WHITEBOARD_TOKEN_COLOR_SWATCH_STYLE: CSSProperties = {
  width: "22px",
  height: "22px",
  borderRadius: "999px",
  border: "1px solid rgba(255, 255, 255, 0.48)",
};

const WHITEBOARD_HOME_BUTTON_STYLE: CSSProperties = {
  ...HOME_MENU_ICON_BUTTON_STYLE,
  position: "fixed",
  top: "max(12px, calc(env(safe-area-inset-top, 0px) + 10px))",
  right: "max(12px, calc(env(safe-area-inset-right, 0px) + 10px))",
  zIndex: 23,
};

const WHITEBOARD_HOME_CONFIRM_STYLE: CSSProperties = {
  position: "fixed",
  top: "max(54px, calc(env(safe-area-inset-top, 0px) + 50px))",
  right: "max(12px, calc(env(safe-area-inset-right, 0px) + 10px))",
  width: "min(244px, calc(100vw - 24px))",
  display: "flex",
  flexDirection: "column",
  gap: "7px",
  padding: "9px",
  borderRadius: "12px",
  border: "1px solid rgba(163, 190, 212, 0.24)",
  background: "rgba(10, 19, 24, 0.76)",
  backdropFilter: "blur(12px)",
  WebkitBackdropFilter: "blur(12px)",
  boxShadow: "0 12px 24px rgba(2, 8, 15, 0.24), inset 0 1px 0 rgba(255, 255, 255, 0.08)",
  zIndex: 24,
};

const WHITEBOARD_HOME_CONFIRM_TITLE_STYLE: CSSProperties = {
  margin: 0,
  color: "#e4eff8",
  fontSize: "12px",
  fontWeight: 700,
  letterSpacing: "0.12px",
  fontFamily: "Inter, system-ui, sans-serif",
};

const WHITEBOARD_HOME_CONFIRM_MESSAGE_STYLE: CSSProperties = {
  margin: 0,
  color: "rgba(215, 232, 245, 0.88)",
  fontSize: "10px",
  lineHeight: 1.35,
  fontFamily: "Inter, system-ui, sans-serif",
};

const WHITEBOARD_HOME_CONFIRM_ACTIONS_STYLE: CSSProperties = {
  display: "grid",
  gridTemplateColumns: "repeat(2, minmax(0, 1fr))",
  gap: "6px",
};

const WHITEBOARD_HOME_CONFIRM_BUTTON_STYLE: CSSProperties = {
  ...COACH_HUB_TOOL_BUTTON_STYLE,
  minWidth: 0,
  height: "31px",
};

const WHITEBOARD_HOME_CONFIRM_GO_BUTTON_STYLE: CSSProperties = {
  ...WHITEBOARD_HOME_CONFIRM_BUTTON_STYLE,
  border: "1px solid rgba(248, 113, 113, 0.5)",
  background: "rgba(127, 29, 29, 0.62)",
  color: "#ffe5e5",
};

export default function TacticalPadLiteClean({
  initialMode = "tactical",
  sport = "gaelic",
  surface: slateSurface = "pitch",
}: TacticalPadLiteCleanProps) {
  // Sport/surface storage isolation: the Gaelic Pitch resolves to "", which
  // preserves the exact existing GAA key strings; any other sport (e.g.
  // "rugby") or surface (Training Grass, Whiteboard) gets its own namespaced
  // draft/My Boards keys so it can never load into or overwrite the coach's
  // real GAA state.
  const boardStorageNamespace = resolveBoardStorageNamespace(sport, slateSurface);
  const overlayPortalRoot = useOverlayPortalRoot();
  const hostRef = useRef<HTMLDivElement | null>(null);
  const surfaceRef = useRef<TacticalPadLiteSurface | null>(null);
  const latestThumbnailSaveTokenRef = useRef(0);
  const tacticalItemCounterRef = useRef(0);
  const actionsBubbleButtonRef = useRef<HTMLButtonElement | null>(null);
  const actionsMenuRef = useRef<HTMLDivElement | null>(null);
  const quickSharePopoverRef = useRef<HTMLDivElement | null>(null);
  const quickShareOnboardingCardRef = useRef<HTMLDivElement | null>(null);
  const myBoardsPopoverRef = useRef<HTMLDivElement | null>(null);
  const coachingClipPanelRef = useRef<HTMLDivElement | null>(null);
  // True while a board reset was triggered from Coaching Clip's "New Slide" flow —
  // used to reopen the Coaching Clip panel afterward, since doNewBoard() (shared
  // with the main "New Board" action) otherwise closes the whole actions menu.
  const coachingSlideFlowActiveRef = useRef(false);
  const toolsBubbleButtonRef = useRef<HTMLButtonElement | null>(null);
  const toolsMenuRef = useRef<HTMLDivElement | null>(null);
  const shareTipTimerRef = useRef<number | null>(null);
  const whiteboardBubbleButtonRef = useRef<HTMLButtonElement | null>(null);
  const whiteboardBubbleMenuRef = useRef<HTMLDivElement | null>(null);
  const whiteboardHomeButtonRef = useRef<HTMLButtonElement | null>(null);
  const whiteboardHomeConfirmRef = useRef<HTMLDivElement | null>(null);
  const whiteboardHomeConfirmHistoryRef = useRef(false);
  const whiteboardBubbleDragRef = useRef<{
    pointerId: number;
    startX: number;
    startY: number;
    startLeft: number;
    startTop: number;
    moved: boolean;
  } | null>(null);
  const suppressWhiteboardBubbleClickRef = useRef(false);
  const mode: PadMode = initialMode;
  const isPortraitOrientation = usePortraitOrientation();
  const [whiteboardBlueCount, setWhiteboardBlueCount] = useState(1);
  const [whiteboardRedCount, setWhiteboardRedCount] = useState(1);
  const [bluePlayerCount, setBluePlayerCount] = useState(0);
  const [redPlayerCount, setRedPlayerCount] = useState(0);
  const [blueActiveNumbers, setBlueActiveNumbers] = useState<Set<number>>(new Set());
  const [redActiveNumbers, setRedActiveNumbers] = useState<Set<number>>(new Set());
  const [whiteboardCountPickerTeam, setWhiteboardCountPickerTeam] = useState<"BLUE" | "RED">("BLUE");
  const [whiteboardBubbleOpen, setWhiteboardBubbleOpen] = useState(false);
  const [whiteboardHomeConfirmOpen, setWhiteboardHomeConfirmOpen] = useState(false);
  const [whiteboardBubblePosition, setWhiteboardBubblePosition] = useState<{ left: number; top: number } | null>(
    null,
  );
  const [whiteboardBubbleMenuSize, setWhiteboardBubbleMenuSize] = useState<{ width: number; height: number }>({
    width: 176,
    height: 300,
  });
  const [whiteboardBlueColor, setWhiteboardBlueColor] = useState<WhiteboardTokenColor>("blue");
  const [whiteboardRedColor, setWhiteboardRedColor] = useState<WhiteboardTokenColor>("red");
  const [whiteboardPenColor, setWhiteboardPenColor] = useState<number>(WHITEBOARD_DRAW_COLOR);
  const [tacticalPenColor, setTacticalPenColor] = useState<number>(WHITEBOARD_DRAW_COLOR);
  const whiteboardCountsRef = useRef({ blue: 1, red: 1 });
  const whiteboardTeamColorsRef = useRef<{ blue: WhiteboardTokenColor; red: WhiteboardTokenColor }>({
    blue: "blue",
    red: "red",
  });
  const [whiteboardTool, setWhiteboardTool] = useState<WhiteboardToolControl>("move");
  const [tacticalTool, setTacticalTool] = useState<WhiteboardToolControl>("move");
  const [items, setItems] = useState<TacticalItem[]>([]);
  // Free Multi-Ball: mirrors the engine's own selectedItemId (any TacticalItem,
  // not just a ball) so the Ball popup's Remove Ball action can target the
  // specific ball the coach selected once 2+ real balls exist. See isMultiBall.
  const [selectedItemId, setSelectedItemId] = useState<string | null>(null);
  const [itemMode, setItemMode] = useState<ItemMode>("locked");
  const [phaseCount, setPhaseCount] = useState(0);
  // Shape Lock — transient editor convenience (Tactical Slate only). Mirrors the
  // surface's own transient state; nothing here is persisted.
  const [shapeLockMode, setShapeLockModeState] = useState<"off" | "select" | "active">("off");
  const [shapeLockMemberCount, setShapeLockMemberCount] = useState(0);
  // Shape Links — persisted presentation feature (Tactical Slate only).
  // Mirrors the surface's own state; the surface is the source of truth.
  const [shapeLinksState, setShapeLinksState] = useState<ShapeLinksState>({
    isSelectMode: false,
    selectedCount: 0,
    isSelectionClosed: false,
    showShapeLinks: true,
    links: [],
  });
  // Purely local UI state: whether the Shape Links panel itself is open.
  // Independent of showShapeLinks (the tethers' own visibility on the
  // surface) — closing this panel (e.g. during playback) never touches them.
  const [isShapeLinksPanelOpen, setIsShapeLinksPanelOpen] = useState(false);
  // Fresh-board token style and size: Vision V3 at Normal, or Bib Token at
  // Compact on Training. Every board then carries its own (see
  // tokenSettingsSurface), so switching surfaces and back restores them.
  const [defaultTokenSettings] = useState(() => resolveSurfaceDefaultTokenSettings(slateSurface));
  const [tacticalTokenStyle, setTacticalTokenStyle] = useState<TacticalPlayerTokenStyle>(defaultTokenSettings.style);
  const [isCompactPlayerTokens, setIsCompactPlayerTokens] = useState(
    () => playerTokenSizeFlags(defaultTokenSettings.size).compact,
  );
  // Mini size (every style) — set together with Compact (see playerTokenSize.ts).
  const [isMiniPlayerTokens, setIsMiniPlayerTokens] = useState(() => playerTokenSizeFlags(defaultTokenSettings.size).mini);
  const playerTokenSize = resolvePlayerTokenSize({
    compact: isCompactPlayerTokens,
    mini: isMiniPlayerTokens,
  });
  const applyPlayerTokenSize = (size: PlayerTokenSize) => {
    const flags = playerTokenSizeFlags(size);
    setIsCompactPlayerTokens(flags.compact);
    setIsMiniPlayerTokens(flags.mini);
  };
  const [playerTokensSubmenuOpen, setPlayerTokensSubmenuOpen] = useState(false);
  const [surfaceSubmenuOpen, setSurfaceSubmenuOpen] = useState(false);
  // Training Practice Area currently selected on the board (null when none).
  const [practiceAreaSelection, setPracticeAreaSelection] = useState<PracticeAreaSelection | null>(null);
  // Angled Zone being edited (corner handles shown); null when none.
  const [angledZoneEdit, setAngledZoneEdit] = useState<AngledZoneEditState | null>(null);
  // Measured toolbar size (an estimate until first shown), for handle-clear placement.
  const [angledZoneBarSize, setAngledZoneBarSize] = useState({ width: 200, height: 134 });
  const measureAngledZoneBar = (element: HTMLDivElement | null) => {
    if (!element) return;
    const { offsetWidth: width, offsetHeight: height } = element;
    if (width > 0 && height > 0 && (width !== angledZoneBarSize.width || height !== angledZoneBarSize.height)) {
      setAngledZoneBarSize({ width, height });
    }
  };
  const [isPlaying, setIsPlaying] = useState(false);
  const [isPaused, setIsPaused] = useState(false);
  const [movementModePillSelection, setMovementModePillSelection] = useState<MovementModePillOption>("move");
  const [isFreeDrawCaptureMode, setIsFreeDrawCaptureMode] = useState(false);
  const [playbackSpeedMultiplier, setPlaybackSpeedMultiplier] = useState<number>(DEFAULT_PLAYBACK_SPEED_MULTIPLIER);
  const [actionsOpen, setActionsOpen] = useState(false);
  const [quickShareOpen, setQuickShareOpen] = useState(false);
  const [boardShareOpen, setBoardShareOpen] = useState(false);
  const {
    recordPhase: slateRecordPhase,
    setRecordPhase: setSlateRecordPhase,
    recordCountdown: slateRecordCountdown,
    recordElapsed: slateRecordElapsed,
    recordBlob: slateRecordBlob,
    recordBlobUrl: slateRecordBlobUrl,
    recordHasAudio: slateRecordHasAudio,
    recordMimeType: slateRecordMimeType,
    micStatus: slateMicStatus,
    recordFinaliseWarning: slateRecordFinaliseWarning,
    isSharing: slateIsSharing,
    canRecord: slateCanRecord,
    startCountdown: slateStartCountdown,
    startCountdownWithVoice: slateStartCountdownWithVoice,
    stopRecording: slateStopRecording,
    dismissRecord: slateDismissRecord,
    saveClip: slateSaveClip,
    shareClip: slateShareClip,
  } = useCanvasRecorder({
    getCanvas: () => surfaceRef.current?.getCanvas() ?? null,
    onBeforeCountdown: () => {
      // Clear any Practice Area selection before the countdown, so no recorded frame shows handles.
      surfaceRef.current?.setPracticeAreaEditingSuspended(true);
      surfaceRef.current?.setAngledZoneEditingSuspended(true);
      setQuickShareOpen(false);
    },
    onComplete: () => setQuickShareOpen(true),
  });
  // slateRecordElapsed holds the final elapsed value after stop — used as the clip duration display.
  const practiceAreasSuspendedForRecording = recordPhaseSuspendsPracticeAreas(slateRecordPhase);
  const coachingClip = useCoachingClip();

  type SlateClipDiag = { events: string[]; rs: number; ns: number; src: string; dur: number; vw: number; vh: number; err: string | null; seeked: boolean };
  const [slateClipDiag, setSlateClipDiag] = useState<SlateClipDiag>({ events: [], rs: -1, ns: -1, src: "", dur: NaN, vw: 0, vh: 0, err: null, seeked: false });
  useEffect(() => {
    if (IS_DIAG_PREVIEW) setSlateClipDiag({ events: [], rs: -1, ns: -1, src: "", dur: NaN, vw: 0, vh: 0, err: null, seeked: false });
  }, [slateRecordBlobUrl]);

  const [, setSlateClipVideoReady] = useState(false);
  const [, setSlateClipBlankWarning] = useState(false);
  const slateClipBlankTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => {
    setSlateClipVideoReady(false);
    setSlateClipBlankWarning(false);
    if (slateClipBlankTimerRef.current) { clearTimeout(slateClipBlankTimerRef.current); slateClipBlankTimerRef.current = null; }
    if (!slateRecordBlobUrl || IS_DIAG_PREVIEW) return;
    slateClipBlankTimerRef.current = setTimeout(() => setSlateClipBlankWarning(true), 4000);
    return () => { if (slateClipBlankTimerRef.current) { clearTimeout(slateClipBlankTimerRef.current); slateClipBlankTimerRef.current = null; } };
  }, [slateRecordBlobUrl]);

  const [myBoardsOpen, setMyBoardsOpen] = useState(false);
  const [coachingClipOpen, setCoachingClipOpen] = useState(false);
  const [savedBoards, setSavedBoards] = useState<SavedQuickBoard[]>([]);
  const [pendingRecoveredBoardDraft, setPendingRecoveredBoardDraft] = useState<QuickBoardBoardState | null>(null);
  const [isRecoveredBoardPromptVisible, setIsRecoveredBoardPromptVisible] = useState(false);
  const [isBoardDraftCheckComplete, setIsBoardDraftCheckComplete] = useState(false);
  const [boardSurfaceReadyNonce, setBoardSurfaceReadyNonce] = useState(0);
  const [quickShareOnboardingOpen, setQuickShareOnboardingOpen] = useState(false);
  const [quickShareOnboardingSeen, setQuickShareOnboardingSeen] = useState(false);
  const [quickShareOnboardingEntered, setQuickShareOnboardingEntered] = useState(false);
  const [shareTipMessage, setShareTipMessage] = useState<string | null>(null);
  const { view: quickBoardToast, show: showBoardToast, dismiss: dismissBoardToast } = useTransientNotice<string>();
  const { view: boardStatusNotice, show: showBoardStatus } = useTransientNotice<string[]>();
  const [lastBoardSavedAtMillis, setLastBoardSavedAtMillis] = useState<number | null>(null);
  const [loadedBoardName, setLoadedBoardName] = useState<string | null>(null);
  const [controlsOpen, setControlsOpen] = useState(false);
  const [ballPopupStep, setBallPopupStep] = useState<"root" | "football-size" | "sliotar-size" | null>(null);
  const [toolsOpen, setToolsOpen] = useState(false);
  const [activeToolsSection, setActiveToolsSection] = useState<"draw" | "teams" | "items" | "board">("draw");
  const [isCompactLandscapeToolsMenu, setIsCompactLandscapeToolsMenu] = useState(() => {
    if (typeof window === "undefined") return false;
    return shouldUseCompactLandscapeToolsMenu(getViewportRect());
  });
  const [isIphoneLandscapeToolsMenu, setIsIphoneLandscapeToolsMenu] = useState(() => {
    if (typeof window === "undefined") return false;
    return shouldUseIphoneLandscapeToolsOverride(getViewportRect());
  });
  const [appViewportHeight, setAppViewportHeight] = useState(() => getMobileViewportHeight());
  const [phasesOpen, setPhasesOpen] = useState(false);
  const [replay3DSource, setReplay3DSource] = useState<SlateBoardReplaySource | null>(null);
  const handleOpenReplay3D = () => {
    const surface = surfaceRef.current;
    if (!surface) return;
    if (isPlaying) {
      surface.pausePlayback();
    }
    const boardState = surface.exportBoardState();
    setReplay3DSource({
      sourceKind: "tactical-slate",
      routineName: "Tactical Slate Routine",
      sport: sport === "hurling" ? "hurling" : "gaelic",
      boardState,
    });
  };
  // Full View (presentation mode): transient page UI state only — never
  // persisted, never part of board state. Same host div + Pixi engine.
  const [isFullView, setIsFullView] = useState(false);
  const isFullViewRef = useRef(false);
  const fullViewHistoryRef = useRef(false);
  // Mirror of the engine's read-only phase cursor (the engine owns it).
  const [phaseCursor, setPhaseCursor] = useState(PHASE_CURSOR_START);
  const [kitEditorState, setKitEditorState] = useState<KitEditorState | null>(null);
  const [kitEditorTab, setKitEditorTab] = useState<PlayerKitEditorTab>("base");
  const [textAnnotations, setTextAnnotations] = useState<SlateTextAnnotation[]>([]);
  const [textToolActive, setTextToolActive] = useState(false);
  const [showLabelModal, setShowLabelModal] = useState(false);
  const [pendingLabelDraft, setPendingLabelDraft] = useState<{ text: string; fontSize: SlateTextFontSize; color: string } | null>(null);
  const [confirmSheet, setConfirmSheet] = useState<ConfirmSheetProps | null>(null);
  const textAnnotationsRef = useRef<SlateTextAnnotation[]>([]);
  const textAnnotationsBaselineRef = useRef<string>("[]");
  const [showBgPicker, setShowBgPicker] = useState(false);
  const [bgPositionerDataUrl, setBgPositionerDataUrl] = useState<string | null>(null);
  const bgImageInputRef = useRef<HTMLInputElement | null>(null);
  const bgCameraInputRef = useRef<HTMLInputElement | null>(null);

  const isStatsMode = mode === "stats";
  const isWhiteboardMode = mode === "whiteboard";
  const isFullViewActive = isFullView && !isWhiteboardMode;
  // EXPERIMENTAL Goal View (flag-gated). Pitch surfaces only — never the plain
  // whiteboard or stats modes. Read-only: editing stays in Top-Down.
  const goalViewSupported = GOAL_VIEW_ENABLED && !isWhiteboardMode && !isStatsMode;
  const [goalViewHost, setGoalViewHost] = useState<GoalViewHost | null>(null);
  // Tactical Player (sprite players in Goal View): device preference, never saved with a board.
  const [tacticalPlayer, setTacticalPlayer] = useState<TacticalPlayerController | null>(null);
  const tacticalPlayerState = useTacticalPlayer(tacticalPlayer);
  // Tactical Player brings its own camera framing (Near by default, tighter Balanced/Wide); Classic keeps its own.
  const tacticalPlayerFraming =
    tacticalPlayerState.supported && tacticalPlayerState.prefs.appearance === "tacticalPlayer" && tacticalPlayerState.status !== "unavailable"
      ? TACTICAL_PLAYER_FRAMING
      : CLASSIC_GOAL_VIEW_FRAMING;
  const goalView = useGoalView(goalViewSupported ? goalViewHost : null, tacticalPlayerFraming);
  const goalViewActive = goalViewSupported && goalView.isGoalView;
  const releaseGoalViewRef = useRef(goalView.releaseBeforeShellDestroy);
  useEffect(() => {
    if (!goalViewSupported && goalView.mode !== "top-down") goalView.setMode("top-down");
  }, [goalViewSupported, goalView.mode, goalView.setMode]);
  // Practice Area selection/handles are authoring UI: suspended while a clip
  // records (no handles in recorded frames) and while in Full View.
  const practiceAreasSuspended = practiceAreasSuspendedForRecording || isFullViewActive;
  // Full View is for demonstrating, not authoring: the board runs on the Move
  // tool (drag players/ball/items) without changing the editor's selected
  // tool, which is restored on exit.
  const effectiveTacticalTool: WhiteboardToolControl = isFullViewActive ? "move" : tacticalTool;
  useEffect(() => {
    surfaceRef.current?.setPracticeAreaEditingSuspended(practiceAreasSuspended);
  }, [practiceAreasSuspended]);
  // Angled Zone handles are authoring UI too: suspended with Practice Areas
  // and also while Goal View presents the board.
  const angledZonesSuspended = practiceAreasSuspended || goalViewActive;
  useEffect(() => {
    surfaceRef.current?.setAngledZoneEditingSuspended(angledZonesSuspended);
  }, [angledZonesSuspended]);
  // Tactical Slate guided tour ("Build Your First Play"). Observes real action
  // signals only; the practice-board safeguards live in startGuidedTour below.
  // Offered on the public Gaelic Slate surfaces only — Training Grass, the
  // Whiteboard surface and the internal Rugby Slate are untouched.
  const tourSupported =
    !isWhiteboardMode && !isStatsMode && sport === "gaelic" && (slateSurface === "pitch" || slateSurface === "tacticalBoard");
  const tourTargetSetStartRef = useRef<HTMLButtonElement | null>(null);
  const tourTargetAddPhaseRef = useRef<HTMLButtonElement | null>(null);
  const tourTargetPlayRef = useRef<HTMLButtonElement | null>(null);
  const tourTargetSaveRef = useRef<HTMLButtonElement | null>(null);
  // True while a tour practice board is on screen: board autosave drafts are
  // suppressed so a disposable practice board can never become a "recovered" board.
  const tourPracticeActiveRef = useRef(false);
  // Set while the tour itself resets the board, so that reset does not end the tour.
  const tourOwnsBoardResetRef = useRef(false);
  const [tourOfferVisible, setTourOfferVisible] = useState(false);
  // Guards against re-offering within a session even if localStorage is unavailable.
  const tourOfferAnsweredRef = useRef(false);
  const slateTour = useTacticalSlateTour({
    readPositions: () => readPlayerPositions(surfaceRef.current?.exportBoardState()),
    isPlaying,
    isPaused,
    pauseReason: isFullViewActive ? "fullView" : goalViewActive ? "goalView" : null,
  });
  tourPracticeActiveRef.current = slateTour.active;
  // PR-2: Portrait is a genuine editable orientation. The old single
  // `shouldBlockPortraitInput` flag conflated two concerns, so it is split into two
  // narrow flags:
  //   - isPortrait: portrait LAYOUT is active (drives portrait-specific control
  //     positioning). True only in portrait tactical mode.
  //   - shouldBlockPortraitInput: whether portrait input/editing is blocked.
  //     Portrait is now fully editable, so this is always false. Kept as a named
  //     flag (not inlined) so intent is explicit and every gate stays auditable.
  // Both were false in landscape before, so landscape behaviour is unchanged.
  // Single source of truth for the portrait rotation direction (see
  // resolveSlateQuarterTurns / SLATE_PORTRAIT_QUARTER_TURNS): ONE clockwise
  // quarter-turn in portrait tactical mode, 0 everywhere else. Direction places
  // the landscape left-hand goal at the TOP and the right-hand goal at the BOTTOM.
  const portraitQuarterTurns = resolveSlateQuarterTurns({
    isStatsMode,
    isWhiteboardMode,
    isPortraitOrientation,
  });
  const isPortrait = portraitQuarterTurns !== 0;
  // From the countdown until the clip stops, the PáircVision watermark moves
  // from its DOM overlay into the recorded canvas: measured from the overlay
  // itself (position, font, colour — so Whiteboard stays black), drawn by the
  // engine, overlay hidden meanwhile. Re-measured if the board resizes/rotates.
  const recordingWatermarkActive = recordPhaseCapturesWatermark(slateRecordPhase);
  useEffect(() => {
    const surface = surfaceRef.current;
    if (!recordingWatermarkActive || !surface) return;
    const apply = () => {
      const element = document.querySelector<HTMLElement>("[data-pitch-watermark]");
      const canvas = surface.getCanvas();
      if (!element || !canvas) {
        surface.setRecordingWatermark(null);
        return;
      }
      const computed = window.getComputedStyle(element);
      surface.setRecordingWatermark(
        buildRecordingWatermarkSpec({
          text: element.textContent ?? "",
          elementRect: element.getBoundingClientRect(),
          canvasRect: canvas.getBoundingClientRect(),
          style: {
            color: computed.color,
            fontSize: computed.fontSize,
            fontFamily: computed.fontFamily,
            fontWeight: computed.fontWeight,
            letterSpacing: computed.letterSpacing,
            textShadow: computed.textShadow,
          },
        }),
      );
    };
    apply();
    // After a resize/rotation the board refits on the next frame; measure after it.
    let frame = 0;
    const onResize = () => {
      window.cancelAnimationFrame(frame);
      frame = window.requestAnimationFrame(() => {
        frame = window.requestAnimationFrame(apply);
      });
    };
    window.addEventListener("resize", onResize);
    return () => {
      window.removeEventListener("resize", onResize);
      window.cancelAnimationFrame(frame);
      surface.setRecordingWatermark(null);
    };
  }, [recordingWatermarkActive, isPortrait, slateSurface]);
  const shouldBlockPortraitInput = false;
  const shouldBlockPortraitInputRef = useRef(shouldBlockPortraitInput);
  const shouldKeepScreenAwakeForBoard = !isStatsMode && !isWhiteboardMode;
  const playbackSpeedMultiplierRef = useRef(playbackSpeedMultiplier);
  const boardBaselineSignatureRef = useRef<string | null>(null);
  const lastBoardDraftSignatureRef = useRef<string | null>(null);
  const persistBoardDraftRef = useRef<(() => void) | null>(null);
  // Save/autosave playback guard: a ref (not just isPlaying/isPaused state) so
  // the autosave interval below — whose effect deps don't include play state —
  // always reads the current lock, never a stale one captured at setup time.
  const isPlaybackLockedRef = useRef(false);

  useScreenWakeLock(shouldKeepScreenAwakeForBoard);

  useEffect(() => {
    shouldBlockPortraitInputRef.current = shouldBlockPortraitInput;
  }, [shouldBlockPortraitInput]);

  useEffect(() => {
    isPlaybackLockedRef.current = isPlaying || isPaused;
  }, [isPlaying, isPaused]);

  useEffect(() => {
    textAnnotationsRef.current = textAnnotations;
  }, [textAnnotations]);

  useEffect(() => {
    playbackSpeedMultiplierRef.current = playbackSpeedMultiplier;
  }, [playbackSpeedMultiplier]);

  useEffect(() => {
    if (isWhiteboardMode || isStatsMode) {
      setKitEditorState(null);
      setKitEditorTab("base");
      setMyBoardsOpen(false);
      setCoachingClipOpen(false);
    }
  }, [isWhiteboardMode, isStatsMode]);

  useEffect(() => {
    if (kitEditorState == null) {
      setKitEditorTab("base");
    }
  }, [kitEditorState]);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const seen = safeReadLocalStorageFlag(QUICK_SHARE_ONBOARDING_STORAGE_KEY);
    setQuickShareOnboardingSeen(seen);
    setSavedBoards(loadAllBoards(boardStorageNamespace));
    const { draft, isCorrupt } = loadQuickBoardDraft(boardStorageNamespace);
    if (draft) {
      setPendingRecoveredBoardDraft(cloneBoardStateForDraft(draft.boardState));
      setIsRecoveredBoardPromptVisible(false);
      const signature = serializeBoardState(withTokenSettingsDefault(draft.boardState, slateSurface));
      if (signature) {
        lastBoardDraftSignatureRef.current = signature + ":ta:" + JSON.stringify(draft.boardState.textAnnotations ?? []);
      }
    } else if (isCorrupt) {
      showQuickBoardNotice("Recovered board draft was invalid and ignored.");
      clearQuickBoardDraft(boardStorageNamespace);
      setIsRecoveredBoardPromptVisible(false);
    } else {
      setIsRecoveredBoardPromptVisible(false);
    }
    setIsBoardDraftCheckComplete(true);
  }, []);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const settleMs = isIphoneDevice() ? ORIENTATION_SETTLE_DEBOUNCE_MS : 0;
    let settleTimer: number | null = null;
    let settleRaf = 0;
    const applyCompactLandscapeState = () => {
      settleRaf = 0;
      const viewport = getViewportRect();
      setIsCompactLandscapeToolsMenu(shouldUseCompactLandscapeToolsMenu(viewport));
      setIsIphoneLandscapeToolsMenu(shouldUseIphoneLandscapeToolsOverride(viewport));
    };
    const syncCompactLandscapeState = () => {
      if (settleTimer != null) {
        window.clearTimeout(settleTimer);
        settleTimer = null;
      }
      if (settleRaf) {
        window.cancelAnimationFrame(settleRaf);
        settleRaf = 0;
      }
      if (settleMs <= 0) {
        settleRaf = window.requestAnimationFrame(applyCompactLandscapeState);
        return;
      }
      settleTimer = window.setTimeout(() => {
        settleTimer = null;
        settleRaf = window.requestAnimationFrame(applyCompactLandscapeState);
      }, settleMs);
    };
    applyCompactLandscapeState();
    window.addEventListener("resize", syncCompactLandscapeState);
    window.addEventListener("orientationchange", syncCompactLandscapeState);
    const viewport = window.visualViewport;
    viewport?.addEventListener("resize", syncCompactLandscapeState);
    viewport?.addEventListener("scroll", syncCompactLandscapeState);
    return () => {
      if (settleTimer != null) {
        window.clearTimeout(settleTimer);
      }
      if (settleRaf) {
        window.cancelAnimationFrame(settleRaf);
      }
      window.removeEventListener("resize", syncCompactLandscapeState);
      window.removeEventListener("orientationchange", syncCompactLandscapeState);
      viewport?.removeEventListener("resize", syncCompactLandscapeState);
      viewport?.removeEventListener("scroll", syncCompactLandscapeState);
    };
  }, []);

  useEffect(() => {
    if (typeof window === "undefined") return;
    let rafId = 0;
    let timeoutId: number | null = null;
    const clearScheduled = () => {
      if (timeoutId != null) {
        window.clearTimeout(timeoutId);
        timeoutId = null;
      }
      if (rafId) {
        window.cancelAnimationFrame(rafId);
        rafId = 0;
      }
    };
    const syncViewportHeight = () => {
      rafId = 0;
      const nextHeight = getMobileViewportHeight();
      setAppViewportHeight((prevHeight) =>
        Math.abs(prevHeight - nextHeight) <= 1 ? prevHeight : nextHeight,
      );
    };
    const scheduleSync = (defer: boolean) => {
      clearScheduled();
      const run = () => {
        rafId = window.requestAnimationFrame(syncViewportHeight);
      };
      if (defer) {
        timeoutId = window.setTimeout(run, 180);
        return;
      }
      run();
    };
    const handleResize = () => scheduleSync(false);
    const handleOrientationChange = () => scheduleSync(true);
    const handleResume = () => scheduleSync(true);
    const handleVisibilityChange = () => {
      if (document.visibilityState !== "visible") return;
      scheduleSync(true);
    };

    scheduleSync(false);
    const viewport = window.visualViewport;
    window.addEventListener("resize", handleResize);
    window.addEventListener("orientationchange", handleOrientationChange);
    window.addEventListener("focus", handleResume);
    window.addEventListener("pageshow", handleResume);
    document.addEventListener("visibilitychange", handleVisibilityChange);
    viewport?.addEventListener("resize", handleResize);
    viewport?.addEventListener("scroll", handleResize);

    return () => {
      clearScheduled();
      window.removeEventListener("resize", handleResize);
      window.removeEventListener("orientationchange", handleOrientationChange);
      window.removeEventListener("focus", handleResume);
      window.removeEventListener("pageshow", handleResume);
      document.removeEventListener("visibilitychange", handleVisibilityChange);
      viewport?.removeEventListener("resize", handleResize);
      viewport?.removeEventListener("scroll", handleResize);
    };
  }, []);

  useEffect(() => {
    const media = window.matchMedia("(orientation: landscape)");
    const settleMs = isIphoneDevice() ? ORIENTATION_SETTLE_DEBOUNCE_MS : 0;
    const resumeSettleMs = Math.max(180, settleMs);
    let rafA = 0;
    let rafB = 0;
    let settleTimer: number | null = null;
    let resumeTimer: number | null = null;

    const runDoubleRafReflow = () => {
      rafA = window.requestAnimationFrame(() => {
        rafB = window.requestAnimationFrame(() => {
          surfaceRef.current?.reflow();
        });
      });
    };

    const scheduleReflow = () => {
      if (settleTimer != null) {
        window.clearTimeout(settleTimer);
        settleTimer = null;
      }
      window.cancelAnimationFrame(rafA);
      window.cancelAnimationFrame(rafB);
      if (settleMs <= 0) {
        runDoubleRafReflow();
        return;
      }
      settleTimer = window.setTimeout(() => {
        settleTimer = null;
        runDoubleRafReflow();
      }, settleMs);
    };

    const scheduleResumeRecovery = () => {
      scheduleReflow();
      if (resumeTimer != null) {
        window.clearTimeout(resumeTimer);
        resumeTimer = null;
      }
      resumeTimer = window.setTimeout(() => {
        resumeTimer = null;
        scheduleReflow();
        window.dispatchEvent(new Event("resize"));
      }, resumeSettleMs);
    };

    const handleViewportChange = () => {
      scheduleReflow();
    };
    const handleResume = () => {
      scheduleResumeRecovery();
    };
    const handleVisibilityChange = () => {
      if (document.visibilityState !== "visible") return;
      scheduleResumeRecovery();
    };

    if (typeof media.addEventListener === "function") {
      media.addEventListener("change", handleViewportChange);
    } else {
      media.addListener(handleViewportChange);
    }
    window.addEventListener("orientationchange", handleViewportChange);
    window.addEventListener("resize", handleViewportChange);
    window.addEventListener("focus", handleResume);
    window.addEventListener("pageshow", handleResume);
    document.addEventListener("visibilitychange", handleVisibilityChange);
    const viewport = window.visualViewport;
    viewport?.addEventListener("resize", handleViewportChange);
    viewport?.addEventListener("scroll", handleViewportChange);

    return () => {
      if (settleTimer != null) {
        window.clearTimeout(settleTimer);
      }
      if (resumeTimer != null) {
        window.clearTimeout(resumeTimer);
      }
      window.cancelAnimationFrame(rafA);
      window.cancelAnimationFrame(rafB);
      if (typeof media.removeEventListener === "function") {
        media.removeEventListener("change", handleViewportChange);
      } else {
        media.removeListener(handleViewportChange);
      }
      window.removeEventListener("orientationchange", handleViewportChange);
      window.removeEventListener("resize", handleViewportChange);
      window.removeEventListener("focus", handleResume);
      window.removeEventListener("pageshow", handleResume);
      document.removeEventListener("visibilitychange", handleVisibilityChange);
      viewport?.removeEventListener("resize", handleViewportChange);
      viewport?.removeEventListener("scroll", handleViewportChange);
    };
  }, []);

  useEffect(() => {
    if (typeof window === "undefined") return;
    if (isStatsMode || isWhiteboardMode) return;

    const onBeforeUnload = (event: BeforeUnloadEvent) => {
      const hasActiveDraft = loadQuickBoardDraft(boardStorageNamespace).draft != null;
      const shouldWarn = hasActiveDraft || hasUnsavedBoardChanges();
      if (!shouldWarn) return;
      event.preventDefault();
      event.returnValue = "Save your board in My Boards before leaving or refreshing.";
    };

    window.addEventListener("beforeunload", onBeforeUnload);
    return () => {
      window.removeEventListener("beforeunload", onBeforeUnload);
    };
  }, [isStatsMode, isWhiteboardMode]);

  useEffect(() => {
    whiteboardCountsRef.current = {
      blue: whiteboardBlueCount,
      red: whiteboardRedCount,
    };
  }, [whiteboardBlueCount, whiteboardRedCount]);

  useEffect(() => {
    whiteboardTeamColorsRef.current = {
      blue: whiteboardBlueColor,
      red: whiteboardRedColor,
    };
  }, [whiteboardBlueColor, whiteboardRedColor]);

  useEffect(() => {
    if (isStatsMode) return;
    const host = hostRef.current;
    if (!host) return;

    let disposed = false;
    let destroySurface: (() => void) | null = null;
    let reflowRafId1: number | null = null;
    let reflowRafId2: number | null = null;

    const mountSurface = () => {
    void createTacticalPadLiteSurface(host, {
      sport,
      surfaceVariant: isWhiteboardMode ? "whiteboard" : "tactical",
      pitchTheme: isWhiteboardMode ? undefined : resolveSurfacePitchTheme(slateSurface, sport),
      whiteboardTeamCounts: isWhiteboardMode ? whiteboardCountsRef.current : undefined,
      whiteboardTeamColors: whiteboardTeamColorsRef.current,
      whiteboardDrawColor: isWhiteboardMode ? whiteboardPenColor : tacticalPenColor,
      tacticalTokenStyle,
      compactPlayerTokens: isCompactPlayerTokens,
      miniPlayerTokens: isMiniPlayerTokens,
      tokenSettingsSurface: slateSurface,
      initialRoster: resolveSurfaceInitialRoster(slateSurface),
      practiceAreas: surfaceUsesPracticeAreas(slateSurface),
      onPracticeAreaSelectionChange: (selection) => {
        if (disposed) return;
        setPracticeAreaSelection(selection);
      },
      onAngledZoneEditChange: (state) => {
        if (disposed) return;
        setAngledZoneEdit(state);
      },
      onPlayerTokenSettingsChange: (settings) => {
        if (disposed) return;
        setTacticalTokenStyle(settings.style);
        applyPlayerTokenSize(settings.size);
      },
      onPhaseCountChange: (count) => {
        if (!disposed) {
          setPhaseCount(count);
        }
      },
      onPhaseCursorChange: (cursor) => {
        if (!disposed) {
          setPhaseCursor(cursor);
        }
      },
      onPlaybackStateChange: (state) => {
        if (disposed) return;
        isPlaybackLockedRef.current = state.isPlaying || state.isPaused;
        setIsPlaying(state.isPlaying);
        setIsPaused(state.isPaused);
      },
      onFreeDrawStateChange: (state) => {
        if (disposed) return;
        setIsFreeDrawCaptureMode(state.isFreeDrawCaptureMode);
      },
      onShapeLockChange: (state) => {
        if (disposed) return;
        setShapeLockModeState(state.mode);
        setShapeLockMemberCount(state.memberIds.length);
      },
      onShapeLinksChange: (state) => {
        if (disposed) return;
        setShapeLinksState(state);
      },
      onItemMove: (itemId, x, y) => {
        if (disposed) return;
        const nextX = Math.max(0, Math.min(100, x));
        const nextY = Math.max(0, Math.min(100, y));
        setItems((previous) =>
          previous.map((item) =>
            item.id === itemId
              ? {
                  ...item,
                  x: nextX,
                  y: nextY,
                }
              : item,
          ),
        );
      },
      onSelectedItemChange: (itemId) => {
        if (disposed) return;
        setSelectedItemId(itemId);
      },
      onTacticalPlayerDoubleTap: ({ playerId, clientX, clientY }) => {
        if (disposed || isWhiteboardMode || shouldBlockPortraitInputRef.current || isFullViewRef.current) return;
        const player = surfaceRef.current?.getTacticalPlayer(playerId);
        if (!player) return;
        setKitEditorTab("base");
        setKitEditorState({
          playerId: player.id,
          anchorLeft: clientX,
          anchorTop: clientY,
          revision: 0,
        });
      },
    }).then((surface) => {
      if (disposed) {
        surface.destroy();
        return;
      }
      surfaceRef.current = surface;
      destroySurface = surface.destroy;
      if (GOAL_VIEW_ENABLED && !isWhiteboardMode) {
        // Tactical Player is gaelic-only (the internal rugby Slate stays Classic) and flag-gated.
        const tp = TACTICAL_PLAYER_ENABLED ? createTacticalPlayerController(surface, { supported: sport === "gaelic" }) : null;
        // The lens must hand the world back before the surface is destroyed.
        // Opt-in real-device frame-cadence probe (owner testing): only with ?tpstats in a Tactical Player build.
        let disposePerfProbe: (() => void) | null = null;
        let perfProbeStopped = false;
        if (tp && new URLSearchParams(window.location.search).has("tpstats")) {
          void import("../experimental/goal-view/tacticalPlayer/tacticalPlayerPerfProbe").then((m) => {
            if (perfProbeStopped) return;
            disposePerfProbe = m.startTacticalPlayerPerfProbe({ getCanvas: () => surface.getCanvas(), controller: tp });
          });
        }
        destroySurface = () => {
          perfProbeStopped = true;
          disposePerfProbe?.();
          releaseGoalViewRef.current();
          tp?.destroy();
          surface.destroy();
        };
        setTacticalPlayer(tp);
        setGoalViewHost(createSlateGoalViewHost(surface, resolveSurfacePitchTheme(slateSurface, sport), tp ? () => tp.overlay : undefined));
      }
      const initialDrawTool = isWhiteboardMode ? whiteboardTool : tacticalTool;
      const initialDrawColor = isWhiteboardMode ? whiteboardPenColor : tacticalPenColor;
      surface.setPlaybackSpeedMultiplier(playbackSpeedMultiplierRef.current);
      surface.setWhiteboardDrawTool(initialDrawTool);
      surface.setWhiteboardDrawColor(initialDrawColor);
      if (!isWhiteboardMode) {
        surface.setItems(items);
        const initialSurfaceItemMode: ItemMode =
          itemMode === "edit" && tacticalTool === "move" && !(isPlaying || isPaused)
            ? "edit"
            : "locked";
        surface.setItemMode(initialSurfaceItemMode);
        surface.setPossessionPassMode(false);
        const initialSnapshot = captureQuickBoardSnapshot(surface);
        boardBaselineSignatureRef.current = serializeBoardState(initialSnapshot);
        const query = new URLSearchParams(window.location.search);
        const boardIdFromQuery = query.get("boardId")?.trim() ?? "";
        if (boardIdFromQuery.length > 0) {
          const hasPendingDraft = loadQuickBoardDraft(boardStorageNamespace).draft != null;
          handleOpenSavedBoard(boardIdFromQuery, hasPendingDraft);
          query.delete("boardId");
          const nextQuery = query.toString();
          const nextUrl = `${window.location.pathname}${nextQuery.length > 0 ? `?${nextQuery}` : ""}${window.location.hash}`;
          window.history.replaceState(window.history.state, "", nextUrl);
        }
      }
      setBoardSurfaceReadyNonce((previous) => previous + 1);
      if (!isWhiteboardMode) {
        syncTeamCounts();
      }
      // Use surfaceRef.current (not the captured `surface`) and guard on
      // `disposed`, matching every other callback in this effect — prevents a
      // stale reflow() call from reaching an already-destroyed renderer if
      // cleanup runs before these two rAFs fire.
      reflowRafId1 = window.requestAnimationFrame(() => {
        reflowRafId2 = window.requestAnimationFrame(() => {
          if (disposed) return;
          surfaceRef.current?.reflow();
        });
      });
    });
    };
    // EXPERIMENTAL Goal View: its module must load before the surface creates
    // its Pixi renderer (Pixi's mesh pipe is only given to renderers created
    // after it registers). Compiled out when the flag is off.
    if (GOAL_VIEW_ENABLED) {
      void preloadGoalViewBeforeShell().then(() => {
        if (!disposed) mountSurface();
      });
    } else {
      mountSurface();
    }

    return () => {
      disposed = true;
      if (reflowRafId1 != null) window.cancelAnimationFrame(reflowRafId1);
      if (reflowRafId2 != null) window.cancelAnimationFrame(reflowRafId2);
      surfaceRef.current = null;
      // Shape Lock is per-surface transient state; clear it when the surface is
      // torn down so a fresh surface never inherits a stale selection panel.
      setShapeLockModeState("off");
      setShapeLockMemberCount(0);
      // Shape Links select-mode is also per-surface transient state (the
      // links themselves live in board state and reload with the next surface).
      setShapeLinksState({
        isSelectMode: false,
        selectedCount: 0,
        isSelectionClosed: false,
        showShapeLinks: true,
        links: [],
      });
      setIsShapeLinksPanelOpen(false);
      setPracticeAreaSelection(null);
      if (GOAL_VIEW_ENABLED) setGoalViewHost(null);
      setTacticalPlayer(null);
      destroySurface?.();
    };
  }, [isStatsMode, isWhiteboardMode]);

  useEffect(() => {
    if (isStatsMode) return;
    const surface = surfaceRef.current;
    if (!surface) return;
    const activeDrawTool = isWhiteboardMode ? whiteboardTool : effectiveTacticalTool;
    const activeDrawColor = isWhiteboardMode ? whiteboardPenColor : tacticalPenColor;
    surface.setWhiteboardDrawTool(activeDrawTool);
    surface.setWhiteboardDrawColor(activeDrawColor);
  }, [isStatsMode, isWhiteboardMode, whiteboardTool, whiteboardPenColor, effectiveTacticalTool, tacticalPenColor]);

  useEffect(() => {
    if (isStatsMode) return;
    surfaceRef.current?.setPlaybackSpeedMultiplier(playbackSpeedMultiplier);
  }, [isStatsMode, playbackSpeedMultiplier]);

  useEffect(() => {
    if (isStatsMode) return;
    const surface = surfaceRef.current;
    if (!surface) return;
    surface.setWhiteboardTeamConfig({
      counts: whiteboardCountsRef.current,
      colors: whiteboardTeamColorsRef.current,
    });
  }, [isStatsMode, whiteboardBlueCount, whiteboardRedCount, whiteboardBlueColor, whiteboardRedColor]);

  useEffect(() => {
    if (isStatsMode || isWhiteboardMode) return;
    surfaceRef.current?.setItems(items);
  }, [isStatsMode, isWhiteboardMode, items]);

  const handlePlayerTokenStyleChange = (style: TacticalPlayerTokenStyle) => {
    const surface = surfaceRef.current;
    if (!surface) return;
    surface.setTacticalTokenStyle(style);
    setTacticalTokenStyle(style);
    persistBoardDraftRef.current?.();
  };

  const handlePlayerTokenSizeChange = (size: PlayerTokenSize) => {
    const surface = surfaceRef.current;
    if (!surface) return;
    const flags = playerTokenSizeFlags(size);
    surface.setCompactPlayerTokens(flags.compact);
    surface.setMiniPlayerTokens(flags.mini);
    applyPlayerTokenSize(size);
    persistBoardDraftRef.current?.();
  };

  useEffect(() => {
    if (!actionsOpen) {
      setPlayerTokensSubmenuOpen(false);
      setSurfaceSubmenuOpen(false);
    }
  }, [actionsOpen]);

  useEffect(() => {
    if (isStatsMode || isWhiteboardMode) return;
    if (!isBoardDraftCheckComplete) return;
    if (pendingRecoveredBoardDraft) return;
    const persistDraft = () => {
      const surface = surfaceRef.current;
      if (!surface) return;
      // Playback guard: while playing or paused mid-segment, player/ball
      // positions are live interpolated values, not a real phase state.
      // Skip this tick — the next non-playback tick persists normally once
      // playback stops (positions return to the last phase snapshot).
      if (isPlaybackLockedRef.current) return;
      // Guided-tour practice board: never persisted as a recoverable draft.
      if (tourPracticeActiveRef.current) return;
      const snapshot = captureQuickBoardSnapshot(surface);
      if (!snapshot) return;
      const signature = serializeBoardState(snapshot);
      if (!signature) return;
      if (!boardBaselineSignatureRef.current) {
        boardBaselineSignatureRef.current = signature;
      }
      const currentAnnotations = textAnnotationsRef.current;
      const annotationsSig = JSON.stringify(currentAnnotations);
      const isDirty = boardBaselineSignatureRef.current !== signature
        || annotationsSig !== textAnnotationsBaselineRef.current;
      if (!isDirty) {
        if (lastBoardDraftSignatureRef.current !== null) clearActiveBoardDraft();
        return;
      }
      const draftKey = signature + ":ta:" + annotationsSig;
      if (lastBoardDraftSignatureRef.current === draftKey) return;
      const snapshotFull = currentAnnotations.length > 0
        ? { ...snapshot, textAnnotations: currentAnnotations }
        : snapshot;
      const persisted = saveQuickBoardDraft(withQuickBoardSurface(snapshotFull, slateSurface), boardStorageNamespace);
      if (!persisted) return;
      lastBoardDraftSignatureRef.current = draftKey;
    };
    const persistWhenHidden = () => {
      if (document.visibilityState === "hidden") persistDraft();
    };
    persistBoardDraftRef.current = persistDraft;
    const intervalId = window.setInterval(persistDraft, 1200);
    document.addEventListener("visibilitychange", persistWhenHidden);
    window.addEventListener("pagehide", persistDraft);
    window.addEventListener("beforeunload", persistDraft);
    return () => {
      persistBoardDraftRef.current = null;
      window.clearInterval(intervalId);
      document.removeEventListener("visibilitychange", persistWhenHidden);
      window.removeEventListener("pagehide", persistDraft);
      window.removeEventListener("beforeunload", persistDraft);
    };
  }, [isStatsMode, isWhiteboardMode, isBoardDraftCheckComplete, pendingRecoveredBoardDraft]);

  useEffect(() => {
    if (isStatsMode || isWhiteboardMode) {
      setIsRecoveredBoardPromptVisible(false);
      return;
    }
    if (!pendingRecoveredBoardDraft) {
      setIsRecoveredBoardPromptVisible(false);
      return;
    }
    const currentSignature = captureCurrentBoardSignature();
    if (!currentSignature) return;
    const draftSignature = serializeBoardState(withTokenSettingsDefault(pendingRecoveredBoardDraft, slateSurface));
    const draftAnnotationsMatch = JSON.stringify(pendingRecoveredBoardDraft.textAnnotations ?? [])
      === JSON.stringify(textAnnotationsRef.current);
    if (!draftSignature || (draftSignature === currentSignature && draftAnnotationsMatch)) {
      clearActiveBoardDraft();
      setPendingRecoveredBoardDraft(null);
      setIsRecoveredBoardPromptVisible(false);
      return;
    }
    setIsRecoveredBoardPromptVisible(true);
  }, [isStatsMode, isWhiteboardMode, pendingRecoveredBoardDraft, boardSurfaceReadyNonce]);

  useEffect(() => {
    if (isStatsMode || isWhiteboardMode || !shouldBlockPortraitInput) return;
    setToolsOpen(false);
    setKitEditorState(null);
    setMovementModePillSelection("move");
    setItemMode("locked");
    setTacticalTool("move");
    const surface = surfaceRef.current;
    if (!surface) return;
    surface.setItemMode("locked");
    surface.setWhiteboardDrawTool("move");
  }, [shouldBlockPortraitInput, isStatsMode, isWhiteboardMode]);

  const isPlaybackLocked = isPlaying || isPaused;
  const hasBallOnPitch = items.some((item) => isBallItemType(item.type));
  // Free Multi-Ball: derived only, never persisted or toggled directly — the
  // ball count itself is the single source of truth (see the Ball popup and
  // onSelectBallSize below).
  const realBallCount = items.filter((item) => isBallItemType(item.type)).length;
  const isMultiBall = realBallCount > 1;
  const selectedBallItemId =
    selectedItemId != null &&
    items.some((item) => item.id === selectedItemId && isBallItemType(item.type))
      ? selectedItemId
      : null;
  const isAddPhaseBlocked = isPlaybackLocked;
  const playbackSpeedOptionIndex = Math.max(
    0,
    PLAYBACK_SPEED_OPTIONS.findIndex((option) => option.multiplier === playbackSpeedMultiplier),
  );
  const playbackSpeedLabel = PLAYBACK_SPEED_OPTIONS[playbackSpeedOptionIndex]?.label ?? "1.0x";
  const playbackSpeedTrackFillPercent =
    (playbackSpeedOptionIndex / Math.max(1, PLAYBACK_SPEED_OPTIONS.length - 1)) * 100;
  const playbackSpeedSliderStyle = {
    ...PLAYBACK_SPEED_SLIDER_STYLE,
    "--speed-track": `linear-gradient(90deg, rgba(34, 197, 94, 0.95) 0%, rgba(34, 197, 94, 0.95) ${playbackSpeedTrackFillPercent}%, rgba(255, 255, 255, 0.9) ${playbackSpeedTrackFillPercent}%, rgba(255, 255, 255, 0.9) 100%)`,
  } as CSSProperties;
  const effectiveItemMode: ItemMode =
    shouldBlockPortraitInput || (itemMode !== "edit" || effectiveTacticalTool !== "move" || isPlaybackLocked)
      ? "locked"
      : "edit";

  useEffect(() => {
    if (isStatsMode || isWhiteboardMode) return;
    surfaceRef.current?.setItemMode(effectiveItemMode);
  }, [isStatsMode, isWhiteboardMode, effectiveItemMode]);

  useEffect(() => {
    if (isStatsMode || isWhiteboardMode) return;
    const surface = surfaceRef.current;
    if (!surface) return;
    const isPossessionPassModeActive = !shouldBlockPortraitInput && movementModePillSelection === "ball";
    surface.setPossessionPassMode(isPossessionPassModeActive);
  }, [isStatsMode, isWhiteboardMode, shouldBlockPortraitInput, movementModePillSelection]);

  // Drive the board orientation from the single source of truth. Re-applies when
  // the device rotates or when a fresh surface becomes ready. setOrientation is
  // idempotent (no-op if unchanged) and only re-fits — it never touches board
  // state, so rotating the device cannot erase, duplicate or reset the board.
  useEffect(() => {
    if (isStatsMode || isWhiteboardMode) return;
    // EXPERIMENTAL Goal View owns the orientation while a goal view is active.
    if (goalViewActive) return;
    surfaceRef.current?.setOrientation(portraitQuarterTurns);
  }, [portraitQuarterTurns, boardSurfaceReadyNonce, isStatsMode, isWhiteboardMode, goalViewActive]);

  useEffect(() => {
    if (isStatsMode || isWhiteboardMode) return;
    if (tacticalTool !== "move") return;
    if (itemMode === "edit") {
      setMovementModePillSelection("move");
    }
  }, [isStatsMode, isWhiteboardMode, tacticalTool, itemMode]);

  // Milestone 4 — keep the pill in sync when the surface disables Free Draw
  // internally (e.g. after Add Phase commits the drawn path).
  useEffect(() => {
    if (isStatsMode || isWhiteboardMode) return;
    if (isFreeDrawCaptureMode) {
      setMovementModePillSelection("freeDraw");
      return;
    }
    if (movementModePillSelection === "freeDraw") {
      setMovementModePillSelection("move");
    }
  }, [isStatsMode, isWhiteboardMode, isFreeDrawCaptureMode, movementModePillSelection]);

  useEffect(() => {
    if (!isWhiteboardMode) return;
    const syncBubblePosition = () => {
      const viewport = getViewportRect();
      setWhiteboardBubblePosition((prev) => {
        const next =
          prev == null ? getDefaultWhiteboardBubblePosition(viewport) : clampWhiteboardBubblePosition(prev, viewport);
        if (prev && Math.abs(prev.left - next.left) < 0.5 && Math.abs(prev.top - next.top) < 0.5) {
          return prev;
        }
        return next;
      });
    };

    syncBubblePosition();
    window.addEventListener("resize", syncBubblePosition);
    const viewport = window.visualViewport;
    viewport?.addEventListener("resize", syncBubblePosition);
    viewport?.addEventListener("scroll", syncBubblePosition);

    return () => {
      window.removeEventListener("resize", syncBubblePosition);
      viewport?.removeEventListener("resize", syncBubblePosition);
      viewport?.removeEventListener("scroll", syncBubblePosition);
    };
  }, [isWhiteboardMode]);

  useEffect(() => {
    if (!isWhiteboardMode || !whiteboardBubbleOpen) return;

    const measureMenu = () => {
      const rect = whiteboardBubbleMenuRef.current?.getBoundingClientRect();
      if (!rect) return;
      setWhiteboardBubbleMenuSize((prev) => {
        if (Math.abs(prev.width - rect.width) < 0.5 && Math.abs(prev.height - rect.height) < 0.5) {
          return prev;
        }
        return { width: rect.width, height: rect.height };
      });
    };

    measureMenu();
    const rafId = window.requestAnimationFrame(measureMenu);
    window.addEventListener("resize", measureMenu);
    const viewport = window.visualViewport;
    viewport?.addEventListener("resize", measureMenu);
    viewport?.addEventListener("scroll", measureMenu);

    return () => {
      window.cancelAnimationFrame(rafId);
      window.removeEventListener("resize", measureMenu);
      viewport?.removeEventListener("resize", measureMenu);
      viewport?.removeEventListener("scroll", measureMenu);
    };
  }, [isWhiteboardMode, whiteboardBubbleOpen]);

  useEffect(() => {
    if (isWhiteboardMode || !quickShareOpen) return;

    const handlePointerDownOutside = (event: PointerEvent) => {
      const target = event.target as Node | null;
      if (!target) return;
      if (actionsBubbleButtonRef.current?.contains(target)) return;
      if (actionsMenuRef.current?.contains(target)) return;
      if (quickSharePopoverRef.current?.contains(target)) return;
      setQuickShareOpen(false);
    };
    const handleEscape = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      setQuickShareOpen(false);
    };

    document.addEventListener("pointerdown", handlePointerDownOutside);
    window.addEventListener("keydown", handleEscape);
    return () => {
      document.removeEventListener("pointerdown", handlePointerDownOutside);
      window.removeEventListener("keydown", handleEscape);
    };
  }, [isWhiteboardMode, quickShareOpen]);

  useEffect(() => {
    if (isWhiteboardMode || !myBoardsOpen) return;

    const handlePointerDownOutside = (event: PointerEvent) => {
      const target = event.target as Node | null;
      if (!target) return;
      if (actionsBubbleButtonRef.current?.contains(target)) return;
      if (actionsMenuRef.current?.contains(target)) return;
      if (myBoardsPopoverRef.current?.contains(target)) return;
      setMyBoardsOpen(false);
    };
    const handleEscape = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      setMyBoardsOpen(false);
    };

    document.addEventListener("pointerdown", handlePointerDownOutside);
    window.addEventListener("keydown", handleEscape);
    return () => {
      document.removeEventListener("pointerdown", handlePointerDownOutside);
      window.removeEventListener("keydown", handleEscape);
    };
  }, [isWhiteboardMode, myBoardsOpen]);

  useEffect(() => {
    if (isWhiteboardMode || isStatsMode || !coachingClipOpen) return;

    const handlePointerDownOutside = (event: PointerEvent) => {
      // A ConfirmSheet (e.g. the "New Slide" confirmation) renders outside the
      // panel ref — tapping its Cancel/confirm buttons must not be treated as
      // an outside click that dismisses the Coaching Clip panel underneath it.
      if (confirmSheet) return;
      const target = event.target as Node | null;
      if (!target) return;
      if (actionsBubbleButtonRef.current?.contains(target)) return;
      if (actionsMenuRef.current?.contains(target)) return;
      if (coachingClipPanelRef.current?.contains(target)) return;
      // The whole point of this panel is to stay open while the coach
      // annotates the board (dragging players, drawing, placing labels) —
      // interacting with the pitch itself must not be treated as "outside".
      if (hostRef.current?.contains(target)) return;
      setCoachingClipOpen(false);
    };
    const handleEscape = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      if (confirmSheet) return;
      event.preventDefault();
      setCoachingClipOpen(false);
    };

    document.addEventListener("pointerdown", handlePointerDownOutside);
    window.addEventListener("keydown", handleEscape);
    return () => {
      document.removeEventListener("pointerdown", handlePointerDownOutside);
      window.removeEventListener("keydown", handleEscape);
    };
  }, [isWhiteboardMode, isStatsMode, coachingClipOpen, confirmSheet]);

  useEffect(() => {
    if (isWhiteboardMode || !quickShareOnboardingOpen) return;

    const handlePointerDownOutside = (event: PointerEvent) => {
      const target = event.target as Node | null;
      if (!target) return;
      if (quickShareOnboardingCardRef.current?.contains(target)) return;
      dismissQuickShareOnboarding(false);
    };
    const handleEscape = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      dismissQuickShareOnboarding(false);
    };

    document.addEventListener("pointerdown", handlePointerDownOutside);
    window.addEventListener("keydown", handleEscape);
    return () => {
      document.removeEventListener("pointerdown", handlePointerDownOutside);
      window.removeEventListener("keydown", handleEscape);
    };
  }, [isWhiteboardMode, quickShareOnboardingOpen]);

  useEffect(() => {
    if (!quickShareOnboardingOpen) {
      setQuickShareOnboardingEntered(false);
      return;
    }
    const rafId = window.requestAnimationFrame(() => {
      setQuickShareOnboardingEntered(true);
    });
    return () => {
      window.cancelAnimationFrame(rafId);
    };
  }, [quickShareOnboardingOpen]);

  useEffect(() => {
    if (isWhiteboardMode || !actionsOpen) return;

    const handlePointerDownOutside = (event: PointerEvent) => {
      const target = event.target as Node | null;
      if (!target) return;
      if (actionsBubbleButtonRef.current?.contains(target)) return;
      if (actionsMenuRef.current?.contains(target)) return;
      if (quickSharePopoverRef.current?.contains(target)) return;
      if (myBoardsPopoverRef.current?.contains(target)) return;
      setActionsOpen(false);
      setQuickShareOpen(false);
      setMyBoardsOpen(false);
    };
    const handleEscape = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      setActionsOpen(false);
      setQuickShareOpen(false);
      setMyBoardsOpen(false);
    };

    document.addEventListener("pointerdown", handlePointerDownOutside);
    window.addEventListener("keydown", handleEscape);
    return () => {
      document.removeEventListener("pointerdown", handlePointerDownOutside);
      window.removeEventListener("keydown", handleEscape);
    };
  }, [isWhiteboardMode, actionsOpen]);

  useEffect(() => {
    if (!isWhiteboardMode || !whiteboardBubbleOpen) return;

    const handlePointerDownOutside = (event: PointerEvent) => {
      const target = event.target as Node | null;
      if (!target) return;
      if (whiteboardBubbleButtonRef.current?.contains(target)) return;
      if (whiteboardBubbleMenuRef.current?.contains(target)) return;
      setWhiteboardBubbleOpen(false);
    };

    document.addEventListener("pointerdown", handlePointerDownOutside);
    return () => {
      document.removeEventListener("pointerdown", handlePointerDownOutside);
    };
  }, [isWhiteboardMode, whiteboardBubbleOpen]);

  const handlePlayPress = () => {
    if (isPaused) {
      surfaceRef.current?.resumePlayback();
    } else {
      surfaceRef.current?.play();
    }
    setToolsOpen(false);
    setControlsOpen(false);
  };

  const handlePausePress = () => {
    surfaceRef.current?.pausePlayback();
    setControlsOpen(false);
  };

  // Full View: the same live board with the editor chrome removed. Players,
  // ball and items stay directly draggable under the normal engine rules;
  // authoring states are cleared on entry and their UI stays hidden.
  // Entering/exiting only toggles page UI; it never touches board state.
  const isCanvasRecordingActive = recordPhaseSuspendsPracticeAreas(slateRecordPhase);
  const enterFullView = () => {
    // Blocked while recording: entering resizes the recorded canvas.
    if (isWhiteboardMode || isCanvasRecordingActive || isFullViewRef.current) return;
    const surface = surfaceRef.current;
    surface?.cancelActiveInteraction();
    surface?.clearPracticeAreaSelection();
    surface?.setFreeDrawCaptureMode(false);
    if (shapeLockMode !== "off") surface?.setShapeLockMode("off");
    if (shapeLinksState.isSelectMode) surface?.setShapeLinkSelectMode(false);
    setIsShapeLinksPanelOpen(false);
    setActionsOpen(false);
    setQuickShareOpen(false);
    setQuickShareOnboardingOpen(false);
    setBoardShareOpen(false);
    setMyBoardsOpen(false);
    setCoachingClipOpen(false);
    setControlsOpen(false);
    setBallPopupStep(null);
    setToolsOpen(false);
    setPhasesOpen(false);
    setKitEditorState(null);
    setConfirmSheet(null);
    setShowLabelModal(false);
    setPendingLabelDraft(null);
    setShowBgPicker(false);
    setBgPositionerDataUrl(null);
    isFullViewRef.current = true;
    setIsFullView(true);
    if (!fullViewHistoryRef.current) {
      window.history.pushState(
        { ...(window.history.state as Record<string, unknown> | null), slateFullView: true },
        "",
        window.location.href,
      );
      fullViewHistoryRef.current = true;
    }
  };
  // Leaving resizes the canvas, so a clip in progress is finished first
  // (or a countdown cancelled) rather than recorded across the resize.
  const finishRecordingBeforeResize = () => {
    if (slateRecordPhase === "recording") slateStopRecording();
    else if (slateRecordPhase === "countdown") slateDismissRecord();
  };
  const exitFullView = () => {
    finishRecordingBeforeResize();
    isFullViewRef.current = false;
    setIsFullView(false);
    if (fullViewHistoryRef.current) {
      // Remove our own history entry; the popstate it fires is ignored below.
      fullViewHistoryRef.current = false;
      window.history.back();
    }
  };

  const handleToolsBackdropPointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (event.target !== event.currentTarget) return;
    setToolsOpen(false);
  };

  const handlePlaybackSpeedChange = (event: ChangeEvent<HTMLInputElement>) => {
    const nextIndex = Number.parseInt(event.target.value, 10);
    if (!Number.isFinite(nextIndex)) return;
    const boundedIndex = Math.max(0, Math.min(PLAYBACK_SPEED_OPTIONS.length - 1, nextIndex));
    const nextSpeed = PLAYBACK_SPEED_OPTIONS[boundedIndex]?.multiplier;
    if (nextSpeed == null) return;
    setPlaybackSpeedMultiplier(nextSpeed);
  };

  const phaseItems = Array.from({ length: phaseCount }, (_, index) => index + 1);
  const activeTacticalPenColor = tacticalPenColor;
  const refreshSavedBoards = () => {
    setSavedBoards(loadAllBoards(boardStorageNamespace));
  };
  // Routine success feedback fades after 4 s; errors and actionable warnings stay until
  // dismissed or replaced (see classifyBoardNotice).
  const showQuickBoardNotice = (message: string) => {
    showBoardToast(message, { sticky: classifyBoardNotice(message) === "attention" });
  };
  const captureCurrentBoardSnapshot = (): QuickBoardBoardState | null => {
    const surface = surfaceRef.current;
    if (!surface || isWhiteboardMode || isStatsMode) return null;
    return captureQuickBoardSnapshot(surface);
  };
  const captureCurrentBoardSignature = (): string | null => {
    const snapshot = captureCurrentBoardSnapshot();
    return serializeBoardState(snapshot);
  };
  const hasUnsavedBoardChanges = (): boolean => {
    const currentSignature = captureCurrentBoardSignature();
    if (!currentSignature) return false;
    const baselineSignature = boardBaselineSignatureRef.current;
    if (!baselineSignature) return true;
    if (currentSignature !== baselineSignature) return true;
    return JSON.stringify(textAnnotations) !== textAnnotationsBaselineRef.current;
  };
  const clearActiveBoardDraft = () => {
    clearQuickBoardDraft(boardStorageNamespace);
    lastBoardDraftSignatureRef.current = null;
  };
  const extractItemsFromBoardState = (boardState: QuickBoardBoardState): TacticalItem[] =>
    Array.isArray(boardState.items)
      ? boardState.items
          .map((entry) => {
            if (!entry || typeof entry !== "object") return null;
            const item = entry as Record<string, unknown>;
            const id = typeof item.id === "string" ? item.id.trim() : "";
            const type = item.type;
            const x = typeof item.x === "number" && Number.isFinite(item.x) ? Math.max(0, Math.min(100, item.x)) : null;
            const y = typeof item.y === "number" && Number.isFinite(item.y) ? Math.max(0, Math.min(100, item.y)) : null;
            if (
              id.length <= 0 ||
              x == null ||
              y == null ||
              (type !== "cone" &&
                type !== "discCone" &&
                type !== "pole" &&
                type !== "miniGoal" &&
                type !== "gaaGoal" &&
                type !== "mannequin" &&
                type !== "ladder" &&
                type !== "hurdle" &&
                type !== "tackleBag" &&
                type !== "footballSmall" &&
                type !== "football" &&
                type !== "footballLarge" &&
                type !== "sliotarSmall" &&
                type !== "sliotar" &&
                type !== "sliotarLarge" &&
                type !== "rugbyBall")
            ) {
              return null;
            }
            return {
              id,
              type,
              x,
              y,
              ...(typeof item.rotation === "number" && Number.isFinite(item.rotation) ? { rotation: item.rotation } : {}),
              ...(typeof item.scale === "number" && Number.isFinite(item.scale) ? { scale: item.scale } : {}),
            } satisfies TacticalItem;
          })
          .filter((entry): entry is TacticalItem => entry != null)
      : [];
  const withDiscardConfirm = (reason: "load" | "reset", action: () => void, hasPendingDraft = false) => {
    if (!shouldConfirmDiscard(reason, hasPendingDraft || hasUnsavedBoardChanges())) { action(); return; }
    const loadMessage = hasPendingDraft
      ? "Load this board and discard the recovered draft?"
      : "Load this board and discard unsaved changes on the current board?";
    const message = reason === "load" ? loadMessage : "Reset this board? Everything on it will be cleared.";
    setConfirmSheet({
      message,
      confirmLabel: "Discard & Continue",
      danger: true,
      onConfirm: () => { setConfirmSheet(null); action(); },
      onCancel: () => setConfirmSheet(null),
    });
  };
  const closeActionsMenu = () => {
    setActionsOpen(false);
    setQuickShareOpen(false);
    setMyBoardsOpen(false);
    setCoachingClipOpen(false);
  };
  const closeMyBoardsMenu = () => setMyBoardsOpen(false);
  const closeControlsMenu = () => setControlsOpen(false);
  const enterShapeLock = () => {
    // Shape Lock edits live positions with the Move tool; force it so tapping
    // players selects them and dragging moves the group.
    setTacticalTool("move");
    setMovementModePillSelection("move");
    surfaceRef.current?.setShapeLockMode("select");
    closeControlsMenu();
  };
  const confirmShapeLock = () => surfaceRef.current?.setShapeLockMode("active");
  const editShapeLockSelection = () => surfaceRef.current?.setShapeLockMode("select");
  const releaseShapeLock = () => surfaceRef.current?.setShapeLockMode("off");
  // Opens the panel itself (management view / empty state) — does not start
  // a selection. That happens only via the "+ Create Link" button inside it.
  const openShapeLinksPanel = () => {
    setIsShapeLinksPanelOpen(true);
    closeControlsMenu();
  };
  const enterShapeLinkSelect = () => {
    // Shape Links selection happens by tapping players with the Move tool,
    // same as Shape Lock's selection step.
    setTacticalTool("move");
    setMovementModePillSelection("move");
    setIsShapeLinksPanelOpen(true);
    surfaceRef.current?.setShapeLinkSelectMode(true);
    closeControlsMenu();
  };
  const cancelShapeLinkSelect = () => surfaceRef.current?.setShapeLinkSelectMode(false);
  const createShapeLinkFromSelection = () => surfaceRef.current?.createShapeLinkFromSelection();
  const deleteShapeLink = (shapeLinkId: string) => surfaceRef.current?.deleteShapeLink(shapeLinkId);
  const toggleShapeLinksVisible = () =>
    surfaceRef.current?.setShapeLinksVisible(!shapeLinksState.showShapeLinks);
  const dismissShapeLinksPanel = () => {
    // Closing while mid-selection cancels it too, rather than leaving an
    // invisible in-progress selection that taps would still be feeding.
    if (shapeLinksState.isSelectMode) {
      cancelShapeLinkSelect();
    }
    setIsShapeLinksPanelOpen(false);
  };
  const goHome = () => {
    closeActionsMenu();
    window.location.assign("/board");
  };
  // Tactical Sequence — the coach-facing name for the existing, already
  // audited Game Timing experience (src/features/vision-tactics/
  // TacticalPlaySurface.tsx, route unchanged). A capability reached from
  // within Tactical Slate, not a separate Home module — see goHome above
  // for the identical navigation pattern this mirrors. No Slate state is
  // translated or shared; this is a plain full-page navigation, same as
  // every other entry in this menu.
  const goToTacticalSequence = () => {
    closeActionsMenu();
    window.location.assign(TACTICAL_SEQUENCE_ROUTE);
  };
  // Surface switching is route-based (the same full-page navigation as Home
  // and Tactical Sequence above), never an in-place Pixi rebuild: each
  // surface mounts a fresh Slate with its own isolated board library and
  // autosave draft, so the board being left is preserved as that surface's
  // draft and recovered on return.
  const goToSurface = (targetSurface: TacticalSlateSurface) => {
    if (targetSurface === slateSurface) {
      setSurfaceSubmenuOpen(false);
      return;
    }
    closeActionsMenu();
    window.location.assign(TACTICAL_SLATE_SURFACE_ROUTES[targetSurface]);
  };
  const closeQuickShareMenu = () => setQuickShareOpen(false);
  const showShareTip = (message: string) => {
    if (shareTipTimerRef.current !== null) {
      window.clearTimeout(shareTipTimerRef.current);
    }
    setShareTipMessage(message);
    shareTipTimerRef.current = window.setTimeout(() => {
      setShareTipMessage(null);
      shareTipTimerRef.current = null;
    }, 4000);
  };
  const handleQuickShareRecordClip = () => {
    if (!slateCanRecord()) {
      showShareTip("Recording not supported in this browser.\niPhone: use Screen Recording from Control Centre.");
      return;
    }
    setSlateRecordPhase("panel");
  };
  const captureBoardSnapshotBlob = async (): Promise<Blob> => {
    const surface = surfaceRef.current;
    if (!surface) {
      throw new Error("Board not ready");
    }
    surface.pausePlayback();
    const file = await exportBoardSetupAsPng(surface, {
      // DOM text labels are flat-board positioned and hidden in (experimental)
      // Goal View, so a Goal View export leaves them out too.
      textAnnotations: goalViewActive ? [] : textAnnotationsRef.current,
      topDown: !goalViewActive,
      ...(surfaceUsesDarkWatermark(slateSurface) ? { watermarkColor: BOARD_PNG_WATERMARK_DARK_COLOR } : {}),
    });
    if (!file) {
      throw new Error("Could not generate board image");
    }
    return file;
  };
  const handleQuickShareSnapshot = () => {
    closeQuickShareMenu();
    setBoardShareOpen(true);
  };
  const openMyBoardsEntry = () => {
    setQuickShareOpen(false);
    setActionsOpen(false);
    refreshSavedBoards();
    setMyBoardsOpen(true);
  };
  const openCoachingClipEntry = () => {
    setQuickShareOpen(false);
    setActionsOpen(false);
    setMyBoardsOpen(false);
    setCoachingClipOpen(true);
  };
  const closeCoachingClipPanel = () => setCoachingClipOpen(false);
  const handleAddCoachingSlide = () => {
    // Coaching Slideshow is frozen for V1.5 alongside the background-image
    // picker it depends on (see SLATE_IMAGE_BG_ENABLED) — its only entry
    // point is already hidden, but this guard keeps the function itself from
    // ever opening a picker that no longer renders if it's ever reached by
    // another path in the future.
    if (!SLATE_IMAGE_BG_ENABLED) return;
    if (isWhiteboardMode || isStatsMode || shouldBlockPortraitInput) return;
    const surface = surfaceRef.current;
    if (!surface) return;
    // Reuses the same board-background picker as "New Board" (PR #210) — the
    // coach uploads/positions an image (or picks Blank Pitch), then annotates
    // with the existing Tactical Slate tools before tapping "Save as Slide".
    // Resetting the board is destructive, so confirm first — same as "New Board".
    setConfirmSheet({
      message: "Start a new slide? Unsaved board changes will be cleared.",
      confirmLabel: "New Slide",
      danger: true,
      onConfirm: () => {
        setConfirmSheet(null);
        coachingSlideFlowActiveRef.current = true;
        setShowBgPicker(true);
      },
      onCancel: () => setConfirmSheet(null),
    });
  };
  const resumeRecoveredBoardDraft = () => {
    const draft = pendingRecoveredBoardDraft;
    const surface = surfaceRef.current;
    if (!draft || !surface) {
      showQuickBoardNotice("Recovered board unavailable");
      setPendingRecoveredBoardDraft(null);
      setIsRecoveredBoardPromptVisible(false);
      return;
    }
    const restored = restoreQuickBoardSnapshot(surface, draft);
    if (!restored) {
      showQuickBoardNotice("Could not recover board");
      clearActiveBoardDraft();
      setPendingRecoveredBoardDraft(null);
      return;
    }
    // A recovered board opens on Move, matching the Draw panel: the draw tool
    // saved with the board (still kept in its data) is not re-activated.
    applyTacticalTool("move");
    const recoveredAnnotations = draft.textAnnotations ?? [];
    setItems(extractItemsFromBoardState(draft));
    setPhaseCount(Array.isArray(draft.phases) ? draft.phases.length : 0);
    setTextAnnotations(recoveredAnnotations);
    setTextToolActive(false);
    setIsPlaying(false);
    setIsPaused(false);
    setLoadedBoardName("Recovered draft");
    slateTour.exit();
    syncTeamCounts();
    // Keep the stored draft until the board is saved, discarded or superseded.
    // Resuming alone does not make the recovered work safe to delete.
    setPendingRecoveredBoardDraft(null);
    setIsRecoveredBoardPromptVisible(false);
    showQuickBoardNotice("Recovered unsaved board");
  };
  const discardRecoveredBoardDraft = () => {
    clearActiveBoardDraft();
    setPendingRecoveredBoardDraft(null);
    setIsRecoveredBoardPromptVisible(false);
    showQuickBoardNotice("Recovered board draft discarded");
  };
  // Returns true only when the board was actually persisted. Every failure path
  // also tells the guided tour (a no-op unless it is waiting on step 4), so the
  // tour can never advance or claim success on a failed save.
  const handleSaveCurrentBoard = (): boolean => {
    const failSave = (message: string, tourMessage: string = message): false => {
      showQuickBoardNotice(message);
      slateTour.reportSaveFailed(tourMessage);
      return false;
    };
    const surface = surfaceRef.current;
    if (!surface || isWhiteboardMode || isStatsMode) {
      return failSave("PáircVision Board not ready");
    }
    if (isPlaybackLocked) {
      return failSave("Stop playback before saving the board");
    }
    if (hasReachedQuickBoardSaveLimit(boardStorageNamespace)) {
      return failSave(
        `Board limit reached (${MAX_QUICKBOARD_SAVES}).\nDelete old boards or export/share important ones.`,
        `Your board was not saved: the ${MAX_QUICKBOARD_SAVES}-board limit is reached. Delete an old board in My Boards, then tap Save Current again, or Skip.`,
      );
    }
    const snapshot = captureQuickBoardSnapshot(surface);
    if (!snapshot) {
      return failSave("Could not capture board", "Your board was not saved: it could not be captured. Try again, or Skip.");
    }
    const now = new Date();
    const fallbackName = `Board ${now.toLocaleString("en-GB", {
      day: "2-digit",
      month: "short",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
      hour12: false,
    })}`;
    const boardStateToSave = textAnnotations.length > 0
      ? { ...snapshot, textAnnotations }
      : snapshot;
    const saved = saveBoard(
      { name: fallbackName, boardState: withQuickBoardSurface(boardStateToSave, slateSurface) },
      boardStorageNamespace,
    );
    if (!saved) {
      return failSave("Save failed", "Your board was not saved: this device could not store it. Free some space or Skip.");
    }
    boardBaselineSignatureRef.current = serializeBoardState(snapshot);
    textAnnotationsBaselineRef.current = JSON.stringify(textAnnotations);
    clearActiveBoardDraft();
    setPendingRecoveredBoardDraft(null);
    latestThumbnailSaveTokenRef.current += 1;
    const thumbnailSaveToken = latestThumbnailSaveTokenRef.current;
    refreshSavedBoards();
    showQuickBoardNotice("Board saved");
    setLastBoardSavedAtMillis(saved.updatedAt);
    void generateQuickBoardThumbnail(surface).then((thumbnail) => {
      if (!thumbnail) return;
      if (thumbnailSaveToken !== latestThumbnailSaveTokenRef.current) return;
      const updated = setBoardThumbnail(saved.id, thumbnail, boardStorageNamespace);
      if (!updated) return;
      refreshSavedBoards();
    });
    // Confirmed persistence: read the board back before the tour may advance.
    if (loadBoard(saved.id, boardStorageNamespace)) {
      slateTour.reportSaved();
    } else {
      slateTour.reportSaveFailed("Your board could not be confirmed as saved. Check My Boards, then try again, or Skip.");
    }
    return true;
  };
  // --- Guided tour: practice-board start -----------------------------------
  // The tour always runs on a fresh practice board. Nothing is ever discarded
  // silently: unresolved recovered drafts block the start, and unsaved work on
  // the current board must be saved (as a new, normal board) before the
  // practice board replaces it. Saved boards are never touched.
  const beginTourOnPracticeBoard = () => {
    const surface = surfaceRef.current;
    if (!surface) {
      showQuickBoardNotice("PáircVision Board not ready");
      return;
    }
    // The coach's own token appearance (style and size) is a preference, not
    // board content: carry it onto the practice board so starting the tour
    // never changes how their players look. Surface defaults are untouched.
    const keepTokenStyle = tacticalTokenStyle;
    const keepTokenSize = playerTokenSize;
    tourOwnsBoardResetRef.current = true;
    try {
      restoreCanonicalNewBoard(surface);
    } finally {
      tourOwnsBoardResetRef.current = false;
    }
    tourPracticeActiveRef.current = true;
    const surfaceDefaults = resolveSurfaceDefaultTokenSettings(slateSurface);
    if (keepTokenStyle !== surfaceDefaults.style || keepTokenSize !== surfaceDefaults.size) {
      handlePlayerTokenStyleChange(keepTokenStyle);
      handlePlayerTokenSizeChange(keepTokenSize);
      // Appearance only: the practice board is still pristine, so re-baseline
      // (as restoreCanonicalNewBoard does) to keep it from reading as edited.
      const pristine = captureCurrentBoardSnapshot();
      if (pristine) boardBaselineSignatureRef.current = serializeBoardState(pristine);
    }
    slateTour.start();
    // Restarting from step 1 keeps the step number unchanged, so open the
    // Controls popout explicitly rather than relying on the step-change effect.
    setControlsOpen(true);
  };
  const startGuidedTour = () => {
    tourOfferAnsweredRef.current = true;
    setTourOfferVisible(false);
    writeTacticalSlateTourState("offered");
    if (!tourSupported) return;
    if (goalViewActive) {
      showQuickBoardNotice("Switch back to Top-Down view to start the tour");
      return;
    }
    if (isPlaybackLocked) {
      showQuickBoardNotice("Stop playback before starting the tour");
      return;
    }
    closeActionsMenu();
    // Restarting a running tour: the board on screen is the tour's own practice board.
    if (slateTour.active) {
      beginTourOnPracticeBoard();
      return;
    }
    if (pendingRecoveredBoardDraft) {
      showQuickBoardNotice("Resume or discard your recovered board before starting the tour");
      return;
    }
    if (hasUnsavedBoardChanges()) {
      setConfirmSheet({
        title: "Save your board first?",
        message:
          "The tour uses a fresh practice board.\nYour current board has unsaved changes, so it will be saved to My Boards before the tour starts.",
        confirmLabel: "Save & Start",
        onConfirm: () => {
          setConfirmSheet(null);
          // Only start once the save is confirmed; on failure the board is left exactly as it is.
          if (handleSaveCurrentBoard()) beginTourOnPracticeBoard();
        },
        onCancel: () => setConfirmSheet(null),
      });
      return;
    }
    beginTourOnPracticeBoard();
  };
  const dismissTourOffer = () => {
    tourOfferAnsweredRef.current = true;
    setTourOfferVisible(false);
    writeTacticalSlateTourState("offered");
  };
  const handleOpenSavedBoard = (boardId: string, hasPendingDraft = pendingRecoveredBoardDraft !== null) => {
    const surface = surfaceRef.current;
    if (!surface) {
      showQuickBoardNotice("Board unavailable");
      return;
    }
    const saved = loadBoard(boardId, boardStorageNamespace);
    if (!saved) {
      showQuickBoardNotice("Board not found");
      refreshSavedBoards();
      return;
    }
    withDiscardConfirm("load", () => {
      const restored = restoreQuickBoardSnapshot(surface, saved.boardState);
      if (!restored) {
        showQuickBoardNotice("Load failed");
        return;
      }
      // A reopened board opens on Move, matching the Draw panel: the draw tool
      // saved with the board (still kept in its data) is not re-activated.
      applyTacticalTool("move");
      const loadedAnnotations = saved.boardState.textAnnotations ?? [];
      setItems(extractItemsFromBoardState(saved.boardState));
      setPhaseCount(Array.isArray(saved.boardState.phases) ? saved.boardState.phases.length : 0);
      setTextAnnotations(loadedAnnotations);
      setTextToolActive(false);
      setIsPlaying(false);
      setIsPaused(false);
      setMyBoardsOpen(false);
      setActionsOpen(false);
      setQuickShareOpen(false);
      boardBaselineSignatureRef.current = serializeBoardState(withTokenSettingsDefault(saved.boardState, slateSurface));
      textAnnotationsBaselineRef.current = JSON.stringify(loadedAnnotations);
      clearActiveBoardDraft();
      setPendingRecoveredBoardDraft(null);
      showQuickBoardNotice("Board loaded");
      setLoadedBoardName(saved.name);
      slateTour.exit();
      syncTeamCounts();
    }, hasPendingDraft);
  };
  const lastBoardSavedLabel =
    lastBoardSavedAtMillis != null ? formatBoardUpdatedAt(lastBoardSavedAtMillis) : null;
  // The "Last saved / Loaded" lines are a transient confirmation, not a permanent HUD. They show
  // only when their text changes (a real save, load or recovery), so repeated autosaves, which
  // never touch these values, cannot re-trigger them.
  const boardStatusLines = [
    lastBoardSavedLabel ? `Last saved: ${lastBoardSavedLabel}` : null,
    loadedBoardName ? `Loaded: ${loadedBoardName}` : null,
  ].filter((line): line is string => line !== null);
  const boardStatusKey = boardStatusLines.join("\n");
  useEffect(() => {
    if (boardStatusKey.length === 0) return;
    showBoardStatus(boardStatusKey.split("\n"));
  }, [boardStatusKey, showBoardStatus]);
  const handleRenameBoard = (boardId: string, currentName: string) => {
    setConfirmSheet({
      variant: "prompt",
      message: "Rename board",
      promptDefault: currentName,
      confirmLabel: "Rename",
      onConfirm: (drafted) => {
        setConfirmSheet(null);
        if (!drafted?.trim()) return;
        const renamed = renameBoard(boardId, sanitizeBoardName(drafted), boardStorageNamespace);
        if (!renamed) { showQuickBoardNotice("Rename failed"); return; }
        refreshSavedBoards();
        showQuickBoardNotice("Board renamed");
      },
      onCancel: () => setConfirmSheet(null),
    });
  };
  const handleDuplicateBoard = (boardId: string) => {
    const duplicated = duplicateBoard(boardId, boardStorageNamespace);
    if (!duplicated) {
      showQuickBoardNotice("Duplicate failed");
      return;
    }
    refreshSavedBoards();
    showQuickBoardNotice("Board duplicated");
  };
  const handleDeleteBoard = (boardId: string, name: string) => {
    setConfirmSheet({
      message: `Delete "${name}"?`,
      confirmLabel: "Delete",
      danger: true,
      onConfirm: () => {
        setConfirmSheet(null);
        const deleted = deleteBoard(boardId, boardStorageNamespace);
        if (!deleted) { showQuickBoardNotice("Delete failed"); return; }
        refreshSavedBoards();
        showQuickBoardNotice("Board deleted");
      },
      onCancel: () => setConfirmSheet(null),
    });
  };
  const dismissQuickShareOnboarding = (openQuickShareAfter = false) => {
    setQuickShareOnboardingOpen(false);
    setQuickShareOnboardingSeen(true);
    safeWriteLocalStorageFlag(QUICK_SHARE_ONBOARDING_STORAGE_KEY, true);
    if (openQuickShareAfter) {
      setQuickShareOpen(true);
    }
  };
  const openQuickShareEntry = () => {
    closeActionsMenu();
    setQuickShareOpen(true);
    if (quickShareOnboardingSeen) return;
    showShareTip("Best results:\nUse your phone’s screen recorder.\nShare the saved video directly to WhatsApp.");
    setQuickShareOnboardingSeen(true);
    safeWriteLocalStorageFlag(QUICK_SHARE_ONBOARDING_STORAGE_KEY, true);
  };
  useEffect(() => {
    return () => {
      if (shareTipTimerRef.current !== null) {
        window.clearTimeout(shareTipTimerRef.current);
      }
    };
  }, []);
  const openWhiteboardHomeConfirm = () => {
    if (whiteboardHomeConfirmOpen) return;
    setWhiteboardHomeConfirmOpen(true);
    if (!whiteboardHomeConfirmHistoryRef.current) {
      window.history.pushState(
        { ...(window.history.state as Record<string, unknown> | null), whiteboardHomeConfirmOpen: true },
        "",
        window.location.href,
      );
      whiteboardHomeConfirmHistoryRef.current = true;
    }
  };
  const closeWhiteboardHomeConfirm = () => {
    if (whiteboardHomeConfirmHistoryRef.current) {
      whiteboardHomeConfirmHistoryRef.current = false;
      window.history.back();
      return;
    }
    setWhiteboardHomeConfirmOpen(false);
  };
  const confirmWhiteboardGoHome = () => {
    whiteboardHomeConfirmHistoryRef.current = false;
    setWhiteboardHomeConfirmOpen(false);
    goHome();
  };

  useEffect(() => {
    if (!isWhiteboardMode || !whiteboardHomeConfirmOpen) return;

    const handlePointerDownOutside = (event: PointerEvent) => {
      const target = event.target as Node | null;
      if (!target) return;
      if (whiteboardHomeButtonRef.current?.contains(target)) return;
      if (whiteboardHomeConfirmRef.current?.contains(target)) return;
      closeWhiteboardHomeConfirm();
    };
    const handleEscape = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      closeWhiteboardHomeConfirm();
    };
    const handlePopState = () => {
      if (!whiteboardHomeConfirmOpen) return;
      whiteboardHomeConfirmHistoryRef.current = false;
      setWhiteboardHomeConfirmOpen(false);
    };

    document.addEventListener("pointerdown", handlePointerDownOutside);
    window.addEventListener("keydown", handleEscape);
    window.addEventListener("popstate", handlePopState);
    return () => {
      document.removeEventListener("pointerdown", handlePointerDownOutside);
      window.removeEventListener("keydown", handleEscape);
      window.removeEventListener("popstate", handlePopState);
    };
  }, [isWhiteboardMode, whiteboardHomeConfirmOpen]);

  useEffect(() => {
    if (isPlaybackLocked) setBallPopupStep(null);
  }, [isPlaybackLocked]);

  useEffect(() => {
    if (!isFullView) return;
    const handleEscape = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      // Escape first closes the clip result popover (its own handler).
      if (quickShareOpen) return;
      event.preventDefault();
      exitFullView();
    };
    // Android/browser back pops the Full View entry pushed on enter.
    const handlePopState = () => {
      if (!fullViewHistoryRef.current) return;
      finishRecordingBeforeResize();
      fullViewHistoryRef.current = false;
      isFullViewRef.current = false;
      setIsFullView(false);
    };
    window.addEventListener("keydown", handleEscape);
    window.addEventListener("popstate", handlePopState);
    return () => {
      window.removeEventListener("keydown", handleEscape);
      window.removeEventListener("popstate", handlePopState);
    };
  }, [isFullView, quickShareOpen, slateRecordPhase]);

  useEffect(() => {
    if (!controlsOpen) setBallPopupStep(null);
  }, [controlsOpen]);

  const setWhiteboardCount = (team: "BLUE" | "RED", count: number) => {
    const clamped = Math.max(1, Math.min(15, Math.floor(count)));
    if (team === "BLUE") {
      setWhiteboardBlueCount(clamped);
      return;
    }
    setWhiteboardRedCount(clamped);
  };

  const applyWhiteboardTool = (tool: WhiteboardToolAction) => {
    const surface = surfaceRef.current;
    if (!surface) return;
    setWhiteboardTool(tool);
    surface.setWhiteboardDrawTool(tool);
    surface.setWhiteboardDrawColor(whiteboardPenColor);
  };

  const applyWhiteboardPenColor = (color: number) => {
    setWhiteboardPenColor(color);
    surfaceRef.current?.setWhiteboardDrawColor(color);
  };

  const applyTacticalPenColor = (color: number) => {
    if (shouldBlockPortraitInput) return;
    setTacticalPenColor(color);
    surfaceRef.current?.setWhiteboardDrawColor(color);
  };

  const setFreeDrawCaptureMode = (enabled: boolean) => {
    if (shouldBlockPortraitInput) return;
    const surface = surfaceRef.current;
    if (!surface) return;
    surface.setFreeDrawCaptureMode(enabled);
  };

  const applyTacticalTool = (tool: WhiteboardToolAction) => {
    if (shouldBlockPortraitInput && tool !== "move") return;
    setTextToolActive(false);
    const surface = surfaceRef.current;
    if (!surface) return;
    if (tool !== "move") {
      setFreeDrawCaptureMode(false);
    }
    setTacticalTool(tool);
    surface.setWhiteboardDrawTool(tool);
    surface.setWhiteboardDrawColor(tacticalPenColor);
  };
  const applyTacticalToolFromMenu = (tool: WhiteboardToolAction) => {
    applyTacticalTool(tool);
    if (isCompactLandscapeToolsMenu) {
      setToolsOpen(false);
    }
  };
  const activateTextTool = () => {
    if (shouldBlockPortraitInput || isPlaybackLocked) return;
    const surface = surfaceRef.current;
    if (!surface) return;
    setTacticalTool("move");
    surface.setWhiteboardDrawTool("move");
    if (isCompactLandscapeToolsMenu) setToolsOpen(false);
    setShowLabelModal(true);
  };

  const handleLabelModalDone = (text: string, fontSize: SlateTextFontSize, color: string) => {
    setShowLabelModal(false);
    setTextToolActive(true);
    setPendingLabelDraft({ text, fontSize, color });
  };

  const handleLabelModalCancel = () => {
    setShowLabelModal(false);
  };

  const handleLabelPlacementDone = () => {
    setPendingLabelDraft(null);
  };

  const syncTeamCounts = () => {
    const board = surfaceRef.current?.exportBoardState();
    if (!board) return;
    const ps = board.players as Array<Record<string, unknown>>;
    const bluePs = ps.filter((p) => p.team === "BLUE");
    const redPs = ps.filter((p) => p.team === "RED");
    setBluePlayerCount(bluePs.length);
    setRedPlayerCount(redPs.length);
    setBlueActiveNumbers(new Set(bluePs.map((p) => Number(p.number)).filter((n) => n >= 1 && n <= 15)));
    setRedActiveNumbers(new Set(redPs.map((p) => Number(p.number)).filter((n) => n >= 1 && n <= 15)));
  };

  const clearTacticalDrawings = () => {
    if (shouldBlockPortraitInput) return;
    surfaceRef.current?.clearWhiteboardStrokes();
  };

  const restoreCanonicalNewBoard = (surface: TacticalPadLiteSurface, notice?: string) => {
    // Any board replacement the coach starts ends the tour (the practice board is gone).
    if (!tourOwnsBoardResetRef.current) slateTour.exit();
    surface.newBoard();
    const pristineSnapshot = captureCurrentBoardSnapshot();
    boardBaselineSignatureRef.current = serializeBoardState(pristineSnapshot);
    textAnnotationsBaselineRef.current = "[]";
    clearActiveBoardDraft();
    setPendingRecoveredBoardDraft(null);
    tacticalItemCounterRef.current = 0;
    setItems([]);
    setTextAnnotations([]);
    setTextToolActive(false);
    setMovementModePillSelection("move");
    setItemMode("locked");
    setTacticalTool("move");
    setKitEditorState(null);
    setPhaseCount(0);
    setIsPlaying(false);
    setIsPaused(false);
    setPhasesOpen(false);
    setToolsOpen(false);
    setControlsOpen(false);
    closeActionsMenu();
    if (notice) showQuickBoardNotice(notice);
    syncTeamCounts();
  };

  const resetBoardFromTools = () => {
    if (shouldBlockPortraitInput) return;
    withDiscardConfirm("reset", () => {
      const surface = surfaceRef.current;
      if (!surface) return;
      // Same canonical pristine state as first launch / New Board.
      restoreCanonicalNewBoard(surface);
    });
  };

  const doNewBoard = (surface: TacticalPadLiteSurface) => {
    restoreCanonicalNewBoard(surface, "New board ready");
  };

  const handleBgImageFile = (file: File) => {
    setShowBgPicker(false);
    const reader = new FileReader();
    reader.onload = (e) => {
      const dataUrl = e.target?.result;
      if (typeof dataUrl === "string") setBgPositionerDataUrl(dataUrl);
    };
    reader.readAsDataURL(file);
  };

  const handleBgPositionerDone = (composited: string) => {
    setBgPositionerDataUrl(null);
    const surface = surfaceRef.current;
    if (!surface) return;
    doNewBoard(surface);
    surface.setBackgroundImage(composited);
    if (coachingSlideFlowActiveRef.current) {
      coachingSlideFlowActiveRef.current = false;
      setCoachingClipOpen(true);
    }
  };

  const handleBgPositionerCancel = () => {
    setBgPositionerDataUrl(null);
    coachingSlideFlowActiveRef.current = false;
  };

  const handleNewBoard = () => {
    if (isWhiteboardMode || isStatsMode || shouldBlockPortraitInput) return;
    const surface = surfaceRef.current;
    if (!surface) {
      showQuickBoardNotice("PáircVision Board not ready");
      return;
    }
    setConfirmSheet({
      message: "Start a new board?\nUnsaved changes on the current board will be lost.",
      confirmLabel: "New Board",
      danger: true,
      onConfirm: () => {
        setConfirmSheet(null);
        if (SLATE_IMAGE_BG_ENABLED) {
          setShowBgPicker(true);
          return;
        }
        doNewBoard(surface);
      },
      onCancel: () => setConfirmSheet(null),
    });
  };

  const openMenuFromTools = () => {
    setToolsOpen(false);
    setActionsOpen((open) => {
      const next = !open;
      if (next) {
        setControlsOpen(false);
        setQuickShareOpen(false);
        setMyBoardsOpen(false);
      }
      return next;
    });
  };

  const applyTeamNumbers = (team: "BLUE" | "RED", numbers: Set<number>) => {
    const surface = surfaceRef.current;
    if (!surface || shouldBlockPortraitInput) return;
    const boardState = surface.exportBoardState();
    const teamColor = team === "BLUE" ? "blue" : "red";
    const allPlayers = boardState.players as Array<Record<string, unknown>>;
    const otherPlayers = allPlayers.filter((p) => p.team !== team);
    const existingTeamPlayers = allPlayers.filter((p) => p.team === team);
    // Players already on this team keep their exact live record (position, kit,
    // label, name/initials) untouched — only a genuinely new number gets the
    // default Gaelic formation spot. Prevents an unrelated number toggle from
    // snapping already-positioned teammates back to formation defaults.
    const teamPlayers = mergeTacticalSlateTeamRoster(team, Array.from(numbers), existingTeamPlayers, teamColor);
    surface.importBoardState({ ...boardState, players: [...otherPlayers, ...teamPlayers] });
    setKitEditorState(null);
    syncTeamCounts();
  };

  const fillTeam = (team: "BLUE" | "RED") => {
    applyTeamNumbers(team, new Set(TACTICAL_SLATE_FULL_TEAM_NUMBERS));
  };

  const clearTeam = (team: "BLUE" | "RED") => {
    applyTeamNumbers(team, new Set());
  };

  const togglePlayerNumber = (team: "BLUE" | "RED", number: number) => {
    const currentNumbers = team === "BLUE" ? blueActiveNumbers : redActiveNumbers;
    const next = new Set(currentNumbers);
    if (next.has(number)) {
      next.delete(number);
    } else {
      next.add(number);
    }
    applyTeamNumbers(team, next);
  };

  const addItem = (type: TacticalItem["type"]) => {
    if (shouldBlockPortraitInput) return;
    tacticalItemCounterRef.current += 1;
    const nextId = `item-${tacticalItemCounterRef.current}`;
    setItems((previous) => {
      const index = previous.length;
      const column = index % 3;
      const row = Math.floor(index / 3);
      const nextX = Math.min(78, 30 + column * 12);
      const nextY = Math.min(78, 26 + row * 10);
      return [...previous, { id: nextId, type, x: nextX, y: nextY }];
    });
  };

  const clearItems = () => {
    if (shouldBlockPortraitInput) return;
    setItems([]);
  };

  const freeBall = () => {
    if (shouldBlockPortraitInput || isPlaybackLocked) return;
    setFreeDrawCaptureMode(false);
    surfaceRef.current?.freeBall();
    setMovementModePillSelection("ball");
    setTacticalTool("move");
    surfaceRef.current?.setWhiteboardDrawTool("move");
  };

  const handleBallButtonPress = () => {
    if (shouldBlockPortraitInput || isPlaybackLocked) return;
    setBallPopupStep((prev) => (prev === null ? "root" : null));
  };

  // Free Multi-Ball: appends rather than replacing existing balls — the same
  // Football/Sliotar -> size flow the coach already uses for the first ball
  // is how a second, third, etc. real ball gets added. With zero or one ball
  // present this produces the same board as before (nothing to append past).
  const onSelectBallSize = (type: TacticalItem["type"]) => {
    tacticalItemCounterRef.current += 1;
    const nextId = `item-${tacticalItemCounterRef.current}`;
    setItems((previous) => {
      const index = previous.length;
      const column = index % 3;
      const row = Math.floor(index / 3);
      const nextX = Math.min(78, 30 + column * 12);
      const nextY = Math.min(78, 26 + row * 10);
      return [...previous, { id: nextId, type, x: nextX, y: nextY }];
    });
    setBallPopupStep(null);
    applyMovementModePillSelection("ball");
  };

  // Single-ball Remove Ball: routes through the same deleteTacticalItemById /
  // pruneBallFromPhaseSnapshots path as the multi-ball deleteSelectedBall
  // below, so a removed ball can never leave a stale id behind in
  // startPositions/phases regardless of how many balls were on the board.
  const removeCurrentBall = () => {
    const ballItem = items.find((item) => isBallItemType(item.type));
    if (ballItem) {
      surfaceRef.current?.deleteTacticalItemById(ballItem.id);
    }
    setItems((previous) => previous.filter((item) => !isBallItemType(item.type)));
    setBallPopupStep(null);
  };

  // Free Multi-Ball: removes exactly the selected ball once 2+ real balls
  // exist. Prunes the engine's phase data first (startPositions/every phase's
  // football[]), then mirrors the same removal into the page's own items
  // state so a later, unrelated items update can never resurrect it.
  const deleteSelectedBall = () => {
    if (!selectedBallItemId) return;
    surfaceRef.current?.deleteTacticalItemById(selectedBallItemId);
    setItems((previous) => previous.filter((item) => item.id !== selectedBallItemId));
    setBallPopupStep(null);
  };

  const applyMovementModePillSelection = (nextMode: MovementModePillOption) => {
    if (shouldBlockPortraitInput || isPlaybackLocked) return;
    setMovementModePillSelection(nextMode);
    if (nextMode === "move") {
      setFreeDrawCaptureMode(false);
      setItemMode("edit");
      applyTacticalTool("move");
      return;
    }
    if (nextMode === "freeDraw") {
      setItemMode("locked");
      applyTacticalTool("move");
      setFreeDrawCaptureMode(true);
      return;
    }
    setItemMode("locked");
    // Free Multi-Ball: with 2+ real balls every ball is already free, and
    // freeBall() would otherwise act on an arbitrary one (findPrimaryBallItem's
    // single-ball fallback) — so this "Ball" mode pill only frees a ball when
    // there's exactly one for it to unambiguously mean.
    if (!isMultiBall) {
      freeBall();
    }
  };

  const handleWhiteboardBubblePointerDown = (event: ReactPointerEvent<HTMLButtonElement>) => {
    if (event.button !== 0) return;
    const viewport = getViewportRect();
    const currentPosition =
      whiteboardBubblePosition == null
        ? getDefaultWhiteboardBubblePosition(viewport)
        : whiteboardBubblePosition;
    suppressWhiteboardBubbleClickRef.current = false;
    whiteboardBubbleDragRef.current = {
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      startLeft: currentPosition.left,
      startTop: currentPosition.top,
      moved: false,
    };
    event.currentTarget.setPointerCapture(event.pointerId);
  };

  const handleWhiteboardBubblePointerMove = (event: ReactPointerEvent<HTMLButtonElement>) => {
    const drag = whiteboardBubbleDragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    event.preventDefault();
    const deltaX = event.clientX - drag.startX;
    const deltaY = event.clientY - drag.startY;
    if (!drag.moved && Math.hypot(deltaX, deltaY) >= 4) {
      drag.moved = true;
    }
    const viewport = getViewportRect();
    setWhiteboardBubblePosition(
      clampWhiteboardBubblePosition(
        {
          left: drag.startLeft + deltaX,
          top: drag.startTop + deltaY,
        },
        viewport,
      ),
    );
  };

  const finishWhiteboardBubbleDrag = (event: ReactPointerEvent<HTMLButtonElement>) => {
    const drag = whiteboardBubbleDragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
    if (drag.moved) {
      suppressWhiteboardBubbleClickRef.current = true;
    }
    whiteboardBubbleDragRef.current = null;
  };

  const handleWhiteboardBubbleClick = () => {
    if (suppressWhiteboardBubbleClickRef.current) {
      suppressWhiteboardBubbleClickRef.current = false;
      return;
    }
    setWhiteboardBubbleOpen((open) => !open);
  };

  const activeKitPlayer: TacticalPlayerKitSnapshot | null =
    kitEditorState == null ? null : surfaceRef.current?.getTacticalPlayer(kitEditorState.playerId) ?? null;
  const kitEditorPosition =
    kitEditorState == null
      ? null
      : clampKitEditorPosition(
          {
            left: kitEditorState.anchorLeft + 8,
            top: kitEditorState.anchorTop + 8,
          },
          getViewportRect(),
        );

  // Deliberately not type-annotated with PlayerKitEditorValue<...> here: the
  // inferred `pattern: TacticalKitPattern` (from resolveActiveKitEditorValue
  // below) lets <PlayerKitEditor>'s generic infer to Slate's real pattern
  // type end-to-end — the same six-pattern union Tactical Sequence offers.
  const kitEditorValue = activeKitPlayer == null ? null : resolveActiveKitEditorValue(activeKitPlayer);

  const applyPlayerKitPatch = (patch: TacticalPlayerKitPatch) => {
    const editor = kitEditorState;
    const surface = surfaceRef.current;
    if (!editor || !surface) return;
    surface.patchTacticalPlayer(editor.playerId, patch);
    setKitEditorState((previous) =>
      previous == null
        ? previous
        : {
            ...previous,
            revision: previous.revision + 1,
          },
    );
  };

  const handleKitInitialsChange = (rawValue: string) => {
    const sanitized = sanitizeInitials(rawValue) ?? "";
    applyPlayerKitPatch({ initials: sanitized });
  };

  const handleKitNameChange = (rawValue: string) => {
    const sanitized = sanitizeName(rawValue) ?? "";
    applyPlayerKitPatch({ name: sanitized });
  };

  const whiteboardBubbleStyle =
    whiteboardBubblePosition == null
      ? undefined
      : {
          left: `${whiteboardBubblePosition.left}px`,
          top: `${whiteboardBubblePosition.top}px`,
          right: "auto",
          bottom: "auto",
          touchAction: "none",
          cursor: whiteboardBubbleDragRef.current ? "grabbing" : "grab",
        };
  const whiteboardBubbleMenuStyle = (() => {
    const viewport = getViewportRect();
    const availableHeight = viewport.height - WHITEBOARD_BUBBLE_MARGIN * 2;
    const preferredHeight = whiteboardBubbleMenuSize.height + 40;
    return {
      maxHeight: `${Math.max(140, Math.min(availableHeight, preferredHeight))}px`,
      zIndex: 22,
    } as const;
  })();
  const actionsBubbleStyle = isPortrait ? PORTRAIT_ACTIONS_BUBBLE_STYLE : ACTIONS_BUBBLE_STYLE;
  const actionsPopoutStyle = isPortrait ? PORTRAIT_ACTIONS_POPOUT_STYLE : ACTIONS_POPOUT_STYLE;
  // In landscape the base style uses overflow:hidden which clips the recording
  // preview when it's taller than the default popover. Override to scroll.
  const quickSharePopoverStyle: CSSProperties = isPortrait
    ? PORTRAIT_QUICK_SHARE_POPOUT_STYLE
    : { ...QUICK_SHARE_POPOUT_STYLE, overflowY: "auto", maxHeight: "min(78vh, 400px)" };
  const myBoardsPopoverStyle = isPortrait ? PORTRAIT_MY_BOARDS_POPOUT_STYLE : MY_BOARDS_POPOUT_STYLE;
  const controlsPopoutStyle = isPortrait ? PORTRAIT_CONTROLS_POPOUT_STYLE : CONTROLS_POPOUT_STYLE;
  const shapeLinksPanelStyle = isPortrait ? PORTRAIT_SHAPE_LINKS_PANEL_STYLE : SHAPE_LINKS_PANEL_STYLE;
  // The Practice Area bar sits in the screen corner diagonally away from the
  // selected area, so it stays clear of the corner handles being dragged:
  //  - vertically: whichever of top/bottom has more room beside the area
  //    (bottom — the Shape Links position — when equal or no bounds);
  //  - horizontally (landscape only; in portrait the bar spans the width):
  //    the half of the screen the area's centre is not in.
  const viewportWidth = typeof window !== "undefined" ? window.innerWidth : 0;
  const viewportHeight = typeof window !== "undefined" ? window.innerHeight : 0;
  const practiceAreaBarPlacement = resolveContextualBarPlacement({
    bounds: practiceAreaSelection?.screenBounds ?? null,
    viewportWidth,
    viewportHeight,
    isPortrait,
  });
  const practiceAreaBarStyle: CSSProperties = {
    ...shapeLinksPanelStyle,
    // A fixed width (the Shape Links maximum) keeps the six swatches on one
    // row instead of shrink-wrapping into a tall stack on phones.
    width: "min(calc(100vw - 24px), 320px)",
    boxSizing: "border-box",
    // Slightly narrower side padding keeps each of the six swatches ≥44px wide at 320px.
    padding: "9px 8px",
    ...(practiceAreaBarPlacement.atTop ? CONTEXTUAL_BAR_TOP_STYLE : {}),
    ...CONTEXTUAL_BAR_HORIZONTAL_STYLES[practiceAreaBarPlacement.horizontal],
  };
  // The Angled Zone toolbar is placed clear of every corner handle (measured size).
  const angledZoneBarPosition = resolveAngledZoneBarPosition({
    handles: angledZoneEdit?.handleScreenPoints ?? [],
    bounds: angledZoneEdit?.screenBounds ?? null,
    viewportWidth,
    viewportHeight,
    barWidth: angledZoneBarSize.width,
    barHeight: angledZoneBarSize.height,
    isPortrait,
    // Keep TOOLS, Phases and the Actions bubble reachable (fixed-position, so
    // their on-screen boxes are read directly while the toolbar is open).
    avoidRects: angledZoneEdit?.editorOpen ? readFloatingBubbleRects() : [],
  });
  const angledZoneBarStyle: CSSProperties = {
    ...shapeLinksPanelStyle,
    width: "auto",
    boxSizing: "border-box",
    left: `${angledZoneBarPosition.left}px`,
    top: `${angledZoneBarPosition.top}px`,
    right: "auto",
    bottom: "auto",
    transform: "none",
  };
  const movementModeControlsWrapStyle = isPortrait
    ? PORTRAIT_MOVEMENT_MODE_CONTROLS_WRAP_STYLE
    : MOVEMENT_MODE_CONTROLS_WRAP_STYLE;
  const ballPopupStyle = isPortrait ? PORTRAIT_BALL_POPUP_STYLE : BALL_POPUP_STYLE;
  const isToolsOverlayOpen = !isWhiteboardMode && toolsOpen;
  const isCompactLandscapeTools = !isWhiteboardMode && !isPortrait && isCompactLandscapeToolsMenu;
  const isIphoneLandscapeTools = isCompactLandscapeTools && isIphoneLandscapeToolsMenu;
  const compactLandscapeViewportWidth = isCompactLandscapeTools ? getViewportRect().width : 0;
  const isTightCompactLandscapeTools = isCompactLandscapeTools && compactLandscapeViewportWidth <= 760;
  // Real phone held normally (board rotated into portrait tactical mode), as
  // opposed to isCompactLandscapeTools above which only covers a phone rotated
  // to landscape.
  const mobilePortraitViewportWidth = isPortrait ? getViewportRect().width : 0;
  const isMobilePortraitTools = shouldUseMobilePortraitToolsPanel({
    isWhiteboardMode,
    isPortrait,
    viewportWidth: mobilePortraitViewportWidth,
  });
  const mobileCoachHubOverlayStyle = isIphoneLandscapeTools ? IPHONE_LANDSCAPE_TOOLS_OVERLAY_STYLE : MOBILE_COACH_HUB_OVERLAY_STYLE;
  const mobileCoachHubPanelStyle = isCompactLandscapeTools
    ? {
        ...MOBILE_COACH_HUB_PANEL_STYLE,
        ...(isTightCompactLandscapeTools
          ? {
              width: "min(49vw, 292px)",
              gap: "3px",
              padding: "5px",
            }
          : null),
        ...(isIphoneLandscapeTools ? IPHONE_LANDSCAPE_TOOLS_PANEL_STYLE : null),
      }
    : MOBILE_COACH_HUB_PANEL_STYLE;
  const toolsPortalOverlayStyle: CSSProperties = {
    ...mobileCoachHubOverlayStyle,
    pointerEvents: "auto",
  };
  const toolsPortalCompactPanelStyle: CSSProperties = {
    ...mobileCoachHubPanelStyle,
    pointerEvents: "auto",
    zIndex: 25,
  };
  const toolsPortalPanelStyle: CSSProperties = {
    ...(isMobilePortraitTools ? MOBILE_PORTRAIT_COACH_HUB_PANEL_STYLE : COACH_HUB_PANEL_STYLE),
    pointerEvents: "auto",
    zIndex: 25,
  };
  const mobileCoachHubBodyStyle = isIphoneLandscapeTools ? IPHONE_LANDSCAPE_TOOLS_BODY_STYLE : MOBILE_COACH_HUB_BODY_STYLE;
  const coachHubSectionTitleStyle = isCompactLandscapeTools
    ? {
        ...COACH_HUB_SECTION_TITLE_STYLE,
        fontSize: "8px",
        letterSpacing: "0.2px",
        color: "rgba(202, 222, 213, 0.86)",
        marginTop: "0px",
      }
    : isMobilePortraitTools
    ? MOBILE_PORTRAIT_SECTION_TITLE_STYLE
    : COACH_HUB_SECTION_TITLE_STYLE;
  const coachHubTabGridStyle = isCompactLandscapeTools
    ? {
        ...COACH_HUB_TAB_GRID_STYLE,
        gridTemplateColumns: "repeat(4, minmax(0, 1fr))",
        gap: isTightCompactLandscapeTools ? "1px" : "2px",
        padding: isTightCompactLandscapeTools ? "1px" : "2px",
        alignItems: "stretch",
        borderRadius: "9px",
        border: "1px solid rgba(129, 157, 144, 0.12)",
        background: "rgba(9, 16, 20, 0.44)",
      }
    : isMobilePortraitTools
    ? MOBILE_PORTRAIT_TAB_GRID_STYLE
    : COACH_HUB_TAB_GRID_STYLE;
  const coachHubTabButtonStyle = isCompactLandscapeTools
    ? {
        ...COACH_HUB_TAB_BUTTON_STYLE,
        height: isTightCompactLandscapeTools ? "22px" : "24px",
        borderRadius: "999px",
        fontSize: isTightCompactLandscapeTools ? "8.4px" : "8.8px",
        letterSpacing: "0.14px",
        padding: isTightCompactLandscapeTools ? "0 3px" : "0 4px",
        minWidth: 0,
        width: "100%",
        maxWidth: "100%",
        border: "1px solid rgba(127, 156, 142, 0.24)",
        background: "rgba(13, 22, 25, 0.68)",
        color: "rgba(220, 235, 227, 0.9)",
      }
    : isMobilePortraitTools
    ? MOBILE_PORTRAIT_TAB_BUTTON_STYLE
    : COACH_HUB_TAB_BUTTON_STYLE;
  const coachHubTabButtonActiveStyle = isCompactLandscapeTools
    ? {
        ...coachHubTabButtonStyle,
        border: "1px solid rgba(124, 255, 114, 0.42)",
        background: "rgba(124, 255, 114, 0.12)",
        color: "#f1f7f0",
      }
    : isMobilePortraitTools
    ? MOBILE_PORTRAIT_TAB_BUTTON_ACTIVE_STYLE
    : COACH_HUB_TAB_BUTTON_ACTIVE_STYLE;
  const coachHubToolGridStyle = isMobilePortraitTools ? MOBILE_PORTRAIT_TOOL_GRID_STYLE : COACH_HUB_TOOL_GRID_STYLE;
  const coachHubToolButtonStyle = isCompactLandscapeTools
    ? {
        ...COACH_HUB_TOOL_BUTTON_STYLE,
        height: isTightCompactLandscapeTools ? "28px" : "30px",
        borderRadius: "7px",
        fontSize: isTightCompactLandscapeTools ? "8.8px" : "9px",
        padding: isTightCompactLandscapeTools ? "0 3px" : "0 4px",
        minWidth: 0,
        width: "100%",
        maxWidth: "100%",
        border: "1px solid rgba(127, 156, 142, 0.22)",
        background: "rgba(13, 22, 25, 0.68)",
        color: "#e6f0ea",
      }
    : isMobilePortraitTools
    ? MOBILE_PORTRAIT_TOOL_BUTTON_STYLE
    : COACH_HUB_TOOL_BUTTON_STYLE;
  const coachHubToolButtonActiveStyle = isCompactLandscapeTools
    ? {
        ...coachHubToolButtonStyle,
        border: "1px solid rgba(124, 255, 114, 0.46)",
        background: "rgba(124, 255, 114, 0.14)",
        color: "#f7fcff",
      }
    : isMobilePortraitTools
    ? MOBILE_PORTRAIT_TOOL_BUTTON_ACTIVE_STYLE
    : COACH_HUB_TOOL_BUTTON_ACTIVE_STYLE;
  const coachHubColorGridStyle = isCompactLandscapeTools
    ? {
        ...COACH_HUB_COLOR_GRID_STYLE,
        gap: isTightCompactLandscapeTools ? "1px" : "2px",
      }
    : isMobilePortraitTools
    ? MOBILE_PORTRAIT_COLOR_GRID_STYLE
    : COACH_HUB_COLOR_GRID_STYLE;
  // Compact landscape colour buttons keep a 44px touch target (each is already
  // ≥44px wide in the six-colour row); the panel scrolls, as it already does.
  const coachHubColorButtonStyle = isCompactLandscapeTools
    ? {
        ...COACH_HUB_COLOR_BUTTON_STYLE,
        height: "44px",
        border: "1px solid rgba(129, 157, 144, 0.22)",
        background: "rgba(10, 18, 22, 0.7)",
      }
    : isMobilePortraitTools
    ? MOBILE_PORTRAIT_COLOR_BUTTON_STYLE
    : COACH_HUB_COLOR_BUTTON_STYLE;
  const coachHubColorSwatchStyle = isCompactLandscapeTools
    ? {
        ...COACH_HUB_COLOR_SWATCH_STYLE,
        width: "18px",
        height: "18px",
      }
    : isMobilePortraitTools
    ? MOBILE_PORTRAIT_COLOR_SWATCH_STYLE
    : COACH_HUB_COLOR_SWATCH_STYLE;
  // PR3: the shared DrawToolPanel renders whatever styles it's given rather
  // than knowing about compact-landscape/mobile-portrait layout modes
  // itself — this is that existing per-mode style resolution (unchanged
  // above) reshaped into the panel's prop shape. The active colour swatch's
  // ring (colorButtonActive) was an inline-merged literal in the original
  // JSX, identical at both call sites in every layout mode; preserved
  // verbatim here rather than turned into a new per-mode style branch.
  const tacticalDrawToolPanelStyles: DrawToolPanelStyles = {
    section: COACH_HUB_SECTION_STYLE,
    sectionTitle: coachHubSectionTitleStyle,
    toolGrid: coachHubToolGridStyle,
    toolButton: coachHubToolButtonStyle,
    toolButtonActive: coachHubToolButtonActiveStyle,
    colorGrid: coachHubColorGridStyle,
    colorButton: coachHubColorButtonStyle,
    colorButtonActive: {
      ...coachHubColorButtonStyle,
      boxShadow: "0 0 0 2px rgba(125, 211, 252, 0.88)",
      border: "1px solid rgba(125, 211, 252, 0.8)",
    },
    colorSwatch: coachHubColorSwatchStyle,
  };
  const coachHubActionGridStyle = isMobilePortraitTools ? MOBILE_PORTRAIT_ACTION_GRID_STYLE : COACH_HUB_ACTION_GRID_STYLE;
  const coachHubActionButtonStyle = isCompactLandscapeTools
    ? {
        ...COACH_HUB_ACTION_BUTTON_STYLE,
        height: isTightCompactLandscapeTools ? "28px" : "30px",
        borderRadius: "7px",
        fontSize: isTightCompactLandscapeTools ? "8.8px" : "9px",
        padding: isTightCompactLandscapeTools ? "0 3px" : "0 4px",
        minWidth: 0,
        width: "100%",
        maxWidth: "100%",
        border: "1px solid rgba(127, 156, 142, 0.22)",
        background: "rgba(13, 22, 25, 0.68)",
        color: "#e6f0ea",
      }
    : isMobilePortraitTools
    ? MOBILE_PORTRAIT_ACTION_BUTTON_STYLE
    : COACH_HUB_ACTION_BUTTON_STYLE;
  const pitchSurfaceStyle: CSSProperties =
    !isWhiteboardMode && toolsOpen
      ? {
          ...PITCH_STYLE,
          pointerEvents: "none" as const,
        }
      : isWhiteboardMode
        ? PITCH_WHITEBOARD_STYLE
        : PITCH_STYLE;
  const rootShellStyle: CSSProperties = {
    ...(isWhiteboardMode ? ROOT_WHITEBOARD_STYLE : ROOT_STYLE),
    ...(isFullViewActive ? FULL_VIEW_ROOT_PADDING : null),
    [BOARD_VIEWPORT_HEIGHT_CSS_VAR]: `${Math.max(0, Math.floor(appViewportHeight))}px`,
  } as CSSProperties;
  // Style-only swap: the same content/host elements stay mounted so the
  // existing ResizeObserver + fitToHost() re-fits the same Pixi engine.
  const contentStyle: CSSProperties = isWhiteboardMode
    ? WHITEBOARD_CONTENT_STYLE
    : isFullViewActive
      ? resolveFullViewContentStyle({
          isPortrait,
          viewportHeightExpr: VIEWPORT_HEIGHT_EXPR,
          viewportWidthUnit: VIEWPORT_WIDTH_UNIT,
        })
      : isPortrait
        ? PORTRAIT_CONTENT_STYLE
        : CONTENT_STYLE;
  // EXPERIMENTAL Goal View selector (flag-gated): a dedicated row directly
  // above the pitch, right-aligned. Portrait already has that room above the
  // box. Landscape/desktop boxes reach the top of the screen and the side
  // gutters are too narrow for the selector on phones (an overflowing button
  // also made the page scroll sideways when tapped), so reserve a 48px row
  // above the box there; the box is centred and aspect-locked, so it only
  // shrinks when height-limited.
  const boardContentStyle: CSSProperties =
    goalViewSupported && !isFullViewActive && !isPortrait
      ? {
          ...contentStyle,
          marginTop: 48,
          width: `min(${CONTENT_WIDTH_EXPR}, calc((${CONTENT_MAX_HEIGHT_EXPR} - 48px) * 1.6))`,
          maxHeight: `calc(${CONTENT_MAX_HEIGHT_EXPR} - 48px)`,
        }
      : contentStyle;

  // Guided tour: first-visit offer (opt-in, shown once, never auto-starts).
  // Held back while a recovered-board prompt is pending so the two never compete.
  useEffect(() => {
    if (!tourSupported || !isBoardDraftCheckComplete || boardSurfaceReadyNonce <= 0) return;
    if (tourOfferAnsweredRef.current || pendingRecoveredBoardDraft || readTacticalSlateTourState() !== null) return;
    setTourOfferVisible(true);
  }, [tourSupported, isBoardDraftCheckComplete, boardSurfaceReadyNonce, pendingRecoveredBoardDraft]);
  // Steps 1-3 point at buttons inside the Controls popout, which closes itself
  // after Set Start / Add Phase / Play. Re-open it as each step begins (it never
  // fights a coach who closes it without pressing anything). Step 4 points at
  // Save Current inside My Boards. Nothing is opened while the tour is paused.
  useEffect(() => {
    // The ⋯ menu closes the Controls popout; re-open it once the menu is dismissed.
    if (slateTour.paused || actionsOpen) return;
    if (slateTour.step === 1 || slateTour.step === 2 || slateTour.step === 3) {
      setControlsOpen(true);
    } else if (slateTour.step === 4) {
      setControlsOpen(false);
      setQuickShareOpen(false);
      setActionsOpen(false);
      refreshSavedBoards();
      setMyBoardsOpen(true);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [slateTour.step, slateTour.paused, slateTour.attempt, phaseCount, actionsOpen]);
  const slateTourTargetRef =
    slateTour.step === 1
      ? tourTargetSetStartRef
      : slateTour.step === 2
        ? tourTargetAddPhaseRef
        : slateTour.step === 3
          ? tourTargetPlayRef
          : slateTour.step === 4
            ? tourTargetSaveRef
            : null;

  if (isStatsMode) {
    return (
      <>
        <StatsModeSurface />
      </>
    );
  }

  return (
    <OrientationGate modeLabel="PáircVision Board" portraitEditable={!isWhiteboardMode}>
      <div style={rootShellStyle}>
        <style>{`@keyframes tp-rec-pulse{0%,100%{opacity:1}50%{opacity:0.30}}`}</style>
        {!isWhiteboardMode ? <style>{STADIUM_FLOODLIGHT_CSS}</style> : null}
        {!isWhiteboardMode && !isFullViewActive ? <VisionStadiumBackground variant="board" portrait={isPortrait} /> : null}
        <div style={boardContentStyle} data-slate-board-content="true">
          <div ref={hostRef} style={pitchSurfaceStyle} />
          {!isWhiteboardMode ? (
            <PitchWatermark
              portrait={isPortrait}
              lowered
              dark={surfaceUsesDarkWatermark(slateSurface)}
              hidden={recordingWatermarkActive}
            />
          ) : null}
          {!isWhiteboardMode && shouldBlockPortraitInput ? <div style={PORTRAIT_INTERACTION_SHIELD_STYLE} aria-hidden="true" /> : null}
          {!isWhiteboardMode && !shouldBlockPortraitInput && !goalViewActive ? (
            <SlateTextOverlay
              annotations={textAnnotations}
              active={textToolActive && !toolsOpen && !isPlaybackLocked && !isFullViewActive}
              onAnnotationsChange={setTextAnnotations}
              placementDraft={pendingLabelDraft}
              onPlacementDone={handleLabelPlacementDone}
            />
          ) : null}
          {goalViewActive ? <GoalViewReadOnlyShield mode={goalView.mode} camera={goalView.camera} /> : null}
          {goalViewSupported && !isFullViewActive ? (
            <GoalViewQuickToggle
              mode={goalView.mode}
              onChange={goalView.setMode}
              camera={goalView.camera}
              cameraExtra={
                tacticalPlayer && tacticalPlayerState.supported ? (
                  <TacticalPlayerQuickToggle controller={tacticalPlayer} snapshot={tacticalPlayerState} />
                ) : undefined
              }
            />
          ) : null}
          {!isStatsMode && !isWhiteboardMode && !isFullViewActive ? (
            <button
              type="button"
              onClick={handleOpenReplay3D}
              style={{
                position: "fixed",
                top: "max(10px, env(safe-area-inset-top, 10px))",
                left: "50%",
                transform: "translateX(-50%)",
                zIndex: 65,
                padding: "6px 12px",
                borderRadius: 999,
                border: "1px solid rgba(250, 204, 21, 0.55)",
                background: "rgba(15, 23, 42, 0.88)",
                color: "#fef08a",
                fontSize: 11.5,
                fontWeight: 800,
                letterSpacing: "0.03em",
                cursor: "pointer",
                backdropFilter: "blur(8px)",
                boxShadow: "0 4px 14px rgba(0, 0, 0, 0.35)",
              }}
            >
              3D Replay
            </button>
          ) : null}
          {replay3DSource
            ? createPortal(
                <Suspense fallback={null}>
                  <LazyReplay3DViewer
                    snapshot={replay3DSource}
                    onClose={() => setReplay3DSource(null)}
                    closeLabel="Back to Slate"
                  />
                </Suspense>,
                document.body,
              )
            : null}
        </div>
        {/* Editor chrome. Hidden wholesale in Full View; everything above this
            line (content box, host, watermark, shield, labels) stays mounted. */}
        {!isFullViewActive ? (<>
        {!isWhiteboardMode && !shouldBlockPortraitInput && kitEditorState && activeKitPlayer && kitEditorPosition && kitEditorValue ? (
          <PlayerKitEditor
            editorKey={activeKitPlayer.id}
            position={kitEditorPosition}
            activeTab={kitEditorTab}
            onTabChange={setKitEditorTab}
            value={kitEditorValue}
            colorOptions={KIT_COLOR_OPTIONS}
            allowedPatterns={FULL_VISION_PATTERNS}
            patternLabels={PLAYER_KIT_PATTERN_LABEL}
            onBaseColorChange={(color) => applyPlayerKitPatch({ kitBaseColor: color })}
            onPatternChange={(pattern) => applyPlayerKitPatch({ kitPattern: pattern })}
            onPatternColorChange={(color) => applyPlayerKitPatch({ kitPatternColor: color })}
            onLabelModeChange={(mode) => applyPlayerKitPatch({ labelMode: mode })}
            onInitialsChange={handleKitInitialsChange}
            onNameChange={handleKitNameChange}
            onClose={() => setKitEditorState(null)}
          />
        ) : null}
        {isWhiteboardMode ? (
          <>
            <button
              ref={whiteboardBubbleButtonRef}
              type="button"
              style={{
                ...WHITEBOARD_HEAD_BUTTON_BASE_STYLE,
                position: "fixed",
                left: "max(12px, calc(env(safe-area-inset-left, 0px) + 10px))",
                top: "max(12px, calc(env(safe-area-inset-top, 0px) + 10px))",
                zIndex: 23,
                ...(whiteboardBubbleStyle ?? {}),
              }}
              aria-label="Toggle whiteboard bubble controls"
              aria-expanded={whiteboardBubbleOpen}
              onPointerDown={handleWhiteboardBubblePointerDown}
              onPointerMove={handleWhiteboardBubblePointerMove}
              onPointerUp={finishWhiteboardBubbleDrag}
              onPointerCancel={finishWhiteboardBubbleDrag}
              onClick={handleWhiteboardBubbleClick}
            >
              👤
            </button>
            {whiteboardBubbleOpen ? (
              <div
                ref={whiteboardBubbleMenuRef}
                style={{
                  ...WHITEBOARD_COUNT_SELECTOR_STYLE,
                  ...(whiteboardBubbleMenuStyle ?? {}),
                }}
              >
                <div style={WHITEBOARD_PANEL_SECTION_STYLE}>
                  <p style={WHITEBOARD_COUNT_SELECTOR_TITLE_STYLE}>TOOLS</p>
                  <div style={WHITEBOARD_TOOL_GRID_STYLE}>
                    <button
                      type="button"
                      style={whiteboardTool === "move" ? WHITEBOARD_TOOLS_BUTTON_ACTIVE_STYLE : WHITEBOARD_TOOLS_BUTTON_STYLE}
                      onClick={() => applyWhiteboardTool("move")}
                    >
                      Move
                    </button>
                    <button
                      type="button"
                      style={whiteboardTool === "line" ? WHITEBOARD_TOOLS_BUTTON_ACTIVE_STYLE : WHITEBOARD_TOOLS_BUTTON_STYLE}
                      onClick={() => applyWhiteboardTool("line")}
                    >
                      Plain
                    </button>
                    <button
                      type="button"
                      style={whiteboardTool === "arrow" ? WHITEBOARD_TOOLS_BUTTON_ACTIVE_STYLE : WHITEBOARD_TOOLS_BUTTON_STYLE}
                      onClick={() => applyWhiteboardTool("arrow")}
                    >
                      Straight
                    </button>
                    <button
                      type="button"
                      style={whiteboardTool === "curved" ? WHITEBOARD_TOOLS_BUTTON_ACTIVE_STYLE : WHITEBOARD_TOOLS_BUTTON_STYLE}
                      onClick={() => applyWhiteboardTool("curved")}
                    >
                      Curved
                    </button>
                    <button
                      type="button"
                      style={whiteboardTool === "dashed" ? WHITEBOARD_TOOLS_BUTTON_ACTIVE_STYLE : WHITEBOARD_TOOLS_BUTTON_STYLE}
                      onClick={() => applyWhiteboardTool("dashed")}
                    >
                      Dashed
                    </button>
                    <button
                      type="button"
                      style={whiteboardTool === "wavy" ? WHITEBOARD_TOOLS_BUTTON_ACTIVE_STYLE : WHITEBOARD_TOOLS_BUTTON_STYLE}
                      onClick={() => applyWhiteboardTool("wavy")}
                    >
                      Wavy
                    </button>
                    <button
                      type="button"
                      style={whiteboardTool === "eraser" ? WHITEBOARD_TOOLS_BUTTON_ACTIVE_STYLE : WHITEBOARD_TOOLS_BUTTON_STYLE}
                      onClick={() => applyWhiteboardTool("eraser")}
                    >
                      Eraser
                    </button>
                    <button
                      type="button"
                      style={WHITEBOARD_TOOLS_BUTTON_STYLE}
                      onClick={() => surfaceRef.current?.undoWhiteboardStroke()}
                    >
                      Undo
                    </button>
                    <button
                      type="button"
                      style={WHITEBOARD_TOOLS_BUTTON_STYLE}
                      onClick={() => surfaceRef.current?.clearWhiteboardStrokes()}
                    >
                      Clear
                    </button>
                  </div>
                </div>
                <div style={WHITEBOARD_PANEL_SECTION_STYLE}>
                  <p style={WHITEBOARD_SUBSECTION_TITLE_STYLE}>COLOUR</p>
                  <div style={{ display: "grid", gridTemplateColumns: "repeat(5, minmax(0, 1fr))", gap: "4px" }}>
                    {WHITEBOARD_PEN_COLOR_CHOICES.map((choice) => {
                      const isActive = whiteboardPenColor === choice.value;
                      return (
                        <button
                          key={`whiteboard-pen-color-${choice.label.toLowerCase()}`}
                          type="button"
                          aria-label={`Set pen colour ${choice.label}`}
                          style={{
                            ...WHITEBOARD_TOKEN_COLOR_OPTION_STYLE,
                            width: "100%",
                            ...(isActive
                              ? {
                                  boxShadow: "0 0 0 2px rgba(125, 211, 252, 0.9)",
                                  border: "1px solid rgba(125, 211, 252, 0.75)",
                                }
                              : null),
                          }}
                          onClick={() => applyWhiteboardPenColor(choice.value)}
                        >
                          <span style={{ ...WHITEBOARD_TOKEN_COLOR_SWATCH_STYLE, background: choice.css }} />
                        </button>
                      );
                    })}
                  </div>
                </div>
                <div style={WHITEBOARD_PANEL_SECTION_STYLE}>
                  <p style={WHITEBOARD_SUBSECTION_TITLE_STYLE}>PLAYERS</p>
                  <div style={{ display: "grid", gridTemplateColumns: "44px 1fr", gap: "6px", alignItems: "center" }}>
                    <span style={{ color: "#dbe7f5", fontSize: "10px", fontWeight: 600, fontFamily: "Inter, system-ui, sans-serif" }}>
                      Team A
                    </span>
                    <div style={{ display: "grid", gridTemplateColumns: "repeat(4, 1fr)", gap: "4px" }}>
                      {WHITEBOARD_PLAYER_COLOR_CHOICES.map((choice) => {
                        const isActive = whiteboardBlueColor === choice.value;
                        return (
                          <button
                            key={`whiteboard-blue-color-${choice.value}`}
                            type="button"
                            aria-label="Set Team A player colour"
                            style={{
                              ...WHITEBOARD_TOKEN_COLOR_OPTION_STYLE,
                              ...(isActive
                                ? { boxShadow: "0 0 0 2px rgba(125, 211, 252, 0.9)", border: "1px solid rgba(125, 211, 252, 0.75)" }
                                : null),
                            }}
                            onClick={() => setWhiteboardBlueColor(choice.value)}
                          >
                            <span style={{ ...WHITEBOARD_TOKEN_COLOR_SWATCH_STYLE, background: choice.css }} />
                          </button>
                        );
                      })}
                    </div>
                  </div>
                  <div style={{ display: "grid", gridTemplateColumns: "44px 1fr", gap: "6px", alignItems: "center" }}>
                    <span style={{ color: "#dbe7f5", fontSize: "10px", fontWeight: 600, fontFamily: "Inter, system-ui, sans-serif" }}>
                      Team B
                    </span>
                    <div style={{ display: "grid", gridTemplateColumns: "repeat(4, 1fr)", gap: "4px" }}>
                      {WHITEBOARD_PLAYER_COLOR_CHOICES.map((choice) => {
                        const isActive = whiteboardRedColor === choice.value;
                        return (
                          <button
                            key={`whiteboard-red-color-${choice.value}`}
                            type="button"
                            aria-label="Set Team B player colour"
                            style={{
                              ...WHITEBOARD_TOKEN_COLOR_OPTION_STYLE,
                              ...(isActive
                                ? { boxShadow: "0 0 0 2px rgba(125, 211, 252, 0.9)", border: "1px solid rgba(125, 211, 252, 0.75)" }
                                : null),
                            }}
                            onClick={() => setWhiteboardRedColor(choice.value)}
                          >
                            <span style={{ ...WHITEBOARD_TOKEN_COLOR_SWATCH_STYLE, background: choice.css }} />
                          </button>
                        );
                      })}
                    </div>
                  </div>
                  <div style={WHITEBOARD_TEAM_SELECTOR_ROW_STYLE}>
                    <button
                      type="button"
                      style={
                        whiteboardCountPickerTeam === "BLUE"
                          ? WHITEBOARD_TEAM_OPTION_ACTIVE_STYLE
                          : WHITEBOARD_TEAM_OPTION_STYLE
                      }
                      onClick={() => setWhiteboardCountPickerTeam("BLUE")}
                    >
                      Team A
                    </button>
                    <button
                      type="button"
                      style={
                        whiteboardCountPickerTeam === "RED"
                          ? WHITEBOARD_TEAM_OPTION_ACTIVE_STYLE
                          : WHITEBOARD_TEAM_OPTION_STYLE
                      }
                      onClick={() => setWhiteboardCountPickerTeam("RED")}
                    >
                      Team B
                    </button>
                  </div>
                  <div style={WHITEBOARD_COUNT_SELECTOR_GRID_STYLE}>
                    {WHITEBOARD_COUNT_OPTIONS.map((count) => {
                      const isActive =
                        whiteboardCountPickerTeam === "BLUE"
                          ? whiteboardBlueCount === count
                          : whiteboardRedCount === count;
                      return (
                        <button
                          key={`${whiteboardCountPickerTeam}-count-${count}`}
                          type="button"
                          style={isActive ? WHITEBOARD_COUNT_OPTION_ACTIVE_STYLE : WHITEBOARD_COUNT_OPTION_STYLE}
                          onClick={() => setWhiteboardCount(whiteboardCountPickerTeam, count)}
                        >
                          {count}
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>
            ) : null}
          </>
        ) : null}
        {!isWhiteboardMode ? (
          <button
            type="button"
            style={PHASES_CHIP_STYLE}
            aria-label="Toggle phases tray"
            onClick={() => setPhasesOpen((open) => !open)}
          >
            Phases: {phaseCount}
          </button>
        ) : null}
        {!isWhiteboardMode && shapeLockMode !== "off" ? (
          <div style={SHAPE_LOCK_PANEL_STYLE} role="group" aria-label="Shape Lock">
            <div style={SHAPE_LOCK_PANEL_TITLE_STYLE}>
              {shapeLockMode === "select"
                ? `Shape Lock · ${shapeLockMemberCount} selected`
                : `Shape Lock · ${shapeLockMemberCount} players`}
            </div>
            <div style={SHAPE_LOCK_PANEL_HINT_STYLE}>
              {shapeLockMode === "select"
                ? "Tap players to add or remove them, then confirm."
                : "Drag any linked player to move them together while keeping their spacing."}
            </div>
            <div style={SHAPE_LOCK_PANEL_ACTIONS_STYLE}>
              {shapeLockMode === "select" ? (
                <button
                  type="button"
                  className="control-button"
                  disabled={shapeLockMemberCount < 2}
                  style={
                    shapeLockMemberCount < 2 ? DISABLED_CONTROL_BUTTON_STYLE : SHAPE_LOCK_BUTTON_STYLE
                  }
                  onClick={confirmShapeLock}
                >
                  Move together
                </button>
              ) : (
                <button
                  type="button"
                  className="control-button"
                  style={CONTROL_BUTTON_STYLE}
                  onClick={editShapeLockSelection}
                >
                  Edit selection
                </button>
              )}
              <button
                type="button"
                className="control-button"
                style={RESET_BUTTON_STYLE}
                onClick={releaseShapeLock}
              >
                Release
              </button>
            </div>
          </div>
        ) : null}
        {!isWhiteboardMode &&
        practiceAreaSelection?.editorOpen &&
        !isPlaybackLocked &&
        !controlsOpen &&
        !toolsOpen &&
        !actionsOpen &&
        !isShapeLinksPanelOpen ? (
          <div style={practiceAreaBarStyle} role="group" aria-label="Practice Area">
            <div style={SHAPE_LOCK_PANEL_TITLE_STYLE}>
              {practiceAreaSelection.isDeadZone ? "Dead Zone" : "Practice Area"}
            </div>
            <span style={PRACTICE_AREA_BAR_CAPTION_STYLE}>Colour</span>
            <div style={PRACTICE_AREA_SWATCH_GRID_STYLE}>
              {TACTICAL_SLATE_PEN_COLOR_CHOICES.map((choice) => (
                <button
                  key={`practice-area-color-${choice.label.toLowerCase()}`}
                  type="button"
                  aria-label={`Outline colour ${choice.label}`}
                  aria-pressed={practiceAreaSelection.color === choice.value}
                  style={{
                    ...(practiceAreaSelection.color === choice.value
                      ? PRACTICE_AREA_SWATCH_ACTIVE_STYLE
                      : PRACTICE_AREA_SWATCH_BUTTON_STYLE),
                    ...PRACTICE_AREA_SWATCH_CELL_STYLE,
                  }}
                  onClick={() => surfaceRef.current?.setPracticeAreaColor(choice.value)}
                >
                  <span style={{ ...WHITEBOARD_TOKEN_COLOR_SWATCH_STYLE, background: choice.css }} />
                </button>
              ))}
            </div>
            <div style={SHAPE_LOCK_PANEL_ACTIONS_STYLE}>
              <button
                type="button"
                className="control-button"
                style={SHAPE_LOCK_BUTTON_STYLE}
                onClick={() => surfaceRef.current?.duplicatePracticeArea()}
              >
                Duplicate
              </button>
              <button
                type="button"
                className="control-button"
                style={SHAPE_LOCK_BUTTON_STYLE}
                onClick={() => surfaceRef.current?.setPracticeAreaDeadZone(!practiceAreaSelection.isDeadZone)}
              >
                {practiceAreaSelection.isDeadZone ? "Normal Area" : "Dead Zone"}
              </button>
              <button
                type="button"
                className="control-button"
                style={SHAPE_LOCK_BUTTON_STYLE}
                onClick={() => surfaceRef.current?.deletePracticeArea()}
              >
                Delete
              </button>
              <button
                type="button"
                className="control-button"
                style={CONTROL_BUTTON_STYLE}
                onClick={() => surfaceRef.current?.clearPracticeAreaSelection()}
              >
                Done
              </button>
            </div>
          </div>
        ) : null}
        {!isWhiteboardMode &&
        angledZoneEdit?.editorOpen &&
        !isPlaybackLocked &&
        !controlsOpen &&
        !toolsOpen &&
        !actionsOpen ? (
          <div ref={measureAngledZoneBar} style={angledZoneBarStyle} role="group" aria-label="Angled Zone">
            <div style={SHAPE_LOCK_PANEL_TITLE_STYLE}>Angled Zone</div>
            <div style={PRACTICE_AREA_BAR_ROW_STYLE} role="group" aria-label="Fill">
              <span style={PRACTICE_AREA_BAR_CAPTION_STYLE}>Fill</span>
              {ANGLED_ZONE_FILL_CHOICES.map((choice) => {
                const isActive = angledZoneEdit.fillStyle === choice.value;
                return (
                  <button
                    key={`angled-zone-fill-${choice.value}`}
                    type="button"
                    className="control-button"
                    aria-pressed={isActive}
                    style={{
                      ...SHAPE_LOCK_BUTTON_STYLE,
                      ...ANGLED_ZONE_BAR_BUTTON_SIZE,
                      ...(isActive ? ANGLED_ZONE_FILL_ACTIVE_STYLE : {}),
                    }}
                    onClick={() => surfaceRef.current?.setAngledZoneFillStyle(choice.value)}
                  >
                    {choice.label}
                  </button>
                );
              })}
            </div>
            <div style={SHAPE_LOCK_PANEL_ACTIONS_STYLE}>
              <button
                type="button"
                className="control-button"
                style={{
                  ...(angledZoneEdit.canUndo ? SHAPE_LOCK_BUTTON_STYLE : DISABLED_CONTROL_BUTTON_STYLE),
                  ...ANGLED_ZONE_BAR_BUTTON_SIZE,
                }}
                disabled={!angledZoneEdit.canUndo}
                onClick={() => surfaceRef.current?.undoAngledZoneEdit()}
              >
                Undo
              </button>
              <button
                type="button"
                className="control-button"
                style={{ ...CONTROL_BUTTON_STYLE, ...ANGLED_ZONE_BAR_BUTTON_SIZE }}
                onClick={() => surfaceRef.current?.finishAngledZoneEdit()}
              >
                Done
              </button>
            </div>
          </div>
        ) : null}
        {!isWhiteboardMode && isShapeLinksPanelOpen ? (
          <div style={shapeLinksPanelStyle} role="group" aria-label="Shape Links">
            <div style={SHAPE_LINKS_PANEL_HEADER_STYLE}>
              <div style={SHAPE_LOCK_PANEL_TITLE_STYLE}>Shape Links</div>
              <button
                type="button"
                className="control-button"
                style={SHAPE_LINKS_DISMISS_BUTTON_STYLE}
                aria-label="Dismiss Shape Links panel"
                onClick={dismissShapeLinksPanel}
              >
                ✕
              </button>
            </div>
            {shapeLinksState.isSelectMode ? (
              <>
                <div style={SHAPE_LOCK_PANEL_HINT_STYLE}>
                  Tap players in order. Tap the first player again to close the shape. Press Done to save.
                </div>
                {shapeLinksState.selectedCount > 0 ? (
                  <div style={SHAPE_LINKS_STATUS_STYLE}>
                    {`${shapeLinksState.selectedCount} selected${
                      shapeLinksState.isSelectionClosed ? " · closed" : ""
                    }`}
                  </div>
                ) : null}
                <div style={SHAPE_LOCK_PANEL_ACTIONS_STYLE}>
                  <button
                    type="button"
                    className="control-button"
                    disabled={shapeLinksState.selectedCount < 2}
                    style={
                      shapeLinksState.selectedCount < 2 ? DISABLED_CONTROL_BUTTON_STYLE : SHAPE_LOCK_BUTTON_STYLE
                    }
                    onClick={createShapeLinkFromSelection}
                  >
                    Done
                  </button>
                  <button
                    type="button"
                    className="control-button"
                    style={RESET_BUTTON_STYLE}
                    onClick={cancelShapeLinkSelect}
                  >
                    Cancel
                  </button>
                </div>
              </>
            ) : (
              <>
                {shapeLinksState.links.length === 0 ? (
                  <div style={SHAPE_LOCK_PANEL_HINT_STYLE}>No Shape Links</div>
                ) : (
                  <div style={SHAPE_LINKS_LIST_STYLE}>
                    {shapeLinksState.links.map((link, index) => (
                      <div key={link.id} style={SHAPE_LINKS_LIST_ITEM_STYLE}>
                        <span>{`${link.closed ? "●" : "○"} ${link.closed ? "Closed" : "Open"} Link (${link.memberCount})`}</span>
                        <button
                          type="button"
                          className="control-button"
                          style={SHAPE_LINKS_DELETE_BUTTON_STYLE}
                          aria-label={`Delete ${link.closed ? "Closed" : "Open"} Link ${index + 1}`}
                          onClick={() => {
                            setConfirmSheet({
                              message: `Delete ${link.closed ? "Closed" : "Open"} Link ${index + 1}?`,
                              confirmLabel: "Delete",
                              danger: true,
                              onConfirm: () => { setConfirmSheet(null); deleteShapeLink(link.id); },
                              onCancel: () => setConfirmSheet(null),
                            });
                          }}
                        >
                          🗑
                        </button>
                      </div>
                    ))}
                  </div>
                )}
                <div style={SHAPE_LOCK_PANEL_ACTIONS_STYLE}>
                  <button
                    type="button"
                    className="control-button"
                    style={SHAPE_LOCK_BUTTON_STYLE}
                    onClick={enterShapeLinkSelect}
                  >
                    + Create Link
                  </button>
                  {shapeLinksState.links.length > 0 ? (
                    <button
                      type="button"
                      className="control-button"
                      style={CONTROL_BUTTON_STYLE}
                      onClick={toggleShapeLinksVisible}
                    >
                      {shapeLinksState.showShapeLinks ? "Hide Shape Links" : "Show Shape Links"}
                    </button>
                  ) : null}
                </div>
              </>
            )}
          </div>
        ) : null}
        {!isWhiteboardMode && phasesOpen ? (
          <div style={PHASES_TRAY_STYLE} title="Tap a phase to instantly show it">
            {phaseItems.length > 0 ? (
              phaseItems.map((phase) => (
                <button
                  key={phase}
                  type="button"
                  className="control-button"
                  style={{ ...PHASE_ITEM_STYLE, cursor: "pointer" }}
                  aria-label={`Show Phase ${phase}`}
                  onClick={() => surfaceRef.current?.goToPhase(phase - 1)}
                >
                  Phase {phase}
                </button>
              ))
            ) : (
              <div style={PHASES_EMPTY_STYLE}>No phases</div>
            )}
          </div>
        ) : null}
        {!isWhiteboardMode && !shouldBlockPortraitInput && controlsOpen && ballPopupStep !== null ? (
          <div style={ballPopupStyle} role="group" aria-label="Ball type selection">
            {ballPopupStep === "root" ? (
              <>
                {hasBallOnPitch ? (
                  <>
                    {!isMultiBall ? (
                      <button
                        type="button"
                        className="control-button"
                        style={MOVEMENT_MODE_PILL_BUTTON_STYLE}
                        onClick={() => { freeBall(); setBallPopupStep(null); }}
                      >
                        Free Ball
                      </button>
                    ) : null}
                    <button
                      type="button"
                      className="control-button"
                      style={MOVEMENT_MODE_PILL_BUTTON_STYLE}
                      disabled={isMultiBall && selectedBallItemId == null}
                      onClick={isMultiBall ? deleteSelectedBall : removeCurrentBall}
                    >
                      🗑 Remove Ball
                    </button>
                  </>
                ) : null}
                {sport === "rugby" ? (
                  <button
                    type="button"
                    className="control-button"
                    style={MOVEMENT_MODE_PILL_BUTTON_STYLE}
                    onClick={() => onSelectBallSize("rugbyBall")}
                  >
                    🏉 Rugby Ball
                  </button>
                ) : (
                  <>
                    <button
                      type="button"
                      className="control-button"
                      style={MOVEMENT_MODE_PILL_BUTTON_STYLE}
                      onClick={() => setBallPopupStep("football-size")}
                    >
                      ⚽ Football
                    </button>
                    <button
                      type="button"
                      className="control-button"
                      style={MOVEMENT_MODE_PILL_BUTTON_STYLE}
                      onClick={() => setBallPopupStep("sliotar-size")}
                    >
                      🥎 Sliotar
                    </button>
                  </>
                )}
              </>
            ) : null}
            {ballPopupStep === "football-size" ? (
              <>
                <button
                  type="button"
                  className="control-button"
                  style={MOVEMENT_MODE_PILL_BUTTON_STYLE}
                  onClick={() => setBallPopupStep("root")}
                >
                  ← Back
                </button>
                <button
                  type="button"
                  className="control-button"
                  style={MOVEMENT_MODE_PILL_BUTTON_STYLE}
                  onClick={() => onSelectBallSize("footballSmall")}
                >
                  ⚽ Small
                </button>
                <button
                  type="button"
                  className="control-button"
                  style={MOVEMENT_MODE_PILL_BUTTON_STYLE}
                  onClick={() => onSelectBallSize("football")}
                >
                  ⚽ Medium
                </button>
              </>
            ) : null}
            {ballPopupStep === "sliotar-size" ? (
              <>
                <button
                  type="button"
                  className="control-button"
                  style={MOVEMENT_MODE_PILL_BUTTON_STYLE}
                  onClick={() => setBallPopupStep("root")}
                >
                  ← Back
                </button>
                <button
                  type="button"
                  className="control-button"
                  style={MOVEMENT_MODE_PILL_BUTTON_STYLE}
                  onClick={() => onSelectBallSize("sliotarSmall")}
                >
                  🥎 Small
                </button>
                <button
                  type="button"
                  className="control-button"
                  style={MOVEMENT_MODE_PILL_BUTTON_STYLE}
                  onClick={() => onSelectBallSize("sliotar")}
                >
                  🥎 Medium
                </button>
              </>
            ) : null}
          </div>
        ) : null}
        {!isWhiteboardMode && !shouldBlockPortraitInput && controlsOpen ? (
          <div style={movementModeControlsWrapStyle}>
            <div style={MOVEMENT_MODE_PILL_STYLE} role="group" aria-label="Movement mode">
              {([
                { id: "move", label: "Move" },
                { id: "ball", label: "Ball" },
                { id: "freeDraw", label: "Draw Route" },
              ] as const).map((option) => (
                <button
                  key={option.id}
                  type="button"
                  className="control-button"
                  style={{
                    ...(option.id === "ball"
                      ? (ballPopupStep !== null || movementModePillSelection === "ball")
                          ? MOVEMENT_MODE_PILL_BUTTON_ACTIVE_STYLE
                          : MOVEMENT_MODE_PILL_BUTTON_STYLE
                      : movementModePillSelection === option.id
                        ? MOVEMENT_MODE_PILL_BUTTON_ACTIVE_STYLE
                        : MOVEMENT_MODE_PILL_BUTTON_STYLE),
                    ...(isPlaybackLocked ? MOVEMENT_MODE_PILL_BUTTON_DISABLED_STYLE : null),
                  }}
                  aria-pressed={option.id === "ball" ? ballPopupStep !== null : movementModePillSelection === option.id}
                  disabled={isPlaybackLocked}
                  onClick={() => option.id === "ball" ? handleBallButtonPress() : applyMovementModePillSelection(option.id)}
                >
                  {option.label}
                </button>
              ))}
            </div>
          </div>
        ) : null}
        {!isWhiteboardMode && controlsOpen ? (
          <div style={controlsPopoutStyle}>
            <div style={PLAYBACK_SPEED_BAR_STYLE}>
              <span style={PLAYBACK_SPEED_LABEL_STYLE}>SPEED</span>
              <input
                type="range"
                className="speed-control-range"
                min={0}
                max={PLAYBACK_SPEED_OPTIONS.length - 1}
                step={1}
                value={playbackSpeedOptionIndex}
                onChange={handlePlaybackSpeedChange}
                aria-label="Playback speed"
                style={playbackSpeedSliderStyle}
              />
              <span style={PLAYBACK_SPEED_VALUE_STYLE}>{playbackSpeedLabel}</span>
            </div>
            {!shouldBlockPortraitInput ? (
              <button
                ref={tourTargetSetStartRef}
                type="button"
                className="control-button"
                disabled={isPlaybackLocked}
                style={isPlaybackLocked ? DISABLED_CONTROL_BUTTON_STYLE : SET_START_BUTTON_STYLE}
                onClick={() => {
                  const surface = surfaceRef.current;
                  if (!surface) return;
                  const doSetStart = () => {
                    surface.setStart();
                    setMovementModePillSelection("move");
                    closeControlsMenu();
                    slateTour.reportSetStart();
                  };
                  const hasContentToLose = phaseCount > 0 || surface.hasFreeDrawContent();
                  if (!hasContentToLose) {
                    doSetStart();
                    return;
                  }
                  setConfirmSheet({
                    title: "Set current positions as the new starting shape?",
                    message:
                      "This will:\n• Update the starting position for playback.\n• Clear all existing phases.\n• Remove Draw Route paths.",
                    confirmLabel: "Set Start",
                    danger: true,
                    onConfirm: () => { setConfirmSheet(null); doSetStart(); },
                    onCancel: () => setConfirmSheet(null),
                  });
                }}
              >
                Set Start
              </button>
            ) : null}
            {!shouldBlockPortraitInput ? (
              <button
                ref={tourTargetAddPhaseRef}
                type="button"
                className="control-button"
                disabled={isAddPhaseBlocked}
                style={isAddPhaseBlocked ? DISABLED_CONTROL_BUTTON_STYLE : ADD_PHASE_BUTTON_STYLE}
                title="Save the current positions as a new phase"
                onClick={() => {
                  surfaceRef.current?.addPhase();
                  closeControlsMenu();
                  slateTour.reportAddPhase();
                }}
              >
                Add Phase
              </button>
            ) : null}
            {!shouldBlockPortraitInput ? (
              <button
                type="button"
                className="control-button"
                disabled={isAddPhaseBlocked || shapeLockMode !== "off"}
                style={
                  isAddPhaseBlocked || shapeLockMode !== "off"
                    ? DISABLED_CONTROL_BUTTON_STYLE
                    : SHAPE_LOCK_BUTTON_STYLE
                }
                title="Move players together while keeping their spacing"
                onClick={enterShapeLock}
              >
                Shape Lock
              </button>
            ) : null}
            {!shouldBlockPortraitInput ? (
              <button
                type="button"
                className="control-button"
                disabled={isAddPhaseBlocked || shapeLockMode !== "off" || shapeLinksState.isSelectMode}
                style={
                  isAddPhaseBlocked || shapeLockMode !== "off" || shapeLinksState.isSelectMode
                    ? DISABLED_CONTROL_BUTTON_STYLE
                    : SHAPE_LOCK_BUTTON_STYLE
                }
                title="Show a group of players moving as one connected unit during playback"
                onClick={openShapeLinksPanel}
              >
                Shape Links
              </button>
            ) : null}
            <button
              ref={tourTargetPlayRef}
              type="button"
              className="control-button"
              disabled={isPlaying}
              style={isPlaying ? DISABLED_CONTROL_BUTTON_STYLE : PLAY_BUTTON_STYLE}
              onClick={handlePlayPress}
            >
              Play
            </button>
            <button
              type="button"
              className="control-button"
              disabled={!isPlaying}
              style={!isPlaying ? DISABLED_CONTROL_BUTTON_STYLE : PAUSE_BUTTON_STYLE}
              onClick={handlePausePress}
            >
              Pause
            </button>
            {!shouldBlockPortraitInput ? (
              <button
                type="button"
                className="control-button"
                disabled={phaseCount <= 0}
                style={phaseCount <= 0 ? DISABLED_CONTROL_BUTTON_STYLE : UNDO_PHASE_BUTTON_STYLE}
                title="Remove the most recently added phase"
                onClick={() => {
                  setConfirmSheet({
                    message: "Undo the last phase? This cannot be undone.",
                    confirmLabel: "Undo Phase",
                    danger: true,
                    onConfirm: () => {
                      setConfirmSheet(null);
                      surfaceRef.current?.undoPhase();
                      closeControlsMenu();
                    },
                    onCancel: () => setConfirmSheet(null),
                  });
                }}
              >
                Undo Phase
              </button>
            ) : null}
            <button
              type="button"
              className="control-button"
              style={RESET_BUTTON_STYLE}
              onClick={() => {
                setConfirmSheet({
                  message: "Reset the board to its starting positions? This cannot be undone.",
                  confirmLabel: "Reset",
                  danger: true,
                  onConfirm: () => {
                    setConfirmSheet(null);
                    surfaceRef.current?.reset();
                    setIsPlaying(false);
                    setIsPaused(false);
                    closeControlsMenu();
                  },
                  onCancel: () => setConfirmSheet(null),
                });
              }}
            >
              Reset
            </button>
          </div>
        ) : null}
        {isToolsOverlayOpen && overlayPortalRoot
          ? createPortal(
              isCompactLandscapeTools ? (
            <div
              style={toolsPortalOverlayStyle}
              className={isIphoneLandscapeTools ? "isIphoneLandscapeTools" : undefined}
              role="presentation"
              onPointerDown={handleToolsBackdropPointerDown}
            >
              <div
                ref={toolsMenuRef}
                style={toolsPortalCompactPanelStyle}
                role="dialog"
                aria-modal="false"
                aria-label="PáircVision Board tools"
                onPointerDown={(event) => event.stopPropagation()}
                onClick={(event) => event.stopPropagation()}
              >
                <div style={MOBILE_COACH_HUB_HEADER_STYLE}>
                  <p style={MOBILE_COACH_HUB_TITLE_STYLE}>PáircVision Board Tools</p>
                  <button type="button" className="control-button" style={MOBILE_COACH_HUB_CLOSE_STYLE} onClick={() => setToolsOpen(false)}>
                    Close
                  </button>
                </div>
                <div style={mobileCoachHubBodyStyle}>
                  <div style={coachHubTabGridStyle}>
                    <button
                      type="button"
                      style={activeToolsSection === "draw" ? coachHubTabButtonActiveStyle : coachHubTabButtonStyle}
                      onClick={() => setActiveToolsSection("draw")}
                    >
                      Draw
                    </button>
                    <button
                      type="button"
                      style={activeToolsSection === "teams" ? coachHubTabButtonActiveStyle : coachHubTabButtonStyle}
                      onClick={() => setActiveToolsSection("teams")}
                    >
                      Teams
                    </button>
                    <button
                      type="button"
                      style={activeToolsSection === "items" ? coachHubTabButtonActiveStyle : coachHubTabButtonStyle}
                      onClick={() => setActiveToolsSection("items")}
                    >
                      Items
                    </button>
                    <button
                      type="button"
                      style={activeToolsSection === "board" ? coachHubTabButtonActiveStyle : coachHubTabButtonStyle}
                      onClick={() => setActiveToolsSection("board")}
                    >
                      Board
                    </button>
                  </div>

                  {activeToolsSection === "draw" ? (
                    <DrawToolPanel
                      title="Draw"
                      tools={buildTacticalDrawToolOptions({
                        labels: COMPACT_LANDSCAPE_DRAW_TOOL_LABELS,
                        tacticalTool,
                        textToolActive,
                        onSelectTool: applyTacticalToolFromMenu,
                        onSelectLabel: activateTextTool,
                        practiceAreas: surfaceUsesPracticeAreas(slateSurface),
                      })}
                      colors={buildTacticalDrawColorOptions({
                        activeColor: activeTacticalPenColor,
                        onSelectColor: applyTacticalPenColor,
                      })}
                      styles={tacticalDrawToolPanelStyles}
                      toolGridClassName="coach-hub-tool-grid"
                      showColorSectionTitle={isCompactLandscapeTools}
                    />
                  ) : null}

                  {activeToolsSection === "teams" ? (
                    <div style={COACH_HUB_SECTION_STYLE}>
                      <p style={coachHubSectionTitleStyle}>Teams</p>
                      <p style={{ ...coachHubSectionTitleStyle, color: "#93c5fd", marginTop: 4 }}>
                        Team A — {bluePlayerCount}/15
                      </p>
                      <div style={{ display: "grid", gridTemplateColumns: "repeat(5, minmax(0, 1fr))", gap: "3px" }}>
                        {[1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15].map((n) => (
                          <button
                            key={`blue-${n}`}
                            type="button"
                            disabled={isPlaybackLocked}
                            style={blueActiveNumbers.has(n)
                              ? { ...COACH_HUB_TOOL_BUTTON_STYLE, border: "1px solid rgba(147,197,253,0.70)", background: "rgba(30,58,138,0.70)", color: "#e0f2fe" }
                              : COACH_HUB_TOOL_BUTTON_STYLE}
                            onClick={() => togglePlayerNumber("BLUE", n)}
                          >
                            {n}
                          </button>
                        ))}
                      </div>
                      <div style={{ ...COACH_HUB_ACTION_GRID_STYLE, marginTop: 3 }}>
                        <button type="button" style={coachHubActionButtonStyle} disabled={isPlaybackLocked} onClick={() => fillTeam("BLUE")}>
                          Fill 15
                        </button>
                        <button type="button" style={coachHubActionButtonStyle} disabled={isPlaybackLocked} onClick={() => clearTeam("BLUE")}>
                          Clear All
                        </button>
                      </div>
                      <p style={{ ...coachHubSectionTitleStyle, color: "#fca5a5", marginTop: 6 }}>
                        Team B — {redPlayerCount}/15
                      </p>
                      <div style={{ display: "grid", gridTemplateColumns: "repeat(5, minmax(0, 1fr))", gap: "3px" }}>
                        {[1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15].map((n) => (
                          <button
                            key={`red-${n}`}
                            type="button"
                            disabled={isPlaybackLocked}
                            style={redActiveNumbers.has(n)
                              ? { ...COACH_HUB_TOOL_BUTTON_STYLE, border: "1px solid rgba(252,165,165,0.70)", background: "rgba(127,29,29,0.70)", color: "#fee2e2" }
                              : COACH_HUB_TOOL_BUTTON_STYLE}
                            onClick={() => togglePlayerNumber("RED", n)}
                          >
                            {n}
                          </button>
                        ))}
                      </div>
                      <div style={{ ...COACH_HUB_ACTION_GRID_STYLE, marginTop: 3 }}>
                        <button type="button" style={coachHubActionButtonStyle} disabled={isPlaybackLocked} onClick={() => fillTeam("RED")}>
                          Fill 15
                        </button>
                        <button type="button" style={coachHubActionButtonStyle} disabled={isPlaybackLocked} onClick={() => clearTeam("RED")}>
                          Clear All
                        </button>
                      </div>
                    </div>
                  ) : null}

                  {activeToolsSection === "items" ? (
                    <div style={COACH_HUB_SECTION_STYLE}>
                      <p style={coachHubSectionTitleStyle}>Items</p>
                      <div style={COACH_HUB_ACTION_GRID_STYLE}>
                        <button
                          type="button"
                          style={{ ...coachHubActionButtonStyle, gridColumn: "1 / -1" }}
                          disabled={isPlaybackLocked}
                          onClick={() => setItemMode((previous) => (previous === "edit" ? "locked" : "edit"))}
                        >
                          {effectiveItemMode === "edit" ? "Lock Items" : "Edit Items"}
                        </button>
                        <button
                          type="button"
                          style={{ ...coachHubActionButtonStyle, gridColumn: "1 / -1" }}
                          disabled={isPlaybackLocked || isMultiBall}
                          onClick={freeBall}
                        >
                          Free Ball
                        </button>
                        {TACTICAL_ITEM_CHOICES.map((choice) => (
                          <button
                            key={`item-${choice.type}`}
                            type="button"
                            style={coachHubActionButtonStyle}
                            disabled={isPlaybackLocked}
                            onClick={() => addItem(choice.type)}
                          >
                            + {choice.label}
                          </button>
                        ))}
                        <button
                          type="button"
                          style={{ ...coachHubActionButtonStyle, gridColumn: "1 / -1" }}
                          disabled={isPlaybackLocked}
                          onClick={clearItems}
                        >
                          Clear Items
                        </button>
                      </div>
                    </div>
                  ) : null}

                  {activeToolsSection === "board" ? (
                    <div style={COACH_HUB_SECTION_STYLE}>
                      <p style={coachHubSectionTitleStyle}>Board</p>
                      <div style={COACH_HUB_ACTION_GRID_STYLE}>
                        <button type="button" style={coachHubActionButtonStyle} onClick={handleNewBoard}>
                          New Board
                        </button>
                        <button type="button" style={coachHubActionButtonStyle} onClick={clearTacticalDrawings}>
                          Clear Drawings
                        </button>
                        <button type="button" style={coachHubActionButtonStyle} onClick={resetBoardFromTools}>
                          Reset Board
                        </button>
                        <button type="button" style={coachHubActionButtonStyle} onClick={goHome}>
                          Home
                        </button>
                        <button type="button" style={coachHubActionButtonStyle} onClick={openMenuFromTools}>
                          Menu
                        </button>
                      </div>
                    </div>
                  ) : null}
                </div>
              </div>
            </div>
              ) : (
            <div style={TOOLS_PORTAL_BACKDROP_STYLE} role="presentation" onPointerDown={handleToolsBackdropPointerDown}>
              <div
                ref={toolsMenuRef}
                className={isMobilePortraitTools ? "mobile-portrait-tools-panel" : undefined}
                style={toolsPortalPanelStyle}
                role="dialog"
                aria-modal="false"
                aria-label="PáircVision Board tools"
                onPointerDown={(event) => event.stopPropagation()}
                onClick={(event) => event.stopPropagation()}
              >
            <div style={coachHubTabGridStyle}>
              <button
                type="button"
                style={activeToolsSection === "draw" ? coachHubTabButtonActiveStyle : coachHubTabButtonStyle}
                onClick={() => setActiveToolsSection("draw")}
              >
                Draw
              </button>
              <button
                type="button"
                style={activeToolsSection === "teams" ? coachHubTabButtonActiveStyle : coachHubTabButtonStyle}
                onClick={() => setActiveToolsSection("teams")}
              >
                Teams
              </button>
              <button
                type="button"
                style={activeToolsSection === "items" ? coachHubTabButtonActiveStyle : coachHubTabButtonStyle}
                onClick={() => setActiveToolsSection("items")}
              >
                Items
              </button>
              <button
                type="button"
                style={activeToolsSection === "board" ? coachHubTabButtonActiveStyle : coachHubTabButtonStyle}
                onClick={() => setActiveToolsSection("board")}
              >
                Board
              </button>
            </div>

            {activeToolsSection === "draw" ? (
              <DrawToolPanel
                title="Draw"
                tools={buildTacticalDrawToolOptions({
                  labels: DEFAULT_DRAW_TOOL_LABELS,
                  tacticalTool,
                  textToolActive,
                  onSelectTool: applyTacticalToolFromMenu,
                  onSelectLabel: activateTextTool,
                  practiceAreas: surfaceUsesPracticeAreas(slateSurface),
                })}
                colors={buildTacticalDrawColorOptions({
                  activeColor: activeTacticalPenColor,
                  onSelectColor: applyTacticalPenColor,
                })}
                styles={tacticalDrawToolPanelStyles}
                toolGridClassName={isMobilePortraitTools ? "mobile-portrait-tool-grid" : "coach-hub-tool-grid"}
                showColorSectionTitle={isCompactLandscapeTools}
              />
            ) : null}

            {activeToolsSection === "teams" ? (
              <div style={COACH_HUB_SECTION_STYLE}>
                <p style={coachHubSectionTitleStyle}>Teams</p>
                <p style={{ ...coachHubSectionTitleStyle, color: "#93c5fd", marginTop: 4 }}>
                  Team A — {bluePlayerCount}/15
                </p>
                <div style={{ display: "grid", gridTemplateColumns: "repeat(5, minmax(0, 1fr))", gap: "3px" }}>
                  {[1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15].map((n) => (
                    <button
                      key={`blue-${n}`}
                      type="button"
                      disabled={isPlaybackLocked}
                      style={blueActiveNumbers.has(n)
                        ? { ...COACH_HUB_TOOL_BUTTON_STYLE, border: "1px solid rgba(147,197,253,0.70)", background: "rgba(30,58,138,0.70)", color: "#e0f2fe" }
                        : COACH_HUB_TOOL_BUTTON_STYLE}
                      onClick={() => togglePlayerNumber("BLUE", n)}
                    >
                      {n}
                    </button>
                  ))}
                </div>
                <div style={{ ...coachHubActionGridStyle, marginTop: 3 }}>
                  <button type="button" style={coachHubActionButtonStyle} disabled={isPlaybackLocked} onClick={() => fillTeam("BLUE")}>
                    Fill 15
                  </button>
                  <button type="button" style={coachHubActionButtonStyle} disabled={isPlaybackLocked} onClick={() => clearTeam("BLUE")}>
                    Clear All
                  </button>
                </div>
                <p style={{ ...coachHubSectionTitleStyle, color: "#fca5a5", marginTop: 6 }}>
                  Team B — {redPlayerCount}/15
                </p>
                <div style={{ display: "grid", gridTemplateColumns: "repeat(5, minmax(0, 1fr))", gap: "3px" }}>
                  {[1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15].map((n) => (
                    <button
                      key={`red-${n}`}
                      type="button"
                      disabled={isPlaybackLocked}
                      style={redActiveNumbers.has(n)
                        ? { ...COACH_HUB_TOOL_BUTTON_STYLE, border: "1px solid rgba(252,165,165,0.70)", background: "rgba(127,29,29,0.70)", color: "#fee2e2" }
                        : COACH_HUB_TOOL_BUTTON_STYLE}
                      onClick={() => togglePlayerNumber("RED", n)}
                    >
                      {n}
                    </button>
                  ))}
                </div>
                <div style={{ ...coachHubActionGridStyle, marginTop: 3 }}>
                  <button type="button" style={coachHubActionButtonStyle} disabled={isPlaybackLocked} onClick={() => fillTeam("RED")}>
                    Fill 15
                  </button>
                  <button type="button" style={coachHubActionButtonStyle} disabled={isPlaybackLocked} onClick={() => clearTeam("RED")}>
                    Clear All
                  </button>
                </div>
              </div>
            ) : null}

            {activeToolsSection === "items" ? (
              <div style={COACH_HUB_SECTION_STYLE}>
                <p style={coachHubSectionTitleStyle}>Items</p>
                <div style={coachHubActionGridStyle}>
                  <button
                    type="button"
                    style={{ ...coachHubActionButtonStyle, gridColumn: "1 / -1" }}
                    disabled={isPlaybackLocked}
                    onClick={() => setItemMode((previous) => (previous === "edit" ? "locked" : "edit"))}
                  >
                    {effectiveItemMode === "edit" ? "Lock Items" : "Edit Items"}
                  </button>
                  <button
                    type="button"
                    style={{ ...coachHubActionButtonStyle, gridColumn: "1 / -1" }}
                    disabled={isPlaybackLocked || isMultiBall}
                    onClick={freeBall}
                  >
                    Free Ball
                  </button>
                  {TACTICAL_ITEM_CHOICES.map((choice) => (
                    <button
                      key={`item-${choice.type}`}
                      type="button"
                      style={coachHubActionButtonStyle}
                      disabled={isPlaybackLocked}
                      onClick={() => addItem(choice.type)}
                    >
                      + {choice.label}
                    </button>
                  ))}
                  <button
                    type="button"
                    style={{ ...coachHubActionButtonStyle, gridColumn: "1 / -1" }}
                    disabled={isPlaybackLocked}
                    onClick={clearItems}
                  >
                    Clear Items
                  </button>
                </div>
              </div>
            ) : null}

            {activeToolsSection === "board" ? (
              <div style={COACH_HUB_SECTION_STYLE}>
                <p style={coachHubSectionTitleStyle}>Board</p>
                <div style={coachHubActionGridStyle}>
                  <button type="button" style={coachHubActionButtonStyle} onClick={handleNewBoard}>
                    New Board
                  </button>
                  <button type="button" style={coachHubActionButtonStyle} onClick={clearTacticalDrawings}>
                    Clear Drawings
                  </button>
                  <button type="button" style={coachHubActionButtonStyle} onClick={resetBoardFromTools}>
                    Reset Board
                  </button>
                  <button type="button" style={coachHubActionButtonStyle} onClick={goHome}>
                    Home
                  </button>
                  <button type="button" style={coachHubActionButtonStyle} onClick={openMenuFromTools}>
                    Menu
                  </button>
                </div>
              </div>
            ) : null}
              </div>
            </div>
              ),
            overlayPortalRoot,
          )
          : null}
        {!isWhiteboardMode && actionsOpen ? (
          <div ref={actionsMenuRef} style={actionsPopoutStyle}>
            {tourSupported ? (
              <button
                type="button"
                className="control-button"
                style={ACTIONS_MENU_TWO_LINE_BUTTON_STYLE}
                onClick={startGuidedTour}
              >
                <span>How to use Tactical Slate</span>
              </button>
            ) : null}
            <PlayerTokensSelector
              style={tacticalTokenStyle}
              size={playerTokenSize}
              open={playerTokensSubmenuOpen}
              onToggle={() => setPlayerTokensSubmenuOpen((open) => !open)}
              onStyleChange={handlePlayerTokenStyleChange}
              onSizeChange={handlePlayerTokenSizeChange}
              extra={
                tacticalPlayer && tacticalPlayerState.supported && goalViewSupported
                  ? (accordion) => (
                      <TacticalPlayerMenuSection
                        controller={tacticalPlayer}
                        snapshot={tacticalPlayerState}
                        goalViewMode={goalView.mode}
                        camera={goalView.camera}
                        onEnterGoalView={() => goalView.setMode("left-end")}
                        open={accordion.open}
                        onToggle={accordion.onToggle}
                      />
                    )
                  : undefined
              }
            />
            {sport === "gaelic" ? (
              <div style={TOKEN_STYLE_MENU_SECTION_STYLE}>
                <button
                  type="button"
                  className="control-button"
                  style={PLAYER_TOKENS_MENU_TRIGGER_STYLE}
                  aria-expanded={surfaceSubmenuOpen}
                  onClick={() => setSurfaceSubmenuOpen((open) => !open)}
                >
                  <span style={PLAYER_TOKENS_MENU_TRIGGER_TITLE_ROW_STYLE}>Surface</span>
                  <span style={PLAYER_TOKENS_MENU_TRIGGER_CURRENT_STYLE}>
                    Current: {TACTICAL_SLATE_SURFACE_LABELS[slateSurface]}
                    {" "}
                    {surfaceSubmenuOpen ? "⌄" : "›"}
                  </span>
                </button>
                {surfaceSubmenuOpen ? (
                  <div style={PLAYER_TOKENS_SUBMENU_STYLE}>
                    <div style={TOKEN_STYLE_MENU_ROW_STYLE}>
                      {TACTICAL_SLATE_SURFACES.map((choice) => (
                        <button
                          key={`surface-${choice}`}
                          type="button"
                          className="control-button"
                          style={slateSurface === choice ? TOKEN_STYLE_MENU_BUTTON_ACTIVE_STYLE : TOKEN_STYLE_MENU_BUTTON_STYLE}
                          aria-current={slateSurface === choice ? "true" : undefined}
                          onClick={() => goToSurface(choice)}
                        >
                          {slateSurface === choice ? "✓ " : ""}
                          {TACTICAL_SLATE_SURFACE_LABELS[choice]}
                        </button>
                      ))}
                    </div>
                  </div>
                ) : null}
              </div>
            ) : null}
            <button type="button" className="control-button" style={ACTIONS_MENU_BUTTON_STYLE} onClick={openQuickShareEntry}>
              Share Board
            </button>
            <button
              type="button"
              className="control-button"
              style={
                isCanvasRecordingActive
                  ? { ...ACTIONS_MENU_BUTTON_STYLE, opacity: 0.45, cursor: "not-allowed" }
                  : ACTIONS_MENU_BUTTON_STYLE
              }
              disabled={isCanvasRecordingActive}
              title="Present the board without editor controls"
              onClick={enterFullView}
            >
              ⛶ Full View
            </button>
            <button type="button" className="control-button" style={ACTIONS_MENU_BUTTON_STYLE} onClick={openMyBoardsEntry}>
              My Boards
            </button>
            {SLATE_IMAGE_BG_ENABLED ? (
              <button type="button" className="control-button" style={ACTIONS_MENU_BUTTON_STYLE} onClick={openCoachingClipEntry}>
                🎬 Coaching Slideshow
              </button>
            ) : null}
            <button
              type="button"
              className="control-button"
              style={shouldBlockPortraitInput ? DISABLED_CONTROL_BUTTON_STYLE : ACTIONS_MENU_BUTTON_STYLE}
              onClick={handleNewBoard}
              disabled={shouldBlockPortraitInput}
            >
              New Board
            </button>
            <button type="button" className="control-button" style={ACTIONS_MENU_BUTTON_STYLE} onClick={goHome}>
              Home
            </button>
            <button type="button" className="control-button" style={ACTIONS_MENU_TWO_LINE_BUTTON_STYLE} onClick={goToTacticalSequence}>
              <span>{TACTICAL_SEQUENCE_MENU_LABEL}</span>
              <span style={ACTIONS_MENU_BUTTON_SUBTITLE_STYLE}>{TACTICAL_SEQUENCE_MENU_SUBTITLE}</span>
            </button>
          </div>
        ) : null}
        {!isWhiteboardMode && myBoardsOpen ? (
          <div ref={myBoardsPopoverRef} style={myBoardsPopoverStyle} role="dialog" aria-modal="false" aria-label="My Boards">
            <div style={MY_BOARDS_HEADER_STYLE}>
              <p style={MY_BOARDS_TITLE_STYLE}>My Boards</p>
              <button
                type="button"
                className="control-button"
                style={isPlaybackLocked ? DISABLED_CONTROL_BUTTON_STYLE : MY_BOARDS_SAVE_BUTTON_STYLE}
                disabled={isPlaybackLocked}
                ref={tourTargetSaveRef}
                onClick={() => { handleSaveCurrentBoard(); }}
              >
                Save Current
              </button>
            </div>
            {savedBoards.length <= 0 ? (
              <p style={MY_BOARDS_EMPTY_STYLE}>No saved boards yet. Save your current setup to build your board roll.</p>
            ) : (
              savedBoards.map((board) => (
                <div key={board.id} style={MY_BOARDS_CARD_STYLE}>
                  {board.thumbnail ? (
                    <img src={board.thumbnail} alt={`${board.name} preview`} style={MY_BOARDS_THUMBNAIL_STYLE} loading="lazy" />
                  ) : (
                    <div style={{ ...MY_BOARDS_THUMBNAIL_STYLE, display: "grid", placeItems: "center", color: "#93afc4", fontSize: "9px" }}>
                      No Preview
                    </div>
                  )}
                  <p style={MY_BOARDS_META_STYLE}>{board.name}</p>
                  <p style={MY_BOARDS_TIMESTAMP_STYLE}>Updated {formatBoardUpdatedAt(board.updatedAt)}</p>
                  <div style={MY_BOARDS_ACTION_ROW_STYLE}>
                    <button type="button" className="control-button" style={MY_BOARDS_ACTION_BUTTON_STYLE} onClick={() => handleOpenSavedBoard(board.id)}>
                      Open
                    </button>
                    <button
                      type="button"
                      className="control-button"
                      style={MY_BOARDS_ACTION_BUTTON_STYLE}
                      onClick={() => handleRenameBoard(board.id, board.name)}
                    >
                      Rename
                    </button>
                    <button
                      type="button"
                      className="control-button"
                      style={MY_BOARDS_ACTION_BUTTON_STYLE}
                      onClick={() => handleDuplicateBoard(board.id)}
                    >
                      Copy
                    </button>
                    <button
                      type="button"
                      className="control-button"
                      style={MY_BOARDS_ACTION_BUTTON_STYLE}
                      onClick={() => handleDeleteBoard(board.id, board.name)}
                    >
                      Delete
                    </button>
                  </div>
                </div>
              ))
            )}
            <button type="button" className="control-button" style={MY_BOARDS_ACTION_BUTTON_STYLE} onClick={closeMyBoardsMenu}>
              Close
            </button>
          </div>
        ) : null}
        {SLATE_IMAGE_BG_ENABLED && !isWhiteboardMode && !isStatsMode && coachingClipOpen ? (
          <CoachingClipPanel
            clip={coachingClip}
            onClose={closeCoachingClipPanel}
            onAddSlide={handleAddCoachingSlide}
            getSurface={() => surfaceRef.current}
            getTextAnnotations={() => textAnnotationsRef.current}
            panelRef={coachingClipPanelRef}
          />
        ) : null}
        {!isWhiteboardMode ? (
          <ShareSheet
            open={boardShareOpen}
            onClose={() => setBoardShareOpen(false)}
            heading="Share Board"
            input={{
              getBlob: captureBoardSnapshotBlob,
              filename: "paircvision-board.png",
              title: "PáircVision Board",
            }}
          />
        ) : null}
        {!isWhiteboardMode && !(isPortrait && controlsOpen) ? (
          <button
            ref={actionsBubbleButtonRef}
            type="button"
            className="floating-bubble"
            style={actionsBubbleStyle}
            aria-label="Open actions"
            onClick={() =>
              setActionsOpen((open) => {
                const next = !open;
                if (next) {
                  setControlsOpen(false);
                  setQuickShareOpen(false);
                  setMyBoardsOpen(false);
                }
                return next;
              })
            }
          >
            ⋯
          </button>
        ) : null}
        {!isWhiteboardMode && !shouldBlockPortraitInput ? (
          <button
            type="button"
            className="floating-bubble"
            style={LEFT_BUBBLE_STYLE}
            aria-label="Open phases"
            title="Phases, playback and board controls"
            onClick={() =>
              setControlsOpen((open) => {
                const next = !open;
                if (next) {
                  setActionsOpen(false);
                  setQuickShareOpen(false);
                  setMyBoardsOpen(false);
                }
                return next;
              })
            }
          >
            Phases
          </button>
        ) : null}
        {!isWhiteboardMode && !shouldBlockPortraitInput ? (
          <button
            ref={toolsBubbleButtonRef}
            type="button"
            className={isCompactLandscapeTools ? "floating-bubble" : "floating-bubble floating-bubble-tool"}
            style={isCompactLandscapeTools ? MOBILE_TOOLS_BUBBLE_STYLE : TOOL_BUBBLE_STYLE}
            aria-label={toolsOpen ? "Close tools" : "Open tools"}
            aria-expanded={toolsOpen}
            onClick={() =>
              setToolsOpen((open) => {
                const next = !open;
                if (next) {
                  setActiveToolsSection("draw");
                  setActionsOpen(false);
                  setQuickShareOpen(false);
                  setMyBoardsOpen(false);
                  setControlsOpen(false);
                }
                return next;
              })
            }
          >
            <span className="tool-bubble-icon" aria-hidden="true">
              <img className="tool-bubble-logo" src="/pv-logo-icon.svg" alt="PáircVision menu" />
              <span className="tool-bubble-label">☰ Tools</span>
            </span>
          </button>
        ) : null}
        {!isWhiteboardMode && quickShareOnboardingOpen ? (
          <div
            style={{
              ...QUICK_SHARE_ONBOARDING_OVERLAY_STYLE,
              opacity: quickShareOnboardingEntered ? 1 : 0,
            }}
            role="presentation"
          >
            <div
              ref={quickShareOnboardingCardRef}
              style={{
                ...QUICK_SHARE_ONBOARDING_CARD_STYLE,
                opacity: quickShareOnboardingEntered ? 1 : 0,
                transform: quickShareOnboardingEntered ? "scale(1)" : "scale(0.98)",
              }}
              role="dialog"
              aria-modal="false"
              aria-label="Share Board onboarding"
            >
              <p style={QUICK_SHARE_ONBOARDING_TITLE_STYLE}>Share Board</p>
              <p style={QUICK_SHARE_ONBOARDING_BODY_STYLE}>
                Use your phone&apos;s screen recorder.
                <br />
                Share the saved video directly to WhatsApp.
              </p>
              <button
                type="button"
                className="control-button"
                style={QUICK_SHARE_ONBOARDING_BUTTON_STYLE}
                onClick={() => dismissQuickShareOnboarding(true)}
              >
                Continue to Share Board
              </button>
            </div>
          </div>
        ) : null}
        </>) : null}
        {/* Existing recording UI, shared with Full View: the clip result
            (Share popover, only once a clip is ready), countdown and REC. */}
        {!isWhiteboardMode && quickShareOpen && (!isFullViewActive || slateRecordBlob) ? (
          <div ref={quickSharePopoverRef} style={quickSharePopoverStyle} role="dialog" aria-modal="false" aria-label="Share Board">
            <p style={QUICK_SHARE_TITLE_STYLE}>Share Board</p>
            {!isFullViewActive ? (
              <>
                <button type="button" className="control-button" style={QUICK_SHARE_OPTION_BUTTON_STYLE} onClick={handleQuickShareSnapshot}>
                  <span style={QUICK_SHARE_OPTION_TITLE_STYLE}>📸 Snapshot</span>
                  <span style={QUICK_SHARE_OPTION_SUBTITLE_STYLE}>Save or share the current board.</span>
                </button>
                <div style={{ height: "1px", background: "rgba(212, 228, 244, 0.12)", margin: "1px 0" }} />
              </>
            ) : null}
            {slateRecordPhase === "idle" ? (
              <button type="button" className="control-button" style={QUICK_SHARE_OPTION_BUTTON_STYLE} onClick={handleQuickShareRecordClip}>
                <span style={QUICK_SHARE_OPTION_TITLE_STYLE}>🎥 Record</span>
                <span style={QUICK_SHARE_OPTION_SUBTITLE_STYLE}>Record the board.</span>
              </button>
            ) : null}
            {slateRecordPhase === "panel" ? (
              <div style={{ display: "grid", gap: "5px" }}>
                <span style={{ ...QUICK_SHARE_OPTION_TITLE_STYLE, padding: "2px 0" }}>🎥 Record</span>
                <span style={{ ...QUICK_SHARE_OPTION_SUBTITLE_STYLE, color: "rgba(180, 210, 255, 0.55)" }}>Record the board. Stop when finished — auto-stops at 10 min.</span>
                <div style={{ display: "flex", gap: "4px", alignItems: "center", flexWrap: "wrap" }}>
                  <button
                    type="button"
                    className="control-button"
                    style={{ ...QUICK_SHARE_OPTION_BUTTON_STYLE, height: "28px", flex: 1, border: "1px solid rgba(255, 80, 80, 0.50)", color: "rgba(255, 190, 190, 0.95)" }}
                    onClick={slateStartCountdown}
                  >
                    🎥 Record
                  </button>
                  <button
                    type="button"
                    className="control-button"
                    style={{ ...QUICK_SHARE_OPTION_BUTTON_STYLE, height: "28px", flex: 1, border: "1px solid rgba(180, 120, 255, 0.55)", color: "rgba(220, 190, 255, 0.95)" }}
                    onClick={() => { void slateStartCountdownWithVoice(); }}
                  >
                    🎙 Voice Record
                  </button>
                  <button
                    type="button"
                    className="control-button"
                    style={{ ...QUICK_SHARE_OPTION_BUTTON_STYLE, height: "28px" }}
                    onClick={slateDismissRecord}
                    aria-label="Dismiss recording options"
                    title="Dismiss recording options"
                  >
                    ✕
                  </button>
                </div>
                {slateMicStatus === "denied" ? (
                  <span style={{ ...QUICK_SHARE_OPTION_SUBTITLE_STYLE, color: "rgba(255, 180, 100, 0.85)" }}>
                    Mic access denied — recording silently
                  </span>
                ) : null}
                {slateMicStatus === "unavailable" ? (
                  <span style={{ ...QUICK_SHARE_OPTION_SUBTITLE_STYLE, color: "rgba(255, 180, 100, 0.85)" }}>
                    Microphone not available — recording silently
                  </span>
                ) : null}
              </div>
            ) : null}
            {slateRecordBlob ? (
              <div style={{ display: "grid", gap: "6px" }}>
                <div style={{ fontSize: "11px", fontWeight: 700, color: "rgba(200, 225, 255, 0.90)", fontFamily: "Inter, system-ui, sans-serif", letterSpacing: "0.02em" }}>Clip Ready</div>
                {slateRecordBlobUrl && !slateRecordHasAudio ? (
                  <video
                    key={slateRecordBlobUrl}
                    src={slateRecordBlobUrl}
                    preload="metadata"
                    controls
                    playsInline
                    onLoadStart={(e) => {
                      const vid = e.currentTarget as HTMLVideoElement;
                      if (IS_DIAG_PREVIEW) {
                        console.debug("[PV REC] slate video loadstart rs:", vid.readyState, "ns:", vid.networkState);
                        setSlateClipDiag((p) => ({ ...p, events: [...p.events, "loadstart"], rs: vid.readyState, ns: vid.networkState, src: vid.currentSrc }));
                      }
                    }}
                    onLoadedMetadata={(e) => {
                      const vid = e.currentTarget as HTMLVideoElement;
                      const d = vid.duration;
                      setSlateClipVideoReady(true);
                      setSlateClipBlankWarning(false);
                      if (slateClipBlankTimerRef.current) { clearTimeout(slateClipBlankTimerRef.current); slateClipBlankTimerRef.current = null; }
                      if (IS_DIAG_PREVIEW) {
                        console.debug("[PV REC] slate video loadedmetadata dur:", d, "readyState:", vid.readyState, "vw:", vid.videoWidth, "vh:", vid.videoHeight);
                        try { vid.currentTime = 0.001; } catch { /* seek may throw */ }
                        setSlateClipDiag((p) => ({ ...p, events: [...p.events, "loadedmetadata"], rs: vid.readyState, ns: vid.networkState, src: vid.currentSrc, dur: d, vw: vid.videoWidth, vh: vid.videoHeight, seeked: true }));
                      }
                    }}
                    onLoadedData={(e) => {
                      const vid = e.currentTarget as HTMLVideoElement;
                      setSlateClipVideoReady(true);
                      setSlateClipBlankWarning(false);
                      if (slateClipBlankTimerRef.current) { clearTimeout(slateClipBlankTimerRef.current); slateClipBlankTimerRef.current = null; }
                      if (IS_DIAG_PREVIEW) {
                        console.debug("[PV REC] slate video loadeddata rs:", vid.readyState);
                        setSlateClipDiag((p) => ({ ...p, events: [...p.events, "loadeddata"], rs: vid.readyState, ns: vid.networkState }));
                      }
                    }}
                    onCanPlay={(e) => {
                      const vid = e.currentTarget as HTMLVideoElement;
                      setSlateClipVideoReady(true);
                      setSlateClipBlankWarning(false);
                      if (slateClipBlankTimerRef.current) { clearTimeout(slateClipBlankTimerRef.current); slateClipBlankTimerRef.current = null; }
                      if (IS_DIAG_PREVIEW) {
                        console.debug("[PV REC] slate video canplay rs:", vid.readyState);
                        setSlateClipDiag((p) => ({ ...p, events: [...p.events, "canplay"], rs: vid.readyState, ns: vid.networkState }));
                      }
                    }}
                    onSeeked={(e) => {
                      const vid = e.currentTarget as HTMLVideoElement;
                      if (IS_DIAG_PREVIEW) {
                        console.debug("[PV REC] slate video seeked rs:", vid.readyState);
                        setSlateClipDiag((p) => ({ ...p, events: [...p.events, "seeked"], rs: vid.readyState }));
                      }
                    }}
                    onStalled={(e) => {
                      const vid = e.currentTarget as HTMLVideoElement;
                      if (IS_DIAG_PREVIEW) {
                        console.debug("[PV REC] slate video stalled rs:", vid.readyState, "ns:", vid.networkState);
                        setSlateClipDiag((p) => ({ ...p, events: [...p.events, "stalled"], rs: vid.readyState, ns: vid.networkState }));
                      }
                    }}
                    onAbort={(e) => {
                      const vid = e.currentTarget as HTMLVideoElement;
                      if (IS_DIAG_PREVIEW) {
                        console.debug("[PV REC] slate video abort rs:", vid.readyState);
                        setSlateClipDiag((p) => ({ ...p, events: [...p.events, "abort"], rs: vid.readyState }));
                      }
                    }}
                    onError={(e) => {
                      const vid = e.currentTarget as HTMLVideoElement;
                      const errMsg = vid.error ? `${vid.error.code}: ${vid.error.message}` : "unknown";
                      if (IS_DIAG_PREVIEW) {
                        console.debug("[PV REC] slate video error code:", vid.error?.code, "msg:", vid.error?.message, "src:", vid.src.slice(0, 40));
                        setSlateClipDiag((p) => ({ ...p, events: [...p.events, "error"], rs: vid.readyState, ns: vid.networkState, err: errMsg }));
                      }
                    }}
                    style={{ width: "100%", maxHeight: "110px", borderRadius: "6px", background: "#000", display: "block" }}
                  />
                ) : null}
                {/* Clip info — coach-friendly, no codec strings */}
                {(() => {
                  const hasH264 = slateRecordMimeType.includes("avc1") || slateRecordMimeType.toLowerCase().includes("h264");
                  const mimeBase = slateRecordMimeType.split(";")[0].trim().toLowerCase();
                  const mismatch = mimeBase === "video/mp4" && !hasH264;
                  const size = slateRecordBlob.size >= 1_048_576
                    ? `${(slateRecordBlob.size / 1_048_576).toFixed(1)} MB`
                    : `${Math.round(slateRecordBlob.size / 1024)} KB`;
                  const durStr = slateRecordElapsed > 0 ? formatRecordTime(slateRecordElapsed) : null;
                  return (
                    <div style={{ display: "flex", gap: "8px", flexWrap: "wrap", alignItems: "center" }}>
                      {slateRecordHasAudio
                        ? <span style={{ ...QUICK_SHARE_OPTION_SUBTITLE_STYLE, color: "rgba(160, 255, 160, 0.85)", fontWeight: 650 }}>🎙 Voice</span>
                        : <span style={{ ...QUICK_SHARE_OPTION_SUBTITLE_STYLE, color: "rgba(180, 210, 255, 0.45)" }}>Silent</span>}
                      {durStr ? <span style={{ ...QUICK_SHARE_OPTION_SUBTITLE_STYLE }}>Duration: {durStr}</span> : null}
                      <span style={{ ...QUICK_SHARE_OPTION_SUBTITLE_STYLE }}>Size: {size}</span>
                      {mismatch ? <span style={{ fontSize: "7.5px", color: "rgba(255, 200, 100, 0.65)", fontFamily: "Inter, system-ui, sans-serif" }}>⚠ sharing as .webm</span> : null}
                    </div>
                  );
                })()}
                {slateRecordFinaliseWarning ? <RecordingFinaliseWarning message={slateRecordFinaliseWarning} /> : null}
                {/* Diagnostics panel — visible only when ?diag is in the URL */}
                {IS_DIAG_PREVIEW ? (
                  <div style={{ fontFamily: "'SF Mono', 'Roboto Mono', 'Courier New', monospace", fontSize: "8.5px", color: "rgba(180, 255, 180, 0.85)", background: "rgba(0, 20, 0, 0.70)", borderRadius: "5px", padding: "5px 6px", display: "grid", gap: "2px", lineHeight: 1.5, border: "1px solid rgba(100, 200, 100, 0.20)" }}>
                    <div style={{ fontWeight: 700, color: "rgba(140, 255, 140, 0.95)", marginBottom: "2px" }}>◉ Recorder Diagnostics</div>
                    <div>requestedMime: <span style={{ color: "rgba(255, 220, 120, 0.95)" }}>{slateRecordMimeType || "—"}</span></div>
                    <div>blob.type: <span style={{ color: "rgba(255, 220, 120, 0.95)" }}>{slateRecordBlob?.type || "—"}</span></div>
                    <div>blob.size: <span style={{ color: "rgba(255, 220, 120, 0.95)" }}>{slateRecordBlob ? `${slateRecordBlob.size.toLocaleString()} bytes` : "—"}</span></div>
                    <div>objectUrl: <span style={{ color: slateRecordBlobUrl ? "rgba(100, 255, 120, 0.95)" : "rgba(255, 100, 100, 0.90)" }}>{slateRecordBlobUrl ? "yes" : "no"}</span></div>
                    <div>video.currentSrc: <span style={{ color: slateClipDiag.src ? "rgba(100, 255, 120, 0.95)" : "rgba(255, 100, 100, 0.90)" }}>{slateClipDiag.src ? "yes" : "no"}</span></div>
                    <div>readyState: <span style={{ color: "rgba(255, 220, 120, 0.95)" }}>{slateClipDiag.rs >= 0 ? `${slateClipDiag.rs} (${DIAG_RS[slateClipDiag.rs] ?? "?"})` : "—"}</span></div>
                    <div>networkState: <span style={{ color: "rgba(255, 220, 120, 0.95)" }}>{slateClipDiag.ns >= 0 ? `${slateClipDiag.ns} (${DIAG_NS[slateClipDiag.ns] ?? "?"})` : "—"}</span></div>
                    <div>error: <span style={{ color: slateClipDiag.err ? "rgba(255, 100, 100, 0.95)" : "rgba(100, 255, 120, 0.95)" }}>{slateClipDiag.err ?? "none"}</span></div>
                    <div>duration: <span style={{ color: "rgba(255, 220, 120, 0.95)" }}>{Number.isFinite(slateClipDiag.dur) ? `${slateClipDiag.dur.toFixed(2)}s` : "—"}</span></div>
                    <div>videoWidth×Height: <span style={{ color: "rgba(255, 220, 120, 0.95)" }}>{slateClipDiag.vw > 0 ? `${slateClipDiag.vw}×${slateClipDiag.vh}` : "—"}</span></div>
                    <div>seeked (first frame): <span style={{ color: slateClipDiag.seeked ? "rgba(100, 255, 120, 0.95)" : "rgba(255, 200, 100, 0.80)" }}>{slateClipDiag.seeked ? "yes" : "no"}</span></div>
                    <div>hasAudio: <span style={{ color: "rgba(255, 220, 120, 0.95)" }}>{slateRecordHasAudio ? "yes" : "no"}</span></div>
                    <div>events: <span style={{ color: "rgba(180, 230, 255, 0.90)" }}>{slateClipDiag.events.length > 0 ? slateClipDiag.events.join(" → ") : "—"}</span></div>
                    <button
                      type="button"
                      style={{ marginTop: "3px", height: "20px", borderRadius: "4px", border: "1px solid rgba(100, 200, 100, 0.35)", background: "rgba(0, 60, 20, 0.60)", color: "rgba(140, 255, 140, 0.90)", fontFamily: "'SF Mono', 'Roboto Mono', monospace", fontSize: "8.5px", fontWeight: 600, cursor: "pointer", letterSpacing: "0.03em" }}
                      onClick={() => { if (slateRecordBlobUrl) window.open(slateRecordBlobUrl, "_blank"); }}
                    >
                      Open Clip ↗
                    </button>
                  </div>
                ) : null}
                {/* Primary action — Share full-width */}
                <button
                  type="button"
                  className="control-button"
                  disabled={slateIsSharing}
                  style={{ width: "100%", height: "38px", borderRadius: "9px", border: "1px solid rgba(80, 160, 255, 0.50)", background: slateIsSharing ? "rgba(8, 28, 58, 0.60)" : "rgba(16, 48, 96, 0.82)", color: slateIsSharing ? "rgba(170, 210, 255, 0.45)" : "rgba(180, 222, 255, 0.96)", fontFamily: "Inter, system-ui, sans-serif", fontSize: "11px", fontWeight: 700, letterSpacing: "0.04em", cursor: slateIsSharing ? "default" : "pointer", minWidth: 0 }}
                  onClick={() => { void slateShareClip(); }}
                >
                  {slateIsSharing ? "Preparing coaching clip…" : "Share"}
                </button>
                {/* Secondary actions — 2-column grid, no width:100% inheritance issues */}
                <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "5px" }}>
                  <button
                    type="button"
                    className="control-button"
                    style={{ height: "32px", borderRadius: "8px", border: "1px solid rgba(100, 160, 255, 0.28)", background: "rgba(8, 24, 52, 0.64)", color: "rgba(160, 202, 255, 0.84)", fontFamily: "Inter, system-ui, sans-serif", fontSize: "10px", fontWeight: 650, letterSpacing: "0.04em", cursor: "pointer", minWidth: 0, width: "auto" }}
                    onClick={slateSaveClip}
                  >
                    Save
                  </button>
                  <button
                    type="button"
                    className="control-button"
                    style={{ height: "32px", borderRadius: "8px", border: "1px solid rgba(160, 60, 60, 0.28)", background: "transparent", color: "rgba(255, 130, 130, 0.68)", fontFamily: "Inter, system-ui, sans-serif", fontSize: "10px", fontWeight: 600, letterSpacing: "0.04em", cursor: "pointer", minWidth: 0, width: "auto" }}
                    onClick={slateDismissRecord}
                  >
                    Discard
                  </button>
                </div>
              </div>
            ) : null}
          </div>
        ) : null}
        {!isWhiteboardMode && slateRecordPhase === "countdown" ? (
          <div style={{ position: "fixed", top: "50%", left: "50%", transform: "translate(-50%, -50%)", zIndex: 30, fontSize: "100px", fontWeight: 900, color: "rgba(255, 255, 255, 0.94)", fontFamily: "Inter, system-ui, sans-serif", textShadow: "0 4px 32px rgba(0, 0, 0, 0.90)", pointerEvents: "none", userSelect: "none", lineHeight: 1 }}>
            {slateRecordCountdown}
          </div>
        ) : null}
        {!isWhiteboardMode && slateRecordPhase === "recording" ? (() => {
          const urgent = slateRecordElapsed >= 570;
          return (
            <div style={{ position: "fixed", top: "max(10px, calc(env(safe-area-inset-top, 0px) + 8px))", right: "max(10px, calc(env(safe-area-inset-right, 0px) + 8px))", zIndex: 25, display: "flex", flexDirection: "column", alignItems: "flex-end", gap: "4px" }}>
              <div style={{ display: "flex", alignItems: "center", gap: "5px", background: "rgba(8, 14, 10, 0.88)", backdropFilter: "blur(8px)", WebkitBackdropFilter: "blur(8px)", borderRadius: "20px", padding: "5px 10px 5px 7px", border: `1px solid ${urgent ? "rgba(255, 180, 60, 0.40)" : "rgba(255, 48, 48, 0.32)"}`, pointerEvents: "none" }}>
                <div style={{ width: "8px", height: "8px", borderRadius: "50%", background: urgent ? "#ffb83c" : "#ff3030", boxShadow: urgent ? "0 0 6px 1px rgba(255, 184, 60, 0.70)" : "0 0 6px 1px rgba(255, 48, 48, 0.70)", animation: "tp-rec-pulse 1.1s ease-in-out infinite", flexShrink: 0 }} />
                <span style={{ fontSize: "10px", fontWeight: 700, letterSpacing: "0.05em", color: urgent ? "rgba(255, 200, 100, 0.95)" : "rgba(255, 190, 190, 0.95)", fontFamily: "Inter, system-ui, sans-serif" }}>REC</span>
                {slateMicStatus === "active" ? <span style={{ fontSize: "11px", lineHeight: 1 }}>🎙</span> : null}
                <span style={{ fontSize: "10px", fontWeight: 600, fontFamily: "'SF Mono', 'Roboto Mono', 'Courier New', monospace", color: urgent ? "rgba(255, 200, 100, 0.95)" : "rgba(240, 220, 220, 0.80)", letterSpacing: "0.02em" }}>
                  {formatRecordTime(slateRecordElapsed)}
                </span>
              </div>
              <span style={{ fontSize: "8px", color: "rgba(180, 210, 255, 0.35)", fontFamily: "Inter, system-ui, sans-serif", paddingRight: "4px", pointerEvents: "none" }}>Auto-stops 10:00</span>
              <button
                type="button"
                onClick={slateStopRecording}
                style={{ padding: "6px 14px", borderRadius: "14px", border: "1px solid rgba(255, 70, 70, 0.55)", background: "rgba(36, 6, 6, 0.90)", backdropFilter: "blur(8px)", WebkitBackdropFilter: "blur(8px)", color: "rgba(255, 160, 160, 0.96)", fontFamily: "Inter, system-ui, sans-serif", fontSize: "10px", fontWeight: 700, letterSpacing: "0.04em", cursor: "pointer" }}
              >
                ■ Stop
              </button>
            </div>
          );
        })() : null}
        {!isWhiteboardMode && slateRecordPhase === "finalising" ? <RecordingFinalisingPill /> : null}
        {!isFullViewActive ? (<>
        {!isWhiteboardMode && shareTipMessage ? (
          <div style={SHARE_TIP_TOAST_STYLE} role="status" aria-live="polite">
            <p style={SHARE_TIP_TEXT_STYLE}>{shareTipMessage}</p>
          </div>
        ) : null}
        {!isWhiteboardMode ? (
          <BoardNoticeStack
            toast={quickBoardToast}
            status={boardStatusNotice}
            onDismissToast={dismissBoardToast}
            recoveryPrompt={
              pendingRecoveredBoardDraft && isRecoveredBoardPromptVisible ? (
                <div style={RECOVERY_PROMPT_STYLE} role="dialog" aria-label="Recovered board draft">
                  <p style={{ ...SHARE_TIP_TEXT_STYLE, margin: 0 }}>Recovered unsaved board — Resume or Discard</p>
                  <div style={RECOVERY_ACTIONS_STYLE}>
                    <button
                      type="button"
                      className="control-button"
                      style={{ ...QUICK_SHARE_OPTION_BUTTON_STYLE, ...RECOVERY_BUTTON_STYLE }}
                      onClick={resumeRecoveredBoardDraft}
                    >
                      Resume
                    </button>
                    <button
                      type="button"
                      className="control-button"
                      style={{ ...QUICK_SHARE_OPTION_BUTTON_STYLE, ...RECOVERY_BUTTON_STYLE }}
                      onClick={discardRecoveredBoardDraft}
                    >
                      Discard
                    </button>
                  </div>
                </div>
              ) : null
            }
          />
        ) : null}
        {isWhiteboardMode ? (
          <>
            <button
              ref={whiteboardHomeButtonRef}
              type="button"
              style={WHITEBOARD_HOME_BUTTON_STYLE}
              onClick={openWhiteboardHomeConfirm}
              aria-label="Go to Home"
              aria-expanded={whiteboardHomeConfirmOpen}
            >
              ⌂
            </button>
            {whiteboardHomeConfirmOpen ? (
              <div ref={whiteboardHomeConfirmRef} style={WHITEBOARD_HOME_CONFIRM_STYLE} role="dialog" aria-modal="false">
                <p style={WHITEBOARD_HOME_CONFIRM_TITLE_STYLE}>Leave PáircVision Board?</p>
                <p style={WHITEBOARD_HOME_CONFIRM_MESSAGE_STYLE}>Your current board may not be saved.</p>
                <div style={WHITEBOARD_HOME_CONFIRM_ACTIONS_STYLE}>
                  <button type="button" style={WHITEBOARD_HOME_CONFIRM_BUTTON_STYLE} onClick={closeWhiteboardHomeConfirm}>
                    Cancel
                  </button>
                  <button type="button" style={WHITEBOARD_HOME_CONFIRM_GO_BUTTON_STYLE} onClick={confirmWhiteboardGoHome}>
                    Go Home
                  </button>
                </div>
              </div>
            ) : null}
          </>
        ) : null}
        {confirmSheet && <ConfirmSheet {...confirmSheet} />}
        </>) : null}
        {isFullViewActive ? (
          <SlateFullViewController
            getSurface={() => surfaceRef.current}
            phaseCursor={phaseCursor}
            phaseCount={phaseCount}
            isPlaying={isPlaying}
            onPlay={handlePlayPress}
            onPause={handlePausePress}
            onExit={exitFullView}
            recordPhase={slateRecordPhase}
            recordCountdown={slateRecordCountdown}
            canRecord={slateCanRecord()}
            onStartRecording={slateStartCountdown}
            onStopRecording={slateStopRecording}
          />
        ) : null}
      </div>
      {!isFullViewActive && showLabelModal ? (
        <SlateLabelEntryModal
          onDone={handleLabelModalDone}
          onCancel={handleLabelModalCancel}
        />
      ) : null}
      {!isFullViewActive && SLATE_IMAGE_BG_ENABLED && bgPositionerDataUrl ? (
        <SlateBackgroundPositioner
          imageDataUrl={bgPositionerDataUrl}
          onDone={handleBgPositionerDone}
          onCancel={handleBgPositionerCancel}
        />
      ) : null}
      {!isFullViewActive && SLATE_IMAGE_BG_ENABLED && showBgPicker ? (
        <div style={BG_PICKER_OVERLAY_STYLE} role="dialog" aria-modal="true" aria-label="Choose board background">
          <div style={BG_PICKER_CARD_STYLE}>
            <p style={{ margin: 0, color: "rgba(255,255,255,0.7)", fontSize: "11px", fontFamily: "Inter, system-ui, sans-serif", fontWeight: 600, letterSpacing: "0.5px", textTransform: "uppercase" }}>
              Board Background
            </p>
            <button
              type="button"
              style={{ padding: "12px 16px", borderRadius: "10px", border: "1px solid rgba(255,255,255,0.15)", background: "rgba(255,255,255,0.06)", color: "#ffffff", fontFamily: "Inter, system-ui, sans-serif", fontSize: "14px", fontWeight: 600, cursor: "pointer", textAlign: "left" }}
              onClick={() => {
                setShowBgPicker(false);
                const surface = surfaceRef.current;
                if (!surface) return;
                surface.setBackgroundImage(null);
                doNewBoard(surface);
                if (coachingSlideFlowActiveRef.current) {
                  coachingSlideFlowActiveRef.current = false;
                  setCoachingClipOpen(true);
                }
              }}
            >
              Blank Pitch
            </button>
            <button
              type="button"
              style={{ padding: "12px 16px", borderRadius: "10px", border: "1px solid rgba(255,255,255,0.15)", background: "rgba(255,255,255,0.06)", color: "#ffffff", fontFamily: "Inter, system-ui, sans-serif", fontSize: "14px", fontWeight: 600, cursor: "pointer", textAlign: "left" }}
              onClick={() => bgImageInputRef.current?.click()}
            >
              Upload Image
            </button>
            <button
              type="button"
              style={{ padding: "12px 16px", borderRadius: "10px", border: "1px solid rgba(255,255,255,0.15)", background: "rgba(255,255,255,0.06)", color: "#ffffff", fontFamily: "Inter, system-ui, sans-serif", fontSize: "14px", fontWeight: 600, cursor: "pointer", textAlign: "left" }}
              onClick={() => bgCameraInputRef.current?.click()}
            >
              Take Photo
            </button>
            <button
              type="button"
              style={{ marginTop: "2px", padding: "8px 16px", borderRadius: "8px", border: "none", background: "transparent", color: "rgba(255,255,255,0.4)", fontFamily: "Inter, system-ui, sans-serif", fontSize: "13px", cursor: "pointer" }}
              onClick={() => {
                setShowBgPicker(false);
                coachingSlideFlowActiveRef.current = false;
              }}
            >
              Cancel
            </button>
          </div>
          <input
            ref={bgImageInputRef}
            type="file"
            accept="image/png,image/jpeg,image/webp,image/heic"
            style={{ display: "none" }}
            onChange={(e) => {
              const file = e.target.files?.[0];
              e.target.value = "";
              if (file) handleBgImageFile(file);
            }}
          />
          <input
            ref={bgCameraInputRef}
            type="file"
            accept="image/*"
            capture="environment"
            style={{ display: "none" }}
            onChange={(e) => {
              const file = e.target.files?.[0];
              e.target.value = "";
              if (file) handleBgImageFile(file);
            }}
          />
        </div>
      ) : null}
      {tourSupported ? (
        <>
          <TacticalSlateTourOverlay
            step={slateTour.step}
            paused={slateTour.paused}
            pauseReason={slateTour.pauseReason}
            hint={slateTour.hint}
            saveError={slateTour.saveError}
            completionVisible={slateTour.completionVisible}
            targetRef={slateTourTargetRef}
            onSkip={slateTour.exit}
            onRestart={startGuidedTour}
            onDismissCompletion={slateTour.dismissCompletion}
          />
          {tourOfferVisible && !slateTour.active && !isFullViewActive && !goalViewActive && !confirmSheet ? (
            <TacticalSlateTourOffer onStart={startGuidedTour} onDismiss={dismissTourOffer} />
          ) : null}
        </>
      ) : null}
    </OrientationGate>
  );
}
