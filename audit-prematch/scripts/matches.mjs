import { writeFileSync, mkdirSync } from "node:fs";
import { makeFixture, S, W, SH, LOSE, FOUL, SIDE, rep, METHODS } from "./gen-audit.mjs";
const lose = (n, who) => rep(n, (i) => ({ ...LOSE(METHODS[(i * 3 + n) % 5]), ...(who ? { who } : {}) }));
const foul = (n) => rep(n, () => FOUL());
const side = (n) => rep(n, () => SIDE());
const G = (t) => S("GOAL", t), P = (t) => S("POINT", t), T2 = (t) => S("TWO_POINT", t);

// ───────────── Audit A (fixture G): standard championship, Home 2-14 (20) v Away 1-12 (15)
export const cfgA = {
  id: "G", prefix: "G", tag: "G", seed: 71010, halfMinutes: 30, attackDirection: "right",
  title: "Audit A — Standard championship (SYNTHETIC TEST DATA)",
  home: "Ardmore TEST", away: "Kilbrin TEST", venue: "SYNTHETIC TEST DATA - Audit Park A",
  starter: { 1: "FOR", 2: "OPP" }, retain: { FOR: 0.72, OPP: 0.68 }, unknownP: 0.05,
  decks: {
    1: {
      FOR: [G("Play"), P("Play"), P("Play"), P("Play"), P("Free"), P("Free"), P("Mark"), T2("Play"),
        W("Play"), W("Play"), W("Free"), SH("Short"), SH("Block/Save"), ...lose(9), ...foul(4), ...side(2)],
      OPP: [G("Play"), P("Play"), P("Play"), P("Play"), P("Free"), T2("Play"),
        W("Play"), W("Play"), W("Play"), W("Free"), SH("Short"), SH("Post"), ...lose(9), ...foul(4), ...side(2)],
    },
    2: {
      FOR: [G("Penalty"), P("Play"), P("Play"), P("Play"), P("Free"), T2("Free"),
        W("Play"), W("Play"), W("45"), SH("Post"), SH("Block/Save"), ...lose(8), ...foul(4), ...side(2)],
      OPP: [P("Play"), P("Play"), P("Play"), P("Free"), P("Free"), P("45"),
        W("Play"), W("Play"), W("45"), SH("Block/Save"), ...lose(8), ...foul(4), ...side(2)],
    },
  },
  subs: [
    { half: 1, clock: 1200, team: "FOR", out: 7, in: 16 },
    { half: 2, clock: 420, team: "OPP", out: 6, in: 17 },
    { half: 2, clock: 480, team: "FOR", out: 11, in: 17 },
    { half: 2, clock: 900, team: "FOR", out: 14, in: 18 },
    { half: 2, clock: 1080, team: "OPP", out: 12, in: 16 },
  ],
  cards: [{ half: 1, at: 0.5, team: "FOR", tile: "Yellow" }, { half: 2, at: 0.4, team: "OPP", tile: "Yellow" }, { half: 2, at: 0.85, team: "OPP", tile: "Sin Bin" }],
};

