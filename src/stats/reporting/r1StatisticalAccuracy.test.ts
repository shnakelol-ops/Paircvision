/**
 * r1StatisticalAccuracy.test.ts
 *
 * R1 statistical-accuracy repairs (Event Stats stabilisation):
 *   F-11  "Avg secs to score (won)" uses the intended team's restarts only
 *   F-10  45 / 65 row counts Event Stats' 45 / 65 records (football / hurling)
 *   Runs  scoring runs are counted in scoring events, labelled "scores"
 *   Opp.  Opposition Origin: one restart-origin headline + its genuine subset
 *   101%  exhaustive two-way splits always total 100%
 *
 * Events are built through the real Event Stats capture adapter. Expected
 * values are worked out by hand in each test.
 */

import { beforeEach, describe, expect, it } from "vitest";
import { adaptProTaggerAction, type ProTaggerAction } from "../../pro-tagger/pro-tagger-adapter";
import { toEventStatsReportEvents } from "../../pro-tagger/pro-tagger-review-adapter";
import type { LoggedMatchEvent } from "../../core/stats/saved-match";
import type { PitchSport } from "../../core/pitch/pitch-config";
import type { ChainableEvent, KickoutOutcome } from "../chains/chain-types";
import {
  makeChainSummaryPage,
  makeKickoutChainPage,
  makeMomentumRunsPage,
  makeOppositionFactsPage,
  makeOppositionOriginPage,
  makePlayerContributionsPage,
  OPP_RESTART_ORIGIN_HEADLINE,
  makeRestartVisualPage,
  makeShotEfficiencyPage,
  makeSummaryPage,
  makeTurnoverPunishmentPage,
  type PdfExportEvent,
} from "../reviewPdfExport";
import { avgSecondsToScore } from "../restarts/restartMetrics";
import { normalizeEventsForReporting } from "./eventTagClassification";
import { loadBallylandersGalballyFixture } from "./ballylanders-galbally-real-fixture";
import { buildMatchReport } from "./matchReport";
import {
  viewOwnKickoutLossOriginConcededFor,
  viewRestartOriginConcededFor,
  viewScoringPossessionOrigins,
} from "./scoringBreakdownViews";
import { formatScoringBreakdownOrDash, scoringBreakdownTotal, type ScoringBreakdown } from "./scoringBreakdownFormat";
import type { MatchReport } from "./matchReport";
import { buildTeamSummaryBlock } from "./teamStatsViews";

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

const HOME = "Ballyboden";
const AWAY = "Na Fianna";

function tap(clock: number, a: Partial<ProTaggerAction> & Pick<ProTaggerAction, "familyId" | "tileLabel" | "teamSide">, half: 1 | 2 = 1): LoggedMatchEvent {
  return adaptProTaggerAction({ nx: 0.5, ny: 0.5, half, matchClockSeconds: clock, ...a });
}
function input(stored: readonly LoggedMatchEvent[]) {
  const events = normalizeEventsForReporting(toEventStatsReportEvents(stored)) as readonly PdfExportEvent[];
  const report = buildMatchReport<PdfExportEvent>({ events, homeTeam: HOME, awayTeam: AWAY });
  return { events: report.events, report };
}
const texts = (c: HTMLCanvasElement) => (c as unknown as CaptureCanvas).ctx.texts;
/** The text drawn right after the n-th occurrence of `label`. */
const after = (t: readonly string[], label: string, nth = 0) => t.filter((_, i) => i > 0 && t[i - 1] === label)[nth];

beforeEach(() => {
  (globalThis as { document?: unknown }).document = {
    createElement: (tag: string) => (tag === "canvas" ? new CaptureCanvas() : {}),
  };
});

// ─── F-11 ────────────────────────────────────────────────────────────────────

