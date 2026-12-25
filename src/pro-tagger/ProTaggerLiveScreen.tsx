import { useState, useRef, useCallback, useEffect, useMemo } from "react";
import type { CSSProperties, TouchEvent as ReactTouchEvent } from "react";
import { NotesQuickPanel } from "../features/notes";
import type { ProTaggerSession, ProTaggerSquadPlayer } from "./pro-tagger-session";
import type { ProTaggerFamilyId } from "./pro-tagger-families";
import { PRO_TAGGER_FAMILIES, getCaptureTagLabel, getFamilyLabel, getRestartTerm, resolvePickerTeamSide } from "./pro-tagger-families";
import type { LoggedMatchEvent, SavedMatch } from "../core/stats/saved-match";
import type { MatchEventKind } from "../core/stats/stats-event-model";
import { adaptProTaggerAction } from "./pro-tagger-adapter";
import { buildDisciplineStatusMap, redCardRecordablePlayers, resolveDisciplineModel, showSinBinRow, summariseDiscipline, type DisciplineModel } from "./pro-tagger-discipline";
import type { ProTaggerSport } from "./pro-tagger-session";
import {
  deleteProTaggerMatchResult,
  readProTaggerMatches,
  saveFailureText,
  saveProTaggerMatchFullResult,
  saveProTaggerMatchResult,
  type ProTaggerSaveFailure,
} from "./pro-tagger-storage";
import {
  createLivePersister,
  eventSaveStatusFromResult,
  registerBackgroundFlush,
  type EventSaveStatus,
  type LivePersistResult,
} from "./pro-tagger-live-persistence";
import type { ProTaggerSavedMatch } from "./pro-tagger-storage";
import { buildStatsShareCardPng } from "../stats/statsShareCard";
import { ShareSheet } from "../features/shared/ShareSheet";
import { MatchAnalysisPreview } from "./dashboard/MatchAnalysisPreview";
import { dashboardAvailability } from "./dashboard/htFtDashboardView";
import { mapSourceFromLive, type MatchMapSource } from "./dashboard/matchMapPerspective";
import { exportReviewPdf, exportSnapshotPdf } from "../stats/reviewPdfExport";
import { exportWithClubCrests } from "./crest/pdf-crests";
import { buildLivePdfInput, buildLiveSnapshotInput, toEventStatsReportEvents } from "./pro-tagger-review-adapter";
import { ProTaggerFamilyGrid } from "./ProTaggerFamilyGrid";
import { buildPendingWinnerSummary } from "./pro-tagger-team-labels";
import { ProTaggerPlayerPicker } from "./ProTaggerPlayerPicker";
import type { SelectedPlayer } from "./ProTaggerPlayerPicker";
import { ProTaggerPitchView } from "./ProTaggerPitchView";
import { ProTaggerMiniJersey } from "./ProTaggerMiniJersey";
import { ProTaggerReviewScreen } from "./ProTaggerReviewScreen";
import { ProTaggerPlayerNameEditor, type NameEditorNotice } from "./ProTaggerPlayerNameEditor";
import {
  applyNamePatches,
  findDisallowedRecordDifferences,
  storedHasPatchedNames,
  verifyPersistedMatch,
  type SquadNamePatches,
  type SquadsForNameEdit,
} from "./pro-tagger-player-name-edit";
import { computeScoreSide, fmtGP, fmtScore } from "./pro-tagger-score";
import { QuickReviewPage1 } from "./QuickReviewPage1";
import { buildQuickReviewMatchOverview } from "../stats/reporting/quickReviewMatchOverview";
import { QuickReviewPage3 } from "./QuickReviewPage3";
import { buildQuickReviewSegmentBreakdown } from "../stats/reporting/quickReviewSegmentBreakdown";
import { SHOT_KINDS } from "../stats/reporting/teamStatsViews";

export interface RestoreState {
  events: readonly LoggedMatchEvent[];
  homeSquadLiveState: ProTaggerSquadPlayer[];
  awaySquadLiveState: ProTaggerSquadPlayer[];
  matchState: MatchState;
  half: 1 | 2;
  clockSeconds: number;
  /** When the first half ended (playing clock at Half Time), if known. */
  firstHalfEndSeconds?: number;
}

interface Props {
  session: ProTaggerSession;
  onEnd: () => void;
  restoreState?: RestoreState;
}

// Families where a placement in the wrong attacking half is suspicious.
const SCORING_FAMILY_IDS = new Set<ProTaggerFamilyId>([
  "GOAL", "POINT", "TWO_POINT", "SHOT", "WIDE",
]);

// ── Match state machine ───────────────────────────────────────────────────────

type MatchState =
  | "PRE_MATCH"
  | "FIRST_HALF"
  | "HALF_TIME"
  | "SECOND_HALF"
  | "FULL_TIME";

// Save-failure wording comes from saveFailureText (pro-tagger-storage.ts), so
// autosave and the manual Save paths say the same thing in the same slot.

// The Event Stats record was saved but its copy in the shared Match Stats
// archive was not — the match is safe; the coach is told the copy is missing.
function archiveCopyFailureText(reason: ProTaggerSaveFailure): string {
  const why = reason === "unreadable" ? "its storage is corrupted" : reason === "full" ? "storage full" : "storage unavailable";
  return `Match saved. Match Stats copy not updated — ${why}.`;
}

// Decides whether the autosave-failure warning's shown/hidden state needs to
// change after one save attempt (autosave, or the background/beforeunload
// flush). Exported and pure so the "no repeated warning spam while storage
// stays unavailable" guarantee is directly testable without rendering the
// screen. persistLiveState only invokes setAutosaveFailed when `changed` is
// true, so a run of consecutive failures (or consecutive successes) triggers
// exactly one state update, not one per write.
export function deriveAutosaveWarningState(
  currentlyShown: boolean,
  saveSucceeded: boolean,
): { nextShown: boolean; changed: boolean } {
  const nextShown = !saveSucceeded;
  return { nextShown, changed: nextShown !== currentlyShown };
}

const MATCH_STATE_LABEL: Record<MatchState, string> = {
  PRE_MATCH:   "PRE",
  FIRST_HALF:  "1H",
  HALF_TIME:   "HT",
  SECOND_HALF: "2H",
  FULL_TIME:   "FT",
};

const MATCH_STATE_COLOUR: Record<MatchState, string> = {
  PRE_MATCH:   "#6e7681",
  FIRST_HALF:  "#2ea043",
  HALF_TIME:   "#d97706",
  SECOND_HALF: "#2ea043",
  FULL_TIME:   "#6e7681",
};

// ── Capture phase ─────────────────────────────────────────────────────────────

type CapturePhase = "IDLE" | "PLAYER_PICK" | "PITCH_TAP";

type PendingAction = {
  familyId:       ProTaggerFamilyId;
  tileLabel:      string;
  teamSide:       "FOR" | "OPP";
  restartOwner?:  "FOR" | "OPP";
  player:         SelectedPlayer | null;
  playerResolved: boolean;
};

// ── Helpers ───────────────────────────────────────────────────────────────────

function fmtClock(s: number): string {
  return `${String(Math.floor(s / 60)).padStart(2, "0")}:${String(s % 60).padStart(2, "0")}`;
}

/**
 * Applies the HALF_TIME -> SECOND_HALF clock reset: both the ref (read
 * synchronously by every tap during capture) and the display state must
 * land on 0 before startClockInterval() resumes ticking — otherwise the
 * interval carries over whatever elapsed value 1H was paused at, and every
 * captured 2H event is timestamped with continuing match time instead of
 * elapsed second-half time. Mirrors match-state-store.ts's
 * startSecondHalf(), which already resets matchTimeSeconds to 0 for Match
 * Stats. Pure and framework-free so this transition is unit-testable
 * without rendering the capture screen.
 */
export function resetClockForSecondHalf(
  clockSecondsRef: { current: number },
  setClockSeconds: (seconds: number) => void,
): void {
  clockSecondsRef.current = 0;
  setClockSeconds(0);
}

/**
 * The persisted-state truth buildSaveRecords writes into restoreContext.
 * matchState. The live state machine (matchStateRef) already knows the exact
 * current state, including the paused HALF_TIME break — this must reflect
 * that truth directly rather than re-deriving it from `half`, which used to
 * collapse HALF_TIME into FIRST_HALF/SECOND_HALF (whichever `half` happened
 * to be) and made a reload during the half-time interval restore into the
 * wrong, still-running half instead of the Half Time break screen. Pure and
 * framework-free so this decision is directly unit-testable — ProTaggerLiveScreen
 * has no React rendering harness in this repo.
 */
export function deriveRestoreMatchState(
  currentMatchState: MatchState,
  half: 1 | 2,
): "FIRST_HALF" | "HALF_TIME" | "SECOND_HALF" | "FULL_TIME" {
  if (currentMatchState === "FULL_TIME") return "FULL_TIME";
  if (currentMatchState === "HALF_TIME") return "HALF_TIME";
  return half === 2 ? "SECOND_HALF" : "FIRST_HALF";
}

/**
 * The clock-interval anchor formula shared by first-half start, second-half
 * start, reload-after-resume, AND manual pause/resume: re-derive the
 * timestamp the running interval measures elapsed time from, so ticking
 * continues from clockSecondsSnapshot rather than jumping to whatever real
 * time has passed. Manual pause clears the interval without touching
 * clockSecondsRef, so calling this again on resume with the same (frozen)
 * snapshot reanchors the clock exactly where it was paused — no wall-clock
 * countdown model, no jump.
 */
export function computeClockStartTimestamp(nowMs: number, clockSecondsSnapshot: number): number {
  return nowMs - clockSecondsSnapshot * 1000;
}

// Initialise live squad from session — always starts with starters 1–15 active.
function initSquad(players: ProTaggerSquadPlayer[]): ProTaggerSquadPlayer[] {
  return players.map((p, i) => ({
    ...p,
    isActive:   i < 15,
    activeSlot: i < 15 ? i + 1 : undefined,
  }));
}

// ── CTS counts ────────────────────────────────────────────────────────────────

export type ProTaggerCounts = {
  goals: number;
  points: number;
  twoPointers: number;
  shots: number;
  wides: number;
  turnoverWon: number;
  kickoutWon: number;
  freeWon: number;
  freeConceded: number;
  fortyFiveWon: number;
  sidelineWon: number;
  yellowCards: number;
  sinBins: number;
  redCards: number;
};

/**
 * Counts a side's *combined* wins for a Won/Conceded restart pair (kickout,
 * 45/65, sideline). The WON kind's teamSide already names the winner, so it
 * counts directly; the CONCEDED kind's teamSide names the side that lost its
 * own restart (see resolveRestartOutcome in pro-tagger-adapter.ts), so a
 * CONCEDED event attributed to the *other* side means this side actually won
 * it. No Won/Lost split is introduced — this only keeps each side's single
 * "won" total correct now that a restart can resolve to either kind.
 */
function countRestartWon(
  sideEvents: readonly LoggedMatchEvent[],
  allEvents: readonly LoggedMatchEvent[],
  otherSide: "FOR" | "OPP",
  wonKind: MatchEventKind,
  concededKind: MatchEventKind,
): number {
  return (
    sideEvents.filter((e) => e.kind === wonKind).length +
    allEvents.filter((e) => e.kind === concededKind && e.teamSide === otherSide).length
  );
}

export function computeProTaggerCounts(
  events: readonly LoggedMatchEvent[],
  side: "FOR" | "OPP",
  discipline: { sport?: ProTaggerSport; model?: DisciplineModel } = {},
): ProTaggerCounts {
  const s = events.filter((e) => e.teamSide === side);
  const otherSide: "FOR" | "OPP" = side === "FOR" ? "OPP" : "FOR";
  // Cards: the shared interpretation (stats/discipline) — Ladies Football reads Rule 327
  // incidents; every other sport counts the recorded cards exactly as before.
  const cards = summariseDiscipline(events, side, discipline);
  return {
    goals:        s.filter((e) => e.kind === "GOAL").length,
    points:       s.filter((e) => e.kind === "POINT").length,
    twoPointers:  s.filter((e) => (["TWO_POINTER", "FORTY_FIVE_TWO_POINT"] as MatchEventKind[]).includes(e.kind)).length,
    // Canonical full shot-attempt definition (P0-3) — same set Page 1
    // (viewShootingConversion) and Page 3 (SHOT_ATTEMPT_KINDS) already use,
    // not raw kind "SHOT" alone. One "Shots" meaning across all three pages.
    shots:        s.filter((e) => SHOT_KINDS.includes(e.kind)).length,
    wides:        s.filter((e) => e.kind === "WIDE").length,
    // TURNOVER_LOST is only ever recorded with teamSide "FOR" (the side that
    // lost the ball — see pro-tagger-adapter.ts); it represents the *other*
    // side winning. Adding it here for the OPP side keeps each side's
    // combined "turnovers won" total correct with no Won/Lost split, and is a
    // no-op for legacy matches, which never contain TURNOVER_LOST at all.
    turnoverWon:
      s.filter((e) => e.kind === "TURNOVER_WON").length +
      (side === "OPP" ? events.filter((e) => e.kind === "TURNOVER_LOST" && e.teamSide === "FOR").length : 0),
    kickoutWon:   countRestartWon(s, events, otherSide, "KICKOUT_WON", "KICKOUT_CONCEDED"),
    freeWon:      s.filter((e) => e.kind === "FREE_WON").length,
    freeConceded: s.filter((e) => e.kind === "FREE_CONCEDED").length,
    fortyFiveWon: countRestartWon(s, events, otherSide, "FORTY_FIVE_WON", "FORTY_FIVE_CONCEDED"),
    sidelineWon:  countRestartWon(s, events, otherSide, "SIDELINE_WON", "SIDELINE_CONCEDED"),
    yellowCards:  cards.yellowCards,
    sinBins:      cards.sinBins,
    redCards:     cards.redCards,
  };
}

// ── PendingContextBar ─────────────────────────────────────────────────────────

function PendingContextBar({
  pending,
  sport,
  homeTeamName,
  awayTeamName,
  showPlayer,
  onCancel,
}: {
  pending: PendingAction;
  sport: ProTaggerSession["sport"];
  homeTeamName: string;
  awayTeamName: string;
  showPlayer: boolean;
  onCancel: () => void;
}) {
  const family = PRO_TAGGER_FAMILIES.find((f) => f.id === pending.familyId);
  const colour = family?.colour ?? "#8b949e";
  const familyLabel = family ? getFamilyLabel(family, sport) : pending.familyId;
  const isOpp = pending.teamSide === "OPP";
  // Human-readable "who won" summary for Turnover/Restart only — every other
  // family keeps its existing family-label + tile-label + OPP-badge display.
  const winnerSummary = buildPendingWinnerSummary({
    familyId:     pending.familyId,
    tileLabel:    pending.tileLabel,
    teamSide:     pending.teamSide,
    restartOwner: pending.restartOwner,
    sport,
    homeTeamName,
    awayTeamName,
  });

  return (
    <div style={{ ...CB.bar, borderLeftColor: colour }}>
      <div style={CB.left}>
        <span style={{ ...CB.dot, background: colour }} />
        {winnerSummary ? (
          <span style={CB.summaryText}>{winnerSummary}</span>
        ) : (
          <>
            <span style={CB.familyText}>{familyLabel}</span>
            <span style={CB.sep}>·</span>
            <span style={CB.tileText}>{isOpp ? "−" : ""}{pending.tileLabel}</span>
            {isOpp && <span style={CB.oppBadge}>OPP</span>}
          </>
        )}
        {showPlayer && (
          <span style={CB.playerText}>
            {pending.player
              ? ` · #${pending.player.playerNumber} ${pending.player.playerName}`
              : " · No player"}
          </span>
        )}
      </div>
      <button style={CB.cancelBtn} onClick={onCancel}>Cancel</button>
    </div>
  );
}

