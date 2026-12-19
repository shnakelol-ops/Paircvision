import type { Doc } from "./engine/types";
/**
 * In-session annotation drafts, keyed by video + frame time. They let a coach leave the editor ("Keep draft"),
 * carry on with clips, and come back to the same frame without redoing the annotations.
 * Deliberately memory-only in Phase 1: a draft is lost on reload, and the editor says so when it is kept.
 */
const store = new Map<string, Doc>();
export const draftKey = (sourceKey: string, time: number) => `${sourceKey}@${time.toFixed(3)}`;
export const saveDraft = (key: string, doc: Doc) => { store.set(key, JSON.parse(JSON.stringify(doc))); };
export const loadDraft = (key: string): Doc | null => { const d = store.get(key); return d ? JSON.parse(JSON.stringify(d)) : null; };
export const clearDraft = (key: string) => { store.delete(key); };
export const draftCount = () => store.size;
