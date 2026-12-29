import { useEffect, useRef } from "react";
import * as THREE from "three";
import { buildGaelicPitch3D, createGaelicBall3D } from "./pitchBuilder";
import { buildTacticalOverlays3D } from "./overlaysBuilder";
import {
  createPlayerFigure3D,
  createSharedPlayerGeometries,
  type PlayerFigure3D,
} from "./playerFigure";
import { sampleCompiledTimeline } from "./timelineCompiler";
import {
  NUMBER_LABEL_SCALE_MULTIPLIER,
  PITCH_HALF_LENGTH_M,
  PLAYER_SCALE_MULTIPLIER,
  type CameraPreset,
  type CompiledReplayTimeline,
  type NumberLabelScalePreset,
  type OverlayVisibility,
  type PerfMetrics,
  type PlayerScalePreset,
} from "./types";

type Replay3DViewportProps = {
  timeline: CompiledReplayTimeline;
  timeSecRef: React.MutableRefObject<number>;
  isPlaying: boolean;
  speedMultiplier: number;
  loop: boolean;
  cameraPreset: CameraPreset;
  selectedPlayerId: string | null;
  playerScale: PlayerScalePreset;
  numberLabelScale: NumberLabelScalePreset;
  cameraResetSignal: number;
  overlays: OverlayVisibility;
  onTimeUpdate: (timeSec: number, callout: string | null) => void;
  onPlaybackEnd: () => void;
  onPerfSample?: (metrics: PerfMetrics) => void;
};

type OrbitState = {
  target: THREE.Vector3;
  yaw: number;
  pitch: number;
  distance: number;
  userOrbited: boolean;
};

function getPresetOrbit(
  preset: CameraPreset,
  timeline: CompiledReplayTimeline,
  timeSec: number,
  isPortrait: boolean,
): { target: THREE.Vector3; yaw: number; pitch: number; distance: number } {
  const frame = sampleCompiledTimeline(timeline, timeSec);
  const ballPos = frame.ball.visible
    ? new THREE.Vector3(frame.ball.x, 1.0, frame.ball.z)
    : new THREE.Vector3(0, 1.0, 0);

  switch (preset) {
    case "coach":
      // Elevated behind the defending goal — looks straight down the pitch with tight framing
      return {
        target: new THREE.Vector3(-8, 0.5, 0),
        yaw: -Math.PI / 2,
        pitch: isPortrait ? 0.34 : 0.31,
        distance: isPortrait ? 92 : 84,
      };
    case "sideline":
      // Elevated sideline tactical vantage, steeper to eliminate empty sky above pitch
      return {
        target: new THREE.Vector3(ballPos.x * 0.35, 0.4, -3),
        yaw: 0,
        pitch: isPortrait ? 0.78 : 0.66,
        distance: isPortrait ? 86 : 74,
      };
    case "high":
      // Complete pitch overview maximizing pitch footprint
      return {
        target: new THREE.Vector3(0, 0, 0),
        yaw: isPortrait ? -Math.PI / 2 : 0,
        pitch: 1.32,
        distance: isPortrait ? 132 : 106,
      };
    case "goalkeeper":
      return {
        target: new THREE.Vector3(-24, 1.8, 0),
        yaw: -Math.PI / 2,
        pitch: 0.2,
        distance: 56,
      };
    case "goalkeeperEyes":
      return {
        target: new THREE.Vector3(0, 1.6, 0),
        yaw: -Math.PI / 2,
        pitch: 0.04,
        distance: 12,
      };
    case "player":
      return {
        target: ballPos.clone(),
        yaw: -Math.PI / 2,
        pitch: 0.28,
        distance: 15,
      };
    case "playerEyes":
      return {
        target: ballPos.clone(),
        yaw: -Math.PI / 2,
        pitch: 0.04,
        distance: 8,
      };
    case "ball":
      return {
        target: ballPos.clone(),
        yaw: 0,
        pitch: isPortrait ? 0.64 : 0.52,
        distance: isPortrait ? 46 : 38,
      };
    case "freeOrbit":
    default:
      return {
        target: new THREE.Vector3(0, 0.5, 0),
        yaw: -0.45,
        pitch: 0.58,
        distance: isPortrait ? 92 : 78,
      };
  }
}

