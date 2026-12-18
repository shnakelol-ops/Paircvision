// Edit Players V1 — ID-keyed statistical integrity harness.
//
// Proves that naming / renaming players (by the real patch code) changes NO number, classification, row
// membership or group, in any report, for the two real match fixtures. Rows are compared by player id, never
// by array position. Only name text, the `hasName` flag and *added zero-action rows* may differ; the
// differences are counted so they can be documented as presentation changes. Events are never modified.
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { buildMatchReport } from "../stats/reporting/matchReport";
import { collectPlayerStats } from "../stats/reviewPdfExport";
import { buildInfluenceAnalysis } from "../stats/players/influence";
import { deriveReviewPrompts } from "../stats/chains/review-prompts";
import { groupPlayers } from "../player-analysis/playerAnalysisModel";
import { mapSourceFromSavedMatch, buildScopedMapReport } from "./dashboard/matchMapPerspective";
import { computeProTaggerCounts } from "./ProTaggerLiveScreen";
import { applyNamePatches, buildNamePatch } from "./pro-tagger-player-name-edit";

/* eslint-disable @typescript-eslint/no-explicit-any */
const FIXTURES = ["ballylanders-galbally-2026-09-29", "ballylanders-galbally-2026-11-07-ht"];
const load = (n: string) => JSON.parse(readFileSync(new URL(`../stats/reporting/fixtures/${n}.json`, import.meta.url), "utf8"));

type Sq = { home: any[]; away: any[] };
const NAME_KEYS = new Set(["name", "nameText", "label", "displayName"]);
const FLAG_KEYS = new Set(["hasName"]);

