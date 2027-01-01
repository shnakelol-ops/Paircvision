import { afterAll, beforeAll, expect, it, vi } from "vitest";
import * as fc from "fast-check";
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { resolve } from "node:path";
import { fixtureOf, matchArb, type MatchCaseInput } from "./generator";
import { capture } from "./capture";
import { installCanvas } from "./canvas";
import { runMatch, scope } from "./run";
import { fixedCases } from "./fixed";
import { classify, known } from "./known";
import type { Check, Plant, Rule } from "./properties";

const seed = Number(process.env.MM_SEED ?? 20270101);
const runs = Number(process.env.MM_RUNS ?? 1000);
const out = resolve(process.env.MM_OUT ?? "out/stage2");
const replayFile = process.env.MM_REPLAY;
// Preview only: report the verdict as if every proposed entry were approved.
const acceptProposed = process.env.MM_ACCEPT_PROPOSED === "1";
const shrinkLimit = Number(process.env.MM_SHRINK ?? 8);
const rules: Rule[] = ["SAME_METRIC", "MIRROR", "BUCKETS", "SCORING", "UNKNOWN"];
if (!Number.isSafeInteger(seed) || !Number.isInteger(runs) || runs < 1 || runs > 100000) throw Error("Invalid MM_SEED or MM_RUNS");

const save = (name: string, data: unknown) => writeFileSync(resolve(out, name), JSON.stringify(data, null, 2) + "\n");
beforeAll(() => installCanvas());
afterAll(() => vi.unstubAllGlobals());

const a = (kind: string, extra: object = {}) => ({ kind, pick: 0, flag: true, x: 400, y: 500, gap: 10, restartMethod: "Clean", retain: true, restartTapped: true, player: 3, ...extra });
const control = { attackDirection: "right", firstOwner: "FOR", secondOwner: "OPP", restartsRecorded: true,
  first: [a("turnover"), a("goal"), a("turnover"), a("point"), a("wide")], second: [a("turnover"), a("goal")] } as unknown as MatchCaseInput;

it("all five rules catch a deliberately altered value (comparator self-test, not mutation testing)", async () => {
  const definitions: { rule: Rule; id: string; damage: (v: unknown) => unknown }[] = [
    { rule: "SAME_METRIC", id: "current.live.turnovers", damage: v => Number(v) + 1 },
    { rule: "MIRROR", id: "mirror.dashboard", damage: v => { const x = structuredClone(v) as { turnovers: { value: string } }[]; x[0].turnovers.value += "1"; return x; } },
    { rule: "BUCKETS", id: "current.pdf.howWon.partition", damage: v => Number(v) + 1 },
    { rule: "SCORING", id: "current.ledger.score", damage: v => { const x = structuredClone(v) as number[]; x[2] += 1; return x; } },
    { rule: "UNKNOWN", id: "unknown.restartOwner", damage: () => ["0", "0 retained"] },
  ];
  const normal = await runMatch(control);
  expect(normal.errors).toEqual([]);
  for (const d of definitions) {
    const base = normal.checks.filter(c => c.id === d.id);
    expect(base.length, d.id).toBeGreaterThan(0);
    expect(base.every(c => c.pass), d.id + " control").toBe(true);
    const plant: Plant = ({ id, actual }) => id === d.id ? d.damage(actual) : actual;
    const bad = (await runMatch(control, plant)).checks.find(c => c.id === d.id && !c.pass);
    expect(bad?.rule, d.id).toBe(d.rule);
  }
});

const isUnexpected = (id: string) => async (input: MatchCaseInput) =>
  !(await runMatch(input)).checks.some(c => c.id === id && !c.pass && !classify(c));

