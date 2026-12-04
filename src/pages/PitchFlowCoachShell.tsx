import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from "react";
import { ConfirmSheet, type ConfirmSheetProps } from "../components/ConfirmSheet";

import {
  AGE_FILTER_OPTIONS,
  AGE_LABELS,
  LIBRARY_CATEGORY_LABELS,
  LIBRARY_ITEMS,
  PROBLEM_OPTIONS,
  PROBLEM_TAB_OPTIONS,
  SPORT_FILTER_OPTIONS,
  SPORT_LABELS,
  type AgeGroupFilter,
  type LibraryCategory,
  type LibraryItem,
  type ProblemTag,
  type SportFilter,
} from "../data/libraryContent";
import { loadAllBoards } from "../features/quickboard/storage/quickboard-storage";
import type { SavedQuickBoard } from "../features/quickboard/storage/quickboard-types";
import GuidedTour from "../components/GuidedTour";

export type PitchFlowTab = "home" | "notes" | "library" | "sessions" | "plans";

type PitchFlowCoachShellProps = {
  initialTab: PitchFlowTab;
};

type BottomNavItem = {
  id: "home" | "flowlab" | "notes";
  label: string;
  short: string;
  path: string;
};

type ProblemTabId = (typeof PROBLEM_TAB_OPTIONS)[number]["id"];
type QuickBrowseId = "systems" | "sessions" | "eight-week-plans" | "season-plans" | "underage" | "sport-filters";

const BOTTOM_NAV_ITEMS: ReadonlyArray<BottomNavItem> = [
  { id: "home", label: "Home", short: "H", path: "/board" },
  { id: "flowlab", label: "Tactical Slate", short: "S", path: "/vision-board" },
  { id: "notes", label: "Notes", short: "N", path: "/notes" },
];

const VISION_BOARD_PATH = "/vision-board";
const HOME_RECENT_BOARDS_LIMIT = 3;
const SESSION_CATEGORIES = ["Warm-Ups", "Skill Development", "Attack", "Defence"];
const PLAN_TYPES = [
  "Pre-Season",
  "Early Season",
  "Championship Prep",
  "Skill Blocks",
  "Underage Development",
  "Team Identity Plans",
];

const QUICK_BROWSE_OPTIONS: ReadonlyArray<{ id: QuickBrowseId; label: string }> = [
  { id: "systems", label: "Systems" },
  { id: "sessions", label: "Sessions" },
  { id: "eight-week-plans", label: "8 Week Plans" },
  { id: "season-plans", label: "Season Plans" },
  { id: "underage", label: "Underage" },
  { id: "sport-filters", label: "Sport Filters" },
];

const QUICK_BROWSE_CATEGORY_MAP: Partial<Record<QuickBrowseId, LibraryCategory>> = {
  systems: "systems",
  sessions: "training-sessions",
  "eight-week-plans": "eight-week-plans",
  "season-plans": "full-season-plans",
  underage: "underage-club-development",
};

const QUICK_BROWSE_TITLES: Record<QuickBrowseId, string> = {
  systems: "Systems",
  sessions: "Sessions",
  "eight-week-plans": "8 Week Plans",
  "season-plans": "Season Plans",
  underage: "Underage & Club Development",
  "sport-filters": "Sport Filters",
};

const PROBLEM_LABELS: Record<ProblemTag, string> = {
  "struggling-to-score": "Struggling to score",
  "losing-kickouts-puckouts": "Losing kickouts / puckouts",
  "too-slow-in-attack": "Too slow in attack",
  "conceding-too-easy": "Conceding too easy",
};

const SPORT_FILTER_VIEW_LABELS: Record<SportFilter, string> = {
  "gaelic-football": "Football",
  "ladies-football": "Ladies Football",
  hurling: "Hurling",
  camogie: "Camogie",
};

export type WrittenNote = {
  id: string;
  title: string;
  body: string;
  createdAt: number;
  updatedAt: number;
  selectedDate?: string;
};

export const WRITTEN_NOTES_STORAGE_KEY = "pitchflow_written_notes_v1";
// Raised from the original 80/2000 caps (which silently truncated on save with no
// warning). 200/10,000 gives a full post-match debrief room. There is no cap on
// the number of saved notes — sanitizeWrittenNotes used to silently drop the
// oldest notes past 200 with no warning (the exact bug class the character caps
// above were raised to avoid); a coach's saved notes are never discarded merely
// for crossing a count threshold.
export const MAX_NOTE_TITLE_LENGTH = 200;
export const MAX_NOTE_BODY_LENGTH = 10000;

function newWrittenNoteId(): string {
  const c = globalThis.crypto;
  if (c && "randomUUID" in c && typeof c.randomUUID === "function") {
    return c.randomUUID();
  }
  return `note-${Date.now()}-${Math.random().toString(36).slice(2, 11)}`;
}

function normalizeWrittenNoteDate(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  const trimmed = value.trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) return undefined;
  return trimmed;
}

export function sanitizeWrittenNotes(notes: readonly WrittenNote[]): WrittenNote[] {
  const normalized = notes
    .filter((note) => typeof note.id === "string" && note.id.trim().length > 0)
    .map((note) => {
      const title = note.title.trim().slice(0, MAX_NOTE_TITLE_LENGTH);
      const body = note.body.trim().slice(0, MAX_NOTE_BODY_LENGTH);
      const createdAt = Number.isFinite(note.createdAt) ? Math.max(0, Math.floor(note.createdAt)) : Date.now();
      const updatedAt = Number.isFinite(note.updatedAt) ? Math.max(createdAt, Math.floor(note.updatedAt)) : createdAt;
      return {
        ...note,
        id: note.id.trim(),
        title,
        body,
        createdAt,
        updatedAt,
        ...(normalizeWrittenNoteDate(note.selectedDate) ? { selectedDate: normalizeWrittenNoteDate(note.selectedDate) } : {}),
      };
    })
    .filter((note) => note.title.length > 0 || note.body.length > 0)
    .sort((a, b) => b.updatedAt - a.updatedAt);

  const seenIds = new Set<string>();
  return normalized.filter((note) => {
    if (seenIds.has(note.id)) return false;
    seenIds.add(note.id);
    return true;
  });
}

export function parseStoredWrittenNotes(input: string | null): WrittenNote[] {
  if (!input) return [];
  try {
    const parsed = JSON.parse(input);
    if (!Array.isArray(parsed)) return [];
    const notes = parsed
      .map((item) => {
        if (!item || typeof item !== "object") return null;
        const maybe = item as Record<string, unknown>;
        if (
          typeof maybe.id !== "string" ||
          typeof maybe.title !== "string" ||
          typeof maybe.body !== "string" ||
          typeof maybe.createdAt !== "number" ||
          typeof maybe.updatedAt !== "number"
        ) {
          return null;
        }
        const selectedDate = normalizeWrittenNoteDate(maybe.selectedDate);
        return {
          id: maybe.id,
          title: maybe.title,
          body: maybe.body,
          createdAt: maybe.createdAt,
          updatedAt: maybe.updatedAt,
          ...(selectedDate ? { selectedDate } : {}),
        } satisfies WrittenNote;
      })
      .filter((note): note is WrittenNote => note != null);
    return sanitizeWrittenNotes(notes);
  } catch {
    return [];
  }
}

/**
 * Returns false (never throws) on write failure — e.g. QuotaExceededError, or
 * Safari Private Browsing where localStorage.setItem throws. Callers must not
 * report a save as successful, and must not clear editor state, when this
 * returns false.
 */
export function persistWrittenNotes(notes: readonly WrittenNote[]): boolean {
  if (typeof window === "undefined") return true;
  try {
    window.localStorage.setItem(WRITTEN_NOTES_STORAGE_KEY, JSON.stringify(sanitizeWrittenNotes(notes)));
    return true;
  } catch {
    return false;
  }
}

// --- Unsaved-draft cache -----------------------------------------------
// A small, best-effort local cache of in-progress (unsaved) editor text, kept
// separate from the real notes list above. It exists purely so a coach who
// gets interrupted mid-thought (navigates away, taps another note, taps
// "+ New Note") doesn't lose what they typed. It never substitutes for a real
// save: only pressing "Save Note" writes into WRITTEN_NOTES_STORAGE_KEY.
//
// Drafts are keyed by note id, or NEW_NOTE_DRAFT_KEY for a not-yet-saved note,
// so a draft for one note can never be shown against another. Failures here
// are swallowed: losing the draft cache is acceptable, crashing the page is not.
export const NOTES_DRAFT_STORAGE_KEY = "pitchflow_written_notes_draft_v1";
export const NEW_NOTE_DRAFT_KEY = "__new__";
const MAX_DRAFT_ENTRIES = 50;

