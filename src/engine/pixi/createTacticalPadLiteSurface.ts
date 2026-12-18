import { Application, Container, Graphics, Sprite, Text, Texture } from "pixi.js";

import { createWorldViewport } from "./createWorldViewport";
import { quarterTurnRadians } from "./orientation";
import { nextPhaseCursor, PHASE_CURSOR_START, type PhaseCursorEvent } from "./phaseCursor";
import {
  createPremiumPlayerToken,
  PREMIUM_TOKEN_DRAG_SCALE,
  PREMIUM_TOKEN_DRAG_SHADOW_ALPHA,
  PREMIUM_TOKEN_IDLE_SCALE,
  PREMIUM_TOKEN_IDLE_SHADOW_ALPHA,
  type PremiumPlayerTokenColor,
} from "./createPremiumPlayerToken";
import { FULL_VISION_PATTERNS, type PlayerKitPattern } from "../../components/player-kit/playerKitPatterns";
import {
  resolvePlayerTokenRenderer,
  sanitizePlayerTokenStyle,
  type PlayerTokenStyle,
} from "./playerTokenRenderer";
import { UNDER_PILL_NORMAL_SHRINK } from "./createNamePillPlayerToken";
import {
  createTacticalPitchVisualRoot,
  type TacticalPitchTheme,
} from "../../tactical-lite/pixi/renderTacticalPitch";
import { type PitchSport } from "../../core/pitch/pitch-config";
import {
  NORMALIZED_MAX,
  NORMALIZED_MIN,
  type NormalizedPoint,
} from "../shared/normalization";
import { createTacticalDrawingController } from "../../features/quickboard/drawing/tacticalDrawingController";
import { isMovementArrowDrawing } from "../../features/quickboard/drawing/movementArrowKinds";
import { drawGaaGoalItem, gaaGoalOuterRadius } from "./gaaGoalItemGraphic";
import {
  isPracticeAreaEditorToggleTap,
  practiceAreaEditorOpenAfterSelection,
} from "../../features/quickboard/drawing/practiceAreaEditorToggle";
import type { RecordingWatermarkSpec } from "../../features/quickboard/export/recordingWatermark";
import {
  PRACTICE_AREA_EDGE_TOUCH_PX,
  PRACTICE_AREA_HANDLE_TOUCH_PX,
  PRACTICE_AREA_SNAP_PX,
  duplicatePracticeRect,
  findPracticeAreaAt,
  findPracticeRectCornerAt,
  isPointOnPracticeRect,
  practiceRectCorners,
  practiceRectFromPoints,
  practiceRectToPoints,
  resizePracticeRectCorner,
  snapResizedPracticeRect,
  snapTranslatedPracticeRect,
  translatePracticeRect,
  type PracticeRect,
  type PracticeRectCorner,
  type PracticeSnapTolerance,
} from "../../features/quickboard/drawing/practiceAreaGeometry";
import {
  ANGLED_ZONE_EDGE_TOUCH_PX,
  ANGLED_ZONE_HANDLE_TOUCH_PX,
  findAngledZoneAt,
  findAngledZoneCornerAt,
  isPointInAngledZone,
  isPointOnAngledZone,
  moveAngledZoneCorner,
  sameAngledZoneCorners,
  translateAngledZone,
} from "../../features/quickboard/drawing/angledZoneGeometry";
import {
  angledZoneEditorOpenAfterSelection,
  angledZonePressIsInteriorTap,
  isAngledZoneEditorToggleTap,
  resolveAngledToolPendingPress,
} from "../../features/quickboard/drawing/angledZoneEditorToggle";
import {
  drawingToolToWhiteboardTool,
  sanitizeDrawingSnapshot,
  sanitizeDrawingTool,
  type AngledZoneFillStyle,
  type TacticalDrawingRecord,
  type TacticalDrawingSnapshot,
  type WhiteboardDrawTool,
} from "../../features/quickboard/drawing/tacticalDrawingTypes";
import { type RoutePoint } from "./movement/basicRouteFollow";
import {
  computeSharedDelta,
  orderMembersForGuide,
  type ShapePoint,
} from "./shapeLockTranslation";
import { computeChainTetherSegments, tensionToWidthScale } from "./shapeLinks";
import {
  compileSlatePlaybackTimeline,
  resolveFinalCarryAngles,
  resolveTapPassReceptionAngles,
  sampleSlatePlaybackTimeline,
  type SlatePlaybackTimeline,
} from "./slatePlaybackTimeline";
import {
  resolvePresentedCarryDistance,
  resolvePresentedCarryPoint,
  SLATE_CARRY_OFFSETS_WORLD,
  SLATE_CARRY_RADIUS_WORLD,
  type CarryWorld,
} from "./slateCarryPresentation";
import { resolveVisionV3DiscRadius } from "./createVisionV3PlayerToken";
import {
  createTacticalSlateInitialPlayerSeeds,
  type TacticalSlateDefaultPlayerSeed,
  type TacticalSlateInitialRoster,
} from "./tacticalSlateDefaultPlayers";
import {
  resolveStoredTokenSettings,
  type PlayerTokenSettings,
  type TokenSurfaceKind,
} from "./playerPresentation";
import {
  MINI_TOKEN_SIZE_RATIO,
  isMiniTokenSizeActive,
  playerTokenSizeFlags,
  resolvePlayerTokenSize,
} from "./playerTokenSize";

export type { PitchSport };

/**
 * Shape Lock is an editing-only convenience for Tactical Slate. It is never
 * persisted and never runs during playback. "off" = normal Slate; "select" =
 * tap players to add/remove them from the shape; "active" = dragging any member
 * translates the whole shape by the same delta, preserving spacing.
 */
export type ShapeLockMode = "off" | "select" | "active";

/** Coach-facing cap on how many players can be linked into one shape. */
const SHAPE_LOCK_MAX_MEMBERS = 15;

/**
 * Shape Links is a separate, persisted presentation feature: it renders a
 * thin elastic tether between players the coach has manually animated as one
 * tactical unit (front three, half-back line, midfield screen, ...). Unlike
 * Shape Lock it never moves players, never runs drag math, and is saved with
 * the board. Members are stored in the order the coach selected them, which
 * is also the tether's chain order.
 *
 * Topology is never a mode the coach picks — it's read off how they tapped:
 * `closed` is true only when they re-tapped the first member to close the
 * loop (see handleShapeLinkPlayerTap). An open chain otherwise.
 */
export type ShapeLinkRecord = {
  id: string;
  memberIds: string[];
  visible: boolean;
  closed: boolean;
};
/** Mirrors Shape Lock's cap — a Shape Link can span at most one full team. */
const SHAPE_LINK_MAX_MEMBERS = SHAPE_LOCK_MAX_MEMBERS;

// Same six-pattern union Tactical Sequence uses (Vision V3 is the renderer
// that draws all six; legacy token styles degrade chestDash/gradient to plain
// in playerTokenRenderer.ts).
export type TacticalKitPattern = PlayerKitPattern;
export type TacticalLabelMode = "number" | "initials" | "name";
export type TacticalPlayerTokenStyle = PlayerTokenStyle;
export type TacticalPlayerKitFields = {
  kitBaseColor?: string;
  kitPattern?: TacticalKitPattern;
  kitPatternColor?: string;
  labelMode?: TacticalLabelMode;
  initials?: string;
  name?: string;
};
export type TacticalPlayerKitPatch = Partial<TacticalPlayerKitFields>;
export type TacticalPlayerKitSnapshot = TacticalPlayerKitFields & {
  id: string;
  number: number;
  team: "BLUE" | "RED";
};

type TacticalPlayer = TacticalPlayerKitFields & {
  id: string;
  number: number;
  team: "BLUE" | "RED";
  teamColor: WhiteboardTokenColor;
  current: NormalizedPoint;
  token: Container;
  tokenShadow: Graphics;
  dragScaleTarget: number;
  dragShadowAlphaTarget: number;
};

export type WhiteboardTokenColor = PremiumPlayerTokenColor;
export type FlowItemType =
  | "cone"
  | "discCone"
  | "pole"
  | "miniGoal"
  | "gaaGoal"
  | "mannequin"
  | "ladder"
  | "hurdle"
  | "tackleBag"
  | "footballSmall"
  | "football"
  | "footballLarge"
  | "sliotarSmall"
  | "sliotar"
  | "sliotarLarge"
  | "rugbyBall";
export type ItemMode = "edit" | "locked";

/** See TacticalPadLiteSurface.getExperimentalRenderTargets (experimental Goal View only). */
export type TacticalPadLiteExperimentalRenderTargets = {
  app: Application;
  world: Container;
  playersLayer: Container;
  ballLayer: Container;
  itemsLayer: Container;
  /** The equipment type a child of itemsLayer/ballLayer draws, or null. */
  getItemTypeForNode: (node: Container) => FlowItemType | null;
};
/**
 * Read-only description of one player as the board currently shows it — for
 * presentation layers (Tactical Player). Never a second source of truth: every
 * field is derived on demand from the surface's own player/kit/label state.
 */
export type TacticalPlayerView = {
  id: string;
  number: number;
  team: "BLUE" | "RED";
  /** Goalkeeper kit override applies (number 1) — Slate's own rule. */
  isGoalkeeper: boolean;
  /** The label Slate draws on the token (number, initials or name). */
  label: string;
  /** Effective kit, after the goalkeeper override. Colour names are Slate's KIT_COLOR_NAMES. */
  kitBaseColor: string;
  kitBaseColorNumeric: number;
  kitPattern: TacticalKitPattern;
  kitPatternColor: string;
  kitPatternColorNumeric: number;
  /** Token position in world units (the same space as the layer nodes) — reflects drags and playback. */
  worldX: number;
  worldY: number;
  visible: boolean;
};

/** Read-only description of one ball item as the board currently shows it. */
export type TacticalBallView = {
  id: string;
  type: FlowItemType;
  worldX: number;
  worldY: number;
  /** Item scale (1 = default size). */
  scale: number;
  /** Ball radius in world units at scale 1, or null if unknown. */
  radiusWorld: number | null;
  attachedPlayerId: string | null;
  isFree: boolean;
  visible: boolean;
};

export type TacticalItem = {
  id: string;
  type: FlowItemType;
  x: number;
  y: number;
  rotation?: number;
  scale?: number;
};

export type TacticalBoardState = {
  version: number;
  players: unknown[];
  items: unknown[];
  drawings: unknown[];
  phases: unknown[];
  movementPaths: unknown[];
  routes?: unknown;
  kits?: unknown;
  teamKits?: unknown;
  teamState?: unknown;
  viewport?: unknown;
  startSnapshot?: unknown;
  drawTool?: unknown;
  drawColor?: unknown;
  itemMode?: unknown;
  /** Data URL of the uploaded board background image (PR #210), or null/absent for the default pitch. */
  backgroundImage?: string | null;
  /** Shape Links (Tactical Slate presentation feature). Persisted, unlike Shape Lock. */
  shapeLinks?: unknown;
  shapeLinksVisible?: unknown;
  /** Player-token size — written when tokenSettingsSurface is set. */
  playerPresentation?: unknown;
  /** Player-token style — written when tokenSettingsSurface is set. */
  playerTokenStyle?: unknown;
};

/** The selected Training Practice Area, as the page's contextual bar needs it. */
export type PracticeAreaSelection = {
  id: string;
  color: number;
  isDeadZone: boolean;
  /** The area's on-screen box (viewport CSS px), so the page can place its bar clear of it. */
  screenBounds: { left: number; top: number; right: number; bottom: number } | null;
  /**
   * Selection-first editing: the property toolbar is open only after a
   * deliberate tap on the already-selected area (and closes on the next one).
   */
  editorOpen: boolean;
};

/** The Angled Zone being edited (corner handles shown), as the page's Done bar needs it. */
export type AngledZoneEditState = {
  id: string;
  /** The zone's on-screen box (viewport CSS px), so the page can place its bar clear of the handles. */
  screenBounds: { left: number; top: number; right: number; bottom: number } | null;
  /** True when Undo can revert a completed corner drag / move of this zone. */
  canUndo: boolean;
  /** The zone's appearance: the normal fill, or hatched. */
  fillStyle: AngledZoneFillStyle;
  /**
   * Selection-first editing: the appearance toolbar is open only after a
   * stationary tap inside the zone (and closes on the next one, or on a tap
   * outside). Corner handles alone are shown otherwise.
   */
  editorOpen: boolean;
  /** Corner handle centres on screen (viewport CSS px), so the toolbar can stay clear of them. */
  handleScreenPoints: Array<{ x: number; y: number }>;
};

export type TacticalPadLiteSurface = {
  setStart: () => void;
  addPhase: () => void;
  undoPhase: () => void;
  /**
   * Instantly restores the board to a saved phase's positions (no animation,
   * no change to the phases array). index is 0-based into the phases list —
   * out-of-range indices are ignored. Independent of Play: this never touches
   * playbackPath/isPlaying beyond stopping any animation already in flight so
   * the jump isn't immediately overwritten by its next tick.
   */
  goToPhase: (index: number) => void;
  newBoard: () => void;
  play: () => void;
  pausePlayback: () => void;
  resumePlayback: () => void;
  setPlaybackSpeedMultiplier: (multiplier: number) => void;
  setPossessionPassMode: (enabled: boolean) => void;
  freeBall: () => void;
  /**
   * Free Multi-Ball: removes exactly one item (ball or otherwise) by stable
   * id. For a ball item, also prunes its id from startPositions.football and
   * every phases[].football entry, so it cannot resurrect via phase
   * navigation, playback, or save/reopen. No-op if the id doesn't exist, or
   * during playback (matches the other item-mutating actions' guard).
   */
  deleteTacticalItemById: (id: string) => void;
  addTacticalPlayer: (team?: "BLUE" | "RED") => void;
  removeTacticalPlayer: (team?: "BLUE" | "RED") => void;
  getTacticalPlayer: (playerId: string) => TacticalPlayerKitSnapshot | null;
  patchTacticalPlayer: (playerId: string, patch: TacticalPlayerKitPatch) => void;
  setItems: (items: TacticalItem[]) => void;
  setItemMode: (mode: ItemMode) => void;
  /**
   * Free Draw authoring: draw one curved movement for a player (press on
   * them, drag a curve, release) directly into the Phase engine's
   * player.path, consumed by playback.
   */
  setFreeDrawCaptureMode: (enabled: boolean) => void;
  reset: () => void;
  reflow: () => void;
  /**
   * Sets the board orientation as a quarter-turn count consumed by the merged
   * orientation-aware mapper. 0 = landscape (unchanged). 1/3 = portrait
   * (end-line) views. Purely presentational: world coordinates, saves, undo and
   * formations are unaffected. Player tokens counter-rotate so numbers/labels
   * stay upright.
   */
  setOrientation: (quarterTurns: number) => void;
  /**
   * EXPERIMENTAL — consumed only by the flag-gated Goal View experiment
   * (src/experimental/goal-view). Read-only access to the Pixi application and
   * layer containers so the presentation lens can re-project the finished
   * board; nothing about the surface's own rendering or state changes because
   * it exists.
   */
  getExperimentalRenderTargets: () => TacticalPadLiteExperimentalRenderTargets;
  /**
   * Read-only live view of every player (see TacticalPlayerView). Re-read it
   * every frame: tokens are replaced when a kit/label/style changes, so node
   * identity is not stable — the id is.
   */
  getPlayerViews: () => TacticalPlayerView[];
  /** Read-only live view of every ball item (see TacticalBallView). */
  getBallViews: () => TacticalBallView[];
  /**
   * Presentation only: false hides movement-arrow drawings (see
   * movementArrowKinds.ts). Never touches the stored drawings, the saved
   * board, undo history, playback or routes. Default true; not persisted.
   */
  setMovementArrowsVisible: (visible: boolean) => void;
  getMovementArrowsVisible: () => boolean;
  setWhiteboardTeamConfig: (config: {
    counts: { blue: number; red: number };
    colors: { blue: WhiteboardTokenColor; red: WhiteboardTokenColor };
  }) => void;
  setTacticalTokenStyle: (style: TacticalPlayerTokenStyle) => void;
  setCompactPlayerTokens: (enabled: boolean) => void;
  /**
   * Mini size (see playerTokenSize.ts), for every style. Only drawn while
   * Compact is on.
   */
  setMiniPlayerTokens: (enabled: boolean) => void;
  /** Training Practice Areas (practiceAreas option only): act on the selected area. */
  setPracticeAreaColor: (color: number) => void;
  setPracticeAreaDeadZone: (isDeadZone: boolean) => void;
  duplicatePracticeArea: () => void;
  deletePracticeArea: () => void;
  clearPracticeAreaSelection: () => void;
  /**
   * Clip recording: while suspended no Practice Area can be selected, and
   * suspending clears any selection, so handles never reach a recorded frame.
   * Resuming does not restore the previous selection.
   */
  setPracticeAreaEditingSuspended: (suspended: boolean) => void;
  /** Angled Zone: leaves edit mode (hides the handles). The Done control. */
  finishAngledZoneEdit: () => void;
  /** Angled Zone: reverts the edited zone's latest corner drag / move (one step; never deletes it). */
  undoAngledZoneEdit: () => void;
  /** Angled Zone: sets the edited zone's fill (Normal / Hatched). Appearance only — not a geometry undo step. */
  setAngledZoneFillStyle: (fillStyle: AngledZoneFillStyle) => void;
  /**
   * While suspended (clip recording, Full View, Goal View) no Angled Zone can
   * be edited, and suspending ends any edit, so handles never reach a
   * recorded or presented frame.
   */
  setAngledZoneEditingSuspended: (suspended: boolean) => void;
  setWhiteboardDrawTool: (tool: WhiteboardDrawTool) => void;
  setWhiteboardDrawColor: (color: number) => void;
  eraseWhiteboardPenStroke: () => void;
  undoWhiteboardStroke: () => void;
  clearWhiteboardStrokes: () => void;
  setBackgroundImage: (dataUrl: string | null) => void;
  /**
   * Clip recording: draws the PáircVision watermark into the canvas (top of
   * the stage, screen space) so the recorded stream carries it; null removes
   * it. Never included in exportImageCanvas (PNG adds its own watermark).
   */
  setRecordingWatermark: (spec: RecordingWatermarkSpec | null) => void;
  exportBoardState: () => TacticalBoardState;
  importBoardState: (state: TacticalBoardState) => boolean;
  exportImageCanvas: () => HTMLCanvasElement | null;
  getCanvas: () => HTMLCanvasElement | null;
  /** Shape Lock (Tactical Slate editing convenience). Transient, never persisted. */
  setShapeLockMode: (mode: ShapeLockMode) => void;
  getShapeLockState: () => { mode: ShapeLockMode; memberIds: string[] };
  /** True if any player has a committed Free Draw path. Read-only query, no side effects. */
  hasFreeDrawContent: () => boolean;
  /** Shape Links (Tactical Slate presentation feature). Persisted with the board. */
  setShapeLinkSelectMode: (enabled: boolean) => void;
  createShapeLinkFromSelection: () => void;
  deleteShapeLink: (shapeLinkId: string) => void;
  setShapeLinksVisible: (visible: boolean) => void;
  getShapeLinksState: () => ShapeLinksState;
  /**
   * Ends any in-progress gesture (drag, drawing draft, Draw Route draft)
   * exactly as Play/goToPhase already do. Changes no tool, mode or phase.
   */
  cancelActiveInteraction: () => void;
  destroy: () => void;
};

type TacticalPadLiteSurfaceOptions = {
  onPhaseCountChange?: (count: number) => void;
  /**
   * Read-only phase cursor (see ./phaseCursor): the last applied phase
   * position — PHASE_CURSOR_START (-1) for Start, otherwise a 0-based phase
   * index. Reported for presentation (Full View); never drives the engine.
   */
  onPhaseCursorChange?: (cursor: number) => void;
  onPlaybackStateChange?: (state: { isPlaying: boolean; isPaused: boolean }) => void;
  /** Defaults to "gaelic" — the public Tactical Slate never passes this. */
  sport?: PitchSport;
  surfaceVariant?: "tactical" | "whiteboard";
  /**
   * Visual pitch surface only (turf / markings / goals) — never behaviour.
   * Omitted, it resolves exactly as before: "whiteboard" for the legacy
   * surfaceVariant, otherwise "default" (the public Gaelic Pitch).
   */
  pitchTheme?: TacticalPitchTheme;
  whiteboardTeamCounts?: {
    blue: number;
    red: number;
  };
  whiteboardTeamColors?: {
    blue: WhiteboardTokenColor;
    red: WhiteboardTokenColor;
  };
  whiteboardDrawColor?: number;
  tacticalTokenStyle?: TacticalPlayerTokenStyle;
  compactPlayerTokens?: boolean;
  /** Mini size at creation (see setMiniPlayerTokens). Default off. */
  miniPlayerTokens?: boolean;
  /**
   * The board's surface, for its player-token style and size: when set, they
   * are exported with the board and re-applied on import, with older boards
   * read through resolveStoredTokenSettings (that surface's defaults, legacy
   * Practice as Bib Token at Compact). Unset — the legacy Whiteboard mode —
   * the exported board state is exactly as before and an import never
   * touches style or size.
   */
  tokenSettingsSurface?: TokenSurfaceKind;
  /** Fires after an import applied a board's style and size (tokenSettingsSurface only). */
  onPlayerTokenSettingsChange?: (settings: PlayerTokenSettings) => void;
  /** Roster for a brand-new board / an imported board with no players. Default "formation". */
  initialRoster?: TacticalSlateInitialRoster;
  /**
   * Training only: rectangle zones are Practice Areas — transparent outlines
   * (or Dead Zones) that stay fully visible during playback and can be
   * selected, moved, resized, duplicated, recoloured and deleted in Move
   * mode. Off (Pitch, Whiteboard, Rugby): drawings behave exactly as before.
   */
  practiceAreas?: boolean;
  /** Fires whenever the selected Practice Area changes, or its colour/style does (practiceAreas only). */
  onPracticeAreaSelectionChange?: (selection: PracticeAreaSelection | null) => void;
  /** Fires when an Angled Zone enters / leaves edit mode, or its geometry or undo state changes. */
  onAngledZoneEditChange?: (state: AngledZoneEditState | null) => void;
  onItemMove?: (id: string, x: number, y: number) => void;
  /** Free Multi-Ball: fires whenever the selected TacticalItem changes (ball or otherwise), including selection clearing (null). */
  onSelectedItemChange?: (itemId: string | null) => void;
  onTacticalPlayerDoubleTap?: (payload: { playerId: string; clientX: number; clientY: number }) => void;
  onFreeDrawStateChange?: (state: { isFreeDrawCaptureMode: boolean }) => void;
  onShapeLockChange?: (state: { mode: ShapeLockMode; memberIds: string[] }) => void;
  onShapeLinksChange?: (state: ShapeLinksState) => void;
};

export type ShapeLinkSummary = { id: string; memberCount: number; visible: boolean; closed: boolean };
export type ShapeLinksState = {
  isSelectMode: boolean;
  selectedCount: number;
  /** True once the coach has re-tapped the first member to close the loop. */
  isSelectionClosed: boolean;
  showShapeLinks: boolean;
  links: ShapeLinkSummary[];
};

export type PhaseBallSnapshot = {
  id: string;
  x: number;
  y: number;
  attachedPlayerId: string | null;
  isFree: boolean;
  path?: NormalizedPoint[];
};
/**
 * A player's position within a Phase, plus an optional freehand movement
 * path — mirrors PhaseBallSnapshot's shape so both can share one
 * interpolation function (see interpolatePath). `path` is unused until
 * playback/authoring are migrated in later milestones.
 *
 * `id` is looked up against the live TacticalPlayer.id, the same way
 * PhaseBallSnapshot.id is — never by array position. Positional matching
 * silently breaks the moment a player is removed from the middle of the
 * roster (removeLastTacticalPlayer splices by serial, not always the tail),
 * because startPositions/phases are never reindexed after a live removal.
 */
type PhasePlayerSnapshot = {
  id: string;
  x: number;
  y: number;
  path?: NormalizedPoint[];
};
export type PhaseSnapshot = {
  players: PhasePlayerSnapshot[];
  football: PhaseBallSnapshot[];
};

const WORLD_SIZE = { width: 160, height: 100 } as const;
const PLAYER_RADIUS = 4.1;
const PLAYER_TOUCH_HIT_DIAMETER_PX = 48;
const TACTICAL_PLAYER_VISUAL_SCALE = 0.8;
// Matches Tactical Play's compact/"small" token size factor (movement-board/tokens/token-layer.ts SIZE_FACTOR.small).
const COMPACT_PLAYER_TOKEN_SCALE_FACTOR = 0.75;
const TACTICAL_ITEM_HALF_SIZE = 2.2;
const TACTICAL_ITEM_DRAG_THRESHOLD_PX = 5;
const TACTICAL_ITEM_TOUCH_HIT_DIAMETER_PX = 46;
// Canonical carried-ball offsets — what snapshots store (see slateCarryPresentation.ts).
const ATTACHED_BALL_OFFSETS_WORLD: ReadonlyArray<Readonly<NormalizedPoint>> = SLATE_CARRY_OFFSETS_WORLD;
const BALL_DRAG_DEADZONE_WORLD = 0.18;
const BALL_DRAG_SMOOTHING = 0.4;
const BALL_DRAG_FAST_FOLLOW_DISTANCE_WORLD = 1.6;
// Reused by Free Draw's own capture dedup (appendFreeDrawPoint) and preview
// smoothing (sampleRoutePoints) — Route-era names, still live dependencies.
// Exported so tests can replay the real player Draw Route capture-seed
// decision (see drawRoutePlayerStart.test.ts) against the exact threshold
// production code uses, instead of a hardcoded duplicate.
export const BASIC_ROUTE_MIN_POINT_DISTANCE = 0.9;
/**
 * Authoring-only raw-capture threshold for a free ball's drag-drawn path —
 * deliberately separate from BALL_PATH_MIN_POINT_DISTANCE (imported from
 * routeFollowInterpolation.ts), which also drives the #307 endpoint fix's
 * stale-prefix search radius at playback time. Changing that shared constant
 * to fight touch jitter would silently change playback behaviour too, so
 * this authoring-side value exists instead, in the same neighbourhood as the
 * player route's own BASIC_ROUTE_MIN_POINT_DISTANCE (0.9) rather than the
 * much finer 0.35 ball paths captured before this fix. Safe to retune after
 * device QA — it has no other reader.
 */
