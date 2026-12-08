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
  | { status: "unsupported"; reason: "no-share" | "cannot-share-files" | "too-many"; message: string }
  | { status: "failed"; message: string; errorName: string; errorMessage: string };

/**
 * Conservative ceiling on files per native share. Chromium rejects larger shares (its documented limit is 10 files and
 * 50 MiB), so more than this is never attempted unless a diagnostic explicitly bypasses it. Whether this is the cause of
 * a given device's failure is confirmed only by the error captured in the ?perf=1 diagnostics.
 */
export const MAX_NATIVE_SHARE_FILES = 10;

function canShareSet(files: readonly File[]): boolean {
  if (typeof navigator === "undefined" || typeof navigator.canShare !== "function") return false;
  try {
    return navigator.canShare({ files: [...files] });
  } catch {
    return false;
  }
}

/** Whether a set could be offered to the native share sheet at all (feature-detected, within the file ceiling). */
export function canShareNatively(files: readonly File[]): boolean {
  return typeof navigator !== "undefined" && typeof navigator.share === "function" && files.length > 0 && files.length <= MAX_NATIVE_SHARE_FILES && canShareSet(files);
}

function isAbort(err: unknown): boolean {
  return typeof err === "object" && err !== null && (err as { name?: unknown }).name === "AbortError";
}

function describe(err: unknown): { errorName: string; errorMessage: string } {
  if (err instanceof Error) return { errorName: err.name || "Error", errorMessage: err.message };
  if (typeof err === "object" && err !== null) {
    const e = err as { name?: unknown; message?: unknown };
    return { errorName: typeof e.name === "string" ? e.name : "Unknown", errorMessage: typeof e.message === "string" ? e.message : "" };
  }
  return { errorName: "Unknown", errorMessage: String(err) };
}

/**
 * Shares the given files in one native share sheet. MUST be called directly from a tap handler:
 * navigator.share is invoked before any await. "shared" means the share sheet completed, not that any app
 * confirmed delivery. User cancellation is reported distinctly from a failure; failures carry the raw error
 * name and message for diagnostics (ordinary users are shown friendly wording instead).
 */
export function shareImageFiles(
  files: readonly File[],
  meta: { title?: string; text?: string } = {},
  opts: { bypassLimit?: boolean } = {},
): Promise<ShareFilesOutcome> {
  if (typeof navigator === "undefined" || typeof navigator.share !== "function") {
    return Promise.resolve({ status: "unsupported", reason: "no-share", message: "This browser can't open the share menu." });
  }
  if (!opts.bypassLimit && files.length > MAX_NATIVE_SHARE_FILES) {
    return Promise.resolve({ status: "unsupported", reason: "too-many", message: "Too many images for one share." });
  }
  if (!canShareSet(files)) {
    return Promise.resolve({ status: "unsupported", reason: "cannot-share-files", message: "This browser can't share these images directly." });
  }
  let pending: Promise<void>;
  try {
    pending = navigator.share({ files: [...files], title: meta.title, text: meta.text });
  } catch (err) {
    return Promise.resolve({ status: "failed", message: "Couldn't open the share menu.", ...describe(err) });
  }
  return pending.then(
    (): ShareFilesOutcome => ({ status: "shared", count: files.length }),
    (err: unknown): ShareFilesOutcome => (isAbort(err) ? { status: "cancelled" } : { status: "failed", message: "Couldn't open the share menu.", ...describe(err) }),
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
