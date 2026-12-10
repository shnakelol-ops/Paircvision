// Tactical Player — launcher + settings (inside the Tokens menu) and the quick
// switch in the Goal View camera row. Presentation only: nothing here touches a
// saved board (no playerTokenStyle / playerPresentation involvement).
import { useState, type CSSProperties } from "react";
import type { GoalViewMode } from "../goalViewCamera";
import type { GoalViewCamera } from "../sequenceGoalView";
import type { TacticalPlayerController, TacticalPlayerSnapshot } from "./tacticalPlayerController";
import {
  PLAYER_TOKENS_MENU_TRIGGER_CURRENT_STYLE,
  PLAYER_TOKENS_MENU_TRIGGER_STYLE,
  PLAYER_TOKENS_MENU_TRIGGER_TITLE_ROW_STYLE,
  PLAYER_TOKENS_SUBMENU_STYLE,
  TOKEN_STYLE_MENU_BUTTON_ACTIVE_STYLE,
  TOKEN_STYLE_MENU_BUTTON_STYLE,
  TOKEN_STYLE_MENU_LABEL_STYLE,
} from "../../../pages/slateMenuStyles";
import { TACTICAL_PLAYER_SIZES, TACTICAL_PLAYER_SIZE_LABEL, type TacticalPlayerSize } from "./tacticalPlayerPrefs";

/** Tilt used by the "Elevated" view (validated 48–50° in the lab; inside the 20–75° orbit limits). */
export const ELEVATED_CAMERA_DEG = 50;

// Compact segmented controls built from the Slate menu's own button styles (see pages/slateMenuStyles.ts):
// same borders, type and green active state, centred, 32px high (Slate's own menu buttons are 26–30px).
const SEG_H = 32;
const seg = (on: boolean): CSSProperties => ({
  ...(on ? TOKEN_STYLE_MENU_BUTTON_ACTIVE_STYLE : TOKEN_STYLE_MENU_BUTTON_STYLE),
  height: SEG_H, minWidth: 0, textAlign: "center", padding: "0 4px", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap",
  touchAction: "manipulation", WebkitTapHighlightColor: "transparent",
});
const ROW = (n: number): CSSProperties => ({ display: "grid", gridTemplateColumns: `repeat(${n}, minmax(0, 1fr))`, gap: 3 });
const LABELLED_ROW: CSSProperties = { display: "grid", gridTemplateColumns: "34px minmax(0, 1fr)", alignItems: "center", gap: 6 };
const NOTE: CSSProperties = { margin: 0, color: "rgba(200, 218, 232, 0.68)", fontFamily: "Inter, system-ui, sans-serif", fontSize: 9, lineHeight: 1.3 };

export const tacticalPlayerSummary = (s: TacticalPlayerSnapshot): string =>
  s.status === "unavailable" ? "Unavailable · Classic" : s.prefs.appearance === "tacticalPlayer" ? `On · ${TACTICAL_PLAYER_SIZE_LABEL[s.prefs.size]}` : "Off · Classic";

