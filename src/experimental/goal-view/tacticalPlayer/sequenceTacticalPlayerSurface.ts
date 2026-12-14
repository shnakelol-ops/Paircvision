// Tactical Player for Tactical Sequence: adapts the Sequence canvas shell to the surface the
// Tactical Player controller already consumes on Tactical Slate. Read-only: it only describes the
// board the shell is showing (live token positions, the one ball) in the same view shapes. No board
// state, playback or rendering of the Sequence is touched, and nothing here is persisted.
import type { Container } from "pixi.js";
import { KIT_COLOR_NUMERIC, resolveBallDrawRadius, type FlowItemType, type TacticalBallView, type TacticalPlayerView } from "../../../engine/pixi/createTacticalPadLiteSurface";
import { isGoalkeeperToken, isOppositionToken } from "../../../features/vision-tactics/teamKit";
import type { BallType, MovementCanvasShellHandle } from "../../../movement-board/shell/types";
import type { TacticalPlayerSurface } from "./tacticalPlayerController";

/** The Sequence's ball types as the FlowItemType the sprite layer sizes and textures balls by. */
const FLOW_TYPE_BY_BALL: Record<BallType, FlowItemType> = {
  footballSmall: "footballSmall",
  footballMedium: "football",
  sliotarSmall: "sliotarSmall",
  sliotarMedium: "sliotar",
};

/** The part of the shell the adapter reads. */
export type SequenceTacticalPlayerShell = Pick<
  MovementCanvasShellHandle,
  "getExperimentalRenderTargets" | "getTokens" | "getTokenWorldPosition" | "getBallState"
>;

export function createSequenceTacticalPlayerSurface(shell: SequenceTacticalPlayerShell): TacticalPlayerSurface {
  const ballNode = (): Container | null => shell.getExperimentalRenderTargets().ballLayer.children[0] as Container | undefined ?? null;
  const currentBallType = (): FlowItemType => FLOW_TYPE_BY_BALL[shell.getBallState().ballType ?? "footballSmall"];

  const getPlayerViews = (): TacticalPlayerView[] => {
    const views: TacticalPlayerView[] = [];
    for (const token of shell.getTokens()) {
      // Ghost tokens are not drawn as players in Tactical Player (Classic still shows them).
      if (token.isGhost === true) continue;
      const world = shell.getTokenWorldPosition(token.id);
      if (!world) continue;
      const base = KIT_COLOR_NUMERIC[token.color] != null ? token.color : "blue";
      const patternColor = token.kitPatternColor ?? "white";
      views.push({
        id: token.id,
        number: Number.isFinite(token.number) ? Math.max(0, Math.floor(token.number)) : 0,
        // Our Team defends left / attacks right (BLUE, +x); opposition and bibs face the other way (RED).
        team: isOppositionToken(token) ? "RED" : "BLUE",
        isGoalkeeper: isGoalkeeperToken(token),
        label: token.label ?? String(token.number),
        kitBaseColor: base,
        kitBaseColorNumeric: KIT_COLOR_NUMERIC[base],
        kitPattern: token.kitPattern ?? "plain",
        kitPatternColor: patternColor,
        kitPatternColorNumeric: KIT_COLOR_NUMERIC[patternColor],
        worldX: world.x,
        worldY: world.y,
        visible: true,
      });
    }
    return views;
  };

  const getBallViews = (): TacticalBallView[] => {
    const node = ballNode();
    if (!node) return [];
    const state = shell.getBallState();
    const type = currentBallType();
    return [{
      id: "sequence-ball",
      type,
      worldX: node.position.x,
      worldY: node.position.y,
      scale: 1,
      radiusWorld: resolveBallDrawRadius(type),
      // During a pass or shot the shell clears the carrier, so the ball is free and drawn where it flies.
      attachedPlayerId: state.carrierId ?? null,
      isFree: !state.carrierId,
      visible: node.visible,
    }];
  };

  return {
    getExperimentalRenderTargets: () => {
      const t = shell.getExperimentalRenderTargets();
      return {
        app: t.app,
        world: t.world,
        playersLayer: t.tokenLayer,
        ballLayer: t.ballLayer,
        // The Sequence has no equipment layer; the controller never reads it.
        itemsLayer: t.world,
        // The ball node is the shell's single ball, drawn as its current type.
        getItemTypeForNode: (node) => (node === ballNode() ? currentBallType() : null),
      };
    },
    getPlayerViews,
    getBallViews,
    // Movement Arrows are Tactical Slate drawings; the Sequence has none, so there is nothing to hide.
    setMovementArrowsVisible: () => undefined,
    getMovementArrowsVisible: () => true,
  };
}
