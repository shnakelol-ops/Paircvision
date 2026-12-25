import { useMemo, useState } from "react";
import { CAPTURE_GEOMETRY_VERSION } from "./pro-tagger-coordinate-repair";
import type { CSSProperties } from "react";
import VisionStadiumBackground from "../components/VisionStadiumBackground";
import type {
  ProTaggerSession,
  ProTaggerSport,
  ProTaggerMatchType,
} from "./pro-tagger-session";
import { newSessionId, buildDefaultSquad } from "./pro-tagger-session";
import type { MatchTarget, MatchTargetDirection } from "../stats/matchTargets";
import { loadSavedTeams } from "./pro-tagger-team-storage";
import { DEFAULT_COLOURS } from "./dashboard/htFtDashboardView";
import { ScoreKeeperTeamRow, type TeamIdentity } from "../score-keeper/ScoreKeeperTeamRow";
import type { ScoreKeeperTeam } from "../score-keeper/score-keeper-storage";

/** What Score Keeper needs from setup — no squads, targets or attacking direction. */
export type ScoreKeeperSetup = {
  sport: ProTaggerSport;
  venue: string;
  matchType: ProTaggerMatchType;
  halfDurationMinutes: number;
  home: ScoreKeeperTeam;
  away: ScoreKeeperTeam;
};

/**
 * Event Stats: `onContinue` only — the screen is exactly as before.
 * Score Keeper: the same screen simplified — Match Targets hidden, shorter
 * juvenile half durations, a team colours / saved club row per team, and
 * Start goes straight to the Score Keeper capture screen.
 */
type Props =
  | { onContinue: (session: ProTaggerSession) => void; scoreKeeper?: undefined }
  | { onContinue?: undefined; scoreKeeper: { onBack: () => void; onStart: (setup: ScoreKeeperSetup) => void } };

const HALF_DURATIONS = [25, 30, 35, 40];
const SCORE_KEEPER_HALF_DURATIONS = [10, 15, 20, 25, 30, 35, 40];

const SPORT_LABELS: Record<ProTaggerSport, string> = {
  gaelic:          "Gaelic Football",
  ladies_football: "Ladies Football",
  hurling:         "Hurling",
  camogie:         "Camogie",
};

const MATCH_TYPE_LABELS: Record<ProTaggerMatchType, string> = {
  league:       "League",
  championship: "Championship",
  friendly:     "Friendly",
  training:     "Training",
};

type TargetRow = {
  metric: MatchTarget["metric"];
  label: (sport: ProTaggerSport) => string;
  unit: string;
  defaultValue: number;
};

const TARGET_ROWS: readonly TargetRow[] = [
  { metric: "shots",                label: () => "Shots per half",                                                unit: "",  defaultValue: 12 },
  { metric: "shootingEfficiency",   label: () => "Shooting %",                                                   unit: "%", defaultValue: 50 },
  { metric: "kickoutWinRate",       label: () => "Restart Share %",                                              unit: "%", defaultValue: 50 },
  { metric: "turnoversWon",         label: () => "Turnovers Won",                                                unit: "",  defaultValue: 10 },
  { metric: "turnoversLost",        label: () => "Turnovers Lost",                                               unit: "",  defaultValue: 10 },
  { metric: "possessionRetention",  label: () => "Possession Retention %",                                       unit: "%", defaultValue: 60 },
  { metric: "wides",                label: () => "Wides",                                                        unit: "",  defaultValue: 8  },
  { metric: "freesWon",             label: () => "Frees Won",                                                    unit: "",  defaultValue: 8  },
  { metric: "freesConceded",        label: () => "Frees Conceded",                                               unit: "",  defaultValue: 8  },
  { metric: "scores",               label: () => "Scores",                                                       unit: "",  defaultValue: 15 },
  { metric: "goals",                label: () => "Goals",                                                        unit: "",  defaultValue: 1  },
  { metric: "points",               label: () => "Points",                                                       unit: "",  defaultValue: 10 },
  { metric: "twoPointers",          label: () => "Two-Pointers",                                                 unit: "",  defaultValue: 2  },
  { metric: "oppShootingEfficiency", label: () => "Opp. Shooting %",                                            unit: "%", defaultValue: 50 },
  { metric: "kickoutsConceded",     label: (s) => (s === "hurling" || s === "camogie" ? "Puckouts Conceded" : "Kickouts Conceded"), unit: "", defaultValue: 8 },
];