export type NoteDraftEntry = {
  title: string;
  body: string;
  selectedDate: string;
  updatedAt: number;
};

export type NoteDraftStore = {
  activeKey: string | null;
  drafts: Record<string, NoteDraftEntry>;
};

export function loadDraftStore(): NoteDraftStore {
  if (typeof window === "undefined") return { activeKey: null, drafts: {} };
  try {
    const raw = window.localStorage.getItem(NOTES_DRAFT_STORAGE_KEY);
    if (!raw) return { activeKey: null, drafts: {} };
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object") return { activeKey: null, drafts: {} };
    const rawDrafts = (parsed as Record<string, unknown>).drafts;
    const drafts: Record<string, NoteDraftEntry> = {};
    if (rawDrafts && typeof rawDrafts === "object") {
      for (const [key, value] of Object.entries(rawDrafts as Record<string, unknown>)) {
        if (!value || typeof value !== "object") continue;
        const v = value as Record<string, unknown>;
        if (typeof v.title !== "string" || typeof v.body !== "string") continue;
        drafts[key] = {
          title: v.title,
          body: v.body,
          selectedDate: typeof v.selectedDate === "string" ? v.selectedDate : "",
          updatedAt: typeof v.updatedAt === "number" ? v.updatedAt : 0,
        };
      }
    }
    const rawActiveKey = (parsed as Record<string, unknown>).activeKey;
    return { activeKey: typeof rawActiveKey === "string" ? rawActiveKey : null, drafts };
  } catch {
    return { activeKey: null, drafts: {} };
  }
}

export function saveDraftStore(store: NoteDraftStore): void {
  if (typeof window === "undefined") return;
  try {
    const entries = Object.entries(store.drafts)
      .sort((a, b) => b[1].updatedAt - a[1].updatedAt)
      .slice(0, MAX_DRAFT_ENTRIES);
    window.localStorage.setItem(
      NOTES_DRAFT_STORAGE_KEY,
      JSON.stringify({ activeKey: store.activeKey, drafts: Object.fromEntries(entries) })
    );
  } catch {
    // Draft caching is best-effort: a failure here must never surface to the
    // user or interrupt typing. The real save path (persistWrittenNotes) is
    // what's required to work, and reports its own failures separately.
  }
}

type DraftFields = { title: string; body: string; selectedDate: string };

/** Pure dirty-check: has the editor diverged from what's actually saved? */
export function isNoteDraftDirty(draft: DraftFields, baseline: DraftFields): boolean {
  return draft.title !== baseline.title || draft.body !== baseline.body || draft.selectedDate !== baseline.selectedDate;
}

/**
 * What should show in the editor when opening `note`: its own pending draft
 * if one exists (identity-safe — keyed by note.id, so it can never be another
 * note's text), otherwise the note's saved content.
 */
export function pickDraftForOpen(store: NoteDraftStore, note: WrittenNote): DraftFields {
  const draft = store.drafts[note.id];
  if (draft) return { title: draft.title, body: draft.body, selectedDate: draft.selectedDate };
  return { title: note.title, body: note.body, selectedDate: note.selectedDate ?? "" };
}

/** What should show in the editor when starting a new note: any abandoned unsaved new-note draft, else blank. */
export function pickDraftForNew(store: NoteDraftStore): DraftFields {
  const draft = store.drafts[NEW_NOTE_DRAFT_KEY];
  if (draft) return { title: draft.title, body: draft.body, selectedDate: draft.selectedDate };
  return { title: "", body: "", selectedDate: "" };
}

/** Pure update: record (or clear) the draft for `key` without touching any other note's entry. */
export function withDraftPersisted(store: NoteDraftStore, key: string, dirty: boolean, fields: DraftFields): NoteDraftStore {
  const drafts = { ...store.drafts };
  if (dirty) {
    drafts[key] = { ...fields, updatedAt: Date.now() };
  } else {
    delete drafts[key];
  }
  return { activeKey: key, drafts };
}

/** Pure update: a note at `key` is now safely saved (or deleted), so its draft no longer applies. */
export function withDraftResolved(store: NoteDraftStore, key: string): NoteDraftStore {
  const drafts = { ...store.drafts };
  delete drafts[key];
  return { activeKey: store.activeKey === key ? null : store.activeKey, drafts };
}

/**
 * Builds the WrittenNote that "Save Note" should persist, or null when there's
 * nothing worth saving (both fields empty). Title/body are capped here too as
 * a defensive backstop — the editor's own onChange handlers already prevent
 * typing past the limit, so this should be a no-op in practice, never a
 * surprise truncation.
 */
export function buildNoteToSave(params: {
  activeNoteId: string | null;
  existingNote: WrittenNote | null;
  titleDraft: string;
  bodyDraft: string;
  dateDraft: string;
  now: number;
}): WrittenNote | null {
  const title = params.titleDraft.trim().slice(0, MAX_NOTE_TITLE_LENGTH);
  const body = params.bodyDraft.trim().slice(0, MAX_NOTE_BODY_LENGTH);
  if (title.length === 0 && body.length === 0) return null;
  const selectedDate = normalizeWrittenNoteDate(params.dateDraft);
  const id = params.activeNoteId ?? newWrittenNoteId();
  const createdAt = params.existingNote?.createdAt ?? params.now;
  return {
    id,
    title,
    body,
    createdAt,
    updatedAt: params.now,
    ...(selectedDate ? { selectedDate } : {}),
  };
}

function formatWrittenNoteTimestamp(timestamp: number): string {
  if (!Number.isFinite(timestamp) || timestamp <= 0) return "Unknown";
  const date = new Date(timestamp);
  if (Number.isNaN(date.getTime())) return "Unknown";
  const day = String(date.getDate()).padStart(2, "0");
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const hour = String(date.getHours()).padStart(2, "0");
  const minute = String(date.getMinutes()).padStart(2, "0");
  return `${day}/${month} ${hour}:${minute}`;
}

