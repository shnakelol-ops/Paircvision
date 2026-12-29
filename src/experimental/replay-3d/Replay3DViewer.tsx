import { useCallback, useMemo, useRef, useState } from "react";
import Replay3DViewport from "./Replay3DViewport";
import { compileTacticalSlateTimeline } from "./timelineCompiler";
import type {
  CameraPreset,
  OverlayVisibility,
  PerfMetrics,
  Replay3DSnapshot,
} from "./types";

type Replay3DViewerProps = {
  snapshot: Replay3DSnapshot;
  onClose?: () => void;
  routinePicker?: {
    options: Array<{ id: string; label: string }>;
    selectedId: string;
    onSelect: (id: string) => void;
  };
};

const SPEED_OPTIONS = [0.25, 0.5, 0.75, 1, 1.5, 2] as const;

const CAMERA_PRESETS: Array<{ id: CameraPreset; label: string }> = [
  { id: "coach", label: "Coach" },
  { id: "goalkeeper", label: "GK" },
  { id: "player", label: "Player" },
  { id: "tacticalHigh", label: "High" },
  { id: "followBall", label: "Ball" },
];

export default function Replay3DViewer({
  snapshot,
  onClose,
  routinePicker,
}: Replay3DViewerProps) {
  const timeline = useMemo(() => compileTacticalSlateTimeline(snapshot), [snapshot]);

  const timeSecRef = useRef(0);
  const [displayTime, setDisplayTime] = useState(0);
  const [activeCallout, setActiveCallout] = useState<string | null>(null);
  const [isPlaying, setIsPlaying] = useState(timeline.durationSec > 0);
  const [speedMultiplier, setSpeedMultiplier] = useState<number>(1);
  const [loop, setLoop] = useState(true);
  const [cameraPreset, setCameraPreset] = useState<CameraPreset>("coach");
  const [selectedPlayerId, setSelectedPlayerId] = useState<string | null>(
    () => timeline.tokens.find((t) => t.team !== "away" && t.number !== 1)?.id ?? timeline.tokens[0]?.id ?? null,
  );
  const [cameraResetSignal, setCameraResetSignal] = useState(0);
  const [perfMetrics, setPerfMetrics] = useState<PerfMetrics | null>(null);
  const [overlays, setOverlays] = useState<OverlayVisibility>({
    runArrows: true,
    passArcs: true,
    numberLabels: true,
    zones: true,
    calloutHud: true,
    perfHud: false,
  });

  // Reset playback clock when switching routines
  const prevRoutineRef = useRef(snapshot);
  if (prevRoutineRef.current !== snapshot) {
    prevRoutineRef.current = snapshot;
    timeSecRef.current = 0;
  }

  const handleTimeUpdate = useCallback((t: number, callout: string | null) => {
    setDisplayTime(t);
    setActiveCallout(callout);
  }, []);

  const handlePlaybackEnd = useCallback(() => {
    setIsPlaying(false);
  }, []);

  const handlePlayPause = () => {
    if (timeline.durationSec <= 0) return;
    if (!isPlaying && timeSecRef.current >= timeline.durationSec - 0.05) {
      timeSecRef.current = 0;
      setDisplayTime(0);
    }
    setIsPlaying((p) => !p);
  };

  const handleReset = () => {
    timeSecRef.current = 0;
    setDisplayTime(0);
    setIsPlaying(true);
  };

  const handleScrub = (nextSec: number) => {
    timeSecRef.current = nextSec;
    setDisplayTime(nextSec);
  };

  const toggleOverlay = (key: keyof OverlayVisibility) => {
    setOverlays((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  const hasMotion = timeline.durationSec > 0;

  return (
    <div
      style={{
        position: "fixed",
        inset: 0,
        zIndex: 9500,
        display: "flex",
        flexDirection: "column",
        background: "#080d18",
        color: "#f1f5f9",
        fontFamily: "system-ui, -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif",
        userSelect: "none",
      }}
    >
      {/* Top Bar */}
      <div
        style={{
          display: "flex",
          flexWrap: "wrap",
          alignItems: "center",
          justifyContent: "space-between",
          gap: 8,
          padding: "8px 12px",
          background: "#0f172a",
          borderBottom: "1px solid #1e293b",
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: 8, minWidth: 0 }}>
          <span
            style={{
              background: "linear-gradient(135deg, #22c55e, #f59e0b)",
              color: "#041008",
              fontWeight: 800,
              fontSize: 10.5,
              padding: "3px 7px",
              borderRadius: 6,
              letterSpacing: "0.05em",
              flexShrink: 0,
            }}
          >
            3D REPLAY
          </span>
          {routinePicker ? (
            <select
              aria-label="Select routine"
              value={routinePicker.selectedId}
              onChange={(e) => {
                routinePicker.onSelect(e.target.value);
                timeSecRef.current = 0;
                setDisplayTime(0);
                setIsPlaying(true);
              }}
              style={{
                background: "#1e293b",
                color: "#f8fafc",
                border: "1px solid #334155",
                borderRadius: 6,
                padding: "4px 8px",
                fontSize: 12.5,
                fontWeight: 600,
                maxWidth: 260,
              }}
            >
              {routinePicker.options.map((opt) => (
                <option key={opt.id} value={opt.id}>
                  {opt.label}
                </option>
              ))}
            </select>
          ) : (
            <span
              style={{
                fontSize: 13,
                fontWeight: 700,
                whiteSpace: "nowrap",
                overflow: "hidden",
                textOverflow: "ellipsis",
                maxWidth: 220,
              }}
            >
              {timeline.routineName}
            </span>
          )}
        </div>

        {/* Camera Presets */}
        <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 4 }}>
          {CAMERA_PRESETS.map((cam) => {
            const active = cameraPreset === cam.id;
            return (
              <button
                key={cam.id}
                type="button"
                onClick={() => {
                  setCameraPreset(cam.id);
                  setCameraResetSignal((n) => n + 1);
                }}
                style={{
                  padding: "4px 9px",
                  borderRadius: 6,
                  fontSize: 11.5,
                  fontWeight: 700,
                  cursor: "pointer",
                  border: active ? "1px solid #f59e0b" : "1px solid #334155",
                  background: active ? "rgba(245, 158, 11, 0.2)" : "#1e293b",
                  color: active ? "#fde68a" : "#cbd5e1",
                }}
              >
                {cam.label}
              </button>
            );
          })}

          {cameraPreset === "player" && timeline.tokens.length > 0 ? (
            <select
              aria-label="Follow player"
              value={selectedPlayerId ?? ""}
              onChange={(e) => {
                setSelectedPlayerId(e.target.value);
                setCameraResetSignal((n) => n + 1);
              }}
              style={{
                background: "#1e293b",
                color: "#fde68a",
                border: "1px solid #f59e0b",
                borderRadius: 6,
                padding: "3px 6px",
                fontSize: 11.5,
                fontWeight: 700,
              }}
            >
              {timeline.tokens.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.team === "away" ? "Opp" : "Team"} #{t.number}
                </option>
              ))}
            </select>
          ) : null}

          <button
            type="button"
            onClick={() => setCameraResetSignal((n) => n + 1)}
            title="Reset camera angle"
            style={{
              padding: "4px 8px",
              borderRadius: 6,
              fontSize: 11,
              fontWeight: 600,
              cursor: "pointer",
              border: "1px solid #334155",
              background: "#0f172a",
              color: "#94a3b8",
            }}
          >
            Reset Cam
          </button>

          {onClose ? (
            <button
              type="button"
              onClick={onClose}
              style={{
                padding: "4px 10px",
                borderRadius: 6,
                fontSize: 12,
                fontWeight: 700,
                cursor: "pointer",
                border: "1px solid #ef4444",
                background: "rgba(239, 68, 68, 0.16)",
                color: "#fecaca",
                marginLeft: 4,
              }}
            >
              Back to Slate
            </button>
          ) : null}
        </div>
      </div>

      {/* 3D WebGL Stage */}
      <div style={{ position: "relative", flex: 1, minHeight: 0 }}>
        <Replay3DViewport
          timeline={timeline}
          timeSecRef={timeSecRef}
          isPlaying={isPlaying}
          speedMultiplier={speedMultiplier}
          loop={loop}
          cameraPreset={cameraPreset}
          selectedPlayerId={selectedPlayerId}
          cameraResetSignal={cameraResetSignal}
          overlays={overlays}
          onTimeUpdate={handleTimeUpdate}
          onPlaybackEnd={handlePlaybackEnd}
          onPerfSample={setPerfMetrics}
        />

        {/* Floating Coaching Action Callout + Optional Perf HUD (auto-wraps cleanly on 390px phones) */}
        <div
          style={{
            position: "absolute",
            top: 8,
            left: 10,
            right: 10,
            display: "flex",
            flexWrap: "wrap",
            alignItems: "center",
            justifyContent: "space-between",
            gap: 6,
            pointerEvents: "none",
          }}
        >
          {overlays.calloutHud && (activeCallout || !hasMotion) ? (
            <div
              style={{
                padding: "4px 10px",
                borderRadius: 999,
                background: "rgba(15, 23, 42, 0.84)",
                border: "1px solid rgba(250, 204, 21, 0.45)",
                color: "#fef08a",
                fontSize: 11.5,
                fontWeight: 700,
                backdropFilter: "blur(6px)",
              }}
            >
              {hasMotion
                ? activeCallout
                : "Static Formation — Draw runs or passes in Tactical Slate to animate"}
            </div>
          ) : (
            <div />
          )}

          {overlays.perfHud && perfMetrics ? (
            <div
              style={{
                padding: "4px 9px",
                borderRadius: 8,
                background: "rgba(2, 6, 23, 0.84)",
                border: "1px solid rgba(56, 189, 248, 0.4)",
                color: "#bae6fd",
                fontSize: 10.5,
                fontFamily: "ui-monospace, SFMono-Regular, Menlo, monospace",
              }}
            >
              {perfMetrics.fps} FPS · {perfMetrics.frameTimeMs}ms · {perfMetrics.drawCalls} draws ·{" "}
              {Math.round(perfMetrics.triangles / 1000)}k tris · DPR {perfMetrics.pixelRatio}
            </div>
          ) : null}
        </div>

        {/* Subtle gesture hint */}
        <div
          style={{
            position: "absolute",
            bottom: 8,
            right: 10,
            padding: "3px 8px",
            borderRadius: 6,
            background: "rgba(15, 23, 42, 0.65)",
            color: "#94a3b8",
            fontSize: 10.5,
            pointerEvents: "none",
          }}
        >
          Drag to orbit · Pinch/Scroll to zoom
        </div>
      </div>

      {/* Bottom Transport & Tactical Overlay Dock */}
      <div
        style={{
          display: "flex",
          flexDirection: "column",
          gap: 6,
          padding: "8px 12px 10px",
          background: "#0f172a",
          borderTop: "1px solid #1e293b",
        }}
      >
        {/* Scrubber Row */}
        <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
          <button
            type="button"
            disabled={!hasMotion}
            onClick={handlePlayPause}
            style={{
              padding: "6px 14px",
              borderRadius: 8,
              fontSize: 12.5,
              fontWeight: 800,
              cursor: hasMotion ? "pointer" : "not-allowed",
              border: "none",
              background: hasMotion ? "#22c55e" : "#334155",
              color: hasMotion ? "#041008" : "#94a3b8",
              minWidth: 68,
            }}
          >
            {isPlaying ? "Pause" : "Play"}
          </button>

          <button
            type="button"
            disabled={!hasMotion}
            onClick={handleReset}
            style={{
              padding: "6px 10px",
              borderRadius: 8,
              fontSize: 12,
              fontWeight: 700,
              cursor: hasMotion ? "pointer" : "not-allowed",
              border: "1px solid #334155",
              background: "#1e293b",
              color: "#e2e8f0",
            }}
          >
            Reset
          </button>

          <input
            type="range"
            aria-label="Replay timeline scrubber"
            min={0}
            max={Math.max(0.1, timeline.durationSec)}
            step={0.02}
            disabled={!hasMotion}
            value={Math.min(displayTime, Math.max(0.1, timeline.durationSec))}
            onChange={(e) => handleScrub(Number(e.target.value))}
            style={{ flex: 1, accentColor: "#22c55e", cursor: "pointer" }}
          />

          <span
            style={{
              fontSize: 11.5,
              fontFamily: "ui-monospace, SFMono-Regular, Menlo, monospace",
              color: "#cbd5e1",
              minWidth: 74,
              textAlign: "right",
            }}
          >
            {displayTime.toFixed(1)}s / {timeline.durationSec.toFixed(1)}s
          </span>
        </div>

        {/* Speed + Overlays Row */}
        <div
          style={{
            display: "flex",
            flexWrap: "wrap",
            alignItems: "center",
            justifyContent: "space-between",
            gap: 6,
          }}
        >
          {/* Speed Buttons */}
          <div style={{ display: "flex", alignItems: "center", gap: 4, flexWrap: "wrap" }}>
            <span style={{ fontSize: 11, color: "#94a3b8", fontWeight: 700, marginRight: 2 }}>
              Speed
            </span>
            {SPEED_OPTIONS.map((sp) => {
              const active = speedMultiplier === sp;
              return (
                <button
                  key={sp}
                  type="button"
                  onClick={() => setSpeedMultiplier(sp)}
                  style={{
                    padding: "3px 7px",
                    borderRadius: 6,
                    fontSize: 11,
                    fontWeight: 700,
                    cursor: "pointer",
                    border: active ? "1px solid #38bdf8" : "1px solid #334155",
                    background: active ? "rgba(56, 189, 248, 0.2)" : "#1e293b",
                    color: active ? "#bae6fd" : "#94a3b8",
                  }}
                >
                  {sp}×
                </button>
              );
            })}
            <button
              type="button"
              onClick={() => setLoop((l) => !l)}
              style={{
                padding: "3px 8px",
                borderRadius: 6,
                fontSize: 11,
                fontWeight: 700,
                cursor: "pointer",
                border: loop ? "1px solid #22c55e" : "1px solid #334155",
                background: loop ? "rgba(34, 197, 94, 0.16)" : "#1e293b",
                color: loop ? "#86efac" : "#94a3b8",
                marginLeft: 2,
              }}
            >
              Loop {loop ? "On" : "Off"}
            </button>
          </div>

          {/* Optional Tactical Overlays */}
          <div style={{ display: "flex", alignItems: "center", gap: 4, flexWrap: "wrap" }}>
            {(
              [
                ["runArrows", "Arrows"],
                ["passArcs", "Arcs"],
                ["numberLabels", "Numbers"],
                ["zones", "Zones"],
                ["calloutHud", "Callouts"],
                ["perfHud", "Perf"],
              ] as Array<[keyof OverlayVisibility, string]>
            ).map(([key, label]) => {
              const on = overlays[key];
              return (
                <button
                  key={key}
                  type="button"
                  onClick={() => toggleOverlay(key)}
                  style={{
                    padding: "3px 8px",
                    borderRadius: 6,
                    fontSize: 11,
                    fontWeight: 600,
                    cursor: "pointer",
                    border: on ? "1px solid #a7f3d0" : "1px solid #334155",
                    background: on ? "rgba(16, 185, 129, 0.18)" : "#0f172a",
                    color: on ? "#a7f3d0" : "#64748b",
                  }}
                >
                  {label}
                </button>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
}
