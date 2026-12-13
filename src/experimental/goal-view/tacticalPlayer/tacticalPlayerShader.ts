// Tactical Player — GPU kit-tint shader, quad meshes and shirt-number atlas.
import { Buffer, BufferUsage, Geometry, Mesh, Shader, Texture } from "pixi.js";
import type { AtlasFrame } from "./tacticalPlayerAssets";
import { hexToRgb, luminance } from "./tacticalPlayerMath";

export const VERT = `in vec2 aPosition; in vec2 aUV; in vec3 aSkin; in vec3 aHair; in vec4 aCell; out vec2 vUV; out vec3 vSkin; out vec3 vHair; out vec4 vCell;
uniform mat3 uProjectionMatrix; uniform mat3 uWorldTransformMatrix; uniform mat3 uTransformMatrix;
void main(){ mat3 m = uProjectionMatrix * uWorldTransformMatrix * uTransformMatrix; gl_Position = vec4((m * vec3(aPosition, 1.0)).xy, 0.0, 1.0); vUV = aUV; vSkin = aSkin; vHair = aHair; vCell = aCell; }`;
export const FRAG = `in vec2 vUV; in vec3 vSkin; in vec3 vHair; in vec4 vCell; out vec4 finalColor; uniform sampler2D uBeauty; uniform sampler2D uMask; uniform sampler2D uAtlas;
uniform vec3 uP; uniform vec3 uS; uniform vec3 uSh; uniform vec3 uSo; uniform vec3 uG;
void main(){ vec4 b = texture(uBeauty, vUV); if (b.a < 0.003) { finalColor = vec4(0.0); return; }
  vec3 base = b.rgb / b.a; vec3 c = base; vec4 m = texture(uMask, vUV); float id = floor(m.r * 255.0 + 0.5); vec3 t = vec3(-1.0);
  if (id == 1.0 || id == 6.0) t = uP; else if (id == 2.0) t = uS; else if (id == 3.0) t = uSh; else if (id == 4.0) t = uSo; else if (id == 5.0) t = uG; else if (id == 7.0) t = vSkin; else if (id == 8.0) t = vHair;
  if (t.x >= 0.0) c = min(base * t / 0.86, vec3(1.0));
  if (id == 6.0) { vec4 a = texture(uAtlas, vCell.xy + vec2(m.g, 1.0 - m.b) * vCell.zw); float shade = min(1.1, dot(base, vec3(0.3, 0.59, 0.11)) / 0.86); c = mix(c, a.rgb / max(a.a, 0.001) * shade, a.a); }
  finalColor = vec4(c * b.a, b.a); }`;

const FLOATS = 14;
const STRIDE = FLOATS * 4;
const vec3 = (hex: number) => ({ value: hexToRgb(hex).map((x) => x / 255), type: "vec3<f32>" as const });

export type SpriteKit = { primary: number; secondary: number; shorts: number; socks: number; gloves: number };

export function createKitShader(beauty: Texture, mask: Texture, numbers: Texture, kit: SpriteKit): Shader {
  return Shader.from({
    gl: { vertex: VERT, fragment: FRAG },
    resources: {
      uBeauty: beauty.source, uMask: mask.source, uAtlas: numbers.source,
      tint: { uP: vec3(kit.primary), uS: vec3(kit.secondary), uSh: vec3(kit.shorts), uSo: vec3(kit.socks), uG: vec3(kit.gloves) },
    },
  });
}

export type PlayerMesh = Mesh & { _d: Float32Array; _b: Buffer };

export function createPlayerMesh(): PlayerMesh {
  const data = new Float32Array(4 * FLOATS);
  const buffer = new Buffer({ data, usage: BufferUsage.VERTEX | BufferUsage.COPY_DST });
  const geometry = new Geometry({
    attributes: {
      aPosition: { buffer, format: "float32x2", stride: STRIDE, offset: 0 },
      aUV: { buffer, format: "float32x2", stride: STRIDE, offset: 8 },
      aSkin: { buffer, format: "float32x3", stride: STRIDE, offset: 16 },
      aHair: { buffer, format: "float32x3", stride: STRIDE, offset: 28 },
      aCell: { buffer, format: "float32x4", stride: STRIDE, offset: 40 },
    },
    indexBuffer: [0, 1, 2, 0, 2, 3],
  });
  const mesh = new Mesh({ geometry, texture: Texture.EMPTY }) as PlayerMesh;
  mesh._d = data; mesh._b = buffer; mesh.visible = false; mesh.eventMode = "none";
  return mesh;
}