export function ProTaggerSetupScreen({ onContinue, scoreKeeper }: Props) {
  const [sport, setSport]             = useState<ProTaggerSport>("gaelic");
  const [homeTeam, setHomeTeam]       = useState("");
  const [awayTeam, setAwayTeam]       = useState("");
  const [venue, setVenue]             = useState("");
  const [matchType, setMatchType]     = useState<ProTaggerMatchType>("league");
  const [halfMins, setHalfMins]       = useState(35);

  // Score Keeper only: team colours and an optional Saved Team (crest).
  const isScoreKeeper = scoreKeeper !== undefined;
  const savedTeams = useMemo(() => (isScoreKeeper ? loadSavedTeams() : []), [isScoreKeeper]);
  const [homeIdentity, setHomeIdentity] = useState<TeamIdentity>({
    primaryColour: DEFAULT_COLOURS.home.primary, secondaryColour: DEFAULT_COLOURS.home.secondary,
  });
  const [awayIdentity, setAwayIdentity] = useState<TeamIdentity>({
    primaryColour: DEFAULT_COLOURS.away.primary, secondaryColour: DEFAULT_COLOURS.away.secondary,
  });

  // Match Targets state
  const [targetsExpanded, setTargetsExpanded] = useState(false);
  const [moreExpanded,    setMoreExpanded]    = useState(false);
  const [targetEnabled,  setTargetEnabled]    = useState<boolean[]>([false, false, false, false, false, false, false, false, false, false, false, false, false, false, false]);
  const [targetValue,    setTargetValue]      = useState<number[]>([12, 50, 50, 10, 10, 60, 8, 8, 8, 15, 1, 10, 2, 50, 8]);
  const [targetDir,      setTargetDir]        = useState<MatchTargetDirection[]>(
    ["atLeast", "atLeast", "atLeast", "atLeast", "atMost", "atLeast", "atMost", "atLeast", "atMost", "atLeast", "atLeast", "atLeast", "atLeast", "atMost", "atMost"],
  );

  const enabledCount = targetEnabled.filter(Boolean).length;

  function handleStart() {
    if (scoreKeeper) {
      scoreKeeper.onStart({
        sport,
        venue:               venue.trim(),
        matchType,
        halfDurationMinutes: halfMins,
        home: { name: homeTeam.trim(), ...homeIdentity },
        away: { name: awayTeam.trim(), ...awayIdentity },
      });
      return;
    }
    if (!onContinue) return;
    const targets = enabledCount > 0
      ? {
          targets: TARGET_ROWS.map((row, i) => ({
            metric:      row.metric,
            targetValue: targetValue[i],
            direction:   targetDir[i],
            enabled:     targetEnabled[i],
          })) as readonly MatchTarget[],
        }
      : undefined;

    onContinue({
      id:                  newSessionId(),
      sport,
      homeTeamName:        homeTeam.trim(),
      awayTeamName:        awayTeam.trim(),
      venue:               venue.trim(),
      matchType,
      // Default 1H attacking direction. The selector now lives on the Squads
      // screen (immediately before Go To Game); this seeds the session default
      // and remains the single source of truth on session.attackDirection.
      attackDirection:     "right",
      halfDurationMinutes: halfMins,
      createdAt:           Date.now(),
      captureGeometry:     CAPTURE_GEOMETRY_VERSION,
      homeSquad:           buildDefaultSquad("HOME"),
      awaySquad:           buildDefaultSquad("AWAY"),
      targets,
    });
  }

  function toggleTarget(i: number) {
    setTargetEnabled((prev) => prev.map((v, idx) => (idx === i ? !v : v)));
  }

  function setDir(i: number, dir: MatchTargetDirection) {
    setTargetDir((prev) => prev.map((v, idx) => (idx === i ? dir : v)));
  }

  function setVal(i: number, raw: string) {
    const n = parseInt(raw, 10);
    if (!Number.isNaN(n) && n >= 0 && n <= 999) {
      setTargetValue((prev) => prev.map((v, idx) => (idx === i ? n : v)));
    }
  }

  return (
    <div style={S.shell}>
      <VisionStadiumBackground variant="training" />
      <div style={S.contentWrap}>
      <div style={S.header}>
        {scoreKeeper && (
          <button onClick={scoreKeeper.onBack} style={S.backBtn}>‹ Back</button>
        )}
        <span style={S.title}>{scoreKeeper ? "Score Keeper" : "Event Stats"}</span>
        <span style={S.badge}>Setup</span>
      </div>

      <div style={S.body}>
        {/* Sport */}
        <span style={S.label}>Sport</span>
        <div style={S.chips}>
          {(["gaelic", "ladies_football", "hurling", "camogie"] as ProTaggerSport[]).map((s) => (
            <button
              key={s}
              onClick={() => setSport(s)}
              style={{ ...S.chip, ...(sport === s ? S.chipOn : {}) }}
            >
              {SPORT_LABELS[s]}
            </button>
          ))}
        </div>

        {/* Teams */}
        <span style={S.label}>Home Team</span>
        <input
          type="text"
          placeholder="e.g. Kilkenny"
          value={homeTeam}
          onChange={(e) => setHomeTeam(e.target.value)}
          autoCapitalize="words"
          style={S.input}
        />
        {scoreKeeper && (
          <ScoreKeeperTeamRow
            side="Home"
            value={homeIdentity}
            savedTeams={savedTeams}
            onChange={setHomeIdentity}
            onPickTeam={(t) => setHomeTeam(t.teamName)}
          />
        )}

        <span style={S.label}>Away Team</span>
        <input
          type="text"
          placeholder="e.g. Tipperary"
          value={awayTeam}
          onChange={(e) => setAwayTeam(e.target.value)}
          autoCapitalize="words"
          style={S.input}
        />
        {scoreKeeper && (
          <ScoreKeeperTeamRow
            side="Away"
            value={awayIdentity}
            savedTeams={savedTeams}
            onChange={setAwayIdentity}
            onPickTeam={(t) => setAwayTeam(t.teamName)}
          />
        )}

        {/* Venue */}
        <span style={S.label}>
          Venue <span style={S.optional}>(optional)</span>
        </span>
        <input
          type="text"
          placeholder="e.g. Croke Park"
          value={venue}
          onChange={(e) => setVenue(e.target.value)}
          style={S.input}
        />

        {/* Match type */}
        <span style={S.label}>Match Type</span>
        <div style={S.chips}>
          {(["league", "championship", "friendly", "training"] as ProTaggerMatchType[]).map((mt) => (
            <button
              key={mt}
              onClick={() => setMatchType(mt)}
              style={{ ...S.chip, ...(matchType === mt ? S.chipOn : {}) }}
            >
              {MATCH_TYPE_LABELS[mt]}
            </button>
          ))}
        </div>

        {/* Half duration */}
        <span style={S.label}>Half Duration</span>
        <div style={S.chips}>
          {(scoreKeeper ? SCORE_KEEPER_HALF_DURATIONS : HALF_DURATIONS).map((d) => (
            <button
              key={d}
              onClick={() => setHalfMins(d)}
              style={{ ...S.chip, ...(halfMins === d ? S.chipOn : {}) }}
            >
              {d} min
            </button>
          ))}
        </div>

        {/* Match Targets — collapsible (Event Stats only) */}
        {!scoreKeeper && (<>
        <button
          onClick={() => setTargetsExpanded((v) => !v)}
          style={S.targetsToggle}
        >
          <span style={S.targetsToggleLabel}>
            MATCH TARGETS
            <span style={S.optional}> optional</span>
          </span>
          <span style={S.targetsBadge}>
            {enabledCount > 0 ? `${enabledCount}/15 set` : "Not set"}
          </span>
          <span style={S.targetsChevron}>{targetsExpanded ? "▲" : "▼"}</span>
        </button>

        {targetsExpanded && (
          <div style={S.targetsPanel}>
            {TARGET_ROWS.slice(0, 6).map((row, i) => (
              <div key={row.metric} style={S.targetRow}>
                <button
                  onClick={() => toggleTarget(i)}
                  style={{ ...S.toggleBtn, ...(targetEnabled[i] ? S.toggleBtnOn : {}) }}
                >
                  {targetEnabled[i] ? "ON" : "OFF"}
                </button>
                <span style={{ ...S.targetLabel, ...(targetEnabled[i] ? {} : S.targetLabelOff) }}>
                  {row.label(sport)}
                </span>
                <button
                  onClick={() => setDir(i, targetDir[i] === "atLeast" ? "atMost" : "atLeast")}
                  style={{ ...S.dirBtn, ...(targetEnabled[i] ? {} : S.dirBtnOff) }}
                  title={targetDir[i] === "atLeast" ? "At least (click to change)" : "At most (click to change)"}
                >
                  {targetDir[i] === "atLeast" ? "≥" : "≤"}
                </button>
                <input
                  type="number"
                  min={0}
                  max={row.unit === "%" ? 100 : 99}
                  value={targetValue[i]}
                  onChange={(e) => setVal(i, e.target.value)}
                  style={{ ...S.targetInput, ...(targetEnabled[i] ? {} : S.targetInputOff) }}
                  disabled={!targetEnabled[i]}
                />
                {row.unit && (
                  <span style={{ ...S.targetUnit, ...(targetEnabled[i] ? {} : S.targetLabelOff) }}>
                    {row.unit}
                  </span>
                )}
              </div>
            ))}
            <button
              onClick={() => setMoreExpanded(v => !v)}
              style={{ ...S.toggleBtn, width: "100%", textAlign: "left", fontSize: 11, color: "#64748b", marginTop: 4 }}
            >
              More Targets {moreExpanded ? "▲" : "▼"}
              {targetEnabled.slice(6).filter(Boolean).length > 0 && (
                <span style={{ marginLeft: 6, color: "#4ade80" }}>
                  ({targetEnabled.slice(6).filter(Boolean).length} set)
                </span>
              )}
            </button>
            {moreExpanded && TARGET_ROWS.slice(6).map((row, j) => {
              const i = j + 6;
              return (
                <div key={row.metric} style={S.targetRow}>
                  <button
                    onClick={() => toggleTarget(i)}
                    style={{ ...S.toggleBtn, ...(targetEnabled[i] ? S.toggleBtnOn : {}) }}
                  >
                    {targetEnabled[i] ? "ON" : "OFF"}
                  </button>
                  <span style={{ ...S.targetLabel, ...(targetEnabled[i] ? {} : S.targetLabelOff) }}>
                    {row.label(sport)}
                  </span>
                  <button
                    onClick={() => setDir(i, targetDir[i] === "atLeast" ? "atMost" : "atLeast")}
                    style={{ ...S.dirBtn, ...(targetEnabled[i] ? {} : S.dirBtnOff) }}
                    title={targetDir[i] === "atLeast" ? "At least (click to change)" : "At most (click to change)"}
                  >
                    {targetDir[i] === "atLeast" ? "≥" : "≤"}
                  </button>
                  <input
                    type="number"
                    min={0}
                    max={row.unit === "%" ? 100 : 99}
                    value={targetValue[i]}
                    onChange={(e) => setVal(i, e.target.value)}
                    style={{ ...S.targetInput, ...(targetEnabled[i] ? {} : S.targetInputOff) }}
                    disabled={!targetEnabled[i]}
                  />
                  {row.unit && (
                    <span style={{ ...S.targetUnit, ...(targetEnabled[i] ? {} : S.targetLabelOff) }}>
                      {row.unit}
                    </span>
                  )}
                </div>
              );
            })}
          </div>
        )}
        </>)}

        <button onClick={handleStart} style={S.startBtn}>
          {scoreKeeper ? "Start Score Keeper" : "Continue → Squads"}
        </button>
      </div>
      </div>
    </div>
  );
}

