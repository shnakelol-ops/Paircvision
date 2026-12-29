/**
 * EXPERIMENTAL founder-only full-screen 3D replay of the Slate routine.
 * Reads the board once when it opens; writes nothing.
 */
import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties, type PointerEvent } from "react";
import { createPortal } from "react-dom";
import { createReplayRenderer, type ReplayRenderer } from "./replayRenderer";
import { hasMovement, readReplayScene, sampleReplayScene, type ReplayScene, type ReplaySource } from "./replayScene";
import { buildReplayTake, DT, frameAt, PITCH, type ReplayTake } from "./replayTake";

type CameraId = "coach" | "side" | "top" | "goal" | "keeper" | "behind" | "eyes" | "free";
const CAMERAS: { id: CameraId; label: string; engine: string }[] = [
  { id: "coach", label: "Coach", engine: "coach" },
  { id: "side", label: "Side", engine: "side" },
  { id: "top", label: "Top", engine: "over" },
  { id: "goal", label: "Goal", engine: "goal" },
  { id: "keeper", label: "Keeper", engine: "back" },
  { id: "behind", label: "Player", engine: "back" },
  { id: "eyes", label: "Eyes", engine: "eye" },
  { id: "free", label: "Free", engine: "free" },
];
const SPEEDS = [0.25, 0.5, 1, 1.5];

const button = (on: boolean): CSSProperties => ({
  minHeight: 40,
  padding: "6px 4px",
  border: 0,
  borderRadius: 8,
  font: "600 14px system-ui, sans-serif",
  background: on ? "#ffe240" : "#22382a",
  color: on ? "#0c1c12" : "#fff",
  touchAction: "manipulation",
});

