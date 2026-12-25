// @vitest-environment jsdom
/**
 * R6 — the coordinate-repair marker (`coordinateRepair`) must survive the whole life of a saved match.
 *
 * Defect (confirmed on main abc11fc): reopening a repaired match and letting ANY autosave run — an event,
 * Undo, Half/Full Time, Edit Players, or just backgrounding the app — rebuilt the saved record from a
 * session that did not carry the marker, so it was dropped. "Repair locations" then reappeared and a second
 * repair mirrored the (already corrected) locations back.
 *
 * Drives the REAL live screen and real storage through the taps a coach makes. Football, hurling and Ladies
 * Football are all covered (the repair and the capture path are sport-independent; each is exercised).
 */
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ProTaggerLiveScreen, type RestoreState } from "./ProTaggerLiveScreen";
import { ProTaggerSavedMatchesScreen } from "./ProTaggerSavedMatchesScreen";
import { savedMatchToSession } from "./ProTaggerPage";
import {
  PRO_TAGGER_MATCHES_STORAGE_KEY,
  isValidProMatch,
  readProTaggerMatches,
  resolveImportIdCollision,
  saveProTaggerMatchFullResult,
  type ProTaggerSavedMatch,
} from "./pro-tagger-storage";
import {
  isCoordinateRepairApplied,
  readProTaggerCoordinateRepairBackups,
  repairProTaggerMatchById,
} from "./pro-tagger-coordinate-repair";
import { buildDefaultSquad } from "./pro-tagger-session";
import { findDisallowedRecordDifferences } from "./pro-tagger-player-name-edit";
import { buildBackupFile, serializeBackupFile } from "../backup/backup-build";
import { parseBackupFile } from "../backup/backup-validate";
import { restoreBackupReplace } from "../backup/backup-restore";
import { BACKUP_DOMAINS } from "../backup/backup-domains";

type ProTaggerSport = ProTaggerSavedMatch["sport"];
const ID = "r6-match";
const tick = (ms: number) => act(() => { vi.advanceTimersByTime(ms); });
const click = (el: Element) => act(() => { fireEvent.click(el); });
const button = (name: string | RegExp) => screen.getByRole("button", { name });

function tagTurnoverWon() {
  click(screen.getByLabelText("OUR TURNOVERS WON: Tackle"));
  click(button("No player / Unknown"));
  act(() => { fireEvent.pointerDown(screen.getByLabelText("Pitch - tap to place event")); });
}

function seed(sport: ProTaggerSport, state: "HALF_TIME" | "SECOND_HALF" | "FULL_TIME"): ProTaggerSavedMatch {
  const home = buildDefaultSquad("HOME");
  const away = buildDefaultSquad("AWAY");
  const ev = (i: number, kind: string, ny: number) => ({
    id: `e${i}`, kind, type: kind, nx: 0.7, ny, x: 0.7, y: ny, half: 1 as const, period: "1H" as const,
    timestamp: 100 + i, matchClockSeconds: 100 + i, createdAt: Date.UTC(2026, 5, 15) + i, segment: 1 as const,
    teamSide: "FOR" as const, tags: [],
  });
  return {
    id: ID, createdAt: Date.UTC(2026, 5, 15), homeTeamName: "Ballyboden", awayTeamName: "Na Fianna", venue: "Home ground",
    sport, matchType: "league", halfDurationMinutes: 30, scorelineSnapshot: "Ballyboden 0-01 (1) v Na Fianna 0-00 (0)",
    eventCount: 3, events: [ev(1, "POINT", 0.2), ev(2, "KICKOUT_WON", 0.35), ev(3, "TURNOVER_WON", 0.9)] as never,
    homeSquad: home, awaySquad: away, homeSquadLiveState: home.players, awaySquadLiveState: away.players,
    restoreContext: {
      matchState: state, currentHalf: state === "HALF_TIME" ? 1 : 2, matchTimeSeconds: state === "HALF_TIME" ? 1800 : 600,
      firstHalfAttackingDirection: "right",
    },
  };
}
const stored = (): ProTaggerSavedMatch => readProTaggerMatches().find((m) => m.id === ID)!;
const coords = (m: ProTaggerSavedMatch) => m.events.map((e) => ({ id: e.id, nx: e.nx, ny: (e as { ny?: number }).ny, x: e.x, y: e.y }));