const SHELL_CSS = `
.pf-shell {
  --pf-bg: #06150F;
  --pf-bg-deep: #03100B;
  --pf-header: #123821;
  --pf-surface: #10291B;
  --pf-card: #173D28;
  --pf-card-soft: #143421;
  --pf-card-hover: #1B4A30;
  --pf-border: #275C3B;
  --pf-primary: #7CFF72;
  --pf-primary-strong: #22C55E;
  --pf-primary-soft: rgba(124,255,114,0.14);
  --pf-primary-glow: rgba(124,255,114,0.32);
  --pf-text: #F1F7F0;
  --pf-text-muted: #8FA099;
  --pf-text-dim: #65736C;
  --pf-warning: #F5A623;
  --pf-danger: #EF4444;
  --pf-bottom-nav: rgba(6,21,15,0.92);
  min-height: 100dvh;
  background:
    radial-gradient(circle at 14% 0%, rgba(124,255,114,0.08), transparent 34%),
    radial-gradient(circle at 86% 4%, rgba(34,197,94,0.07), transparent 30%),
    linear-gradient(180deg, var(--pf-bg-deep) 0%, var(--pf-bg) 42%, #072016 100%);
  color: var(--pf-text);
  font-family: Inter, system-ui, -apple-system, Segoe UI, Roboto, sans-serif;
  padding: calc(14px + env(safe-area-inset-top, 0px)) 14px calc(94px + env(safe-area-inset-bottom, 0px));
  box-sizing: border-box;
}

.pf-shell * {
  box-sizing: border-box;
}

.pf-content {
  max-width: 520px;
  margin: 0 auto;
  display: grid;
  gap: 12px;
  overflow-x: clip;
  padding-bottom: 92px;
}

.pf-header-card,
.pf-card {
  border-radius: 18px;
  border: 1px solid var(--pf-border);
  background: linear-gradient(180deg, rgba(23,61,40,0.86) 0%, rgba(16,41,27,0.95) 100%);
  box-shadow: inset 0 1px 0 rgba(255,255,255,0.05), 0 14px 28px rgba(0,0,0,0.28);
  backdrop-filter: blur(8px);
}

.pf-header-card {
  padding: 14px 16px;
  background: linear-gradient(180deg, rgba(18,56,33,0.96) 0%, rgba(16,41,27,0.95) 100%);
  position: relative;
}

.pf-header-top {
  display: flex;
  align-items: flex-start;
  justify-content: flex-start;
  gap: 10px;
}

.pf-wordmark {
  display: inline-grid;
  justify-items: start;
  gap: 7px;
}

.pf-wordmark-brand {
  display: inline-flex;
  align-items: center;
  gap: 12px;
}

.pf-logo {
  width: 46px;
  height: 46px;
  object-fit: contain;
  align-self: center;
  display: block;
  image-rendering: -webkit-optimize-contrast;
  image-rendering: crisp-edges;
  filter: drop-shadow(0 4px 10px rgba(2, 8, 15, 0.22));
}

.pf-home-icon-btn {
  width: 44px;
  height: 44px;
  border-radius: 10px;
  border: 1px solid var(--pf-border);
  background: rgba(16,41,27,0.84);
  color: var(--pf-text);
  display: inline-flex;
  align-items: center;
  justify-content: center;
  font-size: 14px;
  line-height: 1;
  cursor: pointer;
  backdrop-filter: blur(10px);
  -webkit-backdrop-filter: blur(10px);
}

.pf-home-icon-btn:active {
  transform: scale(0.97);
}

.pf-title {
  margin: 0;
  font-size: clamp(28px, 7vw, 34px);
  font-weight: 820;
  line-height: 0.98;
  letter-spacing: 0.02em;
  color: #f4f7f5;
}

.pf-title-accent {
  width: min(170px, 46vw);
  height: 3px;
  border-radius: 999px;
  background: linear-gradient(90deg, rgba(242, 201, 76, 0.92), rgba(242, 201, 76, 0.58));
  filter: drop-shadow(0 10px 20px rgba(0, 0, 0, 0.34));
}

.pf-subtitle {
  margin: 4px 0 0;
  color: var(--pf-text-muted);
  font-size: 14px;
  line-height: 1.35;
}

.pf-pill,
.pf-btn,
.pf-search,
.pf-tab {
  border-radius: 999px;
  border: 1px solid var(--pf-border);
  color: var(--pf-text);
  font-size: 13px;
  font-weight: 600;
}

.pf-pill {
  padding: 8px 12px;
  background: rgba(18,56,33,0.92);
}

.pf-btn {
  background: linear-gradient(180deg, rgba(34,197,94,0.36) 0%, rgba(27,74,48,0.95) 100%);
  box-shadow: 0 0 0 1px var(--pf-primary-soft), 0 0 12px var(--pf-primary-glow);
  padding: 8px 12px;
}

.pf-section-title {
  margin: 2px 4px 0;
  font-size: 14px;
  color: var(--pf-text-muted);
  font-weight: 650;
}

.pf-card {
  padding: 14px;
}

.pf-card + .pf-card {
  margin-top: 10px;
}

.pf-card-title {
  margin: 0;
  font-size: 15px;
  font-weight: 700;
}

.pf-card-text {
  margin: 6px 0 0;
  color: var(--pf-text-muted);
  font-size: 13px;
  line-height: 1.35;
}

.pf-list {
  display: grid;
  gap: 8px;
  margin-top: 10px;
}

.pf-list-item {
  border-radius: 14px;
  border: 1px solid var(--pf-border);
  background: linear-gradient(180deg, rgba(20,52,33,0.95) 0%, rgba(16,41,27,0.9) 100%);
  padding: 11px 12px;
  color: var(--pf-text);
  font-size: 13px;
  font-weight: 600;
}

.pf-search {
  width: 100%;
  background: rgba(16,41,27,0.85);
  padding: 11px 14px;
  color: var(--pf-text);
  outline: none;
}

.pf-search::placeholder {
  color: var(--pf-text-dim);
}

.pf-tabs {
  display: flex;
  gap: 7px;
  overflow-x: auto;
  padding-bottom: 2px;
}

.pf-tab {
  background: rgba(16,41,27,0.85);
  padding: 8px 12px;
  white-space: nowrap;
}

.pf-tab.is-active {
  border-color: var(--pf-primary-strong);
  color: var(--pf-primary);
  background: var(--pf-primary-soft);
  box-shadow: 0 0 0 1px var(--pf-primary-soft), 0 0 10px var(--pf-primary-glow);
}

.pf-chip-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 8px;
  margin-top: 10px;
}

.pf-chip {
  border-radius: 12px;
  border: 1px solid var(--pf-border);
  background: rgba(20,52,33,0.92);
  padding: 10px 9px;
  color: var(--pf-text);
  font-size: 12px;
  font-weight: 600;
  line-height: 1.2;
}

.pf-home-primary-wrap {
  margin-top: 12px;
}

.pf-home-primary-btn {
  width: 100%;
  border-radius: 14px;
  border: 1px solid var(--pf-primary-strong);
  background: linear-gradient(180deg, rgba(34,197,94,0.45) 0%, rgba(26,74,48,0.96) 100%);
  color: var(--pf-text);
  text-align: left;
  padding: 16px 14px;
  min-height: 68px;
  cursor: pointer;
  box-shadow: 0 0 0 1px var(--pf-primary-soft), 0 0 12px rgba(124,255,114,0.22);
  transition: transform 110ms ease, box-shadow 160ms ease, opacity 130ms ease;
  will-change: transform;
}

.pf-home-primary-btn:active {
  transform: scale(0.97);
  opacity: 0.96;
  box-shadow: 0 0 0 1px var(--pf-primary-soft), 0 0 16px rgba(124,255,114,0.32);
}

.pf-home-primary-label {
  display: block;
  font-size: 16px;
  font-weight: 800;
  letter-spacing: 0.4px;
}

.pf-home-primary-sub {
  display: block;
  margin-top: 4px;
  color: var(--pf-text-muted);
  font-size: 12px;
  font-weight: 600;
}

.pf-home-secondary-grid {
  display: grid;
  gap: 8px;
  grid-template-columns: repeat(3, minmax(0, 1fr));
}

.pf-home-secondary-grid--single {
  grid-template-columns: 1fr;
}

.pf-home-secondary-btn {
  border-radius: 12px;
  border: 1px solid var(--pf-border);
  background: rgba(20,52,33,0.92);
  color: var(--pf-text);
  text-align: left;
  padding: 10px 10px;
  min-height: 58px;
  font-size: 12px;
  font-weight: 650;
  line-height: 1.25;
  transition: transform 100ms ease, background-color 130ms ease;
}

.pf-home-secondary-btn:active {
  transform: scale(0.985);
}

.pf-home-secondary-btn span {
  display: block;
}

.pf-home-secondary-btn small {
  display: block;
  margin-top: 5px;
  color: var(--pf-text-dim);
  font-size: 10px;
  font-weight: 500;
  line-height: 1.3;
}

.pf-home-tile-name {
  display: block;
  font-size: 16px;
  font-weight: 800;
  letter-spacing: 0.4px;
  line-height: 1.15;
}

.pf-home-secondary-after { margin-top: 10px; }

/* Homepage wordmark: matches the Event Stats graphics — Páirc #f8fafc, Vision #22c55e, weight 800, no gap. */
.pf-wordmark .pf-title { color: #f8fafc; font-weight: 800; letter-spacing: 0; white-space: nowrap; }
.pf-title-vision { color: #22c55e; }
.pf-home-subtitle { color: #c3d1ca; font-size: 14px; font-weight: 600; margin-top: 6px; }
.pf-home-tagline { margin: 2px 0 0; color: #c3d1ca; font-size: 13px; line-height: 1.35; }

/* Homepage secondary text: >= 4.5:1 on the card colours (was #8FA099 / #65736C). */
.pf-home-primary-sub { color: #c3d1ca; }
.pf-home-secondary-btn small { color: #c3d1ca; font-size: 12px; font-weight: 600; }
.pf-home-recent-empty { margin-top: 10px; color: #c3d1ca; font-size: 14px; }

.pf-home-tour-btn {
  background: none;
  border: none;
  color: #c3d1ca;
  font: inherit;
  font-size: 13px;
  min-height: 44px;
  min-width: 44px;
  padding: 0 16px;
  cursor: pointer;
}

.pf-home-icon-btn:focus-visible,
.pf-home-primary-btn:focus-visible,
.pf-home-secondary-btn:focus-visible,
.pf-home-recent-item:focus-visible,
.pf-home-tour-btn:focus-visible {
  outline: 2px solid var(--pf-primary);
  outline-offset: 2px;
}

.pf-home-tile--green  { border-top: 2px solid rgba(34, 197, 94, 0.50);  box-shadow: 0 0 0 0.5px rgba(34, 197, 94, 0.08),  0 4px 14px rgba(0,0,0,0.20); }
.pf-home-tile--blue   { border-top: 2px solid rgba(59, 130, 246, 0.50); box-shadow: 0 0 0 0.5px rgba(59, 130, 246, 0.08), 0 4px 14px rgba(0,0,0,0.20); }
.pf-home-tile--amber  { border-top: 2px solid rgba(245, 158, 11, 0.50); box-shadow: 0 0 0 0.5px rgba(245, 158, 11, 0.08), 0 4px 14px rgba(0,0,0,0.20); }
.pf-home-tile--orange { border-top: 2px solid rgba(249, 115, 22, 0.50); box-shadow: 0 0 0 0.5px rgba(249, 115, 22, 0.08), 0 4px 14px rgba(0,0,0,0.20); }
.pf-home-tile--purple { border-top: 2px solid rgba(168, 85, 247, 0.50); box-shadow: 0 0 0 0.5px rgba(168, 85, 247, 0.08), 0 4px 14px rgba(0,0,0,0.20); }

.pf-card.pf-card-soft {
  background: linear-gradient(180deg, rgba(14,34,23,0.82) 0%, rgba(11,28,18,0.86) 100%);
  box-shadow: inset 0 1px 0 rgba(255,255,255,0.03), 0 10px 18px rgba(0,0,0,0.2);
  padding: 12px;
}

.pf-list-item.pf-list-item-soft {
  background: rgba(17,43,28,0.75);
  color: var(--pf-text-muted);
  padding: 9px 10px;
  min-height: 44px;
  display: flex;
  align-items: center;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.pf-home-section-title-actions {
  margin-top: 10px;
}

.pf-home-section-title-recent {
  margin-top: 14px;
}

.pf-library-problem-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 8px;
}

.pf-library-problem-btn {
  border-radius: 14px;
  border: 1px solid var(--pf-border);
  background: linear-gradient(180deg, rgba(24,61,41,0.96) 0%, rgba(18,48,32,0.92) 100%);
  color: var(--pf-text);
  text-align: left;
  padding: 12px;
  min-height: 68px;
  font-size: 13px;
  font-weight: 650;
  line-height: 1.25;
}

.pf-library-problem-btn.is-active {
  border-color: var(--pf-primary-strong);
  background: var(--pf-primary-soft);
  color: var(--pf-primary);
}

.pf-library-browse-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 8px;
}

.pf-library-browse-btn {
  border-radius: 12px;
  border: 1px solid var(--pf-border);
  background: rgba(20,52,33,0.92);
  color: var(--pf-text);
  padding: 11px 10px;
  text-align: left;
  font-size: 12px;
  font-weight: 650;
}

.pf-library-browse-btn.is-active {
  border-color: var(--pf-primary-strong);
  color: var(--pf-primary);
  background: var(--pf-primary-soft);
}

.pf-library-chip-row {
  display: flex;
  gap: 8px;
  overflow-x: auto;
  padding-bottom: 2px;
}

.pf-library-chip-btn {
  border-radius: 999px;
  border: 1px solid var(--pf-border);
  background: rgba(20,52,33,0.9);
  color: var(--pf-text-muted);
  font-size: 12px;
  font-weight: 650;
  white-space: nowrap;
  padding: 8px 11px;
}

.pf-library-chip-btn.is-active {
  border-color: var(--pf-primary-strong);
  color: var(--pf-primary);
  background: var(--pf-primary-soft);
}

.pf-library-age-grid {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 8px;
}

.pf-library-filter-toggle-wrap {
  display: none;
}

.pf-library-filter-toggle {
  width: 100%;
  border-radius: 10px;
  border: 1px solid var(--pf-border);
  background: rgba(20,52,33,0.9);
  color: var(--pf-text);
  font-size: 12px;
  font-weight: 650;
  text-align: left;
  padding: 9px 11px;
}

.pf-library-filter-toggle.is-open {
  border-color: var(--pf-primary-strong);
  color: var(--pf-primary);
  background: var(--pf-primary-soft);
}

.pf-library-filters-inline {
  display: grid;
  gap: 8px;
}

.pf-library-filters-label {
  margin: 0;
  color: var(--pf-text-dim);
  font-size: 11px;
  font-weight: 650;
}

.pf-library-problem-view-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
}

.pf-library-clear-btn {
  border-radius: 999px;
  border: 1px solid var(--pf-border);
  background: rgba(20,52,33,0.9);
  color: var(--pf-text-muted);
  font-size: 11px;
  font-weight: 650;
  padding: 6px 10px;
}

.pf-library-results-wrap {
  display: grid;
  gap: 10px;
}

.pf-library-result-card {
  border-radius: 14px;
  border: 1px solid var(--pf-border);
  background: linear-gradient(180deg, rgba(20,52,33,0.95) 0%, rgba(16,41,27,0.9) 100%);
  padding: 12px;
  cursor: pointer;
}

.pf-library-result-card:active {
  transform: scale(0.995);
}

.pf-library-result-title {
  margin: 0;
  font-size: 14px;
  font-weight: 700;
}

.pf-library-result-summary {
  margin: 6px 0 0;
  color: var(--pf-text-muted);
  font-size: 12px;
  line-height: 1.35;
  display: -webkit-box;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 2;
  overflow: hidden;
}

.pf-library-result-meta {
  margin: 7px 0 0;
  color: var(--pf-text-dim);
  font-size: 11px;
  line-height: 1.3;
}

.pf-library-result-badges {
  margin-top: 8px;
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}

.pf-library-result-badge {
  border-radius: 999px;
  border: 1px solid var(--pf-border);
  background: rgba(16,41,27,0.72);
  color: var(--pf-text-muted);
  font-size: 10px;
  font-weight: 650;
  padding: 4px 8px;
}

.pf-library-result-details {
  margin-top: 10px;
  border-top: 1px solid rgba(39, 92, 59, 0.45);
  padding-top: 10px;
  display: grid;
  gap: 8px;
}

.pf-library-result-detail-line {
  margin: 0;
  color: var(--pf-text-muted);
  font-size: 12px;
  line-height: 1.35;
}

.pf-library-result-detail-line strong {
  color: var(--pf-text);
  font-weight: 650;
}

.pf-library-empty {
  border-radius: 14px;
  border: 1px dashed var(--pf-border);
  background: rgba(15,37,24,0.72);
  color: var(--pf-text-muted);
  font-size: 12px;
  line-height: 1.4;
  padding: 12px;
}

.pf-bottom-nav {
  position: fixed;
  left: 50%;
  transform: translateX(-50%);
  bottom: calc(10px + env(safe-area-inset-bottom, 0px));
  width: min(520px, calc(100vw - 18px));
  border: 1px solid var(--pf-border);
  border-radius: 16px;
  background: var(--pf-bottom-nav);
  backdrop-filter: blur(12px);
  box-shadow: 0 14px 28px rgba(0,0,0,0.36);
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  padding: 5px;
  z-index: 50;
}

.pf-nav-item {
  position: relative;
  border: 0;
  border-radius: 12px;
  background: transparent;
  color: var(--pf-text-muted);
  display: grid;
  gap: 2px;
  justify-items: center;
  padding: 8px 2px 7px;
  font-size: 11px;
  font-weight: 600;
  width: 100%;
  min-width: 0;
}

.pf-nav-label {
  display: block;
  width: 100%;
  text-align: center;
  line-height: 1.15;
  font-size: 10px;
}

.pf-nav-icon {
  width: 20px;
  height: 20px;
  border-radius: 999px;
  border: 1px solid currentColor;
  display: grid;
  place-items: center;
  font-size: 10px;
  line-height: 1;
}

.pf-nav-item.is-active {
  color: var(--pf-primary);
  background: var(--pf-primary-soft);
  box-shadow: 0 0 0 1px var(--pf-primary-soft), 0 0 12px var(--pf-primary-glow);
}

.pf-nav-item.is-active::before {
  content: "";
  position: absolute;
  top: 0;
  left: 18%;
  right: 18%;
  height: 2px;
  border-radius: 999px;
  background: var(--pf-primary);
}

@media (orientation: portrait) {
  .pf-content {
    gap: 8px;
    padding-bottom: 108px;
  }

  .pf-header-card,
  .pf-card {
    padding: 12px;
  }

  .pf-section-title {
    margin: 1px 2px 0;
    font-size: 13px;
  }

  .pf-library-filter-toggle-wrap {
    display: block;
  }

  .pf-library-problem-grid,
  .pf-library-browse-grid {
    gap: 6px;
  }

  .pf-library-problem-btn {
    min-height: 58px;
    padding: 10px;
    font-size: 12px;
  }

  .pf-library-browse-btn {
    padding: 10px 9px;
    font-size: 11px;
  }

  .pf-library-result-card {
    padding: 9px 10px;
  }

  .pf-library-result-title {
    font-size: 13px;
  }

  .pf-library-result-summary {
    margin-top: 3px;
    font-size: 11px;
    -webkit-line-clamp: 1;
  }

  .pf-library-result-meta {
    margin-top: 4px;
    font-size: 10px;
  }

  .pf-library-result-badges {
    margin-top: 6px;
    gap: 4px;
  }

  .pf-library-result-badge {
    font-size: 9px;
    padding: 3px 6px;
  }

  .pf-home-secondary-grid {
    grid-template-columns: 1fr;
  }

  .pf-home-primary-btn {
    min-height: 72px;
  }

  .pf-home-secondary-btn {
    min-height: 56px;
  }
}
`;

