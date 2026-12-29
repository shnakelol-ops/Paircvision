import { useCallback, useMemo, useRef, useState } from "react";
import Replay3DViewport from "./Replay3DViewport";
import { compileTacticalSlateBoardTo3D } from "./slateTimelineAdapter";
import { compileTacticalSlateTimeline } from "./timelineCompiler";
import type {
  CameraPreset,
  NumberLabelScalePreset,
  OverlayVisibility,
  PerfMetrics,
  PlayerScalePreset,
  Replay3DSource,
  ViewModePreset,
} from "./types";

type Replay3DViewerProps = {
  /** Accepts either a phase-based Tactical Slate board or a Tactical Sequence snapshot. */
  snapshot: Replay3DSource;
  onClose?: () => void;
  closeLabel?: string;
  routinePicker?: {
    options: Array<{ id: string; label: string }>;
    selectedId: string;
    onSelect: (id: string) => void;
  };
};

const SPEED_OPTIONS = [0.25, 0.5, 0.75, 1, 1.5, 2] as const;

const CAMERA_PRESETS: Array<{ id: CameraPreset; label: string }> = [
  { id: "coach", label: "Coach" },
  { id: "sideline", label: "Sideline" },
  { id: "high", label: "High" },
  { id: "goalkeeper", label: "GK" },
  { id: "goalkeeperEyes", label: "GK Eyes" },
  { id: "player", label: "Player" },
  { id: "playerEyes", label: "Player Eyes" },
  { id: "ball", label: "Ball" },
  { id: "freeOrbit", label: "Free Orbit" },
];

const SCALE_OPTIONS: Array<{ id: PlayerScalePreset; label: string }> = [
  { id: "small", label: "S" },
  { id: "normal", label: "M" },
  { id: "large", label: "L" },
];

const COACHING_OVERLAYS: OverlayVisibility = {
  runArrows: true,
  passArcs: true,
  numberLabels: true,
  zones: true,
  calloutHud: true,
  perfHud: false,
};

const CLEAN_OVERLAYS: OverlayVisibility = {
  runArrows: false,
  passArcs: false,
  numberLabels: false,
  zones: false,
  calloutHud: false,
  perfHud: false,
};

