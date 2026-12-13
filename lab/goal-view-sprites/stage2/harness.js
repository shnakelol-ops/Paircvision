// Stage 2 spike harness — runs the REAL production Slate surface + Goal View lens (no mocks) in a browser,
// with the new read-only accessors / overlay hooks, and a throw-away spike overlay (custom-shader mesh + ball sprite).
import { Application, Container, Graphics, Mesh, Geometry, Shader, GlProgram, Sprite, Texture } from 'pixi.js';
import { createTacticalPadLiteSurface } from '../../../src/engine/pixi/createTacticalPadLiteSurface.ts';
import { createGoalViewLens } from '../../../src/experimental/goal-view/createGoalViewLens.ts';
import { toSlateGoalViewTargets, slateGoalViewLensOptions } from '../../../src/experimental/goal-view/slateGoalView.ts';
import { worldToBoard } from '../../../src/experimental/goal-view/goalViewCamera.ts';

const host = document.getElementById('host');
const surface = await createTacticalPadLiteSurface(host, { sport: 'gaelic', pitchTheme: 'gaelicBands', initialRoster: 'formation' });
const targets = surface.getExperimentalRenderTargets();
const app = targets.app;

// ---- spike overlay: one custom-shader quad per player (magenta tinted by kit colour in G/B), one sprite per ball
const vert = `in vec2 aPosition; in vec2 aUV; uniform mat3 uProjectionMatrix; uniform mat3 uWorldTransformMatrix; uniform mat3 uTransformMatrix; out vec2 vUV;
void main(){ mat3 m = uProjectionMatrix * uWorldTransformMatrix * uTransformMatrix; gl_Position = vec4((m*vec3(aPosition,1.0)).xy,0.0,1.0); vUV=aUV; }`;
const frag = `in vec2 vUV; uniform vec3 uTint; out vec4 finalColor; void main(){ finalColor = vec4(uTint,1.0); }`;
const glProgram = GlProgram.from({ vertex: vert, fragment: frag });
const overlay = new Container(); overlay.label = 'spike-overlay';
const meshes = new Map(); const ballSprites = new Map();
let projSeen = 0, overlayOn = false, hideTokens = false, lastEnd = null; const errors = [];
function quad(w, h) { return new Geometry({ attributes: { aPosition: [-w / 2, -h, w / 2, -h, w / 2, 0, -w / 2, 0], aUV: [0, 0, 1, 0, 1, 1, 0, 1] }, indexBuffer: [0, 1, 2, 0, 2, 3] }); }
function hex(n) { return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255]; }
const ballTexCache = new Map();
function ballTexture(view) {
  const key = view.type + '|' + view.scale; if (ballTexCache.has(key)) return ballTexCache.get(key);
  const node = targets.ballLayer.children.find((c) => targets.getItemTypeForNode(c) === view.type); if (!node) return null;
  const tex = app.renderer.generateTexture({ target: node, resolution: 32 }); ballTexCache.set(key, tex); return tex;
}
function onFrame({ projection, end }) {
  projSeen++; lastEnd = end; if (!overlayOn) { overlay.visible = false; return; } overlay.visible = true;
  if (overlay.parent !== app.stage) app.stage.addChild(overlay); else if (app.stage.children[app.stage.children.length - 1] !== overlay) app.stage.addChild(overlay);
  const seen = new Set();
  for (const v of surface.getPlayerViews()) { seen.add(v.id); let m = meshes.get(v.id);
    if (!m) { m = new Mesh({ geometry: quad(30, 70), shader: Shader.from({ gl: { vertex: vert, fragment: frag }, resources: { tint: { uTint: { value: new Float32Array([1, 0, 1]), type: 'vec3<f32>' } } } }) }); m.state.culling = false; meshes.set(v.id, m); overlay.addChild(m); }
    const b = worldToBoard(end, { x: v.worldX, y: v.worldY }), p = projection.project(b.a, b.b, 0); if (!p) { m.visible = false; continue; }
    m.visible = v.visible; m.position.set(p.x, p.y); m.label = v.id; m.userData = { team: v.team, gk: v.isGoalkeeper }; }
  for (const [id, m] of meshes) if (!seen.has(id)) { overlay.removeChild(m); m.destroy(); meshes.delete(id); }
  for (const v of surface.getBallViews()) { let s = ballSprites.get(v.id); const tex = ballTexture(v); if (!tex) continue; if (!s) { s = new Sprite(tex); s.anchor.set(0.5, 1); ballSprites.set(v.id, s); overlay.addChild(s); }
    const b = worldToBoard(end, { x: v.worldX, y: v.worldY }), p = projection.project(b.a, b.b, 0); if (p) s.position.set(p.x, p.y); }
}
targets.hideDuringTexturePass = null;
const mk = (withHooks) => { const t = toSlateGoalViewTargets(targets, withHooks ? { hideDuringTexturePass: () => (hideTokens ? [targets.playersLayer, targets.ballLayer] : []), onFrame, onDetach: () => { overlay.visible = false; }, onOverlayError: (e) => errors.push(String(e)) } : undefined);
  const l = createGoalViewLens(t, (e) => errors.push('lensFailure ' + e)); l.setOptions(slateGoalViewLensOptions('gaelicBands')); return l; };
const WITH_HOOKS = new URLSearchParams(location.search).get('hooks') !== '0';
let lens = mk(WITH_HOOKS);
const api = { surface, get lens() { return lens; }, rebuildLens(withHooks) { lens.setEnd(null); lens.destroy(); lens = mk(withHooks); return true; }, app, overlay, meshes, ballSprites, errors, targets,
  setOverlay(on, hide) { overlayOn = on; hideTokens = hide; }, setEnd(e) { lens.setEnd(e); }, get projSeen() { return projSeen; }, get lastEnd() { return lastEnd; },
  async frames(n = 3) { for (let i = 0; i < n; i++) await new Promise((r) => requestAnimationFrame(() => r())); } };
window.__t = api; window.__ready = true;