function navigateTo(path: string) {
  if (window.location.pathname === path) return;
  window.location.assign(path);
}

function navigateToVisionBoard(boardId?: string) {
  const nextPath = boardId ? `${VISION_BOARD_PATH}?boardId=${encodeURIComponent(boardId)}` : VISION_BOARD_PATH;
  if (`${window.location.pathname}${window.location.search}` === nextPath) return;
  window.location.assign(nextPath);
}

function BoardPage({ onReplayTour }: { onReplayTour: () => void }) {
  const [recentBoards, setRecentBoards] = useState<SavedQuickBoard[]>(() => {
    if (typeof window === "undefined") return [];
    return loadAllBoards().slice(0, HOME_RECENT_BOARDS_LIMIT);
  });

  useEffect(() => {
    setRecentBoards(loadAllBoards().slice(0, HOME_RECENT_BOARDS_LIMIT));
  }, []);

  return (
    <>
      <div className="pf-header-card">
        <div className="pf-header-top">
          <div className="pf-wordmark">
            <div className="pf-wordmark-brand">
              <img className="pf-logo" src="/pv-logo-icon.svg" alt="PáircVision symbol" />
              <h1 className="pf-title">Páirc<span className="pf-title-vision">Vision</span></h1>
            </div>
          </div>
          <button
            type="button"
            className="pf-home-icon-btn"
            style={{ marginLeft: "auto", flexShrink: 0 }}
            onClick={() => navigateTo("/settings")}
            aria-label="Settings"
          >
            ⚙
          </button>
        </div>
        <p className="pf-subtitle pf-home-subtitle">Your Gaelic Games Coaching Hub</p>
        <p className="pf-home-tagline">Plan. Analyse. Improve.</p>
      </div>

      <p className="pf-section-title pf-home-section-title-actions">Plan</p>
      <div className="pf-card">
        <div className="pf-home-primary-wrap">
          <button type="button" className="pf-home-primary-btn" onClick={() => navigateTo("/vision-tactics/slate")}>
            <span className="pf-home-primary-label">Tactical Slate</span>
            <span className="pf-home-primary-sub">Draw tactics, animate movements and share your game plan.</span>
          </button>
        </div>
      </div>

      <p className="pf-section-title pf-home-section-title-actions">Capture &amp; Understand</p>
      <div className="pf-card">
        <div className="pf-home-primary-wrap">
          <button type="button" className="pf-home-primary-btn" onClick={() => navigateTo("/pro-tagger")}>
            <span className="pf-home-primary-label">Event Stats</span>
            <span className="pf-home-primary-sub">Track scores, kickouts, turnovers and match performance.</span>
          </button>
        </div>
        <div className="pf-home-secondary-grid pf-home-secondary-grid--single pf-home-secondary-after">
          <button type="button" className="pf-home-secondary-btn pf-home-tile--green" onClick={() => navigateTo("/pro-tagger?open=score-keeper")}>
            <span className="pf-home-tile-name">Score Keeper</span>
            <small>Keep score and share match updates.</small>
          </button>
        </div>
      </div>

      <p className="pf-section-title pf-home-section-title-actions">Remember</p>
      <div className="pf-card">
        <div className="pf-home-secondary-grid pf-home-secondary-grid--single">
          <button type="button" className="pf-home-secondary-btn pf-home-tile--purple" onClick={() => navigateTo("/notes")}>
            <span className="pf-home-tile-name">Notes</span>
            <small>Keep your coaching ideas organised.</small>
          </button>
        </div>
      </div>

      <div className="pf-card pf-card-soft">
        <p className="pf-card-title">Recent Slates</p>
        {recentBoards.length <= 0 ? (
          <p className="pf-card-text pf-home-recent-empty">
            No saved slates yet. Save one in Tactical Slate and it will appear here.
          </p>
        ) : (
          <div className="pf-list">
            {recentBoards.map((board) => (
              <button
                key={board.id}
                type="button"
                className="pf-list-item pf-list-item-soft pf-home-recent-item"
                onClick={() => navigateToVisionBoard(board.id)}
                title={board.name}
              >
                {board.name}
              </button>
            ))}
          </div>
        )}
      </div>
      <div style={{ textAlign: "center", paddingTop: "4px", paddingBottom: "8px" }}>
        <button type="button" className="pf-home-tour-btn" onClick={onReplayTour}>
          Take the Tour
        </button>
      </div>
    </>
  );
}

