
// ---------------------------------------------------------------- number atlases (per team, canvas → texture)
const numTex = {};
const FONT = '"Barlow Condensed","Arial Narrow",Impact,Arial,sans-serif';
function makeNumberAtlas(k) {
  const cw = 128, ch = Math.round(cw * 1.256), c = document.createElement('canvas'); c.width = cw * 4; c.height = ch * 4; const g = c.getContext('2d'); g.textAlign = 'center'; g.textBaseline = 'middle';
  const outline = lum(k.num) > 0.55 ? '#0b1428' : '#ffffff';
  for (let n = 1; n <= 16; n++) { const col = (n - 1) % 4, row = Math.floor((n - 1) / 4), cx = col * cw + cw / 2, cy = row * ch + ch / 2, label = String(n); let fs = ch * 0.78; g.font = `900 ${fs}px ${FONT}`; const w = g.measureText(label).width, wm = cw * 0.92; if (w > wm) { fs *= wm / w; g.font = `900 ${fs}px ${FONT}`; }
    g.lineJoin = 'round'; g.lineWidth = Math.max(2, cw * 0.035); g.strokeStyle = outline; g.strokeText(label, cx, cy + fs * 0.03); g.fillStyle = k.num; g.fillText(label, cx, cy + fs * 0.03); }
  return { c, cw, ch };
}
function rebuildNumberAtlas(team) {
  if (numTex[team]) { for (const [sk, s] of [...shaders]) if (sk.startsWith(team + '|')) { s.shader.destroy(); shaders.delete(sk); } numTex[team].texture.destroy(true); C.disposed++; }
  const a = makeNumberAtlas(S.kits[team]), texture = Texture.from(a.c); texture.source.autoGenerateMipmaps = false; texture.source.style.scaleMode = 'linear';
  numTex[team] = { texture, cw: a.cw, ch: a.ch, w: a.c.width, h: a.c.height }; C.created++; tex.set('num|' + team, { texture, w: a.c.width, h: a.c.height, mip: false, last: Infinity, kind: 'num' }); dirty = true;
}

// ---------------------------------------------------------------- GPU tint shader (shared per team/sheet/elevation/pattern); per-vertex skin/hair/number cell
const VERT = `in vec2 aPosition; in vec2 aUV; in vec3 aSkin; in vec3 aHair; in vec4 aCell; out vec2 vUV; out vec3 vSkin; out vec3 vHair; out vec4 vCell;
uniform mat3 uProjectionMatrix; uniform mat3 uWorldTransformMatrix; uniform mat3 uTransformMatrix;
void main(){ mat3 m = uProjectionMatrix * uWorldTransformMatrix * uTransformMatrix; gl_Position = vec4((m * vec3(aPosition, 1.0)).xy, 0.0, 1.0); vUV = aUV; vSkin = aSkin; vHair = aHair; vCell = aCell; }`;
const FRAG = `in vec2 vUV; in vec3 vSkin; in vec3 vHair; in vec4 vCell; out vec4 finalColor; uniform sampler2D uBeauty; uniform sampler2D uMask; uniform sampler2D uAtlas;
uniform vec3 uP; uniform vec3 uS; uniform vec3 uSh; uniform vec3 uSo; uniform vec3 uG;
void main(){ vec4 b = texture(uBeauty, vUV); if (b.a < 0.003) { finalColor = vec4(0.0); return; }
  vec3 base = b.rgb / b.a; vec3 c = base; vec4 m = texture(uMask, vUV); float id = floor(m.r * 255.0 + 0.5); vec3 t = vec3(-1.0);
  if (id == 1.0 || id == 6.0) t = uP; else if (id == 2.0) t = uS; else if (id == 3.0) t = uSh; else if (id == 4.0) t = uSo; else if (id == 5.0) t = uG; else if (id == 7.0) t = vSkin; else if (id == 8.0) t = vHair;
  if (t.x >= 0.0) c = min(base * t / 0.86, vec3(1.0));
  if (id == 6.0) { vec4 a = texture(uAtlas, vCell.xy + vec2(m.g, 1.0 - m.b) * vCell.zw); float shade = min(1.1, dot(base, vec3(0.3, 0.59, 0.11)) / 0.86); c = mix(c, a.rgb / max(a.a, 0.001) * shade, a.a); }
  finalColor = vec4(c * b.a, b.a); }`;
const v3 = (hx) => hexRgb(hx).map((x) => x / 255);
function getShader(team, kind, e, pat) {
  const sk = `${team}|${kind}|${e}|${pat}`, h = shaders.get(sk); if (h) return h.shader;
  const bk = `${kind}|${e}|beauty`, mk = `${kind}|${e}|mask|${pat}`, B = tex.get(bk), M = tex.get(mk), N = numTex[team]; if (!B || !M || !N) return null;
  const k = S.kits[team], u = (hx) => ({ value: v3(hx), type: 'vec3<f32>' });
  const shader = Shader.from({ gl: { vertex: VERT, fragment: FRAG }, resources: { uBeauty: B.texture.source, uMask: M.texture.source, uAtlas: N.texture.source, tint: { uP: u(k.primary), uS: u(k.secondary), uSh: u(k.shorts), uSo: u(k.socks), uG: u(k.gloves) } } });
  shaders.set(sk, { shader, deps: new Set([bk, mk]) }); return shader;
}
function invalidateTeamShaders(team) { for (const [sk, s] of [...shaders]) if (sk.startsWith(team + '|')) { s.shader.destroy(); shaders.delete(sk); } }

