// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SAVED_MATCHES_STORAGE_KEY } from "../core/stats/saved-match";
import { PRO_TAGGER_MATCHES_STORAGE_KEY, isValidProMatch, readProTaggerMatches } from "../pro-tagger/pro-tagger-storage";
import {
  SCORE_KEEPER_MATCHES_STORAGE_KEY,
  deleteScoreKeeperMatch,
  isValidScoreKeeperMatch,
  newScoreKeeperMatch,
  readScoreKeeperMatches,
  saveScoreKeeperMatch,
  selectInProgressScoreKeeperMatch,
  type ScoreKeeperMatch,
} from "./score-keeper-storage";

function match(overrides: Partial<ScoreKeeperMatch> = {}): ScoreKeeperMatch {
  return {
    ...newScoreKeeperMatch({
      sport: "gaelic", venue: "Kilfinane", matchType: "league", halfDurationMinutes: 30,
      home: { name: "Ballylanders", primaryColour: "#7f1d1d", secondaryColour: "#ffffff" },
      away: { name: "Galbally" },
    }, 1000),
    matchState: "FIRST_HALF",
    events: [{ id: "e1", kind: "POINT", teamSide: "FOR", half: 1, matchClockSeconds: 61, createdAt: 2 }],
    ...overrides,
  };
}

const store = () => JSON.parse(window.localStorage.getItem(SCORE_KEEPER_MATCHES_STORAGE_KEY) ?? "null");

beforeEach(() => window.localStorage.clear());
afterEach(() => vi.restoreAllMocks());

describe("Score Keeper storage", () => {
  it("upserts by id and stamps updatedAt — saving twice never duplicates", () => {
    const m = match();
    expect(saveScoreKeeperMatch(m).ok).toBe(true);
    expect(saveScoreKeeperMatch({ ...m, events: [] }).ok).toBe(true);
    expect(store()).toHaveLength(1);
    const [read] = readScoreKeeperMatches();
    expect(read.events).toEqual([]);
    expect(typeof read.updatedAt).toBe("number");
  });

  it("round-trips every field it stores", () => {
    const m = match({ shootingComplete: { HT: true }, matchState: "HALF_TIME", clockSeconds: 1800 });
    saveScoreKeeperMatch(m);
    const [read] = readScoreKeeperMatches();
    expect({ ...read, updatedAt: undefined }).toEqual({ ...m, updatedAt: undefined });
  });

  it("never overwrites an unreadable store", () => {
    window.localStorage.setItem(SCORE_KEEPER_MATCHES_STORAGE_KEY, "{not json");
    expect(saveScoreKeeperMatch(match())).toEqual({ ok: false, reason: "unreadable" });
    expect(window.localStorage.getItem(SCORE_KEEPER_MATCHES_STORAGE_KEY)).toBe("{not json");
  });

  it("keeps malformed records in place when saving or deleting", () => {
    window.localStorage.setItem(SCORE_KEEPER_MATCHES_STORAGE_KEY, JSON.stringify([{ junk: true }]));
    const m = match();
    saveScoreKeeperMatch(m);
    expect(store()).toHaveLength(2);
    expect(readScoreKeeperMatches()).toHaveLength(1);
    expect(deleteScoreKeeperMatch(m.id).ok).toBe(true);
    expect(store()).toEqual([{ junk: true }]);
  });

  it("reports a full device as 'full' and leaves storage as it was", () => {
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new DOMException("quota", "QuotaExceededError");
    });
    expect(saveScoreKeeperMatch(match())).toEqual({ ok: false, reason: "full" });
    expect(window.localStorage.getItem(SCORE_KEEPER_MATCHES_STORAGE_KEY)).toBeNull();
  });

  it("rejects events that are not one of the five Score Keeper outcomes", () => {
    expect(isValidScoreKeeperMatch(match())).toBe(true);
    const bad = match({ events: [{ id: "x", kind: "KICKOUT_WON", teamSide: "FOR", half: 1, matchClockSeconds: 1, createdAt: 1 } as never] });
    expect(isValidScoreKeeperMatch(bad)).toBe(false);
  });

  it("stores no pitch location, player or scoring method", () => {
    saveScoreKeeperMatch(match());
    const [event] = store()[0].events;
    expect(Object.keys(event).sort()).toEqual(["createdAt", "half", "id", "kind", "matchClockSeconds", "teamSide"]);
  });

  it("delete reports not-found for an unknown id", () => {
    expect(deleteScoreKeeperMatch("nope")).toEqual({ ok: false, reason: "not-found" });
  });

  it("selects the most recently touched match that has not reached full time", () => {
    const a = match({ id: "a", updatedAt: 10 });
    const b = match({ id: "b", updatedAt: 30, matchState: "FULL_TIME" });
    const c = match({ id: "c", updatedAt: 20, matchState: "HALF_TIME" });
    expect(selectInProgressScoreKeeperMatch([a, b, c])?.id).toBe("c");
    expect(selectInProgressScoreKeeperMatch([b])).toBeNull();
  });
});

describe("Score Keeper matches stay separate from Event Stats", () => {
  it("never writes the Event Stats or Match Stats stores", () => {
    saveScoreKeeperMatch(match());
    expect(window.localStorage.getItem(PRO_TAGGER_MATCHES_STORAGE_KEY)).toBeNull();
    expect(window.localStorage.getItem(SAVED_MATCHES_STORAGE_KEY)).toBeNull();
    expect(readProTaggerMatches()).toEqual([]);
  });

  it("is rejected by Event Stats' own match validation (import, saved list)", () => {
    expect(isValidProMatch(match())).toBe(false);
  });
});
