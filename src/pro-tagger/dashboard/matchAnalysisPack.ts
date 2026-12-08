/**
 * matchAnalysisPack.ts — the Match Analysis Pack: which existing graphics it contains for a scope, and
 * a sequential, cancellable, retryable preparation runner that reuses the viewer's cache.
 *
 * Pure (no React, no canvas): jobs are the viewer's own analysisPageJob() results, so rendering,
 * filenames and cache keys are exactly those of the single-image pages. Nothing here renders until a
 * run is started by a tap.
 *
 * Bundles: "analysis" = Dashboard, Scoring Map ×2, Turnover Map ×2, Kickout/Puckout Analysis ×2 per available half
 * (HT: 1st half; FT: both halves) = 7 at HT, 9 at FT; "outcomes" = Source of Scores, Kickout/Puckout Outcomes,
 * Turnover Outcomes, Possession Free Outcomes = 4; "all" = both (11 / 13), used by Download All Graphics only.
 */

import { getRestartTerm } from "../pro-tagger-families";
import type { OutcomeGraphicId } from "../../outcome-insights/outcomeInsightsModel";
import { playerPackGraphics, type PlayerGroupId } from "../../player-analysis/playerAnalysisModel";
import type { DashboardPeriod } from "./htFtDashboardView";
import type { KickoutHalf } from "./kickoutMapView";
import type { MapTeamSide, MatchMapSource } from "./matchMapPerspective";
import type { AnalysisPage } from "./matchMapRenderer";
import type { ProTaggerSport } from "../pro-tagger-session";

export type PackItem = {
  id: string;
  label: string;
  page: AnalysisPage;
  side: MapTeamSide;
  half: KickoutHalf;
  outcome: OutcomeGraphicId;
  /** Player Analysis graphics only: which positional group, and which page of substitutes. */
  group?: PlayerGroupId;
  pageIndex?: number;
};

export type PackJob = { key: string; filename: string; render: () => Promise<File> };

export type PackEntryStatus = "pending" | "working" | "ready" | "failed";
export type PackEntry = {
  item: PackItem;
  key: string;
  filename: string;
  status: PackEntryStatus;
  file?: File;
  fromCache?: boolean;
  ms?: number;
  error?: string;
};

/**
 * Which graphics a run covers: the sharing bundles, or everything (Download All Graphics).
 * "players" is the Player Analysis bundle for the selected team; its size depends on the match data
 * (see buildPlayerPackPlan), so it has no fixed packSize.
 */
export type PackBundle = "analysis" | "outcomes" | "all" | "players";

/** Graphics per fixed-size bundle: analysis 7 (HT) / 9 (FT), outcomes 4, all 11 / 13. */
export function packSize(scope: DashboardPeriod, bundle: Exclude<PackBundle, "players"> = "all"): number {
  const analysis = scope === "FT" ? 9 : 7;
  return bundle === "analysis" ? analysis : bundle === "outcomes" ? 4 : analysis + 4;
}

/** The ordered list of graphics in the pack for a scope. */
export function buildPackPlan(
  source: { homeTeamName: string; awayTeamName: string; sport: ProTaggerSport },
  scope: DashboardPeriod,
  bundle: PackBundle = "all",
): PackItem[] {
  const term = getRestartTerm(source.sport);
  const name = (side: MapTeamSide) => (side === "FOR" ? source.homeTeamName : source.awayTeamName);
  const base = { half: "1H" as KickoutHalf, outcome: "scores" as OutcomeGraphicId };
  const items: PackItem[] = [{ id: "dashboard", label: "Match Dashboard", page: "dashboard", side: "FOR", ...base }];
  for (const side of ["FOR", "OPP"] as const) items.push({ id: `scoring-${side}`, label: `Scoring Map · ${name(side)}`, page: "scoring", side, ...base });
  for (const side of ["FOR", "OPP"] as const) items.push({ id: `turnovers-${side}`, label: `Turnover Map · ${name(side)}`, page: "turnovers", side, ...base });
  const halves: KickoutHalf[] = scope === "FT" ? ["1H", "2H"] : ["1H"];
  for (const half of halves) for (const side of ["FOR", "OPP"] as const) {
    items.push({ id: `kickouts-${half}-${side}`, label: `${term} Analysis · ${name(side)} · ${half === "1H" ? "1st half" : "2nd half"}`, page: "kickouts", side, half, outcome: "scores" });
  }
  const outcomes: [OutcomeGraphicId, string][] = [
    ["scores", "Source of Scores"],
    ["kickouts", `${term} Outcomes`],
    ["turnovers", "Turnover Outcomes"],
    ["frees", "Possession Free Outcomes"],
  ];
  const analysisItems = items.splice(0, items.length);
  const outcomeItems: PackItem[] = [];
  for (const [outcome, label] of outcomes) outcomeItems.push({ id: `outcomes-${outcome}`, label, page: "outcomes", side: "FOR", half: "1H", outcome });
  return bundle === "analysis" ? analysisItems : bundle === "outcomes" ? outcomeItems : [...analysisItems, ...outcomeItems];
}

