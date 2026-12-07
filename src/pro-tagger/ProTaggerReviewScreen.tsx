import { useState, useRef, useEffect, useMemo } from "react";
import type { CSSProperties } from "react";
import VisionStadiumBackground from "../components/VisionStadiumBackground";
import { exportReviewPdf, exportSnapshotPdf } from "../stats/reviewPdfExport";
import { exportWithClubCrests } from "./crest/pdf-crests";
import {
  proTaggerMatchToPdfInput,
  proTaggerMatchToSnapshotInput,
  toEventStatsReportEvents,
} from "./pro-tagger-review-adapter";
import type { ProTaggerSavedMatch } from "./pro-tagger-storage";
import type { ProTaggerSquadPlayer } from "./pro-tagger-session";
import { buildIntelligencePack } from "../stats/intelligencePack";
import type { IntelligencePack } from "../stats/intelligencePack";
import { IntelligencePackPreview } from "../stats/IntelligencePackPreview";
import type { LoggedMatchEvent } from "../core/stats/saved-match";
import { applyReviewKindEdit, editableKindsFor } from "./pro-tagger-review-edit";
import { findNearbyMapEvents } from "./pro-tagger-map-nearby";
import { NotesQuickPanel, getMatchNotes } from "../features/notes";
import { selectReviewEvents } from "../stats/review-selectors";
import { resolveEventMapOutcomeFill } from "./pro-tagger-event-map-outcome-color";
import { createPixiPitchSurface, exportPixiPitchSurfacePng } from "../core/pitch/create-pixi-pitch-surface";
import type { PixiPitchSurfaceHandle } from "../core/pitch/create-pixi-pitch-surface";
// Same shared engine Match Stats Review (StatsModeSurface.tsx) and Rapid
// Review (RapidReviewScreen.tsx) use for their ZONES toggle — raw,
// non-rotated classification of the already-filtered event set. No
// Event-Stats-specific zone logic exists or should be added here.
import { selectZoneOverlayModel } from "../stats/zones/zone-selectors";
import type { ZoneOverlayModel } from "../stats/zones/zone-types";
import type { ZoneOverlayStyle } from "../core/stats/draw-stats-zone-overlay";
import { ShareSheet } from "../features/shared/ShareSheet";
import { MatchAnalysisPreview } from "./dashboard/MatchAnalysisPreview";
import { dashboardAvailability } from "./dashboard/htFtDashboardView";
import { mapSourceFromSavedMatch, type MatchMapSource } from "./dashboard/matchMapPerspective";
import type { MatchEventKind } from "../core/stats/stats-event-model";
import { formatMatchClock } from "../core/match/match-state-store";
import { computeScoreSide, computeScorelineSnapshot } from "./pro-tagger-score";
import { deriveDisciplineModel } from "./pro-tagger-discipline";

// ── Helpers ───────────────────────────────────────────────────────────────────

function deriveStageLabel(
  matchState: ProTaggerSavedMatch["restoreContext"]["matchState"],
): "Half Time" | "Full Time" {
  return matchState === "HALF_TIME" ? "Half Time" : "Full Time";
}

// P0-2: a Review player correction (saveProEdit) must resolve the edited
// jersey number against the event's own team roster and write the matching
// stable player id — never leave the pre-edit playerId in place once the
// name/number it pointed at has changed underneath it, since that id also
// drives discipline lockout, Player Influence, and corrected-event display
// elsewhere. Jersey number is the stable, structured field the edit form
// exposes (unlike the free-text name field), so it — not display text — is
// what's matched against the roster; when no roster entry has that number,
// the id is cleared rather than left stale.
//
// DIFF-AUDIT FIX: the roster to search must NOT be chosen from the event's
// raw teamSide. Several capture families store teamSide as something other
// than the tagged player's own squad — a restart CONCEDED event stores the
// restart OWNER's side (see resolveRestartOutcome, pro-tagger-adapter.ts),
// and TURNOVER_LOST is deliberately always stored with teamSide "FOR"
// regardless of which team actually lost the ball — so raw teamSide can
// name the wrong team's roster entirely. The event's own squadId is
// authoritative instead: the live player picker sets it from the squad it
// was actually showing at selection time (ProTaggerPlayerPicker.tap, wired
// from session.homeSquad.id / session.awaySquad.id in ProTaggerLiveScreen),
// before any adapter-side ownership rewrite — so it always names the
// player's real squad. Only when squadId is absent or matches neither saved
// squad (a legacy event predating squadId) does this fall back to raw
// teamSide, preserving the prior behaviour for that shape.
function resolveEventRoster(
  match: Pick<ProTaggerSavedMatch, "homeSquad" | "awaySquad" | "homeSquadLiveState" | "awaySquadLiveState">,
  event: Pick<LoggedMatchEvent, "teamSide" | "squadId">,
): readonly ProTaggerSquadPlayer[] {
  if (event.squadId != null) {
    if (event.squadId === match.homeSquad.id) return match.homeSquadLiveState;
    if (event.squadId === match.awaySquad.id) return match.awaySquadLiveState;
  }
  // Legacy fallback — no usable squadId: the safest existing behaviour.
  return event.teamSide === "FOR" ? match.homeSquadLiveState : match.awaySquadLiveState;
}

export function resolveRosterPlayerId(
  match: Pick<ProTaggerSavedMatch, "homeSquad" | "awaySquad" | "homeSquadLiveState" | "awaySquadLiveState">,
  event: Pick<LoggedMatchEvent, "teamSide" | "squadId">,
  editedPlayerNumber: number | undefined,
): string | undefined {
  if (editedPlayerNumber == null) return undefined;
  const roster = resolveEventRoster(match, event);
  return roster.find((p) => p.number === editedPlayerNumber)?.id;
}

const SPORT_LABEL: Record<string, string> = {
  gaelic:          "Gaelic Football",
  ladies_football: "Ladies Football",
  hurling:         "Hurling",
  camogie:         "Camogie",
};

const MATCH_TYPE_LABEL: Record<string, string> = {
  league:       "League",
  championship: "Championship",
  friendly:     "Friendly",
  training:     "Training",
};

function fmtDate(ts: number): string {
  const d = new Date(ts);
  return d.toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" });
}

function getProPitchSport(
  sport: ProTaggerSavedMatch["sport"],
): "gaelic" | "hurling" | "camogie" | "soccer" {
  return sport === "ladies_football" ? "gaelic" : sport;
}

function getProEventTypeLabel(kind: MatchEventKind): string {
  if (kind === "KICKOUT_CONCEDED")    return "KICKOUT LOST";
  if (kind === "KICKOUT_WON")         return "KICKOUT WON";
  if (kind === "TURNOVER_LOST")       return "TURNOVER LOST";
  if (kind === "TURNOVER_WON")        return "TURNOVER WON";
  if (kind === "FORTY_FIVE_WON")      return "45/65 WON";
  if (kind === "FORTY_FIVE_CONCEDED") return "45/65 LOST";
  if (kind === "SIDELINE_WON")        return "SIDELINE WON";
  if (kind === "SIDELINE_CONCEDED")   return "SIDELINE LOST";
  if (kind === "YELLOW_CARD")         return "YELLOW CARD";
  if (kind === "SIN_BIN")             return "SIN BIN";
  if (kind === "RED_CARD")            return "RED CARD";
  return kind;
}

// ── Pitch review filter config ────────────────────────────────────────────────

type ReviewHalf     = "FULL" | "H1" | "H2";
type ReviewTeam     = "ALL"  | "FOR" | "OPP";
type ReviewCategory =
  | "ALL" | "SCORES" | "SHOTS" | "WIDES"
  | "TURNOVERS" | "KICKOUTS" | "FREES";

