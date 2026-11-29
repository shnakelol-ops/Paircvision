// Guardian V1, Checkpoint C1 — sport-rule repairs to Event Stats capture.
//
// CF-1: camogie's end-line free is a "45" (Camogie Official Guide 2025 Part 2
//       Rule 11.14 "45 Metre Free"). Display only: camogie keeps storing the
//       "65" code its matches have always used, so historical records,
//       imports, backups and statistics are unchanged.
// XS-1: camogie has no mark (Camogie Official Guide 2025), so camogie capture
//       offers no Mark source. Other sports keep it; stored camogie events
//       with a MARK tag are left exactly as they are.
import { describe, expect, it } from "vitest";
import { adaptProTaggerAction } from "./pro-tagger-adapter";
import {
  getCaptureTagLabel,
  getFamiliesForSport,
  getFamilyLabel,
  getFamilyTiles,
  getTileLabel,
  type ProTaggerFamilyId,
} from "./pro-tagger-families";
import type { ProTaggerSport } from "./pro-tagger-session";
import { eventSource } from "../stats/eventSource";
import { applyReviewKindEdit, editableKindsFor } from "./pro-tagger-review-edit";
import type { LoggedMatchEvent } from "../core/stats/saved-match";

const SPORTS: readonly ProTaggerSport[] = ["gaelic", "ladies_football", "hurling", "camogie"];

function tileLabels(familyId: ProTaggerFamilyId, sport: ProTaggerSport): string[] {
  const family = getFamiliesForSport(sport).find((f) => f.id === familyId);
  return family ? getFamilyTiles(family, sport).map((t) => getTileLabel(t, sport)) : [];
}

/** What the live screen stores for a tile tapped in `sport`. */
function capture(familyId: ProTaggerFamilyId, displayLabel: string, sport: ProTaggerSport) {
  return adaptProTaggerAction({
    familyId,
    tileLabel: getCaptureTagLabel(displayLabel, sport),
    teamSide: "FOR",
    nx: 0.5,
    ny: 0.5,
    half: 1,
    matchClockSeconds: 600,
  });
}

describe("CF-1 — camogie end-line free is shown as 45", () => {
  const END_FREE: Record<ProTaggerSport, string> = { gaelic: "45", ladies_football: "45", hurling: "65", camogie: "45" };

  for (const sport of SPORTS) {
    it(`${sport}: the Goal, Point and Wide source tile and the restart family read "${END_FREE[sport]}"`, () => {
      for (const id of ["GOAL", "POINT", "WIDE"] as const) {
        expect(tileLabels(id, sport)).toContain(END_FREE[sport]);
        expect(tileLabels(id, sport)).not.toContain(END_FREE[sport] === "45" ? "65" : "45");
      }
      const family = getFamiliesForSport(sport).find((f) => f.id === "FORTY_FIVE")!;
      expect(getFamilyLabel(family, sport)).toBe(END_FREE[sport]);
    });
  }

  it("camogie keeps storing the historical 65 code for a score or wide from a 45", () => {
    expect(getCaptureTagLabel("45", "camogie")).toBe("65");
    for (const id of ["GOAL", "POINT", "WIDE"] as const) {
      const ev = capture(id, "45", "camogie");
      expect(ev.tags).toEqual(["65"]);
      expect(eventSource(ev)).toBe("45");
    }
  });

  it("every other tag, and every other sport, stores exactly the label shown", () => {
    expect(getCaptureTagLabel("65", "hurling")).toBe("65");
    expect(getCaptureTagLabel("45", "gaelic")).toBe("45");
    expect(getCaptureTagLabel("45", "ladies_football")).toBe("45");
    for (const label of ["Play", "Free", "Penalty", "Won", "Clean", "Yellow"]) {
      for (const sport of SPORTS) expect(getCaptureTagLabel(label, sport)).toBe(label);
    }
    expect(capture("POINT", "65", "hurling").tags).toEqual(["65"]);
    expect(capture("POINT", "45", "gaelic").tags).toEqual(["45"]);
  });

  it("historical camogie events stored as 65 still count as the 45 source", () => {
    expect(eventSource({ kind: "POINT", tags: ["65"] })).toBe("45");
    expect(eventSource({ kind: "WIDE", tags: ["65"] })).toBe("45");
  });
});

describe("XS-1 — camogie capture offers no Mark source", () => {
  it("camogie Goal, Point and Wide offer no Mark tile", () => {
    for (const id of ["GOAL", "POINT", "WIDE"] as const) {
      expect(tileLabels(id, "camogie")).toEqual(["Play", "Free", "Penalty", "45"]);
    }
  });

  it("Gaelic Football, Ladies Football and Hurling keep the Mark tile", () => {
    for (const sport of ["gaelic", "ladies_football", "hurling"] as const) {
      for (const id of ["GOAL", "POINT", "WIDE"] as const) expect(tileLabels(id, sport)).toContain("Mark");
    }
    expect(tileLabels("TWO_POINT", "gaelic")).toContain("Mark");
  });

  it("families with nothing hidden still return their own tile list", () => {
    for (const sport of SPORTS) {
      for (const f of getFamiliesForSport(sport)) {
        if (!f.tiles.some((t) => t.hideForSports?.includes(sport)) && f.id !== "DISCIPLINE") expect(getFamilyTiles(f, sport)).toBe(f.tiles);
      }
    }
  });

  it("Review Edit offers no source choice, and a historical camogie Mark event keeps its tag", () => {
    const historical = { ...capture("POINT", "Play", "camogie"), tags: ["MARK"] } as LoggedMatchEvent;
    expect(editableKindsFor(historical, "camogie")).toEqual(["GOAL", "POINT", "WIDE"]);
    const edited = applyReviewKindEdit(historical, "WIDE", "camogie", false, { home: "h", away: "a" });
    expect(edited.ok).toBe(true);
    expect(edited.event!.tags).toEqual(["MARK"]);
    expect(eventSource(historical)).toBe("MARK");
  });
});
