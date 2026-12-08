/**
 * multiImageShare.ts
 *
 * Multi-image counterparts to imageShare.ts for the Match Analysis Pack: share several PNGs in one
 * native share sheet (Android, where supported), plan smaller groups when the platform refuses the
 * whole set, and a sequential download-all fallback. Feature-detected, never assumed:
 *   - navigator.canShare({ files }) is checked on the exact set before navigator.share is called;
 *   - shareImageFiles() calls navigator.share synchronously (no await before it), so it stays inside
 *     the tap's user activation;
 *   - download-all starts one download per file with a short delay. Browsers may still block some of
 *     them (the caller must say so and offer per-file Save); this module never claims otherwise.
 */

import { saveImageFile } from "./imageShare";

export type ShareFilesOutcome =
  | { status: "shared"; count: number }
  | { status: "cancelled" }
  | { status: "unsupported"; message: string }
  | { status: "failed"; message: string };

function canShareSet(files: readonly File[]): boolean {
  if (typeof navigator === "undefined" || typeof navigator.canShare !== "function") return false;
  try {
    return navigator.canShare({ files: [...files] });
  } catch {
    return false;
  }
}

/** Sizes tried, largest first, when the whole set cannot be shared in one go. */
const FALLBACK_GROUP_SIZES = [8, 5, 3, 2, 1] as const;

/** Splits files into the largest groups the platform accepts; null when it accepts none (or cannot share files). */
export function planShareGroups(files: readonly File[], canShare: (set: readonly File[]) => boolean = canShareSet): File[][] | null {
  if (files.length === 0) return null;
  const sizes = [files.length, ...FALLBACK_GROUP_SIZES.filter((n) => n < files.length)];
  for (const size of sizes) {
    if (canShare(files.slice(0, size))) {
      const groups: File[][] = [];
      for (let i = 0; i < files.length; i += size) groups.push(files.slice(i, i + size));
      return groups;
    }
  }
  return null;
}

/** Fixed-size groups (used for the explicit "share in smaller groups" retry). */
export function chunkFiles(files: readonly File[], size: number): File[][] {
  const groups: File[][] = [];
  for (let i = 0; i < files.length; i += size) groups.push(files.slice(i, i + size));
  return groups;
}

function isAbort(err: unknown): boolean {
  return typeof err === "object" && err !== null && (err as { name?: unknown }).name === "AbortError";
}

/**
 * Shares the given files in one native share sheet. MUST be called directly from a tap handler:
 * navigator.share is invoked before any await.
 */
export function shareImageFiles(files: readonly File[], meta: { title?: string; text?: string } = {}): Promise<ShareFilesOutcome> {
  if (typeof navigator === "undefined" || typeof navigator.share !== "function" || !canShareSet(files)) {
    return Promise.resolve({ status: "unsupported", message: "This browser can't share these images directly." });
  }
  let pending: Promise<void>;
  try {
    pending = navigator.share({ files: [...files], title: meta.title, text: meta.text });
  } catch {
    return Promise.resolve({ status: "failed", message: "Couldn't open the share sheet." });
  }
  return pending.then(
    (): ShareFilesOutcome => ({ status: "shared", count: files.length }),
    (err: unknown): ShareFilesOutcome => (isAbort(err) ? { status: "cancelled" } : { status: "failed", message: "Couldn't open the share sheet." }),
  );
}

export type DownloadAllResult = { attempted: number; failed: string[] };

/** Starts one download per file, spaced by delayMs. Reports what was attempted; cannot know whether the browser blocked any. */
export async function downloadAllFiles(
  files: readonly File[],
  opts: { delayMs?: number; save?: typeof saveImageFile; wait?: (ms: number) => Promise<void>; isCancelled?: () => boolean } = {},
): Promise<DownloadAllResult> {
  const delayMs = opts.delayMs ?? 600;
  const save = opts.save ?? saveImageFile;
  const wait = opts.wait ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  const failed: string[] = [];
  let attempted = 0;
  for (let i = 0; i < files.length; i++) {
    if (opts.isCancelled?.()) break;
    attempted++;
    const out = await save(files[i]);
    if (out.status !== "saved") failed.push(files[i].name);
    if (i < files.length - 1) await wait(delayMs);
  }
  return { attempted, failed };
}
