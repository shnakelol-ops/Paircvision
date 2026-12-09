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
import type { MapTeamSide } from "./matchMapPerspective";
import type { PlayerGroupId } from "../../player-analysis/playerAnalysisModel";
import { buildPackPlan, packCounts, runPackPreparation, type PackBundle, type PackEntry, type PackItem, type PackJob } from "./matchAnalysisPack";

export type PackPhase = "preparing" | "ready" | "incomplete" | "cancelled";

export type PackRun = {
  id: number;
  scope: DashboardPeriod;
  bundle: PackBundle;
  /** Player Analysis only: the team and positional group the run was started for. */
  side?: MapTeamSide;
  group?: PlayerGroupId;
  entries: PackEntry[];
  phase: PackPhase;
  cancelling: boolean;
};

export type PackNotice = { kind: "info" | "error" | "ok"; text: string } | null;

type Options = {
  source: { homeTeamName: string; awayTeamName: string; sport: Parameters<typeof buildPackPlan>[0]["sport"] };
  scope: DashboardPeriod;
  makeJob: (item: PackItem) => PackJob;
  cacheGet: (key: string) => File | undefined;
  cachePut: (key: string, file: File) => File;
  shareTitle: (scope: DashboardPeriod, bundle: PackBundle, side?: MapTeamSide, group?: PlayerGroupId) => string;
  /** The selected team (Player Analysis bundle) and the plan builder for it; absent = no Player Analysis bundle. */
  side?: MapTeamSide;
  playerPlan?: (scope: DashboardPeriod, side: MapTeamSide, group: PlayerGroupId) => PackItem[];
  /** The positional group a Player Analysis run covers. */
  group?: PlayerGroupId;
};

export function useMatchAnalysisPack({ source, scope, makeJob, cacheGet, cachePut, shareTitle, side, playerPlan, group }: Options) {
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
      const runSide = bundle === "players" ? side : undefined;
      const runGroup = bundle === "players" ? group : undefined;
      if (!current || current.scope !== scope || current.bundle !== bundle || current.side !== runSide || current.group !== runGroup) {
        if (bundle === "players" && (!playerPlan || !side || !group)) return;
        const plan = bundle === "players" ? playerPlan!(scope, side!, group!) : buildPackPlan(source, scope, bundle);
        const jobs = plan.map(makeJob);
        jobsRef.current = jobs;
        const entries: PackEntry[] = plan.map((item, i) => ({ item, key: jobs[i].key, filename: jobs[i].filename, status: "pending" }));
        current = { id: nextId.current++, scope, bundle, side: runSide, group: runGroup, entries, phase: "preparing", cancelling: false };
      }
      const id = current.id;
      busyRef.current = true;
      cancelRef.current = false;
      setNotice(null);
      setShareFallback(false);
      setFailedDownloads([]);
      commit({ ...current, phase: "preparing", cancelling: false });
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
        });
      } finally {
        busyRef.current = false;
      }
      if (disposedRef.current || runRef.current?.id !== id) return;
      const counts = packCounts(entries);
      const phase: PackPhase = result === "cancelled" ? "cancelled" : counts.failed > 0 ? "incomplete" : "ready";
      commit({ ...runRef.current!, entries, phase, cancelling: false });
    },
    [scope, source, side, group, playerPlan, makeJob, cacheGet, cachePut, commit],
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
    () => {
      const r = runRef.current;
      if (!r || busyRef.current) return;
      const files = readyFiles(r);
      if (files.length === 0) return;
      void shareImageFiles(files, { title: shareTitle(r.scope, r.bundle, r.side, r.group) }).then((o) => {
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
    setNotice({ kind: "info", text: `Starting ${files.length} downloads…` });
    const res = await downloadAllFiles(files, { isCancelled: () => disposedRef.current });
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
