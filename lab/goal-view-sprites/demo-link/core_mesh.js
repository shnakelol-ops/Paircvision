// ---------------------------------------------------------------- player meshes
function makePlayerMesh() {
  const data = new Float32Array(4 * 14), buffer = new Buffer({ data, usage: BufferUsage.VERTEX | BufferUsage.COPY_DST }), st = 56;
  const geometry = new Geometry({ attributes: { aPosition: { buffer, format: 'float32x2', stride: st, offset: 0 }, aUV: { buffer, format: 'float32x2', stride: st, offset: 8 }, aSkin: { buffer, format: 'float32x3', stride: st, offset: 16 }, aHair: { buffer, format: 'float32x3', stride: st, offset: 28 }, aCell: { buffer, format: 'float32x4', stride: st, offset: 40 } }, indexBuffer: [0, 1, 2, 0, 2, 3] });
  const mesh = new Mesh({ geometry, shader: Shader.from({ gl: { vertex: VERT, fragment: FRAG }, resources: {} }) }); mesh._d = data; mesh._b = buffer; mesh.visible = false; return mesh;
}
roster.forEach((p) => { p.mesh = makePlayerMesh(); playersLayer.addChild(p.mesh); });
// the placeholder shaders above are replaced before first draw; create a harmless one lazily instead
function writeQuad(mesh, left, top, w, h, fr, at, p, cellN) {
  const d = mesh._d, W = at.w, H = at.h, u0 = fr[0] / W, v0 = fr[1] / H, u1 = (fr[0] + fr[2]) / W, v1 = (fr[1] + fr[3]) / H, nt = numTex[p.team], n = cellN - 1;
  const cell = [(n % 4) * nt.cw / nt.w, Math.floor(n / 4) * nt.ch / nt.h, nt.cw / nt.w, nt.ch / nt.h], sk = p.skin, hr = p.hair;
  const P = [[left, top, u0, v0], [left + w, top, u1, v0], [left + w, top + h, u1, v1], [left, top + h, u0, v1]];
  for (let i = 0; i < 4; i++) { const o = i * 14; d[o] = P[i][0]; d[o + 1] = P[i][1]; d[o + 2] = P[i][2]; d[o + 3] = P[i][3]; d[o + 4] = sk[0] / 255; d[o + 5] = sk[1] / 255; d[o + 6] = sk[2] / 255; d[o + 7] = hr[0] / 255; d[o + 8] = hr[1] / 255; d[o + 9] = hr[2] / 255; d[o + 10] = cell[0]; d[o + 11] = cell[1]; d[o + 12] = cell[2]; d[o + 13] = cell[3]; }
  mesh._b.update();
}
/** Choose frame + shader for a player facing (fa,fb) seen with the given yaw/ground-scale ratio, place the quad. Returns {ok, spriteH, elev}. */
function placePlayer(mesh, p, foot, pxPerM, ratio, yawRad, scale, now, usedKeys) {
  const cY = Math.cos(yawRad), sY = Math.sin(yawRad), fr = p.fa * cY + p.fb * sY, ft = -p.fa * sY + p.fb * cY, phi = ((Math.atan2(fr, ft) * 180 / Math.PI) + 360) % 360, yi = Math.round(phi / 22.5) % 16;
  const E = Math.asin(Math.min(1, ratio)) * 180 / Math.PI, order = [...ELEVS.keys()].sort((a, b) => Math.abs(ELEVS[a] - E) - Math.abs(ELEVS[b] - E));
  const kind = p.gk ? 'gk' : 'out', pat = p.gk ? 'plain' : S.kits[p.team].pattern;
  let chosen = -1, shader = null;
  for (let r = 0; r < order.length; r++) { const e = order[r]; const bk = `${kind}|${e}|beauty`, mk = `${kind}|${e}|mask|${pat}`; const b = r === 0 ? getTex(kind, e, 'beauty', null, now) : tex.get(bk), m = r === 0 ? getTex(kind, e, 'mask', pat, now) : tex.get(mk); if (b && m && numTex[p.team]) { if (r) { b.last = m.last = now; } shader = getShader(p.team, kind, e, pat); if (shader) { chosen = e; break; } } }
  if (chosen < 0) { mesh.visible = false; return { ok: false }; }
  const at = manifest.atlases[`${kind}_e${chosen}`], fr_ = at.frames[yi], s = (pxPerM / PPM) * scale;
  const left = foot.x + (fr_[4] - AX * F) * s, top = foot.y + (fr_[5] - AY * F) * s;
  writeQuad(mesh, left, top, fr_[2] * s, fr_[3] * s, fr_, at, p, p.n); mesh.shader = shader; mesh.visible = true;
  usedKeys.add(`${kind}|${chosen}|beauty`); usedKeys.add(`${kind}|${chosen}|mask|${pat}`); return { ok: true, yi, spriteH: 1.8 * PPM * Math.cos(ELEVS[chosen] * Math.PI / 180) * s, elev: ELEVS[chosen], wantElev: ELEVS[order[0]] };
}

