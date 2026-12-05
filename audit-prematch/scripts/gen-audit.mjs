// gen-audit.mjs — PáircVision Guardian pre-match audit: three FRESH deterministic synthetic football
// fixtures (ids G, H, I = "Audit A, B, C"). Written for this audit; imports nothing from src/ and does
// NOT reuse the Golden Match generator. All data is synthetic TEST DATA.
//
//   node gen-audit.mjs <outDir>
//
// Output format = the laboratory's fixture format (a UI script: family tile, row, owner, player, pitch
// tap, clock + lifecycle ops), so the real-UI runner can replay it. Every tap carries `truth`.
import { writeFileSync, mkdirSync } from "node:fs";

function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const other = (t) => (t === "FOR" ? "OPP" : "FOR");
const r3 = (v) => Math.round(v * 1000) / 1000;

// Terminal outcomes of a possession.
const S = (fam, tile) => ({ k: "score", fam, tile });
const W = (tile, arc = false) => ({ k: "wide", tile, arc });
const SH = (tile) => ({ k: "shot", tile });
const LOSE = (method) => ({ k: "lose", method });
const FOUL = () => ({ k: "foul" });
const SIDE = () => ({ k: "side" });
const rep = (n, f) => Array.from({ length: n }, (_, i) => f(i));
const METHODS = ["Tackle", "Interception", "HP Error", "KP Error", "Overcarried"];

function weighted(r, entries) {
  const total = entries.reduce((s, [, w]) => s + w, 0);
  let x = r() * total;
  for (const [v, w] of entries) if ((x -= w) < 0) return v;
  return entries[entries.length - 1][0];
}
function shuffle(r, arr) {
  const a = arr.slice();
  for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
  return a;
}

/** Merge the two teams' terminal decks into one possession sequence; throws if impossible (caller retries seeds). */
function mergeHalf(r, decks, starter, cfg, half) {
  const q = { FOR: shuffle(r, decks.FOR), OPP: shuffle(r, decks.OPP) };
  const seq = [];
  let cur = starter;
  const runs = (cfg.runs ?? []).filter((x) => x.half === half);
  const bursts = (cfg.bursts ?? []).filter((x) => x.half === half).map((b) => ({ ...b, done: false }));
  while (q.FOR.length || q.OPP.length || bursts.some((b) => !b.done)) {
    const lastForced = seq.length && ['lose','foul','side'].includes(seq[seq.length-1].term.k);
    const b = bursts.find((x) => !x.done && seq.length >= x.at && (!lastForced || cur === x.team));
    if (b) {
      b.done = true;
      b.items.forEach((term, k) => seq.push({ team: b.team, term, rapid: true }));
      cur = b.team;   // the scoring team keeps winning the restarts through the burst
      // the opposition then... possession simply continues with the burst team's next terminal
      if (!q[cur].length) cur = other(cur);
      continue;
    }
    if (!q.FOR.length && !q.OPP.length) break;
    if (!q[cur].length) throw new Error("deck exhausted on forced switch");
    const term = q[cur].shift();
    const idx = seq.length;
    seq.push({ team: cur, term });
    if (term.k === "lose" || term.k === "foul" || term.k === "side") cur = other(cur);
    else {
      const run = runs.find((x) => idx + 1 >= x.start && idx + 1 < x.start + x.len);
      if (run) cur = run.team;
      else {
        // The conceding team kicks out. The kicking-out team retains with its own retention rate.
        const D = other(cur);
        cur = r() < cfg.retain[D] ? D : cur;
      }
    }
    if (!q[cur].length && (q.FOR.length || q.OPP.length)) {
      // fall to the other team if its deck still has items AND the previous terminal was a free choice
      const prev = seq[seq.length - 1];
      if (prev.term.k === "lose" || prev.term.k === "foul" || prev.term.k === "side") throw new Error("deck empty on forced");
      cur = other(cur);
    }
  }
  return seq;
}

export function build(cfg) {
  let seed = cfg.seed;
  for (let attempt = 0; attempt < 5000; attempt++, seed++) {
    try { return buildOnce(cfg, seed); } catch (e) { if (!/deck|discard/.test(e.message)) throw e; }
  }
  throw new Error("no valid merge for " + cfg.id);
}

