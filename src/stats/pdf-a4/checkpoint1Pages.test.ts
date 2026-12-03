/**
 * checkpoint1Pages.test.ts
 *
 * Full Review Checkpoint 1 presentation pages: Player Breakdown cards and the
 * Match Event Timeline, drawn from the real Ballylanders v Galbally fixture and
 * the golden reporting fixture.
 *
 * Locks: every Player Breakdown value on its card (production display strings),
 * every counted event exactly once on the timeline in a deterministic order,
 * every production Match Swing item present as a swing row, page counts that
 * match the drawn pages, and the 28 px readable minimum with no narrowed text.
 */

import { beforeEach, describe, expect, it } from "vitest";
import { collectPlayerStats, deriveMatchSwingColumns, type PdfExportEvent, type PlayerStatsFull } from "../reviewPdfExport";
import { buildMatchReport } from "../reporting/matchReport";
import { normalizeEventsForReporting } from "../reporting/eventTagClassification";
import { loadBallylandersGalballyFixture } from "../reporting/ballylanders-galbally-real-fixture";
import { buildGoldenReportingFixture, GOLDEN_TEAMS } from "../reporting/golden-fixture";
import { pdfTextExceptions } from "./kit";
import { playerCardPageCount, playerCardPagesA4, playerValues, splitScore } from "./playerCards";
import { buildTimelineRows, formatTimelineClock, isTimelineEvent, planTimeline, timelinePageCount, timelinePagesA4, type TimelineRow } from "./eventTimeline";

type Drawn = { t: string; x: number; y: number; px: number; narrowed: boolean };
let pages: Drawn[][] = [];

class RecordingContext {
  fillStyle = ""; strokeStyle = ""; font = "10px sans-serif"; lineWidth = 1;
  textBaseline = "alphabetic"; textAlign = "left"; globalAlpha = 1;
  private readonly page: Drawn[];
  constructor(page: Drawn[]) { this.page = page; }
  private px(): number { return +(/(\d+(?:\.\d+)?)px/.exec(this.font)?.[1] ?? 0); }
  measureText(text: string) { return { width: text.length * this.px() * 0.55 }; }
  fillText(t: string, x: number, y: number, maxW?: number) {
    this.page.push({ t, x, y, px: this.px(), narrowed: maxW !== undefined && this.measureText(t).width > maxW + 0.5 });
  }
  save() {} restore() {} fillRect() {} strokeRect() {} stroke() {} beginPath() {} moveTo() {} lineTo() {}
  arc() {} fill() {} closePath() {} setLineDash() {} clip() {} rect() {} drawImage() {} setTransform() {}
  createLinearGradient() { return { addColorStop() {} }; }
}

beforeEach(() => {
  pages = [];
  pdfTextExceptions.length = 0;
  (globalThis as unknown as { document: unknown }).document = {
    createElement: (tag: string) => {
      if (tag !== "canvas") return {};
      const page: Drawn[] = [];
      pages.push(page);
      return { width: 0, height: 0, getContext: () => new RecordingContext(page), toDataURL: () => "data:," };
    },
  };
});

function setup(kind: "real" | "golden") {
  if (kind === "real") {
    const fx = loadBallylandersGalballyFixture();
    const events = normalizeEventsForReporting(fx.events) as readonly PdfExportEvent[];
    return { events, home: fx.homeTeam, away: fx.awayTeam, players: collectPlayerStats(events, fx.homeSquadPlayers, fx.awaySquadPlayers) };
  }
  const events = normalizeEventsForReporting(buildGoldenReportingFixture() as unknown as PdfExportEvent[]) as readonly PdfExportEvent[];
  return { events, home: GOLDEN_TEAMS.home, away: GOLDEN_TEAMS.away, players: collectPlayerStats(events) };
}

/** Output pages: those numbered "n / 99" (scratch measuring canvases are numbered "1 / 1" or carry no text). */
const withText = (ps: Drawn[][]) => ps.filter((p) => p.some((t) => / \/ 99$/.test(t.t)));

