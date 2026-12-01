/**
 * ScoreKeeperScreen.tsx
 *
 * Score Keeper live capture: one screen, two columns (Home / Away), five
 * buttons per team. One tap records one outcome — no player, pitch or
 * scoring-method step.
 *
 * Match flow, clock and saving follow the Event Stats live screen:
 *  - PRE_MATCH → FIRST_HALF → HALF_TIME → SECOND_HALF → FULL_TIME, each
 *    break confirmed in-page;
 *  - the clock counts each half from 0 using computeClockStartTimestamp /
 *    resetClockForSecondHalf (ProTaggerLiveScreen.tsx);
 *  - every committed change (tap, Undo, period change, pause) is written
 *    immediately through createLivePersister, and flushed again when the
 *    page is hidden or unloaded (registerBackgroundFlush). A failed write is
 *    shown at once and retried on the next change.
 *
 * Shooting completeness is asked at Half-Time and Full-Time and kept with
 * the match; until it is confirmed the live shooting line is labelled as
 * based on recorded shots, and graphics are score-only.
 */

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { CSSProperties } from "react";
import VisionStadiumBackground from "../components/VisionStadiumBackground";
import { useScreenWakeLock } from "../hooks/useScreenWakeLock";
import { computeClockStartTimestamp, resetClockForSecondHalf } from "../pro-tagger/ProTaggerLiveScreen";
import {
  createLivePersister,
  registerBackgroundFlush,
  type LiveMatchState,
} from "../pro-tagger/pro-tagger-live-persistence";
import { getFamiliesForSport, PRO_TAGGER_FAMILIES, type ProTaggerFamilyId } from "../pro-tagger/pro-tagger-families";
import { fmtGP } from "../pro-tagger/pro-tagger-score";
import { saveFailureText, type ProTaggerSaveFailure } from "../pro-tagger/pro-tagger-storage";
import { HtFtDashboardPreview } from "../pro-tagger/dashboard/HtFtDashboardPreview";
import { loadMatchCrests } from "../pro-tagger/crest/crest-artwork";
import { normaliseHex, DEFAULT_COLOURS } from "../pro-tagger/dashboard/htFtDashboardView";
import { marginText, scoreKeeperTeamStats } from "./score-keeper-stats";
import {
  saveScoreKeeperMatch,
  type ScoreKeeperEvent,
  type ScoreKeeperKind,
  type ScoreKeeperMatch,
  type ShootingCompleteness,
} from "./score-keeper-storage";
import { buildScoreKeeperGraphic, renderScoreKeeperPng, teamName } from "./scoreKeeperGraphic";
import { ScoreKeeperTimeline } from "./ScoreKeeperTimeline";

type Props = {
  match: ScoreKeeperMatch;
  onExit: () => void;
};

type Sheet =
  | { kind: "confirm-break"; next: "HALF_TIME" | "FULL_TIME" }
  | { kind: "shooting"; period: "HT" | "FT"; thenShare?: boolean }
  | { kind: "leave" };

/** Button order, labels and the Event Stats family whose colours each uses. */
export const SCORE_KEEPER_BUTTONS: readonly { kind: ScoreKeeperKind; label: string; family: ProTaggerFamilyId }[] = [
  { kind: "GOAL",        label: "Goal",        family: "GOAL" },
  { kind: "POINT",       label: "Point",       family: "POINT" },
  { kind: "TWO_POINTER", label: "2-Pointer",   family: "TWO_POINT" },
  { kind: "SHOT",        label: "Shot Missed", family: "SHOT" },
  { kind: "WIDE",        label: "Wide",        family: "WIDE" },
];

const KIND_LABEL: Record<ScoreKeeperKind, string> = {
  GOAL: "Goal", POINT: "Point", TWO_POINTER: "2-Pointer", SHOT: "Shot Missed", WIDE: "Wide",
};

const EMPTY: readonly unknown[] = [];

/** The existing sport rules: 2-Pointer is offered wherever Event Stats offers it (not hurling). */
export function twoPointersApply(sport: ScoreKeeperMatch["sport"]): boolean {
  return getFamiliesForSport(sport).some((f) => f.id === "TWO_POINT");
}

function familyColours(id: ProTaggerFamilyId): { bg: string; fg: string } {
  const f = PRO_TAGGER_FAMILIES.find((x) => x.id === id)!;
  return { bg: f.colour, fg: f.textColour };
}