describe("F-11 — average seconds to score uses the intended team's restarts only", () => {
  // Ballyboden win three restarts: two produce scores after 20 s and 40 s,
  // one ends in a wide. Na Fianna win one and score after 10 s.
  // Ballyboden: (20 + 40) / 2 = 30 s. Na Fianna: 10 s. The old mixed figure
  // was (20 + 40 + 10) / 3 = 23 s.
  const stored = [
    tap(100, { familyId: "RESTART", tileLabel: "Clean", teamSide: "FOR", restartOwner: "FOR" }),
    tap(120, { familyId: "POINT", tileLabel: "Play", teamSide: "FOR" }),
    tap(200, { familyId: "RESTART", tileLabel: "Break", teamSide: "FOR", restartOwner: "OPP" }),
    tap(240, { familyId: "GOAL", tileLabel: "Play", teamSide: "FOR" }),
    tap(300, { familyId: "RESTART", tileLabel: "Clean", teamSide: "OPP", restartOwner: "OPP" }),
    tap(310, { familyId: "POINT", tileLabel: "Play", teamSide: "OPP" }),
    tap(400, { familyId: "RESTART", tileLabel: "Clean", teamSide: "FOR", restartOwner: "FOR" }),
    tap(420, { familyId: "WIDE", tileLabel: "Play", teamSide: "FOR" }),
  ];

  it("computes each team's average from its own won restarts", () => {
    const { report } = input(stored);
    expect(report.restarts.avgSecondsToScore).toEqual({ FOR: 30, OPP: 10 });
  });

  it("prints the home team's figure on Restart Analysis and Restart Chain", () => {
    const { events, report } = input(stored);
    const ra = texts(makeRestartVisualPage(events, "gaelic", report, HOME, AWAY, 1, 1));
    expect(after(ra, "Avg secs to score (won)")).toBe("30s");
    const rc = texts(makeKickoutChainPage(report, HOME, AWAY, 1, 1));
    expect(after(rc, "Avg secs to score (won Kickout)")).toBe("30s");
    expect(after(rc, "Avg time to score (Kickout)")).toBe("30s avg");
  });

  it("excludes restarts without a recorded clock, and any that would span half-time", () => {
    const k = (period: "1H" | "2H", clock?: number): ChainableEvent =>
      ({ id: `k${period}${clock}`, kind: "KICKOUT_WON", teamSide: "FOR", period, segment: 1, nx: 0.5, ny: 0.5, matchClockSeconds: clock });
    const s = (period: "1H" | "2H"): ChainableEvent =>
      ({ id: `s${period}`, kind: "POINT", teamSide: "FOR", period, segment: 1, nx: 0.5, ny: 0.5 });
    const outcomes: KickoutOutcome[] = [
      { kickoutEvent: k("1H", 10), winningSide: "FOR", nextScore: s("1H"), nextShotOrScore: s("1H"), secondsToScore: 12 },
      { kickoutEvent: k("1H"), winningSide: "FOR", nextScore: s("1H"), nextShotOrScore: s("1H"), secondsToScore: null },
      { kickoutEvent: k("1H", 2090), winningSide: "FOR", nextScore: s("2H"), nextShotOrScore: s("2H"), secondsToScore: 70 },
      { kickoutEvent: k("1H", 50), winningSide: "OPP", nextScore: s("1H"), nextShotOrScore: s("1H"), secondsToScore: 4 },
    ];
    expect(avgSecondsToScore(outcomes, "FOR")).toBe(12);
    expect(avgSecondsToScore(outcomes, "OPP")).toBe(4);
    expect(avgSecondsToScore([], "FOR")).toBeNull();
  });
});

// ─── F-10 ────────────────────────────────────────────────────────────────────

