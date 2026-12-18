/**
 * MatchAnalysisPreview.tsx
 *
 * The one Match Analysis screen: Dashboard / Scoring / Turnovers tabs, an
 * HT / FT selector (only what the match state allows), and — on the two map
 * pages — a selector showing the actual Home and Away team names. The
 * selected team is shared by Scoring and Turnovers, so switching page keeps
 * it. Every page is a 1080 × 1350 PNG rendered on demand (never during live
 * capture), previewed, and handed as the already-built File to the shared
 * ShareSheet (Share Image… / Copy / Save Image) — so navigator.share runs
 * inside the tap's user activation, exactly as the HT / FT dashboard does.
 *
 * Read-only: builds views from the source it is given and never writes to
 * storage or changes the match.
 *
 * Club crests (Club Crest V1): when the screen opens, the Home and Away
 * crests are looked up by Saved Team id and decoded ONCE (bounded by a
 * timeout) before the first page is drawn. That snapshot is used for every
 * page, team and HT / FT choice until the screen closes, so a preview and its
 * shared PNG always show the same crest; a missing or failed crest is simply
 * the monogram. Decoded images are released when the screen closes.
 */

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { CSSProperties } from "react";
import { ShareSheet } from "../../features/shared/ShareSheet";
import { NO_CRESTS, crestsKey, loadMatchCrests, type LoadedMatchCrests, type MatchCrests } from "../crest/crest-artwork";
import { MatchAnalysisPackSheet } from "./MatchAnalysisPackSheet";
import { useMatchAnalysisPack } from "./useMatchAnalysisPack";
import { buildPlayerPackPlan, type PackBundle, type PackItem } from "./matchAnalysisPack";
import { renderHtFtDashboardPng } from "./htFtDashboardRenderer";
import { buildHtFtDashboardView, dashboardAvailability, dashboardFilename, type DashboardPeriod } from "./htFtDashboardView";
import type { MapTeamSide, MatchMapSource } from "./matchMapPerspective";
import { getRestartTerm } from "../pro-tagger-families";
import { buildKickoutMapView, KICKOUT_HALF_LABEL, type KickoutHalf } from "./kickoutMapView";
import {
  KICKOUT_MAP_HEIGHT,
  kickoutFilename,
  mapFilename,
  renderKickoutMapPng,
  renderScoringMapPng,
  renderTurnoverMapPng,
  type AnalysisPage,
} from "./matchMapRenderer";
import { buildScoringMapView } from "./scoringMapView";
import { buildTurnoverMapView } from "./turnoverMapView";
import {
  OUTCOME_GRAPHIC_IDS,
  buildOutcomeGraphicView,
  outcomeGraphicLabel,
  possessionStartsLine,
  type OutcomeGraphicId,
} from "../../outcome-insights/outcomeInsightsModel";
import { renderOutcomesPng } from "../../outcome-insights/outcomeInsightsRenderer";
import {
  PLAYER_GROUP_IDS,
  PLAYER_GROUP_LABEL,
  buildPlayerAnalysisView,
  type PlayerGroupId,
} from "../../player-analysis/playerAnalysisModel";
import { playerAnalysisHeight, renderPlayerAnalysisPng } from "../../player-analysis/playerAnalysisRenderer";

export type MatchAnalysisRenderers = {
  dashboard: typeof renderHtFtDashboardPng;
  scoring: typeof renderScoringMapPng;
  turnovers: typeof renderTurnoverMapPng;
  kickouts: typeof renderKickoutMapPng;
  /** Optional so existing callers that pass the four original renderers still type-check. */
  outcomes?: typeof renderOutcomesPng;
  /** Optional for the same reason: Player Analysis was added after the original callers. */
  players?: typeof renderPlayerAnalysisPng;
};

const DEFAULT_RENDERERS: MatchAnalysisRenderers = {
  dashboard: renderHtFtDashboardPng,
  scoring: renderScoringMapPng,
  turnovers: renderTurnoverMapPng,
  kickouts: renderKickoutMapPng,
  outcomes: renderOutcomesPng,
  players: renderPlayerAnalysisPng,
};