// ───────────── Audit B (fixture H): high scoring, Home 3-21 (30) v Away 2-19 (25)
export const cfgB = {
  id: "H", prefix: "H", tag: "H", seed: 88020, halfMinutes: 35, attackDirection: "left",
  title: "Audit B — High-scoring pressure (SYNTHETIC TEST DATA)",
  home: "Corrán TEST", away: "Drumlish TEST", venue: "SYNTHETIC TEST DATA - Audit Park B",
  starter: { 1: "OPP", 2: "FOR" }, retain: { FOR: 0.66, OPP: 0.6 }, unknownP: 0.04,
  decks: {
    1: {
      FOR: [G("Play"), P("Play"), P("Free"), T2("Free"),
        W("Play"), W("Play"), W("Free"), W("Play", true), W("Play", true), SH("Short"), SH("Block/Save"), SH("Post"),
        ...lose(11), ...foul(6), ...side(2), ...rep(2, () => ({ ...LOSE("KP Error"), who: 1 }))],
      OPP: [G("Play"), P("Play"), P("Play"), T2("Play"),
        W("Play"), W("Play"), W("Free"), W("Play", true), W("Play", true), SH("Block/Save"), SH("Block/Save"), SH("Post"),
        ...lose(11), ...foul(6), ...side(2)],
    },
    2: {
      FOR: [G("Play"), P("Play"), P("Play"), P("Free"), P("45"), T2("Free"), T2("45"),
        W("Play"), W("Play"), W("45"), W("Play", true), W("Play", true), SH("Block/Save"), SH("Block/Save"), SH("Short"),
        ...lose(11), ...foul(6), ...side(2)],
      OPP: [P("Play"), P("Free"), P("45"), T2("Free"), T2("Play"),
        W("Play"), W("Play"), W("Play"), W("45"), W("Play", true), SH("Short"), SH("Block/Save"), SH("Post"),
        ...lose(11), ...foul(6), ...side(2)],
    },
  },
  bursts: [
    { half: 1, team: "FOR", at: 14, items: [G("Play"), P("Play"), T2("Play"), P("Play")] },
    { half: 1, team: "OPP", at: 40, items: [P("Play"), T2("Play"), P("Free")] },
    { half: 2, team: "OPP", at: 12, items: [G("Play"), P("Play"), T2("Play"), P("Play")] },
    { half: 2, team: "FOR", at: 44, items: [T2("Play"), T2("Play"), P("Play")] },
  ],
  subs: [
    { half: 1, clock: 1500, team: "FOR", out: 8, in: 16 },
    { half: 1, clock: 1800, team: "OPP", out: 13, in: 16 },
    { half: 2, clock: 2, team: "FOR", out: 12, in: 17 },
    { half: 2, clock: 600, team: "OPP", out: 7, in: 17 },
    { half: 2, clock: 900, team: "FOR", out: 15, in: 18 },
    { half: 2, clock: 1500, team: "OPP", out: 11, in: 18 },
    { half: 2, clock: 1800, team: "FOR", out: 9, in: 19 },
    { half: 2, clock: 2000, team: "OPP", out: 9, in: 19 },
  ],
  cards: [
    { half: 1, at: 0.3, team: "OPP", tile: "Yellow" }, { half: 1, at: 0.7, team: "FOR", tile: "Sin Bin" },
    { half: 2, at: 0.2, team: "FOR", tile: "Yellow" }, { half: 2, at: 0.5, team: "OPP", tile: "Sin Bin" },
    { half: 2, at: 0.7, team: "OPP", tile: "Red" }, { half: 2, at: 0.9, team: "FOR", tile: "Yellow" },
  ],
  edge: { first: { 1: 3, 2: 2 }, last: { 1: 2, 2: 2 } },
};

// ───────────── Audit C (fixture I): difficult conditions, Home 0-09 (9) v Away 1-06 (9) — a draw
export const cfgC = {
  id: "I", prefix: "I", tag: "I", seed: 53030, halfMinutes: 30, attackDirection: "right",
  title: "Audit C — Difficult sideline conditions (SYNTHETIC TEST DATA)",
  home: "Glenfarne TEST", away: "Slievenamon TEST", venue: "SYNTHETIC TEST DATA - Audit Park C",
  starter: { 1: "FOR", 2: "OPP" }, retain: { FOR: 0.6, OPP: 0.58 }, unknownP: 0.08,
  decks: {
    1: {
      FOR: [P("Play"), P("Play"), P("Play"), P("Free"),
        W("Play"), W("Play"), W("Play"), W("Play"), W("Play"), W("Free"), W("Play", true), SH("Short"), SH("Block/Save"), SH("Post"),
        ...lose(15), ...foul(5), ...side(3)],
      OPP: [G("Play"), P("Play"), P("Play"),
        W("Play"), W("Play"), W("Play"), W("Play"), W("Free"), W("Play", true), SH("Short"), SH("Block/Save"), SH("Post"),
        ...lose(15), ...foul(5), ...side(3)],
    },
    2: {
      FOR: [P("Play"), P("Play"), P("Free"), T2("Play"),
        W("Play"), W("Play"), W("Play"), W("Play"), W("Play"), W("Free"), W("45"), W("Play", true), SH("Short"), SH("Block/Save"),
        ...lose(15), ...foul(5), ...side(3)],
      OPP: [P("Play"), P("Play"), P("Free"), P("Free"),
        W("Play"), W("Play"), W("Play"), W("Play"), W("45"), SH("Block/Save"), SH("Block/Save"),
        ...lose(15), ...foul(5), ...side(3)],
    },
  },
  subs: [
    { half: 1, clock: 1799, team: "FOR", out: 10, in: 16 },     // sub in the final second before half-time
    { half: 2, clock: 1, team: "OPP", out: 5, in: 16 },         // sub at the very start of the second half
    { half: 2, clock: 600, team: "FOR", out: 16, in: 17 },      // a substitute is himself substituted
    { half: 2, clock: 700, team: "OPP", out: 16, in: 18 },      // ... and again
    { half: 2, clock: 1500, team: "FOR", out: 13, in: 16 },     // the earlier substitute's number is not reusable
  ],
  cards: [{ half: 1, at: 0.4, team: "FOR", tile: "Yellow" }, { half: 2, at: 0.6, team: "OPP", tile: "Yellow" }],
  edge: { first: { 1: 3, 2: 2 }, last: { 1: 1, 2: 1 } },
};