it("verifies the five rules across every registered surface", async () => {
  if (replayFile) {
    const saved = JSON.parse(readFileSync(resolve(replayFile), "utf8"));
    const result = await runMatch(saved.input);
    const again = result.checks.find(c => c.id === saved.check.id && c.scope === saved.check.scope && !c.pass);
    expect(again, "Saved counterexample no longer fails: fixed, or the harness changed").toBeDefined();
    expect(again!.actual).toEqual(saved.check.actual);
    return;
  }
  mkdirSync(resolve(out, "findings"), { recursive: true });
  rmSync(resolve(out, "findings"), { recursive: true, force: true });
  mkdirSync(resolve(out, "findings"), { recursive: true });
  const samples = fc.sample(matchArb, { seed, numRuns: runs });
  const counts = Object.fromEntries(rules.map(r => [r, { passed: 0, failed: 0 }])) as Record<Rule, { passed: number; failed: number }>;
  const byRef = new Map<string, { hits: number; example: Check }>();
  const unexpected = new Map<string, { hits: number; example: Check }>();
  const errors = new Map<string, number>();
  const coverage: Record<string, number> = {};
  const count = (k: string, n = 1) => { coverage[k] = (coverage[k] ?? 0) + n; };
  // Fixed cases run first, every time: they guarantee the empty denominators that random matches rarely give.
  for (const input of [...fixedCases, ...samples]) {
    const fixture = fixtureOf(input);
    for (const e of capture(fixture)) { count(`kind.${e.kind}`); if (e.playerId) count("events.playerTagged"); count("events"); }
    for (const h of [1, 2]) if (!fixture.steps.some(s => s.ev.half === h)) count("matches.emptyHalf");
    if (!input.restartsRecorded) count("matches.noRestartsRecorded");
    const result = await runMatch(input);
    for (const e of result.errors) errors.set(e, (errors.get(e) ?? 0) + 1);
    for (const c of result.checks) {
      counts[c.rule][c.pass ? "passed" : "failed"]++;
      if (c.pass) continue;
      const k = classify(c);
      const map = k ? byRef : unexpected, key = k ? `${k.ref}|${c.id}` : c.id;
      const prev = map.get(key);
      if (prev) prev.hits++; else map.set(key, { hits: 1, example: c });
    }
  }

  const findings = [];
  for (const [id, entry] of [...unexpected].slice(0, shrinkLimit)) {
    const shrunk = await fc.check(fc.asyncProperty(matchArb, isUnexpected(id)), { seed, numRuns: runs });
    const input = shrunk.counterexample?.[0] ?? samples[0];
    const c = (await runMatch(input)).checks.find(x => x.id === id && !x.pass) ?? entry.example;
    const file = `findings/${id}.json`;
    save(file, { id, seed, path: shrunk.counterexamplePath, hits: entry.hits, check: c, input, fixture: fixtureOf(input), events: capture(fixtureOf(input), id.includes("legacy-v2-noowner") ? "legacy-v2-noowner" : id.includes("legacy-v2") ? "legacy-v2" : "current"),
      replay: `MM_REPLAY=${file} npm test` });
    findings.push({ id, hits: entry.hits, file, expected: c.expected, actual: c.actual });
  }

  if (process.env.MM_PROBE) coverage.probe = Number((globalThis as Record<string, unknown>).__mm ?? 0);
  const hitRefs = new Set([...byRef.keys()].map(k => k.split("|")[0]));
  const stale = runs >= 200 ? [...new Set(known.map(k => k.ref))].filter(r => !hitRefs.has(r) && !(scope === "current" && ["D1", "D2", "H1"].includes(r))) : [];
  const unapproved = acceptProposed ? [] : [...hitRefs].filter(r => known.some(k => k.ref === r && !k.approvedBy)).sort();
  const missingKinds = runs >= 200 ? ["GOAL", "POINT", "TWO_POINTER", "FORTY_FIVE_TWO_POINT", "WIDE", "SHOT", "KICKOUT_WON", "KICKOUT_CONCEDED", "TURNOVER_WON", "TURNOVER_LOST",
    "FREE_WON", "FREE_CONCEDED", "FORTY_FIVE_WON", "SIDELINE_WON", "YELLOW_CARD", "SIN_BIN", "RED_CARD"].filter(k => !coverage[`kind.${k}`]) : [];
  const verdict =
    errors.size ? "FAILED: harness errors" :
    unexpected.size ? "FAILED: unexpected statistical failures" :
    missingKinds.length ? "FAILED: generator coverage" :
    stale.length ? "FAILED: stale known entries" :
    unapproved.length ? "FAILED: known failures awaiting founder approval" : acceptProposed ? "PASSED (preview: proposed list treated as approved)" : "PASSED";
  const group = (category: string) => [...byRef].filter(([k]) => known.find(x => x.ref === k.split("|")[0])!.category === category)
    .map(([k, v]) => { const [ref, id] = k.split("|"); return { ref, id, hits: v.hits, expected: v.example.expected, actual: v.example.actual }; })
    .sort((x, y) => x.ref.localeCompare(y.ref) || x.id.localeCompare(y.id));
  const report = {
    verdict, scope, fixedCases: fixedCases.length, commit: execFileSync("git", ["rev-parse", "HEAD"], { encoding: "utf8" }).trim(), seed, runs,
    uniqueInputs: new Set(samples.map(s => JSON.stringify(s))).size, counts,
    unexpected: [...unexpected].map(([id, v]) => ({ id, hits: v.hits, scope: v.example.scope, expected: v.example.expected, actual: v.example.actual })),
    harnessErrors: [...errors].map(([message, hits]) => ({ message, hits })), missingKinds, staleKnown: stale, awaitingApproval: unapproved,
    knownDefects: group("known-defect"), contractConflicts: group("contract-conflict"), schemaLimitations: group("schema-limitation"), robustness: group("robustness"),
    shrunkCounterexamples: findings, coverage,
  };
  save("report.json", report);
  const lines = [`VERDICT: ${verdict}`, `seed ${seed}, scope ${scope}, ${fixedCases.length} fixed cases + ${runs} random matches (${report.uniqueInputs} distinct)`,
    ...rules.map(r => `${r}: ${counts[r].passed} passed, ${counts[r].failed} failed`),
    `unexpected failing ids: ${unexpected.size}; harness errors: ${errors.size}`,
    ...report.unexpected.slice(0, 20).map(u => `  UNEXPECTED ${u.id} expected ${JSON.stringify(u.expected)} actual ${JSON.stringify(u.actual)}`),
    ...known.map(k => k.ref).filter((r, i, all) => all.indexOf(r) === i).map(r => `${r} ${known.find(k => k.ref === r)!.title}: ${[...byRef].filter(([k]) => k.startsWith(r + "|")).reduce((s, [, v]) => s + v.hits, 0)} hits`)];
  writeFileSync(resolve(out, "summary.txt"), lines.join("\n") + "\n");
  console.log(lines.join("\n"));
  expect(verdict.startsWith("PASSED"), verdict).toBe(true);
});
