// Tactical Player — launcher + settings (inside the Tokens menu) and the quick
// switch in the Goal View camera row. Presentation only: nothing here touches a
// saved board (no playerTokenStyle / playerPresentation involvement).
import { useState, type CSSProperties } from "react";
import type { GoalViewMode } from "../goalViewCamera";
import type { GoalViewCamera } from "../sequenceGoalView";
import type { TacticalPlayerController, TacticalPlayerSnapshot } from "./tacticalPlayerController";
import { TACTICAL_PLAYER_SIZES, TACTICAL_PLAYER_SIZE_LABEL, type TacticalPlayerSize } from "./tacticalPlayerPrefs";

/** Tilt used by the "Elevated" view (validated 48–50° in the lab; inside the 20–75° orbit limits). */
export const ELEVATED_CAMERA_DEG = 50;

const BTN: CSSProperties = {
  minHeight: 44, borderRadius: 10, border: "1px solid rgba(170, 196, 220, 0.3)", background: "rgba(15, 24, 31, 0.82)",
  color: "rgba(232, 241, 249, 0.95)", fontFamily: "Inter, system-ui, sans-serif", fontSize: 13, fontWeight: 650, cursor: "pointer",
  padding: "0 10px", touchAction: "manipulation", WebkitTapHighlightColor: "transparent",
};
const BTN_ON: CSSProperties = { ...BTN, border: "1px solid rgba(124, 255, 114, 0.6)", background: "rgba(124, 255, 114, 0.16)", color: "#f3fff1" };
const LABEL: CSSProperties = { margin: "4px 0 0", color: "rgba(220, 233, 246, 0.9)", fontFamily: "Inter, system-ui, sans-serif", fontSize: 10, fontWeight: 650, letterSpacing: 0.3, textTransform: "uppercase" };
const ROW = (n: number): CSSProperties => ({ display: "grid", gridTemplateColumns: `repeat(${n}, 1fr)`, gap: 6 });
const NOTE: CSSProperties = { margin: 0, color: "rgba(200, 218, 232, 0.75)", fontFamily: "Inter, system-ui, sans-serif", fontSize: 11, lineHeight: 1.35 };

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
  return (
    <div style={{ display: "grid", gap: 6 }} data-testid="tactical-player-menu">
      <button type="button" className="control-button" style={{ ...(on ? BTN_ON : BTN), textAlign: "left", display: "grid", gap: 2, padding: "6px 10px" }}
        aria-expanded={open} data-action="tactical-player-launcher" onClick={() => setOpen((v) => !v)}>
        <span>Tactical Player</span>
        <span style={{ fontSize: 10, fontWeight: 560, opacity: 0.75 }}>{tacticalPlayerSummary(snapshot)} {open ? "⌄" : "›"}</span>
      </button>
      {open ? (
        <div style={{ display: "grid", gap: 6 }}>
          <p style={LABEL}>View</p>
          <div style={ROW(2)} role="group" aria-label="Player appearance">
            <button type="button" className="control-button" style={!on ? BTN_ON : BTN} aria-pressed={!on} data-action="tp-classic" onClick={() => choose("classic")}>Classic</button>
            <button type="button" className="control-button" style={on ? BTN_ON : BTN} aria-pressed={on} data-action="tp-tactical" onClick={() => choose("tacticalPlayer")}>Tactical Player</button>
          </div>
          {snapshot.status === "unavailable" ? <p style={{ ...NOTE, color: "#fbbf24" }}>Tactical Player isn’t available on this device, so Classic players are shown.</p> : null}
          {on ? <p style={NOTE}>{inGoalView ? "Showing in Goal View." : "Appears in Goal View."}</p> : null}
          <p style={LABEL}>Size</p>
          <div style={ROW(3)} role="group" aria-label="Tactical Player size">
            {TACTICAL_PLAYER_SIZES.map((s: TacticalPlayerSize) => (
              <button key={s} type="button" className="control-button" style={p.size === s ? BTN_ON : BTN} aria-pressed={p.size === s} data-action={`tp-size-${s}`} onClick={() => controller.setPrefs({ size: s })}>{TACTICAL_PLAYER_SIZE_LABEL[s]}</button>
            ))}
          </div>
          <p style={LABEL}>Player Labels</p>
          <div style={ROW(2)} role="group" aria-label="Player labels">
            <button type="button" className="control-button" style={p.labels ? BTN_ON : BTN} aria-pressed={p.labels} data-action="tp-labels-on" onClick={() => controller.setPrefs({ labels: true })}>On</button>
            <button type="button" className="control-button" style={!p.labels ? BTN_ON : BTN} aria-pressed={!p.labels} data-action="tp-labels-off" onClick={() => controller.setPrefs({ labels: false })}>Off</button>
          </div>
          <p style={LABEL}>Movement Arrows</p>
          <div style={ROW(2)} role="group" aria-label="Movement arrows">
            <button type="button" className="control-button" style={p.arrows ? BTN_ON : BTN} aria-pressed={p.arrows} data-action="tp-arrows-on" onClick={() => controller.setPrefs({ arrows: true })}>On</button>
            <button type="button" className="control-button" style={!p.arrows ? BTN_ON : BTN} aria-pressed={!p.arrows} data-action="tp-arrows-off" onClick={() => controller.setPrefs({ arrows: false })}>Off</button>
          </div>
          {on && inGoalView && camera ? (
            <>
              <p style={LABEL}>Camera</p>
              <div style={ROW(2)} role="group" aria-label="Tactical Player camera">
                <button type="button" className="control-button" style={elevated ? BTN_ON : BTN} aria-pressed={elevated} data-action="tp-elevated"
                  onClick={() => camera.setElevation?.(elevated ? null : ELEVATED_CAMERA_DEG)}>Elevated</button>
                <button type="button" className="control-button" style={camera.fitted ? BTN_ON : BTN} aria-pressed={camera.fitted} data-action="tp-fit" onClick={camera.toggleFit}>Fit Pitch</button>
              </div>
            </>
          ) : null}
        </div>
      ) : null}
    </div>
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
      <span aria-hidden="true" style={{ width: 36, height: 28, borderRadius: 14, display: "flex", alignItems: "center", justifyContent: "center", fontSize: 14, fontWeight: 800,
        background: on ? "rgba(124, 255, 114, 0.9)" : "rgba(8, 16, 22, 0.78)", color: on ? "#06150F" : "#f3f7f4", border: "1px solid rgba(255,255,255,0.35)" }}>🏃</span>
    </button>
  );
}