describe("F-10 — 45 / 65 row counts Event Stats' 45 / 65 records", () => {
  // Ballyboden are awarded two 45s (keep one, lose one) and score one placed
  // 45; Na Fianna are awarded one.
  const stored = [
    tap(100, { familyId: "SHOT", tileLabel: "Block/Save", teamSide: "FOR" }),
    tap(110, { familyId: "FORTY_FIVE", tileLabel: "Won", teamSide: "FOR", restartOwner: "FOR" }),
    tap(140, { familyId: "POINT", tileLabel: "45", teamSide: "FOR" }),
    tap(300, { familyId: "FORTY_FIVE", tileLabel: "Won", teamSide: "OPP", restartOwner: "FOR" }),
    tap(500, { familyId: "FORTY_FIVE", tileLabel: "Won", teamSide: "OPP", restartOwner: "OPP" }),
  ];

  it("counts awards per team (kept or lost), never the score from the 45", () => {
    const { report } = input(stored);
    expect(buildTeamSummaryBlock(report, "FOR").shot45).toBe(2);
    expect(buildTeamSummaryBlock(report, "OPP").shot45).toBe(1);
    // The score from the 45 is counted once, as a placed ball.
    expect(report.placedBalls.for).toMatchObject({ attempts: 1, scores: 1, points: 1 });
  });

  it("still counts historical Match Stats shots tagged FORTY_FIVE", () => {
    const legacy: ChainableEvent = { id: "ms-1", kind: "SHOT", teamSide: "FOR", tags: ["FORTY_FIVE"], period: "1H", segment: 1, nx: 0.5, ny: 0.5, matchClockSeconds: 30 };
    const report = buildMatchReport({ events: [legacy], homeTeam: HOME, awayTeam: AWAY });
    expect(buildTeamSummaryBlock(report, "FOR").shot45).toBe(1);
  });

  // Camogie's end-line free is a 45 (Camogie Official Guide Rule 11.14; finding CF-1).
  for (const [sport, label] of [["gaelic", "45"], ["hurling", "65"], ["camogie", "45"]] as Array<[PitchSport, string]>) {
    it(`labels the row and the efficiency source "${label}" in ${sport}`, () => {
      const { events, report } = input(stored);
      const summary = texts(makeSummaryPage(events, report, HOME, AWAY, undefined, 1, sport));
      expect(after(summary, label)).toBe("2");
      expect(summary).not.toContain(label === "45" ? "65" : "45");
      const eff = texts(makeShotEfficiencyPage(events, report, HOME, AWAY, 1, 1, sport));
      expect(eff).toContain(label);
    });
  }
});

// ─── Scoring runs ────────────────────────────────────────────────────────────

describe("Scoring runs are counted in scoring events, labelled scores", () => {
  // Ballyboden: goal, point, two-pointer in a row (3 scores, 6 points), all in
  // segment 3; Na Fianna: two points (2 scores).
  const stored = [
    tap(1300, { familyId: "GOAL", tileLabel: "Play", teamSide: "FOR" }),
    tap(1350, { familyId: "POINT", tileLabel: "Play", teamSide: "FOR" }),
    tap(1400, { familyId: "TWO_POINT", tileLabel: "Play", teamSide: "FOR" }),
    tap(1500, { familyId: "POINT", tileLabel: "Play", teamSide: "OPP" }),
    tap(1550, { familyId: "POINT", tileLabel: "Play", teamSide: "OPP" }),
  ];

  it("Chain Intelligence prints run lengths as scores, not points", () => {
    const { report } = input(stored);
    expect(report.chain.scoringRuns.maxConsecutiveFor).toBe(3);
    const t = texts(makeChainSummaryPage(report, HOME, AWAY, 1, 1));
    expect(after(t, "Longest run (For)")).toBe("3 scores");
    expect(after(t, "Longest run (Opp)")).toBe("2 scores");
    expect(t.some((x) => /\bpts\b/.test(x) && /^\d+ pts$/.test(x))).toBe(false);
    expect(t).toContain("3 scores");
  });

  it("Scoring Momentum late bursts are counted in scores", () => {
    const { report } = input(stored);
    const t = texts(makeMomentumRunsPage(report, HOME, AWAY, 1, 1));
    expect(t.find((x) => x.startsWith(`${HOME}: `))).toBe(`${HOME}: 3 scores  ${AWAY}: 2 scores`);
  });
});

// ─── Opposition Origin rows ──────────────────────────────────────────────────

/**
 * The headline (de-duplicated restart-origin scores for the opposition), the
 * restart-loss fraction printed with it, and the own-kickout-loss subset must
 * stay mathematically consistent:
 *   - the headline equals the raw "conceded" view (the removed duplicate row);
 *   - one restart lost produces at most one origin score, so the headline's
 *     score count is the fraction's numerator;
 *   - the subset is contained in the headline, category by category.
 */