const CB: Record<string, CSSProperties> = {
  bar: {
    display: "flex",
    alignItems: "center",
    justifyContent: "space-between",
    padding: "8px 12px 8px 10px",
    background: "#161b22",
    borderBottom: "1px solid #21262d",
    borderLeft: "3px solid transparent",
    flexShrink: 0,
    gap: 8,
  },
  left: {
    display: "flex",
    alignItems: "center",
    gap: 5,
    minWidth: 0,
    overflow: "hidden",
  },
  dot:       { width: 8, height: 8, borderRadius: "50%", flexShrink: 0 },
  familyText: { fontSize: 12, fontWeight: 700, color: "#e6edf3", whiteSpace: "nowrap" as const, flexShrink: 0 },
  sep:        { color: "#30363d", fontSize: 12, flexShrink: 0 },
  tileText:   { fontSize: 12, fontWeight: 600, color: "#e6edf3", whiteSpace: "nowrap" as const, flexShrink: 0 },
  oppBadge: {
    fontSize: 10, fontWeight: 700, color: "#f87171",
    background: "rgba(248,113,113,0.12)", borderRadius: 4, padding: "1px 5px", flexShrink: 0,
  },
  playerText: { fontSize: 12, color: "#8b949e", whiteSpace: "nowrap" as const, overflow: "hidden", textOverflow: "ellipsis" },
  summaryText: {
    fontSize: 12, fontWeight: 700, color: "#e6edf3",
    whiteSpace: "nowrap" as const, overflow: "hidden", textOverflow: "ellipsis", minWidth: 0,
  },
  cancelBtn: {
    background: "transparent", border: "1px solid #30363d",
    color: "#c9d1d9", fontSize: 15, fontWeight: 700, padding: "0 16px",
    minHeight: 44, borderRadius: 12, touchAction: "manipulation",
    cursor: "pointer", outline: "none", flexShrink: 0, whiteSpace: "nowrap" as const,
  },
};

// ── ProTaggerLiveScreen ───────────────────────────────────────────────────────

