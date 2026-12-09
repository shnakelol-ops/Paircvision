/**
 * Zero-regression capture harness. NOT a test (its name does not match *.test.ts, so CI never runs it).
 * Replays identical match data through every existing Match Analysis page, the three Intelligence Pack
 * cards, the possession engine and the match report, in all four sports, with a recording canvas, and
 * writes one JSON evidence file. See README.md in this folder for the before / after procedure.
 */
import { createHash } from "node:crypto";
import { fileURLToPath } from "node:url";
import { readFileSync, writeFileSync } from "node:fs";
import { beforeEach, describe, it } from "vitest";
import { HT_FIXTURE, savedMatch, secondHalfOf } from "../../pro-tagger/dashboard/matchMapTestFixtures";
import { mapSourceFromSavedMatch } from "../../pro-tagger/dashboard/matchMapPerspective";
import { analysisPageJob } from "../../pro-tagger/dashboard/MatchAnalysisPreview";
import { renderHtFtDashboardPng } from "../../pro-tagger/dashboard/htFtDashboardRenderer";
import { renderScoringMapPng, renderTurnoverMapPng, renderKickoutMapPng } from "../../pro-tagger/dashboard/matchMapRenderer";
import { renderOutcomesPng } from "../outcomeInsightsRenderer";
import { OUTCOME_GRAPHIC_IDS } from "../outcomeInsightsModel";
import { buildPackPlan, buildPlayerPackPlan } from "../../pro-tagger/dashboard/matchAnalysisPack";
import { PLAYER_GROUP_IDS } from "../../player-analysis/playerAnalysisModel";
import { renderPlayerAnalysisPng } from "../../player-analysis/playerAnalysisRenderer";
import { buildMatchReport } from "../../stats/reporting/matchReport";
import { buildPossessionOutcomeSummary } from "../../stats/chains/possession-outcomes-engine";
import { buildIntelligencePack, packToFiles } from "../../stats/intelligencePack";
import type { LoggedMatchEvent } from "../../core/stats/saved-match";

const OUT = process.env.REGRESSION_OUT ?? "regression-evidence.json";
const SPORTS = ["gaelic", "ladies_football", "hurling", "camogie"] as const;

let log: unknown[] = [];
function makeCtx() {
  const target: Record<string, unknown> = {};
  return new Proxy(target, {
    get(t, p: string) {
      if (p in t) return t[p];
      if (p === "measureText") return (s: string) => { log.push(["measureText", s]); return { width: String(s).length * 8, actualBoundingBoxAscent: 8, actualBoundingBoxDescent: 2 }; };
      if (p === "createLinearGradient" || p === "createRadialGradient") return (...a: unknown[]) => { log.push([p, ...a]); return { addColorStop: (...b: unknown[]) => log.push(["stop", ...b]) }; };
      if (p === "getTransform") return () => ({ a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 });
      if (p === "createPattern") return () => null;
      return (...a: unknown[]) => { log.push([p, ...a.map((x) => (typeof x === "object" && x ? "[obj]" : x))]); };
    },
    set(t, p: string, v) { t[p] = v; log.push(["set", p, typeof v === "object" ? "[obj]" : v]); return true; },
  });
}
class Cnv {
  width = 0; height = 0; style = {}; ctx = makeCtx();
  getContext() { return this.ctx; }
  toBlob(cb: (b: Blob) => void, type?: string) { log.push(["toBlob", this.width, this.height, type]); cb(new Blob(["x"], { type: type ?? "image/png" })); }
  toDataURL() { return "data:image/png;base64,AAAA"; }
}
beforeEach(() => {
  (globalThis as { document?: unknown }).document = {
    createElement: (t: string) => (t === "canvas" ? new Cnv() : { click() {}, style: {}, setAttribute() {}, remove() {} }),
    body: { appendChild() {}, removeChild() {} },
    fonts: { load: async () => [], ready: Promise.resolve() },
  };
});
// Optional evidence: REGRESSION_LOGS=<file> also writes every recorded canvas call log, in capture order,
// so two runs can be diffed call by call (used to prove a visual change touches only the intended element).
const DUMP = process.env.REGRESSION_LOGS;
const dumped: unknown[] = [];
const sha = (x: unknown) => (DUMP && Array.isArray(x) && Array.isArray(x[0]) ? dumped.push(x) : 0, createHash("sha256").update(JSON.stringify(x)).digest("hex").slice(0, 16));
// Strip additive PR-1 metadata so before and after compare like for like.
const STRIP = new Set(["stopReason", "stopEvent", "sawOppositionAttempt", "originClockKnown"]);
function strip(v: unknown): unknown {
  if (Array.isArray(v)) return v.map(strip);
  if (v && typeof v === "object") return Object.fromEntries(Object.entries(v as object).filter(([k]) => !STRIP.has(k)).map(([k, x]) => [k, strip(x)]));
  return v;
}

