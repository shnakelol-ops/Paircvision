/**
 * MatchAnalysisPackSheet.tsx — the Share Analysis Pack panel, shown inside the Match Analysis viewer (not a
 * separate viewer). Two clear choices (Match Analysis, Match Outcomes) plus Download All Graphics. It states what
 * is ready, names anything that failed, and never presents an incomplete bundle as complete.
 */
import type { CSSProperties } from "react";
import { MAX_NATIVE_SHARE_FILES } from "../../features/shared/multiImageShare";
import { packCounts, packSize, type PackBundle } from "./matchAnalysisPack";
import type { PlayerGroupId } from "../../player-analysis/playerAnalysisModel";
import type { PackNotice, PackRun } from "./useMatchAnalysisPack";
import type { DashboardPeriod } from "./htFtDashboardView";

type Props = {
  scope: DashboardPeriod;
  run: PackRun | null;
  notice: PackNotice;
  shareFallback: boolean;
  failedDownloads: File[];
  canShareMany: boolean;
  /** Player Analysis bundle: how many graphics it would generate for the selected team (absent = not offered), and for whom. */
  playerCount?: number;
  playerSide?: "FOR" | "OPP";
  playerTeamName?: string;
  /** The selected positional group and its display name (e.g. "Forwards"): the bundle is that group's cards only. */
  playerGroup?: PlayerGroupId;
  playerGroupName?: string;
  onPrepare: (bundle: PackBundle) => void;
  onCancel: () => void;
  onBack: () => void;
  onShare: () => void;
  onDownloadAll: () => void;
  onSaveOne: (file: File) => void;
  onClose: () => void;
};

const scopeWord = (s: DashboardPeriod) => (s === "HT" ? "Half-Time" : "Full-Time");
const bundleName = (b: PackBundle) => (b === "analysis" ? "Match Analysis" : b === "outcomes" ? "Match Outcomes" : b === "players" ? "Player Cards" : "All Graphics");