export default function Replay3DOverlay({ source, onClose }: { source: ReplaySource; onClose: () => void }) {
  const [scene, setScene] = useState<ReplayScene>(() => {
    const board = readReplayScene(source);
    return hasMovement(board.path) ? board : sampleReplayScene();
  });
  const take = useMemo<ReplayTake | null>(() => buildReplayTake(scene.path, scene.players), [scene]);
  const [camera, setCamera] = useState<CameraId>("coach");
  const [selected, setSelected] = useState<string | null>(null);
  const [playing, setPlaying] = useState(true);
  const [speed, setSpeed] = useState(1);
  const [time, setTime] = useState(0);
  const [fps, setFps] = useState(0);
  const [failed, setFailed] = useState(false);

  const stageRef = useRef<HTMLDivElement | null>(null);
  const rendererRef = useRef<ReplayRenderer | null>(null);
  const live = useRef({ t: 0, playing: true, speed: 1, dirty: true, snap: true });
  live.current.playing = playing;
  live.current.speed = speed;

  const ballTeam = useMemo(() => {
    const holder = scene.path[0]?.football[0]?.attachedPlayerId;
    return scene.players.find((p) => p.id === holder)?.team ?? "BLUE";
  }, [scene]);
  const keeperId = scene.players.find((p) => p.keeper && p.team === ballTeam)?.id ?? scene.players[0]?.id ?? "";
  const playerId = selected ?? scene.players.find((p) => p.team === ballTeam && !p.keeper)?.id ?? keeperId;

  const applyCamera = useCallback(
    (id: CameraId, focus: string) => {
      const entry = CAMERAS.find((c) => c.id === id)!;
      rendererRef.current?.set(entry.engine, id === "keeper" ? keeperId : focus);
      live.current.dirty = true;
      live.current.snap = true;
    },
    [keeperId],
  );
  const cameraRef = useRef({ camera, playerId });
  cameraRef.current = { camera, playerId };

  useEffect(() => {
    const stage = stageRef.current;
    if (!stage || !take) return;
    // A fresh canvas each time: a released WebGL context cannot be reused.
    const canvas = document.createElement("canvas");
    canvas.style.cssText = "display:block;width:100%;height:100%;touch-action:none";
    stage.appendChild(canvas);
    let renderer: ReplayRenderer | null = null;
    try {
      renderer = createReplayRenderer(canvas, { pitch: PITCH, players: scene.players }, { DT });
    } catch (error) {
      console.warn("3D replay unavailable", error);
    }
    if (!renderer) {
      setFailed(true);
      canvas.remove();
      return;
    }
    rendererRef.current = renderer;
    live.current.t = 0;
    applyCamera(cameraRef.current.camera, cameraRef.current.playerId);

    let ratio = Math.min(2, window.devicePixelRatio || 1);
    const resize = () => {
      renderer.size(stage.clientWidth || 1, stage.clientHeight || 1, ratio);
      live.current.dirty = true;
    };
    const observer = new ResizeObserver(resize);
    observer.observe(stage);
    resize();
    const lost = (event: Event) => {
      event.preventDefault();
      setFailed(true);
    };
    canvas.addEventListener("webglcontextlost", lost);

    let raf = 0;
    let previous = 0;
    let frames = 0;
    let since = 0;
    let shown = -1;
    const tick = (now: number) => {
      const state = live.current;
      const dt = previous ? Math.min(0.25, (now - previous) / 1000) : 0;
      previous = now;
      if (state.playing && !document.hidden) {
        state.t += dt * state.speed;
        if (state.t >= take.dur) state.t = 0;
        state.dirty = true;
      }
      if (state.dirty) {
        state.dirty = false;
        const moving = renderer.draw({
          take,
          t: state.t,
          f: frameAt(take, state.t),
          layers: { tags: true, highlight: cameraRef.current.camera === "behind" },
          ov: { polys: [], lines: [], flights: [] },
          dt: dt || 0.016,
          snap: state.snap,
        });
        state.snap = false;
        if (moving) state.dirty = true;
        frames += 1;
      }
      since += dt;
      if (since >= 1) {
        const rate = Math.round(frames / since);
        setFps(state.playing ? rate : 0);
        // Keep it smooth on a slower phone: drop to 1× pixels once.
        if (state.playing && rate < 33 && ratio > 1) {
          ratio = 1;
          resize();
        }
        frames = 0;
        since = 0;
      }
      // The slider does not need 60 React renders a second.
      if (Math.abs(state.t - shown) >= 0.1) {
        shown = state.t;
        setTime(state.t);
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);

    return () => {
      cancelAnimationFrame(raf);
      observer.disconnect();
      canvas.removeEventListener("webglcontextlost", lost);
      renderer.destroy();
      canvas.remove();
      rendererRef.current = null;
    };
  }, [take, scene, applyCamera]);

  // One finger looks or orbits, two pinch to zoom, a tap follows that player.
  const pointers = useRef(new Map<number, [number, number]>());
  const gesture = useRef({ travel: 0, gap: 0 });
  const at = (event: PointerEvent<HTMLDivElement>): [number, number] => {
    const rect = event.currentTarget.getBoundingClientRect();
    return [event.clientX - rect.left, event.clientY - rect.top];
  };
  const onDown = (event: PointerEvent<HTMLDivElement>) => {
    pointers.current.set(event.pointerId, at(event));
    event.currentTarget.setPointerCapture(event.pointerId);
    if (pointers.current.size === 1) gesture.current.travel = 0;
    gesture.current.gap = 0;
  };
  const onMove = (event: PointerEvent<HTMLDivElement>) => {
    const old = pointers.current.get(event.pointerId);
    const renderer = rendererRef.current;
    if (!old || !renderer) return;
    const next = at(event);
    pointers.current.set(event.pointerId, next);
    if (pointers.current.size === 1) {
      gesture.current.travel += Math.hypot(next[0] - old[0], next[1] - old[1]);
      if (gesture.current.travel > 5) renderer.orbit(next[0] - old[0], next[1] - old[1]);
    } else {
      const [a, b] = [...pointers.current.values()];
      const gap = Math.hypot(a![0] - b![0], a![1] - b![1]);
      gesture.current.travel = 99;
      if (gesture.current.gap) renderer.zoom(gap / gesture.current.gap);
      gesture.current.gap = gap;
    }
    live.current.dirty = true;
  };
  const onUp = (event: PointerEvent<HTMLDivElement>) => {
    if (event.type === "pointerup" && pointers.current.size === 1 && gesture.current.travel < 8) {
      const [x, y] = at(event);
      const id = rendererRef.current?.pick(x, y);
      if (id) choosePlayer(id);
    }
    pointers.current.delete(event.pointerId);
    gesture.current.gap = 0;
  };

  const chooseCamera = (id: CameraId) => {
    setCamera(id);
    applyCamera(id, playerId);
  };
  const choosePlayer = (id: string) => {
    setSelected(id);
    const next = camera === "eyes" ? "eyes" : "behind";
    setCamera(next);
    applyCamera(next, id);
  };
  const seek = (t: number) => {
    live.current.t = t;
    live.current.dirty = true;
    live.current.snap = true;
    setPlaying(false);
    setTime(t);
  };
  const showScene = (next: ReplayScene) => {
    setSelected(null);
    setScene(next);
  };

  const events = take?.log ?? [];
  // A top layer of its own: nothing on the board (tour cards, menus) can sit over it.
  return createPortal(
    <div
      role="dialog"
      aria-label="3D replay"
      style={{ position: "fixed", inset: 0, zIndex: 2147483000, display: "flex", flexDirection: "column", background: "#0c1c12", color: "#fff", font: "14px system-ui, sans-serif" }}
    >
      <div style={{ display: "flex", alignItems: "center", gap: 8, padding: "calc(env(safe-area-inset-top, 0px) + 6px) 8px 6px" }}>
        <strong style={{ flex: 1 }}>
          3D replay · experiment
          <span style={{ display: "block", fontWeight: 400, fontSize: 12, opacity: 0.75 }}>
            {scene.sample ? "Sample kickout (not your board)" : "Your board"}
            {take ? ` · slowed ${take.K.toFixed(1)}×` : ""}
            {fps ? ` · ${fps} fps` : ""}
          </span>
        </strong>
        <button type="button" style={button(false)} onClick={() => showScene(scene.sample ? readReplayScene(source) : sampleReplayScene())}>
          {scene.sample ? "My board" : "Sample"}
        </button>
        <button type="button" style={button(false)} onClick={onClose}>
          Close
        </button>
      </div>
      <div
        ref={stageRef}
        onPointerDown={onDown}
        onPointerMove={onMove}
        onPointerUp={onUp}
        onPointerCancel={onUp}
        style={{ flex: 1, minHeight: 0, position: "relative", overflow: "hidden" }}
      />
      {failed ? <p style={{ margin: 0, padding: 12 }}>This device could not run the 3D view. Close it and use the Slate as usual.</p> : null}
      {!take || !hasMovement(scene.path) ? (
        <p style={{ margin: 0, padding: 12 }}>Nothing moves on this board yet. Record a phase or two, or tap Sample.</p>
      ) : null}
      <div style={{ padding: "6px 8px calc(env(safe-area-inset-bottom, 0px) + 8px)", display: "grid", gap: 6 }}>
        <div style={{ display: "grid", gridTemplateColumns: "repeat(4, minmax(0, 1fr))", gap: 4 }}>
          {CAMERAS.map((c) => (
            <button type="button" key={c.id} aria-pressed={camera === c.id} style={button(camera === c.id)} onClick={() => chooseCamera(c.id)}>
              {c.label}
            </button>
          ))}
        </div>
        {camera === "behind" || camera === "eyes" ? (
          <div style={{ display: "flex", gap: 4, overflowX: "auto" }}>
            {scene.players.map((p) => (
              <button
                type="button"
                key={p.id}
                aria-label={`${p.team} ${p.number}`}
                onClick={() => choosePlayer(p.id)}
                style={{ flex: "0 0 40px", height: 40, borderRadius: 20, border: p.id === playerId ? "3px solid #ffe240" : "1px solid #fff6", background: p.kit.jersey, color: "#fff", textShadow: "0 0 3px #000", fontWeight: 700 }}
              >
                {p.number}
              </button>
            ))}
          </div>
        ) : null}
        <div style={{ position: "relative" }}>
          <input
            type="range"
            aria-label="Timeline"
            min={0}
            max={take?.dur ?? 0}
            step={0.05}
            value={time}
            onChange={(event) => seek(Number(event.target.value))}
            style={{ width: "100%", height: 32, margin: 0 }}
          />
        </div>
        <div style={{ display: "grid", gridTemplateColumns: "1.4fr repeat(4, minmax(0, 1fr)) 1.4fr", gap: 4 }}>
          <button type="button" style={button(true)} onClick={() => setPlaying((p) => !p)}>
            {playing ? "Pause" : "Play"}
          </button>
          {SPEEDS.map((s) => (
            <button type="button" key={s} aria-pressed={speed === s} style={button(speed === s)} onClick={() => setSpeed(s)}>
              {s}×
            </button>
          ))}
          <button
            type="button"
            style={button(false)}
            disabled={events.length === 0}
            onClick={() => {
              const next = events.find((e) => e.t0 - 1 > time + 0.1) ?? events[0]!;
              seek(Math.max(0, next.t0 - 1));
              setPlaying(true);
            }}
          >
            Next pass
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
}