const PLAYER_GROUP_PACK_LABEL: Record<PlayerGroupId, string> = {
  goalkeeper: "Goalkeeper",
  defenders: "Defenders",
  midfielders: "Midfielders",
  forwards: "Forwards",
  substitutes: "Substitutes Used",
};

/**
 * The Player Analysis bundle for one team: Goalkeeper, then each of Defenders / Midfielders / Forwards that has
 * players, then one graphic per page of Substitutes Used. Its length is the number of graphics actually generated.
 */
export function buildPlayerPackPlan(source: MatchMapSource, scope: DashboardPeriod, side: MapTeamSide): PackItem[] {
  const name = side === "FOR" ? source.homeTeamName : source.awayTeamName;
  const graphics = playerPackGraphics(source, side, scope);
  const pages = graphics.filter((g) => g.group === "substitutes").length;
  return graphics.map((g) => ({
    id: `players-${g.group}-${g.pageIndex}-${side}`,
    label: `${PLAYER_GROUP_PACK_LABEL[g.group]}${g.group === "substitutes" && pages > 1 ? ` (${g.pageIndex + 1} of ${pages})` : ""} · ${name}`,
    page: "players" as const,
    side,
    half: "1H" as KickoutHalf,
    outcome: "scores" as OutcomeGraphicId,
    group: g.group,
    pageIndex: g.pageIndex,
  }));
}

export type PackRunHooks = {
  /** A previously generated file for this cache key, if the viewer already has it. */
  get(key: string): File | undefined;
  /** Stores a freshly generated file; returns the file that is kept (an existing entry wins). */
  put(key: string, file: File): File;
  /** The coach pressed Cancel: stop before the next graphic (the one in progress is finished and kept). */
  isCancelled(): boolean;
  /** The viewer was closed: nothing more may be stored or reported. */
  isDisposed(): boolean;
  onUpdate(entries: readonly PackEntry[]): void;
  now?(): number;
};

function validPng(file: unknown): file is File {
  return file instanceof File && file.size > 0;
}

/**
 * Prepares every entry that is not already ready, strictly one at a time. Safe to call again on the same
 * entries to retry failures or resume after a cancel (ready entries are never re-rendered).
 * Resolves "cancelled" if cancellation was seen between graphics, else "done" (check statuses for failures).
 */
export async function runPackPreparation(entries: PackEntry[], jobs: readonly PackJob[], hooks: PackRunHooks): Promise<"done" | "cancelled"> {
  const now = hooks.now ?? (() => (typeof performance !== "undefined" ? performance.now() : Date.now()));
  const emit = () => hooks.onUpdate(entries.map((e) => ({ ...e })));
  for (const e of entries) if (e.status === "failed" || e.status === "working") { e.status = "pending"; e.error = undefined; }
  emit();
  for (let i = 0; i < entries.length; i++) {
    const entry = entries[i];
    if (entry.status === "ready") continue;
    if (hooks.isDisposed() || hooks.isCancelled()) return "cancelled";
    const job = jobs[i];
    const cached = hooks.get(entry.key);
    if (validPng(cached)) {
      entry.status = "ready";
      entry.file = cached;
      entry.fromCache = true;
      entry.ms = 0;
      emit();
      continue;
    }
    entry.status = "working";
    emit();
    const t0 = now();
    try {
      const file = await job.render();
      if (!validPng(file)) throw new Error("The image came back empty.");
      if (hooks.isDisposed()) return "cancelled"; // viewer closed mid-render: keep and report nothing
      entry.file = hooks.put(entry.key, file);
      entry.status = "ready";
      entry.fromCache = false;
    } catch (err) {
      entry.status = "failed";
      entry.error = err instanceof Error && err.message ? err.message : "Couldn't create the image.";
    }
    entry.ms = Math.round((now() - t0) * 10) / 10;
    emit();
  }
  return "done";
}

export function packCounts(entries: readonly PackEntry[]): { ready: number; failed: number; total: number } {
  return {
    ready: entries.filter((e) => e.status === "ready").length,
    failed: entries.filter((e) => e.status === "failed").length,
    total: entries.length,
  };
}