function fmtClock(s: number): string {
  return `${String(Math.floor(s / 60)).padStart(2, "0")}:${String(s % 60).padStart(2, "0")}`;
}

function newEventId(): string {
  const c = globalThis.crypto;
  if (c && typeof c.randomUUID === "function") return c.randomUUID();
  return `sk-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

/** What the live shooting line is based on, in words. */
export function shootingLabel(state: LiveMatchState, complete: ShootingCompleteness): string {
  if (state === "FULL_TIME" && complete.FT === true) return "All shots recorded";
  if (state === "HALF_TIME" && complete.HT === true) return "All 1st-half shots recorded";
  return "Based on recorded shots";
}

const STATE_LABEL: Record<LiveMatchState, string> = {
  PRE_MATCH: "PRE-MATCH", FIRST_HALF: "1ST HALF", HALF_TIME: "HALF-TIME", SECOND_HALF: "2ND HALF", FULL_TIME: "FULL-TIME",
};

export function ScoreKeeperScreen({ match, onExit }: Props) {
  const [events, setEvents] = useState<ScoreKeeperEvent[]>(match.events);
  const [matchState, setMatchState] = useState<LiveMatchState>(match.matchState);
  const [half, setHalf] = useState<1 | 2>(match.half);
  const [clockSeconds, setClockSeconds] = useState(match.clockSeconds);
  const [clockRunning, setClockRunning] = useState(false);
  const [shootingComplete, setShootingComplete] = useState<ShootingCompleteness>(match.shootingComplete ?? {});
  const [sheet, setSheet] = useState<Sheet | null>(null);
  const [preview, setPreview] = useState<"HT" | "FT" | null>(null);
  const [timelineOpen, setTimelineOpen] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const [saveFailure, setSaveFailure] = useState<ProTaggerSaveFailure | null>(null);

  const eventsRef = useRef(events);
  const stateRef = useRef(matchState);
  const halfRef = useRef(half);
  const clockRef = useRef(clockSeconds);
  const completeRef = useRef(shootingComplete);
  const anchorRef = useRef(0);
  const intervalRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const toastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const unsavedRef = useRef(false);
  eventsRef.current = events;
  stateRef.current = matchState;
  halfRef.current = half;
  completeRef.current = shootingComplete;

  const inPlay = matchState === "FIRST_HALF" || matchState === "SECOND_HALF";
  useScreenWakeLock(inPlay);

  // ── Saving ──────────────────────────────────────────────────────────────────

  const buildRecord = useCallback((): ScoreKeeperMatch => ({
    ...match,
    events: eventsRef.current,
    matchState: stateRef.current,
    half: halfRef.current,
    clockSeconds: clockRef.current,
    shootingComplete: completeRef.current,
  }), [match]);

  const writeRecord = useCallback((): boolean => {
    const result = saveScoreKeeperMatch(buildRecord());
    unsavedRef.current = !result.ok;
    setSaveFailure(result.ok ? null : result.reason);
    return result.ok;
  }, [buildRecord]);

  const writeRecordRef = useRef(writeRecord);
  writeRecordRef.current = writeRecord;
  const persisterRef = useRef<ReturnType<typeof createLivePersister> | null>(null);
  if (persisterRef.current === null) persisterRef.current = createLivePersister(() => writeRecordRef.current());

  const persist = useCallback(() => persisterRef.current!.persist({
    events: eventsRef.current,
    matchState: stateRef.current,
    half: halfRef.current,
    clockSeconds: clockRef.current,
    homeSquad: EMPTY,
    awaySquad: EMPTY,
  }), []);

  useEffect(() => { persist(); }, [events, matchState, half, clockRunning, persist]);
  useEffect(() => registerBackgroundFlush(document, window, () => { persist(); }), [persist]);
  useEffect(() => {
    if (matchState === "PRE_MATCH" && events.length === 0) return;
    const onBeforeUnload = () => { persist(); };
    window.addEventListener("beforeunload", onBeforeUnload);
    return () => window.removeEventListener("beforeunload", onBeforeUnload);
  }, [matchState, events.length, persist]);

  // ── Clock ───────────────────────────────────────────────────────────────────

  const stopClock = useCallback(() => {
    if (intervalRef.current) clearInterval(intervalRef.current);
    intervalRef.current = null;
    setClockRunning(false);
  }, []);

  const startClock = useCallback(() => {
    anchorRef.current = computeClockStartTimestamp(Date.now(), clockRef.current);
    if (intervalRef.current) clearInterval(intervalRef.current);
    intervalRef.current = setInterval(() => {
      const elapsed = Math.floor((Date.now() - anchorRef.current) / 1000);
      clockRef.current = elapsed;
      setClockSeconds(elapsed);
    }, 500);
    setClockRunning(true);
  }, []);

  useEffect(() => () => {
    if (intervalRef.current) clearInterval(intervalRef.current);
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
  }, []);

  function showToast(message: string) {
    setToast(message);
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    toastTimerRef.current = setTimeout(() => setToast(null), 2200);
  }

  // ── Match flow ──────────────────────────────────────────────────────────────

  function startMatch() {
    clockRef.current = 0;
    setClockSeconds(0);
    halfRef.current = 1;
    setHalf(1);
    stateRef.current = "FIRST_HALF";
    setMatchState("FIRST_HALF");
    startClock();
  }

  function confirmBreak(next: "HALF_TIME" | "FULL_TIME") {
    stopClock();
    stateRef.current = next;
    setMatchState(next);
    setSheet({ kind: "shooting", period: next === "HALF_TIME" ? "HT" : "FT" });
  }

  function startSecondHalf() {
    resetClockForSecondHalf(clockRef, setClockSeconds);
    halfRef.current = 2;
    setHalf(2);
    stateRef.current = "SECOND_HALF";
    setMatchState("SECOND_HALF");
    startClock();
  }

  function answerShooting(period: "HT" | "FT", complete: boolean, thenShare?: boolean) {
    const next = { ...completeRef.current, [period]: complete };
    completeRef.current = next;
    setShootingComplete(next);
    setSheet(null);
    writeRecord();
    if (thenShare) setPreview(period);
  }

  function record(kind: ScoreKeeperKind, teamSide: "FOR" | "OPP") {
    if (!inPlay) return;
    const ev: ScoreKeeperEvent = {
      id: newEventId(),
      kind,
      teamSide,
      half: halfRef.current,
      matchClockSeconds: clockRef.current,
      createdAt: Date.now(),
    };
    setEvents((prev) => [...prev, ev]);
    const name = teamSide === "FOR" ? homeName : awayName;
    showToast(`✓ ${name} · ${KIND_LABEL[kind]} · ${fmtClock(clockRef.current)}`);
  }

  function undo() {
    const last = eventsRef.current[eventsRef.current.length - 1];
    if (!last) return;
    setEvents((prev) => prev.slice(0, -1));
    showToast(`Removed: ${last.teamSide === "FOR" ? homeName : awayName} ${KIND_LABEL[last.kind]}`);
  }

  function requestExit() {
    if (unsavedRef.current) persist();
    if (unsavedRef.current) {
      setSheet({ kind: "leave" });
      return;
    }
    stopClock();
    onExit();
  }

  // ── Derived ─────────────────────────────────────────────────────────────────

  const homeName = teamName(match.home, "Home");
  const awayName = teamName(match.away, "Away");
  const home = scoreKeeperTeamStats(events, "FOR");
  const away = scoreKeeperTeamStats(events, "OPP");
  const showTwo = twoPointersApply(match.sport);
  const buttons = SCORE_KEEPER_BUTTONS.filter((b) => b.kind !== "TWO_POINTER" || showTwo);
  const homeColour = normaliseHex(match.home.primaryColour, DEFAULT_COLOURS.home.primary);
  const awayColour = normaliseHex(match.away.primaryColour, DEFAULT_COLOURS.away.primary);
  const isBreak = matchState === "HALF_TIME" || matchState === "FULL_TIME";
  const breakPeriod: "HT" | "FT" = matchState === "FULL_TIME" ? "FT" : "HT";

  const currentRecord = useMemo(
    () => ({ ...match, events, matchState, half, clockSeconds, shootingComplete }),
    // clockSeconds is irrelevant to the graphic; leaving it out keeps the preview from re-rendering every tick.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [match, events, matchState, half, shootingComplete],
  );
  const graphic = useMemo(
    () => (preview ? buildScoreKeeperGraphic(currentRecord, preview) : null),
    [preview, currentRecord],
  );
  const renderGraphic = useCallback(async () => {
    if (!graphic) throw new Error("Couldn't create the graphic.");
    const loaded = await loadMatchCrests({ home: match.home.savedTeamId, away: match.away.savedTeamId });
    try {
      return await renderScoreKeeperPng(graphic, showTwo, loaded.crests);
    } finally {
      loaded.release();
    }
  }, [graphic, match.home.savedTeamId, match.away.savedTeamId, showTwo]);

  function openGraphic(period: "HT" | "FT") {
    if (shootingComplete[period] === undefined) {
      setSheet({ kind: "shooting", period, thenShare: true });
      return;
    }
    setPreview(period);
  }

  // ── Render ──────────────────────────────────────────────────────────────────

  const column = (side: "FOR" | "OPP", colour: string) => (
    <div style={{ ...S.col, borderTopColor: colour }} role="group" aria-label={`${side === "FOR" ? homeName : awayName} buttons`}>
      {buttons.map((b) => {
        const c = familyColours(b.family);
        return (
          <button
            key={b.kind}
            onClick={() => record(b.kind, side)}
            disabled={!inPlay}
            aria-label={`${side === "FOR" ? homeName : awayName} ${b.label}`}
            style={{
              ...S.cap,
              background: c.bg,
              color: c.fg,
              flexGrow: b.kind === "POINT" ? 1.35 : 1,
              ...(inPlay ? {} : S.capDisabled),
            }}
          >
            {b.label}
          </button>
        );
      })}
    </div>
  );

  const shootingRow = (name: string, s: ReturnType<typeof scoreKeeperTeamStats>, align: "left" | "right") => (
    <div style={{ textAlign: align, minWidth: 0 }}>
      <div style={S.sumName}>{name}</div>
      <div style={S.sumLine}>
        Shots <b style={S.sumNum}>{s.shots}</b> · Wides <b style={S.sumNum}>{s.wides}</b> ·{" "}
        <b style={S.sumNum}>{s.accuracy.den > 0 ? `${s.accuracy.pct}%` : "—"}</b>
      </div>
    </div>
  );

  return (
    <div style={S.shell}>
      <VisionStadiumBackground variant="training" />
      <div style={S.content}>
        {/* Header: exit, clock + period, save state */}
        <div style={S.header}>
          <button style={S.exitBtn} onClick={requestExit}>‹ Exit</button>
          <button
            style={S.clockBtn}
            onClick={() => (inPlay ? (clockRunning ? stopClock() : startClock()) : undefined)}
            aria-label={inPlay ? (clockRunning ? "Pause clock" : "Resume clock") : "Match clock"}
          >
            <span style={{ ...S.clock, ...(inPlay && !clockRunning ? S.clockPaused : {}) }}>{fmtClock(clockSeconds)}</span>
            <span style={S.period}>{STATE_LABEL[matchState]}</span>
          </button>
          <span style={{ ...S.saveState, color: saveFailure ? "#f85149" : "#7ee2a8" }}>
            {saveFailure ? "Not saved" : events.length > 0 || matchState !== "PRE_MATCH" ? "✓ Saved" : ""}
          </span>
        </div>
        {inPlay && !clockRunning && (
          <button style={S.pausedBar} onClick={startClock}>Clock paused — tap to resume</button>
        )}
        {saveFailure && <div style={S.failBar}>{saveFailureText(saveFailure)}</div>}

        {/* Scoreline */}
        <div style={S.score}>
          <div style={S.team}>
            <span style={S.teamName}><i style={{ ...S.dot, background: homeColour }} />{homeName}</span>
            <span style={S.scoreText}>{fmtGP(home.score.goals, home.score.points)}</span>
            <span style={S.total}>({home.score.total})</span>
          </div>
          <span style={S.vs}>v</span>
          <div style={{ ...S.team, alignItems: "flex-end", textAlign: "right" }}>
            <span style={S.teamName}>{awayName}<i style={{ ...S.dot, background: awayColour }} /></span>
            <span style={S.scoreText}>{fmtGP(away.score.goals, away.score.points)}</span>
            <span style={S.total}>({away.score.total})</span>
          </div>
        </div>
        <div style={S.margin}>
          {marginText(homeName, awayName, home.score.total, away.score.total, matchState === "FULL_TIME")}
        </div>

        <div style={S.toastSlot} aria-live="polite">{toast && <span style={S.toast}>{toast}</span>}</div>

        {/* Capture columns, or the break panel */}
        {isBreak ? (
          <div style={S.breakPanel}>
            <span style={S.breakTitle}>{matchState === "FULL_TIME" ? "Full-time" : "Half-time"}</span>
            <button style={S.primaryBtn} onClick={() => openGraphic(breakPeriod)}>
              Share {breakPeriod === "HT" ? "half-time" : "full-time"} graphic
            </button>
            <div style={S.shootingNote}>
              {shootingComplete[breakPeriod] === true
                ? "Shooting stats included — all shots recorded."
                : "Score-only graphic — shooting not confirmed."}{" "}
              <button style={S.linkBtn} onClick={() => setSheet({ kind: "shooting", period: breakPeriod })}>Change</button>
            </div>
            {matchState === "FULL_TIME" && (
              <button style={S.secondaryBtn} onClick={() => openGraphic("HT")}>Share half-time graphic</button>
            )}
            <button style={S.secondaryBtn} onClick={() => setTimelineOpen(true)}>Match Timeline</button>
          </div>
        ) : (
          <div style={S.cols}>
            {column("FOR", homeColour)}
            {column("OPP", awayColour)}
          </div>
        )}

        {/* Compact shooting summary */}
        <div style={S.summary}>
          <div style={S.sumLabel}>{shootingLabel(matchState, shootingComplete)}</div>
          <div style={S.sumRow}>
            {shootingRow(homeName, home, "left")}
            {shootingRow(awayName, away, "right")}
          </div>
        </div>

        {/* Thumb-zone controls */}
        <div style={S.footer}>
          <button style={{ ...S.footBtn, ...(events.length === 0 ? S.capDisabled : {}) }} disabled={events.length === 0} onClick={undo}>
            ↶ Undo
          </button>
          {matchState === "PRE_MATCH" && <button style={S.goBtn} onClick={startMatch}>Start match</button>}
          {matchState === "FIRST_HALF" && (
            <button style={S.breakBtn} onClick={() => setSheet({ kind: "confirm-break", next: "HALF_TIME" })}>Half-time…</button>
          )}
          {matchState === "HALF_TIME" && <button style={S.goBtn} onClick={startSecondHalf}>Start 2nd half</button>}
          {matchState === "SECOND_HALF" && (
            <button style={S.breakBtn} onClick={() => setSheet({ kind: "confirm-break", next: "FULL_TIME" })}>Full-time…</button>
          )}
          {matchState === "FULL_TIME" && <button style={S.goBtn} onClick={requestExit}>Done</button>}
        </div>
      </div>

      {sheet && (
        <div style={S.sheetBackdrop} role="dialog" aria-modal="true">
          <div style={S.sheet}>
            {sheet.kind === "confirm-break" && (
              <>
                <span style={S.sheetTitle}>{sheet.next === "HALF_TIME" ? "End the first half?" : "End the match?"}</span>
                <span style={S.sheetText}>
                  {homeName} {fmtGP(home.score.goals, home.score.points)} ({home.score.total}) v {awayName}{" "}
                  {fmtGP(away.score.goals, away.score.points)} ({away.score.total}) · {fmtClock(clockSeconds)}
                </span>
                <button style={S.primaryBtn} onClick={() => confirmBreak(sheet.next)}>
                  Confirm {sheet.next === "HALF_TIME" ? "half-time" : "full-time"}
                </button>
                <button style={S.secondaryBtn} onClick={() => setSheet(null)}>Cancel</button>
              </>
            )}
            {sheet.kind === "shooting" && (
              <>
                <span style={S.sheetTitle}>
                  Were all shots recorded {sheet.period === "HT" ? "in the first half" : "for the whole match"}?
                </span>
                <span style={S.sheetText}>
                  Every point, goal, wide and missed shot for both teams. If yes, shooting stats are added to the graphic.
                </span>
                <button style={S.primaryBtn} onClick={() => answerShooting(sheet.period, true, sheet.thenShare)}>Yes, all shots recorded</button>
                <button style={S.secondaryBtn} onClick={() => answerShooting(sheet.period, false, sheet.thenShare)}>No, share the score only</button>
              </>
            )}
            {sheet.kind === "leave" && (
              <>
                <span style={S.sheetTitle}>This match isn’t saved</span>
                <span style={S.sheetText}>{saveFailure ? saveFailureText(saveFailure) : "Saving failed."} Leaving now loses the latest changes.</span>
                <button style={S.secondaryBtn} onClick={() => setSheet(null)}>Stay</button>
                <button style={S.dangerBtn} onClick={() => { stopClock(); onExit(); }}>Leave without saving</button>
              </>
            )}
          </div>
        </div>
      )}

      {timelineOpen && <ScoreKeeperTimeline match={currentRecord} onClose={() => setTimelineOpen(false)} />}

      {preview && graphic && (
        <HtFtDashboardPreview view={graphic.view} render={renderGraphic} onClose={() => setPreview(null)} />
      )}
    </div>
  );
}

const S: Record<string, CSSProperties> = {
  shell: {
    display: "flex", flexDirection: "column", height: "100dvh", width: "100%", background: "#050c14",
    color: "#dce8f4", fontFamily: "'Inter', 'Helvetica Neue', system-ui, sans-serif", userSelect: "none",
    overflow: "hidden", position: "relative",
  },
  content: { position: "relative", zIndex: 1, display: "flex", flexDirection: "column", flex: 1, minHeight: 0 },
  header: {
    display: "grid", gridTemplateColumns: "1fr auto 1fr", alignItems: "center", padding: "6px 12px",
    background: "#0a2134", borderBottom: "1px solid #17324a", flexShrink: 0,
  },
  exitBtn: {
    justifySelf: "start", background: "transparent", border: "none", color: "#79c0ff", fontSize: 14,
    fontWeight: 600, padding: "8px 4px", cursor: "pointer", minHeight: 40,
  },
  clockBtn: {
    display: "flex", alignItems: "center", gap: 8, background: "transparent", border: "none", color: "inherit",
    cursor: "pointer", padding: "4px 6px",
  },
  clock: { fontSize: 24, fontWeight: 800, fontVariantNumeric: "tabular-nums", letterSpacing: "-0.5px" },
  clockPaused: { color: "#fbbf24" },
  period: {
    fontSize: 11, fontWeight: 800, letterSpacing: "0.06em", color: "#7ee2a8", border: "1px solid #2ea043",
    background: "rgba(46,160,67,0.15)", borderRadius: 999, padding: "2px 8px",
  },
  saveState: { justifySelf: "end", fontSize: 11, fontWeight: 700 },
  pausedBar: {
    background: "#3a2a06", color: "#fde68a", border: "none", borderBottom: "1px solid #d97706", fontSize: 13,
    fontWeight: 700, padding: "8px", cursor: "pointer", flexShrink: 0,
  },
  failBar: {
    background: "#3a1414", color: "#fca5a5", fontSize: 12, fontWeight: 700, padding: "6px 12px",
    textAlign: "center", flexShrink: 0,
  },
  score: { display: "grid", gridTemplateColumns: "1fr auto 1fr", alignItems: "center", gap: 6, padding: "6px 14px 0", flexShrink: 0 },
  team: { display: "flex", flexDirection: "column", minWidth: 0 },
  teamName: {
    fontSize: 13, fontWeight: 700, display: "flex", alignItems: "center", gap: 6, whiteSpace: "nowrap",
    overflow: "hidden", textOverflow: "ellipsis",
  },
  dot: { width: 10, height: 10, borderRadius: "50%", flexShrink: 0, display: "inline-block", border: "1px solid rgba(255,255,255,0.5)" },
  scoreText: { fontSize: 32, fontWeight: 800, lineHeight: 1.05, fontVariantNumeric: "tabular-nums", letterSpacing: "-0.5px" },
  total: { fontSize: 13, color: "#7a95ad", fontWeight: 600 },
  vs: { color: "#64748b", fontWeight: 700 },
  margin: { textAlign: "center", fontSize: 13, fontWeight: 700, color: "#e2e8f0", padding: "2px 0 0", flexShrink: 0 },
  toastSlot: { height: 30, display: "flex", alignItems: "center", justifyContent: "center", padding: "0 12px", flexShrink: 0 },
  toast: {
    background: "#123d2a", border: "1px solid #2ea043", color: "#bbf7d0", fontSize: 12, fontWeight: 700,
    borderRadius: 8, padding: "3px 10px", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis", maxWidth: "100%",
  },
  cols: { display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10, padding: "0 12px", flex: 1, minHeight: 0 },
  col: {
    display: "flex", flexDirection: "column", gap: 7, padding: 7, borderRadius: 12, minHeight: 0,
    background: "rgba(10,33,52,0.75)", borderTop: "4px solid",
  },
  cap: {
    flex: "1 1 0", minHeight: 48, borderRadius: 10, border: "none", fontSize: 17, fontWeight: 800,
    cursor: "pointer", letterSpacing: "-0.2px", touchAction: "manipulation",
  },
  capDisabled: { opacity: 0.35, cursor: "default" },
  breakPanel: {
    flex: 1, minHeight: 0, display: "flex", flexDirection: "column", justifyContent: "center", gap: 12,
    padding: "0 20px",
  },
  breakTitle: { fontSize: 22, fontWeight: 800, textAlign: "center" },
  shootingNote: { fontSize: 13, color: "#9cc3e6", textAlign: "center" },
  linkBtn: {
    background: "transparent", border: "none", color: "#79c0ff", fontWeight: 700, fontSize: 13,
    textDecoration: "underline", cursor: "pointer", padding: "4px",
  },
  summary: {
    margin: "8px 12px 0", background: "rgba(10,26,42,0.9)", border: "1px solid #17324a", borderRadius: 10,
    padding: "6px 10px", flexShrink: 0,
  },
  sumLabel: { fontSize: 10, fontWeight: 800, letterSpacing: "0.08em", textTransform: "uppercase", color: "#7a95ad", textAlign: "center" },
  sumRow: { display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 },
  sumName: { fontSize: 11, color: "#7a95ad", fontWeight: 700, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" },
  sumLine: { fontSize: 12, color: "#9cc3e6", fontVariantNumeric: "tabular-nums", whiteSpace: "nowrap" },
  sumNum: { color: "#ffffff" },
  footer: {
    display: "grid", gridTemplateColumns: "1fr 1.4fr", gap: 10, flexShrink: 0,
    padding: "10px 12px calc(12px + env(safe-area-inset-bottom, 0px))",
  },
  footBtn: {
    minHeight: 50, borderRadius: 12, background: "#0a2134", border: "1px solid #1c3a52", color: "#dce8f4",
    fontSize: 16, fontWeight: 700, cursor: "pointer",
  },
  goBtn: {
    minHeight: 50, borderRadius: 12, background: "#238636", border: "1px solid #2ea043", color: "#ffffff",
    fontSize: 16, fontWeight: 700, cursor: "pointer",
  },
  breakBtn: {
    minHeight: 50, borderRadius: 12, background: "#3a2a06", border: "1px solid #d97706", color: "#fde68a",
    fontSize: 16, fontWeight: 700, cursor: "pointer",
  },
  primaryBtn: {
    minHeight: 52, borderRadius: 12, border: "none", background: "#2ea043", color: "#ffffff", fontSize: 16,
    fontWeight: 700, cursor: "pointer", width: "100%",
  },
  secondaryBtn: {
    minHeight: 48, borderRadius: 12, background: "#0a2134", border: "1px solid #1c3a52", color: "#dce8f4",
    fontSize: 15, fontWeight: 600, cursor: "pointer", width: "100%",
  },
  dangerBtn: {
    minHeight: 48, borderRadius: 12, background: "transparent", border: "1px solid #f85149", color: "#f85149",
    fontSize: 15, fontWeight: 600, cursor: "pointer", width: "100%",
  },
  sheetBackdrop: {
    position: "fixed", inset: 0, zIndex: 50, background: "rgba(0,0,0,0.6)", display: "flex",
    alignItems: "flex-end", justifyContent: "center",
  },
  sheet: {
    width: "100%", maxWidth: 480, background: "#0a1a2a", borderTop: "1px solid #1c3a52",
    borderRadius: "16px 16px 0 0", padding: "18px 16px calc(18px + env(safe-area-inset-bottom, 0px))",
    display: "flex", flexDirection: "column", gap: 10,
  },
  sheetTitle: { fontSize: 18, fontWeight: 800 },
  sheetText: { fontSize: 14, color: "#9cc3e6", lineHeight: 1.45 },
};
