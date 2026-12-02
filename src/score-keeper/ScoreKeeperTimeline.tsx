/**
 * ScoreKeeperTimeline.tsx
 *
 * In-app Match Timeline for a Score Keeper match: every recorded event by
 * half, with its match time, team, outcome and the running score after it,
 * plus half-time / full-time score summaries. Read-only; built from the
 * stored events by score-keeper-timeline.ts.
 */

import { useState } from "react";
import type { CSSProperties } from "react";
import { fmtGP } from "../pro-tagger/pro-tagger-score";
import { DEFAULT_COLOURS, normaliseHex } from "../pro-tagger/dashboard/htFtDashboardView";
import { buildMatchTimeline, type TimelineFilter, type TimelineSummary } from "./score-keeper-timeline";
import type { ScoreKeeperMatch } from "./score-keeper-storage";
import { teamName } from "./scoreKeeperGraphic";

type Props = {
  match: ScoreKeeperMatch;
  onClose: () => void;
};

export function ScoreKeeperTimeline({ match, onClose }: Props) {
  const [filter, setFilter] = useState<TimelineFilter>("ALL");
  const timeline = buildMatchTimeline(match, filter);
  const homeName = teamName(match.home, "Home");
  const awayName = teamName(match.away, "Away");
  const colour = {
    FOR: normaliseHex(match.home.primaryColour, DEFAULT_COLOURS.home.primary),
    OPP: normaliseHex(match.away.primaryColour, DEFAULT_COLOURS.away.primary),
  };
  const nameOf = (side: "FOR" | "OPP") => (side === "FOR" ? homeName : awayName);
  const { current } = timeline;

  const summaryRow = (s: TimelineSummary) => (
    <div style={S.summary}>
      <span style={S.summaryLabel}>{s.label}</span>
      <span style={S.summaryText}>
        {homeName} {fmtGP(s.home.goals, s.home.points)} ({s.home.total}) · {awayName} {fmtGP(s.away.goals, s.away.points)} ({s.away.total})
      </span>
    </div>
  );

  return (
    <div style={S.overlay} role="dialog" aria-modal="true" aria-label="Match Timeline">
      <div style={S.header}>
        <button style={S.backBtn} onClick={onClose}>← Back</button>
        <span style={S.title}>Match Timeline</span>
        <span style={{ width: 72 }} />
      </div>

      <div style={S.scoreline}>
        <div style={S.team}>
          <span style={S.teamName}><i style={{ ...S.dot, background: colour.FOR }} />{homeName}</span>
          <span style={S.bigScore}>{fmtGP(current.home.goals, current.home.points)}</span>
          <span style={S.total}>({current.home.total})</span>
        </div>
        <span style={S.stage}>{current.label === "Full-time" ? "FT" : "v"}</span>
        <div style={{ ...S.team, alignItems: "flex-end", textAlign: "right" }}>
          <span style={S.teamName}>{awayName}<i style={{ ...S.dot, background: colour.OPP }} /></span>
          <span style={S.bigScore}>{fmtGP(current.away.goals, current.away.points)}</span>
          <span style={S.total}>({current.away.total})</span>
        </div>
      </div>

      <div style={S.filters} role="group" aria-label="Timeline filter">
        {(["ALL", "SCORES"] as const).map((f) => (
          <button
            key={f}
            onClick={() => setFilter(f)}
            aria-pressed={filter === f}
            style={{ ...S.chip, ...(filter === f ? S.chipOn : {}) }}
          >
            {f === "ALL" ? "All Events" : "Scores Only"}
          </button>
        ))}
      </div>

      <div style={S.body}>
        {timeline.halves.map((h) => (
          <section key={h.half} style={S.section} aria-label={h.title}>
            <span style={S.sectionTitle}>{h.title}</span>
            {h.rows.length === 0 && (
              <span style={S.empty}>{filter === "SCORES" ? "No scores" : "No events recorded"}</span>
            )}
            {h.rows.map((r) => (
              <div key={r.id} style={{ ...S.row, ...(r.isScore ? {} : S.rowMuted) }}>
                <span style={S.time}>{r.time}</span>
                <span style={S.who}>
                  <i style={{ ...S.dot, background: colour[r.teamSide] }} />
                  <span style={S.whoName}>{nameOf(r.teamSide)}</span>
                </span>
                <span style={{ ...S.outcome, ...(r.isScore ? S.outcomeScore : {}) }}>{r.outcome}</span>
                <span style={S.running}>{r.runningScore}</span>
              </div>
            ))}
            {h.summary && summaryRow(h.summary)}
          </section>
        ))}
      </div>
    </div>
  );
}

