/**
 * Private OPFS staging for gallery videos.
 *
 * A File from the phone's picker is a live reference to the gallery entry. If Android touches that entry after
 * it was picked, Chrome refuses every later read ("NotReadableError: The requested file could not be read").
 * Videos are too large to hold in memory, so right after picking, the bytes are copied in short slices
 * (4 MiB at a time, never the whole file in RAM) into this page's own storage, which Android cannot change.
 * If staging is not possible (no OPFS, not enough free space) the original reference is used, as before.
 */
import { readFileRange } from "../internal-match-clipper/file-source";
import { hasOpfs } from "./montage-storage";

export const SOURCES_DIR = "paircvision-montage-maker-sources";
export const STAGE_CHUNK = 4 * 1024 * 1024;
/** Free space that must remain after staging (room for the finished MP4 and the browser). */
export const STAGE_HEADROOM = 300 * 1024 * 1024;
/** Leftovers from a closed page older than this are deleted when the screen opens. */
export const STALE_STAGED_MS = 6 * 60 * 60 * 1000;

type DirHandle = FileSystemDirectoryHandle & { entries?: () => AsyncIterableIterator<[string, FileSystemHandle]> };

const stagedNames = new WeakMap<Blob, string>();
let counter = 0;

async function sourcesDir(): Promise<DirHandle> {
  const root = await navigator.storage.getDirectory();
  return (await root.getDirectoryHandle(SOURCES_DIR, { create: true })) as DirHandle;
}

export interface StageResult {
  file: File;
  staged: boolean;
  /** Why the original reference is still in use, when it is. */
  reason?: string;
}

export function hasRoomToStage(size: number, estimate: { quota?: number; usage?: number } | null): boolean {
  if (!estimate || typeof estimate.quota !== "number") return true; // unknown: try, and fall back if the write fails
  return estimate.quota - (estimate.usage ?? 0) >= size + STAGE_HEADROOM;
}

/** Copies `file` into private storage. A read failure while copying is thrown (the file is unreadable already). */
export async function stageFile(file: File): Promise<StageResult> {
  if (!hasOpfs()) return { file, staged: false, reason: "private storage is not available" };
  const estimate = await navigator.storage.estimate?.().catch(() => null);
  if (!hasRoomToStage(file.size, estimate ?? null)) return { file, staged: false, reason: "not enough free storage to keep a private copy" };
  let dir: DirHandle;
  let handle: FileSystemFileHandle;
  let writable: FileSystemWritableFileStream;
  const name = `src-${Date.now()}-${counter++}`;
  try {
    dir = await sourcesDir();
    handle = await dir.getFileHandle(name, { create: true });
    writable = await handle.createWritable();
  } catch (err) {
    return { file, staged: false, reason: `private storage could not be opened (${(err as Error)?.name ?? "error"})` };
  }
  try {
    for (let at = 0; at < file.size; at += STAGE_CHUNK) {
      await writable.write((await readFileRange(file, at, Math.min(file.size, at + STAGE_CHUNK))) as unknown as ArrayBuffer);
    }
    await writable.close();
  } catch (err) {
    await writable.abort().catch(() => undefined);
    await dir.removeEntry(name).catch(() => undefined);
    // A source that cannot be read is the user's problem to fix; a full disk is not: keep the original reference.
    if ((err as { name?: string })?.name === "SourceReadError") throw err;
    return { file, staged: false, reason: `the private copy could not be written (${(err as Error)?.name ?? "error"})` };
  }
  const stored = await handle.getFile();
  const copy = new File([stored], file.name, { type: file.type, lastModified: file.lastModified });
  stagedNames.set(copy, name);
  return { file: copy, staged: true };
}

export function isStaged(file: Blob): boolean {
  return stagedNames.has(file);
}

/** Deletes the private copy behind `file` (no-op for anything that was not staged). */
export async function releaseStaged(file: Blob): Promise<void> {
  const name = stagedNames.get(file);
  if (!name || !hasOpfs()) return;
  stagedNames.delete(file);
  try {
    await (await sourcesDir()).removeEntry(name);
  } catch {
    /* already gone */
  }
}

/** Removes copies left by pages that were closed without finishing. Fresh files (another open tab) are kept. */
export async function cleanStaleStaged(now = Date.now()): Promise<number> {
  if (!hasOpfs()) return 0;
  let removed = 0;
  try {
    const dir = await sourcesDir();
    if (!dir.entries) return 0;
    const stale: string[] = [];
    for await (const [name, h] of dir.entries()) {
      if (h.kind !== "file") continue;
      const f = await (h as FileSystemFileHandle).getFile().catch(() => null);
      if (!f || now - f.lastModified > STALE_STAGED_MS) stale.push(name);
    }
    for (const name of stale) {
      await dir.removeEntry(name).catch(() => undefined);
      removed++;
    }
  } catch {
    /* nothing to clean */
  }
  return removed;
}
