/** The founder-only "3D Replay" button. The overlay and renderer load only when tapped. */
import { lazy, Suspense, useState } from "react";
import type { TacticalPadLiteSurface } from "../../engine/pixi/createTacticalPadLiteSurface";
import { REPLAY_3D_ENABLED } from "./replay3dFlag";

// Flag off: no chunk is emitted at all.
const Replay3DOverlay = REPLAY_3D_ENABLED ? lazy(() => import("./Replay3DOverlay")) : null;

export default function Replay3DLauncher({ getSurface }: { getSurface: () => TacticalPadLiteSurface | null }) {
  const [open, setOpen] = useState<{ surface: TacticalPadLiteSurface; resume: () => void } | null>(null);

  const show = () => {
    const surface = getSurface();
    if (!surface) return;
    // The board is hidden behind the replay; stop drawing it so the phone only draws 3D.
    const ticker = surface.getExperimentalRenderTargets().app.ticker;
    const wasRunning = ticker.started;
    if (wasRunning) ticker.stop();
    setOpen({ surface, resume: () => (wasRunning ? ticker.start() : undefined) });
  };
  const close = () => {
    open?.resume();
    setOpen(null);
  };

  return (
    <>
      <button
        type="button"
        onClick={show}
        data-action="open-3d-replay"
        style={{ position: "absolute", left: 8, top: 8, zIndex: 40, minHeight: 40, padding: "6px 12px", border: "1px solid #ffffff66", borderRadius: 20, background: "#0c1c12e6", color: "#ffe240", font: "700 14px system-ui, sans-serif" }}
      >
        3D Replay
      </button>
      {open && Replay3DOverlay ? (
        <Suspense fallback={null}>
          <Replay3DOverlay source={open.surface} onClose={close} />
        </Suspense>
      ) : null}
    </>
  );
}