/** Seeds, repairs once through the real repair path, and returns the stored repaired match. */
function seedRepaired(sport: ProTaggerSport = "gaelic", state: "HALF_TIME" | "SECOND_HALF" | "FULL_TIME" = "SECOND_HALF") {
  expect(saveProTaggerMatchFullResult(seed(sport, state)).ok).toBe(true);
  expect(repairProTaggerMatchById(ID).ok).toBe(true);
  const m = stored();
  expect(isCoordinateRepairApplied(m)).toBe(true);
  return m;
}
function restoreFor(m: ProTaggerSavedMatch): RestoreState {
  return {
    events: m.events, homeSquadLiveState: m.homeSquadLiveState, awaySquadLiveState: m.awaySquadLiveState,
    matchState: m.restoreContext.matchState, half: m.restoreContext.currentHalf, clockSeconds: m.restoreContext.matchTimeSeconds,
    firstHalfEndSeconds: m.restoreContext.firstHalfEndSeconds,
  };
}
/** "Open" from Saved Matches, exactly as ProTaggerPage.resumeMatch does. */
function openLive(m: ProTaggerSavedMatch, onEnd: () => void = () => {}) {
  return render(<ProTaggerLiveScreen session={savedMatchToSession(m)} onEnd={onEnd} restoreState={restoreFor(m)} />);
}
/** The invariant, asserted after every lifecycle step. */
function expectIntact(original: ProTaggerSavedMatch) {
  const now = stored();
  expect(now.coordinateRepair).toEqual(original.coordinateRepair);          // same marker, same appliedAt
  expect(isCoordinateRepairApplied(now)).toBe(true);
  const keep = coords(original);
  expect(coords(now).slice(0, keep.length)).toEqual(keep);                  // repaired locations never altered
}
/** A second repair must refuse, and must not move a single coordinate. */
function expectRepairRefused(original: ProTaggerSavedMatch) {
  const before = JSON.stringify(readProTaggerMatches());
  const again = repairProTaggerMatchById(ID);
  expect(again.ok).toBe(false);
  expect(again.ok === false && again.reason).toBe("already-repaired");
  expect(JSON.stringify(readProTaggerMatches())).toBe(before);
  expectIntact(original);
}

beforeEach(() => { vi.useFakeTimers({ now: new Date("2026-12-21T10:00:00Z") }); window.localStorage.clear(); });
afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.useRealTimers(); });

describe("R6 — savedMatchToSession carries the marker", () => {
  it("1. opening a repaired saved match: the session holds the stored marker", () => {
    const m = seedRepaired();
    expect(savedMatchToSession(m).coordinateRepair).toEqual(m.coordinateRepair);
  });
  it("a never-repaired match opens with no marker (nothing is fabricated)", () => {
    expect(saveProTaggerMatchFullResult(seed("gaelic", "SECOND_HALF")).ok).toBe(true);
    expect(savedMatchToSession(stored()).coordinateRepair).toBeUndefined();
    expect("coordinateRepair" in savedMatchToSession(stored())).toBe(false);
  });
});

