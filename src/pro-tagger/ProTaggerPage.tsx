import { useState } from "react";
import type { CSSProperties } from "react";
import VisionStadiumBackground from "../components/VisionStadiumBackground";
import type { ProTaggerSession } from "./pro-tagger-session";
import { ProTaggerSetupScreen } from "./ProTaggerSetupScreen";
import { ProTaggerSquadScreen } from "./ProTaggerSquadScreen";
import { ProTaggerDirectionScreen } from "./ProTaggerDirectionScreen";
import { ProTaggerLiveScreen } from "./ProTaggerLiveScreen";
import type { RestoreState } from "./ProTaggerLiveScreen";
import { ProTaggerSavedMatchesScreen } from "./ProTaggerSavedMatchesScreen";
import { ProTaggerReviewScreen } from "./ProTaggerReviewScreen";
import { ProTaggerOptionsScreen } from "./ProTaggerOptionsScreen";
import type { ProTaggerSavedMatch } from "./pro-tagger-storage";
import { readProTaggerMatches, saveFailureText, saveProTaggerMatchFullResult, selectMostRecentInProgressMatch } from "./pro-tagger-storage";
import { resolveDisciplineModel } from "./pro-tagger-discipline";
import { ScoreKeeperHome } from "../score-keeper/ScoreKeeperHome";
import { ScoreKeeperScreen } from "../score-keeper/ScoreKeeperScreen";
import { newScoreKeeperMatch, type ScoreKeeperMatch } from "../score-keeper/score-keeper-storage";

type AppPhase = "home" | "setup" | "squads" | "direction" | "live" | "saved-matches" | "review" | "options"
  // Score Keeper: its own landing/history, the simplified setup, and capture.
  | "score-keeper" | "score-keeper-setup" | "score-keeper-live";

// Exported only for ProTaggerPage.resumeTargets.test.ts's MatchTargets
// round-trip coverage (P1-A); not part of this module's public API otherwise.
export function savedMatchToSession(m: ProTaggerSavedMatch): ProTaggerSession {
  return {
    id:                  m.id,
    sport:               m.sport,
    homeTeamName:        m.homeTeamName,
    awayTeamName:        m.awayTeamName,
    venue:               m.venue,
    matchType:           m.matchType,
    attackDirection:     m.restoreContext.firstHalfAttackingDirection,
    halfDurationMinutes: m.halfDurationMinutes,
    createdAt:           m.createdAt,
    homeSquad:           m.homeSquad,
    awaySquad:           m.awaySquad,
    // P1-A: every subsequent save (autosave, manual Save, Save & Finish) writes
    // session.targets back out (see buildSaveRecords, ProTaggerLiveScreen.tsx) —
    // omitting it here silently dropped MatchTargets the moment a match was
    // reopened (resume, or the saved-matches list).
    targets:             m.targets,
    // Coordinate-repair marker: carried back out by buildSaveRecords on every save, so a
    // repaired match stays repaired once it is reopened (R6). Absent => never repaired.
    ...(m.coordinateRepair ? { coordinateRepair: m.coordinateRepair } : {}),
    // Carried, never added: a match resumed from before the stamp stays unstamped.
    ...(m.captureGeometry != null ? { captureGeometry: m.captureGeometry } : {}),
    // Ladies Football: the stored model, or the one its recorded cards imply — kept for the whole
    // session and written with the next save, so it can no longer change after an edit.
    ...(m.sport === "ladies_football" ? { disciplineModel: resolveDisciplineModel(m.sport, m.disciplineModel, m.events) } : {}),
  };
}

