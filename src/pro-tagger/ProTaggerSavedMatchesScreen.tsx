import { useState, useCallback } from "react";
import type { CSSProperties } from "react";
import VisionStadiumBackground from "../components/VisionStadiumBackground";
import {
  isImportedCopy,
  deleteProTaggerMatchResult,
  isStorageNearlyFull,
  readProTaggerMatches,
  readProTaggerStoreStatus,
  saveFailureText,
} from "./pro-tagger-storage";
import type { ProTaggerSavedMatch } from "./pro-tagger-storage";
import {
  coordinateCaptureDates,
  findPreRepairCopy,
  isCoordinateRepairApplied,
  repairEligibility,
  repairProTaggerMatchById,
  restoreProTaggerMatchById,
} from "./pro-tagger-coordinate-repair";
import { ConfirmSheet } from "../components/ConfirmSheet";

function repairMessage(m: ProTaggerSavedMatch): string {
  return (
    `${m.homeTeamName} v ${m.awayTeamName} was captured while the pitch could mirror taps from one ` +
    "sideline to the other. The date does not prove it did: check the Event Map in Review first. " +
    `Repair flips the sideline position of every event in this match (${m.events.length}). A safety copy is saved first.`
  );
}

function restoreMessage(m: ProTaggerSavedMatch): string {
  return (
    `Put the event positions of ${m.homeTeamName} v ${m.awayTeamName} back to where they were before ` +
    "the repair. Events logged since the repair are not moved."
  );
}