export type MatchAnalysisPreviewProps = {
  source: MatchMapSource;
  onClose: () => void;
  /** Injectable for tests; defaults to the real canvas renderers. */
  renderers?: Partial<MatchAnalysisRenderers>;
  /** Open at this scope (Snapshot "View Match Analysis" links). Defaults to FT when available, else HT. */
  initialScope?: DashboardPeriod;
  /** Open on this page. Defaults to the Dashboard. */
  initialPage?: AnalysisPage;
  /** Test seam; the app loads crests from the crest store. */
  loadCrests?: (ids: { home?: string; away?: string }) => Promise<LoadedMatchCrests>;
};

/** Upper bound on waiting for crests before drawing with monograms (the loader has its own, shorter, timeouts). */
export const CREST_SNAPSHOT_TIMEOUT_MS = 5000;

/** The fourth tab says Kickouts (Puckouts in hurling and camogie). */
function pagesFor(source: MatchMapSource): readonly { id: AnalysisPage; label: string }[] {
  return [
    { id: "dashboard", label: "Dashboard" },
    { id: "scoring", label: "Scoring" },
    { id: "turnovers", label: "Turnovers" },
    { id: "kickouts", label: `${getRestartTerm(source.sport)}s` },
    { id: "outcomes", label: "Outcomes" },
    { id: "players", label: "Players" },
  ];
}

const PAGE_TITLES: Record<AnalysisPage, string> = {
  dashboard: "Dashboard",
  scoring: "Scoring Map",
  turnovers: "Turnover Map",
  kickouts: "Kickout Analysis",
  outcomes: "Outcomes",
  players: "Player Analysis",
};

type Rendered = { file: File; url: string };
type PreviewState =
  | { phase: "rendering" }
  | { phase: "ready"; file: File; url: string }
  | { phase: "error"; message: string };

/** What the selected page / scope / team renders, plus its file name. Pure. */
export function analysisPageJob(
  source: MatchMapSource,
  page: AnalysisPage,
  scope: DashboardPeriod,
  side: MapTeamSide,
  renderers: MatchAnalysisRenderers,
  crests: MatchCrests = NO_CRESTS,
  /** Kickout Analysis only: one half at a time, never combined. */
  half: KickoutHalf = "1H",
  /** Outcomes only: which of the four outcome graphics. */
  outcome: OutcomeGraphicId = "scores",
  /** Player Analysis only: which positional group, and which page of substitutes. */
  playerGroup: PlayerGroupId = "goalkeeper",
  playerPage = 0,
): { key: string; filename: string; render: () => Promise<File> } {
  const crestKey = crestsKey(crests);
  if (page === "dashboard") {
    const view = buildHtFtDashboardView(source, scope);
    return {
      key: `dashboard:${scope}:${crestKey}`,
      filename: dashboardFilename(view),
      render: () => renderers.dashboard(view, undefined, crests),
    };
  }
  if (page === "scoring") {
    const view = buildScoringMapView(source, side, scope);
    const crest = view.team.role === "HOME" ? crests.home : crests.away;
    return {
      key: `scoring:${scope}:${side}:${crestKey}`,
      filename: mapFilename(view, "scoring"),
      render: () => renderers.scoring(view, undefined, crest),
    };
  }
  if (page === "kickouts") {
    const view = buildKickoutMapView(source, side, half);
    const crest = view.team.role === "HOME" ? crests.home : crests.away;
    return {
      key: `kickouts:${half}:${side}:${crestKey}`,
      filename: kickoutFilename(view),
      render: () => renderers.kickouts(view, undefined, crest),
    };
  }
  if (page === "players") {
    const view = buildPlayerAnalysisView(source, side, scope, playerGroup, playerPage);
    const crest = view.team.role === "HOME" ? crests.home : crests.away;
    const render = renderers.players ?? renderPlayerAnalysisPng;
    return {
      key: `players:${playerGroup}:${view.pageIndex}:${scope}:${side}:${crestKey}`,
      filename: view.filename,
      render: () => render(view, undefined, crest),
    };
  }
  if (page === "outcomes") {
    const view = buildOutcomeGraphicView(source, outcome, scope);
    const render = renderers.outcomes ?? renderOutcomesPng;
    return {
      key: `outcomes:${outcome}:${scope}:${crestKey}`,
      filename: view.filename,
      render: () => render(view, undefined, crests),
    };
  }
  const view = buildTurnoverMapView(source, side, scope);
  const crest = view.team.role === "HOME" ? crests.home : crests.away;
  return {
    key: `turnovers:${scope}:${side}:${crestKey}`,
    filename: mapFilename(view, "turnovers"),
    render: () => renderers.turnovers(view, undefined, crest),
  };
}