function buildOnce(cfg, seed) {
  const r = mulberry32(seed);
  const H = cfg.halfMinutes * 60;
  const attacksHigh = (team, half) => {
    const forHigh = cfg.attackDirection === "right" ? half === 1 : half === 2;
    return team === "FOR" ? forHigh : !forHigh;
  };
  const attackNx = (team, half, d) => r3(attacksHigh(team, half) ? 1 - d : d);
  const ownNx = (team, half, d) => r3(attacksHigh(team, half) ? d : 1 - d);
  const between = (lo, hi) => lo + (hi - lo) * r();
  const ny = (lo = 0.2, hi = 0.8) => r3(between(lo, hi));

  // ── 1. possession sequences per half ───────────────────────────────────────
  const events = []; // {half, vt, ...}
  for (const half of [1, 2]) {
    const decks = cfg.decks[half];
    const seq = mergeHalf(r, decks, cfg.starter[half], cfg, half);
    let vt = 0;
    const emit = (gap, ev) => { vt += gap; events.push({ half, vt, rapid: !!ev.rapid, ...ev }); return events[events.length - 1]; };
    let origin = { type: "THROW_IN", id: null };
    let originEv = null;
    let prev = null;
    const rapidAt = new Set((cfg.rapid ?? []).filter((x) => x.half === half).flatMap((x) => rep(x.len, (i) => x.start + i)));
    seq.forEach((p, i) => {
      const P = p.team, D = other(P), t = p.term;
      const fast = !!p.rapid || rapidAt.has(i);
      const g = (lo, hi) => (fast ? Math.round(between(2, 5)) : Math.round(between(lo, hi)));
      // link from the previous terminal → origin event of this possession
      if (prev) {
        const pt = prev.term, pP = prev.team, pD = other(pP);
        if (pt.k === "score" || pt.k === "wide" || (pt.k === "shot" && (pt.tile === "Short"))) {
          const retained = P === pD;
          const tile = retained ? weighted(r, [["Clean", 55], ["Break", 35], ["Foul", 10]]) : weighted(r, [["Clean", 30], ["Break", 55], ["Foul", 15]]);
          originEv = emit(g(9, 26), { fam: "RESTART", owner: pD, row: P, tile, team: P, rapid: fast, role: "MID", loc: () => ({ nx: ownNx(pD, half, between(0.18, 0.5)), ny: ny() }) });
          origin = { type: "RESTART", ev: originEv };
        } else if (pt.k === "shot") { // block/save or post
          if (P === pD) {
            if (r() < 0.5) {
              originEv = emit(g(7, 20), { fam: "RESTART", owner: pD, row: P, tile: weighted(r, [["Clean", 70], ["Break", 30]]), team: P, rapid: fast, role: "MID", loc: () => ({ nx: ownNx(pD, half, between(0.18, 0.45)), ny: ny() }) });
              origin = { type: "RESTART", ev: originEv };
            } else {
              originEv = emit(g(3, 9), { fam: "TURNOVER", row: P, tile: weighted(r, [["Interception", 50], ["Tackle", 50]]), winner: P, loser: pP, rapid: fast, role: "DEF", loc: () => ({ nx: ownNx(P, half, between(0.1, 0.4)), ny: ny() }) });
              origin = { type: "TURNOVER", ev: originEv };
            }
          } else { // same team keeps it: free won (rebound foul) or 45
            if (r() < 0.6) {
              originEv = emit(g(4, 12), { fam: "FREE", row: "FOR", tile: P === "FOR" ? "Won" : "Conceded", awardedTo: P, rapid: fast, role: P === "FOR" ? "FWD" : "DEF", loc: () => ({ nx: attackNx(P, half, between(0.12, 0.4)), ny: ny() }) });
              origin = { type: "FREE", ev: originEv };
            } else {
              originEv = emit(g(4, 12), { fam: "FORTY_FIVE", row: P, tile: "Won", winner: P, team: P, rapid: fast, role: "DEF", loc: () => ({ nx: attackNx(P, half, 0.3), ny: ny(0.3, 0.7) }) });
              origin = { type: "FORTY_FIVE", ev: originEv };
            }
          }
        }
        // lose / foul / side: the previous terminal event IS the origin (set below)
      }
      // mid-possession award needed by the terminal's source
      const needsFree = ((t.k === "score" || t.k === "wide") && (t.tile === "Free" || t.tile === "Penalty")) && origin.type !== "FREE";
      const needs45 = ((t.k === "score" || t.k === "wide") && t.tile === "45") && origin.type !== "FORTY_FIVE";
      if (needsFree) {
        originEv = emit(g(6, 16), { fam: "FREE", row: "FOR", tile: P === "FOR" ? "Won" : "Conceded", awardedTo: P, rapid: fast, role: P === "FOR" ? "FWD" : "DEF", loc: () => ({ nx: attackNx(P, half, t.tile === "Penalty" ? 0.1 : between(0.12, 0.34)), ny: ny(0.25, 0.75) }) });
        origin = { type: "FREE", ev: originEv };
      }
      if (needs45) {
        originEv = emit(g(6, 16), { fam: "FORTY_FIVE", row: P, tile: "Won", winner: P, team: P, rapid: fast, role: "DEF", loc: () => ({ nx: attackNx(P, half, 0.31), ny: ny(0.3, 0.7) }) });
        origin = { type: "FORTY_FIVE", ev: originEv };
      }
      if (t.tile === "Mark" && origin.type !== "RESTART") throw new Error("discard mark origin");
      // terminal
      const og = () => ({ type: origin.type, id: origin.ev?.__id ?? null, _ev: origin.ev });
      if (t.k === "score") {
        const d = t.fam === "GOAL" ? between(0.03, 0.1) : t.fam === "TWO_POINT" ? between(0.3, 0.4) : t.tile === "45" ? 0.31 : t.tile === "Mark" ? between(0.12, 0.3) : t.tile === "Free" ? between(0.1, 0.3) : between(0.08, 0.28);
        const e = emit(g(5, 22), { fam: t.fam, row: P, tile: t.tile, team: P, rapid: fast, role: t.fam === "GOAL" ? "GOALS" : t.tile === "Free" || t.tile === "45" ? "KICKER" : t.fam === "TWO_POINT" ? "ARC" : "FWD", who: t.who, scoreTerm: t, loc: () => ({ nx: attackNx(P, half, d), ny: t.fam === "GOAL" ? ny(0.35, 0.65) : ny(0.1, 0.9) }), origin: og() });
        prev = { team: P, term: t, ev: e };
      } else if (t.k === "wide") {
        const d = t.arc ? between(0.3, 0.42) : t.tile === "45" ? 0.31 : t.tile === "Free" ? between(0.12, 0.34) : between(0.1, 0.34);
        const e = emit(g(5, 22), { fam: "WIDE", row: P, tile: t.tile, team: P, rapid: fast, who: t.who, role: t.tile === "Free" || t.tile === "45" ? "KICKER" : t.arc ? "ARC" : "FWD", loc: () => ({ nx: attackNx(P, half, d), ny: ny(0.05, 0.95) }), origin: og() });
        prev = { team: P, term: t, ev: e };
      } else if (t.k === "shot") {
        const e = emit(g(5, 22), { fam: "SHOT", row: P, tile: t.tile, team: P, rapid: fast, role: "FWD", loc: () => ({ nx: attackNx(P, half, between(0.05, 0.25)), ny: ny(0.25, 0.75) }), origin: og() });
        prev = { team: P, term: t, ev: e };
      } else if (t.k === "lose") {
        const e = emit(g(8, 40), { fam: "TURNOVER", row: D, tile: t.method, winner: D, loser: P, rapid: fast, who: t.who, role: P === "FOR" ? "FWD" : "DEF", loc: () => ({ nx: r3(between(0.12, 0.88)), ny: ny(0.08, 0.92) }) });
        prev = { team: P, term: t, ev: e };
        origin = { type: "TURNOVER", ev: e };
      } else if (t.k === "foul") {
        const e = emit(g(8, 40), { fam: "FREE", row: "FOR", tile: D === "FOR" ? "Won" : "Conceded", awardedTo: D, rapid: fast, who: t.who, role: D === "FOR" ? "FWD" : "DEF", loc: () => ({ nx: attackNx(D, half, between(0.12, 0.55)), ny: ny(0.1, 0.9) }) });
        prev = { team: P, term: t, ev: e };
        origin = { type: "FREE", ev: e };
      } else if (t.k === "side") {
        const e = emit(g(8, 40), { fam: "SIDELINE", row: D, tile: "Won", team: D, winner: D, rapid: fast, role: "ANY", loc: () => ({ nx: r3(between(0.2, 0.8)), ny: r() < 0.5 ? 0.02 : 0.98 }) });
        prev = { team: P, term: t, ev: e };
        origin = { type: "SIDELINE", ev: e };
      }
    });
  }
  // ── 2. cards (inserted after the foul that earns them) ─────────────────────
  for (const c of cfg.cards ?? []) {
    // c: {half, afterIdxFrac, team, tile}  → attach right after a FREE event of the opposition
    const evs = events.filter((e) => e.half === c.half && e.fam === "FREE" && e.awardedTo === other(c.team));
    if (!evs.length) throw new Error("discard no free for card");
    const host = evs[Math.min(evs.length - 1, Math.floor(c.at * evs.length))];
    const idx = events.indexOf(host);
    events.splice(idx + 1, 0, { half: c.half, vt: host.vt + 2, fam: "DISCIPLINE", row: c.team, tile: c.tile, team: c.team, role: c.role ?? "DEF", loc: () => ({ nx: host.loc().nx, ny: host.loc().ny }), card: true, fixedNumber: c.number });
  }
  // ── 3. clocks: scale virtual time into the half, keep order, enforce edge events ──
  for (const half of [1, 2]) {
    const he = events.filter((e) => e.half === half);
    const lo = (cfg.edge?.first?.[half] ?? 4), hi = H - (cfg.edge?.last?.[half] ?? 3);
    const v0 = he[0].vt, v1 = he[he.length - 1].vt;
    let last = -1;
    he.forEach((e) => {
      let c = Math.round(lo + ((e.vt - v0) / (v1 - v0)) * (hi - lo));
      if (c < last) c = last;
      e.clock = c; last = c;
    });
    // ties are intentional for rapid taps (same second); non-rapid events keep ≥1s spacing where room allows
    for (let i = 1; i < he.length; i++) if (!he[i].rapid && he[i].clock === he[i - 1].clock && he[i].clock < hi) { /* allow */ }
  }
  // ── 4. players: active sets (subs), cards, goalkeeper ──────────────────────
  const active = { FOR: new Set(rep(15, (i) => i + 1)), OPP: new Set(rep(15, (i) => i + 1)) };
  const offUntil = { FOR: new Map(), OPP: new Map() }; // number -> abs second (Infinity = red)
  const subs = [...(cfg.subs ?? [])].sort((a, b) => a.half - b.half || a.clock - b.clock);
  const abs = (half, clock) => (half - 1) * H + clock;
  let si = 0;
  const POOLS = {
    FWD: [[10, 2], [11, 3], [12, 2], [13, 3], [14, 4], [15, 4], [8, 1], [9, 1]],
    GOALS: [[13, 2], [14, 3], [15, 3], [11, 1], [12, 1]],
    MID: [[8, 4], [9, 4], [10, 1], [11, 1], [12, 1], [7, 1], [6, 1]],
    DEF: [[2, 2], [3, 2], [4, 2], [5, 2], [6, 3], [7, 3], [8, 1], [9, 1]],
    ANY: [[2, 1], [4, 1], [6, 1], [8, 2], [9, 2], [10, 1], [11, 2], [12, 1], [13, 1], [14, 1]],
    KICKER: [[10, 5], [1, 2], [14, 2], [11, 1]],
    ARC: [[8, 3], [9, 3], [10, 3], [11, 2], [6, 1], [7, 1]],
  };
  const out = [];
  const lifecycle = []; // [{abs, step}]
  const eligible = (team, num, a) => (active[team].has(num) || [...Array(5)].some(() => false)) && !(offUntil[team].get(num) > a);
  const pick = (team, role, a, bias) => {
    if (r() < (cfg.unknownP ?? 0.05)) return null;
    // late-sub bias: favour recently introduced players so substitutes are really credited
    let pool = (POOLS[role] ?? POOLS.ANY).map(([n, w]) => [n, w]);
    pool = pool.filter(([n]) => eligible(team, n, a));
    const extra = [...active[team]].filter((n) => n > 15).map((n) => [n, 3]);
    pool = pool.concat(extra);
    if (!pool.length) pool = [...active[team]].filter((n) => eligible(team, n, a)).map((n) => [n, 1]);
    return { team, number: weighted(r, pool) };
  };
  const nextId = (() => { let n = 0; return () => `${cfg.prefix}-${String(++n).padStart(3, "0")}`; })();
  const evById = new Map();
  for (const e of events) {
    const a = abs(e.half, e.clock);
    while (si < subs.length && abs(subs[si].half, subs[si].clock) <= a) {
      const s = subs[si++];
      if (!active[s.team].has(s.out) || active[s.team].has(s.in)) throw new Error(`discard bad sub ${JSON.stringify(s)}`);
      active[s.team].delete(s.out); active[s.team].add(s.in);
      out.push({ op: "sub", half: s.half, clock: s.clock, team: s.team, out: s.out, in: s.in });
    }
    e.__id = nextId();
    // player
    let player;
    const pteam = e.fam === "TURNOVER" || e.fam === "FREE" ? "FOR" : e.team ?? e.row;
    if (e.card) {
      const n = e.fixedNumber ?? pick(pteam, e.role, a)?.number;
      if (!active[pteam].has(n) || offUntil[pteam].get(n) > a) throw new Error("discard card player unavailable");
      player = { team: pteam, number: n };
      if (e.tile === "Red") offUntil[pteam].set(n, Infinity);
      else if (e.tile === "Sin Bin") offUntil[pteam].set(n, e.half === 1 ? Infinity : a + 660); // app keeps a 1H football sin bin flagged for the rest of the match (documented approximation)
    } else if (e.forcePlayer) player = e.forcePlayer;
    else if (e.who != null) { if (!active[pteam].has(e.who) || offUntil[pteam].get(e.who) > a) throw new Error("discard who unavailable"); player = { team: pteam, number: e.who }; }
    else player = pick(pteam, e.role, a);
    const loc = e.loc();
    const ev = { id: e.__id, half: e.half, clock: e.clock, family: e.fam, row: e.row, tile: e.tile, player, nx: loc.nx, ny: loc.ny };
    if (e.fam === "RESTART") ev.owner = e.owner;
    // truth
    const orig = e.origin ? { type: e.origin.type, id: e.origin._ev?.__id ?? null } : undefined;
    switch (e.fam) {
      case "GOAL": case "POINT": case "TWO_POINT": ev.truth = { action: "score", team: e.team, source: e.tile, origin: orig }; break;
      case "WIDE": ev.truth = { action: "wide", team: e.team, source: e.tile, origin: orig }; break;
      case "SHOT": ev.truth = { action: "shot", team: e.team, source: e.tile, origin: orig }; break;
      case "RESTART": ev.truth = { action: "restart", owner: e.owner, winner: e.row, method: e.tile }; break;
      case "TURNOVER": ev.truth = { action: "turnover", winner: e.winner, loser: e.loser, method: e.tile }; break;
      case "FREE": ev.truth = { action: "free", awardedTo: e.awardedTo }; break;
      case "SIDELINE": ev.truth = { action: "sideline", winner: e.winner }; break;
      case "FORTY_FIVE": ev.truth = { action: "fortyFive", winner: e.winner }; break;
      case "DISCIPLINE": ev.truth = { action: "card", team: e.team, card: e.tile }; break;
    }
    out.push({ op: "tag", ev });
    evById.set(e.__id, ev);
  }
  while (si < subs.length) throw new Error("discard sub after last event");
  return { steps: out, seed };
}

