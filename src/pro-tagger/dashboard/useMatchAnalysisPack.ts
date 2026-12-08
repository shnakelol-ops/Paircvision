/**
 * useMatchAnalysisPack — controller for the Match Analysis Pack inside the Match Analysis viewer.
 *
 * A run is locked to the scope (and match) it was started for: its jobs are built once, at the tap,
 * from the viewer's own analysisPageJob(), so later changes of scope or page can never mix graphics.
 * Generation is sequential and on demand; the viewer's cache is read and filled, never replaced.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import { saveImageFile } from "../../features/shared/imageShare";
import { chunkFiles, downloadAllFiles, planShareGroups, shareImageFiles } from "../../features/shared/multiImageShare";
import type { DashboardPeriod } from "./htFtDashboardView";
import { buildPackPlan, packCounts, runPackPreparation, type PackEntry, type PackItem, type PackJob } from "./matchAnalysisPack";
import { perfHeapNote, perfNow, perfRecord } from "./matchAnalysisPerf";

export type PackPhase = "preparing" | "ready" | "incomplete" | "cancelled";

export type PackRun = {
  id: number;
  scope: DashboardPeriod;
  entries: PackEntry[];
  phase: PackPhase;
  cancelling: boolean;
  cold: boolean;
  totalMs: number | null;
  /** Share groups in use (null until a share is attempted) and the next group to send. */
  groups: File[][] | null;
  groupIdx: number;
};

export type PackNotice = { kind: "info" | "error" | "ok"; text: string } | null;

type Options = {
  source: { homeTeamName: string; awayTeamName: string; sport: Parameters<typeof buildPackPlan>[0]["sport"] };
  scope: DashboardPeriod;
  makeJob: (item: PackItem) => PackJob;
  cacheGet: (key: string) => File | undefined;
  cachePut: (key: string, file: File) => File;
  shareTitle: (scope: DashboardPeriod) => string;
};

export function useMatchAnalysisPack({ source, scope, makeJob, cacheGet, cachePut, shareTitle }: Options) {
  const [run, setRun] = useState<PackRun | null>(null);
  const [notice, setNotice] = useState<PackNotice>(null);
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

  const commit = useCallback((next: PackRun) => {
    runRef.current = next;
    if (!disposedRef.current) setRun(next);
  }, []);

  /** Starts (or resumes / retries) preparation for the selected scope. Ignored while one is running. */
  const prepare = useCallback(async () => {
    if (busyRef.current || disposedRef.current) return;
    let current = runRef.current;
    if (!current || current.scope !== scope) {
      const plan = buildPackPlan(source, scope);
      const jobs = plan.map(makeJob);
      jobsRef.current = jobs;
      const entries: PackEntry[] = plan.map((item, i) => ({ item, key: jobs[i].key, filename: jobs[i].filename, status: "pending" }));
      const cold = !jobs.some((j) => cacheGet(j.key));
      current = { id: nextId.current++, scope, entries, phase: "preparing", cancelling: false, cold, totalMs: null, groups: null, groupIdx: 0 };
      perfRecord(`pack: start (${scope}, ${entries.length} images, ${cold ? "cold cache" : "warm/partial cache"})`, undefined, perfHeapNote());
    } else {
      perfRecord(`pack: resume/retry (${scope})`, undefined, perfHeapNote());
    }
    const id = current.id;
    busyRef.current = true;
    cancelRef.current = false;
    setNotice(null);
    commit({ ...current, phase: "preparing", cancelling: false, groups: null, groupIdx: 0 });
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
    perfRecord(`pack: ${phase.toUpperCase()} — ${counts.ready}/${counts.total} ready, ${counts.failed} failed`, totalMs, perfHeapNote());
    commit({ ...runRef.current!, entries, phase, cancelling: false, totalMs });
  }, [scope, source, makeJob, cacheGet, cachePut, commit]);

  const cancel = useCallback(() => {
    if (!busyRef.current) return;
    cancelRef.current = true;
    if (runRef.current) commit({ ...runRef.current, cancelling: true });
  }, [commit]);

  const readyFiles = (r: PackRun): File[] => r.entries.filter((e) => e.status === "ready" && e.file).map((e) => e.file as File);

  const afterShare = useCallback(
    (groups: File[][], idx: number, outcome: Awaited<ReturnType<typeof shareImageFiles>>) => {
      perfRecord(`pack share: ${outcome.status}`, undefined, `group ${idx + 1}/${groups.length} · ${groups[idx].length} image(s)`);
      const r = runRef.current;
      if (!r) return;
      if (outcome.status === "shared") {
        const more = idx + 1 < groups.length;
        commit({ ...r, groups, groupIdx: more ? idx + 1 : 0 });
        setNotice(more ? { kind: "ok", text: `Shared ${idx + 1} of ${groups.length} groups. Tap again to share the next group.` } : { kind: "ok", text: "Shared." });
      } else if (outcome.status === "cancelled") {
        commit({ ...r, groups, groupIdx: idx });
        setNotice({ kind: "info", text: "Share cancelled. Nothing was changed." });
      } else {
        commit({ ...r, groups, groupIdx: idx });
        setNotice({ kind: "error", text: `${outcome.message} Try smaller groups, or download all.` });
      }
    },
    [commit],
  );

  /** Tap handler. Calls navigator.share synchronously (inside the tap's user activation). */
  const share = useCallback(
    (opts: { smallGroups?: boolean } = {}) => {
      const r = runRef.current;
      if (!r || busyRef.current) return;
      const files = readyFiles(r);
      if (files.length === 0) return;
      let groups = opts.smallGroups ? chunkFiles(files, 5) : r.groups ?? planShareGroups(files);
      let idx = opts.smallGroups ? 0 : r.groupIdx;
      if (!groups) {
        perfRecord("pack share: unsupported (canShare refused every group size)");
        setNotice({ kind: "error", text: "This browser can't share several images at once. Use Download all, or Save on each image." });
        return;
      }
      if (idx >= groups.length) idx = 0;
      const group = groups[idx];
      const title = groups.length > 1 ? `${shareTitle(r.scope)} (${idx + 1} of ${groups.length})` : shareTitle(r.scope);
      const g = groups;
      void shareImageFiles(group, { title }).then((o) => afterShare(g, idx, o));
    },
    [afterShare, shareTitle],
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
    setNotice(
      res.failed.length
        ? { kind: "error", text: `${res.failed.length} download(s) could not start. Use Save on each image below.` }
        : { kind: "info", text: `Started ${res.attempted} downloads. Check your Downloads folder — if fewer than ${res.attempted} arrived, your browser blocked some: use Save on each image below.` },
    );
  }, []);

  const saveOne = useCallback(async (file: File) => {
    const o = await saveImageFile(file);
    if (!disposedRef.current) setNotice(o.status === "saved" ? { kind: "ok", text: `Saved ${file.name}.` } : { kind: "error", text: o.message });
  }, []);

  return { run, notice, prepare, cancel, share, downloadAll, saveOne };
}