export function resolveInitialNotesPageState(): {
  notes: WrittenNote[];
  activeNoteId: string | null;
  titleDraft: string;
  bodyDraft: string;
  dateDraft: string;
  draftStore: NoteDraftStore;
} {
  const notes =
    typeof window === "undefined" ? [] : parseStoredWrittenNotes(window.localStorage.getItem(WRITTEN_NOTES_STORAGE_KEY));
  const draftStore = loadDraftStore();
  const key = draftStore.activeKey;
  const draft = key ? draftStore.drafts[key] : undefined;
  if (draft && key === NEW_NOTE_DRAFT_KEY) {
    return { notes, activeNoteId: null, titleDraft: draft.title, bodyDraft: draft.body, dateDraft: draft.selectedDate, draftStore };
  }
  if (draft && key && notes.some((note) => note.id === key)) {
    return { notes, activeNoteId: key, titleDraft: draft.title, bodyDraft: draft.body, dateDraft: draft.selectedDate, draftStore };
  }
  return { notes, activeNoteId: null, titleDraft: "", bodyDraft: "", dateDraft: "", draftStore };
}

function NotesPage() {
  const [initial] = useState(resolveInitialNotesPageState);
  const [notes, setNotes] = useState<WrittenNote[]>(initial.notes);
  const [activeNoteId, setActiveNoteId] = useState<string | null>(initial.activeNoteId);
  const [titleDraft, setTitleDraft] = useState(initial.titleDraft);
  const [bodyDraft, setBodyDraft] = useState(initial.bodyDraft);
  const [dateDraft, setDateDraft] = useState(initial.dateDraft);
  const [saveFeedback, setSaveFeedback] = useState<string | null>(null);
  const [confirmSheet, setConfirmSheet] = useState<ConfirmSheetProps | null>(null);
  const titleInputRef = useRef<HTMLInputElement | null>(null);
  const draftStoreRef = useRef<NoteDraftStore>(initial.draftStore);

  const draftKey = activeNoteId ?? NEW_NOTE_DRAFT_KEY;
  const activeSavedNote = activeNoteId ? notes.find((note) => note.id === activeNoteId) ?? null : null;
  const isDirty = isNoteDraftDirty(
    { title: titleDraft, body: bodyDraft, selectedDate: dateDraft },
    { title: activeSavedNote?.title ?? "", body: activeSavedNote?.body ?? "", selectedDate: activeSavedNote?.selectedDate ?? "" }
  );

  // Keep the unsaved-draft cache in sync with what's on screen so accidental
  // navigation, switching notes, or tapping "+ New Note" can never silently
  // wipe typed text. This cache is separate from the real notes list — only
  // Save Note ever writes there.
  useEffect(() => {
    draftStoreRef.current = withDraftPersisted(draftStoreRef.current, draftKey, isDirty, {
      title: titleDraft,
      body: bodyDraft,
      selectedDate: dateDraft,
    });
    saveDraftStore(draftStoreRef.current);
  }, [draftKey, titleDraft, bodyDraft, dateDraft, isDirty]);

  useEffect(() => {
    if (!saveFeedback) return;
    const timer = window.setTimeout(() => {
      setSaveFeedback(null);
    }, 2000);
    return () => {
      window.clearTimeout(timer);
    };
  }, [saveFeedback]);

  const startNewNote = () => {
    if (activeNoteId === null && isDirty) {
      // Already composing an unsaved new note — switching to "new" again
      // must not reset it out from under the coach.
      window.requestAnimationFrame(() => titleInputRef.current?.focus());
      return;
    }
    const draft = pickDraftForNew(draftStoreRef.current);
    setActiveNoteId(null);
    setTitleDraft(draft.title);
    setBodyDraft(draft.body);
    setDateDraft(draft.selectedDate);
    setSaveFeedback(null);
    window.requestAnimationFrame(() => {
      titleInputRef.current?.focus();
    });
  };

  const openNote = (note: WrittenNote) => {
    if (note.id === activeNoteId) {
      titleInputRef.current?.focus();
      return;
    }
    const draft = pickDraftForOpen(draftStoreRef.current, note);
    setActiveNoteId(note.id);
    setTitleDraft(draft.title);
    setBodyDraft(draft.body);
    setDateDraft(draft.selectedDate);
    setSaveFeedback(null);
  };

  const saveNote = () => {
    const nextNote = buildNoteToSave({
      activeNoteId,
      existingNote: activeSavedNote,
      titleDraft,
      bodyDraft,
      dateDraft,
      now: Date.now(),
    });
    if (!nextNote) {
      setSaveFeedback("Add a title or note before saving.");
      return;
    }
    const nextNotes = sanitizeWrittenNotes([nextNote, ...notes.filter((note) => note.id !== nextNote.id)]);
    if (!persistWrittenNotes(nextNotes)) {
      setSaveFeedback("Couldn't save — your device's storage is full or unavailable. Your text is still here, so try again in a moment.");
      return;
    }
    setNotes(nextNotes);
    setActiveNoteId(nextNote.id);
    draftStoreRef.current = withDraftResolved(draftStoreRef.current, draftKey);
    saveDraftStore(draftStoreRef.current);
    setSaveFeedback("Note saved");
  };

  const deleteNote = () => {
    if (!activeNoteId) return;
    const selected = notes.find((note) => note.id === activeNoteId);
    if (!selected) return;
    const idToDelete = activeNoteId;
    setConfirmSheet({
      message: `Delete "${selected.title || "Untitled note"}"?`,
      confirmLabel: "Delete",
      danger: true,
      onConfirm: () => {
        setConfirmSheet(null);
        const nextNotes = notes.filter((note) => note.id !== idToDelete);
        if (!persistWrittenNotes(nextNotes)) {
          setSaveFeedback("Couldn't delete — your device's storage is unavailable. Please try again.");
          return;
        }
        setNotes(nextNotes);
        draftStoreRef.current = withDraftResolved(draftStoreRef.current, idToDelete);
        saveDraftStore(draftStoreRef.current);
        startNewNote();
        setSaveFeedback("Note deleted");
      },
      onCancel: () => setConfirmSheet(null),
    });
  };

  const handleTitleChange = (value: string) => {
    if (value.length > MAX_NOTE_TITLE_LENGTH) {
      setTitleDraft(value.slice(0, MAX_NOTE_TITLE_LENGTH));
      setSaveFeedback(`Title trimmed to the ${MAX_NOTE_TITLE_LENGTH}-character limit.`);
    } else {
      setTitleDraft(value);
    }
  };

  const handleBodyChange = (value: string) => {
    if (value.length > MAX_NOTE_BODY_LENGTH) {
      setBodyDraft(value.slice(0, MAX_NOTE_BODY_LENGTH));
      setSaveFeedback(`Note trimmed to the ${MAX_NOTE_BODY_LENGTH.toLocaleString()}-character limit.`);
    } else {
      setBodyDraft(value);
    }
  };

  const showTitleCounter = titleDraft.length >= MAX_NOTE_TITLE_LENGTH * 0.8;
  const showBodyCounter = bodyDraft.length >= MAX_NOTE_BODY_LENGTH * 0.8;

  return (
    <>
      <div className="pf-header-card">
        <h1 className="pf-title">Notes</h1>
        <p className="pf-subtitle">Quick written notes from matches and training.</p>
      </div>

      <div className="pf-card pf-card-soft">
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "8px" }}>
          <p className="pf-card-title" style={{ margin: 0 }}>Saved Notes</p>
          <button type="button" className="pf-btn" onClick={startNewNote}>
            + New Note
          </button>
        </div>
        {notes.length === 0 ? (
          <p className="pf-card-text" style={{ marginTop: "10px" }}>
            No notes yet. Tap <strong>+ New Note</strong> to add your first coaching note.
          </p>
        ) : (
          <div className="pf-list">
            {notes.map((note) => {
              const preview = note.body.replace(/\s+/g, " ").trim();
              const dateLabel = note.selectedDate ? `📅 ${note.selectedDate}` : null;
              return (
                <button
                  key={note.id}
                  type="button"
                  className="pf-list-item pf-list-item-soft"
                  style={{
                    textAlign: "left",
                    display: "grid",
                    gap: "4px",
                    border: note.id === activeNoteId ? "1px solid rgba(124,255,114,0.58)" : undefined,
                  }}
                  onClick={() => openNote(note)}
                >
                  <strong style={{ fontSize: "13px" }}>{note.title || "Untitled note"}</strong>
                  <span style={{ fontSize: "11px", color: "#A9B8B0" }}>
                    {dateLabel ? `${dateLabel} · ` : ""}
                    Created {formatWrittenNoteTimestamp(note.createdAt)}
                  </span>
                  <span style={{ fontSize: "11px", color: "#A9B8B0" }}>
                    {preview.length > 0 ? `${preview.slice(0, 96)}${preview.length > 96 ? "…" : ""}` : "No body text"}
                  </span>
                </button>
              );
            })}
          </div>
        )}
      </div>

      <div
        className="pf-card"
        style={{
          paddingBottom: "max(14px, calc(env(safe-area-inset-bottom, 0px) + 12px))",
        }}
      >
        <p className="pf-card-title">{activeNoteId ? "Edit Note" : "New Note"}</p>
        <label style={{ display: "grid", gap: "6px", marginTop: "10px", fontSize: "12px", color: "var(--pf-text-muted)" }}>
          Title
          <input
            ref={titleInputRef}
            className="pf-search"
            placeholder="Title"
            value={titleDraft}
            onChange={(event) => handleTitleChange(event.target.value)}
          />
          {showTitleCounter ? (
            <span style={{ fontSize: "10px", color: "#A9B8B0", justifySelf: "end" }}>
              {titleDraft.length} / {MAX_NOTE_TITLE_LENGTH}
            </span>
          ) : null}
        </label>
        <label style={{ display: "grid", gap: "6px", marginTop: "10px", fontSize: "12px", color: "var(--pf-text-muted)" }}>
          Optional date
          <input
            type="date"
            className="pf-search"
            value={dateDraft}
            onChange={(event) => setDateDraft(event.target.value)}
          />
        </label>
        <label style={{ display: "grid", gap: "6px", marginTop: "10px", fontSize: "12px", color: "var(--pf-text-muted)" }}>
          Note
          <textarea
            value={bodyDraft}
            onChange={(event) => handleBodyChange(event.target.value)}
            placeholder="Write your match or training notes..."
            rows={7}
            style={{
              width: "100%",
              borderRadius: "12px",
              border: "1px solid var(--pf-border)",
              background: "rgba(16,41,27,0.9)",
              color: "var(--pf-text)",
              font: "inherit",
              lineHeight: 1.4,
              padding: "10px",
              resize: "vertical",
            }}
          />
          {showBodyCounter ? (
            <span style={{ fontSize: "10px", color: "#A9B8B0", justifySelf: "end" }}>
              {bodyDraft.length.toLocaleString()} / {MAX_NOTE_BODY_LENGTH.toLocaleString()}
            </span>
          ) : null}
        </label>
        <div style={{ display: "flex", gap: "8px", marginTop: "12px", flexWrap: "wrap" }}>
          <button type="button" className="pf-btn" onClick={saveNote}>
            Save Note
          </button>
          {activeNoteId ? (
            <button type="button" className="pf-btn" onClick={deleteNote}>
              Delete Note
            </button>
          ) : null}
        </div>
        {saveFeedback ? (
          <p className="pf-card-text" style={{ marginTop: "8px" }}>
            {saveFeedback}
          </p>
        ) : null}
      </div>
      {confirmSheet && <ConfirmSheet {...confirmSheet} />}
    </>
  );
}