function expectOriginConsistent(report: MatchReport<ChainableEvent>) {
  const headline = viewScoringPossessionOrigins(report, "OPP").restartOrigin;
  const subset = viewOwnKickoutLossOriginConcededFor(report.chain);
  const loss = report.restarts.restartLossPunishment;
  expect(headline).toEqual(viewRestartOriginConcededFor(report.chain));
  expect(headline.goals + headline.points + headline.twoPointers).toBe(loss.num);
  for (const k of ["goals", "points", "twoPointers"] as const satisfies readonly (keyof ScoringBreakdown)[]) {
    expect(subset[k]).toBeLessThanOrEqual(headline[k]);
  }
  expect(scoringBreakdownTotal(subset)).toBeLessThanOrEqual(scoringBreakdownTotal(headline));
  return { headline, subset, loss };
}

describe("Opposition Origin — one restart-origin headline and its subset", () => {
  it("headline, % and subset are consistent on a real match and print once each", () => {
    const { events, homeTeam, awayTeam } = loadBallylandersGalballyFixture();
    const report = buildMatchReport({ events, homeTeam, awayTeam });
    const { headline, subset, loss } = expectOriginConsistent(report);
    expect(loss.den).toBeGreaterThan(0);
    const t = texts(makeOppositionOriginPage(report.events as readonly PdfExportEvent[], report as MatchReport<PdfExportEvent>, homeTeam, awayTeam, 1, 1));
    expect(after(t, OPP_RESTART_ORIGIN_HEADLINE)).toBe(`${formatScoringBreakdownOrDash(headline)}  (${loss.pct}%)`);
    expect(t.filter((x) => x.startsWith("% = ")).length).toBe(1);
    expect(t).toContain(`% = ${homeTeam} restarts lost that led to a ${awayTeam} score (${loss.num} of ${loss.den})`);
    expect(after(t, "Of which: from our kickout losses")).toBe(formatScoringBreakdownOrDash(subset));
    expect(t.some((x) => x.startsWith("Restart-origin scores"))).toBe(false);
  });

  it("stays consistent when a turnover before the kickout also claims the score (the nearer origin is the kickout)", () => {
    const stored = [
      tap(100, { familyId: "TURNOVER", tileLabel: "Tackle", teamSide: "OPP" }),     // Na Fianna win the ball
      tap(105, { familyId: "WIDE", tileLabel: "Play", teamSide: "FOR" }),           // ...then Ballyboden shoot wide (unrecorded loss)
      tap(110, { familyId: "RESTART", tileLabel: "Clean", teamSide: "OPP", restartOwner: "OPP" }),
      tap(120, { familyId: "POINT", tileLabel: "Play", teamSide: "OPP" }),
    ];
    const { report } = input(stored);
    const { headline } = expectOriginConsistent(report);
    expect(headline.points).toBe(1);
  });

  it("subset counts only our own kickouts lost; the % names its denominator; hurling says puckout", () => {
    // Ballyboden lose two of their own kickouts (one leads to a Na Fianna
    // goal) and Na Fianna retain two of theirs (one leads to a point; one to
    // a two-pointer). Ballyboden win one restart. Restarts lost: 4, of which
    // 3 led to a Na Fianna score → 75%.
    const stored = [
      tap(100, { familyId: "RESTART", tileLabel: "Clean", teamSide: "OPP", restartOwner: "FOR" }),
      tap(120, { familyId: "GOAL", tileLabel: "Play", teamSide: "OPP" }),
      tap(200, { familyId: "RESTART", tileLabel: "Break", teamSide: "OPP", restartOwner: "FOR" }),
      tap(220, { familyId: "WIDE", tileLabel: "Play", teamSide: "OPP" }),
      tap(300, { familyId: "RESTART", tileLabel: "Clean", teamSide: "OPP", restartOwner: "OPP" }),
      tap(320, { familyId: "POINT", tileLabel: "Play", teamSide: "OPP" }),
      tap(400, { familyId: "RESTART", tileLabel: "Clean", teamSide: "OPP", restartOwner: "OPP" }),
      tap(420, { familyId: "TWO_POINT", tileLabel: "Play", teamSide: "OPP" }),
      tap(500, { familyId: "RESTART", tileLabel: "Clean", teamSide: "FOR", restartOwner: "FOR" }),
    ];
    const { events, report } = input(stored);
    const { headline, subset, loss } = expectOriginConsistent(report);
    expect(headline).toEqual({ goals: 1, points: 1, twoPointers: 1 });
    expect(subset).toEqual({ goals: 1, points: 0, twoPointers: 0 });
    expect(loss).toEqual({ num: 3, den: 4, pct: 75 });
    const t = texts(makeOppositionOriginPage(events, report, HOME, AWAY, 1, 1));
    expect(after(t, OPP_RESTART_ORIGIN_HEADLINE)).toBe(`${formatScoringBreakdownOrDash(headline)}  (75%)`);
    expect(t).toContain("% = Ballyboden restarts lost that led to a Na Fianna score (3 of 4)");
    expect(after(t, "Of which: from our kickout losses")).toBe(formatScoringBreakdownOrDash(subset));
    const h = texts(makeOppositionOriginPage(events, report, HOME, AWAY, 1, 1, "hurling"));
    expect(after(h, "Of which: from our puckout losses")).toBe(formatScoringBreakdownOrDash(subset));
  });
});