function savedMatchToRestoreState(m: ProTaggerSavedMatch): RestoreState {
  return {
    events:              m.events,
    homeSquadLiveState:  m.homeSquadLiveState,
    awaySquadLiveState:  m.awaySquadLiveState,
    matchState:          m.restoreContext.matchState,
    half:                m.restoreContext.currentHalf,
    clockSeconds:        m.restoreContext.matchTimeSeconds,
    // When the first half ended: the recorded time; or, for a match saved at half-time before it
    // was recorded, the clock frozen at Half Time (the same moment).
    firstHalfEndSeconds: m.restoreContext.firstHalfEndSeconds
      ?? (m.restoreContext.matchState === "HALF_TIME" ? m.restoreContext.matchTimeSeconds : undefined),
  };
}

// Autosave (see ProTaggerLiveScreen) keeps every in-progress match written to the
// same store as manual Save Match, so recovery after a refresh/crash is just:
// find the most recently active match that hasn't reached Full Time and offer
// to resume it — selectMostRecentInProgressMatch sorts by updatedAt rather
// than trusting array order (see its own docs in pro-tagger-storage.ts).
function findInProgressMatch(): ProTaggerSavedMatch | null {
  return selectMostRecentInProgressMatch(readProTaggerMatches());
}

/** Exported for tests. Only the exact `open=score-keeper` query opens Score Keeper; anything else is the normal home. */
export function initialPhaseFromLocation(): "home" | "score-keeper" {
  if (typeof window === "undefined") return "home";
  return new URLSearchParams(window.location.search).get("open") === "score-keeper" ? "score-keeper" : "home";
}