function LibraryPage() {
  const [searchQuery, setSearchQuery] = useState("");
  const [selectedProblem, setSelectedProblem] = useState<ProblemTag | null>(null);
  const [selectedProblemTab, setSelectedProblemTab] = useState<ProblemTabId>("sessions");
  const [selectedQuickBrowse, setSelectedQuickBrowse] = useState<QuickBrowseId | null>(null);
  const [selectedSport, setSelectedSport] = useState<SportFilter | null>(null);
  const [selectedAge, setSelectedAge] = useState<AgeGroupFilter | null>(null);
  const [expandedItemIds, setExpandedItemIds] = useState<string[]>([]);
  const isUnderageQuickBrowse = selectedQuickBrowse === "underage";
  const activeProblemTab = PROBLEM_TAB_OPTIONS.find((tab) => tab.id === selectedProblemTab) ?? PROBLEM_TAB_OPTIONS[1];
  const selectedQuickBrowseCategory = selectedQuickBrowse ? (QUICK_BROWSE_CATEGORY_MAP[selectedQuickBrowse] ?? "all") : "all";
  const categoryFilter: LibraryCategory | "all" = selectedProblem ? activeProblemTab.category : selectedQuickBrowseCategory;
  const selectedProblemLabel = selectedProblem ? PROBLEM_LABELS[selectedProblem] : "";
  const selectedViewTitle = selectedProblem
    ? selectedProblemLabel
    : selectedQuickBrowse
      ? QUICK_BROWSE_TITLES[selectedQuickBrowse]
      : "";

  const filteredItems = useMemo(() => {
    const query = searchQuery.trim().toLowerCase();
    let next = [...LIBRARY_ITEMS];

    if (selectedProblem) {
      next = next.filter((item) => item.problemTags.includes(selectedProblem));
    }

    if (isUnderageQuickBrowse) {
      next = next.filter(
        (item) => item.category === "underage-club-development" || item.sectionLabel === "Underage & Club Development",
      );
    } else if (categoryFilter !== "all") {
      next = next.filter((item) => item.category === categoryFilter);
    }

    if (selectedSport) {
      const footballFamily = selectedSport === "gaelic-football" || selectedSport === "ladies-football";
      const oppositeFamily: SportFilter[] = footballFamily
        ? ["hurling", "camogie"]
        : ["gaelic-football", "ladies-football"];

      next = next.filter(
        (item) =>
          item.sports.includes(selectedSport) && !item.sports.some((sport) => oppositeFamily.includes(sport)),
      );
    }

    if (selectedAge) {
      next = next.filter((item) => item.ageGroups.includes(selectedAge));
    }

    if (query.length > 0) {
      next = next.filter((item) => {
        const searchableText = [
          item.title,
          item.summary,
          LIBRARY_CATEGORY_LABELS[item.category],
          ...item.sports.map((sport) => SPORT_LABELS[sport]),
          ...item.ageGroups.map((age) => AGE_LABELS[age]),
          ...item.problemTags.map((tag) => PROBLEM_LABELS[tag]),
          ...item.keywords,
        ]
          .join(" ")
          .toLowerCase();

        return searchableText.includes(query);
      });
    }

    return next;
  }, [categoryFilter, isUnderageQuickBrowse, searchQuery, selectedAge, selectedProblem, selectedSport]);

  const toggleSport = (sport: SportFilter) => {
    setSelectedSport((previous) => (previous === sport ? null : sport));
  };

  const toggleAge = (age: AgeGroupFilter) => {
    setSelectedAge((previous) => (previous === age ? null : age));
  };

  const toggleQuickBrowse = (id: QuickBrowseId) => {
    setExpandedItemIds([]);
    setSelectedProblem(null);
    setSelectedProblemTab("sessions");
    setSelectedSport(null);
    setSelectedAge(null);
    setSelectedQuickBrowse((previous) => (previous === id ? null : id));
  };

  const handleProblemTap = (problem: ProblemTag) => {
    setExpandedItemIds([]);
    setSelectedQuickBrowse(null);
    setSelectedSport(null);
    setSelectedAge(null);
    setSelectedProblemTab("sessions");
    setSelectedProblem((previous) => (previous === problem ? null : problem));
  };

  const clearFilteredView = () => {
    setSelectedProblem(null);
    setSelectedQuickBrowse(null);
    setSelectedSport(null);
    setSelectedAge(null);
    setSelectedProblemTab("sessions");
  };

  const toggleExpanded = (itemId: string) => {
    setExpandedItemIds((previous) =>
      previous.includes(itemId) ? previous.filter((id) => id !== itemId) : [...previous, itemId],
    );
  };

  const onResultCardKeyDown = (event: KeyboardEvent<HTMLDivElement>, itemId: string) => {
    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      toggleExpanded(itemId);
    }
  };

  return (
    <>
      <div className="pf-header-card">
        <h1 className="pf-title">Library</h1>
        <p className="pf-subtitle">Systems · Sessions · Plans</p>
      </div>

      <input
        className="pf-search"
        placeholder="Search systems, sessions, plans..."
        value={searchQuery}
        onChange={(event) => setSearchQuery(event.target.value)}
      />

      <p className="pf-section-title">Fix My Team</p>
      <div className="pf-card">
        <div className="pf-library-problem-grid">
          {PROBLEM_OPTIONS.map((problem) => {
            const isActive = selectedProblem === problem.id;
            return (
              <button
                key={problem.id}
                type="button"
                className={isActive ? "pf-library-problem-btn is-active" : "pf-library-problem-btn"}
                onClick={() => handleProblemTap(problem.id)}
              >
                {problem.label}
              </button>
            );
          })}
        </div>
      </div>

      <p className="pf-section-title">Quick Browse</p>
      <div className="pf-card">
        <div className="pf-library-browse-grid">
          {QUICK_BROWSE_OPTIONS.map((option) => {
            const isActive = !selectedProblem && selectedQuickBrowse === option.id;
            return (
              <button
                key={option.id}
                type="button"
                className={isActive ? "pf-library-browse-btn is-active" : "pf-library-browse-btn"}
                onClick={() => toggleQuickBrowse(option.id)}
              >
                {option.label}
              </button>
            );
          })}
        </div>
      </div>

      <p className="pf-section-title">Results</p>
      <div className="pf-card pf-library-results-wrap">
        {(selectedProblem || selectedQuickBrowse) ? (
          <div>
            <div className="pf-library-problem-view-head">
              <p className="pf-card-title">{selectedViewTitle}</p>
              <button type="button" className="pf-library-clear-btn" onClick={clearFilteredView}>
                Clear
              </button>
            </div>
            {selectedProblem ? (
              <div className="pf-tabs" role="tablist" aria-label="Problem categories">
                {PROBLEM_TAB_OPTIONS.map((tab) => {
                  const isActive = selectedProblemTab === tab.id;
                  return (
                    <button
                      key={tab.id}
                      type="button"
                      className={isActive ? "pf-tab is-active" : "pf-tab"}
                      onClick={() => setSelectedProblemTab(tab.id)}
                    >
                      {tab.label}
                    </button>
                  );
                })}
              </div>
            ) : null}
            {selectedQuickBrowse === "sport-filters" ? (
              <div className="pf-library-filters-inline">
                <p className="pf-library-filters-label">Sports</p>
                <div className="pf-library-chip-row">
                  {SPORT_FILTER_OPTIONS.map((sport) => {
                    const isActive = selectedSport === sport.id;
                    return (
                      <button
                        key={sport.id}
                        type="button"
                        className={isActive ? "pf-library-chip-btn is-active" : "pf-library-chip-btn"}
                        onClick={() => toggleSport(sport.id)}
                      >
                        {SPORT_FILTER_VIEW_LABELS[sport.id]}
                      </button>
                    );
                  })}
                </div>
              </div>
            ) : null}
            {selectedQuickBrowse === "underage" ? (
              <div className="pf-library-filters-inline">
                <p className="pf-library-filters-label">Sports</p>
                <div className="pf-library-chip-row">
                  {SPORT_FILTER_OPTIONS.map((sport) => {
                    const isActive = selectedSport === sport.id;
                    return (
                      <button
                        key={sport.id}
                        type="button"
                        className={isActive ? "pf-library-chip-btn is-active" : "pf-library-chip-btn"}
                        onClick={() => toggleSport(sport.id)}
                      >
                        {SPORT_FILTER_VIEW_LABELS[sport.id]}
                      </button>
                    );
                  })}
                </div>
                <p className="pf-library-filters-label">Age Groups</p>
                <div className="pf-library-age-grid">
                  {AGE_FILTER_OPTIONS.map((age) => {
                    const isActive = selectedAge === age.id;
                    return (
                      <button
                        key={age.id}
                        type="button"
                        className={isActive ? "pf-library-chip-btn is-active" : "pf-library-chip-btn"}
                        onClick={() => toggleAge(age.id)}
                      >
                        {age.label}
                      </button>
                    );
                  })}
                </div>
              </div>
            ) : null}
          </div>
        ) : null}

        {filteredItems.length === 0 ? (
          <div className="pf-library-empty">
            No content found for these filters. Clear one filter and try again.
          </div>
        ) : (
          filteredItems.map((item: LibraryItem) => {
            const isExpanded = expandedItemIds.includes(item.id);
            return (
              <div
                key={item.id}
                className="pf-library-result-card"
                role="button"
                tabIndex={0}
                onClick={() => toggleExpanded(item.id)}
                onKeyDown={(event) => onResultCardKeyDown(event, item.id)}
              >
                <p className="pf-library-result-title">{item.title}</p>
                <p className="pf-library-result-summary">{item.summary}</p>
                <p className="pf-library-result-meta">{LIBRARY_CATEGORY_LABELS[item.category]}</p>
                <div className="pf-library-result-badges">
                  {item.sports.map((sport) => (
                    <span key={`${item.id}-${sport}`} className="pf-library-result-badge">
                      {SPORT_FILTER_VIEW_LABELS[sport]}
                    </span>
                  ))}
                  {item.ageGroups.map((age) => (
                    <span key={`${item.id}-${age}`} className="pf-library-result-badge">
                      {AGE_LABELS[age]}
                    </span>
                  ))}
                </div>
                {(item.duration || item.difficulty) ? (
                  <div className="pf-library-result-badges">
                    {item.duration ? <span className="pf-library-result-badge">{item.duration}</span> : null}
                    {item.difficulty ? <span className="pf-library-result-badge">{item.difficulty}</span> : null}
                  </div>
                ) : null}
                {isExpanded ? (
                  <div className="pf-library-result-details">
                    <p className="pf-library-result-detail-line">
                      <strong>Setup:</strong> {item.setup}
                    </p>
                    <p className="pf-library-result-detail-line">
                      <strong>How it works:</strong> {item.howItWorks}
                    </p>
                    <p className="pf-library-result-detail-line">
                      <strong>Coaching points:</strong> {item.coachingPoints}
                    </p>
                    <p className="pf-library-result-detail-line">
                      <strong>Progression:</strong> {item.progression}
                    </p>
                    <p className="pf-library-result-detail-line">
                      <strong>Match use:</strong> {item.matchUse}
                    </p>
                  </div>
                ) : null}
              </div>
            );
          })
        )}
      </div>
    </>
  );
}