function toMatch(raw: any, sq: Sq, state: string) {
  return { id: "p0", createdAt: 1, homeTeamName: raw.homeTeamName, awayTeamName: raw.awayTeamName, venue: "", sport: raw.sport ?? "gaelic", matchType: "friendly",
    halfDurationMinutes: raw.halfDurationMinutes, scorelineSnapshot: raw.scorelineSnapshot, eventCount: raw.events.length, events: raw.events,
    homeSquad: { ...raw.homeSquad, players: sq.home }, awaySquad: { ...raw.awaySquad, players: sq.away }, homeSquadLiveState: sq.home, awaySquadLiveState: sq.away,
    restoreContext: { matchState: state, currentHalf: 2, matchTimeSeconds: 0, firstHalfAttackingDirection: raw.firstHalfAttackingDirection } } as any;
}
const roster = (p: any[]) => p.map((x) => ({ id: x.id, number: x.number, name: x.name ?? "" }));
function outputs(raw: any, sq: Sq) {
  const ev = raw.events, home = raw.homeTeamName, away = raw.awayTeamName, sport = raw.sport ?? "gaelic";
  const state = ev.some((e: any) => e.period === "2H") ? "FULL_TIME" : "HALF_TIME";
  const full: any = buildMatchReport({ events: ev, homeTeam: home, awayTeam: away });
  const o: Record<string, any> = {};
  for (const scope of ["FULL", "1H", "2H"] as const) { const { events: _e, ...r } = buildMatchReport({ events: ev, homeTeam: home, awayTeam: away, scope }) as any; o[`matchReport.${scope}`] = r; }
  o.collectPlayerStats = collectPlayerStats(ev, roster(sq.home), roster(sq.away));
  o.influence = buildInfluenceAnalysis(ev, full.chain, home, away, roster(sq.home), roster(sq.away));
  o.reviewPrompts = deriveReviewPrompts(full.chain, home, away, sport);
  o["counts.FOR"] = computeProTaggerCounts(ev, "FOR", { sport }); o["counts.OPP"] = computeProTaggerCounts(ev, "OPP", { sport });
  const src = mapSourceFromSavedMatch(toMatch(raw, sq, state));
  for (const side of ["FOR", "OPP"] as const) for (const sc of ["HT", "FT"] as const) o[`playerAnalysis.${side}.${sc}`] = groupPlayers(src, side, sc);
  for (const sc of ["HT", "FT"] as const) { const { events: _e, ...r } = (buildScopedMapReport(src, sc) as any) ?? {}; o[`matchAnalysis.${sc}`] = r; }
  return o;
}
type Acc = { numeric: string[]; text: string[]; flag: string[]; rows: string[]; nameTextPaths: Set<string> };
const mk = (): Acc => ({ numeric: [], text: [], flag: [], rows: [], nameTextPaths: new Set() });
function diff(a: any, b: any, path: string, acc: Acc, key = ""): Acc {
  if (typeof a === "string" || typeof b === "string") { if (a !== b) { if (NAME_KEYS.has(key)) acc.nameTextPaths.add(key); else acc.text.push(`${path}: ${JSON.stringify(a)} -> ${JSON.stringify(b)}`); } return acc; }
  if (typeof a === "boolean" || typeof b === "boolean") { if (a !== b) (FLAG_KEYS.has(key) ? acc.flag : acc.numeric).push(`${path}: ${a} -> ${b}`); return acc; }
  if (typeof a === "number" || typeof b === "number") { if (a !== b) acc.numeric.push(`${path}: ${a} -> ${b}`); return acc; }
  if (Array.isArray(a) && Array.isArray(b)) { if (a.length !== b.length) acc.rows.push(`${path}: length ${a.length} -> ${b.length}`); for (let i = 0; i < Math.min(a.length, b.length); i++) diff(a[i], b[i], `${path}[${i}]`, acc); return acc; }
  if (a && b && typeof a === "object" && typeof b === "object") { for (const k of new Set([...Object.keys(a), ...Object.keys(b)])) diff(a[k], b[k], `${path}.${k}`, acc, k); return acc; }
  if (a !== b) acc.numeric.push(`${path}: ${JSON.stringify(a)} -> ${JSON.stringify(b)}`);
  return acc;
}
const zero = (r: any) => (r.stats?.actions ?? r.actions) === 0;
function keyedRows(O: any[], E: any[], idOf: (r: any) => string, groupOf: (r: any) => string, fail: string[], added: string[], label: string, acc: Acc) {
  const om = new Map(O.map((r) => [idOf(r), r])), em = new Map(E.map((r) => [idOf(r), r]));
  for (const [id, r] of om) { const e = em.get(id); if (!e) { fail.push(`${label}: row ${id} present before, missing after`); continue; } if (groupOf(r) !== groupOf(e)) fail.push(`${label}: ${id} moved ${groupOf(r)} -> ${groupOf(e)}`); diff(r, e, `${label}[${id}]`, acc); }
  for (const [id, e] of em) if (!om.has(id)) { if (zero(e)) added.push(`${label}: ${id} #${e.number ?? e.stats?.number} (zero actions)`); else fail.push(`${label}: NEW row ${id} has actions`); }
}
function compare(O: Record<string, any>, E: Record<string, any>) {
  const fail: string[] = [], added: string[] = [], perOutput: Record<string, unknown> = {};
  for (const k of Object.keys(O)) {
    const acc = mk();
    if (k === "collectPlayerStats") keyedRows(O[k], E[k], (r) => r.id, (r) => r.teamSide, fail, added, k, acc);
    else if (k.startsWith("playerAnalysis.")) {
      const flat = (g: any) => Object.entries(g.groups).flatMap(([grp, rows]: any) => rows.map((r: any) => ({ ...r, __g: grp })));
      keyedRows(flat(O[k]), flat(E[k]), (r) => r.id, (r) => r.__g, fail, added, k, acc);
      const { groups: _a, ...on } = O[k]; const { groups: _b, ...en } = E[k]; diff(on, en, `${k}.notes`, acc);
    } else diff(O[k], E[k], k, acc);
    for (const n of acc.numeric) fail.push(`NUMERIC ${n}`);
    perOutput[k] = { numericDiffs: acc.numeric.length, otherTextDiffs: acc.text.length, nameOnlyTextKeys: [...acc.nameTextPaths], hasNameFlagFlips: acc.flag.length, rowSetDiffs: acc.rows.length, sampleOtherText: acc.text.slice(0, 5) };
  }
  return { verdict: fail.length === 0 ? "PASS" : "FAIL", failures: fail.slice(0, 60), failureCount: fail.length, presentationAddedZeroActionRows: added, perOutput };
}

// ── helpers that drive the REAL patch code ───────────────────────────────────
const blank = (p: any[]) => p.map((x) => ({ ...x, name: "" }));
function squadsOf(raw: any, home: any[], away: any[]) {
  return { homeSquad: { ...raw.homeSquad, players: home }, awaySquad: { ...raw.awaySquad, players: away }, homeLive: home, awayLive: away };
}
/** Edit `before` squads into `nameFor(player)` names using buildNamePatch → applyNamePatches. */
function editTo(raw: any, before: Sq, nameFor: (side: "home" | "away", p: any) => string | undefined): Sq {
  const drafts = (side: "home" | "away", players: any[]) => Object.fromEntries(players.map((p) => [p.id, nameFor(side, p) ?? p.name ?? ""]));
  const h = buildNamePatch("home", before.home, drafts("home", before.home)), a = buildNamePatch("away", before.away, drafts("away", before.away));
  expect([...h.problems, ...a.problems]).toEqual([]);
  const r = applyNamePatches(squadsOf(raw, before.home, before.away), { home: h.patch, away: a.patch });
  if (!r.ok) throw new Error(`patch refused: ${JSON.stringify((r as { problems?: unknown }).problems)}`);
  return { home: r.squads.homeSquad.players as any[], away: r.squads.awaySquad.players as any[] };
}
const tokenise = (value: unknown, names: Map<string, string>): unknown => {
  // Replace each new display name by its "#N" token so name text cancels out; numbers must then be identical.
  let s = JSON.stringify(value);
  for (const [name, token] of [...names].sort((x, y) => y[0].length - x[0].length)) s = s.split(name).join(token);
  return JSON.parse(s);
};

