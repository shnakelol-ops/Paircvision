/**
 * c2CamogieSidelineScoring.test.ts — Guardian V1, Checkpoint C2 (finding CF-2).
 *
 * Camogie sideline scoring (Camogie Official Guide 2025 Part 2):
 *   Rule 11.3  a sideline puck is a placed ball;
 *   Rule 15.4  played directly over the crossbar from a sideline puck, and not
 *              touched in flight, the score is worth two points; otherwise a
 *              score from it is a point.
 *
 * Events are built through the real Event Stats capture adapter, exactly as
 * the live screen builds them. Expected values are worked out by hand.
 */
import { beforeEach, describe, expect, it } from "vitest";
import { adaptProTaggerAction, type ProTaggerAction } from "../../pro-tagger/pro-tagger-adapter";
import {
  getCaptureTagLabel,
  getFamiliesForSport,
  getFamilyTiles,
  getTileLabel,
  type ProTaggerFamilyId,
} from "../../pro-tagger/pro-tagger-families";
import { applyReviewKindEdit, editableKindsFor } from "../../pro-tagger/pro-tagger-review-edit";
import type { ProTaggerSport } from "../../pro-tagger/pro-tagger-session";
import { toEventStatsReportEvents } from "../../pro-tagger/pro-tagger-review-adapter";
import type { LoggedMatchEvent } from "../../core/stats/saved-match";
import type { PitchSport } from "../../core/pitch/pitch-config";
import { eventSource } from "../eventSource";
import { isPlacedMiss, isPlacedScore } from "../ledger/scoreLedger";
import {
  makeOppShotProfilePage,
  makeOppositionFactsPage,
  makeOurShotProfilePage,
  makeShotEfficiencyPage,
  makeSummaryPage,
  type PdfExportEvent,
} from "../reviewPdfExport";
import { normalizeEventsForReporting } from "./eventTagClassification";
import { buildMatchReport } from "./matchReport";
import { buildTeamSummaryBlock } from "./teamStatsViews";
import { formatScoringBreakdown, formatScoringBreakdownOrDash } from "./scoringBreakdownFormat";

class CaptureCanvasContext {
  fillStyle = ""; strokeStyle = ""; font = ""; lineWidth = 1;
  textBaseline = "alphabetic"; textAlign = "left"; globalAlpha = 1;
  texts: string[] = [];
  save() {} restore() {} fillRect() {} strokeRect() {}
  fillText(text: string) { this.texts.push(text); }
  stroke() {} beginPath() {} moveTo() {} lineTo() {} arc() {} ellipse() {}
  quadraticCurveTo() {} bezierCurveTo() {} closePath() {} fill() {}
  measureText(text: string) { return { width: text.length * 8 }; }
  setLineDash() {} clip() {} rect() {} roundRect() {} drawImage() {}
  translate() {} rotate() {} scale() {} setTransform() {}
  createLinearGradient() { return { addColorStop() {} }; }
  createRadialGradient() { return { addColorStop() {} }; }
}
class CaptureCanvas {
  width = 1920; height = 1080;
  readonly ctx = new CaptureCanvasContext();
  getContext() { return this.ctx as unknown as CanvasRenderingContext2D; }
  toDataURL() { return "data:image/jpeg;base64,AAAA"; }
}
beforeEach(() => {
  (globalThis as { document?: unknown }).document = {
    createElement: (tag: string) => (tag === "canvas" ? new CaptureCanvas() : {}),
  };
});

const HOME = "Ballyboden";
const AWAY = "Na Fianna";
const texts = (c: HTMLCanvasElement) => (c as unknown as CaptureCanvas).ctx.texts;
const after = (t: readonly string[], label: string, nth = 0) => t.filter((_, i) => i > 0 && t[i - 1] === label)[nth];

function tiles(familyId: ProTaggerFamilyId, sport: ProTaggerSport): string[] | null {
  const f = getFamiliesForSport(sport).find((x) => x.id === familyId);
  return f ? getFamilyTiles(f, sport).map((t) => getTileLabel(t, sport)) : null;
}
/** A live-screen tap in camogie (display label → stored tag, as the live screen does). */
function tap(clock: number, a: Pick<ProTaggerAction, "familyId" | "tileLabel" | "teamSide"> & Partial<ProTaggerAction>, sport: ProTaggerSport = "camogie"): LoggedMatchEvent {
  return adaptProTaggerAction({ nx: 0.5, ny: 0.2, half: 1, matchClockSeconds: clock, ...a, tileLabel: getCaptureTagLabel(a.tileLabel, sport) });
}
function input(stored: readonly LoggedMatchEvent[]) {
  const events = normalizeEventsForReporting(toEventStatsReportEvents(stored)) as readonly PdfExportEvent[];
  const report = buildMatchReport<PdfExportEvent>({ events, homeTeam: HOME, awayTeam: AWAY });
  return { events: report.events, report };
}

