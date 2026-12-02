/**
 * ScoreKeeperTeamRow.tsx
 *
 * Score Keeper's compact team identity row, shown under each team name on the
 * simplified setup screen: pick an existing Saved Team (its name, colours and
 * club crest), and/or set two team colours. Reads Saved Teams only — never
 * writes them — and never creates crests (crest upload stays in Event Stats
 * Saved Teams).
 */

import type { ChangeEvent, CSSProperties } from "react";
import { CrestThumb } from "../pro-tagger/crest/CrestThumb";
import type { SavedTeam } from "../pro-tagger/pro-tagger-team-storage";

export type TeamIdentity = {
  primaryColour: string;
  secondaryColour: string;
  savedTeamId?: string;
};

type Props = {
  side: "Home" | "Away";
  value: TeamIdentity;
  savedTeams: readonly SavedTeam[];
  onChange: (next: TeamIdentity) => void;
  /** A saved club was picked: the caller also fills the team name. */
  onPickTeam: (team: SavedTeam) => void;
};

export function ScoreKeeperTeamRow({ side, value, savedTeams, onChange, onPickTeam }: Props) {
  function pick(e: ChangeEvent<HTMLSelectElement>) {
    const team = savedTeams.find((t) => t.id === e.target.value);
    if (!team) {
      onChange({ ...value, savedTeamId: undefined });
      return;
    }
    onChange({ primaryColour: team.primaryColour, secondaryColour: team.secondaryColour, savedTeamId: team.id });
    onPickTeam(team);
  }

  const dot = <span style={{ ...S.dot, background: value.primaryColour, borderColor: value.secondaryColour }} />;
  const picked = savedTeams.find((t) => t.id === value.savedTeamId);

  return (
    <div style={S.row}>
      <span style={S.badge}>
        {picked ? <CrestThumb teamId={picked.id} teamName={picked.teamName} fallback={dot} size={28} /> : dot}
      </span>
      {savedTeams.length > 0 && (
        <select
          aria-label={`${side} saved club`}
          value={value.savedTeamId ?? ""}
          onChange={pick}
          style={S.select}
        >
          <option value="">Saved club…</option>
          {savedTeams.map((t) => (
            <option key={t.id} value={t.id}>{t.teamName || "Unnamed team"}</option>
          ))}
        </select>
      )}
      <span style={S.colours}>
        {(["primaryColour", "secondaryColour"] as const).map((k) => (
          <input
            key={k}
            type="color"
            aria-label={`${side} ${k === "primaryColour" ? "primary" : "secondary"} colour`}
            value={value[k]}
            onChange={(e) => onChange({ ...value, [k]: e.target.value })}
            style={{ ...S.colourInput, background: value[k] }}
          />
        ))}
      </span>
    </div>
  );
}

const S: Record<string, CSSProperties> = {
  row: { display: "flex", alignItems: "center", gap: 8, marginTop: -2 },
  badge: { width: 30, height: 30, display: "grid", placeItems: "center", flexShrink: 0 },
  dot: { width: 22, height: 22, borderRadius: "50%", border: "3px solid", boxSizing: "border-box", display: "block" },
  select: {
    flex: 1,
    minWidth: 0,
    background: "#0a2134",
    border: "1px solid #1c3a52",
    borderRadius: 8,
    color: "#9cc3e6",
    fontSize: 13,
    padding: "8px 8px",
    fontFamily: "inherit",
  },
  colours: { display: "flex", gap: 6, marginLeft: "auto", flexShrink: 0 },
  colourInput: {
    width: 36,
    height: 30,
    borderRadius: 6,
    border: "1px solid #1c3a52",
    cursor: "pointer",
    padding: 0,
    WebkitAppearance: "none",
  } as CSSProperties,
};