const S: Record<string, CSSProperties> = {
  overlay: {
    position: "fixed", inset: 0, zIndex: 1000, background: "#060b16", color: "#dce8f4", display: "flex",
    flexDirection: "column", fontFamily: "'Inter', 'Helvetica Neue', system-ui, sans-serif",
  },
  header: {
    display: "flex", alignItems: "center", justifyContent: "space-between", padding: "12px 14px",
    borderBottom: "1px solid #17324a", flexShrink: 0,
  },
  backBtn: {
    background: "transparent", border: "1px solid #1c3a52", borderRadius: 8, color: "#dce8f4", fontSize: 14,
    fontWeight: 600, padding: "8px 12px", minHeight: 40, cursor: "pointer",
  },
  title: { fontSize: 16, fontWeight: 700 },
  scoreline: { display: "grid", gridTemplateColumns: "1fr auto 1fr", alignItems: "center", gap: 6, padding: "10px 16px 4px", flexShrink: 0 },
  team: { display: "flex", flexDirection: "column", minWidth: 0 },
  teamName: { fontSize: 13, fontWeight: 700, display: "flex", alignItems: "center", gap: 6, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" },
  bigScore: { fontSize: 30, fontWeight: 800, lineHeight: 1.05, fontVariantNumeric: "tabular-nums" },
  total: { fontSize: 13, color: "#7a95ad", fontWeight: 600 },
  stage: { color: "#64748b", fontWeight: 800, fontSize: 13 },
  dot: { width: 10, height: 10, borderRadius: "50%", flexShrink: 0, display: "inline-block", border: "1px solid rgba(255,255,255,0.5)" },
  filters: { display: "flex", gap: 8, padding: "8px 16px 10px", borderBottom: "1px solid #17324a", flexShrink: 0 },
  chip: {
    background: "#17324a", border: "1px solid #1c3a52", borderRadius: 8, color: "#7a95ad", fontSize: 13,
    fontWeight: 600, padding: "8px 13px", cursor: "pointer",
  },
  chipOn: { background: "#238636", borderColor: "#2ea043", color: "#ffffff" },
  body: { flex: 1, overflowY: "auto", padding: "6px 12px calc(24px + env(safe-area-inset-bottom, 0px))", display: "flex", flexDirection: "column", gap: 14 },
  section: { display: "flex", flexDirection: "column", gap: 2 },
  sectionTitle: { fontSize: 11, fontWeight: 700, letterSpacing: "0.08em", textTransform: "uppercase", color: "#7a95ad", padding: "8px 4px 4px" },
  empty: { fontSize: 13, color: "#64748b", padding: "6px 4px" },
  row: {
    display: "grid", gridTemplateColumns: "44px minmax(0,1fr) auto 76px", alignItems: "center", gap: 8,
    padding: "8px 6px", borderBottom: "1px solid rgba(23,50,74,0.6)", fontSize: 13,
  },
  rowMuted: { color: "#7a95ad" },
  time: { fontVariantNumeric: "tabular-nums", color: "#9cc3e6", fontWeight: 600 },
  who: { display: "flex", alignItems: "center", gap: 6, minWidth: 0 },
  whoName: { whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis", fontWeight: 600 },
  outcome: { fontWeight: 600, whiteSpace: "nowrap" },
  outcomeScore: { color: "#ffffff", fontWeight: 800 },
  running: { textAlign: "right", fontVariantNumeric: "tabular-nums", fontWeight: 700, color: "#dce8f4", whiteSpace: "nowrap" },
  summary: {
    display: "flex", flexDirection: "column", gap: 2, margin: "6px 0 0", padding: "8px 10px", borderRadius: 10,
    background: "rgba(10,33,52,0.9)", border: "1px solid #1c3a52",
  },
  summaryLabel: { fontSize: 11, fontWeight: 800, letterSpacing: "0.06em", textTransform: "uppercase", color: "#fbbf24" },
  summaryText: { fontSize: 13, fontWeight: 700, fontVariantNumeric: "tabular-nums" },
};
