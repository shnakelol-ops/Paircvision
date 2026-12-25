// @vitest-environment jsdom
/**
 * Coordinate repair safety: eligibility enforced by the storage operation, no
 * change without a verified safety copy, and undo only from that copy.
 */
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  PRO_TAGGER_MATCHES_STORAGE_KEY as KEY,
  planProTaggerImport,
  readProTaggerMatches,
  type ProTaggerSavedMatch,
} from "./pro-tagger-storage";
import {
  COORDINATE_BUG_FROM,
  COORDINATE_BUG_UNTIL,
  PRO_TAGGER_COORDINATE_BACKUP_STORAGE_KEY as COPIES,
  readProTaggerCoordinateRepairBackups,
  repairEligibility,
  repairProTaggerMatchById,
  restoreProTaggerMatchById,
} from "./pro-tagger-coordinate-repair";
import { ProTaggerSavedMatchesScreen } from "./ProTaggerSavedMatchesScreen";

const IN = Date.UTC(2026, 5, 15);
const AFTER = Date.UTC(2026, 8, 1);

const ev = (id: string, ny: number, createdAt = IN) =>
  ({ id, kind: "POINT", type: "POINT", teamSide: "FOR", nx: 0.7, ny, x: 0.7, y: ny, createdAt }) as never;

function match(over: Partial<ProTaggerSavedMatch> = {}): ProTaggerSavedMatch {
  return {
    id: "m1", createdAt: IN, homeTeamName: "Ballyboden", awayTeamName: "Na Fianna", venue: "v",
    sport: "gaelic", matchType: "league", halfDurationMinutes: 30, scorelineSnapshot: "s",
    eventCount: 2, events: [ev("a", 0.335), ev("b", 0.9)],
    homeSquad: {}, awaySquad: {}, homeSquadLiveState: [], awaySquadLiveState: [],
    restoreContext: { matchState: "FULL_TIME", currentHalf: 2, matchTimeSeconds: 0, firstHalfAttackingDirection: "right" },
    ...over,
  } as unknown as ProTaggerSavedMatch;
}

const put = (...m: ProTaggerSavedMatch[]) => window.localStorage.setItem(KEY, JSON.stringify(m));
const raw = () => window.localStorage.getItem(KEY);
const only = () => readProTaggerMatches()[0]!;

/** Makes writes to one key fail ("throw") or be silently lost ("drop"). */
function breakWrites(key: string, mode: "throw" | "drop") {
  const original = Storage.prototype.setItem;
  vi.spyOn(Storage.prototype, "setItem").mockImplementation(function (this: Storage, k: string, v: string) {
    if (k !== key) return original.call(this, k, v);
    if (mode === "throw") throw new DOMException("full", "QuotaExceededError");
  });
}

beforeEach(() => window.localStorage.clear());
afterEach(() => { cleanup(); vi.restoreAllMocks(); });

describe("eligibility is enforced by the repair operation", () => {
  it.each([
    ["captured wholly while the bug was live", match(), "eligible"],
    ["first instant of the range", match({ createdAt: COORDINATE_BUG_FROM, events: [] }), "eligible"],
    ["the instant the fix merged", match({ createdAt: COORDINATE_BUG_UNTIL, events: [] }), "outside-range"],
    ["captured after the fix", match({ createdAt: AFTER, events: [ev("a", 0.2, AFTER)] }), "outside-range"],
    ["resumed after the fix", match({ events: [ev("a", 0.2), ev("b", 0.3, AFTER)] }), "mixed"],
    ["an event with no time", match({ events: [ev("a", 0.2, Number.NaN)] }), "unknown"],
    ["stamped as a current capture", match({ captureGeometry: 2 }), "current-capture"],
  ] as const)("%s", (_name, m, expected) => {
    put(m);
    expect(repairEligibility(only())).toBe(expected);
    const before = raw();
    const result = repairProTaggerMatchById("m1");
    expect(result.ok).toBe(expected === "eligible");
    if (expected !== "eligible") {
      expect(raw()).toBe(before);
      expect(window.localStorage.getItem(COPIES)).toBeNull();
    }
  });
});

describe("no repair without a verified safety copy", () => {
  it.each(["throw", "drop"] as const)("copy write %ss: the match is unchanged", (mode) => {
    put(match());
    const before = raw();
    breakWrites(COPIES, mode);
    expect(repairProTaggerMatchById("m1")).toEqual({ ok: false, reason: "no-safety-copy" });
    expect(raw()).toBe(before);
  });

  it("an unreadable copy store is never overwritten", () => {
    put(match());
    window.localStorage.setItem(COPIES, "{not json");
    const before = raw();
    expect(repairProTaggerMatchById("m1")).toEqual({ ok: false, reason: "no-safety-copy" });
    expect(raw()).toBe(before);
    expect(window.localStorage.getItem(COPIES)).toBe("{not json");
  });

  it("earlier copies are never evicted", () => {
    const old = Array.from({ length: 45 }, (_, i) => ({ matchId: `old-${i}`, backedUpAt: i, match: match({ id: `old-${i}` }) }));
    window.localStorage.setItem(COPIES, JSON.stringify(old));
    put(match());
    expect(repairProTaggerMatchById("m1").ok).toBe(true);
    expect(readProTaggerCoordinateRepairBackups()).toHaveLength(46);
  });

  it("if the repaired match cannot be saved, nothing is left behind", () => {
    put(match());
    const before = raw();
    breakWrites(KEY, "throw");
    expect(repairProTaggerMatchById("m1")).toMatchObject({ ok: false, reason: "save-failed" });
    expect(raw()).toBe(before);
    expect(readProTaggerCoordinateRepairBackups()).toHaveLength(0);
  });
});

