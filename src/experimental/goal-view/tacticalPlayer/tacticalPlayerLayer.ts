// Tactical Player — the sprite overlay. Reads the live board through the Stage 2
// read-only accessors and draws baked player sprites, labels and ball billboards
// on top of the Goal View lens. It owns NO board state: positions, kits, labels
// and balls all come from the Slate surface every frame.
import { Container, Sprite, Text, type Application, type Texture } from "pixi.js";
import { resolveBallDrawRadius, type FlowItemType, type TacticalBallView, type TacticalPlayerView } from "../../../engine/pixi/createTacticalPadLiteSurface";
import type { GoalViewEnd, GoalViewProjection } from "../goalViewCamera";
import { worldToBoard } from "../goalViewCamera";
import { AtlasTextureManager, beautyKey, maskKey, type AtlasKind, type SpriteManifest } from "./tacticalPlayerAssets";
import { createHeadingState, resolveFacing, settleGoalkeeperHeading, trackHeading, type HeadingState } from "./tacticalPlayerHeading";
import { SPRITE_ELEVATIONS, deriveKit, elevationFromRatio, elevationOrder, heightLaw, median, resolveMaskPattern, yawFrameIndex } from "./tacticalPlayerMath";
import { type TacticalPlayerSize } from "./tacticalPlayerPrefs";
import { tacticalPlayerScale } from "./tacticalPlayerFraming";
import { createKitShader, createNumberAtlas, createPlayerMesh, destroyPlayerMesh, writeQuad, type NumberAtlas, type PlayerMesh } from "./tacticalPlayerShader";
import type { Shader } from "pixi.js";

const U_ACROSS = 96 / 88; // board units per metre across the pitch
/** A sprite never exceeds this fraction of the viewport height (keeps Large readable when zoomed in). */
export const MAX_SPRITE_VIEWPORT_FRACTION = 0.3;
const IDLE_RELEASE_MS = 15000;
const BALL_DIAMETER_M = 0.55;
/** Sprite height (px) at which a label is drawn at full size, and the smallest label scale. */
const LABEL_FULL_SPRITE_PX = 56;
const LABEL_MIN_SCALE = 0.6;
const BALL_REF_RADIUS = resolveBallDrawRadius("football") ?? 1;
/**
 * Where a carried ball is DRAWN relative to its holder (presentation only; the authoritative ball coordinates, carry
 * offset, possession and routes are never touched). The ball sits on the ground straight ahead of the holder along
 * their facing: a goalkeeper (preparing a kickout) a little further out than an outfield player. Distances are in
 * metres per unit of sprite scale, so the ball clears the enlarged body at every size and camera.
 */
export const ATTACHED_BALL_AHEAD_PER_SCALE_M = { outfield: 0.26, goalkeeper: 0.34 } as const;
/** Time constant (ms) of the ease between the carried and the released ball position, so release never pops. */
const BALL_BLEND_TAU_MS = 110;
type BallDisplay = { blend: number; offA: number; offB: number; t: number };

export type TacticalPlayerSource = {
  getPlayerViews: () => TacticalPlayerView[];
  getBallViews: () => TacticalBallView[];
  /** A ball node of this type (for the one-off billboard texture), or null. */
  ballNodeForType: (type: FlowItemType) => Container | null;
};

export type TacticalPlayerFrameOptions = { size: TacticalPlayerSize; labels: boolean };

const SKINS = [0xf1c9a5, 0xe0ac86, 0xc98f67, 0xa86f4c, 0x7d4f35].map(rgb);
const HAIRS = [0x2b1d12, 0x4a3020, 0x6b4a2a, 0x1a1a1a, 0x9a6b3a, 0x8a8a86].map(rgb);
function rgb(n: number): [number, number, number] { return [(n >> 16) & 255, (n >> 8) & 255, n & 255]; }
const hashId = (id: string): number => { let h = 0; for (let i = 0; i < id.length; i++) h = (h * 31 + id.charCodeAt(i)) | 0; return Math.abs(h); };

type ShaderEntry = { shader: Shader; deps: string[]; last: number };
type PlayerSlot = { mesh: PlayerMesh; heading: HeadingState; label: Text | null; labelText: string };