export function ProTaggerLiveScreen({ session: sessionProp, onEnd, restoreState }: Props) {
  // Edit Players V1: player names can be corrected at Half Time / Full Time. The
  // setup squads (what every report reads) then differ from the ones the screen
  // was mounted with, so the screen reads an EFFECTIVE session. Until a names
  // edit has been saved and verified this is exactly the session passed in.
  const [setupNameOverride, setSetupNameOverride] = useState<{ home: ProTaggerSession["homeSquad"]; away: ProTaggerSession["awaySquad"] } | null>(null);
  const session = useMemo<ProTaggerSession>(
    () => (setupNameOverride ? { ...sessionProp, homeSquad: setupNameOverride.home, awaySquad: setupNameOverride.away } : sessionProp),
    [sessionProp, setupNameOverride],
  );
  const [phase, setPhase]               = useState<CapturePhase>("IDLE");
  const [pending, setPending]           = useState<PendingAction | null>(null);
  const [loggedEvents, setLoggedEvents] = useState<readonly LoggedMatchEvent[]>(
    () => restoreState?.events ?? [],
  );
  const [half, setHalf]                 = useState<1 | 2>(restoreState?.half ?? 1);
  const [clockSeconds, setClockSeconds] = useState(restoreState?.clockSeconds ?? 0);
  const [matchState, setMatchState]     = useState<MatchState>(restoreState?.matchState ?? "PRE_MATCH");
  // Whether the live clock interval is actually ticking. A freshly-restored match
  // that was saved mid-half always starts paused — the clock must not resume, and
  // tagging must not be allowed, until the coach explicitly taps Resume Match.
  // This prevents new events from being timestamped with stale, frozen clock data.
  const [clockRunning, setClockRunning] = useState(false);
  const [feedbackDot, setFeedbackDot]   = useState<{ nx: number; ny: number } | null>(null);
  // Whether the event just placed has reached storage — the pitch screen's
  // "✓ Event saved" is shown only for "saved". confirmEventIdRef names the
  // event awaiting its write; the autosave effect resolves it.
  const [eventSaveStatus, setEventSaveStatus] = useState<EventSaveStatus | null>(null);
  const confirmEventIdRef = useRef<string | null>(null);
  const [saveFeedback, setSaveFeedback] = useState<string | null>(null);
  // Set when an autosave (or the background/beforeunload flush) fails to write
  // to storage, and cleared once a save succeeds again — persistent rather than
  // timed, since the underlying storage problem persists until it doesn't.
  const [autosaveFailed, setAutosaveFailed] = useState(false);
  // Why the last failed autosave failed — selects the warning wording.
  const [autosaveFailureReason, setAutosaveFailureReason] = useState<ProTaggerSaveFailure>("unavailable");
  const lastSaveFailureRef = useRef<ProTaggerSaveFailure | null>(null);
  // True while the live match holds changes the latest persistence attempt
  // failed to store. Set only from real write results (persistLiveState, the
  // manual Save Match), never from whether a warning happens to be visible.
  const unsavedChangesRef = useRef(false);
  const [leaveConfirmOpen, setLeaveConfirmOpen] = useState(false);
  // Mirrors autosaveFailed for persistLiveState below, so
  // deriveAutosaveWarningState can be checked without depending on React
  // re-render timing.
  const autosaveFailedRef = useRef(false);
  const [wrongWayActive, setWrongWayActive] = useState(false);

  // ── Manual clock pause/resume ────────────────────────────────────────────
  // Distinct from `clockRunning`/`needsClockResume` above, which represent the
  // "reopened mid-half, clock never started this session" state and gate the
  // MATCH REOPENED screen + block tagging. A manual pause must NOT trigger
  // that screen and must NOT block tagging — so it gets its own flag.
  const [isManuallyPaused, setIsManuallyPaused] = useState(false);
  const isManuallyPausedRef = useRef(false);

  // ── Live squad state (substitutions) ─────────────────────────────────────
  const [homeSquadState, setHomeSquadState] = useState<ProTaggerSquadPlayer[]>(() =>
    restoreState ? restoreState.homeSquadLiveState : initSquad(sessionProp.homeSquad.players),
  );
  const [awaySquadState, setAwaySquadState] = useState<ProTaggerSquadPlayer[]>(() =>
    restoreState ? restoreState.awaySquadLiveState : initSquad(sessionProp.awaySquad.players),
  );
  const [subSheetOpen, setSubSheetOpen] = useState(false);
  const [subTeam, setSubTeam]           = useState<"home" | "away">("home");
  const [subOutId, setSubOutId]         = useState<string | null>(null);
  const [subInId, setSubInId]           = useState<string | null>(null);

  // ── Live review overlay ───────────────────────────────────────────────────
  const [reviewOpen, setReviewOpen]             = useState(false);
  const [reviewMatch, setReviewMatch]           = useState<ProTaggerSavedMatch | null>(null);

  // ── CTS / Actions / Reset / Notes state ─────────────────────────────────────
  // ctsOpen gates the Quick Review sheet reached via Options → "Counts Sheet
  // (CTS)". It is a 2-page pager: Page 1 is the read-only Match Overview,
  // Page 2 is this screen's full Counts Sheet (all rows, including 45/65,
  // Sideline, and Discipline). Opening/paging/closing never touches capture,
  // clock, or match state — it only reads loggedEvents at render time.
  const [ctsOpen, setCtsOpen]                   = useState(false);
  const [quickReviewPage, setQuickReviewPage]   = useState<0 | 1 | 2>(0);
  const quickReviewTouchRef                     = useRef<{ x: number; y: number } | null>(null);
  // Quick Review Page 3 (Segment Comparison) unlocks once the first half is
  // complete and never re-locks — matchState only moves forward, so this
  // stays true for the rest of the match session once HT is reached.
  // Derived here (not scattered as separate "2"/"3" constants) so the pager
  // math, dots, counter and swipe/nav boundaries all agree with each other.
  const quickReviewPage3Unlocked = matchState !== "PRE_MATCH" && matchState !== "FIRST_HALF";
  const quickReviewPageCount     = quickReviewPage3Unlocked ? 3 : 2;
  const quickReviewMaxPage       = (quickReviewPageCount - 1) as 0 | 1 | 2;
  // Single source for the pager's track/pane/transform math so the 2-page
  // state (50%/200%) and 3-page state (33.333%/300%) can never disagree with
  // each other or with quickReviewPageCount — see the Page 3 audit's pager
  // landmine findings (CS.pagerTrack/CS.pagePane below hardcode the 2-page
  // case as defaults; these overrides are the only place page count changes
  // the pager's geometry).
  const quickReviewPaneWidthPct  = 100 / quickReviewPageCount;
  const quickReviewTrackWidthPct = quickReviewPageCount * 100;
  const [actionsOpen, setActionsOpen]           = useState(false);
  const [shareSheetOpen, setShareSheetOpen]     = useState(false);
  // Match Analysis (Dashboard / Scoring / Turnovers PNGs) — a read-only
  // snapshot of the match, taken only when the coach opens it.
  const [analysisSource, setAnalysisSource]     = useState<MatchMapSource | null>(null);
  const [notesOpen, setNotesOpen]               = useState(false);
  const [resetConfirmOpen, setResetConfirmOpen] = useState(false);
  const [htConfirmOpen, setHtConfirmOpen]       = useState(false);
  const [ftConfirmOpen, setFtConfirmOpen]       = useState(false);
  const [actionsFeedback, setActionsFeedback]   = useState<string | null>(null);
  const [pdfExporting, setPdfExporting]         = useState<"ht" | "ft" | "full" | null>(null);

  const clockStartRef          = useRef<number | null>(null);
  const clockIntervalRef       = useRef<ReturnType<typeof setInterval> | null>(null);
  const clockSecondsRef        = useRef(restoreState?.clockSeconds ?? 0);
  const halfRef                = useRef<1 | 2>(restoreState?.half ?? 1);
  const loggedRef              = useRef<readonly LoggedMatchEvent[]>(restoreState?.events ?? []);
  const feedbackTimerRef       = useRef<ReturnType<typeof setTimeout> | null>(null);
  const matchStateRef          = useRef<MatchState>(restoreState?.matchState ?? "PRE_MATCH");
  // Ladies Football (LGFA Rule 327): when the first half ended, recorded at Half Time, so a sin
  // bin's unserved playing time carries into the second half; and the match's discipline model,
  // fixed for the session (resolved from the recorded cards if the match never stored one).
  const firstHalfEndRef        = useRef<number | null>(restoreState?.firstHalfEndSeconds ?? null);
  const disciplineModelRef     = useRef<DisciplineModel | undefined>(resolveDisciplineModel(session.sport, session.disciplineModel, restoreState?.events ?? []));
  const clockRunningRef        = useRef(false);
  const wrongWayActiveRef      = useRef(false);
  const wrongWayTimerRef       = useRef<ReturnType<typeof setTimeout> | null>(null);
  const actionsFeedbackTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => { clockSecondsRef.current = clockSeconds; }, [clockSeconds]);
  useEffect(() => { halfRef.current = half; }, [half]);
  useEffect(() => { loggedRef.current = loggedEvents; }, [loggedEvents]);
  useEffect(() => { matchStateRef.current = matchState; }, [matchState]);
  useEffect(() => { clockRunningRef.current = clockRunning; }, [clockRunning]);
  useEffect(() => { isManuallyPausedRef.current = isManuallyPaused; }, [isManuallyPaused]);
  useEffect(() => { wrongWayActiveRef.current = wrongWayActive; }, [wrongWayActive]);

  useEffect(() => {
    return () => {
      if (clockIntervalRef.current)        clearInterval(clockIntervalRef.current);
      if (feedbackTimerRef.current)        clearTimeout(feedbackTimerRef.current);
      if (wrongWayTimerRef.current)        clearTimeout(wrongWayTimerRef.current);
      if (actionsFeedbackTimerRef.current) clearTimeout(actionsFeedbackTimerRef.current);
    };
  }, []);

  // ── Match flow transitions ────────────────────────────────────────────────

  // Starts (or restarts) the 500ms clock tick from clockSecondsRef.current.
  // Shared by first-half start, second-half start, and resume-after-reload —
  // the only three places the clock is allowed to begin ticking.
  function startClockInterval() {
    clockStartRef.current = computeClockStartTimestamp(Date.now(), clockSecondsRef.current);
    if (clockIntervalRef.current) clearInterval(clockIntervalRef.current);
    clockIntervalRef.current = setInterval(() => {
      const elapsed = Math.floor((Date.now() - clockStartRef.current!) / 1000);
      clockSecondsRef.current = elapsed;
      setClockSeconds(elapsed);
    }, 500);
    clockRunningRef.current = true;
    setClockRunning(true);
  }

  const handleStartMatch = useCallback(() => {
    clockSecondsRef.current = 0;
    setClockSeconds(0);
    startClockInterval();
    halfRef.current = 1;
    setHalf(1);
    matchStateRef.current = "FIRST_HALF";
    setMatchState("FIRST_HALF");
    isManuallyPausedRef.current = false;
    setIsManuallyPaused(false);
  }, []);

  function freezeMatch(nextState: "HALF_TIME" | "FULL_TIME") {
    if (clockIntervalRef.current) {
      clearInterval(clockIntervalRef.current);
      clockIntervalRef.current = null;
    }
    clockRunningRef.current = false;
    setClockRunning(false);
    isManuallyPausedRef.current = false;
    setIsManuallyPaused(false);
    if (feedbackTimerRef.current) clearTimeout(feedbackTimerRef.current);
    if (wrongWayTimerRef.current) { clearTimeout(wrongWayTimerRef.current); wrongWayTimerRef.current = null; }
    wrongWayActiveRef.current = false;
    setWrongWayActive(false);
    setFeedbackDot(null);
    confirmEventIdRef.current = null;
    setEventSaveStatus(null);
    setPending(null);
    setPhase("IDLE");
    matchStateRef.current = nextState;
    setMatchState(nextState);
  }

  const handleHalfTime = useCallback(() => {
    firstHalfEndRef.current = clockSecondsRef.current;
    freezeMatch("HALF_TIME");
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleStartSecondHalf = useCallback(() => {
    resetClockForSecondHalf(clockSecondsRef, setClockSeconds);
    startClockInterval();
    halfRef.current = 2;
    setHalf(2);
    matchStateRef.current = "SECOND_HALF";
    setMatchState("SECOND_HALF");
    isManuallyPausedRef.current = false;
    setIsManuallyPaused(false);
  }, []);

  const handleFullTime = useCallback(() => {
    freezeMatch("FULL_TIME");
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Resumes a match that was reopened mid-half (restoreState.matchState is
  // FIRST_HALF/SECOND_HALF but the clock interval was never started this
  // session). Continues ticking from the saved elapsed time — never resets it.
  const handleResumeClock = useCallback(() => {
    startClockInterval();
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // ── Manual clock pause/resume ────────────────────────────────────────────
  // Stops/restarts only the setInterval tick — deliberately does NOT touch
  // clockRunning/clockRunningRef. clockRunning represents "has this session's
  // clock been started at all" (it also gates the reload MATCH REOPENED
  // screen and the tagging guard below); leaving it true across a manual
  // pause means tagging stays usable and the reload screen never appears,
  // while the frozen clockSeconds display and resume-with-no-jump behaviour
  // fall out for free from the same mechanism handleResumeClock already uses.
  const handlePauseClock = useCallback(() => {
    if (clockIntervalRef.current) {
      clearInterval(clockIntervalRef.current);
      clockIntervalRef.current = null;
    }
    isManuallyPausedRef.current = true;
    setIsManuallyPaused(true);
  }, []);

  const handleResumeFromManualPause = useCallback(() => {
    isManuallyPausedRef.current = false;
    setIsManuallyPaused(false);
    startClockInterval();
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // ── Capture flow ──────────────────────────────────────────────────────────

  // Tagging is only allowed during active halves with the clock actually running —
  // never while paused/frozen (pre-resume), which would timestamp events with stale data.
  const handleTileTap = useCallback(
    (familyId: ProTaggerFamilyId, tileLabel: string, teamSide: "FOR" | "OPP", restartOwner?: "FOR" | "OPP") => {
      const ms = matchStateRef.current;
      if (ms !== "FIRST_HALF" && ms !== "SECOND_HALF") return;
      if (!clockRunningRef.current) return;
      setPending({ familyId, tileLabel, teamSide, restartOwner, player: null, playerResolved: false });
      setPhase("PLAYER_PICK");
    },
    [],
  );

  const handlePlayerSelect = useCallback((player: SelectedPlayer | null) => {
    setPending((prev) =>
      prev ? { ...prev, player, playerResolved: true } : null,
    );
    setPhase("PITCH_TAP");
  }, []);

  // Attack direction logic: `nx` is normalised landscape-X [0,1] — the
  // length-of-pitch axis. attackingDown=true means FOR attacks toward nx=1.
  // Scoring events in the wrong half trigger a 3-second override window.
  // A second tap within that window (or any tap in the correct half) saves.
  const handlePitchTap = useCallback(
    (nx: number, ny: number) => {
      const p = pending;
      if (!p) return;

      if (SCORING_FAMILY_IDS.has(p.familyId)) {
        const attackingDown =
          (halfRef.current === 1 && session.attackDirection === "right") ||
          (halfRef.current === 2 && session.attackDirection === "left");
        const forExpectsHighNx = attackingDown;
        const tapHighNx = nx > 0.5;
        const inCorrectHalf =
          p.teamSide === "FOR"
            ? tapHighNx === forExpectsHighNx
            : tapHighNx !== forExpectsHighNx;

        if (!inCorrectHalf && !wrongWayActiveRef.current) {
          // First wrong-way tap — show warning, do not save.
          setWrongWayActive(true);
          wrongWayActiveRef.current = true;
          if (wrongWayTimerRef.current) clearTimeout(wrongWayTimerRef.current);
          wrongWayTimerRef.current = setTimeout(() => {
            setWrongWayActive(false);
            wrongWayActiveRef.current = false;
            wrongWayTimerRef.current = null;
          }, 3000);
          return;
        }
      }

      // Clear wrong-way state (normal tap or override second tap).
      if (wrongWayTimerRef.current) { clearTimeout(wrongWayTimerRef.current); wrongWayTimerRef.current = null; }
      setWrongWayActive(false);
      wrongWayActiveRef.current = false;

      const event = adaptProTaggerAction({
        familyId:          p.familyId,
        tileLabel:         getCaptureTagLabel(p.tileLabel, session.sport),
        teamSide:          p.teamSide,
        restartOwner:      p.restartOwner,
        nx,
        ny,
        half:              halfRef.current,
        matchClockSeconds: clockSecondsRef.current,
        playerId:          p.player?.playerId,
        playerName:        p.player?.playerName,
        playerNumber:      p.player?.playerNumber,
        squadId:           p.player?.squadId,
      });

      confirmEventIdRef.current = event.id;
      setEventSaveStatus("pending");
      setLoggedEvents((prev) => [...prev, event]);

      setFeedbackDot({ nx, ny });

      if (feedbackTimerRef.current) clearTimeout(feedbackTimerRef.current);
      feedbackTimerRef.current = setTimeout(() => {
        setFeedbackDot(null);
        setEventSaveStatus(null);
        setPending(null);
        setPhase("IDLE");
      }, 750);
    },
    [pending, session.attackDirection, session.sport],
  );

  const cancelFlow = useCallback(() => {
    if (feedbackTimerRef.current) clearTimeout(feedbackTimerRef.current);
    if (wrongWayTimerRef.current) { clearTimeout(wrongWayTimerRef.current); wrongWayTimerRef.current = null; }
    wrongWayActiveRef.current = false;
    setWrongWayActive(false);
    setFeedbackDot(null);
    setEventSaveStatus(null);
    setPending(null);
    setPhase("IDLE");
  }, []);

  // ── Substitutions ─────────────────────────────────────────────────────────

  const openSubSheet = useCallback(() => {
    setSubTeam("home");
    setSubOutId(null);
    setSubInId(null);
    setSubSheetOpen(true);
  }, []);

  const confirmSub = useCallback(() => {
    if (!subOutId || !subInId) return;
    const setter = subTeam === "home" ? setHomeSquadState : setAwaySquadState;
    setter((prev) => {
      const outgoing = prev.find((p) => p.id === subOutId);
      const outgoingSlot = outgoing?.activeSlot;
      return prev.map((p) => {
        if (p.id === subOutId) return { ...p, isActive: false as const, activeSlot: undefined };
        if (p.id === subInId)  return { ...p, isActive: true as const,  activeSlot: outgoingSlot };
        return p;
      });
    });
    setSubOutId(null);
    setSubInId(null);
    setSubSheetOpen(false);
  }, [subOutId, subInId, subTeam]);

  // ── Undo / Save ───────────────────────────────────────────────────────────

  const undo = useCallback(() => {
    setLoggedEvents((prev) => prev.slice(0, -1));
  }, []);

  // Opens Quick Review to Page 1 (Match Overview) every time — read-only,
  // does not touch capture/clock state.
  const openQuickReview = useCallback(() => {
    setQuickReviewPage(0);
    setCtsOpen(true);
  }, []);

  // Horizontal swipe between Quick Review's two pages. Only touchstart/
  // touchend are used (no preventDefault on touchmove), so vertical
  // scrolling inside either page is unaffected. A swipe is only recognised
  // when it's predominantly horizontal, so a vertical scroll gesture never
  // gets misread as a page change.
  const handleQuickReviewTouchStart = useCallback((e: ReactTouchEvent) => {
    const t = e.touches[0];
    quickReviewTouchRef.current = { x: t.clientX, y: t.clientY };
  }, []);
  const handleQuickReviewTouchEnd = useCallback((e: ReactTouchEvent) => {
    const start = quickReviewTouchRef.current;
    quickReviewTouchRef.current = null;
    if (!start) return;
    const t = e.changedTouches[0];
    const dx = t.clientX - start.x;
    const dy = t.clientY - start.y;
    const SWIPE_THRESHOLD = 40;
    if (Math.abs(dx) < SWIPE_THRESHOLD || Math.abs(dx) < Math.abs(dy) * 1.5) return;
    // Relative stepping (not an absolute destination) so this scales past
    // two pages: a left swipe always advances one page, capped at whichever
    // page is currently last; a right swipe always retreats one, floored at 0.
    if (dx < 0) setQuickReviewPage((p) => Math.min(p + 1, quickReviewMaxPage) as 0 | 1 | 2);
    else setQuickReviewPage((p) => Math.max(p - 1, 0) as 0 | 1 | 2);
  }, [quickReviewMaxPage]);

  const openReview = useCallback(() => {
    const events = loggedRef.current;
    const home   = session.homeTeamName.trim() || "Team A";
    const away   = session.awayTeamName.trim() || "Team B";
    const forS   = computeScoreSide(events, "FOR");
    const oppS   = computeScoreSide(events, "OPP");
    const snap   = `${fmtGP(forS.goals, forS.points)} – ${fmtGP(oppS.goals, oppS.points)}`;
    setReviewMatch({
      id:                  session.id,
      createdAt:           session.createdAt,
      homeTeamName:        home,
      awayTeamName:        away,
      venue:               session.venue.trim(),
      sport:               session.sport,
      matchType:           session.matchType,
      halfDurationMinutes: session.halfDurationMinutes,
      scorelineSnapshot:   snap,
      eventCount:          events.length,
      events,
      homeSquad:           session.homeSquad,
      awaySquad:           session.awaySquad,
      homeSquadLiveState:  homeSquadState,
      awaySquadLiveState:  awaySquadState,
      restoreContext: {
        matchState:                  matchStateRef.current,
        currentHalf:                 halfRef.current,
        matchTimeSeconds:            clockSecondsRef.current,
        firstHalfAttackingDirection: session.attackDirection,
        ...(firstHalfEndRef.current != null ? { firstHalfEndSeconds: firstHalfEndRef.current } : {}),
      },
      targets: session.targets,
      ...(disciplineModelRef.current ? { disciplineModel: disciplineModelRef.current } : {}),
      // A file exported from this review must keep both coordinate markers.
      ...(session.coordinateRepair ? { coordinateRepair: session.coordinateRepair } : {}),
      ...(session.captureGeometry != null ? { captureGeometry: session.captureGeometry } : {}),
    });
    setReviewOpen(true);
  }, [session, homeSquadState, awaySquadState]);

  // Shared by manual Save Match, Save & Finish, and autosave so every write uses
  // the same stable id (session.id) — an upsert, never a duplicate — and the same
  // field derivation. Previously each call site minted a fresh random matchId,
  // which meant saving twice in one live session created two separate saved
  // matches instead of updating one.
  const buildSaveRecords = useCallback((events: readonly LoggedMatchEvent[], squads?: SquadsForNameEdit): {
    record: SavedMatch;
    fullRecord: ProTaggerSavedMatch;
  } => {
    const home  = session.homeTeamName.trim() || "Team A";
    const away  = session.awayTeamName.trim() || "Team B";
    const venue = session.venue.trim() || "Unknown venue";
    const currentMatchState = matchStateRef.current;
    const restoreMatchState = deriveRestoreMatchState(currentMatchState, halfRef.current);

    const forScore = computeScoreSide(events, "FOR");
    const oppScore = computeScoreSide(events, "OPP");
    const scoreSnap = `${home} ${fmtScore(forScore)} v ${away} ${fmtScore(oppScore)}`;

    const record: SavedMatch = {
      id:                session.id,
      createdAt:         session.createdAt,
      label:             `${home} v ${away}`,
      homeTeamName:      home,
      awayTeamName:      away,
      venue,
      events:            events as LoggedMatchEvent[],
      eventCount:        events.length,
      scorelineSnapshot: scoreSnap,
      restoreContext: {
        matchState:                  restoreMatchState,
        currentHalf:                 halfRef.current,
        matchTimeSeconds:            clockSecondsRef.current,
        firstHalfAttackingDirection: session.attackDirection === "left" ? "LEFT" : "RIGHT",
        ...(firstHalfEndRef.current != null ? { firstHalfEndSeconds: firstHalfEndRef.current } : {}),
      },
      targets: session.targets,
    };

    const fullRecord: ProTaggerSavedMatch = {
      id:                  session.id,
      createdAt:           session.createdAt,
      homeTeamName:        home,
      awayTeamName:        away,
      venue,
      sport:               session.sport,
      matchType:           session.matchType,
      halfDurationMinutes: session.halfDurationMinutes,
      scorelineSnapshot:   scoreSnap,
      eventCount:          events.length,
      events:              events as LoggedMatchEvent[],
      homeSquad:           squads?.homeSquad ?? session.homeSquad,
      awaySquad:           squads?.awaySquad ?? session.awaySquad,
      homeSquadLiveState:  (squads?.homeLive as ProTaggerSquadPlayer[] | undefined) ?? homeSquadState,
      awaySquadLiveState:  (squads?.awayLive as ProTaggerSquadPlayer[] | undefined) ?? awaySquadState,
      restoreContext: {
        matchState:                  restoreMatchState,
        currentHalf:                 halfRef.current,
        matchTimeSeconds:            clockSecondsRef.current,
        firstHalfAttackingDirection: session.attackDirection,
        ...(firstHalfEndRef.current != null ? { firstHalfEndSeconds: firstHalfEndRef.current } : {}),
      },
      targets: session.targets,
      ...(disciplineModelRef.current ? { disciplineModel: disciplineModelRef.current } : {}),
      // R6: a repaired match keeps its marker through resume + every save path.
      ...(session.coordinateRepair ? { coordinateRepair: session.coordinateRepair } : {}),
      ...(session.captureGeometry != null ? { captureGeometry: session.captureGeometry } : {}),
    };

    return { record, fullRecord };
  }, [session, homeSquadState, awaySquadState]);


  // ── Edit Players V1 ───────────────────────────────────────────────────────
  // Names only, by player id, at Half Time / Full Time. The order is fixed:
  //   1. build the patched squads and the record they would produce, and require
  //      that record to differ from today's only in name fields (strict allowlist);
  //   2. write it, then READ IT BACK and verify it;
  //   3. only then change the live and setup squads in memory.
  // A failed write changes nothing. A write that cannot be confirmed changes
  // nothing in memory either — the editor stays open with the coach's draft.
  const [nameEditorOpen, setNameEditorOpen]     = useState(false);
  const [nameEditorNotice, setNameEditorNotice] = useState<NameEditorNotice | null>(null);
  const [nameEditorSaving, setNameEditorSaving] = useState(false);
  const [namesSavedFlash, setNamesSavedFlash]   = useState(false);
  const unconfirmedNameEditRef = useRef<{ intended: ProTaggerSavedMatch; squads: SquadsForNameEdit; patches: SquadNamePatches } | null>(null);
  const namesFlashTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const commitNameEdit = useCallback((squads: SquadsForNameEdit) => {
    // Same synchronous handler → React batches these into one render.
    setHomeSquadState(squads.homeLive as ProTaggerSquadPlayer[]);
    setAwaySquadState(squads.awayLive as ProTaggerSquadPlayer[]);
    setSetupNameOverride({ home: squads.homeSquad, away: squads.awaySquad });
    // The record in storage already holds everything: clear any stale autosave warning.
    unsavedChangesRef.current = false;
    autosaveFailedRef.current = false;
    setAutosaveFailed(false);
    unconfirmedNameEditRef.current = null;
    setNameEditorNotice(null);
    setNameEditorSaving(false);
    setNameEditorOpen(false);
    setNamesSavedFlash(true);
    if (namesFlashTimerRef.current) clearTimeout(namesFlashTimerRef.current);
    namesFlashTimerRef.current = setTimeout(() => setNamesSavedFlash(false), 2500);
  }, []);

  const handleSaveNames = useCallback((patches: SquadNamePatches) => {
    setNameEditorSaving(true);
    setNameEditorNotice(null);
    const current: SquadsForNameEdit = {
      homeSquad: session.homeSquad, awaySquad: session.awaySquad,
      homeLive: homeSquadStateRef.current, awayLive: awaySquadStateRef.current,
    };
    const fail = (text: string) => { setNameEditorNotice({ kind: "error", text }); setNameEditorSaving(false); };
    const applied = applyNamePatches(current, patches);
    if (!applied.ok) { fail("Names were not saved: one of the names could not be applied."); return; }
    const events = loggedRef.current;
    const before   = buildSaveRecords(events, current).fullRecord;
    const intended = buildSaveRecords(events, applied.squads).fullRecord;
    if (findDisallowedRecordDifferences(before, intended).length > 0) {
      fail("Names were not saved: the update would have changed more than names. Nothing was changed.");
      return;
    }
    const written = saveProTaggerMatchFullResult(intended);
    if (!written.ok) { fail(`${saveFailureText(written.reason)} Names were not saved; nothing was changed.`); return; }
    const stored = readProTaggerMatches().find((m) => m.id === intended.id);
    const verified = verifyPersistedMatch(intended, stored);
    if (!verified.ok || !stored || !storedHasPatchedNames(stored, patches)) {
      unconfirmedNameEditRef.current = { intended, squads: applied.squads, patches };
      setNameEditorNotice({ kind: "uncertain", text: "Could not confirm the names were saved. Your changes are still here and the match is unchanged. Tap Check storage again, or Cancel." });
      setNameEditorSaving(false);
      return;
    }
    commitNameEdit(applied.squads);
  }, [session, buildSaveRecords, commitNameEdit]);

  // Read-only: looks at storage again, never writes.
  const handleRecheckNames = useCallback(() => {
    const pending = unconfirmedNameEditRef.current;
    if (!pending) return;
    const stored = readProTaggerMatches().find((m) => m.id === pending.intended.id);
    if (verifyPersistedMatch(pending.intended, stored).ok && stored && storedHasPatchedNames(stored, pending.patches)) {
      commitNameEdit(pending.squads);
    } else {
      setNameEditorNotice({ kind: "uncertain", text: "Still could not confirm the names were saved. Nothing was changed. Check storage again or Cancel." });
    }
  }, [commitNameEdit]);

  const closeNameEditor = useCallback(() => {
    unconfirmedNameEditRef.current = null;
    setNameEditorNotice(null);
    setNameEditorSaving(false);
    setNameEditorOpen(false);
  }, []);

  // ── Autosave ────────────────────────────────────────────────────────────────
  // Every committed change is written immediately (see
  // pro-tagger-live-persistence.ts): a completed event, Undo, HT, Start Second
  // Half, FT, a live Review edit/delete, a substitution, a manual pause/resume.
  // Writes go to the same upsert-by-id store as manual Save Match, so a
  // recovered match shows up in Saved Matches and the home-screen "Resume
  // in-progress match" banner without any separate recovery mechanism. The
  // writer reads refs, so the effect below, the background flush and the
  // beforeunload flush all store the same, latest state.
  const buildSaveRecordsRef = useRef(buildSaveRecords);
  const homeSquadStateRef   = useRef(homeSquadState);
  const awaySquadStateRef   = useRef(awaySquadState);
  useEffect(() => {
    buildSaveRecordsRef.current = buildSaveRecords;
    homeSquadStateRef.current   = homeSquadState;
    awaySquadStateRef.current   = awaySquadState;
  }, [buildSaveRecords, homeSquadState, awaySquadState]);

  const persisterRef = useRef<ReturnType<typeof createLivePersister> | null>(null);
  if (persisterRef.current === null) {
    persisterRef.current = createLivePersister((snapshot) => {
      const result = saveProTaggerMatchFullResult(buildSaveRecordsRef.current(snapshot.events as readonly LoggedMatchEvent[]).fullRecord);
      lastSaveFailureRef.current = result.ok ? null : result.reason;
      return result.ok;
    });
  }

  const persistLiveState = useCallback((): LivePersistResult => {
    const result = persisterRef.current!.persist({
      events:       loggedRef.current,
      matchState:   matchStateRef.current,
      half:         halfRef.current,
      clockSeconds: clockSecondsRef.current,
      homeSquad:    homeSquadStateRef.current,
      awaySquad:    awaySquadStateRef.current,
    });
    // A skipped write reports ok (the snapshot matched the last successful
    // write, or there is no match to store yet), so this is exactly "the
    // latest state is not in storage".
    unsavedChangesRef.current = !result.ok;
    if (result.wrote) {
      if (!result.ok && lastSaveFailureRef.current) setAutosaveFailureReason(lastSaveFailureRef.current);
      const { nextShown, changed } = deriveAutosaveWarningState(autosaveFailedRef.current, result.ok);
      if (changed) {
        autosaveFailedRef.current = nextShown;
        setAutosaveFailed(nextShown);
      }
    }
    return result;
  }, []);

  useEffect(() => {
    const result = persistLiveState();
    // Resolve the pitch screen's confirmation for the event just placed: it
    // reads "✓ Event saved" only once that event is actually in storage.
    const confirmId = confirmEventIdRef.current;
    if (confirmId !== null && loggedEvents.some((e) => e.id === confirmId)) {
      confirmEventIdRef.current = null;
      setEventSaveStatus(eventSaveStatusFromResult(result));
    }
  }, [loggedEvents, matchState, half, homeSquadState, awaySquadState, isManuallyPaused, persistLiveState]);

  // Background flush: the app is switched away from, the screen is locked, or
  // the page is being hidden/unloaded. Stores the latest match clock as well.
  useEffect(
    () => registerBackgroundFlush(document, window, () => { persistLiveState(); }),
    [persistLiveState],
  );

  // Desktop tab close/refresh: flush, and ask the browser to confirm leaving.
  // beforeunload fires as the page is going away, so there's no reliable way to
  // render new UI in response to it — this can only set state for the case
  // where the browser's "leave site?" prompt is declined and the screen stays up.
  useEffect(() => {
    const hasLiveMatchState = loggedEvents.length > 0 || matchState !== "PRE_MATCH";
    if (!hasLiveMatchState) return;
    const onBeforeUnload = (event: BeforeUnloadEvent) => {
      persistLiveState();
      event.preventDefault();
      event.returnValue = "Save match before leaving or refreshing.";
    };
    window.addEventListener("beforeunload", onBeforeUnload);
    return () => window.removeEventListener("beforeunload", onBeforeUnload);
  }, [loggedEvents.length, matchState, persistLiveState]);

  // Leaving the live screen (Options → Home, FT "Finish"). With every change
  // stored it leaves at once, as before. If the latest write failed, one more
  // save is attempted (space may have been freed elsewhere); if that also
  // fails, the coach is asked before anything held only in memory is lost.
  const requestLeave = useCallback(() => {
    if (unsavedChangesRef.current) persistLiveState();
    if (unsavedChangesRef.current) {
      setLeaveConfirmOpen(true);
      return;
    }
    onEnd();
  }, [persistLiveState, onEnd]);

  // Used only by FT "Save & Finish" — saves AND exits.
  const handleSaveAndEnd = useCallback(() => {
    const events = loggedRef.current;
    if (events.length === 0) {
      setSaveFeedback("No events to save.");
      setTimeout(() => setSaveFeedback(null), 2000);
      return;
    }

    // The Event Stats record first: it is the one the match lives in. Only
    // when it is stored does the match end; a missing Match Stats archive
    // copy is reported before leaving.
    const { record, fullRecord } = buildSaveRecords(events);
    const saved = saveProTaggerMatchFullResult(fullRecord);
    if (!saved.ok) {
      setSaveFeedback(saveFailureText(saved.reason));
      setTimeout(() => setSaveFeedback(null), 3000);
      return;
    }
    const copied = saveProTaggerMatchResult(record);
    if (!copied.ok) {
      setSaveFeedback(archiveCopyFailureText(copied.reason));
      setTimeout(onEnd, 3000);
      return;
    }
    onEnd();
  }, [buildSaveRecords, onEnd]);

  // Actions → Save Match: saves to localStorage, stays in match, no onEnd().
  const handleSaveMatch = useCallback(() => {
    const events = loggedRef.current;
    if (actionsFeedbackTimerRef.current) clearTimeout(actionsFeedbackTimerRef.current);

    if (events.length === 0) {
      setActionsFeedback("No events to save yet.");
      actionsFeedbackTimerRef.current = setTimeout(() => setActionsFeedback(null), 2500);
      return;
    }

    const { record, fullRecord } = buildSaveRecords(events);
    const saved = saveProTaggerMatchFullResult(fullRecord);
    if (!saved.ok) {
      setActionsFeedback(saveFailureText(saved.reason));
      actionsFeedbackTimerRef.current = setTimeout(() => setActionsFeedback(null), 3000);
      return;
    }
    // The Event Stats record is stored, so any lingering autosave-failure
    // warning is cleared rather than waiting for the next write.
    unsavedChangesRef.current = false;
    autosaveFailedRef.current = false;
    setAutosaveFailed(false);
    const copied = saveProTaggerMatchResult(record);
    if (!copied.ok) {
      setActionsFeedback(archiveCopyFailureText(copied.reason));
      actionsFeedbackTimerRef.current = setTimeout(() => setActionsFeedback(null), 4000);
      return;
    }
    setActionsFeedback("✓ Match saved");
    actionsFeedbackTimerRef.current = setTimeout(() => setActionsFeedback(null), 2500);
    setActionsOpen(false);
  }, [buildSaveRecords]);

  // Actions → Share Summary PNG.
  const captureShareCardBlob = useCallback(async (): Promise<Blob> => {
    const events = loggedRef.current;
    const home   = session.homeTeamName.trim() || "Home";
    const away   = session.awayTeamName.trim() || "Away";
    const venue  = session.venue.trim() || "";
    const ms     = matchStateRef.current;
    const stageLabel: "Half Time" | "Full Time" = ms === "FULL_TIME" ? "Full Time" : "Half Time";

    const forScore = computeScoreSide(events, "FOR");
    const oppScore = computeScoreSide(events, "OPP");

    const file = await buildStatsShareCardPng({
      stageLabel,
      homeTeamName: home,
      awayTeamName: away,
      venueLabel:   venue,
      clockLabel:   fmtClock(clockSecondsRef.current),
      homeScore:    forScore,
      awayScore:    oppScore,
      eventCount:   events.length,
      events,
      // Event Stats: verified report definitions and the sport's own wording (EX-2).
      sport:           session.sport,
      disciplineModel: disciplineModelRef.current,
    });
    if (!file) {
      throw new Error("Could not build summary image");
    }
    return file;
  }, [session]);
  const handleShare = useCallback(() => {
    setActionsOpen(false);
    setShareSheetOpen(true);
  }, []);

  // Actions → Match Analysis (portrait PNGs). Availability is re-checked
  // against the current match state at tap time; HT / FT inside the screen
  // follow the same state.
  const openMatchAnalysis = useCallback(() => {
    const state = matchStateRef.current;
    if (!dashboardAvailability(state).ht) return;
    setActionsOpen(false);
    setAnalysisSource(mapSourceFromLive(session, loggedRef.current, state, { home: homeSquadState, away: awaySquadState }));
  }, [session, homeSquadState, awaySquadState]);

  // Actions → HT Snapshot PDF (first-half debrief).
  const handleHtSnapshotPdf = useCallback(() => {
    const events = loggedRef.current;
    if (!events.some((e) => e.period === "1H")) return;
    if (pdfExporting !== null) return;
    if (actionsFeedbackTimerRef.current) clearTimeout(actionsFeedbackTimerRef.current);
    setPdfExporting("ht");
    void exportWithClubCrests(buildLiveSnapshotInput(session, events, "HALF_TIME_SNAPSHOT"), { home: session.homeSquad, away: session.awaySquad }, exportSnapshotPdf)
      .then(() => {
        setActionsFeedback("✓ HT PDF exported");
        actionsFeedbackTimerRef.current = setTimeout(() => setActionsFeedback(null), 2500);
      })
      .catch(() => {
        setActionsFeedback("Export failed");
        actionsFeedbackTimerRef.current = setTimeout(() => setActionsFeedback(null), 3000);
      })
      .finally(() => setPdfExporting(null));
  }, [session, pdfExporting]);

  // Actions → Full Review PDF.
  const handleFullReviewPdf = useCallback(() => {
    const events = loggedRef.current;
    if (events.length === 0) return;
    if (pdfExporting !== null) return;
    if (actionsFeedbackTimerRef.current) clearTimeout(actionsFeedbackTimerRef.current);
    setPdfExporting("full");
    void exportWithClubCrests(buildLivePdfInput(session, events), { home: session.homeSquad, away: session.awaySquad }, exportReviewPdf)
      .then(() => {
        setActionsFeedback("✓ Review PDF exported");
        actionsFeedbackTimerRef.current = setTimeout(() => setActionsFeedback(null), 2500);
      })
      .catch(() => {
        setActionsFeedback("Export failed");
        actionsFeedbackTimerRef.current = setTimeout(() => setActionsFeedback(null), 3000);
      })
      .finally(() => setPdfExporting(null));
  }, [session, pdfExporting]);

  // Actions → FT Snapshot PDF (full-match summary, only at full time).
  const handleFtSnapshotPdf = useCallback(() => {
    const events = loggedRef.current;
    if (matchStateRef.current !== "FULL_TIME" || events.length === 0) return;
    if (pdfExporting !== null) return;
    if (actionsFeedbackTimerRef.current) clearTimeout(actionsFeedbackTimerRef.current);
    setPdfExporting("ft");
    void exportWithClubCrests(buildLiveSnapshotInput(session, events, "FULL_TIME_SNAPSHOT"), { home: session.homeSquad, away: session.awaySquad }, exportSnapshotPdf)
      .then(() => {
        setActionsFeedback("✓ FT PDF exported");
        actionsFeedbackTimerRef.current = setTimeout(() => setActionsFeedback(null), 2500);
      })
      .catch(() => {
        setActionsFeedback("Export failed");
        actionsFeedbackTimerRef.current = setTimeout(() => setActionsFeedback(null), 3000);
      })
      .finally(() => setPdfExporting(null));
  }, [session, pdfExporting]);

  // Actions → Reset Match (called after confirm).
  //
  // The confirm dialog promises the logged events are "permanently deleted" —
  // clearing only in-memory state left the stale pre-reset record sitting in
  // storage (autosave's own PRE_MATCH/empty-events guard means it's never
  // overwritten after a reset), so a "deleted" match could resurrect via the
  // Home resume banner or the Saved Matches list. Delete the persisted record
  // through the same storage function explicit Saved Match deletion uses,
  // before clearing in-memory state.
  const handleReset = useCallback(() => {
    const hadLiveMatchState = matchStateRef.current !== "PRE_MATCH" || loggedRef.current.length > 0;
    const removal = hadLiveMatchState ? deleteProTaggerMatchResult(session.id) : null;
    // "not-found": nothing was stored for this match, so nothing is left behind.
    const deleted = removal === null || removal.ok || removal.reason === "not-found";
    if (!deleted && removal && removal.reason !== "not-found" && removal.reason !== null) setAutosaveFailureReason(removal.reason);
    if (clockIntervalRef.current) { clearInterval(clockIntervalRef.current); clockIntervalRef.current = null; }
    if (feedbackTimerRef.current) { clearTimeout(feedbackTimerRef.current); feedbackTimerRef.current = null; }
    if (wrongWayTimerRef.current) { clearTimeout(wrongWayTimerRef.current); wrongWayTimerRef.current = null; }
    if (actionsFeedbackTimerRef.current) { clearTimeout(actionsFeedbackTimerRef.current); actionsFeedbackTimerRef.current = null; }
    clockSecondsRef.current = 0;
    halfRef.current = 1;
    loggedRef.current = [];
    matchStateRef.current = "PRE_MATCH";
    wrongWayActiveRef.current = false;
    isManuallyPausedRef.current = false;
    setLoggedEvents([]);
    setClockSeconds(0);
    setHalf(1);
    setMatchState("PRE_MATCH");
    setPhase("IDLE");
    setPending(null);
    setFeedbackDot(null);
    setWrongWayActive(false);
    setIsManuallyPaused(false);
    setSaveFeedback(null);
    setActionsFeedback(null);
    setResetConfirmOpen(false);
    setActionsOpen(false);
    setHomeSquadState(initSquad(session.homeSquad.players));
    setAwaySquadState(initSquad(session.awaySquad.players));
    // A genuine storage failure (not the ordinary "nothing to delete yet"
    // case) leaves the pre-reset record sitting in storage despite the
    // in-memory screen showing PRE_MATCH — surface the same persistent
    // storage-unavailable warning autosave already uses, rather than
    // silently claiming the reset fully succeeded.
    autosaveFailedRef.current = !deleted;
    setAutosaveFailed(!deleted);
  }, [session]);

  // ── Render ────────────────────────────────────────────────────────────────

  const homeLabel = session.homeTeamName.trim() || session.homeSquad.teamName?.trim() || "Home";
  const awayLabel = session.awayTeamName.trim() || session.awaySquad.teamName?.trim() || "Away";
  const canUndo   = phase === "IDLE" && loggedEvents.length > 0;
  const canSave   = phase === "IDLE" && loggedEvents.length > 0;

  // An explicit manual-save message (ephemeral) always takes priority; otherwise
  // fall back to the persistent autosave-failure warning while it's active.
  const displayedSaveFeedback = saveFeedback ?? (autosaveFailed ? saveFailureText(autosaveFailureReason) : null);

  const forScore = computeScoreSide(loggedEvents, "FOR");
  const oppScore = computeScoreSide(loggedEvents, "OPP");

  const badgeAccent         = MATCH_STATE_COLOUR[matchState];
  const homeColour          = session.homeSquad.primaryColour   ?? "#16a34a";
  const awayColour          = session.awaySquad.primaryColour   ?? "#dc2626";
  const homeSecondaryColour = session.homeSquad.secondaryColour ?? "#ffffff";
  const awaySecondaryColour = session.awaySquad.secondaryColour ?? "#ffffff";
  // Jersey Designer V2 — presentation only, passed straight to the jersey
  // icons and the Player Picker. Never read by capture logic.
  const homeKit             = session.homeSquad.kit;
  const awayKit             = session.awaySquad.kit;

  // Subs sheet derived values (computed once per render, outside JSX).
  const subSquadState    = subTeam === "home" ? homeSquadState : awaySquadState;
  const subTeamLabel     = subTeam === "home" ? homeLabel : awayLabel;
  const subTeamColour    = subTeam === "home" ? homeColour : awayColour;
  const subActivePlayers = subSquadState.filter((p) => p.isActive !== false);
  const subBenchPlayers  = subSquadState.filter((p) => p.isActive === false);
  const subCanConfirm    = subOutId !== null && subInId !== null;

  const isActivePlaying = matchState === "FIRST_HALF" || matchState === "SECOND_HALF";
  // A resumed-mid-half match starts paused (clockRunning=false) until the coach
  // explicitly confirms; tagging and normal controls stay hidden until then.
  const needsClockResume = isActivePlaying && !clockRunning;
  const isLiveTagging = isActivePlaying && clockRunning;
  const isHurlingOrCamogie = session.sport === "hurling" || session.sport === "camogie";
  // "65" in hurling only; camogie's end-line free is a 45 (Rule 11.14).
  const restartTerm45 = session.sport === "hurling" ? "65" : "45";

  // CTS counts — only computed when CTS sheet is open.
  const cardReading = { sport: session.sport, model: disciplineModelRef.current };
  const forCts = ctsOpen ? computeProTaggerCounts(loggedEvents, "FOR", cardReading) : null;
  const oppCts = ctsOpen ? computeProTaggerCounts(loggedEvents, "OPP", cardReading) : null;
  // Quick Review Page 1 model — built fresh every time the sheet is open (no
  // caching), from the CURRENT loggedEvents, so an edit made in Event Map and
  // then re-opening Quick Review reflects the latest state. Page 2 (Counts
  // Sheet) keeps its own original computeProTaggerCounts values above; Page 1
  // never reads from them — see quickReviewMatchOverview.ts.
  // Report-layer view of the events (historical restarts without an owner →
  // explicit UNKNOWN); the stored loggedEvents are never modified.
  const reportEvents = ctsOpen ? toEventStatsReportEvents(loggedEvents) : loggedEvents;
  const quickReviewModel = ctsOpen
    ? buildQuickReviewMatchOverview(reportEvents, homeLabel, awayLabel)
    : null;

  // Quick Review Page 3 model — same "build fresh, no caching" pattern as
  // Page 1, only computed once the sheet is open AND Page 3 is unlocked.
  // firstHalfAttackingDirection is normalised the same way
  // buildLiveSnapshotInput already does elsewhere in this file — the match's
  // real recorded direction, never guessed or independently re-derived.
  const quickReviewSegmentModel = ctsOpen && quickReviewPage3Unlocked
    ? buildQuickReviewSegmentBreakdown(
        reportEvents,
        homeLabel,
        awayLabel,
        session.attackDirection === "left" ? "LEFT" : "RIGHT",
      )
    : null;
  // At Full Time Page 3 also shows the second half (segments 4/5/6), built
  // the same way from second-half events only. At Half Time (and during the
  // second half) Page 3 stays first-half only, unchanged.
  const quickReviewPage3FullTime = matchState === "FULL_TIME";
  const quickReviewSecondHalfSegmentModel = quickReviewSegmentModel && quickReviewPage3FullTime
    ? buildQuickReviewSegmentBreakdown(
        reportEvents,
        homeLabel,
        awayLabel,
        session.attackDirection === "left" ? "LEFT" : "RIGHT",
        2,
      )
    : null;

  // Discipline player status — derived fresh from loggedEvents every render
  // (no independent mutable state), so Undo/reload/restore all just work.
  // Passed into the single shared ProTaggerPlayerPicker below so RED/SIN BIN
  // apply automatically to every event family that reuses that picker —
  // no per-family Red checks needed elsewhere.
  const disciplineStatus = buildDisciplineStatusMap(
    loggedEvents, half === 1 ? "1H" : "2H", clockSeconds,
    session.sport === "ladies_football"
      ? { halfDurationMinutes: session.halfDurationMinutes, firstHalfEndSeconds: firstHalfEndRef.current, model: disciplineModelRef.current }
      : undefined,
  );

  // Ladies Football: on a Discipline → Red tap, a player dismissed by a second Yellow whose Red has not
  // been recorded is left selectable, so the Red the referee shows can be recorded (the same
  // dismissal, counted once). Every other tap shows the full status map.
  const recordableRed = redCardRecordablePlayers(loggedEvents, disciplineStatus, pending ? { sport: session.sport, familyId: pending.familyId, tileLabel: pending.tileLabel } : null);
  const pickerDisciplineStatus = recordableRed.size
    ? new Map([...disciplineStatus].filter(([player]) => !recordableRed.has(player)))
    : disciplineStatus;

  // Whose squad the player picker opens: the tapped row's team, except
  // Turnover, where both rows tag OUR player (see resolvePickerTeamSide).
  const pickerTeamSide = pending ? resolvePickerTeamSide(pending.familyId, pending.teamSide) : "FOR";

  return (
    <div style={S.shell}>

      {/* ── Compact match header (always visible) ──────────────────────── */}
      <div style={S.header}>

        {/* Scoreboard row */}
        <div style={S.scoreboard}>
          <ProTaggerMiniJersey primary={homeColour} secondary={homeSecondaryColour} kit={homeKit} size={18} />
          <span style={{ ...S.teamNameLeft, color: homeColour }}>{homeLabel}</span>
          <span style={S.scoreLeft}>{fmtGP(forScore.goals, forScore.points)}</span>
          <span style={S.vSep}>v</span>
          <span style={S.scoreRight}>{fmtGP(oppScore.goals, oppScore.points)}</span>
          <span style={{ ...S.teamNameRight, color: awayColour }}>{awayLabel}</span>
          <ProTaggerMiniJersey primary={awayColour} secondary={awaySecondaryColour} kit={awayKit} size={18} />
        </div>

        {/* Controls row */}
        <div style={S.controls}>
          <span style={{ ...S.stateBadge, borderColor: badgeAccent, color: badgeAccent }}>
            {MATCH_STATE_LABEL[matchState]}
          </span>
          <span style={S.clock}>{fmtClock(clockSeconds)}</span>
          <span style={S.spacer} />

          {matchState === "PRE_MATCH" && (
            <button onClick={handleStartMatch} style={S.startBtn}>▶ Start</button>
          )}
          {isActivePlaying && !needsClockResume && !isManuallyPaused && (
            <button onClick={handlePauseClock} style={S.pauseBtn}>⏸ Pause</button>
          )}
          {isManuallyPaused && (
            <button onClick={handleResumeFromManualPause} style={S.resumeClockBtn}>▶ Resume</button>
          )}
          {matchState === "FIRST_HALF" && clockRunning && (
            <button onClick={() => setHtConfirmOpen(true)} style={S.htBtn}>HT</button>
          )}
          {matchState === "SECOND_HALF" && clockRunning && (
            <button onClick={() => setFtConfirmOpen(true)} style={S.ftBtn}>FT</button>
          )}
          {isLiveTagging && (
            <button style={S.subsBtn} onClick={openSubSheet}>⇄ Subs</button>
          )}

          <button
            onClick={undo}
            disabled={!canUndo}
            style={{ ...S.iconBtn, ...S.undoBtn, ...(!canUndo ? S.btnDisabled : {}) }}
          >
            ↩
          </button>
        </div>
      </div>

      {/* ══ MATCH BREAK SCREENS ════════════════════════════════════════════ */}

      {matchState === "HALF_TIME" && (
        <div style={S.breakScreen}>
          <span style={S.breakLabel}>HALF TIME</span>
          <div style={S.breakScoreLine}>
            <span style={S.breakScoreTeam}>{homeLabel}</span>
            <span style={S.breakScoreValue}>
              {fmtGP(forScore.goals, forScore.points)}
            </span>
            <span style={S.breakScoreVSep}>–</span>
            <span style={S.breakScoreValue}>
              {fmtGP(oppScore.goals, oppScore.points)}
            </span>
            <span style={S.breakScoreTeam}>{awayLabel}</span>
          </div>
          <button onClick={handleStartSecondHalf} style={S.resumeBtn}>
            START SECOND HALF
          </button>
          <button
            style={S.breakEditPlayersBtn}
            onClick={() => { setNameEditorNotice(null); setNameEditorOpen(true); }}
          >
            Edit Players
          </button>
          {loggedEvents.length > 0 && (
            <button style={S.reviewMapBtn} onClick={openReview}>
              Event Map
            </button>
          )}
          <button
            style={S.breakOptionsBtn}
            onClick={() => { setActionsFeedback(null); setActionsOpen(true); }}
          >
            ⋯ Options
          </button>
          {namesSavedFlash && <span style={S.saveFeedbackText}>✓ Names saved</span>}
          {displayedSaveFeedback && <span style={S.saveFeedbackText}>{displayedSaveFeedback}</span>}
        </div>
      )}

      {matchState === "FULL_TIME" && (
        <div style={S.breakScreen}>
          <span style={S.breakLabel}>MATCH COMPLETE</span>
          <div style={S.breakScoreLine}>
            <span style={S.breakScoreTeam}>{homeLabel}</span>
            <span style={S.breakScoreValue}>
              {fmtGP(forScore.goals, forScore.points)}
            </span>
            <span style={S.breakScoreVSep}>–</span>
            <span style={S.breakScoreValue}>
              {fmtGP(oppScore.goals, oppScore.points)}
            </span>
            <span style={S.breakScoreTeam}>{awayLabel}</span>
          </div>
          {canSave ? (
            <button onClick={handleSaveAndEnd} style={S.resumeBtn}>Save &amp; Finish</button>
          ) : (
            <button onClick={requestLeave} style={{ ...S.resumeBtn, background: "#21262d", borderColor: "#30363d" }}>
              Finish
            </button>
          )}
          <button
            style={S.breakEditPlayersBtn}
            onClick={() => { setNameEditorNotice(null); setNameEditorOpen(true); }}
          >
            Edit Players
          </button>
          {loggedEvents.length > 0 && (
            <button style={S.reviewMapBtn} onClick={openReview}>
              Event Map
            </button>
          )}
          {/* FULL_TIME has no other route to Options (the footer strip that
              normally carries it isn't rendered on break screens) — Save/
              Share/PDF exports live there, so it must stay reachable. */}
          <button
            style={S.breakOptionsBtn}
            onClick={() => { setActionsFeedback(null); setActionsOpen(true); }}
          >
            ⋯ Options
          </button>
          {namesSavedFlash && <span style={S.saveFeedbackText}>✓ Names saved</span>}
          {displayedSaveFeedback && <span style={S.saveFeedbackText}>{displayedSaveFeedback}</span>}
        </div>
      )}

      {needsClockResume && (
        <div style={S.breakScreen}>
          <span style={S.breakLabel}>MATCH REOPENED</span>
          <span style={S.resumeHint}>
            This match was reloaded mid-{half === 2 ? "second" : "first"}-half. The clock is
            paused at {fmtClock(clockSeconds)} — tap Resume to continue timing and logging.
          </span>
          <div style={S.breakScoreLine}>
            <span style={S.breakScoreTeam}>{homeLabel}</span>
            <span style={S.breakScoreValue}>
              {fmtGP(forScore.goals, forScore.points)}
            </span>
            <span style={S.breakScoreVSep}>–</span>
            <span style={S.breakScoreValue}>
              {fmtGP(oppScore.goals, oppScore.points)}
            </span>
            <span style={S.breakScoreTeam}>{awayLabel}</span>
          </div>
          <button onClick={handleResumeClock} style={S.resumeBtn}>
            RESUME MATCH
          </button>
          {loggedEvents.length > 0 && (
            <button style={S.reviewMapBtn} onClick={openReview}>
              Event Map
            </button>
          )}
          <button
            style={S.breakOptionsBtn}
            onClick={() => { setActionsFeedback(null); setActionsOpen(true); }}
          >
            ⋯ Options
          </button>
        </div>
      )}

      {/* ══ NORMAL CAPTURE FLOW (hidden during break screens) ═══════════════ */}

      {matchState !== "HALF_TIME" && matchState !== "FULL_TIME" && !needsClockResume && (
        <>
          {/* SCREEN: IDLE */}
          {phase === "IDLE" && (
            <>
              <ProTaggerFamilyGrid
                sport={session.sport}
                awayTeamName={awayLabel}
                onTileTap={handleTileTap}
              />
              <div style={S.strip}>
                {displayedSaveFeedback ? (
                  <span style={{ ...S.saveFeedbackText, ...S.stripStatusFlex }}>{displayedSaveFeedback}</span>
                ) : matchState === "PRE_MATCH" ? (
                  <span style={S.eventCount}>Press ▶ Start to begin</span>
                ) : (
                  <span style={S.eventCount}>
                    {loggedEvents.length > 0
                      ? `${loggedEvents.length} event${loggedEvents.length !== 1 ? "s" : ""} logged`
                      : "Tap a tile to log an event"}
                  </span>
                )}
                <div style={S.stripActions}>
                  <button
                    style={S.stripOptionsBtn}
                    onClick={() => { setActionsFeedback(null); setActionsOpen(true); }}
                  >
                    ⋯ Options
                  </button>
                  <button
                    style={S.voiceNotesBtn}
                    onClick={() => setNotesOpen(true)}
                  >
                    🎤 Voice Notes
                  </button>
                </div>
              </div>
            </>
          )}

          {/* SCREEN: PLAYER_PICK */}
          {phase === "PLAYER_PICK" && pending && (
            <>
              <PendingContextBar
                pending={pending}
                sport={session.sport}
                homeTeamName={homeLabel}
                awayTeamName={awayLabel}
                showPlayer={false}
                onCancel={cancelFlow}
              />
              <div style={S.pickerWrap}>
                <ProTaggerPlayerPicker
                  teamLabel={
                    pickerTeamSide === "FOR"
                      ? (session.homeTeamName.trim() || "Home")
                      : (session.awayTeamName.trim() || "Away")
                  }
                  squad={
                    pickerTeamSide === "FOR"
                      ? homeSquadState
                      : awaySquadState
                  }
                  squadId={
                    pickerTeamSide === "FOR"
                      ? session.homeSquad.id
                      : session.awaySquad.id
                  }
                  teamColour={
                    pickerTeamSide === "FOR" ? homeColour : awayColour
                  }
                  secondaryColour={
                    pickerTeamSide === "FOR" ? homeSecondaryColour : awaySecondaryColour
                  }
                  kit={pickerTeamSide === "FOR" ? homeKit : awayKit}
                  disciplineStatus={pickerDisciplineStatus}
                  onSelect={handlePlayerSelect}
                />
              </div>
            </>
          )}

          {/* SCREEN: PITCH_TAP */}
          {phase === "PITCH_TAP" && pending && (
            <>
              <PendingContextBar
                pending={pending}
                sport={session.sport}
                homeTeamName={homeLabel}
                awayTeamName={awayLabel}
                showPlayer={true}
                onCancel={cancelFlow}
              />
              <div style={S.pitchWrap}>
                <ProTaggerPitchView
                  sport={session.sport}
                  attackDirection={session.attackDirection}
                  half={half}
                  feedbackDot={feedbackDot}
                  interactive={feedbackDot === null}
                  onTap={handlePitchTap}
                />
              </div>
              <div style={S.pitchFooter}>
                {feedbackDot ? (
                  eventSaveStatus === "saved" ? (
                    <span style={S.savedText}>✓ Event saved</span>
                  ) : eventSaveStatus === "failed" ? (
                    <span style={S.saveFeedbackText}>{saveFailureText(autosaveFailureReason)}</span>
                  ) : null
                ) : wrongWayActive ? (
                  <span style={S.wrongWayText}>Wrong way? Tap again to override</span>
                ) : (
                  <span style={S.tapHintText}>Tap the pitch to place the event</span>
                )}
              </div>
            </>
          )}
        </>
      )}

      {/* ── Substitutions sheet ────────────────────────────────────── */}
      {subSheetOpen && (
        <div style={SS.overlay} onClick={() => setSubSheetOpen(false)}>
          <div style={SS.sheet} onClick={(e) => e.stopPropagation()}>

            {/* Header */}
            <div style={SS.header}>
              <div style={SS.teamToggle}>
                <button
                  style={{ ...SS.teamBtn, ...(subTeam === "home" ? { ...SS.teamBtnOn, borderColor: homeColour, color: homeColour } : {}) }}
                  onClick={() => { setSubTeam("home"); setSubOutId(null); setSubInId(null); }}
                >
                  {homeLabel}
                </button>
                <button
                  style={{ ...SS.teamBtn, ...(subTeam === "away" ? { ...SS.teamBtnOn, borderColor: awayColour, color: awayColour } : {}) }}
                  onClick={() => { setSubTeam("away"); setSubOutId(null); setSubInId(null); }}
                >
                  {awayLabel}
                </button>
              </div>
              <span style={SS.title}>Substitutions</span>
              <button style={SS.closeBtn} onClick={() => setSubSheetOpen(false)}>✕</button>
            </div>

            {/* Body */}
            <div style={SS.body}>
              <div style={SS.sectionLabel}>Sub Out — Active ({subActivePlayers.length})</div>
              <div style={SS.pillRow}>
                {subActivePlayers.map((p) => (
                  <button
                    key={p.id}
                    style={{
                      ...SS.pill,
                      ...(subOutId === p.id
                        ? { border: `1px solid ${subTeamColour}`, color: "#e6edf3", background: "#21262d" }
                        : {}),
                    }}
                    onClick={() => setSubOutId((prev) => prev === p.id ? null : p.id)}
                  >
                    #{p.number}{p.name.trim() ? ` ${p.name.trim()}` : ""}
                  </button>
                ))}
                {subActivePlayers.length === 0 && (
                  <span style={SS.emptyNote}>No active players</span>
                )}
              </div>

              <div style={SS.sectionLabel}>Sub In — Bench ({subBenchPlayers.length})</div>
              <div style={SS.pillRow}>
                {subBenchPlayers.map((p) => (
                  <button
                    key={p.id}
                    style={{
                      ...SS.pill,
                      ...(subInId === p.id
                        ? { border: "1px solid #2ea043", color: "#e6edf3", background: "#21262d" }
                        : {}),
                    }}
                    onClick={() => setSubInId((prev) => prev === p.id ? null : p.id)}
                  >
                    #{p.number}{p.name.trim() ? ` ${p.name.trim()}` : ""}
                  </button>
                ))}
                {subBenchPlayers.length === 0 && (
                  <span style={SS.emptyNote}>No bench players</span>
                )}
              </div>

              {subOutId && subInId && (
                <div style={SS.preview}>
                  <span style={SS.previewText}>
                    #{subSquadState.find(p => p.id === subOutId)?.number} off →{" "}
                    #{subSquadState.find(p => p.id === subInId)?.number} on ({subTeamLabel})
                  </span>
                </div>
              )}
            </div>

            {/* Footer */}
            <div style={SS.footer}>
              <button
                style={{ ...SS.confirmBtn, ...(!subCanConfirm ? SS.confirmDisabled : {}) }}
                disabled={!subCanConfirm}
                onClick={confirmSub}
              >
                Confirm Sub
              </button>
            </div>

          </div>
        </div>
      )}

      {/* ── Quick Review sheet (Page 1: Match Overview / Page 2: Counts Sheet) ── */}
      {ctsOpen && forCts && oppCts && quickReviewModel && (
        <div style={CS.overlay} onClick={() => setCtsOpen(false)}>
          <div style={CS.sheet} onClick={(e) => e.stopPropagation()}>

            <div style={CS.header}>
              <span style={CS.title}>Quick Review</span>
              <div style={CS.dots} role="tablist" aria-label="Quick Review pages">
                <button
                  role="tab"
                  aria-selected={quickReviewPage === 0}
                  aria-label={`Page 1 of ${quickReviewPageCount}: Match Overview`}
                  style={{ ...CS.dot, ...(quickReviewPage === 0 ? CS.dotActive : {}) }}
                  onClick={() => setQuickReviewPage(0)}
                />
                <button
                  role="tab"
                  aria-selected={quickReviewPage === 1}
                  aria-label={`Page 2 of ${quickReviewPageCount}: Counts Sheet`}
                  style={{ ...CS.dot, ...(quickReviewPage === 1 ? CS.dotActive : {}) }}
                  onClick={() => setQuickReviewPage(1)}
                />
                {quickReviewPage3Unlocked && (
                  <button
                    role="tab"
                    aria-selected={quickReviewPage === 2}
                    aria-label={`Page 3 of ${quickReviewPageCount}: Segment Comparison`}
                    style={{ ...CS.dot, ...(quickReviewPage === 2 ? CS.dotActive : {}) }}
                    onClick={() => setQuickReviewPage(2)}
                  />
                )}
              </div>
              <span style={CS.pageIndicator}>{quickReviewPage + 1} / {quickReviewPageCount}</span>
              <button style={CS.closeBtn} onClick={() => setCtsOpen(false)}>✕</button>
            </div>

            <div
              style={CS.pagerViewport}
              onTouchStart={handleQuickReviewTouchStart}
              onTouchEnd={handleQuickReviewTouchEnd}
            >
              <div
                style={{
                  ...CS.pagerTrack,
                  width: `${quickReviewTrackWidthPct}%`,
                  transform: `translateX(-${quickReviewPage * quickReviewPaneWidthPct}%)`,
                }}
              >

                {/* ── Page 1: Match Overview ─────────────────────────────── */}
                <div style={{ ...CS.pagePane, flex: `0 0 ${quickReviewPaneWidthPct}%`, width: `${quickReviewPaneWidthPct}%` }}>
                  <div style={CS.body}>
                    <QuickReviewPage1
                      model={quickReviewModel}
                      homeColour={homeColour}
                      awayColour={awayColour}
                      restartNoun={isHurlingOrCamogie ? "puckout" : "kickout"}
                    />
                  </div>
                </div>

                {/* ── Page 2: Counts Sheet (full row set, unchanged) ──────── */}
                <div style={{ ...CS.pagePane, flex: `0 0 ${quickReviewPaneWidthPct}%`, width: `${quickReviewPaneWidthPct}%` }}>
                  <div style={CS.body}>
                    <div style={CS.subheading}>Counts Sheet</div>

                    {/* Column headers */}
                    <div style={CS.colRow}>
                      <span style={{ ...CS.colLabel, color: homeColour }}>{homeLabel}</span>
                      <span style={CS.colCenter} />
                      <span style={{ ...CS.colLabel, color: awayColour, textAlign: "right" as const }}>{awayLabel}</span>
                    </div>

                    {/* Rows */}
                    {([
                      ["Goals",          forCts.goals,        oppCts.goals],
                      ["Points",         forCts.points,       oppCts.points],
                      ...(!isHurlingOrCamogie ? [["2PT", forCts.twoPointers, oppCts.twoPointers] as [string, number, number]] : []),
                      // Camogie: the direct sideline two-pointer (Part 2 Rule 15.4), shown at zero too (CF-2).
                      ...(session.sport === "camogie" ? [["Sideline 2PT", forCts.twoPointers, oppCts.twoPointers] as [string, number, number]] : []),
                      ["Shots",          forCts.shots,        oppCts.shots],
                      ["Wides",          forCts.wides,        oppCts.wides],
                      ["Turnover Won",   forCts.turnoverWon,  oppCts.turnoverWon],
                      ["Turnover Lost",  oppCts.turnoverWon,  forCts.turnoverWon],
                      [`${getRestartTerm(session.sport)} Won`,  forCts.kickoutWon,   oppCts.kickoutWon],
                      [`${getRestartTerm(session.sport)} Lost`, oppCts.kickoutWon,   forCts.kickoutWon],
                      ["Free Won",       forCts.freeWon,      forCts.freeConceded],
                      ["Free Conceded",  forCts.freeConceded, forCts.freeWon],
                      [`${restartTerm45} Won`,  forCts.fortyFiveWon, oppCts.fortyFiveWon],
                      [`${restartTerm45} Lost`, oppCts.fortyFiveWon, forCts.fortyFiveWon],
                      ["Sideline Won",   forCts.sidelineWon,  oppCts.sidelineWon],
                      ["Sideline Lost",  oppCts.sidelineWon,  forCts.sidelineWon],
                      ["Yellow Cards",   forCts.yellowCards,  oppCts.yellowCards],
                      ["Sin Bins",       forCts.sinBins,      oppCts.sinBins],
                      ["Red Cards",      forCts.redCards,     oppCts.redCards],
                    ] as [string, number, number][]).filter(([label, fv, ov]) => label !== "Sin Bins" || showSinBinRow(session.sport, fv, ov)).map(([label, fv, ov]) => (
                      <div key={label} style={CS.row}>
                        <span style={CS.val}>{fv}</span>
                        <span style={CS.rowLabel}>{label}</span>
                        <span style={{ ...CS.val, textAlign: "right" as const }}>{ov}</span>
                      </div>
                    ))}
                  </div>
                </div>

                {/* ── Page 3: Segment Comparison (unlocked from HT onward) ── */}
                {quickReviewPage3Unlocked && quickReviewSegmentModel && (
                  <div style={{ ...CS.pagePane, flex: `0 0 ${quickReviewPaneWidthPct}%`, width: `${quickReviewPaneWidthPct}%` }}>
                    <div style={CS.body}>
                      <div style={CS.subheading}>
                        {quickReviewPage3FullTime ? "Segment Comparison — Full Time" : "Segment Comparison — First Half"}
                      </div>
                      <QuickReviewPage3
                        model={quickReviewSegmentModel}
                        secondHalfModel={quickReviewSecondHalfSegmentModel}
                        homeColour={homeColour}
                        awayColour={awayColour}
                        restartAbbrev={isHurlingOrCamogie ? "PO" : "KO"}
                      />
                    </div>
                  </div>
                )}

              </div>
            </div>

            {/* ── Fallback (non-swipe) navigation — generic Prev/Next so this
                 scales past two pages without naming a fixed destination ── */}
            <div style={CS.navRow}>
              <button
                style={{ ...CS.navBtn, ...(quickReviewPage === 0 ? CS.navBtnDisabled : {}) }}
                disabled={quickReviewPage === 0}
                onClick={() => setQuickReviewPage((p) => Math.max(p - 1, 0) as 0 | 1 | 2)}
              >
                ‹ Prev
              </button>
              <button
                style={{ ...CS.navBtn, ...(quickReviewPage === quickReviewMaxPage ? CS.navBtnDisabled : {}) }}
                disabled={quickReviewPage === quickReviewMaxPage}
                onClick={() => setQuickReviewPage((p) => Math.min(p + 1, quickReviewMaxPage) as 0 | 1 | 2)}
              >
                Next ›
              </button>
            </div>

          </div>
        </div>
      )}

      {/* ── Voice Notes sheet ────────────────────────────────────── */}
      {notesOpen && (
        <div style={NS.overlay} onClick={() => setNotesOpen(false)}>
          <div style={NS.sheet} onClick={(e) => e.stopPropagation()}>
            <div style={NS.header}>
              <span style={NS.title}>🎤 Event Voice Notes</span>
              <button style={NS.closeBtn} onClick={() => setNotesOpen(false)}>✕</button>
            </div>
            <div style={NS.body}>
              <NotesQuickPanel
                matchContext={{
                  matchId: session.id,
                  half,
                  matchClockMs: clockSeconds * 1000,
                }}
              />
            </div>
          </div>
        </div>
      )}

      {/* ── Options sheet ─────────────────────────────────────────── */}
      {actionsOpen && (
        <div style={AS.overlay} onClick={() => setActionsOpen(false)}>
          <div style={AS.sheet} onClick={(e) => e.stopPropagation()}>

            <div style={AS.header}>
              <span style={AS.title}>Options</span>
              <button style={AS.closeBtn} onClick={() => setActionsOpen(false)}>✕</button>
            </div>

            <div style={AS.body}>
              {actionsFeedback && (
                <div style={AS.feedbackBanner}>{actionsFeedback}</div>
              )}

              <button style={AS.actionBtn} onClick={() => { setActionsOpen(false); requestLeave(); }}>
                Home
              </button>

              <button style={AS.actionBtn} onClick={handleSaveMatch}>
                Save Match
              </button>

              <button
                style={{ ...AS.actionBtn, ...(loggedEvents.length === 0 ? AS.actionBtnDisabled : {}) }}
                disabled={loggedEvents.length === 0}
                onClick={() => { setActionsOpen(false); openReview(); }}
              >
                Event Map
              </button>

              <button style={AS.actionBtn} onClick={handleShare}>
                Share Summary PNG
              </button>

              {dashboardAvailability(matchState).ht && (
                <button style={AS.actionBtn} onClick={openMatchAnalysis}>
                  Match Analysis
                </button>
              )}

              <button
                style={AS.actionBtn}
                onClick={() => { setActionsOpen(false); openQuickReview(); }}
              >
                Quick Review
              </button>

              {(() => {
                const events      = loggedEvents;
                const hasAny      = events.length > 0;
                const has1H       = events.some((e) => e.period === "1H");
                const isFullTime  = matchState === "FULL_TIME";
                const pdfBusy     = pdfExporting !== null;
                return (
                  <>
                    <button
                      style={{ ...AS.actionBtn, ...((!has1H || pdfBusy) ? AS.actionBtnDisabled : {}) }}
                      disabled={!has1H || pdfBusy}
                      onClick={handleHtSnapshotPdf}
                    >
                      {pdfExporting === "ht" ? "Exporting…" : "Half-Time Snapshot"}
                    </button>

                    <button
                      style={{ ...AS.actionBtn, ...((!hasAny || pdfBusy) ? AS.actionBtnDisabled : {}) }}
                      disabled={!hasAny || pdfBusy}
                      onClick={handleFullReviewPdf}
                    >
                      {pdfExporting === "full" ? "Exporting…" : "Full Match Report"}
                    </button>

                    {isFullTime && (
                      <button
                        style={{ ...AS.actionBtn, ...((!hasAny || pdfBusy) ? AS.actionBtnDisabled : {}) }}
                        disabled={!hasAny || pdfBusy}
                        onClick={handleFtSnapshotPdf}
                      >
                        {pdfExporting === "ft" ? "Exporting…" : "Full-Time Snapshot"}
                      </button>
                    )}
                  </>
                );
              })()}

              {(matchState === "HALF_TIME" || matchState === "FULL_TIME") && (
                <button
                  style={matchState === "HALF_TIME" ? AS.actionBtn : { ...AS.actionBtn, ...AS.actionBtnDisabled }}
                  disabled={matchState === "FULL_TIME"}
                  onClick={matchState === "HALF_TIME"
                    ? () => { handleStartSecondHalf(); setActionsOpen(false); }
                    : undefined
                  }
                >
                  Resume Match{matchState === "FULL_TIME" ? " (FT — not available)" : ""}
                </button>
              )}

              <button
                style={{ ...AS.actionBtn, ...AS.actionBtnDanger }}
                onClick={() => setResetConfirmOpen(true)}
              >
                Reset Match
              </button>
            </div>

            <div style={AS.footer}>
              <button style={AS.closeActionBtn} onClick={() => setActionsOpen(false)}>
                Close
              </button>
            </div>

          </div>
        </div>
      )}

      <ShareSheet
        open={shareSheetOpen}
        onClose={() => setShareSheetOpen(false)}
        heading="Share Summary"
        input={{
          getBlob: captureShareCardBlob,
          filename: `${session.homeTeamName || "home"}-${session.awayTeamName || "away"}-summary.png`,
          title: `${session.homeTeamName || "Home"} v ${session.awayTeamName || "Away"}`,
        }}
      />

      {analysisSource && (
        <MatchAnalysisPreview source={analysisSource} onClose={() => setAnalysisSource(null)} />
      )}

      {/* ── Live review overlay ────────────────────────────────────── */}
      {nameEditorOpen && (matchState === "HALF_TIME" || matchState === "FULL_TIME") && (
        <ProTaggerPlayerNameEditor
          homeTeamName={homeLabel}
          awayTeamName={awayLabel}
          homePlayers={session.homeSquad.players}
          awayPlayers={session.awaySquad.players}
          notice={nameEditorNotice}
          saving={nameEditorSaving}
          onSave={handleSaveNames}
          onCancel={closeNameEditor}
          onRecheck={handleRecheckNames}
        />
      )}

      {reviewOpen && reviewMatch && (
        <div style={{ position: "fixed", inset: 0, zIndex: 200 }}>
          <ProTaggerReviewScreen
            match={reviewMatch}
            onBack={() => setReviewOpen(false)}
            onMatchUpdate={(updated) => setLoggedEvents(updated.events)}
          />
        </div>
      )}

      {/* ── Reset confirm overlay ──────────────────────────────────── */}
      {resetConfirmOpen && (
        <div style={RC.overlay} onClick={() => setResetConfirmOpen(false)}>
          <div style={RC.sheet} onClick={(e) => e.stopPropagation()}>
            <span style={RC.title}>Reset Match?</span>
            <span style={RC.body}>
              All {loggedEvents.length} logged event{loggedEvents.length !== 1 ? "s" : ""} will be permanently deleted and the match will restart from the beginning.
            </span>
            <div style={RC.btnRow}>
              <button style={RC.cancelBtn} onClick={() => setResetConfirmOpen(false)}>
                Cancel
              </button>
              <button style={RC.confirmBtn} onClick={handleReset}>
                Reset
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ── Leave-with-unsaved-changes confirm overlay ────────────────── */}
      {leaveConfirmOpen && (
        <div style={RC.overlay} onClick={() => setLeaveConfirmOpen(false)}>
          <div style={RC.sheet} onClick={(e) => e.stopPropagation()}>
            <span style={RC.title}>Leave match?</span>
            <span style={RC.body}>
              Recent changes to this match have not been saved. If you leave now, they may be permanently lost.
              Stay in Match keeps them in memory, but they can only be saved once storage is available again.
              {" "}{saveFailureText(autosaveFailureReason)}
            </span>
            <div style={RC.btnRow}>
              <button style={RC.cancelBtn} autoFocus onClick={() => setLeaveConfirmOpen(false)}>
                Stay in Match
              </button>
              <button style={RC.confirmBtn} onClick={() => { setLeaveConfirmOpen(false); onEnd(); }}>
                Leave Anyway
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ── Half-time confirm overlay ─────────────────────────────────── */}
      {htConfirmOpen && (
        <div style={RC.overlay} onClick={() => setHtConfirmOpen(false)}>
          <div style={RC.sheet} onClick={(e) => e.stopPropagation()}>
            <span style={RC.title}>End first half?</span>
            <span style={RC.body}>
              The clock will pause and tagging will lock until you start the second half.
            </span>
            <div style={RC.btnRow}>
              <button style={RC.cancelBtn} onClick={() => setHtConfirmOpen(false)}>
                Cancel
              </button>
              <button style={RC.confirmBtn} onClick={() => { setHtConfirmOpen(false); handleHalfTime(); }}>
                End Half
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ── Full-time confirm overlay ─────────────────────────────────── */}
      {ftConfirmOpen && (
        <div style={RC.overlay} onClick={() => setFtConfirmOpen(false)}>
          <div style={RC.sheet} onClick={(e) => e.stopPropagation()}>
            <span style={RC.title}>Finish match?</span>
            <span style={RC.body}>
              The clock will stop and no further events can be logged for this match.
            </span>
            <div style={RC.btnRow}>
              <button style={RC.cancelBtn} onClick={() => setFtConfirmOpen(false)}>
                Cancel
              </button>
              <button style={RC.confirmBtn} onClick={() => { setFtConfirmOpen(false); handleFullTime(); }}>
                Finish Match
              </button>
            </div>
          </div>
        </div>
      )}

    </div>
  );
}

// ── Main styles ───────────────────────────────────────────────────────────────

const S: Record<string, CSSProperties> = {
  shell: {
    display: "flex",
    flexDirection: "column",
    height: "100dvh",
    width: "100%",
    background: "#0d1117",
    color: "#e6edf3",
    fontFamily: "'Inter', 'Helvetica Neue', system-ui, sans-serif",
    userSelect: "none",
    overflow: "hidden",
    WebkitTapHighlightColor: "transparent",
    position: "relative",
  },

  // ── Header ─────────────────────────────────────────────────────────────────
  header: {
    display: "flex",
    flexDirection: "column",
    background: "#161b22",
    borderBottom: "1px solid #21262d",
    flexShrink: 0,
  },

  // Scoreboard row
  scoreboard: {
    display: "flex",
    alignItems: "center",
    padding: "5px 14px 2px",
    gap: 6,
  },
  teamNameLeft: {
    flex: 1,
    fontSize: 11,
    fontWeight: 700,
    overflow: "hidden",
    textOverflow: "ellipsis",
    whiteSpace: "nowrap" as const,
    textAlign: "left" as const,
  },
  teamNameRight: {
    flex: 1,
    fontSize: 11,
    fontWeight: 700,
    overflow: "hidden",
    textOverflow: "ellipsis",
    whiteSpace: "nowrap" as const,
    textAlign: "right" as const,
  },
  scoreLeft: {
    fontSize: 22,
    fontWeight: 800,
    color: "#e6edf3",
    fontVariantNumeric: "tabular-nums",
    letterSpacing: "-0.5px",
    flexShrink: 0,
  },
  scoreRight: {
    fontSize: 22,
    fontWeight: 800,
    color: "#e6edf3",
    fontVariantNumeric: "tabular-nums",
    letterSpacing: "-0.5px",
    flexShrink: 0,
  },
  vSep: {
    fontSize: 13,
    fontWeight: 600,
    color: "#30363d",
    flexShrink: 0,
  },

  // Controls row
  controls: {
    display: "flex",
    alignItems: "center",
    gap: 6,
    padding: "2px 12px 4px",
    borderTop: "1px solid #21262d",
  },
  stateBadge: {
    fontSize: 10,
    fontWeight: 800,
    letterSpacing: "0.06em",
    border: "1px solid",
    borderRadius: 4,
    padding: "2px 6px",
    flexShrink: 0,
    fontVariantNumeric: "tabular-nums",
  },
  clock: {
    fontVariantNumeric: "tabular-nums",
    fontSize: 14,
    fontWeight: 700,
    color: "#e6edf3",
    minWidth: 44,
    textAlign: "center" as const,
    flexShrink: 0,
  },
  spacer: { flex: 1 },
  startBtn: {
    background: "#238636",
    border: "1px solid #2ea043",
    borderRadius: 6,
    color: "#ffffff",
    fontSize: 12,
    fontWeight: 700,
    padding: "4px 12px",
    cursor: "pointer",
    outline: "none",
    flexShrink: 0,
  },
  htBtn: {
    background: "rgba(180,83,9,0.18)",
    border: "1px solid #d97706",
    borderRadius: 6,
    color: "#fbbf24",
    fontSize: 11,
    fontWeight: 800,
    letterSpacing: "0.06em",
    padding: "4px 11px",
    cursor: "pointer",
    outline: "none",
    flexShrink: 0,
  },
  ftBtn: {
    background: "rgba(185,28,28,0.18)",
    border: "1px solid #dc2626",
    borderRadius: 6,
    color: "#f87171",
    fontSize: 11,
    fontWeight: 800,
    letterSpacing: "0.06em",
    padding: "4px 11px",
    cursor: "pointer",
    outline: "none",
    flexShrink: 0,
  },
  subsBtn: {
    background: "#21262d",
    border: "1px solid #30363d",
    borderRadius: 6,
    color: "#8b949e",
    fontSize: 11,
    fontWeight: 700,
    padding: "4px 9px",
    cursor: "pointer",
    outline: "none",
    flexShrink: 0,
    WebkitTapHighlightColor: "transparent",
  },
  pauseBtn: {
    background: "#21262d",
    border: "1px solid #6e7681",
    borderRadius: 6,
    color: "#c9d1d9",
    fontSize: 11,
    fontWeight: 800,
    letterSpacing: "0.04em",
    padding: "4px 11px",
    cursor: "pointer",
    outline: "none",
    flexShrink: 0,
    WebkitTapHighlightColor: "transparent",
  },
  resumeClockBtn: {
    background: "rgba(56,189,248,0.18)",
    border: "1px solid #38bdf8",
    borderRadius: 6,
    color: "#7dd3fc",
    fontSize: 11,
    fontWeight: 800,
    letterSpacing: "0.04em",
    padding: "4px 11px",
    cursor: "pointer",
    outline: "none",
    flexShrink: 0,
    WebkitTapHighlightColor: "transparent",
  },
  iconBtn: {
    background: "#21262d",
    border: "1px solid #30363d",
    borderRadius: 6,
    color: "#e6edf3",
    fontSize: 14,
    padding: "5px 9px",
    cursor: "pointer",
    outline: "none",
    flexShrink: 0,
  },
  btnDisabled: { opacity: 0.35, cursor: "default" },
  // Undo — enlarged sideline touch target (Training Tracker-sized).
  undoBtn: {
    minWidth: 52,
    minHeight: 44,
    fontSize: 22,
    fontWeight: 700,
    borderRadius: 12,
    padding: "0 12px",
    lineHeight: "1",
    touchAction: "manipulation",
    WebkitTapHighlightColor: "transparent",
  },

  // ── Break screens (HALF_TIME / FULL_TIME) ───────────────────────────────────
  breakScreen: {
    flex: 1,
    display: "flex",
    flexDirection: "column",
    alignItems: "center",
    justifyContent: "center",
    gap: 20,
    background: "#0d1117",
    padding: "24px 20px",
  },
  breakLabel: {
    fontSize: 28,
    fontWeight: 800,
    color: "#e6edf3",
    letterSpacing: "0.06em",
    textAlign: "center" as const,
  },
  resumeHint: {
    fontSize: 13,
    fontWeight: 500,
    color: "#8b949e",
    textAlign: "center" as const,
    maxWidth: 320,
    lineHeight: 1.5,
  },
  breakScoreLine: {
    display: "flex",
    alignItems: "center",
    gap: 10,
  },
  breakScoreTeam: {
    fontSize: 12,
    fontWeight: 600,
    color: "#6e7681",
    maxWidth: 80,
    overflow: "hidden",
    textOverflow: "ellipsis",
    whiteSpace: "nowrap" as const,
  },
  breakScoreValue: {
    fontSize: 26,
    fontWeight: 800,
    color: "#e6edf3",
    fontVariantNumeric: "tabular-nums",
    letterSpacing: "-0.5px",
  },
  breakScoreVSep: {
    fontSize: 20,
    fontWeight: 600,
    color: "#30363d",
  },
  resumeBtn: {
    background: "#1f6feb",
    border: "1px solid #388bfd",
    borderRadius: 8,
    color: "#ffffff",
    fontSize: 14,
    fontWeight: 700,
    padding: "12px 28px",
    cursor: "pointer",
    outline: "none",
    letterSpacing: "0.03em",
  },
  // Break-screen Options entry point — shared by HALF_TIME, FULL_TIME and
  // the reload-pending screen, none of which render the footer strip.
  breakOptionsBtn: {
    background: "#21262d",
    border: "1px solid #388bfd",
    borderRadius: 8,
    color: "#79c0ff",
    fontSize: 13,
    fontWeight: 700,
    padding: "10px 24px",
    cursor: "pointer",
    outline: "none",
    WebkitTapHighlightColor: "transparent",
  },
  breakEditPlayersBtn: {
    background: "rgba(167,139,250,0.08)",
    border: "1px solid #a78bfa",
    borderRadius: 8,
    color: "#a78bfa",
    fontSize: 13,
    fontWeight: 700,
    padding: "10px 24px",
    cursor: "pointer",
    outline: "none",
    WebkitTapHighlightColor: "transparent",
  },
  reviewMapBtn: {
    background: "rgba(34,211,238,0.08)",
    border: "1px solid #22d3ee",
    borderRadius: 8,
    color: "#22d3ee",
    fontSize: 13,
    fontWeight: 700,
    padding: "10px 24px",
    cursor: "pointer",
    outline: "none",
    WebkitTapHighlightColor: "transparent",
  },

  // ── IDLE: strip ─────────────────────────────────────────────────────────────
  // Persistent footer: [event count/context — flexes & truncates first]
  // [Options] [Voice Notes — both fixed-size, never shrink, never wrap].
  strip: {
    padding: "7px 14px calc(9px + env(safe-area-inset-bottom, 0px))",
    background: "#0d1117",
    borderTop: "1px solid #21262d",
    flexShrink: 0,
    display: "flex",
    alignItems: "center",
    gap: 8,
  },
  eventCount:       {
    flex: 1,
    minWidth: 0,
    fontSize: 12,
    color: "#8b949e",
    fontVariantNumeric: "tabular-nums",
    overflow: "hidden",
    textOverflow: "ellipsis",
    whiteSpace: "nowrap" as const,
  },
  // Row-flex override for the strip specifically (event count/status text
  // flexes and truncates first; the action buttons never shrink).
  stripStatusFlex: {
    flex: 1,
    minWidth: 0,
    overflow: "hidden",
    textOverflow: "ellipsis",
    whiteSpace: "nowrap" as const,
  },
  // Right-side action group — never truncates or shrinks; the event count
  // gives way first if width is genuinely constrained.
  stripActions: {
    display: "flex",
    alignItems: "center",
    gap: 8,
    flexShrink: 0,
  },
  stripOptionsBtn: {
    background: "#21262d",
    border: "1px solid #388bfd",
    borderRadius: 999,
    color: "#79c0ff",
    fontSize: 12,
    fontWeight: 700,
    padding: "8px 12px",
    minHeight: 36,
    cursor: "pointer",
    outline: "none",
    flexShrink: 0,
    WebkitTapHighlightColor: "transparent",
  },
  voiceNotesBtn: {
    background: "transparent",
    border: "1px solid rgba(125,211,252,0.55)",
    borderRadius: 999,
    color: "#7dd3fc",
    fontSize: 11,
    fontWeight: 600,
    padding: "4px 10px",
    cursor: "pointer",
    outline: "none",
    flexShrink: 0,
    WebkitTapHighlightColor: "transparent",
  },
  saveFeedbackText: { fontSize: 12, color: "#f85149", fontWeight: 600 },

  // ── PLAYER_PICK ─────────────────────────────────────────────────────────────
  pickerWrap: {
    flex: 1,
    minHeight: 0,
    display: "flex",
    flexDirection: "column",
    overflow: "hidden",
  },

  // ── PITCH_TAP ───────────────────────────────────────────────────────────────
  pitchWrap: {
    flex: 1,
    minHeight: 0,
    display: "flex",
    flexDirection: "column",
    justifyContent: "center",
    background: "#0d1117",
    overflow: "hidden",
  },
  pitchFooter: {
    padding: "10px 14px 12px",
    background: "#161b22",
    borderTop: "1px solid #21262d",
    flexShrink: 0,
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    minHeight: 40,
  },
  tapHintText:  { fontSize: 13, color: "#8b949e", fontWeight: 500 },
  savedText:    { fontSize: 13, color: "#2ea043", fontWeight: 700 },
  wrongWayText: { fontSize: 13, color: "#f59e0b", fontWeight: 700 },
};

// ── Subs sheet styles ─────────────────────────────────────────────────────────

const SS: Record<string, CSSProperties> = {
  overlay: {
    position: "absolute",
    top: 0, left: 0, right: 0, bottom: 0,
    background: "rgba(0,0,0,0.65)",
    zIndex: 100,
    display: "flex",
    flexDirection: "column",
    justifyContent: "flex-end",
  },
  sheet: {
    background: "#161b22",
    borderRadius: "14px 14px 0 0",
    maxHeight: "72vh",
    display: "flex",
    flexDirection: "column",
    overflow: "hidden",
  },
  header: {
    display: "flex",
    alignItems: "center",
    gap: 8,
    padding: "12px 14px 10px",
    borderBottom: "1px solid #21262d",
    flexShrink: 0,
  },
  teamToggle: { display: "flex", gap: 6, flexShrink: 0 },
  teamBtn: {
    background: "#21262d",
    border: "1px solid #30363d",
    borderRadius: 6,
    color: "#8b949e",
    fontSize: 12,
    fontWeight: 700,
    padding: "4px 10px",
    cursor: "pointer",
    outline: "none",
    WebkitTapHighlightColor: "transparent",
  },
  teamBtnOn: { background: "transparent", fontWeight: 800 },
  title: {
    flex: 1,
    fontSize: 13,
    fontWeight: 700,
    color: "#e6edf3",
    letterSpacing: "-0.2px",
    textAlign: "center" as const,
  },
  closeBtn: {
    background: "transparent",
    border: "none",
    color: "#6e7681",
    fontSize: 18,
    cursor: "pointer",
    padding: "0 2px",
    lineHeight: 1,
    outline: "none",
    flexShrink: 0,
  },
  body: {
    flex: 1,
    overflowY: "auto",
    padding: "12px 14px 8px",
    display: "flex",
    flexDirection: "column",
    gap: 8,
  },
  sectionLabel: {
    fontSize: 10,
    fontWeight: 700,
    letterSpacing: "0.08em",
    textTransform: "uppercase" as const,
    color: "#8b949e",
    paddingBottom: 2,
  },
  pillRow: { display: "flex", flexWrap: "wrap" as const, gap: 6, marginBottom: 4 },
  pill: {
    background: "#0d1117",
    border: "1px solid #30363d",
    borderRadius: 6,
    color: "#8b949e",
    fontSize: 12,
    fontWeight: 600,
    padding: "6px 10px",
    cursor: "pointer",
    outline: "none",
    WebkitTapHighlightColor: "transparent",
    whiteSpace: "nowrap" as const,
  },
  emptyNote: { fontSize: 12, color: "#6e7681", fontStyle: "italic", padding: "4px 0" },
  preview: { padding: "8px 0 2px", borderTop: "1px solid #21262d" },
  previewText: { fontSize: 12, color: "#2ea043", fontWeight: 600 },
  footer: { padding: "10px 14px 20px", borderTop: "1px solid #21262d", flexShrink: 0 },
  confirmBtn: {
    width: "100%",
    background: "#238636",
    border: "1px solid #2ea043",
    borderRadius: 8,
    color: "#ffffff",
    fontSize: 14,
    fontWeight: 700,
    padding: "12px",
    cursor: "pointer",
    outline: "none",
    boxSizing: "border-box" as const,
    WebkitTapHighlightColor: "transparent",
  },
  confirmDisabled: {
    background: "#21262d",
    borderColor: "#30363d",
    color: "#6e7681",
    cursor: "default",
    opacity: 0.6,
  },
};

// ── CTS sheet styles ──────────────────────────────────────────────────────────

const CS: Record<string, CSSProperties> = {
  overlay: {
    position: "absolute",
    top: 0, left: 0, right: 0, bottom: 0,
    background: "rgba(0,0,0,0.65)",
    zIndex: 100,
    display: "flex",
    flexDirection: "column",
    justifyContent: "flex-end",
  },
  sheet: {
    background: "#161b22",
    borderRadius: "14px 14px 0 0",
    maxHeight: "80vh",
    display: "flex",
    flexDirection: "column",
    overflow: "hidden",
  },
  header: {
    display: "flex",
    alignItems: "center",
    gap: 10,
    padding: "12px 14px 10px",
    borderBottom: "1px solid #21262d",
    flexShrink: 0,
  },
  title: {
    flex: 1,
    fontSize: 14,
    fontWeight: 700,
    color: "#e6edf3",
    letterSpacing: "-0.2px",
  },
  dots: {
    display: "flex",
    alignItems: "center",
    gap: 6,
    flexShrink: 0,
  },
  dot: {
    width: 8,
    height: 8,
    minWidth: 8,
    borderRadius: "50%",
    background: "#30363d",
    border: "none",
    padding: 0,
    cursor: "pointer",
    outline: "none",
    WebkitTapHighlightColor: "transparent",
  },
  dotActive: {
    background: "#2ea043",
  },
  pageIndicator: {
    fontSize: 10,
    fontWeight: 700,
    color: "#6e7681",
    fontVariantNumeric: "tabular-nums",
    flexShrink: 0,
  },
  closeBtn: {
    background: "transparent",
    border: "none",
    color: "#6e7681",
    fontSize: 18,
    cursor: "pointer",
    padding: "0 2px",
    lineHeight: 1,
    outline: "none",
  },
  pagerViewport: {
    flex: 1,
    overflow: "hidden",
    position: "relative",
  },
  pagerTrack: {
    display: "flex",
    width: "200%",
    height: "100%",
    transition: "transform 220ms ease",
  },
  pagePane: {
    flex: "0 0 50%",
    width: "50%",
    minWidth: 0,
    height: "100%",
    overflowY: "auto",
    boxSizing: "border-box" as const,
  },
  subheading: {
    fontSize: 11,
    fontWeight: 800,
    color: "#6e7681",
    letterSpacing: "0.06em",
    marginBottom: 6,
  },
  navRow: {
    display: "flex",
    borderTop: "1px solid #21262d",
    flexShrink: 0,
  },
  navBtn: {
    flex: 1,
    background: "transparent",
    border: "none",
    color: "#58a6ff",
    fontSize: 12,
    fontWeight: 700,
    padding: "12px 8px",
    cursor: "pointer",
    outline: "none",
    WebkitTapHighlightColor: "transparent",
  },
  navBtnDisabled: {
    color: "#3d444d",
    cursor: "default",
  },
  body: {
    padding: "10px 14px 20px",
    display: "flex",
    flexDirection: "column",
    gap: 2,
  },
  colRow: {
    display: "grid",
    gridTemplateColumns: "1fr auto 1fr",
    gap: 8,
    padding: "4px 0 8px",
    borderBottom: "1px solid #21262d",
    marginBottom: 4,
  },
  colLabel: {
    fontSize: 11,
    fontWeight: 800,
    letterSpacing: "0.04em",
    overflow: "hidden",
    textOverflow: "ellipsis",
    whiteSpace: "nowrap" as const,
  },
  colCenter: { width: 110 },
  row: {
    display: "grid",
    gridTemplateColumns: "1fr auto 1fr",
    gap: 8,
    alignItems: "center",
    padding: "7px 0",
    borderBottom: "1px solid #161b22",
  },
  val: {
    fontSize: 20,
    fontWeight: 800,
    color: "#e6edf3",
    fontVariantNumeric: "tabular-nums",
  },
  rowLabel: {
    fontSize: 11,
    fontWeight: 600,
    color: "#8b949e",
    textAlign: "center" as const,
    whiteSpace: "nowrap" as const,
    letterSpacing: "0.02em",
    width: 110,
  },
};

// ── Actions sheet styles ──────────────────────────────────────────────────────

const AS: Record<string, CSSProperties> = {
  overlay: {
    position: "absolute",
    top: 0, left: 0, right: 0, bottom: 0,
    background: "rgba(0,0,0,0.65)",
    zIndex: 100,
    display: "flex",
    flexDirection: "column",
    justifyContent: "flex-end",
  },
  sheet: {
    background: "#161b22",
    borderRadius: "14px 14px 0 0",
    maxHeight: "70vh",
    display: "flex",
    flexDirection: "column",
    overflow: "hidden",
  },
  header: {
    display: "flex",
    alignItems: "center",
    padding: "12px 14px 10px",
    borderBottom: "1px solid #21262d",
    flexShrink: 0,
  },
  title: {
    flex: 1,
    fontSize: 14,
    fontWeight: 700,
    color: "#e6edf3",
    letterSpacing: "-0.2px",
  },
  closeBtn: {
    background: "transparent",
    border: "none",
    color: "#6e7681",
    fontSize: 18,
    cursor: "pointer",
    padding: "0 2px",
    lineHeight: 1,
    outline: "none",
  },
  body: {
    flex: 1,
    overflowY: "auto",
    padding: "10px 14px 4px",
    display: "flex",
    flexDirection: "column",
    gap: 8,
  },
  feedbackBanner: {
    background: "rgba(46,160,67,0.15)",
    border: "1px solid #2ea043",
    borderRadius: 8,
    color: "#2ea043",
    fontSize: 13,
    fontWeight: 700,
    padding: "10px 14px",
    textAlign: "center" as const,
  },
  actionBtn: {
    width: "100%",
    background: "#21262d",
    border: "1px solid #30363d",
    borderRadius: 8,
    color: "#e6edf3",
    fontSize: 14,
    fontWeight: 600,
    padding: "13px 14px",
    cursor: "pointer",
    outline: "none",
    textAlign: "left" as const,
    boxSizing: "border-box" as const,
    WebkitTapHighlightColor: "transparent",
  },
  actionBtnDisabled: {
    color: "#6e7681",
    cursor: "default",
    opacity: 0.5,
  },
  actionBtnDanger: {
    color: "#f87171",
    border: "1px solid rgba(248,113,113,0.3)",
  },
  footer: {
    padding: "10px 14px 20px",
    borderTop: "1px solid #21262d",
    flexShrink: 0,
  },
  closeActionBtn: {
    width: "100%",
    background: "transparent",
    border: "1px solid #30363d",
    borderRadius: 8,
    color: "#8b949e",
    fontSize: 14,
    fontWeight: 600,
    padding: "12px",
    cursor: "pointer",
    outline: "none",
    boxSizing: "border-box" as const,
    WebkitTapHighlightColor: "transparent",
  },
};

// ── Voice Notes sheet styles ─────────────────────────────────────────────────

const NS: Record<string, CSSProperties> = {
  overlay: {
    position: "absolute",
    top: 0, left: 0, right: 0, bottom: 0,
    background: "rgba(0,0,0,0.65)",
    zIndex: 100,
    display: "flex",
    flexDirection: "column",
    justifyContent: "flex-end",
  },
  sheet: {
    background: "#161b22",
    borderRadius: "14px 14px 0 0",
    maxHeight: "72vh",
    display: "flex",
    flexDirection: "column",
    overflow: "hidden",
  },
  header: {
    display: "flex",
    alignItems: "center",
    padding: "12px 14px 10px",
    borderBottom: "1px solid #21262d",
    flexShrink: 0,
  },
  title: {
    flex: 1,
    fontSize: 14,
    fontWeight: 700,
    color: "#e6edf3",
    letterSpacing: "-0.2px",
  },
  closeBtn: {
    background: "transparent",
    border: "none",
    color: "#6e7681",
    fontSize: 18,
    cursor: "pointer",
    padding: "0 2px",
    lineHeight: 1,
    outline: "none",
  },
  body: {
    flex: 1,
    overflowY: "auto",
    display: "flex",
    flexDirection: "column",
  },
};

// ── Reset confirm styles ──────────────────────────────────────────────────────

const RC: Record<string, CSSProperties> = {
  overlay: {
    position: "absolute",
    top: 0, left: 0, right: 0, bottom: 0,
    background: "rgba(0,0,0,0.75)",
    zIndex: 200,
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    padding: "20px",
  },
  sheet: {
    background: "#161b22",
    border: "1px solid #30363d",
    borderRadius: 14,
    padding: "24px 20px 20px",
    maxWidth: 360,
    width: "100%",
    display: "flex",
    flexDirection: "column",
    gap: 14,
    boxSizing: "border-box" as const,
  },
  title: {
    fontSize: 18,
    fontWeight: 800,
    color: "#f87171",
    textAlign: "center" as const,
    letterSpacing: "-0.2px",
  },
  body: {
    fontSize: 13,
    color: "#8b949e",
    textAlign: "center" as const,
    lineHeight: "1.5",
  },
  btnRow: {
    display: "flex",
    gap: 10,
    marginTop: 4,
  },
  cancelBtn: {
    flex: 1,
    background: "#21262d",
    border: "1px solid #30363d",
    borderRadius: 8,
    color: "#e6edf3",
    fontSize: 14,
    fontWeight: 600,
    padding: "12px",
    cursor: "pointer",
    outline: "none",
    WebkitTapHighlightColor: "transparent",
  },
  confirmBtn: {
    flex: 1,
    background: "rgba(248,113,113,0.15)",
    border: "1px solid #f87171",
    borderRadius: 8,
    color: "#f87171",
    fontSize: 14,
    fontWeight: 700,
    padding: "12px",
    cursor: "pointer",
    outline: "none",
    WebkitTapHighlightColor: "transparent",
  },
};