export default function ProTaggerPage() {
  // Homepage deep link: /pro-tagger?open=score-keeper lands on the existing Score Keeper home
  // (the same screen the Event Stats → Score Keeper button opens). Nothing else changes.
  const [phase, setPhase]               = useState<AppPhase>(initialPhaseFromLocation);
  const [draftSession, setDraftSession] = useState<ProTaggerSession | null>(null);
  const [restoreState, setRestoreState] = useState<RestoreState | undefined>(undefined);
  const [savedCount, setSavedCount]     = useState(() => readProTaggerMatches().length);
  const [reviewMatch, setReviewMatch]   = useState<ProTaggerSavedMatch | null>(null);
  const [inProgressMatch, setInProgressMatch] = useState<ProTaggerSavedMatch | null>(() => findInProgressMatch());
  const [scoreKeeperMatch, setScoreKeeperMatch] = useState<ScoreKeeperMatch | null>(null);

  function resumeMatch(match: ProTaggerSavedMatch) {
    setDraftSession(savedMatchToSession(match));
    setRestoreState(savedMatchToRestoreState(match));
    setPhase("live");
  }

  // ── Home landing ────────────────────────────────────────────────────────────

  if (phase === "home") {
    return (
      <div style={H.shell}>
        <VisionStadiumBackground variant="training" />
        <div style={H.contentWrap}>
          <div style={H.header}>
            <span style={H.title}>Event Stats</span>
          </div>

          <div style={H.body}>
            <div style={H.logoWrap}>
              <img src="/pv-logo-icon.svg" alt="PáircVision" style={H.logo} />
            </div>
            {inProgressMatch && (
              <button
                style={H.resumeBtn}
                onClick={() => resumeMatch(inProgressMatch)}
              >
                <span>Resume in-progress match</span>
                <small style={H.resumeSub}>
                  {inProgressMatch.scorelineSnapshot || `${inProgressMatch.homeTeamName} v ${inProgressMatch.awayTeamName}`}
                </small>
              </button>
            )}
            <button
              style={H.primaryBtn}
              onClick={() => setPhase("setup")}
            >
              New Match
            </button>
            <button
              style={H.secondaryBtn}
              onClick={() => setPhase("score-keeper")}
            >
              Score Keeper
            </button>
            <button
              style={H.secondaryBtn}
              onClick={() => {
                setSavedCount(readProTaggerMatches().length);
                setInProgressMatch(findInProgressMatch());
                setPhase("saved-matches");
              }}
            >
              Saved Matches
              {savedCount > 0 && (
                <span style={H.badge}>{savedCount}</span>
              )}
            </button>
            <button
              style={H.secondaryBtn}
              onClick={() => setPhase("options")}
            >
              Options
            </button>
          </div>
        </div>
      </div>
    );
  }

  // ── Score Keeper ────────────────────────────────────────────────────────────
  // Separate from Event Stats matches: its own store (score-keeper-storage.ts),
  // no squads, targets or attacking direction.

  if (phase === "score-keeper") {
    return (
      <ScoreKeeperHome
        onBack={() => setPhase("home")}
        onNew={() => setPhase("score-keeper-setup")}
        onOpen={(match) => {
          setScoreKeeperMatch(match);
          setPhase("score-keeper-live");
        }}
      />
    );
  }

  if (phase === "score-keeper-setup") {
    return (
      <ProTaggerSetupScreen
        scoreKeeper={{
          onBack: () => setPhase("score-keeper"),
          onStart: (setup) => {
            setScoreKeeperMatch(newScoreKeeperMatch(setup));
            setPhase("score-keeper-live");
          },
        }}
      />
    );
  }

  if (phase === "score-keeper-live" && scoreKeeperMatch) {
    return (
      <ScoreKeeperScreen
        key={scoreKeeperMatch.id}
        match={scoreKeeperMatch}
        onExit={() => {
          setScoreKeeperMatch(null);
          setPhase("score-keeper");
        }}
      />
    );
  }

  // ── Options ─────────────────────────────────────────────────────────────────

  if (phase === "options") {
    return (
      <ProTaggerOptionsScreen
        onBack={() => {
          setSavedCount(readProTaggerMatches().length);
          setInProgressMatch(findInProgressMatch());
          setPhase("home");
        }}
        onImported={(match) => {
          setReviewMatch(match);
          setPhase("review");
        }}
      />
    );
  }

  // ── Saved matches list ──────────────────────────────────────────────────────

  if (phase === "saved-matches") {
    return (
      <ProTaggerSavedMatchesScreen
        onBack={() => {
          setSavedCount(readProTaggerMatches().length);
          setInProgressMatch(findInProgressMatch());
          setPhase("home");
        }}
        onOpen={resumeMatch}
        onReview={(match: ProTaggerSavedMatch) => {
          setReviewMatch(match);
          setPhase("review");
        }}
      />
    );
  }

  // ── Review ──────────────────────────────────────────────────────────────────

  if (phase === "review" && reviewMatch) {
    return (
      <ProTaggerReviewScreen
        match={reviewMatch}
        onBack={() => setPhase("saved-matches")}
        onMatchUpdate={(updated) => {
          const saved = saveProTaggerMatchFullResult(updated);
          if (!saved.ok) {
            window.alert(`Change not saved. ${saveFailureText(saved.reason)}`);
            return false;
          }
          setReviewMatch(updated);
          return true;
        }}
      />
    );
  }

  // ── Setup ───────────────────────────────────────────────────────────────────

  if (phase === "setup") {
    return (
      <ProTaggerSetupScreen
        onContinue={(draft) => {
          setRestoreState(undefined);
          setDraftSession(draft);
          setPhase("squads");
        }}
      />
    );
  }

  // ── Squads ──────────────────────────────────────────────────────────────────

  if (phase === "squads" && draftSession) {
    return (
      <ProTaggerSquadScreen
        session={draftSession}
        onBack={() => setPhase("setup")}
        onStart={(finalSession) => {
          setDraftSession(finalSession);
          setPhase("direction");
        }}
      />
    );
  }

  // ── 1H Attacking Direction ────────────────────────────────────────────────
  // Mandatory step between Squad Setup and live — see ProTaggerDirectionScreen.tsx.
  // Every "squads" -> "live" transition passes through here; there is no path
  // that sets phase to "live" from "squads" directly, so a stale/default
  // attackDirection already on draftSession can never bypass this screen.

  if (phase === "direction" && draftSession) {
    return (
      <ProTaggerDirectionScreen
        onBack={() => setPhase("squads")}
        onChoose={(direction) => {
          setDraftSession((prev) => (prev ? { ...prev, attackDirection: direction } : prev));
          setPhase("live");
        }}
      />
    );
  }

  // ── Live ────────────────────────────────────────────────────────────────────

  if (phase === "live" && draftSession) {
    return (
      <ProTaggerLiveScreen
        session={draftSession}
        restoreState={restoreState}
        onEnd={() => {
          setDraftSession(null);
          setRestoreState(undefined);
          setSavedCount(readProTaggerMatches().length);
          setInProgressMatch(findInProgressMatch());
          setPhase("home");
        }}
      />
    );
  }

  return null;
}

