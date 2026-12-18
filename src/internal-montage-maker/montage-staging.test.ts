// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { STAGE_CHUNK, STAGE_HEADROOM, STALE_STAGED_MS, cleanStaleStaged, hasRoomToStage, isStaged, releaseStaged, stageFile } from "./montage-staging";

// A tiny in-memory OPFS: directories of named files whose writable can be made to fail.
class Mem {
  files = new Map<string, { data: Uint8Array[]; modified: number }>();
  failWrite = false;
  dir: any = {
    getDirectoryHandle: async () => this.dir,
    getFileHandle: async (name: string) => {
      if (!this.files.has(name)) this.files.set(name, { data: [], modified: Date.now() });
      return {
        kind: "file",
        createWritable: async () => ({
          write: async (c: Uint8Array) => { if (this.failWrite) throw new DOMException("full", "QuotaExceededError"); this.files.get(name)!.data.push(new Uint8Array(c)); },
          close: async () => undefined,
          abort: async () => undefined,
        }),
        getFile: async () => { const f = this.files.get(name)!; return Object.assign(new File(f.data as BlobPart[], name), { lastModifiedOverride: f.modified }); },
      };
    },
    removeEntry: async (name: string) => { this.files.delete(name); },
    entries: async function* (this: Mem) { for (const [n, f] of this.files) yield [n, { kind: "file", getFile: async () => Object.defineProperty(new File([], n), "lastModified", { value: f.modified }) }]; }.bind(this),
  };
}

let mem: Mem;
let estimate: { quota?: number; usage?: number } | null = { quota: 10e9, usage: 0 };
beforeEach(() => {
  mem = new Mem();
  estimate = { quota: 10e9, usage: 0 };
  vi.stubGlobal("navigator", { storage: { getDirectory: async () => mem.dir, estimate: async () => estimate } });
});
afterEach(() => vi.unstubAllGlobals());

const big = (n: number, name = "match.mp4") => new File([new Uint8Array(n).fill(7)], name, { type: "video/mp4", lastModified: 99 });

describe("stageFile", () => {
  it("copies the video in 4 MiB slices into private storage and returns a File with the same name, type and bytes", async () => {
    const src = big(STAGE_CHUNK * 2 + 123);
    const sliceSizes: number[] = [];
    const orig = src.slice.bind(src);
    vi.spyOn(src, "slice").mockImplementation((s?: number, e?: number) => { sliceSizes.push((e ?? src.size) - (s ?? 0)); return orig(s, e); });
    const r = await stageFile(src);
    expect(r.staged).toBe(true);
    expect(r.file).not.toBe(src);
    expect(r.file).toMatchObject({ name: "match.mp4", type: "video/mp4", size: src.size, lastModified: 99 });
    expect(Math.max(...sliceSizes)).toBe(STAGE_CHUNK); // never the whole file at once
    expect(sliceSizes).toHaveLength(3);
    expect(mem.files.size).toBe(1);
    expect(isStaged(r.file)).toBe(true);
    expect(new Uint8Array(await r.file.arrayBuffer())[src.size - 1]).toBe(7);
  });

  it("keeps working from the private copy after the picked reference stops being readable", async () => {
    const src = big(1000);
    const r = await stageFile(src);
    vi.spyOn(src, "slice").mockImplementation(() => { throw new DOMException("The requested file could not be read", "NotReadableError"); });
    expect((await r.file.slice(0, 500).arrayBuffer()).byteLength).toBe(500);
  });

  it("throws the source read error (and leaves nothing behind) when the picked file is already unreadable", async () => {
    const src = big(5000);
    vi.spyOn(src, "slice").mockImplementation(() => ({ arrayBuffer: async () => { throw new DOMException("The requested file could not be read", "NotReadableError"); } }) as unknown as Blob);
    await expect(stageFile(src)).rejects.toMatchObject({ name: "SourceReadError" });
    expect(mem.files.size).toBe(0);
  });

  it("falls back to the picked reference, removing the partial copy, when storage fills up while writing", async () => {
    mem.failWrite = true;
    const src = big(5000);
    const r = await stageFile(src);
    expect(r).toMatchObject({ file: src, staged: false });
    expect(r.reason).toMatch(/could not be written/);
    expect(mem.files.size).toBe(0);
  });

  it("does not stage when there is not enough free storage, or no private storage at all", async () => {
    estimate = { quota: 1e9, usage: 1e9 - 100e6 };
    const src = big(50 * 1024 * 1024 + 1);
    expect(await stageFile(src)).toMatchObject({ file: src, staged: false });
    vi.stubGlobal("navigator", {});
    expect((await stageFile(src)).reason).toMatch(/not available/);
  });

  it("hasRoomToStage keeps headroom for the finished video, and tries when the browser does not say", () => {
    expect(hasRoomToStage(100, { quota: 100 + STAGE_HEADROOM, usage: 0 })).toBe(true);
    expect(hasRoomToStage(100, { quota: 99 + STAGE_HEADROOM, usage: 0 })).toBe(false);
    expect(hasRoomToStage(100, null)).toBe(true);
  });
});

describe("releaseStaged / cleanStaleStaged", () => {
  it("deletes the private copy behind a replaced or removed item, and ignores other files", async () => {
    const r = await stageFile(big(100));
    await releaseStaged(r.file);
    expect(mem.files.size).toBe(0);
    await expect(releaseStaged(big(10))).resolves.toBeUndefined();
  });

  it("removes copies older than six hours and keeps fresh ones (another open tab)", async () => {
    const fresh = await stageFile(big(10));
    expect(fresh.staged).toBe(true);
    mem.files.set("src-old", { data: [new Uint8Array(5)], modified: Date.now() - STALE_STAGED_MS - 1000 });
    expect(await cleanStaleStaged()).toBe(1);
    expect([...mem.files.keys()]).toHaveLength(1);
    expect(mem.files.has("src-old")).toBe(false);
  });
});