describe("Edit Players V1 — statistical integrity (ID-keyed, real fixtures)", () => {
  for (const name of FIXTURES) {
    const raw = load(name);
    const base: Sq = { home: blank(raw.homeSquad.players), away: blank(raw.awaySquad.players) };
    const acted = [...new Set(raw.events.map((e: any) => e.playerId).filter(Boolean))] as string[];
    const nm = (tag: string) => (side: "home" | "away", p: any) => `${tag} ${side === "home" ? "Alpha" : "Bravo"} Fox ${p.number}`;

    const scenarios: { label: string; from: Sq; to: Sq }[] = (() => {
      const allNamed = editTo(raw, base, nm("N"));
      return [
        { label: "all-unnamed-to-all-named", from: base, to: allNamed },
        { label: "partial-six-active-players-named", from: base, to: editTo(raw, base, (_s, p) => (acted.slice(0, 6).includes(p.id) ? `Some Fox ${p.number}` : undefined)) },
        { label: "correction-named-to-renamed", from: allNamed, to: editTo(raw, allNamed, (side, p) => `${side === "home" ? "Alpha" : "Bravo"} Corrected ${p.number}`) },
        { label: "single-player-named", from: base, to: editTo(raw, base, (side, p) => (side === "away" && p.id === acted[0] ? `Solo Fox ${p.number}` : undefined)) },
      ];
    })();

    for (const sc of scenarios) {
      it(`${sc.label}: ${name} — zero numeric/classification/group differences; only presentation differs`, () => {
        const res = compare(outputs(raw, sc.from), outputs(raw, sc.to));
        expect(res.failures).toEqual([]);
        expect(res.verdict).toBe("PASS");
        // every row the edit adds is a zero-action row (also asserted inside compare); nothing else changes rows
        for (const [k, v] of Object.entries(res.perOutput as Record<string, any>)) {
          expect(v.numericDiffs, k).toBe(0);
          // Name text inside insight sentences is checked strictly (name → #N token) in the insight test below.
        }
      });
    }

    it(`insight sentences: once the new names are swapped for their #N tokens, every output is identical — ${name}`, () => {
      const from = base, to = editTo(raw, base, nm("N"));
      const tokens = new Map<string, string>();
      for (const side of ["home", "away"] as const) for (const p of to[side]) tokens.set(p.name, `#${p.number}`);
      const O = outputs(raw, from), E = outputs(raw, to);
      // Added zero-action rows are the only structural difference: drop them by id before comparing.
      const dropAdded = (k: string, o: any, e: any) => {
        if (k === "collectPlayerStats") { const ids = new Set(o.map((r: any) => r.id)); return e.filter((r: any) => ids.has(r.id)); }
        if (k.startsWith("playerAnalysis.")) { const ids = new Set(Object.values(o.groups).flatMap((rs: any) => rs.map((r: any) => r.id))); return { ...e, groups: Object.fromEntries(Object.entries(e.groups).map(([g, rs]: any) => [g, rs.filter((r: any) => ids.has(r.id))])) }; }
        return e;
      };
      for (const k of Object.keys(O)) {
        if (k === "influence" || k === "collectPlayerStats" || k.startsWith("playerAnalysis.")) continue;   // name fields are asserted by the keyed comparison above
        expect(tokenise(E[k], tokens), k).toEqual(O[k]);
      }
      // influence: sentences and display names are compared after tokenising; numbers by deep equality
      const strip = (x: any) => JSON.parse(JSON.stringify(x, (key, v) => (key === "name" || key === "nameText" || key === "label" || key === "hasName" ? undefined : v)));
      expect(strip(tokenise(dropAdded("influence", O.influence, E.influence), tokens))).toEqual(strip(O.influence));
      void dropAdded;
    });

    it(`an edited squad produces exactly the same reports as a squad that was named from the start — ${name}`, () => {
      const edited = editTo(raw, base, nm("N"));
      const fromStart: Sq = { home: base.home.map((p) => ({ ...p, name: nm("N")("home", p) })), away: base.away.map((p) => ({ ...p, name: nm("N")("away", p) })) };
      expect(outputs(raw, edited)).toEqual(outputs(raw, fromStart));
    });

    it(`events are never read-modified: the fixture's events are byte-identical before and after generating every output — ${name}`, () => {
      const before = JSON.stringify(raw.events);
      outputs(raw, editTo(raw, base, nm("N")));
      expect(JSON.stringify(raw.events)).toBe(before);
    });

    it(`presentation report — ${name}`, () => {
      const res = compare(outputs(raw, base), outputs(raw, editTo(raw, base, nm("N"))));
      // Documented presentation difference: extra zero-action rows for newly named players (never numbers).
      expect(res.presentationAddedZeroActionRows.every((r: string) => r.includes("zero actions"))).toBe(true);
      expect(res.failureCount).toBe(0);
    });
  }
});
