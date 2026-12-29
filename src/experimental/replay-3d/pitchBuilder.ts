import * as THREE from "three";
import type { PitchSport } from "../../movement-board/pitch/pitch-config";
import {
  PITCH_HALF_LENGTH_M,
  PITCH_HALF_WIDTH_M,
  PITCH_LENGTH_M,
  PITCH_WIDTH_M,
} from "./types";

function createPitchCanvasTexture(sport: PitchSport): THREE.CanvasTexture {
  const W = 2048;
  const H = 1280;
  const canvas = document.createElement("canvas");
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext("2d")!;

  // Base deep rich turf green
  ctx.fillStyle = "#1f6f3b";
  ctx.fillRect(0, 0, W, H);

  // Mowed alternating grass stripes (16 bands across 145m length)
  const stripeCount = 16;
  const stripeW = W / stripeCount;
  for (let i = 0; i < stripeCount; i++) {
    ctx.fillStyle = i % 2 === 0 ? "#247c42" : "#1d6b38";
    ctx.fillRect(i * stripeW, 0, stripeW + 1, H);
  }

  // Subtle radial stadium lighting lift at centre
  const rad = ctx.createRadialGradient(W * 0.5, H * 0.5, W * 0.08, W * 0.5, H * 0.5, W * 0.65);
  rad.addColorStop(0, "rgba(134, 239, 172, 0.08)");
  rad.addColorStop(1, "rgba(5, 25, 14, 0.14)");
  ctx.fillStyle = rad;
  ctx.fillRect(0, 0, W, H);

  // Coordinate helpers: meters from left goal line (0..145), top sideline (0..90)
  const mx = (m: number) => (m / PITCH_LENGTH_M) * W;
  const mz = (m: number) => (m / PITCH_WIDTH_M) * H;
  const midZ = H * 0.5;

  ctx.strokeStyle = "rgba(255, 255, 255, 0.94)";
  ctx.fillStyle = "rgba(255, 255, 255, 0.94)";
  ctx.lineWidth = 4.5;
  ctx.lineCap = "round";

  const drawLine = (x1: number, z1: number, x2: number, z2: number, width = 4.5, alpha = 0.94) => {
    ctx.save();
    ctx.strokeStyle = `rgba(255, 255, 255, ${alpha})`;
    ctx.lineWidth = width;
    ctx.beginPath();
    ctx.moveTo(mx(x1), mz(z1));
    ctx.lineTo(mx(x2), mz(z2));
    ctx.stroke();
    ctx.restore();
  };

  // Outer pitch boundary (sidelines & endlines)
  ctx.lineWidth = 6;
  ctx.strokeRect(3, 3, W - 6, H - 6);

  // Regulation GAA transverse lines: 13m, 20m, 45m, 65m from both ends
  const transverseLines: Array<[number, number, number]> = [
    [13, 3.6, 0.78],
    [20, 4.6, 0.92],
    [45, 5.0, 0.96],
    [65, 5.0, 0.96],
  ];
  for (const [dist, lw, alpha] of transverseLines) {
    drawLine(dist, 0, dist, PITCH_WIDTH_M, lw, alpha);
    drawLine(PITCH_LENGTH_M - dist, 0, PITCH_LENGTH_M - dist, PITCH_WIDTH_M, lw, alpha);
  }

  // Halfway tick (8m central line + centre spot)
  drawLine(PITCH_HALF_LENGTH_M, PITCH_HALF_WIDTH_M - 4.5, PITCH_HALF_LENGTH_M, PITCH_HALF_WIDTH_M + 4.5, 5.2, 0.96);
  ctx.beginPath();
  ctx.arc(mx(PITCH_HALF_LENGTH_M), midZ, 7, 0, Math.PI * 2);
  ctx.fill();

  // Small rectangles (4.5m deep × 14m wide) & Large rectangles (13m deep × 19m wide)
  const drawGoalAreas = (isRight: boolean) => {
    const smallW = 14;
    const smallD = 4.5;
    const largeW = 19;
    const largeD = 13;
    const xLarge = isRight ? PITCH_LENGTH_M - largeD : 0;
    const xSmall = isRight ? PITCH_LENGTH_M - smallD : 0;

    ctx.lineWidth = 4.5;
    ctx.strokeRect(mx(xLarge), mz(PITCH_HALF_WIDTH_M - largeW / 2), mx(largeD), mz(largeW));
    ctx.strokeRect(mx(xSmall), mz(PITCH_HALF_WIDTH_M - smallW / 2), mx(smallD), mz(smallW));

    // 11m penalty spot
    const penX = isRight ? PITCH_LENGTH_M - 11 : 11;
    ctx.beginPath();
    ctx.arc(mx(penX), midZ, 5.5, 0, Math.PI * 2);
    ctx.fill();

    // 13m D-arc centred on 20m line
    const dCenterX = isRight ? PITCH_LENGTH_M - 20 : 20;
    const rxD = mx(13);
    const ryD = mz(13);
    ctx.beginPath();
    ctx.ellipse(
      mx(dCenterX),
      midZ,
      rxD,
      ryD,
      0,
      isRight ? Math.PI / 2 : -Math.PI / 2,
      isRight ? (3 * Math.PI) / 2 : Math.PI / 2,
    );
    ctx.stroke();

    // FRC 40m 2-point & kickout arc (Gaelic football only)
    if (sport === "gaelic") {
      const rx40 = mx(40);
      const ry40 = mz(40);
      const anchorCos = 20 / 40; // intersects 20m line at cos^-1(0.5) = 60°
      const anchorAngle = Math.acos(anchorCos);
      ctx.save();
      ctx.strokeStyle = "rgba(255, 255, 255, 0.96)";
      ctx.lineWidth = 5.2;
      ctx.beginPath();
      ctx.ellipse(
        mx(isRight ? PITCH_LENGTH_M : 0),
        midZ,
        rx40,
        ry40,
        0,
        isRight ? Math.PI - anchorAngle : -anchorAngle,
        isRight ? Math.PI + anchorAngle : anchorAngle,
      );
      ctx.stroke();
      ctx.restore();
    }
  };

  drawGoalAreas(false);
  drawGoalAreas(true);

  // Subtle turf line distance markers (20, 45, 65) along near sideline for coaching clarity
  ctx.save();
  ctx.fillStyle = "rgba(255, 255, 255, 0.42)";
  ctx.font = "700 22px system-ui, -apple-system, sans-serif";
  ctx.textAlign = "center";
  const labels: Array<[number, string]> = [
    [20, "20m"],
    [45, "45m"],
    [65, "65m"],
    [PITCH_LENGTH_M - 65, "65m"],
    [PITCH_LENGTH_M - 45, "45m"],
    [PITCH_LENGTH_M - 20, "20m"],
  ];
  for (const [m, txt] of labels) {
    ctx.fillText(txt, mx(m), H - 16);
  }
  ctx.restore();

  const texture = new THREE.CanvasTexture(canvas);
  texture.anisotropy = 8;
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

function buildGaaGoalposts(endX: number, facingDir: 1 | -1): THREE.Group {
  const group = new THREE.Group();
  const postMat = new THREE.MeshStandardMaterial({
    color: 0xf8fafc,
    roughness: 0.35,
    metalness: 0.15,
  });
  const netMat = new THREE.MeshStandardMaterial({
    color: 0xe2e8f0,
    transparent: true,
    opacity: 0.28,
    roughness: 0.9,
    side: THREE.DoubleSide,
  });
  const stanchionMat = new THREE.MeshStandardMaterial({
    color: 0x94a3b8,
    roughness: 0.5,
    metalness: 0.35,
  });

  const goalWidth = 6.5;
  const halfW = goalWidth / 2;
  const crossbarH = 2.5;
  const postH = 7.2;
  const netDepth = 2.1;

  // Two tall GAA uprights
  const postGeo = new THREE.CylinderGeometry(0.085, 0.095, postH, 10);
  for (const sign of [-1, 1]) {
    const post = new THREE.Mesh(postGeo, postMat);
    post.position.set(endX, postH / 2, sign * halfW);
    post.castShadow = true;
    group.add(post);
  }

  // Crossbar at 2.5m
  const barGeo = new THREE.CylinderGeometry(0.08, 0.08, goalWidth + 0.16, 10);
  const crossbar = new THREE.Mesh(barGeo, postMat);
  crossbar.rotation.x = Math.PI / 2;
  crossbar.position.set(endX, crossbarH, 0);
  crossbar.castShadow = true;
  group.add(crossbar);

  // Back frame stanchions
  const backX = endX - facingDir * netDepth;
  const backPostGeo = new THREE.CylinderGeometry(0.045, 0.045, crossbarH, 8);
  const depthBarGeo = new THREE.CylinderGeometry(0.045, 0.045, netDepth, 8);
  for (const sign of [-1, 1]) {
    const backPost = new THREE.Mesh(backPostGeo, stanchionMat);
    backPost.position.set(backX, crossbarH / 2, sign * halfW);
    group.add(backPost);

    const topDepth = new THREE.Mesh(depthBarGeo, stanchionMat);
    topDepth.rotation.z = Math.PI / 2;
    topDepth.position.set(endX - facingDir * (netDepth / 2), crossbarH, sign * halfW);
    group.add(topDepth);
  }

  // Translucent goal net panels (back, top, left, right)
  const backNet = new THREE.Mesh(new THREE.PlaneGeometry(goalWidth, crossbarH), netMat);
  backNet.rotation.y = Math.PI / 2;
  backNet.position.set(backX, crossbarH / 2, 0);
  group.add(backNet);

  const topNet = new THREE.Mesh(new THREE.PlaneGeometry(netDepth, goalWidth), netMat);
  topNet.rotation.x = -Math.PI / 2;
  topNet.position.set(endX - facingDir * (netDepth / 2), crossbarH, 0);
  group.add(topNet);

  const sideNetGeo = new THREE.PlaneGeometry(netDepth, crossbarH);
  for (const sign of [-1, 1]) {
    const sideNet = new THREE.Mesh(sideNetGeo, netMat);
    sideNet.position.set(endX - facingDir * (netDepth / 2), crossbarH / 2, sign * halfW);
    group.add(sideNet);
  }

  return group;
}

export type PitchSceneObjects = {
  group: THREE.Group;
  dispose: () => void;
};

export function buildGaelicPitch3D(sport: PitchSport): PitchSceneObjects {
  const group = new THREE.Group();
  const disposables: Array<{ dispose: () => void }> = [];

  // Surrounding stadium apron
  const apronGeo = new THREE.PlaneGeometry(PITCH_LENGTH_M + 48, PITCH_WIDTH_M + 42);
  const apronMat = new THREE.MeshStandardMaterial({
    color: 0x133c23,
    roughness: 0.96,
    metalness: 0,
  });
  const apron = new THREE.Mesh(apronGeo, apronMat);
  apron.rotation.x = -Math.PI / 2;
  apron.position.y = -0.03;
  apron.receiveShadow = true;
  group.add(apron);
  disposables.push(apronGeo, apronMat);

  // Main regulation GAA pitch
  const pitchTex = createPitchCanvasTexture(sport);
  const pitchGeo = new THREE.PlaneGeometry(PITCH_LENGTH_M, PITCH_WIDTH_M);
  const pitchMat = new THREE.MeshStandardMaterial({
    map: pitchTex,
    roughness: 0.88,
    metalness: 0.02,
  });
  const pitchMesh = new THREE.Mesh(pitchGeo, pitchMat);
  pitchMesh.rotation.x = -Math.PI / 2;
  pitchMesh.position.y = 0;
  pitchMesh.receiveShadow = true;
  group.add(pitchMesh);
  disposables.push(pitchTex, pitchGeo, pitchMat);

  // Low perimeter coaching boards around the pitch for spatial depth
  const boardMat = new THREE.MeshStandardMaterial({
    color: 0x0f172a,
    roughness: 0.7,
    metalness: 0.1,
  });
  const accentMat = new THREE.MeshStandardMaterial({
    color: 0x15803d,
    roughness: 0.6,
  });
  const boardH = 0.9;
  const marginX = 7.5;
  const marginZ = 6.5;

  const sideBoardGeo = new THREE.BoxGeometry(PITCH_LENGTH_M + marginX * 2, boardH, 0.25);
  for (const sign of [-1, 1]) {
    const b = new THREE.Mesh(sideBoardGeo, boardMat);
    b.position.set(0, boardH / 2, sign * (PITCH_HALF_WIDTH_M + marginZ));
    group.add(b);
  }
  const endBoardGeo = new THREE.BoxGeometry(0.25, boardH, PITCH_WIDTH_M + marginZ * 2);
  for (const sign of [-1, 1]) {
    const b = new THREE.Mesh(endBoardGeo, accentMat);
    b.position.set(sign * (PITCH_HALF_LENGTH_M + marginX), boardH / 2, 0);
    group.add(b);
  }
  disposables.push(boardMat, accentMat, sideBoardGeo, endBoardGeo);

  // Corner flags
  const flagPoleGeo = new THREE.CylinderGeometry(0.03, 0.03, 1.5, 6);
  const flagClothGeo = new THREE.PlaneGeometry(0.45, 0.3);
  const flagPoleMat = new THREE.MeshStandardMaterial({ color: 0xf8fafc });
  const flagClothMat = new THREE.MeshStandardMaterial({
    color: 0xf59e0b,
    side: THREE.DoubleSide,
  });
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      const pole = new THREE.Mesh(flagPoleGeo, flagPoleMat);
      pole.position.set(sx * PITCH_HALF_LENGTH_M, 0.75, sz * PITCH_HALF_WIDTH_M);
      group.add(pole);
      const cloth = new THREE.Mesh(flagClothGeo, flagClothMat);
      cloth.position.set(sx * PITCH_HALF_LENGTH_M - sx * 0.22, 1.32, sz * PITCH_HALF_WIDTH_M);
      group.add(cloth);
    }
  }
  disposables.push(flagPoleGeo, flagClothGeo, flagPoleMat, flagClothMat);

  // 3D GAA H-shaped Goalposts at both ends
  group.add(buildGaaGoalposts(-PITCH_HALF_LENGTH_M, 1));
  group.add(buildGaaGoalposts(PITCH_HALF_LENGTH_M, -1));

  return {
    group,
    dispose: () => {
      for (const d of disposables) d.dispose();
    },
  };
}

