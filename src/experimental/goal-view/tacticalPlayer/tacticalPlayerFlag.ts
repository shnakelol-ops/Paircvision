import { GOAL_VIEW_ENABLED, GOAL_VIEW_INTERNAL_TOOLS_ENABLED } from "../sequenceGoalView";

/**
 * Tactical Player (sprite players in Goal View). Release protection:
 *  - needs Goal View itself (so VITE_GOAL_VIEW_PUBLIC=false also removes it);
 *  - OFF in public builds until the owner approves: set VITE_GOAL_VIEW_PLAYERS=true
 *    at build time to enable it; VITE_GOAL_VIEW_PLAYERS=false is the kill switch;
 *  - internal testing builds always have it.
 * With it disabled every Goal View code path is unchanged.
 */
export const TACTICAL_PLAYER_ENABLED: boolean =
  GOAL_VIEW_ENABLED &&
  (GOAL_VIEW_INTERNAL_TOOLS_ENABLED || import.meta.env.VITE_GOAL_VIEW_PLAYERS === "true") &&
  import.meta.env.VITE_GOAL_VIEW_PLAYERS !== "false";