/**
 * One crest snapshot per screen: null while loading, then fixed. Resolves to
 * monograms if the loader fails or exceeds CREST_SNAPSHOT_TIMEOUT_MS; a late
 * result is released, never applied.
 */
function useCrestSnapshot(
  homeId: string | undefined,
  awayId: string | undefined,
  load: (ids: { home?: string; away?: string }) => Promise<LoadedMatchCrests>,
): MatchCrests | null {
  const [crests, setCrests] = useState<MatchCrests | null>(homeId || awayId ? null : NO_CRESTS);
  useEffect(() => {
    if (!homeId && !awayId) {
      setCrests(NO_CRESTS);
      return;
    }
    let active = true;
    let settled = false;
    let loaded: LoadedMatchCrests | null = null;
    setCrests(null);
    const timer = setTimeout(() => {
      if (settled || !active) return;
      settled = true;
      setCrests(NO_CRESTS);
    }, CREST_SNAPSHOT_TIMEOUT_MS);
    let pending: Promise<LoadedMatchCrests>;
    try {
      pending = load({ home: homeId, away: awayId });
    } catch {
      pending = Promise.reject(new Error("crest loader threw"));
    }
    pending.then(
      (result) => {
        if (!active || settled) {
          result.release();
          return;
        }
        settled = true;
        clearTimeout(timer);
        loaded = result;
        setCrests(result.crests);
      },
      () => {
        if (!active || settled) return;
        settled = true;
        clearTimeout(timer);
        setCrests(NO_CRESTS);
      },
    );
    return () => {
      active = false;
      clearTimeout(timer);
      loaded?.release();
    };
  }, [homeId, awayId, load]);
  return crests;
}

