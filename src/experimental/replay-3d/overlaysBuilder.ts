import * as THREE from "three";
import type { TacticalTrainingItem, ZoneRecord } from "../../movement-board/shell/types";
import {
  PITCH_LENGTH_M,
  PITCH_WIDTH_M,
  normalizedToPitch3D,
  type BallActionKind,
  type CompiledRoute3D,
  type ReplayFlightEvent,
} from "./types";

const FLIGHT_COLORS: Record<BallActionKind, number> = {
  kickout: 0x38bdf8, // cyan
  handpass: 0x34d399, // emerald
  kickpass: 0xfbbf24, // amber
  shot: 0xf97316, // orange-gold
};

const ZONE_COLORS: Record<ZoneRecord["color"], number> = {
  yellow: 0xfacc15,
  red: 0xef4444,
  blue: 0x3b82f6,
  green: 0x22c55e,
};

export type Overlays3DHandle = {
  runArrowsGroup: THREE.Group;
  passArcsGroup: THREE.Group;
  zonesGroup: THREE.Group;
  trainingItemsGroup: THREE.Group;
  dispose: () => void;
};

export function buildTacticalOverlays3D(params: {
  routes3D: readonly CompiledRoute3D[];
  flights: readonly ReplayFlightEvent[];
  zones: readonly ZoneRecord[];
  trainingItems: readonly TacticalTrainingItem[];
}): Overlays3DHandle {
  const runArrowsGroup = new THREE.Group();
  const passArcsGroup = new THREE.Group();
  const zonesGroup = new THREE.Group();
  const trainingItemsGroup = new THREE.Group();
  const disposables: Array<{ dispose: () => void }> = [];

  // 1. Run path arrows on turf (elevated crisp tubes + directional cones)
  for (const route of params.routes3D) {
    if (route.points.length < 2) continue;
    const pts3 = route.points.map((p) => new THREE.Vector3(p.x, 0.08, p.z));
    const curve = new THREE.CatmullRomCurve3(pts3);
    const tubeGeo = new THREE.TubeGeometry(curve, Math.max(12, route.points.length * 3), 0.14, 6, false);
    const arrowColor = route.isOpposition ? 0x60a5fa : 0xfbbf24;
    const mat = new THREE.MeshBasicMaterial({
      color: arrowColor,
      transparent: true,
      opacity: 0.72,
    });
    runArrowsGroup.add(new THREE.Mesh(tubeGeo, mat));
    disposables.push(tubeGeo, mat);

    // Arrowhead at end of route
    const end = pts3[pts3.length - 1]!;
    const prev = pts3[pts3.length - 2]!;
    const dir = new THREE.Vector3().subVectors(end, prev);
    if (dir.lengthSq() > 1e-4) {
      dir.normalize();
      const headGeo = new THREE.ConeGeometry(0.45, 1.15, 8);
      const headMesh = new THREE.Mesh(headGeo, mat);
      headMesh.position.copy(end).addScaledVector(dir, 0.25);
      headMesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir);
      runArrowsGroup.add(headMesh);
      disposables.push(headGeo);
    }
  }

  // 2. 3D Aerial Pass / Kickout / Handpass / Shot Arcs
  for (const fl of params.flights) {
    const samplePts: THREE.Vector3[] = [];
    const segs = 24;
    const peakLift = Math.max(0.2, fl.peakHeightM - Math.max(fl.releaseHeightM, fl.landHeightM));
    for (let i = 0; i <= segs; i++) {
      const t = i / segs;
      const x = fl.fromPos.x + (fl.toPos.x - fl.fromPos.x) * t;
      const z = fl.fromPos.z + (fl.toPos.z - fl.fromPos.z) * t;
      const baseH = fl.releaseHeightM + (fl.landHeightM - fl.releaseHeightM) * t;
      const y = baseH + 4 * t * (1 - t) * peakLift;
      samplePts.push(new THREE.Vector3(x, y, z));
    }
    const curve = new THREE.CatmullRomCurve3(samplePts);
    const tubeGeo = new THREE.TubeGeometry(curve, 28, fl.kind === "handpass" ? 0.08 : 0.11, 6, false);
    const arcMat = new THREE.MeshBasicMaterial({
      color: FLIGHT_COLORS[fl.kind],
      transparent: true,
      opacity: 0.65,
    });
    passArcsGroup.add(new THREE.Mesh(tubeGeo, arcMat));
    disposables.push(tubeGeo, arcMat);

    // Landing target ring on turf
    const ringGeo = new THREE.RingGeometry(0.55, 0.85, 20);
    const ringMat = new THREE.MeshBasicMaterial({
      color: FLIGHT_COLORS[fl.kind],
      transparent: true,
      opacity: 0.55,
      side: THREE.DoubleSide,
    });
    const ring = new THREE.Mesh(ringGeo, ringMat);
    ring.rotation.x = -Math.PI / 2;
    ring.position.set(fl.toPos.x, 0.05, fl.toPos.z);
    passArcsGroup.add(ring);
    disposables.push(ringGeo, ringMat);
  }

  // 3. Tactical Zones from Tactical Slate
  for (const z of params.zones) {
    const color = ZONE_COLORS[z.color] ?? 0x22c55e;
    const fillMat = new THREE.MeshBasicMaterial({
      color,
      transparent: true,
      opacity: 0.2,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const edgeMat = new THREE.LineBasicMaterial({
      color,
      transparent: true,
      opacity: 0.75,
    });
    disposables.push(fillMat, edgeMat);

    if (z.shape === "circle") {
      const center = normalizedToPitch3D({ x: z.x, y: z.y });
      const radiusM = ((z.radius ?? 8) / 100) * PITCH_WIDTH_M;
      const geo = new THREE.CircleGeometry(radiusM, 32);
      const mesh = new THREE.Mesh(geo, fillMat);
      mesh.rotation.x = -Math.PI / 2;
      mesh.position.set(center.x, 0.04, center.z);
      zonesGroup.add(mesh);

      const edgesGeo = new THREE.EdgesGeometry(geo);
      const line = new THREE.LineSegments(edgesGeo, edgeMat);
      line.rotation.x = -Math.PI / 2;
      line.position.set(center.x, 0.05, center.z);
      zonesGroup.add(line);
      disposables.push(geo, edgesGeo);
    } else {
      const topLeft = normalizedToPitch3D({ x: z.x, y: z.y });
      const wM = ((z.width ?? 14) / 100) * PITCH_LENGTH_M;
      const hM = ((z.height ?? 20) / 100) * PITCH_WIDTH_M;
      const geo = new THREE.PlaneGeometry(wM, hM);
      const mesh = new THREE.Mesh(geo, fillMat);
      mesh.rotation.x = -Math.PI / 2;
      mesh.position.set(topLeft.x + wM / 2, 0.04, topLeft.z + hM / 2);
      zonesGroup.add(mesh);

      const edgesGeo = new THREE.EdgesGeometry(geo);
      const line = new THREE.LineSegments(edgesGeo, edgeMat);
      line.rotation.x = -Math.PI / 2;
      line.position.set(topLeft.x + wM / 2, 0.05, topLeft.z + hM / 2);
      zonesGroup.add(line);
      disposables.push(geo, edgesGeo);
    }
  }

  // 4. Training items (cones, poles, mannequins, hoops)
  const coneGeo = new THREE.ConeGeometry(0.28, 0.45, 10);
  const coneMat = new THREE.MeshStandardMaterial({ color: 0xf97316, roughness: 0.45 });
  const poleGeo = new THREE.CylinderGeometry(0.05, 0.05, 1.7, 8);
  const poleMat = new THREE.MeshStandardMaterial({ color: 0xfacc15, roughness: 0.4 });
  disposables.push(coneGeo, coneMat, poleGeo, poleMat);

  for (const item of params.trainingItems) {
    const p = normalizedToPitch3D({ x: item.x, y: item.y });
    if (item.type === "pole" || item.type === "mannequin") {
      const m = new THREE.Mesh(poleGeo, poleMat);
      m.position.set(p.x, 0.85, p.z);
      m.castShadow = true;
      trainingItemsGroup.add(m);
    } else {
      const m = new THREE.Mesh(coneGeo, coneMat);
      m.position.set(p.x, 0.225, p.z);
      m.castShadow = true;
      trainingItemsGroup.add(m);
    }
  }

  return {
    runArrowsGroup,
    passArcsGroup,
    zonesGroup,
    trainingItemsGroup,
    dispose: () => {
      for (const d of disposables) d.dispose();
    },
  };
}
