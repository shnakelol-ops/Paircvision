import { useSyncExternalStore } from "react";
import type { TacticalPlayerController, TacticalPlayerSnapshot } from "./tacticalPlayerController";

const NONE: TacticalPlayerSnapshot = {
  prefs: { appearance: "classic", size: "normal", labels: true, arrows: true },
  supported: false, status: "off", active: false, error: null,
};
const noop = () => () => undefined;

/** Controller snapshot as React state (null controller = feature not offered). */
export function useTacticalPlayer(controller: TacticalPlayerController | null): TacticalPlayerSnapshot {
  return useSyncExternalStore(controller ? controller.subscribe : noop, controller ? controller.getSnapshot : () => NONE, () => NONE);
}