describe("Player Breakdown cards", () => {
  for (const kind of ["real", "golden"] as const) {
    it(`${kind}: every player with recorded actions has a card with all 11 production values; others are in the panel`, () => {
      const s = setup(kind);
      const ctx = { players: s.players, home: s.home, away: s.away, ko: "Kickout", footer: "Player totals include only identified receivers." };
      const canvases = playerCardPagesA4(ctx, 1, 99);
      const drawn = withText(pages);
      expect(drawn).toHaveLength(canvases.length);
      expect(playerCardPageCount(ctx)).toBe(canvases.length);
      const texts = drawn.flat();
      const heads = texts.filter((t) => /^#\d+$/.test(t.t) && t.px === 52);
      const chips = texts.filter((t) => /^#\d+(\s|$)/.test(t.t) && t.px === 30);
      for (const ps of s.players) {
        if (ps.number == null) continue;
        const tag = `#${ps.number}`;
        if (ps.actions === 0) {
          expect(chips.filter((c) => c.t.split(" ")[0] === tag && texts.indexOf(c) >= 0).length, `${ps.teamSide} ${tag} in panel`).toBeGreaterThanOrEqual(1);
          continue;
        }
        // The card's texts run from its header to the next card header in drawing order.
        const team = s.players.filter((p) => p.teamSide === ps.teamSide && p.number === ps.number);
        expect(team).toHaveLength(1);
        const v = playerValues(ps);
        const sc = splitScore(v.score);
        const found = drawn.some((pg) => {
          const hs = pg.filter((t) => /^#\d+$/.test(t.t) && t.px === 52);
          return hs.some((h, k) => {
            if (h.t !== tag) return false;
            const from = pg.indexOf(h), to = hs[k + 1] ? pg.indexOf(hs[k + 1]) : pg.length;
            const card = pg.slice(from, to).map((t) => t.t);
            const vals = pg.slice(from, to).filter((t) => t.px === 46).map((t) => t.t);
            return card.includes(sc.main) && card.includes(sc.pts)
              && vals.join("|") === [v.shots, v.wides, v.actions, v.toWon, v.toLost, v.netTo, v.koWon, v.koLost, v.freesWon, v.freesCon].join("|");
          });
        });
        expect(found, `${ps.teamSide} ${tag} card values`).toBe(true);
      }
      // No player is drawn twice (a card and a chip, or two cards) within a team.
      for (const side of ["FOR", "OPP"] as const) {
        const nums = s.players.filter((p: PlayerStatsFull) => p.teamSide === side && p.number != null).map((p) => p.number);
        expect(new Set(nums).size).toBe(nums.length);
      }
      expect(heads.length).toBe(s.players.filter((p) => p.actions > 0 && p.number != null).length);
    });
  }

  it("score notation: production total shown as (N pts), (1 pt) for one point", () => {
    expect(splitScore("2-03 (9)")).toEqual({ main: "2-03", pts: "(9 pts)" });
    expect(splitScore("0-01 (1)")).toEqual({ main: "0-01", pts: "(1 pt)" });
    expect(splitScore("0-00 (0)")).toEqual({ main: "0-00", pts: "(0 pts)" });
  });
});

describe("Match Event Timeline", () => {
  for (const kind of ["real", "golden"] as const) {
    it(`${kind}: every counted event exactly once, ordered by half then clock, every swing item present`, () => {
      const s = setup(kind);
      const report = buildMatchReport({ events: s.events, homeTeam: s.home, awayTeam: s.away });
      const sw = deriveMatchSwingColumns(s.events, report, s.home, s.away, "gaelic");
      const swing = [...sw.col1Items, ...sw.col2Items];
      const rows = buildTimelineRows({ events: s.events, players: s.players, swing, home: s.home, away: s.away, ko: "Kickout", placed: "45", dead: "Kicked Dead" });
      const valid = s.events.filter(isTimelineEvent);
      const ids = rows.flatMap((r) => (r.k === "event" ? [r.id] : []));
      expect(ids).toHaveLength(valid.length);
      expect(new Set(ids)).toEqual(new Set(valid.map((e) => e.id)));
      // Halves in order; real clocks never go backwards within a half.
      const periods = rows.filter((r) => r.k === "event").map((r) => r.period);
      expect(periods).toEqual([...periods].sort());
      const secs = (c: string) => { const [m, ss] = c.split(":"); return +m * 60 + +ss; };
      for (const half of ["1H", "2H"] as const) {
        const clocks = rows.flatMap((r) => (r.k === "event" && r.period === half && r.clock ? [secs(r.clock)] : []));
        expect(clocks).toEqual([...clocks].sort((a, b) => a - b));
      }
      // Swing rows: each production swing item once, with its own wording and time.
      const swRows = rows.filter((r): r is Extract<TimelineRow, { k: "swing" }> => r.k === "swing");
      expect(swRows.map((r) => `${r.clock}|${r.text}`).sort()).toEqual(swing.map((x) => `${x.sublabel}|${x.label}`).sort());
      // Deterministic: building twice gives the same rows.
      expect(buildTimelineRows({ events: s.events, players: s.players, swing, home: s.home, away: s.away, ko: "Kickout", placed: "45", dead: "Kicked Dead" })).toEqual(rows);

      // Pagination places every row exactly once; drawing shows one 32 px time per event.
      const plan = planTimeline(rows, 150, 1278);
      const placed = plan.flatMap((p) => p.slots.flatMap((sl) => (sl.kind === "row" ? [sl.row] : [])));
      expect(placed).toEqual(rows);
      const ctx = { rows, home: s.home, away: s.away, eventCount: valid.length };
      const before = pages.length;
      const canvases = timelinePagesA4(ctx, 1, 99);
      expect(timelinePageCount(ctx)).toBe(canvases.length);
      const drawn = withText(pages.slice(before));
      expect(drawn).toHaveLength(canvases.length);
      const times = drawn.flat().filter((t) => t.px === 32 && /^(\d+:\d+(\.\d+)?|--:--)$/.test(t.t));
      expect(times).toHaveLength(valid.length);
      expect(drawn[0].some((t) => t.t === "Match Event Timeline")).toBe(true);
      drawn.slice(1).forEach((pg) => expect(pg.some((t) => t.t === "Match Event Timeline (continued)")).toBe(true));
      expect(drawn.flat().some((t) => t.t.startsWith(`${valid.length} recorded events`) && t.t.includes("not video time"))).toBe(true);
    });
  }

  it("shows the match clock at its recorded precision", () => {
    expect(formatTimelineClock(0)).toBe("00:00");
    expect(formatTimelineClock(75)).toBe("01:15");
    expect(formatTimelineClock(3605)).toBe("60:05");
    expect(formatTimelineClock(75.5)).toBe("01:15.5");
    expect(formatTimelineClock(9.25)).toBe("00:09.25");
  });
});

describe("Readable minimum on the Checkpoint 1 pages", () => {
  for (const kind of ["real", "golden"] as const) {
    it(`${kind}: no text below 28 px and none narrowed on card and timeline pages`, () => {
      const s = setup(kind);
      const report = buildMatchReport({ events: s.events, homeTeam: s.home, awayTeam: s.away });
      const sw = deriveMatchSwingColumns(s.events, report, s.home, s.away, "gaelic");
      playerCardPagesA4({ players: s.players, home: s.home, away: s.away, ko: "Kickout", footer: "Player totals include only identified receivers.  ·  Player stats show only events logged with a selected player." }, 1, 99);
      const rows = buildTimelineRows({ events: s.events, players: s.players, swing: [...sw.col1Items, ...sw.col2Items], home: s.home, away: s.away, ko: "Kickout", placed: "45", dead: "Kicked Dead" });
      timelinePagesA4({ rows, home: s.home, away: s.away, eventCount: s.events.filter(isTimelineEvent).length }, 1, 99);
      const all = pages.flat();
      expect(all.length).toBeGreaterThan(0);
      const small = all.filter((t) => t.px < 28);
      expect(small.map((t) => `${t.t} @${t.px}`)).toEqual([]);
      expect(all.filter((t) => t.narrowed).map((t) => t.t)).toEqual([]);
      expect(pdfTextExceptions).toEqual([]);
    });
  }
});