// ── helpers to post-process a built match into a fixture ──────────────────────
function splitHalves(steps, H) {
  const res = [];
  let ht = false;
  for (const s of steps) {
    const half = s.op === "tag" ? s.ev.half : s.half;
    if (half === 2 && !ht) { res.push({ op: "halftime", clock: H }); ht = true; }
    res.push(s);
  }
  res.push({ op: "fulltime", clock: H });
  return res;
}

export function makeFixture(cfg, extra = {}) {
  const { steps, seed } = build(cfg);
  let all = splitHalves(steps, cfg.halfMinutes * 60);
  all = extra.transform ? extra.transform(all) : all;
  const byFamily = {};
  let taps = 0;
  for (const s of all) if (s.op === "tag" && !s.ev.erroneous) { byFamily[s.ev.family] = (byFamily[s.ev.family] ?? 0) + 1; taps++; }
  const squad = (tag, side) => rep(20, (i) => ({ number: i + 1, name: `${tag} ${side} ${i + 1}` }));
  return {
    matchId: cfg.id, title: cfg.title, sport: "football", homeTeam: cfg.home, awayTeam: cfg.away, venue: cfg.venue,
    matchType: "Championship", halfMinutes: cfg.halfMinutes, attackDirection: cfg.attackDirection,
    squads: { FOR: squad(cfg.tag, "Home"), OPP: squad(cfg.tag, "Away") },
    summary: { synthetic: "SYNTHETIC TEST DATA — authored for the pre-match Guardian audit", generatorSeed: seed, tagSteps: taps, liveEvents: taps, finalEventsAfterReviewOps: taps, byFamily },
    steps: all, reviewOps: [],
  };
}

export { S, W, SH, LOSE, FOUL, SIDE, rep, METHODS, other };