export class TacticalPlayerLayer {
  readonly container = new Container();
  private readonly labelLayer = new Container();
  private readonly playersLayer = new Container();
  private readonly slots = new Map<string, PlayerSlot>();
  private readonly ballSprites = new Map<string, Sprite>();
  private readonly ballDisplay = new Map<string, BallDisplay>();
  private readonly ballTex = new Map<string, Texture>();
  private readonly shaders = new Map<string, ShaderEntry>();
  private readonly numberAtlases = new Map<number, NumberAtlas>();
  private readonly atlases = new AtlasTextureManager();
  private readonly hBase = new Map<AtlasKind, number>();
  private lastSweep = 0;
  private used = new Set<string>();
  private destroyedFlag = false;
  drawn = 0;

  private readonly app: Application;
  private readonly source: TacticalPlayerSource;
  private readonly manifest: SpriteManifest;

  constructor(app: Application, source: TacticalPlayerSource, manifest: SpriteManifest) {
    this.app = app; this.source = source; this.manifest = manifest;
    this.container.label = "tactical-player-overlay";
    this.container.eventMode = "none";
    this.playersLayer.sortableChildren = true;
    this.playersLayer.eventMode = "none";
    this.labelLayer.eventMode = "none";
    this.container.addChild(this.playersLayer, this.labelLayer);
    this.container.visible = false;
    this.atlases.onLoaded = () => { /* next frame picks the new atlas up */ };
  }

  get atlasTextureCount(): number { return this.atlases.size; }
  get shaderCount(): number { return this.shaders.size; }
  get slotCount(): number { return this.slots.size; }
  get atlasErrors(): readonly string[] { return this.atlases.errors; }

  /** True once the previous frame actually drew players — Classic is only hidden then, never over an empty overlay. */
  isReady(): boolean { return !this.destroyedFlag && this.drawn > 0; }

  /** The lens detached (Top-Down): stop drawing and forget readiness so the next entry shows Classic until sprites are ready. */
  hide(): void { this.container.visible = false; this.drawn = 0; }

  setVisible(v: boolean): void { this.container.visible = v && !this.destroyedFlag; }

  /** Heading state of players is view-only; forget it (e.g. on board load / phase reset). */
  resetHeadings(): void { for (const s of this.slots.values()) s.heading = createHeadingState(); }

  private baseHeight(kind: AtlasKind): number {
    let v = this.hBase.get(kind);
    if (v === undefined) {
      const { frame, ay } = this.manifest;
      v = median(this.manifest.atlases[`${kind}_e0`].frames.map((f) => ay * frame - f[5]));
      this.hBase.set(kind, v);
    }
    return v;
  }

  private numberAtlas(color: number): NumberAtlas {
    let a = this.numberAtlases.get(color);
    if (!a) { a = createNumberAtlas(color); this.numberAtlases.set(color, a); }
    return a;
  }

  private shaderFor(kind: AtlasKind, e: number, pat: string, view: TacticalPlayerView, now: number): { shader: Shader; numbers: NumberAtlas } | null {
    const kit = deriveKit(view.kitBaseColorNumeric, view.kitPattern, view.kitPatternColorNumeric);
    const beauty = this.atlases.getBeauty(kind, e, now);
    const mask = this.atlases.getMask(kind, e, pat, now);
    if (!beauty || !mask) return null;
    const numbers = this.numberAtlas(kit.number);
    const key = `${kind}|${e}|${pat}|${kit.primary}|${kit.secondary}|${kit.shorts}|${kit.socks}|${kit.gloves}|${kit.number}`;
    let h = this.shaders.get(key);
    if (!h) {
      h = { shader: createKitShader(beauty, mask, numbers.texture, kit), deps: [beautyKey(kind, e), maskKey(kind, e, pat)], last: now };
      this.shaders.set(key, h);
    }
    h.last = now;
    return { shader: h.shader, numbers };
  }

  private slot(id: string): PlayerSlot {
    let s = this.slots.get(id);
    if (!s) {
      s = { mesh: createPlayerMesh(), heading: createHeadingState(), label: null, labelText: "" };
      this.playersLayer.addChild(s.mesh);
      this.slots.set(id, s);
    }
    return s;
  }