// ── Home screen styles ────────────────────────────────────────────────────────

const H: Record<string, CSSProperties> = {
  shell: {
    display: "flex",
    flexDirection: "column",
    height: "100dvh",
    width: "100%",
    background: "#050c14",
    color: "#dce8f4",
    fontFamily: "'Inter', 'Helvetica Neue', system-ui, sans-serif",
    userSelect: "none",
    overflow: "hidden",
    position: "relative",
  },
  contentWrap: {
    position: "relative",
    zIndex: 1,
    display: "flex",
    flexDirection: "column",
    flex: 1,
    minHeight: 0,
  },
  header: {
    display: "flex",
    alignItems: "center",
    padding: "12px 16px 10px",
    background: "#0a2134",
    borderBottom: "1px solid #17324a",
    flexShrink: 0,
  },
  title: {
    fontWeight: 700,
    fontSize: 16,
    letterSpacing: "-0.4px",
    flex: 1,
  },
  body: {
    flex: 1,
    display: "flex",
    flexDirection: "column",
    alignItems: "center",
    justifyContent: "center",
    gap: 14,
    padding: "0 32px 48px",
  },
  logoWrap: {
    marginBottom: 16,
  },
  logo: {
    width: 84,
    height: 84,
    borderRadius: 20,
    display: "block",
    filter: "drop-shadow(0 0 14px rgba(122,255,178,0.18))",
  },
  resumeBtn: {
    background: "rgba(31,111,235,0.1)",
    border: "1px solid #1f6feb",
    borderRadius: 12,
    color: "#79c0ff",
    fontSize: 15,
    fontWeight: 700,
    padding: "14px 0",
    width: "100%",
    maxWidth: 360,
    cursor: "pointer",
    outline: "none",
    letterSpacing: "-0.2px",
    display: "flex",
    flexDirection: "column",
    alignItems: "center",
    justifyContent: "center",
    gap: 4,
  },
  resumeSub: {
    fontSize: 12,
    fontWeight: 500,
    color: "#7a95ad",
  },
  primaryBtn: {
    background: "#238636",
    border: "1px solid #2ea043",
    borderRadius: 12,
    color: "#ffffff",
    fontSize: 17,
    fontWeight: 700,
    padding: "18px 0",
    width: "100%",
    maxWidth: 360,
    cursor: "pointer",
    outline: "none",
    letterSpacing: "-0.3px",
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
  },
  secondaryBtn: {
    background: "#0a2134",
    border: "1px solid #1c3a52",
    borderRadius: 12,
    color: "#dce8f4",
    fontSize: 17,
    fontWeight: 600,
    padding: "18px 0",
    width: "100%",
    maxWidth: 360,
    cursor: "pointer",
    outline: "none",
    letterSpacing: "-0.3px",
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    gap: 10,
  },
  badge: {
    background: "#17324a",
    border: "1px solid #1c3a52",
    borderRadius: 10,
    color: "#7a95ad",
    fontSize: 12,
    fontWeight: 700,
    padding: "1px 7px",
    lineHeight: "1.4",
    flexShrink: 0,
  },
};
