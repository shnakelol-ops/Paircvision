// @vitest-environment jsdom
//
// Importing a match file must never replace a different saved version of it.
// The sheet and the file input are driven through the real Options screen
// against jsdom's localStorage.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";

import { buildBackupFile, serializeBackupFile } from "../backup/backup-build";
import { parseBackupFile } from "../backup/backup-validate";
import { restoreBackupReplace } from "../backup/backup-restore";
import { ProTaggerOptionsScreen } from "./ProTaggerOptionsScreen";
import { ProTaggerSavedMatchesScreen } from "./ProTaggerSavedMatchesScreen";
import {
  PRO_TAGGER_MATCHES_STORAGE_KEY,
  matchProvenanceKey,
  planProTaggerImport,
  readProTaggerMatches,
  selectMostRecentInProgressMatch,
  type ProTaggerSavedMatch,
} from "./pro-tagger-storage";

beforeEach(() => window.localStorage.clear());
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

function events(count: number): ProTaggerSavedMatch["events"] {
  return Array.from({ length: count }, (_, i) => ({ id: `e${i}`, kind: "POINT" })) as unknown as ProTaggerSavedMatch["events"];
}

function match(overrides: Partial<ProTaggerSavedMatch> = {}): ProTaggerSavedMatch {
  return {
    id: "match-1",
    createdAt: 1000,
    updatedAt: 5000,
    homeTeamName: "Ardcarrig Gaels",
    awayTeamName: "Knockmeal Harps",
    venue: "Home",
    sport: "gaelic",
    matchType: "league",
    halfDurationMinutes: 30,
    scorelineSnapshot: "Ardcarrig Gaels 0-04 (4) v Knockmeal Harps 0-02 (2)",
    eventCount: 6,
    events: events(6),
    homeSquad: { id: "home-squad", teamSide: "HOME", players: [] },
    awaySquad: { id: "away-squad", teamSide: "AWAY", players: [] },
    homeSquadLiveState: [],
    awaySquadLiveState: [],
    restoreContext: { matchState: "FULL_TIME", currentHalf: 2, matchTimeSeconds: 0, firstHalfAttackingDirection: "right" },
    ...overrides,
  };
}

const HALF_TIME = { matchState: "HALF_TIME", currentHalf: 1, matchTimeSeconds: 1800, firstHalfAttackingDirection: "right" } as const;

/** The file exported at half time: same match, older, fewer events. */
const olderExport = () => match({ updatedAt: 2000, events: events(2), eventCount: 2, restoreContext: HALF_TIME });

function seed(...records: unknown[]): string {
  const raw = JSON.stringify(records);
  window.localStorage.setItem(PRO_TAGGER_MATCHES_STORAGE_KEY, raw);
  return raw;
}

const rawStore = () => window.localStorage.getItem(PRO_TAGGER_MATCHES_STORAGE_KEY);

function chooseFile(record: unknown) {
  const onImported = vi.fn<(m: ProTaggerSavedMatch) => void>();
  const view = render(<ProTaggerOptionsScreen onBack={() => {}} onImported={onImported} />);
  fireEvent.click(screen.getByText("Import Match JSON"));
  const input = view.container.querySelector('input[type="file"]') as HTMLInputElement;
  const file = new File([JSON.stringify(record)], "match.json", { type: "application/json" });
  fireEvent.change(input, { target: { files: [file] } });
  return onImported;
}

const sheetTitle = () => screen.findByText("This match is already saved");

