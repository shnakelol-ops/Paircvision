import { StrictMode, Suspense, lazy } from "react";
import { createRoot } from "react-dom/client";

import { OverlayPortalProvider } from "./overlay/OverlayPortalContext";
import PitchFlowCoachShell from "./pages/PitchFlowCoachShell";
import TacticalPadLiteClean from "./pages/TacticalPadLiteClean";
import { TACTICAL_SLATE_SURFACE_ROUTES } from "./pages/tacticalSlateSurface";
import PlayerPerformanceTracker from "./pages/PlayerPerformanceTracker";
import MovementBoardCanvasShellPage from "./pages/MovementBoardCanvasShellPage";
import RapidCaptureLitePage from "./rapid-capture/RapidCaptureLitePage";
import ProTaggerPage from "./pro-tagger/ProTaggerPage";
import VisionTacticsShell from "./features/vision-tactics/VisionTacticsShell";
import VisionTrainingShell from "./vision-training/VisionTrainingShell";
import PitchFlowSettingsShell from "./pages/PitchFlowSettingsShell";
import InternalLauncherPage from "./pages/InternalLauncherPage";
import TeamSheetScreen from "./internal-team-sheet/TeamSheetScreen";
import { GOAL_VIEW_INTERNAL_TOOLS_ENABLED } from "./experimental/goal-view/sequenceGoalView";

const boardShell = () => <PitchFlowCoachShell initialTab="home" />;
const VISION_BOARD_PATH = "/vision-board";
const SETTINGS_PATH = "/settings";
const VISION_TACTICS_PATH = "/vision-tactics";
const VISION_TRAINING_PATH = "/vision-training";
const QUICK_BOARD_PATH = "/quickboard";
const FLOW_STATS_PATH = "/flowstats";
const NOTES_PATH = "/notes";
const PLAYER_PERFORMANCE_TRACKER_PATH = "/player-performance-tracker";
const MOVEMENT_BOARD_LABS_PATH = "/movement-board-labs";
const RAPID_CAPTURE_PATH = "/rapid-capture";
const PRO_TAGGER_PATH    = "/pro-tagger";
const INTERNAL_PATH      = "/internal";
const INTERNAL_TEAM_SHEET_PATH = "/internal/team-sheet";
// Internal Matchday Cover screen — reachable in production from the /internal
// launcher (not the public home screen). Lazy so its code and fonts load
// only when the screen is opened.
const INTERNAL_MATCHDAY_PACK_PATH = "/internal/matchday-pack";
const MatchdayPackScreen = lazy(() => import("./internal-matchday-pack/MatchdayPackScreen"));
const INTERNAL_SLATE_RUGBY_PATH = "/internal/slate/rugby";
// Internal Match Clipper — reachable in production from the /internal launcher
// only. Lazy so the screen and its video engine load only when opened.
const INTERNAL_MATCH_CLIPPER_PATH = "/internal/match-clipper";
const PairCreationsWorkspace = lazy(() => import("./internal-paircreations/PairCreationsWorkspace"));
// Montage Maker MM0.5 Samsung feasibility harness — device testing only; not
// linked from the internal launcher or the public app.
const INTERNAL_MONTAGE_MAKER_PATH = "/internal/montage-maker";
const INTERNAL_MONTAGE_MAKER_LAB_PATH = "/internal/montage-maker-lab";
// Goal View prototype — internal testing only (the experimental branch
// preview, or a dev build with ?goalview). The internal-tools gate is a literal
// false in production builds, so the route and its lazy chunk are compiled out
// there, even though Goal View itself is public on the boards.
const INTERNAL_GOAL_VIEW_PATH = "/internal/goal-view";
const GoalViewPrototypePage = GOAL_VIEW_INTERNAL_TOOLS_ENABLED
  ? lazy(() => import("./experimental/goal-view/GoalViewPrototypePage"))
  : null;
const INTERNAL_REPLAY_3D_PATH = "/internal/replay-3d";
const Replay3DStandalonePage = lazy(() => import("./experimental/replay-3d/Replay3DStandalonePage"));

// Matchday Cover renderer preview — developer builds only. import.meta.env.DEV
// is a literal false in production builds, so the route and its lazy chunk
// are compiled out there.
const INTERNAL_MATCHDAY_COVER_PREVIEW_PATH = "/internal/matchday-cover-preview";
const MatchdayCoverPreviewPage = import.meta.env.DEV
  ? lazy(() => import("./internal-matchday-pack/MatchdayCoverPreviewPage"))
  : null;

function redirectToBoard() {
  if (window.location.pathname !== "/board") {
    window.history.replaceState(null, "", "/board");
  }
  return boardShell;
}

function redirectToVisionBoard() {
  if (window.location.pathname !== VISION_BOARD_PATH) {
    window.history.replaceState(null, "", VISION_BOARD_PATH);
  }
  return TacticalPadLiteClean;
}

function redirectToFlowStats() {
  if (window.location.pathname !== FLOW_STATS_PATH) {
    window.history.replaceState(null, "", FLOW_STATS_PATH);
  }
  return () => <TacticalPadLiteClean initialMode="stats" />;
}

function redirectToNotes() {
  if (window.location.pathname !== NOTES_PATH) {
    window.history.replaceState(null, "", NOTES_PATH);
  }
  return () => <PitchFlowCoachShell initialTab="notes" />;
}

