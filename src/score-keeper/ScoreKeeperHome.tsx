/**
 * ScoreKeeperHome.tsx
 *
 * Score Keeper landing: resume the match in progress, start a new one, and
 * the lightweight saved-match history (open, delete). Reads only the Score
 * Keeper store — Event Stats matches never appear here, and Score Keeper
 * matches never appear in Event Stats' Saved Matches.
 */

import { useState } from "react";
import type { CSSProperties } from "react";
import VisionStadiumBackground from "../components/VisionStadiumBackground";
import { fmtGP } from "../pro-tagger/pro-tagger-score";
import { saveFailureText } from "../pro-tagger/pro-tagger-storage";
import { formatDashboardDate } from "../pro-tagger/dashboard/htFtDashboardView";
import { scoreKeeperTeamStats } from "./score-keeper-stats";
import {
  deleteScoreKeeperMatch,
  readScoreKeeperMatches,
  readScoreKeeperStoreStatus,
  selectInProgressScoreKeeperMatch,
  type ScoreKeeperMatch,
} from "./score-keeper-storage";
import { teamName } from "./scoreKeeperGraphic";
import { ScoreKeeperTimeline } from "./ScoreKeeperTimeline";

type Props = {
  onBack: () => void;
  onNew: () => void;
  onOpen: (match: ScoreKeeperMatch) => void;
};

const STATE_TEXT: Record<ScoreKeeperMatch["matchState"], string> = {
  PRE_MATCH: "Not started", FIRST_HALF: "1st half", HALF_TIME: "Half-time", SECOND_HALF: "2nd half", FULL_TIME: "Full-time",
};

export function scoreline(m: ScoreKeeperMatch): string {
  const h = scoreKeeperTeamStats(m.events, "FOR").score;
  const a = scoreKeeperTeamStats(m.events, "OPP").score;
  return `${teamName(m.home, "Home")} ${fmtGP(h.goals, h.points)} (${h.total}) v ${teamName(m.away, "Away")} ${fmtGP(a.goals, a.points)} (${a.total})`;
}

export function ScoreKeeperHome({ onBack, onNew, onOpen }: Props) {
  const [matches, setMatches] = useState(() => readScoreKeeperMatches());
  const [confirmDelete, setConfirmDelete] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [timelineFor, setTimelineFor] = useState<ScoreKeeperMatch | null>(null);
  const unreadable = readScoreKeeperStoreStatus() === "unreadable";
  const inProgress = selectInProgressScoreKeeperMatch(matches);

  function remove(id: string) {
    const result = deleteScoreKeeperMatch(id);
    setConfirmDelete(null);
    if (!result.ok && result.reason !== "not-found" && result.reason !== null) {
      setMessage(`Not deleted. ${saveFailureText(result.reason)}`);
      return;
    }
    setMessage(null);
    setMatches(readScoreKeeperMatches());
  }

  return (
    <div style={S.shell}>
      <VisionStadiumBackground variant="training" />
      <div style={S.content}>
        <div style={S.header}>
          <button style={S.backBtn} onClick={onBack}>‹ Event Stats</button>
          <span style={S.title}>Score Keeper</span>
        </div>
        <div style={S.body}>
          {unreadable && <div style={S.warn}>{saveFailureText("unreadable")}</div>}
          {message && <div style={S.warn}>{message}</div>}
          {inProgress && (
            <button style={S.resumeBtn} onClick={() => onOpen(inProgress)}>
              <span>Resume match</span>
              <small style={S.resumeSub}>{scoreline(inProgress)} · {STATE_TEXT[inProgress.matchState]}</small>
            </button>
          )}
          <button style={S.primaryBtn} onClick={onNew}>New Score Keeper match</button>

          <span style={S.label}>Saved Score Keeper matches</span>
          {matches.length === 0 && <span style={S.empty}>Matches you keep score for are saved here on this device.</span>}
          {matches.map((m) => (
            <div key={m.id} style={S.row}>
              <button style={S.rowMain} onClick={() => onOpen(m)}>
                <span style={S.rowScore}>{scoreline(m)}</span>
                <span style={S.rowMeta}>
                  {formatDashboardDate(m.createdAt)}{m.venue ? ` · ${m.venue}` : ""} · {STATE_TEXT[m.matchState]}
                </span>
              </button>
              <button style={S.timelineBtn} aria-label="Match Timeline" onClick={() => setTimelineFor(m)}>Timeline</button>
              {confirmDelete === m.id ? (
                <span style={S.confirm}>
                  <button style={S.deleteYes} onClick={() => remove(m.id)}>Delete</button>
                  <button style={S.deleteNo} onClick={() => setConfirmDelete(null)}>Keep</button>
                </span>
              ) : (
                <button style={S.deleteBtn} aria-label="Delete match" onClick={() => setConfirmDelete(m.id)}>✕</button>
              )}
            </div>
          ))}
        </div>
      </div>
      {timelineFor && <ScoreKeeperTimeline match={timelineFor} onClose={() => setTimelineFor(null)} />}
    </div>
  );
}