type Case = { name: string; events: LoggedMatchEvent[]; state: "HALF_TIME" | "FULL_TIME"; base: Partial<Parameters<typeof savedMatch>[0]> };
function cases(): Case[] {
  const f2 = JSON.parse(readFileSync(new URL("../../stats/reporting/fixtures/ballylanders-galbally-2026-09-29.json", import.meta.url), "utf8"));
  // Anonymised events-only full-time match; override the path when running against a tree that lacks it.
  const gal = JSON.parse(readFileSync(process.env.EVENTS_ONLY_FIXTURE ?? fileURLToPath(new URL("../fixtures/events-only-fulltime.json", import.meta.url)), "utf8"));
  const dir = HT_FIXTURE.firstHalfAttackingDirection;
  return [
    { name: "galbally-1107-HT", events: HT_FIXTURE.events, state: "HALF_TIME", base: {} },
    { name: "galbally-1107-FT", events: [...HT_FIXTURE.events, ...secondHalfOf(HT_FIXTURE.events)], state: "FULL_TIME", base: {} },
    { name: "galbally-0929-FT", events: f2.events, state: "FULL_TIME", base: { homeTeamName: f2.homeTeamName, awayTeamName: f2.awayTeamName, homeSquad: f2.homeSquad, awaySquad: f2.awaySquad } },
    { name: "events-only-FT", events: gal.events, state: "FULL_TIME", base: { restoreContext: { matchState: "FULL_TIME", currentHalf: 2, matchTimeSeconds: 3600, firstHalfAttackingDirection: gal.firstHalfAttackingDirection } } },
  ].map((c) => ({ ...c, dir } as unknown as Case));
}