// Ballyboden: a sideline won, then a direct sideline two-pointer; a sideline
// point (touched in flight); a sideline wide. Na Fianna: a point from play.
const stored = [
  tap(100, { familyId: "SIDELINE", tileLabel: "Won", teamSide: "FOR", restartOwner: "FOR" }),
  tap(105, { familyId: "TWO_POINT", tileLabel: "Sideline", teamSide: "FOR", playerNumber: 10, playerName: "A", playerId: "home-10" }),
  tap(300, { familyId: "POINT", tileLabel: "Sideline", teamSide: "FOR", playerNumber: 10, playerName: "A", playerId: "home-10" }),
  tap(500, { familyId: "WIDE", tileLabel: "Sideline", teamSide: "FOR", playerNumber: 11, playerName: "B", playerId: "home-11" }),
  tap(700, { familyId: "POINT", tileLabel: "Play", teamSide: "OPP" }),
];

describe("CF-2 capture — camogie offers sideline scoring; other sports are unchanged", () => {
  it("camogie 2PT offers the Sideline source only; Point and Wide add Sideline; Goal does not", () => {
    expect(tiles("TWO_POINT", "camogie")).toEqual(["Sideline"]);
    expect(tiles("POINT", "camogie")).toEqual(["Play", "Free", "Penalty", "45", "Sideline"]);
    expect(tiles("WIDE", "camogie")).toEqual(["Play", "Free", "Penalty", "45", "Sideline"]);
    expect(tiles("GOAL", "camogie")).toEqual(["Play", "Free", "Penalty", "45"]);
  });

  it("football keeps its 40 m arc 2PT tiles, hurling has no 2PT family, and no other sport offers a Sideline source", () => {
    expect(tiles("TWO_POINT", "gaelic")).toEqual(["Play", "Free", "Penalty", "Mark", "45"]);
    expect(tiles("TWO_POINT", "ladies_football")).toEqual(["Play", "Free", "Mark", "45"]);
    expect(tiles("TWO_POINT", "hurling")).toBeNull();
    for (const sport of ["gaelic", "ladies_football", "hurling"] as const) {
      for (const id of ["GOAL", "POINT", "WIDE", "TWO_POINT"] as const) expect(tiles(id, sport) ?? []).not.toContain("Sideline");
    }
  });

  it("each sideline attempt is stored once, with the SIDELINE source, as a placed ball", () => {
    const [award, two, point, wide] = stored;
    expect(award.kind).toBe("SIDELINE_WON"); // the restart award — not a scoring attempt
    expect([two.kind, point.kind, wide.kind]).toEqual(["TWO_POINTER", "POINT", "WIDE"]);
    for (const e of [two, point, wide]) {
      expect(e.tags).toEqual(["SIDELINE"]);
      expect(eventSource(e)).toBe("SIDELINE");
    }
    expect(isPlacedScore(two)).toBe(true);
    expect(isPlacedScore(point)).toBe(true);
    expect(isPlacedMiss(wide)).toBe(true);
    expect(isPlacedScore(award) || isPlacedMiss(award)).toBe(false);
  });
});

describe("CF-2 scoring — a sideline two-pointer is one attempt, one score, two points", () => {
  it("team totals, conversion and placed balls", () => {
    const { report } = input(stored);
    const b = buildTeamSummaryBlock(report, "FOR");
    expect(b.goals).toBe(0);
    expect(b.twoPointers).toBe(1);
    expect(b.points).toBe(3);                 // scoreboard points: 2 (sideline 2PT) + 1 (sideline point) → 0-03
    expect(b.points - 2 * b.twoPointers).toBe(1); // one 1-point score
    expect(b.scoreTotal).toBe(3);             // 2 + 1
    expect(b.shots).toBe(3);                  // 2PT, point, wide — the sideline award is not an attempt
    expect(b.wides).toBe(1);
    expect(report.placedBalls.for).toMatchObject({ attempts: 3, scores: 2, points: 3, misses: 1 });
    const o = buildTeamSummaryBlock(report, "OPP");
    expect([o.scoreTotal, o.shots, o.twoPointers]).toEqual([1, 1, 0]);
    expect(report.placedBalls.opp).toMatchObject({ attempts: 0, scores: 0 });
  });
});

describe("CF-2 Review Edit", () => {
  const squads = { home: "h", away: "a" };
  const [, two, point, wide] = stored;
  const play = stored[4];

  it("a sideline score or wide can become a sideline two-pointer; a score from play cannot", () => {
    expect(editableKindsFor(point, "camogie")).toEqual(["GOAL", "POINT", "TWO_POINTER", "WIDE"]);
    expect(editableKindsFor(wide, "camogie")).toContain("TWO_POINTER");
    expect(editableKindsFor(play, "camogie")).not.toContain("TWO_POINTER");
    expect(editableKindsFor(play, "camogie")).not.toContain("FORTY_FIVE_TWO_POINT");
    const ok = applyReviewKindEdit(point, "TWO_POINTER", "camogie", true, squads);
    expect(ok.ok).toBe(true);
    expect(ok.event!.kind).toBe("TWO_POINTER");
    expect(ok.event!.tags).toEqual(["SIDELINE"]);
    const refused = applyReviewKindEdit(play, "TWO_POINTER", "camogie", false, squads);
    expect(refused.ok).toBe(false);
    expect(refused.reason).toMatch(/sideline/i);
  });

  it("a sideline two-pointer corrected to a point keeps its sideline source", () => {
    const fixed = applyReviewKindEdit(two, "POINT", "camogie", true, squads);
    expect(fixed.ok).toBe(true);
    expect(fixed.event!.tags).toEqual(["SIDELINE"]);
  });

  it("hurling still offers no two-pointer", () => {
    const hurlingPoint = tap(10, { familyId: "POINT", tileLabel: "Play", teamSide: "FOR" }, "hurling");
    expect(editableKindsFor(hurlingPoint, "hurling")).toEqual(["GOAL", "POINT", "WIDE"]);
  });
});