export function MatchAnalysisPreview({ source, onClose, renderers, initialScope, initialPage, loadCrests = loadMatchCrests }: MatchAnalysisPreviewProps) {
  const r = useMemo(() => ({ ...DEFAULT_RENDERERS, ...renderers }), [renderers]);
  const crests = useCrestSnapshot(source.homeSavedTeamId, source.awaySavedTeamId, loadCrests);
  const available = dashboardAvailability(source.matchState);
  const [page, setPage] = useState<AnalysisPage>(initialPage ?? "dashboard");
  const [scope, setScope] = useState<DashboardPeriod>(initialScope === "FT" && available.ft ? "FT" : initialScope === "HT" ? "HT" : available.ft ? "FT" : "HT");
  // Shared by Scoring and Turnovers: changing page never resets the team.
  const [side, setSide] = useState<MapTeamSide>("FOR");
  // Kickout Analysis shows one half at a time; the second half exists only at full time.
  const [half, setHalf] = useState<KickoutHalf>("1H");
  const [outcome, setOutcome] = useState<OutcomeGraphicId>("scores");
  const [playerGroup, setPlayerGroup] = useState<PlayerGroupId>("goalkeeper");
  const [playerPage, setPlayerPage] = useState(0);
  const [state, setState] = useState<PreviewState>({ phase: "rendering" });
  const [shareOpen, setShareOpen] = useState(false);

  // Rendered pages are kept for this viewing session, so flicking between
  // tabs / teams doesn't redraw; their object URLs are released on close.
  const cache = useRef(new Map<string, Rendered>());
  useEffect(() => {
    const files = cache.current;
    return () => {
      for (const { url } of files.values()) URL.revokeObjectURL(url);
      files.clear();
    };
  }, []);

  const job = useMemo(() => {
    if (!crests) return null;
    return analysisPageJob(source, page, scope, side, r, crests, half, outcome, playerGroup, playerPage);
  }, [source, page, scope, side, r, crests, half, outcome, playerGroup, playerPage]);

  // Player Analysis: the selected graphic's page count and canvas height (for the page control and preview shape).
  const playerView = useMemo(
    () => (page === "players" && available.ht ? buildPlayerAnalysisView(source, side, scope, playerGroup, playerPage) : null),
    [page, available.ht, source, side, scope, playerGroup, playerPage],
  );

  // Match Analysis Pack: reads and fills the same cache as the single pages; never renders until tapped.
  const [packOpen, setPackOpen] = useState(false);
  const packCacheGet = useCallback((key: string) => cache.current.get(key)?.file, []);
  const packCachePut = useCallback((key: string, file: File): File => {
    const existing = cache.current.get(key);
    if (existing) return existing.file;
    cache.current.set(key, { file, url: URL.createObjectURL(file) });
    return file;
  }, []);
  const packMakeJob = useCallback(
    (item: PackItem) => analysisPageJob(source, item.page, scope, item.side, r, crests ?? NO_CRESTS, item.half, item.outcome, item.group, item.pageIndex),
    [source, scope, r, crests],
  );
  const playerPlan = useCallback((sc: DashboardPeriod, sd: MapTeamSide, g: PlayerGroupId) => buildPlayerPackPlan(source, sc, sd, g), [source]);
  const playerPackCount = useMemo(() => (available.ht ? buildPlayerPackPlan(source, scope, side, playerGroup).length : 0), [available.ht, source, scope, side, playerGroup]);
  const packShareTitle = useCallback(
    (sc: DashboardPeriod, bundle: PackBundle, sd?: MapTeamSide, g?: PlayerGroupId) =>
      `${source.homeTeamName} v ${source.awayTeamName} · ${sc === "HT" ? "Half-Time" : "Full-Time"} · ${
        bundle === "outcomes" ? "Match Outcomes" : bundle === "players" ? `Player Analysis${g ? ` · ${PLAYER_GROUP_LABEL[g]}` : ""} · ${sd === "OPP" ? source.awayTeamName : source.homeTeamName}` : "Match Analysis"
      }`,
    [source],
  );
  const pack = useMatchAnalysisPack({ source, scope, makeJob: packMakeJob, cacheGet: packCacheGet, cachePut: packCachePut, shareTitle: packShareTitle, side, playerPlan, group: playerGroup });
  const canShareMany = typeof navigator !== "undefined" && typeof navigator.canShare === "function" && typeof navigator.share === "function";

  const canRender = available.ht;
  useEffect(() => {
    let cancelled = false;
    setShareOpen(false);
    if (!canRender) return;
    if (!job) {
      setState({ phase: "rendering" }); // crests still loading (bounded by a timeout)
      return;
    }
    const hit = cache.current.get(job.key);
    if (hit) {
      setState({ phase: "ready", ...hit });
      return;
    }
    setState({ phase: "rendering" });
    job
      .render()
      .then((file) => {
        if (cancelled) return;
        const existing = cache.current.get(job.key); // may have been filled by the pack meanwhile
        const entry = existing ?? { file, url: URL.createObjectURL(file) };
        if (!existing) cache.current.set(job.key, entry);
        setState({ phase: "ready", ...entry });
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        setState({ phase: "error", message: err instanceof Error && err.message ? err.message : "Couldn't create the image." });
      });
    return () => {
      cancelled = true;
    };
  }, [job, canRender]);

  const teamName = side === "FOR" ? source.homeTeamName : source.awayTeamName;
  const scopeWord = page === "kickouts" ? KICKOUT_HALF_LABEL[half].toLowerCase().replace(/^./, (c) => c.toUpperCase()) : scope === "HT" ? "Half-Time" : "Full-Time";
  const possessionLine = useMemo(() => (page === "outcomes" ? possessionStartsLine(source, scope) : ""), [source, scope, page]);
  const outcomeLabel = outcomeGraphicLabel(outcome, source.sport);
  const pageTitle = page === "kickouts" ? `${getRestartTerm(source.sport)} Analysis` : PAGE_TITLES[page];
  const shareTitle =
    page === "players"
      ? `${source.homeTeamName} v ${source.awayTeamName} · ${scopeWord} · Player Analysis · ${PLAYER_GROUP_LABEL[playerGroup]}${playerView?.rows[0] ? ` · ${playerView.rows[0].nameText}` : ""} · ${teamName}`
      : page === "outcomes"
      ? `${source.homeTeamName} v ${source.awayTeamName} · ${scopeWord} · Outcomes · ${outcomeLabel}`
      : `${source.homeTeamName} v ${source.awayTeamName} · ${scopeWord} · ${pageTitle}${page === "dashboard" ? "" : ` · ${teamName}`}`;
  const altText = page === "players" || page === "outcomes" ? shareTitle : page === "dashboard" ? `${scope} Dashboard: ${shareTitle}` : `${pageTitle}, ${teamName}, ${scopeWord}`;

  if (!available.ht) {
    return (
      <div style={S.overlay} role="dialog" aria-modal="true" aria-label="Match Analysis">
        <div style={S.header}>
          <button style={S.closeBtn} onClick={onClose}>← Back</button>
          <span style={S.title}>Match Analysis</span>
          <span style={S.headerSpacer} />
        </div>
        <div style={S.body}>
          <span style={S.status}>Match Analysis is available once the first half is complete.</span>
        </div>
      </div>
    );
  }

  return (
    <div style={S.overlay} role="dialog" aria-modal="true" aria-label="Match Analysis">
      <div style={S.header}>
        <button style={S.closeBtn} onClick={onClose}>← Back</button>
        <span style={S.title}>Match Analysis</span>
        <span style={S.headerSpacer} />
      </div>

      <div style={S.controls}>
        <div style={S.segment} role="tablist" aria-label="Page">
          {pagesFor(source).map((p) => (
            <button
              key={p.id}
              role="tab"
              aria-selected={page === p.id}
              style={{ ...S.segBtn, ...S.tabBtn, ...(page === p.id ? S.segBtnOn : {}) }}
              onClick={() => setPage(p.id)}
            >
              {p.label}
            </button>
          ))}
        </div>

        <div style={S.row}>
          {page === "kickouts" ? (
            <div style={S.segmentSmall} role="group" aria-label="Half">
              {(["1H", "2H"] as const).map((h) => {
                const enabled = h === "1H" ? available.ht : available.ft;
                return (
                  <button
                    key={h}
                    aria-label={h === "1H" ? "1st half" : "2nd half"}
                    aria-pressed={half === h}
                    disabled={!enabled}
                    title={enabled ? undefined : "Available once the match is marked Full Time"}
                    style={{ ...S.segBtn, ...(half === h ? S.segBtnOn : {}), ...(enabled ? {} : S.segBtnOff) }}
                    onClick={() => enabled && setHalf(h)}
                  >
                    {h}
                  </button>
                );
              })}
            </div>
          ) : (
          <div style={S.segmentSmall} role="group" aria-label="Half">
            {(["HT", "FT"] as const).map((s) => {
              const enabled = s === "HT" ? available.ht : available.ft;
              return (
                <button
                  key={s}
                  aria-pressed={scope === s}
                  disabled={!enabled}
                  title={enabled ? undefined : "Available once the match is marked Full Time"}
                  style={{ ...S.segBtn, ...(scope === s ? S.segBtnOn : {}), ...(enabled ? {} : S.segBtnOff) }}
                  onClick={() => enabled && setScope(s)}
                >
                  {s}
                </button>
              );
            })}
          </div>
          )}

          {page !== "dashboard" && page !== "outcomes" && (
            <div style={S.segmentTeams} role="group" aria-label="Team">
              {(["FOR", "OPP"] as const).map((t) => {
                const name = t === "FOR" ? source.homeTeamName : source.awayTeamName;
                return (
                  <button
                    key={t}
                    aria-pressed={side === t}
                    style={{ ...S.segBtn, ...S.teamBtn, ...(side === t ? S.segBtnOn : {}) }}
                    onClick={() => setSide(t)}
                  >
                    {name}
                  </button>
                );
              })}
            </div>
          )}
        </div>
      </div>

      {page === "players" && (
        <div style={S.outcomeBar}>
          <div style={S.segment} role="group" aria-label="Player group">
            {PLAYER_GROUP_IDS.map((id) => (
              <button
                key={id}
                aria-pressed={playerGroup === id}
                style={{ ...S.segBtn, ...S.tabBtn, ...S.outcomeBtn, ...(playerGroup === id ? S.segBtnOn : {}) }}
                onClick={() => {
                  setPlayerGroup(id);
                  setPlayerPage(0);
                }}
              >
                {PLAYER_GROUP_LABEL[id]}
              </button>
            ))}
          </div>
          {playerView && playerView.navigation.length > 0 && (
            <>
              <div style={S.chipRow} role="group" aria-label="Player">
                {playerView.navigation.map((n, i) => (
                  <button
                    key={`${n.number ?? "x"}-${i}`}
                    aria-pressed={playerView.pageIndex === i}
                    aria-label={n.hasName ? `No. ${n.number ?? "—"} ${n.label}` : `No. ${n.number ?? "—"}`}
                    style={{ ...S.chip, ...(playerView.pageIndex === i ? S.chipOn : {}) }}
                    onClick={() => setPlayerPage(i)}
                  >
                    {n.number ?? "—"}
                  </button>
                ))}
              </div>
              <div style={S.playerNav}>
                <button aria-label="Previous player" disabled={playerView.pageIndex === 0} style={{ ...S.navBtn, ...(playerView.pageIndex === 0 ? S.segBtnOff : {}) }} onClick={() => setPlayerPage(playerView.pageIndex - 1)}>‹</button>
                <span style={S.navLabel}>
                  {playerView.navigation[playerView.pageIndex]?.label}
                  <small style={S.navSub}>{`No. ${playerView.navigation[playerView.pageIndex]?.number ?? "—"} · ${playerView.pageIndex + 1} of ${playerView.pageCount}`}</small>
                </span>
                <button aria-label="Next player" disabled={playerView.pageIndex >= playerView.pageCount - 1} style={{ ...S.navBtn, ...(playerView.pageIndex >= playerView.pageCount - 1 ? S.segBtnOff : {}) }} onClick={() => setPlayerPage(playerView.pageIndex + 1)}>›</button>
              </div>
            </>
          )}
        </div>
      )}

      {page === "outcomes" && (
        <div style={S.outcomeBar}>
          <div style={S.segment} role="group" aria-label="Outcome graphic">
            {OUTCOME_GRAPHIC_IDS.map((id) => (
              <button
                key={id}
                aria-pressed={outcome === id}
                style={{ ...S.segBtn, ...S.tabBtn, ...S.outcomeBtn, ...(outcome === id ? S.segBtnOn : {}) }}
                onClick={() => setOutcome(id)}
              >
                {outcomeGraphicLabel(id, source.sport)}
              </button>
            ))}
          </div>
        </div>
      )}

      <div style={S.body}>
        {state.phase === "rendering" && <span style={S.status}>Creating {pageTitle.toLowerCase()}…</span>}
        {state.phase === "error" && <span style={{ ...S.status, color: "#f85149" }}>{state.message}</span>}
        {state.phase === "ready" && <img
            src={state.url}
            alt={altText}
            style={page === "kickouts" ? { ...S.image, aspectRatio: `1080 / ${KICKOUT_MAP_HEIGHT}` } : page === "players" && playerView ? { ...S.image, aspectRatio: `1080 / ${playerAnalysisHeight(playerView)}` } : S.image}
          />}
      </div>

      {page === "outcomes" && possessionLine && <div style={S.possessionLine}>{possessionLine}</div>}

      <div style={S.actions}>
        <button
          style={{ ...S.primaryBtn, ...S.actionBtn, ...(state.phase !== "ready" ? S.btnDisabled : {}) }}
          disabled={state.phase !== "ready"}
          onClick={() => setShareOpen(true)}
        >
          {page === "players" ? "Share or Save Player Card" : "Share or Save Image"}
        </button>
        <button
          style={{ ...S.packBtn, ...S.actionBtn, ...(!crests ? S.btnDisabled : {}) }}
          disabled={!crests}
          onClick={() => setPackOpen(true)}
        >
          Share Analysis Pack
        </button>
      </div>

      {packOpen && (
        <MatchAnalysisPackSheet
          scope={scope}
          run={pack.run}
          notice={pack.notice}
          shareFallback={pack.shareFallback}
          failedDownloads={pack.failedDownloads}
          canShareMany={canShareMany}
          playerCount={playerPackCount}
          playerSide={side}
          playerTeamName={teamName}
          playerGroup={playerGroup}
          playerGroupName={PLAYER_GROUP_LABEL[playerGroup]}
          onPrepare={(b) => void pack.prepare(b)}
          onCancel={pack.cancel}
          onBack={pack.reset}
          onShare={pack.share}
          onDownloadAll={() => void pack.downloadAll()}
          onSaveOne={(f) => void pack.saveOne(f)}
          onClose={() => setPackOpen(false)}
        />
      )}


      {state.phase === "ready" && (
        <ShareSheet
          open={shareOpen}
          onClose={() => setShareOpen(false)}
          heading={`Share ${pageTitle}`}
          input={{ getBlob: async () => state.file, filename: state.file.name, title: shareTitle }}
        />
      )}
    </div>
  );
}