export default function Replay3DViewer({
  snapshot,
  onClose,
  closeLabel = "Back to Slate",
  routinePicker,
}: Replay3DViewerProps) {
  const timeline = useMemo(() => {
    if (snapshot.sourceKind === "tactical-slate") {
      return compileTacticalSlateBoardTo3D({
        routineName: snapshot.routineName,
        sport: snapshot.sport,
        boardState: snapshot.boardState,
      });
    }
    return compileTacticalSlateTimeline(snapshot);
  }, [snapshot]);

  const timeSecRef = useRef(0);
  const [displayTime, setDisplayTime] = useState(0);
  const [activeCallout, setActiveCallout] = useState<string | null>(null);
  const [isPlaying, setIsPlaying] = useState(timeline.durationSec > 0);
  // 0.75x gives a realistic Gaelic coaching replay pace on multi-phase Slate routines without altering Slate's own speed
  const [speedMultiplier, setSpeedMultiplier] = useState<number>(1);
  const [loop, setLoop] = useState(true);
  const [cameraPreset, setCameraPreset] = useState<CameraPreset>("coach");
  const [selectedPlayerId, setSelectedPlayerId] = useState<string | null>(
    () =>
      timeline.tokens.find((t) => t.team !== "away" && t.number !== 1)?.id ??
      timeline.tokens[0]?.id ??
      null,
  );
  const [playerScale, setPlayerScale] = useState<PlayerScalePreset>("normal");
  const [numberLabelScale, setNumberLabelScale] = useState<NumberLabelScalePreset>("normal");
  const [cameraResetSignal, setCameraResetSignal] = useState(0);
  const [perfMetrics, setPerfMetrics] = useState<PerfMetrics | null>(null);
  const [viewPreset, setViewPreset] = useState<ViewModePreset>("coaching");
  const [controlsExpanded, setControlsExpanded] = useState(false);
  const [overlays, setOverlays] = useState<OverlayVisibility>(COACHING_OVERLAYS);

  // Reset clock & ensure selectedPlayerId stays valid when switching routines
  const prevRoutineRef = useRef(snapshot);
  if (prevRoutineRef.current !== snapshot) {
    prevRoutineRef.current = snapshot;
    timeSecRef.current = 0;
  }

  const resolvedSelectedPlayerId = useMemo(() => {
    if (selectedPlayerId && timeline.tokens.some((t) => t.id === selectedPlayerId)) {
      return selectedPlayerId;
    }
    return (
      timeline.tokens.find((t) => t.team !== "away" && t.number !== 1)?.id ??
      timeline.tokens[0]?.id ??
      null
    );
  }, [selectedPlayerId, timeline.tokens]);

  const homeTokens = useMemo(
    () => timeline.tokens.filter((t) => t.team !== "away").sort((a, b) => a.number - b.number),
    [timeline.tokens],
  );
  const awayTokens = useMemo(
    () => timeline.tokens.filter((t) => t.team === "away").sort((a, b) => a.number - b.number),
    [timeline.tokens],
  );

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

  const applyViewPreset = (mode: ViewModePreset) => {
    setViewPreset(mode);
    setOverlays((prev) => ({
      ...(mode === "coaching" ? COACHING_OVERLAYS : CLEAN_OVERLAYS),
      perfHud: prev.perfHud,
    }));
  };

  const toggleOverlay = (key: keyof OverlayVisibility) => {
    setOverlays((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  const hasMotion = timeline.durationSec > 0;
  const needsPlayerPicker = cameraPreset === "player" || cameraPreset === "playerEyes";
  const sourceBadge =
    snapshot.sourceKind === "tactical-slate" ? "SLATE 3D" : "SEQUENCE 3D";

  return (
    <div
      style={{
        position: "fixed",
        inset: 0,
        zIndex: 99999,
        display: "flex",
        flexDirection: "column",
        background: "#080d18",
        color: "#f1f5f9",
        fontFamily: "system-ui, -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif",
        userSelect: "none",
      }}
    >
      {/* Compact Top Bar: Row 1 (Title + View Presets + Back) */}
      <div
        style={{
          display: "flex",
          flexDirection: "column",
          gap: 5,
          padding: "6px 10px",
          background: "#0f172a",
          borderBottom: "1px solid #1e293b",
        }}
      >
        <div
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            gap: 6,
            minWidth: 0,
          }}
        >
          <div style={{ display: "flex", alignItems: "center", gap: 6, minWidth: 0 }}>
            <span
              style={{
                background: "linear-gradient(135deg, #22c55e, #f59e0b)",
                color: "#041008",
                fontWeight: 800,
                fontSize: 10,
                padding: "2px 6px",
                borderRadius: 5,
                letterSpacing: "0.04em",
                flexShrink: 0,
              }}
            >
              {sourceBadge}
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
                  padding: "3px 6px",
                  fontSize: 11.5,
                  fontWeight: 600,
                  maxWidth: 220,
                  minWidth: 0,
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
                  fontSize: 12.5,
                  fontWeight: 700,
                  whiteSpace: "nowrap",
                  overflow: "hidden",
                  textOverflow: "ellipsis",
                  maxWidth: 200,
                }}
              >
                {timeline.routineName}
              </span>
            )}
          </div>

          <div style={{ display: "flex", alignItems: "center", gap: 4, flexShrink: 0 }}>
            {/* Coaching vs Clean View Presets */}
            <button
              type="button"
              onClick={() => applyViewPreset("coaching")}
              style={{
                padding: "3px 7px",
                borderRadius: 6,
                fontSize: 11,
                fontWeight: 700,
                cursor: "pointer",
                border: viewPreset === "coaching" ? "1px solid #22c55e" : "1px solid #334155",
                background:
                  viewPreset === "coaching" ? "rgba(34, 197, 94, 0.2)" : "#1e293b",
                color: viewPreset === "coaching" ? "#86efac" : "#94a3b8",
              }}
            >
              Coaching
            </button>
            <button
              type="button"
              onClick={() => applyViewPreset("clean")}
              style={{
                padding: "3px 7px",
                borderRadius: 6,
                fontSize: 11,
                fontWeight: 700,
                cursor: "pointer",
                border: viewPreset === "clean" ? "1px solid #38bdf8" : "1px solid #334155",
                background:
                  viewPreset === "clean" ? "rgba(56, 189, 248, 0.2)" : "#1e293b",
                color: viewPreset === "clean" ? "#bae6fd" : "#94a3b8",
              }}
            >
              Clean
            </button>

            <button
              type="button"
              onClick={() => setCameraResetSignal((n) => n + 1)}
              title="Fit Pitch / Reset Camera"
              style={{
                padding: "3px 7px",
                borderRadius: 6,
                fontSize: 11,
                fontWeight: 600,
                cursor: "pointer",
                border: "1px solid #334155",
                background: "#0f172a",
                color: "#cbd5e1",
              }}
            >
              Fit Pitch
            </button>

            {onClose ? (
              <button
                type="button"
                onClick={onClose}
                style={{
                  padding: "3px 8px",
                  borderRadius: 6,
                  fontSize: 11,
                  fontWeight: 700,
                  cursor: "pointer",
                  border: "1px solid #ef4444",
                  background: "rgba(239, 68, 68, 0.16)",
                  color: "#fecaca",
                }}
              >
                {closeLabel}
              </button>
            ) : null}
          </div>
        </div>

        {/* Row 2: Horizontal scrollable Camera Perspectives + Player Picker */}
        <div
          style={{
            display: "flex",
            alignItems: "center",
            gap: 4,
            overflowX: "auto",
            WebkitOverflowScrolling: "touch",
            paddingBottom: 1,
          }}
        >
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
                  padding: "3px 8px",
                  borderRadius: 6,
                  fontSize: 11,
                  fontWeight: 700,
                  whiteSpace: "nowrap",
                  flexShrink: 0,
                  cursor: "pointer",
                  border: active ? "1px solid #f59e0b" : "1px solid #334155",
                  background: active ? "rgba(245, 158, 11, 0.22)" : "#1e293b",
                  color: active ? "#fde68a" : "#cbd5e1",
                }}
              >
                {cam.label}
              </button>
            );
          })}

          {needsPlayerPicker && timeline.tokens.length > 0 ? (
            <select
              aria-label="Select player to follow"
              value={resolvedSelectedPlayerId ?? ""}
              onChange={(e) => {
                setSelectedPlayerId(e.target.value);
                setCameraResetSignal((n) => n + 1);
              }}
              style={{
                background: "#1e293b",
                color: "#fde68a",
                border: "1px solid #f59e0b",
                borderRadius: 6,
                padding: "2px 6px",
                fontSize: 11,
                fontWeight: 700,
                flexShrink: 0,
              }}
            >
              {homeTokens.length > 0 ? (
                <optgroup label="Team A">
                  {homeTokens.map((t) => (
                    <option key={t.id} value={t.id}>
                      Team A #{t.number}
                    </option>
                  ))}
                </optgroup>
              ) : null}
              {awayTokens.length > 0 ? (
                <optgroup label="Team B">
                  {awayTokens.map((t) => (
                    <option key={t.id} value={t.id}>
                      Team B #{t.number}
                    </option>
                  ))}
                </optgroup>
              ) : null}
            </select>
          ) : null}
        </div>
      </div>

      {/* 3D WebGL Stage — Maximum Pitch Real Estate */}
      <div style={{ position: "relative", flex: 1, minHeight: 0 }}>
        <Replay3DViewport
          timeline={timeline}
          timeSecRef={timeSecRef}
          isPlaying={isPlaying}
          speedMultiplier={speedMultiplier}
          loop={loop}
          cameraPreset={cameraPreset}
          selectedPlayerId={resolvedSelectedPlayerId}
          playerScale={playerScale}
          numberLabelScale={numberLabelScale}
          cameraResetSignal={cameraResetSignal}
          overlays={overlays}
          onTimeUpdate={handleTimeUpdate}
          onPlaybackEnd={handlePlaybackEnd}
          onPerfSample={setPerfMetrics}
        />

        {/* Floating Coaching Action Callout + Optional Perf HUD */}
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
                : "Static Board — Add Phases in Tactical Slate to animate"}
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
              {timeline.tokens.length}p · {perfMetrics.fps} FPS · {perfMetrics.frameTimeMs}ms ·{" "}
              {perfMetrics.drawCalls} draws · {Math.round(perfMetrics.triangles / 1000)}k tris
            </div>
          ) : null}
        </div>
      </div>

      {/* Compact Bottom Transport + Expandable Display/Overlay Controls */}
      <div
        style={{
          display: "flex",
          flexDirection: "column",
          gap: 5,
          padding: "6px 10px 8px",
          background: "#0f172a",
          borderTop: "1px solid #1e293b",
        }}
      >
        {/* Scrubber + Play/Pause + Options Toggle */}
        <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
          <button
            type="button"
            disabled={!hasMotion}
            onClick={handlePlayPause}
            style={{
              padding: "5px 12px",
              borderRadius: 7,
              fontSize: 12,
              fontWeight: 800,
              cursor: hasMotion ? "pointer" : "not-allowed",
              border: "none",
              background: hasMotion ? "#22c55e" : "#334155",
              color: hasMotion ? "#041008" : "#94a3b8",
              minWidth: 58,
            }}
          >
            {isPlaying ? "Pause" : "Play"}
          </button>

          <button
            type="button"
            disabled={!hasMotion}
            onClick={handleReset}
            style={{
              padding: "5px 8px",
              borderRadius: 7,
              fontSize: 11.5,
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
            style={{ flex: 1, accentColor: "#22c55e", cursor: "pointer", minWidth: 60 }}
          />

          <span
            style={{
              fontSize: 11,
              fontFamily: "ui-monospace, SFMono-Regular, Menlo, monospace",
              color: "#cbd5e1",
              minWidth: 68,
              textAlign: "right",
            }}
          >
            {displayTime.toFixed(1)}s / {timeline.durationSec.toFixed(1)}s
          </span>

          <button
            type="button"
            onClick={() => setControlsExpanded((v) => !v)}
            style={{
              padding: "5px 8px",
              borderRadius: 7,
              fontSize: 11,
              fontWeight: 700,
              cursor: "pointer",
              border: controlsExpanded ? "1px solid #38bdf8" : "1px solid #334155",
              background: controlsExpanded ? "rgba(56, 189, 248, 0.2)" : "#1e293b",
              color: controlsExpanded ? "#bae6fd" : "#cbd5e1",
              flexShrink: 0,
            }}
          >
            {controlsExpanded ? "Hide" : "Options"}
          </button>
        </div>

        {/* Expandable Display, Speed, Player Size, Number Size & Overlay Toggles */}
        {controlsExpanded ? (
          <div style={{ display: "flex", flexDirection: "column", gap: 5, paddingTop: 2 }}>
            {/* Row A: Speed + Loop + Player Size + Number Size */}
            <div
              style={{
                display: "flex",
                flexWrap: "wrap",
                alignItems: "center",
                gap: 6,
              }}
            >
              <div style={{ display: "flex", alignItems: "center", gap: 3 }}>
                <span style={{ fontSize: 10.5, color: "#94a3b8", fontWeight: 700 }}>Speed</span>
                {SPEED_OPTIONS.map((sp) => {
                  const active = speedMultiplier === sp;
                  return (
                    <button
                      key={sp}
                      type="button"
                      onClick={() => setSpeedMultiplier(sp)}
                      style={{
                        padding: "2px 6px",
                        borderRadius: 5,
                        fontSize: 10.5,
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
                    padding: "2px 7px",
                    borderRadius: 5,
                    fontSize: 10.5,
                    fontWeight: 700,
                    cursor: "pointer",
                    border: loop ? "1px solid #22c55e" : "1px solid #334155",
                    background: loop ? "rgba(34, 197, 94, 0.16)" : "#1e293b",
                    color: loop ? "#86efac" : "#94a3b8",
                  }}
                >
                  Loop {loop ? "On" : "Off"}
                </button>
              </div>

              {/* Player Size (Small / Normal / Large) */}
              <div style={{ display: "flex", alignItems: "center", gap: 3 }}>
                <span style={{ fontSize: 10.5, color: "#94a3b8", fontWeight: 700 }}>Players</span>
                {SCALE_OPTIONS.map((opt) => {
                  const active = playerScale === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      title={`Player size: ${opt.id}`}
                      onClick={() => setPlayerScale(opt.id)}
                      style={{
                        padding: "2px 7px",
                        borderRadius: 5,
                        fontSize: 10.5,
                        fontWeight: 700,
                        cursor: "pointer",
                        border: active ? "1px solid #f59e0b" : "1px solid #334155",
                        background: active ? "rgba(245, 158, 11, 0.2)" : "#1e293b",
                        color: active ? "#fde68a" : "#94a3b8",
                      }}
                    >
                      {opt.label}
                    </button>
                  );
                })}
              </div>

              {/* Number Label Size (Small / Normal / Large) */}
              <div style={{ display: "flex", alignItems: "center", gap: 3 }}>
                <span style={{ fontSize: 10.5, color: "#94a3b8", fontWeight: 700 }}># Size</span>
                {SCALE_OPTIONS.map((opt) => {
                  const active = numberLabelScale === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      title={`Number label size: ${opt.id}`}
                      onClick={() => setNumberLabelScale(opt.id)}
                      style={{
                        padding: "2px 7px",
                        borderRadius: 5,
                        fontSize: 10.5,
                        fontWeight: 700,
                        cursor: "pointer",
                        border: active ? "1px solid #a78bfa" : "1px solid #334155",
                        background: active ? "rgba(167, 139, 250, 0.2)" : "#1e293b",
                        color: active ? "#ddd6fe" : "#94a3b8",
                      }}
                    >
                      {opt.label}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Row B: Individual Overlay Toggles */}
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
                      padding: "2px 8px",
                      borderRadius: 5,
                      fontSize: 10.5,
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
        ) : null}
      </div>
    </div>
  );
}