  private labelFor(slot: PlayerSlot, text: string): Text {
    if (!slot.label) {
      slot.label = new Text({
        text, style: { fill: 0xffffff, fontSize: 13, fontWeight: "800", fontFamily: '"Barlow Condensed","Arial Narrow",Arial,sans-serif', stroke: { color: 0x0b1428, width: 4, join: "round" } },
      });
      slot.label.anchor.set(0.5, 1);
      slot.label.resolution = Math.min(3, Math.max(2, (globalThis.devicePixelRatio || 1) * 1.5));
      slot.label.eventMode = "none";
      slot.labelText = text;
      this.labelLayer.addChild(slot.label);
    } else if (slot.labelText !== text) {
      slot.label.text = text; slot.labelText = text;
    }
    return slot.label;
  }

  private ballTexture(type: FlowItemType): Texture | null {
    const hit = this.ballTex.get(type);
    if (hit) return hit;
    const node = this.source.ballNodeForType(type);
    if (!node) return null;
    try {
      const tex = this.app.renderer.generateTexture({ target: node, resolution: 32 });
      this.ballTex.set(type, tex);
      return tex;
    } catch {
      return null;
    }
  }

  /** Called after every lens pass. Throws are caught by the lens and reported to the controller. */
  update(projection: GoalViewProjection, end: GoalViewEnd, now: number, opts: TacticalPlayerFrameOptions): void {
    if (this.destroyedFlag) return;
    if (import.meta.env.DEV) (this as unknown as { lastProjection?: GoalViewProjection }).lastProjection = projection; // dev-server test hook (compiled out of builds)
    const scale = tacticalPlayerScale(opts.size, projection.camera);
    const viewH = projection.screen.height;
    const views = this.source.getPlayerViews();
    const viewById = new Map<string, TacticalPlayerView>(); for (const q of views) viewById.set(q.id, q);
    const seen = new Set<string>();
    this.used = new Set<string>();
    let drawn = 0;
    for (const v of views) {
      seen.add(v.id);
      const slot = this.slot(v.id);
      const mesh = slot.mesh;
      trackHeading(slot.heading, v.worldX, v.worldY, now);
      if (v.isGoalkeeper) settleGoalkeeperHeading(slot.heading, v.worldX, v.worldY, now);
      if (!v.visible) { mesh.visible = false; if (slot.label) slot.label.visible = false; continue; }
      const b0 = worldToBoard(end, { x: v.worldX, y: v.worldY });
      const foot = projection.project(b0.a, b0.b, 0);
      if (!foot) { mesh.visible = false; if (slot.label) slot.label.visible = false; continue; }
      // facing: smoothed movement heading, else the stationary default (outfield: team attacking direction; goalkeeper:
      // out into play, away from the goal they defend) — world axes → board axes, never from the camera
      const f = resolveFacing(slot.heading, v);
      const b1 = worldToBoard(end, { x: v.worldX + f.x, y: v.worldY + f.y });
      const fa = b1.a - b0.a, fb = b1.b - b0.b;
      const gs = projection.cameraGroundScale(b0.a, b0.b);
      const pxPerM = gs.across * U_ACROSS;
      const E = elevationFromRatio(gs.along / Math.max(1e-6, gs.across));
      const kind: AtlasKind = v.isGoalkeeper ? "gk" : "out";
      const pat = resolveMaskPattern(v.kitPattern, v.isGoalkeeper);
      const yi = yawFrameIndex(fa, fb, projection.yawRad);
      let placed = false;
      for (const e of elevationOrder(E)) {
        const sh = this.shaderFor(kind, e, pat, v, now);
        if (!sh) continue;
        const at = this.manifest.atlases[`${kind}_e${e}`];
        const fr = at.frames[yi];
        const { frame: F, ppm, ax, ay } = this.manifest;
        const Ec = Math.max(SPRITE_ELEVATIONS[0], Math.min(90, E));
        const hk = (this.baseHeight(kind) * heightLaw(Ec) / heightLaw(SPRITE_ELEVATIONS[0])) / (ay * F - fr[5]);
        let s = (pxPerM / ppm) * scale * hk;
        const spriteH = (ay * F - fr[5]) * s;
        const cap = MAX_SPRITE_VIEWPORT_FRACTION * viewH;
        if (spriteH > cap) s *= cap / spriteH;
        const left = foot.x + (fr[4] - ax * F) * s, top = foot.y + (fr[5] - ay * F) * s;
        if (import.meta.env.DEV) { (slot as unknown as { bodyH?: number; capped?: boolean }).bodyH = (ay * F - fr[5]) * s; (slot as unknown as { capped?: boolean }).capped = spriteH > cap; (slot as unknown as { foot?: { x: number; y: number }; quad?: number[] }).foot = { x: foot.x, y: foot.y }; (slot as unknown as { quad?: number[] }).quad = [left, top, fr[2] * s, fr[3] * s, fr[4], fr[5], ax * F, ay * F, s]; } // dev-server measuring hook (compiled out of builds)
        const skin = SKINS[(v.number * 7 + (v.team === "RED" ? 3 : 0)) % SKINS.length];
        const hair = HAIRS[(v.number * 5 + hashId(v.id)) % HAIRS.length];
        writeQuad(mesh, left, top, fr[2] * s, fr[3] * s, fr, at.w, at.h, skin, hair, sh.numbers.cellFor(v.number));
        mesh.shader = sh.shader as unknown as PlayerMesh["shader"];
        mesh.visible = true;
        mesh.zIndex = projection.depthOf(b0.a, b0.b);
        this.used.add(beautyKey(kind, e)); this.used.add(maskKey(kind, e, pat));
        if (opts.labels && v.label) {
          const t = this.labelFor(slot, v.label);
          // Labels follow the figure: full size on tall sprites, shrinking (never below ~60%) on small ones so a
          // label never dwarfs its player on a phone at the whole-pitch camera.
          const k = Math.max(LABEL_MIN_SCALE, Math.min(1, ((ay * F - fr[5]) * s) / LABEL_FULL_SPRITE_PX));
          t.scale.set(k);
          t.position.set(foot.x, top - 2); t.visible = true;
        } else if (slot.label) slot.label.visible = false;
        placed = true; drawn++;
        break;
      }
      if (!placed) { mesh.visible = false; if (slot.label) slot.label.visible = false; }
    }
    for (const [id, s] of [...this.slots]) if (!seen.has(id)) this.removeSlot(id, s);
    this.updateBalls(projection, end, scale, now, viewById);
    this.drawn = drawn;
    if (now - this.lastSweep > 2000) { this.lastSweep = now; this.sweep(now); }
  }