export default function Replay3DViewport({
  timeline,
  timeSecRef,
  isPlaying,
  speedMultiplier,
  loop,
  cameraPreset,
  selectedPlayerId,
  playerScale,
  numberLabelScale,
  cameraResetSignal,
  overlays,
  onTimeUpdate,
  onPlaybackEnd,
  onPerfSample,
}: Replay3DViewportProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);

  const playingRef = useRef(isPlaying);
  playingRef.current = isPlaying;
  const speedRef = useRef(speedMultiplier);
  speedRef.current = speedMultiplier;
  const loopRef = useRef(loop);
  loopRef.current = loop;
  const presetRef = useRef(cameraPreset);
  presetRef.current = cameraPreset;
  const playerIdRef = useRef(selectedPlayerId);
  playerIdRef.current = selectedPlayerId;
  const playerScaleRef = useRef(playerScale);
  playerScaleRef.current = playerScale;
  const labelScaleRef = useRef(numberLabelScale);
  labelScaleRef.current = numberLabelScale;
  const overlaysRef = useRef(overlays);
  overlaysRef.current = overlays;
  const onTimeUpdateRef = useRef(onTimeUpdate);
  onTimeUpdateRef.current = onTimeUpdate;
  const onPlaybackEndRef = useRef(onPlaybackEnd);
  onPlaybackEndRef.current = onPlaybackEnd;
  const onPerfSampleRef = useRef(onPerfSample);
  onPerfSampleRef.current = onPerfSample;

  const orbitRef = useRef<OrbitState>({
    target: new THREE.Vector3(-8, 0.5, 0),
    yaw: -Math.PI / 2,
    pitch: 0.34,
    distance: 84,
    userOrbited: false,
  });

  useEffect(() => {
    const host = containerRef.current;
    const isPortrait = host ? host.clientHeight > host.clientWidth : window.innerHeight > window.innerWidth;
    const next = getPresetOrbit(cameraPreset, timeline, timeSecRef.current, isPortrait);
    orbitRef.current.target.copy(next.target);
    orbitRef.current.yaw = next.yaw;
    orbitRef.current.pitch = next.pitch;
    orbitRef.current.distance = next.distance;
    orbitRef.current.userOrbited = cameraPreset === "freeOrbit";
  }, [cameraPreset, cameraResetSignal, timeline, timeSecRef]);

  useEffect(() => {
    const host = containerRef.current;
    if (!host) return;

    const isMobile = window.innerWidth <= 900 || /Android|iPhone|iPad/i.test(navigator.userAgent);
    const pixelRatio = Math.min(window.devicePixelRatio || 1, isMobile ? 1.75 : 2);

    const renderer = new THREE.WebGLRenderer({
      antialias: true,
      powerPreference: "high-performance",
      alpha: false,
    });
    renderer.setPixelRatio(pixelRatio);
    const initW = host.clientWidth || 800;
    const initH = Math.max(1, host.clientHeight || 500);
    renderer.setSize(initW, initH);
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.08;
    renderer.domElement.style.display = "block";
    renderer.domElement.style.width = "100%";
    renderer.domElement.style.height = "100%";
    renderer.domElement.style.touchAction = "none";
    host.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0x0b1628);
    scene.fog = new THREE.FogExp2(0x0b1628, 0.002);

    const camera = new THREE.PerspectiveCamera(
      initH > initW ? 52 : 42,
      initW / initH,
      0.25,
      440,
    );

    // Broadcast stadium lighting
    const hemi = new THREE.HemisphereLight(0xe0f2fe, 0x14532d, 0.98);
    scene.add(hemi);

    const sun = new THREE.DirectionalLight(0xfffbeb, 1.35);
    sun.position.set(42, 68, 48);
    sun.castShadow = true;
    const shadowRes = isMobile ? 1024 : 2048;
    sun.shadow.mapSize.set(shadowRes, shadowRes);
    sun.shadow.camera.near = 10;
    sun.shadow.camera.far = 220;
    sun.shadow.camera.left = -88;
    sun.shadow.camera.right = 88;
    sun.shadow.camera.top = 60;
    sun.shadow.camera.bottom = -60;
    sun.shadow.bias = -0.0005;
    scene.add(sun);

    const rim = new THREE.DirectionalLight(0x93c5fd, 0.36);
    rim.position.set(-55, 32, -45);
    scene.add(rim);

    // Build pitch, ball, overlays, and articulated 3D players
    const pitch = buildGaelicPitch3D(timeline.sport);
    scene.add(pitch.group);

    const ball3D = createGaelicBall3D();
    scene.add(ball3D.group);

    const overlays3D = buildTacticalOverlays3D({
      routes3D: timeline.routes3D,
      flights: timeline.flights,
      zones: timeline.zones,
      trainingItems: timeline.trainingItems,
    });
    scene.add(overlays3D.runArrowsGroup);
    scene.add(overlays3D.passArcsGroup);
    scene.add(overlays3D.zonesGroup);
    scene.add(overlays3D.trainingItemsGroup);

    const sharedGeoms = createSharedPlayerGeometries();
    const playerFigures = new Map<string, PlayerFigure3D>();
    for (const tok of timeline.tokens) {
      const fig = createPlayerFigure3D(tok, sharedGeoms);
      scene.add(fig.root);
      playerFigures.set(tok.id, fig);
    }

    // Pointer / Touch free camera controls (orbit, pinch-zoom, pan)
    const pointers = new Map<number, { x: number; y: number }>();
    let lastPinchDist = 0;
    let isRightDrag = false;

    const onPointerDown = (e: PointerEvent) => {
      renderer.domElement.setPointerCapture(e.pointerId);
      pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      isRightDrag = e.button === 2 || e.shiftKey;
      if (pointers.size === 2) {
        const pts = Array.from(pointers.values());
        lastPinchDist = Math.hypot(pts[1]!.x - pts[0]!.x, pts[1]!.y - pts[0]!.y);
      }
    };

    const onPointerMove = (e: PointerEvent) => {
      const prev = pointers.get(e.pointerId);
      if (!prev) return;
      const dx = e.clientX - prev.x;
      const dy = e.clientY - prev.y;
      pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });

      const orb = orbitRef.current;
      if (pointers.size === 1 && !isRightDrag) {
        orb.yaw -= dx * 0.0068;
        orb.pitch = Math.max(0.06, Math.min(1.5, orb.pitch + dy * 0.0058));
        orb.userOrbited = true;
      } else if (pointers.size === 2) {
        const pts = Array.from(pointers.values());
        const dist = Math.hypot(pts[1]!.x - pts[0]!.x, pts[1]!.y - pts[0]!.y);
        if (lastPinchDist > 0) {
          const scale = lastPinchDist / Math.max(10, dist);
          orb.distance = Math.max(6, Math.min(175, orb.distance * scale));
        }
        lastPinchDist = dist;
        const panScale = orb.distance * 0.0012;
        const sinY = Math.sin(orb.yaw);
        const cosY = Math.cos(orb.yaw);
        orb.target.x -= (dx * cosY + dy * sinY) * panScale;
        orb.target.z -= (-dx * sinY + dy * cosY) * panScale;
        orb.userOrbited = true;
      } else if (isRightDrag) {
        const panScale = orb.distance * 0.0016;
        const sinY = Math.sin(orb.yaw);
        const cosY = Math.cos(orb.yaw);
        orb.target.x -= (dx * cosY + dy * sinY) * panScale;
        orb.target.z -= (-dx * sinY + dy * cosY) * panScale;
        orb.userOrbited = true;
      }
    };

    const onPointerUp = (e: PointerEvent) => {
      pointers.delete(e.pointerId);
      if (pointers.size < 2) lastPinchDist = 0;
      if (pointers.size === 0) isRightDrag = false;
    };

    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const orb = orbitRef.current;
      const factor = e.deltaY > 0 ? 1.09 : 0.92;
      orb.distance = Math.max(6, Math.min(175, orb.distance * factor));
      orb.userOrbited = true;
    };

    const onContextMenu = (e: MouseEvent) => e.preventDefault();

    const dom = renderer.domElement;
    dom.addEventListener("pointerdown", onPointerDown);
    dom.addEventListener("pointermove", onPointerMove);
    dom.addEventListener("pointerup", onPointerUp);
    dom.addEventListener("pointercancel", onPointerUp);
    dom.addEventListener("wheel", onWheel, { passive: false });
    dom.addEventListener("contextmenu", onContextMenu);

    const resizeObserver = new ResizeObserver(() => {
      const w = host.clientWidth || 800;
      const h = Math.max(1, host.clientHeight || 500);
      camera.fov = h > w ? 52 : 42;
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
    });
    resizeObserver.observe(host);

    // Main animation loop
    let rafId = 0;
    let lastNow = performance.now();
    let uiEmitAccum = 0;
    let perfFrames = 0;
    let perfTimeAccum = 0;
    const smoothLookAt = new THREE.Vector3();
    const smoothCamPos = new THREE.Vector3();
    let camInitialized = false;

    const animate = (now: number) => {
      rafId = requestAnimationFrame(animate);
      const dtSec = Math.min(0.05, Math.max(0.001, (now - lastNow) / 1000));
      lastNow = now;

      if (playingRef.current && timeline.durationSec > 0) {
        timeSecRef.current += dtSec * speedRef.current;
        if (timeSecRef.current >= timeline.durationSec) {
          if (loopRef.current) {
            timeSecRef.current = 0;
          } else {
            timeSecRef.current = timeline.durationSec;
            onPlaybackEndRef.current();
          }
        }
      }

      const t = timeSecRef.current;
      const frame = sampleCompiledTimeline(timeline, t);
      const preset = presetRef.current;
      const orb = orbitRef.current;
      const pScaleNum = PLAYER_SCALE_MULTIPLIER[playerScaleRef.current];
      const lScaleNum = NUMBER_LABEL_SCALE_MULTIPLIER[labelScaleRef.current];

      // Determine active GK & selected player for camera perspectives
      const gkTok =
        timeline.tokens.find((tk) => tk.number === 1 && tk.team !== "away") ??
        timeline.tokens.find((tk) => tk.number === 1) ??
        timeline.tokens[0];
      const activePlayerId =
        playerIdRef.current ?? frame.ball.carrierId ?? timeline.tokens[0]?.id ?? null;

      // Determine if a player's own body should be hidden for genuine first-person eye-level view
      const firstPersonHiddenId =
        !orb.userOrbited && preset === "goalkeeperEyes"
          ? (gkTok?.id ?? null)
          : !orb.userOrbited && preset === "playerEyes"
            ? activePlayerId
            : null;

      // Update overlay visibility
      const ov = overlaysRef.current;
      overlays3D.runArrowsGroup.visible = ov.runArrows;
      overlays3D.passArcsGroup.visible = ov.passArcs;
      overlays3D.zonesGroup.visible = ov.zones;

      // Update articulated 3D players (scale applied around (0,0,0) — coordinates untouched)
      for (const [id, fig] of playerFigures) {
        fig.setPlayerScale(pScaleNum);
        fig.setLabelScale(lScaleNum);
        fig.setLabelVisible(ov.numberLabels);
        fig.setHiddenForFirstPerson(id === firstPersonHiddenId);
        const pose = frame.players[id];
        if (pose) {
          fig.updatePose(pose, t);
        }
      }

      // Update 3D Gaelic football (exact tactical coordinates)
      ball3D.update(
        frame.ball.visible,
        frame.ball.x,
        frame.ball.y,
        frame.ball.z,
        frame.ball.spinRate * dtSec,
      );

      // Update camera for active perspective + free orbit
      const desiredCam = new THREE.Vector3();
      const desiredLook = new THREE.Vector3();

      if (preset === "goalkeeper" && !orb.userOrbited) {
        const gkPose = gkTok ? frame.players[gkTok.id] : undefined;
        const gkX = gkPose ? gkPose.x : -PITCH_HALF_LENGTH_M + 8;
        const gkZ = gkPose ? gkPose.z : 0;
        desiredCam.set(gkX - 10.5, 4.4 * Math.max(1, pScaleNum * 0.85), gkZ * 0.65);
        desiredLook.set(
          Math.max(gkX + 20, frame.ball.visible ? frame.ball.x : 0),
          1.7,
          frame.ball.visible ? frame.ball.z * 0.55 : 0,
        );
      } else if (preset === "goalkeeperEyes" && !orb.userOrbited) {
        // Genuine eye-level perspective from the goalkeeper's eyes
        const gkPose = gkTok ? frame.players[gkTok.id] : undefined;
        const gkX = gkPose ? gkPose.x : -PITCH_HALF_LENGTH_M + 8;
        const gkZ = gkPose ? gkPose.z : 0;
        const eyeY = 1.72 * pScaleNum;
        desiredCam.set(gkX + 0.3, eyeY, gkZ);
        if (frame.ball.visible && Math.hypot(frame.ball.x - gkX, frame.ball.z - gkZ) > 3) {
          desiredLook.set(frame.ball.x, Math.max(1.2, frame.ball.y * 0.7), frame.ball.z);
        } else {
          desiredLook.set(gkX + 35, eyeY - 0.1, gkZ);
        }
      } else if (preset === "player" && !orb.userOrbited) {
        // Third-person over-the-shoulder camera following any selected player
        const pPose = activePlayerId ? frame.players[activePlayerId] : undefined;
        if (pPose) {
          const backDist = 8.2 + (pScaleNum - 1) * 3.5;
          const backX = -Math.sin(pPose.yaw) * backDist;
          const backZ = -Math.cos(pPose.yaw) * backDist;
          desiredCam.set(pPose.x + backX, 3.4 * pScaleNum, pPose.z + backZ);
          desiredLook.set(
            pPose.x + Math.sin(pPose.yaw) * 14,
            1.4 * pScaleNum,
            pPose.z + Math.cos(pPose.yaw) * 14,
          );
        } else {
          desiredCam.set(0, 32, 60);
          desiredLook.set(0, 1, 0);
        }
      } else if (preset === "playerEyes" && !orb.userOrbited) {
        // Genuine eye-level view from any selected player's eyes
        const pPose = activePlayerId ? frame.players[activePlayerId] : undefined;
        if (pPose) {
          const eyeY = 1.72 * pScaleNum;
          const fwdX = Math.sin(pPose.yaw);
          const fwdZ = Math.cos(pPose.yaw);
          desiredCam.set(pPose.x + fwdX * 0.25, eyeY, pPose.z + fwdZ * 0.25);
          desiredLook.set(pPose.x + fwdX * 26, eyeY - 0.15, pPose.z + fwdZ * 26);
        } else {
          desiredCam.set(0, 1.72, 0);
          desiredLook.set(20, 1.6, 0);
        }
      } else {
        if (preset === "ball" && !orb.userOrbited && frame.ball.visible) {
          orb.target.lerp(new THREE.Vector3(frame.ball.x, 1.0, frame.ball.z), 0.1);
        }
        const cosP = Math.cos(orb.pitch);
        const sinP = Math.sin(orb.pitch);
        desiredCam.set(
          orb.target.x + orb.distance * cosP * Math.sin(orb.yaw),
          Math.max(1.2, orb.target.y + orb.distance * sinP),
          orb.target.z + orb.distance * cosP * Math.cos(orb.yaw),
        );
        desiredLook.copy(orb.target);
      }

      if (!camInitialized) {
        smoothCamPos.copy(desiredCam);
        smoothLookAt.copy(desiredLook);
        camInitialized = true;
      } else {
        const isFirstPerson =
          !orb.userOrbited && (preset === "goalkeeperEyes" || preset === "playerEyes");
        const alpha = orb.userOrbited ? 0.36 : isFirstPerson ? 0.28 : 0.14;
        smoothCamPos.lerp(desiredCam, alpha);
        smoothLookAt.lerp(desiredLook, alpha);
      }
      camera.position.copy(smoothCamPos);
      camera.lookAt(smoothLookAt);

      renderer.render(scene, camera);

      uiEmitAccum += dtSec;
      if (uiEmitAccum >= 0.05) {
        uiEmitAccum = 0;
        onTimeUpdateRef.current(t, frame.activeCallout);
      }

      perfFrames += 1;
      perfTimeAccum += dtSec;
      if (perfTimeAccum >= 0.5) {
        const fps = Math.round(perfFrames / perfTimeAccum);
        const frameTimeMs = Number(((perfTimeAccum / perfFrames) * 1000).toFixed(1));
        onPerfSampleRef.current?.({
          fps,
          frameTimeMs,
          drawCalls: renderer.info.render.calls,
          triangles: renderer.info.render.triangles,
          pixelRatio,
        });
        perfFrames = 0;
        perfTimeAccum = 0;
      }
    };

    rafId = requestAnimationFrame(animate);

    return () => {
      cancelAnimationFrame(rafId);
      resizeObserver.disconnect();
      dom.removeEventListener("pointerdown", onPointerDown);
      dom.removeEventListener("pointermove", onPointerMove);
      dom.removeEventListener("pointerup", onPointerUp);
      dom.removeEventListener("pointercancel", onPointerUp);
      dom.removeEventListener("wheel", onWheel);
      dom.removeEventListener("contextmenu", onContextMenu);
      for (const fig of playerFigures.values()) fig.dispose();
      sharedGeoms.dispose();
      overlays3D.dispose();
      ball3D.dispose();
      pitch.dispose();
      renderer.dispose();
      if (dom.parentElement === host) {
        host.removeChild(dom);
      }
    };
  }, [timeline, timeSecRef]);

  return (
    <div
      ref={containerRef}
      style={{
        position: "relative",
        width: "100%",
        height: "100%",
        overflow: "hidden",
        background: "#0b1628",
      }}
    />
  );
}
