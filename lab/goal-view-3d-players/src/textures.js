import * as THREE from 'three';

const cv = (w, h) => { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; };
const tex = (c, opts = {}) => { const t = new THREE.CanvasTexture(c); t.colorSpace = opts.linear ? THREE.NoColorSpace : THREE.SRGBColorSpace; t.anisotropy = 8; t.generateMipmaps = true; t.minFilter = THREE.LinearMipmapLinearFilter; Object.assign(t, opts.t || {}); t.bytes = c.width * c.height * 4 * 4 / 3; return t; };

/** Number atlas, 4×4 cells (1..15 + spare). Cell aspect matches the 0.215×0.27 m jersey patch. */
export function numberAtlas(kit, cellW) {
  const cellH = Math.round(cellW * 1.256), c = cv(cellW * 4, cellH * 4), g = c.getContext('2d');
  g.textAlign = 'center'; g.textBaseline = 'middle';
  for (let n = 1; n <= 16; n++) {
    const col = (n - 1) % 4, row = Math.floor((n - 1) / 4), cx = col * cellW + cellW / 2, cy = row * cellH + cellH / 2;
    const label = String(n);
    let fs = cellH * 0.78; g.font = `900 ${fs}px "Barlow Condensed","Arial Narrow",Impact,Arial,sans-serif`;
    const wmax = cellW * 0.92; const w = g.measureText(label).width; if (w > wmax) { fs *= wmax / w; g.font = `900 ${fs}px "Barlow Condensed","Arial Narrow",Impact,Arial,sans-serif`; }
    g.lineJoin = 'round'; g.lineWidth = Math.max(2, cellW * 0.035); g.strokeStyle = kit.numberOutline; g.strokeText(label, cx, cy + fs * 0.03);
    g.fillStyle = kit.numberColor; g.fillText(label, cx, cy + fs * 0.03);
  }
  const t = tex(c); t.cellW = cellW; t.cellH = cellH; return t;
}

/** Team jersey body texture (u: around, v: hem→neck). Shared by all 15 players of a team. */
export function jerseyTexture(kit, W, H, detail) {
  const c = cv(W, H), g = c.getContext('2d');
  g.fillStyle = kit.primary; g.fillRect(0, 0, W, H);
  const y = (v) => (1 - v) * H;
  if (kit.pattern === 'band') { g.fillStyle = kit.secondary; g.fillRect(0, y(0.62), W, y(0.50) - y(0.62)); }
  if (kit.pattern === 'hoops') { g.fillStyle = kit.secondary; for (let i = 0; i < 4; i++) g.fillRect(0, y(0.9 - i * .24), W, H * .12); }
  // hem trim
  g.fillStyle = kit.secondary; g.globalAlpha = kit.pattern === 'plain' ? 0 : 1; g.fillRect(0, y(0.035), W, H * 0.035); g.globalAlpha = 1;
  // soft side-panel shading (side seams at u=0/1 and u=0.5)
  for (const u of [0, 0.5, 1]) { const gr = g.createLinearGradient((u - 0.07) * W, 0, (u + 0.07) * W, 0); gr.addColorStop(0, 'rgba(0,0,0,0)'); gr.addColorStop(0.5, 'rgba(0,0,0,0.10)'); gr.addColorStop(1, 'rgba(0,0,0,0)'); g.fillStyle = gr; g.fillRect((u - 0.07) * W, 0, 0.14 * W, H); }
  // vertical lighting falloff toward the hem (gives garment depth)
  const vg = g.createLinearGradient(0, 0, 0, H); vg.addColorStop(0, 'rgba(255,255,255,0.05)'); vg.addColorStop(1, 'rgba(0,0,0,0.10)'); g.fillStyle = vg; g.fillRect(0, 0, W, H);
  if (detail) { // knit / mesh weave
    g.globalAlpha = 0.07; g.fillStyle = '#000';
    const step = Math.max(3, Math.round(W / 420));
    for (let yy = 0; yy < H; yy += step) for (let xx = (yy / step) % 2 ? step / 2 : 0; xx < W; xx += step) g.fillRect(xx, yy, step * .55, step * .55);
    g.globalAlpha = 1;
  }
  return tex(c);
}

export function weaveBump() {
  const c = cv(128, 128), g = c.getContext('2d');
  g.fillStyle = '#808080'; g.fillRect(0, 0, 128, 128);
  for (let y = 0; y < 128; y += 4) for (let x = 0; x < 128; x += 4) { const o = ((x + y) / 4) % 2; g.fillStyle = o ? '#c0c0c0' : '#505050'; g.fillRect(x, y, 3, 3); }
  const t = tex(c, { linear: true, t: { wrapS: THREE.RepeatWrapping, wrapT: THREE.RepeatWrapping } }); t.repeat.set(40, 60); return t;
}

export function blobTexture() {
  const c = cv(128, 128), g = c.getContext('2d');
  const gr = g.createRadialGradient(64, 64, 4, 64, 64, 62);
  gr.addColorStop(0, 'rgba(0,0,0,0.62)'); gr.addColorStop(0.55, 'rgba(0,0,0,0.34)'); gr.addColorStop(1, 'rgba(0,0,0,0)');
  g.fillStyle = gr; g.fillRect(0, 0, 128, 128);
  return tex(c);
}

export function noiseBump(size = 256, rep = [90, 60]) {
  const c = cv(size, size), g = c.getContext('2d'), d = g.createImageData(size, size);
  let s = 12345; const r = () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296);
  for (let i = 0; i < size * size; i++) { const v = 110 + r() * 70; d.data[i * 4] = d.data[i * 4 + 1] = d.data[i * 4 + 2] = v; d.data[i * 4 + 3] = 255; }
  g.putImageData(d, 0, 0);
  const t = tex(c, { linear: true, t: { wrapS: THREE.RepeatWrapping, wrapT: THREE.RepeatWrapping } }); t.repeat.set(rep[0], rep[1]); return t;
}
