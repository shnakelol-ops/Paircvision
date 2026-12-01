import { describe, expect, it } from "vitest";
import { buildMatchTimeline, fmtMatchClock } from "./score-keeper-timeline";
import type { ScoreKeeperEvent, ScoreKeeperKind, ScoreKeeperMatch } from "./score-keeper-storage";

let n = 0;
const ev = (kind: ScoreKeeperKind, teamSide: "FOR" | "OPP", half: 1 | 2, clock: number): ScoreKeeperEvent =>
  ({ id: `e${++n}`, kind, teamSide, half, matchClockSeconds: clock, createdAt: n });

const EVENTS: ScoreKeeperEvent[] = [
  ev("POINT", "FOR", 1, 185),
  ev("WIDE", "OPP", 1, 420),
  ev("GOAL", "FOR", 1, 600),
  ev("POINT", "OPP", 1, 900),
  ev("TWO_POINTER", "FOR", 1, 1821),
  ev("GOAL", "OPP", 2, 125),
  ev("SHOT", "FOR", 2, 300),
  ev("POINT", "FOR", 2, 1500),
];

const match = (matchState: ScoreKeeperMatch["matchState"], events = EVENTS) => ({ events, matchState });

describe("Match Timeline", () => {
  it("lists every event by half, in stored order, with its stored match clock", () => {
    const t = buildMatchTimeline(match("FULL_TIME"), "ALL");
    expect(t.halves.map((h) => h.title)).toEqual(["First half", "Second half"]);
    expect(t.halves[0].rows.map((r) => `${r.time} ${r.teamSide} ${r.outcome}`)).toEqual([
      "03:05 FOR Point", "07:00 OPP Wide", "10:00 FOR Goal", "15:00 OPP Point", "30:21 FOR 2-Pointer",
    ]);
    expect(t.halves[1].rows.map((r) => `${r.time} ${r.teamSide} ${r.outcome}`)).toEqual([
      "02:05 OPP Goal", "05:00 FOR Shot Missed", "25:00 FOR Point",
    ]);
  });

  it("shows the running score after each event, carried across the halves", () => {
    const t = buildMatchTimeline(match("FULL_TIME"), "ALL");
    expect(t.halves[0].rows.map((r) => r.runningScore)).toEqual([
      "0-01 – 0-00", "0-01 – 0-00", "1-01 – 0-00", "1-01 – 0-01", "1-03 – 0-01",
    ]);
    expect(t.halves[1].rows.map((r) => r.runningScore)).toEqual(["1-03 – 1-01", "1-03 – 1-01", "1-04 – 1-01"]);
  });

  it("half-time and full-time summaries use the validated score", () => {
    const t = buildMatchTimeline(match("FULL_TIME"), "ALL");
    expect(t.halves[0].summary).toMatchObject({ label: "Half-time", text: "1-03 – 0-01" });
    expect(t.halves[0].summary?.home.total).toBe(6);
    expect(t.halves[1].summary).toMatchObject({ label: "Full-time", text: "1-04 – 1-01" });
    expect(t.current).toMatchObject({ label: "Full-time", text: "1-04 – 1-01" });
  });

  it("Scores Only keeps scoring events and their running scores", () => {
    const t = buildMatchTimeline(match("FULL_TIME"), "SCORES");
    expect(t.halves[0].rows.map((r) => r.outcome)).toEqual(["Point", "Goal", "Point", "2-Pointer"]);
    expect(t.halves[1].rows.map((r) => `${r.outcome} ${r.runningScore}`)).toEqual(["Goal 1-03 – 1-01", "Point 1-04 – 1-01"]);
    expect(t.halves.flatMap((h) => h.rows).every((r) => r.isScore)).toBe(true);
  });

  it("reflects Undo: the timeline is rebuilt from what is stored", () => {
    const undone = EVENTS.slice(0, -1);
    const t = buildMatchTimeline(match("SECOND_HALF", undone), "ALL");
    expect(t.halves[1].rows).toHaveLength(2);
    expect(t.current.text).toBe("1-03 – 1-01");
  });

  it("during a half: no second-half section yet and 'Score so far' instead of a half-time summary", () => {
    const first = EVENTS.filter((e) => e.half === 1);
    const t = buildMatchTimeline(match("FIRST_HALF", first), "ALL");
    expect(t.halves).toHaveLength(1);
    expect(t.halves[0].summary).toMatchObject({ label: "Score so far", text: "1-03 – 0-01" });
  });

  it("at half-time the second half is not shown yet; in the second half its score is 'so far'", () => {
    const first = EVENTS.filter((e) => e.half === 1);
    expect(buildMatchTimeline(match("HALF_TIME", first), "ALL").halves).toHaveLength(1);
    const t = buildMatchTimeline(match("SECOND_HALF"), "ALL");
    expect(t.halves[0].summary?.label).toBe("Half-time");
    expect(t.halves[1].summary?.label).toBe("Score so far");
  });

  it("formats the match clock the way the capture screen does", () => {
    expect(fmtMatchClock(0)).toBe("00:00");
    expect(fmtMatchClock(1821)).toBe("30:21");
    expect(fmtMatchClock(3725)).toBe("62:05");
  });
});