// ─── 101% split bars ─────────────────────────────────────────────────────────

describe("Two-way split bars total 100%", () => {
  it("Turnover Chain origin-score bar: 1 v 7 prints 13% / 87%, not 13% / 88%", () => {
    // Ballyboden: one turnover-origin score; Na Fianna: seven.
    const stored: LoggedMatchEvent[] = [];
    let c = 100;
    stored.push(tap(c, { familyId: "TURNOVER", tileLabel: "Tackle", teamSide: "FOR" }));
    stored.push(tap(c + 5, { familyId: "POINT", tileLabel: "Play", teamSide: "FOR" }));
    for (let i = 0; i < 7; i++) {
      c += 100;
      stored.push(tap(c, { familyId: "TURNOVER", tileLabel: "Tackle", teamSide: "OPP" }));
      stored.push(tap(c + 5, { familyId: "POINT", tileLabel: "Play", teamSide: "OPP" }));
    }
    const { report } = input(stored);
    const t = texts(makeTurnoverPunishmentPage(report, HOME, AWAY, 1, 1));
    expect(t).toContain("Ballyboden 13%");
    expect(t).toContain("87% Na Fianna");
  });

  it("Restart Summary bar and its two rows show the same whole-number split", () => {
    // 1 restart won v 7 lost: 12.5% / 87.5%.
    const stored: LoggedMatchEvent[] = [tap(10, { familyId: "RESTART", tileLabel: "Clean", teamSide: "FOR", restartOwner: "FOR" })];
    for (let i = 1; i <= 7; i++) stored.push(tap(10 + i * 100, { familyId: "RESTART", tileLabel: "Clean", teamSide: "OPP", restartOwner: "OPP" }));
    const { events, report } = input(stored);
    const t = texts(makeRestartVisualPage(events, "gaelic", report, HOME, AWAY, 1, 1));
    expect(t).toContain("Ballyboden  13%");
    expect(t).toContain("87%  Na Fianna");
    expect(after(t, "Ballyboden Won")).toBe("1 (13%)");
    expect(after(t, "Na Fianna Won")).toBe("7 (87%)");
  });
});

// ─── Sport-aware report labels (presentation only) ─────────────────────────