describe("capture", () => {
  it("writes evidence", async () => {
    const out: Record<string, unknown> = {};
    const renderers = { dashboard: renderHtFtDashboardPng, scoring: renderScoringMapPng, turnovers: renderTurnoverMapPng, kickouts: renderKickoutMapPng, outcomes: renderOutcomesPng };
    for (const c of cases()) {
      for (const sport of SPORTS) {
        const key = `${c.name}|${sport}`;
        const rc = c.base.restoreContext ?? { matchState: c.state, currentHalf: c.state === "FULL_TIME" ? 2 : 1, matchTimeSeconds: 1800, firstHalfAttackingDirection: HT_FIXTURE.firstHalfAttackingDirection };
        const match = savedMatch({ events: c.events, sport, ...c.base, restoreContext: { ...rc, matchState: c.state } as never });
        const source = mapSourceFromSavedMatch(match);
        const rec: Record<string, unknown> = {};
        // Analysis pages
        const scopes = c.state === "FULL_TIME" ? (["HT", "FT"] as const) : (["HT"] as const);
        for (const scope of scopes) for (const page of ["dashboard", "scoring", "turnovers"] as const) for (const side of page === "dashboard" ? (["FOR"] as const) : (["FOR", "OPP"] as const)) {
          log = [];
          const job = analysisPageJob(source, page, scope, side, renderers);
          const file = await job.render();
          rec[`${page}|${scope}|${side}`] = { key: job.key, filename: job.filename, w: file.size, type: file.type, calls: log.length, hash: sha(log) };
        }
        for (const half of c.state === "FULL_TIME" ? (["1H", "2H"] as const) : (["1H"] as const)) for (const side of ["FOR", "OPP"] as const) {
          log = [];
          const job = analysisPageJob(source, "kickouts", "HT", side, renderers, undefined, half);
          const file = await job.render();
          rec[`kickouts|${half}|${side}`] = { key: job.key, filename: job.filename, type: file.type, calls: log.length, hash: sha(log) };
        }
        // NEW in PR 2 (Outcomes tab). Existing keys above are untouched; "before" runs on a tree without Outcomes skip these.
        if (process.env.REGRESSION_SKIP_OUTCOMES !== "1") for (const scope of scopes) for (const g of OUTCOME_GRAPHIC_IDS) {
          log = [];
          const job = analysisPageJob(source, "outcomes", scope, "FOR", renderers as never, undefined, "1H", g);
          const file = await job.render();
          rec[`outcomes|${g}|${scope}`] = { key: job.key, filename: job.filename, type: file.type, calls: log.length, hash: sha(log) };
        }
        // NEW in the Match Analysis Pack PR: the three bundles per scope (ids, cache keys, filenames). Existing keys are untouched.
        if (process.env.REGRESSION_SKIP_PACK !== "1") for (const scope of scopes) for (const bundle of ["analysis", "outcomes", "all"] as const) {
          const plan = buildPackPlan(source, scope, bundle);
          const jobs = plan.map((i) => analysisPageJob(source, i.page, scope, i.side, renderers as never, undefined, i.half, i.outcome));
          rec[`pack|${bundle}|${scope}`] = { count: plan.length, ids: plan.map((i) => i.id), keys: jobs.map((j) => j.key), filenames: jobs.map((j) => j.filename), hash: sha(jobs.map((j) => [j.key, j.filename])) };
        }
        // NEW in Player Analysis V1 (opt-in: REGRESSION_PLAYERS=1, so the 440 existing points are compared on their own).
        // Every group (first player's card), both teams, HT and FT, plus each group's Player Analysis bundle plan. These keys do not exist before this change.
        if (process.env.REGRESSION_PLAYERS === "1") for (const scope of scopes) for (const side of ["FOR", "OPP"] as const) {
          for (const g of PLAYER_GROUP_IDS) {
            log = [];
            const job = analysisPageJob(source, "players", scope, side, { ...renderers, players: renderPlayerAnalysisPng } as never, undefined, "1H", "scores", g, 0);
            const file = await job.render();
            rec[`players|${g}|${scope}|${side}`] = { key: job.key, filename: job.filename, type: file.type, calls: log.length, hash: sha(log) };
            const plan = buildPlayerPackPlan(source, scope, side, g);
            rec[`pack|players|${g}|${scope}|${side}`] = { count: plan.length, ids: plan.map((i) => i.id) };
          }
        }
        // Engine + report figures
        const chain = c.events.map((e) => ({ ...e, id: String(e.id) })) as never[];
        rec.possessionSummary = strip(buildPossessionOutcomeSummary(chain));
        const homeScoreEvents = c.events;
        const report = buildMatchReport({ events: homeScoreEvents as never, homeTeam: match.homeTeamName, awayTeam: match.awayTeamName, scope: c.state === "FULL_TIME" ? "FT" : "1H" } as never);
        rec.report = strip(JSON.parse(JSON.stringify(report)));
        // Intelligence Pack cards (existing graphics)
        log = [];
        const sc = report.ledger;
        const pack = await buildIntelligencePack({
          stageLabel: c.state === "FULL_TIME" ? "Full Time" : "Half Time", homeTeamName: match.homeTeamName, awayTeamName: match.awayTeamName,
          venueLabel: "", clockLabel: "x", homeScore: sc.forScore, awayScore: sc.oppScore, events: c.events as never, sport,
        } as never);
        rec.pack = { files: packToFiles(pack).map((f) => ({ n: f.name, s: f.size })), calls: log.length, hash: sha(log) };
        out[key] = rec;
      }
    }
    writeFileSync(OUT, JSON.stringify(out, null, 1));
    if (DUMP) writeFileSync(DUMP, JSON.stringify(dumped));
  }, 600000);
});
