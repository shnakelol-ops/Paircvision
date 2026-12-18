/**
 * ProTaggerPlayerNameEditor — Edit Players V1.
 *
 * A deliberately small, name-only editor opened from the Half-Time / Full-Time
 * screens. It can change exactly one thing: a player's `name`. It has no
 * Add Player, Load/Save Team, colours, kit or crest controls, so it cannot
 * add, remove, renumber or reposition anyone.
 *
 * It is purely presentational: it keeps the coach's draft, turns it into a
 * patch with the pure core (`buildNamePatch` — changed rows only, keyed by
 * player id, blank overwrites refused) and hands that patch to `onSave`. The
 * parent owns persistence and tells the editor how it went through `notice`.
 */
import { useMemo, useRef, useState } from "react";
import type { ChangeEvent, CSSProperties, KeyboardEvent } from "react";
import type { ProTaggerSquadPlayer } from "./pro-tagger-session";
import {
  MAX_PLAYER_NAME_LENGTH,
  buildNamePatch,
  isEmptyPatch,
  nameDisplaysAsNumber,
  nameProblemText,
  type NameEditProblem,
  type SquadNamePatches,
} from "./pro-tagger-player-name-edit";

export type NameEditorNotice = { kind: "error" | "uncertain"; text: string };

interface Props {
  homeTeamName: string;
  awayTeamName: string;
  homePlayers: readonly ProTaggerSquadPlayer[];
  awayPlayers: readonly ProTaggerSquadPlayer[];
  /** Persistence outcome from the parent (failed write, or written-but-unconfirmed). */
  notice?: NameEditorNotice | null;
  /** True while the parent is writing and verifying. */
  saving?: boolean;
  onSave: (patches: SquadNamePatches) => void;
  onCancel: () => void;
  /** Read-only re-check of storage after an unconfirmed save (never writes). */
  onRecheck?: () => void;
}

type Side = "home" | "away";