// Extra line on a card whose repair state the coach needs to know about.
function repairNote(m: ProTaggerSavedMatch): string | null {
  if (isCoordinateRepairApplied(m)) {
    if (coordinateCaptureDates(m) === "in-range") return null;
    const check = "Repaired, but not captured wholly within the pitch fault dates. Check the Event Map.";
    return findPreRepairCopy(m) ? check : `${check} No safety copy on this device, so it cannot be undone.`;
  }
  return repairEligibility(m) === "mixed"
    ? "Location repair not offered: events were logged both before and after the pitch fix."
    : null;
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

// Narrow phones (≤ 320 px): there is no room for the match text beside the action
// column, so the card stacks and the actions sit in a row below the match info.
// Wider screens keep the inline-style layout below untouched. !important is
// needed only because the base layout is inline.
export const SAVED_MATCH_NARROW_MAX_PX = 320;
const RESPONSIVE_CSS = `
@media (max-width: ${SAVED_MATCH_NARROW_MAX_PX}px) {
  .ptsm-card { flex-direction: column !important; }
  .ptsm-actions {
    flex-direction: row !important;
    flex-wrap: wrap !important;
    justify-content: stretch !important;
    border-left: none !important;
    border-top: 1px solid #17324a !important;
  }
  .ptsm-actions > * { flex: 1 1 auto !important; }
}`;

interface Props {
  onOpen:   (match: ProTaggerSavedMatch) => void;
  onReview: (match: ProTaggerSavedMatch) => void;
  onBack:   () => void;
}

// Shown under the header when saved matches need the coach's attention.
function storageNotice(): string | null {
  if (readProTaggerStoreStatus() === "unreadable") {
    return "Saved matches can't be read. Nothing has been overwritten — use Settings → Backup to export them.";
  }
  if (isStorageNearlyFull()) return "Storage nearly full — back up and delete old matches.";
  return null;
}

export function ProTaggerSavedMatchesScreen({ onOpen, onReview, onBack }: Props) {
  const [matches, setMatches]           = useState<ProTaggerSavedMatch[]>(() => readProTaggerMatches());
  const [notice, setNotice]             = useState<string | null>(() => storageNotice());
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  const handleDelete = useCallback((id: string) => {
    const removed = deleteProTaggerMatchResult(id);
    if (removed.reason === "unreadable" || removed.reason === "full" || removed.reason === "unavailable") {
      window.alert(`Match not deleted. ${saveFailureText(removed.reason)}`);
    }
    setMatches(readProTaggerMatches());
    setNotice(storageNotice());
    setConfirmDeleteId(null);
  }, []);

  const [pending, setPending] = useState<{ kind: "repair" | "restore"; match: ProTaggerSavedMatch } | null>(null);

  const refresh = useCallback(() => {
    setMatches(readProTaggerMatches());
    setNotice(storageNotice());
  }, []);

  const handleRepair = useCallback((id: string) => {
    const result = repairProTaggerMatchById(id);
    refresh();
    if (result.ok) return;
    // Known baseline type error on the next line (no narrowing without strict mode).
    if (result.reason === "already-repaired") {
      window.alert("This match has already been repaired — it cannot be repaired twice.");
    } else if ("saveFailure" in result) {
      window.alert(`Repair not saved. The match is unchanged. ${saveFailureText(result.saveFailure ?? "unavailable")}`);
    } else {
      window.alert("Repair not done. A safety copy could not be saved or the match is not eligible, so it is unchanged.");
    }
  }, [refresh]);

  const handleRestore = useCallback((id: string) => {
    const result = restoreProTaggerMatchById(id);
    refresh();
    if (result.ok) return;
    if ("saveFailure" in result) {
      window.alert(`Undo not saved. The match is unchanged. ${saveFailureText(result.saveFailure ?? "unavailable")}`);
    } else {
      window.alert("Undo not done. The original positions could not be confirmed or protected, so the match is unchanged.");
    }
  }, [refresh]);

  const applyPending = useCallback(() => {
    if (!pending) return;
    setPending(null);
    (pending.kind === "repair" ? handleRepair : handleRestore)(pending.match.id);
  }, [pending, handleRepair, handleRestore]);

  return (
    <div style={S.shell}>
      <style>{RESPONSIVE_CSS}</style>
      <VisionStadiumBackground variant="training" />
      <div style={S.contentWrap}>
      {/* Header */}
      <div style={S.header}>
        <button style={S.backBtn} onClick={onBack}>← Back</button>
        <span style={S.title}>Saved Matches</span>
        <span style={S.count}>{matches.length}</span>
      </div>
      {notice && <div style={S.notice}>{notice}</div>}

      {/* List */}
      <div style={S.list}>
        {matches.length === 0 && !notice && (
          <div style={S.empty}>
            <span style={S.emptyIcon}>📋</span>
            <span style={S.emptyText}>No saved matches yet.</span>
            <span style={S.emptyHint}>Save a match from the Actions menu during a live session.</span>
          </div>
        )}

        {matches.map((m) => (
          <div key={m.id} className="ptsm-card" style={S.card} data-testid="saved-match-card">
            {/* Teams + score */}
            <div style={S.cardMain} onClick={() => onOpen(m)} data-testid="saved-match-open">
              <div style={S.teams}>
                <span style={S.teamName}>{m.homeTeamName}</span>
                <span style={S.vs}>v</span>
                <span style={S.teamName}>{m.awayTeamName}</span>
              </div>
              <div style={S.meta}>
                <span style={S.metaItem}>{SPORT_LABEL[m.sport] ?? m.sport}</span>
                <span style={S.metaDot}>·</span>
                <span style={S.metaItem}>{MATCH_TYPE_LABEL[m.matchType] ?? m.matchType}</span>
                <span style={S.metaDot}>·</span>
                <span style={S.metaItem}>{fmtDate(m.createdAt)}</span>
                {isImportedCopy(m, matches) && (
                  <>
                    <span style={S.metaDot}>·</span>
                    <span style={S.metaItem}>Imported copy</span>
                  </>
                )}
              </div>
              <div style={S.scoreline}>{m.scorelineSnapshot}</div>
              {repairNote(m) && <div style={S.repairNote}>{repairNote(m)}</div>}
            </div>

            {/* Review + Delete actions */}
            <div className="ptsm-actions" style={S.cardActions}>
              {confirmDeleteId === m.id ? (
                <>
                  <button
                    style={S.confirmDeleteBtn}
                    onClick={() => handleDelete(m.id)}
                  >
                    Delete
                  </button>
                  <button
                    style={S.cancelDeleteBtn}
                    onClick={() => setConfirmDeleteId(null)}
                  >
                    Cancel
                  </button>
                </>
              ) : (
                <>
                  <button
                    style={S.reviewBtn}
                    onClick={() => onReview(m)}
                    aria-label="Review match"
                  >
                    Review
                  </button>
                  {isCoordinateRepairApplied(m) && (
                    <span style={S.repairedBadge} aria-label="Locations already repaired">
                      ✓ Repaired
                    </span>
                  )}
                  {findPreRepairCopy(m) && (
                    <button
                      style={S.repairBtn}
                      onClick={() => setPending({ kind: "restore", match: m })}
                      aria-label="Undo Event Stats location repair"
                    >
                      Undo repair
                    </button>
                  )}
                  {repairEligibility(m) === "eligible" && (
                    <button
                      style={S.repairBtn}
                      onClick={() => setPending({ kind: "repair", match: m })}
                      aria-label="Repair mirrored Event Stats locations"
                      title="Repair mirrored Event Stats locations"
                    >
                      Repair locations
                    </button>
                  )}
                  <button
                    style={S.deleteBtn}
                    onClick={() => setConfirmDeleteId(m.id)}
                    aria-label="Delete match"
                  >
                    🗑
                  </button>
                </>
              )}
            </div>
          </div>
        ))}
      </div>
      </div>
      {pending && (
        <ConfirmSheet
          title={pending.kind === "repair" ? "Repair locations?" : "Undo repair?"}
          message={pending.kind === "repair" ? repairMessage(pending.match) : restoreMessage(pending.match)}
          confirmLabel={pending.kind === "repair" ? "Repair" : "Undo repair"}
          onConfirm={applyPending}
          onCancel={() => setPending(null)}
        />
      )}
    </div>
  );
}

// Comfortable touch target (WCAG 2.5.5 / Material 48dp minus padding) for every action control.
const TOUCH_MIN = 44;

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
    gap: 10,
    padding: "10px 14px 10px",
    background: "#0a2134",
    borderBottom: "1px solid #17324a",
    flexShrink: 0,
  },
  backBtn: {
    background: "transparent",
    border: "1px solid #1c3a52",
    borderRadius: 7,
    color: "#7a95ad",
    fontSize: 13,
    fontWeight: 600,
    padding: "5px 10px",
    cursor: "pointer",
    outline: "none",
    whiteSpace: "nowrap" as const,
    flexShrink: 0,
  },
  title: {
    fontWeight: 700,
    fontSize: 15,
    flex: 1,
    letterSpacing: "-0.3px",
  },
  count: {
    background: "#17324a",
    border: "1px solid #1c3a52",
    borderRadius: 12,
    color: "#7a95ad",
    fontSize: 12,
    fontWeight: 700,
    padding: "2px 8px",
    flexShrink: 0,
  },
  notice: {
    margin: "10px 14px 0",
    padding: "8px 12px",
    borderRadius: 8,
    border: "1px solid #5a2a2a",
    background: "rgba(248,81,73,0.08)",
    color: "#f85149",
    fontSize: 12,
    fontWeight: 600,
    lineHeight: "1.45",
  },
  list: {
    flex: 1,
    overflowY: "auto",
    display: "flex",
    flexDirection: "column",
    gap: 8,
    padding: "12px 14px 24px",
  },
  empty: {
    display: "flex",
    flexDirection: "column",
    alignItems: "center",
    gap: 8,
    padding: "48px 24px",
    textAlign: "center" as const,
  },
  emptyIcon: {
    fontSize: 36,
  },
  emptyText: {
    fontSize: 15,
    fontWeight: 600,
    color: "#dce8f4",
  },
  emptyHint: {
    fontSize: 12,
    color: "#5e7a8a",
    lineHeight: "1.5",
  },
  card: {
    background: "#0a2134",
    border: "1px solid #17324a",
    borderRadius: 10,
    overflow: "hidden",
    display: "flex",
    alignItems: "stretch",
    // The list is a scrolling flex column: without this an overflow:hidden card
    // may shrink below its content and clip its buttons and metadata.
    flexShrink: 0,
  },
  cardMain: {
    flex: 1,
    minWidth: 0,
    padding: "12px 14px",
    cursor: "pointer",
    display: "flex",
    flexDirection: "column",
    gap: 4,
  },
  teams: {
    display: "flex",
    alignItems: "center",
    gap: 6,
    minWidth: 0,
    // Long names drop to their own line instead of squeezing a word mid-way.
    flexWrap: "wrap" as const,
  },
  teamName: {
    fontSize: 14,
    fontWeight: 700,
    color: "#dce8f4",
    // A word only breaks if it is longer than the whole line.
    maxWidth: "100%",
    overflowWrap: "break-word" as const,
  },
  vs: {
    fontSize: 11,
    fontWeight: 600,
    color: "#5e7a8a",
  },
  meta: {
    display: "flex",
    alignItems: "center",
    gap: 4,
    flexWrap: "wrap" as const,
  },
  metaItem: {
    fontSize: 11,
    color: "#7a95ad",
    overflowWrap: "break-word" as const,
  },
  metaDot: {
    fontSize: 11,
    color: "#1c3a52",
  },
  scoreline: {
    overflowWrap: "break-word" as const,
    fontSize: 12,
    color: "#58a6ff",
    fontWeight: 600,
    marginTop: 2,
  },
  cardActions: {
    display: "flex",
    flexDirection: "column",
    justifyContent: "center",
    gap: 4,
    padding: "8px 10px",
    borderLeft: "1px solid #17324a",
    flexShrink: 0,
  },
  reviewBtn: {
    minHeight: TOUCH_MIN,
    background: "transparent",
    border: "1px solid #1f6feb",
    borderRadius: 6,
    color: "#388bfd",
    fontSize: 11,
    fontWeight: 600,
    padding: "5px 8px",
    cursor: "pointer",
    outline: "none",
    whiteSpace: "nowrap" as const,
  },
  deleteBtn: {
    minHeight: TOUCH_MIN,
    minWidth: TOUCH_MIN,
    background: "transparent",
    border: "none",
    color: "#5e7a8a",
    fontSize: 16,
    cursor: "pointer",
    padding: "4px 6px",
    borderRadius: 6,
    outline: "none",
  },
  repairBtn: {
    minHeight: TOUCH_MIN,
    background: "transparent",
    border: "1px solid #9e6a03",
    borderRadius: 6,
    color: "#e3b341",
    fontSize: 10,
    fontWeight: 600,
    padding: "5px 8px",
    cursor: "pointer",
    outline: "none",
    whiteSpace: "nowrap" as const,
  },
  repairNote: {
    fontSize: 11,
    lineHeight: "1.45",
    color: "#e3b341",
    overflowWrap: "break-word" as const,
  },
  repairedBadge: {
    minHeight: TOUCH_MIN,
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    fontSize: 10,
    fontWeight: 600,
    color: "#3fb950",
    padding: "5px 2px",
    whiteSpace: "nowrap" as const,
  },
  confirmDeleteBtn: {
    minHeight: TOUCH_MIN,
    background: "#7f1d1d",
    border: "1px solid #991b1b",
    borderRadius: 6,
    color: "#fca5a5",
    fontSize: 11,
    fontWeight: 700,
    padding: "5px 8px",
    cursor: "pointer",
    outline: "none",
    whiteSpace: "nowrap" as const,
  },
  cancelDeleteBtn: {
    minHeight: TOUCH_MIN,
    background: "transparent",
    border: "1px solid #1c3a52",
    borderRadius: 6,
    color: "#7a95ad",
    fontSize: 11,
    fontWeight: 600,
    padding: "5px 8px",
    cursor: "pointer",
    outline: "none",
    whiteSpace: "nowrap" as const,
  },
};