  private updateBalls(projection: GoalViewProjection, end: GoalViewEnd, scale: number, now: number, viewById: Map<string, TacticalPlayerView>): void {
    const seen = new Set<string>();
    for (const v of this.source.getBallViews()) {
      seen.add(v.id);
      let sp = this.ballSprites.get(v.id);
      const b0 = worldToBoard(end, { x: v.worldX, y: v.worldY });
      // Carried ball: drawn straight ahead of its holder instead of at Slate's carry offset (see the constant above).
      // A small per-ball ease carries the display offset in and out, so attach / release / pass never pop.
      const hv = v.attachedPlayerId ? viewById.get(v.attachedPlayerId) : undefined;
      const hs = hv && hv.visible ? this.slots.get(hv.id) : undefined;
      let disp = this.ballDisplay.get(v.id);
      let holderDepth = -Infinity;
      if (hv && hs) {
        const h0 = worldToBoard(end, { x: hv.worldX, y: hv.worldY });
        const f = resolveFacing(hs.heading, hv);
        const h1 = worldToBoard(end, { x: hv.worldX + f.x, y: hv.worldY + f.y });
        const da = h1.a - h0.a, db = h1.b - h0.b, dl = Math.hypot(da, db) || 1;
        const ahead = (hv.isGoalkeeper ? ATTACHED_BALL_AHEAD_PER_SCALE_M.goalkeeper : ATTACHED_BALL_AHEAD_PER_SCALE_M.outfield) * scale * U_ACROSS;
        const wantA = h0.a + (da / dl) * ahead, wantB = h0.b + (db / dl) * ahead;
        // a ball first seen already carried starts in place; one that becomes carried later (a pass arriving) eases in
        if (!disp) disp = { blend: sp ? 0 : 1, offA: 0, offB: 0, t: now };
        disp.offA = wantA - b0.a; disp.offB = wantB - b0.b;
        holderDepth = projection.depthOf(h0.a, h0.b);
      }
      if (disp) {
        const k = 1 - Math.exp(-Math.max(0, now - disp.t) / BALL_BLEND_TAU_MS);
        disp.blend += ((hv && hs ? 1 : 0) - disp.blend) * k; disp.t = now;
        if (!(hv && hs) && disp.blend < 0.004) { this.ballDisplay.delete(v.id); disp = undefined; }
      }
      const b = disp ? { a: b0.a + disp.offA * disp.blend, b: b0.b + disp.offB * disp.blend } : b0;
      const p = v.visible ? projection.project(b.a, b.b, 0) : null;
      const tex = p ? this.ballTexture(v.type) : null;
      if (!p || !tex) { if (sp) sp.visible = false; continue; }
      if (!sp) {
        sp = new Sprite(tex); sp.anchor.set(0.5, 0.5); sp.eventMode = "none";
        this.ballSprites.set(v.id, sp); this.playersLayer.addChild(sp);
      } else if (sp.texture !== tex) sp.texture = tex;
      // Sized with the players, not from Slate's top-down ball: a real ball is ~0.22 m, which
      // would vanish next to enlarged players, so it is drawn at ~0.55 m x the player scale
      // (about a third of a player's height), relative to this ball type's own size.
      const rel = (v.radiusWorld ?? BALL_REF_RADIUS) / BALL_REF_RADIUS;
      const pxPerM = projection.cameraGroundScale(b.a, b.b).across * U_ACROSS;
      const dia = Math.max(8, BALL_DIAMETER_M * pxPerM * scale * rel * v.scale);
      sp.width = dia; sp.height = dia;
      sp.position.set(p.x, p.y - dia / 2);
      // a carried ball is drawn in front of its holder so it stays visible when it is ahead of them (away from the camera)
      sp.zIndex = Math.max(projection.depthOf(b.a, b.b), disp && disp.blend > 0.004 ? holderDepth : -Infinity) + 0.5;
      sp.visible = true;
    }
    for (const [id, sp] of [...this.ballSprites]) if (!seen.has(id)) { this.playersLayer.removeChild(sp); sp.destroy(); this.ballSprites.delete(id); this.ballDisplay.delete(id); }
  }

