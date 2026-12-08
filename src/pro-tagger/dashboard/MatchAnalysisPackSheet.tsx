/**
 * MatchAnalysisPackSheet.tsx — the Match Analysis Pack panel, shown inside the Match Analysis viewer
 * (not a separate viewer). It states plainly what the pack is, how far preparation has got, which
 * graphics failed, and never presents an incomplete pack as complete.
 */
import type { CSSProperties } from "react";
import { packCounts, packSize } from "./matchAnalysisPack";
import type { PackNotice, PackRun } from "./useMatchAnalysisPack";
import type { DashboardPeriod } from "./htFtDashboardView";

type Props = {
  scope: DashboardPeriod;
  run: PackRun | null;
  notice: PackNotice;
  alreadyPrepared: number;
  canShareMany: boolean;
  onPrepare: () => void;
  onCancel: () => void;
  onShare: (opts?: { smallGroups?: boolean }) => void;
  onDownloadAll: () => void;
  onSaveOne: (file: File) => void;
  onClose: () => void;
};

const scopeWord = (s: DashboardPeriod) => (s === "HT" ? "Half-Time" : "Full-Time");

export function MatchAnalysisPackSheet(p: Props) {
  const mine = p.run && p.run.scope === p.scope ? p.run : null;
  const shown = mine ?? (p.run && p.run.phase === "preparing" ? p.run : null);
  const total = shown ? shown.entries.length : packSize(p.scope);
  const counts = shown ? packCounts(shown.entries) : { ready: 0, failed: 0, total };
  const working = shown?.entries.find((e) => e.status === "working");
  const failed = shown?.entries.filter((e) => e.status === "failed") ?? [];
  const phase = shown?.phase;
  const runScope = shown?.scope ?? p.scope;

  return (
    <div style={S.backdrop} role="dialog" aria-modal="true" aria-label="Match Analysis Pack">
      <div style={S.sheet}>
        <div style={S.head}>
          <span style={S.title}>Match Analysis Pack · {scopeWord(runScope)}</span>
          <button style={S.x} onClick={p.onClose} disabled={phase === "preparing"} aria-label="Close">✕</button>
        </div>

        {!shown && (
          <>
            <p style={S.text}>{total} images for {scopeWord(p.scope)}: Dashboard, both teams' Scoring and Turnover Maps, Kickout/Puckout Analysis for each half, and the four Outcomes graphics.</p>
            <p style={S.sub}>{p.alreadyPrepared > 0 ? `${p.alreadyPrepared} already prepared and will be reused. ` : ""}Images are created one at a time, only now.</p>
            <button style={S.primary} onClick={p.onPrepare}>Prepare {total} images</button>
          </>
        )}

        {shown && phase === "preparing" && (
          <>
            <p style={S.text}>
              {shown.cancelling ? "Cancelling after this image…" : `Preparing ${Math.min(counts.ready + 1, counts.total)} of ${counts.total}`}
              {working ? ` · ${working.item.label}` : ""}
            </p>
            <div style={S.track} aria-hidden="true"><div style={{ ...S.fill, width: `${(counts.ready / counts.total) * 100}%` }} /></div>
            <button style={S.secondary} onClick={p.onCancel} disabled={shown.cancelling}>Cancel</button>
          </>
        )}

        {shown && phase === "ready" && (
          <>
            <p style={S.text}>{counts.ready} of {counts.total} images ready{shown.totalMs !== null ? "" : ""}.</p>
            {p.canShareMany ? (
              <button style={S.primary} onClick={() => p.onShare()}>
                {shown.groups && shown.groups.length > 1 ? `Share group ${shown.groupIdx + 1} of ${shown.groups.length}` : `Share ${counts.ready} images`}
              </button>
            ) : (
              <button style={S.primary} onClick={p.onDownloadAll}>Download all {counts.ready} images</button>
            )}
            {p.canShareMany && (
              <div style={S.row}>
                <button style={S.secondary} onClick={() => p.onShare({ smallGroups: true })}>Share in groups of 5</button>
                <button style={S.secondary} onClick={p.onDownloadAll}>Download all</button>
              </div>
            )}
          </>
        )}

        {shown && phase === "incomplete" && (
          <>
            <p style={S.warn}>Incomplete pack: {counts.ready} of {counts.total} ready, {counts.failed} failed.</p>
            <ul style={S.ul}>{failed.map((f) => <li key={f.key}>{f.item.label}{f.error ? ` — ${f.error}` : ""}</li>)}</ul>
            <button style={S.primary} onClick={p.onPrepare}>Retry {counts.failed} failed</button>
            {counts.ready > 0 && (
              <button style={S.secondary} onClick={() => p.onShare()}>Share the {counts.ready} ready images (incomplete pack)</button>
            )}
          </>
        )}

        {shown && phase === "cancelled" && (
          <>
            <p style={S.warn}>Cancelled: {counts.ready} of {counts.total} ready. This is not a complete pack.</p>
            <button style={S.primary} onClick={p.onPrepare}>Prepare the remaining {counts.total - counts.ready}</button>
          </>
        )}

        {p.notice && <p style={p.notice.kind === "error" ? S.warn : S.sub} role="status">{p.notice.text}</p>}

        {shown && phase !== "preparing" && counts.ready > 0 && (
          <div style={S.list}>
            <div style={S.sub}>Save any image on its own:</div>
            {shown.entries.filter((e) => e.status === "ready" && e.file).map((e) => (
              <div key={e.key} style={S.item}>
                <span style={S.itemLabel}>{e.item.label}</span>
                <button style={S.save} onClick={() => p.onSaveOne(e.file as File)}>Save</button>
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
  primary: { minHeight: 52, borderRadius: 12, border: "none", background: "#2ea043", color: "#fff", fontSize: 16, fontWeight: 700 },
  secondary: { minHeight: 44, borderRadius: 12, border: "1px solid #2a4a66", background: "transparent", color: "#dce8f4", fontSize: 14, fontWeight: 700, flex: 1 },
  row: { display: "flex", gap: 8 },
  list: { display: "flex", flexDirection: "column", gap: 4 },
  item: { display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8, minHeight: 40 },
  itemLabel: { color: "#cbd5e1", fontSize: 13, flex: 1, minWidth: 0 },
  save: { background: "transparent", border: "1px solid #2a4a66", borderRadius: 8, color: "#dce8f4", fontSize: 13, fontWeight: 700, minHeight: 36, padding: "0 12px" },
};