describe("undo restores only from the safety copy", () => {
  const repair = () => { put(match()); expect(repairProTaggerMatchById("m1").ok).toBe(true); };
  const appliedAt = () => only().coordinateRepair!.appliedAt;
  const edit = (change: (m: ProTaggerSavedMatch) => ProTaggerSavedMatch) => put(change(only()));
  const refused = (reason: string) => {
    const before = raw();
    expect(restoreProTaggerMatchById("m1")).toEqual({ ok: false, reason });
    expect(raw()).toBe(before);
  };

  it("returns every position exactly and clears the marker", () => {
    repair();
    expect(restoreProTaggerMatchById("m1").ok).toBe(true);
    expect(only().events).toEqual(match().events);
    expect(only().coordinateRepair).toBeUndefined();
  });

  it("leaves events logged after the repair where they are", () => {
    repair();
    edit((m) => ({ ...m, events: [...m.events, ev("c", 0.1, appliedAt() + 1)] }));
    expect(restoreProTaggerMatchById("m1").ok).toBe(true);
    expect(only().events.map((e) => (e as { ny?: number }).ny)).toEqual([0.335, 0.9, 0.1]);
  });

  it("undoes a repair wrongly applied to a match captured after the fix", () => {
    const original = match({ createdAt: AFTER, events: [ev("a", 0.335, AFTER)] });
    window.localStorage.setItem(COPIES, JSON.stringify([{ matchId: "m1", backedUpAt: AFTER + 1, match: original }]));
    put({ ...original, events: [ev("a", 1 - 0.335, AFTER)], coordinateRepair: { version: 1, appliedAt: AFTER + 2 } });
    expect(restoreProTaggerMatchById("m1").ok).toBe(true);
    expect((only().events[0] as { ny?: number }).ny).toBe(0.335);
  });

  it("never reconstructs when the copy is gone", () => {
    repair();
    window.localStorage.removeItem(COPIES);
    refused("no-original-copy");
  });

  it("refuses when a position no longer matches the copy", () => {
    repair();
    edit((m) => ({ ...m, events: [ev("a", 0.5), m.events[1]!] }));
    refused("ambiguous");
  });

  it("refuses when an older event is not in the copy", () => {
    repair();
    edit((m) => ({ ...m, events: [...m.events, ev("z", 0.1, IN)] }));
    refused("ambiguous");
  });

  it("needs its own safety copy before changing anything", () => {
    repair();
    breakWrites(COPIES, "throw");
    refused("no-safety-copy");
  });
});

describe("the new fields survive import", () => {
  it.each([{ captureGeometry: 2 }, { coordinateRepair: { version: 1, appliedAt: 5 } }])("%o", (field) => {
    const file = JSON.parse(JSON.stringify(match(field)));
    expect(planProTaggerImport(file, [])).toMatchObject({ kind: "new", match: field });
    expect(planProTaggerImport(file, [match({ venue: "other" })])).toMatchObject({ kind: "conflict", match: field });
  });
});

describe("Saved Matches", () => {
  const show = () => render(<ProTaggerSavedMatchesScreen onOpen={vi.fn()} onReview={vi.fn()} onBack={vi.fn()} />);
  const repairButton = () => screen.queryByRole("button", { name: "Repair mirrored Event Stats locations" });
  const undoButton = () => screen.queryByRole("button", { name: "Undo Event Stats location repair" });
  const click = (name: string) => fireEvent.click(screen.getByRole("button", { name }));

  it("offers no repair on a match captured after the fix", () => {
    put(match({ createdAt: AFTER, events: [ev("a", 0.2, AFTER)] }));
    show();
    expect(repairButton()).toBeNull();
    expect(undoButton()).toBeNull();
  });

  it("asks first, repairs on confirmation, and can undo", () => {
    put(match());
    const before = raw();
    show();
    fireEvent.click(repairButton()!);
    expect(screen.getByRole("dialog").textContent).toContain("The date does not prove it did");
    click("Cancel");
    expect(raw()).toBe(before);
    fireEvent.click(repairButton()!);
    click("Repair");
    expect(only().coordinateRepair).toBeDefined();
    expect(repairButton()).toBeNull();
    fireEvent.click(undoButton()!);
    click("Undo repair");
    expect(only().events).toEqual(match().events);
  });

  it("says when a repair on a later match cannot be undone", () => {
    put(match({ createdAt: AFTER, events: [ev("a", 0.2, AFTER)], coordinateRepair: { version: 1, appliedAt: AFTER + 1 } }));
    show();
    expect(screen.getByText(/No safety copy on this device/)).toBeTruthy();
    expect(undoButton()).toBeNull();
  });

  it("explains why a resumed match is not offered the repair", () => {
    put(match({ events: [ev("a", 0.2), ev("b", 0.3, AFTER)] }));
    show();
    expect(repairButton()).toBeNull();
    expect(screen.getByText(/both before and after the pitch fix/)).toBeTruthy();
  });
});
