// ---------------------------------------------------------------- counters + texture manager (lazy load, LRU-ish release)
const C = { created: 0, disposed: 0, loads: 0, loadMs: [], bytesLoaded: 0 };
const tex = new Map(); // key -> {texture, w, h, mip, last, kind}
const pending = new Map();
let dirty = true, loadingCount = 0;
const estBytes = (t) => t.w * t.h * 4 * (t.mip ? 4 / 3 : 1);
function atlasFile(kind, e, role, pat) { return role === 'beauty' ? `data/${kind}_e${e}_beauty.webp` : `data/${kind}_e${e}_mask_${pat}.png`; }
function getTex(kind, e, role, pat, now) {
  const key = role === 'beauty' ? `${kind}|${e}|beauty` : `${kind}|${e}|mask|${pat}`, t = tex.get(key);
  if (t) { t.last = now; return t; }
  if (!pending.has(key)) {
    loadingCount++; const t0 = performance.now(); const img = new Image(); img.decoding = 'async';
    const pr = new Promise((res, rej) => { img.onload = res; img.onerror = () => rej(new Error('load ' + key)); }).then(async () => {
      try { await img.decode(); } catch (e) {}
      const texture = Texture.from(img), mip = role === 'beauty';
      if (mip) { texture.source.autoGenerateMipmaps = true; texture.source.style.mipmapFilter = 'linear'; texture.source.style.scaleMode = 'linear'; } else { texture.source.style.scaleMode = 'nearest'; texture.source.autoGenerateMipmaps = false; }
      tex.set(key, { texture, w: img.naturalWidth, h: img.naturalHeight, mip, last: performance.now(), kind: 'atlas' }); C.created++; C.loads++; C.loadMs.push(performance.now() - t0);
    }).catch((e) => log.errors.push(String(e))).finally(() => { pending.delete(key); loadingCount--; dirty = true; });
    pending.set(key, pr); img.src = atlasFile(kind, e, role, pat);
  }
  return null;
}
const shaders = new Map(); // key -> {shader, deps:Set<texKey>}
function disposeTexKey(key) {
  const t = tex.get(key); if (!t) return; for (const [sk, s] of shaders) if (s.deps.has(key)) { s.shader.destroy(); shaders.delete(sk); }
  t.texture.destroy(true); tex.delete(key); C.disposed++;
}
function releaseUnused(maxAgeMs) { const now = performance.now(); let n = 0; for (const [k, t] of [...tex]) if (t.kind === 'atlas' && now - t.last > maxAgeMs) { disposeTexKey(k); n++; } if (n) refreshDiag(); return n; }