describe("R6 — repaired match through live capture (football)", () => {
  it("2/4/5/6. resume, immediate autosave, backgrounding and returning keep the marker and coordinates", () => {
    const original = seedRepaired();
    openLive(original);
    // Resuming alone writes nothing, so it cannot lose anything…
    expectIntact(original);
    // …backgrounding flushes an autosave with no edits (the original defect path)
    const visibility = vi.spyOn(document, "visibilityState", "get").mockReturnValue("hidden");
    act(() => { document.dispatchEvent(new Event("visibilitychange")); });
    expectIntact(original);
    act(() => { window.dispatchEvent(new Event("pagehide")); });
    expectIntact(original);
    // …returning to the app
    visibility.mockReturnValue("visible");
    act(() => { document.dispatchEvent(new Event("visibilitychange")); });
    tick(5_000);
    expectIntact(original);
    expectRepairRefused(original);
  });

  it("3. recording a new event keeps the marker, the repaired events, and appends the new one", () => {
    const original = seedRepaired();
    openLive(original);
    click(button("RESUME MATCH"));
    tick(10_000);
    tagTurnoverWon(); tick(800);
    expect(stored().events).toHaveLength(4);
    expectIntact(original);
    expectRepairRefused(original);
  });

  it("15. repeated saves (several events, Undo, background flushes) never change marker or earlier locations", () => {
    const original = seedRepaired();
    openLive(original);
    click(button("RESUME MATCH"));
    tick(10_000);
    for (let i = 0; i < 4; i++) { tagTurnoverWon(); tick(800); act(() => { window.dispatchEvent(new Event("pagehide")); }); }
    click(button("↩"));
    expect(stored().events).toHaveLength(6);
    expectIntact(original);
    expectRepairRefused(original);
  });

  it("7. Save Match keeps the marker and leaves the match open", () => {
    const original = seedRepaired();
    openLive(original);
    click(button("RESUME MATCH"));
    tick(5_000);
    click(button(/Options/)); click(button("Save Match"));
    expectIntact(original);
    expectRepairRefused(original);
  });

  it("8/9. Full Time then Save & Finish keeps the marker (and the match is finished)", () => {
    const original = seedRepaired();
    const onEnd = vi.fn();
    openLive(original, onEnd);
    click(button("RESUME MATCH"));
    tick(30_000);
    click(button("FT")); click(button("Finish Match"));
    expect(stored().restoreContext.matchState).toBe("FULL_TIME");
    expectIntact(original);
    click(button(/Save & Finish/));
    expect(onEnd).toHaveBeenCalled();
    expectIntact(original);
    expectRepairRefused(original);
  });

  it("9. Half Time → Start Second Half keeps the marker at every step", () => {
    const original = seedRepaired("gaelic", "HALF_TIME");
    openLive(original);
    expectIntact(original);
    click(button("START SECOND HALF"));
    expect(stored().restoreContext).toMatchObject({ matchState: "SECOND_HALF", currentHalf: 2 });
    expectIntact(original);
    tick(20_000);
    click(button("FT")); click(button("Finish Match"));
    expectIntact(original);
  });

  it("11. Edit Players at Half Time changes names only — marker and coordinates untouched", () => {
    const original = seedRepaired("gaelic", "HALF_TIME");
    openLive(original);
    click(button("Edit Players"));
    act(() => { fireEvent.change(screen.getByLabelText("Name for number 9"), { target: { value: "Seán Ryan" } }); });
    click(button("Save & Return"));
    expect(stored().homeSquad.players.find((p) => p.number === 9)?.name).toBe("Seán Ryan");
    expect(findDisallowedRecordDifferences({ ...original, updatedAt: undefined }, { ...stored(), homeSquad: original.homeSquad, homeSquadLiveState: original.homeSquadLiveState, updatedAt: undefined })).toEqual([]);
    expectIntact(original);
    expectRepairRefused(original);
  });

  it("14. application reload: reopening from storage again and again never loses the marker", () => {
    const original = seedRepaired();
    for (let reload = 0; reload < 3; reload++) {
      const view = openLive(stored());
      act(() => { window.dispatchEvent(new Event("pagehide")); });
      view.unmount();
      expectIntact(original);
    }
    expectRepairRefused(original);
  });
});

describe("R6 — hurling and Ladies Football (the repair applies to every sport)", () => {
  for (const sport of ["hurling", "camogie", "ladies_football"] as const) {
    it(`${sport}: resume + event + background keeps the marker; Repair is not re-offered`, () => {
      const original = seedRepaired(sport as ProTaggerSport);
      openLive(original);
      click(button("RESUME MATCH"));
      tick(8_000);
      tagTurnoverWon(); tick(800);
      act(() => { window.dispatchEvent(new Event("pagehide")); });
      expectIntact(original);
      expectRepairRefused(original);
    });
  }
});

describe("R6 — Saved Matches: the Repair button does not reappear", () => {
  it("shows ✓ Repaired (no Repair locations) after the repaired match has been resumed and autosaved", () => {
    const original = seedRepaired();
    const view = openLive(original);
    act(() => { window.dispatchEvent(new Event("pagehide")); });
    view.unmount(); cleanup();
    render(<ProTaggerSavedMatchesScreen onOpen={() => {}} onReview={() => {}} onBack={() => {}} />);
    expect(screen.getByText(/✓ Repaired/)).toBeTruthy();
    expect(screen.queryByText(/Repair locations/)).toBeNull();
  });
  it("control: a never-repaired match still offers Repair locations", () => {
    expect(saveProTaggerMatchFullResult(seed("gaelic", "FULL_TIME")).ok).toBe(true);
    render(<ProTaggerSavedMatchesScreen onOpen={() => {}} onReview={() => {}} onBack={() => {}} />);
    expect(screen.getByText(/Repair locations/)).toBeTruthy();
  });
});

