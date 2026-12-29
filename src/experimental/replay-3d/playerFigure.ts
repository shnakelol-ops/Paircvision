import * as THREE from "three";
import type { VisionV3KitPattern } from "../../engine/pixi/createVisionV3PlayerToken";
import type { MovementBoardToken, PremiumPlayerTokenColor } from "../../movement-board/shell/types";
import { isGoalkeeperToken, isOppositionToken } from "../../features/vision-tactics/teamKit";
import type { PlayerFramePose } from "./types";

type KitPalette = {
  hex: string;
  shortsHex: string;
  socksHex: string;
  numberHex: string;
  numberStroke: string;
};

const COLOR_PALETTE: Record<PremiumPlayerTokenColor, KitPalette> = {
  green: {
    hex: "#15803d",
    shortsHex: "#f8fafc",
    socksHex: "#15803d",
    numberHex: "#ffffff",
    numberStroke: "#052e16",
  },
  yellow: {
    hex: "#eab308",
    shortsHex: "#14532d",
    socksHex: "#eab308",
    numberHex: "#0f172a",
    numberStroke: "#fef9c3",
  },
  blue: {
    hex: "#2563eb",
    shortsHex: "#f8fafc",
    socksHex: "#1d4ed8",
    numberHex: "#ffffff",
    numberStroke: "#0f172a",
  },
  red: {
    hex: "#dc2626",
    shortsHex: "#f8fafc",
    socksHex: "#b91c1c",
    numberHex: "#ffffff",
    numberStroke: "#450a0a",
  },
  black: {
    hex: "#1e293b",
    shortsHex: "#0f172a",
    socksHex: "#1e293b",
    numberHex: "#facc15",
    numberStroke: "#020617",
  },
  orange: {
    hex: "#ea580c",
    shortsHex: "#f8fafc",
    socksHex: "#c2410c",
    numberHex: "#ffffff",
    numberStroke: "#431407",
  },
  purple: {
    hex: "#7c3aed",
    shortsHex: "#f8fafc",
    socksHex: "#6d28d9",
    numberHex: "#ffffff",
    numberStroke: "#2e1065",
  },
  white: {
    hex: "#f1f5f9",
    shortsHex: "#1e293b",
    socksHex: "#e2e8f0",
    numberHex: "#0f172a",
    numberStroke: "#ffffff",
  },
};

const HAIR_TONES = [0x1c1917, 0x292524, 0x451a03, 0x713f12, 0x3b2f2f, 0x111827];
const SKIN_TONES = [0xf2c6a0, 0xe8b48a, 0xdfa67b, 0xf5cfb0];

export type SharedPlayerGeometries = {
  torso: THREE.CylinderGeometry;
  pelvis: THREE.CylinderGeometry;
  neck: THREE.CylinderGeometry;
  head: THREE.SphereGeometry;
  hair: THREE.SphereGeometry;
  upperArm: THREE.CylinderGeometry;
  forearm: THREE.CylinderGeometry;
  hand: THREE.SphereGeometry;
  thigh: THREE.CylinderGeometry;
  calf: THREE.CylinderGeometry;
  boot: THREE.BoxGeometry;
  shadow: THREE.CircleGeometry;
  possessionRing: THREE.RingGeometry;
  dispose: () => void;
};

