// Tactical Player — baked sprite atlases: manifest, lazy texture loading, LRU release, disposal.
import { Texture } from "pixi.js";

export type AtlasFrame = [x: number, y: number, w: number, h: number, ox: number, oy: number];
export type AtlasInfo = { w: number; h: number; frames: AtlasFrame[] };
export type SpriteManifest = {
  frame: number; ppm: number; ax: number; ay: number; elevs: number[];
  atlases: Record<string, AtlasInfo>;
};
export type AtlasKind = "out" | "gk";

export const tacticalPlayerAssetUrl = (file: string): string => `${import.meta.env.BASE_URL}tactical-player/${file}`;

export async function loadSpriteManifest(fetchFn: typeof fetch = fetch): Promise<SpriteManifest> {
  const res = await fetchFn(tacticalPlayerAssetUrl("manifest.json"));
  if (!res.ok) throw new Error(`tactical-player manifest ${res.status}`);
  return (await res.json()) as SpriteManifest;
}

const beautyFile = (kind: AtlasKind, e: number) => `${kind}_e${e}_beauty.webp`;
const maskFile = (kind: AtlasKind, e: number, pat: string) => `${kind}_e${e}_mask_${pat}.png`;
export const beautyKey = (kind: AtlasKind, e: number) => `${kind}|${e}|beauty`;
export const maskKey = (kind: AtlasKind, e: number, pat: string) => `${kind}|${e}|mask|${pat}`;

type Entry = { texture: Texture; last: number };

/** Lazy atlas textures. Everything it creates is destroyed by dispose(); idle atlases are released after maxIdleMs. */
export class AtlasTextureManager {
  private readonly tex = new Map<string, Entry>();
  private readonly pending = new Set<string>();
  private disposed = false;
  onLoaded: (() => void) | null = null;
  readonly errors: string[] = [];
  created = 0;
  destroyed = 0;

  get size(): number { return this.tex.size; }

  /** Returns the texture if loaded (touching it), else starts loading and returns null. */
  get(key: string, file: string, mip: boolean, now: number): Texture | null {
    const hit = this.tex.get(key);
    if (hit) { hit.last = now; return hit.texture; }
    if (!this.pending.has(key) && !this.disposed) this.load(key, file, mip);
    return null;
  }
  peek(key: string, now: number): Texture | null {
    const hit = this.tex.get(key);
    if (hit) hit.last = now;
    return hit ? hit.texture : null;
  }
  getBeauty(kind: AtlasKind, e: number, now: number): Texture | null { return this.get(beautyKey(kind, e), beautyFile(kind, e), true, now); }
  getMask(kind: AtlasKind, e: number, pat: string, now: number): Texture | null { return this.get(maskKey(kind, e, pat), maskFile(kind, e, pat), false, now); }

  private load(key: string, file: string, mip: boolean): void {
    this.pending.add(key);
    const img = new Image();
    img.decoding = "async";
    img.onload = async () => {
      try { await img.decode(); } catch { /* decode() may reject for already-decoded images */ }
      this.pending.delete(key);
      if (this.disposed) return;
      const texture = Texture.from(img);
      if (mip) {
        texture.source.autoGenerateMipmaps = true;
        texture.source.style.mipmapFilter = "linear";
        texture.source.style.scaleMode = "linear";
      } else {
        texture.source.autoGenerateMipmaps = false;
        texture.source.style.scaleMode = "nearest";
      }
      this.tex.set(key, { texture, last: performance.now() });
      this.created++;
      this.onLoaded?.();
    };
    img.onerror = () => { this.pending.delete(key); this.errors.push(`load ${key}`); };
    img.src = tacticalPlayerAssetUrl(file);
  }

  /** Destroy atlases not touched for maxIdleMs; returns their keys so dependants (shaders) can be dropped. */
  releaseIdle(now: number, maxIdleMs: number, keep: ReadonlySet<string>): string[] {
    const out: string[] = [];
    for (const [k, v] of [...this.tex]) {
      if (keep.has(k) || now - v.last <= maxIdleMs) continue;
      v.texture.destroy(true);
      this.tex.delete(k);
      this.destroyed++;
      out.push(k);
    }
    return out;
  }

  dispose(): void {
    this.disposed = true;
    for (const v of this.tex.values()) { v.texture.destroy(true); this.destroyed++; }
    this.tex.clear();
  }
}
