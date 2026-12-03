/**
 * chainPages.test.ts
 *
 * Full Review Checkpoint 1B: Restart (Kickout/Puckout) Chain Analysis and Turnover
 * Chain Analysis at readable sizes, drawn from the real Ballylanders v Galbally
 * fixture and the golden reporting fixture, football and hurling.
 *
 * Locks: every production row is drawn with its label immediately followed by its
 * value (the order the page tests and Guardian readers rely on), every panel title,
 * sub-heading, split-bar caption and note is drawn, the page count matches the
 * pages drawn, a continuation page is used only once all three columns are full,
 * nothing is drawn below 28 px and nothing is narrowed to fit.
 */

import { beforeEach, describe, expect, it } from "vitest";
import { kickoutChainModel, turnoverChainModel, type PdfExportEvent } from "../reviewPdfExport";
import { buildMatchReport } from "../reporting/matchReport";
import { normalizeEventsForReporting } from "../reporting/eventTagClassification";
import { loadBallylandersGalballyFixture } from "../reporting/ballylanders-galbally-real-fixture";
import { buildGoldenReportingFixture, GOLDEN_TEAMS } from "../reporting/golden-fixture";
import type { PitchSport } from "../../core/pitch/pitch-config";
import { pdfTextExceptions } from "./kit";
import { chainPageCount, chainPagesA4, type ChainBlock, type ChainPageModel } from "./chainPages";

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
    return { events, home: fx.homeTeam, away: fx.awayTeam };
  }
  const events = normalizeEventsForReporting(buildGoldenReportingFixture() as unknown as PdfExportEvent[]) as readonly PdfExportEvent[];
  return { events, home: GOLDEN_TEAMS.home, away: GOLDEN_TEAMS.away };
}

/** Output pages: those numbered "n / 99" (scratch measuring canvases carry no page number). */
const output = () => pages.filter((p) => p.some((t) => / \/ 99$/.test(t.t)));

/** Every text a block must show, in drawing order, as [label, value] pairs or single texts. */
function expectedSequence(b: ChainBlock): string[][] {
  const seq: string[][] = [];
  if (b.empty !== undefined) return [[b.empty]];
  for (const r of b.rows) {
    if ("heading" in r) seq.push([r.heading]);
    else if ("note" in r) seq.push([r.note]);
    else if ("split" in r) seq.push(r.split.a + r.split.b > 0 ? [r.split.captionA, r.split.captionB] : [r.split.empty]);
    else seq.push([r.label, r.value]);
  }
  return seq;
}

const norm = (x: string) => x.replace(/\s+/g, " ").trim();
/** texts[i..] spells `label` over 1–3 lines and the very next 1–3 lines spell `value`. */
function labelThenValue(texts: string[], label: string, value: string): boolean {
  for (let i = 0; i < texts.length; i++) {
    for (let j = i; j < Math.min(texts.length, i + 3); j++) {
      const l = texts.slice(i, j + 1);
      const labelOk = l.length === 1 ? l[0] === label : norm(l.join(" ")) === norm(label);
      if (!labelOk) continue;
      for (let k = j + 1; k < Math.min(texts.length, j + 4); k++) {
        const v = texts.slice(j + 1, k + 1);
        if (v.length === 1 ? v[0] === value : norm(v.join(" ")) === norm(value)) return true;
      }
    }
  }
  return false;
}

function checkModel(m: ChainPageModel) {
  const before = pages.length;
  const canvases = chainPagesA4(m, 1, 99);
  expect(chainPageCount(m)).toBe(canvases.length);
  const drawn = output().filter((p) => pages.indexOf(p) >= before);
  expect(drawn).toHaveLength(canvases.length);
  const texts = drawn.flat().map((t) => t.t);
  const joined = texts.join(" ");
  // Page titles.
  expect(drawn[0].some((t) => t.t === m.title)).toBe(true);
  drawn.slice(1).forEach((p) => expect(p.some((t) => t.t === `${m.title} (continued)`)).toBe(true));
  for (const b of m.blocks) {
    // Title (possibly wrapped) appears in the drawn text.
    expect(joined.replace(/\s+/g, " ")).toContain(b.title.toUpperCase());
    for (const item of expectedSequence(b)) {
      if (item.length === 2 && b.rows.some((r) => "label" in r && r.label === item[0] && r.value === item[1])) {
        // The label (one line, or wrapped lines) immediately followed by its value (one line, or wrapped lines).
        expect(labelThenValue(texts, item[0], item[1]), `${m.title}: "${item[0]}" → "${item[1]}"`).toBe(true);
      } else {
        for (const s of item) expect(joined.replace(/\s+/g, " "), `${m.title}: ${s}`).toContain(s.replace(/\s+/g, " "));
      }
    }
    for (const n of b.notes ?? []) expect(joined.replace(/\s+/g, " ")).toContain(n.replace(/\s+/g, " "));
  }
  // Readable minimum, nothing narrowed.
  const all = drawn.flat();
  expect(all.filter((t) => t.px < 28).map((t) => `${t.t} @${t.px}`)).toEqual([]);
  expect(all.filter((t) => t.narrowed).map((t) => t.t)).toEqual([]);
  // A continuation page only after the third column (x ≥ 1284) of the previous page is used.
  drawn.slice(0, -1).forEach((p) => expect(p.some((t) => t.x >= 1300 && t.x < 1840 && t.y > 140 && t.y < 1300)).toBe(true));
  return texts;
}

describe("Restart and Turnover Chain Analysis (readable)", () => {
  for (const kind of ["real", "golden"] as const) {
    for (const sport of ["gaelic", "hurling"] as PitchSport[]) {
      it(`${kind} / ${sport}: every production row, heading, caption and note is drawn, readable, paginated`, () => {
        const s = setup(kind);
        const report = buildMatchReport({ events: s.events, homeTeam: s.home, awayTeam: s.away });
        const k = checkModel(kickoutChainModel(report, s.home, s.away, sport));
        const t = checkModel(turnoverChainModel(report, s.home, s.away, sport));
        if (sport === "hurling") expect(k.concat(t).filter((x) => /kickout/i.test(x))).toEqual([]);
        expect(pdfTextExceptions).toEqual([]);
      });
    }
  }

  it("every value on the chain pages comes from the production model (no other figures drawn)", () => {
    const s = setup("real");
    const report = buildMatchReport({ events: s.events, homeTeam: s.home, awayTeam: s.away });
    for (const m of [kickoutChainModel(report, s.home, s.away), turnoverChainModel(report, s.home, s.away)]) {
      const before = pages.length;
      chainPagesA4(m, 1, 99);
      const values = output().filter((p) => pages.indexOf(p) >= before).flat().filter((t) => t.px === 32).map((t) => t.t);
      const modelValues = m.blocks.flatMap((b) => (b.empty !== undefined ? [] : b.rows.flatMap((r) => ("label" in r ? [r.value] : []))));
      // Long values may wrap onto two lines; join them back before comparing.
      expect(values.join(" ")).toBe(modelValues.join(" "));
    }
  });
});