describe("Hurling and camogie reports use puckout wording and hide football's 2-Point Profile", () => {
  const stored = [
    tap(60, { familyId: "RESTART", tileLabel: "Clean", teamSide: "FOR", restartOwner: "FOR", playerNumber: 8 }),
    tap(80, { familyId: "POINT", tileLabel: "Play", teamSide: "FOR", playerNumber: 11 }),
    tap(200, { familyId: "RESTART", tileLabel: "Break", teamSide: "OPP", restartOwner: "OPP" }),
    tap(230, { familyId: "POINT", tileLabel: "Free", teamSide: "OPP" }),
    tap(400, { familyId: "WIDE", tileLabel: "Play", teamSide: "FOR", playerNumber: 13 }),
  ];
  const TWO_POINT_BLOCK = ["2-POINT PROFILE", "Two-point scores", "45+2 Scores", "Total 2PT Scores", "Total 2PT Pts Value"];
  const upper = (t: readonly string[]) => t.map((x) => x.toUpperCase());
  /** Every drawn text that is a figure (digits, %, dashes) — the page's numbers, in drawing order. */
  const figures = (t: readonly string[]) => t.filter((x) => /^[\d\s.%/()+\-—–|]+$/.test(x) && x !== "45" && x !== "65"); // "45" / "65" is the source-row label

  for (const sport of ["gaelic", "ladies_football"] as PitchSport[]) {
    it(`${sport}: Shot Efficiency keeps the 2-Point Profile, labelled "Two-point scores"`, () => {
      const { events, report } = input(stored);
      const eff = texts(makeShotEfficiencyPage(events, report, HOME, AWAY, 1, 1, sport));
      for (const label of TWO_POINT_BLOCK) expect(upper(eff).filter((x) => x === label.toUpperCase())).toHaveLength(2); // one per team column
      expect(eff).not.toContain("TWO_POINTER Scores");
    });
    it(`${sport}: Match Summary keeps the 2-Pointers row; Opposition says "incl. frees & 2-pointers"`, () => {
      const { events, report } = input(stored);
      const summary = texts(makeSummaryPage(events, report, HOME, AWAY, undefined, 1, sport));
      expect(summary.filter((x) => x === "2-Pointers")).toHaveLength(2); // one per team block
      const opp = texts(makeOppositionFactsPage(events, report, HOME, AWAY, 1, 1, sport));
      expect(opp).toContain("Points (incl. frees & 2-pointers)");
    });
    it(`${sport}: restart labels stay "Kickout"`, () => {
      const { events, report } = input(stored);
      expect(texts(makeKickoutChainPage(report, HOME, AWAY, 1, 1, sport))).toContain(`${HOME} — Shots from Kickout`);
      expect(texts(makePlayerContributionsPage(events, report, HOME, AWAY, 1, 1, undefined, undefined, sport))).toContain("KO W-L");
    });
  }

  for (const sport of ["hurling", "camogie"] as PitchSport[]) {
    it(`${sport}: Shot Efficiency has no 2-Point Profile${sport === "camogie" ? ", adds the Sideline source row" : ""}, and every other figure is unchanged`, () => {
      const { events, report } = input(stored);
      const eff = texts(makeShotEfficiencyPage(events, report, HOME, AWAY, 1, 1, sport));
      for (const label of [...TWO_POINT_BLOCK, "TWO_POINTER Scores"]) expect(upper(eff)).not.toContain(label.toUpperCase());
      expect(eff.some((x) => /2PT|two-point|2-point/i.test(x))).toBe(false);
      // The sections after the removed block are still drawn.
      expect(upper(eff).filter((x) => x === "FREE CONVERSION")).toHaveLength(2);
      // Same figures as football once football's 2-Point Profile rows (4 per team, all 0 here) are taken out.
      const football = texts(makeShotEfficiencyPage(events, report, HOME, AWAY, 1, 1, "gaelic"));
      const footballFigures = figures(football);
      const blockValues = 8; // 4 rows × 2 teams
      // Camogie (CF-2, approved design): one Sideline source row per team — the sideline puck is a
      // scoring source (Part 2 Rules 11.3, 15.4). With no sideline attempt here, each row reads
      // exactly like another source row with no attempts (the Penalty row).
      const rowAfter = (label: string, nth: number) => { const at = eff.reduce<number[]>((a, x, i) => (x === label ? [...a, i] : a), [])[nth]; return eff.slice(at + 1, at + 5); };
      const extra = sport === "camogie" ? [...rowAfter("Sideline", 0), ...rowAfter("Sideline", 1)] : [];
      if (sport === "camogie") {
        expect(eff.filter((x) => x === "Sideline")).toHaveLength(2);
        expect(rowAfter("Sideline", 0)).toEqual(rowAfter("Penalty", 0));
        expect(rowAfter("Sideline", 1)).toEqual(rowAfter("Penalty", 1));
      } else {
        expect(eff).not.toContain("Sideline");
      }
      expect(figures(eff)).toHaveLength(footballFigures.length - blockValues + figures(extra).length);
      expect([...figures(eff)].sort()).toEqual([...removeN([...footballFigures].sort(), "0", blockValues), ...figures(extra)].sort());
    });
    it(`${sport}: Match Summary has no 2-Pointers row${sport === "camogie" ? ", has the Sideline 2-pointers row" : ""} and every other row and figure is unchanged`, () => {
      const { events, report } = input(stored);
      const summary = texts(makeSummaryPage(events, report, HOME, AWAY, undefined, 1, sport));
      const football = texts(makeSummaryPage(events, report, HOME, AWAY, undefined, 1, "gaelic"));
      expect(summary).not.toContain("2-Pointers");
      // Camogie (CF-2, approved design): a "Sideline 2-pointers" row per team block, shown at zero too
      // (Part 2 Rule 15.4). No other two-point wording, and no row for hurling.
      const SIDELINE_ROW = "Sideline 2-pointers";
      const sidelineAt = summary.reduce<number[]>((a, x, i) => (x === SIDELINE_ROW ? [...a, i] : a), []);
      expect(sidelineAt).toHaveLength(sport === "camogie" ? 2 : 0);
      for (const i of sidelineAt) expect(summary[i + 1]).toBe("0");
      expect(summary.some((x) => x !== SIDELINE_ROW && /2-point|two-point|2PT/i.test(x))).toBe(false);
      // The dead-restart row is sport-worded (BL-F3): "Puckout Dead" here, football keeps "Kicked Dead".
      expect(summary).toContain("Puckout Dead");
      expect(summary).not.toContain("Kicked Dead");
      expect(football).toContain("Kicked Dead");
      // Football minus its two "2-Pointers" label/value pairs (the value is 0 here), ignoring the sport-worded labels.
      const sportWords = /^(45|65|KICKOUTS|PUCKOUTS|Kicked Dead|Puckout Dead)$/;
      const strip = (t: readonly string[]) => {
        const out: string[] = [];
        for (let i = 0; i < t.length; i++) {
          if (t[i] === "2-Pointers" || t[i] === "Sideline 2-pointers") { i++; continue; } // skip label and its value
          if (!sportWords.test(t[i])) out.push(t[i]);
        }
        return out;
      };
      expect(strip(summary)).toEqual(strip(football));
    });
    // Camogie's points include the sideline two-pointer (CF-2, approved design; Part 2 Rule 15.4).
    const oppPointsLabel = sport === "camogie" ? "Points (incl. frees & sideline 2-pointers)" : "Points (incl. frees)";
    it(`${sport}: Opposition page says "${oppPointsLabel}"`, () => {
      const { events, report } = input(stored);
      const opp = texts(makeOppositionFactsPage(events, report, HOME, AWAY, 1, 1, sport));
      expect(opp).toContain(oppPointsLabel);
      expect(opp).not.toContain(sport === "camogie" ? "Points (incl. frees)" : "Points (incl. frees & sideline 2-pointers)");
      expect(opp).not.toContain("Points (incl. frees & 2-pointers)");
      expect(opp.some((x) => x !== oppPointsLabel && /2-pointer/i.test(x))).toBe(false);
    });
    it(`${sport}: restart labels say "Puckout"`, () => {
      const { events, report } = input(stored);
      const chain = texts(makeKickoutChainPage(report, HOME, AWAY, 1, 1, sport));
      expect(chain).toContain(`${HOME} — Shots from Puckout`);
      expect(chain.some((x) => /kickout/i.test(x))).toBe(false);
      const contributions = texts(makePlayerContributionsPage(events, report, HOME, AWAY, 1, 1, undefined, undefined, sport));
      expect(contributions).toContain("PO W-L");
      expect(contributions).not.toContain("KO W-L");
    });
  }
});

/** `sorted` with `n` occurrences of `value` removed. */
function removeN(sorted: readonly string[], value: string, n: number): string[] {
  const out = [...sorted];
  for (let i = 0; i < n; i++) {
    const at = out.indexOf(value);
    if (at < 0) throw new Error(`expected ${n} × "${value}"`);
    out.splice(at, 1);
  }
  return out;
}
