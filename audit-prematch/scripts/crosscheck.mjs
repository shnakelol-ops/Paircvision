// crosscheck.mjs — my OWN second implementation of the expected statistics, compared with the lab's reference ledger.
// Reads only the fixture JSON and the ledger JSON. Imports nothing from src/ and not reference.mjs.
import { readFileSync, writeFileSync } from "node:fs";
const lab = process.argv[2], ids = process.argv.slice(3);
const out = {};
for (const id of ids) {
  const fx = JSON.parse(readFileSync(`${lab}/fixtures/match-${id}.json`, "utf8"));
  const L = JSON.parse(readFileSync(`${lab}/expected-authoritative/ledger-${id}.json`, "utf8"));
  const ev = fx.steps.filter((s) => s.op === "tag" && !s.ev.erroneous).map((s) => s.ev)
    .map((e, i) => ({ ...e, i, abs: (e.half === 2 ? 100000 : 0) + e.clock }))
    .sort((a, b) => a.abs - b.abs || a.i - b.i);
  const isScore = (e) => ["GOAL", "POINT", "TWO_POINT"].includes(e.family);
  const val = (e) => ({ GOAL: 3, POINT: 1, TWO_POINT: 2 })[e.family];
  const isAtt = (e) => isScore(e) || e.family === "WIDE" || e.family === "SHOT";
  const asserts = [];
  const eq = (name, exp, act) => asserts.push({ name, exp, act, pass: JSON.stringify(exp) === JSON.stringify(act) });
  for (const [scope, h] of [["FULL", null], ["H1", 1], ["H2", 2]]) {
    const E = ev.filter((e) => h == null || e.half === h);
    const R = L[scope];
    for (const t of ["FOR", "OPP"]) {
      const o = t === "FOR" ? "OPP" : "FOR";
      const mine = E.filter((e) => e.row === t);
      const sc = mine.filter(isScore);
      const g = sc.filter((e) => e.family === "GOAL").length;
      const pv = sc.filter((e) => e.family !== "GOAL").reduce((a, e) => a + val(e), 0);
      const P = R[t];
      eq(`${id} ${scope} ${t} score`, `${g}-${String(pv).padStart(2, "0")}`, P.score.text);
      eq(`${id} ${scope} ${t} total`, g * 3 + pv, P.score.total);
      eq(`${id} ${scope} ${t} goals`, g, P.goals);
      eq(`${id} ${scope} ${t} 1-pointers`, sc.filter((e) => e.family === "POINT").length, P.pointScores);
      eq(`${id} ${scope} ${t} 2-pointers`, sc.filter((e) => e.family === "TWO_POINT").length, P.twoPointScores);
      const att = mine.filter(isAtt);
      eq(`${id} ${scope} ${t} attempts`, att.length, P.attempts);
      eq(`${id} ${scope} ${t} wides`, mine.filter((e) => e.family === "WIDE").length, P.wides);
      eq(`${id} ${scope} ${t} short`, mine.filter((e) => e.family === "SHOT" && e.tile === "Short").length, P.shotShort);
      eq(`${id} ${scope} ${t} block/save`, mine.filter((e) => e.family === "SHOT" && e.tile === "Block/Save").length, P.shotBlockSave);
      eq(`${id} ${scope} ${t} post`, mine.filter((e) => e.family === "SHOT" && e.tile === "Post").length, P.shotPost);
      eq(`${id} ${scope} ${t} conversion %`, att.length ? Math.round((sc.length / att.length) * 100) : null, P.conversion.pct);
      const R_ = E.filter((e) => e.family === "RESTART");
      eq(`${id} ${scope} ${t} own restarts retained`, R_.filter((e) => e.owner === t && e.row === t).length, P.ownRestarts.won ?? P.ownRestarts.retained ?? null);
      eq(`${id} ${scope} ${t} restarts won (all)`, R_.filter((e) => e.row === t).length, P.restartsWon);
      eq(`${id} ${scope} ${t} restarts lost (all)`, R_.filter((e) => e.row === o).length, P.restartsLost);
      eq(`${id} ${scope} ${t} turnovers won`, E.filter((e) => e.family === "TURNOVER" && e.row === t).length, P.turnoversWon);
      eq(`${id} ${scope} ${t} turnovers lost`, E.filter((e) => e.family === "TURNOVER" && e.row === o).length, P.turnoversLost);
      const fW = E.filter((e) => e.family === "FREE" && (t === "FOR" ? e.tile === "Won" : e.tile === "Conceded")).length;
      eq(`${id} ${scope} ${t} frees won`, fW, P.freesWon);
      eq(`${id} ${scope} ${t} frees conceded`, E.filter((e) => e.family === "FREE").length - fW, P.freesConceded);
      eq(`${id} ${scope} ${t} 45s won`, mine.filter((e) => e.family === "FORTY_FIVE").length, P.fortyFivesWon);
      eq(`${id} ${scope} ${t} sidelines won`, mine.filter((e) => e.family === "SIDELINE").length, P.sidelinesWon);
      const cards = E.filter((e) => e.family === "DISCIPLINE" && e.row === t);
      eq(`${id} ${scope} ${t} yellow`, cards.filter((e) => e.tile === "Yellow").length, P.cards.yellow);
      eq(`${id} ${scope} ${t} sin bin`, cards.filter((e) => e.tile === "Sin Bin").length, P.cards.sinBin);
      eq(`${id} ${scope} ${t} red`, cards.filter((e) => e.tile === "Red").length, P.cards.red);
      // placed balls: score / wide taken from Free, Penalty, Mark or 45
      const placed = (e) => ["Free", "Penalty", "Mark", "45"].includes(e.tile);
      eq(`${id} ${scope} ${t} placed scored`, sc.filter(placed).length, P.placed.scores);
      eq(`${id} ${scope} ${t} placed missed`, mine.filter((e) => e.family === "WIDE" && placed(e)).length, P.placed.misses);
    }
  }
  // restart chain (FULL): first score by the restart winner within 90 s, before the next restart
  for (const t of ["FOR", "OPP"]) {
    const rs = ev.filter((e) => e.family === "RESTART");
    let wonN = 0, toScore = 0, secs = [];
    rs.forEach((r) => {
      if (r.row !== t) return; wonN++;
      for (let j = ev.indexOf(r) + 1; j < ev.length; j++) {
        const g = ev[j];
        if (g.family === "RESTART" || g.abs - r.abs > 90) break;
        if (isScore(g) && g.row === t) { toScore++; secs.push(g.abs - r.abs); break; }
      }
    });
    const C = L.FULL.chains[t];
    // authoritative ledger credits kickout-origin by possession; the simple 90-second rule is the PREVIOUS definition (expected/)
    out[`${id}.${t}.restartSimpleRule`] = { won: wonN, toScore, avg: secs.length ? Math.round(secs.reduce((a, b) => a + b, 0) / secs.length) : null, authoritative: { num: C.restartWonToScore.num, den: C.restartWonToScore.den } };
    eq(`${id} FULL ${t} restarts won (chain denominator)`, wonN, C.restartWonToScore.den);
    // turnover chain: after a turnover won by t, the next decisive action by t within 60 s decides: attempt / loses ball / fresh turnover
    const tw = ev.filter((e) => e.family === "TURNOVER" && e.row === t);
    let tScore = 0, tAttempt = 0;
    tw.forEach((x) => {
      for (let j = ev.indexOf(x) + 1; j < ev.length; j++) {
        const g = ev[j];
        if (g.abs - x.abs > 60) break;
        const mineAtt = isAtt(g) && g.row === t;
        const poss = g.family === "TURNOVER";
        if (mineAtt || poss) { if (mineAtt) { tAttempt++; if (isScore(g)) tScore++; } break; }
      }
    });
    eq(`${id} FULL ${t} turnovers won → score`, tScore, C.turnoverWonToScore.num);
    eq(`${id} FULL ${t} turnovers won → attempt`, tAttempt, C.turnoverWonToAttempt.num);
  }
  // longest scoring run and number of runs
  const scs = ev.filter(isScore); const runs = []; let cur = [];
  for (const s of scs) { if (cur.length && cur[0].row !== s.row) { if (cur.length >= 2) runs.push(cur); cur = []; } cur.push(s); }
  if (cur.length >= 2) runs.push(cur);
  eq(`${id} FULL scoring runs (≥2 consecutive)`, runs.length, L.FULL.scoringRuns.length);
  eq(`${id} FULL longest run FOR`, Math.max(0, ...runs.filter((r) => r[0].row === "FOR").map((r) => r.length)), L.FULL.longestRun.FOR);
  eq(`${id} FULL longest run OPP`, Math.max(0, ...runs.filter((r) => r[0].row === "OPP").map((r) => r.length)), L.FULL.longestRun.OPP);
  // player table
  const P = new Map();
  for (const e of ev) if (e.player) {
    const k = `${e.player.team}#${e.player.number}`;
    const r = P.get(k) ?? { actions: 0, goals: 0, pointsValue: 0, wides: 0, toWon: 0, toLost: 0, koWon: 0, koLost: 0, freesWon: 0, freesConceded: 0 };
    r.actions++;
    if (e.family === "GOAL") r.goals++; else if (isScore(e)) r.pointsValue += val(e);
    if (e.family === "WIDE") r.wides++;
    if (e.family === "TURNOVER") { if (e.row === e.player.team) r.toWon++; else r.toLost++; }
    if (e.family === "RESTART") { if (e.row === e.player.team) r.koWon++; else r.koLost++; }
    if (e.family === "FREE") { const w = e.tile === "Won" ? "FOR" : "OPP"; if (w === e.player.team) r.freesWon++; else r.freesConceded++; }
    P.set(k, r);
  }
  for (const p of L.players) {
    const m = P.get(`${p.team}#${p.number}`) ?? {};
    for (const f of ["actions", "goals", "pointsValue", "wides", "toWon", "toLost", "koWon", "koLost", "freesWon", "freesConceded"]) eq(`${id} player ${p.team} #${p.number} ${f}`, m[f] ?? 0, p[f]);
  }
  eq(`${id} players with at least one credited action`, P.size, L.players.length);
  eq(`${id} total events`, ev.length, L.eventCounts.total);
  eq(`${id} events first half`, ev.filter((e) => e.half === 1).length, L.eventCounts.h1);
  out[id] = { asserts: asserts.length, passed: asserts.filter((a) => a.pass).length, failed: asserts.filter((a) => !a.pass) };
  console.log(id, `${out[id].passed}/${out[id].asserts} independent cross-check assertions agree`, out[id].failed.length ? JSON.stringify(out[id].failed.slice(0, 8)) : "");
}
writeFileSync(`${lab}/../../../reg/crosscheck.json`, JSON.stringify(out, null, 1));
