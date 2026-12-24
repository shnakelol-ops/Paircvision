import { useEffect, useRef, useState, type CSSProperties } from "react";

import { KIT_COLOR_NUMERIC } from "../../engine/pixi/createTacticalPadLiteSurface";
import OrientationGate, { usePortraitOrientation } from "../../components/OrientationGate";
import VisionStadiumBackground from "../../components/VisionStadiumBackground";
import { PitchWatermark } from "../../components/PitchWatermark";
import { ConfirmSheet, type ConfirmSheetProps } from "../../components/ConfirmSheet";
import TextAnnotationOverlay from "../../components/annotations/TextAnnotationOverlay";
import { type SlateTextAnnotation } from "../../components/annotations/textAnnotation";
import { useCanvasRecorder } from "../shared/useCanvasRecorder";
import { RecordingFinaliseWarning, RecordingFinalisingPill } from "../shared/RecordingFinaliseStatus";
import { ShareSheet } from "../shared/ShareSheet";
import { exportPixiCanvasToPngBlob } from "../shared/pixiCanvasPngExport";
import { buildDefaultTokens } from "../../movement-board/tokens/default-tokens";
import { createMovementCanvasShell } from "../../movement-board/shell/createMovementCanvasShell";
import { ROUTE_VISIBILITY_MODE_OPTIONS, type RouteVisibilityMode } from "../../movement-board/routes/route-visibility";
import type {
  BallType,
  MovementBoardMode,
  MovementBoardRoute,
  MovementBoardToken,
  MovementCanvasShellHandle,
  MovementConcept,
  MovementRouteEditState,
  PremiumPlayerTokenColor,
  TacticalDrawingTool,
  TacticalPassEvent,
  TacticalShotEvent,
  TacticalTrainingItem,
  TacticalTrainingItemType,
  TokenRendererName,
  TokenSize,
  ZoneColor,
  ZoneRecord,
} from "../../movement-board/shell/types";
import {
  DrawToolPanel,
  type DrawToolPanelOption,
  type DrawColorPanelOption,
} from "../../components/draw-tools/DrawToolPanel";
import { WHITEBOARD_PEN_COLOR_CHOICES } from "../../components/draw-tools/drawColorPalette";
import {
  PlayerKitEditor,
  type PlayerKitEditorTab,
  type PlayerKitColorOption,
  PLAYER_KIT_EDITOR_MARGIN,
  PLAYER_KIT_EDITOR_MAX_WIDTH,
  PLAYER_KIT_EDITOR_MAX_HEIGHT_RATIO,
} from "../../components/player-kit/PlayerKitEditor";
import { FULL_VISION_PATTERNS, PLAYER_KIT_PATTERN_LABEL } from "../../components/player-kit/playerKitPatterns";
import {
  type TeamKit,
  DEFAULT_OUR_TEAM_KIT,
  DEFAULT_GOALKEEPER_KIT,
  DEFAULT_BIB_KIT,
  applyTeamKitsToTokens,
  deriveLegacyTeamKit,
  isOppositionToken,
} from "./teamKit";
import { FOOTBALL_ZONE_TEMPLATES, HURLING_ZONE_TEMPLATES, type TacticalZoneTemplate } from "./tacticalZoneTemplates";
import { ZONE_COLOR_CSS, ZONE_COLOR_OPTIONS } from "./tacticalZoneTypes";
import {
  TACTICAL_TEMPLATES,
  applyTemplatePositions,
  type TacticalTemplate,
  type TacticalTemplateSituation,
  type TacticalTemplateSport,
} from "./tacticalTemplates";
import {
  MAX_SCENARIOS,
  clearScenarioDraft,
  deleteScenario,
  isScenarioStoreUnreadable,
  listScenarios,
  loadScenarioDraft,
  renameScenario,
  saveScenarioDraft,
  tryDuplicateScenario,
  trySaveScenario,
  tryUpdateScenario,
  type ScenarioWriteFailure,
  type TacticalScenario,
  type TacticalScenarioContent,
} from "./tacticalPlayStorage";
import type { TacticalUnit } from "./tacticalUnitTypes";
import { buildMemberRoutes } from "./tacticalUnitHelpers";
import type { NormalizedPoint } from "../../movement-board/coordinates/normalization";
import PlayerActionSheet from "./PlayerActionSheet";
// Goal View — every use below is gated by GOAL_VIEW_ENABLED (public release;
// kill switch: VITE_GOAL_VIEW_PUBLIC=false at build time). Rollback: delete these lines.
import {
  GOAL_VIEW_ENABLED,
  GoalViewModeRow,
  GoalViewQuickToggle,
  GoalViewReadOnlyShield,
  preloadGoalViewBeforeShell,
  useSequenceGoalView,
} from "../../experimental/goal-view/sequenceGoalView";
import {
  SETUP_SITUATIONS,
  TP_SPEED_OPTIONS,
  ARRANGE_MODE_LABEL,
  computeAnyBottomPanelOpen,
  situationDisplayLabel,
  TP_DEFAULT_SPEED_MULTIPLIER,
  playbackSpeedPresetFor,
  resolveSavedSpeedMultiplier,
} from "./tacticalPlayUi";

type SetupSport = Extract<TacticalTemplateSport, "football" | "hurling">;

const SETUP_SPORT_OPTIONS: Array<{ id: SetupSport; label: string }> = [
  { id: "football", label: "Football/LGFA" },
  { id: "hurling", label: "Hurling/Camogie" },
];


const TRAINING_ITEM_CHOICES: ReadonlyArray<{ type: TacticalTrainingItemType; label: string }> = [
  { type: "cone", label: "Cone" },
  { type: "flatMarker", label: "Flat Marker" },
  { type: "pole", label: "Pole" },
  { type: "mannequin", label: "Mannequin" },
  { type: "miniGoal", label: "Mini Goal" },
  { type: "gaaGoal", label: "GAA Goal" },
  { type: "hoop", label: "Hoop" },
];

const TRAINING_ITEM_LABEL: Record<TacticalTrainingItemType, string> = {
  cone: "Cone",
  flatMarker: "Flat Marker",
  pole: "Pole",
  mannequin: "Mannequin",
  miniGoal: "Mini Goal",
  gaaGoal: "GAA Goal",
  hoop: "Hoop",
};

const SETUP_BALL_BY_SPORT: Record<SetupSport, BallType> = {
  football: "footballSmall",
  hurling: "sliotarSmall",
};

const _CAN_DVW = typeof window !== "undefined" && typeof window.CSS !== "undefined" && window.CSS.supports("width: 100dvw");
const _VW = _CAN_DVW ? "100dvw" : "100vw";
const TP_HEIGHT_VAR = "--tp-app-height";
const TP_H = `var(${TP_HEIGHT_VAR}, 100dvh)`;
const TP_CONTENT_WIDTH = `min(calc(${_VW} - 24px - env(safe-area-inset-left, 0px) - env(safe-area-inset-right, 0px)), calc(${TP_H} * 1.344), 1360px)`;

function getTPViewportHeight(): number {
  if (typeof window === "undefined") return 0;
  const vp = window.visualViewport;
  const vpH = vp && Number.isFinite(vp.height) ? Math.round(vp.height) : 0;
  return Math.max(0, vpH || (Number.isFinite(window.innerHeight) ? Math.round(window.innerHeight) : 0));
}

