// Scene analysis used to seed the ground grid and default marker sizes. This is plain image statistics (grass colour + horizon row):
// no model, no detection. Ported unchanged from the R4 benchmark (pipe.js: pitchModel / horizon / estimatePitch).
const hsv = (r: number, g: number, b: number): [number, number, number] => { r /= 255; g /= 255; b /= 255; const mx = Math.max(r, g, b), mn = Math.min(r, g, b), dl = mx - mn; let h = 0; if (dl) { if (mx === r) h = ((g - b) / dl) % 6; else if (mx === g) h = (b - r) / dl + 2; else h = (r - g) / dl + 4; h *= 60; if (h < 0) h += 360; } return [h, mx ? dl / mx : 0, mx]; };
const med = (a: number[]) => a.slice().sort((p, q) => p - q)[a.length >> 1];
interface PitchModel { mh: number; ms: number; mv: number; n: number; fallback?: boolean }
const TUNE = { sHi: 99, vHi: 1.6, vLo: 0.45 };
function pitchModel(d: Uint8ClampedArray, W: number, H: number): PitchModel { // learn the grass colour from genuinely green-ish, non-black pixels of the lower 70%
  const hs: number[] = [], ss: number[] = [], vs: number[] = [];
  for (let y = (H * 0.3) | 0; y < H; y += 3) for (let x = 0; x < W; x += 3) { const i = (y * W + x) * 4, [h, s, v] = hsv(d[i], d[i + 1], d[i + 2]); if (v > 0.12 && s > 0.2 && h > 60 && h < 170) { hs.push(h); ss.push(s); vs.push(v); } }
  if (hs.length > 200) return { mh: med(hs), ms: med(ss), mv: med(vs), n: hs.length };
  hs.length = ss.length = vs.length = 0; for (let y = (H * 0.8) | 0; y < H; y += 3) for (let x = 0; x < W; x += 3) { const i = (y * W + x) * 4, [h, s, v] = hsv(d[i], d[i + 1], d[i + 2]); hs.push(h); ss.push(s); vs.push(v); }
  return { mh: med(hs), ms: med(ss), mv: med(vs), n: 0, fallback: true };
}
const isGrass = (d: Uint8ClampedArray, i: number, P: PitchModel) => { const [h, s, v] = hsv(d[i], d[i + 1], d[i + 2]); const dh = Math.min(Math.abs(h - P.mh), 360 - Math.abs(h - P.mh)); return dh < 22 && s > P.ms * 0.55 && s < P.ms * TUNE.sHi && v > P.mv * TUNE.vLo && v < P.mv * TUNE.vHi; };
function horizon(d: Uint8ClampedArray, W: number, H: number, P: PitchModel) { const run: boolean[] = []; for (let y = 0; y < H; y += 2) { let g = 0, n = 0; for (let x = 0; x < W; x += 6) { if (isGrass(d, (y * W + x) * 4, P)) g++; n++; } run.push(g / n > 0.5); } for (let i = 0; i < run.length - 6; i++) if (run.slice(i, i + 6).every(Boolean)) return i * 2; return (H * 0.3) | 0; }
/** Cheap horizon + pitch estimate. y0 is the first grass row in work pixels. */
export function estimatePitch(work: HTMLCanvasElement) { const { width: W, height: H } = work, d = work.getContext("2d")!.getImageData(0, 0, W, H).data, P = pitchModel(d, W, H); return { y0: horizon(d, W, H, P), model: P }; }