/** Destroys the mesh together with its private geometry and vertex buffer. */
export function destroyPlayerMesh(mesh: PlayerMesh): void {
  const geometry = mesh.geometry;
  mesh.destroy();
  geometry.destroy(true);
}

export type NumberCell = [u: number, v: number, w: number, h: number];

export type NumberAtlas = { texture: Texture; cellFor: (n: number) => NumberCell };

const NUM_COLS = 4;
const NUM_ROWS = 5; // 16 numbers + a blank cell (index 16) for numbers with no shirt art
export const NUMBER_ATLAS_MAX = 16;
const CELL_W = 128;
const CELL_H = Math.round(CELL_W * 1.256);

/** Shirt numbers 1–16 drawn once per number colour (canvas → texture). */
export function createNumberAtlas(numberColor: number): NumberAtlas {
  const canvas = document.createElement("canvas");
  canvas.width = CELL_W * NUM_COLS; canvas.height = CELL_H * NUM_ROWS;
  const g = canvas.getContext("2d");
  const hex = (n: number) => `#${n.toString(16).padStart(6, "0")}`;
  if (g) {
    g.textAlign = "center"; g.textBaseline = "middle";
    const outline = luminance(numberColor) > 0.55 ? "#0b1428" : "#ffffff";
    for (let n = 1; n <= NUMBER_ATLAS_MAX; n++) {
      const col = (n - 1) % NUM_COLS, row = Math.floor((n - 1) / NUM_COLS);
      const cx = col * CELL_W + CELL_W / 2, cy = row * CELL_H + CELL_H / 2, label = String(n);
      const font = '"Barlow Condensed","Arial Narrow",Impact,Arial,sans-serif';
      let fs = CELL_H * 0.78; g.font = `900 ${fs}px ${font}`;
      const w = g.measureText(label).width, wm = CELL_W * 0.92;
      if (w > wm) { fs *= wm / w; g.font = `900 ${fs}px ${font}`; }
      g.lineJoin = "round"; g.lineWidth = Math.max(2, CELL_W * 0.035); g.strokeStyle = outline;
      g.strokeText(label, cx, cy + fs * 0.03); g.fillStyle = hex(numberColor); g.fillText(label, cx, cy + fs * 0.03);
    }
  }
  const texture = Texture.from(canvas);
  texture.source.autoGenerateMipmaps = false;
  texture.source.style.scaleMode = "linear";
  const W = canvas.width, H = canvas.height;
  const cellFor = (n: number): NumberCell => {
    const i = n >= 1 && n <= NUMBER_ATLAS_MAX ? n - 1 : NUMBER_ATLAS_MAX;
    return [((i % NUM_COLS) * CELL_W) / W, (Math.floor(i / NUM_COLS) * CELL_H) / H, CELL_W / W, CELL_H / H];
  };
  return { texture, cellFor };
}

/** Writes one sprite quad (screen px) with its frame UVs, skin/hair tint and number cell. */
export function writeQuad(
  mesh: PlayerMesh, left: number, top: number, w: number, h: number,
  fr: AtlasFrame, atlasW: number, atlasH: number, skin: readonly number[], hair: readonly number[], cell: NumberCell,
): void {
  const d = mesh._d;
  const u0 = fr[0] / atlasW, v0 = fr[1] / atlasH, u1 = (fr[0] + fr[2]) / atlasW, v1 = (fr[1] + fr[3]) / atlasH;
  const P = [[left, top, u0, v0], [left + w, top, u1, v0], [left + w, top + h, u1, v1], [left, top + h, u0, v1]];
  for (let i = 0; i < 4; i++) {
    const o = i * FLOATS;
    d[o] = P[i][0]; d[o + 1] = P[i][1]; d[o + 2] = P[i][2]; d[o + 3] = P[i][3];
    d[o + 4] = skin[0] / 255; d[o + 5] = skin[1] / 255; d[o + 6] = skin[2] / 255;
    d[o + 7] = hair[0] / 255; d[o + 8] = hair[1] / 255; d[o + 9] = hair[2] / 255;
    d[o + 10] = cell[0]; d[o + 11] = cell[1]; d[o + 12] = cell[2]; d[o + 13] = cell[3];
  }
  mesh._b.update();
}