describe("planProTaggerImport", () => {
  const saved = match();

  it.each([
    ["an older file with fewer events", olderExport()],
    ["a corrected file with fewer events and a later updatedAt", match({ updatedAt: 9000, events: events(5), eventCount: 5 })],
    ["a file with more events", match({ updatedAt: 9000, events: events(8), eventCount: 8 })],
    ["a file differing only inside one event", match({ events: events(6).map((e, i) => (i === 0 ? { ...e, kind: "WIDE" } : e)) as ProTaggerSavedMatch["events"] })],
    ["a file with no updatedAt and different content", match({ updatedAt: undefined, venue: "Away" })],
  ])("treats %s as a conflict under a new id", (_label, candidate) => {
    const plan = planProTaggerImport(candidate, [saved]);
    expect(plan.kind).toBe("conflict");
    if (plan.kind !== "conflict") return;
    expect(plan.existing).toBe(saved);
    expect(plan.match.id).not.toBe(saved.id);
    expect(plan.match.id.startsWith("match-1-imported-")).toBe(true);
  });

  it("recognises identical content whatever the updatedAt and key order", () => {
    const reordered = Object.fromEntries(Object.entries(match({ updatedAt: 1 })).reverse()) as ProTaggerSavedMatch;
    expect(planProTaggerImport(reordered, [saved])).toEqual({ kind: "already-saved", existing: saved });
  });

  it("recognises a file already imported as a copy, so it is not added twice", () => {
    const copy = { ...olderExport(), id: "match-1-imported-77" };
    expect(planProTaggerImport(olderExport(), [saved, copy])).toEqual({ kind: "already-saved", existing: copy });
  });

  it("keeps an unrelated match that happens to share the id", () => {
    const plan = planProTaggerImport(match({ homeTeamName: "Drumcolla Óg", createdAt: 2 }), [saved]);
    expect(plan.kind).toBe("different-match");
  });

  it("asks about a changed version even when only a copy of the match is left", () => {
    const copy = { ...olderExport(), id: "match-1-imported-77" };
    const plan = planProTaggerImport(match(), [copy]);
    expect(plan.kind).toBe("conflict");
    expect(plan.kind === "conflict" && plan.match.id).toBe("match-1");
  });

  it("asks when only the team names differ, because it is still the same match", () => {
    expect(planProTaggerImport(match({ awayTeamName: "Knockmeal" }), [saved]).kind).toBe("conflict");
  });

  it("gives every version of a match one provenance key, and an unrelated match another", () => {
    const key = matchProvenanceKey(saved);
    expect(matchProvenanceKey({ id: "match-1-imported-77", createdAt: 1000 })).toBe(key);
    expect(matchProvenanceKey({ id: "match-1-imported-77-imported-88", createdAt: 1000 })).toBe(key);
    expect(matchProvenanceKey({ id: "match-1-imported-77", createdAt: 2 })).not.toBe(key);
  });

  it("never produces an id that is already taken", () => {
    vi.spyOn(Date, "now").mockReturnValue(500);
    const taken = { ...match({ venue: "Third" }), id: "match-1-imported-500" };
    const plan = planProTaggerImport(olderExport(), [saved, taken]);
    expect(plan.kind === "conflict" && plan.match.id).toBe("match-1-imported-501");
  });
});