const ROOT_STYLE: CSSProperties = {
  position: "fixed",
  inset: 0,
  width: "100vw",
  height: TP_H,
  minHeight: TP_H,
  margin: 0,
  background: "radial-gradient(ellipse at 50% 50%, #0f1e35 0%, #080f1d 55%, #040b16 100%)",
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

const CONTENT_STYLE: CSSProperties = {
  width: TP_CONTENT_WIDTH,
  maxWidth: "calc(100vw - 24px)",
  aspectRatio: "16 / 10",
  maxHeight: `calc(${TP_H} * 0.84)`,
  boxSizing: "border-box",
  position: "relative",
  zIndex: 1,
  display: "flex",
  alignItems: "stretch",
};

// Portrait (end-line) Tactical Play box — the same full-height portrait pitch
// proven in Tactical Slate. The world rotates a quarter turn (10:16 footprint);
// a symmetric top+bottom reserve keeps the centred pitch clear of the top HUD /
// stadium lights above and the bottom action sheet / controls below on every
// phone viewport, while staying width-limited (full size) on tall phones. The
// action sheet is an overlay, so it never resizes or reflows this box.
const TP_PORTRAIT_FIT_RESERVE_PX = 76;
const TP_PORTRAIT_CONTENT_MAX_HEIGHT = `calc(${TP_H} - ${TP_PORTRAIT_FIT_RESERVE_PX * 2}px - env(safe-area-inset-top, 0px) - env(safe-area-inset-bottom, 0px))`;
const TP_PORTRAIT_CONTENT_WIDTH = `min(calc(${_VW} - 8px - env(safe-area-inset-left, 0px) - env(safe-area-inset-right, 0px)), calc(${TP_PORTRAIT_CONTENT_MAX_HEIGHT} * 0.625), 900px)`;
const PORTRAIT_CONTENT_STYLE: CSSProperties = {
  width: TP_PORTRAIT_CONTENT_WIDTH,
  maxWidth: "calc(100vw - 8px)",
  aspectRatio: "10 / 16",
  maxHeight: TP_PORTRAIT_CONTENT_MAX_HEIGHT,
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
  background: "#103629",
};

const INFO_PILL_STYLE: CSSProperties = {
  position: "fixed",
  left: "max(10px, calc(env(safe-area-inset-left, 0px) + 8px))",
  top: "max(52px, calc(env(safe-area-inset-top, 0px) + 50px))",
  zIndex: 12,
  color: "#e8f0ff",
  fontFamily: "Inter, system-ui, sans-serif",
  fontSize: "11px",
  fontWeight: 600,
  letterSpacing: "0.02em",
  padding: "6px 10px",
  borderRadius: "999px",
  border: "1px solid rgba(180, 210, 255, 0.20)",
  background: "rgba(6, 12, 26, 0.82)",
  backdropFilter: "blur(10px)",
  WebkitBackdropFilter: "blur(10px)",
};

const BACK_BUTTON_STYLE: CSSProperties = {
  position: "fixed",
  left: "max(10px, calc(env(safe-area-inset-left, 0px) + 8px))",
  top: "max(10px, calc(env(safe-area-inset-top, 0px) + 8px))",
  zIndex: 13,
  height: "34px",
  minWidth: "58px",
  borderRadius: "999px",
  border: "1px solid rgba(180, 210, 255, 0.22)",
  background: "rgba(6, 12, 26, 0.82)",
  color: "#e8f0ff",
  fontFamily: "Inter, system-ui, sans-serif",
  fontSize: "10px",
  fontWeight: 700,
  letterSpacing: "0.03em",
  textTransform: "uppercase",
  padding: "0 12px",
  cursor: "pointer",
  backdropFilter: "blur(10px)",
  WebkitBackdropFilter: "blur(10px)",
  boxShadow: "0 8px 20px rgba(0, 0, 0, 0.38), inset 0 1px 0 rgba(255, 255, 255, 0.10)",
};

const TOOLS_BUBBLE_STYLE: CSSProperties = {
  position: "fixed",
  left: "max(10px, calc(env(safe-area-inset-left, 0px) + 8px))",
  bottom: "max(10px, calc(env(safe-area-inset-bottom, 0px) + 8px))",
  zIndex: 22,
  height: "38px",
  minWidth: "68px",
  borderRadius: "999px",
  border: "1px solid rgba(180, 210, 255, 0.20)",
  background: "rgba(6, 14, 30, 0.72)",
  color: "#eef4ff",
  fontFamily: "Inter, system-ui, sans-serif",
  fontSize: "11px",
  fontWeight: 800,
  letterSpacing: "0.04em",
  textTransform: "uppercase",
  padding: "0 14px",
  cursor: "pointer",
  backdropFilter: "blur(14px)",
  WebkitBackdropFilter: "blur(14px)",
  boxShadow: "0 12px 28px rgba(0, 4, 14, 0.50), inset 0 1px 0 rgba(255, 255, 255, 0.18)",
};

// Portrait-only contextual playback control: one pill centred at the bottom,
// between the TOOLS (left) and SETUP (right) bubbles, at the same bottom offset so
// it never overlaps them. Reuses the existing bubble look with a play-green
// accent to read as the primary action.
const PORTRAIT_PLAYBACK_BUTTON_STYLE: CSSProperties = {
  ...TOOLS_BUBBLE_STYLE,
  left: "50%",
  right: "auto",
  transform: "translateX(-50%)",
  border: "1px solid rgba(124, 255, 114, 0.42)",
  background: "rgba(14, 32, 22, 0.82)",
  color: "#c4ffbf",
};

// Portrait-only secondary Reset control. Landscape's persistent Play/Reset
// pair (PLAYBACK_SIDE_STYLE) keeps Reset reachable the whole time playback is
// running or paused; portrait's single contextual pill only becomes "Reset
// Play" once playback finishes on its own, so mid-session there was no way
// back to Reset without waiting it out. This sits in its own row above the
// main pill, shown only for that same mid-session window, so Reset behaves
// the same in both orientations without touching the main pill's cycle.
const PORTRAIT_RESET_BUTTON_STYLE: CSSProperties = {
  ...TOOLS_BUBBLE_STYLE,
  left: "50%",
  right: "auto",
  bottom: "max(56px, calc(env(safe-area-inset-bottom, 0px) + 54px))",
  transform: "translateX(-50%)",
  height: "30px",
  minWidth: "0",
  fontSize: "10px",
  padding: "0 12px",
};

const SETUP_BUBBLE_STYLE: CSSProperties = {
  position: "fixed",
  right: "max(10px, calc(env(safe-area-inset-right, 0px) + 8px))",
  bottom: "max(10px, calc(env(safe-area-inset-bottom, 0px) + 8px))",
  zIndex: 22,
  height: "38px",
  minWidth: "68px",
  borderRadius: "999px",
  border: "1px solid rgba(180, 210, 255, 0.20)",
  background: "rgba(6, 14, 30, 0.72)",
  color: "#eef4ff",
  fontFamily: "Inter, system-ui, sans-serif",
  fontSize: "11px",
  fontWeight: 800,
  letterSpacing: "0.04em",
  textTransform: "uppercase",
  padding: "0 14px",
  cursor: "pointer",
  backdropFilter: "blur(14px)",
  WebkitBackdropFilter: "blur(14px)",
  boxShadow: "0 12px 28px rgba(0, 4, 14, 0.50), inset 0 1px 0 rgba(255, 255, 255, 0.18)",
};

const SETUP_PANEL_STYLE: CSSProperties = {
  position: "fixed",
  right: "max(10px, calc(env(safe-area-inset-right, 0px) + 8px))",
  bottom: "max(56px, calc(env(safe-area-inset-bottom, 0px) + 54px))",
  zIndex: 21,
  width: "max-content",
  maxWidth: "min(520px, calc(100vw - 20px - env(safe-area-inset-left, 0px) - env(safe-area-inset-right, 0px)))",
  display: "grid",
  gap: "3px",
};

const SETUP_SECTION_LABEL_STYLE: CSSProperties = {
  fontSize: "8px",
  fontWeight: 700,
  letterSpacing: "0.10em",
  textTransform: "uppercase",
  color: "rgba(180, 210, 255, 0.40)",
  padding: "0 6px",
  pointerEvents: "none",
  userSelect: "none",
};

const CONTROL_PANEL_STYLE: CSSProperties = {
  position: "fixed",
  left: "max(10px, calc(env(safe-area-inset-left, 0px) + 8px))",
  bottom: "max(125px, calc(env(safe-area-inset-bottom, 0px) + 123px))",
  zIndex: 21,
  width: "max-content",
  maxWidth: "min(520px, calc(100vw - 20px - env(safe-area-inset-left, 0px) - env(safe-area-inset-right, 0px)))",
  display: "grid",
  gap: "3px",
};

const PANEL_ROW_STYLE: CSSProperties = {
  borderRadius: "999px",
  border: "1px solid rgba(180, 210, 255, 0.18)",
  background: "rgba(6, 14, 30, 0.72)",
  backdropFilter: "blur(14px)",
  WebkitBackdropFilter: "blur(14px)",
  boxShadow: "0 10px 24px rgba(0, 4, 14, 0.46), inset 0 1px 0 rgba(255, 255, 255, 0.12)",
  padding: "2px",
  display: "flex",
  alignItems: "center",
  justifyContent: "flex-start",
  gap: "2px",
  flexWrap: "nowrap",
  overflowX: "auto",
  scrollbarWidth: "none",
  msOverflowStyle: "none",
};

// Wrapping variant of PANEL_ROW_STYLE. Unlike the scrolling default, this wraps
// so every control stays visible on narrow phones without hidden horizontal
// scrolling. Used for Setup's primary category row and the speed preset row.
const WRAP_PANEL_ROW_STYLE: CSSProperties = {
  ...PANEL_ROW_STYLE,
  flexWrap: "wrap",
  overflowX: "visible",
  rowGap: "3px",
  borderRadius: "18px",
};

// PR2B revision 3: the Players section used to be a stack of independent
// floating pill rows (each its own PANEL_ROW_STYLE/WRAP_PANEL_ROW_STYLE),
// which read as visually fragmented on mobile. This is one bounded card —
// a single border/background/shadow around every Players sub-section —
// with the sub-sections as plain internal rows separated by a hairline
// divider, not separate floating pieces. Same visual language
// (colour/blur/radius family) as PANEL_ROW_STYLE, just applied once to the
// whole card instead of per-row.
const PLAYERS_CARD_STYLE: CSSProperties = {
  borderRadius: "16px",
  border: "1px solid rgba(180, 210, 255, 0.18)",
  background: "rgba(6, 14, 30, 0.86)",
  backdropFilter: "blur(14px)",
  WebkitBackdropFilter: "blur(14px)",
  boxShadow: "0 10px 24px rgba(0, 4, 14, 0.46), inset 0 1px 0 rgba(255, 255, 255, 0.12)",
  display: "grid",
  gap: "2px",
  padding: "8px",
};

const PLAYERS_CARD_TITLE_STYLE: CSSProperties = {
  fontSize: "9px",
  fontWeight: 800,
  letterSpacing: "0.12em",
  textTransform: "uppercase",
  color: "rgba(220, 235, 255, 0.78)",
  padding: "0 2px 4px",
};

// Same "<- Title" back-affordance convention as PlayerKitEditor's own
// title prop (component-internal, not reused directly here since this
// button sits in TacticalPlaySurface's own JSX, not inside PlayerKitEditor).
const PLAYERS_BACK_TO_SETUP_STYLE: CSSProperties = {
  display: "block",
  width: "100%",
  textAlign: "left",
  background: "none",
  border: "none",
  padding: "0 2px 4px",
  margin: 0,
  color: "rgba(220, 235, 255, 0.72)",
  fontSize: "9px",
  fontWeight: 700,
  letterSpacing: "0.08em",
  textTransform: "uppercase",
  cursor: "pointer",
  fontFamily: "Inter, system-ui, sans-serif",
};

const PLAYERS_SECTION_STYLE: CSSProperties = {
  display: "flex",
  alignItems: "center",
  gap: "5px",
  flexWrap: "wrap",
  padding: "5px 2px",
};

const PLAYERS_SECTION_DIVIDER_STYLE: CSSProperties = {
  height: "1px",
  background: "rgba(180, 210, 255, 0.10)",
  margin: "1px 0",
};

const TOOL_BUTTON_STYLE: CSSProperties = {
  height: "40px",
  minWidth: "68px",
  borderRadius: "999px",
  border: "1px solid rgba(180, 210, 255, 0.22)",
  background: "rgba(10, 18, 38, 0.72)",
  color: "rgba(220, 235, 255, 0.95)",
  fontFamily: "Inter, system-ui, sans-serif",
  fontSize: "9px",
  fontWeight: 600,
  letterSpacing: "0.1px",
  padding: "0 10px",
  cursor: "pointer",
  textTransform: "uppercase",
  whiteSpace: "nowrap",
  backdropFilter: "blur(12px)",
  WebkitBackdropFilter: "blur(12px)",
  boxShadow: "0 6px 18px rgba(0, 4, 14, 0.36), inset 0 1px 2px rgba(255, 255, 255, 0.14)",
};

const TOOL_ACTIVE_STYLE: CSSProperties = {
  ...TOOL_BUTTON_STYLE,
  border: "1px solid rgba(124, 255, 114, 0.58)",
  background: "rgba(22, 67, 44, 0.78)",
  color: "#f4fff6",
};

const TOOL_DISABLED_STYLE: CSSProperties = {
  ...TOOL_BUTTON_STYLE,
  opacity: 0.45,
  boxShadow: "inset 0 1px 1px rgba(255, 255, 255, 0.08)",
  cursor: "not-allowed",
};

// PR4 — Draw panel styles for the shared DrawToolPanel (PR3). Same "one
// bounded card" visual language as PLAYERS_CARD_STYLE; tool/colour buttons
// reuse the existing TOOL_BUTTON_STYLE family rather than a second button style.
const DRAW_PANEL_SECTION_STYLE: CSSProperties = {
  ...PLAYERS_CARD_STYLE,
  gap: "6px",
};
const DRAW_PANEL_GRID_STYLE: CSSProperties = {
  display: "flex",
  flexWrap: "wrap",
  gap: "4px",
};
// Transparent, not a dark/translucent fill — same fix PlayerKitEditor's
// COLOR_BUTTON_STYLE already uses. A filled button background here paints
// a visible dark ring around the smaller swatch circle inside it, which
// reads as the colour sample itself being tinted/contaminated even though
// colorSwatch's own background (the canonical hex) is fully opaque. The
// button contributes only its border and, when active, a box-shadow ring;
// the swatch span is the only paint a coach actually sees.
export const DRAW_COLOR_BUTTON_STYLE: CSSProperties = {
  width: "40px",
  height: "40px",
  borderRadius: "999px",
  border: "1px solid rgba(180, 210, 255, 0.22)",
  background: "transparent",
  display: "flex",
  alignItems: "center",
  justifyContent: "center",
  cursor: "pointer",
  padding: 0,
};
export const DRAW_COLOR_BUTTON_ACTIVE_STYLE: CSSProperties = {
  ...DRAW_COLOR_BUTTON_STYLE,
  border: "1px solid rgba(124, 255, 114, 0.68)",
  boxShadow: "0 0 0 2px rgba(124, 255, 114, 0.35)",
};
// Forensic diff against PlayerKitEditor's already-correct COLOR_SWATCH_STYLE
// (src/components/player-kit/PlayerKitEditor.tsx): both swatches sit inside
// a translucent `backdropFilter: blur(...)` card (PLAYERS_CARD_STYLE, reused
// by DRAW_PANEL_SECTION_STYLE above), and both compute a fully opaque,
// canonical-hex background with no ancestor opacity/filter/mix-blend-mode —
// confirmed live via getComputedStyle + document.elementFromPoint (nothing
// paints above the swatch). The one structural difference: PlayerKitEditor's
// blurred card is `position: fixed` (EDITOR_STYLE), giving it its own
// unambiguous compositing layer, while DRAW_PANEL_SECTION_STYLE is
// `position: static`, nested inside this panel's own `position: fixed`
// ancestor (the TOOLS drawer) — a backdrop-filter context sitting inside
// another positioned ancestor rather than establishing its own top-level
// one. On WebKit this nested-backdrop arrangement is a known source of
// backdrop-filter bleeding into descendant paint even though every computed
// value here is already correct, which is why the swatch renders dark on a
// real device despite matching PlayerKitEditor's CSS pattern otherwise.
// `isolation: isolate` forces the swatch onto its own independent
// compositing layer, immune to that ancestor bleed, without touching the
// panel's own translucency/blur or any palette value.
export const DRAW_COLOR_SWATCH_STYLE: CSSProperties = {
  width: "22px",
  height: "22px",
  borderRadius: "999px",
  border: "1px solid rgba(255, 255, 255, 0.28)",
  isolation: "isolate",
};

const COLLAPSE_BUTTON_STYLE: CSSProperties = {
  ...TOOL_BUTTON_STYLE,
  minWidth: "62px",
};

const PLAYBACK_SIDE_STYLE: CSSProperties = {
  position: "fixed",
  left: "max(10px, calc(env(safe-area-inset-left, 0px) + 8px))",
  bottom: "max(56px, calc(env(safe-area-inset-bottom, 0px) + 54px))",
  zIndex: 21,
  display: "grid",
  gap: "3px",
};

const PLAYBACK_SIDE_BUTTON_STYLE: CSSProperties = {
  ...TOOL_BUTTON_STYLE,
  minWidth: "76px",
  height: "40px",
  padding: "0 8px",
};

const EDIT_RUN_PILL_STYLE: CSSProperties = {
  position: "fixed",
  top: "max(10px, calc(env(safe-area-inset-top, 0px) + 8px))",
  right: "max(10px, calc(env(safe-area-inset-right, 0px) + 8px))",
  zIndex: 30,
  display: "flex",
  gap: "8px",
  alignItems: "center",
  background: "rgba(4, 10, 24, 0.92)",
  border: "1px solid rgba(74, 222, 128, 0.40)",
  borderRadius: "20px",
  padding: "0 4px 0 12px",
  height: "34px",
  backdropFilter: "blur(14px)",
  WebkitBackdropFilter: "blur(14px)",
  boxShadow: "0 4px 16px rgba(0, 0, 0, 0.60)",
  fontFamily: "Inter, system-ui, sans-serif",
};

const EDIT_RUN_LABEL_STYLE: CSSProperties = {
  fontSize: "10px",
  fontWeight: 600,
  letterSpacing: "0.05em",
  color: "rgba(180, 255, 160, 0.85)",
  userSelect: "none",
  whiteSpace: "nowrap",
};

const EDIT_RUN_DONE_STYLE: CSSProperties = {
  height: "26px",
  borderRadius: "16px",
  border: "1px solid rgba(74, 222, 128, 0.50)",
  background: "rgba(16, 48, 30, 0.90)",
  color: "rgba(160, 255, 140, 0.95)",
  fontSize: "9px",
  fontWeight: 700,
  letterSpacing: "0.08em",
  textTransform: "uppercase",
  padding: "0 12px",
  cursor: "pointer",
};


function kitColorNumericToCssHex(value: number): string {
  return `#${value.toString(16).padStart(6, "0")}`;
}

// Forensic audit (PR2B revision 4): this used to be a hand-maintained table
// of translucent rgba(...) values (alpha 0.78-0.90 on every entry),
// completely separate from — and never touched by — the Vision V3 pitch-
// token colour fix in revision 3. Composited against the app's own opaque
// page background (#root), that baked-in alpha was the entire cause of the
// Kit Editor's swatches (both base-colour and pattern-colour, since both
// grids read from TEAM_KIT_COLOR_OPTIONS below) reading visibly darker/
// muted than the pitch tokens and than Standard Slate's own Kit Editor,
// which has never had alpha in its swatch source. Deriving this from the
// same canonical KIT_COLOR_NUMERIC palette Standard Slate and the (already
// fixed) Vision V3 pitch-token adapter both use — opaque, zero alpha —
// keeps exactly one PáircVision palette feeding all three: canonical kit
// colour -> pitch Vision token AND Kit Editor swatch, same underlying RGB.
const TOKEN_COLOR_BG: Record<PremiumPlayerTokenColor, string> = {
  blue:   kitColorNumericToCssHex(KIT_COLOR_NUMERIC.blue),
  red:    kitColorNumericToCssHex(KIT_COLOR_NUMERIC.red),
  yellow: kitColorNumericToCssHex(KIT_COLOR_NUMERIC.yellow),
  black:  kitColorNumericToCssHex(KIT_COLOR_NUMERIC.black),
  green:  kitColorNumericToCssHex(KIT_COLOR_NUMERIC.green),
  orange: kitColorNumericToCssHex(KIT_COLOR_NUMERIC.orange),
  purple: kitColorNumericToCssHex(KIT_COLOR_NUMERIC.purple),
  white:  kitColorNumericToCssHex(KIT_COLOR_NUMERIC.white),
};

const SEQ_PANEL_STYLE: CSSProperties = {
  position: "fixed",
  left: "max(10px, calc(env(safe-area-inset-left, 0px) + 8px))",
  bottom: "max(56px, calc(env(safe-area-inset-bottom, 0px) + 54px))",
  zIndex: 21,
  width: "max-content",
  maxWidth: "min(420px, calc(100vw - 20px - env(safe-area-inset-left, 0px) - env(safe-area-inset-right, 0px)))",
  display: "grid",
  gap: "3px",
};

const SEQ_CHIP_STYLE: CSSProperties = {
  display: "inline-flex",
  alignItems: "center",
  gap: "4px",
  height: "22px",
  borderRadius: "999px",
  border: "1px solid rgba(180, 210, 255, 0.20)",
  background: "rgba(8, 18, 40, 0.72)",
  color: "rgba(200, 230, 255, 0.88)",
  fontFamily: "Inter, system-ui, sans-serif",
  fontSize: "9px",
  fontWeight: 600,
  letterSpacing: "0.06em",
  padding: "0 8px",
  whiteSpace: "nowrap",
};


const PLAYS_BUBBLE_STYLE: CSSProperties = {
  position: "fixed",
  right: "max(10px, calc(env(safe-area-inset-right, 0px) + 8px))",
  top: "50%",
  transform: "translateY(-50%)",
  zIndex: 22,
  height: "38px",
  minWidth: "64px",
  borderRadius: "999px",
  border: "1px solid rgba(180, 210, 255, 0.20)",
  background: "rgba(6, 14, 30, 0.72)",
  color: "#eef4ff",
  fontFamily: "Inter, system-ui, sans-serif",
  fontSize: "11px",
  fontWeight: 800,
  letterSpacing: "0.04em",
  textTransform: "uppercase",
  padding: "0 14px",
  cursor: "pointer",
  backdropFilter: "blur(14px)",
  WebkitBackdropFilter: "blur(14px)",
  boxShadow: "0 12px 28px rgba(0, 4, 14, 0.50), inset 0 1px 0 rgba(255, 255, 255, 0.18)",
};

const PLAYS_PANEL_STYLE: CSSProperties = {
  position: "fixed",
  right: "max(68px, calc(env(safe-area-inset-right, 0px) + 66px))",
  top: "50%",
  transform: "translateY(-50%)",
  zIndex: 21,
  width: "min(292px, calc(100vw - 94px - env(safe-area-inset-left, 0px) - env(safe-area-inset-right, 0px)))",
  maxHeight: "72vh",
  overflowY: "auto",
  background: "rgba(4, 10, 22, 0.96)",
  backdropFilter: "blur(20px)",
  WebkitBackdropFilter: "blur(20px)",
  border: "1px solid rgba(180, 210, 255, 0.13)",
  borderRadius: "12px",
  boxShadow: "0 14px 36px rgba(0, 0, 0, 0.62), 0 4px 12px rgba(0, 0, 0, 0.38)",
  padding: "10px",
  display: "grid",
  gap: "6px",
};

const PLAYS_SCENARIO_NAME_STYLE: CSSProperties = {
  flex: 1,
  overflow: "hidden",
  textOverflow: "ellipsis",
  whiteSpace: "nowrap",
  fontSize: "10px",
  fontWeight: 600,
  color: "rgba(200, 230, 255, 0.80)",
  fontFamily: "Inter, system-ui, sans-serif",
  letterSpacing: "0.01em",
  minWidth: 0,
};

const PLAYS_ROW_STYLE: CSSProperties = {
  display: "flex",
  alignItems: "center",
  gap: "4px",
  minWidth: 0,
};

const PLAYS_ACTION_BTN: CSSProperties = {
  flexShrink: 0,
  height: "26px",
  minWidth: "0",
  borderRadius: "7px",
  border: "1px solid rgba(180, 210, 255, 0.16)",
  background: "rgba(10, 22, 48, 0.72)",
  color: "rgba(200, 225, 255, 0.82)",
  fontFamily: "Inter, system-ui, sans-serif",
  fontSize: "9px",
  fontWeight: 700,
  letterSpacing: "0.06em",
  padding: "0 8px",
  cursor: "pointer",
  whiteSpace: "nowrap",
  textTransform: "uppercase",
};

const PLAYS_INPUT_STYLE: CSSProperties = {
  flex: 1,
  height: "30px",
  minWidth: 0,
  borderRadius: "8px",
  border: "1px solid rgba(180, 210, 255, 0.22)",
  background: "rgba(8, 18, 38, 0.80)",
  color: "rgba(220, 235, 255, 0.95)",
  fontFamily: "Inter, system-ui, sans-serif",
  fontSize: "10px",
  fontWeight: 500,
  padding: "0 10px",
  outline: "none",
};

const RECORD_COUNTDOWN_STYLE: CSSProperties = {
  position: "fixed",
  top: "50%",
  left: "50%",
  transform: "translate(-50%, -50%)",
  zIndex: 30,
  fontSize: "100px",
  fontWeight: 900,
  color: "rgba(255, 255, 255, 0.94)",
  fontFamily: "Inter, system-ui, sans-serif",
  textShadow: "0 4px 32px rgba(0, 0, 0, 0.90)",
  pointerEvents: "none",
  userSelect: "none",
  lineHeight: 1,
};

function formatRecordTime(secs: number): string {
  const m = Math.floor(secs / 60);
  const s = secs % 60;
  return `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
}

// Activated when the page loads with ?diag in the URL.
// Entry point for Tactical Play: /vision-tactics/play?diag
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

const MOVEMENT_PANEL_STYLE: CSSProperties = {
  position: "fixed",
  left: "50%",
  transform: "translateX(-50%)",
  bottom: "max(58px, calc(env(safe-area-inset-bottom, 0px) + 56px))",
  zIndex: 23,
  width: "min(480px, calc(100vw - 176px - env(safe-area-inset-left, 0px) - env(safe-area-inset-right, 0px)))",
  background: "rgba(4, 10, 22, 0.96)",
  backdropFilter: "blur(20px)",
  WebkitBackdropFilter: "blur(20px)",
  border: "1px solid rgba(180, 210, 255, 0.13)",
  borderRadius: "12px",
  boxShadow: "0 14px 36px rgba(0, 0, 0, 0.62), 0 4px 12px rgba(0, 0, 0, 0.38)",
  padding: "8px 10px",
  display: "grid",
  gap: "5px",
};

const MP_HEADER_STYLE: CSSProperties = {
  display: "flex",
  alignItems: "center",
  justifyContent: "space-between",
};

const MP_TITLE_STYLE: CSSProperties = {
  color: "rgba(180, 210, 255, 0.42)",
  fontFamily: "Inter, system-ui, sans-serif",
  fontSize: "8px",
  fontWeight: 700,
  letterSpacing: "0.12em",
  textTransform: "uppercase",
  userSelect: "none",
};

const MP_CLOSE_STYLE: CSSProperties = {
  width: "22px",
  height: "22px",
  borderRadius: "50%",
  border: "1px solid rgba(180, 210, 255, 0.15)",
  background: "rgba(10, 20, 42, 0.60)",
  color: "rgba(180, 210, 255, 0.50)",
  fontFamily: "Inter, system-ui, sans-serif",
  fontSize: "14px",
  fontWeight: 300,
  cursor: "pointer",
  display: "flex",
  alignItems: "center",
  justifyContent: "center",
  lineHeight: "1",
  padding: "0",
  flexShrink: 0,
};

const MP_ROW: CSSProperties = {
  display: "flex",
  flexWrap: "wrap",
  gap: "3px",
  alignItems: "center",
};

const MP_ROW_LABEL: CSSProperties = {
  color: "rgba(180, 210, 255, 0.28)",
  fontFamily: "Inter, system-ui, sans-serif",
  fontSize: "8px",
  fontWeight: 700,
  letterSpacing: "0.10em",
  textTransform: "uppercase",
  userSelect: "none",
  flexShrink: 0,
  marginRight: "2px",
};

const MP_CHIP: CSSProperties = {
  height: "26px",
  minWidth: "0",
  borderRadius: "7px",
  border: "1px solid rgba(180, 210, 255, 0.13)",
  background: "rgba(12, 22, 48, 0.75)",
  color: "rgba(200, 225, 255, 0.78)",
  fontFamily: "Inter, system-ui, sans-serif",
  fontSize: "9px",
  fontWeight: 600,
  letterSpacing: "0.04em",
  padding: "0 9px",
  cursor: "pointer",
  whiteSpace: "nowrap",
};

const MP_CHIP_ACTIVE: CSSProperties = {
  ...MP_CHIP,
  border: "1px solid rgba(124, 255, 114, 0.54)",
  background: "rgba(18, 58, 36, 0.90)",
  color: "#d2ffce",
};

const MP_CHIP_SECONDARY: CSSProperties = {
  ...MP_CHIP,
  color: "rgba(180, 210, 255, 0.44)",
  border: "1px solid rgba(180, 210, 255, 0.09)",
};

const MP_PLAYER_CHIP: CSSProperties = {
  height: "28px",
  minWidth: "0",
  borderRadius: "8px",
  border: "1px solid rgba(180, 210, 255, 0.13)",
  background: "rgba(12, 22, 48, 0.75)",
  color: "rgba(200, 225, 255, 0.85)",
  fontFamily: "Inter, system-ui, sans-serif",
  fontSize: "9px",
  fontWeight: 600,
  letterSpacing: "0.04em",
  padding: "0 10px",
  cursor: "pointer",
  whiteSpace: "nowrap",
  display: "inline-flex",
  alignItems: "center",
  gap: "4px",
};

const MP_PLAYER_CHIP_ACTIVE: CSSProperties = {
  ...MP_PLAYER_CHIP,
  border: "1px solid rgba(124, 255, 114, 0.54)",
  background: "rgba(18, 58, 36, 0.90)",
  color: "#d2ffce",
};

const MP_DONE: CSSProperties = {
  height: "28px",
  minWidth: "68px",
  borderRadius: "7px",
  border: "1px solid rgba(124, 255, 114, 0.34)",
  background: "rgba(16, 52, 32, 0.90)",
  color: "#c4ffbf",
  fontFamily: "Inter, system-ui, sans-serif",
  fontSize: "9px",
  fontWeight: 700,
  letterSpacing: "0.05em",
  padding: "0 14px",
  cursor: "pointer",
};

const CONCEPT_LABELS: Record<MovementConcept, string> = {
  "support-run": "Support Run",
  "overlap": "Overlap",
  "shadow-run": "Decoy Run",
  "rotation": "Rotation",
  "custom": "Custom Run",
};

const ALL_TOKEN_COLORS: PremiumPlayerTokenColor[] = [
  "blue", "red", "green", "yellow", "orange", "purple", "black", "white",
];

// Reuses the same 8-colour palette/hex values already shown in the "Our
// Team"/"Bib Players" swatch rows previously in this panel (TOKEN_COLOR_BG)
// — no new colour list. Serves both PlayerKitEditor's base-colour tab and
// its pattern-colour tab for all three team-kit editors (Our Team,
// Goalkeeper, Bib/Opposition).
export const TEAM_KIT_COLOR_OPTIONS: readonly PlayerKitColorOption[] = ALL_TOKEN_COLORS.map((id) => ({
  id,
  cssColor: TOKEN_COLOR_BG[id],
}));

/** Which of the three team-kit editors (if any) is currently open. */
export type KitEditorTarget = "ourTeam" | "goalkeeper" | "bib" | null;

/**
 * Resolves a TeamKit into PlayerKitEditor's display-value shape. Unlike
 * Standard Slate's or PR2B's per-player resolvers, there is no fallback
 * logic to compute here — a TeamKit's three fields are always fully
 * defined already (see DEFAULT_OUR_TEAM_KIT etc. in teamKit.ts), so this is
 * a pure reshape, not a resolution. labelMode/initials/name are omitted
 * entirely (all optional on PlayerKitEditorValue): the Label tab is hidden
 * for every team-kit editor (`tabs={["base", "pattern"]}` below) since
 * identity belongs to the player, never the team.
 */
export function resolveTeamKitEditorValue(kit: TeamKit) {
  return {
    baseColor: kit.baseColor,
    pattern: kit.pattern,
    patternColor: kit.patternColor,
  };
}

/**
 * Positions the kit editor so it lands in the same bottom-right corner as
 * the Setup -> Players card it is nested inside of (PR2B revision 3),
 * clamped so it always stays fully on-screen (including at the 320px-wide
 * end of the required mobile range). Unlike Standard Slate's
 * clampKitEditorPosition, there is no pitch-tap point to anchor near —
 * Game Timing's editors open from the Setup -> Players panel, not a pitch
 * double-tap — so this anchors to that panel's own corner instead of
 * centering, so the editor reads as continuing from where it was opened
 * rather than an unrelated popup. Uses PlayerKitEditor's own exported
 * sizing constants so the clamp math always matches whatever the
 * component actually renders at.
 */
export function computeKitEditorPosition(viewport?: { width: number; height: number }): {
  left: number;
  top: number;
} {
  const fallbackWidth = PLAYER_KIT_EDITOR_MAX_WIDTH + PLAYER_KIT_EDITOR_MARGIN * 2;
  const viewportWidth = viewport?.width ?? (typeof window !== "undefined" ? window.innerWidth : fallbackWidth);
  const viewportHeight = viewport?.height ?? (typeof window !== "undefined" ? window.innerHeight : 640);
  const editorWidth = Math.min(PLAYER_KIT_EDITOR_MAX_WIDTH, Math.max(0, viewportWidth - PLAYER_KIT_EDITOR_MARGIN * 2));
  const editorHeight = Math.max(0, viewportHeight * PLAYER_KIT_EDITOR_MAX_HEIGHT_RATIO);
  const minLeft = PLAYER_KIT_EDITOR_MARGIN;
  const maxLeft = Math.max(minLeft, viewportWidth - PLAYER_KIT_EDITOR_MARGIN - editorWidth);
  const minTop = PLAYER_KIT_EDITOR_MARGIN;
  const maxTop = Math.max(minTop, viewportHeight - PLAYER_KIT_EDITOR_MARGIN - editorHeight);
  // Same corner SETUP_PANEL_STYLE opens from (right/bottom-anchored); the
  // extra 46px above the bottom clamp leaves room for the Setup toggle row
  // and playback controls below, matching that panel's own bottom offset.
  // The extra 16px pulled in from maxLeft is a safety margin for
  // PlayerKitEditor's own padding+border (12px + 2px = 14px), which
  // `editorWidth` above doesn't include — flush-anchoring to the exact
  // computed edge measurably clipped the editor's true rendered box by
  // ~14px in Playwright QA (verified: 320-412px widths all overflowed by
  // 4-14px before this margin was added).
  return {
    left: Math.max(minLeft, maxLeft - 16),
    top: Math.min(Math.max(maxTop - 46, minTop), maxTop),
  };
}

// Matches GAELIC_HOME_POSITIONS in movement-board/tokens/default-tokens.ts and
// TACTICAL_SLATE_GAELIC_FORMATION_BASE in tacticalSlateDefaultPlayers.ts — keep
// all three in sync if positions are ever adjusted.
const GAELIC_FORMATION_BASE: ReadonlyArray<{ number: number; x: number; y: number }> = [
  { number: 1,  x: 8,  y: 50 },
  { number: 2,  x: 20, y: 78 },
  { number: 3,  x: 20, y: 50 },
  { number: 4,  x: 20, y: 22 },
  { number: 5,  x: 34, y: 82 },
  { number: 6,  x: 34, y: 50 },
  { number: 7,  x: 34, y: 18 },
  { number: 8,  x: 48, y: 38 },
  { number: 9,  x: 48, y: 62 },
  { number: 10, x: 62, y: 82 },
  { number: 11, x: 62, y: 50 },
  { number: 12, x: 62, y: 18 },
  { number: 13, x: 78, y: 75 },
  { number: 14, x: 78, y: 50 },
  { number: 15, x: 78, y: 25 },
];

function getFormationPos(team: "home" | "away", number: number): { x: number; y: number } {
  const base = GAELIC_FORMATION_BASE.find((p) => p.number === number);
  if (!base) return { x: team === "home" ? 25 : 75, y: 50 };
  return team === "away" ? { x: 100 - base.x, y: base.y } : { x: base.x, y: base.y };
}

const MAX_ZONES = 12;

const ZONE_COLOR_COACHING_LABEL: Record<string, string> = {
  yellow: "Opportunity",
  red:    "Danger",
  blue:   "Structure",
  green:  "Trigger",
};
// Autosave baseline sentinel after a draft restore: never equal to a real
// board signature, so the restored (still unsaved) work keeps being written.
const RESTORED_UNSAVED_BASELINE = "restored-unsaved-draft";

const UNREADABLE_PLAYS_MESSAGE =
  "Saved plays can't be read. Nothing has been overwritten — use Settings → Backup to export them.";

// Coach-facing copy for a play that could not be written. Nothing is ever
// removed to make room, so every message says the board is still intact.
function scenarioWriteFailureMessage(reason: ScenarioWriteFailure): string {
  if (reason === "limit") {
    return `You already have ${MAX_SCENARIOS} saved plays. Delete one you no longer need, then save again.\nNothing was deleted, and your board is unchanged.`;
  }
  if (reason === "unreadable") {
    return `${UNREADABLE_PLAYS_MESSAGE}\nYour board is unchanged.`;
  }
  if (reason === "missing") {
    return "That saved play no longer exists. Use Save New to keep this board as a new play.";
  }
  return "This play could not be saved. Device storage may be full or unavailable.\nYour board is unchanged.";
}

// PR4: Game Timing's Draw tool order/labels. Deliberately the V1 subset —
// no Move (Draw is its own top-level mode; exiting it means leaving Draw
// entirely, not picking a "move" tool inside it) and no Label (Game Timing
// already has its own separate Labels/text system — see textAnnotations —
// which this does not replace or duplicate).
const GAME_TIMING_DRAW_TOOL_ORDER: readonly { id: TacticalDrawingTool; label: string }[] = [
  { id: "plain-line", label: "Plain" },
  { id: "straight-arrow", label: "Straight" },
  { id: "curved-arrow", label: "Curved" },
  { id: "dashed-arrow", label: "Dashed" },
  { id: "wavy-line", label: "Wavy" },
  { id: "free-pen", label: "Free Pen" },
  { id: "rectangle-zone", label: "Rect Zone" },
  { id: "circle-zone", label: "Circle Zone" },
  { id: "eraser", label: "Eraser" },
];

/**
 * Builds Game Timing's Draw-tab tool list for the shared DrawToolPanel —
 * same generic {id,label,active,onSelect} reshape PR3 established for
 * Standard Slate, over the same underlying TacticalDrawingTool vocabulary
 * (no second tool-id union invented for Game Timing).
 */
export function buildGameTimingDrawToolOptions(params: {
  activeTool: TacticalDrawingTool;
  onSelectTool: (tool: TacticalDrawingTool) => void;
}): DrawToolPanelOption[] {
  return GAME_TIMING_DRAW_TOOL_ORDER.map(({ id, label }) => ({
    id,
    label,
    active: params.activeTool === id,
    onSelect: () => params.onSelectTool(id),
  }));
}

/** Builds Game Timing's Draw-tab colour list — the same canonical palette Standard Slate uses, not a duplicate. */
export function buildGameTimingDrawColorOptions(params: {
  activeColor: number;
  onSelectColor: (color: number) => void;
}): DrawColorPanelOption[] {
  return WHITEBOARD_PEN_COLOR_CHOICES.map((choice) => ({
    label: choice.label,
    value: choice.value,
    css: choice.css,
    active: params.activeColor === choice.value,
    ariaLabel: `Set tactical drawing colour ${choice.label}`,
    onSelect: () => params.onSelectColor(choice.value),
  }));
}

export default function TacticalPlaySurface() {
  type MovementMenuMode = "move" | "route" | "ball" | "play" | "draw";

  const toShellMode = (menuMode: MovementMenuMode): MovementBoardMode =>
    menuMode === "route" ? "route" : menuMode === "play" ? "play" : menuMode === "draw" ? "draw" : "setup";

  const toMenuMode = (shellMode: MovementBoardMode): MovementMenuMode =>
    shellMode === "route" ? "route" : shellMode === "play" ? "play" : shellMode === "draw" ? "draw" : "move";

  const isPortrait = usePortraitOrientation();
  const hostRef = useRef<HTMLDivElement | null>(null);
  const shellRef = useRef<MovementCanvasShellHandle | null>(null);
  // EXPERIMENTAL Goal View: the live shell (only tracked when the flag is on).
  const [goalViewShell, setGoalViewShell] = useState<MovementCanvasShellHandle | null>(null);
  const goalView = useSequenceGoalView(goalViewShell);
  const releaseGoalViewRef = useRef(goalView.releaseBeforeShellDestroy);
  const [menuMode, setMenuMode] = useState<MovementMenuMode>("move");
  const [imageShareOpen, setImageShareOpen] = useState(false);
  const [playbackSpeedMultiplier, setPlaybackSpeedMultiplier] = useState<number>(TP_DEFAULT_SPEED_MULTIPLIER);
  const [selectedToken, setSelectedToken] = useState<MovementBoardToken | null>(null);
  const [routeCount, setRouteCount] = useState(0);
  const [routeEditState, setRouteEditState] = useState<MovementRouteEditState>({
    waypointCount: 0,
    selectedWaypointIndex: null,
    canRemoveSelectedWaypoint: false,
  });
  const [isPlaying, setIsPlaying] = useState(false);
  const [isPaused, setIsPaused] = useState(false);
  // Playback "completed" is a UI-only derivation from the existing engine state
  // (the engine has no completion flag). It flips true when a run finishes on its
  // own (playing -> stopped, not paused) and clears on play start / reset. Used
  // only to label the portrait contextual playback button; no engine change.
  const [playbackCompleted, setPlaybackCompleted] = useState(false);
  const wasPlayingRef = useRef(false);
  const [isControlsOpen, setIsControlsOpen] = useState(false);
  const [ballCarrierId, setBallCarrierId] = useState<string | null>(null);
  const [ballOnPitch, setBallOnPitch] = useState(false);
  type BallMenuStep = "root" | "football-size" | "sliotar-size" | "existing";
  const [ballMenuStep, setBallMenuStep] = useState<BallMenuStep | null>(null);
  const [appViewportHeight, setAppViewportHeight] = useState(() => getTPViewportHeight());
  const [startFlash, setStartFlash] = useState(false);
  const [saveFlash, setSaveFlash] = useState(false);
  const [setupOpen, setSetupOpen] = useState(false);
  const [playersOpen, setPlayersOpen] = useState(false);
  // Team-kit model (replaces PR2B's per-player Appearance editor): kit
  // belongs to the TEAM, not the player. Three kit slots — Our Team,
  // Goalkeeper (optional override), Bib/Opposition — each edited through
  // the shared PlayerKitEditor (appearance tabs only; identity stays with
  // the existing per-player Nickname field, see onSetSelectedTokenName).
  const [ourTeamKit, setOurTeamKit] = useState<TeamKit>(DEFAULT_OUR_TEAM_KIT);
  const [goalkeeperKit, setGoalkeeperKit] = useState<TeamKit | undefined>(DEFAULT_GOALKEEPER_KIT);
  const [bibKit, setBibKit] = useState<TeamKit>(DEFAULT_BIB_KIT);
  const [activeKitEditor, setActiveKitEditor] = useState<KitEditorTarget>(null);
  const [kitEditorTab, setKitEditorTab] = useState<PlayerKitEditorTab>("base");
  const [activeSetupSport, setActiveSetupSport] = useState<SetupSport>("football");
  const [activeSetupSituation, setActiveSetupSituation] = useState<TacticalTemplateSituation | null>(null);
  const [tokenSizeState, setTokenSizeState] = useState<TokenSize>("medium");
  const [, setTokenRendererState] = useState<TokenRendererName>("vision");
  const [, setAwayColorState] = useState<PremiumPlayerTokenColor>("red");
  const [awayTokenIds, setAwayTokenIds] = useState<Set<string>>(() => new Set());
  const [bibTokenIds, setBibTokenIds] = useState<Set<string>>(() => new Set());
  const [routes, setRoutes] = useState<MovementBoardRoute[]>([]);
  const [tokenNumberById, setTokenNumberById] = useState<Record<string, number>>({});
  const [sequenceOpen, setSequenceOpen] = useState(false);
  const [scenarios, setScenarios] = useState<TacticalScenario[]>([]);
  const [passEvents, setPassEvents] = useState<TacticalPassEvent[]>([]);
  const [shotEvents, setShotEvents] = useState<TacticalShotEvent[]>([]);
  const [scenarioRenameId, setScenarioRenameId] = useState<string | null>(null);
  const [scenarioRenameDraft, setScenarioRenameDraft] = useState("");
  const [playsOpen, setPlaysOpen] = useState(false);
  const [playsNameDraft, setPlaysNameDraft] = useState("");
  const [units, setUnits] = useState<TacticalUnit[]>([]);
  const [unitsOpen, setUnitsOpen] = useState(false);
  // Coach-chosen route-visibility mode. Presentation only — never saved with
  // the play, never sent to export/JSON. Defaults to Selected Player: the
  // standard coaching experience is a clean pitch until a player is picked,
  // at which point only that player's route shows.
  const [routeVisibilityMode, setRouteVisibilityMode] = useState<RouteVisibilityMode>("selected");
  const [routesMenuOpen, setRoutesMenuOpen] = useState(false);
  const [unitNameDraft, setUnitNameDraft] = useState("");
  const [unitEditingId, setUnitEditingId] = useState<string | null>(null);
  const [unitDrawingId, setUnitDrawingId] = useState<string | null>(null);
  const [speedOpen, setSpeedOpen] = useState(false);
  const [itemsOpen, setItemsOpen] = useState(false);
  const [trainingItems, setTrainingItems] = useState<TacticalTrainingItem[]>([]);
  const [selectedTrainingItemId, setSelectedTrainingItemId] = useState<string | null>(null);
  const [zonesOpen, setZonesOpen] = useState(false);
  const [zones, setZones] = useState<ZoneRecord[]>([]);
  const [selectedZoneId, setSelectedZoneId] = useState<string | null>(null);
  const [zoneShape, setZoneShape] = useState<"rect" | "circle">("rect");
  const [zoneLibraryOpen, setZoneLibraryOpen] = useState<"none" | "football" | "hurling">("none");
  const [zoneLabelDraft, setZoneLabelDraft] = useState("");
  const [playerSheetId, setPlayerSheetId] = useState<string | null>(null);
  const sheetDrawRunPlayerIdRef = useRef<string | null>(null);
  const [editRunPlayerId, setEditRunPlayerId] = useState<string | null>(null);
  const [confirmSheet, setConfirmSheet] = useState<ConfirmSheetProps | null>(null);
  // The saved play this board was opened from (or last saved as), so Save can
  // update it in place instead of always creating another copy.
  const [loadedScenario, setLoadedScenario] = useState<{ id: string; name: string } | null>(null);
  const [updateFlash, setUpdateFlash] = useState(false);
  const loadedScenarioRef = useRef<{ id: string; name: string } | null>(null);
  loadedScenarioRef.current = loadedScenario;
  // Autosave draft bookkeeping (see the autosave effect below).
  // baseline: signature of the board as last loaded / saved / reset — the
  // draft is only written when the board differs from it. null means "take
  // the next stable board as the baseline".
  const draftBaselineSignatureRef = useRef<string | null>(null);
  const lastDraftSignatureRef = useRef<string | null>(null);
  // True while the "restore unsaved work?" question is open: nothing may
  // overwrite the stored draft until the coach has answered.
  const draftDecisionPendingRef = useRef(false);
  const draftCheckedRef = useRef(false);
  const [textAnnotations, setTextAnnotations] = useState<SlateTextAnnotation[]>([]);
  const [labelToolActive, setLabelToolActive] = useState(false);
  // Tactical drawing (PR4) — same shared engine/tool vocabulary as Standard
  // Slate's Draw tab (src/features/quickboard/drawing), reused via the
  // shell's setDrawingTool/setDrawingColor. No Label tool here (intentional
  // V1 omission — Game Timing already has its own separate Labels/text
  // system above, textAnnotations/labelToolActive).
  const [gtDrawTool, setGtDrawTool] = useState<TacticalDrawingTool>("plain-line");
  const [gtDrawColor, setGtDrawColor] = useState<number>(WHITEBOARD_PEN_COLOR_CHOICES[0]?.value ?? 0x111111);
  const editRunPlayerIdRef = useRef<string | null>(null);
  // Latest page-owned board values, readable from callbacks created once at
  // mount (context-loss remount, autosave timer, pagehide) without stale closures.
  const boardValuesRef = useRef({
    units: [] as TacticalUnit[],
    textAnnotations: [] as SlateTextAnnotation[],
    ourTeamKit: DEFAULT_OUR_TEAM_KIT as TeamKit,
    goalkeeperKit: DEFAULT_GOALKEEPER_KIT as TeamKit | undefined,
    bibKit: DEFAULT_BIB_KIT as TeamKit,
    playbackSpeedMultiplier: TP_DEFAULT_SPEED_MULTIPLIER,
  });
  boardValuesRef.current = { units, textAnnotations, ourTeamKit, goalkeeperKit, bibKit, playbackSpeedMultiplier };
  // Assigned below once the functions exist; read only after mount.
  const captureScenarioContentRef = useRef<(shell: MovementCanvasShellHandle) => TacticalScenarioContent>(() => {
    throw new Error("captureScenarioContent used before render");
  });
  const applyScenarioContentRef = useRef<(shell: MovementCanvasShellHandle, content: TacticalScenarioContent) => void>(() => {});
  const offerDraftRestoreRef = useRef<() => void>(() => {});
  // Ref bridge so the stale mount-time closure in the shell useEffect can read
  // the latest units value (needed for WebGL context-loss restore).
  const {
    recordPhase, setRecordPhase,
    recordCountdown,
    recordElapsed,
    recordBlob,
    recordBlobUrl,
    recordHasAudio,
    recordMimeType,
    micStatus,
    recordFinaliseWarning,
    isSharing,
    canRecord,
    startCountdown,
    startCountdownWithVoice,
    stopRecording,
    dismissRecord,
    saveClip,
    shareClip,
  } = useCanvasRecorder({
    getCanvas: () => shellRef.current?.getCanvas() ?? null,
    onBeforeCountdown: () => setPlaysOpen(false),
    onComplete: () => setPlaysOpen(true),
  });

  // Phase 1 unified Share: still-image only (video Record→Share above already
  // covers clip sharing). Mirrors Tactical Slate's board-png-export.ts
  // background + watermark convention via the shared pixiCanvasPngExport helper.
  const captureTacticalPlaySnapshotBlob = async (): Promise<Blob> => {
    const canvas = shellRef.current?.exportImageCanvas() ?? null;
    const blob = await exportPixiCanvasToPngBlob(canvas, {
      backgroundColor: "#103629",
      watermarkText: "PáircVision",
    });
    if (!blob) {
      throw new Error("Tactical Play snapshot capture failed");
    }
    return blob;
  };

  // recordElapsed holds the final elapsed value after stop — used as the clip duration display.

  type ClipDiag = { events: string[]; rs: number; ns: number; src: string; dur: number; vw: number; vh: number; err: string | null; seeked: boolean };
  const [clipDiag, setClipDiag] = useState<ClipDiag>({ events: [], rs: -1, ns: -1, src: "", dur: NaN, vw: 0, vh: 0, err: null, seeked: false });
  useEffect(() => {
    if (IS_DIAG_PREVIEW) setClipDiag({ events: [], rs: -1, ns: -1, src: "", dur: NaN, vw: 0, vh: 0, err: null, seeked: false });
  }, [recordBlobUrl]);

  const [, setClipVideoReady] = useState(false);
  const [, setClipBlankWarning] = useState(false);
  const clipBlankTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => {
    setClipVideoReady(false);
    setClipBlankWarning(false);
    if (clipBlankTimerRef.current) { clearTimeout(clipBlankTimerRef.current); clipBlankTimerRef.current = null; }
    if (!recordBlobUrl || IS_DIAG_PREVIEW) return;
    clipBlankTimerRef.current = setTimeout(() => setClipBlankWarning(true), 4000);
    return () => { if (clipBlankTimerRef.current) { clearTimeout(clipBlankTimerRef.current); clipBlankTimerRef.current = null; } };
  }, [recordBlobUrl]);

  useEffect(() => {
    if (typeof window === "undefined") return;
    let rafId = 0;
    let timeoutId: number | null = null;
    const clearScheduled = () => {
      if (timeoutId != null) { window.clearTimeout(timeoutId); timeoutId = null; }
      if (rafId) { window.cancelAnimationFrame(rafId); rafId = 0; }
    };
    const syncHeight = () => {
      rafId = 0;
      const next = getTPViewportHeight();
      setAppViewportHeight((prev) => Math.abs(prev - next) <= 1 ? prev : next);
    };
    const schedule = (defer: boolean) => {
      clearScheduled();
      if (defer) { timeoutId = window.setTimeout(() => { rafId = window.requestAnimationFrame(syncHeight); }, 180); return; }
      rafId = window.requestAnimationFrame(syncHeight);
    };
    schedule(false);
    const vp = window.visualViewport;
    const onResize = () => schedule(false);
    const onOrient = () => schedule(true);
    window.addEventListener("resize", onResize);
    window.addEventListener("orientationchange", onOrient);
    vp?.addEventListener("resize", onResize);
    vp?.addEventListener("scroll", onResize);
    return () => {
      clearScheduled();
      window.removeEventListener("resize", onResize);
      window.removeEventListener("orientationchange", onOrient);
      vp?.removeEventListener("resize", onResize);
      vp?.removeEventListener("scroll", onResize);
    };
  }, []);

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;

    let disposed = false;
    let destroyShell: (() => void) | null = null;
    let mountFrameA = 0;
    let mountFrameB = 0;
    let resizeFrameA = 0;
    let resizeFrameB = 0;

    // Holds the board captured just before a WebGL context-loss remount so the
    // fresh shell can be restored. Captured exactly as a saved play is — from
    // the sequence START (start positions, start ball) plus drawings, kits and
    // speed — so a remount after playback can never turn the players' end
    // positions into their new start positions.
    let lastSnapshot: TacticalScenarioContent | null = null;

    // EXPERIMENTAL Goal View: its module must load before the shell creates
    // its Pixi renderer (see preloadGoalViewBeforeShell). Compiled out when
    // the flag is off.
    let goalViewModuleReady = false;

    const mountShell = () => {
      if (GOAL_VIEW_ENABLED && !goalViewModuleReady) {
        void preloadGoalViewBeforeShell().then(() => {
          goalViewModuleReady = true;
          if (!disposed) mountShell();
        });
        return;
      }
      void createMovementCanvasShell(host, {
        mode: toShellMode(menuMode),
        // Portrait is now a fully editable orientation (end-line view), so drag
        // is enabled in both orientations; the pitch rotates via setOrientation.
        dragEnabled: true,
        initialDrawingTool: gtDrawTool,
        initialDrawingColor: gtDrawColor,
        onTokenMove: (token) => {
          setSelectedToken((previous) => (previous?.id === token.id ? token : previous));
        },
        onSelectedTokenChange: (token) => {
          setSelectedToken(token);
        },
        onRoutesChange: (nextRoutes) => {
          setRouteCount(nextRoutes.length);
          setRoutes(nextRoutes);
          const drawRunId = sheetDrawRunPlayerIdRef.current;
          if (drawRunId && nextRoutes.some((r) => r.playerId === drawRunId)) {
            sheetDrawRunPlayerIdRef.current = null;
            setMenuMode("move");
          }
        },
        onPlaybackStateChange: (state) => {
          setIsPlaying(state.isPlaying);
          setIsPaused(state.isPaused);
          if (state.isPlaying) {
            setPlaybackCompleted(false);
          } else if (!state.isPaused && wasPlayingRef.current) {
            // Playing -> stopped without pausing = the sequence finished.
            setPlaybackCompleted(true);
          }
          wasPlayingRef.current = state.isPlaying;
        },
        onRouteEditStateChange: (state) => {
          setRouteEditState(state);
        },
        onBallStateChange: (state) => {
          setBallCarrierId(state.carrierId ?? null);
          setBallOnPitch(!!(state.carrierId || state.position));
        },
        onPassEventsChange: (events) => {
          setPassEvents([...events]);
        },
        onZonesChange: (nextZones) => {
          setZones([...nextZones]);
        },
        onZoneSelectionChange: (id) => {
          setSelectedZoneId(id);
        },
        onTrainingItemsChange: (items) => {
          setTrainingItems([...items]);
        },
        onTrainingItemSelectionChange: (id) => {
          setSelectedTrainingItemId(id);
        },
        onTokenTap: (_tokenId) => {
          // Short tap = normal board interaction. Close sheet if open; do not open a new one.
          setPlayerSheetId(null);
          sheetDrawRunPlayerIdRef.current = null;
        },
        onTokenLongPress: (tokenId) => {
          // Long press = open/switch PlayerActionSheet.
          sheetDrawRunPlayerIdRef.current = null;
          if (editRunPlayerIdRef.current !== null) {
            editRunPlayerIdRef.current = null;
            setEditRunPlayerId(null);
          }
          setMenuMode("move");
          setPlayerSheetId(tokenId);
        },
        onPitchTap: (_payload) => {
          sheetDrawRunPlayerIdRef.current = null;
          if (editRunPlayerIdRef.current !== null) {
            editRunPlayerIdRef.current = null;
            setEditRunPlayerId(null);
          }
          setMenuMode("move");
          setPlayerSheetId(null);
        },
      }).then((shell) => {
        if (disposed) {
          shell.destroy();
          return;
        }
        shellRef.current = shell;
        setMenuMode(toMenuMode(shell.getMode()));
        shell.setSpeedMultiplier(TP_DEFAULT_SPEED_MULTIPLIER);
        // PR2B: activates the already-audited Vision V3 renderer path
        // (createVisionV3Token, wired but previously never selected) —
        // brings Game Timing into the PáircVision visual language used by
        // Standard Slate. Size-matched via GAME_TIMING_VISION_VISUAL_SCALE
        // in createCleanTokenAdapters.ts; see that file for the derivation.
        shell.setTokenRenderer("vision");
        shell.setTokenSize("medium");
        setTokenSizeState(shell.getTokenSize());
        const initialRoutes = shell.getRoutes();
        setRouteCount(initialRoutes.length);
        setRoutes(initialRoutes);
        const nums: Record<string, number> = {};
        for (const t of shell.getTokens()) nums[t.id] = t.number;
        setTokenNumberById(nums);
        const selected = shell.getSelectedToken();
        setSelectedToken(selected);
        setRouteEditState(shell.getRouteEditState());
        const playbackState = shell.getPlaybackState();
        setIsPlaying(playbackState.isPlaying);
        setIsPaused(playbackState.isPaused);
        const initialBallState = shell.getBallState();
        setBallCarrierId(initialBallState.carrierId ?? null);
        setBallOnPitch(!!(initialBallState.carrierId || initialBallState.position));
        shell.setDragEnabled(true);
        shell.setOrientation(isPortrait ? 1 : 0);
        setScenarios(listScenarios());
        setPassEvents(shell.getPassEvents());
        setZones(shell.getZones());
        setTrainingItems(shell.getTrainingItems());
        destroyShell = shell.destroy;
        if (GOAL_VIEW_ENABLED) {
          // The lens must hand the world back before the shell is destroyed
          // (unmount or WebGL-loss remount); a remount re-attaches it.
          destroyShell = () => {
            releaseGoalViewRef.current();
            shell.destroy();
          };
          setGoalViewShell(shell);
        }

        // After a WebGL context-loss remount, restore the full board state that
        // was captured before the dead shell was destroyed.
        if (lastSnapshot) {
          const snap = lastSnapshot;
          lastSnapshot = null;
          applyScenarioContentRef.current(shell, snap);
        } else if (!draftCheckedRef.current) {
          // First mount only: offer to restore unsaved work from last time.
          draftCheckedRef.current = true;
          offerDraftRestoreRef.current();
        }
      });
    };

    const scheduleReflow = () => {
      window.cancelAnimationFrame(resizeFrameA);
      window.cancelAnimationFrame(resizeFrameB);
      resizeFrameA = window.requestAnimationFrame(() => {
        resizeFrameB = window.requestAnimationFrame(() => {
          if (disposed) return;
          shellRef.current?.reflow();
        });
      });
    };

    const onVisibilityChange = () => {
      if (document.visibilityState !== "visible") return;
      // After a long background period (5+ min) iOS/Android may permanently kill
      // the WebGL context without firing webglcontextrestored. Detect the dead
      // context and remount rather than leaving the canvas blank.
      const canvas = shellRef.current?.getCanvas();
      const gl = canvas
        ? ((canvas.getContext("webgl2") ?? canvas.getContext("webgl")) as WebGLRenderingContext | null)
        : null;
      if (gl?.isContextLost()) {
        if (shellRef.current) {
          // Pure JS state on the shell — readable even though its GL context is gone.
          lastSnapshot = captureScenarioContentRef.current(shellRef.current);
        }
        destroyShell?.();
        destroyShell = null;
        shellRef.current = null;
        if (!disposed) mountShell();
      } else {
        scheduleReflow();
      }
    };

    window.addEventListener("resize", scheduleReflow);
    document.addEventListener("visibilitychange", onVisibilityChange);

    mountFrameA = window.requestAnimationFrame(() => {
      mountFrameB = window.requestAnimationFrame(() => {
        if (disposed) return;
        mountShell();
      });
    });

    return () => {
      disposed = true;
      window.removeEventListener("resize", scheduleReflow);
      document.removeEventListener("visibilitychange", onVisibilityChange);
      window.cancelAnimationFrame(mountFrameA);
      window.cancelAnimationFrame(mountFrameB);
      window.cancelAnimationFrame(resizeFrameA);
      window.cancelAnimationFrame(resizeFrameB);
      shellRef.current = null;
      destroyShell?.();
    };
  }, []);

  // Autosave draft. Mirrors Tactical Slate's QuickBoard draft: every 1.2s,
  // and whenever the app is hidden or closed, the board is written to the
  // draft key — but only if it differs from what was last loaded, saved or
  // reset, so an untouched board never leaves a draft behind. The board is
  // captured from the sequence start, so playback never changes it.
  useEffect(() => {
    const persistDraft = () => {
      const shell = shellRef.current;
      if (!shell || draftDecisionPendingRef.current) return;
      const playback = shell.getPlaybackState();
      if (playback.isPlaying || playback.isPaused) return;
      let content: TacticalScenarioContent;
      let signature: string;
      try {
        content = captureScenarioContentRef.current(shell);
        signature = JSON.stringify(content);
      } catch {
        return;
      }
      if (draftBaselineSignatureRef.current === null) {
        draftBaselineSignatureRef.current = signature;
        return;
      }
      if (signature === draftBaselineSignatureRef.current || signature === lastDraftSignatureRef.current) return;
      const source = loadedScenarioRef.current;
      if (saveScenarioDraft(content, { loadedScenarioId: source?.id ?? null, loadedScenarioName: source?.name ?? null })) {
        lastDraftSignatureRef.current = signature;
      }
    };
    const onVisibilityChange = () => {
      if (document.visibilityState === "hidden") persistDraft();
    };
    const intervalId = window.setInterval(persistDraft, 1200);
    window.addEventListener("pagehide", persistDraft);
    document.addEventListener("visibilitychange", onVisibilityChange);
    return () => {
      window.clearInterval(intervalId);
      window.removeEventListener("pagehide", persistDraft);
      document.removeEventListener("visibilitychange", onVisibilityChange);
    };
  }, []);

  useEffect(() => {
    // Portrait is editable in both orientations; only the board orientation
    // changes when the device rotates. setOrientation is idempotent (no-op if
    // unchanged) and only re-fits — it never touches board state or saves.
    // (EXPERIMENTAL Goal View owns orientation while a goal view is active.)
    if (goalView.isGoalView) return;
    shellRef.current?.setOrientation(isPortrait ? 1 : 0);
  }, [isPortrait, goalView.isGoalView]);

  useEffect(() => {
    shellRef.current?.setMode(toShellMode(menuMode));
  }, [menuMode]);

  useEffect(() => {
    shellRef.current?.setSpeedMultiplier(playbackSpeedMultiplier);
  }, [playbackSpeedMultiplier]);

  useEffect(() => {
    shellRef.current?.setRouteVisibilityMode(routeVisibilityMode);
  }, [routeVisibilityMode]);

  useEffect(() => {
    if (isPlaying) {
      setIsControlsOpen(false);
      setSetupOpen(false);
      setBallMenuStep(null);
      setPlaysOpen(false);
      setUnitsOpen(false);
      setSpeedOpen(false);
      setRoutesMenuOpen(false);
      setItemsOpen(false);
      setZonesOpen(false);
      setZoneLibraryOpen("none");
      setPlayerSheetId(null);
      if (editRunPlayerIdRef.current !== null) {
        editRunPlayerIdRef.current = null;
        setEditRunPlayerId(null);
      }
      sheetDrawRunPlayerIdRef.current = null;
    }
  }, [isPlaying]);

  useEffect(() => {
    if (!isControlsOpen) {
      setBallMenuStep(null);
    }
  }, [isControlsOpen]);

  useEffect(() => {
    if (menuMode !== "ball") setBallMenuStep(null);
  }, [menuMode]);

  const selectedRoute = routes.find((r) => r.playerId === selectedToken?.id) ?? null;
  const selectedRouteConcept = selectedRoute?.concept ?? null;
  const selectedTrainingItem = trainingItems.find((item) => item.id === selectedTrainingItemId) ?? null;
  const selectedZone = zones.find((z) => z.id === selectedZoneId) ?? null;

  // Sync label draft on selection change only (not on every zone data update)
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { setZoneLabelDraft(zones.find((z) => z.id === selectedZoneId)?.label ?? ""); }, [selectedZoneId]);

  type SeqItem =
    | { kind: "route"; route: MovementBoardRoute }
    | { kind: "pass"; pass: TacticalPassEvent };

  const sortedItems: SeqItem[] = [
    ...routes.map((r): SeqItem => ({ kind: "route", route: r })),
    ...passEvents.map((p): SeqItem => ({ kind: "pass", pass: p })),
  ].sort((a, b) => {
    const aTriggered = a.kind === "route" ? a.route.triggeredBy : a.pass.triggeredBy;
    const bTriggered = b.kind === "route" ? b.route.triggeredBy : b.pass.triggeredBy;
    const aDelay = a.kind === "route" ? (a.route.delayMs ?? 0) : (a.pass.delayMs ?? 0);
    const bDelay = b.kind === "route" ? (b.route.delayMs ?? 0) : (b.pass.delayMs ?? 0);
    const aOrd = aTriggered != null ? Infinity : aDelay;
    const bOrd = bTriggered != null ? Infinity : bDelay;
    return aOrd - bOrd;
  });

  // Coach-facing mode labels. "Arrange" describes the resting/authoring state
  // (drag to reposition, Set Start, add/remove players). The internal enum key
  // stays "move" — only this display label changes.
  const modeLabelByMenu: Record<MovementMenuMode, string> = {
    move: ARRANGE_MODE_LABEL,
    route: "Route",
    ball: "Ball",
    play: "Play",
    draw: "Draw",
  };

  const selectedHasBall = selectedToken != null && selectedToken.id === ballCarrierId;
  const conceptSuffix = selectedRouteConcept ? ` · ${CONCEPT_LABELS[selectedRouteConcept]}` : "";
  const coachInfoLabel = selectedToken
    ? `P${selectedToken.number}${selectedHasBall ? " · Ball" : ""}${conceptSuffix} · Moves ${routeCount}`
    : ballCarrierId
      ? `Ball Assigned · Moves ${routeCount}`
      : ballOnPitch
        ? `Ball on Pitch · Moves ${routeCount}`
        : `${modeLabelByMenu[menuMode]} · Moves ${routeCount}`;

  const enterEditRun = (playerId: string) => {
    const shell = shellRef.current;
    if (!shell) return;
    sheetDrawRunPlayerIdRef.current = null;
    editRunPlayerIdRef.current = playerId;
    setEditRunPlayerId(playerId);
    shell.setSelectedToken(playerId);
    setMenuMode("route");
  };

  const exitEditRun = () => {
    if (editRunPlayerIdRef.current === null) return;
    sheetDrawRunPlayerIdRef.current = null;
    editRunPlayerIdRef.current = null;
    setEditRunPlayerId(null);
  };

  const onPauseResumePress = () => {
    const shell = shellRef.current;
    if (!shell) return;
    if (isPlaying) {
      shell.pausePlayback();
      return;
    }
    if (isPaused) {
      shell.resumePlayback();
      return;
    }
    exitEditRun();
    shell.playAll();
  };

  const cycleSelectedEntity = (direction: "prev" | "next") => {
    const shell = shellRef.current;
    if (!shell) return;
    const tokens = shell.getTokens();
    if (tokens.length <= 0) return;
    const selectedId = shell.getSelectedToken()?.id ?? null;
    const selectedIndex = tokens.findIndex((token) => token.id === selectedId);
    const baseIndex = selectedIndex >= 0 ? selectedIndex : 0;
    const delta = direction === "next" ? 1 : -1;
    const nextIndex = (baseIndex + delta + tokens.length) % tokens.length;
    const nextToken = tokens[nextIndex];
    if (!nextToken) return;
    shell.setSelectedToken(nextToken.id);
  };

  const resetPlaybackState = () => {
    sheetDrawRunPlayerIdRef.current = null;
    exitEditRun();
    setMenuMode("move");
    // Clear completion tracking BEFORE reset(): reset() re-emits playback state
    // synchronously, and a stale wasPlayingRef would otherwise re-flag completion.
    wasPlayingRef.current = false;
    setPlaybackCompleted(false);
    // shell.reset() returns every player and the ball to the sequence start and
    // preserves routes, passes, shots, delays, phases, timing and saved data.
    shellRef.current?.reset();
  };

  const onSetStart = () => {
    shellRef.current?.setStartPositions();
    setStartFlash(true);
    setTimeout(() => { setStartFlash(false); }, 700);
  };

  const clearRoute = () => {
    shellRef.current?.clearSelectedRoute();
  };

  const doClearAll = (shell: MovementCanvasShellHandle) => {
    shell.setRoutes([]);
    shell.setPassEvents([]);
    setPassEvents([]);
    for (const shot of shell.getShotEvents()) shell.removeShotEvent(shot.id);
    setShotEvents([]);
    setUnitDrawingId(null);
  };

  const clearAll = () => {
    const shell = shellRef.current;
    if (!shell) return;
    setConfirmSheet({
      message: "Clear all routes, passes and shots? This cannot be undone.",
      confirmLabel: "Clear All",
      danger: true,
      onConfirm: () => { setConfirmSheet(null); doClearAll(shell); },
      onCancel: () => setConfirmSheet(null),
    });
  };

  const onSetupPress = () => {
    setIsControlsOpen(false);
    const next = !setupOpen;
    setSetupOpen(next);
    if (!next) {
      // Collapsing Setup entirely closes whatever was nested inside
      // Players too — the kit editor never outlives the panel it's
      // nested inside of (PR2B revision 3).
      setPlayersOpen(false);
      setActiveKitEditor(null);
    }
    setPlaysOpen(false);
  };

  const onSelectSetupSport = (sport: SetupSport) => {
    if (sport === activeSetupSport) return;
    setActiveSetupSport(sport);
    setPlayersOpen(false);

    const shell = shellRef.current;
    if (!shell) return;
    const currentBall = shell.getBallState();
    if (currentBall.carrierId || currentBall.position) return;
    shell.placeBall(SETUP_BALL_BY_SPORT[sport]);
  };

  const onLoadTemplate = (template: TacticalTemplate) => {
    const shell = shellRef.current;
    if (!shell) return;
    for (const token of shell.getTokens()) {
      shell.setSelectedToken(token.id);
      shell.clearSelectedRoute();
    }
    shell.setSelectedToken(null);
    shell.setTokens(applyTemplatePositions(shell.getTokens(), template));
    if (template.routes) {
      const tokens = shell.getTokens();
      const routes = template.routes.flatMap((r) => {
        const token = tokens.find((t) => t.number === r.jerseyNumber);
        return token ? [{ playerId: token.id, points: r.points }] : [];
      });
      shell.setRoutes(routes);
    }
    shell.setStartPositions();
    setSetupOpen(false);
  };

  const onSetSelectedTokenName = (rawValue: string) => {
    const shell = shellRef.current;
    if (!shell || !selectedToken) return;
    const sanitized = rawValue.replace(/[^A-Za-z' -.]/g, "").slice(0, 20);
    const nextLabel = sanitized || undefined;
    shell.setTokens(
      shell.getTokens().map((t) => (t.id === selectedToken.id ? { ...t, label: nextLabel } : t)),
    );
    setSelectedToken((previous) =>
      previous && previous.id === selectedToken.id ? { ...previous, label: nextLabel } : previous,
    );
  };

  /**
   * Applies a patch to whichever team-kit is currently open in the editor,
   * then re-derives every token's rendered kit fields from the full,
   * updated kit set via applyTeamKitsToTokens (teamKit.ts) — the one and
   * only place kit state ever reaches a token. Editing Our Team's kit
   * updates every Our Team outfield token; editing the Goalkeeper kit
   * updates only the goalkeeper token; editing Bib/Opposition updates only
   * that side. Never a per-player patch — there is no "selected player" in
   * this flow at all, matching the locked product model (kit belongs to
   * the team, identity belongs to the player).
   */
  const onKitPatch = (patch: Partial<TeamKit>) => {
    const shell = shellRef.current;
    if (!shell || activeKitEditor == null) return;
    const nextOurTeamKit = activeKitEditor === "ourTeam" ? { ...ourTeamKit, ...patch } : ourTeamKit;
    const nextGoalkeeperKit =
      activeKitEditor === "goalkeeper" ? { ...(goalkeeperKit ?? ourTeamKit), ...patch } : goalkeeperKit;
    const nextBibKit = activeKitEditor === "bib" ? { ...bibKit, ...patch } : bibKit;
    setOurTeamKit(nextOurTeamKit);
    setGoalkeeperKit(nextGoalkeeperKit);
    setBibKit(nextBibKit);
    shell.setTokens(
      applyTeamKitsToTokens(shell.getTokens(), {
        ourTeamKit: nextOurTeamKit,
        goalkeeperKit: nextGoalkeeperKit,
        bibKit: nextBibKit,
      }),
    );
  };

  const onSelectBallType = (ballType: BallType) => {
    shellRef.current?.placeBall(ballType);
    setBallMenuStep(null);
  };

  const onFreeBall = () => {
    shellRef.current?.freeBall();
    setBallMenuStep(null);
  };

  const onRemoveBall = () => {
    shellRef.current?.removeBall();
    setBallMenuStep(null);
  };

  const goBack = () => {
    if (typeof window === "undefined") return;
    const referrer = document.referrer;
    const hasSameOriginReferrer = (() => {
      if (!referrer) return false;
      try {
        return new URL(referrer).origin === window.location.origin;
      } catch {
        return false;
      }
    })();
    if (hasSameOriginReferrer || window.history.length > 1) {
      window.history.back();
      return;
    }
    window.location.assign("/vision-tactics");
  };

  const onAddTrainingItem = (type: TacticalTrainingItemType) => {
    const shell = shellRef.current;
    if (!shell) return;
    const id = `item-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    const index = trainingItems.length;
    const column = index % 3;
    const row = Math.floor(index / 3);
    const newItem: TacticalTrainingItem = {
      id,
      type,
      x: Math.min(80, 32 + column * 12),
      y: Math.min(82, 28 + row * 9),
    };
    const next = [...trainingItems, newItem];
    shell.setTrainingItems(next);
    setTrainingItems(next);
    shell.setSelectedTrainingItemId(id);
    setSelectedTrainingItemId(id);
  };

  const onDuplicateTrainingItem = () => {
    const shell = shellRef.current;
    if (!shell || !selectedTrainingItemId) return;
    const source = trainingItems.find((item) => item.id === selectedTrainingItemId);
    if (!source) return;
    const id = `item-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    const copy: TacticalTrainingItem = {
      ...source,
      id,
      x: Math.min(95, source.x + 5),
      y: Math.min(95, source.y + 5),
    };
    const next = [...trainingItems, copy];
    shell.setTrainingItems(next);
    setTrainingItems(next);
    shell.setSelectedTrainingItemId(id);
    setSelectedTrainingItemId(id);
  };

  const onDeleteTrainingItem = () => {
    const shell = shellRef.current;
    if (!shell || !selectedTrainingItemId) return;
    const next = trainingItems.filter((item) => item.id !== selectedTrainingItemId);
    shell.setTrainingItems(next);
    setTrainingItems(next);
    shell.setSelectedTrainingItemId(null);
    setSelectedTrainingItemId(null);
  };

  const onAddZone = (color: ZoneColor) => {
    const shell = shellRef.current;
    if (!shell || zones.length >= MAX_ZONES) return;
    const id = `zone-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    const newZone: ZoneRecord =
      zoneShape === "circle"
        ? { id, shape: "circle", color, label: "", x: 50, y: 50, radius: 12 }
        : { id, shape: "rect",   color, label: "", x: 30, y: 30, width: 25, height: 30 };
    const next = [...zones, newZone];
    shell.setZones(next);
    setZones(next);
    // Zone placed clean — no handles on creation. Tap the zone to select and edit.
  };

  const onDeleteZone = () => {
    const shell = shellRef.current;
    if (!shell || !selectedZoneId) return;
    const next = zones.filter((z) => z.id !== selectedZoneId);
    shell.setZones(next);
    setZones(next);
  };

  const onDuplicateZone = () => {
    const shell = shellRef.current;
    if (!shell || !selectedZoneId || zones.length >= MAX_ZONES) return;
    const source = zones.find((z) => z.id === selectedZoneId);
    if (!source) return;
    const id = `zone-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    const copy: ZoneRecord = { ...source, id, x: Math.min(95, source.x + 5), y: Math.min(95, source.y + 5) };
    const next = [...zones, copy];
    shell.setZones(next);
    setZones(next);
    shell.setSelectedZoneId(id);
  };

  const onChangeZoneColor = (color: ZoneColor) => {
    const shell = shellRef.current;
    if (!shell || !selectedZoneId) return;
    const next = zones.map((z) => (z.id === selectedZoneId ? { ...z, color } : z));
    shell.setZones(next);
    setZones(next);
    shell.setSelectedZoneId(selectedZoneId);
  };

  const onCommitZoneLabel = () => {
    const shell = shellRef.current;
    if (!shell || !selectedZoneId) return;
    const next = zones.map((z) => (z.id === selectedZoneId ? { ...z, label: zoneLabelDraft.trim() } : z));
    shell.setZones(next);
    setZones(next);
    shell.setSelectedZoneId(selectedZoneId);
  };

  const onToggleZoneLock = () => {
    const shell = shellRef.current;
    if (!shell || !selectedZoneId) return;
    const next = zones.map((z) => (z.id === selectedZoneId ? { ...z, locked: !z.locked } : z));
    shell.setZones(next);
    setZones(next);
    shell.setSelectedZoneId(selectedZoneId);
  };

  const onDropZoneTemplate = (template: TacticalZoneTemplate) => {
    const shell = shellRef.current;
    if (!shell) return;
    const next = template.zones
      .map((z) => ({ ...z, id: `zone-${Date.now()}-${Math.random().toString(36).slice(2, 6)}-${z.id}` }))
      .slice(0, MAX_ZONES);
    shell.setZones(next);
    setZones(next);
    setZoneLibraryOpen("none");
  };

  const onClearAllZones = () => {
    const shell = shellRef.current;
    if (!shell) return;
    shell.setZones([]);
    setZones([]);
  };

  /**
   * The whole board as a saved play stores it — always from the sequence
   * START (start positions and start ball), never from wherever playback
   * happens to have left the players. Used by Save, Update, the autosave
   * draft and WebGL context-loss recovery, so all four store the same thing.
   */
  const captureScenarioContent = (shell: MovementCanvasShellHandle): TacticalScenarioContent => {
    const values = boardValuesRef.current;
    return {
      tokens: shell.getTokensAtStart(),
      routes: shell.getRoutes(),
      ballState: shell.getBallStateAtStart(),
      passEvents: shell.getPassEvents(),
      shotEvents: shell.getShotEvents(),
      playbackSpeed: playbackSpeedPresetFor(values.playbackSpeedMultiplier),
      playbackSpeedMultiplier: values.playbackSpeedMultiplier,
      units: values.units,
      zones: shell.getZones(),
      items: shell.getTrainingItems(),
      textAnnotations: values.textAnnotations.length > 0 ? values.textAnnotations : undefined,
      ourTeamKit: values.ourTeamKit,
      goalkeeperKit: values.goalkeeperKit,
      bibKit: values.bibKit,
      drawings: shell.getDrawings(),
    };
  };
  captureScenarioContentRef.current = captureScenarioContent;

  /** Puts a saved play's content on the board (positions at the sequence start). */
  const applyScenarioContent = (shell: MovementCanvasShellHandle, scenario: TacticalScenarioContent) => {
    // Team-kit load: a scenario saved before team kits existed (no
    // ourTeamKit/goalkeeperKit/bibKit at all) gets sensible defaults seeded
    // from whatever colour its existing tokens already show, rather than a
    // migration or a reset — see deriveLegacyTeamKit in teamKit.ts.
    const loadedOurTeamKit =
      scenario.ourTeamKit ?? deriveLegacyTeamKit(scenario.tokens, (t) => !isOppositionToken(t), DEFAULT_OUR_TEAM_KIT);
    const loadedGoalkeeperKit = scenario.goalkeeperKit ?? DEFAULT_GOALKEEPER_KIT;
    const loadedBibKit = scenario.bibKit ?? deriveLegacyTeamKit(scenario.tokens, isOppositionToken, DEFAULT_BIB_KIT);
    setOurTeamKit(loadedOurTeamKit);
    setGoalkeeperKit(loadedGoalkeeperKit);
    setBibKit(loadedBibKit);
    shell.setTokens(
      applyTeamKitsToTokens(scenario.tokens, {
        ourTeamKit: loadedOurTeamKit,
        goalkeeperKit: loadedGoalkeeperKit,
        bibKit: loadedBibKit,
      }),
    );
    shell.setRoutes(scenario.routes);
    if (scenario.ballState.carrierId) {
      shell.giveBall(scenario.ballState.carrierId);
    } else if (scenario.ballState.position) {
      shell.placeBall(scenario.ballState.ballType ?? "footballSmall", scenario.ballState.position);
    } else {
      shell.removeBall();
    }
    shell.setPassEvents(scenario.passEvents ?? []);
    setPassEvents(scenario.passEvents ?? []);
    for (const existing of shell.getShotEvents()) {
      shell.removeShotEvent(existing.id);
    }
    const loadedShots = scenario.shotEvents ?? [];
    for (const shot of loadedShots) {
      shell.addShotEvent(shot);
    }
    setShotEvents(loadedShots);
    const speedMultiplier = resolveSavedSpeedMultiplier(scenario);
    setPlaybackSpeedMultiplier(speedMultiplier);
    shell.setSpeedMultiplier(speedMultiplier);
    shell.setStartPositions();
    setUnits(scenario.units ?? []);
    const loadedZones = scenario.zones ?? [];
    shell.setZones(loadedZones);
    setZones(loadedZones);
    const loadedItems = scenario.items ?? [];
    shell.setTrainingItems(loadedItems);
    setTrainingItems(loadedItems);
    shell.setSelectedTrainingItemId(null);
    setSelectedTrainingItemId(null);
    setTextAnnotations(scenario.textAnnotations ?? []);
    setLabelToolActive(false);
    // Tactical drawings (PR4) — undefined on any scenario saved before this
    // existed, defaulted to [] exactly like every other optional field on
    // this scenario (zones/items/textAnnotations above).
    shell.setDrawings(scenario.drawings ?? []);
    const loadedAwayIds = new Set(scenario.tokens.filter((t) => t.team === "away").map((t) => t.id));
    setAwayTokenIds(loadedAwayIds);
    const firstAway = scenario.tokens.find((t) => t.team === "away");
    if (firstAway) setAwayColorState(firstAway.color);
    // Bib Players: undefined playerRole on older saves means "team" (no
    // migration needed) — Tactical Plays saved before this feature simply
    // load with zero bib players, exactly as before.
    const loadedBibIds = new Set(scenario.tokens.filter((t) => t.playerRole === "bib").map((t) => t.id));
    setBibTokenIds(loadedBibIds);
    const loadedNums: Record<string, number> = {};
    for (const t of scenario.tokens) loadedNums[t.id] = t.number;
    setTokenNumberById(loadedNums);
  };
  applyScenarioContentRef.current = applyScenarioContent;

  /**
   * Marks the current board as matching what is stored, so autosave only
   * writes later changes. With a shell, the baseline is taken now (Save /
   * Update, where every board value is already current); without one it is
   * taken on the next autosave tick (Load / Reset, whose React state is still
   * being applied).
   */
  const markBoardAsStored = (shell?: MovementCanvasShellHandle) => {
    draftBaselineSignatureRef.current = shell ? JSON.stringify(captureScenarioContent(shell)) : null;
    lastDraftSignatureRef.current = null;
    clearScenarioDraft();
  };

  /** True when the board has changes that are not in a saved play. */
  const isBoardDirty = (shell: MovementCanvasShellHandle): boolean => {
    const baseline = draftBaselineSignatureRef.current;
    if (baseline === null) return false;
    return JSON.stringify(captureScenarioContent(shell)) !== baseline;
  };

  /**
   * First mount only: if unsaved work was left behind last time (app closed,
   * reloaded or killed), ask before replacing the fresh board with it.
   * "Start fresh" (also backdrop / Escape) does not delete the draft — it is
   * only replaced once the coach actually changes the new board.
   */
  const offerDraftRestore = () => {
    const { draft, isCorrupt } = loadScenarioDraft();
    if (isCorrupt) {
      clearScenarioDraft();
      return;
    }
    if (!draft) return;
    draftDecisionPendingRef.current = true;
    const settle = () => {
      draftDecisionPendingRef.current = false;
      draftBaselineSignatureRef.current = null;
      lastDraftSignatureRef.current = null;
      setConfirmSheet(null);
    };
    setConfirmSheet({
      title: "Unsaved work",
      message: draft.loadedScenarioName
        ? `You have unsaved changes to "${draft.loadedScenarioName}" from last time. Restore them?`
        : "You have an unsaved board from last time. Restore it?",
      confirmLabel: "Restore",
      cancelLabel: "Start fresh",
      onConfirm: () => {
        const live = shellRef.current;
        settle();
        if (!live) return;
        applyScenarioContentRef.current(live, draft.content);
        const source = draft.loadedScenarioId
          ? listScenarios().find((s) => s.id === draft.loadedScenarioId) ?? null
          : null;
        setLoadedScenario(source ? { id: source.id, name: source.name } : null);
        // Restored work is still unsaved, so it must stay recoverable even if
        // the coach changes nothing: a baseline no board can match keeps the
        // draft being written until Save, Update, Load or Reset.
        draftBaselineSignatureRef.current = RESTORED_UNSAVED_BASELINE;
      },
      onCancel: settle,
    });
  };
  offerDraftRestoreRef.current = offerDraftRestore;


  const onLoadScenario = (scenario: TacticalScenario) => {
    const shell = shellRef.current;
    if (!shell) return;
    setPlaysOpen(false);
    setActiveKitEditor(null);
    applyScenarioContent(shell, scenario);
    setScenarioRenameId(null);
    setLoadedScenario({ id: scenario.id, name: scenario.name });
    markBoardAsStored();
  };

  const closeConfirmSheet = () => setConfirmSheet(null);

  const showStorageAlert = (message: string) => {
    setConfirmSheet({
      title: "Not saved",
      message,
      variant: "alert",
      confirmLabel: "OK",
      onConfirm: closeConfirmSheet,
      onCancel: closeConfirmSheet,
    });
  };

  // Load replaces the board. If it holds unsaved changes, ask first — the
  // changes would otherwise be lost (and the autosave draft cleared).
  const requestLoadScenario = (scenario: TacticalScenario) => {
    const shell = shellRef.current;
    if (!shell) return;
    if (!isBoardDirty(shell)) {
      onLoadScenario(scenario);
      return;
    }
    setConfirmSheet({
      title: "Unsaved changes",
      message: `The current board has changes that are not saved. Open "${scenario.name}" and discard them?`,
      confirmLabel: "Discard and open",
      danger: true,
      onConfirm: () => { closeConfirmSheet(); onLoadScenario(scenario); },
      onCancel: closeConfirmSheet,
    });
  };

  const showScenarioWriteFailure = (reason: ScenarioWriteFailure) => {
    showStorageAlert(scenarioWriteFailureMessage(reason));
  };

  const onDeleteScenario = (scenario: TacticalScenario) => {
    setConfirmSheet({
      message: `Delete "${scenario.name}"? This cannot be undone.`,
      confirmLabel: "Delete",
      danger: true,
      onConfirm: () => {
        closeConfirmSheet();
        if (!deleteScenario(scenario.id)) {
          showStorageAlert(isScenarioStoreUnreadable() ? UNREADABLE_PLAYS_MESSAGE : "The play could not be deleted. Device storage may be unavailable.");
          return;
        }
        if (loadedScenarioRef.current?.id === scenario.id) setLoadedScenario(null);
        setScenarios(listScenarios());
      },
      onCancel: closeConfirmSheet,
    });
  };

  const onDuplicateScenario = (id: string) => {
    const result = tryDuplicateScenario(id);
    if (result.status === "failed") showScenarioWriteFailure(result.reason);
    setScenarios(listScenarios());
  };

  const onRenameScenario = (id: string, name: string) => {
    if (!renameScenario(id, name)) {
      showStorageAlert(isScenarioStoreUnreadable() ? UNREADABLE_PLAYS_MESSAGE : "The play could not be renamed. Device storage may be unavailable.");
      return;
    }
    const renamed = listScenarios().find((s) => s.id === id);
    if (renamed && loadedScenarioRef.current?.id === id) {
      setLoadedScenario({ id, name: renamed.name });
    }
    setScenarios(listScenarios());
  };

  /** Saves the board as a new play. Never deletes another play to make room. */
  const onSavePlays = () => {
    const shell = shellRef.current;
    if (!shell) return;
    const result = trySaveScenario(playsNameDraft.trim() || "Scenario", captureScenarioContent(shell));
    setScenarios(listScenarios());
    if (result.status === "failed") {
      showScenarioWriteFailure(result.reason);
      return;
    }
    setLoadedScenario({ id: result.scenario.id, name: result.scenario.name });
    markBoardAsStored(shell);
    setSaveFlash(true);
    setTimeout(() => { setSaveFlash(false); }, 700);
    setPlaysNameDraft("");
  };

  /** Saves the board over the play it was opened from (or last saved as). */
  const onUpdatePlay = () => {
    const shell = shellRef.current;
    const target = loadedScenarioRef.current;
    if (!shell || !target) return;
    const result = tryUpdateScenario(target.id, captureScenarioContent(shell), playsNameDraft);
    setScenarios(listScenarios());
    if (result.status === "failed") {
      if (result.reason === "missing") setLoadedScenario(null);
      showScenarioWriteFailure(result.reason);
      return;
    }
    setLoadedScenario({ id: result.scenario.id, name: result.scenario.name });
    markBoardAsStored(shell);
    setUpdateFlash(true);
    setTimeout(() => { setUpdateFlash(false); }, 700);
    setPlaysNameDraft("");
  };

  const onCreateUnit = () => {
    const name = unitNameDraft.trim();
    if (!name) return;
    const newUnit: TacticalUnit = {
      id: `unit-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      name,
      memberIds: [],
    };
    setUnits((prev) => [...prev, newUnit]);
    setUnitNameDraft("");
    setUnitEditingId(newUnit.id);
  };

  const onDeleteUnit = (id: string) => {
    setUnits((prev) => prev.filter((u) => u.id !== id));
    if (unitEditingId === id) setUnitEditingId(null);
    if (unitDrawingId === id) setUnitDrawingId(null);
  };

  const onToggleUnitMember = (unitId: string, playerId: string) => {
    setUnits((prev) =>
      prev.map((u) => {
        if (u.id !== unitId) return u;
        const isMember = u.memberIds.includes(playerId);
        return {
          ...u,
          memberIds: isMember
            ? u.memberIds.filter((mid) => mid !== playerId)
            : [...u.memberIds, playerId],
        };
      }),
    );
  };

  const onApplyUnitRoute = () => {
    const shell = shellRef.current;
    const unit = units.find((u) => u.id === unitDrawingId);
    if (!shell || !unit || !selectedToken) return;
    const leaderRoute = shell.getRoutes().find((r) => r.playerId === selectedToken.id);
    if (!leaderRoute || leaderRoute.points.length < 2) return;
    const tokenPositions = new Map<string, NormalizedPoint>(
      shell.getTokens().map((t) => [t.id, t.position]),
    );
    const memberRoutes = buildMemberRoutes(leaderRoute.points, unit, selectedToken.id, tokenPositions);
    const unitMemberIds = new Set(unit.memberIds);
    const existingRoutes = shell.getRoutes().filter((r) => !unitMemberIds.has(r.playerId));
    shell.setRoutes([...existingRoutes, ...memberRoutes]);
    setUnitDrawingId(null);
  };

  const removePlayersById = (removedIds: Set<string>) => {
    const shell = shellRef.current;
    if (!shell || removedIds.size === 0) return;
    shell.setTokens(shell.getTokens().filter((t) => !removedIds.has(t.id)));
    shell.setRoutes(shell.getRoutes().filter((r) => !removedIds.has(r.playerId)));
    const nextPassEvents = shell.getPassEvents().filter(
      (p) => !removedIds.has(p.fromPlayerId) && !removedIds.has(p.toPlayerId),
    );
    shell.setPassEvents(nextPassEvents);
    setPassEvents([...nextPassEvents]);
    for (const shot of shell.getShotEvents()) {
      if (removedIds.has(shot.shooterId)) shell.removeShotEvent(shot.id);
    }
    setShotEvents((prev) => prev.filter((shot) => !removedIds.has(shot.shooterId)));
    setUnits((prev) => prev.map((u) => ({ ...u, memberIds: u.memberIds.filter((id) => !removedIds.has(id)) })));
    setAwayTokenIds((prev) => {
      const next = new Set(prev);
      for (const id of removedIds) next.delete(id);
      return next;
    });
    setBibTokenIds((prev) => {
      const next = new Set(prev);
      for (const id of removedIds) next.delete(id);
      return next;
    });
    if (ballCarrierId && removedIds.has(ballCarrierId)) shell.removeBall();
    if (selectedToken && removedIds.has(selectedToken.id)) shell.setSelectedToken(null);
    setTokenNumberById((prev) => {
      const next = { ...prev };
      for (const id of removedIds) delete next[id];
      return next;
    });
  };

  const fillHomeTeam = () => {
    const shell = shellRef.current;
    if (!shell) return;
    const tokens = shell.getTokens();
    const usedNums = new Set(tokens.filter((t) => t.team !== "away").map((t) => t.number));
    const newTokens: MovementBoardToken[] = [];
    const newNums: Record<string, number> = {};
    for (let n = 1; n <= 15; n += 1) {
      if (usedNums.has(n)) continue;
      const id = `token-${Date.now()}-${Math.random().toString(36).slice(2, 7)}-h${n}`;
      newTokens.push({
        id,
        number: n,
        color: ourTeamKit.baseColor,
        position: getFormationPos("home", n),
        team: "home",
        playerRole: "team",
      });
      newNums[id] = n;
    }
    if (newTokens.length === 0) return;
    // Re-derive kit fields for the combined array (not just append raw
    // tokens): a newly-filled #1 must immediately wear the goalkeeper kit,
    // not Our Team's, and every new outfield token gets the team's current
    // pattern/pattern-colour rather than defaulting to plain.
    shell.setTokens(applyTeamKitsToTokens([...tokens, ...newTokens], { ourTeamKit, goalkeeperKit, bibKit }));
    setTokenNumberById((prev) => ({ ...prev, ...newNums }));
  };

  const clearHomeTeam = () => {
    const shell = shellRef.current;
    if (!shell) return;
    // Bib Players are shown and managed as their own group (separate "Bib
    // Players" section/count), so clearing "Our Team" must not sweep them up.
    const homeIds = new Set(
      shell.getTokens().filter((t) => t.team !== "away" && t.playerRole !== "bib").map((t) => t.id),
    );
    removePlayersById(homeIds);
  };

  const onAddPlayer = () => {
    const shell = shellRef.current;
    if (!shell) return;
    const tokens = shell.getTokens();
    const usedNums = new Set(tokens.filter((t) => t.team !== "away").map((t) => t.number));
    let nextNumber = 1;
    while (usedNums.has(nextNumber) && nextNumber <= 30) nextNumber += 1;
    // Players 1-15 are Team Players; #16+ default to Bib Players (training
    // opposition) so they never inherit future team-colour changes.
    const isBib = nextNumber > 15;
    const newToken: MovementBoardToken = {
      id: `token-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      number: nextNumber,
      color: isBib ? bibKit.baseColor : ourTeamKit.baseColor,
      position: { x: 25, y: 50 },
      team: "home",
      playerRole: isBib ? "bib" : "team",
    };
    shell.setTokens(applyTeamKitsToTokens([...tokens, newToken], { ourTeamKit, goalkeeperKit, bibKit }));
    setTokenNumberById((prev) => ({ ...prev, [newToken.id]: nextNumber }));
    if (isBib) {
      setBibTokenIds((prev) => new Set(prev).add(newToken.id));
    }
  };

  const onRemoveSelectedPlayer = () => {
    const shell = shellRef.current;
    if (!shell || !selectedToken) return;
    const removedId = selectedToken.id;
    const remaining = shell.getTokens().filter((t) => t.id !== removedId);
    shell.setTokens(remaining);
    // Clean pass events referencing removed player
    const nextPassEvents = shell.getPassEvents().filter(
      (p) => p.fromPlayerId !== removedId && p.toPlayerId !== removedId,
    );
    shell.setPassEvents(nextPassEvents);
    setPassEvents([...nextPassEvents]);
    // Clean shot events referencing removed player
    for (const shot of shell.getShotEvents()) {
      if (shot.shooterId === removedId) shell.removeShotEvent(shot.id);
    }
    setShotEvents((prev) => prev.filter((s) => s.shooterId !== removedId));
    // Clean unit memberships
    setUnits((prev) => prev.map((u) => ({ ...u, memberIds: u.memberIds.filter((mid) => mid !== removedId) })));
    setAwayTokenIds((prev) => { const next = new Set(prev); next.delete(removedId); return next; });
    setBibTokenIds((prev) => { const next = new Set(prev); next.delete(removedId); return next; });
    setTokenNumberById((prev) => { const next = { ...prev }; delete next[removedId]; return next; });
  };

  const onClearAllTrainingItems = () => {
    const shell = shellRef.current;
    if (!shell || trainingItems.length === 0) return;
    shell.setTrainingItems([]);
    setTrainingItems([]);
    shell.setSelectedTrainingItemId(null);
    setSelectedTrainingItemId(null);
  };

  const onResetBoard = () => {
    const shell = shellRef.current;
    if (!shell) return;
    setConfirmSheet({
      message: "Reset the Tactical Play board? This clears the current board only.\nSaved scenarios are not deleted.",
      confirmLabel: "Reset",
      danger: true,
      onConfirm: () => { setConfirmSheet(null); doResetBoard(shell); },
      onCancel: () => setConfirmSheet(null),
    });
  };

  const doResetBoard = (shell: MovementCanvasShellHandle) => {

    shell.reset();
    const defaultTokens = buildDefaultTokens();
    shell.setTokens(
      applyTeamKitsToTokens(defaultTokens, {
        ourTeamKit: DEFAULT_OUR_TEAM_KIT,
        goalkeeperKit: DEFAULT_GOALKEEPER_KIT,
        bibKit: DEFAULT_BIB_KIT,
      }),
    );
    shell.setRoutes([]);
    shell.setPassEvents([]);
    for (const shot of shell.getShotEvents()) shell.removeShotEvent(shot.id);
    shell.removeBall();
    shell.clearDrawings();
    shell.setZones([]);
    shell.setTrainingItems([]);
    shell.setSelectedToken(null);
    shell.setSelectedZoneId(null);
    shell.setSelectedTrainingItemId(null);
    shell.setMode("setup");
    shell.setTokenRenderer("vision");
    shell.setTokenSize("medium");
    shell.setSpeedMultiplier(TP_DEFAULT_SPEED_MULTIPLIER);
    shell.setStartPositions();

    setMenuMode("move");
    setPlaybackSpeedMultiplier(TP_DEFAULT_SPEED_MULTIPLIER);
    setTokenRendererState("vision");
    setTokenSizeState("medium");
    setOurTeamKit(DEFAULT_OUR_TEAM_KIT);
    setGoalkeeperKit(DEFAULT_GOALKEEPER_KIT);
    setBibKit(DEFAULT_BIB_KIT);
    setAwayColorState("red");
    setSelectedToken(null);
    setRouteCount(0);
    setRoutes([]);
    setRouteEditState(shell.getRouteEditState());
    setBallCarrierId(null);
    setBallOnPitch(false);
    setPassEvents([]);
    setShotEvents([]);
    setUnits([]);
    setUnitEditingId(null);
    setUnitDrawingId(null);
    setZones([]);
    setSelectedZoneId(null);
    setZoneLabelDraft("");
    setZoneLibraryOpen("none");
    setTrainingItems([]);
    setSelectedTrainingItemId(null);
    setAwayTokenIds(new Set());
    setBibTokenIds(new Set());
    setIsPlaying(false);
    setIsPaused(false);
    setTokenNumberById(Object.fromEntries(defaultTokens.map((token) => [token.id, token.number])));
    setTextAnnotations([]);
    setLabelToolActive(false);
    setActiveKitEditor(null);
    // A reset board is a new, empty board: not the play it was opened from,
    // and nothing left to recover.
    setLoadedScenario(null);
    markBoardAsStored();
  };

  const modeIsPlaybackLocked = isPlaying || isPaused;
  const clearRouteDisabled = menuMode !== "route" || routeEditState.waypointCount < 2 || isPlaying;
  const clearAllDisabled = isPlaying || (routes.length === 0 && passEvents.length === 0 && shotEvents.length === 0);
  const playbackFloatingVisible = isPlaying || isPaused;
  // Portrait contextual playback button: shown only when the board has something
  // playable (a run/movement, pass, or shot) and no bottom panel/sheet is open,
  // so it never overlaps TOOLS, SETUP, the player action sheet or open menus.
  const hasPlayableContent = routes.length > 0 || passEvents.length > 0 || shotEvents.length > 0;
  // Any authoring panel/sheet open (excludes the Share panel, which owns playsOpen).
  // Used to hide floating controls so they never overlap an open panel.
  const anyBottomPanelOpen = computeAnyBottomPanelOpen({
    isControlsOpen, setupOpen, sequenceOpen, unitsOpen, zonesOpen, itemsOpen,
    playerSheetOpen: playerSheetId != null,
  });
  const portraitBottomPanelOpen = anyBottomPanelOpen || playsOpen;
  const showPortraitPlaybackButton = isPortrait && hasPlayableContent && !portraitBottomPanelOpen;
  const portraitPlaybackLabel = playbackCompleted
    ? "↺ Reset Play"
    : isPlaying
      ? "⏸ Pause"
      : isPaused
        ? "▶ Resume"
        : "▶ Play";
  const tokenIds = Object.keys(tokenNumberById);
  const homePlayerCount = tokenIds.filter((id) => !awayTokenIds.has(id)).length;

  const speedIndex = Math.max(0, TP_SPEED_OPTIONS.findIndex((o) => o.multiplier === playbackSpeedMultiplier));
  const speedLabel = TP_SPEED_OPTIONS[speedIndex]?.label ?? "1×";
  // Compact speed control: a "Speed 1×" button that expands a full-size preset
  // row on tap. The current speed stays visible on the button. Playback speed
  // model and values (TP_SPEED_OPTIONS) are unchanged.
  const SpeedButton = (
    <button
      type="button"
      style={speedOpen ? TOOL_ACTIVE_STYLE : TOOL_BUTTON_STYLE}
      aria-label="Playback speed"
      aria-expanded={speedOpen}
      onClick={() => setSpeedOpen((prev) => !prev)}
    >
      Speed {speedLabel}
    </button>
  );

  // Compact route-visibility control: a "Routes" button that expands the four
  // presentation-only modes on tap, same pattern as SpeedButton. This never
  // touches movement data, saved-play data, or playback — it only decides
  // which already-stored committed routes get rendered.
  const routeVisibilityLabel =
    ROUTE_VISIBILITY_MODE_OPTIONS.find((option) => option.id === routeVisibilityMode)?.label ?? "Hide All";
  const RoutesButton = (
    <button
      type="button"
      style={routesMenuOpen ? TOOL_ACTIVE_STYLE : TOOL_BUTTON_STYLE}
      aria-label="Route visibility"
      aria-expanded={routesMenuOpen}
      onClick={() => setRoutesMenuOpen((prev) => !prev)}
    >
      Routes: {routeVisibilityLabel}
    </button>
  );

  // Portrait: anchor PLAYS to bottom-right stack (above Setup), not pitch-center right.
  const playsButtonStyle: CSSProperties = isPortrait
    ? { ...PLAYS_BUBBLE_STYLE, top: "auto", bottom: "max(56px, calc(env(safe-area-inset-bottom, 0px) + 54px))", transform: "none" }
    : PLAYS_BUBBLE_STYLE;
  const playsPanelStyle: CSSProperties = isPortrait
    ? { ...PLAYS_PANEL_STYLE, top: "auto", bottom: "max(102px, calc(env(safe-area-inset-bottom, 0px) + 100px))", transform: "none", right: "max(10px, calc(env(safe-area-inset-right, 0px) + 8px))", maxHeight: "55vh" }
    : PLAYS_PANEL_STYLE;
  const compactLandscapeControls = !isPortrait && appViewportHeight > 0 && appViewportHeight <= 520;
  const setupPanelStyle: CSSProperties = compactLandscapeControls
    ? {
        ...SETUP_PANEL_STYLE,
        right: "max(96px, calc(env(safe-area-inset-right, 0px) + 94px))",
        bottom: "max(10px, calc(env(safe-area-inset-bottom, 0px) + 8px))",
        maxWidth: "min(520px, calc(100vw - 116px - env(safe-area-inset-left, 0px) - env(safe-area-inset-right, 0px)))",
        maxHeight: `calc(${TP_H} - 20px - env(safe-area-inset-top, 0px) - env(safe-area-inset-bottom, 0px))`,
        overflowY: "auto",
      }
    : SETUP_PANEL_STYLE;

  const rootStyle: CSSProperties = {
    ...ROOT_STYLE,
    [TP_HEIGHT_VAR]: `${Math.max(0, Math.floor(appViewportHeight))}px`,
  } as CSSProperties;

  return (
    <OrientationGate modeLabel="Tactical Play" portraitEditable>
      <style>{`@keyframes tp-rec-pulse{0%,100%{opacity:1}50%{opacity:0.30}}`}</style>
      <div style={rootStyle}>
        <VisionStadiumBackground variant="play" portrait={isPortrait} />
        <div style={isPortrait ? PORTRAIT_CONTENT_STYLE : CONTENT_STYLE}>
          <div ref={hostRef} style={PITCH_STYLE} />
          {/* `lowered` matches Tactical Slate's exact watermark position
              (TacticalPadLiteClean.tsx) — see PitchWatermark.tsx: without it,
              portrait mode uses the higher "Tactical Play" default offset
              instead of the endline-relative position Slate already uses. */}
          <PitchWatermark portrait={isPortrait} lowered />
          {/* DOM text labels are flat-board positioned, so they are hidden
              while an (experimental) goal view is showing. */}
          {goalView.isGoalView ? null : (
            <TextAnnotationOverlay
              annotations={textAnnotations}
              active={labelToolActive && !isPlaying && !isPaused && editRunPlayerId === null}
              onAnnotationsChange={setTextAnnotations}
              showFormatting={false}
            />
          )}
          {goalView.isGoalView ? <GoalViewReadOnlyShield mode={goalView.mode} camera={goalView.camera} /> : null}
          {GOAL_VIEW_ENABLED ? (
            <GoalViewQuickToggle
              mode={goalView.mode}
              onChange={goalView.setMode}
              placement={compactLandscapeControls ? "side" : "above"}
              camera={goalView.camera}
            />
          ) : null}
        </div>

        <button type="button" style={BACK_BUTTON_STYLE} onClick={goBack}>
          Tactical Slate
        </button>

        {/* Consolidated Share entry point: the top-right image-share trigger
            that used to live here is gone — Share Image is now one of the
            two output actions inside the bottom-right Share & Save panel
            (see playsOpen below). This ShareSheet instance, its getBlob
            handler, and imageShareOpen state are all unchanged; only the
            trigger moved. */}
        <ShareSheet
          open={imageShareOpen}
          onClose={() => setImageShareOpen(false)}
          heading="Share Board"
          input={{
            getBlob: captureTacticalPlaySnapshotBlob,
            filename: "paircvision-tactical-play.png",
            title: "PáircVision Tactical Play",
          }}
        />

        {/* Editing status; hidden in the read-only (experimental) goal view,
            where it would cover the camera controls on 360px phones. */}
        {goalView.isGoalView ? null : <div style={INFO_PILL_STYLE}>{coachInfoLabel}</div>}

        <button
          type="button"
          style={TOOLS_BUBBLE_STYLE}
          onClick={() => { setIsControlsOpen((prev) => !prev); setSetupOpen(false); setSequenceOpen(false); setPlaysOpen(false); setPlayerSheetId(null); }}
        >
          TOOLS
        </button>
        {showPortraitPlaybackButton ? (
          <button
            type="button"
            style={PORTRAIT_PLAYBACK_BUTTON_STYLE}
            aria-label={playbackCompleted ? "Reset play" : isPlaying ? "Pause playback" : isPaused ? "Resume playback" : "Play"}
            onClick={() => {
              if (playbackCompleted) {
                resetPlaybackState();
                return;
              }
              onPauseResumePress();
            }}
          >
            {portraitPlaybackLabel}
          </button>
        ) : null}
        {showPortraitPlaybackButton && !playbackCompleted && (isPlaying || isPaused) ? (
          <button
            type="button"
            style={PORTRAIT_RESET_BUTTON_STYLE}
            aria-label="Reset play"
            onClick={resetPlaybackState}
          >
            Reset
          </button>
        ) : null}
        <button
          type="button"
          style={setupOpen
            ? { ...SETUP_BUBBLE_STYLE, border: "1px solid rgba(124, 255, 114, 0.40)", background: "rgba(14, 32, 22, 0.82)" }
            : SETUP_BUBBLE_STYLE}
          disabled={modeIsPlaybackLocked}
          onClick={onSetupPress}
        >
          Setup
        </button>

        {/* Post-recording clip panel — fixed centre-bottom */}
        {recordBlob ? (
          <div style={{ position: "fixed", left: "50%", transform: "translateX(-50%)", bottom: "max(72px, calc(env(safe-area-inset-bottom, 0px) + 68px))", zIndex: 30, width: "min(360px, calc(100vw - 20px))", background: "rgba(5, 10, 18, 0.97)", backdropFilter: "blur(24px)", WebkitBackdropFilter: "blur(24px)", border: "1px solid rgba(180, 210, 255, 0.18)", borderRadius: "14px", boxShadow: "0 12px 36px rgba(0, 0, 0, 0.70), 0 2px 8px rgba(0, 0, 0, 0.40)", padding: "10px", display: "grid", gap: "8px" }}>
            <div style={{ fontSize: "11px", fontWeight: 700, color: "rgba(200, 225, 255, 0.90)", fontFamily: "Inter, system-ui, sans-serif", letterSpacing: "0.02em" }}>Clip Ready</div>
            {recordBlobUrl && !recordHasAudio ? (
              <video
                key={recordBlobUrl}
                src={recordBlobUrl}
                preload="metadata"
                controls
                playsInline
                onLoadStart={(e) => {
                  const vid = e.currentTarget as HTMLVideoElement;
                  if (IS_DIAG_PREVIEW) {
                    console.debug("[PV REC] video loadstart rs:", vid.readyState, "ns:", vid.networkState);
                    setClipDiag((p) => ({ ...p, events: [...p.events, "loadstart"], rs: vid.readyState, ns: vid.networkState, src: vid.currentSrc }));
                  }
                }}
                onLoadedMetadata={(e) => {
                  const vid = e.currentTarget as HTMLVideoElement;
                  const d = vid.duration;
                  setClipVideoReady(true);
                  setClipBlankWarning(false);
                  if (clipBlankTimerRef.current) { clearTimeout(clipBlankTimerRef.current); clipBlankTimerRef.current = null; }
                  if (IS_DIAG_PREVIEW) {
                    console.debug("[PV REC] video loadedmetadata dur:", d, "readyState:", vid.readyState, "vw:", vid.videoWidth, "vh:", vid.videoHeight);
                    try { vid.currentTime = 0.001; } catch { /* seek may throw */ }
                    setClipDiag((p) => ({ ...p, events: [...p.events, "loadedmetadata"], rs: vid.readyState, ns: vid.networkState, src: vid.currentSrc, dur: d, vw: vid.videoWidth, vh: vid.videoHeight, seeked: true }));
                  }
                }}
                onLoadedData={(e) => {
                  const vid = e.currentTarget as HTMLVideoElement;
                  setClipVideoReady(true);
                  setClipBlankWarning(false);
                  if (clipBlankTimerRef.current) { clearTimeout(clipBlankTimerRef.current); clipBlankTimerRef.current = null; }
                  if (IS_DIAG_PREVIEW) {
                    console.debug("[PV REC] video loadeddata rs:", vid.readyState);
                    setClipDiag((p) => ({ ...p, events: [...p.events, "loadeddata"], rs: vid.readyState, ns: vid.networkState }));
                  }
                }}
                onCanPlay={(e) => {
                  const vid = e.currentTarget as HTMLVideoElement;
                  setClipVideoReady(true);
                  setClipBlankWarning(false);
                  if (clipBlankTimerRef.current) { clearTimeout(clipBlankTimerRef.current); clipBlankTimerRef.current = null; }
                  if (IS_DIAG_PREVIEW) {
                    console.debug("[PV REC] video canplay rs:", vid.readyState);
                    setClipDiag((p) => ({ ...p, events: [...p.events, "canplay"], rs: vid.readyState, ns: vid.networkState }));
                  }
                }}
                onSeeked={(e) => {
                  const vid = e.currentTarget as HTMLVideoElement;
                  if (IS_DIAG_PREVIEW) {
                    console.debug("[PV REC] video seeked rs:", vid.readyState);
                    setClipDiag((p) => ({ ...p, events: [...p.events, "seeked"], rs: vid.readyState }));
                  }
                }}
                onStalled={(e) => {
                  const vid = e.currentTarget as HTMLVideoElement;
                  if (IS_DIAG_PREVIEW) {
                    console.debug("[PV REC] video stalled rs:", vid.readyState, "ns:", vid.networkState);
                    setClipDiag((p) => ({ ...p, events: [...p.events, "stalled"], rs: vid.readyState, ns: vid.networkState }));
                  }
                }}
                onAbort={(e) => {
                  const vid = e.currentTarget as HTMLVideoElement;
                  if (IS_DIAG_PREVIEW) {
                    console.debug("[PV REC] video abort rs:", vid.readyState);
                    setClipDiag((p) => ({ ...p, events: [...p.events, "abort"], rs: vid.readyState }));
                  }
                }}
                onError={(e) => {
                  const vid = e.currentTarget as HTMLVideoElement;
                  const errMsg = vid.error ? `${vid.error.code}: ${vid.error.message}` : "unknown";
                  if (IS_DIAG_PREVIEW) {
                    console.debug("[PV REC] video error code:", vid.error?.code, "msg:", vid.error?.message, "src:", vid.src.slice(0, 40));
                    setClipDiag((p) => ({ ...p, events: [...p.events, "error"], rs: vid.readyState, ns: vid.networkState, err: errMsg }));
                  }
                }}
                style={{ width: "100%", maxHeight: "140px", borderRadius: "8px", background: "#000", display: "block" }}
              />
            ) : null}
            {/* Clip info */}
            {(() => {
              const hasH264 = recordMimeType.includes("avc1") || recordMimeType.toLowerCase().includes("h264");
              const mimeBase = recordMimeType.split(";")[0].trim().toLowerCase();
              const mismatch = mimeBase === "video/mp4" && !hasH264;
              const size = recordBlob.size >= 1_048_576
                ? `${(recordBlob.size / 1_048_576).toFixed(1)} MB`
                : `${Math.round(recordBlob.size / 1024)} KB`;
              const durStr = recordElapsed > 0 ? formatRecordTime(recordElapsed) : null;
              return (
                <div style={{ display: "flex", gap: "8px", flexWrap: "wrap", alignItems: "center" }}>
                  {recordHasAudio
                    ? <span style={{ fontSize: "10px", color: "rgba(160, 255, 160, 0.85)", fontFamily: "Inter, system-ui, sans-serif", fontWeight: 600 }}>🎙 Voice</span>
                    : <span style={{ fontSize: "10px", color: "rgba(180, 210, 255, 0.45)", fontFamily: "Inter, system-ui, sans-serif" }}>Silent</span>}
                  {durStr ? <span style={{ fontSize: "10px", color: "rgba(200, 225, 255, 0.70)", fontFamily: "Inter, system-ui, sans-serif" }}>Duration: {durStr}</span> : null}
                  <span style={{ fontSize: "10px", color: "rgba(200, 225, 255, 0.70)", fontFamily: "Inter, system-ui, sans-serif" }}>Size: {size}</span>
                  {mismatch ? <span style={{ fontSize: "8px", color: "rgba(255, 200, 100, 0.70)", fontFamily: "Inter, system-ui, sans-serif" }}>⚠ sharing as .webm</span> : null}
                </div>
              );
            })()}
            {recordFinaliseWarning ? <RecordingFinaliseWarning message={recordFinaliseWarning} /> : null}
            {/* Diagnostics panel — visible only when ?diag is in the URL */}
            {IS_DIAG_PREVIEW ? (
              <div style={{ fontFamily: "'SF Mono', 'Roboto Mono', 'Courier New', monospace", fontSize: "9px", color: "rgba(180, 255, 180, 0.85)", background: "rgba(0, 20, 0, 0.70)", borderRadius: "6px", padding: "6px 7px", display: "grid", gap: "2px", lineHeight: 1.5, border: "1px solid rgba(100, 200, 100, 0.20)" }}>
                <div style={{ fontWeight: 700, color: "rgba(140, 255, 140, 0.95)", marginBottom: "2px" }}>◉ Recorder Diagnostics</div>
                <div>requestedMime: <span style={{ color: "rgba(255, 220, 120, 0.95)" }}>{recordMimeType || "—"}</span></div>
                <div>blob.type: <span style={{ color: "rgba(255, 220, 120, 0.95)" }}>{recordBlob?.type || "—"}</span></div>
                <div>blob.size: <span style={{ color: "rgba(255, 220, 120, 0.95)" }}>{recordBlob ? `${recordBlob.size.toLocaleString()} bytes` : "—"}</span></div>
                <div>objectUrl: <span style={{ color: recordBlobUrl ? "rgba(100, 255, 120, 0.95)" : "rgba(255, 100, 100, 0.90)" }}>{recordBlobUrl ? "yes" : "no"}</span></div>
                <div>video.currentSrc: <span style={{ color: clipDiag.src ? "rgba(100, 255, 120, 0.95)" : "rgba(255, 100, 100, 0.90)" }}>{clipDiag.src ? "yes" : "no"}</span></div>
                <div>readyState: <span style={{ color: "rgba(255, 220, 120, 0.95)" }}>{clipDiag.rs >= 0 ? `${clipDiag.rs} (${DIAG_RS[clipDiag.rs] ?? "?"})` : "—"}</span></div>
                <div>networkState: <span style={{ color: "rgba(255, 220, 120, 0.95)" }}>{clipDiag.ns >= 0 ? `${clipDiag.ns} (${DIAG_NS[clipDiag.ns] ?? "?"})` : "—"}</span></div>
                <div>error: <span style={{ color: clipDiag.err ? "rgba(255, 100, 100, 0.95)" : "rgba(100, 255, 120, 0.95)" }}>{clipDiag.err ?? "none"}</span></div>
                <div>duration: <span style={{ color: "rgba(255, 220, 120, 0.95)" }}>{Number.isFinite(clipDiag.dur) ? `${clipDiag.dur.toFixed(2)}s` : "—"}</span></div>
                <div>videoWidth×Height: <span style={{ color: "rgba(255, 220, 120, 0.95)" }}>{clipDiag.vw > 0 ? `${clipDiag.vw}×${clipDiag.vh}` : "—"}</span></div>
                <div>seeked (first frame): <span style={{ color: clipDiag.seeked ? "rgba(100, 255, 120, 0.95)" : "rgba(255, 200, 100, 0.80)" }}>{clipDiag.seeked ? "yes" : "no"}</span></div>
                <div>hasAudio: <span style={{ color: "rgba(255, 220, 120, 0.95)" }}>{recordHasAudio ? "yes" : "no"}</span></div>
                <div>events: <span style={{ color: "rgba(180, 230, 255, 0.90)" }}>{clipDiag.events.length > 0 ? clipDiag.events.join(" → ") : "—"}</span></div>
                <button
                  type="button"
                  style={{ marginTop: "3px", height: "22px", borderRadius: "4px", border: "1px solid rgba(100, 200, 100, 0.35)", background: "rgba(0, 60, 20, 0.60)", color: "rgba(140, 255, 140, 0.90)", fontFamily: "'SF Mono', 'Roboto Mono', monospace", fontSize: "9px", fontWeight: 600, cursor: "pointer", letterSpacing: "0.03em" }}
                  onClick={() => { if (recordBlobUrl) window.open(recordBlobUrl, "_blank"); }}
                >
                  Open Clip ↗
                </button>
              </div>
            ) : null}
            {/* Primary action — Share spans full width */}
            <button
              type="button"
              disabled={isSharing}
              style={{ width: "100%", height: "42px", borderRadius: "10px", border: "1px solid rgba(80, 160, 255, 0.55)", background: isSharing ? "rgba(8, 28, 58, 0.60)" : "rgba(16, 48, 96, 0.82)", color: isSharing ? "rgba(170, 210, 255, 0.45)" : "rgba(180, 222, 255, 0.96)", fontFamily: "Inter, system-ui, sans-serif", fontSize: "12px", fontWeight: 700, letterSpacing: "0.04em", cursor: isSharing ? "default" : "pointer" }}
              onClick={() => { void shareClip(); }}
            >
              {isSharing ? "Preparing coaching clip…" : "Share"}
            </button>
            {/* Secondary actions */}
            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "6px" }}>
              <button
                type="button"
                style={{ height: "36px", borderRadius: "9px", border: "1px solid rgba(100, 160, 255, 0.28)", background: "rgba(8, 24, 52, 0.64)", color: "rgba(160, 202, 255, 0.84)", fontFamily: "Inter, system-ui, sans-serif", fontSize: "11px", fontWeight: 650, letterSpacing: "0.04em", cursor: "pointer" }}
                onClick={saveClip}
              >
                Save
              </button>
              <button
                type="button"
                style={{ height: "36px", borderRadius: "9px", border: "1px solid rgba(160, 60, 60, 0.28)", background: "transparent", color: "rgba(255, 130, 130, 0.68)", fontFamily: "Inter, system-ui, sans-serif", fontSize: "11px", fontWeight: 600, letterSpacing: "0.04em", cursor: "pointer" }}
                onClick={dismissRecord}
              >
                Discard
              </button>
            </div>
          </div>
        ) : null}

        {/* Countdown overlay */}
        {recordPhase === "countdown" ? (
          <div style={RECORD_COUNTDOWN_STYLE}>{recordCountdown}</div>
        ) : null}

        {/* Recording status HUD — top-right, contains REC pill, timer, hint, and Stop button */}
        {recordPhase === "recording" ? (() => {
          const urgent = recordElapsed >= 570;
          return (
            <div style={{ position: "fixed", top: "max(10px, calc(env(safe-area-inset-top, 0px) + 8px))", right: "max(10px, calc(env(safe-area-inset-right, 0px) + 8px))", zIndex: 25, display: "flex", flexDirection: "column", alignItems: "flex-end", gap: "4px" }}>
              <div style={{ display: "flex", alignItems: "center", gap: "5px", background: "rgba(8, 14, 10, 0.88)", backdropFilter: "blur(8px)", WebkitBackdropFilter: "blur(8px)", borderRadius: "20px", padding: "5px 10px 5px 7px", border: `1px solid ${urgent ? "rgba(255, 180, 60, 0.40)" : "rgba(255, 48, 48, 0.32)"}`, pointerEvents: "none" }}>
                <div style={{ width: "8px", height: "8px", borderRadius: "50%", background: urgent ? "#ffb83c" : "#ff3030", boxShadow: urgent ? "0 0 6px 1px rgba(255, 184, 60, 0.70)" : "0 0 6px 1px rgba(255, 48, 48, 0.70)", animation: "tp-rec-pulse 1.1s ease-in-out infinite", flexShrink: 0 }} />
                <span style={{ fontSize: "10px", fontWeight: 700, letterSpacing: "0.05em", color: urgent ? "rgba(255, 200, 100, 0.95)" : "rgba(255, 190, 190, 0.95)", fontFamily: "Inter, system-ui, sans-serif" }}>REC</span>
                {micStatus === "active" ? <span style={{ fontSize: "11px", lineHeight: 1 }}>🎙</span> : null}
                <span style={{ fontSize: "10px", fontWeight: 600, fontFamily: "'SF Mono', 'Roboto Mono', 'Courier New', monospace", color: urgent ? "rgba(255, 200, 100, 0.95)" : "rgba(240, 220, 220, 0.80)", letterSpacing: "0.02em" }}>
                  {formatRecordTime(recordElapsed)}
                </span>
              </div>
              <span style={{ fontSize: "8px", color: "rgba(180, 210, 255, 0.35)", fontFamily: "Inter, system-ui, sans-serif", paddingRight: "4px", pointerEvents: "none" }}>Auto-stops 10:00</span>
              <button
                type="button"
                onClick={stopRecording}
                style={{ padding: "6px 14px", borderRadius: "14px", border: "1px solid rgba(255, 70, 70, 0.55)", background: "rgba(36, 6, 6, 0.90)", backdropFilter: "blur(8px)", WebkitBackdropFilter: "blur(8px)", color: "rgba(255, 160, 160, 0.96)", fontFamily: "Inter, system-ui, sans-serif", fontSize: "10px", fontWeight: 700, letterSpacing: "0.04em", cursor: "pointer" }}
              >
                ■ Stop
              </button>
            </div>
          );
        })() : null}

        {recordPhase === "finalising" ? <RecordingFinalisingPill /> : null}

        {/* Done Editing pill — shown while Edit Run isolated mode is active */}
        {editRunPlayerId !== null && !isPlaying && !isPaused ? (
          <div style={EDIT_RUN_PILL_STYLE}>
            <span style={EDIT_RUN_LABEL_STYLE}>
              Editing P{tokenNumberById[editRunPlayerId] ?? ""}
            </span>
            <button
              type="button"
              style={EDIT_RUN_DONE_STYLE}
              onClick={() => {
                exitEditRun();
                setMenuMode("move");
              }}
            >
              Done
            </button>
          </div>
        ) : null}

        {sequenceOpen && !isControlsOpen && sortedItems.length > 0 ? (
          <div style={SEQ_PANEL_STYLE}>
            <div style={PANEL_ROW_STYLE}>
              <span style={SETUP_SECTION_LABEL_STYLE}>Sequence</span>
              {sortedItems.map((item, idx) => {
                if (item.kind === "route") {
                  const r = item.route;
                  const num = tokenNumberById[r.playerId] ?? "?";
                  const conceptText = r.concept ? CONCEPT_LABELS[r.concept] : "Run";
                  let timingText = "";
                  if (r.triggeredBy) {
                    const trigNum = tokenNumberById[r.triggeredBy] ?? "?";
                    timingText = `after P${trigNum}`;
                  } else if (r.delayMs != null && r.delayMs > 0) {
                    timingText = `${(r.delayMs / 1000).toFixed(1)}s`;
                  } else {
                    timingText = "0s";
                  }
                  return (
                    <span key={r.playerId} style={SEQ_CHIP_STYLE}>
                      <span style={{ opacity: 0.50 }}>{idx + 1}.</span>
                      <span>P{num}</span>
                      <span style={{ opacity: 0.65 }}>{conceptText}</span>
                      <span style={{ opacity: 0.45 }}>{timingText}</span>
                    </span>
                  );
                }
                const p = item.pass;
                const fromNum = tokenNumberById[p.fromPlayerId] ?? "?";
                const toNum = tokenNumberById[p.toPlayerId] ?? "?";
                let timingText = "";
                if (p.triggeredBy) {
                  const trigNum = tokenNumberById[p.triggeredBy] ?? "?";
                  timingText = `after P${trigNum}`;
                } else if (p.delayMs != null && p.delayMs > 0) {
                  timingText = `${(p.delayMs / 1000).toFixed(1)}s`;
                } else {
                  timingText = "0s";
                }
                return (
                  <span key={p.id} style={{ ...SEQ_CHIP_STYLE, border: "1px solid rgba(255, 210, 80, 0.30)", color: "rgba(255, 230, 140, 0.88)" }}>
                    <span style={{ opacity: 0.50 }}>{idx + 1}.</span>
                    <span>P{fromNum}→P{toNum}</span>
                    <span style={{ opacity: 0.45 }}>{timingText}</span>
                  </span>
                );
              })}
              <button type="button" style={{ ...COLLAPSE_BUTTON_STYLE, minWidth: "44px" }} onClick={() => setSequenceOpen(false)}>
                ×
              </button>
            </div>
          </div>
        ) : null}

        {isControlsOpen && !modeIsPlaybackLocked ? (
          <div style={CONTROL_PANEL_STYLE}>
            {/* Row 1: Board tools — Draw Route and Ball as fallback utilities (Move hidden; Play lives in strip) */}
            <div style={PANEL_ROW_STYLE}>
              <span style={SETUP_SECTION_LABEL_STYLE}>Board</span>
              <button
                type="button"
                style={menuMode === "route" ? TOOL_ACTIVE_STYLE : TOOL_BUTTON_STYLE}
                onClick={() => setMenuMode("route")}
              >
                Draw Route
              </button>
              <button
                type="button"
                style={menuMode === "ball" || ballOnPitch ? TOOL_ACTIVE_STYLE : TOOL_BUTTON_STYLE}
                onClick={() => { setMenuMode("ball"); setBallMenuStep(ballOnPitch ? "existing" : "root"); }}
              >
                Ball
              </button>
            </div>

            {/* Row 2: Contextual — Move mode */}
            {menuMode === "move" ? (
              <div style={PANEL_ROW_STYLE}>
                <button
                  type="button"
                  style={startFlash ? TOOL_ACTIVE_STYLE : TOOL_BUTTON_STYLE}
                  onClick={onSetStart}
                >
                  Set Start
                </button>
                <button type="button" style={TOOL_BUTTON_STYLE} onClick={onAddPlayer}>
                  + Player
                </button>
                {selectedToken ? (
                  <button
                    type="button"
                    style={{ ...TOOL_BUTTON_STYLE, color: "rgba(255, 140, 140, 0.80)" }}
                    onClick={onRemoveSelectedPlayer}
                  >
                    − Player
                  </button>
                ) : null}
              </div>
            ) : null}

            {/* Row 2: Contextual — Route mode */}
            {menuMode === "route" ? (
              <div style={PANEL_ROW_STYLE}>
                <button
                  type="button"
                  style={TOOL_BUTTON_STYLE}
                  onClick={() => cycleSelectedEntity("prev")}
                >
                  Prev
                </button>
                <button
                  type="button"
                  style={TOOL_BUTTON_STYLE}
                  onClick={() => cycleSelectedEntity("next")}
                >
                  Next
                </button>
                <button
                  type="button"
                  style={clearRouteDisabled ? TOOL_DISABLED_STYLE : TOOL_BUTTON_STYLE}
                  disabled={clearRouteDisabled}
                  onClick={clearRoute}
                >
                  Clear Route
                </button>
                <button
                  type="button"
                  style={clearAllDisabled ? TOOL_DISABLED_STYLE : TOOL_BUTTON_STYLE}
                  disabled={clearAllDisabled}
                  onClick={clearAll}
                >
                  Clear All
                </button>
                {unitDrawingId !== null && selectedToken && routes.some((r) => r.playerId === selectedToken.id) ? (
                  <button
                    type="button"
                    style={{ ...TOOL_ACTIVE_STYLE, border: "1px solid rgba(255, 200, 80, 0.60)", background: "rgba(60, 50, 10, 0.90)", color: "#ffe87a" }}
                    onClick={onApplyUnitRoute}
                  >
                    Apply to Unit
                  </button>
                ) : null}
              </div>
            ) : null}

            {/* Row 2: Contextual — Ball mode */}
            {menuMode === "ball" ? (
              <div style={PANEL_ROW_STYLE}>
                {ballMenuStep === "root" ? (
                  <>
                    <button type="button" style={TOOL_BUTTON_STYLE} onClick={() => setBallMenuStep("football-size")}>
                      ⚽ Football
                    </button>
                    <button type="button" style={TOOL_BUTTON_STYLE} onClick={() => setBallMenuStep("sliotar-size")}>
                      🥎 Sliotar
                    </button>
                  </>
                ) : ballMenuStep === "football-size" ? (
                  <>
                    <button type="button" style={TOOL_BUTTON_STYLE} onClick={() => setBallMenuStep("root")}>
                      ← Back
                    </button>
                    <button type="button" style={TOOL_BUTTON_STYLE} onClick={() => onSelectBallType("footballSmall")}>
                      ⚽ Small
                    </button>
                    <button type="button" style={TOOL_BUTTON_STYLE} onClick={() => onSelectBallType("footballMedium")}>
                      ⚽ Medium
                    </button>
                  </>
                ) : ballMenuStep === "sliotar-size" ? (
                  <>
                    <button type="button" style={TOOL_BUTTON_STYLE} onClick={() => setBallMenuStep("root")}>
                      ← Back
                    </button>
                    <button type="button" style={TOOL_BUTTON_STYLE} onClick={() => onSelectBallType("sliotarSmall")}>
                      🥎 Small
                    </button>
                    <button type="button" style={TOOL_BUTTON_STYLE} onClick={() => onSelectBallType("sliotarMedium")}>
                      🥎 Medium
                    </button>
                  </>
                ) : ballMenuStep === "existing" ? (
                  <>
                    {ballCarrierId ? (
                      <button type="button" style={TOOL_BUTTON_STYLE} onClick={onFreeBall}>
                        Free Ball
                      </button>
                    ) : null}
                    <button type="button" style={TOOL_BUTTON_STYLE} onClick={onRemoveBall}>
                      Remove Ball
                    </button>
                  </>
                ) : null}
              </div>
            ) : null}

            {/* Row 3: Always-visible board operations.
                PR4: "Move as 1" and "Labels" are hidden here (superseded
                product surface — see Phase 7 of the PR4 report). Their
                underlying state/panels/shell integration are untouched,
                just unreachable from this row now. "Draw" replaces them:
                tactical annotation now lives in its own top-level mode,
                separate from the Player Movement Card's route/timing/ball
                actions.
                PR4 UI cleanup: the "Advanced" disclosure is gone — once
                Sequence/Zones/Items were hidden, Reset Board was the only
                thing left behind it, so it's promoted directly into this
                row (target hierarchy: Draw · Speed · Reset Board). Reset
                Board's own behaviour (onResetBoard/doResetBoard) is
                unchanged. Set Start / +Player / Routes visibility are
                genuinely still needed for the core workflow (see the PR4
                UI cleanup report) and were never behind Advanced to begin
                with — Row 2 and Row 3b, both unconditionally reachable,
                already hold them and are untouched by this change. */}
            <div style={PANEL_ROW_STYLE}>
              <button
                type="button"
                style={menuMode === "draw" ? TOOL_ACTIVE_STYLE : TOOL_BUTTON_STYLE}
                disabled={modeIsPlaybackLocked}
                onClick={() => {
                  setPlayerSheetId(null);
                  setMenuMode((prev) => (prev === "draw" ? "move" : "draw"));
                }}
              >
                Draw
              </button>
              {SpeedButton}
              <button
                type="button"
                style={{ ...TOOL_BUTTON_STYLE, color: "rgba(255, 190, 150, 0.90)" }}
                onClick={onResetBoard}
              >
                Reset Board
              </button>
              {/* Items — restored (final release). Same toggle/onClick the
                  pre-PR4 "Advanced" drawer used (setZonesOpen(false) kept
                  even though Zones stays hidden: harmless, zonesOpen can
                  never be true to begin with). The Items panel below
                  (itemsOpen block) and onAddTrainingItem/onDuplicateTrainingItem/
                  onDeleteTrainingItem/onClearAllTrainingItems and shell
                  persistence are all untouched — only this trigger returns. */}
              <button
                type="button"
                style={itemsOpen ? TOOL_ACTIVE_STYLE : TOOL_BUTTON_STYLE}
                onClick={() => { setItemsOpen((prev) => !prev); setZonesOpen(false); setIsControlsOpen(false); }}
              >
                Items{trainingItems.length > 0 ? ` (${trainingItems.length})` : ""}
              </button>
              <button type="button" style={COLLAPSE_BUTTON_STYLE} onClick={() => setIsControlsOpen(false)}>
                Hide
              </button>
            </div>

            {/* Draw panel — the shared DrawToolPanel (PR3), reused unmodified.
                Mounted only while menuMode === "draw" (the shell's pitch
                pointer is exclusively owned by the drawing controller in
                that mode — see createMovementCanvasShell.ts). */}
            {menuMode === "draw" ? (
              <DrawToolPanel
                title="Draw"
                tools={buildGameTimingDrawToolOptions({
                  activeTool: gtDrawTool,
                  onSelectTool: (tool) => {
                    setGtDrawTool(tool);
                    shellRef.current?.setDrawingTool(tool);
                  },
                })}
                colors={buildGameTimingDrawColorOptions({
                  activeColor: gtDrawColor,
                  onSelectColor: (color) => {
                    setGtDrawColor(color);
                    shellRef.current?.setDrawingColor(color);
                  },
                })}
                styles={{
                  section: DRAW_PANEL_SECTION_STYLE,
                  sectionTitle: SETUP_SECTION_LABEL_STYLE,
                  toolGrid: DRAW_PANEL_GRID_STYLE,
                  toolButton: TOOL_BUTTON_STYLE,
                  toolButtonActive: TOOL_ACTIVE_STYLE,
                  colorGrid: DRAW_PANEL_GRID_STYLE,
                  colorButton: DRAW_COLOR_BUTTON_STYLE,
                  colorButtonActive: DRAW_COLOR_BUTTON_ACTIVE_STYLE,
                  colorSwatch: DRAW_COLOR_SWATCH_STYLE,
                }}
                showColorSectionTitle
                colorSectionTitle="Colour"
              />
            ) : null}

            {/* Row 3b: Route visibility — its own row so the full mode name
                (e.g. "Selected Player") always has room and never competes
                with Row 3's other controls for space or gets clipped. */}
            <div style={PANEL_ROW_STYLE}>
              {RoutesButton}
            </div>

            {/* Route-visibility modes — expanded from the Routes button.
                Presentation only: switching modes never touches movement
                data, saved-play data, or playback. */}
            {routesMenuOpen ? (
              <div style={WRAP_PANEL_ROW_STYLE}>
                <span style={SETUP_SECTION_LABEL_STYLE}>Routes</span>
                {ROUTE_VISIBILITY_MODE_OPTIONS.map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    aria-pressed={opt.id === routeVisibilityMode}
                    style={opt.id === routeVisibilityMode ? TOOL_ACTIVE_STYLE : TOOL_BUTTON_STYLE}
                    onClick={() => { setRouteVisibilityMode(opt.id); setRoutesMenuOpen(false); }}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            ) : null}

            {GOAL_VIEW_ENABLED ? (
              <GoalViewModeRow
                mode={goalView.mode}
                onChange={goalView.setMode}
                rowStyle={WRAP_PANEL_ROW_STYLE}
                labelStyle={SETUP_SECTION_LABEL_STYLE}
                buttonStyle={TOOL_BUTTON_STYLE}
                activeButtonStyle={TOOL_ACTIVE_STYLE}
              />
            ) : null}

            {/* Speed presets — expanded from the Speed button. Full-size tap
                targets that wrap, so speed is comfortably usable on narrow phones. */}
            {speedOpen ? (
              <div style={WRAP_PANEL_ROW_STYLE}>
                <span style={SETUP_SECTION_LABEL_STYLE}>Speed</span>
                {TP_SPEED_OPTIONS.map((opt) => (
                  <button
                    key={opt.multiplier}
                    type="button"
                    aria-pressed={opt.multiplier === playbackSpeedMultiplier}
                    style={opt.multiplier === playbackSpeedMultiplier ? TOOL_ACTIVE_STYLE : TOOL_BUTTON_STYLE}
                    onClick={() => { setPlaybackSpeedMultiplier(opt.multiplier); setSpeedOpen(false); }}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            ) : null}

            {/* Sequence chips (when open inside TOOLS) */}
            {sequenceOpen && sortedItems.length > 0 ? (
              <div style={PANEL_ROW_STYLE}>
                <span style={SETUP_SECTION_LABEL_STYLE}>Sequence</span>
                {sortedItems.map((item, idx) => {
                  if (item.kind === "route") {
                    const r = item.route;
                    const num = tokenNumberById[r.playerId] ?? "?";
                    const conceptText = r.concept ? CONCEPT_LABELS[r.concept] : "Run";
                    let timingText = "";
                    if (r.triggeredBy) {
                      const trigNum = tokenNumberById[r.triggeredBy] ?? "?";
                      timingText = `after P${trigNum}`;
                    } else if (r.delayMs != null && r.delayMs > 0) {
                      timingText = `${(r.delayMs / 1000).toFixed(1)}s`;
                    } else {
                      timingText = "0s";
                    }
                    return (
                      <span key={r.playerId} style={SEQ_CHIP_STYLE}>
                        <span style={{ opacity: 0.50 }}>{idx + 1}.</span>
                        P{num} {conceptText}
                        <span style={{ opacity: 0.45 }}>{timingText}</span>
                      </span>
                    );
                  }
                  const p = item.pass;
                  const fromNum = tokenNumberById[p.fromPlayerId] ?? "?";
                  const toNum = tokenNumberById[p.toPlayerId] ?? "?";
                  let timingText = "";
                  if (p.triggeredBy) {
                    const trigNum = tokenNumberById[p.triggeredBy] ?? "?";
                    timingText = `after P${trigNum}`;
                  } else if (p.delayMs != null && p.delayMs > 0) {
                    timingText = `${(p.delayMs / 1000).toFixed(1)}s`;
                  } else {
                    timingText = "0s";
                  }
                  return (
                    <span key={p.id} style={{ ...SEQ_CHIP_STYLE, border: "1px solid rgba(255, 210, 80, 0.30)", color: "rgba(255, 230, 140, 0.88)" }}>
                      <span style={{ opacity: 0.50 }}>{idx + 1}.</span>
                      P{fromNum}→P{toNum}
                      <span style={{ opacity: 0.45 }}>{timingText}</span>
                    </span>
                  );
                })}
              </div>
            ) : null}
          </div>
        ) : null}

        {unitsOpen && !modeIsPlaybackLocked ? (
          <div style={MOVEMENT_PANEL_STYLE}>
            <div style={MP_HEADER_STYLE}>
              <span style={MP_TITLE_STYLE}>Move as 1</span>
              <button type="button" style={MP_CLOSE_STYLE} aria-label="Close" onClick={() => setUnitsOpen(false)}>×</button>
            </div>

            <div style={MP_ROW}>
              <input
                style={{ ...PLAYS_INPUT_STYLE, flex: 1, height: "28px", fontSize: "9px" }}
                type="text"
                placeholder="Unit name…"
                value={unitNameDraft}
                maxLength={30}
                onChange={(e) => setUnitNameDraft(e.target.value)}
                onKeyDown={(e) => { if (e.key === "Enter") onCreateUnit(); }}
              />
              <button
                type="button"
                style={MP_CHIP}
                onClick={onCreateUnit}
              >
                + Unit
              </button>
            </div>

            {units.map((unit) => (
              <div key={unit.id} style={{ display: "grid", gap: "4px" }}>
                <div style={MP_ROW}>
                  <span style={{ flex: 1, fontFamily: "Inter, system-ui, sans-serif", fontSize: "9px", fontWeight: 600, color: "rgba(200, 230, 255, 0.75)", letterSpacing: "0.02em", minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                    {unit.name}
                    <span style={{ marginLeft: "4px", opacity: 0.45, fontSize: "8px" }}>({unit.memberIds.length})</span>
                  </span>
                  <button
                    type="button"
                    style={unitEditingId === unit.id ? MP_CHIP_ACTIVE : MP_CHIP}
                    onClick={() => setUnitEditingId(unitEditingId === unit.id ? null : unit.id)}
                  >
                    Members
                  </button>
                  <button
                    type="button"
                    style={unitDrawingId === unit.id ? { ...MP_CHIP_ACTIVE, border: "1px solid rgba(255, 200, 80, 0.60)", background: "rgba(60, 50, 10, 0.90)", color: "#ffe87a" } : MP_CHIP}
                    onClick={() => {
                      if (unitDrawingId === unit.id) {
                        setUnitDrawingId(null);
                      } else {
                        setUnitDrawingId(unit.id);
                        setMenuMode("route");
                        setUnitsOpen(false);
                      }
                    }}
                  >
                    Draw
                  </button>
                  <button
                    type="button"
                    style={{ ...MP_CHIP, color: "rgba(255, 140, 140, 0.75)" }}
                    onClick={() => onDeleteUnit(unit.id)}
                  >
                    ×
                  </button>
                </div>
                {unitEditingId === unit.id ? (
                  <div style={MP_ROW}>
                    <span style={MP_ROW_LABEL}>Members</span>
                    {Object.entries(tokenNumberById).filter(([id]) => !awayTokenIds.has(id)).sort((a, b) => a[1] - b[1]).map(([id, num]) => {
                      const isMember = unit.memberIds.includes(id);
                      return (
                        <button
                          key={id}
                          type="button"
                          style={isMember ? MP_PLAYER_CHIP_ACTIVE : MP_PLAYER_CHIP}
                          onClick={() => onToggleUnitMember(unit.id, id)}
                        >
                          P{num}
                        </button>
                      );
                    })}
                  </div>
                ) : null}
              </div>
            ))}

            {units.length === 0 ? (
              <span style={{ fontSize: "9px", color: "rgba(180, 210, 255, 0.35)", fontFamily: "Inter, system-ui, sans-serif", padding: "2px" }}>
                Name a group and press + Unit to create.
              </span>
            ) : null}

            <div style={{ display: "flex", justifyContent: "flex-end" }}>
              <button type="button" style={MP_DONE} onClick={() => setUnitsOpen(false)}>
                Done
              </button>
            </div>
          </div>
        ) : null}

        {itemsOpen && !modeIsPlaybackLocked ? (
          <div style={MOVEMENT_PANEL_STYLE}>
            <div style={MP_HEADER_STYLE}>
              <div style={{ display: "flex", alignItems: "center", gap: "6px" }}>
                <span style={MP_TITLE_STYLE}>Items</span>
                {trainingItems.length > 0 ? (
                  <span style={{ ...MP_TITLE_STYLE, color: "rgba(180, 210, 255, 0.55)" }}>{trainingItems.length}</span>
                ) : null}
              </div>
              <button type="button" style={MP_CLOSE_STYLE} aria-label="Close" onClick={() => setItemsOpen(false)}>×</button>
            </div>

            <div style={MP_ROW}>
              <span style={MP_ROW_LABEL}>Add</span>
              {TRAINING_ITEM_CHOICES.map((item) => (
                <button
                  key={item.type}
                  type="button"
                  style={MP_CHIP}
                  onClick={() => onAddTrainingItem(item.type)}
                >
                  {item.label}
                </button>
              ))}
            </div>

            {selectedTrainingItem ? (
              <div style={MP_ROW}>
                <span style={MP_ROW_LABEL}>Selected</span>
                <span style={MP_CHIP_SECONDARY}>{TRAINING_ITEM_LABEL[selectedTrainingItem.type]}</span>
                <button type="button" style={MP_CHIP} onClick={onDuplicateTrainingItem}>
                  Copy
                </button>
                <button type="button" style={{ ...MP_CHIP, color: "rgba(255, 140, 140, 0.80)" }} onClick={onDeleteTrainingItem}>
                  Delete
                </button>
              </div>
            ) : trainingItems.length === 0 ? (
              <div style={MP_ROW}>
                <span style={MP_ROW_LABEL}>Add a coaching item, then drag it into position.</span>
              </div>
            ) : null}

            {trainingItems.length > 0 ? (
              <div style={MP_ROW}>
                <button type="button" style={{ ...MP_CHIP, color: "rgba(255, 140, 140, 0.80)" }} onClick={onClearAllTrainingItems}>
                  Clear All
                </button>
              </div>
            ) : null}

            <button type="button" style={MP_DONE} onClick={() => setItemsOpen(false)}>
              Done
            </button>
          </div>
        ) : null}

        {zonesOpen && !modeIsPlaybackLocked ? (
          <div style={MOVEMENT_PANEL_STYLE}>
            <div style={MP_HEADER_STYLE}>
              <div style={{ display: "flex", alignItems: "center", gap: "6px" }}>
                <span style={MP_TITLE_STYLE}>Zones</span>
                {zones.length > 0 ? (
                  <span style={{ ...MP_TITLE_STYLE, color: "rgba(180, 210, 255, 0.55)" }}>{zones.length}/{MAX_ZONES}</span>
                ) : null}
              </div>
              <button type="button" style={MP_CLOSE_STYLE} aria-label="Close" onClick={() => setZonesOpen(false)}>×</button>
            </div>

            {/* Shape selector */}
            <div style={MP_ROW}>
              <span style={MP_ROW_LABEL}>Shape</span>
              <button
                type="button"
                style={zoneShape === "rect" ? MP_CHIP_ACTIVE : MP_CHIP}
                onClick={() => setZoneShape("rect")}
              >
                Rectangle
              </button>
              <button
                type="button"
                style={zoneShape === "circle" ? MP_CHIP_ACTIVE : MP_CHIP}
                onClick={() => setZoneShape("circle")}
              >
                Circle
              </button>
            </div>

            {/* Add zone by coaching label */}
            <div style={MP_ROW}>
              <span style={MP_ROW_LABEL}>Add</span>
              {(ZONE_COLOR_OPTIONS as readonly ZoneColor[]).map((color) => (
                <button
                  key={color}
                  type="button"
                  style={{
                    ...MP_CHIP,
                    borderColor: `${ZONE_COLOR_CSS[color].replace(/,[^,]+\)$/, ", 0.60)")}`,
                    color: zones.length >= MAX_ZONES ? "rgba(180, 210, 255, 0.30)" : "rgba(220, 235, 255, 0.88)",
                    cursor: zones.length >= MAX_ZONES ? "not-allowed" : "pointer",
                    opacity: zones.length >= MAX_ZONES ? 0.45 : 1,
                  }}
                  disabled={zones.length >= MAX_ZONES}
                  onClick={() => onAddZone(color)}
                >
                  <span style={{ display: "inline-block", width: "7px", height: "7px", borderRadius: "50%", background: ZONE_COLOR_CSS[color], marginRight: "4px", flexShrink: 0 }} />
                  {ZONE_COLOR_COACHING_LABEL[color]}
                </button>
              ))}
            </div>

            {/* Zone Library */}
            <div style={MP_ROW}>
              <button
                type="button"
                style={zoneLibraryOpen === "football" ? MP_CHIP_ACTIVE : MP_CHIP}
                onClick={() => setZoneLibraryOpen((prev) => prev === "football" ? "none" : "football")}
              >
                Football Library {zoneLibraryOpen === "football" ? "▲" : "▾"}
              </button>
              <button
                type="button"
                style={zoneLibraryOpen === "hurling" ? MP_CHIP_ACTIVE : MP_CHIP}
                onClick={() => setZoneLibraryOpen((prev) => prev === "hurling" ? "none" : "hurling")}
              >
                Hurling/Camogie {zoneLibraryOpen === "hurling" ? "▲" : "▾"}
              </button>
              {zones.length > 0 ? (
                <button
                  type="button"
                  style={{ ...MP_CHIP, color: "rgba(255, 140, 140, 0.70)" }}
                  onClick={onClearAllZones}
                >
                  Clear All
                </button>
              ) : null}
            </div>

            {zoneLibraryOpen === "football" ? (
              <div style={MP_ROW}>
                {FOOTBALL_ZONE_TEMPLATES.map((tmpl) => (
                  <button
                    key={tmpl.id}
                    type="button"
                    style={MP_CHIP}
                    onClick={() => onDropZoneTemplate(tmpl)}
                  >
                    {tmpl.label}
                  </button>
                ))}
              </div>
            ) : null}

            {zoneLibraryOpen === "hurling" ? (
              <div style={MP_ROW}>
                {HURLING_ZONE_TEMPLATES.map((tmpl) => (
                  <button
                    key={tmpl.id}
                    type="button"
                    style={MP_CHIP}
                    onClick={() => onDropZoneTemplate(tmpl)}
                  >
                    {tmpl.label}
                  </button>
                ))}
              </div>
            ) : null}

            {/* Selected zone controls */}
            {selectedZone ? (
              <>
                <div style={{ height: "1px", background: "rgba(180, 210, 255, 0.08)", margin: "2px 0" }} />
                <div style={MP_ROW}>
                  <span style={MP_ROW_LABEL}>Colour</span>
                  {(ZONE_COLOR_OPTIONS as readonly ZoneColor[]).map((color) => (
                    <button
                      key={color}
                      type="button"
                      aria-label={ZONE_COLOR_COACHING_LABEL[color]}
                      style={{
                        width: "22px",
                        height: "22px",
                        minWidth: "22px",
                        borderRadius: "50%",
                        background: ZONE_COLOR_CSS[color],
                        border: "none",
                        cursor: "pointer",
                        padding: 0,
                        flexShrink: 0,
                        outline: selectedZone.color === color ? "2px solid #ffffff" : "1px solid rgba(255,255,255,0.22)",
                        outlineOffset: selectedZone.color === color ? "2px" : "1px",
                      }}
                      onClick={() => onChangeZoneColor(color)}
                    />
                  ))}
                  <button
                    type="button"
                    style={MP_CHIP}
                    onClick={onDuplicateZone}
                    disabled={zones.length >= MAX_ZONES}
                  >
                    Copy
                  </button>
                  <button
                    type="button"
                    style={selectedZone.locked ? { ...MP_CHIP_ACTIVE, border: "1px solid rgba(255, 200, 80, 0.60)", background: "rgba(60, 50, 10, 0.90)", color: "#ffe87a" } : MP_CHIP}
                    onClick={onToggleZoneLock}
                  >
                    {selectedZone.locked ? "Locked" : "Lock"}
                  </button>
                  <button
                    type="button"
                    style={{ ...MP_CHIP, color: "rgba(255, 140, 140, 0.75)" }}
                    onClick={onDeleteZone}
                  >
                    Delete
                  </button>
                </div>
                <div style={MP_ROW}>
                  <span style={MP_ROW_LABEL}>Label</span>
                  <input
                    style={{ ...PLAYS_INPUT_STYLE, flex: 1, height: "26px", fontSize: "9px" }}
                    type="text"
                    placeholder="Zone label…"
                    value={zoneLabelDraft}
                    maxLength={24}
                    onChange={(e) => setZoneLabelDraft(e.target.value)}
                    onBlur={onCommitZoneLabel}
                    onKeyDown={(e) => { if (e.key === "Enter") { onCommitZoneLabel(); (e.target as HTMLInputElement).blur(); } }}
                  />
                </div>
              </>
            ) : (
              zones.length === 0 ? (
                <span style={{ fontSize: "9px", color: "rgba(180, 210, 255, 0.35)", fontFamily: "Inter, system-ui, sans-serif", padding: "2px" }}>
                  Choose a shape and tap a zone type to add it.
                </span>
              ) : null
            )}

            <div style={{ display: "flex", justifyContent: "flex-end" }}>
              <button type="button" style={MP_DONE} onClick={() => setZonesOpen(false)}>
                Done
              </button>
            </div>
          </div>
        ) : null}

        {setupOpen ? (
          <div style={setupPanelStyle}>
            <div style={PANEL_ROW_STYLE}>
              <span style={SETUP_SECTION_LABEL_STYLE}>Setup</span>
              {SETUP_SPORT_OPTIONS.map((sport) => (
                <button
                  key={sport.id}
                  type="button"
                  style={activeSetupSport === sport.id ? TOOL_ACTIVE_STYLE : TOOL_BUTTON_STYLE}
                  onClick={() => onSelectSetupSport(sport.id)}
                >
                  {sport.label}
                </button>
              ))}
            </div>

            {/* Players becomes a focused sub-view: once open, the situation
                row (Kickout/Attack/Defence/Press) and its templates row are
                hidden entirely — never shown stacked above/below the
                Players card — restored only via the card's own "<- Setup"
                back control. The Sport toggle above stays visible either
                way, per the requested hierarchy. */}
            {!playersOpen ? (
              <>
                <div style={WRAP_PANEL_ROW_STYLE}>
                  <button
                    type="button"
                    style={TOOL_BUTTON_STYLE}
                    onClick={() => {
                      setActiveSetupSituation(null);
                      setPlayersOpen(true);
                    }}
                  >
                    Players
                  </button>
                  {SETUP_SITUATIONS.map((situation) => (
                    <button
                      key={situation.id}
                      type="button"
                      style={activeSetupSituation === situation.id ? TOOL_ACTIVE_STYLE : TOOL_BUTTON_STYLE}
                      onClick={() => {
                        setPlayersOpen(false);
                        setActiveSetupSituation((prev) => prev === situation.id ? null : situation.id);
                      }}
                    >
                      {situationDisplayLabel(situation, activeSetupSport)}
                    </button>
                  ))}
                </div>

                {activeSetupSituation !== null ? (
                  <div style={PANEL_ROW_STYLE}>
                    {TACTICAL_TEMPLATES.filter((t) => (
                      t.situation === activeSetupSituation &&
                      (t.sport === activeSetupSport || t.sport === "both")
                    )).map((tmpl) => (
                      <button
                        key={tmpl.id}
                        type="button"
                        style={TOOL_BUTTON_STYLE}
                        onClick={() => onLoadTemplate(tmpl)}
                      >
                        {tmpl.name}
                      </button>
                    ))}
                  </div>
                ) : null}
              </>
            ) : null}

            {playersOpen && activeKitEditor == null ? (
              <div style={PLAYERS_CARD_STYLE}>
                <button
                  type="button"
                  style={PLAYERS_BACK_TO_SETUP_STYLE}
                  onClick={() => {
                    setPlayersOpen(false);
                    setActiveKitEditor(null);
                  }}
                >
                  ← Setup
                </button>
                <span style={PLAYERS_CARD_TITLE_STYLE}>Players</span>

                    <div style={PLAYERS_SECTION_STYLE}>
                      <span style={SETUP_SECTION_LABEL_STYLE}>Our Team ({homePlayerCount})</span>
                      <button type="button" style={TOOL_BUTTON_STYLE} onClick={fillHomeTeam}>Fill Our Team</button>
                      <button type="button" style={TOOL_BUTTON_STYLE} onClick={clearHomeTeam}>Clear</button>
                      <button
                        type="button"
                        style={TOOL_BUTTON_STYLE}
                        onClick={() => {
                          setKitEditorTab("base");
                          setActiveKitEditor("ourTeam");
                        }}
                      >
                        Edit Kit
                      </button>
                    </div>
                    <div style={PLAYERS_SECTION_DIVIDER_STYLE} />

                    <div style={PLAYERS_SECTION_STYLE}>
                      <span style={SETUP_SECTION_LABEL_STYLE}>Goalkeeper</span>
                      <button
                        type="button"
                        style={TOOL_BUTTON_STYLE}
                        onClick={() => {
                          setKitEditorTab("base");
                          setActiveKitEditor("goalkeeper");
                        }}
                      >
                        Edit GK Kit
                      </button>
                    </div>
                    <div style={PLAYERS_SECTION_DIVIDER_STYLE} />

                    {selectedToken ? (
                      <>
                        <div style={{ ...MP_ROW, padding: "5px 2px" }}>
                          <span style={MP_ROW_LABEL}>Player identity (P{selectedToken.number})</span>
                          <input
                            style={{ ...PLAYS_INPUT_STYLE, flex: 1, height: "26px", fontSize: "9px" }}
                            type="text"
                            placeholder="Jordan, Dozer, Pat…"
                            value={selectedToken.label ?? ""}
                            maxLength={20}
                            onChange={(e) => onSetSelectedTokenName(e.target.value)}
                          />
                        </div>
                        <div style={PLAYERS_SECTION_DIVIDER_STYLE} />
                      </>
                    ) : null}

                    <div style={PLAYERS_SECTION_STYLE}>
                      <span style={SETUP_SECTION_LABEL_STYLE}>Bib / Opposition ({bibTokenIds.size})</span>
                      <button
                        type="button"
                        style={TOOL_BUTTON_STYLE}
                        onClick={() => {
                          setKitEditorTab("base");
                          setActiveKitEditor("bib");
                        }}
                      >
                        Edit Kit
                      </button>
                    </div>
                    <div style={PLAYERS_SECTION_DIVIDER_STYLE} />

                    <div style={PLAYERS_SECTION_STYLE}>
                      <span style={SETUP_SECTION_LABEL_STYLE}>Token Size</span>
                      <button
                        type="button"
                        style={tokenSizeState === "small" ? TOOL_ACTIVE_STYLE : TOOL_BUTTON_STYLE}
                        onClick={() => {
                          const next: TokenSize = tokenSizeState === "small" ? "medium" : "small";
                          shellRef.current?.setTokenSize(next);
                          setTokenSizeState(next);
                        }}
                      >
                        Compact
                      </button>
                    </div>
              </div>
            ) : null}
          </div>
        ) : null}

        {/* Nested team-kit editor (Our Team / Goalkeeper / Bib-Opposition).
            Reached only via Setup -> Players -> Edit Kit, and only ever
            shown in place of the Players row-list above, never alongside
            it (the row-list's own `div` above is gated on
            `activeKitEditor == null`, this one on `activeKitEditor !=
            null` — mutually exclusive by construction). Deliberately
            rendered as a sibling here rather than as a DOM child of
            PLAYERS_CARD_STYLE: that card uses `backdropFilter`, which (like
            `transform`) establishes a new containing block for
            `position:fixed` descendants — nesting this editor inside it
            broke its fixed positioning relative to the real viewport
            (confirmed via Playwright: computed `top` matched
            computeKitEditorPosition's value exactly, but the rendered
            on-screen position was offset by the card's own scroll
            container). Rendering it here, in a plain (non-filtered)
            ancestor, keeps it correctly viewport-anchored while still
            reading as "replacing the Players body" to the coach, since the
            two are never visible at once and computeKitEditorPosition
            anchors it to the same bottom-right corner the Players card
            itself opens from. Label tab is hidden (tabs=["base","pattern"])
            — identity belongs to the player (see the Player identity
            Nickname field), never to a kit, so onLabelModeChange/
            onInitialsChange/onNameChange are unreachable no-ops here. */}
        {playersOpen && activeKitEditor != null ? (
          <PlayerKitEditor
            editorKey={activeKitEditor}
            position={computeKitEditorPosition()}
            activeTab={kitEditorTab}
            onTabChange={setKitEditorTab}
            tabs={["base", "pattern"]}
            title={
              activeKitEditor === "ourTeam"
                ? "Our Team Kit"
                : activeKitEditor === "goalkeeper"
                  ? "Goalkeeper Kit"
                  : "Bib / Opposition Kit"
            }
            value={resolveTeamKitEditorValue(
              activeKitEditor === "ourTeam"
                ? ourTeamKit
                : activeKitEditor === "goalkeeper"
                  ? goalkeeperKit ?? ourTeamKit
                  : bibKit,
            )}
            colorOptions={TEAM_KIT_COLOR_OPTIONS}
            allowedPatterns={FULL_VISION_PATTERNS}
            patternLabels={PLAYER_KIT_PATTERN_LABEL}
            onBaseColorChange={(color) => onKitPatch({ baseColor: color as PremiumPlayerTokenColor })}
            onPatternChange={(pattern) => onKitPatch({ pattern })}
            onPatternColorChange={(color) => onKitPatch({ patternColor: color as PremiumPlayerTokenColor })}
            onLabelModeChange={() => {}}
            onInitialsChange={() => {}}
            onNameChange={() => {}}
            onClose={() => setActiveKitEditor(null)}
          />
        ) : null}

        {/* Persistent Play/Reset controls are hidden in portrait only, to free
            pitch area and avoid overlap when menus are open. Playback logic is
            unchanged and Play stays reachable from the player action card
            (PlayerActionSheet). Landscape keeps these controls unchanged.
            Portrait's equivalent Reset access (mid-session only) is the
            PORTRAIT_RESET_BUTTON_STYLE button rendered above, next to the
            contextual playback pill. */}
        {!isPortrait ? (
          <div style={PLAYBACK_SIDE_STYLE}>
            <button
              type="button"
              style={PLAYBACK_SIDE_BUTTON_STYLE}
              onClick={onPauseResumePress}
            >
              {isPlaying ? "Pause" : isPaused ? "Resume" : "▶ Play"}
            </button>
            <button type="button" style={PLAYBACK_SIDE_BUTTON_STYLE} onClick={resetPlaybackState}>
              Reset
            </button>
          </div>
        ) : null}

        {/* PLAYS floating button — right-side, vertically centered.
            Hidden while any authoring panel is open so it never overlaps Setup,
            templates, Tools, the Player Card, or the speed control; restored when
            they close. */}
        {!playbackFloatingVisible && !anyBottomPanelOpen ? (
          <button
            type="button"
            style={playsOpen
              ? { ...playsButtonStyle, border: "1px solid rgba(124, 255, 114, 0.40)", background: "rgba(14, 32, 22, 0.86)" }
              : playsButtonStyle}
            onClick={() => {
              setScenarios(listScenarios());
              setPlaysOpen((prev) => !prev);
              setIsControlsOpen(false);
              setSetupOpen(false);
            }}
          >
            Share
          </button>
        ) : null}

        {playsOpen && !playbackFloatingVisible ? (
          <div style={playsPanelStyle}>
            <div style={MP_HEADER_STYLE}>
              <span style={MP_TITLE_STYLE}>Share &amp; Save</span>
              <button type="button" style={MP_CLOSE_STYLE} aria-label="Close" onClick={() => { setPlaysOpen(false); setScenarioRenameId(null); }}>
                ×
              </button>
            </div>

            {/* Save current play */}
            <div style={PLAYS_ROW_STYLE}>
              <input
                style={PLAYS_INPUT_STYLE}
                type="text"
                placeholder="Play name…"
                value={playsNameDraft}
                maxLength={40}
                onChange={(e) => setPlaysNameDraft(e.target.value)}
                onKeyDown={(e) => { if (e.key === "Enter") onSavePlays(); }}
              />
              <button type="button" style={saveFlash ? { ...PLAYS_ACTION_BTN, border: "1px solid rgba(124, 255, 114, 0.80)", color: "#c4ffbf", background: "rgba(18, 56, 34, 0.82)" } : { ...PLAYS_ACTION_BTN, border: "1px solid rgba(124, 255, 114, 0.34)", color: "#c4ffbf" }} onClick={onSavePlays}>
                {saveFlash ? "Saved ✓" : loadedScenario ? "Save New" : "Save"}
              </button>
            </div>

            {/* Update the play this board was opened from (or last saved as) */}
            {loadedScenario ? (
              <div style={PLAYS_ROW_STYLE}>
                <span style={PLAYS_SCENARIO_NAME_STYLE} title={loadedScenario.name}>
                  Open: {loadedScenario.name}
                </span>
                <button
                  type="button"
                  style={updateFlash
                    ? { ...PLAYS_ACTION_BTN, border: "1px solid rgba(124, 255, 114, 0.80)", color: "#c4ffbf", background: "rgba(18, 56, 34, 0.82)" }
                    : { ...PLAYS_ACTION_BTN, border: "1px solid rgba(124, 255, 114, 0.34)", color: "#c4ffbf" }}
                  onClick={onUpdatePlay}
                >
                  {updateFlash ? "Updated ✓" : "Update"}
                </button>
              </div>
            ) : null}

            {scenarios.length > 0 ? (
              <>
                <div style={{ height: "1px", background: "rgba(180, 210, 255, 0.08)", margin: "2px 0" }} />
                <span style={{ ...MP_TITLE_STYLE, paddingLeft: "2px" }}>Load Play · {scenarios.length}/{MAX_SCENARIOS}</span>
                {scenarios.map((s) => (
                  <div key={s.id} style={{ display: "grid", gap: "3px" }}>
                    <div style={PLAYS_ROW_STYLE}>
                      <span style={PLAYS_SCENARIO_NAME_STYLE} title={s.name}>{s.name}</span>
                      <button
                        type="button"
                        style={{ ...PLAYS_ACTION_BTN, border: "1px solid rgba(100, 200, 255, 0.30)", color: "rgba(160, 220, 255, 0.90)" }}
                        onClick={() => requestLoadScenario(s)}
                      >
                        Load
                      </button>
                      <button
                        type="button"
                        style={scenarioRenameId === s.id ? { ...PLAYS_ACTION_BTN, border: "1px solid rgba(124, 255, 114, 0.40)", color: "#c4ffbf" } : PLAYS_ACTION_BTN}
                        onClick={() => {
                          if (scenarioRenameId === s.id) {
                            setScenarioRenameId(null);
                          } else {
                            setScenarioRenameId(s.id);
                            setScenarioRenameDraft(s.name);
                          }
                        }}
                      >
                        Ren
                      </button>
                      <button
                        type="button"
                        style={PLAYS_ACTION_BTN}
                        onClick={() => onDuplicateScenario(s.id)}
                      >
                        Copy
                      </button>
                      <button
                        type="button"
                        style={{ ...PLAYS_ACTION_BTN, color: "rgba(255, 160, 160, 0.88)" }}
                        onClick={() => onDeleteScenario(s)}
                      >
                        Del
                      </button>
                    </div>
                    {scenarioRenameId === s.id ? (
                      <div style={PLAYS_ROW_STYLE}>
                        <input
                          style={PLAYS_INPUT_STYLE}
                          type="text"
                          value={scenarioRenameDraft}
                          maxLength={40}
                          autoFocus
                          onChange={(e) => setScenarioRenameDraft(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === "Enter") { onRenameScenario(s.id, scenarioRenameDraft); setScenarioRenameId(null); }
                            else if (e.key === "Escape") { setScenarioRenameId(null); }
                          }}
                        />
                        <button
                          type="button"
                          style={{ ...PLAYS_ACTION_BTN, border: "1px solid rgba(124, 255, 114, 0.34)", color: "#c4ffbf" }}
                          onClick={() => { onRenameScenario(s.id, scenarioRenameDraft); setScenarioRenameId(null); }}
                        >
                          OK
                        </button>
                        <button
                          type="button"
                          style={PLAYS_ACTION_BTN}
                          onClick={() => setScenarioRenameId(null)}
                        >
                          ✕
                        </button>
                      </div>
                    ) : null}
                  </div>
                ))}
              </>
            ) : (
              <span style={{ fontSize: "10px", color: "rgba(180, 210, 255, 0.38)", fontFamily: "Inter, system-ui, sans-serif", padding: "4px 2px" }}>
                {isScenarioStoreUnreadable() ? UNREADABLE_PLAYS_MESSAGE : "No saved plays yet. Build a play and tap Save."}
              </span>
            )}

            {/* ── Share & Record output actions ──
                Two consolidated output actions, replacing the standalone
                top-right image-share button that used to float over the
                board. Share Image reuses the exact same imageShareOpen
                state / ShareSheet instance that button used to trigger
                (see the ShareSheet render near the top of this component —
                unchanged). Record Video reuses the exact same canRecord/
                setRecordPhase("panel") trigger this button already had;
                only its label changed, to match "RECORD VIDEO" below. */}
            <div style={{ height: "1px", background: "rgba(180, 210, 255, 0.08)", margin: "4px 0 2px" }} />

            {(recordPhase === "idle" || recordPhase === "done") ? (
              <div style={{ display: "flex", gap: "4px" }}>
                <button
                  type="button"
                  style={{ ...PLAYS_ACTION_BTN, border: "1px solid rgba(100, 160, 255, 0.45)", color: "rgba(180, 222, 255, 0.96)", flex: 1, justifyContent: "center", height: "30px" }}
                  onClick={() => setImageShareOpen(true)}
                  aria-label="Share board image"
                >
                  🖼 Share Image
                </button>
                <button
                  type="button"
                  style={{ ...PLAYS_ACTION_BTN, border: "1px solid rgba(255, 80, 80, 0.38)", color: "rgba(255, 190, 190, 0.95)", flex: 1, justifyContent: "center", height: "30px" }}
                  onClick={() => {
                    if (!canRecord()) {
                      setConfirmSheet({
                        variant: "alert",
                        message: "Recording is not supported in this browser.\n\niPhone: use Screen Recording from Control Centre.\nAndroid: use Chrome for full recording support.",
                        confirmLabel: "OK",
                        onConfirm: () => setConfirmSheet(null),
                        onCancel: () => setConfirmSheet(null),
                      });
                      return;
                    }
                    setRecordPhase("panel");
                  }}
                >
                  🎥 Record Video
                </button>
              </div>
            ) : null}

            {recordPhase === "panel" ? (
              <div style={{ display: "grid", gap: "4px" }}>
                <span style={{ fontSize: "8px", color: "rgba(180, 210, 255, 0.45)", fontFamily: "Inter, system-ui, sans-serif" }}>Record the board. Stop when finished — auto-stops at 10 min.</span>
                <div style={{ display: "flex", gap: "4px", flexWrap: "wrap" }}>
                  <button
                    type="button"
                    style={{ ...PLAYS_ACTION_BTN, border: "1px solid rgba(255, 80, 80, 0.50)", color: "rgba(255, 190, 190, 0.95)", flex: 1 }}
                    onClick={startCountdown}
                  >
                    🎥 Record
                  </button>
                  <button
                    type="button"
                    style={{ ...PLAYS_ACTION_BTN, border: "1px solid rgba(180, 120, 255, 0.55)", color: "rgba(220, 190, 255, 0.95)", flex: 1 }}
                    onClick={() => { void startCountdownWithVoice(); }}
                  >
                    🎙 Voice Record
                  </button>
                  <button
                    type="button"
                    style={{ ...PLAYS_ACTION_BTN, color: "rgba(180, 210, 255, 0.55)" }}
                    onClick={dismissRecord}
                  >
                    ✕
                  </button>
                </div>
                {micStatus === "denied" ? (
                  <span style={{ fontSize: "8px", color: "rgba(255, 180, 100, 0.85)", fontFamily: "Inter, system-ui, sans-serif", padding: "1px 0" }}>
                    Mic access denied — recording silently
                  </span>
                ) : null}
                {micStatus === "unavailable" ? (
                  <span style={{ fontSize: "8px", color: "rgba(255, 180, 100, 0.85)", fontFamily: "Inter, system-ui, sans-serif", padding: "1px 0" }}>
                    Microphone not available — recording silently
                  </span>
                ) : null}
              </div>
            ) : null}

            {/* Clip ready indicator */}
            {recordBlob ? (
              <div style={{ display: "flex", gap: "6px", alignItems: "center", padding: "2px 0" }}>
                <span style={{ fontSize: "9px", color: "rgba(160, 255, 160, 0.72)", fontFamily: "Inter, system-ui, sans-serif" }}>
                  ✓ {recordHasAudio ? "Voice clip ready" : "Clip ready"}
                </span>
              </div>
            ) : null}
          </div>
        ) : null}

        {/* Player Action Sheet — tap-player bottom sheet (additive, TOOLS remains fallback) */}
        {playerSheetId != null && !modeIsPlaybackLocked && menuMode !== "route" && menuMode !== "draw" ? (() => {
          const sheetNum = tokenNumberById[playerSheetId] ?? 0;
          const sheetHasBall = ballCarrierId === playerSheetId;
          const sheetRoute = routes.find((r) => r.playerId === playerSheetId) ?? null;
          const sheetMeta = shellRef.current?.getRouteMeta(playerSheetId) ?? null;
          const sheetPassEvents = passEvents.filter((p) => p.fromPlayerId === playerSheetId);
          const sheetShotEvents = shotEvents.filter((s) => s.shooterId === playerSheetId);
          return (
            <PlayerActionSheet
              playerId={playerSheetId}
              playerNumber={sheetNum}
              hasBall={sheetHasBall}
              hasRoute={sheetRoute != null}
              routeMeta={sheetMeta}
              routes={routes}
              passEventsFromPlayer={sheetPassEvents}
              shotEventsFromPlayer={sheetShotEvents}
              tokenNumberById={tokenNumberById}
              awayTokenIds={awayTokenIds}
              sport={activeSetupSport}
              onClose={() => setPlayerSheetId(null)}
              onGiveBall={() => {
                shellRef.current?.giveBall(playerSheetId);
                setPlayerSheetId(null);
              }}
              onDrawRun={() => {
                shellRef.current?.setSelectedToken(playerSheetId);
                sheetDrawRunPlayerIdRef.current = playerSheetId;
                setMenuMode("route");
                setPlayerSheetId(null);
              }}
              onSetRunDelay={(delayMs) => {
                shellRef.current?.setRouteMeta(playerSheetId, { delayMs, triggeredBy: undefined });
              }}
              onSetRunTrigger={(triggeredById) => {
                shellRef.current?.setRouteMeta(playerSheetId, {
                  triggeredBy: triggeredById ?? undefined,
                  delayMs: undefined,
                });
              }}
              onSetRunConcept={(concept) => {
                shellRef.current?.setRouteMeta(playerSheetId, { concept: concept ?? undefined });
              }}
              onAddPass={(toId, timing) => {
                const shell = shellRef.current;
                if (!shell) return;
                shell.addPassEvent({
                  id: `pass-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
                  fromPlayerId: playerSheetId,
                  toPlayerId: toId,
                  ...(timing.triggeredBy != null
                    ? { triggeredBy: timing.triggeredBy }
                    : { delayMs: timing.delayMs ?? 0 }),
                });
              }}
              onRemovePass={(id) => {
                shellRef.current?.removePassEvent(id);
              }}
              onBallChoice={(ballType) => {
                const shell = shellRef.current;
                if (!shell) return;
                shell.placeBall(ballType);
                shell.giveBall(playerSheetId);
              }}
              onFreeBall={() => {
                shellRef.current?.freeBall();
                setPlayerSheetId(null);
              }}
              onEditRun={() => {
                enterEditRun(playerSheetId);
                setPlayerSheetId(null);
              }}
              onResetRun={() => {
                const shell = shellRef.current;
                if (!shell) return;
                shell.setRoutes(shell.getRoutes().filter((r) => r.playerId !== playerSheetId));
                setPlayerSheetId(null);
              }}
              onAddShot={(delayMs) => {
                const shell = shellRef.current;
                if (!shell) return;
                const entry: TacticalShotEvent = {
                  id: `shot-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
                  shooterId: playerSheetId,
                  delayMs,
                };
                shell.addShotEvent(entry);
                // No shell onShotEventsChange callback exists, so keep the React
                // shotEvents state in sync manually (matches the retired panel).
                setShotEvents((prev) => [...prev, entry]);
              }}
              onRemoveShot={(id) => {
                setShotEvents((prev) => prev.filter((s) => s.id !== id));
                shellRef.current?.removeShotEvent(id);
              }}
            />
          );
        })() : null}

        {/* Team-kit editor (Our Team / Goalkeeper / Bib-Opposition) now
            renders nested inside the Setup -> Players card itself (see
            playersOpen block above) rather than as a separate floating
            layer here — it replaces the Players row-list in place, per the
            PR2B revision-3 "Setup -> Players -> Kit -> Back" nesting
            request. Nothing left to render at this level. */}

        {confirmSheet && <ConfirmSheet {...confirmSheet} />}
      </div>
    </OrientationGate>
  );
}
