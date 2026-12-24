// @vitest-environment jsdom
//
// A saved-plays store that cannot be read is not an empty one, and damaged or
// surplus entries in a readable one are never dropped by a write.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  MAX_SCENARIOS,
  deleteScenario,
  duplicateScenario,
  isScenarioStoreUnreadable,
  listScenarios,
  renameScenario,
  tryDuplicateScenario,
  trySaveScenario,
  tryUpdateScenario,
  type TacticalScenarioContent,
} from "./tacticalPlayStorage";

const KEY = "paircvision-tp-scenarios";

beforeEach(() => window.localStorage.clear());
afterEach(() => vi.restoreAllMocks());

const content = (): TacticalScenarioContent => ({ tokens: [], routes: [], ballState: {}, passEvents: [], shotEvents: [] });
const play = (id: string) => ({ ...content(), id, name: `Play ${id}`, savedAt: 1 });
const raw = () => window.localStorage.getItem(KEY);
const seed = (value: unknown) => window.localStorage.setItem(KEY, JSON.stringify(value));
const stored = () => JSON.parse(raw()!) as unknown[];

describe.each([
  ["truncated JSON", '[{"id":"a","name":"Play a"'],
  ["a JSON object", '{"id":"a"}'],
  ["a JSON string", '"plays"'],
])("saved plays stored as %s", (_label, value) => {
  beforeEach(() => window.localStorage.setItem(KEY, value));

  it("are reported as unreadable, not as none", () => {
    expect(isScenarioStoreUnreadable()).toBe(true);
    expect(listScenarios()).toEqual([]);
  });

  it("are never overwritten by save, update, duplicate, rename or delete", () => {
    expect(trySaveScenario("New", content())).toEqual({ status: "failed", reason: "unreadable" });
    expect(tryUpdateScenario("a", content())).toEqual({ status: "failed", reason: "unreadable" });
    expect(tryDuplicateScenario("a")).toEqual({ status: "failed", reason: "unreadable" });
    expect(duplicateScenario("a")).toBeNull();
    expect(renameScenario("a", "x")).toBe(false);
    expect(deleteScenario("a")).toBe(false);
    expect(raw()).toBe(value);
  });
});

it("does not write when the store cannot be read at all", () => {
  seed([play("a")]);
  const before = raw();
  vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
    throw new DOMException("blocked", "SecurityError");
  });
  const write = vi.spyOn(Storage.prototype, "setItem");
  expect(trySaveScenario("New", content())).toEqual({ status: "failed", reason: "storage" });
  expect(deleteScenario("a")).toBe(false);
  expect(write).not.toHaveBeenCalled();
  vi.restoreAllMocks();
  expect(raw()).toBe(before);
});

describe("damaged entries", () => {
  const damaged = [null, "text", 7, { id: "no-name", tokens: [] }, { name: "no id" }];

  it("are hidden from the list and written back untouched by every write", () => {
    seed([...damaged, play("a")]);
    expect(listScenarios().map((s) => s.id)).toEqual(["a"]);
    expect(trySaveScenario("New", content()).status).toBe("saved");
    expect(tryUpdateScenario("a", content(), "Updated").status).toBe("saved");
    expect(tryDuplicateScenario("a").status).toBe("saved");
    expect(renameScenario("a", "Renamed")).toBe(true);
    expect(deleteScenario("a")).toBe(true);
    for (const entry of damaged) expect(stored()).toContainEqual(entry);
  });

  it("do not use up any of the play limit", () => {
    seed([...damaged, ...Array.from({ length: MAX_SCENARIOS - 1 }, (_, i) => play(String(i)))]);
    expect(trySaveScenario("Last", content()).status).toBe("saved");
    expect(trySaveScenario("Over", content())).toEqual({ status: "failed", reason: "limit" });
  });
});

it("keeps every play when more than the limit is already stored", () => {
  seed(Array.from({ length: MAX_SCENARIOS + 5 }, (_, i) => play(String(i))));
  expect(listScenarios()).toHaveLength(MAX_SCENARIOS + 5);
  expect(trySaveScenario("Over", content())).toEqual({ status: "failed", reason: "limit" });
  expect(renameScenario("0", "Renamed")).toBe(true);
  expect(tryUpdateScenario("1", content()).status).toBe("saved");
  expect(stored()).toHaveLength(MAX_SCENARIOS + 5);
  expect(deleteScenario("2")).toBe(true);
  expect(stored()).toHaveLength(MAX_SCENARIOS + 4);
});