export function createSharedPlayerGeometries(): SharedPlayerGeometries {
  // Athletic ~1.82m GAA player proportions
  const torso = new THREE.CylinderGeometry(0.22, 0.165, 0.54, 12);
  const pelvis = new THREE.CylinderGeometry(0.17, 0.16, 0.18, 10);
  const neck = new THREE.CylinderGeometry(0.055, 0.062, 0.09, 8);
  const head = new THREE.SphereGeometry(0.118, 12, 10);
  const hair = new THREE.SphereGeometry(0.123, 12, 8, 0, Math.PI * 2, 0, Math.PI * 0.56);

  // Arms pivoted at top of segment
  const upperArm = new THREE.CylinderGeometry(0.058, 0.048, 0.28, 8);
  upperArm.translate(0, -0.14, 0);

  const forearm = new THREE.CylinderGeometry(0.045, 0.036, 0.27, 8);
  forearm.translate(0, -0.135, 0);

  const hand = new THREE.SphereGeometry(0.042, 8, 6);

  // Legs pivoted at top of segment
  const thigh = new THREE.CylinderGeometry(0.082, 0.064, 0.42, 8);
  thigh.translate(0, -0.21, 0);

  const calf = new THREE.CylinderGeometry(0.06, 0.044, 0.42, 8);
  calf.translate(0, -0.21, 0);

  const boot = new THREE.BoxGeometry(0.095, 0.07, 0.23);
  boot.translate(0, -0.02, 0.045);

  const shadow = new THREE.CircleGeometry(0.42, 16);
  const possessionRing = new THREE.RingGeometry(0.52, 0.72, 24);

  const all = [
    torso,
    pelvis,
    neck,
    head,
    hair,
    upperArm,
    forearm,
    hand,
    thigh,
    calf,
    boot,
    shadow,
    possessionRing,
  ];
  return {
    torso,
    pelvis,
    neck,
    head,
    hair,
    upperArm,
    forearm,
    hand,
    thigh,
    calf,
    boot,
    shadow,
    possessionRing,
    dispose: () => {
      for (const g of all) g.dispose();
    },
  };
}

function createJerseyTexture(
  baseColor: PremiumPlayerTokenColor,
  pattern: VisionV3KitPattern | undefined,
  patternColor: PremiumPlayerTokenColor | undefined,
  jerseyNumber: number,
): THREE.CanvasTexture {
  const W = 256;
  const H = 128;
  const c = document.createElement("canvas");
  c.width = W;
  c.height = H;
  const ctx = c.getContext("2d")!;

  const base = COLOR_PALETTE[baseColor] ?? COLOR_PALETTE.green;
  const accent = COLOR_PALETTE[patternColor ?? "white"] ?? COLOR_PALETTE.white;

  ctx.fillStyle = base.hex;
  ctx.fillRect(0, 0, W, H);

  // Apply PáircVision TeamKit pattern
  switch (pattern) {
    case "hoops":
      ctx.fillStyle = accent.hex;
      for (let y = 18; y < H; y += 34) {
        ctx.fillRect(0, y, W, 16);
      }
      break;
    case "stripes":
      ctx.fillStyle = accent.hex;
      for (let x = 0; x < W; x += 32) {
        ctx.fillRect(x, 0, 14, H);
      }
      break;
    case "slash":
      ctx.save();
      ctx.fillStyle = accent.hex;
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.lineTo(W * 0.42, 0);
      ctx.lineTo(W * 0.78, H);
      ctx.lineTo(W * 0.36, H);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
      break;
    case "chestDash":
      ctx.fillStyle = accent.hex;
      ctx.fillRect(0, 38, W, 22);
      break;
    case "gradient": {
      const g = ctx.createLinearGradient(0, 0, 0, H);
      g.addColorStop(0, base.hex);
      g.addColorStop(1, accent.hex);
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, W, H);
      break;
    }
    default:
      break;
  }

  // Subtle GAA collar & shoulder trim
  ctx.fillStyle = accent.hex;
  ctx.fillRect(0, 0, W, 8);

  // Crisp jersey numbers on BOTH front (u ≈ 0.25) and back (u ≈ 0.75) of CylinderGeometry
  const numStr = String(jerseyNumber);
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";

  // Back number (large, bold)
  ctx.font = "900 54px system-ui, -apple-system, sans-serif";
  ctx.lineWidth = 5;
  ctx.strokeStyle = base.numberStroke;
  ctx.fillStyle = base.numberHex;
  ctx.strokeText(numStr, W * 0.75, H * 0.56);
  ctx.fillText(numStr, W * 0.75, H * 0.56);

  // Chest number (slightly smaller)
  ctx.font = "900 32px system-ui, -apple-system, sans-serif";
  ctx.lineWidth = 3.5;
  ctx.strokeText(numStr, W * 0.25, H * 0.52);
  ctx.fillText(numStr, W * 0.25, H * 0.52);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createNumberBadgeSprite(
  jerseyNumber: number,
  baseColor: PremiumPlayerTokenColor,
  isOpposition: boolean,
  isGk: boolean,
): { sprite: THREE.Sprite; texture: THREE.CanvasTexture; material: THREE.SpriteMaterial } {
  const S = 128;
  const c = document.createElement("canvas");
  c.width = S;
  c.height = S;
  const ctx = c.getContext("2d")!;
  const pal = COLOR_PALETTE[baseColor] ?? COLOR_PALETTE.green;

  // Pill circle with crisp border
  ctx.beginPath();
  ctx.arc(S / 2, S / 2, 46, 0, Math.PI * 2);
  ctx.fillStyle = pal.hex;
  ctx.fill();
  ctx.lineWidth = 7;
  ctx.strokeStyle = isGk ? "#facc15" : isOpposition ? "#e2e8f0" : "#ffffff";
  ctx.stroke();

  ctx.font = "900 54px system-ui, -apple-system, sans-serif";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillStyle = pal.numberHex;
  ctx.fillText(String(jerseyNumber), S / 2, S / 2 + 2);

  const texture = new THREE.CanvasTexture(c);
  texture.colorSpace = THREE.SRGBColorSpace;
  const material = new THREE.SpriteMaterial({
    map: texture,
    transparent: true,
    depthTest: false,
  });
  const sprite = new THREE.Sprite(material);
  sprite.scale.set(0.88, 0.88, 1);
  sprite.position.set(0, 2.38, 0);
  sprite.renderOrder = 20;
  return { sprite, texture, material };
}