function SessionsPage() {
  return (
    <>
      <div className="pf-header-card">
        <h1 className="pf-title">Sessions</h1>
        <p className="pf-subtitle">Ready-to-run training sessions</p>
      </div>
      <button
        type="button"
        className="pf-btn"
        style={{ justifySelf: "start" }}
        onClick={() => navigateTo("/quickboard")}
      >
        + Create Session
      </button>
      <div className="pf-card">
        <p className="pf-card-title">Share your session</p>
        <p className="pf-card-text">Capture what worked and what to improve.</p>
        <button type="button" className="pf-btn" style={{ marginTop: "10px" }} onClick={() => navigateTo("/notes")}>
          Open Notes
        </button>
      </div>
      <div className="pf-card">
        <p className="pf-card-title">Categories</p>
        <div className="pf-list">
          {SESSION_CATEGORIES.map((item) => (
            <div key={item} className="pf-list-item">
              {item}
            </div>
          ))}
        </div>
      </div>
    </>
  );
}

function PlansPage() {
  return (
    <>
      <div className="pf-header-card">
        <h1 className="pf-title">Plans</h1>
        <p className="pf-subtitle">Pre-season to championship</p>
      </div>
      <div className="pf-card">
        <p className="pf-card-title">Plan Types</p>
        <div className="pf-list">
          {PLAN_TYPES.map((item) => (
            <div key={item} className="pf-list-item">
              {item}
            </div>
          ))}
        </div>
      </div>
    </>
  );
}