describe("R6 — repaired locations stay correct (kickout, turnover, shot)", () => {
  it("one repair flips the touchline axis exactly once, across resume + autosave + a second refused repair", () => {
    expect(saveProTaggerMatchFullResult(seed("gaelic", "SECOND_HALF")).ok).toBe(true);
    const mirrored = coords(stored());
    const repaired = seedRepairedOnceAlready();
    // point 0.2 → 0.8, kickout 0.35 → 0.65, turnover 0.9 → 0.1 (nx untouched)
    expect(repaired.map((c) => c.ny!.toFixed(2))).toEqual(["0.80", "0.65", "0.10"]);
    expect(repaired.map((c) => c.nx)).toEqual(mirrored.map((c) => c.nx));
    const original = stored();
    const view = openLive(original);
    act(() => { window.dispatchEvent(new Event("pagehide")); });
    view.unmount();
    expectRepairRefused(original);
    expect(coords(stored()).map((c) => c.ny!.toFixed(2))).toEqual(["0.80", "0.65", "0.10"]);
  });
  function seedRepairedOnceAlready() {
    expect(repairProTaggerMatchById(ID).ok).toBe(true);
    return coords(stored());
  }
});

describe("R6 — export, import, backup and restore carry the marker", () => {
  it("12. match export (the JSON the Review screen downloads) round-trips through import validation with the marker", () => {
    const original = seedRepaired();
    const exported = JSON.stringify(original, null, 2);                       // downloadMatchJson's payload
    const parsed: unknown = JSON.parse(exported);
    expect(isValidProMatch(parsed)).toBe(true);
    const { match } = resolveImportIdCollision(parsed as ProTaggerSavedMatch, []);
    expect(match.coordinateRepair).toEqual(original.coordinateRepair);
    window.localStorage.clear();
    expect(saveProTaggerMatchFullResult(match).ok).toBe(true);
    expect(isCoordinateRepairApplied(stored())).toBe(true);
    expectRepairRefused(original);
  });

  it("13. backup then restore keeps the marker, the repaired coordinates, and the refusal of a second repair", () => {
    const original = seedRepaired();
    const view = openLive(original);                                          // resumed + autosaved before the backup
    act(() => { window.dispatchEvent(new Event("pagehide")); });
    view.unmount();
    const file = buildBackupFile(window.localStorage, { now: new Date("2026-12-21T10:00:00Z") });
    const parsed = parseBackupFile(serializeBackupFile(file));
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    for (const d of BACKUP_DOMAINS) window.localStorage.removeItem(d.storageKey);
    expect(readProTaggerMatches()).toHaveLength(0);
    expect(restoreBackupReplace(parsed.file, window.localStorage).ok).toBe(true);
    expectIntact(original);
    expectRepairRefused(original);
  });
});

describe("R6 — historical-data signals (diagnostic only; nothing is repaired automatically)", () => {
  it("a repair leaves one backup copy; a second repair would leave two — the only trace a lost marker leaves", () => {
    seedRepaired();
    expect(readProTaggerCoordinateRepairBackups().filter((b) => b.matchId === ID)).toHaveLength(1);
    expect(window.localStorage.getItem(PRO_TAGGER_MATCHES_STORAGE_KEY)).toContain("coordinateRepair");
  });
});

describe("capture stamp (captureGeometry) through every persistence path", () => {
  const stamped = () => {
    expect(saveProTaggerMatchFullResult({ ...seed("gaelic", "SECOND_HALF"), captureGeometry: 2 }).ok).toBe(true);
    return stored();
  };

  it("resume, a new event, background flush and Save Match keep it", () => {
    openLive(stamped());
    click(button("RESUME MATCH"));
    tick(10_000);
    tagTurnoverWon(); tick(800);
    act(() => { window.dispatchEvent(new Event("pagehide")); });
    expect(stored().captureGeometry).toBe(2);
    click(button(/Options/)); click(button("Save Match"));
    expect(stored().captureGeometry).toBe(2);
  });

  it("is never added to a resumed match that did not have it", () => {
    expect(saveProTaggerMatchFullResult(seed("gaelic", "SECOND_HALF")).ok).toBe(true);
    openLive(stored());
    click(button("RESUME MATCH"));
    tick(10_000);
    tagTurnoverWon(); tick(800);
    expect(stored().events).toHaveLength(4);
    expect("captureGeometry" in stored()).toBe(false);
  });

  it("survives full backup and restore", () => {
    stamped();
    const parsed = parseBackupFile(serializeBackupFile(buildBackupFile(window.localStorage)));
    expect(parsed.ok).toBe(true);
    window.localStorage.clear();
    if (parsed.ok) restoreBackupReplace(parsed.file, window.localStorage);
    expect(stored().captureGeometry).toBe(2);
  });
});