  private removeSlot(id: string, s: PlayerSlot): void {
    this.playersLayer.removeChild(s.mesh); destroyPlayerMesh(s.mesh);
    if (s.label) { this.labelLayer.removeChild(s.label); s.label.destroy(); }
    this.slots.delete(id);
  }

  private sweep(now: number): void {
    const keep = new Set(this.used);
    const gone = new Set(this.atlases.releaseIdle(now, IDLE_RELEASE_MS, keep));
    for (const [k, h] of [...this.shaders]) {
      if (h.deps.some((d) => gone.has(d)) || now - h.last > IDLE_RELEASE_MS) { h.shader.destroy(); this.shaders.delete(k); }
    }
  }

  /** WebGL context restored: canvas-backed textures (labels, number art, ball billboards) are rebuilt. */
  rebuildAfterContextRestore(): void {
    for (const s of this.slots.values()) if (s.label) { this.labelLayer.removeChild(s.label); s.label.destroy(); s.label = null; s.labelText = ""; }
    for (const sp of this.ballSprites.values()) { this.playersLayer.removeChild(sp); sp.destroy(); }
    this.ballSprites.clear(); this.ballDisplay.clear();
    for (const t of this.ballTex.values()) t.destroy(true);
    this.ballTex.clear();
    for (const h of this.shaders.values()) h.shader.destroy();
    this.shaders.clear();
    for (const a of this.numberAtlases.values()) a.texture.destroy(true);
    this.numberAtlases.clear();
  }

  destroy(): void {
    if (this.destroyedFlag) return;
    this.destroyedFlag = true;
    for (const [id, s] of [...this.slots]) this.removeSlot(id, s);
    for (const sp of this.ballSprites.values()) sp.destroy();
    this.ballSprites.clear(); this.ballDisplay.clear();
    for (const t of this.ballTex.values()) t.destroy(true);
    this.ballTex.clear();
    for (const h of this.shaders.values()) h.shader.destroy();
    this.shaders.clear();
    for (const a of this.numberAtlases.values()) a.texture.destroy(true);
    this.numberAtlases.clear();
    this.atlases.dispose();
    this.container.parent?.removeChild(this.container);
    this.container.destroy({ children: true });
  }
}