export function ProTaggerPlayerNameEditor({
  homeTeamName, awayTeamName, homePlayers, awayPlayers, notice, saving = false, onSave, onCancel, onRecheck,
}: Props) {
  const [tab, setTab] = useState<Side>("home");
  // Drafts hold only what the coach has typed; an untouched row shows its saved name.
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [problems, setProblems] = useState<NameEditProblem[]>([]);
  const [confirmDiscard, setConfirmDiscard] = useState(false);
  const inputs = useRef<(HTMLInputElement | null)[]>([]);

  const homeLabel = homeTeamName.trim() || "Home";
  const awayLabel = awayTeamName.trim() || "Away";
  const players = tab === "home" ? homePlayers : awayPlayers;

  const valueOf = (p: ProTaggerSquadPlayer) => drafts[p.id] ?? p.name ?? "";

  const patches = useMemo<{ patches: SquadNamePatches; problems: NameEditProblem[] }>(() => {
    const draftMap = (list: readonly ProTaggerSquadPlayer[]) => Object.fromEntries(list.map((p) => [p.id, drafts[p.id] ?? p.name ?? ""]));
    const h = buildNamePatch("home", homePlayers, draftMap(homePlayers));
    const a = buildNamePatch("away", awayPlayers, draftMap(awayPlayers));
    return { patches: { home: h.patch, away: a.patch }, problems: [...h.problems, ...a.problems] };
  }, [drafts, homePlayers, awayPlayers]);

  const changedCount = Object.keys(patches.patches.home).length + Object.keys(patches.patches.away).length;
  const dirty = Object.keys(drafts).some((id) => {
    const all = [...homePlayers, ...awayPlayers].find((p) => p.id === id);
    return all != null && (drafts[id] ?? "") !== (all.name ?? "");
  });

  function change(p: ProTaggerSquadPlayer, e: ChangeEvent<HTMLInputElement>) {
    const value = e.target.value;
    setProblems([]);
    setDrafts((d) => ({ ...d, [p.id]: value }));
  }

  function save() {
    if (saving) return;
    if (patches.problems.length > 0) { setProblems(patches.problems); return; }
    if (isEmptyPatch(patches.patches)) { onCancel(); return; }   // nothing changed: nothing to write
    onSave(patches.patches);
  }

  function cancel() {
    if (saving) return;
    if (dirty && !confirmDiscard) { setConfirmDiscard(true); return; }
    onCancel();
  }

  function onKeyDown(i: number, e: KeyboardEvent<HTMLInputElement>) {
    if (e.key !== "Enter") return;
    e.preventDefault();
    const next = inputs.current[i + 1];
    if (next) next.focus(); else (e.target as HTMLInputElement).blur();
  }

  const shownProblems = problems.filter((p) => p.side === tab);
  const otherSideProblems = problems.filter((p) => p.side !== tab).length;

  return (
    <div style={S.shell} role="dialog" aria-label="Edit Players">
      <div style={S.header}>
        <button type="button" style={S.cancelBtn} onClick={cancel} disabled={saving}>Cancel</button>
        <span style={S.title}>Edit Players</span>
        <button type="button" style={{ ...S.saveBtn, ...(saving ? S.disabled : {}) }} onClick={save} disabled={saving}>
          {saving ? "Saving…" : "Save & Return"}
        </button>
      </div>

      <div style={S.tabs}>
        {([["home", homeLabel], ["away", awayLabel]] as const).map(([side, label]) => (
          <button key={side} type="button" style={{ ...S.tab, ...(tab === side ? S.tabOn : {}) }} onClick={() => setTab(side)}>
            {label}
          </button>
        ))}
      </div>

      {notice && (
        <div style={{ ...S.notice, ...(notice.kind === "uncertain" ? S.noticeWarn : S.noticeErr) }} role="alert">
          <div>{notice.text}</div>
          {notice.kind === "uncertain" && onRecheck && (
            <button type="button" style={S.recheckBtn} onClick={onRecheck} disabled={saving}>Check storage again</button>
          )}
        </div>
      )}

      {confirmDiscard && (
        <div style={{ ...S.notice, ...S.noticeWarn }} role="alert">
          <div>Discard name changes?</div>
          <div style={S.confirmRow}>
            <button type="button" style={S.recheckBtn} onClick={onCancel}>Discard</button>
            <button type="button" style={S.recheckBtn} onClick={() => setConfirmDiscard(false)}>Keep editing</button>
          </div>
        </div>
      )}

      {(shownProblems.length > 0 || otherSideProblems > 0) && (
        <div style={{ ...S.notice, ...S.noticeErr }} role="alert">
          {shownProblems.map((p) => <div key={`${p.side}${p.playerId}`}>{nameProblemText(p)}</div>)}
          {otherSideProblems > 0 && <div>{otherSideProblems} more to fix on the other team.</div>}
        </div>
      )}

      <div style={S.list}>
        {players.map((p, i) => {
          const v = valueOf(p);
          const warn = v.trim() !== "" && nameDisplaysAsNumber(v);
          return (
            <div key={p.id} style={S.rowWrap}>
              <div style={S.row}>
                <span style={S.number}>{p.number}</span>
                <span style={S.position}>{p.position ?? "—"}</span>
                <input
                  ref={(el) => { inputs.current[i] = el; }}
                  type="text"
                  aria-label={`Name for number ${p.number}`}
                  placeholder={`#${p.number}`}
                  value={v}
                  maxLength={MAX_PLAYER_NAME_LENGTH * 2}
                  onChange={(e) => change(p, e)}
                  onKeyDown={(e) => onKeyDown(i, e)}
                  style={S.nameInput}
                  autoComplete="off"
                  autoCorrect="off"
                  autoCapitalize="words"
                  enterKeyHint={i === players.length - 1 ? "done" : "next"}
                  spellCheck={false}
                />
              </div>
              {warn && <div style={S.warn}>Reports will show this as #{p.number}, not a name.</div>}
            </div>
          );
        })}
        <div style={S.footNote}>
          {changedCount === 0 ? "No changes yet." : `${changedCount} name${changedCount === 1 ? "" : "s"} changed.`}{" "}
          Recorded events are not changed. A saved name cannot be cleared here.
        </div>
      </div>
    </div>
  );
}

const S: Record<string, CSSProperties> = {
  shell: { position: "fixed", inset: 0, zIndex: 400, display: "flex", flexDirection: "column", background: "#050c14", color: "#dce8f4", fontFamily: "'Inter', 'Helvetica Neue', system-ui, sans-serif" },
  header: { display: "flex", alignItems: "center", gap: 8, padding: "9px 12px 8px", background: "#0a2134", borderBottom: "1px solid #17324a", flexShrink: 0 },
  title: { fontWeight: 700, fontSize: 14, flex: 1, textAlign: "center" },
  cancelBtn: { background: "transparent", border: "1px solid #1c3a52", borderRadius: 6, color: "#7a95ad", fontSize: 12, fontWeight: 600, padding: "6px 12px", cursor: "pointer", whiteSpace: "nowrap" },
  saveBtn: { background: "#238636", border: "1px solid #2ea043", borderRadius: 6, color: "#fff", fontSize: 12, fontWeight: 700, padding: "6px 12px", cursor: "pointer", whiteSpace: "nowrap" },
  disabled: { opacity: 0.6, cursor: "default" },
  tabs: { display: "flex", borderBottom: "1px solid #17324a", flexShrink: 0 },
  tab: { flex: 1, background: "transparent", border: "none", borderBottom: "2px solid transparent", color: "#7a95ad", fontSize: 13, fontWeight: 600, padding: "10px 12px", cursor: "pointer", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" },
  tabOn: { color: "#dce8f4", borderBottomColor: "#2ea043" },
  notice: { margin: "8px 12px 0", padding: "8px 10px", borderRadius: 6, fontSize: 12, lineHeight: 1.4, flexShrink: 0 },
  noticeErr: { background: "#3a1218", border: "1px solid #7f1d2b", color: "#fecaca" },
  noticeWarn: { background: "#3a2a08", border: "1px solid #8a6414", color: "#fde68a" },
  confirmRow: { display: "flex", gap: 8, marginTop: 6 },
  recheckBtn: { marginTop: 6, background: "#17324a", border: "1px solid #1c3a52", borderRadius: 6, color: "#dce8f4", fontSize: 12, fontWeight: 600, padding: "6px 10px", cursor: "pointer" },
  list: { flex: 1, minHeight: 0, overflowY: "auto", padding: "8px 12px 24px" },
  rowWrap: { borderBottom: "1px solid #17324a" },
  row: { display: "flex", alignItems: "center", gap: 8, padding: "5px 0" },
  number: { fontSize: 13, fontWeight: 700, minWidth: 22, textAlign: "right", flexShrink: 0, fontVariantNumeric: "tabular-nums" },
  position: { fontSize: 10, fontWeight: 700, color: "#7a95ad", letterSpacing: "0.04em", minWidth: 30, flexShrink: 0 },
  nameInput: { flex: 1, background: "transparent", border: "none", borderBottom: "1px solid #1c3a52", color: "#dce8f4", fontSize: 16, padding: "6px 2px", outline: "none", fontFamily: "inherit", userSelect: "text" },
  warn: { fontSize: 11, color: "#fbbf24", padding: "0 0 5px 70px" },
  footNote: { fontSize: 11, color: "#7a95ad", padding: "12px 2px 0" },
};
