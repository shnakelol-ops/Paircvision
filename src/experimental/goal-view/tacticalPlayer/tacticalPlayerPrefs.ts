// Tactical Player — per-device presentation preferences. Device level only:
// NOT part of a saved board (no playerTokenStyle / board-schema involvement).

export type TacticalPlayerSize = "small" | "normal" | "large";
export type TacticalPlayerAppearance = "classic" | "tacticalPlayer";

export type TacticalPlayerPrefs = {
  appearance: TacticalPlayerAppearance;
  size: TacticalPlayerSize;
  labels: boolean;
  arrows: boolean;
};

/** Owner-approved fixed player scales. */
export const TACTICAL_PLAYER_SCALE: Record<TacticalPlayerSize, number> = { small: 2.0, normal: 2.6, large: 3.0 };
export const TACTICAL_PLAYER_SIZES: readonly TacticalPlayerSize[] = ["small", "normal", "large"];
export const TACTICAL_PLAYER_SIZE_LABEL: Record<TacticalPlayerSize, string> = { small: "Small", normal: "Normal", large: "Large" };

export const TACTICAL_PLAYER_STORAGE_KEY = "paircvision_tactical_player_v1";

/** Classic stays the default for new users. */
export const DEFAULT_TACTICAL_PLAYER_PREFS: TacticalPlayerPrefs = {
  appearance: "classic",
  size: "normal",
  labels: true,
  arrows: true,
};

export function sanitizeTacticalPlayerPrefs(raw: unknown): TacticalPlayerPrefs {
  const d = DEFAULT_TACTICAL_PLAYER_PREFS;
  if (!raw || typeof raw !== "object") return { ...d };
  const r = raw as Record<string, unknown>;
  return {
    appearance: r.appearance === "tacticalPlayer" ? "tacticalPlayer" : "classic",
    size: r.size === "small" || r.size === "large" || r.size === "normal" ? r.size : d.size,
    labels: typeof r.labels === "boolean" ? r.labels : d.labels,
    arrows: typeof r.arrows === "boolean" ? r.arrows : d.arrows,
  };
}

type StorageLike = Pick<Storage, "getItem" | "setItem">;
const safeStorage = (): StorageLike | null => {
  try {
    return typeof localStorage === "undefined" ? null : localStorage;
  } catch {
    return null;
  }
};

export function loadTacticalPlayerPrefs(storage: StorageLike | null = safeStorage()): TacticalPlayerPrefs {
  if (!storage) return { ...DEFAULT_TACTICAL_PLAYER_PREFS };
  try {
    const text = storage.getItem(TACTICAL_PLAYER_STORAGE_KEY);
    return text ? sanitizeTacticalPlayerPrefs(JSON.parse(text)) : { ...DEFAULT_TACTICAL_PLAYER_PREFS };
  } catch {
    return { ...DEFAULT_TACTICAL_PLAYER_PREFS };
  }
}

export function saveTacticalPlayerPrefs(prefs: TacticalPlayerPrefs, storage: StorageLike | null = safeStorage()): void {
  if (!storage) return;
  try {
    storage.setItem(TACTICAL_PLAYER_STORAGE_KEY, JSON.stringify(prefs));
  } catch {
    /* private mode / quota: preferences are best-effort */
  }
}