export function writeAll(outDir) {
  mkdirSync(outDir, { recursive: true });
  const fa = makeFixture(cfgA), fb = makeFixture(cfgB), fc = makeFixture(cfgC, { transform: transformC });
  writeFileSync(`${outDir}/match-G.json`, JSON.stringify(fa, null, 1));
  writeFileSync(`${outDir}/match-H.json`, JSON.stringify(fb, null, 1));
  writeFileSync(`${outDir}/match-I.json`, JSON.stringify(fc, null, 1));
  return { fa, fb, fc };
}

// C: wrong entries + undo + correction, a clock-pause, reloads, a tab close and a storage failure.
function transformC(steps) {
  const out = [];
  let tapsSeen = 0;
  const lastClock = {};
  const tags = steps.filter((s) => s.op === "tag");
  const wrongAt = new Set([5, 22, 41, 63, 90, 99, 102, 118, 150, tags.length - 4]);   // 0-based tap indices that were first entered wrongly
  const lifeAfter = { 30: [{ op: "reload" }], 58: [{ op: "pause", realSeconds: 90 }], 76: [{ op: "close" }], 105: [{ op: "storageFail", events: 3 }], 109: [{ op: "storageRestore" }], 134: [{ op: "reload" }], 160: [{ op: "close" }] };
  for (const s of steps) {
    if (s.op !== "tag") { out.push(s); continue; }
    const i = tapsSeen++;
    const e = s.ev;
    // The corrected entry is made at least 3 s after the previous event so the wrong entry + undo fit in between
    // (the app stamps real elapsed seconds); later events never move earlier.
    const minClock = lastClock[e.half] == null ? 0 : lastClock[e.half] + (wrongAt.has(i) ? 3 : 0);
    if (e.clock < minClock) e.clock = minClock;
    if (e.clock > (e.half === 1 ? 1799 : 1799)) throw new Error("clock cascade overflow " + e.id);
    lastClock[e.half] = e.clock;
    if (wrongAt.has(i)) {
      // plausible wrong entries: wrong team row, or wrong tile, never an unsupported combination
      const wrong = JSON.parse(JSON.stringify(e));
      wrong.id = `${e.id}-WRONG`; wrong.erroneous = true; wrong.clock = Math.max(0, e.clock - 2);
      if (["POINT", "WIDE", "SHOT", "RESTART", "SIDELINE", "FORTY_FIVE"].includes(e.family) && e.family !== "RESTART") { wrong.row = e.row === "FOR" ? "OPP" : "FOR"; wrong.player = null; }
      else if (e.family === "TURNOVER") { wrong.row = e.row === "FOR" ? "OPP" : "FOR"; }
      else if (e.family === "FREE") { wrong.tile = e.tile === "Won" ? "Conceded" : "Won"; }
      else if (e.family === "RESTART") { wrong.tile = e.tile === "Clean" ? "Break" : "Clean"; wrong.player = null; }
      else { wrong.player = null; }
      out.push({ op: "tag", ev: wrong });
      out.push({ op: "undo", undoes: wrong.id });
    }
    out.push(s);
    for (const l of lifeAfter[i + 1] ?? []) out.push(l);
  }
  return out;
}

if (process.argv[1].endsWith("matches.mjs")) { const r = writeAll(process.argv[2]); for (const k of ["fa","fb","fc"]) console.log(k, r[k].matchId, r[k].summary.tagSteps, JSON.stringify(r[k].summary.byFamily), "seed", r[k].summary.generatorSeed); }