const S: Record<string, CSSProperties> = {
  shell: {
    display: "flex", flexDirection: "column", height: "100dvh", width: "100%", background: "#050c14", color: "#dce8f4",
    fontFamily: "'Inter', 'Helvetica Neue', system-ui, sans-serif", overflow: "hidden", position: "relative",
  },
  content: { position: "relative", zIndex: 1, display: "flex", flexDirection: "column", flex: 1, minHeight: 0 },
  header: {
    display: "flex", alignItems: "center", gap: 10, padding: "10px 14px", background: "#0a2134",
    borderBottom: "1px solid #17324a", flexShrink: 0,
  },
  backBtn: { background: "transparent", border: "none", color: "#79c0ff", fontSize: 14, fontWeight: 600, cursor: "pointer", padding: "6px 0" },
  title: { fontWeight: 700, fontSize: 16 },
  body: { flex: 1, overflowY: "auto", display: "flex", flexDirection: "column", gap: 12, padding: "18px 16px 40px" },
  warn: { background: "#3a1414", color: "#fca5a5", borderRadius: 8, padding: "8px 10px", fontSize: 13, fontWeight: 600 },
  resumeBtn: {
    background: "rgba(31,111,235,0.1)", border: "1px solid #1f6feb", borderRadius: 12, color: "#79c0ff", fontSize: 15,
    fontWeight: 700, padding: "12px", cursor: "pointer", display: "flex", flexDirection: "column", gap: 4, alignItems: "center",
  },
  resumeSub: { fontSize: 12, fontWeight: 500, color: "#7a95ad" },
  primaryBtn: {
    background: "#238636", border: "1px solid #2ea043", borderRadius: 12, color: "#ffffff", fontSize: 17, fontWeight: 700,
    padding: "16px 0", cursor: "pointer",
  },
  label: { fontSize: 11, fontWeight: 600, letterSpacing: "0.07em", textTransform: "uppercase", color: "#7a95ad", marginTop: 10 },
  empty: { fontSize: 13, color: "#7a95ad" },
  row: { display: "flex", alignItems: "stretch", gap: 8, background: "#0a2134", border: "1px solid #1c3a52", borderRadius: 10 },
  rowMain: {
    flex: 1, minWidth: 0, background: "transparent", border: "none", color: "inherit", textAlign: "left", padding: "10px 12px",
    cursor: "pointer", display: "flex", flexDirection: "column", gap: 3,
  },
  rowScore: { fontSize: 14, fontWeight: 700 },
  rowMeta: { fontSize: 12, color: "#7a95ad" },
  timelineBtn: {
    background: "transparent", border: "none", borderLeft: "1px solid #1c3a52", color: "#79c0ff", fontSize: 13,
    fontWeight: 700, padding: "0 12px", cursor: "pointer",
  },
  deleteBtn: { background: "transparent", border: "none", color: "#7a95ad", fontSize: 16, padding: "0 14px", cursor: "pointer" },
  confirm: { display: "flex", gap: 6, alignItems: "center", paddingRight: 8 },
  deleteYes: { background: "transparent", border: "1px solid #f85149", color: "#f85149", borderRadius: 8, padding: "6px 10px", fontWeight: 700, cursor: "pointer" },
  deleteNo: { background: "#17324a", border: "1px solid #1c3a52", color: "#dce8f4", borderRadius: 8, padding: "6px 10px", fontWeight: 600, cursor: "pointer" },
};