export function TacticalPlayerMenuSection({
  controller, snapshot, goalViewMode, camera, onEnterGoalView,
}: {
  controller: TacticalPlayerController;
  snapshot: TacticalPlayerSnapshot;
  goalViewMode: GoalViewMode;
  camera: GoalViewCamera | null;
  /** Tactical Player draws in Goal View only, so choosing it from Top-Down opens Goal View. */
  onEnterGoalView: () => void;
}) {
  const [open, setOpen] = useState(false);
  const p = snapshot.prefs;
  const on = p.appearance === "tacticalPlayer";
  const inGoalView = goalViewMode !== "top-down";
  const elevated = camera?.orbit.elevationDeg === ELEVATED_CAMERA_DEG;
  const choose = (appearance: "classic" | "tacticalPlayer") => {
    controller.setPrefs({ appearance });
    if (appearance === "tacticalPlayer" && !inGoalView) onEnterGoalView();
  };
  const tick = (v: boolean, text: string) => (v ? `✓ ${text}` : text);
  return (
    <div style={{ display: "grid", gap: 5 }} data-testid="tactical-player-menu">
      <button type="button" className="control-button" style={PLAYER_TOKENS_MENU_TRIGGER_STYLE}
        aria-expanded={open} data-action="tactical-player-launcher" onClick={() => setOpen((v) => !v)}>
        <span style={PLAYER_TOKENS_MENU_TRIGGER_TITLE_ROW_STYLE}>Tactical Player</span>
        <span style={PLAYER_TOKENS_MENU_TRIGGER_CURRENT_STYLE}>Current: {tacticalPlayerSummary(snapshot)} {open ? "⌄" : "›"}</span>
      </button>
      {open ? (
        <div style={PLAYER_TOKENS_SUBMENU_STYLE}>
          <div style={ROW(2)} role="group" aria-label="Player appearance">
            <button type="button" className="control-button" style={seg(!on)} aria-pressed={!on} data-action="tp-classic" onClick={() => choose("classic")}>Classic</button>
            <button type="button" className="control-button" style={seg(on)} aria-pressed={on} data-action="tp-tactical" onClick={() => choose("tacticalPlayer")}>Tactical Player</button>
          </div>
          {snapshot.status === "unavailable" ? <p style={{ ...NOTE, color: "#fbbf24" }}>Not available on this device — Classic players shown.</p> : null}
          {on && !inGoalView ? <p style={NOTE}>Appears in Goal View.</p> : null}
          <div style={LABELLED_ROW}>
            <p style={TOKEN_STYLE_MENU_LABEL_STYLE}>Size</p>
            <div style={ROW(3)} role="group" aria-label="Tactical Player size">
              {TACTICAL_PLAYER_SIZES.map((s: TacticalPlayerSize) => (
                <button key={s} type="button" className="control-button" style={seg(p.size === s)} aria-pressed={p.size === s} data-action={`tp-size-${s}`} onClick={() => controller.setPrefs({ size: s })}>{TACTICAL_PLAYER_SIZE_LABEL[s]}</button>
              ))}
            </div>
          </div>
          <div style={ROW(2)} role="group" aria-label="Display options">
            <button type="button" className="control-button" style={seg(p.labels)} aria-pressed={p.labels} data-action="tp-labels" onClick={() => controller.setPrefs({ labels: !p.labels })}>{tick(p.labels, "Player Labels")}</button>
            <button type="button" className="control-button" style={seg(p.arrows)} aria-pressed={p.arrows} data-action="tp-arrows" onClick={() => controller.setPrefs({ arrows: !p.arrows })}>{tick(p.arrows, "Movement Arrows")}</button>
          </div>
          {on && inGoalView && camera ? (
            <div style={ROW(2)} role="group" aria-label="Tactical Player camera">
              <button type="button" className="control-button" style={seg(elevated)} aria-pressed={elevated} data-action="tp-elevated"
                onClick={() => camera.setElevation?.(elevated ? null : ELEVATED_CAMERA_DEG)}>{tick(elevated, "Elevated")}</button>
              <button type="button" className="control-button" style={seg(camera.fitted)} aria-pressed={camera.fitted} data-action="tp-fit" onClick={camera.toggleFit}>{tick(camera.fitted, "Fit Pitch")}</button>
            </div>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

/**
 * Heroicons (MIT) "user", outline, 24×24 — the same icon family the Slate player tokens already use
 * (engine/pixi/createHeroiconUserCircleToken.ts). Drawn in currentColor so it follows the pill's states.
 */
function PlayerIcon() {
  return (
    <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
      <path d="M15.75 6a3.75 3.75 0 1 1-7.5 0 3.75 3.75 0 0 1 7.5 0ZM4.501 20.118a7.5 7.5 0 0 1 14.998 0A17.933 17.933 0 0 1 12 21.75c-2.676 0-5.216-.584-7.499-1.632Z" />
    </svg>
  );
}

const QUICK: CSSProperties = { width: 44, height: 44, padding: 0, margin: 0, border: "none", background: "transparent", display: "flex", alignItems: "center", justifyContent: "center", cursor: "pointer", touchAction: "manipulation", WebkitTapHighlightColor: "transparent" };

/** One-tap Classic ↔ Tactical Player switch, in the Goal View camera row (same 44px footprint as its neighbours). */
export function TacticalPlayerQuickToggle({ controller, snapshot }: { controller: TacticalPlayerController; snapshot: TacticalPlayerSnapshot }) {
  const on = snapshot.prefs.appearance === "tacticalPlayer" && snapshot.status !== "unavailable";
  return (
    <button type="button" style={QUICK} data-action="tactical-player-quick" aria-pressed={on}
      aria-label={on ? "Tactical Player: on. Tap for Classic players" : "Classic players. Tap for Tactical Player"}
      title="Tactical Player" onClick={() => controller.setPrefs({ appearance: on ? "classic" : "tacticalPlayer" })}>
      <span aria-hidden="true" style={{ width: 36, height: 28, borderRadius: 14, display: "flex", alignItems: "center", justifyContent: "center",
        background: on ? "rgba(124, 255, 114, 0.9)" : "rgba(8, 16, 22, 0.78)", color: on ? "#06150F" : "#f3f7f4", border: "1px solid rgba(255,255,255,0.35)" }}>
        <PlayerIcon />
      </span>
    </button>
  );
}