export type Ball3DHandle = {
  group: THREE.Group;
  ballMesh: THREE.Mesh;
  shadowMesh: THREE.Mesh;
  update: (visible: boolean, x: number, y: number, z: number, spinDelta: number) => void;
  dispose: () => void;
};

function createGaelicBallTexture(): THREE.CanvasTexture {
  const c = document.createElement("canvas");
  c.width = 256;
  c.height = 128;
  const ctx = c.getContext("2d")!;
  ctx.fillStyle = "#f8fafc";
  ctx.fillRect(0, 0, 256, 128);

  // Subtle O'Neills-style 18-panel seam bands + green/gold GAA accent stripes
  ctx.strokeStyle = "rgba(15, 23, 42, 0.28)";
  ctx.lineWidth = 2;
  for (let x = 0; x < 256; x += 32) {
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x, 128);
    ctx.stroke();
  }
  ctx.beginPath();
  ctx.moveTo(0, 42);
  ctx.lineTo(256, 42);
  ctx.moveTo(0, 86);
  ctx.lineTo(256, 86);
  ctx.stroke();

  ctx.fillStyle = "#15803d";
  ctx.fillRect(42, 54, 46, 10);
  ctx.fillRect(170, 54, 46, 10);
  ctx.fillStyle = "#f59e0b";
  ctx.fillRect(42, 66, 46, 6);
  ctx.fillRect(170, 66, 46, 6);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function createGaelicBall3D(): Ball3DHandle {
  const group = new THREE.Group();
  const ballTex = createGaelicBallTexture();
  // Slight visual boost (0.18m radius vs 0.11m regulation) so the ball stays
  // unmistakably readable on mobile phones from Coach/Tactical views.
  const ballGeo = new THREE.SphereGeometry(0.19, 16, 14);
  const ballMat = new THREE.MeshStandardMaterial({
    map: ballTex,
    roughness: 0.42,
    metalness: 0.05,
  });
  const ballMesh = new THREE.Mesh(ballGeo, ballMat);
  ballMesh.castShadow = true;
  group.add(ballMesh);

  const shadowGeo = new THREE.CircleGeometry(0.28, 16);
  const shadowMat = new THREE.MeshBasicMaterial({
    color: 0x000000,
    transparent: true,
    opacity: 0.38,
    depthWrite: false,
  });
  const shadowMesh = new THREE.Mesh(shadowGeo, shadowMat);
  shadowMesh.rotation.x = -Math.PI / 2;
  shadowMesh.position.y = 0.03;
  group.add(shadowMesh);

  return {
    group,
    ballMesh,
    shadowMesh,
    update: (visible, x, y, z, spinDelta) => {
      group.visible = visible;
      if (!visible) return;
      ballMesh.position.set(x, Math.max(0.19, y), z);
      if (spinDelta > 0) {
        ballMesh.rotation.x += spinDelta;
        ballMesh.rotation.z += spinDelta * 0.65;
      }
      shadowMesh.position.set(x, 0.03, z);
      const heightFactor = Math.max(0.35, 1 - y * 0.055);
      shadowMesh.scale.setScalar(heightFactor);
      shadowMat.opacity = 0.42 * heightFactor;
    },
    dispose: () => {
      ballTex.dispose();
      ballGeo.dispose();
      ballMat.dispose();
      shadowGeo.dispose();
      shadowMat.dispose();
    },
  };
}