const FILTER_KINDS: Record<Exclude<ReviewCategory, "ALL">, readonly MatchEventKind[]> = {
  SCORES:    ["GOAL", "POINT", "TWO_POINTER", "FORTY_FIVE_TWO_POINT", "FREE_SCORED"],
  SHOTS:     ["SHOT"],
  WIDES:     ["WIDE"],
  TURNOVERS: ["TURNOVER_WON", "TURNOVER_LOST"],
  KICKOUTS:  ["KICKOUT_WON", "KICKOUT_CONCEDED"],
  FREES:     ["FREE_WON", "FREE_CONCEDED", "FREE_SCORED", "FREE_MISSED",
              "GOAL", "POINT", "TWO_POINTER", "FORTY_FIVE_TWO_POINT", "WIDE"],
};

// ── Event Map zone overlay presentation ────────────────────────────────────────
// Event Stats Review-only override: passed to PixiPitchSurfaceHandle's
// setZoneOverlayModel as its second argument. draw-stats-zone-overlay.ts's
// DEFAULT_ZONE_OVERLAY_STYLE (what Match Stats' StatsModeSurface.tsx and
// Rapid Capture's RapidReviewScreen.tsx get by omitting this argument) is
// untouched and unaffected by this object. Roughly 2x the default boundary
// strength (with the empty-zone floor raised the most, so the 3x3 grid reads
// as nine areas even on a sparse filtered set), a more modest ~1.5x fill and
// hotspot boost, and stronger badge contrast — presentation only, no change
// to zone geometry/classification or to marker rendering.
const EVENT_MAP_ZONE_OVERLAY_STYLE: Partial<ZoneOverlayStyle> = {
  emptyBorderAlpha:            0.05,
  emptyFillAlpha:               0.003,
  borderAlphaBase:              0.09,
  borderAlphaActivity:          0.22,
  fillAlphaBase:                0.006,
  fillAlphaActivity:            0.04,
  hotspotBorderBoost:           0.08,
  hotspotFillBoost:             0.02,
  hotspotGlowBase:              0.032,
  hotspotGlowActivity:          0.055,
  hotspotRingBase:              0.16,
  hotspotRingActivity:          0.1,
  badgeBackgroundAlpha:         0.6,
  badgeBackgroundAlphaHotspot:  0.72,
  badgeBorderAlpha:             0.4,
  badgeBorderAlphaHotspot:      0.5,
};

// ── Pitch canvas sub-component ────────────────────────────────────────────────

function PitchCanvas({
  events,
  sport,
  onMarkerTap,
  zoneOverlayModel,
  onHandleReady,
}: {
  events: readonly LoggedMatchEvent[];
  sport: "gaelic" | "hurling" | "camogie" | "soccer";
  onMarkerTap?: (eventId: string) => void;
  /** Same ZoneOverlayModel | null contract handleRef.setZoneOverlayModel takes
   *  in StatsModeSurface.tsx's Match Stats Review / RapidReviewScreen.tsx's
   *  Rapid Review — null hides the overlay. */
  zoneOverlayModel?: ZoneOverlayModel | null;
  /** Exposes the underlying PixiPitchSurfaceHandle to the parent so it can
   * drive the unified Share sheet's capture adapter. */
  onHandleReady?: (handle: PixiPitchSurfaceHandle | null) => void;
}) {
  const hostRef        = useRef<HTMLDivElement>(null);
  const handleRef      = useRef<PixiPitchSurfaceHandle | null>(null);
  const eventsRef      = useRef(events);
  eventsRef.current    = events;
  const onMarkerTapRef = useRef(onMarkerTap);
  onMarkerTapRef.current = onMarkerTap;
  const onHandleReadyRef = useRef(onHandleReady);
  onHandleReadyRef.current = onHandleReady;

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    let disposed = false;
    const stableTap = onMarkerTapRef.current
      ? (id: string) => onMarkerTapRef.current?.(id)
      : undefined;
    void createPixiPitchSurface(host, {
      sport,
      canLogEvents: false,
      onMarkerTap: stableTap,
    }).then((h) => {
      if (disposed) { h.destroy(); return; }
      handleRef.current = h;
      h.setEvents(eventsRef.current);
      onHandleReadyRef.current?.(h);
    });
    return () => {
      disposed = true;
      handleRef.current?.destroy();
      handleRef.current = null;
      onHandleReadyRef.current?.(null);
    };
  // onMarkerTap intentionally omitted: stableTap is built once from the ref
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sport]);

  useEffect(() => {
    handleRef.current?.setEvents(events);
  }, [events]);

  useEffect(() => {
    handleRef.current?.setZoneOverlayModel(zoneOverlayModel ?? null, EVENT_MAP_ZONE_OVERLAY_STYLE);
  }, [zoneOverlayModel]);

  return <div ref={hostRef} style={{ width: "100%", height: "100%", overflow: "hidden" }} />;
}

// ── Types ─────────────────────────────────────────────────────────────────────

type ExportKey    = "full" | "ht" | "ft";
type ExportResult = { ok: boolean; text: string };

interface Props {
  match: ProTaggerSavedMatch;
  onBack: () => void;
  /**
   * Called with the corrected match whenever an in-review edit or delete changes
   * the event log. The caller owns persistence: the live screen folds it back into
   * its own in-memory event log (which its own save/autosave paths already persist),
   * while the saved-matches review screen has no live state and must write it to
   * storage itself. Without this, edits/deletes only ever lived in local component
   * state and vanished the moment Review was closed. Returning false means the
   * caller could not store the change (it has told the coach why), so Review
   * keeps showing the match as it is stored.
   */
  onMatchUpdate: (updatedMatch: ProTaggerSavedMatch) => boolean | void;
}

// ── Main component ────────────────────────────────────────────────────────────