export type PlayerFigure3D = {
  tokenId: string;
  number: number;
  root: THREE.Group;
  labelSprite: THREE.Sprite;
  updatePose: (pose: PlayerFramePose, elapsedSec: number) => void;
  setLabelVisible: (visible: boolean) => void;
  setPlayerScale: (scale: number) => void;
  setLabelScale: (scale: number) => void;
  setHiddenForFirstPerson: (hidden: boolean) => void;
  dispose: () => void;
};

export function createPlayerFigure3D(
  token: MovementBoardToken,
  geoms: SharedPlayerGeometries,
): PlayerFigure3D {
  const root = new THREE.Group();
  const isOpp = isOppositionToken(token);
  const isGk = isGoalkeeperToken(token) || token.number === 1;
  const pal = COLOR_PALETTE[token.color] ?? COLOR_PALETTE.green;

  const disposables: Array<{ dispose: () => void }> = [];

  const jerseyTex = createJerseyTexture(
    token.color,
    token.kitPattern,
    token.kitPatternColor,
    token.number,
  );
  const jerseyMat = new THREE.MeshStandardMaterial({
    map: jerseyTex,
    roughness: 0.72,
    metalness: 0.04,
  });
  const sleeveMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color(pal.hex),
    roughness: 0.72,
  });
  const shortsMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color(pal.shortsHex),
    roughness: 0.78,
  });
  const socksMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color(pal.socksHex),
    roughness: 0.82,
  });
  const skinMat = new THREE.MeshStandardMaterial({
    color: SKIN_TONES[token.number % SKIN_TONES.length]!,
    roughness: 0.65,
  });
  const hairMat = new THREE.MeshStandardMaterial({
    color: HAIR_TONES[token.number % HAIR_TONES.length]!,
    roughness: 0.85,
  });
  const bootMat = new THREE.MeshStandardMaterial({
    color: 0x0f172a,
    roughness: 0.5,
  });
  const handMat = isGk
    ? new THREE.MeshStandardMaterial({ color: 0xfef08a, roughness: 0.6 })
    : skinMat;

  disposables.push(jerseyTex, jerseyMat, sleeveMat, shortsMat, socksMat, skinMat, hairMat, bootMat);
  if (isGk) disposables.push(handMat);

  // Visual group anchored at (0,0,0) so scaling never shifts tactical (x, z) coordinates
  const visualGroup = new THREE.Group();
  root.add(visualGroup);

  // Ground contact shadow + possession highlight ring
  const shadowMat = new THREE.MeshBasicMaterial({
    color: 0x000000,
    transparent: true,
    opacity: 0.34,
    depthWrite: false,
  });
  const shadowMesh = new THREE.Mesh(geoms.shadow, shadowMat);
  shadowMesh.rotation.x = -Math.PI / 2;
  shadowMesh.position.y = 0.025;
  visualGroup.add(shadowMesh);

  const ringMat = new THREE.MeshBasicMaterial({
    color: 0xfacc15,
    transparent: true,
    opacity: 0.88,
    side: THREE.DoubleSide,
    depthWrite: false,
  });
  const possessionRing = new THREE.Mesh(geoms.possessionRing, ringMat);
  possessionRing.rotation.x = -Math.PI / 2;
  possessionRing.position.y = 0.04;
  possessionRing.visible = false;
  visualGroup.add(possessionRing);
  disposables.push(shadowMat, ringMat);

  // Articulated body rig rooted at hip height (y = 0.90m)
  const bodyRig = new THREE.Group();
  bodyRig.position.y = 0.9;
  visualGroup.add(bodyRig);

  // Pelvis / Shorts waist
  const pelvisMesh = new THREE.Mesh(geoms.pelvis, shortsMat);
  pelvisMesh.castShadow = true;
  bodyRig.add(pelvisMesh);

  // Upper body group (pivots at waist for sprint lean & kicking/handpass twist)
  const upperBody = new THREE.Group();
  upperBody.position.y = 0.08;
  bodyRig.add(upperBody);

  const torsoMesh = new THREE.Mesh(geoms.torso, jerseyMat);
  torsoMesh.position.y = 0.27;
  // Rotate torso so front texture (u=0.25) faces +Z (forward)
  torsoMesh.rotation.y = Math.PI;
  torsoMesh.castShadow = true;
  upperBody.add(torsoMesh);

  // Head & Neck
  const neckMesh = new THREE.Mesh(geoms.neck, skinMat);
  neckMesh.position.y = 0.58;
  upperBody.add(neckMesh);

  const headGroup = new THREE.Group();
  headGroup.position.y = 0.71;
  upperBody.add(headGroup);

  const headMesh = new THREE.Mesh(geoms.head, skinMat);
  headMesh.castShadow = true;
  headGroup.add(headMesh);

  const hairMesh = new THREE.Mesh(geoms.hair, hairMat);
  hairMesh.position.y = 0.015;
  hairMesh.rotation.x = -0.18;
  headGroup.add(hairMesh);

  // Left & Right Arms (shoulder pivot → upper arm → elbow pivot → forearm + hand)
  const buildArm = (side: -1 | 1) => {
    const shoulder = new THREE.Group();
    shoulder.position.set(side * 0.26, 0.49, 0);
    upperBody.add(shoulder);

    const upperMesh = new THREE.Mesh(geoms.upperArm, sleeveMat);
    upperMesh.castShadow = true;
    shoulder.add(upperMesh);

    const elbow = new THREE.Group();
    elbow.position.set(0, -0.27, 0);
    shoulder.add(elbow);

    const foreMesh = new THREE.Mesh(geoms.forearm, skinMat);
    foreMesh.castShadow = true;
    elbow.add(foreMesh);

    const handMesh = new THREE.Mesh(geoms.hand, handMat);
    handMesh.position.set(0, -0.27, 0);
    elbow.add(handMesh);

    return { shoulder, elbow };
  };

  const leftArm = buildArm(-1);
  const rightArm = buildArm(1);

  // Left & Right Legs (hip pivot → thigh → knee pivot → calf/sock + boot)
  const buildLeg = (side: -1 | 1) => {
    const hip = new THREE.Group();
    hip.position.set(side * 0.11, -0.06, 0);
    bodyRig.add(hip);

    const thighMesh = new THREE.Mesh(geoms.thigh, shortsMat);
    thighMesh.castShadow = true;
    hip.add(thighMesh);

    const knee = new THREE.Group();
    knee.position.set(0, -0.41, 0);
    hip.add(knee);

    const calfMesh = new THREE.Mesh(geoms.calf, socksMat);
    calfMesh.castShadow = true;
    knee.add(calfMesh);

    const bootMesh = new THREE.Mesh(geoms.boot, bootMat);
    bootMesh.position.set(0, -0.41, 0);
    bootMesh.castShadow = true;
    knee.add(bootMesh);

    return { hip, knee };
  };

  const leftLeg = buildLeg(-1);
  const rightLeg = buildLeg(1);

  // Floating overhead number label
  const badge = createNumberBadgeSprite(token.number, token.color, isOpp, isGk);
  root.add(badge.sprite);
  disposables.push(badge.texture, badge.material);

  // Deterministic stride phase offset per player so squadmates don't march in robotic lockstep
  const phaseSeed = (token.number * 1.37) % (Math.PI * 2);
  let strideAccum = phaseSeed;
  let lastElapsed = 0;

  const updatePose = (pose: PlayerFramePose, elapsedSec: number) => {
    root.position.set(pose.x, 0, pose.z);
    root.rotation.y = pose.yaw;
    possessionRing.visible = pose.hasBall;

    const dt = Math.max(0, Math.min(0.1, Math.abs(elapsedSec - lastElapsed)));
    lastElapsed = elapsedSec;

    // Advance stride phase proportional to ground speed
    const speedNorm = Math.min(1, pose.speedMps / 7.5);
    const cadenceRadPerSec = 5.5 + speedNorm * 8.5;
    if (pose.speedMps > 0.35) {
      strideAccum += dt * cadenceRadPerSec;
    }

    // Reset default neutral athletic stance
    let hipBounce = 0;
    let torsoPitch = 0.04;
    let torsoYaw = 0;
    let lHipX = 0;
    let rHipX = 0;
    let lKneeX = 0.06;
    let rKneeX = 0.06;
    let lShX = 0.06;
    let rShX = 0.06;
    let lShZ = -0.1;
    let rShZ = 0.1;
    let lElbX = -0.25;
    let rElbX = -0.25;

    // Base locomotion (idle breathing vs jog vs full sprint)
    if (pose.speedMps > 0.35) {
      const s = Math.sin(strideAccum);
      const legAmp = 0.35 + speedNorm * 0.62;
      const armAmp = 0.32 + speedNorm * 0.68;

      lHipX = s * legAmp;
      rHipX = -s * legAmp;
      // Knee flexes on backswing/lift, straightens on forward plant
      lKneeX = Math.max(0.08, -s * 0.85 * (0.5 + speedNorm * 0.5) + 0.18);
      rKneeX = Math.max(0.08, s * 0.85 * (0.5 + speedNorm * 0.5) + 0.18);

      // Opposite arm drive
      lShX = -s * armAmp;
      rShX = s * armAmp;
      lElbX = -(0.55 + speedNorm * 0.65);
      rElbX = -(0.55 + speedNorm * 0.65);

      hipBounce = Math.abs(Math.cos(strideAccum)) * (0.035 + speedNorm * 0.055);
      torsoPitch = 0.08 + speedNorm * 0.22; // Athletic forward sprint lean
      torsoYaw = s * 0.12 * speedNorm;
    } else {
      // Subtle athletic breathing ready stance
      const breath = Math.sin(elapsedSec * 2.2 + phaseSeed) * 0.012;
      hipBounce = breath;
      lKneeX = 0.12;
      rKneeX = 0.12;
    }

    // Carry posture: cradle Gaelic football cleanly in front of chest/waist
    if (pose.hasBall && pose.action === "carry") {
      lShX = -0.52;
      rShX = -0.52;
      lShZ = 0.18;
      rShZ = -0.18;
      lElbX = -1.05;
      rElbX = -1.05;
    }

    // Discrete Gaelic Football skill animations layered smoothly over locomotion
    const p = pose.actionPhase;
    if (pose.action === "kickout" || pose.action === "kickpass" || pose.action === "shot") {
      const power = pose.action === "kickout" ? 1.25 : pose.action === "shot" ? 1.18 : 0.95;
      // Wind-up (0..0.42) → strike & high follow-through (0.42..0.78) → recover (0.78..1.0)
      let swing = 0;
      if (p < 0.42) {
        swing = -(p / 0.42) * 0.85 * power;
      } else if (p < 0.78) {
        const k = (p - 0.42) / 0.36;
        swing = (-0.85 + k * 2.05) * power;
      } else {
        const k = (p - 0.78) / 0.22;
        swing = (1.2 * (1 - k)) * power;
      }
      // Plant left leg, drive right kicking leg
      lHipX = -0.18;
      lKneeX = 0.22;
      rHipX = -swing; // negative rotation around X lifts leg forward (+Z)
      rKneeX = swing < 0 ? 0.95 : Math.max(0.05, 0.35 - swing * 0.25);
      // Balance arms + torso lean back on follow-through
      lShX = -0.35;
      lShZ = -0.68;
      rShX = 0.35;
      rShZ = 0.42;
      torsoPitch = swing > 0.2 ? -0.14 * power : 0.16;
      torsoYaw = -swing * 0.24;
    } else if (pose.action === "handpass") {
      // Authentic GAA underhand fist/open-hand strike:
      // Left arm holds ball steady forward; right arm swings back then strikes underneath!
      const strike =
        p < 0.38
          ? -(p / 0.38) * 0.85
          : p < 0.72
            ? -0.85 + ((p - 0.38) / 0.34) * 1.95
            : 1.1 * (1 - (p - 0.72) / 0.28);
      lShX = -0.78;
      lShZ = 0.22;
      lElbX = -0.75;
      rShX = -strike;
      rShZ = -0.18;
      rElbX = -0.35;
      torsoPitch = 0.18;
      torsoYaw = -strike * 0.28;
    } else if (pose.action === "catch") {
      // Overhead / chest-high Gaelic catch reach then absorb into chest
      const reach = p < 0.55 ? p / 0.55 : 1 - (p - 0.55) / 0.45;
      lShX = -0.55 - reach * 1.45;
      rShX = -0.55 - reach * 1.45;
      lShZ = 0.24 * reach;
      rShZ = -0.24 * reach;
      lElbX = -0.45 - (1 - reach) * 0.55;
      rElbX = -0.45 - (1 - reach) * 0.55;
      hipBounce += reach * 0.08;
    }

    bodyRig.position.y = 0.9 + hipBounce;
    upperBody.rotation.x = torsoPitch;
    upperBody.rotation.y = torsoYaw;

    leftLeg.hip.rotation.x = lHipX;
    rightLeg.hip.rotation.x = rHipX;
    leftLeg.knee.rotation.x = lKneeX;
    rightLeg.knee.rotation.x = rKneeX;

    leftArm.shoulder.rotation.x = lShX;
    rightArm.shoulder.rotation.x = rShX;
    leftArm.shoulder.rotation.z = lShZ;
    rightArm.shoulder.rotation.z = rShZ;
    leftArm.elbow.rotation.x = lElbX;
    rightArm.elbow.rotation.x = rElbX;
  };

  let currentPlayerScale = 1.0;
  let currentLabelScale = 1.0;
  let labelRequestedVisible = true;
  let hiddenFirstPerson = false;

  const syncLabelTransform = () => {
    badge.sprite.scale.set(1.35 * currentLabelScale, 1.35 * currentLabelScale, 1);
    badge.sprite.position.y = 2.02 * currentPlayerScale + 0.52 * currentLabelScale;
    badge.sprite.visible = labelRequestedVisible && !hiddenFirstPerson;
  };
  syncLabelTransform();

  return {
    tokenId: token.id,
    number: token.number,
    root,
    labelSprite: badge.sprite,
    updatePose,
    setLabelVisible: (visible: boolean) => {
      labelRequestedVisible = visible;
      badge.sprite.visible = labelRequestedVisible && !hiddenFirstPerson;
    },
    setPlayerScale: (scale: number) => {
      currentPlayerScale = scale;
      visualGroup.scale.setScalar(scale);
      syncLabelTransform();
    },
    setLabelScale: (scale: number) => {
      currentLabelScale = scale;
      syncLabelTransform();
    },
    setHiddenForFirstPerson: (hidden: boolean) => {
      hiddenFirstPerson = hidden;
      bodyRig.visible = !hidden;
      badge.sprite.visible = labelRequestedVisible && !hidden;
    },
    dispose: () => {
      for (const d of disposables) d.dispose();
    },
  };
}
