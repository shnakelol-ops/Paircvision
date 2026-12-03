/**
 * PDF-D1 — Full Review Turnover Analysis "HOW WON".
 *
 * Every turnover the home team won is in exactly one method row, the rows add
 * up to the turnovers-won total, and Opposition error is its own row (never
 * Unforced error). Events go through the export's own input steps.
 */
import { beforeEach, describe, expect, it } from "vitest";
import { adaptProTaggerAction, type ProTaggerAction } from "../../pro-tagger/pro-tagger-adapter";
import { toEventStatsReportEvents } from "../../pro-tagger/pro-tagger-review-adapter";
import type { LoggedMatchEvent } from "../../core/stats/saved-match";
import { makeTurnoverVisualPage, type PdfExportEvent } from "../reviewPdfExport";
import { normalizeEventsForReporting } from "./eventTagClassification";
import { buildMatchReport } from "./matchReport";
import { TURNOVER_HOW_WON_ROWS, classifyTurnoverHowWon, countTurnoverHowWon } from "./turnoverHowWon";

describe("classifyTurnoverHowWon", () => {
  it("puts each method tag in its own row", () => {
    expect(classifyTurnoverHowWon(["TACKLE"])).toBe("TACKLE_PRESS");
    expect(classifyTurnoverHowWon(["PRESS"])).toBe("TACKLE_PRESS");
    expect(classifyTurnoverHowWon(["INTERCEPT"])).toBe("SWARM_INTERCEPT");
    expect(classifyTurnoverHowWon(["UNFORCED"])).toBe("UNFORCED");
    expect(classifyTurnoverHowWon(["SLACK_HAND_PASS"])).toBe("SLACK");
    expect(classifyTurnoverHowWon(["OVERCARRIED"])).toBe("OVERCARRIED_STRIPPED");
    expect(classifyTurnoverHowWon(["STRIPPED"])).toBe("OVERCARRIED_STRIPPED");
    expect(classifyTurnoverHowWon(["FORCED"])).toBe("FORCED");
    expect(classifyTurnoverHowWon([])).toBe("NOT_SPECIFIED");
    expect(classifyTurnoverHowWon(null)).toBe("NOT_SPECIFIED");
  });

  it("Opposition error is never classified as Unforced error", () => {
    expect(classifyTurnoverHowWon(["OPP_ERROR"])).toBe("OPP_ERROR");
  });

  it("a legacy record with two method tags is counted once", () => {
    const c = countTurnoverHowWon([["TACKLE", "FORCED"], ["OVERCARRIED"]]);
    expect(Object.values(c).reduce((a, b) => a + b, 0)).toBe(2);
    expect(c.TACKLE_PRESS).toBe(1);
    expect(c.FORCED).toBe(0);
  });
});

class Ctx {
  texts: string[] = [];
  fillStyle = ""; strokeStyle = ""; font = ""; lineWidth = 1; textBaseline = ""; textAlign = ""; globalAlpha = 1;
  fillText(t: string) { this.texts.push(t); }
  measureText(t: string) { return { width: t.length * 8 }; }
  createLinearGradient() { return { addColorStop() {} }; }
  createRadialGradient() { return { addColorStop() {} }; }
}
for (const m of ["save", "restore", "fillRect", "strokeRect", "stroke", "beginPath", "moveTo", "lineTo", "arc", "ellipse", "quadraticCurveTo", "bezierCurveTo", "closePath", "fill", "setLineDash", "clip", "rect", "roundRect", "drawImage", "translate", "rotate", "scale", "setTransform"]) {
  (Ctx.prototype as unknown as Record<string, () => void>)[m] = () => {};
}
class Canvas { width = 1920; height = 1080; ctx = new Ctx(); getContext() { return this.ctx as unknown as CanvasRenderingContext2D; } }

let clock = 0;
function tap(a: Partial<ProTaggerAction> & Pick<ProTaggerAction, "familyId" | "tileLabel" | "teamSide">): LoggedMatchEvent {
  clock += 10;
  return adaptProTaggerAction({ nx: 0.5, ny: 0.5, half: 1, matchClockSeconds: clock, ...a });
}
/** A stored record from another capture path (Match Stats / legacy), same shape. */
function stored(kind: "TURNOVER_WON" | "TURNOVER_LOST", teamSide: "FOR" | "OPP", tags: string[]): LoggedMatchEvent {
  const base = tap({ familyId: "TURNOVER", tileLabel: "Tackle", teamSide: "FOR" });
  return { ...base, kind, teamSide, tags };
}

describe("Full Review Turnover Analysis — HOW WON (PDF-D1)", () => {
  beforeEach(() => {
    (globalThis as { document?: unknown }).document = { createElement: (t: string) => (t === "canvas" ? new Canvas() : {}) };
  });

  it("every turnover won is in exactly one row and the rows add up to the total", () => {
    clock = 0;
    const events: LoggedMatchEvent[] = [
      // Event Stats, Ballyboden's row (Ballyboden won it)
      tap({ familyId: "TURNOVER", tileLabel: "Tackle", teamSide: "FOR" }),
      tap({ familyId: "TURNOVER", tileLabel: "Interception", teamSide: "FOR" }),
      tap({ familyId: "TURNOVER", tileLabel: "HP Error", teamSide: "FOR" }),
      tap({ familyId: "TURNOVER", tileLabel: "KP Error", teamSide: "FOR" }),
      tap({ familyId: "TURNOVER", tileLabel: "Overcarried", teamSide: "FOR" }),
      tap({ familyId: "TURNOVER", tileLabel: "Overcarried", teamSide: "FOR" }),
      // Event Stats, Na Fianna's row (Ballyboden lost it) — not a turnover won
      tap({ familyId: "TURNOVER", tileLabel: "Tackle", teamSide: "OPP" }),
      // Match Stats / historical records
      stored("TURNOVER_WON", "FOR", ["OPP_ERROR"]),
      stored("TURNOVER_LOST", "OPP", ["STRIPPED"]),     // historical opposition record: Ballyboden won it
      stored("TURNOVER_LOST", "OPP", ["FORCED"]),
      stored("TURNOVER_LOST", "OPP", ["UNFORCED"]),
      stored("TURNOVER_WON", "FOR", []),
    ];
    const pdfEvents = normalizeEventsForReporting(toEventStatsReportEvents(events)) as readonly PdfExportEvent[];
    const report = buildMatchReport<PdfExportEvent>({ events: pdfEvents, homeTeam: "Ballyboden", awayTeam: "Na Fianna" });
    const canvas = makeTurnoverVisualPage(report.events, "gaelic", report, "Ballyboden", "Na Fianna", 1, 1);
    const t = (canvas as unknown as Canvas).ctx.texts;
    const row = (label: string) => { const i = t.indexOf(label); expect(i, label).toBeGreaterThanOrEqual(0); return Number(t[i + 1]); };

    expect(report.chain.turnovers.won).toBe(11);
    expect(t).toContain("HOW WON — BALLYBODEN (11)");
    expect(row("Tackle / Press")).toBe(1);
    expect(row("Swarm / Intercept")).toBe(1);
    expect(row("Unforced error")).toBe(1);
    expect(row("Slack pass")).toBe(2);
    expect(row("Overcarried / Stripped")).toBe(3);
    expect(row("Opposition error")).toBe(1);
    expect(row("Forced error")).toBe(1);
    expect(row("Method not recorded")).toBe(1);
    expect(TURNOVER_HOW_WON_ROWS.reduce((s, r) => s + row(r.label), 0)).toBe(report.chain.turnovers.won);
  });
});
