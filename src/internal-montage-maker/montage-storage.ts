// Montage Maker scratch storage: finished MP4s are streamed into their own OPFS
// directory (never Montage's or Match Clipper's), so long montages never sit
// in memory whole. Only the latest export is kept; leftovers are deleted when
// the screen opens. Same pattern as internal-match-montage/export-storage.ts.

export const MAKER_EXPORT_DIR = "paircvision-montage-maker-exports";
export const MAKER_RUN_KEY = "paircvision_internal_montage_maker_run_v1";

type DirHandle = FileSystemDirectoryHandle & {
  entries?: () => AsyncIterableIterator<[string, FileSystemHandle]>;
};

export function hasOpfs(): boolean {
  return typeof navigator !== "undefined" && typeof navigator.storage?.getDirectory === "function";
}

export async function makerDir(): Promise<DirHandle> {
  const root = await navigator.storage.getDirectory();
  return (await root.getDirectoryHandle(MAKER_EXPORT_DIR, { create: true })) as DirHandle;
}

export async function removeMakerFile(name: string): Promise<void> {
  try {
    await (await makerDir()).removeEntry(name);
  } catch {
    /* already gone */
  }
}

/** Deletes every export file except `keep`. Returns how many were removed. */
export async function cleanMakerFiles(keep: string | null = null): Promise<number> {
  if (!hasOpfs()) return 0;
  let removed = 0;
  try {
    const dir = await makerDir();
    if (!dir.entries) return 0;
    const names: string[] = [];
    for await (const [name, handle] of dir.entries()) if (handle.kind === "file" && name !== keep) names.push(name);
    for (const name of names) {
      await removeMakerFile(name);
      removed++;
    }
  } catch {
    /* storage unavailable: nothing to clean */
  }
  return removed;
}

export function markRunStarted(): void {
  try {
    window.localStorage.setItem(MAKER_RUN_KEY, String(Date.now()));
  } catch {
    /* best effort */
  }
}

export function markRunEnded(): void {
  try {
    window.localStorage.removeItem(MAKER_RUN_KEY);
  } catch {
    /* best effort */
  }
}

/** Start time of a render that was still running when the page closed (the phone stopped it), else null. */
export function takeInterruptedRun(): number | null {
  try {
    const raw = window.localStorage.getItem(MAKER_RUN_KEY);
    if (raw === null) return null;
    window.localStorage.removeItem(MAKER_RUN_KEY);
    const t = Number(raw);
    return Number.isFinite(t) ? t : null;
  } catch {
    return null;
  }
}
