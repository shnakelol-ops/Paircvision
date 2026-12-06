import type { CSSProperties } from "react";

// Small, shared status UI for recording finalisation (see recordingFinaliser.ts).
// Deliberately reuses the existing REC HUD look and slot (top-right) so the
// recording interface is unchanged apart from this transient state.

const PILL_WRAP_STYLE: CSSProperties = {
  position: "fixed",
  top: "max(10px, calc(env(safe-area-inset-top, 0px) + 8px))",
  right: "max(10px, calc(env(safe-area-inset-right, 0px) + 8px))",
  zIndex: 25,
  display: "flex",
  alignItems: "center",
  gap: "6px",
  background: "rgba(8, 14, 10, 0.88)",
  backdropFilter: "blur(8px)",
  WebkitBackdropFilter: "blur(8px)",
  borderRadius: "20px",
  padding: "5px 10px 5px 8px",
  border: "1px solid rgba(100, 160, 255, 0.32)",
  pointerEvents: "none",
  fontFamily: "Inter, system-ui, sans-serif",
  fontSize: "10px",
  fontWeight: 700,
  letterSpacing: "0.04em",
  color: "rgba(180, 222, 255, 0.95)",
};

const DOT_STYLE: CSSProperties = {
  width: "8px",
  height: "8px",
  borderRadius: "50%",
  background: "#60a5fa",
  animation: "tp-rec-pulse 1.1s ease-in-out infinite",
  flexShrink: 0,
};

/** Shown in place of the REC HUD between Stop and "Clip Ready". */
export function RecordingFinalisingPill() {
  return (
    <div style={PILL_WRAP_STYLE} role="status" aria-live="polite" data-recording-finalising="true">
      <span style={DOT_STYLE} aria-hidden="true" />
      Finalising video…
    </div>
  );
}

const WARNING_STYLE: CSSProperties = {
  fontSize: "9px",
  lineHeight: 1.35,
  color: "rgba(255, 200, 110, 0.92)",
  fontFamily: "Inter, system-ui, sans-serif",
  background: "rgba(60, 36, 0, 0.45)",
  border: "1px solid rgba(255, 184, 60, 0.30)",
  borderRadius: "6px",
  padding: "4px 6px",
};

/** Non-blocking warning: finalisation failed, the original recording is kept and still usable. */
export function RecordingFinaliseWarning({ message }: { message: string }) {
  return (
    <div style={WARNING_STYLE} role="status" data-recording-finalise-warning="true">
      ⚠ {message}
    </div>
  );
}