const S: Record<string, CSSProperties> = {
  overlay: { position: "fixed", inset: 0, zIndex: 1000, background: "#060b16", display: "flex", flexDirection: "column" },
  header: {
    display: "flex", alignItems: "center", justifyContent: "space-between",
    padding: "12px 14px", borderBottom: "1px solid #17324a", flexShrink: 0,
  },
  closeBtn: {
    background: "transparent", border: "1px solid #1c3a52", borderRadius: 8, color: "#dce8f4",
    fontSize: 14, fontWeight: 600, padding: "8px 12px", minHeight: 40, cursor: "pointer",
  },
  title: { color: "#dce8f4", fontSize: 16, fontWeight: 700 },
  headerSpacer: { width: 72 },
  controls: { display: "flex", flexDirection: "column", gap: 8, padding: "10px 12px 4px", flexShrink: 0 },
  row: { display: "flex", gap: 8, alignItems: "stretch" },
  segment: { display: "flex", background: "#0d1a2b", border: "1px solid #17324a", borderRadius: 12, padding: 3, gap: 3 },
  segmentSmall: { display: "flex", background: "#0d1a2b", border: "1px solid #17324a", borderRadius: 12, padding: 3, gap: 3, flexShrink: 0 },
  segmentTeams: { display: "flex", flex: 1, minWidth: 0, background: "#0d1a2b", border: "1px solid #17324a", borderRadius: 12, padding: 3, gap: 3 },
  segBtn: {
    flex: 1, minHeight: 40, minWidth: 44, border: "none", borderRadius: 9, background: "transparent",
    color: "#9fb3c8", fontSize: 14, fontWeight: 700, padding: "6px 10px", cursor: "pointer",
  },
  segBtnOn: { background: "#1f6f3f", color: "#ffffff" },
  segBtnOff: { opacity: 0.35, cursor: "default" },
  tabBtn: { fontSize: 11, padding: "6px 2px", minWidth: 0 },
  outcomeBar: { padding: "0 12px", flexShrink: 0 },
  outcomeBtn: { minHeight: 36 },
  chipRow: { display: "flex", gap: 8, overflowX: "auto", padding: "8px 0 2px", scrollbarWidth: "none" },
  chip: { flex: "0 0 auto", minWidth: 48, minHeight: 44, borderRadius: 12, border: "none", background: "#122338", color: "#dce8f4", fontSize: 18, fontWeight: 800, cursor: "pointer" },
  chipOn: { background: "#1f6f3f", color: "#ffffff" },
  playerNav: { display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8, padding: "4px 0" },
  navBtn: { flex: "0 0 52px", minHeight: 40, borderRadius: 10, border: "none", background: "#122338", color: "#dce8f4", fontSize: 22, fontWeight: 700, cursor: "pointer" },
  navLabel: { color: "#dce8f4", fontSize: 15, fontWeight: 800, textAlign: "center", lineHeight: 1.2, minWidth: 0, flex: 1, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" },
  navSub: { display: "block", color: "#8aa4bc", fontSize: 12, fontWeight: 600 },
  possessionLine: { color: "#8aa4bc", fontSize: 12, fontWeight: 500, lineHeight: 1.2, textAlign: "center", padding: "0 8px 2px", flexShrink: 0 },
  teamBtn: { minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" },
  body: { flex: 1, minHeight: 0, display: "flex", alignItems: "center", justifyContent: "center", padding: 6 },
  image: {
    maxWidth: "100%", maxHeight: "100%", aspectRatio: "1080 / 1350", objectFit: "contain",
    borderRadius: 12, boxShadow: "0 8px 30px rgba(0,0,0,0.5)",
  },
  status: { color: "#7a95ad", fontSize: 15, fontWeight: 600, textAlign: "center", padding: "0 24px" },
  actionBtn: { flex: 1, minWidth: 0 },
  packBtn: { minHeight: 52, borderRadius: 12, border: "1px solid #2ea043", background: "transparent", color: "#8be0a0", fontSize: 14, fontWeight: 700, cursor: "pointer", lineHeight: 1.15, padding: "0 8px" },
  actions: { display: "flex", gap: 8, padding: "12px 14px calc(12px + env(safe-area-inset-bottom, 0px))", borderTop: "1px solid #17324a", flexShrink: 0 },
  primaryBtn: {
    width: "100%", minHeight: 52, borderRadius: 12, border: "none", background: "#2ea043",
    color: "#ffffff", fontSize: 16, fontWeight: 700, cursor: "pointer",
  },
  btnDisabled: { opacity: 0.45, cursor: "default" },
};
