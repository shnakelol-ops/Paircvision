const A0 = -110, A1 = 210, B0 = -170, B1 = 190, PPU = 4;
function pitchCanvas() {
  const c = document.createElement('canvas'); c.width = (A1 - A0) * PPU; c.height = (B1 - B0) * PPU; const g = c.getContext('2d'), X = (a) => (a - A0) * PPU, Y = (b) => (b - B0) * PPU;
  for (let i = -12; i < 14; i++) { g.fillStyle = (i & 1) ? '#637e46' : '#6e894e'; g.fillRect(0, Y(i * 16), c.width, 16 * PPU + 1); }
  const F2 = 34 * PPU, fade = (x0, y0, x1, y1, r) => { const gr = g.createLinearGradient(x0, y0, x1, y1); gr.addColorStop(0, 'rgba(19,34,29,1)'); gr.addColorStop(1, 'rgba(19,34,29,0)'); g.fillStyle = gr; g.fillRect(...r); };
  fade(0, 0, 0, F2 * 1.6, [0, 0, c.width, F2 * 1.6]); fade(0, 0, F2, 0, [0, 0, F2, c.height]); fade(c.width, 0, c.width - F2, 0, [c.width - F2, 0, F2, c.height]);
  g.strokeStyle = 'rgba(244,247,244,0.9)'; g.lineWidth = 0.65 * PPU; const Ln = (a0, b0, a1, b1) => { g.beginPath(); g.moveTo(X(a0), Y(b0)); g.lineTo(X(a1), Y(b1)); g.stroke(); };
  g.strokeRect(X(2), Y(2), 96 * PPU, 156 * PPU); for (const d of [13, 20, 45, 65]) for (const s of [-1, 1]) { const b = 80 + s * (78 - d * U_ALONG); Ln(2, b, 98, b); } Ln(2, 80, 98, 80);
  for (const s of [-1, 1]) { const bE = 80 + s * 78, dir = -s; const rect = (wM, dM) => { const w = wM * U_ACROSS, d = dM * U_ALONG; g.strokeRect(X(50 - w / 2), Y(dir < 0 ? bE - d : bE), w * PPU, d * PPU); }; rect(14, 4.5); rect(19, 13);
    g.beginPath(); const cb = 80 + s * (78 - 20 * U_ALONG), a0 = s > 0 ? Math.PI : 0; g.save(); g.translate(X(50), Y(cb)); g.scale(U_ACROSS, U_ALONG); g.arc(0, 0, 13 * PPU, a0, a0 + Math.PI); g.restore(); g.stroke(); }
  return c;
}
const pitchSrc = Texture.from(pitchCanvas()); tex.set('pitch', { texture: pitchSrc, w: pitchSrc.source.width, h: pitchSrc.source.height, mip: false, last: Infinity, kind: 'pitch' });
const MARG = [1, 0.8, 0.6, 0.45, 0.3, 0.15], pitchTexByM = MARG.map((m) => { const a0 = -m * (0 - A0), a1 = 100 + m * (A1 - 100), b0 = -m * (0 - B0), b1 = 160 + m * (B1 - 160); const sx = (A1 - A0), sy = (B1 - B0), W = pitchSrc.source.width, H = pitchSrc.source.height;
  return { m, a0, a1, b0, b1, texture: new Texture({ source: pitchSrc.source, frame: new Rectangle((a0 - A0) / sx * W, (b0 - B0) / sy * H, (a1 - a0) / sx * W, (b1 - b0) / sy * H) }) }; });
const pitchMesh = new PerspectiveMesh({ texture: pitchTexByM[0].texture, verticesX: 24, verticesY: 24 }); pitchLayer.addChild(pitchMesh);
