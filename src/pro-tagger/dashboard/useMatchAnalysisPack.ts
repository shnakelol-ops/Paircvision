/**
 * useMatchAnalysisPack — controller for the Match Analysis Pack inside the Match Analysis viewer.
 *
 * A run is locked to the scope and bundle it was started for: its jobs are built once, at the tap, from the
 * viewer's own analysisPageJob(), so later changes of scope or page can never mix graphics. Generation is
 * sequential and on demand and only covers the requested bundle; the viewer's cache is read and filled, never
 * replaced. Bundles are just lists of existing graphics (see buildPackPlan), so other bundles can be added later
 * without touching this controller.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import { saveImageFile } from "../../features/shared/imageShare";
import { downloadAllFiles, shareImageFiles } from "../../features/shared/multiImageShare";
import type { DashboardPeriod } from "./htFtDashboardView";
import { buildPackPlan, packCounts, runPackPreparation, type PackBundle, type PackEntry, type PackItem, type PackJob } from "./matchAnalysisPack";
import { perfEnabled, perfHeapNote, perfNow, perfRecord } from "./matchAnalysisPerf";

export type PackPhase = "preparing" | "ready" | "incomplete" | "cancelled";

export type PackRun = {
  id: number;
  scope: DashboardPeriod;
  bundle: PackBundle;
  entries: PackEntry[];
  phase: PackPhase;
  cancelling: boolean;
  cold: boolean;
  totalMs: number | null;
};

export type PackNotice = { kind: "info" | "error" | "ok"; text: string } | null;

type Options = {
  source: { homeTeamName: string; awayTeamName: string; sport: Parameters<typeof buildPackPlan>[0]["sport"] };
  scope: DashboardPeriod;
  makeJob: (item: PackItem) => PackJob;
  cacheGet: (key: string) => File | undefined;
  cachePut: (key: string, file: File) => File;
  shareTitle: (scope: DashboardPeriod, bundle: PackBundle) => string;
};

export function useMatchAnalysisPack({ source, scope, makeJob, cacheGet, cachePut, shareTitle }: Options) {
  const [run, setRun] = useState<PackRun | null>(null);
  const [notice, setNotice] = useState<PackNotice>(null);
  /** Set only when native sharing failed or is unavailable: reveals the download fallback. */
  const [shareFallback, setShareFallback] = useState(false);
  /** Files whose download could not be started: the only time per-image Save is offered. */
  const [failedDownloads, setFailedDownloads] = useState<File[]>([]);
  const runRef = useRef<PackRun | null>(null);
  const jobsRef = useRef<PackJob[]>([]);
  const busyRef = useRef(false);
  const cancelRef = useRef(false);
  const disposedRef = useRef(false);
  const nextId = useRef(1);

  useEffect(() => {
    disposedRef.current = false;
    return () => {
      disposedRef.current = true;
      cancelRef.current = true;
    };
  }, []);

  const commit = useCallback((next: PackRun | null) => {
    runRef.current = next;
    if (!disposedRef.current) setRun(next);
  }, []);

  /** Starts (or resumes / retries) preparation of one bundle for the selected scope. Ignored while one is running. */
  const prepare = useCallback(
    async (bundle: PackBundle) => {
      if (busyRef.current || disposedRef.current) return;
      let current = runRef.current;
      if (!current || current.scope !== scope || current.bundle !== bundle) {
        const plan = buildPackPlan(source, scope, bundle);
        const jobs = plan.map(makeJob);
        jobsRef.current = jobs;
        const entries: PackEntry[] = plan.map((item, i) => ({ item, key: jobs[i].key, filename: jobs[i].filename, status: "pending" }));
        const cold = !jobs.some((j) => cacheGet(j.key));
        current = { id: nextId.current++, scope, bundle, entries, phase: "preparing", cancelling: false, cold, totalMs: null };
        perfRecord(`pack: start (${bundle}, ${scope}, ${entries.length} images, ${cold ? "cold cache" : "warm/partial cache"})`, undefined, perfHeapNote());
      } else {
        perfRecord(`pack: resume/retry (${bundle}, ${scope})`, undefined, perfHeapNote());
      }
      const id = current.id;
      busyRef.current = true;
      cancelRef.current = false;
      setNotice(null);
      setShareFallback(false);
      setFailedDownloads([]);
      commit({ ...current, phase: "preparing", cancelling: false });
      const t0 = perfNow();
      const entries = runRef.current!.entries.map((e) => ({ ...e }));
      let result: "done" | "cancelled" = "done";
      try {
        result = await runPackPreparation(entries, jobsRef.current, {
          get: cacheGet,
          put: cachePut,
          isCancelled: () => cancelRef.current,
          isDisposed: () => disposedRef.current,
          onUpdate: (list) => {
            if (disposedRef.current || runRef.current?.id !== id) return;
            commit({ ...runRef.current!, entries: [...list] });
          },
          onEntryDone: (e, i, n) =>
            perfRecord(`pack image ${i + 1}/${n}: ${e.filename}`, e.ms, `${e.status === "ready" ? (e.fromCache ? "from cache" : "generated") : `FAILED: ${e.error ?? ""}`} · ${perfHeapNote()}`),
        });
      } finally {
        busyRef.current = false;
      }
      if (disposedRef.current || runRef.current?.id !== id) return;
      const counts = packCounts(entries);
      const phase: PackPhase = result === "cancelled" ? "cancelled" : counts.failed > 0 ? "incomplete" : "ready";
      const totalMs = Math.round((perfNow() - t0) * 10) / 10;
      perfRecord(`pack: ${phase.toUpperCase()} (${bundle}) — ${counts.ready}/${counts.total} ready, ${counts.failed} failed`, totalMs, perfHeapNote());
      commit({ ...runRef.current!, entries, phase, cancelling: false, totalMs });
    },
    [scope, source, makeJob, cacheGet, cachePut, commit],
  );

  const cancel = useCallback(() => {
    if (!busyRef.current) return;
    cancelRef.current = true;
    if (runRef.current) commit({ ...runRef.current, cancelling: true });
  }, [commit]);

  /** Back to the choice screen (not while preparing). Generated graphics stay in the viewer cache. */
  const reset = useCallback(() => {
    if (busyRef.current) return;
    setNotice(null);
    setShareFallback(false);
    setFailedDownloads([]);
    commit(null);
  }, [commit]);

  const readyFiles = (r: PackRun): File[] => r.entries.filter((e) => e.status === "ready" && e.file).map((e) => e.file as File);

  /**
   * Tap handler. Calls navigator.share synchronously (inside the tap's user activation).
   * "shared" only means the share menu completed; it does not prove delivery in any app, and the wording says so.
   */
  const share = useCallback(
    (opts: { diagnosticBypassLimit?: boolean } = {}) => {
      const r = runRef.current;
      if (!r || busyRef.current) return;
      const files = readyFiles(r);
      if (files.length === 0) return;
      const bypass = opts.diagnosticBypassLimit === true && perfEnabled();
      void shareImageFiles(files, { title: shareTitle(r.scope, r.bundle) }, { bypassLimit: bypass }).then((o) => {
        if (o.status === "failed") perfRecord(`pack share: FAILED (${files.length} files)`, undefined, `${o.errorName}: ${o.errorMessage}`);
        else perfRecord(`pack share: ${o.status}${bypass ? " (diagnostic: limit bypassed)" : ""}`, undefined, `${files.length} file(s)${o.status === "unsupported" ? ` · ${o.reason}` : ""}`);
        if (disposedRef.current) return;
        if (o.status === "shared") {
          setShareFallback(false);
          setNotice({ kind: "ok", text: "Passed to your share menu. Check the app you picked to make sure it sent." });
        } else if (o.status === "cancelled") {
          setNotice({ kind: "info", text: "Share cancelled. Nothing was changed." });
        } else {
          setShareFallback(true);
          setNotice({ kind: "error", text: "Sharing didn't open on this device. You can download the images instead." });
        }
      });
    },
    [shareTitle],
  );

  const downloadAll = useCallback(async () => {
    const r = runRef.current;
    if (!r) return;
    const files = readyFiles(r);
    const t0 = perfNow();
    setNotice({ kind: "info", text: `Starting ${files.length} downloads…` });
    const res = await downloadAllFiles(files, { isCancelled: () => disposedRef.current });
    perfRecord("pack download-all", perfNow() - t0, `${res.attempted} attempted, ${res.failed.length} failed to start (browser blocking cannot be detected)`);
    if (disposedRef.current) return;
    setFailedDownloads(files.filter((f) => res.failed.includes(f.name)));
    setNotice(
      res.failed.length
        ? { kind: "error", text: `${res.failed.length} of ${res.attempted} downloads couldn't start. Save those below.` }
        : { kind: "info", text: `Started ${res.attempted} downloads. Check your Downloads folder.` },
    );
  }, []);

  const saveOne = useCallback(async (file: File) => {
    const o = await saveImageFile(file);
    if (!disposedRef.current) {
      if (o.status === "saved") setFailedDownloads((list) => list.filter((f) => f !== file));
      setNotice(o.status === "saved" ? { kind: "ok", text: `Saved ${file.name}.` } : { kind: "error", text: o.message });
    }
  }, []);

  return { run, notice, shareFallback, failedDownloads, prepare, cancel, reset, share, downloadAll, saveOne };
}