describe("Import Match JSON", () => {
  it("does not replace the finished match with its older export", async () => {
    const before = seed(match());
    const onImported = chooseFile(olderExport());
    await sheetTitle();
    expect(rawStore()).toBe(before);
    expect(onImported).not.toHaveBeenCalled();
    expect(screen.getByRole("dialog").textContent).toContain("Full Time · 6 events");
    expect(screen.getByRole("dialog").textContent).toContain("Half Time · 2 events");
  });

  it("leaves storage byte-for-byte unchanged when the coach chooses not to import", async () => {
    const before = seed(match());
    const onImported = chooseFile(olderExport());
    await sheetTitle();
    fireEvent.click(screen.getByText("Don't import"));
    expect(screen.queryByText("This match is already saved")).toBeNull();
    expect(rawStore()).toBe(before);
    expect(onImported).not.toHaveBeenCalled();
  });

  it("adds a copy on request and keeps the saved match exactly as it was", async () => {
    seed(match());
    const onImported = chooseFile(olderExport());
    await sheetTitle();
    fireEvent.click(screen.getByText("Import as a copy"));

    const stored = readProTaggerMatches();
    expect(stored).toHaveLength(2);
    expect(stored.find((m) => m.id === "match-1")).toEqual(match());
    const copy = stored.find((m) => m.id !== "match-1")!;
    expect(copy.events).toHaveLength(2);
    expect(copy.updatedAt).toBe(2000);
    expect(onImported).toHaveBeenCalledWith(copy);
  });

  it.each([
    ["an older export", olderExport()],
    ["an unrelated match sharing the id", match({ homeTeamName: "Drumcolla Óg", createdAt: 2 })],
  ])("adds %s once however often the file is imported", async (_label, file) => {
    seed(match());
    const first = chooseFile(file);
    if (file.createdAt === 1000) {
      await sheetTitle();
      fireEvent.click(screen.getByText("Import as a copy"));
    }
    await waitFor(() => expect(first).toHaveBeenCalled());
    const afterFirst = rawStore();
    cleanup();

    const second = chooseFile(file);
    await waitFor(() => expect(second).toHaveBeenCalled());
    expect(screen.queryByText("This match is already saved")).toBeNull();
    expect(rawStore()).toBe(afterFirst);
    expect(new Set(readProTaggerMatches().map((m) => m.id)).size).toBe(2);
  });

  it("does not let an older in-progress copy take over Resume from a match in play", async () => {
    const live = match({ id: "live", updatedAt: 8000, restoreContext: HALF_TIME });
    seed(live, match());
    chooseFile(olderExport());
    await sheetTitle();
    fireEvent.click(screen.getByText("Import as a copy"));
    expect(selectMostRecentInProgressMatch(readProTaggerMatches())!.id).toBe("live");
  });

  it("writes nothing when the file is already saved, and opens the saved match", async () => {
    const before = seed(match());
    const onImported = chooseFile(match({ updatedAt: 1 }));
    await waitFor(() => expect(onImported).toHaveBeenCalledWith(match()));
    expect(rawStore()).toBe(before);
  });

  it("imports a match that is not on the device without asking", async () => {
    const onImported = chooseFile(match());
    await waitFor(() => expect(onImported).toHaveBeenCalled());
    expect(screen.queryByText("This match is already saved")).toBeNull();
    expect(readProTaggerMatches().map((m) => m.id)).toEqual(["match-1"]);
  });

  it("reports a full store and leaves the saved match unchanged", async () => {
    const before = seed(match());
    const onImported = chooseFile(olderExport());
    await sheetTitle();
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new DOMException("full", "QuotaExceededError");
    });
    fireEvent.click(screen.getByText("Import as a copy"));
    expect(screen.getByText(/Import not saved/)).toBeTruthy();
    expect(rawStore()).toBe(before);
    expect(onImported).not.toHaveBeenCalled();
  });

  it("never writes over an unreadable store", async () => {
    window.localStorage.setItem(PRO_TAGGER_MATCHES_STORAGE_KEY, "{not json");
    const onImported = chooseFile(match());
    await screen.findByText(/Import not saved/);
    expect(rawStore()).toBe("{not json");
    expect(onImported).not.toHaveBeenCalled();
  });

  it("keeps a damaged record that shares the file's id", async () => {
    const damaged = { id: "match-1", note: "damaged" };
    seed(damaged);
    const onImported = chooseFile(match());
    await waitFor(() => expect(onImported).toHaveBeenCalled());
    const stored = JSON.parse(rawStore()!) as unknown[];
    expect(stored).toHaveLength(2);
    expect(stored).toContainEqual(damaged);
  });
});

describe("Backup and restore", () => {
  it("brings back the original and the copy exactly, and still knows the file", () => {
    const copy = { ...olderExport(), id: "match-1-imported-77" };
    const before = seed(copy, match());
    const parsed = parseBackupFile(serializeBackupFile(buildBackupFile(window.localStorage)));
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    window.localStorage.clear();
    expect(restoreBackupReplace(parsed.file, window.localStorage).ok).toBe(true);
    expect(rawStore()).toBe(before);
    expect(planProTaggerImport(olderExport(), readProTaggerMatches()).kind).toBe("already-saved");
  });
});

describe("Saved Matches list", () => {
  it("labels the imported copy so it can be told apart", () => {
    seed(match(), { ...olderExport(), id: "match-1-imported-77" });
    render(<ProTaggerSavedMatchesScreen onBack={() => {}} onOpen={() => {}} onReview={() => {}} />);
    expect(screen.getAllByText("Imported copy")).toHaveLength(1);
  });

  it("does not call an unrelated match that shared an id a copy", () => {
    seed(match(), match({ id: "match-1-imported-77", homeTeamName: "Drumcolla Óg", createdAt: 2 }));
    render(<ProTaggerSavedMatchesScreen onBack={() => {}} onOpen={() => {}} onReview={() => {}} />);
    expect(screen.queryByText("Imported copy")).toBeNull();
  });
});