export function MatchAnalysisPackSheet(p: Props) {
  const run = p.run && p.run.scope === p.scope && (p.run.bundle !== "players" || (p.run.side === p.playerSide && p.run.group === p.playerGroup)) ? p.run : null;
  const phase = run?.phase;
  const counts = run ? packCounts(run.entries) : null;
  const working = run?.entries.find((e) => e.status === "working");
  const failed = run?.entries.filter((e) => e.status === "failed") ?? [];
  const n = (b: Exclude<PackBundle, "players">) => packSize(p.scope, b);
  const nativeOk = p.canShareMany && counts !== null && counts.ready <= MAX_NATIVE_SHARE_FILES && run?.bundle !== "all";

  return (
    <div style={S.backdrop} role="dialog" aria-modal="true" aria-label="Analysis Pack">
      <div style={S.sheet}>
        <div style={S.head}>
          <span style={S.title}>Analysis Pack · {scopeWord(p.scope)}</span>
          <button style={S.x} onClick={p.onClose} disabled={phase === "preparing"} aria-label="Close">✕</button>
        </div>

        {!run && (
          <>
            <button style={S.choice} onClick={() => p.onPrepare("analysis")}>
              <span style={S.choiceTitle}>Share Match Analysis</span>
              <span style={S.choiceSub}>{n("analysis")} graphics · {scopeWord(p.scope)}</span>
            </button>
            <button style={S.choice} onClick={() => p.onPrepare("outcomes")}>
              <span style={S.choiceTitle}>Share Match Outcomes</span>
              <span style={S.choiceSub}>{n("outcomes")} graphics · {scopeWord(p.scope)}</span>
            </button>
            {p.playerCount != null && p.playerCount > 0 && (
              <button style={S.choice} onClick={() => p.onPrepare("players")}>
                <span style={S.choiceTitle}>Share {p.playerGroupName ?? "Player"} Cards</span>
                <span style={S.choiceSub}>{p.playerCount} {p.playerCount === 1 ? "graphic" : "graphics"} · {p.playerTeamName ? `${p.playerTeamName} · ` : ""}{scopeWord(p.scope)}</span>
              </button>
            )}
            <button style={S.secondary} onClick={() => p.onPrepare("all")}>Download All Graphics ({n("all")})</button>
            <p style={S.sub}>Images are created one at a time, only when you choose. Ones you've already viewed are reused.</p>
          </>
        )}

        {run && phase === "preparing" && counts && (
          <>
            <p style={S.text}>
              {run.cancelling ? "Cancelling after this image…" : `Preparing ${bundleName(run.bundle)}: ${Math.min(counts.ready + 1, counts.total)} of ${counts.total}`}
              {working ? ` · ${working.item.label}` : ""}
            </p>
            <div style={S.track} aria-hidden="true"><div style={{ ...S.fill, width: `${(counts.ready / counts.total) * 100}%` }} /></div>
            <button style={S.secondary} onClick={p.onCancel} disabled={run.cancelling}>Cancel</button>
          </>
        )}

        {run && phase === "ready" && counts && (
          <>
            <p style={S.text}>{bundleName(run.bundle)} · {counts.ready} graphics ready · {scopeWord(run.scope)}</p>
            {nativeOk ? (
              <button style={S.primary} onClick={() => p.onShare()}>Share {counts.ready} images</button>
            ) : (
              <button style={S.primary} onClick={p.onDownloadAll}>Download {counts.ready} graphics</button>
            )}
            {nativeOk && p.shareFallback && (
              <button style={S.secondary} onClick={p.onDownloadAll}>Download these {counts.ready} graphics</button>
            )}
            <button style={S.link} onClick={p.onBack}>Choose another pack</button>
          </>
        )}

        {run && phase === "incomplete" && counts && (
          <>
            <p style={S.warn}>Incomplete: {counts.ready} of {counts.total} ready, {counts.failed} failed.</p>
            <ul style={S.ul}>{failed.map((f) => <li key={f.key}>{f.item.label}{f.error ? ` — ${f.error}` : ""}</li>)}</ul>
            <button style={S.primary} onClick={() => p.onPrepare(run.bundle)}>Retry {counts.failed} failed</button>
            <button style={S.link} onClick={p.onBack}>Choose another pack</button>
          </>
        )}

        {run && phase === "cancelled" && counts && (
          <>
            <p style={S.warn}>Cancelled: {counts.ready} of {counts.total} ready. This is not a complete pack.</p>
            <button style={S.primary} onClick={() => p.onPrepare(run.bundle)}>Prepare the remaining {counts.total - counts.ready}</button>
            <button style={S.link} onClick={p.onBack}>Choose another pack</button>
          </>
        )}

        {p.notice && <p style={p.notice.kind === "error" ? S.warn : S.sub} role="status">{p.notice.text}</p>}

        {p.failedDownloads.length > 0 && (
          <div style={S.list}>
            {p.failedDownloads.map((f) => (
              <div key={f.name} style={S.item}>
                <span style={S.itemLabel}>{f.name}</span>
                <button style={S.save} onClick={() => p.onSaveOne(f)}>Save</button>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

const S: Record<string, CSSProperties> = {
  backdrop: { position: "fixed", inset: 0, zIndex: 1100, background: "rgba(2,6,14,0.72)", display: "flex", alignItems: "flex-end" },
  sheet: { width: "100%", maxHeight: "86%", overflowY: "auto", background: "#0d1a2b", borderTop: "1px solid #2a4a66", borderRadius: "16px 16px 0 0", padding: "14px 14px calc(14px + env(safe-area-inset-bottom, 0px))", display: "flex", flexDirection: "column", gap: 10 },
  head: { display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8 },
  title: { color: "#dce8f4", fontSize: 16, fontWeight: 800 },
  x: { background: "transparent", border: "1px solid #1c3a52", borderRadius: 8, color: "#dce8f4", minHeight: 40, minWidth: 40, fontSize: 16 },
  text: { color: "#dce8f4", fontSize: 15, fontWeight: 600, margin: 0 },
  sub: { color: "#8aa4bc", fontSize: 13, margin: 0 },
  warn: { color: "#fbbf24", fontSize: 14, fontWeight: 700, margin: 0 },
  ul: { color: "#cbd5e1", fontSize: 13, margin: 0, paddingLeft: 18 },
  track: { height: 8, borderRadius: 4, background: "#17324a", overflow: "hidden" },
  fill: { height: "100%", background: "#2ea043" },
  choice: { minHeight: 64, borderRadius: 12, border: "none", background: "#2ea043", color: "#fff", display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", gap: 2, padding: "8px 12px" },
  choiceTitle: { fontSize: 17, fontWeight: 800 },
  choiceSub: { fontSize: 13, fontWeight: 600, opacity: 0.9 },
  primary: { minHeight: 52, borderRadius: 12, border: "none", background: "#2ea043", color: "#fff", fontSize: 16, fontWeight: 700 },
  secondary: { minHeight: 44, borderRadius: 12, border: "1px solid #2a4a66", background: "transparent", color: "#dce8f4", fontSize: 14, fontWeight: 700 },
  link: { background: "transparent", border: "none", color: "#8aa4bc", fontSize: 13, fontWeight: 700, minHeight: 40, textDecoration: "underline" },
  list: { display: "flex", flexDirection: "column", gap: 4 },
  item: { display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8, minHeight: 40 },
  itemLabel: { color: "#cbd5e1", fontSize: 13, flex: 1, minWidth: 0 },
  save: { background: "transparent", border: "1px solid #2a4a66", borderRadius: 8, color: "#dce8f4", fontSize: 13, fontWeight: 700, minHeight: 36, padding: "0 12px" },
};