export function ProTaggerReviewScreen({ match: _match, onBack, onMatchUpdate }: Props) {
  const [exporting, setExporting]           = useState<ExportKey | null>(null);
  const [results, setResults]               = useState<Partial<Record<ExportKey, ExportResult>>>({});
  const [packGenerating, setPackGenerating] = useState(false);
  const [pack, setPack]                     = useState<IntelligencePack | null>(null);
  const [previewOpen, setPreviewOpen]       = useState(false);
  const [analysisSource, setAnalysisSource] = useState<MatchMapSource | null>(null);
  // Set only by the Snapshot "View Match Analysis" links; the general entry keeps the default scope.
  const [analysisScope, setAnalysisScope] = useState<"HT" | "FT" | undefined>(undefined);
  const [mapOpen,     setMapOpen]           = useState(false);
  const [mapShareOpen, setMapShareOpen]     = useState(false);
  const pitchHandleRef = useRef<PixiPitchSurfaceHandle | null>(null);

  // ── Review filter state ────────────────────────────────────────────────────
  const [reviewHalf,     setReviewHalf]     = useState<ReviewHalf>("FULL");
  const [reviewTeam,     setReviewTeam]     = useState<ReviewTeam>("ALL");
  const [reviewCategory, setReviewCategory] = useState<ReviewCategory>("ALL");
  // Mirrors StatsModeSurface.tsx's showReviewZones / RapidReviewScreen.tsx's
  // showReviewZones toggle exactly — same default (off), same scope (the
  // currently filtered event set).
  const [showEventMapZones, setShowEventMapZones] = useState(false);

  // ── Event Map marker tap state ─────────────────────────────────────────────
  const [selectedMapEventId,   setSelectedMapEventId]   = useState<string | null>(null);
  // The marker the coach tapped: the "at this spot" list is built around it,
  // so switching between the events listed there keeps the same list.
  const [mapTapAnchorId,       setMapTapAnchorId]       = useState<string | null>(null);
  const pitchAreaRef = useRef<HTMLDivElement>(null);
  const [deleteConfirmPending, setDeleteConfirmPending] = useState(false);
  const [proEditMode,          setProEditMode]          = useState(false);
  const [proEditKind,          setProEditKind]          = useState<MatchEventKind>("GOAL");
  const [proEditPlayerName,    setProEditPlayerName]    = useState("");
  const [proEditPlayerNumber,  setProEditPlayerNumber]  = useState("");
  // Why the last Save was refused (pro-tagger-review-edit.ts); null when none.
  const [proEditError,         setProEditError]         = useState<string | null>(null);
  // localMatch holds a mutated copy of the match after in-session edits/deletes.
  // It shadows _match so every export path sees the same data.
  const [localMatch,           setLocalMatch]           = useState<ProTaggerSavedMatch | null>(null);

  // Active match: localMatch (post-delete) > prop match.
  // All exports, PDFs, snapshots, and Intelligence Pack read from this value.
  const match = localMatch ?? _match;

  // Reset local-delete state when the underlying match changes (prop swap).
  useEffect(() => {
    setLocalMatch(null);
    setSelectedMapEventId(null);
  }, [_match.id]);

  // Reset delete-confirm and edit state whenever the selected event changes.
  useEffect(() => {
    setDeleteConfirmPending(false);
    setProEditMode(false);
    setProEditError(null);
  }, [selectedMapEventId]);

  // Clear selection when the Event Map board is closed.
  useEffect(() => {
    if (!mapOpen) setSelectedMapEventId(null);
  }, [mapOpen]);

  const pitchSport = getProPitchSport(match.sport);
  const isHurling  = match.sport === "hurling" || match.sport === "camogie";
  const koLabel    = isHurling ? "P/O" : "K/O";

  const filteredEvents = useMemo(
    () => selectReviewEvents(match.events, {
      half:               reviewHalf,
      segment:            "ALL",
      teamSide:           reviewTeam,
      category:           reviewCategory,
      categoryKinds:      FILTER_KINDS,
      zone:               "FULL",
      attackingDirection: "RIGHT",
    }),
    [match.events, reviewHalf, reviewTeam, reviewCategory],
  );

  // Event Map marker colour only: for Kickouts/Turnovers, distinguishes a
  // won/retained outcome (purple) from a lost/conceded outcome (red) for
  // whichever team the map is currently filtered to. No-op when the map
  // isn't filtered to a single team, or for any other event kind.
  const mapMarkerEvents = useMemo(() => {
    const viewedTeam = reviewTeam === "FOR" || reviewTeam === "OPP" ? reviewTeam : null;
    if (viewedTeam == null) return filteredEvents;
    return filteredEvents.map((event) => {
      const fillOverride = resolveEventMapOutcomeFill(event, viewedTeam);
      return fillOverride ? { ...event, fillOverride } : event;
    });
  }, [filteredEvents, reviewTeam]);

  // Same call StatsModeSurface.tsx / RapidReviewScreen.tsx make for their
  // zone overlay model — the already-filtered event set, no separate
  // Event-Stats zone aggregation.
  const eventMapZoneOverlayModel: ZoneOverlayModel = useMemo(
    () => selectZoneOverlayModel(filteredEvents),
    [filteredEvents],
  );

  // ── Selected event derivations ─────────────────────────────────────────────
  const selectedMapEvent = selectedMapEventId == null
    ? null
    : match.events.find((e) => e.id === selectedMapEventId) ?? null;

  const mapEventTeamLabel = (e: LoggedMatchEvent) =>
    e.team === "HOME"
      ? match.homeTeamName
      : e.team === "AWAY"
        ? match.awayTeamName
        : e.teamSide === "FOR"
          ? match.homeTeamName
          : match.awayTeamName;
  const selectedMapTeamLabel = selectedMapEvent == null ? null : mapEventTeamLabel(selectedMapEvent);

  // Other events at the tapped spot, from the current filtered view. A later
  // marker can cover an earlier one (or two share coordinates); listing them
  // here keeps every event reachable. Empty for an isolated marker.
  const mapTapAnchor = mapTapAnchorId == null ? null : match.events.find((e) => e.id === mapTapAnchorId) ?? null;
  const mapSpotEvents = (() => {
    if (!mapTapAnchor || !selectedMapEvent) return [];
    const host = pitchAreaRef.current;
    const nearby = findNearbyMapEvents(mapTapAnchor, filteredEvents, { width: host?.clientWidth ?? 0, height: host?.clientHeight ?? 0 });
    if (!nearby.some((e) => e.id === selectedMapEvent.id)) nearby.unshift(selectedMapEvent);
    return nearby.length > 1 ? nearby : [];
  })();
  const mapSpotShowHalf = new Set(mapSpotEvents.map((e) => e.period)).size > 1;
  const mapSpotShowTeam = new Set(mapSpotEvents.map(mapEventTeamLabel)).size > 1;

  // Opening a marker or picking an event at its spot changes only which event
  // the panel shows; any pending delete confirmation or open edit form is
  // cleared in the same update so it can never apply to the newly shown event.
  const showMapEvent = (id: string, fromMarker: boolean) => {
    setDeleteConfirmPending(false);
    setProEditMode(false);
    setProEditError(null);
    if (fromMarker) setMapTapAnchorId(id);
    setSelectedMapEventId(id);
  };

  const selectedMapPlayerLabel = selectedMapEvent == null
    ? null
    : selectedMapEvent.playerName
      ? (selectedMapEvent.playerNumber
          ? `#${selectedMapEvent.playerNumber} ${selectedMapEvent.playerName}`
          : selectedMapEvent.playerName)
      : "No player";

  // Builds the corrected match object, applies it locally, and propagates it to
  // the owning screen (live in-memory state or saved-match storage) so the edit
  // survives closing Review, reopening it, and every export generated afterwards.
  function commitEventsChange(updatedEvents: LoggedMatchEvent[]): void {
    const updated: ProTaggerSavedMatch = {
      ...match,
      // Ladies Football: fix the match's discipline model from its cards BEFORE this edit, the
      // first time it is written, so deleting or changing a card can never switch the reading.
      ...(match.sport === "ladies_football" && !match.disciplineModel ? { disciplineModel: deriveDisciplineModel(match.events) } : {}),
      events:            updatedEvents,
      eventCount:        updatedEvents.length,
      scorelineSnapshot: computeScorelineSnapshot(updatedEvents, match.homeTeamName, match.awayTeamName),
    };
    if (onMatchUpdate(updated) === false) return;
    setLocalMatch(updated);
  }

  const deleteSelectedMapEvent = () => {
    if (!selectedMapEventId) return;
    const targetId = selectedMapEventId;
    const updatedEvents = match.events.filter((e) => e.id !== targetId);
    commitEventsChange(updatedEvents);
    setSelectedMapEventId(null);
    setDeleteConfirmPending(false);
  };

  const openProEdit = () => {
    if (!selectedMapEvent) return;
    setProEditKind(selectedMapEvent.type);
    setProEditPlayerName(selectedMapEvent.playerName ?? "");
    setProEditPlayerNumber(selectedMapEvent.playerNumber != null ? String(selectedMapEvent.playerNumber) : "");
    setProEditError(null);
    setProEditMode(true);
  };

  const saveProEdit = () => {
    if (!selectedMapEventId) return;
    const target = match.events.find((e) => e.id === selectedMapEventId);
    if (!target) return;
    const num = parseInt(proEditPlayerNumber, 10);
    const resolvedNumber = Number.isFinite(num) && num > 0 ? num : undefined;
    const editedName = proEditPlayerName.trim() || undefined;
    // Type changes are limited to what the event already determines; an
    // unsafe change is refused with its reason and nothing is saved.
    const outcome = applyReviewKindEdit(
      target, proEditKind, match.sport, resolvedNumber != null || editedName != null,
      { home: match.homeSquad.id, away: match.awaySquad.id },
    );
    if (!outcome.ok || !outcome.event) {
      setProEditError(outcome.reason);
      return;
    }
    const edited = outcome.event;
    const updatedEvents = match.events.map((e) =>
      e.id === selectedMapEventId
        ? {
            ...edited,
            playerName:   editedName,
            playerNumber: resolvedNumber,
            // Resolve against the roster rather than carrying over the
            // pre-edit id — see resolveRosterPlayerId. Cleared (not stale)
            // when the edited number matches no roster entry. Roster choice
            // is squadId-first (falls back to raw teamSide only when
            // squadId is unusable) — see resolveEventRoster.
            playerId:     resolveRosterPlayerId(match, edited, resolvedNumber),
          }
        : e,
    );
    commitEventsChange(updatedEvents);
    setProEditMode(false);
  };

  // ── Export helpers ─────────────────────────────────────────────────────────
  const hasFirstHalfEvents = match.events.some((e) => e.period === "1H");
  const busy = exporting !== null;
  // Match Analysis availability follows the saved match's own state: HT
  // once the first half is complete, FT (inside the screen) only once marked
  // Full Time. A record with no match state never offers it.
  const recordedMatchState = match.restoreContext?.matchState;
  const analysisAvail = dashboardAvailability(recordedMatchState);

  function openMatchAnalysis() {
    if (!analysisAvail.ht) return;
    setAnalysisScope(undefined);
    setAnalysisSource(mapSourceFromSavedMatch(match));
  }

  function openMatchAnalysisAt(scope: "HT" | "FT") {
    if (scope === "HT" ? !analysisAvail.ht : !analysisAvail.ft) return;
    setAnalysisScope(scope);
    setAnalysisSource(mapSourceFromSavedMatch(match));
  }

  const analysisLinkReason = (scope: "HT" | "FT"): string | undefined =>
    (scope === "HT" ? analysisAvail.ht : analysisAvail.ft) ? undefined
      : recordedMatchState == null ? "Not available · match state not recorded"
      : scope === "HT" ? "Not available · first half not complete"
      : "Not available · match not marked Full Time";

  function setResult(key: ExportKey, result: ExportResult) {
    setResults((prev) => ({ ...prev, [key]: result }));
  }

  function handleFullReview() {
    if (busy) return;
    setExporting("full");
    setResult("full", { ok: true, text: "" });
    void exportWithClubCrests(proTaggerMatchToPdfInput(match), { home: match.homeSquad, away: match.awaySquad }, exportReviewPdf)
      .then(() => setResult("full", { ok: true, text: "Exported" }))
      .catch(() => setResult("full", { ok: false, text: "Export failed" }))
      .finally(() => setExporting(null));
  }

  function handleHtSnapshot() {
    if (busy || !hasFirstHalfEvents) return;
    setExporting("ht");
    setResult("ht", { ok: true, text: "" });
    void exportWithClubCrests(proTaggerMatchToSnapshotInput(match, "HALF_TIME_SNAPSHOT"), { home: match.homeSquad, away: match.awaySquad }, exportSnapshotPdf)
      .then(() => setResult("ht", { ok: true, text: "Exported" }))
      .catch(() => setResult("ht", { ok: false, text: "Export failed" }))
      .finally(() => setExporting(null));
  }

  function handleFtSnapshot() {
    if (busy) return;
    setExporting("ft");
    setResult("ft", { ok: true, text: "" });
    void exportWithClubCrests(proTaggerMatchToSnapshotInput(match, "FULL_TIME_SNAPSHOT"), { home: match.homeSquad, away: match.awaySquad }, exportSnapshotPdf)
      .then(() => setResult("ft", { ok: true, text: "Exported" }))
      .catch(() => setResult("ft", { ok: false, text: "Export failed" }))
      .finally(() => setExporting(null));
  }

  function handleGeneratePack() {
    if (packGenerating || busy) return;
    setPackGenerating(true);
    const stageLabel = deriveStageLabel(match.restoreContext.matchState);
    const homeScore  = computeScoreSide(match.events, "FOR");
    const awayScore  = computeScoreSide(match.events, "OPP");
    void buildIntelligencePack({
      stageLabel,
      homeTeamName: match.homeTeamName || "Home",
      awayTeamName: match.awayTeamName || "Away",
      venueLabel:   match.venue || "",
      clockLabel:   stageLabel,
      homeScore,
      awayScore,
      events:       toEventStatsReportEvents(match.events),
      sport:        match.sport,
    })
      .then((result) => {
        setPack(result);
        setPreviewOpen(true);
      })
      .catch(() => { /* canvas unavailable — silently ignore */ })
      .finally(() => setPackGenerating(false));
  }

  function downloadMatchJson(m: ProTaggerSavedMatch, filenameSuffix = "") {
    const json = JSON.stringify(m, null, 2);
    const blob = new Blob([json], { type: "application/json" });
    const url  = URL.createObjectURL(blob);
    const a    = document.createElement("a");
    a.href     = url;
    const home = (m.homeTeamName || "home").replace(/[^a-z0-9]+/gi, "-").slice(0, 20);
    const away = (m.awayTeamName || "away").replace(/[^a-z0-9]+/gi, "-").slice(0, 20);
    const date = new Date(m.createdAt).toISOString().slice(0, 10);
    a.download = `paircvision-pro-${home}-v-${away}-${date}${filenameSuffix}.json`;
    a.click();
    URL.revokeObjectURL(url);
  }

  function handleExportJson() {
    downloadMatchJson(match);
  }

  const metaParts: string[] = [
    SPORT_LABEL[match.sport]          ?? match.sport,
    MATCH_TYPE_LABEL[match.matchType] ?? match.matchType,
    ...(match.venue ? [match.venue]   : []),
    fmtDate(match.createdAt),
  ];

  const packBusy   = packGenerating || busy;
  const stageLabel = deriveStageLabel(match.restoreContext.matchState);

  const categoryOptions: { id: ReviewCategory; label: string }[] = [
    { id: "ALL",       label: "ALL"   },
    { id: "SCORES",    label: "SCORES" },
    { id: "SHOTS",     label: "SHOTS" },
    { id: "WIDES",     label: "WIDES" },
    { id: "TURNOVERS", label: "T/O"   },
    { id: "KICKOUTS",  label: koLabel },
    { id: "FREES",     label: "FREES" },
  ];

  return (
    <div style={S.shell}>
      <VisionStadiumBackground variant="training" />
      <div style={S.contentWrap}>
      {/* ── Header ───────────────────────────────────────────────────── */}
      <div style={S.header}>
        <button style={S.backBtn} onClick={onBack}>← Event Stats</button>
        <span style={S.title}>Review</span>
        <span style={S.headerBadge}>Event</span>
      </div>

      <div style={S.body}>
        {/* ── Match card ───────────────────────────────────────────────── */}
        <div style={S.matchCard}>
          <div style={S.teams}>
            <span style={S.teamName}>{match.homeTeamName || "Home"}</span>
            <span style={S.vs}>v</span>
            <span style={S.teamName}>{match.awayTeamName || "Away"}</span>
          </div>
          <div style={S.scoreline}>{match.scorelineSnapshot}</div>
          <div style={S.meta}>
            {metaParts.map((part, i) => (
              <span key={i} style={S.metaItem}>{part}</span>
            ))}
          </div>
          <div style={S.eventCount}>{match.eventCount} events</div>
        </div>

        {/* ── Event Map card ────────────────────────────────────────────── */}
        <button style={S.eventMapCard} onClick={() => setMapOpen(true)}>
          <div style={S.eventMapInfo}>
            <span style={S.eventMapTitle}>Event Map</span>
            <span style={S.eventMapDesc}>
              {match.eventCount} event{match.eventCount !== 1 ? "s" : ""} · tap to open full board
            </span>
          </div>
          <span style={S.eventMapArrow}>→</span>
        </button>

        {/* ── Voice Notes ───────────────────────────────────────────────── */}
        {(() => {
          const noteCount = getMatchNotes(match.id).length;
          return (
            <>
              <div style={S.sectionLabel}>
                Voice Notes{noteCount > 0 ? ` (${noteCount})` : ""}
              </div>
              <div style={S.voiceNotesCard}>
                <NotesQuickPanel
                  matchContext={{ matchId: match.id, half: 1, matchClockMs: 0 }}
                  readonly={true}
                  notesMatchId={match.id}
                />
              </div>
            </>
          );
        })()}

        {/* ── Intelligence Pack (primary action) ───────────────────────── */}
        <div style={S.sectionLabel}>Intelligence Pack</div>

        <div style={S.packCard}>
          <div style={S.packInfo}>
            <span style={S.packTitle}>Generate Intelligence Pack</span>
            <span style={S.packDesc}>
              3 coaching cards · Possession Outcomes · Match Intelligence
            </span>
          </div>
          <button
            style={{ ...S.packBtn, ...(packBusy ? S.packBtnBusy : {}) }}
            onClick={handleGeneratePack}
            disabled={packBusy}
          >
            {packGenerating ? "Generating…" : "Generate"}
          </button>
        </div>

        {/* ── Match Analysis (portrait PNGs) ─────────────────────────────── */}
        <div style={S.sectionLabel}>Match Analysis</div>

        <ExportRow
          label="Match Analysis (PNG)"
          description={analysisAvail.ft
            ? "Dashboard, Scoring Map and Turnover Map · HT or FT · share or save"
            : "Dashboard, Scoring Map and Turnover Map · first half · share or save"}
          loading={false}
          result={undefined}
          disabled={!analysisAvail.ht}
          disabledReason={
            analysisAvail.ht ? undefined
              : recordedMatchState == null ? "Match state not recorded for this saved match"
              : "Available once the first half is complete"
          }
          onClick={openMatchAnalysis}
        />

        {/* ── Match Data ────────────────────────────────────────────────── */}
        <div style={S.sectionLabel}>Match Data</div>

        <ExportRow
          label="Export Match JSON"
          description="Download full match data as JSON"
          loading={false}
          result={undefined}
          disabled={false}
          onClick={handleExportJson}
        />

        {/* ── PDF Export (secondary) ────────────────────────────────────── */}
        <div style={S.sectionLabel}>PDF Export</div>

        <ExportRow
          label="Full Review PDF"
          description="37+ pages · complete match analysis"
          loading={exporting === "full"}
          result={results.full}
          disabled={busy && exporting !== "full"}
          onClick={handleFullReview}
        />

        <ExportRow
          label="HT Snapshot PDF"
          description="5 pages · first-half debrief"
          loading={exporting === "ht"}
          result={results.ht}
          disabled={(busy && exporting !== "ht") || !hasFirstHalfEvents}
          disabledReason={!hasFirstHalfEvents ? "No first-half events" : undefined}
          onClick={handleHtSnapshot}
        />

        <ExportRow
          label="View HT Match Analysis"
          description="Dashboard, maps and outcomes · first half"
          loading={false}
          result={undefined}
          disabled={!analysisAvail.ht}
          disabledReason={analysisLinkReason("HT")}
          onClick={() => openMatchAnalysisAt("HT")}
        />

        <ExportRow
          label="FT Snapshot PDF"
          description="8 pages · full-match summary"
          loading={exporting === "ft"}
          result={results.ft}
          disabled={busy && exporting !== "ft"}
          onClick={handleFtSnapshot}
        />

        <ExportRow
          label="View FT Match Analysis"
          description="Dashboard, maps and outcomes · full match"
          loading={false}
          result={undefined}
          disabled={!analysisAvail.ft}
          disabledReason={analysisLinkReason("FT")}
          onClick={() => openMatchAnalysisAt("FT")}
        />

        <span style={S.footNote}>
          PDF opens or downloads depending on your browser.
        </span>
      </div>
      </div>

      {/* ── Full-screen Pixi board ───────────────────────────────────── */}
      {mapOpen && (
        <div style={B.shell}>
          <div style={B.header}>
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
              <button style={B.backBtn} onClick={() => setMapOpen(false)}>← Review</button>
              <button
                type="button"
                style={B.backBtn}
                onClick={() => setMapShareOpen(true)}
                aria-label="Share pitch map image"
              >
                Share
              </button>
            </div>
            <div style={B.headerCenter}>
              <span style={B.headerTeams}>
                {match.homeTeamName || "Home"} v {match.awayTeamName || "Away"}
              </span>
              <span style={B.headerMeta}>
                {[match.scorelineSnapshot, match.venue, fmtDate(match.createdAt)]
                  .filter(Boolean).join(" · ")}
              </span>
            </div>
          </div>
          <div style={B.filterRow}>
            {(["FULL", "H1", "H2"] as const).map((h) => (
              <button
                key={h}
                style={{ ...B.chip, ...(reviewHalf === h ? B.chipActive : {}) }}
                onClick={() => setReviewHalf(h)}
              >
                {h === "FULL" ? "ALL" : h}
              </button>
            ))}
            <div style={B.chipSep} />
            {(["ALL", "FOR", "OPP"] as const).map((t) => (
              <button
                key={t}
                style={{ ...B.chip, ...(reviewTeam === t ? B.chipActive : {}) }}
                onClick={() => setReviewTeam(t)}
              >
                {t}
              </button>
            ))}
            <div style={B.chipSep} />
            {categoryOptions.map(({ id, label }) => (
              <button
                key={id}
                style={{ ...B.chip, ...(reviewCategory === id ? B.chipActive : {}) }}
                onClick={() => setReviewCategory(id)}
              >
                {label}
              </button>
            ))}
            <div style={B.chipSep} />
            <button
              type="button"
              style={{ ...B.chip, ...(showEventMapZones ? B.chipActive : {}) }}
              onClick={() => setShowEventMapZones((prev) => !prev)}
              aria-pressed={showEventMapZones}
              aria-label="Toggle event map zones overlay"
            >
              ZONES
            </button>
          </div>
          <div style={B.pitchArea} ref={pitchAreaRef}>
            <PitchCanvas
              events={mapMarkerEvents}
              sport={pitchSport}
              onMarkerTap={(id) => showMapEvent(id, true)}
              zoneOverlayModel={showEventMapZones ? eventMapZoneOverlayModel : null}
              onHandleReady={(h) => { pitchHandleRef.current = h; }}
            />
          </div>
          <ShareSheet
            open={mapShareOpen}
            onClose={() => setMapShareOpen(false)}
            heading="Share Pitch Map"
            input={{
              getBlob: async () => {
                const blob = await exportPixiPitchSurfacePng(pitchHandleRef.current);
                if (!blob) throw new Error("Pitch map snapshot capture failed");
                return blob;
              },
              filename: `${match.homeTeamName || "home"}-${match.awayTeamName || "away"}-event-map.png`,
              title: `${match.homeTeamName || "Home"} v ${match.awayTeamName || "Away"} · Event Map`,
            }}
          />
          <div style={B.footer}>
            {filteredEvents.length} event{filteredEvents.length !== 1 ? "s" : ""}
          </div>

          {/* ── Event detail / edit card ──────────────────────────────── */}
          {selectedMapEvent ? (
            <div style={B.sheet}>
              <div style={B.sheetHandle} />
              <div style={B.sheetInner}>
                <div style={B.sheetHead}>
                  <span style={B.sheetTitle}>{proEditMode ? "Edit event" : "Event detail"}</span>
                  <button
                    style={B.sheetClose}
                    onClick={() => {
                      if (proEditMode) {
                        setProEditMode(false);
                      } else {
                        setSelectedMapEventId(null);
                        setMapTapAnchorId(null);
                      }
                    }}
                    aria-label="Close"
                  >
                    ×
                  </button>
                </div>
                {proEditMode ? (
                  <div style={B.editForm}>
                    <div style={B.editField}>
                      <label style={B.editLabel}>Type</label>
                      <select
                        style={B.editSelect}
                        value={proEditKind}
                        onChange={(e) => setProEditKind(e.target.value as MatchEventKind)}
                      >
                        {editableKindsFor(selectedMapEvent, match.sport).map((k) => (
                          <option key={k} value={k}>{getProEventTypeLabel(k)}</option>
                        ))}
                      </select>
                    </div>
                    <div style={B.editField}>
                      <label style={B.editLabel}>Player #</label>
                      <input
                        style={B.editInput}
                        type="number"
                        min="1"
                        max="99"
                        placeholder="—"
                        value={proEditPlayerNumber}
                        onChange={(e) => setProEditPlayerNumber(e.target.value)}
                      />
                    </div>
                    <div style={B.editField}>
                      <label style={B.editLabel}>Player name</label>
                      <input
                        style={B.editInput}
                        type="text"
                        placeholder="—"
                        maxLength={40}
                        value={proEditPlayerName}
                        onChange={(e) => setProEditPlayerName(e.target.value)}
                      />
                    </div>
                    {proEditError && <span style={B.editError}>{proEditError}</span>}
                    <div style={B.editActions}>
                      <button style={B.editCancel} onClick={() => setProEditMode(false)}>
                        Cancel
                      </button>
                      <button style={B.editSave} onClick={saveProEdit}>
                        Save
                      </button>
                    </div>
                  </div>
                ) : (
                  <>
                    {mapSpotEvents.length > 0 && (
                      <div style={B.spotBox}>
                        <span style={B.spotTitle}>{mapSpotEvents.length} events here</span>
                        <div style={B.spotList} role="list" aria-label="Events at this spot">
                          {mapSpotEvents.map((e) => {
                            const current = e.id === selectedMapEvent.id;
                            const extra = [mapSpotShowTeam ? mapEventTeamLabel(e) : null, mapSpotShowHalf ? e.period : null].filter(Boolean).join(" · ");
                            return (
                              <button
                                key={e.id}
                                type="button"
                                role="listitem"
                                style={current ? { ...B.spotItem, ...B.spotItemCurrent } : B.spotItem}
                                aria-current={current ? "true" : undefined}
                                aria-label={`Show ${getProEventTypeLabel(e.type)} ${formatMatchClock(e.matchClockSeconds)}${extra ? ` ${extra}` : ""}`}
                                onClick={() => { if (!current) showMapEvent(e.id, false); }}
                              >
                                <span style={B.spotItemType}>{getProEventTypeLabel(e.type)}</span>
                                <span style={B.spotItemMeta}>
                                  {formatMatchClock(e.matchClockSeconds)}{extra ? ` · ${extra}` : ""}
                                </span>
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    )}
                    <div style={B.sheetRow}>
                      <span style={B.sheetRowLabel}>Type</span>
                      <span style={B.sheetRowValue}>{getProEventTypeLabel(selectedMapEvent.type)}</span>
                    </div>
                    {selectedMapTeamLabel ? (
                      <div style={B.sheetRow}>
                        <span style={B.sheetRowLabel}>Team</span>
                        <span style={B.sheetRowValue}>{selectedMapTeamLabel}</span>
                      </div>
                    ) : null}
                    <div style={B.sheetRow}>
                      <span style={B.sheetRowLabel}>Player</span>
                      <span style={B.sheetRowValue}>{selectedMapPlayerLabel}</span>
                    </div>
                    <div style={B.sheetRow}>
                      <span style={B.sheetRowLabel}>Half</span>
                      <span style={B.sheetRowValue}>{selectedMapEvent.period}</span>
                    </div>
                    <div style={B.sheetRow}>
                      <span style={B.sheetRowLabel}>Time</span>
                      <span style={B.sheetRowValue}>
                        {formatMatchClock(selectedMapEvent.matchClockSeconds)}
                      </span>
                    </div>
                    <div style={B.sheetActions}>
                      <button
                        style={B.sheetBtnEdit}
                        aria-label="Edit event"
                        onClick={openProEdit}
                      >
                        Edit
                      </button>
                      <button
                        style={deleteConfirmPending ? B.sheetBtnDeleteConfirm : B.sheetBtnDelete}
                        aria-label={deleteConfirmPending ? "Confirm delete" : "Delete event"}
                        onClick={() => {
                          if (deleteConfirmPending) {
                            deleteSelectedMapEvent();
                          } else {
                            setDeleteConfirmPending(true);
                          }
                        }}
                      >
                        {deleteConfirmPending ? "Confirm?" : "Delete"}
                      </button>
                    </div>
                  </>
                )}
              </div>
            </div>
          ) : null}
        </div>
      )}

      {/* ── Match Analysis: Dashboard / Scoring / Turnovers (fullscreen) ── */}
      {analysisSource && (
        <MatchAnalysisPreview source={analysisSource} initialScope={analysisScope} onClose={() => setAnalysisSource(null)} />
      )}

      {/* ── Intelligence Pack Preview (fullscreen overlay) ────────────── */}
      {previewOpen && pack && (
        <IntelligencePackPreview
          pack={pack}
          homeTeamName={match.homeTeamName || "Home"}
          awayTeamName={match.awayTeamName || "Away"}
          stageLabel={stageLabel}
          onClose={() => setPreviewOpen(false)}
        />
      )}
    </div>
  );
}

// ── Export row sub-component ──────────────────────────────────────────────────

interface ExportRowProps {
  label: string;
  description: string;
  loading: boolean;
  result: ExportResult | undefined;
  disabled: boolean;
  disabledReason?: string;
  onClick: () => void;
}

function ExportRow({
  label, description, loading, result, disabled, disabledReason, onClick,
}: ExportRowProps) {
  let statusText  = "";
  let statusColor = "#7a95ad";
  if (loading) {
    statusText  = "Exporting…";
    statusColor = "#7a95ad";
  } else if (result) {
    statusText  = result.text;
    statusColor = result.ok ? "#3fb950" : "#f85149";
  }

  const isDisabled = disabled || loading;

  return (
    <div style={S.exportRow}>
      <button
        style={{
          ...S.exportBtn,
          ...(isDisabled ? S.exportBtnDisabled : {}),
          ...(loading    ? S.exportBtnLoading  : {}),
        }}
        onClick={onClick}
        disabled={isDisabled}
      >
        <span style={S.exportBtnLabel}>{label}</span>
        {loading && <span style={S.spinner}>⟳</span>}
      </button>
      <div style={S.exportMeta}>
        <span style={S.exportDesc}>
          {disabledReason ?? description}
        </span>
        {statusText ? (
          <span style={{ ...S.exportStatus, color: statusColor }}>{statusText}</span>
        ) : null}
      </div>
    </div>
  );
}

// ── Styles ────────────────────────────────────────────────────────────────────

const S: Record<string, CSSProperties> = {
  shell: {
    display:       "flex",
    flexDirection: "column",
    height:        "100dvh",
    width:         "100%",
    background:    "#050c14",
    color:         "#dce8f4",
    fontFamily:    "'Inter', 'Helvetica Neue', system-ui, sans-serif",
    userSelect:    "none",
    overflow:      "hidden",
    position:      "relative",
  },
  contentWrap: {
    position:      "relative",
    zIndex:        1,
    display:       "flex",
    flexDirection: "column",
    flex:          1,
    minHeight:     0,
  },
  header: {
    display:       "flex",
    alignItems:    "center",
    gap:           10,
    padding:       "10px 14px",
    background:    "#0a2134",
    borderBottom:  "1px solid #17324a",
    flexShrink:    0,
  },
  backBtn: {
    background:   "transparent",
    border:       "1px solid #1c3a52",
    borderRadius: 7,
    color:        "#7a95ad",
    fontSize:     13,
    fontWeight:   600,
    padding:      "5px 10px",
    cursor:       "pointer",
    outline:      "none",
    whiteSpace:   "nowrap" as const,
    flexShrink:   0,
  },
  title: {
    fontWeight:    700,
    fontSize:      15,
    flex:          1,
    letterSpacing: "-0.3px",
  },
  headerBadge: {
    background:   "#17324a",
    border:       "1px solid #1c3a52",
    borderRadius: 6,
    color:        "#7a95ad",
    fontSize:     11,
    fontWeight:   600,
    padding:      "3px 8px",
    flexShrink:   0,
  },
  body: {
    flex:          1,
    overflowY:     "auto",
    display:       "flex",
    flexDirection: "column",
    gap:           12,
    padding:       "16px 16px 48px",
  },
  matchCard: {
    background:    "#0a2134",
    border:        "1px solid #17324a",
    borderRadius:  10,
    padding:       "14px 16px",
    display:       "flex",
    flexDirection: "column",
    gap:           6,
  },
  teams: {
    display:    "flex",
    alignItems: "center",
    gap:        8,
  },
  teamName: {
    fontSize:      16,
    fontWeight:    700,
    color:         "#dce8f4",
    letterSpacing: "-0.3px",
  },
  vs: {
    fontSize:  12,
    fontWeight: 600,
    color:     "#5e7a8a",
  },
  scoreline: {
    fontSize:      14,
    fontWeight:    700,
    color:         "#58a6ff",
    letterSpacing: "0.02em",
  },
  meta: {
    display:   "flex",
    flexWrap:  "wrap" as const,
    gap:       4,
    rowGap:    3,
  },
  metaItem: {
    fontSize:     11,
    color:        "#7a95ad",
    background:   "#050c14",
    border:       "1px solid #17324a",
    borderRadius: 4,
    padding:      "1px 6px",
    whiteSpace:   "nowrap" as const,
  },
  eventCount: {
    fontSize:  11,
    color:     "#5e7a8a",
    marginTop: 2,
  },
  sectionLabel: {
    fontSize:       10,
    fontWeight:     600,
    letterSpacing:  "0.12em",
    textTransform:  "uppercase" as const,
    color:          "#4a6070",
    marginTop:      4,
  },

  // ── Event Map card ──────────────────────────────────────────────────────────
  eventMapCard: {
    background:     "rgba(34,211,238,0.06)",
    border:         "1px solid rgba(34,211,238,0.28)",
    borderRadius:   12,
    padding:        "16px",
    display:        "flex",
    alignItems:     "center",
    justifyContent: "space-between",
    cursor:         "pointer",
    outline:        "none",
    width:          "100%",
    textAlign:      "left" as const,
    WebkitTapHighlightColor: "transparent",
  },
  eventMapInfo: {
    display:       "flex",
    flexDirection: "column",
    gap:           4,
  },
  eventMapTitle: {
    fontSize:      16,
    fontWeight:    700,
    color:         "#dce8f4",
    letterSpacing: "-0.3px",
  },
  eventMapDesc: {
    fontSize: 12,
    color:    "#5e7a8a",
  },
  eventMapArrow: {
    fontSize:   20,
    color:      "#22d3ee",
    flexShrink: 0,
  },

  // ── Voice notes ─────────────────────────────────────────────────────────────
  voiceNotesCard: {
    background:   "#050c14",
    border:       "1px solid #17324a",
    borderRadius: 12,
    overflow:     "hidden",
  },

  // ── Intelligence Pack card ───────────────────────────────────────────────────
  packCard: {
    background:  "rgba(34, 197, 94, 0.06)",
    border:      "1px solid rgba(34, 197, 94, 0.22)",
    borderRadius: 12,
    padding:     "14px 16px",
    display:     "flex",
    alignItems:  "center",
    justifyContent: "space-between",
    gap:         12,
  },
  packInfo: {
    display:       "flex",
    flexDirection: "column",
    gap:           3,
    flex:          1,
    minWidth:      0,
  },
  packTitle: {
    fontSize:      15,
    fontWeight:    700,
    color:         "#dce8f4",
    letterSpacing: "-0.2px",
  },
  packDesc: {
    fontSize: 11,
    color:    "#5e7a8a",
  },
  packBtn: {
    background:    "#22c55e",
    border:        "none",
    borderRadius:  9,
    color:         "#050d09",
    fontSize:      14,
    fontWeight:    700,
    padding:       "10px 18px",
    cursor:        "pointer",
    outline:       "none",
    flexShrink:    0,
    whiteSpace:    "nowrap" as const,
    letterSpacing: "-0.2px",
  },
  packBtnBusy: {
    background: "#166534",
    color:      "#4ade80",
    cursor:     "default",
  },

  // ── Export rows ─────────────────────────────────────────────────────────────
  exportRow: {
    display:       "flex",
    flexDirection: "column",
    gap:           5,
  },
  exportBtn: {
    background:     "#0a2134",
    border:         "1px solid #1c3a52",
    borderRadius:   10,
    color:          "#dce8f4",
    fontSize:       15,
    fontWeight:     600,
    padding:        "14px 16px",
    width:          "100%",
    cursor:         "pointer",
    outline:        "none",
    display:        "flex",
    alignItems:     "center",
    justifyContent: "space-between",
    letterSpacing:  "-0.2px",
    textAlign:      "left" as const,
  },
  exportBtnDisabled: {
    opacity: 0.4,
    cursor:  "default",
  },
  exportBtnLoading: {
    borderColor: "#388bfd",
    color:       "#58a6ff",
  },
  exportBtnLabel: {
    flex: 1,
  },
  spinner: {
    fontSize:   16,
    display:    "inline-block",
    animation:  "spin 1s linear infinite",
    flexShrink: 0,
  },
  exportMeta: {
    display:        "flex",
    justifyContent: "space-between",
    alignItems:     "center",
    paddingLeft:    4,
    gap:            8,
  },
  exportDesc: {
    fontSize: 11,
    color:    "#5e7a8a",
  },
  exportStatus: {
    fontSize:  11,
    fontWeight: 600,
    flexShrink: 0,
  },
  footNote: {
    fontSize:  11,
    color:     "#4a6070",
    textAlign: "center" as const,
    marginTop: 8,
  },
};

// ── Full-screen board styles ──────────────────────────────────────────────────

const B: Record<string, CSSProperties> = {
  shell: {
    position:      "fixed",
    inset:         0,
    zIndex:        100,
    display:       "flex",
    flexDirection: "column",
    background:    "#050c14",
    color:         "#dce8f4",
    fontFamily:    "'Inter', 'Helvetica Neue', system-ui, sans-serif",
    userSelect:    "none",
  },
  header: {
    display:      "flex",
    alignItems:   "center",
    gap:          10,
    padding:      "10px 14px",
    background:   "#0a2134",
    borderBottom: "1px solid #17324a",
    flexShrink:   0,
  },
  backBtn: {
    background:   "transparent",
    border:       "1px solid #1c3a52",
    borderRadius: 7,
    color:        "#7a95ad",
    fontSize:     13,
    fontWeight:   600,
    padding:      "5px 10px",
    cursor:       "pointer",
    outline:      "none",
    whiteSpace:   "nowrap" as const,
    flexShrink:   0,
  },
  headerCenter: {
    display:       "flex",
    flexDirection: "column",
    gap:           2,
    flex:          1,
    minWidth:      0,
  },
  headerTeams: {
    fontSize:      14,
    fontWeight:    700,
    color:         "#dce8f4",
    letterSpacing: "-0.3px",
    overflow:      "hidden",
    textOverflow:  "ellipsis",
    whiteSpace:    "nowrap" as const,
  },
  headerMeta: {
    fontSize:     11,
    color:        "#5e7a8a",
    overflow:     "hidden",
    textOverflow: "ellipsis",
    whiteSpace:   "nowrap" as const,
  },
  filterRow: {
    display:        "flex",
    alignItems:     "center",
    gap:            6,
    padding:        "9px 16px 9px 10px",
    overflowX:      "auto" as const,
    scrollbarWidth: "none" as const,
    flexShrink:     0,
    background:     "#0a2134",
    borderBottom:   "1px solid #17324a",
  },
  chip: {
    background:    "#050c14",
    border:        "1px solid #1c3a52",
    borderRadius:  6,
    color:         "#7a95ad",
    fontSize:      11,
    fontWeight:    600,
    padding:       "6px 11px",
    cursor:        "pointer",
    outline:       "none",
    whiteSpace:    "nowrap" as const,
    flexShrink:    0,
    letterSpacing: "0.04em",
    WebkitTapHighlightColor: "transparent",
  },
  chipActive: {
    background: "rgba(14,116,144,0.38)",
    border:     "1px solid rgba(125,211,252,0.9)",
    color:      "#7dd3fc",
  },
  chipSep: {
    width:      1,
    height:     16,
    background: "#1c3a52",
    flexShrink: 0,
    margin:     "0 4px",
  },
  pitchArea: {
    flex:      1,
    background: "#0a1628",
    position:  "relative" as const,
    overflow:  "hidden",
    minHeight: 0,
  },
  footer: {
    padding:    "6px 14px",
    fontSize:   11,
    color:      "#4a6070",
    background: "#0a2134",
    borderTop:  "1px solid #17324a",
    flexShrink: 0,
  },

  // ── Event detail card (compact right-anchored) ────────────────────────────
  sheet: {
    position:             "absolute",
    right:                12,
    bottom:               12,
    left:                 "auto",
    zIndex:               10,
    minWidth:             224,
    maxWidth:             280,
    background:           "rgba(10, 20, 35, 0.97)",
    backdropFilter:       "blur(12px)",
    WebkitBackdropFilter: "blur(12px)",
    borderRadius:         14,
    border:               "1px solid rgba(148, 163, 184, 0.34)",
    boxShadow:            "0 8px 24px rgba(4, 12, 24, 0.44)",
    display:              "flex",
    flexDirection:        "column",
    overflow:             "hidden",
  } as CSSProperties,
  sheetHandle: {
    display: "none",
  },
  // "N events here" list (events at the tapped spot) — kept above the event
  // rows, away from Edit / Delete.
  spotBox: {
    display:       "flex",
    flexDirection: "column",
    gap:           4,
    paddingBottom: 6,
    marginBottom:  2,
    borderBottom:  "1px solid rgba(148, 163, 184, 0.22)",
  } as CSSProperties,
  spotTitle: {
    color:         "#94a3b8",
    fontSize:      10,
    fontWeight:    600,
  },
  spotList: {
    display:       "flex",
    flexDirection: "column",
    gap:           4,
    maxHeight:     148,
    overflowY:     "auto",
    WebkitOverflowScrolling: "touch",
  } as CSSProperties,
  spotItem: {
    display:        "flex",
    alignItems:     "center",
    justifyContent: "space-between",
    gap:            8,
    minHeight:      32,
    padding:        "4px 8px",
    borderRadius:   8,
    border:         "1px solid rgba(148, 163, 184, 0.22)",
    background:     "rgba(15, 23, 42, 0.6)",
    color:          "#cbd5e1",
    fontSize:       11,
    textAlign:      "left",
    cursor:         "pointer",
    touchAction:    "manipulation",
    flexShrink:     0,
  } as CSSProperties,
  spotItemCurrent: {
    border:     "1px solid #38bdf8",
    background: "rgba(56, 189, 248, 0.16)",
    color:      "#f1f5f9",
    fontWeight: 700,
    cursor:     "default",
  } as CSSProperties,
  spotItemType: {
    overflow:     "hidden",
    textOverflow: "ellipsis",
    whiteSpace:   "nowrap",
  } as CSSProperties,
  spotItemMeta: {
    color:      "#94a3b8",
    flexShrink: 0,
    fontVariantNumeric: "tabular-nums",
  } as CSSProperties,
  sheetInner: {
    padding:       "10px 12px 14px",
    display:       "flex",
    flexDirection: "column",
    gap:           6,
  } as CSSProperties,
  sheetHead: {
    display:        "flex",
    alignItems:     "center",
    justifyContent: "space-between",
    gap:            8,
    marginBottom:   2,
  },
  sheetTitle: {
    color:         "#dce8f4",
    fontSize:      10,
    fontWeight:    700,
    letterSpacing: "0.18px",
    textTransform: "uppercase" as const,
  },
  sheetClose: {
    width:        22,
    height:       22,
    borderRadius: 999,
    border:       "1px solid rgba(148, 163, 184, 0.34)",
    background:   "rgba(15, 23, 42, 0.86)",
    color:        "#dce8f4",
    fontSize:     13,
    lineHeight:   "1",
    display:      "inline-flex",
    alignItems:   "center",
    justifyContent: "center",
    cursor:       "pointer",
    outline:      "none",
  } as CSSProperties,
  sheetRow: {
    display:        "flex",
    alignItems:     "center",
    justifyContent: "space-between",
    gap:            10,
    color:          "#dce8f4",
    fontSize:       11,
    minHeight:      22,
  },
  sheetRowLabel: {
    opacity:       0.72,
    textTransform: "uppercase" as const,
    fontSize:      10,
    flexShrink:    0,
  },
  sheetRowValue: {
    fontWeight: 700,
    textAlign:  "right" as const,
  },
  sheetActions: {
    display:   "flex",
    gap:       8,
    marginTop: 8,
  },
  sheetBtnEdit: {
    flex:         1,
    minHeight:    42,
    borderRadius: 10,
    border:       "1px solid rgba(148, 163, 184, 0.34)",
    background:   "rgba(30, 41, 59, 0.8)",
    color:        "#dce8f4",
    fontSize:     12,
    fontWeight:   700,
    cursor:       "pointer",
    outline:      "none",
  },
  sheetBtnDelete: {
    flex:         1,
    minHeight:    42,
    borderRadius: 10,
    border:       "1px solid rgba(239, 68, 68, 0.5)",
    background:   "rgba(127, 29, 29, 0.4)",
    color:        "#fca5a5",
    fontSize:     12,
    fontWeight:   700,
    cursor:       "pointer",
    outline:      "none",
  },
  sheetBtnDeleteConfirm: {
    flex:         1,
    minHeight:    42,
    borderRadius: 10,
    border:       "1px solid rgba(239, 68, 68, 0.9)",
    background:   "rgba(185, 28, 28, 0.92)",
    color:        "#fff",
    fontSize:     12,
    fontWeight:   700,
    cursor:       "pointer",
    outline:      "none",
  },
  // ── Edit form ─────────────────────────────────────────────────────────────
  editForm: {
    display:       "flex",
    flexDirection: "column",
    gap:           8,
  } as CSSProperties,
  editField: {
    display:       "flex",
    flexDirection: "column",
    gap:           3,
  } as CSSProperties,
  editLabel: {
    fontSize:      9,
    fontWeight:    700,
    letterSpacing: "0.14px",
    textTransform: "uppercase" as const,
    opacity:       0.72,
    color:         "#dce8f4",
  },
  editSelect: {
    minHeight:   34,
    borderRadius: 8,
    border:      "1px solid rgba(148, 163, 184, 0.38)",
    background:  "rgba(15, 23, 42, 0.86)",
    color:       "#dce8f4",
    fontSize:    11,
    fontWeight:  600,
    padding:     "0 10px",
    width:       "100%",
    boxSizing:   "border-box" as const,
  },
  editInput: {
    minHeight:   34,
    borderRadius: 8,
    border:      "1px solid rgba(148, 163, 184, 0.38)",
    background:  "rgba(15, 23, 42, 0.86)",
    color:       "#dce8f4",
    fontSize:    11,
    fontWeight:  600,
    padding:     "0 10px",
    width:       "100%",
    boxSizing:   "border-box" as const,
  },
  editActions: {
    display:   "flex",
    gap:       8,
    marginTop: 4,
  },
  editError: {
    fontSize:   11,
    fontWeight: 600,
    color:      "#f87171",
    lineHeight: "1.4",
  },
  editCancel: {
    flex:         1,
    minHeight:    38,
    borderRadius: 10,
    border:       "1px solid rgba(148, 163, 184, 0.34)",
    background:   "rgba(30, 41, 59, 0.8)",
    color:        "#dce8f4",
    fontSize:     11,
    fontWeight:   700,
    cursor:       "pointer",
    outline:      "none",
  },
  editSave: {
    flex:         1,
    minHeight:    38,
    borderRadius: 10,
    border:       "1px solid rgba(34, 197, 94, 0.6)",
    background:   "rgba(22, 101, 52, 0.7)",
    color:        "#86efac",
    fontSize:     11,
    fontWeight:   700,
    cursor:       "pointer",
    outline:      "none",
  },
};