function renderPage(activeTab: PitchFlowTab, onReplayTour: () => void) {
  if (activeTab === "notes") return <NotesPage />;
  if (activeTab === "library") return <LibraryPage />;
  if (activeTab === "sessions") return <SessionsPage />;
  if (activeTab === "plans") return <PlansPage />;
  return <BoardPage onReplayTour={onReplayTour} />;
}

export default function PitchFlowCoachShell({ initialTab }: PitchFlowCoachShellProps) {
  const normalizedPath =
    typeof window === "undefined" ? "/board" : window.location.pathname.replace(/\/+$/, "") || "/";
  const activeNav: BottomNavItem["id"] =
    normalizedPath === "/vision-board" ||
    normalizedPath === "/flowlab" ||
    normalizedPath === "/quickboard" ||
    normalizedPath === "/simulator" ||
    normalizedPath === "/tacticalpad-lite" ||
    normalizedPath === "/tacticalpad-lite-clean" ||
    normalizedPath === "/whiteboard" ||
    normalizedPath === "/vision-tactics" ||
    normalizedPath.startsWith("/vision-tactics/")
      ? "flowlab"
      : normalizedPath === "/notes" ||
          normalizedPath === "/library" ||
          normalizedPath === "/sessions" ||
          normalizedPath === "/plans" ||
          initialTab === "notes" ||
          initialTab === "library" ||
          initialTab === "sessions" ||
          initialTab === "plans"
        ? "notes"
        : "home";

  const isHome = initialTab === "home";
  const [tourKey, setTourKey] = useState(0);

  function handleReplayTour() {
    if (typeof window !== "undefined") {
      window.localStorage.removeItem("paircvision_guided_tour_v1");
    }
    setTourKey((k) => k + 1);
  }

  return (
    <main className="pf-shell">
      <style>{SHELL_CSS}</style>
      <div className="pf-content" style={isHome ? { paddingBottom: 24 } : undefined}>{renderPage(initialTab, handleReplayTour)}</div>
      {!isHome && (
        <nav className="pf-bottom-nav" aria-label="Bottom navigation">
          {BOTTOM_NAV_ITEMS.map((item) => {
            const isActive = activeNav === item.id;
            return (
              <button
                key={item.id}
                type="button"
                className={isActive ? "pf-nav-item is-active" : "pf-nav-item"}
                onClick={() => navigateTo(item.path)}
              >
                <span className="pf-nav-icon" aria-hidden="true">
                  {item.short}
                </span>
                <span className="pf-nav-label">{item.label}</span>
              </button>
            );
          })}
        </nav>
      )}
      {isHome && <GuidedTour key={tourKey} />}
    </main>
  );
}