export const BALL_PATH_CAPTURE_MIN_DISTANCE = 0.9;
const FREE_DRAW_PREVIEW_COLOR = 0x2dd4bf;
const BASIC_ROUTE_SAMPLE_MIN_POINT_DISTANCE = 0.1;
const BASIC_ROUTE_SAMPLES_PER_SEGMENT = 16;
// Flat Catmull-Rom tension — matches Tactical Play's CATMULL_TENSION in
// src/movement-board/routes/route-sampling.ts. Previously adaptive (lower
// tension at sharper local turns), which preserved finger-drawn wobble too
// faithfully on mobile; flat tension smooths over it the way Tactical Play does.
const DRAW_ROUTE_CATMULL_TENSION = 1;
const WHITEBOARD_DEFAULT_STROKE_COLOR = 0x111111;
const WHITEBOARD_BLUE_START_X = 30;
const WHITEBOARD_RED_START_X = 70;
const DOUBLE_TAP_WINDOW_MS = 300;
const PLAYER_ORIGIN_LINE_COLOR_BY_TEAM: Record<WhiteboardTokenColor, number> = {
  blue: 0x60a5fa,
  red: 0xf87171,
  yellow: 0xfacc15,
  black: 0x94a3b8,
};
// Exported (additive-only, zero Slate behavior change) so Game Timing's
// Vision V3 adapter (createCleanTokenAdapters.ts) can consume the exact same
// canonical numeric values Slate itself always passes as explicit style
// overrides — instead of silently falling back to Vision's own internal
// per-team defaults, which don't match this palette. See PR2B colour-fidelity
// audit: this is the single source of truth both surfaces must render from.
export const KIT_COLOR_NAMES = [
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
export const KIT_COLOR_NUMERIC: Record<(typeof KIT_COLOR_NAMES)[number], number> = {
  navy: 0x1e3a8a,
  blue: 0x2563eb,
  sky: 0x0ea5e9,
  cyan: 0x06b6d4,
  green: 0x16a34a,
  lime: 0x84cc16,
  red: 0xdc2626,
  orange: 0xf97316,
  maroon: 0x7f1d1d,
  purple: 0x7c3aed,
  pink: 0xec4899,
  yellow: 0xfacc15,
  white: 0xffffff,
  grey: 0x6b7280,
  black: 0x111827,
};
type TacticalKitColor = (typeof KIT_COLOR_NAMES)[number];
const GOALKEEPER_KIT_OVERRIDE_BY_TEAM: Record<
  "BLUE" | "RED",
  { baseColor: TacticalKitColor; patternColor: TacticalKitColor }
> = {
  BLUE: {
    baseColor: "black",
    patternColor: "lime",
  },
  RED: {
    baseColor: "navy",
    patternColor: "cyan",
  },
};

type PlayerSeed = {
  id: string;
  number: number;
  team: "BLUE" | "RED";
  color: WhiteboardTokenColor;
  position: NormalizedPoint;
  kitBaseColor?: TacticalKitColor;
  kitPattern?: TacticalKitPattern;
  kitPatternColor?: TacticalKitColor;
};

type PlaybackKind = "default" | "possession-pass";

type PlaybackStartOptions = {
  kind?: PlaybackKind;
  possessionReceiverId?: string | null;
  /** Presented carry sides when the playback starts (tap-to-pass). */
  initialCarryAngleByBallId?: ReadonlyMap<string, number>;
  /** True only for start → saved phases playback, whose segments land on phases. */
  tracksPhaseCursor?: boolean;
};

type TacticalSurfaceItem = TacticalItem & {
  graphic: Graphics;
  selectionGraphic: Graphics;
};

type BallRuntimeState = {
  attachedPlayerId: string | null;
  isFree: boolean;
  path: NormalizedPoint[];
};

type DragPointerState = {
  pointerId: number | null;
  startStagePoint: { x: number; y: number } | null;
  hasCrossedThreshold: boolean;
};

type ActiveDragState =
  | ({
      type: "item";
      itemId: string;
      dragOffset: { x: number; y: number };
      dragOffsetWorld: { x: number; y: number };
      lastAcceptedBallDragWorld: { x: number; y: number } | null;
    } & DragPointerState)
  | ({
      type: "player";
      playerId: string;
    } & DragPointerState)
  | null;

type TacticalBoardPlayerState = TacticalPlayerKitFields & {
  id: string;
  number: number;
  team: "BLUE" | "RED";
  teamColor: WhiteboardTokenColor;
  x: number;
  y: number;
};

type TacticalBoardDrawingSnapshot = TacticalDrawingSnapshot;

type TacticalBoardTeamState = {
  colors: {
    blue: WhiteboardTokenColor;
    red: WhiteboardTokenColor;
  };
  counts: {
    blue: number;
    red: number;
  };
};

type TacticalTeamKitState = {
  primaryColor: TacticalKitColor;
  secondaryColor: TacticalKitColor;
  pattern: TacticalKitPattern;
};

type TacticalBoardTeamKitsState = {
  A: TacticalTeamKitState;
  B: TacticalTeamKitState;
};

const DEFAULT_PLAYBACK_SPEED_MULTIPLIER = 1;
const MIN_PLAYBACK_SPEED_MULTIPLIER = 0.25;
const MAX_PLAYBACK_SPEED_MULTIPLIER = 1.5;

function clampWorld(value: number, max: number): number {
  if (!Number.isFinite(value)) return 0;
  if (value < 0) return 0;
  if (value > max) return max;
  return value;
}

function clampTeamCount(value: number | undefined): number {
  const parsed = Number.isFinite(value) ? Math.floor(value as number) : 1;
  return Math.max(1, Math.min(15, parsed));
}

function sanitizePlaybackSpeedMultiplier(value: number): number {
  if (!Number.isFinite(value)) return DEFAULT_PLAYBACK_SPEED_MULTIPLIER;
  return Math.max(MIN_PLAYBACK_SPEED_MULTIPLIER, Math.min(MAX_PLAYBACK_SPEED_MULTIPLIER, value));
}

function cloneRoutePoint(point: RoutePoint): RoutePoint {
  return { x: point.x, y: point.y };
}

function normalizeSampleRoutePoints(
  points: readonly RoutePoint[],
  minDistance = BASIC_ROUTE_SAMPLE_MIN_POINT_DISTANCE,
): RoutePoint[] {
  const normalized: RoutePoint[] = [];
  for (const point of points) {
    const next = {
      x: clampNormalizedValue(point.x),
      y: clampNormalizedValue(point.y),
    };
    const previous = normalized[normalized.length - 1];
    if (!previous) {
      normalized.push(next);
      continue;
    }
    if (Math.hypot(previous.x - next.x, previous.y - next.y) < Math.max(0, minDistance)) {
      continue;
    }
    normalized.push(next);
  }
  return normalized;
}

function cubicBezierRoutePoint(p0: RoutePoint, c1: RoutePoint, c2: RoutePoint, p3: RoutePoint, t: number): RoutePoint {
  const u = 1 - t;
  const tt = t * t;
  const uu = u * u;
  const uuu = uu * u;
  const ttt = tt * t;
  return {
    x: uuu * p0.x + 3 * uu * t * c1.x + 3 * u * tt * c2.x + ttt * p3.x,
    y: uuu * p0.y + 3 * uu * t * c1.y + 3 * u * tt * c2.y + ttt * p3.y,
  };
}

export function sampleRoutePoints(points: readonly RoutePoint[]): RoutePoint[] {
  const normalized = normalizeSampleRoutePoints(points);
  if (normalized.length <= 2) {
    return normalized.map((point) => cloneRoutePoint(point));
  }
  const sampled: RoutePoint[] = [];
  for (let index = 0; index < normalized.length - 1; index += 1) {
    const p0 = normalized[Math.max(0, index - 1)]!;
    const p1 = normalized[index]!;
    const p2 = normalized[index + 1]!;
    const p3 = normalized[Math.min(normalized.length - 1, index + 2)]!;
    const c1: RoutePoint = {
      x: p1.x + ((p2.x - p0.x) / 6) * DRAW_ROUTE_CATMULL_TENSION,
      y: p1.y + ((p2.y - p0.y) / 6) * DRAW_ROUTE_CATMULL_TENSION,
    };
    const c2: RoutePoint = {
      x: p2.x - ((p3.x - p1.x) / 6) * DRAW_ROUTE_CATMULL_TENSION,
      y: p2.y - ((p3.y - p1.y) / 6) * DRAW_ROUTE_CATMULL_TENSION,
    };
    const sampleStart = index === 0 ? 0 : 1;
    for (let sample = sampleStart; sample <= BASIC_ROUTE_SAMPLES_PER_SEGMENT; sample += 1) {
      const t = sample / BASIC_ROUTE_SAMPLES_PER_SEGMENT;
      sampled.push(cubicBezierRoutePoint(p1, c1, c2, p2, t));
    }
  }
  return normalizeSampleRoutePoints(sampled);
}

function sanitizeKitColor(value: string | undefined): TacticalKitColor | undefined {
  if (typeof value !== "string") return undefined;
  const normalized = value.trim().toLowerCase();
  if ((KIT_COLOR_NAMES as readonly string[]).includes(normalized)) {
    return normalized as TacticalKitColor;
  }
  return undefined;
}

export function sanitizeKitPattern(value: TacticalKitPattern | undefined): TacticalKitPattern | undefined {
  if (!value) return undefined;
  return (FULL_VISION_PATTERNS as readonly string[]).includes(value) ? value : undefined;
}

function sanitizeLabelMode(value: TacticalLabelMode | undefined): TacticalLabelMode | undefined {
  if (value === "number" || value === "initials" || value === "name") return value;
  return undefined;
}

export function sanitizeInitials(value: string | undefined): string | undefined {
  if (typeof value !== "string") return undefined;
  const sanitized = value.toUpperCase().replace(/[^A-Z]/g, "").slice(0, 3);
  return sanitized.length > 0 ? sanitized : undefined;
}

export function sanitizeName(value: string | undefined): string | undefined {
  if (typeof value !== "string") return undefined;
  const sanitized = value.replace(/[^A-Za-z' -.]/g, "").replace(/\s+/g, " ").trim().slice(0, 20);
  return sanitized.length > 0 ? sanitized : undefined;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value != null && typeof value === "object" && !Array.isArray(value);
}

function sanitizeWhiteboardTokenColor(value: unknown): WhiteboardTokenColor | null {
  if (value === "blue" || value === "red" || value === "yellow" || value === "black") {
    return value;
  }
  return null;
}

function sanitizeTeam(value: unknown): "BLUE" | "RED" | null {
  if (value === "BLUE" || value === "RED") return value;
  return null;
}

function sanitizeNormalizedPoint(point: unknown): NormalizedPoint | null {
  if (!isRecord(point)) return null;
  const x = typeof point.x === "number" && Number.isFinite(point.x) ? clampNormalizedValue(point.x) : null;
  const y = typeof point.y === "number" && Number.isFinite(point.y) ? clampNormalizedValue(point.y) : null;
  if (x == null || y == null) return null;
  return { x, y };
}

function sanitizePointPath(input: unknown): NormalizedPoint[] {
  if (!Array.isArray(input)) return [];
  return input
    .map((entry) => sanitizeNormalizedPoint(entry))
    .filter((entry): entry is NormalizedPoint => entry != null);
}

function sanitizeSnapshotFootball(input: unknown): PhaseBallSnapshot[] {
  if (!Array.isArray(input)) return [];
  return input
    .map((entry) => {
      if (!isRecord(entry)) return null;
      const id = typeof entry.id === "string" ? entry.id.trim() : "";
      if (!id) return null;
      const x = typeof entry.x === "number" && Number.isFinite(entry.x) ? clampNormalizedValue(entry.x) : null;
      const y = typeof entry.y === "number" && Number.isFinite(entry.y) ? clampNormalizedValue(entry.y) : null;
      if (x == null || y == null) return null;
      const attachedPlayerId =
        typeof entry.attachedPlayerId === "string" && entry.attachedPlayerId.trim().length > 0
          ? entry.attachedPlayerId.trim()
          : null;
      const isFree = typeof entry.isFree === "boolean" ? entry.isFree : attachedPlayerId == null;
      const path = isFree ? sanitizePointPath(entry.path) : [];
      return {
        id,
        x,
        y,
        attachedPlayerId: isFree ? null : attachedPlayerId,
        isFree,
        ...(isFree && path.length > 0 ? { path } : {}),
      };
    })
    .filter((entry): entry is PhaseBallSnapshot => entry != null);
}

/**
 * `fallbackId` covers boards saved before player snapshots carried an id
 * (Phase Engine Identity migration): those entries are purely positional, so
 * the caller supplies the id the live roster had at that same position at
 * save time (see sanitizePhaseSnapshot / importBoardState). Once a snapshot
 * has been round-tripped through this once, every entry carries its own id
 * and the fallback is never needed again.
 */
function sanitizePhasePlayerSnapshot(input: unknown, fallbackId: string | null): PhasePlayerSnapshot | null {
  const point = sanitizeNormalizedPoint(input);
  if (!point) return null;
  const rawId = isRecord(input) && typeof input.id === "string" ? input.id.trim() : "";
  const id = rawId.length > 0 ? rawId : fallbackId;
  if (!id) return null;
  const path = isRecord(input) ? sanitizePointPath(input.path) : [];
  return {
    id,
    x: point.x,
    y: point.y,
    ...(path.length > 0 ? { path } : {}),
  };
}

function sanitizePhaseSnapshot(input: unknown, legacyFallbackIdsByIndex: readonly string[] = []): PhaseSnapshot | null {
  if (!isRecord(input)) return null;
  const players = Array.isArray(input.players)
    ? input.players
        .map((entry, index) => sanitizePhasePlayerSnapshot(entry, legacyFallbackIdsByIndex[index] ?? null))
        .filter((entry): entry is PhasePlayerSnapshot => entry != null)
    : [];
  const football = sanitizeSnapshotFootball(input.football);
  return {
    players,
    football,
  };
}

function sanitizeBoardDrawingSnapshot(
  input: unknown,
  drawingMapper: Pick<ReturnType<typeof createWorldViewport>, "worldToNormalized">,
): TacticalBoardDrawingSnapshot | null {
  return sanitizeDrawingSnapshot(input, drawingMapper);
}

function sanitizeBoardPlayerState(input: unknown): TacticalBoardPlayerState | null {
  if (!isRecord(input)) return null;
  const id = typeof input.id === "string" ? input.id.trim() : "";
  if (id.length <= 0) return null;
  const team = sanitizeTeam(input.team);
  const teamColor = sanitizeWhiteboardTokenColor(input.teamColor);
  if (!team || !teamColor) return null;
  const number =
    typeof input.number === "number" && Number.isFinite(input.number)
      ? Math.max(1, Math.floor(input.number))
      : 1;
  const normalizedPoint = sanitizeNormalizedPoint({ x: input.x, y: input.y });
  if (!normalizedPoint) return null;
  return {
    id,
    number,
    team,
    teamColor,
    x: normalizedPoint.x,
    y: normalizedPoint.y,
    kitBaseColor: sanitizeKitColor(typeof input.kitBaseColor === "string" ? input.kitBaseColor : undefined),
    kitPattern: sanitizeKitPattern((input.kitPattern as TacticalKitPattern | undefined) ?? undefined),
    kitPatternColor: sanitizeKitColor(typeof input.kitPatternColor === "string" ? input.kitPatternColor : undefined),
    labelMode: sanitizeLabelMode((input.labelMode as TacticalLabelMode | undefined) ?? undefined),
    initials: sanitizeInitials(typeof input.initials === "string" ? input.initials : undefined),
    name: sanitizeName(typeof input.name === "string" ? input.name : undefined),
  };
}

export function sanitizeTacticalItemCandidate(input: unknown): TacticalItem | null {
  if (!isRecord(input)) return null;
  const id = typeof input.id === "string" ? input.id.trim() : "";
  if (id.length <= 0) return null;
  const type = input.type;
  if (
    type !== "cone" &&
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
    type !== "rugbyBall"
  ) {
    return null;
  }
  const x = typeof input.x === "number" && Number.isFinite(input.x) ? input.x : null;
  const y = typeof input.y === "number" && Number.isFinite(input.y) ? input.y : null;
  if (x == null || y == null) return null;
  return normalizeTacticalItem({
    id,
    type,
    x,
    y,
    rotation: typeof input.rotation === "number" ? input.rotation : undefined,
    scale: typeof input.scale === "number" ? input.scale : undefined,
  });
}

// Structural validation only — membership is not checked against the live
// roster here (it isn't rebuilt yet at parse time). importBoardState() drops
// any memberId that no longer resolves to a player once the new roster
// exists.
function sanitizeShapeLinkCandidate(input: unknown): ShapeLinkRecord | null {
  if (!isRecord(input)) return null;
  const id = typeof input.id === "string" ? input.id.trim() : "";
  if (id.length <= 0) return null;
  const rawMemberIds = Array.isArray(input.memberIds) ? input.memberIds : [];
  const seen = new Set<string>();
  const memberIds: string[] = [];
  for (const candidate of rawMemberIds) {
    if (typeof candidate !== "string") continue;
    const trimmed = candidate.trim();
    if (trimmed.length <= 0 || seen.has(trimmed)) continue;
    seen.add(trimmed);
    memberIds.push(trimmed);
    if (memberIds.length >= SHAPE_LINK_MAX_MEMBERS) break;
  }
  if (memberIds.length < 2) return null;
  const visible = typeof input.visible === "boolean" ? input.visible : true;
  const closed = typeof input.closed === "boolean" ? input.closed : false;
  return { id, memberIds, visible, closed };
}

function sanitizeShapeLinks(input: unknown): ShapeLinkRecord[] {
  if (!Array.isArray(input)) return [];
  const seenIds = new Set<string>();
  const result: ShapeLinkRecord[] = [];
  for (const entry of input) {
    const candidate = sanitizeShapeLinkCandidate(entry);
    if (!candidate || seenIds.has(candidate.id)) continue;
    seenIds.add(candidate.id);
    result.push(candidate);
  }
  return result;
}

function sanitizePlayerKitPatch(patch: TacticalPlayerKitPatch): TacticalPlayerKitFields {
  const nextBaseColor = sanitizeKitColor(patch.kitBaseColor);
  const nextPattern = sanitizeKitPattern(patch.kitPattern);
  const nextPatternColor = sanitizeKitColor(patch.kitPatternColor);
  const nextLabelMode = sanitizeLabelMode(patch.labelMode);
  const nextInitials = sanitizeInitials(patch.initials);
  const nextName = sanitizeName(patch.name);
  return {
    ...(patch.kitBaseColor !== undefined ? { kitBaseColor: nextBaseColor } : {}),
    ...(patch.kitPattern !== undefined ? { kitPattern: nextPattern } : {}),
    ...(patch.kitPatternColor !== undefined ? { kitPatternColor: nextPatternColor } : {}),
    ...(patch.labelMode !== undefined ? { labelMode: nextLabelMode } : {}),
    ...(patch.initials !== undefined ? { initials: nextInitials } : {}),
    ...(patch.name !== undefined ? { name: nextName } : {}),
  };
}

function defaultKitPatternColor(baseColor: TacticalKitColor): TacticalKitColor {
  return baseColor === "white" ? "black" : "white";
}

function createTeamKitState(primaryColor: TacticalKitColor, pattern: TacticalKitPattern = "plain"): TacticalTeamKitState {
  return {
    primaryColor,
    secondaryColor: defaultKitPatternColor(primaryColor),
    pattern,
  };
}

function createDefaultTacticalTeamKits(
  colors: TacticalPadLiteSurfaceOptions["whiteboardTeamColors"],
): TacticalBoardTeamKitsState {
  const bluePrimary = sanitizeKitColor(colors?.blue) ?? "blue";
  const redPrimary = sanitizeKitColor(colors?.red) ?? "red";
  return {
    A: createTeamKitState(bluePrimary, "plain"),
    B: createTeamKitState(redPrimary, "plain"),
  };
}

function sanitizeTeamKitState(input: unknown): TacticalTeamKitState | null {
  if (!isRecord(input)) return null;
  const primaryColor = sanitizeKitColor(typeof input.primaryColor === "string" ? input.primaryColor : undefined);
  if (!primaryColor) return null;
  const pattern = sanitizeKitPattern((input.pattern as TacticalKitPattern | undefined) ?? undefined) ?? "plain";
  const secondaryColor = sanitizeKitColor(typeof input.secondaryColor === "string" ? input.secondaryColor : undefined)
    ?? defaultKitPatternColor(primaryColor);
  return {
    primaryColor,
    secondaryColor,
    pattern,
  };
}

function sanitizeBoardTeamKitsState(input: unknown): TacticalBoardTeamKitsState | null {
  if (!isRecord(input)) return null;
  const teamA = sanitizeTeamKitState(input.A);
  const teamB = sanitizeTeamKitState(input.B);
  if (!teamA || !teamB) return null;
  return {
    A: teamA,
    B: teamB,
  };
}

function buildTeamKitFromPlayerStates(
  team: "BLUE" | "RED",
  players: TacticalBoardPlayerState[],
  fallback: TacticalTeamKitState,
): TacticalTeamKitState {
  const firstTeamPlayer = players.find((player) => player.team === team);
  if (!firstTeamPlayer) {
    return { ...fallback };
  }
  const primaryColor = sanitizeKitColor(firstTeamPlayer.kitBaseColor) ?? fallback.primaryColor;
  const pattern = sanitizeKitPattern(firstTeamPlayer.kitPattern) ?? fallback.pattern;
  const secondaryColor = sanitizeKitColor(firstTeamPlayer.kitPatternColor) ?? fallback.secondaryColor;
  return {
    primaryColor,
    secondaryColor,
    pattern,
  };
}

function safePlayerNumberLabel(value: number): string {
  if (!Number.isFinite(value)) return "0";
  return String(Math.max(0, Math.floor(value)));
}

function createWhiteboardPlayerSeeds(
  counts: TacticalPadLiteSurfaceOptions["whiteboardTeamCounts"],
  colors: TacticalPadLiteSurfaceOptions["whiteboardTeamColors"],
): PlayerSeed[] {
  const blueCount = clampTeamCount(counts?.blue);
  const redCount = clampTeamCount(counts?.red);
  const blueColor = colors?.blue ?? "blue";
  const redColor = colors?.red ?? "red";

  const bluePlayers: PlayerSeed[] = Array.from({ length: blueCount }, (_, index) => ({
    id: `B${index + 1}`,
    number: index + 1,
    team: "BLUE",
    color: blueColor,
    position: {
      x: WHITEBOARD_BLUE_START_X,
      y: ((index + 1) * WORLD_SIZE.height) / (blueCount + 1),
    },
  }));

  const redPlayers: PlayerSeed[] = Array.from({ length: redCount }, (_, index) => ({
    id: `R${index + 1}`,
    number: index + 1,
    team: "RED",
    color: redColor,
    position: {
      x: WHITEBOARD_RED_START_X,
      y: ((index + 1) * WORLD_SIZE.height) / (redCount + 1),
    },
  }));

  return [...bluePlayers, ...redPlayers];
}

function mapSlateDefaultSeedToPlayerSeed(
  seed: TacticalSlateDefaultPlayerSeed,
  colors: NonNullable<TacticalPadLiteSurfaceOptions["whiteboardTeamColors"]>,
): PlayerSeed {
  return {
    id: seed.id,
    number: seed.number,
    team: seed.team,
    color: seed.team === "RED" ? (colors.red ?? "red") : (colors.blue ?? "blue"),
    position: { x: seed.position.x, y: seed.position.y },
  };
}

/** Resolves the effective Slate sport — "gaelic" whenever the caller omits it, so every existing caller is unaffected. */
export function resolveTacticalSlateSport(sport?: PitchSport): PitchSport {
  return sport ?? "gaelic";
}

/** Canonical tactical new-board roster (Team A × 15, Team B empty). */
function createTacticalDefaultPlayerSeeds(
  colors: NonNullable<TacticalPadLiteSurfaceOptions["whiteboardTeamColors"]>,
  sport: PitchSport,
  roster: TacticalSlateInitialRoster | undefined,
): PlayerSeed[] {
  return createTacticalSlateInitialPlayerSeeds(sport, roster).map((seed) =>
    mapSlateDefaultSeedToPlayerSeed(seed, colors),
  );
}

function teamPrefix(team: "BLUE" | "RED"): "B" | "R" {
  return team === "RED" ? "R" : "B";
}

function teamLaneX(team: "BLUE" | "RED"): number {
  return team === "RED" ? WHITEBOARD_RED_START_X : WHITEBOARD_BLUE_START_X;
}

function teamColor(
  team: "BLUE" | "RED",
  colors: TacticalPadLiteSurfaceOptions["whiteboardTeamColors"],
): WhiteboardTokenColor {
  if (team === "RED") {
    return colors?.red ?? "red";
  }
  return colors?.blue ?? "blue";
}

type PlayerTokenSizeFlags = {
  compact: boolean;
  mini: boolean;
  style: TacticalPlayerTokenStyle;
};

/**
 * Size multiplier on a player token's idle/drag scale for the board's
 * Normal / Compact / Mini size, for every token style.
 *
 * Under-Pill's own assembly renders UNDER_PILL_NORMAL_SHRINK smaller than the
 * raw token radius in Normal Mode (see createNamePillPlayerToken.ts). Its
 * Compact multiplier is compensated so its on-screen size stays exactly what
 * it was before that reduction — every other style is untouched. Mini is
 * MINI_TOKEN_SIZE_RATIO of each style's own Compact.
 */
export function resolvePlayerTokenSizeScale(flags: PlayerTokenSizeFlags): number {
  if (!flags.compact) return 1;
  const compact =
    flags.style === "pill-under"
      ? COMPACT_PLAYER_TOKEN_SCALE_FACTOR / UNDER_PILL_NORMAL_SHRINK
      : COMPACT_PLAYER_TOKEN_SCALE_FACTOR;
  return isMiniTokenSizeActive(flags) ? compact * MINI_TOKEN_SIZE_RATIO : compact;
}

/** Hit-radius multiplier for setPlayerTouchHitArea: Mini keeps Compact's touch target. */
export function resolvePlayerHitAreaSizeCompensation(flags: PlayerTokenSizeFlags): number {
  return isMiniTokenSizeActive(flags) ? 1 / MINI_TOKEN_SIZE_RATIO : 1;
}

/**
 * `sizeCompensation` enlarges the token-local hit radius for sizes drawn
 * smaller than Compact (Mini), so their touch target stays the Compact one
 * instead of shrinking with the art. 1 leaves every other size as is.
 */
function setPlayerTouchHitArea(
  player: TacticalPlayer,
  mapper: ReturnType<typeof createWorldViewport>,
  sizeCompensation = 1,
): void {
  const touchRadiusInWorld = (PLAYER_TOUCH_HIT_DIAMETER_PX * 0.5) / mapper.transform.scale;
  const hitRadius = Math.max(PLAYER_RADIUS, touchRadiusInWorld) * sizeCompensation;
  const hitRadiusSquared = hitRadius * hitRadius;
  player.token.hitArea = {
    contains: (x: number, y: number) => x * x + y * y <= hitRadiusSquared,
  };
}

function setTokenWorldPositionForPoint(
  player: TacticalPlayer,
  point: NormalizedPoint,
  mapper: ReturnType<typeof createWorldViewport>,
): void {
  const world = mapper.normalizedToWorld(point);
  player.token.position.set(world.x, world.y);
}

function setItemTouchHitArea(
  item: Pick<TacticalSurfaceItem, "graphic" | "type">,
  mapper: ReturnType<typeof createWorldViewport>,
): void {
  const touchRadiusInWorld = (TACTICAL_ITEM_TOUCH_HIT_DIAMETER_PX * 0.5) / mapper.transform.scale;
  const itemVisualRadius =
    item.type === "gaaGoal"
      ? gaaGoalOuterRadius(TACTICAL_ITEM_HALF_SIZE)
      : item.type === "miniGoal"
      ? TACTICAL_ITEM_HALF_SIZE * 1.9
      : item.type === "mannequin"
        ? TACTICAL_ITEM_HALF_SIZE * 1.75
        : TACTICAL_ITEM_HALF_SIZE * 1.35;
  const hitRadius = Math.max(itemVisualRadius, touchRadiusInWorld);
  const hitRadiusSquared = hitRadius * hitRadius;
  item.graphic.hitArea = {
    contains: (x: number, y: number) => x * x + y * y <= hitRadiusSquared,
  };
}

function clampNormalizedValue(value: number): number {
  if (!Number.isFinite(value)) return NORMALIZED_MIN;
  return Math.max(NORMALIZED_MIN, Math.min(NORMALIZED_MAX, value));
}

function normalizeTacticalItem(item: TacticalItem): TacticalItem {
  const normalizedRotation = Number.isFinite(item.rotation) ? Number(item.rotation) : undefined;
  const normalizedScale = Number.isFinite(item.scale) ? Math.max(0.5, Math.min(2, Number(item.scale))) : undefined;
  return {
    id: item.id,
    type: item.type,
    x: clampNormalizedValue(item.x),
    y: clampNormalizedValue(item.y),
    rotation: normalizedRotation,
    scale: normalizedScale,
  };
}

/**
 * Radius (world units, before the item's own scale) a ball is drawn at —
 * the single source for both drawing and carried-ball presentation. Null
 * for non-ball items.
 */
export function resolveBallDrawRadius(type: TacticalItem["type"]): number | null {
  switch (type) {
    case "footballSmall":
      return TACTICAL_ITEM_HALF_SIZE * 0.72;
    case "football":
      return TACTICAL_ITEM_HALF_SIZE * 0.9;
    case "footballLarge":
      return TACTICAL_ITEM_HALF_SIZE * 1.12;
    case "sliotarSmall":
      return TACTICAL_ITEM_HALF_SIZE * 0.6;
    case "sliotar":
      return TACTICAL_ITEM_HALF_SIZE * 0.74;
    case "sliotarLarge":
      return TACTICAL_ITEM_HALF_SIZE * 0.9;
    case "rugbyBall":
      return TACTICAL_ITEM_HALF_SIZE * 0.9;
    default:
      return null;
  }
}

export function isBallItem(item: Pick<TacticalItem, "type">): boolean {
  return (
    item.type === "footballSmall" ||
    item.type === "football" ||
    item.type === "footballLarge" ||
    item.type === "sliotarSmall" ||
    item.type === "sliotar" ||
    item.type === "sliotarLarge" ||
    item.type === "rugbyBall"
  );
}

/**
 * Free Multi-Ball: pure counterpart of the engine's own
 * pruneBallFromPhaseSnapshots (a thin closure-state wrapper around this).
 * Removes one ball id from startPositions.football and every phases[].
 * football entry. Exported/pure so this — the highest-risk new logic in the
 * feature, per the design review that approved it — is genuinely unit
 * testable without instantiating the Pixi surface itself.
 */
export function pruneBallIdFromPhases(
  startPositions: PhaseSnapshot,
  phases: readonly PhaseSnapshot[],
  ballId: string,
): { startPositions: PhaseSnapshot; phases: PhaseSnapshot[] } {
  return {
    startPositions: {
      ...startPositions,
      football: startPositions.football.filter((entry) => entry.id !== ballId),
    },
    phases: phases.map((phase) => ({
      ...phase,
      football: phase.football.filter((entry) => entry.id !== ballId),
    })),
  };
}

/**
 * Free Multi-Ball: pure counterpart of the engine's own
 * backfillNewBallIntoPhaseSnapshots (a thin closure-state wrapper around
 * this). Adds a stationary entry for a newly-added ball to startPositions
 * and every existing phase, skipping any snapshot that already has this id
 * (idempotent). Mirrors normalizePhaseForRoster's existing "a newly added
 * player falls back to their current position" precedent, applied to balls.
 */
export function backfillBallIntoPhases(
  startPositions: PhaseSnapshot,
  phases: readonly PhaseSnapshot[],
  ballId: string,
  position: NormalizedPoint,
): { startPositions: PhaseSnapshot; phases: PhaseSnapshot[] } {
  const makeEntry = (): PhaseBallSnapshot => ({
    id: ballId,
    x: position.x,
    y: position.y,
    attachedPlayerId: null,
    isFree: true,
  });
  return {
    startPositions: startPositions.football.some((ball) => ball.id === ballId)
      ? startPositions
      : { ...startPositions, football: [...startPositions.football, makeEntry()] },
    phases: phases.map((phase) =>
      phase.football.some((ball) => ball.id === ballId)
        ? phase
        : { ...phase, football: [...phase.football, makeEntry()] },
    ),
  };
}

/**
 * Page → engine item sync (syncItems): the items the page passes, with every
 * item the live board already holds keeping its live position. The page's
 * own item list is only updated by drags, so after an engine-side move
 * (Reset, playback, Undo Phase, Go to Phase, Set Start after playback, or
 * opening a board saved at a later phase) its positions for untouched items
 * are stale; pushing them would snap those items back. Only a genuinely new
 * item id takes the position the page supplies. Board import/restore does
 * not go through this and still sets every position.
 */
export function preserveLiveItemPositions<T extends { id: string; x: number; y: number }>(
  nextItems: readonly T[],
  livePositionById: ReadonlyMap<string, NormalizedPoint>,
): T[] {
  return nextItems.map((item) => {
    const live = livePositionById.get(item.id);
    return live ? { ...item, x: live.x, y: live.y } : item;
  });
}

/**
 * Touch jitter cleanup: pure counterpart of the exact decision
 * appendBallMovementPathPoint makes for every raw drag sample of a free
 * ball's path — true when the new sample is too close to the *last
 * recorded* point to count as a distinct one yet (so it should be ignored),
 * false when it's far enough to append as a new point. Extracted so the
 * authoring capture pipeline is genuinely unit-testable without a live Pixi
 * surface; appendBallMovementPathPoint is a behaviourally-identical thin
 * wrapper around this.
 *
 * Deliberately ignores (drops) a too-close sample rather than overwriting
 * the last recorded point with it — the same semantics
 * appendFreeDrawPoint already uses for player Draw Run. This matters more
 * than it looks: comparing every new sample against the last *recorded*
 * point (not the last *raw* sample) lets small, genuine movement accumulate
 * across many sub-threshold steps until it crosses the threshold, which is
 * exactly what a slow, deliberate drag produces. Overwriting instead would
 * keep resetting that reference on every sample, so a slow drag's distance
 * from the (constantly-moving) reference point could never accumulate far
 * enough to record a second point at all — collapsing an entire careful,
 * intentional route into a single point. Confirmed empirically before this
 * fix: replacing collapsed a 100-sample slow, shaky-but-real drag to 1
 * stored point; dropping correctly retained 34 meaningfully-spaced points
 * from the same input.
 */
export function isBallCaptureSampleTooClose(
  lastRecordedPoint: NormalizedPoint | undefined,
  nextPoint: NormalizedPoint,
  minDistance: number,
): boolean {
  return (
    lastRecordedPoint != null &&
    Math.hypot(nextPoint.x - lastRecordedPoint.x, nextPoint.y - lastRecordedPoint.y) < minDistance
  );
}

/**
 * Free Ball path leak fix: a ball's fresh working path — just its current
 * position, the seed every new free-ball movement is recorded onto (see
 * resetBallMovementPath). Always a new array: the working path must never
 * alias a saved phase snapshot's own path.
 */
export function createBallWorkingPath(position: NormalizedPoint): NormalizedPoint[] {
  return [{ x: clampNormalizedValue(position.x), y: clampNormalizedValue(position.y) }];
}

/**
 * The path captureCurrentSnapshot records for a ball: its working path with
 * the ball's recorded point appended as the authoritative destination, or
 * undefined for a carried ball or an empty working path. Pure counterpart of
 * that capture step, exported so the working-path lifecycle is testable
 * without a live Pixi surface.
 */
export function composeBallSnapshotPath(
  workingPath: readonly NormalizedPoint[],
  isFree: boolean,
  recordedPoint: NormalizedPoint,
): NormalizedPoint[] | undefined {
  if (!isFree || workingPath.length <= 0) return undefined;
  return [...workingPath, recordedPoint].map((pathPoint) => ({
    x: clampNormalizedValue(pathPoint.x),
    y: clampNormalizedValue(pathPoint.y),
  }));
}

/**
 * Free Ball path leak fix: whether a finished playback clears every ball's
 * working path. True only for start → saved phases playback, which ends on
 * the last phase with that phase's saved path restored into working state
 * (applySnapshotToSurface) — left there, the coach's next drag would be
 * appended onto it and leak the old route into the next Add Phase.
 *
 * False for single Start → Current playback (no phases): Play again
 * re-captures from start, and the restored path is what keeps the
 * movement drawn before that Play part of the route, so it must survive.
 * False for tap-to-pass, which already attaches the ball to its receiver.
 */
export function shouldResetBallWorkingPathsAfterPlayback(playback: {
  kind: PlaybackKind;
  tracksPhaseCursor: boolean;
}): boolean {
  return playback.kind === "default" && playback.tracksPhaseCursor;
}

function getStagePointFromEvent(
  event: unknown,
  stage: Container,
): { x: number; y: number } | null {
  const stagePoint = (event as {
    data?: { getLocalPosition?: (target: Container) => { x: number; y: number } };
    getLocalPosition?: (target: Container) => { x: number; y: number };
  }).data?.getLocalPosition?.(stage) ??
    (event as { getLocalPosition?: (target: Container) => { x: number; y: number } }).getLocalPosition?.(
      stage,
    );
  return stagePoint ?? null;
}

function getPointerIdFromEvent(event: unknown): number | null {
  const pointerId = (event as { pointerId?: unknown }).pointerId;
  return typeof pointerId === "number" ? pointerId : null;
}

export async function createTacticalPadLiteSurface(
  host: HTMLElement,
  options: TacticalPadLiteSurfaceOptions = {},
): Promise<TacticalPadLiteSurface> {
  const app = new Application();
  await app.init({
    width: host.clientWidth || 800,
    height: host.clientHeight || 520,
    backgroundAlpha: 0,
    antialias: true,
    autoDensity: true,
    resolution: Math.min(2, window.devicePixelRatio || 1),
  });

  const canvas = app.canvas as HTMLCanvasElement;
  host.appendChild(canvas);
  canvas.style.width = "100%";
  canvas.style.height = "100%";
  canvas.style.display = "block";
  canvas.style.touchAction = "none";
  canvas.style.userSelect = "none";

  // Prevent the browser from permanently discarding the WebGL context when the
  // page is hidden or memory pressure occurs. Without preventDefault(), the context
  // is destroyed and can never be restored, leaving the canvas permanently black.
  // webglcontextrestored fires after Pixi's internal system re-initialises GPU
  // resources; fitToHost() recalculates viewport dimensions and redraws the scene.
  const handleContextLost = (e: Event) => { e.preventDefault(); };
  const handleContextRestored = () => { fitToHost(); };
  canvas.addEventListener("webglcontextlost", handleContextLost);
  canvas.addEventListener("webglcontextrestored", handleContextRestored);

  app.stage.eventMode = "static";
  app.stage.hitArea = app.screen;

  const world = new Container();
  app.stage.addChild(world);
  // Screen-space PáircVision watermark, present only while a clip records.
  let recordingWatermarkText: Text | null = null;

  const surfaceVariant = options.surfaceVariant ?? "tactical";
  const sport = resolveTacticalSlateSport(options.sport);
  const pitchTheme: TacticalPitchTheme =
    options.pitchTheme ?? (surfaceVariant === "whiteboard" ? "whiteboard" : "default");
  const pitchMount = createTacticalPitchVisualRoot(sport, { theme: pitchTheme });
  world.addChild(pitchMount.root);
  let backgroundSprite: Sprite | null = null;
  let backgroundImageDataUrl: string | null = null;

  if (surfaceVariant === "whiteboard") {
    const watermarkLabel = new Text({
      text: "P",
      style: {
        fill: 0x202934,
        fontSize: 3.3,
        fontWeight: "800",
        fontFamily: "Inter, Arial Narrow, Arial, system-ui, sans-serif",
        letterSpacing: 0.32,
      },
    });
    watermarkLabel.anchor.set(1, 1);
    watermarkLabel.position.set(WORLD_SIZE.width - 2.2, WORLD_SIZE.height - 1.8);
    watermarkLabel.alpha = 0.15;
    watermarkLabel.eventMode = "none";
    world.addChild(watermarkLabel);

    const watermarkAccent = new Graphics();
    watermarkAccent
      .roundRect(WORLD_SIZE.width - 6.1, WORLD_SIZE.height - 1.35, 3.9, 0.34, 0.2)
      .fill({ color: 0xf2c94c, alpha: 0.15 });
    watermarkAccent.eventMode = "none";
    world.addChild(watermarkAccent);
  }

  const whiteboardDrawingsLayer = new Container();
  whiteboardDrawingsLayer.eventMode = "none";
  world.addChild(whiteboardDrawingsLayer);

  const whiteboardPreviewLayer = new Container();
  whiteboardPreviewLayer.eventMode = "none";
  world.addChild(whiteboardPreviewLayer);

  const whiteboardPreviewGraphic = new Graphics();
  whiteboardPreviewGraphic.eventMode = "none";
  whiteboardPreviewLayer.addChild(whiteboardPreviewGraphic);
  const freeDrawPreviewGraphic = new Graphics();
  freeDrawPreviewGraphic.eventMode = "none";
  whiteboardPreviewLayer.addChild(freeDrawPreviewGraphic);

  const itemsLayer = new Container();
  itemsLayer.eventMode = "passive";
  world.addChild(itemsLayer);

  const playerOriginLayer = new Container();
  playerOriginLayer.eventMode = "none";
  world.addChild(playerOriginLayer);
  const playerOriginGraphic = new Graphics();
  playerOriginGraphic.eventMode = "none";
  playerOriginLayer.addChild(playerOriginGraphic);
  // Shape Lock guide outline. Shares the origin layer so it renders behind the
  // player tokens and is non-interactive (never intercepts drags).
  const shapeGuideGraphic = new Graphics();
  shapeGuideGraphic.eventMode = "none";
  playerOriginLayer.addChild(shapeGuideGraphic);
  // Shape Links tethers. Same layer (behind player tokens) as the Shape Lock
  // guide, but — unlike that guide — this one renders during playback too.
  const shapeLinksGraphic = new Graphics();
  shapeLinksGraphic.eventMode = "none";
  playerOriginLayer.addChild(shapeLinksGraphic);

  const playersLayer = new Container();
  world.addChild(playersLayer);

  const ballLayer = new Container();
  ballLayer.eventMode = "passive";
  world.addChild(ballLayer);

  const whiteboardInputLayer = new Container();
  whiteboardInputLayer.eventMode = "none";
  whiteboardInputLayer.hitArea = {
    contains: (x: number, y: number) => {
      // While an Angled Zone is edited, a corner handle on the board edge
      // keeps its full touch target: the press is clamped onto the board.
      const margin = editingAngledZoneId != null ? angledZoneHandleTouchMarginWorld() : 0;
      return x >= -margin && y >= -margin && x <= WORLD_SIZE.width + margin && y <= WORLD_SIZE.height + margin;
    },
  };
  world.addChild(whiteboardInputLayer);

  // Single source of truth for board orientation. 0 = landscape (default,
  // unchanged). Portrait views (1/3) rotate the world container; tokens
  // counter-rotate by the same angle so numbers/labels stay upright. Only
  // fitToHost() reads these; nothing else applies rotation, so there is no
  // risk of double rotation.
  let orientationQuarterTurns = 0;
  let worldRotationRadians = 0;

  let mapper = createWorldViewport(
    WORLD_SIZE,
    { width: host.clientWidth || 800, height: host.clientHeight || 520 },
  );

  let tacticalTeamColors: NonNullable<TacticalPadLiteSurfaceOptions["whiteboardTeamColors"]> = {
    blue: options.whiteboardTeamColors?.blue ?? "blue",
    red: options.whiteboardTeamColors?.red ?? "red",
  };
  let tacticalTeamKits: TacticalBoardTeamKitsState = createDefaultTacticalTeamKits(tacticalTeamColors);
  let tacticalTokenStyle: TacticalPlayerTokenStyle = sanitizePlayerTokenStyle(options.tacticalTokenStyle);

  const playerSeeds =
    surfaceVariant === "whiteboard"
      ? createWhiteboardPlayerSeeds(options.whiteboardTeamCounts, options.whiteboardTeamColors)
      : createTacticalDefaultPlayerSeeds(tacticalTeamColors, sport, options.initialRoster);

  function getTeamKitForTeam(team: "BLUE" | "RED"): TacticalTeamKitState {
    return team === "BLUE" ? tacticalTeamKits.A : tacticalTeamKits.B;
  }

  function setTeamKitForTeam(team: "BLUE" | "RED", nextTeamKit: TacticalTeamKitState): void {
    if (team === "BLUE") {
      tacticalTeamKits = {
        ...tacticalTeamKits,
        A: nextTeamKit,
      };
      return;
    }
    tacticalTeamKits = {
      ...tacticalTeamKits,
      B: nextTeamKit,
    };
  }

  function teamKitToPlayerKitFields(teamKit: TacticalTeamKitState): TacticalPlayerKitFields {
    return {
      kitBaseColor: teamKit.primaryColor,
      kitPattern: teamKit.pattern,
      kitPatternColor: teamKit.secondaryColor,
    };
  }

  function syncPlayerKitFromTeamKit(player: TacticalPlayer): void {
    if (surfaceVariant !== "tactical") return;
    const teamKit = getTeamKitForTeam(player.team);
    const kitFields = teamKitToPlayerKitFields(teamKit);
    player.kitBaseColor = kitFields.kitBaseColor;
    player.kitPattern = kitFields.kitPattern;
    player.kitPatternColor = kitFields.kitPatternColor;
  }

  function rerenderAllTacticalPlayersOnTeam(team: "BLUE" | "RED"): void {
    if (surfaceVariant !== "tactical") return;
    for (const teammate of players) {
      if (teammate.team !== team) continue;
      syncPlayerKitFromTeamKit(teammate);
      rerenderTacticalPlayerToken(teammate);
    }
  }

  function rerenderAllTacticalPlayers(): void {
    if (surfaceVariant !== "tactical") return;
    for (const tacticalPlayer of players) {
      rerenderTacticalPlayerToken(tacticalPlayer);
    }
  }

  function getGoalkeeperKitOverride(player: Pick<TacticalPlayer, "team" | "number">):
    | { baseColor: TacticalKitColor; patternColor: TacticalKitColor }
    | null {
    if (player.number !== 1) return null;
    return GOALKEEPER_KIT_OVERRIDE_BY_TEAM[player.team];
  }

  function getEffectiveKitBaseColor(
    player: Pick<TacticalPlayer, "team" | "teamColor" | "kitBaseColor" | "number">,
  ): TacticalKitColor {
    const goalkeeperOverride = getGoalkeeperKitOverride(player);
    if (goalkeeperOverride) {
      return goalkeeperOverride.baseColor;
    }
    const fallbackColor =
      surfaceVariant === "tactical" ? getTeamKitForTeam(player.team).primaryColor : player.teamColor;
    return sanitizeKitColor(player.kitBaseColor) ?? fallbackColor;
  }

  function getEffectiveKitPattern(player: Pick<TacticalPlayer, "team" | "kitPattern">): TacticalKitPattern {
    const fallbackPattern = surfaceVariant === "tactical" ? getTeamKitForTeam(player.team).pattern : "plain";
    return sanitizeKitPattern(player.kitPattern) ?? fallbackPattern;
  }

  function getEffectiveKitPatternColor(
    player: Pick<TacticalPlayer, "team" | "kitPatternColor" | "kitBaseColor" | "teamColor" | "number">,
  ): TacticalKitColor {
    const goalkeeperOverride = getGoalkeeperKitOverride(player);
    if (goalkeeperOverride) {
      return goalkeeperOverride.patternColor;
    }
    const baseColor = getEffectiveKitBaseColor(player);
    if (surfaceVariant === "tactical") {
      return sanitizeKitColor(player.kitPatternColor) ?? getTeamKitForTeam(player.team).secondaryColor;
    }
    return sanitizeKitColor(player.kitPatternColor) ?? defaultKitPatternColor(baseColor);
  }

  function resolvePlayerLabel(player: Pick<TacticalPlayer, "number" | "labelMode" | "initials" | "name">): string {
    const labelMode = sanitizeLabelMode(player.labelMode) ?? "number";
    if (labelMode === "name") {
      const name = sanitizeName(player.name);
      if (name) return name;
    }
    const initials = sanitizeInitials(player.initials);
    if (labelMode === "initials" && initials) {
      return initials;
    }
    return safePlayerNumberLabel(player.number);
  }

  function createTokenPackForPlayer(player: Pick<TacticalPlayer, "number" | "team" | "teamColor" | "kitBaseColor" | "kitPattern" | "kitPatternColor" | "labelMode" | "initials" | "name">): {
    token: Container;
    shadow: Graphics;
  } {
    if (surfaceVariant !== "tactical") {
      return createPremiumPlayerToken({
        color: player.teamColor,
        number: player.number,
        radius: PLAYER_RADIUS,
      });
    }
    const baseColor = getEffectiveKitBaseColor(player);
    const pattern = getEffectiveKitPattern(player);
    const patternColor = getEffectiveKitPatternColor(player);
    const label = resolvePlayerLabel(player);
    const renderToken = resolvePlayerTokenRenderer(tacticalTokenStyle);
    return renderToken({
      label,
      number: player.number,
      teamColor: player.teamColor,
      radius: PLAYER_RADIUS * TACTICAL_PLAYER_VISUAL_SCALE,
      scale: (PLAYER_RADIUS / 4.1) * TACTICAL_PLAYER_VISUAL_SCALE,
      style: {
        primaryColor: KIT_COLOR_NUMERIC[baseColor],
        secondaryColor: KIT_COLOR_NUMERIC[baseColor],
        badgeColor: KIT_COLOR_NUMERIC[baseColor],
      },
      kitPattern: pattern,
      kitPatternColor: KIT_COLOR_NUMERIC[patternColor],
    });
  }

  function createSurfacePlayer(base: PlayerSeed, kitFields?: TacticalPlayerKitFields): TacticalPlayer {
    const tokenColor: PremiumPlayerTokenColor = base.color;
    const canonicalTeamKit = surfaceVariant === "tactical" ? getTeamKitForTeam(base.team) : null;
    const seedKitFields: TacticalPlayerKitFields = {
      kitBaseColor: sanitizeKitColor(base.kitBaseColor),
      kitPattern: sanitizeKitPattern(base.kitPattern),
      kitPatternColor: sanitizeKitColor(base.kitPatternColor),
    };
    const fallbackTeamKitFields = canonicalTeamKit == null ? {} : teamKitToPlayerKitFields(canonicalTeamKit);
    const nextKitFields: TacticalPlayerKitFields =
      canonicalTeamKit == null
        ? {
            ...seedKitFields,
            ...(kitFields ?? {}),
          }
        : {
            ...fallbackTeamKitFields,
            ...seedKitFields,
            ...(kitFields ?? {}),
          };
    const tokenPack = createTokenPackForPlayer({
      number: base.number,
      team: base.team,
      teamColor: tokenColor,
      ...nextKitFields,
    });
    const { token, shadow } = tokenPack;
    playersLayer.addChild(token);
    // Keep the token upright under the current orientation (0 in landscape).
    token.rotation = -worldRotationRadians;
    return {
      id: base.id,
      number: base.number,
      team: base.team,
      teamColor: tokenColor,
      current: { ...base.position },
      token,
      tokenShadow: shadow,
      dragScaleTarget: getIdlePlayerTokenScale(),
      dragShadowAlphaTarget: PREMIUM_TOKEN_IDLE_SHADOW_ALPHA,
      kitBaseColor: sanitizeKitColor(nextKitFields.kitBaseColor),
      kitPattern: sanitizeKitPattern(nextKitFields.kitPattern),
      kitPatternColor: sanitizeKitColor(nextKitFields.kitPatternColor),
      labelMode: sanitizeLabelMode(nextKitFields.labelMode),
      initials: sanitizeInitials(nextKitFields.initials),
      name: sanitizeName(nextKitFields.name),
    };
  }

  // Compact shrinks the idle/drag scale target by the same factor Tactical Play
  // uses for its "small" token size (see movement-board/tokens/token-layer.ts SIZE_FACTOR.small).
  let isCompactPlayerTokens = options.compactPlayerTokens === true;
  const tokenSettingsSurface = surfaceVariant === "tactical" ? options.tokenSettingsSurface ?? null : null;
  // Mini: a further MINI_TOKEN_SIZE_RATIO on top of Compact, for every
  // style. Only drawn while Compact is on.
  let isMiniPlayerTokens = options.miniPlayerTokens === true;
  function isMiniPlayerTokenSize(): boolean {
    return isMiniTokenSizeActive({ compact: isCompactPlayerTokens, mini: isMiniPlayerTokens });
  }
  function playerHitAreaSizeCompensation(): number {
    return resolvePlayerHitAreaSizeCompensation(currentTokenSizeFlags());
  }
  function currentTokenSizeFlags() {
    return {
      compact: isCompactPlayerTokens,
      mini: isMiniPlayerTokens,
      style: tacticalTokenStyle,
    };
  }
  function getIdlePlayerTokenScale(): number {
    return PREMIUM_TOKEN_IDLE_SCALE * resolvePlayerTokenSizeScale(currentTokenSizeFlags());
  }
  function getDragPlayerTokenScale(): number {
    return PREMIUM_TOKEN_DRAG_SCALE * resolvePlayerTokenSizeScale(currentTokenSizeFlags());
  }

  const players: TacticalPlayer[] = playerSeeds.map((seed) => createSurfacePlayer(seed));

  // Committed annotation strokes fade (not hide) while playing/paused so the
  // eye follows players/ball/Shape Links; restored once playback fully stops.
  const WHITEBOARD_DRAWINGS_ALPHA_NORMAL = 1;
  const WHITEBOARD_DRAWINGS_ALPHA_PLAYBACK = 0.35;
  let playbackSpeedMultiplier = DEFAULT_PLAYBACK_SPEED_MULTIPLIER;
  let isPlaying = false;
  let isPaused = false;
  let playbackPath: PhaseSnapshot[] = [];
  let activeSegmentIndex = 0;
  let playbackKind: PlaybackKind = "default";
  let playbackPossessionReceiverId: string | null = null;
  // The compiled Play session (see slatePlaybackTimeline.ts) and the current
  // position in it, in 1× timeline ms. Playback speed only changes how fast
  // playbackTimelineMs advances, so a speed change needs no rescaling.
  let playbackTimeline: SlatePlaybackTimeline | null = null;
  let playbackTimelineMs = 0;
  let playbackTracksPhaseCursor = false;
  // Read-only presentation cursor: last applied phase position. Updated only
  // via applyPhaseCursorEvent() at the points that already apply snapshots.
  let phaseCursor = PHASE_CURSOR_START;
  let singlePlayTargetSnapshot: PhaseSnapshot | null = null;
  let startPositions: PhaseSnapshot = {
    players: players.map((player) => ({ id: player.id, ...player.current })),
    football: [],
  };
  let phases: PhaseSnapshot[] = [];
  let selectedPlayerId: string | null = null;
  // Shape Lock — transient editor state only (never persisted / never in snapshots).
  let shapeLockMode: ShapeLockMode = "off";
  const shapeMemberIds = new Set<string>();
  let shapeDragStart: { anchor: ShapePoint; positions: Map<string, ShapePoint> } | null = null;
  // Shape Links — persisted presentation layer. `shapeLinks` and
  // `showShapeLinks` round-trip through captureBoardState/importBoardState;
  // the select-mode fields below are transient UI state, same as Shape Lock's.
  // `shapeLinkSelectionOrder` is an ordered array (not a Set) because the tap
  // order *is* the chain order and it also decides topology — see
  // handleShapeLinkPlayerTap.
  let shapeLinks: ShapeLinkRecord[] = [];
  let showShapeLinks = true;
  let isShapeLinkSelectMode = false;
  const shapeLinkSelectionOrder: string[] = [];
  let shapeLinkSelectionClosed = false;
  let shapeLinkCounter = 0;
  let isPossessionPassModeEnabled = false;
  // Free Draw authoring: committed paths write straight into
  // PhasePlayerSnapshot.path via captureCurrentSnapshot, consumed by the
  // Phase engine itself.
  let isFreeDrawCaptureMode = false;
  let freeDrawPathByPlayerId = new Map<string, RoutePoint[]>();
  let freeDrawDraftPoints: RoutePoint[] = [];
  let freeDrawDraftPlayerId: string | null = null;
  let freeDrawCapturePointerId: number | null = null;

  let activeDrag: ActiveDragState = null;
  let selectedItemId: string | null = null;
  let itemMode: ItemMode = "locked";
  const isWhiteboardSurface = surfaceVariant === "whiteboard";
  const isDrawingEnabledSurface = surfaceVariant === "whiteboard" || surfaceVariant === "tactical";
  let activeWhiteboardTool: WhiteboardDrawTool = "move";
  let activeWhiteboardColor = options.whiteboardDrawColor ?? WHITEBOARD_DEFAULT_STROKE_COLOR;
  const tacticalItems: TacticalSurfaceItem[] = [];
  const ballStatesByItemId = new Map<string, BallRuntimeState>();
  // Direction-aware carry (presentation only, never captured or persisted):
  // the side, as a world angle, each attached ball is drawn on. Set by
  // playback and kept after it ends; cleared whenever the board is restored
  // from a snapshot or a ball's possession changes.
  const presentedCarryAngleByBallId = new Map<string, number>();
  const carryWorld: CarryWorld = {
    scale: { x: WORLD_SIZE.width / 100, y: WORLD_SIZE.height / 100 },
    size: { width: WORLD_SIZE.width, height: WORLD_SIZE.height },
    radiusWorld: SLATE_CARRY_RADIUS_WORLD,
    offsetsWorld: ATTACHED_BALL_OFFSETS_WORLD,
  };
  const itemSelectionLayer = new Container();
  itemSelectionLayer.eventMode = "none";
  world.addChild(itemSelectionLayer);
  let whiteboardDrawingCounter = 0;
  let movementArrowsVisible = true;
  // Training Practice Areas get their own layer directly beneath the other
  // drawings: it never takes part in the playback fade applied to
  // whiteboardDrawingsLayer, and the selection handles sit in the
  // (unfaded) preview layer. Neither exists on Pitch/Whiteboard.
  const practiceAreasEnabled = options.practiceAreas === true && surfaceVariant === "tactical";
  let practiceAreasLayer: Container | null = null;
  let practiceAreaHandlesGraphic: Graphics | null = null;
  if (practiceAreasEnabled) {
    practiceAreasLayer = new Container();
    practiceAreasLayer.eventMode = "none";
    world.addChildAt(practiceAreasLayer, world.getChildIndex(whiteboardDrawingsLayer));
    practiceAreaHandlesGraphic = new Graphics();
    practiceAreaHandlesGraphic.eventMode = "none";
    whiteboardPreviewLayer.addChild(practiceAreaHandlesGraphic);
  }
  const tacticalDrawingController = createTacticalDrawingController({
    drawingsLayer: whiteboardDrawingsLayer,
    previewGraphic: whiteboardPreviewGraphic,
    mapperProvider: () => mapper,
    initialTool: "move",
    initialColor: activeWhiteboardColor,
    createDrawingId: () => {
      whiteboardDrawingCounter += 1;
      return `qb-drawing-${whiteboardDrawingCounter}`;
    },
    // Stroke-first eraser: a stroke inside a zone is erasable; the zone's
    // interior is only a fallback target (Tactical Slate, every surface).
    strokeFirstEraser: true,
    isDrawingVisible: (drawing) => movementArrowsVisible || !isMovementArrowDrawing(drawing),
    // Refined zone look (Rect / Circle / Angled Zone): ~2px border at any board size.
    zoneStyleProvider: () => ({ worldUnitsPerScreenPx: 1 / Math.max(0.0001, mapper.transform.scale) }),
    ...(practiceAreasLayer ? { practiceAreasLayer } : {}),
  });

  // ---- Training Practice Area selection / move / resize -------------------
  type PracticeAreaGesture = {
    kind: "move" | "resize";
    areaId: string;
    pointerId: number | null;
    startStagePoint: { x: number; y: number } | null;
    startRect: PracticeRect;
    startPointer: { x: number; y: number };
    corner: PracticeRectCorner | null;
    hasCrossedThreshold: boolean;
  };
  let selectedPracticeAreaId: string | null = null;
  let practiceAreaEditorOpen = false;
  let practiceAreaGesture: PracticeAreaGesture | null = null;
  let practiceAreaEditingSuspended = false;
  const PRACTICE_AREA_HANDLE_VISIBLE_PX = 10;

  function findPracticeAreaDrawing(id: string | null): TacticalDrawingRecord | null {
    if (!id) return null;
    const drawing = tacticalDrawingController.getDrawings().find((entry) => entry.id === id);
    return drawing && drawing.kind === "rectangle-zone" ? drawing : null;
  }

  function practiceAreaWorldRects(): Array<{ id: string; rect: PracticeRect }> {
    const areas: Array<{ id: string; rect: PracticeRect }> = [];
    for (const drawing of tacticalDrawingController.getDrawings()) {
      if (drawing.kind !== "rectangle-zone") continue;
      const rect = practiceRectFromPoints(drawing.points.map((point) => mapper.normalizedToWorld(point)));
      if (rect) areas.push({ id: drawing.id, rect });
    }
    return areas;
  }

  /** Every other Practice Area in stored (normalised) space — the smart-alignment targets. */
  function practiceAreaNormalizedRects(excludeId: string): PracticeRect[] {
    const rects: PracticeRect[] = [];
    for (const drawing of tacticalDrawingController.getDrawings()) {
      if (drawing.kind !== "rectangle-zone" || drawing.id === excludeId) continue;
      const rect = practiceRectFromPoints(drawing.points);
      if (rect) rects.push(rect);
    }
    return rects;
  }

  /** The screen-pixel snap distance in normalised units per axis (the board is not square). */
  function practiceAreaSnapTolerance(): PracticeSnapTolerance {
    const worldTolerance = PRACTICE_AREA_SNAP_PX / Math.max(0.0001, mapper.transform.scale);
    const origin = mapper.worldToNormalized({ x: 0, y: 0 });
    const offset = mapper.worldToNormalized({ x: worldTolerance, y: worldTolerance });
    return { x: Math.abs(offset.x - origin.x), y: Math.abs(offset.y - origin.y) };
  }

  function canEditPracticeAreas(): boolean {
    return (
      practiceAreasEnabled &&
      !practiceAreaEditingSuspended &&
      activeWhiteboardTool === "move" &&
      !isFreeDrawCaptureMode &&
      shapeLockMode === "off" &&
      !isShapeLinkSelectMode &&
      !isPossessionPassModeEnabled &&
      !isPlaybackInputLocked()
    );
  }

  function renderPracticeAreaHandles(): void {
    if (!practiceAreaHandlesGraphic) return;
    practiceAreaHandlesGraphic.clear();
    const drawing = findPracticeAreaDrawing(selectedPracticeAreaId);
    if (!drawing) return;
    const rect = practiceRectFromPoints(drawing.points.map((point) => mapper.normalizedToWorld(point)));
    if (!rect) return;
    const scale = Math.max(0.0001, mapper.transform.scale);
    const radius = PRACTICE_AREA_HANDLE_VISIBLE_PX / scale;
    const corners = practiceRectCorners(rect);
    for (const corner of ["tl", "tr", "bl", "br"] as const) {
      practiceAreaHandlesGraphic
        .circle(corners[corner].x, corners[corner].y, radius)
        .fill({ color: 0xffffff, alpha: 0.96 })
        .stroke({ color: 0x0f172a, alpha: 0.85, width: 1.5 / scale });
    }
  }

  function practiceAreaScreenBounds(drawing: TacticalDrawingRecord): PracticeAreaSelection["screenBounds"] {
    const canvasElement = app.canvas as HTMLCanvasElement | undefined;
    if (!canvasElement || typeof canvasElement.getBoundingClientRect !== "function") return null;
    const canvasRect = canvasElement.getBoundingClientRect();
    // World -> screen through the world container, so portrait rotation is respected.
    const screenPoints = drawing.points.map((point) => world.toGlobal(mapper.normalizedToWorld(point)));
    const box = practiceRectFromPoints(screenPoints);
    if (!box) return null;
    return {
      left: canvasRect.left + box.left,
      top: canvasRect.top + box.top,
      right: canvasRect.left + box.right,
      bottom: canvasRect.top + box.bottom,
    };
  }

  function emitPracticeAreaSelection(): void {
    const drawing = findPracticeAreaDrawing(selectedPracticeAreaId);
    options.onPracticeAreaSelectionChange?.(
      drawing
        ? {
            id: drawing.id,
            color: drawing.color,
            isDeadZone: drawing.zoneStyle === "dead",
            screenBounds: practiceAreaScreenBounds(drawing),
            editorOpen: practiceAreaEditorOpen,
          }
        : null,
    );
  }

  function setSelectedPracticeArea(id: string | null, options: { keepEditorOpen?: boolean } = {}): void {
    if (!practiceAreasEnabled) return;
    const nextId = findPracticeAreaDrawing(id) ? id : null;
    if (nextId === selectedPracticeAreaId) return;
    practiceAreaEditorOpen = practiceAreaEditorOpenAfterSelection(nextId, {
      keepEditorOpen: options.keepEditorOpen,
      wasOpen: practiceAreaEditorOpen,
    });
    selectedPracticeAreaId = nextId;
    practiceAreaGesture = null;
    tacticalDrawingController.setHighlightedDrawingId(nextId);
    renderPracticeAreaHandles();
    emitPracticeAreaSelection();
  }

  /** Drops the selection if its drawing no longer exists (undo / clear / erase / import). */
  function syncPracticeAreaSelection(): void {
    if (selectedPracticeAreaId && !findPracticeAreaDrawing(selectedPracticeAreaId)) {
      setSelectedPracticeArea(null);
    }
  }

  function updateSelectedPracticeArea(patch: (drawing: TacticalDrawingRecord) => TacticalDrawingRecord): void {
    const drawing = findPracticeAreaDrawing(selectedPracticeAreaId);
    if (!drawing) return;
    tacticalDrawingController.updateDrawing(drawing.id, patch(drawing));
    renderPracticeAreaHandles();
  }

  /**
   * Move-mode tap on the board that no player, ball or item claimed.
   * Selected area: corner handle → resize; inside/outline → move (after the
   * drag threshold), or — released without dragging — toggle the property
   * toolbar. Otherwise the first tap only selects (handles, no toolbar) or
   * clears the selection.
   */
  function handlePracticeAreaPointerDown(event: unknown): void {
    if (!canEditPracticeAreas()) return;
    const worldPoint = getBoundedWorldPointFromEvent(event);
    if (!worldPoint) return;
    const scale = Math.max(0.0001, mapper.transform.scale);
    const areas = practiceAreaWorldRects();
    const selectedArea = areas.find((area) => area.id === selectedPracticeAreaId) ?? null;
    const selectedDrawing = findPracticeAreaDrawing(selectedPracticeAreaId);
    const beginGesture = (kind: "move" | "resize", corner: PracticeRectCorner | null) => {
      const startRect = selectedDrawing ? practiceRectFromPoints(selectedDrawing.points) : null;
      if (!selectedDrawing || !startRect) return;
      practiceAreaGesture = {
        kind,
        areaId: selectedDrawing.id,
        pointerId: getPointerIdFromEvent(event),
        startStagePoint: getStagePointFromEvent(event, app.stage),
        startRect,
        startPointer: mapper.worldToNormalized(worldPoint),
        corner,
        hasCrossedThreshold: false,
      };
    };
    if (selectedArea) {
      const corner = findPracticeRectCornerAt(selectedArea.rect, worldPoint, (PRACTICE_AREA_HANDLE_TOUCH_PX * 0.5) / scale);
      if (corner) {
        beginGesture("resize", corner);
        return;
      }
    }
    const edgeTolerance = PRACTICE_AREA_EDGE_TOUCH_PX / scale;
    // The selected area keeps the gesture wherever it is touched, even where it
    // overlaps another area (e.g. a fresh Duplicate sitting on its original).
    if (selectedArea && isPointOnPracticeRect(selectedArea.rect, worldPoint, edgeTolerance)) {
      beginGesture("move", null);
      return;
    }
    const hitId = findPracticeAreaAt(areas, worldPoint, edgeTolerance);
    if (hitId && hitId === selectedPracticeAreaId) {
      beginGesture("move", null);
      return;
    }
    setSelectedPracticeArea(hitId);
  }

  function updatePracticeAreaGesture(event: unknown): void {
    const gesture = practiceAreaGesture;
    if (!gesture) return;
    const pointerId = getPointerIdFromEvent(event);
    if (gesture.pointerId != null && pointerId != null && pointerId !== gesture.pointerId) return;
    if (!gesture.hasCrossedThreshold) {
      const stagePoint = getStagePointFromEvent(event, app.stage);
      if (!stagePoint || !gesture.startStagePoint) return;
      const moved = Math.hypot(stagePoint.x - gesture.startStagePoint.x, stagePoint.y - gesture.startStagePoint.y);
      if (moved < TACTICAL_ITEM_DRAG_THRESHOLD_PX) return;
      gesture.hasCrossedThreshold = true;
    }
    const worldPoint = getBoundedWorldPointFromEvent(event);
    if (!worldPoint) return;
    const pointer = mapper.worldToNormalized(worldPoint);
    const others = practiceAreaNormalizedRects(gesture.areaId);
    const snapTolerance = practiceAreaSnapTolerance();
    const nextRect =
      gesture.kind === "resize" && gesture.corner
        ? snapResizedPracticeRect(
            resizePracticeRectCorner(gesture.startRect, gesture.corner, pointer),
            gesture.corner,
            others,
            snapTolerance,
          )
        : snapTranslatedPracticeRect(
            translatePracticeRect(gesture.startRect, pointer.x - gesture.startPointer.x, pointer.y - gesture.startPointer.y),
            others,
            snapTolerance,
          );
    const drawing = findPracticeAreaDrawing(gesture.areaId);
    if (!drawing) {
      practiceAreaGesture = null;
      return;
    }
    tacticalDrawingController.updateDrawing(drawing.id, { ...drawing, points: practiceRectToPoints(nextRect) });
    renderPracticeAreaHandles();
  }

  function endPracticeAreaGesture(event: unknown): void {
    const gesture = practiceAreaGesture;
    if (!gesture) return;
    const pointerId = getPointerIdFromEvent(event);
    if (gesture.pointerId != null && pointerId != null && pointerId !== gesture.pointerId) return;
    practiceAreaGesture = null;
    // The area may have moved: let the page re-place its bar.
    if (gesture.hasCrossedThreshold) {
      emitPracticeAreaSelection();
      return;
    }
    // A tap on the selected area (never a drag release or a corner tap)
    // toggles the property toolbar; the selection stays.
    const releasePoint = getStagePointFromEvent(event, app.stage);
    const isToggleTap = isPracticeAreaEditorToggleTap({
      kind: gesture.kind,
      hasCrossedThreshold: gesture.hasCrossedThreshold,
      releaseDistancePx:
        releasePoint && gesture.startStagePoint
          ? Math.hypot(releasePoint.x - gesture.startStagePoint.x, releasePoint.y - gesture.startStagePoint.y)
          : null,
      dragThresholdPx: TACTICAL_ITEM_DRAG_THRESHOLD_PX,
    });
    if (isToggleTap && gesture.areaId === selectedPracticeAreaId) {
      practiceAreaEditorOpen = !practiceAreaEditorOpen;
      emitPracticeAreaSelection();
    }
  }

  // ---- Angled Zone editing (every Tactical Slate surface) -----------------
  //
  // Zone editing belongs to the Angled Zone tool only: Move mode never
  // selects, moves or resizes a zone, so players and the ball move freely.
  // Under the tool, a zone enters edit mode when it is drawn or tapped,
  // showing its four corner handles only. A corner handle drag reshapes, an
  // interior drag moves, and the appearance toolbar follows the Practice Area
  // rules (angledZoneEditorToggle): only a stationary tap inside the selected
  // zone toggles it, and a drag closes it. Any other press waits for tap vs
  // drag (resolveAngledToolPendingPress): a drag always draws a new zone, a
  // tap selects the zone under it or, on empty pitch, closes the toolbar /
  // deselects. Done, a tool change, playback, export and suspension end the
  // edit; the tool itself stays as it is.
  type AngledZoneGesture = {
    kind: "corner" | "move";
    zoneId: string;
    pointerId: number | null;
    startStagePoint: { x: number; y: number } | null;
    startPoints: NormalizedPoint[];
    startPointer: NormalizedPoint;
    cornerIndex: number | null;
    hasCrossedThreshold: boolean;
    /** A stationary release toggles the toolbar (an interior tap, never a handle tap). */
    isInteriorPress: boolean;
  };
  let editingAngledZoneId: string | null = null;
  let angledZoneEditorOpen = false;
  /** An Angled Zone tool press not on the selected zone, until it is clearly a tap or a drag. */
  let angledToolPendingPress: {
    pointerId: number | null;
    startStagePoint: { x: number; y: number } | null;
    startWorld: { x: number; y: number };
    zoneUnderPressId: string | null;
  } | null = null;
  let angledZoneGesture: AngledZoneGesture | null = null;
  let angledZoneEditingSuspended = false;
  const angledZoneEditingEnabled = surfaceVariant === "tactical";
  const angledZoneHandlesGraphic = new Graphics();
  angledZoneHandlesGraphic.eventMode = "none";
  // Top of the world, above player and ball tokens, so a corner handle under
  // a token stays visible while editing (tokens take no input then). Never
  // present outside editing, so exports, playback and recording are unaffected.
  world.addChild(angledZoneHandlesGraphic);

  function angledZoneHandleTouchMarginWorld(): number {
    return (ANGLED_ZONE_HANDLE_TOUCH_PX * 0.5) / Math.max(0.0001, mapper.transform.scale);
  }

  function findAngledZoneDrawing(id: string | null): TacticalDrawingRecord | null {
    if (!id) return null;
    const drawing = tacticalDrawingController.getDrawings().find((entry) => entry.id === id);
    return drawing && drawing.kind === "angled-zone" ? drawing : null;
  }

  function angledZoneWorldShapes(): Array<{ id: string; points: Array<{ x: number; y: number }> }> {
    const zones: Array<{ id: string; points: Array<{ x: number; y: number }> }> = [];
    for (const drawing of tacticalDrawingController.getDrawings()) {
      if (drawing.kind !== "angled-zone") continue;
      zones.push({ id: drawing.id, points: drawing.points.map((point) => mapper.normalizedToWorld(point)) });
    }
    return zones;
  }

  function canEditAngledZones(): boolean {
    return (
      angledZoneEditingEnabled &&
      isDrawingEnabledSurface &&
      !angledZoneEditingSuspended &&
      !practiceAreaEditingSuspended &&
      !isFreeDrawCaptureMode &&
      shapeLockMode === "off" &&
      !isShapeLinkSelectMode &&
      !isPossessionPassModeEnabled &&
      !isPlaybackInputLocked()
    );
  }

  function renderAngledZoneHandles(): void {
    angledZoneHandlesGraphic.clear();
    const drawing = findAngledZoneDrawing(editingAngledZoneId);
    if (!drawing) return;
    const scale = Math.max(0.0001, mapper.transform.scale);
    // Same handle look as Practice Areas (10px visible, 46px touch target).
    const radius = PRACTICE_AREA_HANDLE_VISIBLE_PX / scale;
    for (const point of drawing.points) {
      const corner = mapper.normalizedToWorld(point);
      angledZoneHandlesGraphic
        .circle(corner.x, corner.y, radius)
        .fill({ color: 0xffffff, alpha: 0.96 })
        .stroke({ color: 0x0f172a, alpha: 0.85, width: 1.5 / scale });
    }
  }

  function angledZoneHandleScreenPoints(drawing: TacticalDrawingRecord): AngledZoneEditState["handleScreenPoints"] {
    const canvasElement = app.canvas as HTMLCanvasElement | undefined;
    if (!canvasElement || typeof canvasElement.getBoundingClientRect !== "function") return [];
    const canvasRect = canvasElement.getBoundingClientRect();
    return drawing.points.map((point) => {
      const screen = world.toGlobal(mapper.normalizedToWorld(point));
      return { x: canvasRect.left + screen.x, y: canvasRect.top + screen.y };
    });
  }

  function angledZoneScreenBounds(drawing: TacticalDrawingRecord): AngledZoneEditState["screenBounds"] {
    const canvasElement = app.canvas as HTMLCanvasElement | undefined;
    if (!canvasElement || typeof canvasElement.getBoundingClientRect !== "function") return null;
    const canvasRect = canvasElement.getBoundingClientRect();
    // World -> screen through the world container, so portrait rotation is respected.
    const screenPoints = drawing.points.map((point) => world.toGlobal(mapper.normalizedToWorld(point)));
    const xs = screenPoints.map((point) => point.x);
    const ys = screenPoints.map((point) => point.y);
    return {
      left: canvasRect.left + Math.min(...xs),
      top: canvasRect.top + Math.min(...ys),
      right: canvasRect.left + Math.max(...xs),
      bottom: canvasRect.top + Math.max(...ys),
    };
  }

  function emitAngledZoneEdit(): void {
    const drawing = findAngledZoneDrawing(editingAngledZoneId);
    options.onAngledZoneEditChange?.(
      drawing
        ? {
            id: drawing.id,
            screenBounds: angledZoneScreenBounds(drawing),
            canUndo: tacticalDrawingController.hasGeometryEdit(drawing.id),
            fillStyle: drawing.fillStyle === "hatched" ? "hatched" : "normal",
            editorOpen: angledZoneEditorOpen,
            handleScreenPoints: angledZoneHandleScreenPoints(drawing),
          }
        : null,
    );
  }

  function beginAngledZoneEdit(id: string): void {
    if (!canEditAngledZones() || !findAngledZoneDrawing(id)) return;
    if (editingAngledZoneId === id) return;
    // Mutually exclusive with every other selection on the board.
    setSelectedPracticeArea(null);
    releaseActiveDrag();
    clearSelectedItem();
    editingAngledZoneId = id;
    // Handles only: the toolbar waits for a deliberate tap inside the zone.
    angledZoneEditorOpen = angledZoneEditorOpenAfterSelection(id);
    angledZoneGesture = null;
    tacticalDrawingController.setHighlightedDrawingId(id);
    renderAngledZoneHandles();
    syncWhiteboardTokenInputMode();
    emitAngledZoneEdit();
  }

  function endAngledZoneEdit(): void {
    angledToolPendingPress = null;
    if (editingAngledZoneId == null && angledZoneGesture == null) return;
    editingAngledZoneId = null;
    angledZoneEditorOpen = false;
    angledZoneGesture = null;
    tacticalDrawingController.setHighlightedDrawingId(null);
    renderAngledZoneHandles();
    syncWhiteboardTokenInputMode();
    emitAngledZoneEdit();
  }

  /** Ends the edit if its zone no longer exists (undo / clear / erase / import). */
  function syncAngledZoneEdit(): void {
    if (editingAngledZoneId && !findAngledZoneDrawing(editingAngledZoneId)) {
      endAngledZoneEdit();
    } else if (editingAngledZoneId) {
      renderAngledZoneHandles();
      emitAngledZoneEdit();
    }
  }

  /**
   * A press under the Angled Zone tool (or while a zone is edited). The
   * selected zone's corner handle → reshape (priority); its body → move, or
   * a stationary tap toggles the toolbar. Anything else — another existing
   * zone or empty pitch — waits for tap vs drag (see angledToolPendingPress).
   * Never reaches players, balls or items.
   */
  function handleAngledToolPointerDown(event: unknown): void {
    if (!canEditAngledZones()) {
      endAngledZoneEdit();
      startWhiteboardDrawing(event);
      return;
    }
    const worldPoint = getBoundedWorldPointFromEvent(event);
    if (!worldPoint) return;
    const scale = Math.max(0.0001, mapper.transform.scale);
    const edgeTolerance = ANGLED_ZONE_EDGE_TOUCH_PX / scale;
    const drawing = findAngledZoneDrawing(editingAngledZoneId);
    if (drawing) {
      const worldCorners = drawing.points.map((point) => mapper.normalizedToWorld(point));
      const beginGesture = (kind: AngledZoneGesture["kind"], cornerIndex: number | null, isInteriorPress: boolean) => {
        angledZoneGesture = {
          kind,
          zoneId: drawing.id,
          pointerId: getPointerIdFromEvent(event),
          startStagePoint: getStagePointFromEvent(event, app.stage),
          startPoints: drawing.points.map((point) => ({ x: point.x, y: point.y })),
          startPointer: mapper.worldToNormalized(worldPoint),
          cornerIndex,
          hasCrossedThreshold: false,
          isInteriorPress,
        };
      };
      // Corner handles take priority over the interior.
      const cornerIndex = findAngledZoneCornerAt(worldCorners, worldPoint, (ANGLED_ZONE_HANDLE_TOUCH_PX * 0.5) / scale);
      if (cornerIndex != null) {
        const corner = worldCorners[cornerIndex]!;
        beginGesture(
          "corner",
          cornerIndex,
          angledZonePressIsInteriorTap({
            onCornerTarget: true,
            cornerDistancePx: Math.hypot(worldPoint.x - corner.x, worldPoint.y - corner.y) * scale,
            insideZone: isPointInAngledZone(worldCorners, worldPoint),
          }),
        );
        return;
      }
      if (isPointOnAngledZone(worldCorners, worldPoint, edgeTolerance)) {
        beginGesture("move", null, true);
        return;
      }
    }
    // Another existing zone (topmost first) or empty pitch: decide on release / drag.
    const otherZones = angledZoneWorldShapes().filter((zone) => zone.id !== editingAngledZoneId);
    angledToolPendingPress = {
      pointerId: getPointerIdFromEvent(event),
      startStagePoint: getStagePointFromEvent(event, app.stage),
      startWorld: worldPoint,
      zoneUnderPressId: findAngledZoneAt(otherZones, worldPoint, edgeTolerance),
    };
  }

  /** A pending press that crosses the drag threshold always draws a new zone from the press point. */
  function updateAngledToolPendingPress(event: unknown): void {
    const pending = angledToolPendingPress;
    if (!pending) return;
    const pointerId = getPointerIdFromEvent(event);
    if (pending.pointerId != null && pointerId != null && pointerId !== pending.pointerId) return;
    const stagePoint = getStagePointFromEvent(event, app.stage);
    if (!stagePoint || !pending.startStagePoint) return;
    const moved = Math.hypot(stagePoint.x - pending.startStagePoint.x, stagePoint.y - pending.startStagePoint.y);
    if (moved < TACTICAL_ITEM_DRAG_THRESHOLD_PX) return;
    angledToolPendingPress = null;
    if (editingAngledZoneId != null) endAngledZoneEdit();
    tacticalDrawingController.handlePointerDown(pending.startWorld, pending.pointerId);
    updateWhiteboardDrawing(event);
  }

  /** A pending press released without dragging: select / close the toolbar / deselect. */
  function endAngledToolPendingPress(event: unknown): void {
    const pending = angledToolPendingPress;
    if (!pending) return;
    const pointerId = getPointerIdFromEvent(event);
    if (pending.pointerId != null && pointerId != null && pointerId !== pending.pointerId) return;
    angledToolPendingPress = null;
    const action = resolveAngledToolPendingPress({
      hasCrossedThreshold: false,
      zoneUnderPressId: pending.zoneUnderPressId,
      isEditing: editingAngledZoneId != null,
      editorOpen: angledZoneEditorOpen,
    });
    if (action === "select" && pending.zoneUnderPressId) {
      beginAngledZoneEdit(pending.zoneUnderPressId);
    } else if (action === "close-toolbar") {
      angledZoneEditorOpen = false;
      emitAngledZoneEdit();
    } else if (action === "end-edit") {
      endAngledZoneEdit();
    }
  }

  function updateAngledZoneGesture(event: unknown): void {
    const gesture = angledZoneGesture;
    if (!gesture) return;
    const pointerId = getPointerIdFromEvent(event);
    if (gesture.pointerId != null && pointerId != null && pointerId !== gesture.pointerId) return;
    if (!gesture.hasCrossedThreshold) {
      const stagePoint = getStagePointFromEvent(event, app.stage);
      if (!stagePoint || !gesture.startStagePoint) return;
      const moved = Math.hypot(stagePoint.x - gesture.startStagePoint.x, stagePoint.y - gesture.startStagePoint.y);
      if (moved < TACTICAL_ITEM_DRAG_THRESHOLD_PX) return;
      gesture.hasCrossedThreshold = true;
      // A drag (corner or interior) clears the pitch: an open toolbar closes
      // and stays closed after the release; a tap inside reopens it.
      if (angledZoneEditorOpen) {
        angledZoneEditorOpen = false;
        emitAngledZoneEdit();
      }
    }
    const worldPoint = getBoundedWorldPointFromEvent(event);
    const drawing = findAngledZoneDrawing(gesture.zoneId);
    if (!drawing) {
      angledZoneGesture = null;
      return;
    }
    if (!worldPoint) return;
    const pointer = mapper.worldToNormalized(worldPoint);
    // A corner drag starts from the current (last valid) shape, so an invalid
    // position leaves the corner where it last was valid.
    const nextPoints =
      gesture.kind === "corner" && gesture.cornerIndex != null
        ? moveAngledZoneCorner(drawing.points, gesture.cornerIndex, pointer)
        : translateAngledZone(gesture.startPoints, pointer.x - gesture.startPointer.x, pointer.y - gesture.startPointer.y);
    if (sameAngledZoneCorners(nextPoints, drawing.points)) return;
    tacticalDrawingController.updateDrawing(drawing.id, { ...drawing, points: nextPoints });
    renderAngledZoneHandles();
  }

  function endAngledZoneGesture(event: unknown): void {
    const gesture = angledZoneGesture;
    if (!gesture) return;
    const pointerId = getPointerIdFromEvent(event);
    if (gesture.pointerId != null && pointerId != null && pointerId !== gesture.pointerId) return;
    angledZoneGesture = null;
    const drawing = findAngledZoneDrawing(gesture.zoneId);
    // One undo step per completed corner drag or move that changed the shape.
    if (drawing && gesture.hasCrossedThreshold && !sameAngledZoneCorners(drawing.points, gesture.startPoints)) {
      tacticalDrawingController.recordGeometryEdit(drawing.id, gesture.startPoints);
    }
    // Only a stationary tap inside the zone toggles the toolbar — never a
    // corner tap, and never the release of a drag.
    const releasePoint = getStagePointFromEvent(event, app.stage);
    const isToggleTap = isAngledZoneEditorToggleTap({
      isInteriorPress: gesture.isInteriorPress,
      hasCrossedThreshold: gesture.hasCrossedThreshold,
      releaseDistancePx:
        releasePoint && gesture.startStagePoint
          ? Math.hypot(releasePoint.x - gesture.startStagePoint.x, releasePoint.y - gesture.startStagePoint.y)
          : null,
      dragThresholdPx: TACTICAL_ITEM_DRAG_THRESHOLD_PX,
    });
    if (isToggleTap && drawing && gesture.zoneId === editingAngledZoneId) {
      angledZoneEditorOpen = !angledZoneEditorOpen;
    }
    emitAngledZoneEdit();
  }

  let lastTappedPlayer: { playerId: string; atMs: number } | null = null;

  function applyPhaseCursorEvent(event: PhaseCursorEvent): void {
    const next = nextPhaseCursor(phaseCursor, event);
    if (next === phaseCursor) return;
    phaseCursor = next;
    options.onPhaseCursorChange?.(phaseCursor);
  }

  function emitPlaybackStateChange(): void {
    syncWhiteboardTokenInputMode();
    // Restore the Shape Lock guide once playback fully stops (it is suppressed
    // while playing/paused). No-op when Shape Lock is off.
    if (!isPlaying && !isPaused) {
      renderShapeGuideGraphic();
    }
    // Fade (never hide) committed Free Draw/annotation strokes while playing
    // or paused; restore full opacity once playback stops/resets/completes.
    whiteboardDrawingsLayer.alpha =
      isPlaying || isPaused ? WHITEBOARD_DRAWINGS_ALPHA_PLAYBACK : WHITEBOARD_DRAWINGS_ALPHA_NORMAL;
    options.onPlaybackStateChange?.({ isPlaying, isPaused });
  }

  function isPlaybackInputLocked(): boolean {
    return isPlaying || isPaused;
  }

  function isMatchingActivePointer(event: unknown): boolean {
    if (!activeDrag || activeDrag.pointerId == null) return true;
    const pointerId = getPointerIdFromEvent(event);
    if (pointerId == null) return true;
    return pointerId === activeDrag.pointerId;
  }

  function getClientPointFromEvent(event: unknown): { x: number; y: number } | null {
    const nativeEvent = (event as { nativeEvent?: { clientX?: unknown; clientY?: unknown } }).nativeEvent;
    if (nativeEvent && typeof nativeEvent.clientX === "number" && typeof nativeEvent.clientY === "number") {
      return { x: nativeEvent.clientX, y: nativeEvent.clientY };
    }
    const stagePoint = getStagePointFromEvent(event, app.stage);
    if (!stagePoint) return null;
    const bounds = (app.canvas as HTMLCanvasElement).getBoundingClientRect();
    return {
      x: bounds.left + stagePoint.x,
      y: bounds.top + stagePoint.y,
    };
  }

  function fitToHost(): void {
    const width = host.clientWidth;
    const height = host.clientHeight;
    if (width <= 0 || height <= 0) return;

    app.renderer.resolution = Math.min(2, window.devicePixelRatio || 1);
    app.renderer.resize(width, height);

    mapper = createWorldViewport(WORLD_SIZE, { width, height }, orientationQuarterTurns);
    const turns = mapper.transform.quarterTurns;
    worldRotationRadians = quarterTurnRadians(turns);
    if (turns === 0) {
      // Landscape: identical to the pre-portrait transform (no pivot/rotation).
      world.pivot.set(0, 0);
      world.rotation = 0;
      world.scale.set(mapper.transform.scale, mapper.transform.scale);
      world.position.set(mapper.transform.offsetX, mapper.transform.offsetY);
    } else {
      // Portrait: rotate the world about its centre. Pivot + position are driven
      // from the same mapper that inverts pointer input, so the two never drift.
      world.pivot.set(WORLD_SIZE.width / 2, WORLD_SIZE.height / 2);
      world.rotation = worldRotationRadians;
      world.scale.set(mapper.transform.scale, mapper.transform.scale);
      const origin = mapper.worldToViewport({ x: WORLD_SIZE.width / 2, y: WORLD_SIZE.height / 2 });
      world.position.set(origin.x, origin.y);
    }

    for (const player of players) {
      setPlayerTouchHitArea(player, mapper, playerHitAreaSizeCompensation());
      setTokenWorldPositionForPoint(player, player.current, mapper);
      // Counter-rotate so numbers/name badges stay upright while the pitch rotates.
      player.token.rotation = -worldRotationRadians;
    }
    for (const item of tacticalItems) {
      setItemTouchHitArea(item, mapper);
    }
    renderTacticalItems();
    renderAllWhiteboardDrawings();
    renderPlayerOriginGraphic();
  }

  function isItemInteractionEnabled(): boolean {
    return (
      surfaceVariant === "tactical" &&
      itemMode === "edit" &&
      activeWhiteboardTool === "move" &&
      !isPlaybackInputLocked()
    );
  }

  function getBallRuntimeState(item: Pick<TacticalItem, "id" | "x" | "y">): BallRuntimeState {
    const existing = ballStatesByItemId.get(item.id);
    if (existing) return existing;
    const created: BallRuntimeState = {
      attachedPlayerId: null,
      isFree: true,
      path: [{ x: clampNormalizedValue(item.x), y: clampNormalizedValue(item.y) }],
    };
    ballStatesByItemId.set(item.id, created);
    return created;
  }

  function syncTacticalItemRenderLayer(item: TacticalSurfaceItem): void {
    const targetLayer = isBallItem(item) ? ballLayer : itemsLayer;
    if (item.graphic.parent !== targetLayer) {
      targetLayer.addChild(item.graphic);
    }
  }

  function getAttachedBallPositionForPlayer(player: TacticalPlayer): NormalizedPoint {
    const playerWorld = mapper.normalizedToWorld(player.current);
    for (const offset of ATTACHED_BALL_OFFSETS_WORLD) {
      const worldPoint = {
        x: playerWorld.x + offset.x,
        y: playerWorld.y + offset.y,
      };
      if (
        worldPoint.x >= 0 &&
        worldPoint.x <= WORLD_SIZE.width &&
        worldPoint.y >= 0 &&
        worldPoint.y <= WORLD_SIZE.height
      ) {
        const normalized = mapper.worldToNormalized(worldPoint);
        return {
          x: clampNormalizedValue(normalized.x),
          y: clampNormalizedValue(normalized.y),
        };
      }
    }

    const fallbackOffset = ATTACHED_BALL_OFFSETS_WORLD[0] ?? { x: 6.4, y: -5.4 };
    const boundedWorld = {
      x: clampWorld(playerWorld.x + fallbackOffset.x, WORLD_SIZE.width),
      y: clampWorld(playerWorld.y + fallbackOffset.y, WORLD_SIZE.height),
    };
    const normalized = mapper.worldToNormalized(boundedWorld);
    return {
      x: clampNormalizedValue(normalized.x),
      y: clampNormalizedValue(normalized.y),
    };
  }

  function getAttachedBallPositionForPlayerId(playerId: string | null): NormalizedPoint | null {
    if (!playerId) return null;
    const player = players.find((entry) => entry.id === playerId);
    if (!player) return null;
    return getAttachedBallPositionForPlayer(player);
  }

  /**
   * Where an attached ball is drawn: on its presented carry side when one is
   * held (during playback, and after it until the board is next restored
   * from a snapshot), otherwise at the canonical offset. Display only —
   * captureCurrentSnapshot always records the canonical point.
   */
  function getDisplayedAttachedBallPosition(ballId: string, playerId: string | null): NormalizedPoint | null {
    const carryAngle = presentedCarryAngleByBallId.get(ballId);
    if (carryAngle === undefined || !playerId) return getAttachedBallPositionForPlayerId(playerId);
    const player = players.find((entry) => entry.id === playerId);
    if (!player) return null;
    const ball = findTacticalItemById(ballId);
    const distance = ball ? resolveCarryDistanceForBall(ball) : carryWorld.radiusWorld;
    return resolvePresentedCarryPoint(player.current, carryAngle, { ...carryWorld, radiusWorld: distance });
  }

  /**
   * Rendered radius (world units) of a player's token disc, where the
   * renderer's geometry is known: Vision V3 and the Bib Token, which shares
   * Vision V3's disc. Null for other token styles, whose
   * carried ball keeps the canonical-length presentation distance.
   */
  function resolveRenderedPlayerDiscRadius(): number | null {
    const usesVisionV3 = tacticalTokenStyle === "vision-v3" || tacticalTokenStyle === "bib";
    if (!usesVisionV3) return null;
    return resolveVisionV3DiscRadius(PLAYER_RADIUS * TACTICAL_PLAYER_VISUAL_SCALE) * getIdlePlayerTokenScale();
  }

  /**
   * Presentation distance from holder centre to carried-ball centre: player
   * disc radius + ball radius − overlap (see resolvePresentedCarryDistance),
   * or the canonical offset length when the player's rendered size is unknown.
   */
  function resolveCarryDistanceForBall(item: TacticalSurfaceItem): number {
    const playerRadius = resolveRenderedPlayerDiscRadius();
    const ballDrawRadius = resolveBallDrawRadius(item.type);
    if (playerRadius === null || ballDrawRadius === null) return SLATE_CARRY_RADIUS_WORLD;
    return resolvePresentedCarryDistance(playerRadius, ballDrawRadius * (item.scale ?? 1));
  }

  /** Re-places balls drawn on a presented carry side (e.g. after a token-size change). */
  function refreshPresentedCarriedBalls(): void {
    for (const ballId of presentedCarryAngleByBallId.keys()) {
      const item = findTacticalItemById(ballId);
      if (!item || !isBallItem(item)) continue;
      applyBallRuntimeStateToItem(item);
      setItemWorldPosition(item, mapper);
    }
  }

  function applyBallRuntimeStateToItem(item: TacticalSurfaceItem): void {
    if (!isBallItem(item)) return;
    const state = getBallRuntimeState(item);
    if (state.isFree) return;
    const attachedPoint = getDisplayedAttachedBallPosition(item.id, state.attachedPlayerId);
    if (!attachedPoint) {
      state.attachedPlayerId = null;
      state.isFree = true;
      state.path = [{ x: clampNormalizedValue(item.x), y: clampNormalizedValue(item.y) }];
      return;
    }
    item.x = attachedPoint.x;
    item.y = attachedPoint.y;
  }

  function resetBallMovementPath(item: TacticalSurfaceItem): void {
    if (!isBallItem(item)) return;
    const state = getBallRuntimeState(item);
    state.path = createBallWorkingPath(item);
  }

  function resetAllBallMovementPaths(): void {
    for (const item of tacticalItems) {
      if (!isBallItem(item)) continue;
      applyBallRuntimeStateToItem(item);
      resetBallMovementPath(item);
    }
  }

  function appendBallMovementPathPoint(item: TacticalSurfaceItem): void {
    if (!isBallItem(item)) return;
    const state = getBallRuntimeState(item);
    if (!state.isFree) return;
    const nextPoint = {
      x: clampNormalizedValue(item.x),
      y: clampNormalizedValue(item.y),
    };
    const lastPoint = state.path[state.path.length - 1];
    if (isBallCaptureSampleTooClose(lastPoint, nextPoint, BALL_PATH_CAPTURE_MIN_DISTANCE)) {
      return;
    }
    state.path.push(nextPoint);
  }

  function findPrimaryBallItem(): TacticalSurfaceItem | null {
    if (selectedItemId) {
      const selectedItem = findTacticalItemById(selectedItemId);
      if (selectedItem && isBallItem(selectedItem)) return selectedItem;
    }
    return tacticalItems.find((item) => isBallItem(item)) ?? null;
  }

  function detachPrimaryBall(): void {
    if (surfaceVariant !== "tactical" || isPlaybackInputLocked()) return;
    const ball = findPrimaryBallItem();
    if (!ball) return;
    applyBallRuntimeStateToItem(ball);
    presentedCarryAngleByBallId.delete(ball.id);
    const state = getBallRuntimeState(ball);
    state.attachedPlayerId = null;
    state.isFree = true;
    state.path = [{ x: clampNormalizedValue(ball.x), y: clampNormalizedValue(ball.y) }];
    setItemWorldPosition(ball, mapper);
    renderTacticalItems();
    syncWhiteboardTokenInputMode();
  }

  function attachPrimaryBallToPlayer(player: TacticalPlayer): void {
    if (surfaceVariant !== "tactical" || isPlaybackInputLocked()) return;
    const ball = findPrimaryBallItem();
    if (!ball) return;
    const attachedPoint = getAttachedBallPositionForPlayer(player);
    presentedCarryAngleByBallId.delete(ball.id);
    const state = getBallRuntimeState(ball);
    state.attachedPlayerId = player.id;
    state.isFree = false;
    state.path = [];
    ball.x = attachedPoint.x;
    ball.y = attachedPoint.y;
    setSelectedItemId(null);
    setItemWorldPosition(ball, mapper);
    renderTacticalItems();
    syncWhiteboardTokenInputMode();
  }

  /**
   * Free Multi-Ball: true once 2+ real balls exist on the board, at which
   * point player-tap possession/attachment is disabled (see
   * handlePlayerTapAction) and every ball is a free, independently
   * phase-tracked object. Cheap short-circuiting scan — ball counts are tiny
   * next to the player/item totals this file already handles every frame.
   */
  function hasMultipleRealBalls(): boolean {
    let count = 0;
    for (const item of tacticalItems) {
      if (!isBallItem(item)) continue;
      count += 1;
      if (count > 1) return true;
    }
    return false;
  }

  /**
   * Free Multi-Ball: frees a specific ball item in place, mirroring
   * detachPrimaryBall's own body exactly but scoped to a given item instead
   * of findPrimaryBallItem()'s single-ball resolution. Idempotent — a no-op
   * for a ball that's already free, so it's safe to call on every ball
   * whenever a second real ball appears (see syncItems) without disturbing
   * an in-progress free-drag path on balls that were already free.
   */
  function forceFreeBallItem(item: TacticalSurfaceItem): void {
    applyBallRuntimeStateToItem(item);
    presentedCarryAngleByBallId.delete(item.id);
    const state = getBallRuntimeState(item);
    if (state.isFree) return;
    state.attachedPlayerId = null;
    state.isFree = true;
    state.path = [{ x: clampNormalizedValue(item.x), y: clampNormalizedValue(item.y) }];
    setItemWorldPosition(item, mapper);
  }

  function handlePossessionPassTap(player: TacticalPlayer): void {
    if (surfaceVariant !== "tactical" || isPlaybackInputLocked()) return;
    const ball = findPrimaryBallItem();
    if (!ball) return;
    applyBallRuntimeStateToItem(ball);
    const state = getBallRuntimeState(ball);
    const currentHolderPlayerId = state.isFree ? null : state.attachedPlayerId;
    if (!currentHolderPlayerId || currentHolderPlayerId === player.id) {
      attachPrimaryBallToPlayer(player);
      return;
    }

    const receiverAttachedPoint = getAttachedBallPositionForPlayer(player);
    const passStartSnapshot = captureCurrentSnapshot();
    const passTargetSnapshot = cloneSnapshot(passStartSnapshot);
    const passTargetBall = passTargetSnapshot.football.find((entry) => entry.id === ball.id);
    if (!passTargetBall) {
      attachPrimaryBallToPlayer(player);
      return;
    }
    // Snapshots stay canonical; the presented carry side is handed to the
    // timeline separately so the pass still leaves from where the ball is drawn.
    const canonicalStart = getAttachedBallPositionForPlayerId(currentHolderPlayerId) ?? { x: ball.x, y: ball.y };
    const passStartPoint = {
      x: clampNormalizedValue(canonicalStart.x),
      y: clampNormalizedValue(canonicalStart.y),
    };
    const passTargetPoint = {
      x: clampNormalizedValue(receiverAttachedPoint.x),
      y: clampNormalizedValue(receiverAttachedPoint.y),
    };
    passTargetBall.x = passTargetPoint.x;
    passTargetBall.y = passTargetPoint.y;
    passTargetBall.attachedPlayerId = null;
    passTargetBall.isFree = true;
    passTargetBall.path = [passStartPoint, passTargetPoint];
    startPlayback([passStartSnapshot, passTargetSnapshot], {
      kind: "possession-pass",
      possessionReceiverId: player.id,
      initialCarryAngleByBallId: new Map(presentedCarryAngleByBallId),
    });
  }

  function updateAttachedBallsForPlayer(playerId: string): void {
    for (const item of tacticalItems) {
      if (!isBallItem(item)) continue;
      const state = getBallRuntimeState(item);
      if (state.isFree || state.attachedPlayerId !== playerId) continue;
      applyBallRuntimeStateToItem(item);
      setItemWorldPosition(item, mapper);
    }
  }

  function isFreeBallInteractionEnabled(item: TacticalSurfaceItem): boolean {
    if (!isBallItem(item)) return false;
    const state = getBallRuntimeState(item);
    return (
      surfaceVariant === "tactical" &&
      state.isFree &&
      activeWhiteboardTool === "move" &&
      !isPlaybackInputLocked()
    );
  }

  function canInteractWithTacticalItem(item: TacticalSurfaceItem): boolean {
    if (isBallItem(item)) {
      return isFreeBallInteractionEnabled(item);
    }
    return isItemInteractionEnabled();
  }

  function updateDraggedPlayerFromEvent(event: unknown): void {
    if (!activeDrag || activeDrag.type !== "player" || isPlaybackInputLocked()) return;
    // Shape Lock "select" mode is tap-to-toggle only — a coach's finger
    // drifting past the drag threshold while trying to tap a player must
    // never reposition them. Ignoring movement here keeps hasCrossedThreshold
    // false, so pointerup's tap handler (toggleShapeMember) always fires
    // instead of silently moving the player.
    if (shapeLockMode === "select") return;
    const activePlayerId = activeDrag.playerId;
    if (activeWhiteboardTool !== "move") return;
    if (!isMatchingActivePointer(event)) return;

    const stagePoint = getStagePointFromEvent(event, app.stage);
    if (!stagePoint) return;
    if (!hasExceededDragThreshold(event, activeDrag)) return;
    if (!activeDrag.hasCrossedThreshold) {
      activeDrag.hasCrossedThreshold = true;
      const dragPlayer = players.find((player) => player.id === activePlayerId);
      if (dragPlayer) {
        setPlayerDragVisualTarget(dragPlayer, true);
      }
      beginShapeDragIfApplicable(activePlayerId);
      syncWhiteboardTokenInputMode();
      renderPlayerOriginGraphic();
    }

    const worldPoint = mapper.viewportToWorld({ x: stagePoint.x, y: stagePoint.y });
    const boundedWorld = {
      x: clampWorld(worldPoint.x, WORLD_SIZE.width),
      y: clampWorld(worldPoint.y, WORLD_SIZE.height),
    };

    const normalized = mapper.worldToNormalized(boundedWorld);
    const dragPlayer = players.find((player) => player.id === activePlayerId);
    if (!dragPlayer) {
      activeDrag = null;
      clearPlayerOriginGraphic();
      return;
    }

    // Shape Lock: translate every linked member by one shared, boundary-clamped
    // delta so the group moves together and keeps its spacing.
    if (shapeDragStart) {
      const intendedAnchor: ShapePoint = {
        x: Math.max(NORMALIZED_MIN, Math.min(NORMALIZED_MAX, normalized.x)),
        y: Math.max(NORMALIZED_MIN, Math.min(NORMALIZED_MAX, normalized.y)),
      };
      const delta = computeSharedDelta(
        shapeDragStart.positions,
        shapeDragStart.anchor,
        intendedAnchor,
        NORMALIZED_MIN,
        NORMALIZED_MAX,
      );
      for (const player of players) {
        const start = shapeDragStart.positions.get(player.id);
        if (!start) continue;
        player.current = { x: start.x + delta.dx, y: start.y + delta.dy };
        setTokenWorldPositionForPoint(player, player.current, mapper);
        updateAttachedBallsForPlayer(player.id);
      }
      renderShapeGuideGraphic();
      renderPlayerOriginGraphic();
      return;
    }

    dragPlayer.current = {
      x: Math.max(NORMALIZED_MIN, Math.min(NORMALIZED_MAX, normalized.x)),
      y: Math.max(NORMALIZED_MIN, Math.min(NORMALIZED_MAX, normalized.y)),
    };
    setTokenWorldPositionForPoint(dragPlayer, dragPlayer.current, mapper);
    updateAttachedBallsForPlayer(dragPlayer.id);
    renderPlayerOriginGraphic();
  }

  function syncWhiteboardTokenInputMode(): void {
    if (!isDrawingEnabledSurface) return;
    const canInteractItems = isItemInteractionEnabled();
    // While an Angled Zone is edited the input layer takes every press, so
    // players, balls and items can never be moved by accident.
    const isAngledZoneEditing = editingAngledZoneId != null;
    const isDrawingInteractionActive =
      (activeWhiteboardTool !== "move" || isFreeDrawCaptureMode || isAngledZoneEditing) && !isPlaybackInputLocked();
    let draggingItemId: string | null = null;
    let draggingPlayerId: string | null = null;
    if (activeDrag && activeDrag.type === "item" && activeDrag.hasCrossedThreshold) {
      draggingItemId = activeDrag.itemId;
    }
    if (activeDrag && activeDrag.type === "player" && activeDrag.hasCrossedThreshold) {
      draggingPlayerId = activeDrag.playerId;
    }
    for (const item of tacticalItems) {
      const isCurrentItemDragging = draggingItemId === item.id;
      const canInteractWithItem = canInteractWithTacticalItem(item) && !isAngledZoneEditing;
      item.graphic.eventMode = canInteractWithItem ? "static" : "none";
      item.graphic.cursor = isCurrentItemDragging ? "grabbing" : canInteractWithItem ? "grab" : "default";
    }
    if (!canInteractItems && selectedItemId !== null) {
      setSelectedItemId(null);
      renderTacticalItems();
    }
    const canDragPlayers =
      activeWhiteboardTool === "move" && !isPlaybackInputLocked() && !isFreeDrawCaptureMode && !isAngledZoneEditing;
    const canSelectFreeDrawPlayers = surfaceVariant === "tactical" && isFreeDrawCaptureMode && !isPlaybackInputLocked();
    for (const player of players) {
      const isCurrentPlayerDragging = draggingPlayerId === player.id;
      player.token.eventMode = canDragPlayers || canSelectFreeDrawPlayers ? "static" : "none";
      player.token.cursor = isCurrentPlayerDragging
        ? "grabbing"
        : canDragPlayers
          ? "grab"
          : canSelectFreeDrawPlayers
            ? "pointer"
            : "default";
    }
    whiteboardInputLayer.eventMode = isDrawingInteractionActive ? "static" : "none";
    whiteboardInputLayer.cursor =
      isFreeDrawCaptureMode || activeWhiteboardTool !== "eraser" ? "crosshair" : "not-allowed";
  }

  function clearPlayerOriginGraphic(): void {
    playerOriginGraphic.clear();
  }

  function emitShapeLockChange(): void {
    options.onShapeLockChange?.({ mode: shapeLockMode, memberIds: [...shapeMemberIds] });
  }

  function clearShapeGuideGraphic(): void {
    shapeGuideGraphic.clear();
  }

  function renderShapeGuideGraphic(): void {
    clearShapeGuideGraphic();
    if (surfaceVariant !== "tactical") return;
    if (shapeLockMode === "off") return;
    if (isPlaybackInputLocked()) return;
    if (shapeMemberIds.size < 2) return;

    const memberPoints: ShapePoint[] = [];
    for (const player of players) {
      if (shapeMemberIds.has(player.id)) {
        memberPoints.push({ x: player.current.x, y: player.current.y });
      }
    }
    if (memberPoints.length < 2) return;

    const ordered = orderMembersForGuide(memberPoints).map((point) =>
      mapper.normalizedToWorld(point),
    );
    const first = ordered[0];
    shapeGuideGraphic.moveTo(first.x, first.y);
    for (let index = 1; index < ordered.length; index += 1) {
      shapeGuideGraphic.lineTo(ordered[index].x, ordered[index].y);
    }
    if (ordered.length > 2) {
      shapeGuideGraphic.lineTo(first.x, first.y);
    }
    // Quiet neutral grey outline — an editing aid, not a tactical mark.
    shapeGuideGraphic.stroke({
      color: 0x94a3b8,
      alpha: 0.5,
      width: 0.5,
      cap: "round",
      join: "round",
      alignment: 0.5,
    });
    for (const point of ordered) {
      shapeGuideGraphic.circle(point.x, point.y, 0.7).fill({ color: 0x94a3b8, alpha: 0.3 });
    }
  }

  function toggleShapeMember(playerId: string): void {
    if (!players.some((player) => player.id === playerId)) return;
    if (shapeMemberIds.has(playerId)) {
      shapeMemberIds.delete(playerId);
    } else {
      if (shapeMemberIds.size >= SHAPE_LOCK_MAX_MEMBERS) return;
      shapeMemberIds.add(playerId);
    }
    renderShapeGuideGraphic();
    emitShapeLockChange();
  }

  function releaseShapeLock(): void {
    if (shapeLockMode === "off" && shapeMemberIds.size === 0) return;
    shapeLockMode = "off";
    shapeMemberIds.clear();
    shapeDragStart = null;
    clearShapeGuideGraphic();
    emitShapeLockChange();
  }

  function setShapeLockModeInternal(mode: ShapeLockMode): void {
    if (surfaceVariant !== "tactical") return;
    if (mode === "off") {
      releaseShapeLock();
      return;
    }
    if (mode === shapeLockMode) return;
    // Mutually exclusive with Shape Links selection — both intercept player taps.
    setShapeLinkSelectModeInternal(false);
    releaseActiveDrag();
    clearSelectedItem();
    setSelectedPracticeArea(null);
    shapeLockMode = mode;
    shapeDragStart = null;
    renderShapeGuideGraphic();
    emitShapeLockChange();
  }

  /**
   * At the start of a linked drag, snapshot the live position of every member.
   * The shared delta is measured from these start positions on each move, so any
   * prior individual fine-tuning is naturally captured as the new shape.
   */
  function beginShapeDragIfApplicable(draggedId: string): void {
    shapeDragStart = null;
    if (shapeLockMode !== "active") return;
    if (!shapeMemberIds.has(draggedId)) return;
    if (shapeMemberIds.size < 2) return;
    const positions = new Map<string, ShapePoint>();
    let anchor: ShapePoint | null = null;
    for (const player of players) {
      if (!shapeMemberIds.has(player.id)) continue;
      const point = { x: player.current.x, y: player.current.y };
      positions.set(player.id, point);
      if (player.id === draggedId) anchor = point;
    }
    if (!anchor || positions.size < 2) return;
    shapeDragStart = { anchor, positions };
  }

  // Visual language for the tether: a quiet, neutral band distinct from every
  // color already claimed by shot outcomes and event families, since a Shape
  // Link is structure, not an event. Two stroke passes (soft outer glow, thin
  // brighter core) mirror the language already used for the drag-origin
  // trail below, kept subtle enough to sit behind live player movement.
  const SHAPE_LINK_BASE_SAG_WORLD = 1.4;
  const SHAPE_LINK_BASE_WIDTH_WORLD = 0.3;
  const SHAPE_LINK_COLOR = 0xe2e8f0;
  const SHAPE_LINK_GLOW_ALPHA = 0.1;
  const SHAPE_LINK_CORE_ALPHA = 0.24;

  function emitShapeLinksChange(): void {
    options.onShapeLinksChange?.({
      isSelectMode: isShapeLinkSelectMode,
      selectedCount: shapeLinkSelectionOrder.length,
      isSelectionClosed: shapeLinkSelectionClosed,
      showShapeLinks,
      links: shapeLinks.map((link) => ({
        id: link.id,
        memberCount: link.memberIds.length,
        visible: link.visible,
        closed: link.closed,
      })),
    });
  }

  /** Phase-0 (rest) position for a member — the fixed baseline tether tension is measured against. */
  function getPhaseZeroPositionForPlayer(playerId: string): NormalizedPoint | null {
    const point = startPositions.players.find((entry) => entry.id === playerId);
    if (!point) return null;
    return { x: clampNormalizedValue(point.x), y: clampNormalizedValue(point.y) };
  }

  function clearShapeLinksGraphic(): void {
    shapeLinksGraphic.clear();
  }

  /**
   * Redraws every visible Shape Link as one continuous soft elastic tether.
   * Pure rendering: reads player.current (already computed by
   * playback/dragging) and phase-0 rest positions, and never writes back to
   * either. Called every tick so tethers stay live-synced during both
   * playback and manual editing.
   *
   * Each link's whole chain is traced as a single path and stroked once per
   * pass (glow, then core) — not per member-to-member segment — so an
   * interior linked player never gets its own cap/seam. Round caps only ever
   * land at the two ends of the whole unit. Tension (and so width and sag)
   * is computed once for the entire chain (computeChainTetherSegments), not
   * per pair, so a stretch anywhere in the group reads as the whole band
   * flexing together — one connected unit, not a series of joined links.
   */
  function renderShapeLinksGraphic(): void {
    clearShapeLinksGraphic();
    if (surfaceVariant !== "tactical") return;
    if (!showShapeLinks || shapeLinks.length === 0) return;

    for (const link of shapeLinks) {
      if (!link.visible) continue;
      const liveWorld: ShapePoint[] = [];
      const restWorld: ShapePoint[] = [];
      for (const memberId of link.memberIds) {
        const player = players.find((candidate) => candidate.id === memberId);
        const restPoint = getPhaseZeroPositionForPlayer(memberId);
        if (!player || !restPoint) continue;
        liveWorld.push(mapper.normalizedToWorld(player.current));
        restWorld.push(mapper.normalizedToWorld(restPoint));
      }
      if (liveWorld.length < 2) continue;

      const segments = computeChainTetherSegments(
        liveWorld,
        restWorld,
        SHAPE_LINK_BASE_SAG_WORLD,
        link.closed,
      );
      if (segments.length === 0) continue;

      // Every segment already shares one tension (computeChainTetherSegments
      // propagates it across the whole chain), so any segment's reading works.
      const widthScale = tensionToWidthScale(segments[0].tension);
      const first = segments[0].from;
      const traceChain = (): void => {
        shapeLinksGraphic.moveTo(first.x, first.y);
        for (const segment of segments) {
          shapeLinksGraphic.quadraticCurveTo(segment.control.x, segment.control.y, segment.to.x, segment.to.y);
        }
        // Closing pairs already end back at `first`; closePath() tells the
        // stroker this is one closed contour so the seam gets a smooth join
        // instead of treating the coincident start/end as two open caps.
        if (link.closed && segments.length >= 3) {
          shapeLinksGraphic.closePath();
        }
      };

      traceChain();
      shapeLinksGraphic.stroke({
        color: SHAPE_LINK_COLOR,
        alpha: SHAPE_LINK_GLOW_ALPHA,
        width: SHAPE_LINK_BASE_WIDTH_WORLD * widthScale * 2.4,
        cap: "round",
        join: "round",
        alignment: 0.5,
      });
      traceChain();
      shapeLinksGraphic.stroke({
        color: SHAPE_LINK_COLOR,
        alpha: SHAPE_LINK_CORE_ALPHA,
        width: SHAPE_LINK_BASE_WIDTH_WORLD * widthScale,
        cap: "round",
        join: "round",
        alignment: 0.5,
      });
    }
  }

  /**
   * A coach draws a Shape Link by tapping players in order — there is no
   * separate chain/loop mode to pick. Tapping a new player appends it to the
   * chain. Re-tapping the *first* player once at least 3 members are
   * selected closes the loop (adds exactly one edge, last back to first);
   * below 3 members that tap is a no-op, since closing 1 or 2 points is
   * meaningless. Any other repeat tap (an already-selected interior member)
   * is ignored — mistakes are corrected via Cancel, not by re-tapping.
   * Once closed, further taps are ignored; Done/Cancel are the only next steps.
   */
  function handleShapeLinkPlayerTap(playerId: string): void {
    if (!players.some((player) => player.id === playerId)) return;
    if (shapeLinkSelectionClosed) return;

    if (shapeLinkSelectionOrder.length === 0) {
      shapeLinkSelectionOrder.push(playerId);
      emitShapeLinksChange();
      return;
    }

    const firstMemberId = shapeLinkSelectionOrder[0];
    if (playerId === firstMemberId) {
      if (shapeLinkSelectionOrder.length >= 3) {
        shapeLinkSelectionClosed = true;
        emitShapeLinksChange();
      }
      return;
    }

    if (shapeLinkSelectionOrder.includes(playerId)) return;
    if (shapeLinkSelectionOrder.length >= SHAPE_LINK_MAX_MEMBERS) return;
    shapeLinkSelectionOrder.push(playerId);
    emitShapeLinksChange();
  }

  function setShapeLinkSelectModeInternal(enabled: boolean): void {
    if (surfaceVariant !== "tactical") return;
    if (enabled === isShapeLinkSelectMode) return;
    if (enabled) {
      // Mutually exclusive with Shape Lock editing — both intercept player taps.
      releaseShapeLock();
      releaseActiveDrag();
      clearSelectedItem();
      setSelectedPracticeArea(null);
    } else {
      shapeLinkSelectionOrder.length = 0;
      shapeLinkSelectionClosed = false;
    }
    isShapeLinkSelectMode = enabled;
    emitShapeLinksChange();
  }

  function createShapeLinkFromSelectionInternal(): void {
    if (!isShapeLinkSelectMode || shapeLinkSelectionOrder.length < 2) return;
    shapeLinkCounter += 1;
    const memberIds = [...shapeLinkSelectionOrder];
    const closed = shapeLinkSelectionClosed;
    shapeLinks = [
      ...shapeLinks,
      { id: `shape-link-${shapeLinkCounter}-${Date.now()}`, memberIds, visible: true, closed },
    ];
    isShapeLinkSelectMode = false;
    shapeLinkSelectionOrder.length = 0;
    shapeLinkSelectionClosed = false;
    renderShapeLinksGraphic();
    emitShapeLinksChange();
  }

  function deleteShapeLinkInternal(shapeLinkId: string): void {
    const nextShapeLinks = shapeLinks.filter((link) => link.id !== shapeLinkId);
    if (nextShapeLinks.length === shapeLinks.length) return;
    shapeLinks = nextShapeLinks;
    renderShapeLinksGraphic();
    emitShapeLinksChange();
  }

  function setShapeLinksVisibleInternal(visible: boolean): void {
    if (visible === showShapeLinks) return;
    showShapeLinks = visible;
    renderShapeLinksGraphic();
    emitShapeLinksChange();
  }

  /** Drops members that no longer resolve to a player (e.g. after roster resize) and any link left with under 2. */
  function pruneShapeLinksForRoster(): void {
    shapeLinks = shapeLinks
      .map((link) => ({
        ...link,
        memberIds: link.memberIds.filter((memberId) => players.some((player) => player.id === memberId)),
      }))
      .filter((link) => link.memberIds.length >= 2);
    renderShapeLinksGraphic();
    emitShapeLinksChange();
  }

  function getCurrentPhaseStartSnapshot(): PhaseSnapshot {
    const latestPhase = phases[phases.length - 1];
    return latestPhase ?? startPositions;
  }

  function getPhaseStartPositionForPlayer(playerId: string): NormalizedPoint | null {
    const phaseStartSnapshot = getCurrentPhaseStartSnapshot();
    const phaseStartPoint = phaseStartSnapshot.players.find((entry) => entry.id === playerId);
    if (!phaseStartPoint) return null;
    return {
      x: clampNormalizedValue(phaseStartPoint.x),
      y: clampNormalizedValue(phaseStartPoint.y),
    };
  }

  function renderPlayerOriginGraphic(): void {
    clearPlayerOriginGraphic();
    const dragState = activeDrag;
    if (!dragState || dragState.type !== "player") return;
    if (isPlaybackInputLocked()) return;
    if (!dragState.hasCrossedThreshold) return;
    const draggedPlayer = players.find((player) => player.id === dragState.playerId);
    if (!draggedPlayer) return;
    const phaseStartPoint = getPhaseStartPositionForPlayer(dragState.playerId);
    if (!phaseStartPoint) return;
    const startWorld = mapper.normalizedToWorld(phaseStartPoint);
    const currentWorld = mapper.normalizedToWorld(draggedPlayer.current);
    const travelDistance = Math.hypot(currentWorld.x - startWorld.x, currentWorld.y - startWorld.y);
    if (travelDistance < 0.24) return;
    const lineColor = PLAYER_ORIGIN_LINE_COLOR_BY_TEAM[draggedPlayer.teamColor] ?? 0x94a3b8;
    playerOriginGraphic
      .moveTo(startWorld.x, startWorld.y)
      .lineTo(currentWorld.x, currentWorld.y)
      .stroke({
        color: lineColor,
        alpha: 0.18,
        width: 0.84,
        cap: "round",
        join: "round",
        alignment: 0.5,
      })
      .moveTo(startWorld.x, startWorld.y)
      .lineTo(currentWorld.x, currentWorld.y)
      .stroke({
        color: lineColor,
        alpha: 0.42,
        width: 0.34,
        cap: "round",
        join: "round",
        alignment: 0.5,
      })
      .circle(startWorld.x, startWorld.y, 0.6)
      .fill({ color: lineColor, alpha: 0.14 })
      .stroke({
        color: lineColor,
        alpha: 0.46,
        width: 0.16,
        alignment: 0.5,
      });
  }

  function getBoundedWorldPointFromEvent(event: unknown): { x: number; y: number } | null {
    const stagePoint = getStagePointFromEvent(event, app.stage);
    if (!stagePoint) return null;
    const worldPoint = mapper.viewportToWorld({ x: stagePoint.x, y: stagePoint.y });
    return {
      x: clampWorld(worldPoint.x, WORLD_SIZE.width),
      y: clampWorld(worldPoint.y, WORLD_SIZE.height),
    };
  }

  function getBoundedNormalizedPointFromEvent(event: unknown): NormalizedPoint | null {
    const worldPoint = getBoundedWorldPointFromEvent(event);
    if (!worldPoint) return null;
    const normalized = mapper.worldToNormalized(worldPoint);
    return {
      x: clampNormalizedValue(normalized.x),
      y: clampNormalizedValue(normalized.y),
    };
  }

  function setItemWorldPosition(
    item: Pick<TacticalSurfaceItem, "x" | "y" | "rotation" | "scale" | "graphic" | "selectionGraphic">,
    itemMapper: ReturnType<typeof createWorldViewport>,
  ): void {
    const worldPoint = itemMapper.normalizedToWorld({ x: item.x, y: item.y });
    item.graphic.position.set(worldPoint.x, worldPoint.y);
    item.selectionGraphic.position.set(worldPoint.x, worldPoint.y);
    // Counter-rotate the presentation by the world rotation (0 in landscape) so
    // every equipment sprite stays upright in portrait, exactly like player
    // tokens. Presentation only: the stored item.rotation is left untouched, so
    // saved coordinates/rotation and landscape rendering are unchanged.
    item.graphic.rotation = (item.rotation ?? 0) - worldRotationRadians;
    item.graphic.scale.set(item.scale ?? 1);
    item.selectionGraphic.rotation = (item.rotation ?? 0) - worldRotationRadians;
    item.selectionGraphic.scale.set(item.scale ?? 1);
  }

  function findTacticalItemById(itemId: string): TacticalSurfaceItem | null {
    return tacticalItems.find((item) => item.id === itemId) ?? null;
  }

  function clampStrokeWidth(value: number, min: number, max: number): number {
    return Math.max(min, Math.min(max, value));
  }

  function drawBallGroundingShadows(
    graphic: Graphics,
    radius: number,
    options: {
      castYOffset: number;
      castXScale: number;
      castYScale: number;
      castAlpha: number;
      contactYOffset: number;
      contactXScale: number;
      contactYScale: number;
      contactAlpha: number;
    },
  ): void {
    graphic
      .ellipse(0, radius * options.castYOffset, radius * options.castXScale, radius * options.castYScale)
      .fill({ color: 0x020617, alpha: options.castAlpha });
    graphic
      .ellipse(0, radius * options.contactYOffset, radius * options.contactXScale, radius * options.contactYScale)
      .fill({ color: 0x020617, alpha: options.contactAlpha });
  }

  // Custom in-house renderer inspired by real GAA football characteristics.
  // This is procedural tactical artwork and does not copy branded ball graphics.
  function drawPremiumFootball(graphic: Graphics, radius: number): void {
    const shellStroke = clampStrokeWidth(radius * 0.12, 0.2, 0.34);
    const panelBandStroke = clampStrokeWidth(radius * 0.12, 0.19, 0.28);
    const seamStroke = clampStrokeWidth(radius * 0.1, 0.17, 0.24);

    drawBallGroundingShadows(graphic, radius, {
      castYOffset: 0.6,
      castXScale: 1.06,
      castYScale: 0.36,
      castAlpha: 0.12,
      contactYOffset: 0.84,
      contactXScale: 0.78,
      contactYScale: 0.23,
      contactAlpha: 0.2,
    });

    // Experiment: token-material-inspired tonal confidence with football panel identity.
    graphic
      .circle(0, 0, radius)
      .fill(0xaab3bb)
      .circle(0, -radius * 0.015, radius * 0.92)
      .fill(0xf5f4ee)
      .stroke({ color: 0x69747e, width: shellStroke, alpha: 0.88, alignment: 0.5 });

    graphic
      .ellipse(radius * 0.03, radius * 0.53, radius * 0.76, radius * 0.34)
      .fill({ color: 0x6c7781, alpha: 0.19 });
    graphic
      .ellipse(-radius * 0.32, -radius * 0.35, radius * 0.48, radius * 0.27)
      .fill({ color: 0xffffff, alpha: 0.45 });
    graphic
      .ellipse(-radius * 0.1, -radius * 0.56, radius * 0.24, radius * 0.1)
      .fill({ color: 0xffffff, alpha: 0.22 });

    // Subtle tonal hoop/panel cues (low contrast) for premium tactical abstraction.
    graphic
      .arc(0, 0, radius * 0.69, Math.PI * 0.22, Math.PI * 0.78)
      .stroke({ color: 0x7b8792, width: panelBandStroke, alpha: 0.34, cap: "round", join: "round" });
    graphic
      .arc(0, 0, radius * 0.69, Math.PI * 1.22, Math.PI * 1.78)
      .stroke({ color: 0x7b8792, width: panelBandStroke, alpha: 0.34, cap: "round", join: "round" });

    const panelRidgeStroke = clampStrokeWidth(panelBandStroke * 0.42, 0.12, 0.18);
    graphic
      .arc(0, 0, radius * 0.69, Math.PI * 0.24, Math.PI * 0.76)
      .stroke({ color: 0xf7f8f8, width: panelRidgeStroke, alpha: 0.22, cap: "round", join: "round" });
    graphic
      .arc(0, 0, radius * 0.69, Math.PI * 1.24, Math.PI * 1.76)
      .stroke({ color: 0xf7f8f8, width: panelRidgeStroke, alpha: 0.22, cap: "round", join: "round" });

    graphic
      .moveTo(-radius * 0.61, -radius * 0.03)
      .lineTo(-radius * 0.23, radius * 0.03)
      .moveTo(radius * 0.61, -radius * 0.03)
      .lineTo(radius * 0.23, radius * 0.03)
      .stroke({ color: 0x6f7c87, width: seamStroke, alpha: 0.42, cap: "round", join: "round" });
    graphic
      .moveTo(0, -radius * 0.56)
      .lineTo(0, -radius * 0.29)
      .moveTo(0, radius * 0.29)
      .lineTo(0, radius * 0.56)
      .stroke({ color: 0x6f7c87, width: seamStroke, alpha: 0.3, cap: "round", join: "round" });
  }

  // Custom in-house renderer inspired by real sliotar seam/ridge behavior.
  // This remains original tactical artwork and does not copy branded assets.
  function drawPremiumSliotar(graphic: Graphics, radius: number): void {
    const shellStroke = clampStrokeWidth(radius * 0.14, 0.21, 0.34);
    const seamBandStroke = clampStrokeWidth(radius * 0.17, 0.2, 0.32);

    drawBallGroundingShadows(graphic, radius, {
      castYOffset: 0.57,
      castXScale: 0.92,
      castYScale: 0.31,
      castAlpha: 0.12,
      contactYOffset: 0.79,
      contactXScale: 0.66,
      contactYScale: 0.2,
      contactAlpha: 0.2,
    });

    graphic
      .circle(0, 0, radius)
      .fill(0xca8a04)
      .circle(0, -radius * 0.01, radius * 0.91)
      .fill(0xfacc15)
      .stroke({ color: 0x6d5a1f, width: shellStroke, alpha: 0.92, alignment: 0.5 });
    graphic
      .ellipse(radius * 0.04, radius * 0.52, radius * 0.68, radius * 0.33)
      .fill({ color: 0x9b7a1e, alpha: 0.22 });
    graphic
      .ellipse(-radius * 0.3, -radius * 0.34, radius * 0.42, radius * 0.25)
      .fill({ color: 0xfff4b0, alpha: 0.5 });
    graphic
      .ellipse(-radius * 0.1, -radius * 0.55, radius * 0.21, radius * 0.1)
      .fill({ color: 0xfff8cc, alpha: 0.24 });

    // Two readable curved seam bands are the key sliotar identity cue at tactical scale.
    graphic
      .moveTo(-radius * 0.82, -radius * 0.17)
      .quadraticCurveTo(0, -radius * 0.75, radius * 0.82, radius * 0.04)
      .stroke({ color: 0x1f2937, width: seamBandStroke, alpha: 0.54, cap: "round", join: "round" });
    graphic
      .moveTo(-radius * 0.82, radius * 0.12)
      .quadraticCurveTo(0, -radius * 0.47, radius * 0.82, radius * 0.32)
      .stroke({ color: 0x1f2937, width: seamBandStroke, alpha: 0.5, cap: "round", join: "round" });

    const seamRidgeStroke = clampStrokeWidth(seamBandStroke * 0.34, 0.13, 0.2);
    graphic
      .moveTo(-radius * 0.82, -radius * 0.18)
      .quadraticCurveTo(0, -radius * 0.71, radius * 0.82, radius * 0.01)
      .stroke({ color: 0xfde68a, width: seamRidgeStroke, alpha: 0.25, cap: "round", join: "round" });
    graphic
      .moveTo(-radius * 0.82, radius * 0.1)
      .quadraticCurveTo(0, -radius * 0.44, radius * 0.82, radius * 0.28)
      .stroke({ color: 0xfde68a, width: seamRidgeStroke, alpha: 0.22, cap: "round", join: "round" });
  }

  // Rugby ball cosmetic (V0): a different visual representation of the same
  // Slate ball entity as drawPremiumFootball/drawPremiumSliotar — same
  // attachment, carry, and pass mechanics, just a prolate-spheroid shape
  // with a central lace panel instead of a round shell.
  function drawPremiumRugbyBall(graphic: Graphics, radius: number): void {
    const rx = radius * 1.35;
    const ry = radius * 0.72;
    const shellStroke = clampStrokeWidth(radius * 0.13, 0.2, 0.32);
    const laceStroke = clampStrokeWidth(radius * 0.11, 0.17, 0.24);

    drawBallGroundingShadows(graphic, radius, {
      castYOffset: 0.62,
      castXScale: 1.1,
      castYScale: 0.32,
      castAlpha: 0.12,
      contactYOffset: 0.84,
      contactXScale: 0.82,
      contactYScale: 0.22,
      contactAlpha: 0.2,
    });

    graphic
      .ellipse(0, 0, rx, ry)
      .fill(0x7c4a24)
      .ellipse(0, -ry * 0.06, rx * 0.9, ry * 0.88)
      .fill(0x9a5f30)
      .stroke({ color: 0x4a2c14, width: shellStroke, alpha: 0.9, alignment: 0.5 });

    graphic
      .ellipse(-rx * 0.25, -ry * 0.32, rx * 0.34, ry * 0.22)
      .fill({ color: 0xffffff, alpha: 0.32 });

    // Central seam along the long axis.
    graphic
      .moveTo(-rx * 0.78, 0)
      .lineTo(rx * 0.78, 0)
      .stroke({ color: 0xf5efe0, width: laceStroke, alpha: 0.55, cap: "round" });

    // Lace ticks at the centre, like a real rugby ball's lace panel.
    const laceHalfWidth = ry * 0.42;
    const laceSpacing = rx * 0.11;
    for (let i = -2; i <= 2; i += 1) {
      const x = i * laceSpacing;
      graphic
        .moveTo(x, -laceHalfWidth * 0.5)
        .lineTo(x, laceHalfWidth * 0.5)
        .stroke({ color: 0xf5efe0, width: laceStroke * 0.7, alpha: 0.5, cap: "round" });
    }

    // Two curved panel seams either side of centre.
    graphic
      .moveTo(-rx * 0.7, -ry * 0.05)
      .quadraticCurveTo(-rx * 0.35, -ry * 0.5, 0, -ry * 0.02)
      .stroke({ color: 0x4a2c14, width: laceStroke * 0.6, alpha: 0.35, cap: "round" });
    graphic
      .moveTo(rx * 0.7, ry * 0.05)
      .quadraticCurveTo(rx * 0.35, ry * 0.5, 0, ry * 0.02)
      .stroke({ color: 0x4a2c14, width: laceStroke * 0.6, alpha: 0.35, cap: "round" });
  }

  function drawTacticalItemGraphic(graphic: Graphics, item: TacticalItem): void {
    graphic.clear();
    const shadowColor = 0x020617;
    if (item.type === "discCone") {
      graphic.ellipse(0, TACTICAL_ITEM_HALF_SIZE * 0.58, TACTICAL_ITEM_HALF_SIZE * 0.86, TACTICAL_ITEM_HALF_SIZE * 0.28).fill({ color: shadowColor, alpha: 0.14 });
      graphic.ellipse(0, 0, TACTICAL_ITEM_HALF_SIZE * 0.9, TACTICAL_ITEM_HALF_SIZE * 0.34).fill(0xfb923c).stroke({ color: 0xc2410c, width: 0.24 });
      return;
    }
    if (item.type === "cone") {
      graphic.ellipse(0, TACTICAL_ITEM_HALF_SIZE * 0.68, TACTICAL_ITEM_HALF_SIZE * 0.86, TACTICAL_ITEM_HALF_SIZE * 0.3).fill({ color: shadowColor, alpha: 0.16 });
      graphic
        .poly([
          -TACTICAL_ITEM_HALF_SIZE,
          TACTICAL_ITEM_HALF_SIZE,
          0,
          -TACTICAL_ITEM_HALF_SIZE,
          TACTICAL_ITEM_HALF_SIZE,
          TACTICAL_ITEM_HALF_SIZE,
        ])
        .fill(0xf59e0b)
        .stroke({ color: 0xb45309, width: 0.45 });
      return;
    }
    if (item.type === "pole") {
      graphic.ellipse(0, TACTICAL_ITEM_HALF_SIZE * 0.76, TACTICAL_ITEM_HALF_SIZE * 0.6, TACTICAL_ITEM_HALF_SIZE * 0.24).fill({ color: shadowColor, alpha: 0.16 });
      graphic
        .roundRect(-0.45, -TACTICAL_ITEM_HALF_SIZE, 0.9, TACTICAL_ITEM_HALF_SIZE * 2, 0.35)
        .fill(0xfde68a)
        .stroke({ color: 0x92400e, width: 0.32 });
      return;
    }
    if (item.type === "ladder") {
      const width = TACTICAL_ITEM_HALF_SIZE * 2.7;
      const height = TACTICAL_ITEM_HALF_SIZE * 1.35;
      const left = -width / 2;
      const top = -height / 2;
      graphic
        .roundRect(left, top, width, height, 0.28)
        .stroke({ color: 0x475569, width: 0.28 });
      const railInset = 0.42;
      const rungCount = 4;
      graphic
        .moveTo(left + railInset, top)
        .lineTo(left + railInset, top + height)
        .moveTo(left + width - railInset, top)
        .lineTo(left + width - railInset, top + height)
        .stroke({ color: 0x64748b, width: 0.26 });
      for (let rung = 1; rung <= rungCount; rung += 1) {
        const y = top + (height * rung) / (rungCount + 1);
        graphic
          .moveTo(left + railInset, y)
          .lineTo(left + width - railInset, y)
          .stroke({ color: 0x94a3b8, width: 0.24 });
      }
      graphic.ellipse(0, top + height + TACTICAL_ITEM_HALF_SIZE * 0.22, width * 0.34, TACTICAL_ITEM_HALF_SIZE * 0.2).fill({ color: shadowColor, alpha: 0.14 });
      return;
    }
    if (item.type === "hurdle") {
      const width = TACTICAL_ITEM_HALF_SIZE * 2.3;
      const height = TACTICAL_ITEM_HALF_SIZE * 1.3;
      graphic.ellipse(0, TACTICAL_ITEM_HALF_SIZE * 0.72, width * 0.35, TACTICAL_ITEM_HALF_SIZE * 0.22).fill({ color: shadowColor, alpha: 0.14 });
      graphic.roundRect(-width / 2, -height * 0.12, width, height * 0.22, 0.12).fill(0xef4444).stroke({ color: 0x991b1b, width: 0.2 });
      graphic.roundRect(-width / 2, -height * 0.12, width * 0.14, height, 0.1).fill(0xfca5a5).stroke({ color: 0x991b1b, width: 0.18 });
      graphic.roundRect(width / 2 - width * 0.14, -height * 0.12, width * 0.14, height, 0.1).fill(0xfca5a5).stroke({ color: 0x991b1b, width: 0.18 });
      return;
    }
    if (item.type === "tackleBag") {
      const width = TACTICAL_ITEM_HALF_SIZE * 2.2;
      const height = TACTICAL_ITEM_HALF_SIZE * 1.55;
      graphic
        .roundRect(-width / 2, -height / 2, width, height, 0.65)
        .fill(0x334155)
        .stroke({ color: 0x0f172a, width: 0.36 });
      return;
    }
    if (item.type === "miniGoal") {
      const width = TACTICAL_ITEM_HALF_SIZE * 2.8;
      const height = TACTICAL_ITEM_HALF_SIZE * 1.7;
      const postThickness = 0.26;
      const left = -width / 2;
      const top = -height * 0.4;
      graphic.ellipse(0, top + height + TACTICAL_ITEM_HALF_SIZE * 0.34, width * 0.4, TACTICAL_ITEM_HALF_SIZE * 0.24).fill({ color: shadowColor, alpha: 0.14 });
      graphic
        .roundRect(left, top, postThickness, height, 0.08)
        .fill(0xf8fafc)
        .stroke({ color: 0x64748b, width: 0.12 });
      graphic
        .roundRect(left + width - postThickness, top, postThickness, height, 0.08)
        .fill(0xf8fafc)
        .stroke({ color: 0x64748b, width: 0.12 });
      graphic
        .roundRect(left, top, width, postThickness, 0.08)
        .fill(0xf8fafc)
        .stroke({ color: 0x64748b, width: 0.12 });
      graphic
        .roundRect(left + postThickness * 1.2, top + postThickness * 1.8, width - postThickness * 2.4, height - postThickness * 2.2, 0.12)
        .stroke({ color: 0x94a3b8, width: 0.12, alpha: 0.9 });
      const netLines = 3;
      for (let i = 1; i <= netLines; i += 1) {
        const x = left + (width * i) / (netLines + 1);
        graphic
          .moveTo(x, top + postThickness)
          .lineTo(x, top + height)
          .stroke({ color: 0xcbd5e1, width: 0.1, alpha: 0.78 });
      }
      for (let i = 1; i <= 2; i += 1) {
        const y = top + postThickness + ((height - postThickness) * i) / 3;
        graphic
          .moveTo(left + postThickness, y)
          .lineTo(left + width - postThickness, y)
          .stroke({ color: 0xcbd5e1, width: 0.1, alpha: 0.72 });
      }
      return;
    }
    if (item.type === "gaaGoal") {
      drawGaaGoalItem(graphic, TACTICAL_ITEM_HALF_SIZE);
      return;
    }
    if (item.type === "mannequin") {
      const bodyWidth = TACTICAL_ITEM_HALF_SIZE * 1.18;
      const bodyHeight = TACTICAL_ITEM_HALF_SIZE * 2.35;
      const bodyTop = -bodyHeight * 0.5;
      const headRadius = TACTICAL_ITEM_HALF_SIZE * 0.28;
      graphic.ellipse(0, bodyTop + bodyHeight + TACTICAL_ITEM_HALF_SIZE * 0.3, bodyWidth * 0.64, TACTICAL_ITEM_HALF_SIZE * 0.22).fill({ color: shadowColor, alpha: 0.14 });
      graphic
        .circle(0, bodyTop + headRadius + 0.04, headRadius)
        .fill(0xf9fafb)
        .stroke({ color: 0x64748b, width: 0.13 });
      graphic
        .roundRect(-bodyWidth / 2, bodyTop + headRadius * 2.1, bodyWidth, bodyHeight - headRadius * 2.1, 0.24)
        .fill(0xf8fafc)
        .stroke({ color: 0x64748b, width: 0.14 });
      graphic
        .roundRect(-bodyWidth * 0.18, bodyTop + headRadius * 2.2, bodyWidth * 0.36, bodyHeight - headRadius * 2.35, 0.12)
        .fill({ color: 0x94a3b8, alpha: 0.26 });
      const sideInset = bodyWidth * 0.28;
      graphic
        .moveTo(-bodyWidth / 2 + sideInset, bodyTop + headRadius * 2.3)
        .lineTo(-bodyWidth / 2 + sideInset, bodyTop + bodyHeight * 0.95)
        .moveTo(bodyWidth / 2 - sideInset, bodyTop + headRadius * 2.3)
        .lineTo(bodyWidth / 2 - sideInset, bodyTop + bodyHeight * 0.95)
        .stroke({ color: 0x94a3b8, width: 0.11, alpha: 0.68 });
      graphic
        .roundRect(-bodyWidth * 0.62, bodyTop + bodyHeight - 0.12, bodyWidth * 1.24, 0.24, 0.08)
        .fill(0xcbd5e1)
        .stroke({ color: 0x64748b, width: 0.1 });
      return;
    }
    if (item.type === "footballSmall" || item.type === "football" || item.type === "footballLarge") {
      drawPremiumFootball(graphic, resolveBallDrawRadius(item.type)!);
      return;
    }
    if (item.type === "sliotarSmall" || item.type === "sliotar" || item.type === "sliotarLarge") {
      drawPremiumSliotar(graphic, resolveBallDrawRadius(item.type)!);
      return;
    }
    if (item.type === "rugbyBall") {
      drawPremiumRugbyBall(graphic, resolveBallDrawRadius(item.type)!);
      return;
    }
  }

  function drawSelectedItemGraphic(graphic: Graphics, selected: boolean, radius = TACTICAL_ITEM_HALF_SIZE * 1.45): void {
    graphic.clear();
    if (!selected) return;
    graphic
      .circle(0, 0, radius)
      .stroke({ color: 0x7dd3fc, alpha: 0.92, width: 0.42 });
  }

  function renderTacticalItems(): void {
    if (surfaceVariant !== "tactical") return;
    for (const item of tacticalItems) {
      syncTacticalItemRenderLayer(item);
      applyBallRuntimeStateToItem(item);
      setItemWorldPosition(item, mapper);
      drawTacticalItemGraphic(item.graphic, item);
      drawSelectedItemGraphic(
        item.selectionGraphic,
        item.id === selectedItemId,
        item.type === "gaaGoal" ? gaaGoalOuterRadius(TACTICAL_ITEM_HALF_SIZE) : undefined,
      );
    }
  }

  function hasExceededDragThreshold(event: unknown, dragState: ActiveDragState): boolean {
    if (!dragState) return false;
    if (dragState.hasCrossedThreshold) return true;
    const startPoint = dragState.startStagePoint;
    if (!startPoint) return false;
    const stagePoint = getStagePointFromEvent(event, app.stage);
    if (!stagePoint) return false;
    const distance = Math.hypot(stagePoint.x - startPoint.x, stagePoint.y - startPoint.y);
    return distance >= TACTICAL_ITEM_DRAG_THRESHOLD_PX;
  }

  function beginItemDrag(item: TacticalSurfaceItem, event: unknown): void {
    if (!canInteractWithTacticalItem(item)) return;
    if (activeDrag) return;
    setSelectedItemId(item.id);
    const pointerId = getPointerIdFromEvent(event);
    const startStagePoint = getStagePointFromEvent(event, app.stage);
    const pointerNormalized = getBoundedNormalizedPointFromEvent(event);
    const pointerWorld = getBoundedWorldPointFromEvent(event);
    const itemWorld = mapper.normalizedToWorld(item);
    const dragOffset = pointerNormalized
      ? {
          x: item.x - pointerNormalized.x,
          y: item.y - pointerNormalized.y,
        }
      : { x: 0, y: 0 };
    const dragOffsetWorld = pointerWorld
      ? {
          x: itemWorld.x - pointerWorld.x,
          y: itemWorld.y - pointerWorld.y,
        }
      : { x: 0, y: 0 };
    activeDrag = {
      type: "item",
      itemId: item.id,
      dragOffset,
      dragOffsetWorld,
      lastAcceptedBallDragWorld: isBallItem(item) ? { x: itemWorld.x, y: itemWorld.y } : null,
      pointerId,
      startStagePoint,
      hasCrossedThreshold: false,
    };
    renderTacticalItems();
    syncWhiteboardTokenInputMode();
  }

  function bindTacticalItemPointerDown(item: TacticalSurfaceItem): void {
    item.graphic.on("pointerdown", (event) => {
      beginItemDrag(item, event);
    });
  }

  /**
   * Free Multi-Ball: the one place selectedItemId is mutated, so
   * options.onSelectedItemChange always fires exactly when selection
   * actually changes (used by the page to know which ball, if any, "Remove
   * Ball" should target once 2+ real balls exist).
   */
  function setSelectedItemId(nextId: string | null): void {
    if (selectedItemId === nextId) return;
    selectedItemId = nextId;
    options.onSelectedItemChange?.(selectedItemId);
  }

  function clearSelectedItem(): void {
    if (selectedItemId == null) return;
    setSelectedItemId(null);
    renderTacticalItems();
  }

  function upsertTacticalItems(nextItems: TacticalItem[]): void {
    if (surfaceVariant !== "tactical") return;
    const normalizedNextItems = nextItems.map(normalizeTacticalItem);
    const nextIds = new Set(normalizedNextItems.map((item) => item.id));

    for (let index = tacticalItems.length - 1; index >= 0; index -= 1) {
      const item = tacticalItems[index];
      if (!item || nextIds.has(item.id)) continue;
      item.graphic.removeAllListeners();
      item.graphic.destroy();
      item.selectionGraphic.destroy();
      ballStatesByItemId.delete(item.id);
      tacticalItems.splice(index, 1);
      if (selectedItemId === item.id) {
        setSelectedItemId(null);
      }
      if (activeDrag && activeDrag.type === "item" && activeDrag.itemId === item.id) {
        activeDrag = null;
      }
    }

    for (const nextItem of normalizedNextItems) {
      const existingItem = findTacticalItemById(nextItem.id);
      if (existingItem) {
        existingItem.type = nextItem.type;
        existingItem.x = nextItem.x;
        existingItem.y = nextItem.y;
        syncTacticalItemRenderLayer(existingItem);
        if (isBallItem(existingItem)) {
          getBallRuntimeState(existingItem);
        } else {
          ballStatesByItemId.delete(existingItem.id);
        }
        continue;
      }
      const graphic = new Graphics();
      graphic.eventMode = "none";
      const targetLayer = isBallItem(nextItem) ? ballLayer : itemsLayer;
      targetLayer.addChild(graphic);
      const selectionGraphic = new Graphics();
      selectionGraphic.eventMode = "none";
      itemSelectionLayer.addChild(selectionGraphic);
      const createdItem: TacticalSurfaceItem = {
        ...nextItem,
        graphic,
        selectionGraphic,
      };
      if (isBallItem(createdItem)) {
        getBallRuntimeState(createdItem);
      }
      setItemTouchHitArea(createdItem, mapper);
      bindTacticalItemPointerDown(createdItem);
      tacticalItems.push(createdItem);
    }

    renderTacticalItems();
    syncWhiteboardTokenInputMode();
  }

  /**
   * Free Multi-Ball: removes exactly one item by id, reusing
   * upsertTacticalItems's own removal path (which already cleans up
   * ballStatesByItemId/selectedItemId/activeDrag for the removed id) rather
   * than duplicating it. For a ball, also prunes its id from every phase
   * snapshot (see pruneBallFromPhaseSnapshots) — upsertTacticalItems has no
   * knowledge of phases at all, so that step must happen explicitly here.
   */
  function deleteTacticalItemById(id: string): void {
    if (surfaceVariant !== "tactical" || isPlaybackInputLocked()) return;
    const item = findTacticalItemById(id);
    if (!item) return;
    const wasBall = isBallItem(item);
    const remainingItems: TacticalItem[] = tacticalItems
      .filter((candidate) => candidate.id !== id)
      .map((candidate) => ({
        id: candidate.id,
        type: candidate.type,
        x: candidate.x,
        y: candidate.y,
        rotation: candidate.rotation,
        scale: candidate.scale,
      }));
    upsertTacticalItems(remainingItems);
    if (wasBall) {
      pruneBallFromPhaseSnapshots(id);
    }
  }

  /**
   * Free Multi-Ball: the public entry point for syncing the coach's live
   * item-editor state (setItems below), as opposed to upsertTacticalItems,
   * which is also called directly by importBoardState to restore a saved
   * board verbatim. This is deliberately the one path where "2+ real balls
   * now exist" rules apply, and only then (nextBallItems.length > 1) — with
   * 0 or 1 real balls this is a plain pass-through to upsertTacticalItems,
   * so adding the FIRST ball is untouched and matches legacy exactly (it
   * still never touches startPositions/phases until an explicit Set
   * Start/Add Phase, same as today). Once a second real ball exists:
   *
   *  - Any ball still attached is freed in place (see forceFreeBallItem) —
   *    attachment only makes sense with one ball.
   *  - A newly-added ball (an id in nextItems that wasn't in tacticalItems a
   *    moment ago) is backfilled into startPositions and every existing
   *    phase at its spawn position (see backfillNewBallIntoPhaseSnapshots),
   *    the same "falls back to current position" precedent
   *    normalizePhaseForRoster already applies to a newly added player.
   *
   * Loading a saved board never reaches either branch: importBoardState
   * populates tacticalItems directly and synchronously, before the page's
   * mirrored items-state update reaches this function on the next render, so
   * the diff below always finds nothing "new" in that case.
   */
  function syncItems(nextItems: TacticalItem[]): void {
    const previousBallIds = new Set(
      tacticalItems.filter((item) => isBallItem(item)).map((item) => item.id),
    );
    const nextBallItems = nextItems.filter((item) => isBallItem(item));
    const newlyAddedBallItems = nextBallItems.filter((item) => !previousBallIds.has(item.id));

    // Items already on the board keep their live position (see preserveLiveItemPositions).
    upsertTacticalItems(
      preserveLiveItemPositions(nextItems, new Map(tacticalItems.map((item) => [item.id, { x: item.x, y: item.y }] as const))),
    );

    // Scoped strictly to nextBallItems.length > 1: with 0 or 1 real balls
    // this must be a no-op, so the legacy single-ball path (where adding the
    // one ball never touches startPositions/phases until an explicit Set
    // Start/Add Phase) is left byte-for-byte unchanged.
    if (nextBallItems.length > 1) {
      for (const item of tacticalItems) {
        if (!isBallItem(item)) continue;
        forceFreeBallItem(item);
      }
      for (const addedItem of newlyAddedBallItems) {
        backfillNewBallIntoPhaseSnapshots(addedItem.id, {
          x: clampNormalizedValue(addedItem.x),
          y: clampNormalizedValue(addedItem.y),
        });
      }
      renderTacticalItems();
      syncWhiteboardTokenInputMode();
    }
  }

  function updateDraggedItemFromEvent(event: unknown): void {
    if (!activeDrag || activeDrag.type !== "item") return;
    if (!isMatchingActivePointer(event)) return;
    const itemId = activeDrag.itemId;
    const item = findTacticalItemById(itemId);
    if (!item) {
      activeDrag = null;
      return;
    }
    if (!canInteractWithTacticalItem(item)) return;
    if (!hasExceededDragThreshold(event, activeDrag)) return;
    activeDrag.hasCrossedThreshold = true;
    let normalized: NormalizedPoint;
    if (isBallItem(item)) {
      const pointerWorld = getBoundedWorldPointFromEvent(event);
      if (!pointerWorld) return;
      const targetWorld = {
        x: clampWorld(pointerWorld.x + activeDrag.dragOffsetWorld.x, WORLD_SIZE.width),
        y: clampWorld(pointerWorld.y + activeDrag.dragOffsetWorld.y, WORLD_SIZE.height),
      };
      const lastAcceptedWorld = activeDrag.lastAcceptedBallDragWorld ?? mapper.normalizedToWorld(item);
      // Suppress micro-jitter before we accept another drag sample.
      if (Math.hypot(targetWorld.x - lastAcceptedWorld.x, targetWorld.y - lastAcceptedWorld.y) < BALL_DRAG_DEADZONE_WORLD) {
        return;
      }
      activeDrag.lastAcceptedBallDragWorld = targetWorld;
      const currentWorld = mapper.normalizedToWorld(item);
      const distanceToTarget = Math.hypot(targetWorld.x - currentWorld.x, targetWorld.y - currentWorld.y);
      const smoothing = distanceToTarget >= BALL_DRAG_FAST_FOLLOW_DISTANCE_WORLD ? 1 : BALL_DRAG_SMOOTHING;
      const nextWorld = {
        x: currentWorld.x + (targetWorld.x - currentWorld.x) * smoothing,
        y: currentWorld.y + (targetWorld.y - currentWorld.y) * smoothing,
      };
      const nextNormalized = mapper.worldToNormalized(nextWorld);
      normalized = {
        x: clampNormalizedValue(nextNormalized.x),
        y: clampNormalizedValue(nextNormalized.y),
      };
    } else {
      const pointerNormalized = getBoundedNormalizedPointFromEvent(event);
      if (!pointerNormalized) return;
      normalized = {
        x: clampNormalizedValue(pointerNormalized.x + activeDrag.dragOffset.x),
        y: clampNormalizedValue(pointerNormalized.y + activeDrag.dragOffset.y),
      };
    }
    item.x = normalized.x;
    item.y = normalized.y;
    if (isBallItem(item)) {
      const state = getBallRuntimeState(item);
      state.attachedPlayerId = null;
      state.isFree = true;
      presentedCarryAngleByBallId.delete(item.id);
      appendBallMovementPathPoint(item);
    }
    setItemWorldPosition(item, mapper);
    options.onItemMove?.(item.id, normalized.x, normalized.y);
  }

  function releaseActiveDrag(): void {
    if (!activeDrag) return;
    if (activeDrag.type === "player") {
      const activeState = activeDrag;
      const playerId = activeState.playerId;
      const player = players.find((entry) => entry.id === playerId);
      if (player) {
        setPlayerDragVisualTarget(player, false);
        player.token.cursor = "grab";
      }
    } else if (activeDrag.type === "item") {
      const item = findTacticalItemById(activeDrag.itemId);
      if (item && isBallItem(item)) {
        appendBallMovementPathPoint(item);
        // Touch jitter cleanup: smooth this ball's freshly-captured raw path
        // once, here, at gesture end — the same sampleRoutePoints Catmull-Rom
        // pass player Draw Run already applies at its own commit point.
        // Per-ball: only the dragged item's own state.path is touched, never
        // another ball's. Endpoint-safe: captureCurrentSnapshot always
        // appends the ball's true live x/y as the final path element on top
        // of whatever is stored here, so smoothing this interior can never
        // shrink or overshoot the committed destination. A path with fewer
        // than 2 points is left as-is — sampleRoutePoints has nothing
        // meaningful to smooth yet, so a short, valid nudge is preserved
        // rather than have geometry manufactured for it.
        const state = getBallRuntimeState(item);
        if (state.path.length >= 2) {
          state.path = sampleRoutePoints(state.path);
        }
      }
    }
    activeDrag = null;
    shapeDragStart = null;
    clearPlayerOriginGraphic();
    syncWhiteboardTokenInputMode();
  }

  function renderAllWhiteboardDrawings(): void {
    if (!isDrawingEnabledSurface) return;
    tacticalDrawingController.render();
    renderPracticeAreaHandles();
    renderAngledZoneHandles();
    if (editingAngledZoneId && !angledZoneGesture) emitAngledZoneEdit();
    // Resize / rotation moves the area on screen: keep the page's bar placement current.
    if (selectedPracticeAreaId && !practiceAreaGesture) emitPracticeAreaSelection();
  }

  function resetActiveWhiteboardDrawing(): void {
    tacticalDrawingController.cancelActiveDraft();
  }

  function startWhiteboardDrawing(event: unknown): void {
    if (!isDrawingEnabledSurface || isPlaybackInputLocked() || activeDrag) return;
    if (activeWhiteboardTool === "move") return;
    const worldPoint = getBoundedWorldPointFromEvent(event);
    if (!worldPoint) return;
    tacticalDrawingController.handlePointerDown(worldPoint, getPointerIdFromEvent(event));
  }

  function updateWhiteboardDrawing(event: unknown): void {
    if (!isDrawingEnabledSurface || isPlaybackInputLocked() || activeDrag) return;
    if (activeWhiteboardTool === "move") return;
    const worldPoint = getBoundedWorldPointFromEvent(event);
    if (!worldPoint) return;
    tacticalDrawingController.handlePointerMove(worldPoint, getPointerIdFromEvent(event));
  }

  function endWhiteboardDrawing(event?: unknown): void {
    if (!isDrawingEnabledSurface || isPlaybackInputLocked() || activeDrag) return;
    if (activeWhiteboardTool === "move") return;
    const worldPoint = event == null ? null : getBoundedWorldPointFromEvent(event);
    const committed = tacticalDrawingController.handlePointerUp(
      worldPoint,
      event == null ? null : getPointerIdFromEvent(event),
    );
    // A new Angled Zone shows its corner handles straight away.
    if (committed?.kind === "angled-zone" && event != null) beginAngledZoneEdit(committed.id);
  }

  function eraseLastPenStroke(): void {
    if (!isDrawingEnabledSurface) return;
    tacticalDrawingController.deleteSelectedOrLast();
  }

  function setPlayerDragVisualTarget(player: TacticalPlayer, isDragging: boolean): void {
    player.dragScaleTarget = isDragging ? getDragPlayerTokenScale() : getIdlePlayerTokenScale();
    player.dragShadowAlphaTarget = isDragging
      ? PREMIUM_TOKEN_DRAG_SHADOW_ALPHA
      : PREMIUM_TOKEN_IDLE_SHADOW_ALPHA;
  }

  function animatePlayerDragVisuals(deltaMs: number): void {
    const blend = Math.min(1, Math.max(0.16, deltaMs / 72));
    for (const player of players) {
      const currentScale = player.token.scale.x;
      const nextScale = currentScale + (player.dragScaleTarget - currentScale) * blend;
      player.token.scale.set(nextScale, nextScale);

      const currentShadow = player.tokenShadow.alpha;
      player.tokenShadow.alpha =
        currentShadow + (player.dragShadowAlphaTarget - currentShadow) * blend;
    }
  }

  function cloneSnapshot(snapshot: PhaseSnapshot): PhaseSnapshot {
    return {
      players: snapshot.players.map((point) => ({
        id: point.id,
        x: point.x,
        y: point.y,
        ...(point.path ? { path: point.path.map((pathPoint) => ({ x: pathPoint.x, y: pathPoint.y })) } : {}),
      })),
      football: snapshot.football.map((point) => ({
        id: point.id,
        x: point.x,
        y: point.y,
        attachedPlayerId: point.attachedPlayerId ?? null,
        isFree: point.isFree,
        ...(point.path ? { path: point.path.map((pathPoint) => ({ x: pathPoint.x, y: pathPoint.y })) } : {}),
      })),
    };
  }

  /**
   * Aligns a snapshot's players to the CURRENT live roster, by id — never by
   * array position. Must only be called after `players` reflects the roster
   * this snapshot should be read against (e.g. after importBoardState has
   * finished rebuilding `players`). A player present in the live roster but
   * missing from `snapshot` (newly added, or a legacy/mismatched save) falls
   * back to their current live position with no path. A snapshot entry whose
   * id has no live counterpart (a removed player) is dropped.
   */
  function normalizePhaseForRoster(snapshot: PhaseSnapshot): PhaseSnapshot {
    const existingById = new Map(snapshot.players.map((entry) => [entry.id, entry] as const));
    const normalizedPlayers: PhasePlayerSnapshot[] = players.map((player) => {
      const existing = existingById.get(player.id);
      if (existing) {
        const path = (existing.path ?? [])
          .map((pathPoint) => ({
            x: clampNormalizedValue(pathPoint.x),
            y: clampNormalizedValue(pathPoint.y),
          }))
          .filter((pathPoint) => Number.isFinite(pathPoint.x) && Number.isFinite(pathPoint.y));
        return {
          id: player.id,
          x: clampNormalizedValue(existing.x),
          y: clampNormalizedValue(existing.y),
          ...(path.length > 0 ? { path } : {}),
        };
      }
      return { id: player.id, x: clampNormalizedValue(player.current.x), y: clampNormalizedValue(player.current.y) };
    });
    return {
      players: normalizedPlayers,
      football: snapshot.football
        .map((ball) => ({
          id: ball.id,
          x: clampNormalizedValue(ball.x),
          y: clampNormalizedValue(ball.y),
          attachedPlayerId:
            typeof ball.attachedPlayerId === "string" && ball.attachedPlayerId.trim().length > 0
              ? ball.attachedPlayerId.trim()
              : null,
          isFree: ball.isFree !== false,
          path: (ball.path ?? [])
            .map((pathPoint) => ({
              x: clampNormalizedValue(pathPoint.x),
              y: clampNormalizedValue(pathPoint.y),
            }))
            .filter((pathPoint) => Number.isFinite(pathPoint.x) && Number.isFinite(pathPoint.y)),
        }))
        .filter((ball) => ball.id.trim().length > 0)
        .map((ball) => {
          const normalizedBall: PhaseBallSnapshot = {
            id: ball.id,
            x: ball.x,
            y: ball.y,
            attachedPlayerId: ball.isFree ? null : ball.attachedPlayerId,
            isFree: ball.isFree,
          };
          if (ball.isFree && ball.path.length > 0) {
            normalizedBall.path = ball.path;
          }
          return normalizedBall;
        }),
    };
  }

  /**
   * Drops a removed player's entries from startPositions and every phase.
   * With id-based lookup elsewhere, stale entries are already harmless (they
   * simply never match a live player again) — this is hygiene, not a
   * correctness fix: it keeps saved boards from carrying dead weight for a
   * player who no longer exists, same spirit as pruneShapeLinksForRoster.
   */
  function prunePlayerFromPhaseSnapshots(playerId: string): void {
    startPositions = { ...startPositions, players: startPositions.players.filter((entry) => entry.id !== playerId) };
    phases = phases.map((phase) => ({ ...phase, players: phase.players.filter((entry) => entry.id !== playerId) }));
  }

  /**
   * Free Multi-Ball: the football-array counterpart of
   * prunePlayerFromPhaseSnapshots, called explicitly from
   * deleteTacticalItemById. Unlike a removed player (whose stale snapshot
   * entries are already harmless dead weight), a deleted ball must never
   * resurface — this guarantees goToPhase/undoPhase/Play/save-reopen have
   * nothing left anywhere in phase data to read for that id.
   */
  function pruneBallFromPhaseSnapshots(ballId: string): void {
    const next = pruneBallIdFromPhases(startPositions, phases, ballId);
    startPositions = next.startPositions;
    phases = next.phases;
  }

  /**
   * Free Multi-Ball: when a coach adds a ball while phases already exist,
   * backfills it into startPositions and every existing phase at its spawn
   * position — stationary until the coach gives it movement in a later
   * phase. Mirrors normalizePhaseForRoster's existing "newly added player
   * falls back to their current position" behaviour for players, applied to
   * balls. Idempotent per phase (skips a phase that already has this id).
   */
  function backfillNewBallIntoPhaseSnapshots(ballId: string, position: NormalizedPoint): void {
    const next = backfillBallIntoPhases(startPositions, phases, ballId, position);
    startPositions = next.startPositions;
    phases = next.phases;
  }

  function captureCurrentSnapshot(): PhaseSnapshot {
    return {
      players: players.map((player) => {
        const freeDrawPath = freeDrawPathByPlayerId.get(player.id);
        return {
          id: player.id,
          x: player.current.x,
          y: player.current.y,
          ...(freeDrawPath && freeDrawPath.length > 0
            ? { path: freeDrawPath.map((point) => ({ x: point.x, y: point.y })) }
            : {}),
        };
      }),
      football: tacticalItems
        .filter((item) => isBallItem(item))
        .map((item) => {
          applyBallRuntimeStateToItem(item);
          const state = getBallRuntimeState(item);
          // Snapshots always record the canonical carried point, never the
          // presented (direction-aware) one.
          const recorded = state.isFree
            ? { x: item.x, y: item.y }
            : getAttachedBallPositionForPlayerId(state.attachedPlayerId) ?? { x: item.x, y: item.y };
          const point = {
            x: clampNormalizedValue(recorded.x),
            y: clampNormalizedValue(recorded.y),
          };
          const path = composeBallSnapshotPath(state.path, state.isFree, point);
          return {
            id: item.id,
            x: point.x,
            y: point.y,
            attachedPlayerId: state.isFree ? null : state.attachedPlayerId,
            isFree: state.isFree,
            ...(path ? { path } : {}),
          };
        }),
    };
  }

  function applySnapshotToSurface(snapshot: PhaseSnapshot): void {
    // Restoring a snapshot restores the canonical carried-ball presentation.
    presentedCarryAngleByBallId.clear();
    const snapshotPlayersById = new Map(snapshot.players.map((entry) => [entry.id, entry] as const));
    for (const player of players) {
      const point = snapshotPlayersById.get(player.id);
      if (!point) continue;
      player.current = { x: point.x, y: point.y };
      setTokenWorldPositionForPoint(player, player.current, mapper);
    }
    for (const ball of snapshot.football) {
      const item = findTacticalItemById(ball.id);
      if (!item || !isBallItem(item)) continue;
      const state = getBallRuntimeState(item);
      state.attachedPlayerId = ball.isFree ? null : ball.attachedPlayerId ?? null;
      state.isFree = ball.isFree;
      state.path = ball.path?.map((pathPoint) => ({ x: pathPoint.x, y: pathPoint.y })) ?? [];
      if (!state.isFree) {
        const attachedPoint = getAttachedBallPositionForPlayerId(state.attachedPlayerId);
        if (attachedPoint) {
          item.x = attachedPoint.x;
          item.y = attachedPoint.y;
          setItemWorldPosition(item, mapper);
          continue;
        }
        state.attachedPlayerId = null;
        state.isFree = true;
      }
      item.x = clampNormalizedValue(ball.x);
      item.y = clampNormalizedValue(ball.y);
      setItemWorldPosition(item, mapper);
    }
  }

  function findRouteSelectablePlayerAtWorldPoint(worldPoint: { x: number; y: number }): TacticalPlayer | null {
    if (surfaceVariant !== "tactical") return null;
    const touchRadiusInWorld = (PLAYER_TOUCH_HIT_DIAMETER_PX * 0.5) / mapper.transform.scale;
    const maxDistanceSquared = Math.max(PLAYER_RADIUS, touchRadiusInWorld) ** 2;
    let closest: TacticalPlayer | null = null;
    let closestDistanceSquared = maxDistanceSquared;
    for (const player of players) {
      const playerWorldPoint = mapper.normalizedToWorld(player.current);
      const dx = playerWorldPoint.x - worldPoint.x;
      const dy = playerWorldPoint.y - worldPoint.y;
      const distanceSquared = dx * dx + dy * dy;
      if (distanceSquared > closestDistanceSquared) continue;
      closest = player;
      closestDistanceSquared = distanceSquared;
    }
    return closest;
  }

  // --- Free Draw authoring ------------------------------------------------
  // No scheduling, no session, no playback engine of its own. A committed
  // draw is just data that rides on the next captureCurrentSnapshot() call,
  // exactly like the football's own path already does.

  function clearFreeDrawPreview(): void {
    freeDrawPreviewGraphic.clear();
  }

  function renderFreeDrawPreview(): void {
    clearFreeDrawPreview();
    if (freeDrawDraftPoints.length <= 0) return;
    const sampled = sampleRoutePoints(freeDrawDraftPoints);
    if (sampled.length < 2) return;
    const worldPoints = sampled.map((point) => mapper.normalizedToWorld(point));
    const first = worldPoints[0];
    if (!first) return;
    freeDrawPreviewGraphic.moveTo(first.x, first.y);
    for (let index = 1; index < worldPoints.length; index += 1) {
      const point = worldPoints[index];
      if (!point) continue;
      freeDrawPreviewGraphic.lineTo(point.x, point.y);
    }
    freeDrawPreviewGraphic.stroke({
      color: FREE_DRAW_PREVIEW_COLOR,
      width: 1.6,
      alpha: 0.92,
      cap: "round",
      join: "round",
      alignment: 0.5,
    });
  }

  function clearFreeDrawDraft(): void {
    freeDrawCapturePointerId = null;
    freeDrawDraftPoints = [];
    freeDrawDraftPlayerId = null;
    clearFreeDrawPreview();
  }

  function appendFreeDrawPoint(point: RoutePoint): void {
    const previous = freeDrawDraftPoints[freeDrawDraftPoints.length - 1];
    if (previous && Math.hypot(previous.x - point.x, previous.y - point.y) < BASIC_ROUTE_MIN_POINT_DISTANCE) {
      return;
    }
    freeDrawDraftPoints = [...freeDrawDraftPoints, point];
    renderFreeDrawPreview();
  }

  function setFreeDrawCaptureModeState(enabled: boolean): void {
    const next = Boolean(enabled) && surfaceVariant === "tactical";
    if (next === isFreeDrawCaptureMode) return;
    isFreeDrawCaptureMode = next;
    if (!isFreeDrawCaptureMode) {
      clearFreeDrawDraft();
    } else {
      setSelectedPracticeArea(null);
    }
    syncWhiteboardTokenInputMode();
    options.onFreeDrawStateChange?.({ isFreeDrawCaptureMode });
  }

  function cancelPlaybackAnimation(): void {
    isPlaying = false;
    isPaused = false;
    playbackPath = [];
    activeSegmentIndex = 0;
    playbackKind = "default";
    playbackPossessionReceiverId = null;
    playbackTimeline = null;
    playbackTimelineMs = 0;
    playbackTracksPhaseCursor = false;
    emitPlaybackStateChange();
  }

  function startPlayback(path: PhaseSnapshot[], optionsForPlayback?: PlaybackStartOptions): void {
    if (path.length < 2) return;
    playbackPath = path;
    activeSegmentIndex = 0;
    isPlaying = true;
    isPaused = false;
    playbackKind = optionsForPlayback?.kind ?? "default";
    playbackPossessionReceiverId =
      playbackKind === "possession-pass"
        ? optionsForPlayback?.possessionReceiverId ?? null
        : null;
    const carryDistanceByBallId = new Map<string, number>();
    for (const item of tacticalItems) {
      if (isBallItem(item)) carryDistanceByBallId.set(item.id, resolveCarryDistanceForBall(item));
    }
    playbackTimeline = compileSlatePlaybackTimeline(path, playbackKind, carryWorld.scale, {
      world: carryWorld,
      initialAngleByBallId: optionsForPlayback?.initialCarryAngleByBallId,
      distanceByBallId: carryDistanceByBallId,
      tapPassReceiverId: playbackPossessionReceiverId,
    });
    playbackTimelineMs = 0;
    playbackTracksPhaseCursor = optionsForPlayback?.tracksPhaseCursor === true;
    applySnapshotToSurface(path[0]!);
    if (playbackTracksPhaseCursor) {
      applyPhaseCursorEvent({ type: "phasePlaybackStart" });
    }
    emitPlaybackStateChange();
  }

  function isCurrentAtStartPosition(): boolean {
    const epsilon = 0.0001;
    for (const player of players) {
      const startPoint = startPositions.players.find((entry) => entry.id === player.id);
      if (!startPoint) continue;
      if (
        Math.abs(player.current.x - startPoint.x) > epsilon ||
        Math.abs(player.current.y - startPoint.y) > epsilon
      ) {
        return false;
      }
    }
    return true;
  }

  function playSingleStartToCurrent(): void {
    const storedTarget = singlePlayTargetSnapshot;
    const shouldReplayStoredTarget = storedTarget != null && isCurrentAtStartPosition();
    const playbackTarget = storedTarget != null && shouldReplayStoredTarget
      ? cloneSnapshot(storedTarget)
      : captureCurrentSnapshot();
    if (!shouldReplayStoredTarget) {
      singlePlayTargetSnapshot = cloneSnapshot(playbackTarget);
    }
    startPlayback([cloneSnapshot(startPositions), playbackTarget]);
  }

  function playSavedPhaseSequence(): void {
    const sequence = [cloneSnapshot(startPositions), ...phases.map((phase) => cloneSnapshot(phase))];
    startPlayback(sequence, { tracksPhaseCursor: true });
  }

  function handlePlay(): void {
    // Handles never appear in playback or a recorded clip.
    setSelectedPracticeArea(null);
    endAngledZoneEdit();
    releaseActiveDrag();
    clearSelectedItem();
    // Shape Lock guides are editing-only; hide them for the duration of playback.
    // The selection itself is retained and its guide is redrawn once playback ends.
    clearShapeGuideGraphic();
    if (isPaused && playbackPath.length >= 2) {
      isPaused = false;
      isPlaying = true;
      emitPlaybackStateChange();
      return;
    }
    cancelPlaybackAnimation();
    if (phases.length > 0) {
      playSavedPhaseSequence();
      return;
    }
    playSingleStartToCurrent();
  }

  function stepPlayback(deltaMs: number): void {
    if (!isPlaying || playbackPath.length < 2 || !playbackTimeline) return;

    const timeline = playbackTimeline;
    playbackTimelineMs = Math.min(
      timeline.totalDurationMs,
      playbackTimelineMs + Math.max(0, deltaMs) * playbackSpeedMultiplier,
    );
    const sample = sampleSlatePlaybackTimeline(timeline, playbackTimelineMs);

    // Every phase boundary crossed since the last frame lands exactly on its
    // authored snapshot first, as the frame-stepped engine did.
    const reachedSegmentIndex = sample.isComplete ? playbackPath.length - 1 : sample.segmentIndex;
    while (activeSegmentIndex < reachedSegmentIndex) {
      activeSegmentIndex += 1;
      applySnapshotToSurface(playbackPath[activeSegmentIndex]!);
      if (playbackTracksPhaseCursor) {
        // playbackPath = [start, phase0, phase1, …]: completed segment i lands on phase i.
        applyPhaseCursorEvent({
          type: "phasePlaybackSegmentComplete",
          segmentIndex: activeSegmentIndex - 1,
          phaseCount: phases.length,
        });
      }
    }
    if (sample.isComplete) {
      const possessionReceiverId =
        playbackKind === "possession-pass" ? playbackPossessionReceiverId : null;
      // Keep the final presented carry side after playback ends.
      for (const [ballId, carryAngle] of resolveFinalCarryAngles(timeline)) {
        presentedCarryAngleByBallId.set(ballId, carryAngle);
        const item = findTacticalItemById(ballId);
        if (!item || !isBallItem(item)) continue;
        applyBallRuntimeStateToItem(item);
        setItemWorldPosition(item, mapper);
      }
      // Path leak fix: the last phase's saved ball path is now in working
      // state; the next drag must start a fresh route from here instead.
      if (shouldResetBallWorkingPathsAfterPlayback({ kind: playbackKind, tracksPhaseCursor: playbackTracksPhaseCursor })) {
        resetAllBallMovementPaths();
      }
      cancelPlaybackAnimation();
      if (possessionReceiverId) {
        const receiver = players.find((entry) => entry.id === possessionReceiverId);
        if (receiver) {
          attachPrimaryBallToPlayer(receiver);
          // Tap-to-pass: the receiver keeps the ball on the side it arrived
          // on (presentation only), as after a recorded pass.
          for (const [ballId, carryAngle] of resolveTapPassReceptionAngles(timeline)) {
            presentedCarryAngleByBallId.set(ballId, carryAngle);
          }
          refreshPresentedCarriedBalls();
        }
      }
      return;
    }

    const sampledPlayersById = new Map(sample.players.map((entry) => [entry.id, entry] as const));
    for (const player of players) {
      const point = sampledPlayersById.get(player.id);
      if (!point) continue;
      player.current = { x: point.x, y: point.y };
      setTokenWorldPositionForPoint(player, player.current, mapper);
    }
    for (const ballSample of sample.balls) {
      const item = findTacticalItemById(ballSample.id);
      if (!item || !isBallItem(item)) continue;
      const state = getBallRuntimeState(item);
      if (ballSample.kind === "holder-switch") {
        presentedCarryAngleByBallId.delete(item.id);
        state.attachedPlayerId = null;
        state.isFree = true;
        state.path = [];
        item.x = clampNormalizedValue(ballSample.x);
        item.y = clampNormalizedValue(ballSample.y);
      } else if (ballSample.kind === "free") {
        presentedCarryAngleByBallId.delete(item.id);
        state.attachedPlayerId = null;
        state.isFree = true;
        state.path = ballSample.path;
        item.x = clampNormalizedValue(ballSample.x);
        item.y = clampNormalizedValue(ballSample.y);
      } else {
        state.attachedPlayerId = ballSample.attachedPlayerId;
        state.isFree = false;
        state.path = [];
        presentedCarryAngleByBallId.set(item.id, ballSample.carryAngle);
        item.x = clampNormalizedValue(ballSample.x);
        item.y = clampNormalizedValue(ballSample.y);
      }
      setItemWorldPosition(item, mapper);
    }
  }

  function findTacticalPlayer(playerId: string): TacticalPlayer | null {
    if (surfaceVariant !== "tactical") return null;
    return players.find((player) => player.id === playerId) ?? null;
  }

  function getTacticalPlayerSnapshot(playerId: string): TacticalPlayerKitSnapshot | null {
    const player = findTacticalPlayer(playerId);
    if (!player) return null;
    return {
      id: player.id,
      number: Number.isFinite(player.number) ? Math.max(0, Math.floor(player.number)) : 0,
      team: player.team,
      kitBaseColor: sanitizeKitColor(player.kitBaseColor),
      kitPattern: sanitizeKitPattern(player.kitPattern),
      kitPatternColor: sanitizeKitColor(player.kitPatternColor),
      labelMode: sanitizeLabelMode(player.labelMode),
      initials: sanitizeInitials(player.initials),
      name: sanitizeName(player.name),
    };
  }

  function getPlayerViews(): TacticalPlayerView[] {
    return players.map((player) => {
      const baseColor = getEffectiveKitBaseColor(player);
      const patternColor = getEffectiveKitPatternColor(player);
      return {
        id: player.id,
        number: Number.isFinite(player.number) ? Math.max(0, Math.floor(player.number)) : 0,
        team: player.team,
        isGoalkeeper: getGoalkeeperKitOverride(player) != null,
        label: resolvePlayerLabel(player),
        kitBaseColor: baseColor,
        kitBaseColorNumeric: KIT_COLOR_NUMERIC[baseColor],
        kitPattern: getEffectiveKitPattern(player),
        kitPatternColor: patternColor,
        kitPatternColorNumeric: KIT_COLOR_NUMERIC[patternColor],
        worldX: player.token.position.x,
        worldY: player.token.position.y,
        visible: player.token.visible,
      };
    });
  }

  function getBallViews(): TacticalBallView[] {
    const views: TacticalBallView[] = [];
    for (const item of tacticalItems) {
      if (!isBallItem(item)) continue;
      const state = getBallRuntimeState(item);
      views.push({
        id: item.id,
        type: item.type,
        worldX: item.graphic.position.x,
        worldY: item.graphic.position.y,
        scale: item.scale ?? 1,
        radiusWorld: resolveBallDrawRadius(item.type),
        attachedPlayerId: state.isFree ? null : state.attachedPlayerId,
        isFree: state.isFree,
        visible: item.graphic.visible,
      });
    }
    return views;
  }

  function setMovementArrowsVisibleInternal(visible: boolean): void {
    if (movementArrowsVisible === visible) return;
    movementArrowsVisible = visible;
    tacticalDrawingController.render();
  }

  function rerenderTacticalPlayerToken(player: TacticalPlayer): void {
    if (surfaceVariant !== "tactical") return;
    const previousToken = player.token;
    const previousPositionX = previousToken.position.x;
    const previousPositionY = previousToken.position.y;
    const previousScaleX = previousToken.scale.x;
    const previousScaleY = previousToken.scale.y;
    const previousIndex = playersLayer.getChildIndex(previousToken);
    const nextPack = createTokenPackForPlayer(player);
    player.token = nextPack.token;
    player.tokenShadow = nextPack.shadow;
    player.token.position.set(previousPositionX, previousPositionY);
    player.token.scale.set(previousScaleX, previousScaleY);
    player.token.rotation = -worldRotationRadians;
    playersLayer.removeChild(previousToken);
    playersLayer.addChildAt(player.token, previousIndex);
    previousToken.removeAllListeners();
    previousToken.destroy({ children: true });
    bindPlayerTokenInteraction(player);
    setPlayerTouchHitArea(player, mapper, playerHitAreaSizeCompensation());
    syncWhiteboardTokenInputMode();
  }

  function patchTacticalPlayer(playerId: string, patch: TacticalPlayerKitPatch): void {
    const player = findTacticalPlayer(playerId);
    if (!player) return;
    const sanitizedPatch = sanitizePlayerKitPatch(patch);
    if (Object.keys(sanitizedPatch).length <= 0) return;
    if ("labelMode" in sanitizedPatch) {
      player.labelMode = sanitizedPatch.labelMode;
    }
    if ("initials" in sanitizedPatch) {
      player.initials = sanitizedPatch.initials;
    }
    if ("name" in sanitizedPatch) {
      player.name = sanitizedPatch.name;
    }
    const hasTeamKitPatch =
      "kitBaseColor" in sanitizedPatch ||
      "kitPattern" in sanitizedPatch ||
      "kitPatternColor" in sanitizedPatch;
    if (surfaceVariant === "tactical" && hasTeamKitPatch) {
      const currentTeamKit = getTeamKitForTeam(player.team);
      const nextPrimaryColor = sanitizeKitColor(sanitizedPatch.kitBaseColor) ?? currentTeamKit.primaryColor;
      const nextPattern = sanitizeKitPattern(sanitizedPatch.kitPattern) ?? currentTeamKit.pattern;
      const nextSecondaryColor = sanitizeKitColor(sanitizedPatch.kitPatternColor) ?? currentTeamKit.secondaryColor;
      const nextTeamKit: TacticalTeamKitState = {
        primaryColor: nextPrimaryColor,
        pattern: nextPattern,
        secondaryColor: nextSecondaryColor,
      };
      const didTeamKitChange =
        nextTeamKit.primaryColor !== currentTeamKit.primaryColor ||
        nextTeamKit.pattern !== currentTeamKit.pattern ||
        nextTeamKit.secondaryColor !== currentTeamKit.secondaryColor;
      if (didTeamKitChange) {
        setTeamKitForTeam(player.team, nextTeamKit);
      }
      rerenderAllTacticalPlayersOnTeam(player.team);
      return;
    }
    if ("kitBaseColor" in sanitizedPatch) {
      player.kitBaseColor = sanitizedPatch.kitBaseColor;
    }
    if ("kitPattern" in sanitizedPatch) {
      player.kitPattern = sanitizedPatch.kitPattern;
    }
    if ("kitPatternColor" in sanitizedPatch) {
      player.kitPatternColor = sanitizedPatch.kitPatternColor;
    }
    rerenderTacticalPlayerToken(player);
  }

  function emitPlayerDoubleTap(player: TacticalPlayer, event: unknown): void {
    if (surfaceVariant !== "tactical") return;
    const now = Date.now();
    const lastTap = lastTappedPlayer;
    if (lastTap && lastTap.playerId === player.id && now - lastTap.atMs <= DOUBLE_TAP_WINDOW_MS) {
      lastTappedPlayer = null;
      const eventPoint = getClientPointFromEvent(event);
      if (eventPoint) {
        options.onTacticalPlayerDoubleTap?.({
          playerId: player.id,
          clientX: eventPoint.x,
          clientY: eventPoint.y,
        });
        return;
      }
      const fallbackViewportPoint = mapper.normalizedToViewport(player.current);
      const bounds = (app.canvas as HTMLCanvasElement).getBoundingClientRect();
      options.onTacticalPlayerDoubleTap?.({
        playerId: player.id,
        clientX: bounds.left + fallbackViewportPoint.x,
        clientY: bounds.top + fallbackViewportPoint.y,
      });
      return;
    }
    lastTappedPlayer = {
      playerId: player.id,
      atMs: now,
    };
  }

  /**
   * The single tap-on-a-player action: possession (via handlePossessionPassTap
   * — attach if the tapped player already holds the ball or it's loose,
   * animated Tap Pass otherwise) or the Shape Lock/Shape Links intercepts
   * that take priority over it. Shared by every gesture that can end in
   * "the coach tapped this player without dragging" — Move-mode's own token
   * drag/tap, and Free Draw's tap-vs-draw disambiguation — so there is one
   * possession model, not one per mode. isPossessionPassModeEnabled (the
   * "Ball" tool) no longer branches this: a plain tap always runs the same
   * possession logic regardless of which authoring mode is active.
   *
   * Free Multi-Ball: once 2+ real balls exist, possession/attachment is
   * disabled — a plain tap does nothing but select/move the player, exactly
   * as it always has. This is the only call site of handlePossessionPassTap
   * in the whole file, so gating it here also makes the possession-pass
   * reattach branch inside stepPlayback unreachable in Free Multi-Ball
   * (playbackKind only ever becomes "possession-pass" from inside
   * handlePossessionPassTap itself) — no separate guard is needed there.
   */
  function handlePlayerTapAction(player: TacticalPlayer, event: unknown): void {
    if (isShapeLinkSelectMode) {
      handleShapeLinkPlayerTap(player.id);
      lastTappedPlayer = null;
      return;
    }
    if (shapeLockMode !== "off") {
      if (shapeLockMode === "select") toggleShapeMember(player.id);
      lastTappedPlayer = null;
      return;
    }
    if (!hasMultipleRealBalls()) {
      handlePossessionPassTap(player);
    }
    emitPlayerDoubleTap(player, event);
  }

  function bindPlayerTokenInteraction(player: TacticalPlayer): void {
    player.token.on("pointerdown", (event) => {
      if (isPlaybackInputLocked()) return;
      if (activeWhiteboardTool !== "move") return;
      if (activeDrag) return;
      selectedPlayerId = player.id;
      clearSelectedItem();
      const useDragThreshold = surfaceVariant === "tactical";
      const pointerId = getPointerIdFromEvent(event);
      const startStagePoint = getStagePointFromEvent(event, app.stage);
      activeDrag = {
        type: "player",
        playerId: player.id,
        pointerId,
        startStagePoint,
        hasCrossedThreshold: !useDragThreshold,
      };
      if (!useDragThreshold) {
        setPlayerDragVisualTarget(player, true);
        updateDraggedPlayerFromEvent(event);
      }
      syncWhiteboardTokenInputMode();
    });
    player.token.on("pointerup", (event) => {
      if (surfaceVariant !== "tactical") return;
      if (isPlaybackInputLocked()) return;
      if (activeWhiteboardTool !== "move") return;
      if (!activeDrag || activeDrag.type !== "player" || activeDrag.playerId !== player.id) return;
      if (activeDrag.hasCrossedThreshold) {
        lastTappedPlayer = null;
        return;
      }
      handlePlayerTapAction(player, event);
    });
  }

  function syncPlayersToViewport(): void {
    for (const player of players) {
      setPlayerTouchHitArea(player, mapper, playerHitAreaSizeCompensation());
      setTokenWorldPositionForPoint(player, player.current, mapper);
    }
    renderTacticalItems();
    renderPlayerOriginGraphic();
    renderShapeGuideGraphic();
    renderShapeLinksGraphic();
  }

  function rebuildWhiteboardPlayers(
    counts: TacticalPadLiteSurfaceOptions["whiteboardTeamCounts"],
    colors: TacticalPadLiteSurfaceOptions["whiteboardTeamColors"],
  ): void {
    if (!isWhiteboardSurface) return;
    releaseActiveDrag();
    lastTappedPlayer = null;
    // Preserve committed drawings; only clear in-progress preview state.
    resetActiveWhiteboardDrawing();
    for (const player of players) {
      player.token.removeAllListeners();
      player.token.destroy({ children: true });
    }
    players.length = 0;
    const nextSeeds = createWhiteboardPlayerSeeds(counts, colors);
    for (const seed of nextSeeds) {
      const nextPlayer = createSurfacePlayer(seed);
      players.push(nextPlayer);
      bindPlayerTokenInteraction(nextPlayer);
    }
    syncPlayersToViewport();
    syncWhiteboardTokenInputMode();
    renderAllWhiteboardDrawings();
  }

  function rebuildTacticalPlayersWithColors(): void {
    if (surfaceVariant !== "tactical") return;
    releaseActiveDrag();
    const labelsByPlayerId = new Map(
      players.map((player) => [
        player.id,
        {
          labelMode: player.labelMode,
          initials: player.initials,
          name: player.name,
        } as TacticalPlayerKitFields,
      ]),
    );
    const nextSeeds: PlayerSeed[] = players.map((player) => ({
      id: player.id,
      number: Number.isFinite(player.number) ? player.number : 1,
      team: player.team,
      color: teamColor(player.team, tacticalTeamColors),
      position: { x: player.current.x, y: player.current.y },
    }));
    for (const player of players) {
      player.token.removeAllListeners();
      player.token.destroy({ children: true });
    }
    players.length = 0;
    for (const seed of nextSeeds) {
      const nextPlayer = createSurfacePlayer(seed, labelsByPlayerId.get(seed.id));
      players.push(nextPlayer);
      bindPlayerTokenInteraction(nextPlayer);
    }
    syncPlayersToViewport();
    syncWhiteboardTokenInputMode();
    renderAllWhiteboardDrawings();
  }

  function applyBackgroundImage(dataUrl: string | null): void {
    backgroundImageDataUrl = dataUrl;
    if (backgroundSprite) {
      world.removeChild(backgroundSprite);
      backgroundSprite.destroy({ texture: true });
      backgroundSprite = null;
    }
    if (!dataUrl) {
      pitchMount.root.visible = true;
      return;
    }
    pitchMount.root.visible = false;
    const img = new Image();
    img.onload = () => {
      if (world.destroyed) return;
      // Re-check that this load is still the current background — an older
      // load resolving after a newer setBackgroundImage()/importBoardState()
      // call must not clobber the newer image.
      if (backgroundImageDataUrl !== dataUrl) return;
      const offscreen = document.createElement("canvas");
      offscreen.width = img.naturalWidth;
      offscreen.height = img.naturalHeight;
      const ctx = offscreen.getContext("2d");
      if (!ctx) return;
      ctx.drawImage(img, 0, 0);
      const texture = Texture.from(offscreen);
      const sprite = new Sprite(texture);
      sprite.width = WORLD_SIZE.width;
      sprite.height = WORLD_SIZE.height;
      sprite.eventMode = "none";
      world.addChildAt(sprite, 0);
      backgroundSprite = sprite;
    };
    img.src = dataUrl;
  }

  /**
   * An item's saved position. A carried ball is saved at its canonical
   * carried point, never at the presented (direction-aware) side it may be
   * drawn on after playback.
   */
  function persistedItemPosition(item: TacticalSurfaceItem): { x: number; y: number } {
    if (isBallItem(item)) {
      const state = getBallRuntimeState(item);
      const canonicalPoint = state.isFree ? null : getAttachedBallPositionForPlayerId(state.attachedPlayerId);
      if (canonicalPoint) return { x: clampNormalizedValue(canonicalPoint.x), y: clampNormalizedValue(canonicalPoint.y) };
    }
    return { x: clampNormalizedValue(item.x), y: clampNormalizedValue(item.y) };
  }

  function captureBoardState(): TacticalBoardState {
    const playerStates: TacticalBoardPlayerState[] = players.map((player) => ({
      id: player.id,
      number: Number.isFinite(player.number) ? Math.max(1, Math.floor(player.number)) : 1,
      team: player.team,
      teamColor: player.teamColor,
      x: clampNormalizedValue(player.current.x),
      y: clampNormalizedValue(player.current.y),
      kitBaseColor: sanitizeKitColor(player.kitBaseColor),
      kitPattern: sanitizeKitPattern(player.kitPattern),
      kitPatternColor: sanitizeKitColor(player.kitPatternColor),
      labelMode: sanitizeLabelMode(player.labelMode),
      initials: sanitizeInitials(player.initials),
      name: sanitizeName(player.name),
    }));
    const kitsByPlayer = playerStates.reduce<Record<string, TacticalPlayerKitFields>>((acc, playerState) => {
      acc[playerState.id] = {
        kitBaseColor: playerState.kitBaseColor,
        kitPattern: playerState.kitPattern,
        kitPatternColor: playerState.kitPatternColor,
        labelMode: playerState.labelMode,
        initials: playerState.initials,
        name: playerState.name,
      };
      return acc;
    }, {});
    const itemStates: TacticalItem[] = tacticalItems.map((item) => ({
      id: item.id,
      type: item.type,
      ...persistedItemPosition(item),
      ...(Number.isFinite(item.rotation) ? { rotation: Number(item.rotation) } : {}),
      ...(Number.isFinite(item.scale) ? { scale: Number(item.scale) } : {}),
    }));
    const drawingStates: TacticalBoardDrawingSnapshot[] = tacticalDrawingController.exportSnapshots();
    const phaseStates = phases.map((phase) => cloneSnapshot(phase));
    const currentTeamState: TacticalBoardTeamState = {
      colors: {
        blue: tacticalTeamColors.blue ?? "blue",
        red: tacticalTeamColors.red ?? "red",
      },
      counts: {
        blue: playerStates.filter((player) => player.team === "BLUE").length,
        red: playerStates.filter((player) => player.team === "RED").length,
      },
    };
    const currentTeamKits: TacticalBoardTeamKitsState = {
      A: {
        primaryColor: tacticalTeamKits.A.primaryColor,
        secondaryColor: tacticalTeamKits.A.secondaryColor,
        pattern: tacticalTeamKits.A.pattern,
      },
      B: {
        primaryColor: tacticalTeamKits.B.primaryColor,
        secondaryColor: tacticalTeamKits.B.secondaryColor,
        pattern: tacticalTeamKits.B.pattern,
      },
    };
    return {
      // Bumped from 3 → 4 for shapeLinks/shapeLinksVisible; version is
      // write-only (informational), importBoardState() does not branch on it.
      version: 4,
      players: playerStates,
      items: itemStates,
      drawings: drawingStates,
      phases: phaseStates,
      movementPaths: phaseStates.map((phase) => cloneSnapshot(phase)),
      kits: kitsByPlayer,
      teamKits: currentTeamKits,
      teamState: currentTeamState,
      viewport: {
        width: host.clientWidth,
        height: host.clientHeight,
      },
      startSnapshot: cloneSnapshot(startPositions),
      drawTool: activeWhiteboardTool,
      drawColor: activeWhiteboardColor,
      itemMode,
      backgroundImage: backgroundImageDataUrl,
      shapeLinks: shapeLinks.map((link) => ({
        id: link.id,
        memberIds: [...link.memberIds],
        visible: link.visible,
        closed: link.closed,
      })),
      shapeLinksVisible: showShapeLinks,
      ...(tokenSettingsSurface
        ? {
            playerPresentation: resolvePlayerTokenSize({ compact: isCompactPlayerTokens, mini: isMiniPlayerTokens }),
            playerTokenStyle: tacticalTokenStyle,
          }
        : {}),
    };
  }

  function cloneBoardStateSnapshot(state: TacticalBoardState): TacticalBoardState {
    if (typeof structuredClone === "function") {
      return structuredClone(state);
    }
    return JSON.parse(JSON.stringify(state)) as TacticalBoardState;
  }

  function importBoardState(state: TacticalBoardState): boolean {
    if (surfaceVariant !== "tactical") return false;
    if (!isRecord(state)) return false;
    presentedCarryAngleByBallId.clear();
    // Player identities are rebuilt on import, so any Shape Lock selection would
    // reference stale tokens. Release it (covers newBoard, which imports too).
    releaseShapeLock();
    // Same reasoning for an in-progress Shape Links selection. The persisted
    // shapeLinks themselves are handled below, once the new roster exists.
    isShapeLinkSelectMode = false;
    shapeLinkSelectionOrder.length = 0;
    shapeLinkSelectionClosed = false;

    const parsedPlayers = Array.isArray(state.players)
      ? state.players.map((entry) => sanitizeBoardPlayerState(entry)).filter((entry): entry is TacticalBoardPlayerState => entry != null)
      : [];
    const parsedItems = Array.isArray(state.items)
      ? state.items
          .map((entry) => sanitizeTacticalItemCandidate(entry))
          .filter((entry): entry is TacticalItem => entry != null)
      : [];
    const parsedDrawings = Array.isArray(state.drawings)
      ? state.drawings
          .map((entry) => sanitizeBoardDrawingSnapshot(entry, mapper))
          .filter((entry): entry is TacticalBoardDrawingSnapshot => entry != null)
      : [];
    // Boards saved before the Phase Engine Identity migration have no id on
    // their player snapshot entries — only array position. parsedPlayers was
    // captured in save-time order from the same payload, so it's the correct
    // fallback id source for that legacy, positional-only data.
    const legacyFallbackIdsByIndex = parsedPlayers.map((player) => player.id);
    const parsedPhases = Array.isArray(state.phases)
      ? state.phases
          .map((entry) => sanitizePhaseSnapshot(entry, legacyFallbackIdsByIndex))
          .filter((entry): entry is PhaseSnapshot => entry != null)
      : [];
    // Structural validation only; membership is re-checked against the new
    // roster once it exists, below.
    const parsedShapeLinks = sanitizeShapeLinks(state.shapeLinks);
    const parsedShowShapeLinks =
      typeof state.shapeLinksVisible === "boolean" ? state.shapeLinksVisible : true;
    const parsedStart = sanitizePhaseSnapshot(state.startSnapshot, legacyFallbackIdsByIndex);
    const parsedTeamState = isRecord(state.teamState) ? state.teamState : null;
    const nextBlueColor = sanitizeWhiteboardTokenColor(parsedTeamState?.colors && isRecord(parsedTeamState.colors) ? parsedTeamState.colors.blue : undefined);
    const nextRedColor = sanitizeWhiteboardTokenColor(parsedTeamState?.colors && isRecord(parsedTeamState.colors) ? parsedTeamState.colors.red : undefined);
    tacticalTeamColors = {
      blue: nextBlueColor ?? tacticalTeamColors.blue ?? "blue",
      red: nextRedColor ?? tacticalTeamColors.red ?? "red",
    };
    const defaultTeamKits = createDefaultTacticalTeamKits(tacticalTeamColors);
    const parsedTeamKits = sanitizeBoardTeamKitsState(state.teamKits);
    tacticalTeamKits = parsedTeamKits ?? {
      A: buildTeamKitFromPlayerStates("BLUE", parsedPlayers, defaultTeamKits.A),
      B: buildTeamKitFromPlayerStates("RED", parsedPlayers, defaultTeamKits.B),
    };

    releaseActiveDrag();
    clearSelectedItem();
    cancelPlaybackAnimation();
    setFreeDrawCaptureModeState(false);
    freeDrawPathByPlayerId = new Map();
    singlePlayTargetSnapshot = null;
    resetActiveWhiteboardDrawing();
    lastTappedPlayer = null;

    // Boards carry their own token style and size; older boards open through
    // the compatibility mapping (resolveStoredTokenSettings). Applied before
    // the roster is rebuilt below so new tokens render in it directly.
    // Nothing is written back to the stored board.
    const importedTokenSettings = tokenSettingsSurface ? resolveStoredTokenSettings(state, tokenSettingsSurface) : null;
    if (importedTokenSettings) {
      const sizeFlags = playerTokenSizeFlags(importedTokenSettings.size);
      isCompactPlayerTokens = sizeFlags.compact;
      isMiniPlayerTokens = sizeFlags.mini;
      tacticalTokenStyle = importedTokenSettings.style;
    }

    for (const player of players) {
      player.token.removeAllListeners();
      player.token.destroy({ children: true });
    }
    players.length = 0;

    const playerSeeds: PlayerSeed[] = parsedPlayers.length > 0
      ? parsedPlayers.map((player) => ({
          id: player.id,
          number: player.number,
          team: player.team,
          color: player.teamColor,
          position: { x: player.x, y: player.y },
        }))
      : createTacticalDefaultPlayerSeeds(tacticalTeamColors, sport, options.initialRoster);

    for (let index = 0; index < playerSeeds.length; index += 1) {
      const seed = playerSeeds[index];
      if (!seed) continue;
      const source = parsedPlayers[index];
      const nextPlayer = createSurfacePlayer(
        seed,
        source
          ? {
              labelMode: source.labelMode,
              initials: source.initials,
              name: source.name,
            }
          : undefined,
      );
      players.push(nextPlayer);
      bindPlayerTokenInteraction(nextPlayer);
    }

    upsertTacticalItems(parsedItems);

    tacticalDrawingController.importSnapshots(parsedDrawings);
    syncPracticeAreaSelection();
    endAngledZoneEdit();
    const parsedMaxDrawingSerial = parsedDrawings.reduce<number>((maxValue, drawing) => {
      const match = /(\d+)$/.exec(drawing.id);
      const serial = match?.[1] ? Number(match[1]) : Number.NaN;
      if (!Number.isFinite(serial)) return maxValue;
      return Math.max(maxValue, serial);
    }, 0);
    whiteboardDrawingCounter = Math.max(whiteboardDrawingCounter, parsedMaxDrawingSerial);

    const nextStartSnapshot = normalizePhaseForRoster(parsedStart ?? captureCurrentSnapshot());
    startPositions = nextStartSnapshot;
    phases = parsedPhases.map((phase) => normalizePhaseForRoster(phase));
    options.onPhaseCountChange?.(phases.length);
    applyPhaseCursorEvent({ type: "start" });

    // Drop any member no longer present in the rebuilt roster, and any link
    // left with fewer than 2 resolvable members.
    shapeLinks = parsedShapeLinks
      .map((link) => ({
        ...link,
        memberIds: link.memberIds.filter((memberId) => players.some((player) => player.id === memberId)),
      }))
      .filter((link) => link.memberIds.length >= 2);
    showShapeLinks = parsedShowShapeLinks;

    const parsedDrawTool = sanitizeDrawingTool(state.drawTool);
    if (parsedDrawTool) {
      activeWhiteboardTool = drawingToolToWhiteboardTool(parsedDrawTool);
    }
    if (typeof state.drawColor === "number" && Number.isFinite(state.drawColor)) {
      activeWhiteboardColor = Math.max(0, Math.floor(state.drawColor));
    }
    if (state.itemMode === "edit" || state.itemMode === "locked") {
      itemMode = state.itemMode;
    }
    const parsedBackgroundImage =
      typeof state.backgroundImage === "string" && state.backgroundImage.startsWith("data:image/")
        ? state.backgroundImage
        : null;
    applyBackgroundImage(parsedBackgroundImage);

    syncPlayersToViewport();
    if (itemMode === "locked") {
      clearSelectedItem();
    }
    syncWhiteboardTokenInputMode();
    renderTacticalItems();
    tacticalDrawingController.setColor(activeWhiteboardColor);
    tacticalDrawingController.setTool(sanitizeDrawingTool(activeWhiteboardTool) ?? "move");
    renderAllWhiteboardDrawings();
    emitShapeLinksChange();
    if (importedTokenSettings) {
      options.onPlayerTokenSettingsChange?.(importedTokenSettings);
    }
    return true;
  }

  function getTacticalPlayerSerial(player: TacticalPlayer, team: "BLUE" | "RED"): number {
    if (player.team !== team) return Number.NaN;
    const serialMatch = new RegExp(`^${teamPrefix(team)}(\\d+)$`).exec(player.id);
    const parsed = serialMatch?.[1] ? Number(serialMatch[1]) : Number.NaN;
    if (Number.isFinite(parsed)) return parsed;
    return Number.isFinite(player.number) ? player.number : 0;
  }

  function createNextTacticalPlayerSeed(team: "BLUE" | "RED"): PlayerSeed | null {
    if (surfaceVariant !== "tactical") return null;
    const teamPlayers = players.filter((player) => player.team === team);
    if (teamPlayers.length >= 15) return null;

    const maxSerial = teamPlayers.reduce<number>(
      (maxValue, player) => Math.max(maxValue, getTacticalPlayerSerial(player, team)),
      0,
    );
    const nextSerial = Math.max(1, maxSerial + 1);
    const nextIndex = teamPlayers.length + 1;
    const nextY = (nextIndex * WORLD_SIZE.height) / (teamPlayers.length + 2);

    const teamKit = getTeamKitForTeam(team);
    return {
      id: `${teamPrefix(team)}${nextSerial}`,
      number: nextSerial,
      team,
      color: team === "RED" ? "red" : "blue",
      position: {
        x: Math.max(NORMALIZED_MIN, Math.min(NORMALIZED_MAX, teamLaneX(team))),
        y: Math.max(NORMALIZED_MIN, Math.min(NORMALIZED_MAX, nextY)),
      },
      kitBaseColor: teamKit.primaryColor,
      kitPattern: teamKit.pattern,
      kitPatternColor: teamKit.secondaryColor,
    };
  }

  function addTacticalPlayer(team: "BLUE" | "RED" = "BLUE"): void {
    if (surfaceVariant !== "tactical") return;
    const nextSeed = createNextTacticalPlayerSeed(team);
    if (!nextSeed) return;
    releaseShapeLock();
    releaseActiveDrag();
    const nextPlayer = createSurfacePlayer(nextSeed);
    players.push(nextPlayer);
    bindPlayerTokenInteraction(nextPlayer);
    syncPlayersToViewport();
    syncWhiteboardTokenInputMode();
  }

  function removeLastTacticalPlayer(team: "BLUE" | "RED" = "BLUE"): void {
    if (surfaceVariant !== "tactical") return;
    const removablePlayers = players
      .map((player, index) => ({ index, serial: getTacticalPlayerSerial(player, team) }))
      .filter((entry) => players[entry.index]?.team === team);
    if (removablePlayers.length <= 0) return;
    releaseShapeLock();
    releaseActiveDrag();
    const removalTarget = removablePlayers.reduce((current, next) => {
      if (next.serial > current.serial) return next;
      if (next.serial === current.serial && next.index > current.index) return next;
      return current;
    });
    const [removedPlayer] = players.splice(removalTarget.index, 1);
    if (!removedPlayer) return;
    prunePlayerFromPhaseSnapshots(removedPlayer.id);
    freeDrawPathByPlayerId.delete(removedPlayer.id);
    if (selectedPlayerId === removedPlayer.id) {
      selectedPlayerId = null;
    }
    if (lastTappedPlayer?.playerId === removedPlayer.id) {
      lastTappedPlayer = null;
    }
    for (const [ballId, ballState] of ballStatesByItemId) {
      if (ballState.attachedPlayerId !== removedPlayer.id) continue;
      ballState.attachedPlayerId = null;
      ballState.isFree = true;
      presentedCarryAngleByBallId.delete(ballId);
    }
    if (shapeLinkSelectionOrder.includes(removedPlayer.id)) {
      // An in-progress selection referencing a just-removed player is reset
      // wholesale rather than spliced — the same "clear, don't repair"
      // approach Shape Lock already takes for roster changes mid-edit.
      shapeLinkSelectionOrder.length = 0;
      shapeLinkSelectionClosed = false;
      emitShapeLinksChange();
    }
    removedPlayer.token.removeAllListeners();
    removedPlayer.token.destroy({ children: true });
    pruneShapeLinksForRoster();
    syncPlayersToViewport();
    syncWhiteboardTokenInputMode();
  }

  for (const player of players) {
    bindPlayerTokenInteraction(player);
  }
  syncPlayersToViewport();

  function handleStagePointerMove(event: unknown): void {
    if (angledToolPendingPress) {
      updateAngledToolPendingPress(event);
      return;
    }
    if (angledZoneGesture) {
      updateAngledZoneGesture(event);
      return;
    }
    if (practiceAreaGesture) {
      updatePracticeAreaGesture(event);
      return;
    }
    if (isFreeDrawCaptureMode && !isPlaybackInputLocked() && freeDrawCapturePointerId !== null) {
      const pointerId = getPointerIdFromEvent(event);
      if (pointerId == null || pointerId === freeDrawCapturePointerId) {
        const worldPoint = getBoundedWorldPointFromEvent(event);
        if (worldPoint) {
          const normalized = mapper.worldToNormalized(worldPoint);
          appendFreeDrawPoint({
            x: clampNormalizedValue(normalized.x),
            y: clampNormalizedValue(normalized.y),
          });
        }
      }
      return;
    }
    updateDraggedPlayerFromEvent(event);
    updateDraggedItemFromEvent(event);
    updateWhiteboardDrawing(event);
  }

  function handleStagePointerUp(event: unknown): void {
    if (angledToolPendingPress) {
      endAngledToolPendingPress(event);
      return;
    }
    if (angledZoneGesture) {
      endAngledZoneGesture(event);
      return;
    }
    if (practiceAreaGesture) {
      endPracticeAreaGesture(event);
      return;
    }
    if (isFreeDrawCaptureMode && !isPlaybackInputLocked()) {
      const pointerId = getPointerIdFromEvent(event);
      if (freeDrawCapturePointerId == null || pointerId == null || pointerId === freeDrawCapturePointerId) {
        const player = freeDrawDraftPlayerId
          ? players.find((entry) => entry.id === freeDrawDraftPlayerId)
          : undefined;
        if (player && freeDrawDraftPoints.length >= 2) {
          // Smooth once, here, at commit time — the same sampleRoutePoints
          // Catmull-Rom/Bezier pass the live preview already uses (see
          // renderFreeDrawPreview). Storing the smoothed path (not the raw
          // pointer capture) is what
          // makes playback match the curve the coach actually saw while
          // drawing. Nothing about interpolatePath or the Phase engine's
          // walk changes — only the data it walks.
          const smoothedPath = sampleRoutePoints(freeDrawDraftPoints);
          const finalPoint = smoothedPath[smoothedPath.length - 1];
          if (finalPoint) {
            freeDrawPathByPlayerId.set(player.id, smoothedPath);
            player.current = { x: finalPoint.x, y: finalPoint.y };
            setTokenWorldPositionForPoint(player, player.current, mapper);
            // Movement authoring must never leave a held ball behind: keep it
            // glued to its holder exactly as a straight drag already does
            // every frame (updateDraggedPlayerFromEvent). Possession itself
            // is untouched — only the attached ball's rendered position is
            // refreshed to follow the player's new spot.
            updateAttachedBallsForPlayer(player.id);
          }
        } else if (player) {
          // A tap without a meaningful drag is not a movement edit — it's the
          // same possession gesture Move mode already has. Free Draw does not
          // get its own attach/pass behaviour; it reuses this one exactly.
          handlePlayerTapAction(player, event);
        }
        freeDrawCapturePointerId = null;
        freeDrawDraftPoints = [];
        freeDrawDraftPlayerId = null;
        clearFreeDrawPreview();
      }
      return;
    }
    if (!isMatchingActivePointer(event)) return;
    endWhiteboardDrawing(event);
    releaseActiveDrag();
  }

  app.stage.on("pointermove", handleStagePointerMove);
  app.stage.on("pointerup", handleStagePointerUp);
  app.stage.on("pointerupoutside", handleStagePointerUp);
  app.stage.on("pointerdown", (event) => {
    // The Angled Zone tool already handled this press on the input layer.
    if (editingAngledZoneId != null || angledZoneGesture != null || angledToolPendingPress != null) return;
    if (
      activeDrag == null &&
      activeWhiteboardTool === "move" &&
      !isPlaybackInputLocked() &&
      !isFreeDrawCaptureMode
    ) {
      const stagePoint = getStagePointFromEvent(event, app.stage);
      if (stagePoint) {
        clearSelectedItem();
      }
      // Nothing interactive (player, ball, unlocked item) claimed this tap —
      // only now may a Training Practice Area take it. Angled Zones are
      // locked in Move mode (edited with the Angled Zone tool only).
      handlePracticeAreaPointerDown(event);
    }
  });
  whiteboardInputLayer.on("pointerdown", (event) => {
    // The Angled Zone tool owns zone selection and editing.
    if (activeWhiteboardTool === "angledZone" || editingAngledZoneId != null) {
      handleAngledToolPointerDown(event);
      return;
    }
    if (isFreeDrawCaptureMode && !isPlaybackInputLocked()) {
      releaseActiveDrag();
      clearSelectedItem();
      const worldPoint = getBoundedWorldPointFromEvent(event);
      if (!worldPoint) return;
      // A pure hit-test (nearest player within touch radius).
      const tappedPlayer = findRouteSelectablePlayerAtWorldPoint(worldPoint);
      if (!tappedPlayer) return;
      freeDrawCapturePointerId = getPointerIdFromEvent(event);
      freeDrawDraftPlayerId = tappedPlayer.id;
      freeDrawDraftPoints = [];
      // Seed the route at the player's own authoritative position, not
      // wherever the finger/stylus happened to touch down. Touchdown only
      // has to land within the touch-select radius (~4 normalized units)
      // to pick the player, which is far outside interpolatePath's
      // alignment tolerance (0.35) and produced a visible backward/sideways
      // pre-movement at playback start (the coach's actual off-centre touch
      // point survived as an early route sample even after #307/ec2a6ec
      // pinned path[0] itself).
      //
      // Deliberately do NOT also record the raw touchdown coordinate here
      // as a second point: doing so authors a real "start -> touchdown"
      // segment into the route, which can itself point away from the
      // drawn direction whenever touchdown lands anywhere other than
      // dead ahead -- the exact synthetic-correction-segment failure mode
      // 066e5b2's own history already rejected, just moved to capture time
      // instead of playback time. Touchdown isn't authored movement; it's
      // only how the player got selected. The very next pointermove sample
      // (handleStagePointerMove, below) is deduped against this seeded
      // start via the existing appendFreeDrawPoint threshold exactly as any
      // other captured point is, so only genuine dragging away from the
      // true start ever becomes part of the route.
      appendFreeDrawPoint({
        x: clampNormalizedValue(tappedPlayer.current.x),
        y: clampNormalizedValue(tappedPlayer.current.y),
      });
      return;
    }
    startWhiteboardDrawing(event);
  });
  app.ticker.add(() => {
    stepPlayback(app.ticker.deltaMS);
    animatePlayerDragVisuals(app.ticker.deltaMS);
    // Read-only: redraws tethers from whatever positions the steps above (or
    // a manual drag) already produced this frame. Never feeds back into them.
    renderShapeLinksGraphic();
  });

  syncWhiteboardTokenInputMode();

  const resizeObserver = new ResizeObserver(() => {
    fitToHost();
  });
  resizeObserver.observe(host);
  fitToHost();
  options.onPhaseCountChange?.(0);
  options.onPhaseCursorChange?.(phaseCursor);
  emitPlaybackStateChange();
  const pristineBoardState = cloneBoardStateSnapshot(captureBoardState());

  return {
    setStart: () => {
      releaseActiveDrag();
      clearSelectedItem();
      setFreeDrawCaptureModeState(false);
      cancelPlaybackAnimation();
      singlePlayTargetSnapshot = null;
      startPositions = captureCurrentSnapshot();
      phases = [];
      resetAllBallMovementPaths();
      freeDrawPathByPlayerId.clear();
      options.onPhaseCountChange?.(0);
      applyPhaseCursorEvent({ type: "start" });
    },
    addPhase: () => {
      releaseActiveDrag();
      clearSelectedItem();
      setFreeDrawCaptureModeState(false);
      cancelPlaybackAnimation();
      singlePlayTargetSnapshot = null;
      phases = [...phases, captureCurrentSnapshot()];
      resetAllBallMovementPaths();
      freeDrawPathByPlayerId.clear();
      options.onPhaseCountChange?.(phases.length);
      applyPhaseCursorEvent({ type: "addPhase", phaseCount: phases.length });
    },
    undoPhase: () => {
      releaseActiveDrag();
      clearSelectedItem();
      setFreeDrawCaptureModeState(false);
      cancelPlaybackAnimation();
      singlePlayTargetSnapshot = null;
      if (phases.length <= 0) return;
      phases = phases.slice(0, -1);
      const previousSnapshot = phases[phases.length - 1] ?? startPositions;
      applySnapshotToSurface(previousSnapshot);
      // Path leak fix: keep the restored position, drop the restored route
      // (see shouldResetBallWorkingPathsAfterPlayback).
      resetAllBallMovementPaths();
      options.onPhaseCountChange?.(phases.length);
      applyPhaseCursorEvent({ type: "undoPhase", phaseCount: phases.length });
    },
    goToPhase: (index: number) => {
      if (index < 0 || index >= phases.length) return;
      releaseActiveDrag();
      clearSelectedItem();
      setFreeDrawCaptureModeState(false);
      // Stop any in-flight playback animation first — otherwise its next
      // tick would immediately overwrite the instant jump on the following
      // frame. This mirrors the same guard Add Phase/Undo Phase/Set Start
      // already apply; it does not start, resume, or otherwise alter Play.
      cancelPlaybackAnimation();
      singlePlayTargetSnapshot = null;
      applySnapshotToSurface(phases[index]!);
      // Path leak fix: keep the restored position, drop the restored route
      // (see shouldResetBallWorkingPathsAfterPlayback).
      resetAllBallMovementPaths();
      applyPhaseCursorEvent({ type: "goToPhase", index, phaseCount: phases.length });
    },
    newBoard: () => {
      if (surfaceVariant !== "tactical") return;
      singlePlayTargetSnapshot = null;
      // A new board never inherits the creation-time token settings: it opens
      // at its surface's defaults (resolveSurfaceDefaultTokenSettings).
      const { playerPresentation: _size, playerTokenStyle: _style, ...pristine } = cloneBoardStateSnapshot(pristineBoardState);
      importBoardState(pristine);
    },
    play: handlePlay,
    pausePlayback: () => {
      if (!isPlaying) return;
      releaseActiveDrag();
      clearSelectedItem();
      resetActiveWhiteboardDrawing();
      isPlaying = false;
      isPaused = true;
      emitPlaybackStateChange();
    },
    resumePlayback: () => {
      if (!isPaused || playbackPath.length < 2) return;
      isPaused = false;
      isPlaying = true;
      emitPlaybackStateChange();
    },
    setPlaybackSpeedMultiplier: (multiplier) => {
      const sanitizedMultiplier = sanitizePlaybackSpeedMultiplier(multiplier);
      if (sanitizedMultiplier === playbackSpeedMultiplier) return;
      // The timeline is measured at 1×, so the current position stays valid;
      // only the rate it advances at changes.
      playbackSpeedMultiplier = sanitizedMultiplier;
    },
    setPossessionPassMode: (enabled) => {
      if (surfaceVariant !== "tactical") return;
      isPossessionPassModeEnabled = Boolean(enabled);
      lastTappedPlayer = null;
      if (isPossessionPassModeEnabled) {
        setSelectedPracticeArea(null);
        endAngledZoneEdit();
      }
    },
    freeBall: detachPrimaryBall,
    deleteTacticalItemById,
    addTacticalPlayer,
    removeTacticalPlayer: removeLastTacticalPlayer,
    getTacticalPlayer: getTacticalPlayerSnapshot,
    patchTacticalPlayer,
    setItems: syncItems,
    setItemMode: (mode) => {
      if (surfaceVariant !== "tactical") return;
      itemMode = mode;
      if (itemMode === "locked") {
        releaseActiveDrag();
        clearSelectedItem();
      }
      syncWhiteboardTokenInputMode();
      renderTacticalItems();
    },
    setFreeDrawCaptureMode: (enabled) => {
      if (surfaceVariant !== "tactical") return;
      if (enabled) {
        releaseActiveDrag();
        clearSelectedItem();
        endAngledZoneEdit();
      }
      setFreeDrawCaptureModeState(enabled);
      if (enabled && activeWhiteboardTool !== "move") {
        activeWhiteboardTool = "move";
        tacticalDrawingController.setTool("move");
        renderAllWhiteboardDrawings();
      }
    },
    reset: () => {
      releaseActiveDrag();
      cancelPlaybackAnimation();
      applySnapshotToSurface(startPositions);
      applyPhaseCursorEvent({ type: "start" });
    },
    reflow: () => {
      fitToHost();
    },
    setWhiteboardTeamConfig: (config) => {
      if (isWhiteboardSurface) {
        rebuildWhiteboardPlayers(config.counts, config.colors);
        return;
      }
      if (surfaceVariant !== "tactical") return;
      tacticalTeamColors = {
        blue: config.colors.blue,
        red: config.colors.red,
      };
      rebuildTacticalPlayersWithColors();
    },
    setTacticalTokenStyle: (style) => {
      if (surfaceVariant !== "tactical") return;
      const nextStyle = sanitizePlayerTokenStyle(style);
      if (nextStyle === tacticalTokenStyle) return;
      const prevStyle = tacticalTokenStyle;
      tacticalTokenStyle = nextStyle;
      rerenderAllTacticalPlayers();
      refreshPresentedCarriedBalls();
      // Under-Pill compensates Compact Mode's scale multiplier (see
      // compactScaleFactor above), so a switch into or out of it must refresh
      // the idle/drag scale target immediately rather than waiting for the
      // next drag/toggle. No other style transition needs this.
      if (prevStyle === "pill-under" || nextStyle === "pill-under") {
        for (const tacticalPlayer of players) {
          const isDraggingThisPlayer =
            activeDrag !== null && activeDrag.type === "player" && activeDrag.playerId === tacticalPlayer.id;
          setPlayerDragVisualTarget(tacticalPlayer, isDraggingThisPlayer);
        }
      }
    },
    setCompactPlayerTokens: (enabled) => {
      const nextEnabled = Boolean(enabled);
      if (nextEnabled === isCompactPlayerTokens) return;
      const wasMini = isMiniPlayerTokenSize();
      isCompactPlayerTokens = nextEnabled;
      refreshPresentedCarriedBalls();
      const miniChanged = wasMini !== isMiniPlayerTokenSize();
      for (const player of players) {
        const isDraggingThisPlayer =
          activeDrag !== null && activeDrag.type === "player" && activeDrag.playerId === player.id;
        setPlayerDragVisualTarget(player, isDraggingThisPlayer);
        if (miniChanged) setPlayerTouchHitArea(player, mapper, playerHitAreaSizeCompensation());
      }
    },
    setMiniPlayerTokens: (enabled) => {
      const nextEnabled = Boolean(enabled);
      if (nextEnabled === isMiniPlayerTokens) return;
      const wasMini = isMiniPlayerTokenSize();
      isMiniPlayerTokens = nextEnabled;
      if (wasMini === isMiniPlayerTokenSize()) return;
      refreshPresentedCarriedBalls();
      for (const player of players) {
        const isDraggingThisPlayer =
          activeDrag !== null && activeDrag.type === "player" && activeDrag.playerId === player.id;
        setPlayerDragVisualTarget(player, isDraggingThisPlayer);
        setPlayerTouchHitArea(player, mapper, playerHitAreaSizeCompensation());
      }
    },
    setWhiteboardDrawTool: (tool) => {
      if (!isDrawingEnabledSurface) return;
      endAngledZoneEdit();
      if (tool !== "move") {
        releaseActiveDrag();
        clearSelectedItem();
        setSelectedPracticeArea(null);
      }
      activeWhiteboardTool = tool;
      tacticalDrawingController.setTool(sanitizeDrawingTool(tool) ?? "move");
      syncWhiteboardTokenInputMode();
      renderAllWhiteboardDrawings();
    },
    setWhiteboardDrawColor: (color) => {
      if (!isDrawingEnabledSurface) return;
      activeWhiteboardColor = color;
      tacticalDrawingController.setColor(activeWhiteboardColor);
      renderAllWhiteboardDrawings();
    },
    eraseWhiteboardPenStroke: () => {
      if (!isDrawingEnabledSurface) return;
      eraseLastPenStroke();
      syncPracticeAreaSelection();
      syncAngledZoneEdit();
    },
    undoWhiteboardStroke: () => {
      if (!isDrawingEnabledSurface) return;
      tacticalDrawingController.undo();
      syncPracticeAreaSelection();
      syncAngledZoneEdit();
    },
    clearWhiteboardStrokes: () => {
      if (!isDrawingEnabledSurface) return;
      tacticalDrawingController.clear();
      syncPracticeAreaSelection();
      syncAngledZoneEdit();
    },
    setPracticeAreaColor: (color) => {
      if (!Number.isFinite(color)) return;
      updateSelectedPracticeArea((drawing) => ({ ...drawing, color: Math.floor(color) }));
      emitPracticeAreaSelection();
    },
    setPracticeAreaDeadZone: (isDeadZone) => {
      updateSelectedPracticeArea((drawing) => {
        const { zoneStyle: _previous, ...rest } = drawing;
        return isDeadZone ? { ...rest, zoneStyle: "dead" } : rest;
      });
      emitPracticeAreaSelection();
    },
    duplicatePracticeArea: () => {
      const drawing = findPracticeAreaDrawing(selectedPracticeAreaId);
      const rect = drawing ? practiceRectFromPoints(drawing.points) : null;
      if (!drawing || !rect) return;
      const copy: TacticalDrawingRecord = {
        ...drawing,
        id: tacticalDrawingController.createDrawingId(),
        points: practiceRectToPoints(duplicatePracticeRect(rect)),
        createdAt: Date.now(),
      };
      tacticalDrawingController.appendDrawing(copy);
      // Duplicate is a toolbar action: the toolbar stays open on the copy.
      setSelectedPracticeArea(copy.id, { keepEditorOpen: true });
    },
    deletePracticeArea: () => {
      const id = selectedPracticeAreaId;
      if (!id) return;
      setSelectedPracticeArea(null);
      tacticalDrawingController.removeDrawing(id);
    },
    clearPracticeAreaSelection: () => setSelectedPracticeArea(null),
    setPracticeAreaEditingSuspended: (suspended) => {
      practiceAreaEditingSuspended = suspended;
      if (suspended) setSelectedPracticeArea(null);
      // Recording / Full View suspend all authoring handles, Angled Zones included.
      if (suspended) endAngledZoneEdit();
    },
    finishAngledZoneEdit: () => endAngledZoneEdit(),
    undoAngledZoneEdit: () => {
      const id = editingAngledZoneId;
      if (!id || angledZoneGesture) return;
      if (!tacticalDrawingController.undoGeometryEdit(id)) return;
      renderAngledZoneHandles();
      emitAngledZoneEdit();
    },
    setAngledZoneFillStyle: (fillStyle) => {
      const drawing = findAngledZoneDrawing(editingAngledZoneId);
      if (!drawing || angledZoneGesture) return;
      const { fillStyle: _previous, ...rest } = drawing;
      const next: TacticalDrawingRecord = fillStyle === "hatched" ? { ...rest, fillStyle: "hatched" } : rest;
      if ((drawing.fillStyle ?? "normal") === (next.fillStyle ?? "normal")) return;
      tacticalDrawingController.updateDrawing(drawing.id, next);
      emitAngledZoneEdit();
    },
    setAngledZoneEditingSuspended: (suspended) => {
      angledZoneEditingSuspended = suspended;
      if (suspended) endAngledZoneEdit();
    },
    setRecordingWatermark: (spec) => {
      if (recordingWatermarkText) {
        recordingWatermarkText.destroy();
        recordingWatermarkText = null;
      }
      if (!spec) return;
      const text = new Text({
        text: spec.text,
        style: {
          fill: spec.color,
          fontSize: spec.fontSize,
          fontFamily: spec.fontFamily,
          fontWeight: spec.fontWeight as "600",
          letterSpacing: spec.letterSpacing,
          // The standard overlay's text-shadow (0 1px 4px rgba(0,0,0,0.55));
          // none for the Whiteboard's clean black type.
          ...(spec.shadow ? { dropShadow: { color: 0x000000, alpha: 0.55, blur: 4, distance: 1, angle: Math.PI / 2 } } : {}),
        },
        resolution: Math.min(2, window.devicePixelRatio || 1),
      });
      text.alpha = spec.alpha;
      text.anchor.set(1, 1);
      text.position.set(spec.right, spec.bottom);
      text.eventMode = "none";
      app.stage.addChild(text);
      recordingWatermarkText = text;
    },
    setBackgroundImage: (dataUrl: string | null) => {
      applyBackgroundImage(dataUrl);
    },
    exportBoardState: () => captureBoardState(),
    importBoardState: (state) => importBoardState(state),
    setOrientation: (quarterTurns: number) => {
      const next = ((Math.trunc(Number.isFinite(quarterTurns) ? quarterTurns : 0) % 4) + 4) % 4;
      if (next === orientationQuarterTurns) return;
      orientationQuarterTurns = next;
      fitToHost();
    },
    getPlayerViews,
    getBallViews,
    setMovementArrowsVisible: setMovementArrowsVisibleInternal,
    getMovementArrowsVisible: () => movementArrowsVisible,
    getExperimentalRenderTargets: () => ({
      app,
      world,
      playersLayer,
      ballLayer,
      itemsLayer,
      getItemTypeForNode: (node) => tacticalItems.find((item) => item.graphic === node)?.type ?? null,
    }),
    exportImageCanvas: () => {
      // Handles / selection halo never appear in an exported image.
      setSelectedPracticeArea(null);
      endAngledZoneEdit();
      const rendererWithExtract = app.renderer as typeof app.renderer & {
        extract?: {
          canvas?: (target: unknown) => unknown;
        };
      };
      // Keep the reference on the object so `this` is preserved when canvas() is called.
      const extract = rendererWithExtract.extract;
      if (!extract || typeof extract.canvas !== "function") {
        return null;
      }

      const resolveHtmlCanvas = (candidate: unknown): HTMLCanvasElement | null =>
        typeof HTMLCanvasElement !== "undefined" && candidate instanceof HTMLCanvasElement ? candidate : null;

      // Editing-only overlays (Shape Lock guide, drag origin line) must never
      // appear in an exported image/screenshot.
      const guideWasVisible = shapeGuideGraphic.visible;
      const originWasVisible = playerOriginGraphic.visible;
      const recordingWatermarkWasVisible = recordingWatermarkText?.visible ?? false;
      shapeGuideGraphic.visible = false;
      playerOriginGraphic.visible = false;
      if (recordingWatermarkText) recordingWatermarkText.visible = false;
      try {
        try {
          const extractedFromStage = resolveHtmlCanvas(extract.canvas(app.stage));
          if (extractedFromStage) {
            return extractedFromStage;
          }
        } catch {
          // Fall back to texture extraction path.
        }

        const generatedTexture = app.renderer.textureGenerator.generateTexture(app.stage);
        try {
          return resolveHtmlCanvas(extract.canvas(generatedTexture));
        } catch {
          return null;
        } finally {
          generatedTexture.destroy(true);
        }
      } finally {
        shapeGuideGraphic.visible = guideWasVisible;
        playerOriginGraphic.visible = originWasVisible;
        if (recordingWatermarkText) recordingWatermarkText.visible = recordingWatermarkWasVisible;
      }
    },
    getCanvas: () => canvas as HTMLCanvasElement,
    setShapeLockMode: (mode) => {
      if (mode !== "off") endAngledZoneEdit();
      setShapeLockModeInternal(mode);
    },
    getShapeLockState: () => ({ mode: shapeLockMode, memberIds: [...shapeMemberIds] }),
    hasFreeDrawContent: () => freeDrawPathByPlayerId.size > 0,
    setShapeLinkSelectMode: (enabled) => {
      if (enabled) endAngledZoneEdit();
      setShapeLinkSelectModeInternal(enabled);
    },
    createShapeLinkFromSelection: () => createShapeLinkFromSelectionInternal(),
    deleteShapeLink: (shapeLinkId) => deleteShapeLinkInternal(shapeLinkId),
    setShapeLinksVisible: (visible) => setShapeLinksVisibleInternal(visible),
    getShapeLinksState: () => ({
      isSelectMode: isShapeLinkSelectMode,
      selectedCount: shapeLinkSelectionOrder.length,
      isSelectionClosed: shapeLinkSelectionClosed,
      showShapeLinks,
      links: shapeLinks.map((link) => ({
        id: link.id,
        memberCount: link.memberIds.length,
        visible: link.visible,
        closed: link.closed,
      })),
    }),
    cancelActiveInteraction: () => {
      angledZoneGesture = null;
      angledToolPendingPress = null;
      releaseActiveDrag();
      resetActiveWhiteboardDrawing();
      clearFreeDrawDraft();
    },
    destroy: () => {
      resizeObserver.disconnect();
      canvas.removeEventListener("webglcontextlost", handleContextLost);
      canvas.removeEventListener("webglcontextrestored", handleContextRestored);
      app.stage.removeAllListeners();
      app.ticker.stop();
      pitchMount?.dispose();
      for (const item of tacticalItems) {
        item.graphic.removeAllListeners();
        item.graphic.destroy();
        item.selectionGraphic.destroy();
      }
      for (const player of players) {
        player.token.removeAllListeners();
      }
      try {
        host.removeChild(canvas);
      } catch {
        // Canvas may already be detached.
      }
      app.destroy(true, { children: true, texture: true });
    },
  };
}