const S: Record<string, CSSProperties> = {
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
    gap: 8,
    padding: "10px 14px 8px",
    background: "#0a2134",
    borderBottom: "1px solid #17324a",
    flexShrink: 0,
  },
  title: {
    fontWeight: 700,
    fontSize: 15,
    letterSpacing: "-0.3px",
    flex: 1,
  },
  badge: {
    background: "#17324a",
    border: "1px solid #1c3a52",
    borderRadius: 6,
    color: "#7a95ad",
    fontSize: 11,
    fontWeight: 600,
    padding: "3px 8px",
  },
  body: {
    flex: 1,
    overflowY: "auto",
    display: "flex",
    flexDirection: "column",
    gap: 10,
    padding: "16px 16px 48px",
  },
  label: {
    fontSize: 11,
    fontWeight: 600,
    letterSpacing: "0.07em",
    textTransform: "uppercase" as const,
    color: "#7a95ad",
    marginTop: 4,
  },
  optional: {
    fontWeight: 400,
    textTransform: "none" as const,
    letterSpacing: 0,
    color: "#5e7a8a",
  },
  input: {
    background: "#0a2134",
    border: "1px solid #1c3a52",
    borderRadius: 8,
    color: "#dce8f4",
    fontSize: 14,
    padding: "10px 12px",
    outline: "none",
    fontFamily: "inherit",
    width: "100%",
    boxSizing: "border-box" as const,
  },
  chips: {
    display: "flex",
    flexWrap: "wrap" as const,
    gap: 7,
  },
  chip: {
    background: "#17324a",
    border: "1px solid #1c3a52",
    borderRadius: 8,
    color: "#7a95ad",
    fontSize: 13,
    fontWeight: 600,
    padding: "8px 13px",
    cursor: "pointer",
    outline: "none",
    whiteSpace: "nowrap" as const,
  },
  chipOn: {
    background: "#238636",
    borderColor: "#2ea043",
    color: "#ffffff",
  },
  // Match Targets section
  targetsToggle: {
    display: "flex",
    alignItems: "center",
    gap: 8,
    background: "#0a2134",
    border: "1px solid #1c3a52",
    borderRadius: 8,
    color: "#7a95ad",
    fontSize: 11,
    fontWeight: 600,
    letterSpacing: "0.06em",
    padding: "10px 12px",
    cursor: "pointer",
    outline: "none",
    width: "100%",
    textAlign: "left" as const,
    marginTop: 6,
  },
  targetsToggleLabel: {
    flex: 1,
    textTransform: "uppercase" as const,
  },
  targetsBadge: {
    background: "#17324a",
    border: "1px solid #1c3a52",
    borderRadius: 5,
    color: "#7a95ad",
    fontSize: 10,
    fontWeight: 600,
    padding: "2px 7px",
  },
  targetsChevron: {
    fontSize: 9,
    color: "#5e7a8a",
  },
  targetsPanel: {
    display: "flex",
    flexDirection: "column",
    gap: 8,
    background: "#050c14",
    border: "1px solid #17324a",
    borderRadius: 8,
    padding: "12px 10px",
  },
  targetRow: {
    display: "flex",
    alignItems: "center",
    gap: 8,
  },
  toggleBtn: {
    background: "#17324a",
    border: "1px solid #1c3a52",
    borderRadius: 6,
    color: "#5e7a8a",
    fontSize: 10,
    fontWeight: 700,
    padding: "4px 8px",
    cursor: "pointer",
    outline: "none",
    minWidth: 38,
    textAlign: "center" as const,
    letterSpacing: "0.05em",
  },
  toggleBtnOn: {
    background: "#1a3a1e",
    borderColor: "#2ea043",
    color: "#4ade80",
  },
  targetLabel: {
    flex: 1,
    fontSize: 13,
    color: "#dce8f4",
  },
  targetLabelOff: {
    color: "#7a95ad",
  },
  dirBtn: {
    background: "#17324a",
    border: "1px solid #1c3a52",
    borderRadius: 6,
    color: "#7a95ad",
    fontSize: 16,
    fontWeight: 600,
    padding: "2px 10px",
    cursor: "pointer",
    outline: "none",
    minWidth: 34,
    textAlign: "center" as const,
  },
  dirBtnOff: {
    color: "#4a6070",
    borderColor: "#17324a",
  },
  targetInput: {
    background: "#0a2134",
    border: "1px solid #1c3a52",
    borderRadius: 6,
    color: "#dce8f4",
    fontSize: 14,
    fontWeight: 600,
    padding: "5px 8px",
    outline: "none",
    fontFamily: "inherit",
    width: 58,
    textAlign: "right" as const,
  },
  targetInputOff: {
    color: "#4a6070",
    borderColor: "#17324a",
  },
  targetUnit: {
    fontSize: 13,
    color: "#7a95ad",
    minWidth: 14,
  },
  backBtn: {
    background: "transparent",
    border: "none",
    color: "#79c0ff",
    fontSize: 14,
    fontWeight: 600,
    padding: "4px 6px 4px 0",
    cursor: "pointer",
  },
  startBtn: {
    background: "#238636",
    border: "1px solid #2ea043",
    borderRadius: 10,
    color: "#ffffff",
    fontSize: 16,
    fontWeight: 700,
    padding: "16px",
    width: "100%",
    cursor: "pointer",
    marginTop: 8,
    outline: "none",
    letterSpacing: "-0.2px",
  },
};