function pickRootComponent() {
  const normalizedPath = window.location.pathname.replace(/\/+$/, "") || "/";
  if (normalizedPath === "/") {
    return redirectToBoard();
  }
  if (normalizedPath === VISION_BOARD_PATH) {
    return TacticalPadLiteClean;
  }
  if (normalizedPath === TACTICAL_SLATE_SURFACE_ROUTES.training) {
    return () => <TacticalPadLiteClean surface="training" />;
  }
  if (normalizedPath === TACTICAL_SLATE_SURFACE_ROUTES.tacticalBoard) {
    return () => <TacticalPadLiteClean surface="tacticalBoard" />;
  }
  if (normalizedPath === TACTICAL_SLATE_SURFACE_ROUTES.whiteboard) {
    return () => <TacticalPadLiteClean surface="whiteboard" />;
  }
  if (normalizedPath === QUICK_BOARD_PATH) {
    return redirectToVisionBoard();
  }
  if (normalizedPath === "/simulator") {
    return redirectToVisionBoard();
  }
  if (normalizedPath === "/flowlab") {
    return redirectToVisionBoard();
  }
  if (normalizedPath === "/tacticalpad-lite") {
    return redirectToVisionBoard();
  }
  if (normalizedPath === "/tacticalpad-lite-clean") {
    return redirectToVisionBoard();
  }
  if (normalizedPath === FLOW_STATS_PATH) {
    return () => <TacticalPadLiteClean initialMode="stats" />;
  }
  if (normalizedPath === "/stats") {
    return redirectToFlowStats();
  }
  if (normalizedPath === "/whiteboard") {
    return redirectToVisionBoard();
  }
  if (normalizedPath === "/board") {
    return boardShell;
  }
  if (normalizedPath === NOTES_PATH) {
    return () => <PitchFlowCoachShell initialTab="notes" />;
  }
  if (normalizedPath === "/library") {
    return redirectToNotes();
  }
  if (normalizedPath === "/sessions") {
    return () => <PitchFlowCoachShell initialTab="sessions" />;
  }
  if (normalizedPath === "/plans") {
    return () => <PitchFlowCoachShell initialTab="plans" />;
  }
  if (normalizedPath.startsWith(VISION_TRAINING_PATH)) {
    return VisionTrainingShell;
  }
  if (normalizedPath === PLAYER_PERFORMANCE_TRACKER_PATH) {
    return PlayerPerformanceTracker;
  }
  if (normalizedPath === MOVEMENT_BOARD_LABS_PATH) {
    return MovementBoardCanvasShellPage;
  }
  if (normalizedPath === RAPID_CAPTURE_PATH) {
    return RapidCaptureLitePage;
  }
  if (normalizedPath === PRO_TAGGER_PATH) {
    return ProTaggerPage;
  }
  if (normalizedPath.startsWith(VISION_TACTICS_PATH)) {
    return VisionTacticsShell;
  }
  if (normalizedPath === SETTINGS_PATH) {
    return PitchFlowSettingsShell;
  }
  if (normalizedPath === INTERNAL_PATH) {
    return InternalLauncherPage;
  }
  if (normalizedPath === INTERNAL_TEAM_SHEET_PATH) {
    return TeamSheetScreen;
  }
  if (normalizedPath === INTERNAL_MATCHDAY_PACK_PATH) {
    return () => (
      <Suspense fallback={null}>
        <MatchdayPackScreen />
      </Suspense>
    );
  }
  if (GoalViewPrototypePage && normalizedPath === INTERNAL_GOAL_VIEW_PATH) {
    return () => (
      <Suspense fallback={null}>
        <GoalViewPrototypePage />
      </Suspense>
    );
  }
  if (normalizedPath === INTERNAL_REPLAY_3D_PATH) {
    return () => (
      <Suspense fallback={null}>
        <Replay3DStandalonePage />
      </Suspense>
    );
  }
  if (MatchdayCoverPreviewPage && normalizedPath === INTERNAL_MATCHDAY_COVER_PREVIEW_PATH) {
    return () => (
      <Suspense fallback={null}>
        <MatchdayCoverPreviewPage />
      </Suspense>
    );
  }
  if (normalizedPath === INTERNAL_MATCH_CLIPPER_PATH) {
    return () => (
      <Suspense fallback={null}>
        <PairCreationsWorkspace />
      </Suspense>
    );
  }
  if (normalizedPath === INTERNAL_MONTAGE_MAKER_PATH || normalizedPath === INTERNAL_MONTAGE_MAKER_LAB_PATH) {
    return () => (
      <Suspense fallback={null}>
        <PairCreationsWorkspace />
      </Suspense>
    );
  }
  if (normalizedPath === INTERNAL_SLATE_RUGBY_PATH) {
    return () => <TacticalPadLiteClean sport="rugby" />;
  }
  return redirectToBoard();
}

const RootComponent = pickRootComponent();

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <OverlayPortalProvider>
      <RootComponent />
    </OverlayPortalProvider>
  </StrictMode>,
);

if (typeof window !== "undefined" && "serviceWorker" in navigator) {
  window.addEventListener("load", () => {
    void navigator.serviceWorker.register("/sw.js");
  });
}