describe("CF-2 reports — the approved camogie design", () => {
  it("Match Summary: a Sideline 2-pointers row per team, no football 2-Pointers row", () => {
    const { events, report } = input(stored);
    const t = texts(makeSummaryPage(events, report, HOME, AWAY, undefined, 1, "camogie"));
    expect(t.filter((x) => x === "Sideline 2-pointers")).toHaveLength(2);
    expect(after(t, "Sideline 2-pointers", 0)).toBe("1");
    expect(after(t, "Sideline 2-pointers", 1)).toBe("0");
    expect(t).not.toContain("2-Pointers");
  });

  it("Shot Efficiency: a Sideline source row, no 2-Point Profile", () => {
    const { events, report } = input(stored);
    const t = texts(makeShotEfficiencyPage(events, report, HOME, AWAY, 1, 1, "camogie"));
    const at = t.indexOf("Sideline");
    expect(t.slice(at + 1, at + 5)).toEqual(["3", "2", "1", "67%"]); // ATT SC MISS CONV
    expect(t.some((x) => /2-POINT PROFILE|Two-point scores|Total 2PT/i.test(x))).toBe(false);
  });

  it("Opposition Facts names sideline 2-pointers in camogie only", () => {
    const { events, report } = input(stored);
    expect(texts(makeOppositionFactsPage(events, report, HOME, AWAY, 1, 1, "camogie"))).toContain("Points (incl. frees & sideline 2-pointers)");
    expect(texts(makeOppositionFactsPage(events, report, HOME, AWAY, 1, 1, "hurling"))).toContain("Points (incl. frees)");
  });

  it("shot profiles call out sideline 2-pointers when there are any", () => {
    const { events, report } = input(stored);
    const our = texts(makeOurShotProfilePage(events, report, "camogie", HOME, AWAY, 1, 1));
    expect(our.some((x) => /^Ballyboden: 1 sideline 2-pointer$/.test(x))).toBe(true);
    const their = texts(makeOppShotProfilePage(events, report, "camogie", HOME, AWAY, 1, 1));
    expect(their.some((x) => /sideline 2-pointer/.test(x))).toBe(false);
  });

  it("no other sport's report gains a sideline row", () => {
    const { events, report } = input(stored.slice(4));
    for (const sport of ["gaelic", "ladies_football", "hurling"] as PitchSport[]) {
      expect(texts(makeSummaryPage(events, report, HOME, AWAY, undefined, 1, sport))).not.toContain("Sideline 2-pointers");
      expect(texts(makeShotEfficiencyPage(events, report, HOME, AWAY, 1, 1, sport))).not.toContain("Sideline");
    }
  });

});

describe("CF-2 wording — camogie names its two-point score \"Sideline 2-pointer\" (owner decision, C2)", () => {
  it("camogie: singular and plural", () => {
    expect(formatScoringBreakdown({ goals: 3, points: 5, twoPointers: 1 }, "camogie")).toBe("3 Goals, 5 Points & 1 Sideline 2-pointer (16 pts)");
    expect(formatScoringBreakdown({ goals: 0, points: 8, twoPointers: 2 }, "camogie")).toBe("8 Points & 2 Sideline 2-pointers (12 pts)");
    expect(formatScoringBreakdownOrDash({ goals: 0, points: 0, twoPointers: 1 }, "camogie")).toBe("1 Sideline 2-pointer (2 pts)");
  });

  it("every other sport keeps \"Two-Point score\", and no sport is the same as omitting it", () => {
    const b = { goals: 1, points: 6, twoPointers: 1 };
    for (const sport of [undefined, "gaelic", "ladies_football", "hurling"] as (PitchSport | undefined)[]) {
      expect(formatScoringBreakdown(b, sport)).toBe("1 Goal, 6 Points & 1 Two-Point score (11 pts)");
    }
    expect(formatScoringBreakdown({ goals: 0, points: 8, twoPointers: 2 }, "gaelic")).toBe("8 Points & 2 Two-Point scores (12 pts)");
  });

  it("a breakdown with no two-pointers reads the same in every sport", () => {
    for (const sport of ["gaelic", "ladies_football", "hurling", "camogie"] as PitchSport[]) {
      expect(formatScoringBreakdown({ goals: 2, points: 3, twoPointers: 0 }, sport)).toBe("2 Goals, 3 Points (9 pts)");
    }
  });
});
